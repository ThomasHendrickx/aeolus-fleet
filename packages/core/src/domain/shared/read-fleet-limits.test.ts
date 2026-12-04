import type { FleetId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { addAgentShip, addViewerShip, crewAboard, deliveryInFlight, initialiseFleet, operatorCaller, registryUseCases, withInstallationSettings } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { unwrap } from '../../testing/result.js';
import type { ShipCaller } from './caller.js';
import { createReadFleetLimits, type ReadFleetLimits } from './read-fleet-limits.js';

let core: InMemoryCore;
let readLimits: ReadFleetLimits;
let fleetId: FleetId;
let argo: ShipCaller;

beforeEach(async () => {
  core = createInMemoryCore('2026-10-04T12:00:00.000Z');
  readLimits = createReadFleetLimits({ limits: core.fleetLimitReads, clock: core.clock });
  const fleet = await initialiseFleet(core);
  fleetId = fleet.fleetId;
  argo = operatorCaller(fleet);
});

describe("reading the caller's fleet's limits", () => {
  it('leaves the viewer out of quota usage', async () => {
    // Given argo and the fleet's read-only viewer.
    addViewerShip(core, { fleetId });

    // When quota usage is read.
    const limits = await readLimits(argo);

    // Then argo alone uses a ship place.
    expect(limits.ships.count).toBe(1);
  });

  it('gives no limit for either and no retention while none applies, with what each counts', async () => {
    await expect(readLimits(argo)).resolves.toEqual({
      ships: { limit: null, count: 1 },
      dailyMessages: { limit: null, count: 0, resetsAt: new Date('2026-10-05T00:00:00.000Z') },
      retention: { days: null, source: 'default', keptFrom: null },
    });
  });

  it("counts the ships that are not retired, argo included, and the messages stored since 00:00 UTC, against the limits that apply", async () => {
    withInstallationSettings(core, { defaultShipLimit: 10, defaultDailyMessageLimit: 1000, defaultRetentionDays: 30 });
    const scout = addAgentShip(core, { fleetId });
    addAgentShip(core, { fleetId, retiredAt: core.clock.now() });
    const crew = crewAboard(core, { fleetId, shipId: scout.shipId });
    deliveryInFlight(core, { fleetId, shipId: scout.shipId, leaseId: crew.leaseId });
    core.clock.set('2026-10-03T23:00:00.000Z');
    deliveryInFlight(core, { fleetId, shipId: scout.shipId, leaseId: crew.leaseId });
    core.clock.set('2026-10-04T12:00:00.000Z');

    await expect(readLimits(argo)).resolves.toEqual({
      ships: { limit: 10, count: 2 },
      dailyMessages: { limit: 1000, count: 1, resetsAt: new Date('2026-10-05T00:00:00.000Z') },
      retention: { days: 30, source: 'default', keptFrom: null },
    });
  });

  it('distinguishes explicitly unlimited retention from an unset default without moving the kept history cutoff', async () => {
    withInstallationSettings(core, { defaultRetentionDays: 30 });
    const keptFrom = new Date('2026-09-04T11:00:00.000Z');
    core.state.fleetPrunes.push({ fleetId, prunedAt: core.clock.now(), keptFrom });
    unwrap(await registryUseCases(core).setFleetLimits({ fleetId, retention: { kind: 'fleet', days: null } }));

    await expect(readLimits(argo)).resolves.toMatchObject({ retention: { days: null, source: 'fleet', keptFrom } });
  });

  it('distinguishes a one-day fleet override from inherited retention', async () => {
    withInstallationSettings(core, { defaultRetentionDays: 30 });
    const { setFleetLimits } = registryUseCases(core);
    unwrap(await setFleetLimits({ fleetId, retention: { kind: 'fleet', days: 1 } }));

    await expect(readLimits(argo)).resolves.toMatchObject({ retention: { days: 1, source: 'fleet', keptFrom: null } });
    unwrap(await setFleetLimits({ fleetId, retention: { kind: 'default' } }));
    await expect(readLimits(argo)).resolves.toMatchObject({ retention: { days: 30, source: 'default', keptFrom: null } });
  });

  it('says where its finished history begins once a pruning pass let older history go', async () => {
    withInstallationSettings(core, { defaultRetentionDays: 30 });
    core.state.fleetPrunes.push({ fleetId, prunedAt: new Date('2026-10-04T11:00:30.000Z'), keptFrom: new Date('2026-09-04T11:00:00.000Z') });

    await expect(readLimits(argo)).resolves.toMatchObject({ retention: { days: 30, keptFrom: new Date('2026-09-04T11:00:00.000Z') } });
  });
});
