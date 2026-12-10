import { existsSync } from 'fs';
import { join, resolve } from 'path';
import { logger } from '@nx/devkit';
import { ManifestSchema, Resources } from '@forge/manifest';
import { NormalizedOptions } from '../schema';
import {
  readManifestYml,
  writeManifestYml,
} from '../../../utils/forge/manifest-yml';
import {
  getResourceTypeIndex,
  HostedResourcesSchema,
  isResourceType,
  ResourceType,
  ResourceTypeIndex,
} from '../../../shared/manifest/util-manifest';
import {
  hasManualBundlingConfiguration,
  MANUAL_BUNDLING_CONFIGURATION,
} from '../../../shared/manifest/packaging';

const UI_KIT_MIGRATION_GUIDE_URL =
  'https://toolsplus.github.io/nx-forge/guides/migrating-ui-kit-projects';

type Options = Pick<NormalizedOptions, 'root' | 'outputPath'> & {
  resourcePath: string;
};

export async function patchManifestYml(options: Options) {
  const absoluteOutputPath = resolve(options.root, options.outputPath);
  // A file path, not a config value: joinPathFragments would drop the Windows
  // drive letter.
  const manifestPath = join(absoluteOutputPath, 'manifest.yml');

  logger.info(`Patching ${manifestPath}...`);

  const manifestSchema = await readManifestYml(manifestPath, {
    interpolate: false,
  });

  const patchedManifest = patchManifestInternal(
    absoluteOutputPath,
    manifestSchema,
    options
  );

  writeManifestYml(manifestPath, patchedManifest);

  logger.info(`Done patching ${manifestPath}.`);
}

function patchManifestInternal(
  absoluteOutputPath: string,
  manifestSchema: ManifestSchema,
  options: Options
): ManifestSchema {
  const resources: Resources = manifestSchema.resources || [];
  const uiResources = resources.filter(
    isResourceType(manifestSchema, ['ui-kit', 'custom-ui'])
  );
  const staticResources = resources.filter(
    isResourceType(manifestSchema, ['static'])
  );

  const resourceTypeIndex: ResourceTypeIndex =
    getResourceTypeIndex(manifestSchema);
  return {
    ...manifestSchema,
    resources: [
      ...uiResources.map((r) =>
        patchResource(
          options.resourcePath,
          r,
          absoluteOutputPath,
          resourceTypeIndex[r.key]
        )
      ),
      ...staticResources,
    ],
  };
}

function getVerifiedResourcePath(
  resourcePath: string,
  resourceType: ResourceType,
  resource: HostedResourcesSchema,
  absoluteOutputPath: string
): string {
  const resourceProjectName = resource.path;
  // Paths in the manifest use forward slashes on every platform.
  const relativeResourcePath = `${resourcePath}/${resourceProjectName}`;
  const absoluteResourcePath = join(absoluteOutputPath, relativeResourcePath);

  if (!existsSync(absoluteResourcePath)) {
    throw new Error(
      `Failed to patch resource with key '${resource.key}': No resource artifacts found in ${absoluteOutputPath}. Did you forget to build the resource?`
    );
  }

  if (resourceType === 'custom-ui') {
    logger.info(`Detected resource '${resource.key}' as Custom UI dependency`);
    return relativeResourcePath;
  }

  logger.info(`Detected resource '${resource.key}' as UI Kit dependency`);

  if (hasManualBundlingConfiguration(resource)) {
    verifyUiKitHtmlEntryPoint(resource, absoluteResourcePath);
    return relativeResourcePath;
  }

  logger.warn(
    [
      `UI Kit resource '${resource.key}' has no manual bundling configuration, so the Forge CLI bundles its build output a second time.`,
      `This is deprecated and stops working in the next major version of nx-forge.`,
      `To migrate, make the build output meet the build contract and add 'bundler: ${MANUAL_BUNDLING_CONFIGURATION.bundler}' to the resource: ${UI_KIT_MIGRATION_GUIDE_URL}`,
    ].join(' ')
  );

  const acceptedUiKitEntryPoints = [
    'index.js',
    'index.jsx',
    'main.js',
    'main.jsx',
  ];

  const entryPointFile = acceptedUiKitEntryPoints.find((entryPointFile) =>
    existsSync(join(absoluteResourcePath, entryPointFile))
  );

  if (entryPointFile) {
    return `${relativeResourcePath}/${entryPointFile}`;
  }

  throw new Error(
    `Failed to patch resource with key '${
      resource.key
    }': Could not find entry point file in ${absoluteResourcePath}. Make sure the UI Kit build produces a files with one of these names: [${acceptedUiKitEntryPoints.join(
      ','
    )}]`
  );
}

/**
 * Fails if the build output of a UI Kit resource with the manual bundling
 * configuration has no `index.html`, which the Forge CLI would only report at
 * `forge deploy`. A resource with an `entry` map has one HTML file per entry
 * key, and the Forge CLI validates those.
 */
function verifyUiKitHtmlEntryPoint(
  resource: HostedResourcesSchema,
  absoluteResourcePath: string
): void {
  if (
    resource.entry !== undefined ||
    existsSync(join(absoluteResourcePath, 'index.html'))
  ) {
    return;
  }

  throw new Error(
    `Failed to patch resource with key '${resource.key}': The build output in ${absoluteResourcePath} has no index.html. A UI Kit resource with the manual bundling configuration must be built to an index.html that loads its scripts with relative paths. See ${UI_KIT_MIGRATION_GUIDE_URL}`
  );
}

function patchResource(
  resourcePath: string,
  resource: HostedResourcesSchema,
  absoluteOutputPath: string,
  resourceType: ResourceType
): HostedResourcesSchema {
  logger.info(`Patching resource with key '${resource.key}'...`);

  const verifiedResourcePath = getVerifiedResourcePath(
    resourcePath,
    resourceType,
    resource,
    absoluteOutputPath
  );

  return {
    ...resource,
    path: verifiedResourcePath,
  };
}
