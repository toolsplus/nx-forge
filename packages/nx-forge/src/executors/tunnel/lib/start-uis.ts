import { ExecutorContext } from '@nx/devkit';
import { runTarget } from './run-target';

export async function startUIs(
  uiProjectConfigs: { projectName: string; port: number }[],
  context: ExecutorContext
) {
  const uiIters: AsyncIterable<{ success: boolean }>[] = [];

  for (const config of uiProjectConfigs) {
    uiIters.push(
      await runTarget(
        { project: config.projectName, target: 'serve' },
        { port: config.port },
        context
      )
    );
  }
  return uiIters;
}
