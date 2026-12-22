import { posix } from 'node:path';
import {
  applyChangesToString,
  ChangeType,
  formatFiles,
  getProjects,
  joinPathFragments,
  MigrationReturnObject,
  normalizePath,
  ProjectConfiguration,
  StringChange,
  Tree,
} from '@nx/devkit';
import {
  Expression,
  NewExpression,
  ObjectExpression,
  parse,
  Program,
  Property,
  SpreadElement,
} from 'acorn';
import { simple } from 'acorn-walk';

// The files that `@nx/webpack/plugin` infers a build target from.
const WEBPACK_CONFIG_FILES = [
  'webpack.config.js',
  'webpack.config.cjs',
  'webpack.config.mjs',
  'webpack.config.ts',
];

// Only matches at the start of a line, to skip line comments and imports in functions.
const JOIN_IMPORT =
  /^(const|let|var)\s*\{[^}]*\bjoin\b(?!\s*:)[^}]*\}\s*=\s*require\(\s*(['"])(node:)?path\2\s*\)/m;
const LINE_BREAK_AND_INDENT = /^[ \t]*(\r?\n[ \t]*)/;

const isForgeProject = (tree: Tree, root: string): boolean =>
  tree.exists(joinPathFragments(root, 'manifest.yml'));

// Nx prefers the outputs that the project sets to those of the Webpack config.
const setsBuildOutputs = ({ targets }: ProjectConfiguration): boolean =>
  (targets?.build?.outputs ?? []).length > 0;

const parseCommonJsConfig = (contents: string): Program | undefined => {
  try {
    return parse(contents, { ecmaVersion: 'latest', sourceType: 'script' });
  } catch {
    return undefined;
  }
};

const findProperty = (
  { properties }: ObjectExpression,
  name: string
): Property | undefined =>
  properties.find(
    (property): property is Property =>
      property.type === 'Property' &&
      !property.computed &&
      property.key.type === 'Identifier' &&
      property.key.name === name
  );

const hasSpread = ({ properties }: ObjectExpression): boolean =>
  properties.some(({ type }) => type === 'SpreadElement');

const isNxAppWebpackPlugin = (
  node: Expression | SpreadElement | null
): node is NewExpression =>
  node?.type === 'NewExpression' &&
  node.callee.type === 'Identifier' &&
  node.callee.name === 'NxAppWebpackPlugin';

interface ForgeWebpackConfig {
  config: ObjectExpression;
  output: ObjectExpression;
  plugin: NewExpression;
}

const findForgeWebpackConfigs = (program: Program): ForgeWebpackConfig[] => {
  const configs: ForgeWebpackConfig[] = [];
  simple(program, {
    ObjectExpression(node) {
      const output = findProperty(node, 'output')?.value;
      const plugins = findProperty(node, 'plugins')?.value;
      if (
        output?.type === 'ObjectExpression' &&
        plugins?.type === 'ArrayExpression'
      ) {
        configs.push(
          ...plugins.elements
            .filter(isNxAppWebpackPlugin)
            .map((plugin) => ({ config: node, output, plugin }))
        );
      }
    },
  });
  return configs;
};

// `NxAppWebpackPlugin` resolves an output path that starts with `.` from the
// project root, and any other from the workspace root.
const toProjectRelativePath = (root: string, outputPath: string): string => {
  const path = normalizePath(outputPath);
  return path.startsWith('.')
    ? posix.normalize(path)
    : posix.relative(root, posix.join('.', path));
};

const removeProperty = (
  contents: string,
  { start, end }: Property
): StringChange => {
  const trailing = /^\s*,[ \t]*(\r?\n)?/.exec(contents.slice(end))?.[0];
  // The last property may have no comma after it, only one before it.
  const leading = trailing === undefined ? /,?\s*$/ : /[ \t]*$/;
  const from = contents.slice(0, start).search(leading);
  return {
    type: ChangeType.Delete,
    start: from,
    length: end + (trailing?.length ?? 0) - from,
  };
};

const insertFirstProperty = (
  contents: string,
  { start }: ObjectExpression,
  property: string
): StringChange => {
  const index = start + 1;
  const separator =
    LINE_BREAK_AND_INDENT.exec(contents.slice(index))?.[1] ?? ' ';
  return {
    type: ChangeType.Insert,
    index,
    text: `${separator}${property},`,
  };
};

const moveOutputPath = (
  contents: string,
  root: string,
  program: Program,
  { config, output, plugin }: ForgeWebpackConfig
): string | undefined => {
  const pluginOptions = plugin.arguments[0];
  const firstImport = program.body.find(
    ({ type }) => type === 'VariableDeclaration'
  );
  if (
    pluginOptions?.type !== 'ObjectExpression' ||
    hasSpread(config) ||
    hasSpread(output) ||
    hasSpread(pluginOptions) ||
    firstImport === undefined ||
    firstImport.end > output.start
  ) {
    return undefined;
  }
  const outputPath = findProperty(pluginOptions, 'outputPath');
  if (
    outputPath?.value.type !== 'Literal' ||
    typeof outputPath.value.value !== 'string'
  ) {
    return undefined;
  }

  const path = toProjectRelativePath(root, outputPath.value.value);
  const migrated = applyChangesToString(contents, [
    ...(JOIN_IMPORT.test(contents)
      ? []
      : [
          {
            type: ChangeType.Insert as const,
            index: firstImport.end,
            text: `\nconst { join } = require('path');`,
          },
        ]),
    insertFirstProperty(contents, output, `path: join(__dirname, '${path}')`),
    removeProperty(contents, outputPath),
  ]);
  // The config no longer parses if it declares another `join`.
  return parseCommonJsConfig(migrated) && migrated;
};

const migrateWebpackConfig = (
  tree: Tree,
  root: string,
  path: string
): 'migrated' | 'unaffected' | 'manual' => {
  const contents = tree.read(path, 'utf-8') ?? '';
  if (!contents.includes('NxAppWebpackPlugin')) {
    return 'unaffected';
  }
  const program = parseCommonJsConfig(contents);
  if (program === undefined) {
    return 'manual';
  }
  const configs = findForgeWebpackConfigs(program);
  if (configs.length !== 1) {
    return 'manual';
  }
  if (findProperty(configs[0].output, 'path')) {
    return 'unaffected';
  }
  const migrated = moveOutputPath(contents, root, program, configs[0]);
  if (migrated === undefined) {
    return 'manual';
  }
  tree.write(path, migrated);
  return 'migrated';
};

/**
 * Nx infers the build outputs to cache from `output.path`, not from the
 * `outputPath` option of `NxAppWebpackPlugin`.
 *
 * @see https://github.com/toolsplus/nx-forge/issues/240
 */
export default async function update(
  tree: Tree
): Promise<MigrationReturnObject | undefined> {
  const manualPaths = Array.from(getProjects(tree).values())
    .filter(
      (project) =>
        isForgeProject(tree, project.root) && !setsBuildOutputs(project)
    )
    .flatMap(({ root }) =>
      WEBPACK_CONFIG_FILES.map((file) => joinPathFragments(root, file))
        .filter((path) => tree.exists(path))
        .filter((path) => migrateWebpackConfig(tree, root, path) === 'manual')
    );

  await formatFiles(tree);

  return manualPaths.length > 0
    ? {
        nextSteps: [
          `Unless they already do, set \`output.path\` in these Forge app Webpack configs to the absolute path of the bundle folder, for example \`join(__dirname, '../../dist/apps/my-app/functions')\`, and remove the \`outputPath\` option of \`NxAppWebpackPlugin\`. Otherwise Nx caches the build without the bundle: ${manualPaths.join(
            ', '
          )}`,
        ],
      }
    : undefined;
}
