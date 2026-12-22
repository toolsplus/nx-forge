import { readdirSync } from 'fs';
import { dirname, join } from 'path';
import {
  CreateNodesContext,
  createNodesFromFiles,
  CreateNodes,
  CreateNodesResult,
  detectPackageManager,
  getPackageManagerCommand,
  ProjectConfiguration,
  TargetConfiguration,
} from '@nx/devkit';
import {
  addBuildAndWatchDepsTargets,
  isUsingTsSolutionSetup,
} from '@nx/js/internal';
import { getRegisterConfig } from '../shared/targets/get-register-config';
import { getTunnelConfig } from '../shared/targets/get-tunnel-config';
import { getDeployConfig } from '../shared/targets/get-deploy-config';
import { getForgeCliConfig } from '../shared/targets/get-forge-cli-config';
import { getPackageConfig } from '../shared/targets/get-package-config';
import { getForgeOutputPath } from '../shared/forge-output-path';

const buildForgeProjectTargets = (
  projectRoot: string,
  workspaceRoot: string,
  isUsingTsSolutionConfig: boolean,
  pmc: ReturnType<typeof getPackageManagerCommand>
): ProjectConfiguration['targets'] => {
  const outputPath = `{workspaceRoot}/${getForgeOutputPath(
    projectRoot,
    isUsingTsSolutionConfig
  )}`;

  const targets: Record<string, TargetConfiguration> = {
    register: getRegisterConfig({ outputPath }),
    package: getPackageConfig({ outputPath }),
    tunnel: {
      ...getTunnelConfig({ outputPath }),
      // The tunnel executor runs the app build without its dependencies.
      ...(isUsingTsSolutionConfig && { dependsOn: ['^build'] }),
    },
    deploy: getDeployConfig({ outputPath }),
    forge: getForgeCliConfig({ outputPath }),
  };

  if (isUsingTsSolutionConfig) {
    addBuildAndWatchDepsTargets(workspaceRoot, projectRoot, targets, {}, pmc);
  }

  return targets;
};

const forgeManifestGlob = '**/manifest.yml';

export const createNodesV2: CreateNodes = [
  forgeManifestGlob,
  (manifestFilePaths, options, context) => {
    const isUsingTsSolutionConfig = isUsingTsSolutionSetup();
    const pmc = getPackageManagerCommand(
      detectPackageManager(context.workspaceRoot)
    );
    return createNodesFromFiles(
      (manifestFile, options, context) =>
        createNodesInternal(
          manifestFile,
          context,
          isUsingTsSolutionConfig,
          pmc
        ),
      manifestFilePaths,
      options,
      context
    );
  },
];

function createNodesInternal(
  manifestFilePath: string,
  context: CreateNodesContext,
  isUsingTsSolutionConfig: boolean,
  pmc: ReturnType<typeof getPackageManagerCommand>
): CreateNodesResult {
  const projectRoot = dirname(manifestFilePath);

  // Do not create a project if package.json and project.json isn't there.
  const siblingFiles = readdirSync(join(context.workspaceRoot, projectRoot));
  if (
    !siblingFiles.includes('project.json') &&
    !siblingFiles.includes('package.json')
  ) {
    return {};
  }

  return {
    projects: {
      [projectRoot]: {
        root: projectRoot,
        projectType: 'application',
        targets: buildForgeProjectTargets(
          projectRoot,
          context.workspaceRoot,
          isUsingTsSolutionConfig,
          pmc
        ),
      },
    },
  };
}
