# Workspace layout

This document describes the idea behind using Nx to structure and build Forge applications.

:::details What is Nx?
In one sentence, Nx is an open-source build system that provides tools and techniques for enhancing developer productivity, optimizing CI performance, and maintaining code quality.

<iframe width="560" height="315" src="https://www.youtube.com/embed/-_4WMl-Fn0w?si=_zWHiOFzci0Oo0lb" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>
:::

The schema below illustrates a typical layout of an Nx workspace when using the Nx Forge plugin. Most notably, [the workspace is structured in to _apps_ and _libs_](https://nx.dev/concepts/more-concepts/applications-and-libraries). This distinction allows a more modular architecture by following a separation of concerns methodology, incentivizing the organization of our source code and logic into smaller, more focused, and highly cohesive units.

```
my-nx-workspace/
├── apps
│   ├── my-forge-app-1
│   │   |── src
│   │   |── manifest.yml
│   │   |── project.json
│   ├── my-forge-app-2
│   │   |── src
│   │   |── manifest.yml
│   │   |── project.json
│   ├── custom-ui-a
│   ├── ui-kit-ui-b
├── libs
|   ├── shared-api-code
|   ├── shared-ui-code
├── dist
├── nx.json
└── package.json
```

`/apps/` contains application projects such as one or more Forge applications or Custom UI projects. This is the main entry point for a runnable application. We recommend keeping applications as lightweight as possible, with all the heavy lifting being by libraries that are imported by each application.

`/libs/` contains library projects. This is where all shared code goes. There could be many kinds of libraries, for example, model libraries, data access, or UI libraries. Each library defines its external API so that boundaries between libraries remain clear.

`/dist/` contains the build output. Look here if you would like to inspect the compiled code and what's being deployed.

## Classic and TypeScript solution workspaces

Nx links the projects of a workspace in one of two ways, and Nx Forge supports both. The app generator detects which one a workspace uses.

In a **classic workspace**, a project is defined by its `project.json`, and projects import each other through TypeScript path aliases in `tsconfig.base.json`. The bundler resolves a library import to the library's source code. This is the layout above, which `create-nx-workspace --no-workspaces` creates. _Classic workspace_ is our name for it. The Nx documentation describes it as a workspace that uses TypeScript path aliases.

In a **TypeScript solution workspace**, each project is a package of the package manager workspaces, linked through TypeScript project references. A project is defined by its `package.json`, with its Nx configuration in the `nx` section, and its project name is the package name, for example `@acme/my-forge-app`. This is the layout that `create-nx-workspace --preset=ts` creates and [the one Nx recommends for new workspaces](https://nx.dev/docs/kb/typescript-project-linking). It differs from a classic workspace in a few ways:

- A Forge app depends on a workspace library by listing it in the `dependencies` of its `package.json`, for example `"@acme/shared-api-code": "workspace:*"` with pnpm.
- An import of a library resolves through the library's package `exports`. They usually point to the library's build output, so the app's `build` target builds the libraries it depends on first. [`nx tunnel`](../reference/executors#tunnel) builds them too before it starts.
- A resource `path` in the manifest names the resource project, by default with its package name, for example `@acme/custom-ui-a`, and [`package`](../reference/executors#package) copies its build output to `resources/@acme/custom-ui-a` in the artifact directory.
- Each Forge app's artifact directory is the `dist` folder inside the project, instead of a folder in the workspace's `dist`.
- A Webpack build doesn't check types, because Nx has a separate `typecheck` target for that. Type errors therefore pass `build`, `package`, `deploy` and a Webpack-based `nx tunnel`. esbuild still checks types, in builds and in watch mode. To check types before you deploy, refer to [Checking types before packaging](../guides/getting-started#checking-types-before-packaging).

Both layouts build the same bundle: a single CommonJS file, whatever module system the TypeScript configuration sets. Don't add a `"type": "module"` field to the app's `package.json`. The generated Webpack configuration is a CommonJS file, and `nx tunnel` runs the bundle inside the project folder, where the field would make Node load it as an ES module.

To move an existing workspace to this layout, refer to [Migrating to a TypeScript solution workspace](../guides/migrating-to-a-typescript-solution-workspace).

## Build output

Each Forge app gets its own build output folder, its _artifact directory_. In a classic workspace, it is a folder in the workspace's `dist`, for example `dist/apps/my-forge-app-1`. In a TypeScript solution workspace, it is the `dist` folder of the project, for example `apps/my-forge-app-1/dist`. After the `build` and `package` targets have run, it contains everything the Forge CLI deploys:

```
dist/apps/my-forge-app-1/
├── functions
│   ├── index.js
│   ├── index.js.map
│   └── assets
├── resources
│   ├── custom-ui-a
│   └── ui-kit-ui-b
└── manifest.yml
```

## Benefits

### Maintain one or more Forge apps in the same workspace

The workspace layout allows maintaining one or more Forge applications within the same workspace, making code sharing between multiple Forge apps easy. This is great, for example, when building similar Forge apps for different Atlassian products or sharing an API contract between a Forge resolver implementation and a Custom UI.

### Build and test individual components independently

The fact that Forge application projects, Custom UI projects, and shared library projects can be laid out and managed as individual pieces allows building and testing each part completely independent of each other.

### Typescript by default

When using Nx with Javascript, it defaults to Typescript. Nx provides and largely manages the Typescript setup. This includes importing code between projects and inheriting Typescript settings across the Nx workspace. Overall, there is little to no setup effort involved on the developer's part.

### Scaling

Similar to the previous point, because [Nx knows about project and task dependencies](project-graph), it can build Forge applications that are split into many different pieces in a single command. Nx will build each dependent part before building the Forge application itself. Among many other features, Nx also provides tooling to [enforce module boundaries](https://nx.dev/recipes/enforce-module-boundaries#enforce-module-boundaries) and [cache task results](https://nx.dev/features/cache-task-results) to maintain a snappy experience.
