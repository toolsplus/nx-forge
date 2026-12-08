import { ExecutorContext, logger } from '@nx/devkit';
import { DeployExecutorOptions } from './schema';
import { runForgeCommandAsync } from '../../utils/forge/async-commands';
import { assertSupportedForgeCli } from '../../utils/forge/forge-cli-version';
import { transformManifestYml } from './lib/transform-manifest-yml';

const normalizeOptions = (
  options: DeployExecutorOptions,
  context: ExecutorContext
): DeployExecutorOptions => {
  const isEnvironmentName = (
    c?: string
  ): c is DeployExecutorOptions['environment'] =>
    ['development', 'staging', 'production'].includes(c ?? '');

  if (isEnvironmentName(context.configurationName)) {
    return {
      ...options,
      environment: context.configurationName,
    };
  } else {
    return options;
  }
};

export default async function runExecutor(
  rawOptions: DeployExecutorOptions,
  context: ExecutorContext
) {
  const options = normalizeOptions(rawOptions, context);

  try {
    await assertSupportedForgeCli();
  } catch (err) {
    logger.error(err instanceof Error ? err.message : String(err));
    return { success: false };
  }

  if (options.manifestTransform && options.manifestTransform !== '') {
    logger.info(
      `Applying Forge manifest transformation ${
        context.configurationName ? `(${context.configurationName})` : ''
      }: ${options.manifestTransform}`
    );
    await transformManifestYml(
      { ...options, manifestTransform: options.manifestTransform },
      context
    );
  }

  const args = [
    'deploy',
    `--environment=${options.environment}`,
    ...(options.verbose === true ? ['--verbose'] : []),
    ...(options.verify === false ? ['--no-verify'] : []),
    ...(options.interactive === false ? ['--non-interactive'] : []),
    ...(options.approve?.length ? ['--approve', ...options.approve] : []),
    ...(options.majorVersion !== undefined
      ? ['--major-version', `${options.majorVersion}`]
      : []),
  ];

  logger.log(`Running: forge ${args.join(' ')}`);

  await runForgeCommandAsync(args, {
    cwd: options.outputPath,
  });

  logger.log('✅ Forge app deployed');
  return {
    success: true,
  };
}
