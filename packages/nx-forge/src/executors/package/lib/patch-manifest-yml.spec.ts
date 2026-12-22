import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { load } from 'js-yaml';
import { logger } from '@nx/devkit';
import { patchManifestYml } from './patch-manifest-yml';

const manifest = (uiKitResource = '', uiKitReference = 'ui-kit') => `modules:
  jira:globalPage:
    - key: custom-ui-page
      title: Custom UI page
      resource: custom-ui
    - key: ui-kit-page
      title: UI Kit page
      resource: ${uiKitReference}
      render: native
  rovo:agent:
    - key: agent
      name: Agent
      prompt: resource:prompts;prompt.txt
resources:
  - key: custom-ui
    path: custom-ui-app
  - key: ui-kit
    path: ui-kit-app
${uiKitResource}  - key: prompts
    path: functions/assets
app:
  id: ari:cloud:ecosystem::app/to-be-generated
  runtime:
    name: nodejs24.x
  package:
    bundler: manual@2026
    path: functions
`;

describe('patchManifestYml', () => {
  let root: string;
  const outputPath = 'dist/apps/my-app';

  const writeArtifactFile = (path: string) => {
    const absolutePath = join(root, outputPath, path);
    mkdirSync(join(absolutePath, '..'), { recursive: true });
    writeFileSync(absolutePath, '');
  };

  const patchedResources = async () => {
    await patchManifestYml({ root, outputPath, resourcePath: 'resources' });
    const patched = load(
      readFileSync(join(root, outputPath, 'manifest.yml'), 'utf8')
    ) as { resources: Record<string, unknown>[] };
    return patched.resources;
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'nx-forge-patch-manifest-'));
    writeArtifactFile('manifest.yml');
    writeFileSync(join(root, outputPath, 'manifest.yml'), manifest());
    writeArtifactFile('resources/custom-ui-app/index.html');
    jest.spyOn(logger, 'info').mockImplementation(() => undefined);
    jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  const withUiKitResource = (lines: string, uiKitReference?: string) =>
    writeFileSync(
      join(root, outputPath, 'manifest.yml'),
      manifest(lines.replace(/^/gm, '    ') + '\n', uiKitReference)
    );

  it('should point UI resources at their build output and UI Kit resources at their entry file', async () => {
    writeArtifactFile('resources/ui-kit-app/main.js');

    expect(await patchedResources()).toEqual([
      { key: 'custom-ui', path: 'resources/custom-ui-app' },
      { key: 'ui-kit', path: 'resources/ui-kit-app/main.js' },
      { key: 'prompts', path: 'functions/assets' },
    ]);
  });

  it('should point a resource named after a scoped package at its build output', async () => {
    writeFileSync(
      join(root, outputPath, 'manifest.yml'),
      manifest().replace('path: custom-ui-app', "path: '@acme/custom-ui'")
    );
    writeArtifactFile('resources/@acme/custom-ui/index.html');
    writeArtifactFile('resources/ui-kit-app/main.js');

    expect(await patchedResources()).toContainEqual({
      key: 'custom-ui',
      path: 'resources/@acme/custom-ui',
    });
  });

  it('should fail if the UI Kit build output has no entry file', async () => {
    writeArtifactFile('resources/ui-kit-app/app.js');

    await expect(patchedResources()).rejects.toThrow(
      "Failed to patch resource with key 'ui-kit': Could not find entry point file"
    );
  });

  it('should warn that a UI Kit resource without the manual bundling configuration is deprecated', async () => {
    writeArtifactFile('resources/ui-kit-app/main.js');

    await patchedResources();

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        "UI Kit resource 'ui-kit' has no manual bundling configuration, so the Forge CLI bundles its build output a second time."
      )
    );
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'https://toolsplus.github.io/nx-forge/guides/migrating-ui-kit-projects'
      )
    );
  });

  describe('with the manual bundling configuration', () => {
    beforeEach(() => withUiKitResource('bundler: manual@2026'));

    it('should point the UI Kit resource at its build output directory', async () => {
      writeArtifactFile('resources/ui-kit-app/index.html');
      writeArtifactFile('resources/ui-kit-app/main.3f2a1b.js');

      expect(await patchedResources()).toEqual([
        { key: 'custom-ui', path: 'resources/custom-ui-app' },
        {
          key: 'ui-kit',
          path: 'resources/ui-kit-app',
          bundler: 'manual@2026',
        },
        { key: 'prompts', path: 'functions/assets' },
      ]);
      expect(logger.warn).not.toHaveBeenCalled();
    });

    it('should fail with a link to the migration guide if the build output has no index.html', async () => {
      writeArtifactFile('resources/ui-kit-app/main.js');

      const result = patchedResources();

      await expect(result).rejects.toThrow(
        "Failed to patch resource with key 'ui-kit': The build output in"
      );
      await expect(result).rejects.toThrow(
        'https://toolsplus.github.io/nx-forge/guides/migrating-ui-kit-projects'
      );
    });
  });

  it('should leave the HTML files of a UI Kit resource with an entry map to the Forge CLI', async () => {
    withUiKitResource(
      ['bundler: manual@2026', 'entry:', '  page: page.html'].join('\n'),
      'ui-kit/page'
    );
    writeArtifactFile('resources/ui-kit-app/page.html');
    writeArtifactFile('resources/ui-kit-app/main.js');

    expect(await patchedResources()).toContainEqual({
      key: 'ui-kit',
      path: 'resources/ui-kit-app',
      bundler: 'manual@2026',
      entry: { page: 'page.html' },
    });
  });
});
