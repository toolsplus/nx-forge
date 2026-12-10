import { GraphQLClient } from 'graphql-request';
import { deleteApp, DeleteAppResponse } from './atlassian-graphql-client';
import { formatCommandFailure, runForgeCommandAsync } from './async-commands';
import { ForgeInstallationContext } from './config';

/**
 * Atlassian sometimes takes minutes to uninstall an app, for example one with
 * a UI Kit module. The scheduled E2E test app cleanup removes an app whose
 * uninstall runs longer than this.
 */
const UNINSTALL_TIMEOUT_MS = 2 * 60_000;
const DELETE_REQUEST_TIMEOUT_MS = 10_000;
const DELETE_RETRY_INTERVAL_MS = 2_000;
const DELETE_RETRY_TIMEOUT_MS = 10_000;
const DELETE_MAX_ATTEMPTS =
  Math.floor(DELETE_RETRY_TIMEOUT_MS / DELETE_RETRY_INTERVAL_MS) + 1;

/**
 * The longest {@link cleanupRegisteredForgeApp} takes, with a little headroom.
 */
export const CLEANUP_REGISTERED_FORGE_APP_TIMEOUT_MS =
  UNINSTALL_TIMEOUT_MS +
  DELETE_MAX_ATTEMPTS * DELETE_REQUEST_TIMEOUT_MS +
  DELETE_RETRY_TIMEOUT_MS +
  10_000;

const sleep = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const formatDeleteErrors = (errors?: DeleteAppResponse['errors']) =>
  errors?.map((error) => error.message).join('; ') ?? 'Unknown error';

const hasInstallationsError = (errors?: DeleteAppResponse['errors']) =>
  errors?.some((error) =>
    error.message.toLowerCase().includes('has installations')
  ) ?? false;

/**
 * Best-effort cleanup for a Forge app registered during e2e tests.
 *
 * The Forge GraphQL delete mutation can briefly lag behind the CLI uninstall
 * and report that the app still has installations. To keep the suite stable,
 * we uninstall first and then retry deletion for a short, bounded window
 * before giving up with a warning.
 *
 * If the uninstall does not finish in time, the cleanup stops it, skips the
 * deletion and leaves the app to the scheduled E2E test app cleanup.
 */
export const cleanupRegisteredForgeApp = async ({
  appDirectory,
  appId,
  apiClient,
  installationContext,
}: {
  appDirectory: string;
  appId: string;
  apiClient: GraphQLClient;
  installationContext: ForgeInstallationContext;
}) => {
  const uninstallCommand = `uninstall --product=${installationContext.product} --site=${installationContext.siteUrl} --environment ${installationContext.environment} --non-interactive`;

  try {
    const uninstallResult = await runForgeCommandAsync(uninstallCommand, {
      cwd: appDirectory,
      silenceError: true,
      timeoutMs: UNINSTALL_TIMEOUT_MS,
    });

    if (uninstallResult.signal !== null) {
      console.warn(
        formatCommandFailure(
          `forge ${uninstallCommand}`,
          uninstallResult,
          `Uninstalling Forge app ${appId} did not finish within ${
            UNINSTALL_TIMEOUT_MS / 1000
          } seconds. The scheduled E2E test app cleanup removes it.`
        )
      );
      return;
    }

    if (uninstallResult.exitCode !== 0) {
      console.warn(
        formatCommandFailure(
          `forge ${uninstallCommand}`,
          uninstallResult,
          `Failed to uninstall Forge app ${appId}`
        )
      );
    }
  } catch (error) {
    console.warn(`Failed to uninstall Forge app ${appId}`, error);
  }

  for (let attempt = 1; attempt <= DELETE_MAX_ATTEMPTS; attempt++) {
    try {
      const result = await deleteApp(
        appId,
        AbortSignal.timeout(DELETE_REQUEST_TIMEOUT_MS)
      )(apiClient);

      if (result.success) {
        return;
      }

      const errorMessage = formatDeleteErrors(result.errors);

      // Atlassian can report lingering installations for a few seconds after uninstall.
      if (
        attempt < DELETE_MAX_ATTEMPTS &&
        hasInstallationsError(result.errors)
      ) {
        await sleep(DELETE_RETRY_INTERVAL_MS);
        continue;
      }

      console.warn(`Failed to delete registered app ${appId}: ${errorMessage}`);
      return;
    } catch (error) {
      if (attempt < DELETE_MAX_ATTEMPTS) {
        await sleep(DELETE_RETRY_INTERVAL_MS);
        continue;
      }

      console.warn(`Failed to delete registered app ${appId}`, error);
      return;
    }
  }
};
