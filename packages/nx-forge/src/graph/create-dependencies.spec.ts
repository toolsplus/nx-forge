import { CreateDependenciesContext, DependencyType } from '@nx/devkit';
import { readManifestYml } from '../utils/forge/manifest-yml';
import { createDependencies } from './create-dependencies';

jest.mock('../utils/forge/manifest-yml', () => ({
  ...jest.requireActual('../utils/forge/manifest-yml'),
  readManifestYml: jest.fn(),
}));

const readManifestYmlMock = jest.mocked(readManifestYml);

describe('createDependencies', () => {
  beforeEach(() => {
    readManifestYmlMock.mockResolvedValue({
      modules: {
        'jira:globalPage': [
          { key: 'page', title: 'Page', resource: 'custom-ui' },
        ],
      },
      resources: [{ key: 'custom-ui', path: '@acme/custom-ui' }],
      app: {
        id: 'ari:cloud:ecosystem::app/to-be-generated',
        runtime: { name: 'nodejs24.x' },
      },
    } as Awaited<ReturnType<typeof readManifestYml>>);
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it('should only read the manifest at the project root', async () => {
    const context = {
      projects: {
        '@acme/my-app': { root: 'apps/my-app' },
        '@acme/custom-ui': { root: 'apps/custom-ui' },
      },
      filesToProcess: {
        projectFileMap: {
          '@acme/my-app': [
            { file: 'apps/my-app/manifest.yml', hash: '1' },
            { file: 'apps/my-app/dist/manifest.yml', hash: '2' },
          ],
        },
        nonProjectFiles: [],
      },
    } as unknown as CreateDependenciesContext;

    const dependencies = await createDependencies(undefined, context);

    expect(readManifestYmlMock).toHaveBeenCalledTimes(1);
    expect(readManifestYmlMock).toHaveBeenCalledWith(
      'apps/my-app/manifest.yml',
      { interpolate: false }
    );
    expect(dependencies).toEqual([
      {
        sourceFile: 'apps/my-app/manifest.yml',
        source: '@acme/my-app',
        target: '@acme/custom-ui',
        type: DependencyType.static,
      },
    ]);
  });
});
