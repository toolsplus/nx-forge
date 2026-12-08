/**
 * Uninstalls and deletes stale Forge apps that E2E runs registered but did not
 * clean up, for example because a job was cancelled.
 *
 *   nx run e2e-test-apps:cleanup [--dry-run] [--max-age-hours=24]
 *
 * Exits non-zero if an uninstall or delete fails.
 */
import { config } from 'dotenv';
import { parseArgs } from 'node:util';
import {
  App,
  AppInstallation,
  planAppCleanup,
  selectStaleTestApps,
} from './lib/select-stale-test-apps';

// Locally, use the E2E credentials. In CI, the workflow sets the variables.
config({ path: 'e2e/nx-forge-e2e/.env', quiet: true });

interface MutationPayload {
  success: boolean;
  errors?: { message: string }[] | null;
}

type Graphql = <T>(query: string, variables: object) => Promise<T>;

const requireEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}`);
  }
  return value;
};

const messages = (errors?: { message: string }[] | null) =>
  errors?.map((error) => error.message).join('; ') ?? '';

const createGraphql =
  (email: string, token: string): Graphql =>
  async <T>(query: string, variables: object) => {
    const response = await fetch('https://api.atlassian.com/graphql', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Basic ${Buffer.from(`${email}:${token}`).toString(
          'base64'
        )}`,
      },
      body: JSON.stringify({ query, variables }),
    });
    const body = (await response.json().catch(() => ({}))) as {
      data?: T;
      errors?: { message: string }[];
    };
    if (!response.ok || body.errors?.length || body.data === undefined) {
      throw new Error(
        messages(body.errors) || `${response.status} ${response.statusText}`
      );
    }
    return body.data;
  };

const fetchCloudId = async (siteUrl: string): Promise<string> => {
  const response = await fetch(`https://${siteUrl}/_edge/tenant_info`);
  if (!response.ok) {
    throw new Error(
      `Failed to get the cloud ID of ${siteUrl}: ${response.status}`
    );
  }
  return ((await response.json()) as { cloudId: string }).cloudId;
};

const listApps = async (graphql: Graphql, after?: string): Promise<App[]> => {
  const { apps } = await graphql<{
    apps: {
      nodes: App[];
      pageInfo: { hasNextPage: boolean; endCursor: string };
    };
  }>(
    `
      query ListApps($after: String) {
        apps(first: 50, after: $after) {
          nodes {
            id
            name
            developerSpaceId
            createdAt
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `,
    { after }
  );
  return apps.pageInfo.hasNextPage
    ? [...apps.nodes, ...(await listApps(graphql, apps.pageInfo.endCursor))]
    : apps.nodes;
};

const listInstallations = (graphql: Graphql, appId: string) =>
  graphql<{
    ecosystem: { appInstallationsByApp: { nodes: AppInstallation[] } };
  }>(
    `
      query ListInstallations($filter: AppInstallationsByAppFilter!) {
        ecosystem {
          appInstallationsByApp(filter: $filter, first: 50) {
            nodes {
              id
              installationContext
              appEnvironment {
                key
              }
            }
          }
        }
      }
    `,
    { filter: { apps: { ids: [appId] } } }
  ).then((r) => r.ecosystem.appInstallationsByApp.nodes);

const uninstall = async (
  graphql: Graphql,
  appId: string,
  installation: AppInstallation
) => {
  const { uninstallApp } = await graphql<{ uninstallApp: MutationPayload }>(
    `
      mutation UninstallApp($input: AppUninstallationInput!) {
        uninstallApp(input: $input) {
          success
          errors {
            message
          }
        }
      }
    `,
    {
      input: {
        appId,
        environmentKey: installation.appEnvironment.key,
        installationId: installation.id,
        async: false,
      },
    }
  );
  if (!uninstallApp.success) {
    throw new Error(`Uninstall failed: ${messages(uninstallApp.errors)}`);
  }
};

