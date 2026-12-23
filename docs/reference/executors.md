# Executors

Documents [the executors](https://nx.dev/concepts/executors-and-configurations) provided by the Nx Forge plugin.

Append `--help` or `-h` for any of the plugin executors to explore all available options.

## Forge

```shell
nx forge <nx-forge-app-name> <forge-cli-options>
```

Runs any Forge CLI command in the artifact directory of `<nx-forge-app-name>`, for example `dist/apps/<nx-forge-app-name>`. Refer to [the Forge CLI reference documentation](https://developer.atlassian.com/platform/forge/cli-reference/) for a list of all available commands.

:::info

Where a custom executor is provided by Nx Forge, prefer using the custom executor over calling the Forge CLI directly.

:::

### Options

| Option         | Type                       | Description                         | Default |
| -------------- | -------------------------- | ----------------------------------- | ------- |
| `--outputPath` | `string`<br>**[required]** | Output path of the Forge app files. | -       |

Nx Forge-provided executors ensure that the Nx project configuration is updated where necessary when the Forge command has run. For example, registering a Forge app using `nx forge <nx-forge-app-name> register` will invoke the Forge CLI directly and only update the Forge app ID in the manifest file in the artifact directory. The next time you run `nx run <nx-forge-app-name>:package` the manifest file in the artifact directory will be overwritten.
The correct way to do this is to run [`nx run <nx-forge-app-name>:register`](#register), which will update the app ID of the `manifest.yml` within the `<nx-forge-app-name>` project root.

## Package

```shell
nx run <nx-forge-app-name>:package
```

Packages the Forge app project named `<nx-forge-app-name>` into a deployable artifact accepted by the Forge platform. Expects the output of the app's `build` target in `<outputPath>/functions`. The executor checks that the manifest has [manual Forge packaging](https://developer.atlassian.com/platform/forge/manifest-reference/packaging/) configured and that the bundle is complete, then copies `manifest.yml` and the build output of the app's Custom UI and UI Kit resources to `outputPath`.

In the copied `manifest.yml`, it replaces the project name in the `path` of each Custom UI and UI Kit resource with the path of the copied build output. For a UI Kit resource with the [manual bundling configuration](../guides/adding-a-ui-kit-module#wiring-the-ui-kit-project) (`bundler: manual@2026`), that is the build output directory, and the executor fails if the directory has no `index.html`, unless the resource has an `entry` map. For a UI Kit resource without it, the path points at the entry file (`index.js`, `index.jsx`, `main.js` or `main.jsx`), and the executor logs a deprecation warning, because the Forge CLI bundles that file again. See [Migrating UI Kit projects](../guides/migrating-ui-kit-projects).

### Options

<!-- nx-forge:options executor=package -->

### Manual Forge packaging

The project's `manifest.yml` must configure manual Forge packaging like this, so that the Forge CLI deploys the bundle as it is:

```yaml
app:
  package:
    bundler: manual@2026
    path: functions
```

`path` is relative to `outputPath`. If a key is missing or has a different value, the executor fails and prints the lines to add. It does not add them itself.

### Bundle completeness

The executor scans every `.js` and `.cjs` file in `<outputPath>/functions` for `require(...)` and `import(...)` calls with a string literal. Each loaded module must be a Node built-in or a file inside the bundle folder. Otherwise, the executor fails and lists the modules and the files that load them.

A failure usually means the build left an npm dependency external. Change the build configuration so that it inlines all dependencies.

Some packages load optional modules inside a `try`/`catch` and work without them. To allow such a module to be absent, add its name to `allowMissingModules`. A name also covers its subpaths, so `encoding` covers `encoding/lib/iconv`:

```json
{
  "package": {
    "options": {
      "allowMissingModules": ["encoding"]
    }
  }
}
```

Webpack builds rarely need this: Webpack replaces an optional module it cannot find with code that throws, and prints a warning.

### Resource output paths

This executor will copy the output of dependent resource project builds to the `resourcePath` directory. To do this, the executor tries to infer the output path of dependent resources (Custom UI, UI Kit) from the dependent project's `build` target configuration as follows:

1. if a mapping is defined using `resourceOutputPathMap` use the mapping
2. else if the `build` target definition has `options.outputPath` define use that
3. else use the `build` target's `outputs` definition, if there is only one entry

In cases where the output path cannot be inferred or is inferred incorrectly, the output path should be defined explicitly using the `resourceOutputPathMap` option.

## Deploy

```shell
nx run <nx-forge-app-name>:deploy
```

Deploys the Forge app project named `<nx-forge-app-name>` to the Forge platform.

_Mirrors the [deploy command](https://developer.atlassian.com/platform/forge/cli-reference/deploy/) of the Forge CLI._

Run [`package`](#package) first. The Forge CLI uploads the bundle in `<outputPath>/functions` as it is, without bundling it again. Forge lint, which runs unless you pass `--no-verify`, does not inspect the function code in the bundle.

### Options

<!-- nx-forge:options executor=deploy -->

Use `--approve` to pre-approve one or more Forge deployment rules. Use `--major-version` to backport a deployment to an existing major version.

```shell
nx run <nx-forge-app-name>:deploy --approve MAJOR_VERSION_RULE
nx run <nx-forge-app-name>:deploy --major-version 2
```

For details on how to use the `manifestTransform` parameter, refer to the [guide on transforming the manifest](../guides/transforming-the-manifest).

## Register

```shell
nx run <nx-forge-app-name>:register
```

Registers the Forge app project named `<nx-forge-app-name>` with the Forge platform. This command will automatically update the manifest file in the `<nx-forge-app-name>` project with the generated app id.

_Mirrors the [register command](https://developer.atlassian.com/platform/forge/cli-reference/register/) of the Forge CLI._

### Options

<!-- nx-forge:options executor=register -->

## Tunnel <Badge type="warning" text="Experimental" />

```shell
nx tunnel <nx-forge-app-name>
```

Starts the `serve` target on the specified tunnel port for every Custom UI project, and every UI Kit project whose resource has the manual bundling configuration and a tunnel port, defined in the `manifest.yml` of the Forge app project named `<nx-forge-app-name>`. After that, starts a build process in watch mode for the Forge app itself and runs [`package`](#package) once, before ultimately, starting the Forge `tunnel` process for the Forge app.

::: warning
Inside a workspace, `forge tunnel` can load a module that is missing from the bundle from the workspace's `node_modules`. Your functions then work in the tunnel but fail after deployment. The [completeness check](#bundle-completeness) of the [`package`](#package) executor catches this before you deploy, unless the code computes the module name at runtime.
:::

_Mirrors the [tunnel command](https://developer.atlassian.com/platform/forge/cli-reference/tunnel/) of the Forge CLI._

### Workspace libraries

In a [TypeScript solution workspace](../concepts/workspace-layout#classic-and-typescript-solution-workspaces), the app bundles workspace libraries from their build output, so `nx tunnel` builds them before it starts. To rebuild them when they change, run the `watch-deps` target of the app next to the tunnel:

```shell
nx watch-deps <nx-forge-app-name>
```

The watch build of the tunnel then bundles the new library output. In a classic workspace, the watch build bundles libraries from their source, so the tunnel picks up their changes without `watch-deps`.

If you configured the bundler of the app to resolve libraries from their source, for example through a custom condition, the app doesn't need the build output of its libraries. You can then limit `dependsOn` of the project's `tunnel` target to the projects of its Custom UI and UI Kit resources:

```json
{
  "tunnel": {
    "dependsOn": [{ "projects": ["@acme/custom-ui"], "target": "build" }]
  }
}
```

The resources still have to be built, because the tunnel packages their build output. Their builds keep their own dependencies, so this can save little time.

### Options

<!-- nx-forge:options executor=tunnel -->
