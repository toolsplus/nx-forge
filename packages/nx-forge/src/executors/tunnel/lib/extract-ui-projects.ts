import { join } from 'node:path';
import { ExecutorContext } from '@nx/devkit';
import { Resources } from '@forge/manifest';
import { readManifestYml } from '../../../utils/forge/manifest-yml';
import {
  HostedResourcesSchema,
  isResourceType,
} from '../../../shared/manifest/util-manifest';
import { hasManualBundlingConfiguration } from '../../../shared/manifest/packaging';

type ResourceWithTunnelPort = HostedResourcesSchema & {
  tunnel: { port: number };
};

/**
 * Extracts the UI resources whose dev server the tunnel starts, and their
 * tunnel port:
 *
 *   - every Custom UI resource
 *   - every UI Kit resource with the manual bundling configuration and a
 *     tunnel port. `forge tunnel` forwards to that port instead of bundling
 *     the resource. Without a tunnel port, it serves the packaged build output
 *     as static files.
 *
 * @param context Executor context for this call
 * @returns UI project names and the tunnel port on which they are required to serve their dev server.
 */
export async function getUiProjects(
  context: ExecutorContext
): Promise<{ projectName: string; port: number }[]> {
  const projects = await extractVerifiedUIProjects(context);
  return projects.map((p) => ({
    projectName: p.path,
    port: p.tunnel.port,
  }));
}

/**
 * Extracts the UI projects whose dev server the tunnel starts from the
 * manifest.yml.
 *
 * This will assert that:
 *
 *   - the Nx workspace has a project configured for each UI project
 *   - each UI project has a 'serve' target
 *   - each Custom UI resource has a configured tunnel port in the Forge app's manifest.yml
 *
 * @param context Executor context for this call
 * @returns All configured and verified UI resources
 */
async function extractVerifiedUIProjects(
  context: ExecutorContext
): Promise<ResourceWithTunnelPort[]> {
  if (context.projectName === undefined) {
    throw new Error('No project name provided in executor context.');
  }

  const manifestPath = join(
    context.root,
    context.projectsConfigurations.projects[context.projectName].root,
    'manifest.yml'
  );
  const manifestSchema = await readManifestYml(manifestPath, {
    interpolate: false,
  });
  const resources: Resources = manifestSchema.resources ?? [];
  const customUIResources = resources
    .filter(isResourceType(manifestSchema, ['custom-ui']))
    .map(verifyUIDependency(context, 'Custom UI'));
  const uiKitResources = resources
    .filter(isResourceType(manifestSchema, ['ui-kit']))
    .filter((r) => hasManualBundlingConfiguration(r) && r.tunnel !== undefined)
    .map(verifyUIDependency(context, 'UI Kit'));

  return [...customUIResources, ...uiKitResources];
}

const verifyUIDependency =
  (context: ExecutorContext, uiType: 'Custom UI' | 'UI Kit') =>
  (resource: HostedResourcesSchema): ResourceWithTunnelPort => {
    const uiProjectName = resource.path;

    const uiProjectConfiguration =
      context.projectsConfigurations.projects[uiProjectName];

    if (!uiProjectConfiguration) {
      throw new Error(
        `Nx workspace is missing project for ${uiType} path ${uiProjectName}. Make sure the ${uiType} resource path references a project in your Nx workspace.`
      );
    }

    if (!uiProjectConfiguration.targets?.['serve']) {
      throw new Error(
        `${uiType} project '${uiProjectName}' targets is missing a 'serve' executor. Make sure the the project has a 'serve' target inferred, or the 'targets' property in the project's 'project.json' has a 'serve' executor configured.`
      );
    }

    if (!resource.tunnel || !Number.isInteger(resource.tunnel.port)) {
      throw new Error(
        `${uiType} resource with key ${resource.key} is missing tunnel port in manifest.yml. Follow the Forge docs on how to add a tunnel port to the ${uiType} resource with key ${resource.key}: https://developer.atlassian.com/platform/forge/tunneling/#connecting-the-tunnel-to-your-own-dev-server`
      );
    }

    return resource as ResourceWithTunnelPort;
  };
