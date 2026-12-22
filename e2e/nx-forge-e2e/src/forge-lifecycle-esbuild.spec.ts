import { describeForgeLifecycle } from './utils/forge-lifecycle';

describeForgeLifecycle('esbuild', {
  layout: 'ts-solution',
  packageManager: 'pnpm',
});
