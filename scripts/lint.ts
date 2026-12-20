import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

export function lintPasses(): string[][] {
  const packages = readdirSync('packages', { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `packages/${entry.name}`)
    .sort();
  return [
    ['.', ...packages.flatMap((path) => ['--ignore-pattern', `${path}/**`])],
    ...packages.map((path) => [path]),
  ];
}

if (import.meta.main) {
  // Keep each typed lint pass in its own process. Core and console need more heap with typescript-eslint 8.74.
  const heapByPath: Record<string, number> = { '.': 2048, 'packages/common': 1280, 'packages/ui': 1280, 'packages/core': 4096, 'packages/console': 4096 };
  for (const pass of lintPasses()) {
    const heap = heapByPath[pass[0] ?? ''] ?? 12288;
    const result = spawnSync(process.execPath, [`--max-old-space-size=${String(heap)}`, 'node_modules/eslint/bin/eslint.js', '--max-warnings', '0', ...pass], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  }

  const result = spawnSync(process.execPath, ['scripts/check-train-dependencies.ts'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
