import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ExecutorContext } from '@nx/devkit';
import { getUiProjects } from './extract-ui-projects';

const manifest = (uiKitResource: string) => `modules:
  jira:globalPage:
    - key: custom-ui-page
      title: Custom UI page
      resource: custom-ui
    - key: ui-kit-page
      title: UI Kit page
      resource: ui-kit
      render: native
resources:
  - key: custom-ui
    path: custom-ui-app
    tunnel:
      port: 4200
  - key: ui-kit
    path: ui-kit-app
${uiKitResource.replace(/^/gm, '    ')}
app:
  id: ari:cloud:ecosystem::app/to-be-generated
  runtime:
    name: nodejs24.x
  package:
    bundler: manual@2026
    path: functions
`;

describe('getUiProjects', () => {
  let root: string;

  const context = (): ExecutorContext =>
    ({
      root,
      projectName: 'my-app',
      projectsConfigurations: {
        version: 2,
        projects: {
          'my-app': { root: 'apps/my-app' },
          'custom-ui-app': {
            root: 'apps/custom-ui-app',
            targets: { serve: {} },
          },
          'ui-kit-app': { root: 'apps/ui-kit-app', targets: { serve: {} } },
        },
      },
    } as unknown as ExecutorContext);

  const uiProjects = (uiKitResource: string) => {
    writeFileSync(
      join(root, 'apps/my-app/manifest.yml'),
      manifest(uiKitResource)
    );
    return getUiProjects(context());
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'nx-forge-ui-projects-'));
    mkdirSync(join(root, 'apps/my-app'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('should start a UI Kit project with the manual bundling configuration and a tunnel port', async () => {
    expect(
      await uiProjects(
        ['bundler: manual@2026', 'tunnel:', '  port: 4201'].join('\n')
      )
    ).toEqual([
      { projectName: 'custom-ui-app', port: 4200 },
      { projectName: 'ui-kit-app', port: 4201 },
    ]);
  });

  it('should not start a UI Kit project with the manual bundling configuration but no tunnel port', async () => {
    expect(await uiProjects('bundler: manual@2026')).toEqual([
      { projectName: 'custom-ui-app', port: 4200 },
    ]);
  });

  it('should not start a UI Kit project without the manual bundling configuration', async () => {
    expect(await uiProjects(['tunnel:', '  port: 4201'].join('\n'))).toEqual([
      { projectName: 'custom-ui-app', port: 4200 },
    ]);
  });
});
