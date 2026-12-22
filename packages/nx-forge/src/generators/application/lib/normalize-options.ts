import { Tree } from '@nx/devkit';
import type { ApplicationGeneratorOptions, NormalizedOptions } from '../schema';
import { determineProjectNameAndRootOptions } from '@nx/devkit/internal';
import {
  isUsingTsSolutionSetup,
  shouldConfigureTsSolutionSetup,
} from '@nx/js/internal';
import { getForgeOutputPath } from '../../../shared/forge-output-path';

export async function normalizeOptions(
  tree: Tree,
  options: ApplicationGeneratorOptions
): Promise<NormalizedOptions> {
  const {
    projectName,
    projectRoot: appProjectRoot,
    importPath,
  } = await determineProjectNameAndRootOptions(tree, {
    name: options.name,
    projectType: 'application',
    directory: options.directory,
    rootProject: options.rootProject,
  });

  const parsedTags = options.tags
    ? options.tags.split(',').map((s) => s.trim())
    : [];

  const isUsingTsSolutionConfig =
    isUsingTsSolutionSetup(tree) || shouldConfigureTsSolutionSetup(tree);
  if (isUsingTsSolutionConfig && appProjectRoot === '.') {
    // The app package.json would replace the workspace package.json.
    throw new Error(
      'A Forge app cannot be generated at the root of a TypeScript solution workspace. Generate it in a directory, for example apps/my-forge-app.'
    );
  }
  if (!isUsingTsSolutionConfig && options.useProjectJson === false) {
    // Nx reads the `nx` section only from the package.json of a workspace package.
    throw new Error(
      'A Forge app cannot be defined in package.json in a workspace that uses TypeScript path aliases. Remove the option --useProjectJson=false to define it in project.json.'
    );
  }
  const appProjectName =
    !isUsingTsSolutionConfig || options.name ? projectName : importPath;
  const useProjectJson = options.useProjectJson ?? !isUsingTsSolutionConfig;

  return {
    ...options,
    name: appProjectName,
    appProjectRoot,
    importPath,
    outputPath: getForgeOutputPath(appProjectRoot, isUsingTsSolutionConfig),
    parsedTags,
    bundler: options.bundler ?? 'webpack',
    linter: options.linter ?? 'eslint',
    unitTestRunner: options.unitTestRunner ?? 'jest',
    rootProject: appProjectRoot === '.',
    swcJest: options.swcJest ?? isUsingTsSolutionConfig,
    isUsingTsSolutionConfig,
    useProjectJson,
  };
}
