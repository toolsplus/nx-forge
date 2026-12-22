import { resolve } from 'path';
import type { NormalizedOptions, RegisterExecutorOptions } from '../schema';

export function normalizeOptions(
  options: RegisterExecutorOptions,
  root: string,
  projectRoot: string
): NormalizedOptions {
  return {
    ...options,
    root,
    projectRoot,
    outputPath: resolve(root, options.outputPath),
  };
}