const deleteApp = (graphql: Graphql, appId: string) =>
  graphql<{ deleteApp: MutationPayload }>(
    `
      mutation DeleteApp($input: DeleteAppInput!) {
        deleteApp(input: $input) {
          success
          errors {
            message
          }
        }
      }
    `,
    { input: { appId } }
  ).then(
    (r) => r.deleteApp,
    (error: Error): MutationPayload => ({
      success: false,
      errors: [{ message: error.message }],
    })
  );

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Deletes an app. The delete can briefly report that the app still has
 * installations right after an uninstall, so retry that a few times. An app
 * that is already gone counts as deleted.
 */
const deleteWithRetry = async (
  graphql: Graphql,
  appId: string,
  attemptsLeft = 5
): Promise<void> => {
  const result = await deleteApp(graphql, appId);
  const error = messages(result.errors).toLowerCase();
  if (result.success || error.includes('could not find app')) {
    return;
  }
  if (attemptsLeft > 1 && error.includes('has installations')) {
    await sleep(2000);
    return deleteWithRetry(graphql, appId, attemptsLeft - 1);
  }
  throw new Error(`Delete failed: ${messages(result.errors)}`);
};

const describeApp = (app: App) => `${app.name} (${app.id})`;

const cleanupApp = async (
  graphql: Graphql,
  e2eSite: string,
  dryRun: boolean,
  app: App
): Promise<'deleted' | 'skipped'> => {
  const plan = planAppCleanup(
    await listInstallations(graphql, app.id),
    e2eSite
  );
  if (plan.action === 'skip') {
    console.log(`Skip ${describeApp(app)}: ${plan.reason}`);
    return 'skipped';
  }

  const prefix = dryRun ? '[dry run] Would ' : '';
  for (const installation of plan.uninstall) {
    console.log(
      `${prefix}Uninstall ${describeApp(app)} from ${
        installation.installationContext
      } (environment ${installation.appEnvironment.key})`
    );
    if (!dryRun) {
      await uninstall(graphql, app.id, installation);
    }
  }
  console.log(`${prefix}Delete ${describeApp(app)}`);
  if (!dryRun) {
    await deleteWithRetry(graphql, app.id);
  }
  return 'deleted';
};

const main = async () => {
  const { values } = parseArgs({
    options: {
      'dry-run': { type: 'boolean', default: false },
      'max-age-hours': { type: 'string', default: '24' },
    },
  });
  const dryRun = values['dry-run'] === true;
  const maxAgeHours = Number(values['max-age-hours']);
  if (!(maxAgeHours > 0)) {
    throw new Error(`--max-age-hours must be a positive number`);
  }

  const graphql = createGraphql(
    requireEnv('FORGE_EMAIL'),
    requireEnv('FORGE_API_TOKEN')
  );
  const product = requireEnv('ATLASSIAN_PRODUCT');
  const cloudId = await fetchCloudId(requireEnv('ATLASSIAN_SITE_URL'));
  const e2eSite = `ari:cloud:${product}::site/${cloudId}`;

  const { stale, skipped } = selectStaleTestApps(await listApps(graphql), {
    developerSpaceId: requireEnv('DEVELOPER_SPACE_ID'),
    maxAgeHours,
    now: Date.now(),
  });
  skipped.forEach(({ app, reason }) =>
    console.log(`Skip ${describeApp(app)}: ${reason}`)
  );

  // One app at a time, so the log reads in order.
  const results: ('deleted' | 'skipped' | 'failed')[] = [];
  for (const app of stale) {
    results.push(
      await cleanupApp(graphql, e2eSite, dryRun, app).catch((error: Error) => {
        console.error(
          `Failed to clean up ${describeApp(app)}: ${error.message}`
        );
        return 'failed' as const;
      })
    );
  }

  const count = (result: typeof results[number]) =>
    results.filter((r) => r === result).length;
  const failed = count('failed');
  const summary = [
    `${dryRun ? 'Would delete' : 'Deleted'}: ${count('deleted')}`,
    `skipped: ${skipped.length + count('skipped')}`,
    `failed: ${failed}`,
  ].join(', ');
  console.log(`\n${dryRun ? 'Dry run, nothing changed. ' : ''}${summary}`);
  if (failed > 0) {
    process.exitCode = 1;
  }
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
