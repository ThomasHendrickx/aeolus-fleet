import type { FleetId } from '@aeolus-fleet/common';
import { assert, beforeEach, describe, expect, it } from 'vitest';

import { addAgentShip, addViewerShip, crewAboard, deliveryInFlight, initialiseFleet, operatorCaller, withInstallationSettings } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import type { ShipCaller } from './caller.js';
import { createReadFleetLimits, type ReadFleetLimits } from './read-fleet-limits.js';

const MB = 1024 ** 2;
const GB = 1024 ** 3;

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
      mediaStorage: { limit: null, used: 0 },
      retention: { days: null, isSetForFleet: false, keptFrom: null },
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
      mediaStorage: { limit: null, used: 0 },
      retention: { days: 30, isSetForFleet: false, keptFrom: null },
    });
  });

  it('gives the media storage limit that applies with the plain bytes of the media files the fleet holds (decision 0076)', async () => {
    // Given a media storage limit of 5 GB for every fleet, and a fleet that holds 2 media files of 3 MB together.
    withInstallationSettings(core, { defaultMediaStorageLimit: 5 * GB });
    core.state.mediaUsage.push({ fleetId, files: 2, bytes: 3 * MB });

    // When its limits are read.
    const limits = await readLimits(argo);

    // Then the limit comes with the bytes used.
    expect(limits.mediaStorage).toEqual({ limit: 5 * GB, used: 3 * MB });
  });

  it("gives the fleet's own media storage limit where it set one: 0 is no media", async () => {
    withInstallationSettings(core, { defaultMediaStorageLimit: 5 * GB });
    const defaults = await core.fleets.limitSettings(fleetId);
    assert(defaults);

    await core.fleets.setLimitSettings(fleetId, { ...defaults, mediaStorage: { kind: 'fleet', limit: 0 } });

    expect((await readLimits(argo)).mediaStorage).toEqual({ limit: 0, used: 0 });
  });

  it('distinguishes retention explicitly set for the fleet from the installation default', async () => {
    withInstallationSettings(core, { defaultRetentionDays: 30 });
    const keptFrom = new Date('2026-09-04T11:00:00.000Z');
    core.state.fleetPrunes.push({ fleetId, prunedAt: core.clock.now(), keptFrom });
    const defaults = await core.fleets.limitSettings(fleetId);
    assert(defaults);

    await core.fleets.setLimitSettings(fleetId, { ...defaults, retention: { kind: 'fleet', days: 1 } });
    expect((await readLimits(argo)).retention).toEqual({ days: 1, isSetForFleet: true, keptFrom });
    await core.fleets.setLimitSettings(fleetId, { ...defaults, retention: { kind: 'fleet', days: null } });
    expect(await readLimits(argo)).toEqual({
      ships: { limit: null, count: 1 },
      dailyMessages: { limit: null, count: 0, resetsAt: new Date('2026-10-05T00:00:00.000Z') },
      mediaStorage: { limit: null, used: 0 },
      retention: { days: null, isSetForFleet: true, keptFrom },
    });
    await core.fleets.setLimitSettings(fleetId, defaults);
    expect((await readLimits(argo)).retention).toEqual({ days: 30, isSetForFleet: false, keptFrom });
  });

  it('says where its finished history begins once a pruning pass let older history go', async () => {
    withInstallationSettings(core, { defaultRetentionDays: 30 });
    core.state.fleetPrunes.push({ fleetId, prunedAt: new Date('2026-10-04T11:00:30.000Z'), keptFrom: new Date('2026-09-04T11:00:00.000Z') });

    await expect(readLimits(argo)).resolves.toMatchObject({ retention: { days: 30, keptFrom: new Date('2026-09-04T11:00:00.000Z') } });
  });
});
