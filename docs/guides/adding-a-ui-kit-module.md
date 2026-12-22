# Adding a UI Kit module

[UI Kit](https://developer.atlassian.com/platform/forge/ui-kit/) is a way of providing a user interface in a Forge application. It allows developers to build natively rendered UIs in React. In this guide, we explain how to add a UI Kit project to an existing Forge app.

Nx builds the UI Kit project, and the Forge CLI ships the build output as it is, without bundling it again. The [manual bundling configuration](#wiring-the-ui-kit-project) on the resource turns this on.

If you have a UI Kit project from an earlier version of this guide, see [Migrating UI Kit projects](./migrating-ui-kit-projects).

## Installing UI Kit dependencies

Install the `@forge/react` UI Kit package that includes required UI Kit dependencies:

```shell
npm i @forge/react
```

## Installing @nx/react

If you have not installed [`@nx/react`](https://nx.dev/nx-api/react/documents/overview) in your workspace, you can install it by running the following command:

```shell
nx add @nx/react
```

## Generating a React application

With the React plugin installed, we can use the [React application generator](https://nx.dev/nx-api/react/generators/application) to scaffold a React application for our UI Kit. Replace `<ui-kit-app-name>` with the name of the UI Kit project you want to create, and pick a bundler. Vite and Webpack both work. UI Kit doesn't use stylesheets, so `--style=none` skips generating them. You can add the `--dry-run` flag to preview the generated files.

:::code-group

```shell[Vite]
nx g @nx/react:app apps/<ui-kit-app-name> --bundler=vite --style=none
```

```shell[Webpack]
nx g @nx/react:app apps/<ui-kit-app-name> --bundler=webpack --style=none
```

:::

## Updating the build configuration

The Forge CLI ships the build output of the UI Kit project as it is, so the output must meet these rules:

- It has `index.html` at the output root, or one `<entryKey>.html` per key when the resource uses an [`entry` map](https://developer.atlassian.com/platform/forge/manifest-reference/resources/). Each map value names that file, for example `global: global.html`.
- It references scripts and assets with relative paths. Forge serves the resource under a path prefix, so `<base href="/">` breaks it.
- It contains compiled JavaScript only, with no JSX or TypeScript.
- No file name starts with `__`. Forge reserves these names.

Anything else the build writes is shipped too: chunks, lazily loaded chunks, hashed file names and assets.

The generated application meets these rules except for the relative paths. Make the following change for your bundler:

:::code-group

```ts{4}[Vite: vite.config.mts]
export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/apps/<ui-kit-app-name>',
  base: './',
  // Keep the rest of the generated configuration.
}));
```

```html[Vite: index.html]
<!-- Delete this line from the generated index.html -->
<base href="/" />
```

```js{6}[Webpack: webpack.config.js]
new NxAppWebpackPlugin({
  tsConfig: './tsconfig.app.json',
  compiler: 'babel',
  main: './src/main.tsx',
  index: './src/index.html',
  baseHref: false,
  // Keep the rest of the generated options.
}),
```

:::

- **Vite:** add `base: './'` to `vite.config.mts`, and delete `<base href="/" />` from the generated `index.html`.
- **Webpack:** set `baseHref` to `false` instead of `'/'`, so that Nx writes no `<base>` tag into `index.html`.

## Updating the application code

The generated React application is not compatible with UI Kit. Replace the `app.tsx` and `main.tsx` files with the following example content:

:::code-group

```tsx[app.tsx]
import { Text } from '@forge/react';

const App = () => <Text>👋 Hello world!</Text>;

export default App;
```

```tsx[main.tsx]
import React from 'react';
import ForgeReconciler from '@forge/react';
import App from './app/app';

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
```

:::

## Wiring the UI Kit project

The final step is to connect the UI Kit project to the Forge application. This step is crucial for Nx Forge to [register the dependency with the Nx project graph](../concepts/project-graph) and for the Nx Forge package task to assemble the Forge app correctly.

In the Forge app project, open the generated `manifest.yml` file and add a UI Kit module and the corresponding resource entry. Keep the generated `app` section as it is. The example below adds the `jira:globalPage` module and the `global-page` resource declaration.

:::code-group

```yaml{2-8,12-17}[manifest.yml]:line-numbers
modules:
  jira:globalPage:
    - key: global-page
      title: UI Kit Example
      render: native
      resource: global-page
      resolver:
        function: resolver
  function:
    - key: resolver
      handler: index.handler
resources:
  - key: global-page
    path: '<ui-kit-app-name>'
    bundler: manual@2026
    tunnel:
      port: 4200
app:
  id: ari:cloud:ecosystem::app/to-be-generated
  runtime:
    name: nodejs24.x
  package:
    bundler: manual@2026
    path: functions
```

:::

- `path` must reference the UI Kit project name from the previous step. In a TypeScript solution workspace, it is the package name of the UI Kit project, which starts with `@`, so keep the quotes. The [`package`](../reference/executors#package) task copies the project's build output into the artifact directory and replaces the project name with the path of that copy. Refer to [the project graph concept documentation](../concepts/project-graph) for further details.
- `bundler: manual@2026` is the manual bundling configuration. It makes the Forge CLI ship the build output as it is. It is separate from `app.package`, which only covers functions.
- `tunnel.port` is the port of the project's dev server. [`nx tunnel`](../reference/executors#tunnel) starts the project's `serve` target on it, and `forge tunnel` forwards to it. Without a tunnel port, `forge tunnel` serves the packaged build output as static files, and changes only show after you build and package the app again.

With the default Nx workspace configuration, [the task pipeline](https://nx.dev/features/run-tasks#defining-a-task-pipeline) is preconfigured such that before running the `build` target, it needs to run the `build` target on all the projects the current project depends on. This means if we run:

```shell
nx build <nx-forge-app-name>
```

Nx will invoke the `build` target of the UI Kit app first and then invoke the `build` target for the Forge app itself. We can now build our complete Forge application with a single command.
