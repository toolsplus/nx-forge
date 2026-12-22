import {
  addProjectConfiguration,
  joinPathFragments,
  ProjectConfiguration,
  TargetConfiguration,
  Tree,
  writeJson,
} from '@nx/devkit';
import { NormalizedOptions } from '../schema';
import { addBuildTargetDefaults, type PackageJson } from '@nx/devkit/internal';
import { TS_SOLUTION_SETUP_TSCONFIG_INPUT } from '@nx/js/internal';
import { BUNDLE_DIRECTORY } from '../../../shared/forge-output-path';

function getEsBuildConfig(
  project: ProjectConfiguration,
  options: NormalizedOptions
): TargetConfiguration {
  return {
    executor: '@nx/esbuild:esbuild',
    outputs: ['{options.outputPath}'],
    defaultConfiguration: 'production',
    options: {
      platform: 'node',
      outputPath: joinPathFragments(options.outputPath, BUNDLE_DIRECTORY),
      // Use CJS for Node apps for widest compatibility.
      format: ['cjs'],
      bundle: true,
      // Forge ships the bundle as it is, so it must include all dependencies
      // except Node built-ins.
      thirdParty: true,
      main: joinPathFragments(
        project.sourceRoot ?? '',
        'index' + (options.js ? '.js' : '.ts')
      ),
      outputFileName: 'index.js',
      tsConfig: joinPathFragments(options.appProjectRoot, 'tsconfig.app.json'),
      assets: [joinPathFragments(project.sourceRoot ?? '', 'assets')],
      generatePackageJson: false,
      // Declarations from the build would make `typecheck` skip emitting its own.
      ...(options.isUsingTsSolutionConfig && { declaration: false }),
      esbuildOptions: {
        sourcemap: true,
        // Generate CJS files as .js so imports can be './foo' rather than './foo.cjs'.
        outExtension: { '.js': '.js' },
        // The Forge runtime does not set NODE_ENV.
        define: { 'process.env.NODE_ENV': '"production"' },
      },
    },
    configurations: {
      development: {},
      // Unlike the @nx/node app, keep the source map and NODE_ENV of the base
      // options in production. Configuration esbuildOptions would replace them.
      production: {},
    },
  };
}

/**
 * Generate the new Forge app project in the workspace and configure
 * available targets.
 */
export function addProject(tree: Tree, options: NormalizedOptions) {
  const project: ProjectConfiguration = {
    root: options.appProjectRoot,
    sourceRoot: joinPathFragments(options.appProjectRoot, 'src'),
    projectType: 'application',
    tags: options.parsedTags,
  };

  if (options.bundler === 'esbuild') {
    addBuildTargetDefaults(tree, '@nx/esbuild:esbuild', 'build', [
      TS_SOLUTION_SETUP_TSCONFIG_INPUT,
      // The bundle contains the build output of workspace libraries.
      { dependentTasksOutputFiles: '**/*', transitive: true },
    ]);
  }

  const targets: ProjectConfiguration['targets'] =
    options.bundler === 'esbuild'
      ? { build: getEsBuildConfig(project, options) }
      : {};

  const packageJson: PackageJson = {
    name: options.importPath,
    version: '0.0.1',
    private: true,
    dependencies: {},
  };

  if (!options.useProjectJson) {
    packageJson.nx = {
      name: options.name !== options.importPath ? options.name : undefined,
      targets,
      tags: project.tags?.length ? project.tags : undefined,
    };
  } else {
    addProjectConfiguration(tree, options.name, { ...project, targets });
  }

  if (options.isUsingTsSolutionConfig) {
    writeJson(
      tree,
      joinPathFragments(options.appProjectRoot, 'package.json'),
      packageJson
    );
  }
}
