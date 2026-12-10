# The Nx build is the only bundler and Forge ships its output

The app's Nx `build` target produces the one and only bundle of a Forge app, and the Forge CLI ships it unchanged through manual packaging (`app.package.bundler: manual@2026`). Before, `forge deploy` and `forge tunnel` bundled the build output a second time from the artifact directory, which resolved npm dependencies from the wrong place (it fails under pnpm and other non-hoisted layouts), required a generated `package.json` that the Forge CLI never reads, forced the output into a `src` folder, and gained nothing because Forge's bundler inlines everything anyway. Manual packaging is the only mode; there is no opt-out.

## Build contract

nx-forge depends on the build output, not on the bundler that produced it. The `build` target writes to `<artifact directory>/functions`:

- `index.js` is CommonJS and exports the handlers the manifest refers to.
- Everything is inlined except Node built-ins: workspace libraries and npm dependencies.
- A source map may sit next to it (`index.js.map`).

nx-forge scaffolds and tests Webpack (the default) and esbuild against this contract.

### UI Kit resources

A UI Kit resource is the last part of an app that the Forge CLI used to bundle again: `package` pointed the resource `path` at an entry file, and Forge bundled it and generated its own `index.html`. That forced users to strip `index.html`, chunks and hashed file names from the UI Kit build, and lazily loaded chunks were never uploaded. With the manual bundling configuration on the resource (`bundler: manual@2026`, separate from `app.package`), the Forge CLI uploads the resource directory as it is, like Custom UI, and only adds its bridge scripts to the HTML `<head>`. The build of a UI Kit project writes:

- `index.html` at the output root, or one `<entryKey>.html` per key when the resource uses an `entry` map. For UI Kit, the Forge CLI derives these names from the keys, and manifest validation requires each map value to name the same file, for example `global: global.html`.
- Scripts and assets referenced with relative paths, because Forge serves the resource under a path prefix: no `<base href="/">`.
- Compiled JavaScript only, with no JSX or TypeScript. The automatic JSX runtime works.
- No file name that starts with `__`, which Forge reserves.

Everything else is shipped as it is, including chunks, lazily loaded chunks, hashed file names and CSS. The apps that `@nx/react:app` generates with Webpack or Vite meet the contract after one change each to make paths relative, verified by deploys with lazily loaded chunks.

Until the next major version, the manual bundling configuration is opt-in: a UI Kit resource without it keeps the old behaviour and `package` logs a deprecation warning. Turning it on before the build output meets the contract would make the next deploy fail, and a fixed migration cannot safely rewrite a user's bundler configuration, so users migrate each project themselves, or with a coding agent, following the guide.

Forge's experimental worker runtime (`EXP_FORGE_UI_WORKER_RUNTIME`) builds a second, Web Worker copy of each UI Kit resource at `__worker__/main.js`. A prebuilt resource cannot provide it until Atlassian defines a manual bundling contract for it.

## Consequences

- **`package` checks completeness.** Forge ships the bundle as it is, so a module the bundle loads but does not contain only fails when a function is invoked. `forge lint` and `forge deploy` pass, and `forge tunnel` inside a workspace resolves the module from the workspace `node_modules`, which hides the problem locally. `package` therefore fails if the bundle loads a module that is neither a Node built-in nor a file in the bundle folder; `allowMissingModules` names optional requires that the code handles itself. The check reads the bundle with acorn, a small JavaScript parser that nx-forge pins: the bundle is plain JavaScript, and the TypeScript compiler API would tie the check to whichever TypeScript version the workspace installs.
- **`package` checks UI Kit HTML entry points.** For a UI Kit resource with the manual bundling configuration, `package` points `path` at the build output directory and fails if it has no `index.html`, instead of leaving the user to hit Forge's `MissingHtmlEntrypointError` at `forge deploy`. A resource with an `entry` map is left to Forge.
- **The tunnel serves UI Kit dev servers.** With the manual bundling configuration, `forge tunnel` no longer bundles or watches a UI Kit resource: it forwards to `tunnel.port` when one is set and serves the directory as static files otherwise. `nx tunnel` therefore starts the `serve` target of such a resource when it has a `tunnel.port`, as for Custom UI.
- **Manual Forge packaging is configured in the source manifest.** The generator writes the configuration, the migration backfills it and `package` validates it instead of injecting it, so the committed manifest is the one Forge receives.
- Forge lint parses JavaScript only under `./src`, so it no longer inspects function code.
