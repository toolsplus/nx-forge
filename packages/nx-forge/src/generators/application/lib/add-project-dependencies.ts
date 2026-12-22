import {
  addDependenciesToPackageJson,
  detectPackageManager,
  GeneratorCallback,
  logger,
  NX_VERSION,
  Tree,
} from '@nx/devkit';
import { acknowledgeBuildScripts } from '@nx/devkit/internal';
import {
  esbuildVersion,
  tsLibVersion,
  typesNodeVersion,
} from '@nx/js/internal';
import type { NormalizedOptions } from '../schema';

async function getLatestPackageVersion(
  pkg: string
): Promise<string | undefined> {
  try {
    const response = await fetch(`https://registry.npmjs.org/${pkg}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      logger.error(
        `Failed to fetch latest version of ${pkg}: ${response.status}`
      );
      return undefined;
    }
    const json = await response.json();
    return json?.['dist-tags']?.['latest'];
  } catch (error) {
    logger.error(`Failed to fetch latest version of ${pkg}: ${error}`);
    return undefined;
  }
}

export async function addProjectDependencies(
  tree: Tree,
  options: NormalizedOptions
): Promise<GeneratorCallback> {
  const bundlers = {
    webpack: {
      '@nx/webpack': NX_VERSION,
    },
    esbuild: {
      '@nx/esbuild': NX_VERSION,
      esbuild: esbuildVersion,
    },
  } as const;

  if (options.bundler === 'esbuild') {
    // esbuild's install script only validates the prebuilt binary that ships as
    // an optional dependency.
    acknowledgeBuildScripts(tree, detectPackageManager(tree.root), {
      esbuild: false,
    });
  }

  const latestForgeApiVersion = await getLatestPackageVersion('@forge/api');
  const latestForgeResolverVersion = await getLatestPackageVersion(
    '@forge/resolver'
  );

  if (!latestForgeApiVersion) {
    logger.warn(
      `Failed to fetch latest version of @forge/api. Using 'latest' tag as version`
    );
  }

  if (!latestForgeResolverVersion) {
    logger.warn(
      `Failed to fetch latest version of @forge/resolver. Using 'latest' tag as version`
    );
  }
  const forgeDependencies = {
    '@forge/api': latestForgeApiVersion ?? 'latest',
    '@forge/resolver': latestForgeResolverVersion ?? 'latest',
  };

  return addDependenciesToPackageJson(
    tree,
    {
      ...forgeDependencies,
      tslib: tsLibVersion,
    },
    {
      ...bundlers[options.bundler],
      '@types/node': typesNodeVersion,
    },
    undefined,
    // Keep the versions of dependencies that the workspace already uses.
    true
  );
}
