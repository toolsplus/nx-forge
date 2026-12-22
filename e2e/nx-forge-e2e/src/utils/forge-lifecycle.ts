import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GraphQLClient } from 'graphql-request';
import { load } from 'js-yaml';
import { generateForgeApp } from './generate-forge-app';
import {
  CLEANUP_REGISTERED_FORGE_APP_TIMEOUT_MS,
  cleanupRegisteredForgeApp,
} from './cleanup-registered-forge-app';
import {
  Credentials,
  ForgeInstallationContext,
  getCredentials,
  getDeveloperSpaceId,
  getForgeInstallationContext,
} from './config';
import { createClient } from './atlassian-graphql-client';
import type { CommandResult } from './async-commands';
import {
  formatCommandFailure,
  runForgeCommandAsync,
  runNxCommandAsync,
} from './async-commands';
import { getOutputDirectory, readProjectConfiguration } from './project';
import {
  cleanupTestWorkspace,
  createTestWorkspace,
  TestWorkspaceOptions,
} from './test-workspace';
import {
  addWebTrigger,
  invokeWebTrigger,
  parseWebTriggerUrl,
  WEB_TRIGGER_KEY,
  WEB_TRIGGER_RESPONSE_BODY,
} from './web-trigger';
import { addUiKitResource, UI_KIT_RESOURCE_KEY } from './ui-kit-resource';
import stripAnsi = require('strip-ansi');

const forgeLifecycleTestTimeoutMs = 8 * 60 * 1000;

/**
 * Cleaning up the registered app has its own timeout, so a slow uninstall on
 * Atlassian's side cannot fail the lifecycle test. The extra minute covers
 * resetting Nx and removing the test workspace.
 */
const forgeLifecycleCleanupTimeoutMs =
  CLEANUP_REGISTERED_FORGE_APP_TIMEOUT_MS + 60 * 1000;

/**
 * The notice that the Forge CLI prints on stderr when a newer version is out.
 * It cannot be turned off, and it says nothing about the command.
 */
const FORGE_CLI_UPDATE_NOTICE =
  /^Warning: Your version of Forge CLI is out of date\..*\r?\n(?:Run npm install -g @forge\/cli@latest to update from version \S+ to \S+\.(?:\r?\n|$))?/gm;

/**
 * The warning that the Forge CLI prints on stderr, from version 16, for an app
 * whose Developer Space has no Marketplace entitlement yet. It is about the
 * Atlassian account, not the command, and only a Marketplace admin can clear it.
 */
const DEVELOPER_SPACE_SETUP_WARNING =
  /^Warning: Marketplace admin action required: Complete the Developer Space setup to avoid functionality limits\.(?:\r?\n|$)/gm;

const normalizeCommandResult = (result: CommandResult): CommandResult => ({
  ...result,
  stdout: stripAnsi(result.stdout),
  stderr: stripAnsi(result.stderr)
    .replace(FORGE_CLI_UPDATE_NOTICE, '')
    .replace(DEVELOPER_SPACE_SETUP_WARNING, ''),
});

const expectCliCommand = ({
  command,
  result,
  stdout,
  allowStderr = false,
}: {
  command: string;
  result: CommandResult;
  stdout?: string | RegExp;
  allowStderr?: boolean;
}) => {
  const normalizedResult = normalizeCommandResult(result);
  const failures: string[] = [];

  if (normalizedResult.exitCode !== 0) {
    failures.push(
      `Expected exit code 0, got ${String(normalizedResult.exitCode)}.`
    );
  }

  if (!allowStderr && normalizedResult.stderr.trim() !== '') {
    failures.push('Expected stderr to be empty.');
  }

  if (typeof stdout === 'string' && !normalizedResult.stdout.includes(stdout)) {
    failures.push(`Expected stdout to contain: ${stdout}`);
  } else if (
    stdout instanceof RegExp &&
    !stdout.test(normalizedResult.stdout)
  ) {
    failures.push(`Expected stdout to match: ${stdout.toString()}`);
  }

  if (failures.length > 0) {
    throw new Error(
      formatCommandFailure(command, normalizedResult, failures.join('\n'))
    );
  }
};

