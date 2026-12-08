import { logger } from '@nx/devkit';
import { readForgeCommandOutput } from './async-commands';
import { assertSupportedForgeCli } from './forge-cli-version';

jest.mock('./async-commands', () => ({
  readForgeCommandOutput: jest.fn(),
}));

const readForgeCommandOutputMock = jest.mocked(readForgeCommandOutput);

describe('assertSupportedForgeCli', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    readForgeCommandOutputMock.mockReset();
  });

  it.each(['15.1.0\n', '15.2.0\n', '16.0.0\n', '16.1.0-next.3\n'])(
    'accepts Forge CLI %j',
    async (output) => {
      readForgeCommandOutputMock.mockResolvedValue(output);

      await expect(assertSupportedForgeCli()).resolves.toBeUndefined();
      expect(readForgeCommandOutputMock).toHaveBeenCalledWith(['--version']);
    }
  );

  it.each(['15.0.9\n', '14.2.0\n', '9.99.99\n'])(
    'rejects Forge CLI %j, which does not support manual Forge packaging',
    async (output) => {
      readForgeCommandOutputMock.mockResolvedValue(output);

      await expect(assertSupportedForgeCli()).rejects.toThrow(
        `Nx Forge needs Forge CLI 15.1.0 or later, which supports manual Forge packaging, but found ${output.trim()}.`
      );
    }
  );

  it('fails if the Forge CLI cannot run', async () => {
    readForgeCommandOutputMock.mockRejectedValue(
      new Error('spawn forge ENOENT')
    );

    await expect(assertSupportedForgeCli()).rejects.toThrow(
      'Could not run the Forge CLI to check its version: spawn forge ENOENT.'
    );
  });

  it('warns and continues if the output has no version', async () => {
    readForgeCommandOutputMock.mockResolvedValue('unexpected output\n');
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);

    await expect(assertSupportedForgeCli()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        "Could not read the Forge CLI version from 'unexpected output'"
      )
    );
  });
});
