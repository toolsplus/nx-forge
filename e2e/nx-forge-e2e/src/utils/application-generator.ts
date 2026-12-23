import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { getPackageManagerCommand } from '@nx/devkit';
import { generateForgeApp } from './generate-forge-app';
import {
  formatCommandResult,
  runCommandAsync,
  runNxCommandAsync,
} from './async-commands';
import {
  getOutputDirectory,
  readJsonFile,
  readProjectConfiguration,
} from './project';
import {
  cleanupTestWorkspace,
  createTestWorkspace,
  TestWorkspaceOptions,
} from './test-workspace';

const describeDirectoryTree = (directory: string, depth = 0): string => {
  if (!existsSync(directory)) {
    return '(missing)';
  }

  const prefix = '  '.repeat(depth);
  const entries = readdirSync(directory).sort();

  return entries
    .map((entry) => {
      const entryPath = join(directory, entry);
      const isDirectory = statSync(entryPath).isDirectory();
      const label = `${prefix}${entry}${isDirectory ? '/' : ''}`;

      if (!isDirectory) {
        return label;
      }

      const childTree = describeDirectoryTree(entryPath, depth + 1);
      return childTree === '' ? label : `${label}\n${childTree}`;
    })
    .join('\n');
};

// Each workspace has its own spec file so that Jest runs them in parallel.
export const describeApplicationGenerator = (workspace: TestWorkspaceOptions) =>
  describe(`Forge application generator (${workspace.layout}, ${workspace.packageManager})`, () => {
    let workspaceDirectory: string;

    const expectBuildAndPackageOutput = async (projectRoot: string) => {
      const { name } = readProjectConfiguration(
        workspaceDirectory,
        projectRoot
      );
      const buildCommand = `run ${name}:build`;
      const buildResult = await runNxCommandAsync(buildCommand, {
        cwd: workspaceDirectory,
      });
      const outputDir = join(
        workspaceDirectory,
        getOutputDirectory(workspace.layout, projectRoot)
      );
      const indexJsPath = join(outputDir, 'functions', 'index.js');

      if (!existsSync(indexJsPath)) {
        throw new Error(
          [
            `Expected generated build output at ${indexJsPath}.`,
            formatCommandResult(`nx ${buildCommand}`, buildResult),
            `Output tree for ${outputDir}:\n${describeDirectoryTree(
              outputDir
            )}`,
          ].join('\n\n')
        );
      }

      expect(existsSync(join(outputDir, 'functions', 'main.js'))).toBe(false);
      expect(existsSync(join(outputDir, 'functions', 'index.js.map'))).toBe(
        true
      );

      const packageCommand = `run ${name}:package`;
      const packageResult = await runNxCommandAsync(packageCommand, {
        cwd: workspaceDirectory,
      });
      const missingPackageFiles = ['manifest.yml'].filter(
        (file) => !existsSync(join(outputDir, file))
      );

      if (missingPackageFiles.length > 0) {
        throw new Error(
          [
            `Expected package output to include: ${missingPackageFiles.join(
              ', '
            )}.`,
            formatCommandResult(`nx ${packageCommand}`, packageResult),
            `Output tree for ${outputDir}:\n${describeDirectoryTree(
              outputDir
            )}`,
          ].join('\n\n')
        );
      }
      // A package.json with `"type": "module"` would make Node load the
      // CommonJS handlers as ES modules.
      expect(existsSync(join(outputDir, 'package.json'))).toBe(false);
      expect(existsSync(join(outputDir, 'functions', 'package.json'))).toBe(
        false
      );

      return indexJsPath;
    };

    beforeAll(() => {
      workspaceDirectory = createTestWorkspace(workspace);
    });

    afterAll(async () => {
      try {
        if (workspaceDirectory) {
          await runNxCommandAsync('reset', { cwd: workspaceDirectory });
        }
      } finally {
        cleanupTestWorkspace(workspaceDirectory);
      }
    });

    it('should generate a Forge app', async () => {
      const appName = await generateForgeApp({
        cwd: workspaceDirectory,
        directory: 'apps',
        options: '--bundler=webpack',
      });
      const appDirectory = join(workspaceDirectory, 'apps', appName);
      expect(existsSync(join(appDirectory, 'manifest.yml'))).toBe(true);
      expect(existsSync(join(appDirectory, 'webpack.config.js'))).toBe(true);
      expect(existsSync(join(appDirectory, 'src', 'index.ts'))).toBe(true);
      expect(existsSync(join(appDirectory, 'project.json'))).toBe(
        workspace.layout === 'classic'
      );
    });

    describe('--directory', () => {
      it('should generate a Forge app in the specified directory', async () => {
        const subdir = 'subdir';
        const appName = await generateForgeApp({
          cwd: workspaceDirectory,
          directory: subdir,
          options: `--bundler=webpack`,
        });

        expect(
          existsSync(join(workspaceDirectory, subdir, appName, 'manifest.yml'))
        ).toBe(true);
        expect(
          existsSync(
            join(workspaceDirectory, subdir, appName, 'webpack.config.js')
          )
        ).toBe(true);
        expect(
          existsSync(
            join(workspaceDirectory, subdir, appName, 'src', 'index.ts')
          )
        ).toBe(true);
      });
    });

    describe('--tags', () => {
      it('should generate a Forge app with tags added to the project', async () => {
        const appName = await generateForgeApp({
          cwd: workspaceDirectory,
          directory: 'apps',
          options: `--tags e2etag,e2ePackage`,
        });
        expect(
          readProjectConfiguration(workspaceDirectory, `apps/${appName}`).tags
        ).toEqual(['e2etag', 'e2ePackage']);
      });
    });

    it('should create expected output with inferred webpack plugin', async () => {
      const appName = await generateForgeApp({
        cwd: workspaceDirectory,
        directory: 'apps',
        options: '--bundler=webpack',
      });
      const projectRoot = `apps/${appName}`;
      expect(
        readFileSync(
          join(workspaceDirectory, projectRoot, 'webpack.config.js'),
          'utf8'
        )
      ).toContain('NxAppWebpackPlugin');
      const project = readProjectConfiguration(workspaceDirectory, projectRoot);
      expect(project.targets?.build).toBeUndefined();

      await expectBuildAndPackageOutput(projectRoot);
      await runNxCommandAsync(`run ${project.name}:lint`, {
        cwd: workspaceDirectory,
      });
      await runNxCommandAsync(`run ${project.name}:test`, {
        cwd: workspaceDirectory,
      });
    });

    it('should fail to package an app whose build leaves an npm dependency external', async () => {
      const appName = await generateForgeApp({
        cwd: workspaceDirectory,
        directory: 'apps',
        options: '--bundler=webpack',
      });
      const projectRoot = `apps/${appName}`;
      const { name } = readProjectConfiguration(
        workspaceDirectory,
        projectRoot
      );
      const webpackConfigPath = join(
        workspaceDirectory,
        projectRoot,
        'webpack.config.js'
      );
      writeFileSync(
        webpackConfigPath,
        readFileSync(webpackConfigPath, 'utf8').replace(
          `externalDependencies: 'none'`,
          `externalDependencies: 'all'`
        )
      );

      await runNxCommandAsync(`run ${name}:build`, {
        cwd: workspaceDirectory,
      });
      const packageResult = await runNxCommandAsync(
        `run ${name}:package --output-style=static`,
        {
          cwd: workspaceDirectory,
          silenceError: true,
        }
      );

      expect(packageResult.exitCode).not.toBe(0);
      expect(`${packageResult.stdout}\n${packageResult.stderr}`).toContain(
        '@forge/resolver (index.js)'
      );
    });

    it('should set up vitest with --unitTestRunner=vitest', async () => {
      const appName = await generateForgeApp({
        cwd: workspaceDirectory,
        directory: 'apps',
        options: '--unitTestRunner=vitest',
      });
      const projectRoot = `apps/${appName}`;
      const appDirectory = join(workspaceDirectory, projectRoot);
      expect(existsSync(join(appDirectory, 'vitest.config.mts'))).toBe(true);
      expect(existsSync(join(appDirectory, 'jest.config.cts'))).toBe(false);
      writeFileSync(
        join(appDirectory, 'src', 'index.spec.ts'),
        `import { expect, it } from 'vitest';\n\nit('runs', () => {\n  expect(1 + 1).toBe(2);\n});\n`
      );

      const testResult = await runNxCommandAsync(
        `run ${
          readProjectConfiguration(workspaceDirectory, projectRoot).name
        }:test --output-style=static`,
        { cwd: workspaceDirectory }
      );
      expect(testResult.stdout).toMatch(/1 passed/);
      await expectBuildAndPackageOutput(projectRoot);
    });

    it.each(['webpack', 'esbuild'])(
      'should bundle a workspace library with %s',
      async (bundler) => {
        const libraryRoot = `libs/${bundler}-library`;
        await runNxCommandAsync(
          `generate @nx/js:library ${libraryRoot} --bundler=tsc --linter=none --unitTestRunner=none --no-interactive`,
          { cwd: workspaceDirectory }
        );
        const libraryName = readJsonFile<{ name: string }>(
          join(workspaceDirectory, libraryRoot, 'package.json')
        ).name;
        const libraryMessage = `nx-forge e2e ${bundler} library`;
        writeFileSync(
          join(workspaceDirectory, libraryRoot, 'src', 'index.ts'),
          `export const libraryMessage = (): string => '${libraryMessage}';\n`
        );

        const appName = await generateForgeApp({
          cwd: workspaceDirectory,
          directory: 'apps',
          options: `--bundler=${bundler}`,
        });
        const projectRoot = `apps/${appName}`;
        writeFileSync(
          join(workspaceDirectory, projectRoot, 'src', 'index.ts'),
          [
            `import Resolver from '@forge/resolver';`,
            `import { libraryMessage } from '${libraryName}';`,
            ``,
            `const resolver = new Resolver();`,
            `resolver.define('message', () => libraryMessage());`,
            ``,
            `export const handler = resolver.getDefinitions();`,
            ``,
          ].join('\n')
        );

        if (workspace.layout === 'ts-solution') {
          const appPackageJsonPath = join(
            workspaceDirectory,
            projectRoot,
            'package.json'
          );
          const appPackageJson = readJsonFile<{
            dependencies?: Record<string, string>;
          }>(appPackageJsonPath);
          writeFileSync(
            appPackageJsonPath,
            JSON.stringify(
              {
                ...appPackageJson,
                dependencies: {
                  ...appPackageJson.dependencies,
                  [libraryName]:
                    workspace.packageManager === 'pnpm' ? 'workspace:*' : '*',
                },
              },
              null,
              2
            )
          );
          // The install command of Nx does not freeze the lockfile in CI.
          await runCommandAsync(
            getPackageManagerCommand(workspace.packageManager).install,
            { cwd: workspaceDirectory }
          );
          await runNxCommandAsync('sync', { cwd: workspaceDirectory });
        }

        const functionsSourceDirectory = join(
          workspaceDirectory,
          projectRoot,
          'src',
          'functions'
        );
        const helperSpecPath = join(functionsSourceDirectory, 'helper.spec.ts');
        const helperSpec = `import { helper } from './helper.js';\n\nit('helps', () => {\n  expect(helper()).toBe('help');\n});\n`;
        if (workspace.layout === 'ts-solution') {
          // Shares its name with the folder of the bundle, which the build owns.
          mkdirSync(functionsSourceDirectory);
          writeFileSync(
            join(functionsSourceDirectory, 'helper.ts'),
            `export const helper = (): string => 'help';\n`
          );
          writeFileSync(helperSpecPath, helperSpec);
        }

        const indexJsPath = await expectBuildAndPackageOutput(projectRoot);
        expect(readFileSync(indexJsPath, 'utf8')).toContain(libraryMessage);

        const { name } = readProjectConfiguration(
          workspaceDirectory,
          projectRoot
        );
        if (workspace.layout === 'ts-solution') {
          // Fails if the build makes typecheck skip the declarations it needs.
          await runNxCommandAsync(
            `run ${name}:typecheck --output-style=static`,
            {
              cwd: workspaceDirectory,
            }
          );
        }

        // Nx restores the bundle of the previous build from its cache.
        rmSync(indexJsPath);
        await runNxCommandAsync(`run ${name}:build`, {
          cwd: workspaceDirectory,
        });
        expect(existsSync(indexJsPath)).toBe(true);

        if (workspace.layout === 'ts-solution') {
          // Fails if the build deletes declarations that typecheck emitted.
          writeFileSync(helperSpecPath, `${helperSpec}// changed\n`);
          await runNxCommandAsync(
            `run ${name}:typecheck --output-style=static`,
            {
              cwd: workspaceDirectory,
            }
          );
        }
      }
    );
  });
