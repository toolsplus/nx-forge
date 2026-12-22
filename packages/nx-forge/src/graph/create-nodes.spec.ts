import { CreateNodesContextV2, CreateNodesResult } from '@nx/devkit';
import { isUsingTsSolutionSetup } from '@nx/js/internal';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createNodesV2 } from './create-nodes';

jest.mock('@nx/js/internal', () => ({
  ...jest.requireActual('@nx/js/internal'),
  isUsingTsSolutionSetup: jest.fn(),
}));

const isUsingTsSolutionSetupMock = jest.mocked(isUsingTsSolutionSetup);

describe('createNodesV2', () => {
  let workspaceRoot: string;

  const addFiles = (directory: string, files: Record<string, string>) => {
    mkdirSync(join(workspaceRoot, directory), { recursive: true });
    Object.entries(files).forEach(([file, content]) =>
      writeFileSync(join(workspaceRoot, directory, file), content)
    );
  };

  const createNodes = async (
    manifestFilePath: string
  ): Promise<CreateNodesResult | undefined> => {
    const context: CreateNodesContextV2 = {
      workspaceRoot,
      nxJsonConfiguration: {},
    };
    const [[, result]] = await createNodesV2[1](
      [manifestFilePath],
      undefined,
      context
    );
    return result;
  };

  const forgeOutputPaths = (
    result: CreateNodesResult | undefined,
    projectRoot: string
  ) =>
    Object.fromEntries(
      Object.entries(result?.projects?.[projectRoot]?.targets ?? {})
        .filter(
          ([, target]) => target.options?.outputPath ?? target.options?.cwd
        )
        .map(([targetName, target]) => [
          targetName,
          target.options?.outputPath ?? target.options?.cwd,
        ])
    );

  beforeEach(() => {
    workspaceRoot = mkdtempSync(join(tmpdir(), 'nx-forge-create-nodes-'));
    isUsingTsSolutionSetupMock.mockReturnValue(false);
  });

  afterEach(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  describe('classic workspace', () => {
    it('should package nested Forge apps into dist/<project root>', async () => {
      addFiles('apps/my-app', { 'manifest.yml': '', 'project.json': '{}' });

      const result = await createNodes('apps/my-app/manifest.yml');

      expect(forgeOutputPaths(result, 'apps/my-app')).toEqual({
        register: '{workspaceRoot}/dist/apps/my-app',
        package: '{workspaceRoot}/dist/apps/my-app',
        tunnel: '{workspaceRoot}/dist/apps/my-app',
        deploy: '{workspaceRoot}/dist/apps/my-app',
        forge: '{workspaceRoot}/dist/apps/my-app',
      });
    });

    it('should package root Forge apps into dist', async () => {
      addFiles('.', { 'manifest.yml': '', 'project.json': '{}' });

      const result = await createNodes('manifest.yml');

      expect(forgeOutputPaths(result, '.')).toEqual({
        register: '{workspaceRoot}/dist',
        package: '{workspaceRoot}/dist',
        tunnel: '{workspaceRoot}/dist',
        deploy: '{workspaceRoot}/dist',
        forge: '{workspaceRoot}/dist',
      });
    });

    it('should not make the tunnel build workspace libraries', async () => {
      addFiles('apps/my-app', { 'manifest.yml': '', 'project.json': '{}' });

      const result = await createNodes('apps/my-app/manifest.yml');

      const targets = result?.projects?.['apps/my-app']?.targets;
      expect(targets?.tunnel.dependsOn).toBeUndefined();
      expect(targets?.['watch-deps']).toBeUndefined();
    });

    it('should not create a project without a project.json or package.json', async () => {
      addFiles('apps/my-app', { 'manifest.yml': '' });

      const result = await createNodes('apps/my-app/manifest.yml');

      expect(result).toEqual({});
    });
  });

  describe('TypeScript solution workspace', () => {
    beforeEach(() => {
      isUsingTsSolutionSetupMock.mockReturnValue(true);
    });

    it('should package Forge apps into <project root>/dist', async () => {
      addFiles('apps/my-app', {
        'manifest.yml': '',
        'package.json': '{ "name": "@acme/my-app" }',
      });

      const result = await createNodes('apps/my-app/manifest.yml');

      expect(forgeOutputPaths(result, 'apps/my-app')).toEqual({
        register: '{workspaceRoot}/apps/my-app/dist',
        package: '{workspaceRoot}/apps/my-app/dist',
        tunnel: '{workspaceRoot}/apps/my-app/dist',
        deploy: '{workspaceRoot}/apps/my-app/dist',
        forge: '{workspaceRoot}/apps/my-app/dist',
      });
      expect(result.projects?.['apps/my-app'].projectType).toBe('application');
    });

    it('should build workspace libraries before the tunnel starts', async () => {
      addFiles('apps/my-app', {
        'manifest.yml': '',
        'package.json': '{ "name": "@acme/my-app" }',
      });

      const result = await createNodes('apps/my-app/manifest.yml');

      expect(
        result?.projects?.['apps/my-app']?.targets?.tunnel.dependsOn
      ).toEqual(['^build']);
    });

    it('should add targets that build workspace libraries and rebuild them on change', async () => {
      addFiles('apps/my-app', {
        'manifest.yml': '',
        'package.json': '{ "name": "@acme/my-app" }',
      });

      const result = await createNodes('apps/my-app/manifest.yml');

      const targets = result?.projects?.['apps/my-app']?.targets;
      expect(targets?.['build-deps']).toEqual({ dependsOn: ['^build'] });
      expect(targets?.['watch-deps']).toMatchObject({
        continuous: true,
        dependsOn: ['build-deps'],
        command: expect.stringContaining(
          'nx watch --projects @acme/my-app --includeDependencies'
        ),
      });
    });

    it('should not create a project for the packaged manifest in the artifact directory', async () => {
      addFiles('apps/my-app', {
        'manifest.yml': '',
        'package.json': '{ "name": "@acme/my-app" }',
      });
      addFiles('apps/my-app/dist', { 'manifest.yml': '' });
      addFiles('apps/my-app/dist/functions', { 'index.js': '' });

      const result = await createNodes('apps/my-app/dist/manifest.yml');

      expect(result).toEqual({});
    });
  });
});
