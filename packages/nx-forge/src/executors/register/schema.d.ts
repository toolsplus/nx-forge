export interface RegisterExecutorOptions {
  outputPath: string;
  appName: string;
  verbose: boolean;
  developerSpaceId: string;
  acceptTerms: boolean;
  interactive: boolean;
}

export interface NormalizedOptions extends RegisterExecutorOptions {
  root: string;
  projectRoot: string;
  outputPath: string;
}