/**
 * Runs a Forge app built with the given bundler through its whole lifecycle
 * against Atlassian. Each bundler has its own spec file so that Jest runs them
 * in parallel.
 */
export const describeForgeLifecycle = (
  bundler: 'webpack' | 'esbuild',
  workspace: TestWorkspaceOptions
) =>
  describe(`Forge lifecycle (${bundler}, ${workspace.layout}, ${workspace.packageManager})`, () => {
    // initialize before all tests
    let workspaceDirectory: string;
    let developerCredentials: Credentials;
    let apiClient: GraphQLClient;
    let installationContext: ForgeInstallationContext;
    let developerSpaceId: string;
    let registeredApp: { appDirectory: string; appId: string } | undefined;

    beforeAll(async () => {
      workspaceDirectory = createTestWorkspace(workspace);
      developerCredentials = getCredentials();
      apiClient = createClient(developerCredentials);
      installationContext = getForgeInstallationContext();
      developerSpaceId = getDeveloperSpaceId();

      // Initialize the Forge CLI, otherwise commands may fail due to expected interactive input
      const forgeSettingsCommand =
        'settings set usage-analytics false --non-interactive';
      const forgeSettingsResult = await runForgeCommandAsync(
        forgeSettingsCommand,
        {
          cwd: workspaceDirectory,
          silenceError: true,
        }
      );
      expectCliCommand({
        command: `forge ${forgeSettingsCommand}`,
        result: forgeSettingsResult,
        allowStderr: true,
      });
    });

    afterAll(async () => {
      try {
        if (registeredApp) {
          await cleanupRegisteredForgeApp({
            ...registeredApp,
            apiClient,
            installationContext,
          });
        }
        if (workspaceDirectory) {
          await runNxCommandAsync('reset', { cwd: workspaceDirectory });
        }
      } finally {
        cleanupTestWorkspace(workspaceDirectory);
      }
    }, forgeLifecycleCleanupTimeoutMs);

    it(
      `should generate, build, package, register, deploy, install and invoke a Forge app built with ${bundler} that has a prebuilt UI Kit resource`,
      async () => {
        const appName = await generateForgeApp({
          cwd: workspaceDirectory,
          directory: 'apps',
          options: `--bundler=${bundler}`,
        });
        const projectRoot = `apps/${appName}`;
        const { name: projectName } = readProjectConfiguration(
          workspaceDirectory,
          projectRoot
        );
        const artifactDirectory = join(
          workspaceDirectory,
          getOutputDirectory(workspace.layout, projectRoot)
        );
        addWebTrigger(join(workspaceDirectory, projectRoot));
        const uiKitProjectName = addUiKitResource({
          workspaceDirectory,
          layout: workspace.layout,
          appRoot: projectRoot,
          product: installationContext.product,
        });

        // Build

        const buildCommand = `run ${projectName}:build`;
        const nxBuildResult = await runNxCommandAsync(buildCommand, {
          cwd: workspaceDirectory,
          silenceError: true,
        });
        expectCliCommand({
          command: `nx ${buildCommand}`,
          result: nxBuildResult,
          stdout: 'Successfully ran target build for project',
        });

        // Package

        const packageCommand = `run ${projectName}:package`;
        const nxPackageResult = await runNxCommandAsync(packageCommand, {
          cwd: workspaceDirectory,
          silenceError: true,
        });
        expectCliCommand({
          command: `nx ${packageCommand}`,
          result: nxPackageResult,
          stdout: 'Successfully ran target package for project',
        });

        // The UI Kit resource with the manual bundling configuration is
        // packaged as its build output directory.
        const packagedManifest = load(
          readFileSync(join(artifactDirectory, 'manifest.yml'), 'utf8')
        ) as { resources: Record<string, unknown>[] };
        expect(packagedManifest.resources).toContainEqual({
          key: UI_KIT_RESOURCE_KEY,
          path: `resources/${uiKitProjectName}`,
          bundler: 'manual@2026',
        });
        expect(
          existsSync(
            join(artifactDirectory, 'resources', uiKitProjectName, 'index.html')
          )
        ).toBe(true);

        // Register

        const unregisteredOutputManifestContent = readFileSync(
          join(artifactDirectory, 'manifest.yml'),
          'utf8'
        );
        expect(unregisteredOutputManifestContent).toContain(
          'ari:cloud:ecosystem::app/to-be-generated'
        );

        // The scheduled cleanup finds leftover apps by this name.
        const registerCommand = `run ${projectName}:register --appName=${appName} --accept-terms --no-interactive --developer-space-id ${developerSpaceId}`;
        const nxRegisterResult = await runNxCommandAsync(registerCommand, {
          cwd: workspaceDirectory,
          silenceError: true,
        });

        // ari:cloud:ecosystem::app/<uuid>
        const registeredAppIdRegex =
          /ari:cloud:ecosystem::app\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

        // Forge CLI writes the app ID to the output manifest as soon as it
        // registers the app. Read it before checking the command, so the
        // cleanup also removes the app if a later step of the command fails.
        const registeredOutputManifestContent = readFileSync(
          join(artifactDirectory, 'manifest.yml'),
          'utf8'
        );
        const [registeredAppId] =
          registeredOutputManifestContent.match(registeredAppIdRegex) ?? [];
        if (registeredAppId) {
          registeredApp = {
            appDirectory: artifactDirectory,
            appId: registeredAppId,
          };
        }

        expectCliCommand({
          command: `nx ${registerCommand}`,
          result: nxRegisterResult,
          stdout: 'Forge app registered',
        });
        expect(registeredAppId).not.toBeNull();
        expect(registeredAppId).toBeDefined();
        expect(registeredAppId).not.toEqual('');

        const projectManifestContent = readFileSync(
          join(workspaceDirectory, projectRoot, 'manifest.yml'),
          'utf8'
        );
        expect(projectManifestContent).toContain(registeredAppId);

        // Deploy

        // Run with `--no-verify` because the generated blank app template causes linting errors.
        const deployCommand = `run ${projectName}:deploy --no-verify --no-interactive`;
        const nxDeployResult = await runNxCommandAsync(deployCommand, {
          cwd: workspaceDirectory,
          silenceError: true,
        });
        expectCliCommand({
          command: `nx ${deployCommand}`,
          result: nxDeployResult,
          stdout: 'Forge app deployed',
        });

        // Install using Forge CLI

        const installCommand = `install --product=${installationContext.product} --site=${installationContext.siteUrl} --environment ${installationContext.environment} --non-interactive`;
        const installResult = await runForgeCommandAsync(installCommand, {
          cwd: artifactDirectory,
          silenceError: true,
        });
        expectCliCommand({
          command: `forge ${installCommand}`,
          result: installResult,
          stdout: /Install.*complete/,
          // Forge CLI warns on stderr when it installs a development app on a
          // production site, which the e2e site is.
          allowStderr: true,
        });

        // Invoke a function through a web trigger

        const webTriggerCommand = `webtrigger create --functionKey ${WEB_TRIGGER_KEY} --product=${installationContext.product} --site=${installationContext.siteUrl} --environment ${installationContext.environment} --non-interactive`;
        const webTriggerResult = await runForgeCommandAsync(webTriggerCommand, {
          cwd: artifactDirectory,
          silenceError: true,
        });
        expectCliCommand({
          command: `forge ${webTriggerCommand}`,
          result: webTriggerResult,
          allowStderr: true,
        });
        const webTriggerUrl = parseWebTriggerUrl(
          stripAnsi(webTriggerResult.stdout)
        );
        expect(webTriggerUrl).toBeDefined();

        const webTriggerResponse = await invokeWebTrigger(webTriggerUrl ?? '');
        expect(webTriggerResponse).toEqual({
          status: 200,
          body: WEB_TRIGGER_RESPONSE_BODY,
        });
      },
      forgeLifecycleTestTimeoutMs
    );
  });
