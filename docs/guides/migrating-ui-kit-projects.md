# Migrating UI Kit projects

This guide migrates a UI Kit project to the [manual bundling configuration](./adding-a-ui-kit-module#wiring-the-ui-kit-project) (`bundler: manual@2026`), so that the Forge CLI ships its build output as Nx built it, as it does for Custom UI.

A UI Kit resource without the manual bundling configuration still works, but the Forge CLI bundles its build output a second time, and the `package` task logs a deprecation warning for it that links to this page. The next major version of Nx Forge requires the manual bundling configuration on every UI Kit resource.

Migrate each UI Kit project in this order. Only add the manual bundling configuration once the build output meets the rules, because the next deploy fails otherwise. You can follow these steps yourself or give them to a coding agent.

1. **Update the build configuration.** Earlier versions of the [Adding a UI Kit module](./adding-a-ui-kit-module) guide changed the Webpack configuration for Forge's second bundling. Undo those changes, and make the scripts load with relative paths:
   - **Webpack:** in `webpack.config.js`, set `index: './src/index.html'` and create `src/index.html` if you deleted it. Any HTML file with `<head>` and `<body>` elements works. Set `baseHref: false`. Remove `commonChunk: false` and `runtimeChunk: false`. You can also go back to the generated `outputHashing` value, because hashed file names work.
   - **Vite:** add `base: './'` to the Vite configuration, and delete `<base href="/" />` from `index.html`.
   - **Other bundlers:** make the build meet the [build output rules](./adding-a-ui-kit-module#updating-the-build-configuration).
2. **Build the project and check the output.** Run `nx build <ui-kit-app-name>` and look at the output directory:
   - `index.html` is at the root. If the resource has an `entry` map, there is one `<entryKey>.html` per key instead, for example `global.html` for the key `global`.
   - Each HTML file has no `<base href="/">` tag, and its script and stylesheet references are relative, for example `./main.js` or `./assets/index-a1b2c3.js`, not `/main.js`.
   - The output contains no `.jsx`, `.ts` or `.tsx` files.
   - No file name starts with `__`.
3. **Add the manual bundling configuration.** In the Forge app's `manifest.yml`, add `bundler: manual@2026` to the UI Kit resource. Leave `path` as the project name. If the resource has an `entry` map, change each value to the key's HTML file, for example `global: global.html` instead of `global: src/global.tsx`.
4. **Build and package the app.** Run `nx build <nx-forge-app-name>`, which also builds the UI Kit project, and then `nx package <nx-forge-app-name>`. `package` no longer logs the deprecation warning for the resource, and in the artifact directory's `manifest.yml`, the resource `path` points at the build output directory, for example `resources/<ui-kit-app-name>`, instead of a JavaScript file.
5. **Deploy and check the module.** Run `nx deploy <nx-forge-app-name>` and open the UI Kit module in the product.
6. **Check the tunnel.** If the resource has a `tunnel.port`, run `nx tunnel <nx-forge-app-name>`. It now starts the project's `serve` target on that port, and `forge tunnel` forwards to it.
