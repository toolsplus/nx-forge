export interface App {
  /** App ARI, for example `ari:cloud:ecosystem::app/<uuid>`. */
  id: string;
  name: string;
  /** `null` when the app is not assigned to a Developer Space. */
  developerSpaceId: string | null;
  /** Creation time as a string of epoch milliseconds. */
  createdAt: string;
}

export interface AppInstallation {
  id: string;
  /** Site ARI, for example `ari:cloud:jira::site/<cloudId>`. */
  installationContext: string;
  appEnvironment: { key: string };
}

/** Name prefix of the apps the E2E tests register. Other apps are never touched. */
export const TEST_APP_NAME_PREFIX = 'nx-forge-test-app-';

const HOUR_MS = 60 * 60 * 1000;

/**
 * Selects the stale E2E test apps: named like a test app, in the E2E Developer
 * Space or in none, and older than `maxAgeHours`. Returns the other test apps
 * with the reason they are skipped.
 */
export const selectStaleTestApps = (
  apps: readonly App[],
  {
    developerSpaceId,
    maxAgeHours,
    now,
  }: { developerSpaceId: string; maxAgeHours: number; now: number }
) => {
  const skipReason = (app: App): string | undefined => {
    if (
      app.developerSpaceId !== null &&
      app.developerSpaceId !== developerSpaceId
    ) {
      return `in another Developer Space (${app.developerSpaceId})`;
    }
    // parseInt rather than Number, so that a missing or empty value gives NaN
    // (never stale) instead of 0 (always stale).
    const ageHours = (now - Number.parseInt(app.createdAt, 10)) / HOUR_MS;
    return ageHours > maxAgeHours
      ? undefined
      : `created ${ageHours.toFixed(1)}h ago, not older than ${maxAgeHours}h`;
  };

  const testApps = apps
    .filter((app) => app.name.startsWith(TEST_APP_NAME_PREFIX))
    .map((app) => ({ app, reason: skipReason(app) }));

  return {
    stale: testApps
      .filter(({ reason }) => reason === undefined)
      .map(({ app }) => app),
    skipped: testApps.flatMap(({ app, reason }) =>
      reason === undefined ? [] : [{ app, reason }]
    ),
  };
};

/**
 * Plans the cleanup of a stale test app: uninstall it from the E2E site, then
 * delete it. An app that is also installed on another site is left alone.
 */
export const planAppCleanup = (
  installations: readonly AppInstallation[],
  e2eSite: string
):
  | { action: 'delete'; uninstall: readonly AppInstallation[] }
  | { action: 'skip'; reason: string } => {
  const otherSites = installations
    .map((installation) => installation.installationContext)
    .filter((site) => site !== e2eSite);

  return otherSites.length > 0
    ? {
        action: 'skip',
        reason: `installed on another site (${otherSites.join(', ')})`,
      }
    : { action: 'delete', uninstall: installations };
};
