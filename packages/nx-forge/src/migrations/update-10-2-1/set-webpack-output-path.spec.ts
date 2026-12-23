import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { addProjectConfiguration, TargetConfiguration, Tree } from '@nx/devkit';

import update from './set-webpack-output-path';

const webpackConfig = ({
  imports = '',
  output = '',
  pluginOptions = '',
}: {
  imports?: string;
  output?: string;
  pluginOptions?: string;
}) =>
  `const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
${imports}
module.exports = {
  output: {
${output}    // Forge loads function handlers from the exports of index.js.
    library: { type: 'commonjs2' },
    filename: 'index.js',
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
${pluginOptions}      main: './src/index.ts',
    }),
  ],
};
`;

const importJoin = `const { join } = require('path');\n`;

const generatedConfig = webpackConfig({
  pluginOptions: `      outputPath: '../../dist/apps/my-app/functions',\n`,
});

const migratedConfig = webpackConfig({
  imports: importJoin,
  output: `    path: join(__dirname, '../../dist/apps/my-app/functions'),\n`,
});

describe('10.2.1 migration (set webpack output path)', () => {
  let tree: Tree;

  const addForgeApp = (
    config: string,
    {
      root = 'apps/my-app',
      file = 'webpack.config.js',
      targets = {},
    }: {
      root?: string;
      file?: string;
      targets?: Record<string, TargetConfiguration>;
    } = {}
  ) => {
    addProjectConfiguration(tree, 'my-app', { root, targets });
    tree.write(`${root}/manifest.yml`, 'modules: {}\n');
    tree.write(`${root}/${file}`, config);
  };

  const readConfig = (path = 'apps/my-app/webpack.config.js') =>
    tree.read(path, 'utf-8');

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace({ formatter: 'prettier' });
  });

  it('should move the output path of a generated config to output.path', async () => {
    addForgeApp(generatedConfig);

    const result = await update(tree);

    expect(readConfig()).toEqual(migratedConfig);
    expect(result).toBeUndefined();
  });

  it('should not change a migrated config', async () => {
    addForgeApp(migratedConfig);

    const result = await update(tree);

    expect(readConfig()).toEqual(migratedConfig);
    expect(result).toBeUndefined();
  });

  it('should keep the folder of an output path relative to the workspace root', async () => {
    addForgeApp(
      webpackConfig({
        pluginOptions: `      outputPath: 'dist/apps/my-app/functions',\n`,
      })
    );

    await update(tree);

    expect(readConfig()).toEqual(migratedConfig);
  });

  it('should keep the folder of an output path with backslashes', async () => {
    addForgeApp(
      webpackConfig({
        pluginOptions: `      outputPath: '..\\\\..\\\\dist\\\\apps\\\\my-app\\\\functions',\n`,
      })
    );

    await update(tree);

    expect(readConfig()).toEqual(migratedConfig);
  });

  it('should migrate a root project', async () => {
    addForgeApp(
      webpackConfig({
        pluginOptions: `      outputPath: './dist/functions',\n`,
      }),
      { root: '.' }
    );

    await update(tree);

    expect(readConfig('webpack.config.js')).toEqual(
      webpackConfig({
        imports: importJoin,
        output: `    path: join(__dirname, 'dist/functions'),\n`,
      })
    );
  });

  it('should migrate single-line objects', async () => {
    addForgeApp(
      `const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');

module.exports = {
  output: { filename: 'index.js' },
  plugins: [new NxAppWebpackPlugin({ target: 'node', outputPath: './dist' })],
};
`
    );

    await update(tree);

    expect(readConfig()).toEqual(
      `const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { join } = require('path');

module.exports = {
  output: { path: join(__dirname, 'dist'), filename: 'index.js' },
  plugins: [new NxAppWebpackPlugin({ target: 'node' })],
};
`
    );
  });

  it.each(['path', 'node:path'])(
    'should use an existing import of join from %s',
    async (module) => {
      const imports = `const { join } = require('${module}');\n`;
      addForgeApp(
        webpackConfig({
          imports,
          pluginOptions: `      outputPath: '../../dist/apps/my-app/functions',\n`,
        })
      );

      await update(tree);

      expect(readConfig()).toEqual(
        webpackConfig({
          imports,
          output: `    path: join(__dirname, '../../dist/apps/my-app/functions'),\n`,
        })
      );
    }
  );

  it.each([
    [
      'imports it under another name',
      `const { join: pathJoin } = require('path');\n`,
    ],
    [
      'only has a commented-out import',
      `// const { join } = require('path');\n`,
    ],
    [
      'only imports it in a function',
      `const getName = () => {\n  const { join } = require('path');\n  return join('a', 'b');\n};\n`,
    ],
  ])('should import join if the config %s', async (_, imports) => {
    addForgeApp(
      webpackConfig({
        imports,
        pluginOptions: `      outputPath: '../../dist/apps/my-app/functions',\n`,
      })
    );

    await update(tree);

    expect(readConfig()).toEqual(
      webpackConfig({
        imports: `${importJoin}${imports}`,
        output: `    path: join(__dirname, '../../dist/apps/my-app/functions'),\n`,
      })
    );
  });

  it.each([
    [
      'plugin options in a variable',
      `const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');\nconst options = { outputPath: '../../dist/apps/my-app/functions' };\nmodule.exports = {\n  output: { filename: 'index.js' },\n  plugins: [new NxAppWebpackPlugin(options)],\n};\n`,
    ],
    [
      'spread plugin options',
      webpackConfig({
        pluginOptions: `      outputPath: './dist',\n      ...options,\n`,
      }),
    ],
    [
      'a spread that can replace the output',
      `const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');\nconst extra = { output: { filename: 'main.js' } };\nmodule.exports = {\n  output: { filename: 'index.js' },\n  plugins: [new NxAppWebpackPlugin({ outputPath: './dist' })],\n  ...extra,\n};\n`,
    ],
    [
      'a computed option name',
      webpackConfig({ pluginOptions: `      [outputPath]: './dist',\n` }),
    ],
    [
      'a computed output path',
      webpackConfig({ pluginOptions: `      outputPath: getOutputPath(),\n` }),
    ],
    ['no output path', webpackConfig({})],
    [
      'a different declaration of join',
      webpackConfig({
        imports: `const join = require('path').join;\n`,
        pluginOptions: `      outputPath: './dist',\n`,
      }),
    ],
    [
      'no output object',
      `const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');\nmodule.exports = {\n  plugins: [new NxAppWebpackPlugin({ outputPath: './dist' })],\n};\n`,
    ],
    [
      'an output object that belongs to something else',
      `const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');\nconst terserOptions = { output: { comments: false } };\nmodule.exports = {\n  plugins: [new NxAppWebpackPlugin({ outputPath: './dist' })],\n};\n`,
    ],
    [
      'an output path that belongs to something else',
      `const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');\nconst other = { output: { path: '/tmp' } };\nmodule.exports = {\n  plugins: [new NxAppWebpackPlugin({ outputPath: './dist' })],\n};\n`,
    ],
    [
      'the import and the config in one declaration',
      `const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin'),\n  config = {\n    output: { filename: 'index.js' },\n    plugins: [new NxAppWebpackPlugin({ outputPath: './dist' })],\n  };\nmodule.exports = config;\n`,
    ],
  ])('should return next steps for a config with %s', async (_, config) => {
    addForgeApp(config);
    const contents = readConfig();

    const result = await update(tree);

    expect(readConfig()).toEqual(contents);
    expect(result?.nextSteps).toEqual([
      expect.stringContaining('apps/my-app/webpack.config.js'),
    ]);
  });

  it('should return next steps for a TypeScript config', async () => {
    const config = `import { NxAppWebpackPlugin } from '@nx/webpack/app-plugin';\n\nexport default {\n  output: { filename: 'index.js' },\n  plugins: [new NxAppWebpackPlugin({ outputPath: './dist' })],\n};\n`;
    addForgeApp(config, { file: 'webpack.config.ts' });

    const result = await update(tree);

    expect(readConfig('apps/my-app/webpack.config.ts')).toEqual(config);
    expect(result?.nextSteps).toEqual([
      expect.stringContaining('apps/my-app/webpack.config.ts'),
    ]);
  });

  it('should not change an app that sets the outputs of its build target', async () => {
    addForgeApp(generatedConfig, {
      targets: {
        build: { outputs: ['{workspaceRoot}/dist/apps/my-app/functions'] },
      },
    });

    const result = await update(tree);

    expect(readConfig()).toEqual(generatedConfig);
    expect(result).toBeUndefined();
  });

  it('should not change a config that does not use NxAppWebpackPlugin', async () => {
    const config = `module.exports = {\n  output: { filename: 'index.js' },\n};\n`;
    addForgeApp(config);

    const result = await update(tree);

    expect(readConfig()).toEqual(config);
    expect(result).toBeUndefined();
  });

  it('should not change the config of a project without a Forge manifest', async () => {
    addProjectConfiguration(tree, 'my-node-app', { root: 'apps/my-app' });
    tree.write('apps/my-app/webpack.config.js', generatedConfig);

    await update(tree);

    expect(readConfig()).toEqual(generatedConfig);
  });
});
