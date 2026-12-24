import { describe, expect, it } from 'vitest';

import { FLEET_URL, historyUseCases, identityUseCases, messagingUseCases, registryUseCases } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore } from '../../../test/support/in-memory.js';
import { buildHttpServer } from './server.js';

// Fastify emits each deprecation once per process: the build below must be the
// first in this file's process, so no other test belongs here.
describe('startup', () => {
  it('emits no deprecation warning while the server is built', async () => {
    const core = createInMemoryCore('2026-09-29T12:00:00.000Z');
    const warnings: NodeJS.ErrnoException[] = [];
    const collect = (warning: NodeJS.ErrnoException) => {
      warnings.push(warning);
    };
    process.on('warning', collect);
    try {
      const server = buildHttpServer({
        fleetUrl: FLEET_URL,
        useCases: {
          ...identityUseCases(core),
          ...registryUseCases(core),
          ...messagingUseCases(core),
          ...historyUseCases(core),
          ping: () => Promise.resolve({ serverTime: core.clock.now(), fleetCount: 0 }),
        },
        checkDatabase: () => Promise.resolve(),
        latestMigration: () => Promise.resolve(null),
        clock: core.clock,
        logger: false,
        consoleOrigin: FLEET_URL,
      });
      // Plugins and their routes are registered when the server gets ready.
      await server.ready();
      await server.close();
      // Node emits warnings on the next tick: wait for one turn of the event loop.
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off('warning', collect);
    }

    // Fastify's deprecations carry the name FastifyDeprecation and a FSTDEP code; Node's own are DeprecationWarning.
    const deprecations = warnings.filter((warning) => warning.name.includes('Deprecation') || (warning.code ?? '').startsWith('FSTDEP'));
    expect(deprecations.map((warning) => `${warning.code}: ${warning.message}`)).toEqual([]);
  });
});
