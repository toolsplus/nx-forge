import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { WorkspaceLayout } from './test-workspace';

export interface ProjectConfiguration {
  name: string;
  tags?: string[];
  targets?: Record<string, unknown>;
}

export const readJsonFile = <T>(path: string): T =>
  JSON.parse(readFileSync(path, 'utf8'));

export const readProjectConfiguration = (
  workspaceDirectory: string,
  projectRoot: string
): ProjectConfiguration => {
  const projectJsonPath = join(workspaceDirectory, projectRoot, 'project.json');
  if (existsSync(projectJsonPath)) {
    return readJsonFile(projectJsonPath);
  }
  const packageJson = readJsonFile<{
    name: string;
    nx?: Partial<ProjectConfiguration>;
  }>(join(workspaceDirectory, projectRoot, 'package.json'));
  return {
    ...packageJson.nx,
    name: packageJson.nx?.name ?? packageJson.name,
  };
};

export const getOutputDirectory = (
  layout: WorkspaceLayout,
  projectRoot: string
): string =>
  layout === 'ts-solution'
    ? join(projectRoot, 'dist')
    : join('dist', projectRoot);
