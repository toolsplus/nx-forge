import { logger } from '@nx/devkit';
import { readForgeCommandOutput } from './async-commands';

/** Earliest Forge CLI version that supports manual Forge packaging. */
const MINIMUM_VERSION: readonly number[] = [15, 1, 0];
export const MINIMUM_FORGE_CLI_VERSION = MINIMUM_VERSION.join('.');

const parseVersion = (text: string): readonly number[] | undefined =>
  text
    .match(/(\d+)\.(\d+)\.(\d+)/)
    ?.slice(1)
    .map(Number);

const isAtLeast = (
  version: readonly number[],
  minimum: readonly number[]
): boolean => {
  const index = version.findIndex((part, i) => part !== minimum[i]);
  return index === -1 || version[index] > minimum[index];
};

/**
 * Checks that the Forge CLI that Nx Forge runs supports manual Forge
 * packaging, so that an outdated CLI fails before it starts a deployment or
 * tunnel instead of during it.
 *
 * Warns and continues if the version cannot be read from the CLI output.
 *
 * @throws Error if the Forge CLI cannot run or is older than {@link MINIMUM_FORGE_CLI_VERSION}
 */
export async function assertSupportedForgeCli(): Promise<void> {
  const output = await readForgeCommandOutput(['--version']).catch(
    (err: unknown) => {
      throw new Error(
        `Could not run the Forge CLI to check its version: ${
          err instanceof Error ? err.message : String(err)
        }. Install Forge CLI ${MINIMUM_FORGE_CLI_VERSION} or later.`
      );
    }
  );

  const version = parseVersion(output);
  if (version === undefined) {
    logger.warn(
      `Could not read the Forge CLI version from '${output.trim()}'. Nx Forge needs Forge CLI ${MINIMUM_FORGE_CLI_VERSION} or later.`
    );
    return;
  }

  if (!isAtLeast(version, MINIMUM_VERSION)) {
    throw new Error(
      `Nx Forge needs Forge CLI ${MINIMUM_FORGE_CLI_VERSION} or later, which supports manual Forge packaging, but found ${version.join(
        '.'
      )}. Update the Forge CLI, for example with 'npm install -g @forge/cli@latest', and update '@forge/cli' wherever your workspace or CI pins it.`
    );
  }
}
