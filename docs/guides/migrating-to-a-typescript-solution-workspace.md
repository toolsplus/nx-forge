# Migrating to a TypeScript solution workspace

This guide migrates a classic workspace that contains Forge apps to a [TypeScript solution workspace](../concepts/workspace-layout#classic-and-typescript-solution-workspaces). The migration is optional, because Nx Forge supports both layouts.

Nx documents the migration of the workspace itself in [Switch to Workspaces and Project References](https://nx.dev/docs/kb/switch-to-workspaces-project-references). Follow that guide, and make the additional changes below for your Forge apps and their UI projects.

Migrate all Forge apps together. Nx Forge detects the layout for the whole workspace, so once the workspace is a TypeScript solution workspace, the [artifact directory](../concepts/workspace-layout#build-output) of every Forge app moves from `dist/<project root>` to `<project root>/dist`.

## Choosing package and project names

Every project needs a `package.json` with a package name. Refer to [Create individual project package.json files](https://nx.dev/docs/kb/switch-to-workspaces-project-references#create-individual-project-packagejson-files) in the Nx docs for its content. You don't need a new naming scheme:

- **Libraries:** use the existing import path from `tsconfig.base.json` as the package name, for example `@acme/shared`, so that no import changes. Only an import path with more than one slash [needs a new name](https://nx.dev/docs/kb/switch-to-workspaces-project-references#package-names-with-multiple-slashes).
- **Forge apps and UI projects:** use the same scope and the existing project name, for example `@acme/my-forge-app`.

We recommend moving the content of each `project.json` to the `nx` section of the `package.json`, and then deleting the `project.json`. This is how the generators set up projects in a TypeScript solution workspace. A project can also keep its `project.json` next to the `package.json`.

Without a `name` in the `nx` section or in a `project.json`, the package name becomes the project name. Set `nx.name` to keep the existing project name, so that resource paths in the manifest, scripts and CI configuration stay valid:

```json{6}[apps/my-forge-app/package.json]
{
  "name": "@acme/my-forge-app",
  "version": "0.0.1",
  "private": true,
  "nx": {
    "name": "my-forge-app",
    "tags": ["scope:my-forge-app"]
  }
}
```

If you rename a UI project to its package name instead, also change the resource `path` in the `manifest.yml` of each Forge app that uses it. The `path` must be the full project name, in quotes, because a YAML value cannot start with `@`:

```yaml{3}[manifest.yml]
resources:
  - key: project-page
    path: '@acme/custom-ui'
```

If the `resourceOutputPathMap` option of a `package` target has an entry for the UI project, change its key to the new name too.

## Updating the Forge apps

Make these changes for each Forge app, in addition to the steps in the Nx guide:

1. **Change the output path of the bundle.** `package` looks for the bundle in the `functions` folder of the new artifact directory.
   - **Webpack:** in `webpack.config.js`, set `output.path` to `join(__dirname, 'dist/functions')`, with `join` imported from `path`. If the options of `NxAppWebpackPlugin` still contain `outputPath`, remove it. Nx reads the build output to cache from `output.path`, so you can also remove `outputs` if you set it for the `build` target.
   - **esbuild:** in the options of the `build` target, set `outputPath` to `<project root>/dist/functions`, for example `apps/my-forge-app/dist/functions`. The path is relative to the workspace root.
2. **Update other references to the old artifact directory.** Search the workspace for `dist/<project root>`, for example `dist/apps/my-forge-app`. Typical places are an `outputPath`, `cwd`, `outputs` or `resourceOutputPathMap` that you set in `nx.json` or in the project configuration, and CI scripts, for example for uploading source maps. If a value only repeats what [Nx Forge infers](./migrating-to-inferred-tasks), remove it.

   Also search `nx.json` for the literal `dist/{projectRoot}`, which the first search doesn't find. In `targetDefaults`, it can be the `outputPath` of `package`, `deploy`, `register` and `tunnel`, and the `cwd` of `forge`. These values override the artifact directory that Nx Forge infers, so remove them too.

3. **Add the workspace libraries that the app imports** to the `dependencies` of its `package.json`. A UI project doesn't need an entry, because the resource `path` in the manifest already links it to the app.
4. **Leave out `"type": "module"`** in the app's `package.json`. The [bundle is a CommonJS file](../concepts/workspace-layout#classic-and-typescript-solution-workspaces). Libraries can need the same change, see [Checking the module type of libraries](#checking-the-module-type-of-libraries).

## Checking the module type of libraries

Nx adds `"type": "module"` to the `package.json` of the libraries it generates. Leave the field out of a library if both of these apply:

- It has a default import of a CommonJS package that sets `__esModule`, such as `@forge/react`, `@forge/resolver` or some entry points of `@atlaskit/*` packages.
- Vite or esbuild bundles it, as part of a UI project or a Forge app.

In a package with the field, Vite and esbuild follow the rules of Node and resolve such an import to the whole exports object of the package instead of its default export. A UI page then crashes or stays blank, and an esbuild Forge app fails when it loads, for example with `import_resolver.default is not a constructor`. Webpack isn't affected.

This also applies to libraries that are built with `tsc`, because the bundler reads the `package.json` next to their build output. Leaving out the field doesn't help for `.mjs` files, which are always ES modules.

TypeScript only reports the problem with `moduleResolution` set to `nodenext`, for example as `TS2351` for `new Resolver()`. With `bundler`, both the build and `typecheck` pass, so open the UI pages to check them. Other ESM libraries can keep the field.

## Updating the TypeScript configuration

The Nx guide explains how to [update the configuration of each project](https://nx.dev/docs/kb/switch-to-workspaces-project-references#update-individual-project-typescript-configuration). Use these values where it leaves the choice to you:

- **`tsconfig.app.json` of Forge apps and UI projects:** set `outDir` to `./out-tsc/app`. With `./dist`, `typecheck` writes declaration files next to the build output, and `package` copies the whole build output of a UI project into the Forge app.
- **`tsconfig.spec.json` of projects that use `ts-jest`:** set `rootDir` to `.` if you use TypeScript 6. Otherwise, the tests fail with the error `TS5011`.

A Webpack build of a Forge app no longer checks types in a TypeScript solution workspace. To keep type errors out of a deployment, [add `typecheck` to the target defaults](./getting-started#checking-types-before-packaging).

## Verifying the migration

Complete [the verification steps in the Nx guide](https://nx.dev/docs/kb/switch-to-workspaces-project-references#verify-the-migration) first. Then check each Forge app:

1. Delete the `dist` folder in the workspace root, so that nothing uses old build output. If an `outputPath` of `package` still points to it, `package` would otherwise succeed and package the old bundle.
2. Run `nx build <nx-forge-app-name>` and then `nx package <nx-forge-app-name>`. The project's `dist` folder now contains `manifest.yml`, `functions/index.js` and a folder for each UI project in `resources`. If `package` fails with `No bundle found`, there are two possible causes:
   - The bundler still writes to the old output path.
   - The `package` target still has the old `outputPath`, set in the project configuration or in the target defaults in `nx.json`.
3. Run `nx deploy <nx-forge-app-name>` and open the app in the product.
4. Run `nx tunnel <nx-forge-app-name>` and check that a change to the app's code shows up.
