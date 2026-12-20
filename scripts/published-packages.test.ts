import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { PUBLISHED_PACKAGES } from './set-version.ts';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

const packResultSchema = z.array(z.object({ files: z.array(z.object({ path: z.string() })) })).length(1);

/** The paths npm would put in the package's tarball. */
function tarballFiles(name: string): string[] {
  const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--workspace', `@aeolus-fleet/${name}`], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const [result] = packResultSchema.parse(JSON.parse(output));
  return result?.files.map((file) => file.path) ?? [];
}

describe.each(PUBLISHED_PACKAGES)('the published package %s', (name) => {
  it('ships the LICENSE', { timeout: 30_000 }, () => {
    expect(tarballFiles(name)).toContain('LICENSE');
  });
});

describe('the published package console', () => {
  const standalone = join(repositoryRoot, 'packages', 'console', '.next', 'standalone');

  /** Writes stand-ins for files next build writes into .next/standalone, so the test needs no build. */
  function withStandIns(
    { paths, output = standalone }: { paths: readonly string[]; output?: string },
    check: () => void,
  ): void {
    const created: string[] = [];
    try {
      for (const path of paths) {
        const file = join(output, path);
        if (existsSync(file)) continue;

        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, '{}', { flag: 'wx' });
        created.push(file);
      }
      check();
    } finally {
      for (const file of created) {
        rmSync(file, { force: true });
      }
    }
  }

  it('preserves the built console entry point during package checks', () => {
    const output = mkdtempSync(join(tmpdir(), 'aeolus-console-output-'));
    const entry = 'packages/console/server.js';
    const builtServer = join(output, entry);
    const contents = 'console.log("Console server");';
    try {
      mkdirSync(dirname(builtServer), { recursive: true });
      writeFileSync(builtServer, contents);

      withStandIns({ paths: [entry], output }, () => {
        expect(readFileSync(builtServer, 'utf8')).toBe(contents);
      });

      expect(readFileSync(builtServer, 'utf8')).toBe(contents);
    } finally {
      rmSync(output, { recursive: true, force: true });
    }
  });

  it('ships the standalone server with the modules it traced', { timeout: 30_000 }, () => {
    withStandIns({ paths: ['packages/console/server.js', 'node_modules/aeolus-published-packages-test/index.js'] }, () => {
      expect(tarballFiles('console')).toEqual(
        expect.arrayContaining(['.next/standalone/packages/console/server.js', '.next/standalone/node_modules/aeolus-published-packages-test/index.js']),
      );
    });
  });

  it('ships no source maps of the server build', { timeout: 30_000 }, () => {
    withStandIns({ paths: ['packages/console/.next/server/aeolus-published-packages-test.js.map'] }, () => {
      expect(tarballFiles('console').filter((path) => path.endsWith('.map'))).toEqual([]);
    });
  });

  it('installs no dependency: the standalone output holds what it runs', () => {
    const manifest = z.object({ dependencies: z.record(z.string(), z.string()).optional() }).parse(JSON.parse(readFileSync(join(repositoryRoot, 'packages', 'console', 'package.json'), 'utf8')));
    expect(manifest.dependencies).toBeUndefined();
  });
});
