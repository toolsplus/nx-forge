import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dump, load } from 'js-yaml';
import type { ForgeInstallationContext } from './config';
import { getOutputDirectory, readProjectConfiguration } from './project';
import type { WorkspaceLayout } from './test-workspace';

export const UI_KIT_RESOURCE_KEY = 'ui-kit';

/**
 * A hashed file name, which the UI Kit entry-file lookup for resources without
 * the manual bundling configuration does not accept.
 */
const UI_KIT_SCRIPT = 'main.3f2a1b.js';

const UI_KIT_MODULE_KEY = 'e2e-ui-kit-page';

interface Manifest {
  modules?: Record<string, unknown[]>;
  resources?: unknown[];
  [key: string]: unknown;
}

const uiKitModules: Record<
  ForgeInstallationContext['product'],
  [string, Record<string, unknown>]
> = {
  jira: ['jira:globalPage', {}],
  confluence: ['confluence:globalPage', { route: UI_KIT_MODULE_KEY }],
  compass: ['compass:adminPage', {}],
};

const writeFile = (path: string, content: string) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content, 'utf8');
};

/**
 * Adds a UI Kit resource with the manual bundling configuration to a
 * generated Forge app, and a page module that renders it.
 *
 * The resource project's build copies prebuilt output that meets the UI Kit
 * build contract, so the test does not depend on a React app generator.
 *
 * @returns Name of the UI Kit resource project
 */
export const addUiKitResource = ({
  workspaceDirectory,
  layout,
  appRoot,
  product,
}: {
  workspaceDirectory: string;
  layout: WorkspaceLayout;
  appRoot: string;
  product: ForgeInstallationContext['product'];
}): string => {
  const resourceProjectName = `${
    readProjectConfiguration(workspaceDirectory, appRoot).name
  }-ui-kit`;
  const resourceProjectRoot = `${appRoot}-ui-kit`;
  const resourceOutputPath = getOutputDirectory(layout, resourceProjectRoot);
  const projectConfiguration = {
    projectType: 'application',
    targets: {
      build: {
        executor: 'nx:run-commands',
        outputs: [`{workspaceRoot}/${resourceOutputPath}`],
        options: {
          command: `node -e "require('fs').cpSync('${resourceProjectRoot}/src', '${resourceOutputPath}', { recursive: true })"`,
        },
      },
    },
  };
  const [projectFile, projectDefinition] =
    layout === 'ts-solution'
      ? [
          'package.json',
          {
            name: resourceProjectName,
            version: '0.0.1',
            private: true,
            nx: projectConfiguration,
          },
        ]
      : [
          'project.json',
          { name: resourceProjectName, ...projectConfiguration },
        ];

  writeFile(
    join(workspaceDirectory, resourceProjectRoot, projectFile),
    JSON.stringify(projectDefinition, null, 2)
  );
  writeFile(
    join(workspaceDirectory, resourceProjectRoot, 'src', 'index.html'),
    `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
  </head>
  <body>
    <script src="./${UI_KIT_SCRIPT}"></script>
  </body>
</html>
`
  );
  writeFile(
    join(workspaceDirectory, resourceProjectRoot, 'src', UI_KIT_SCRIPT),
    `console.log('nx-forge e2e UI Kit resource');\n`
  );

  const manifestPath = join(workspaceDirectory, appRoot, 'manifest.yml');
  const manifest = load(readFileSync(manifestPath, 'utf8')) as Manifest;
  const modules = manifest.modules ?? {};
  const [moduleType, moduleProperties] = uiKitModules[product];
  const updatedManifest: Manifest = {
    ...manifest,
    modules: {
      ...modules,
      [moduleType]: [
        ...(modules[moduleType] ?? []),
        {
          key: UI_KIT_MODULE_KEY,
          title: 'nx-forge e2e UI Kit page',
          resource: UI_KIT_RESOURCE_KEY,
          render: 'native',
          ...moduleProperties,
        },
      ],
    },
    resources: [
      ...(manifest.resources ?? []),
      {
        key: UI_KIT_RESOURCE_KEY,
        path: resourceProjectName,
        bundler: 'manual@2026',
      },
    ],
  };
  writeFileSync(manifestPath, dump(updatedManifest), 'utf8');

  return resourceProjectName;
};
