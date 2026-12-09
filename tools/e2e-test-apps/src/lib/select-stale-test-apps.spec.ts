import {
  App,
  AppInstallation,
  planAppCleanup,
  selectStaleTestApps,
} from './select-stale-test-apps';

const HOUR_MS = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 8, 12);
const E2E_SPACE = 'e2e-space';
const criteria = { developerSpaceId: E2E_SPACE, maxAgeHours: 24, now: NOW };

const createdHoursAgo = (hours: number) => String(NOW - hours * HOUR_MS);

const app = (overrides: Partial<App> = {}): App => ({
  id: 'ari:cloud:ecosystem::app/1',
  name: 'nx-forge-test-app-1796714714313-abc',
  developerSpaceId: E2E_SPACE,
  createdAt: createdHoursAgo(48),
  ...overrides,
});

describe('selectStaleTestApps', () => {
  it('selects an old test app in the configured Developer Space', () => {
    const testApp = app();

    expect(selectStaleTestApps([testApp], criteria)).toEqual({
      stale: [testApp],
      skipped: [],
    });
  });

  it('selects an old test app that is not assigned to a Developer Space', () => {
    const unassigned = app({ developerSpaceId: null });

    expect(selectStaleTestApps([unassigned], criteria).stale).toEqual([
      unassigned,
    ]);
  });

  it('never touches an app whose name does not start with the test app prefix', () => {
    const apps = [
      app({ name: 'my-production-app' }),
      app({ name: 'prefix-nx-forge-test-app-1' }),
    ];

    expect(selectStaleTestApps(apps, criteria)).toEqual({
      stale: [],
      skipped: [],
    });
  });

  it('skips a test app in another Developer Space', () => {
    const otherSpace = app({ developerSpaceId: 'other-space' });

    expect(selectStaleTestApps([otherSpace], criteria)).toEqual({
      stale: [],
      skipped: [
        { app: otherSpace, reason: 'in another Developer Space (other-space)' },
      ],
    });
  });

  it('skips a test app that is not older than the threshold', () => {
    const recent = app({ createdAt: createdHoursAgo(2) });
    const atThreshold = app({ createdAt: createdHoursAgo(24) });

    expect(selectStaleTestApps([recent, atThreshold], criteria)).toEqual({
      stale: [],
      skipped: [
        { app: recent, reason: 'created 2.0h ago, not older than 24h' },
        { app: atThreshold, reason: 'created 24.0h ago, not older than 24h' },
      ],
    });
  });

  it('applies a configured threshold', () => {
    const sixHoursOld = app({ createdAt: createdHoursAgo(6) });

    expect(
      selectStaleTestApps([sixHoursOld], { ...criteria, maxAgeHours: 4 }).stale
    ).toEqual([sixHoursOld]);
  });

  it('never selects a test app without a readable creation time', () => {
    const apps = [app({ createdAt: '' }), app({ createdAt: 'yesterday' })];

    expect(selectStaleTestApps(apps, criteria).stale).toEqual([]);
  });
});

describe('planAppCleanup', () => {
  const e2eSite = 'ari:cloud:jira::site/e2e-cloud-id';
  const installation = (
    overrides: Partial<AppInstallation> = {}
  ): AppInstallation => ({
    id: 'installation-1',
    installationContext: e2eSite,
    appEnvironment: { key: 'default' },
    ...overrides,
  });

  it('deletes an app without installations', () => {
    expect(planAppCleanup([], e2eSite)).toEqual({
      action: 'delete',
      uninstall: [],
    });
  });

  it('uninstalls the installations on the E2E site before deleting', () => {
    const installations = [
      installation(),
      installation({ id: 'installation-2' }),
    ];

    expect(planAppCleanup(installations, e2eSite)).toEqual({
      action: 'delete',
      uninstall: installations,
    });
  });

  it('skips an app that is also installed on another site', () => {
    const installations = [
      installation(),
      installation({ installationContext: 'ari:cloud:jira::site/other' }),
    ];

    expect(planAppCleanup(installations, e2eSite)).toEqual({
      action: 'skip',
      reason: 'installed on another site (ari:cloud:jira::site/other)',
    });
  });
});
