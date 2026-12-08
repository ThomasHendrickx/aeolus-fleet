import type { FleetId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { hostedFleet } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { unwrap } from '../../testing/result.js';
import { createGetFleetLimits } from './get-fleet-limits.js';
import { createSetFleetLimits, type SetFleetLimits } from './set-fleet-limits.js';
import { createSetInstallationSettings } from './set-installation-settings.js';

const GB = 1024 ** 3;

let core: InMemoryCore;
let setLimits: SetFleetLimits;
let fleetId: FleetId;

beforeEach(async () => {
  core = createInMemoryCore('2026-10-04T12:00:00.000Z');
  setLimits = createSetFleetLimits({ uow: core.uow, clock: core.clock, ids: core.ids });
  ({ fleetId } = await hostedFleet(core));
  unwrap(
    await createSetInstallationSettings({ uow: core.uow })({
      defaultShipLimit: 10,
      defaultDailyMessageLimit: 1000,
      defaultSchedulesPerShipLimit: 20,
      defaultMinimumScheduleInterval: 60,
      defaultMediaStorageLimit: 5 * GB,
      defaultRetentionDays: 30,
      fleetCap: null,
    }),
  );
  core.state.events.length = 0;
});

describe("setting a fleet's limits", () => {
  it('sets one limit for the fleet, to a number or to no limit, and leaves the other following the default', async () => {
    const limits = unwrap(await setLimits({ fleetId, ships: { kind: 'fleet', limit: 25 } }));

    expect(limits).toEqual({
      fleetId,
      ships: { setting: { kind: 'fleet', limit: 25 }, applies: 25 },
      dailyMessages: { setting: { kind: 'default' }, applies: 1000 },
      schedulesPerShip: { setting: { kind: 'default' }, applies: 20 },
      minimumScheduleInterval: { setting: { kind: 'default' }, applies: 60 },
      mediaStorage: { setting: { kind: 'default' }, applies: 5 * GB },
      retention: { setting: { kind: 'default' }, applies: 30 },
    });
    unwrap(await setLimits({ fleetId, dailyMessages: { kind: 'fleet', limit: null } }));
    await expect(createGetFleetLimits({ uow: core.uow })({ fleetId })).resolves.toMatchObject({
      isOk: true,
      value: { dailyMessages: { setting: { kind: 'fleet', limit: null }, applies: null } },
    });
  });

  it('sets the schedules per ship and the minimum schedule interval for the fleet', async () => {
    const limits = unwrap(await setLimits({ fleetId, schedulesPerShip: { kind: 'fleet', limit: 3 }, minimumScheduleInterval: { kind: 'fleet', limit: null } }));

    expect(limits).toMatchObject({
      schedulesPerShip: { setting: { kind: 'fleet', limit: 3 }, applies: 3 },
      minimumScheduleInterval: { setting: { kind: 'fleet', limit: null }, applies: null },
    });
  });

  it("sets the fleet's own media storage limit in bytes, to 0 for no media and to no limit, and back to the default (decision 0076)", async () => {
    expect(unwrap(await setLimits({ fleetId, mediaStorage: { kind: 'fleet', limit: 20 * GB } })).mediaStorage).toEqual({ setting: { kind: 'fleet', limit: 20 * GB }, applies: 20 * GB });
    expect(unwrap(await setLimits({ fleetId, mediaStorage: { kind: 'fleet', limit: 0 } })).mediaStorage).toEqual({ setting: { kind: 'fleet', limit: 0 }, applies: 0 });
    expect(unwrap(await setLimits({ fleetId, mediaStorage: { kind: 'fleet', limit: null } })).mediaStorage).toEqual({ setting: { kind: 'fleet', limit: null }, applies: null });
    expect(unwrap(await setLimits({ fleetId, mediaStorage: { kind: 'default' } })).mediaStorage).toEqual({ setting: { kind: 'default' }, applies: 5 * GB });
  });

  it("sets the fleet's own retention, a number of days or none, and back to the default", async () => {
    expect(unwrap(await setLimits({ fleetId, retention: { kind: 'fleet', days: 7 } })).retention).toEqual({ setting: { kind: 'fleet', days: 7 }, applies: 7 });
    expect(unwrap(await setLimits({ fleetId, retention: { kind: 'fleet', days: null } })).retention).toEqual({ setting: { kind: 'fleet', days: null }, applies: null });
    expect(unwrap(await setLimits({ fleetId, retention: { kind: 'default' } })).retention).toEqual({ setting: { kind: 'default' }, applies: 30 });
  });

  it('takes a retention of 1 day, the least there is', async () => {
    expect(unwrap(await setLimits({ fleetId, retention: { kind: 'fleet', days: 1 } })).retention.applies).toBe(1);
  });

  it('resets a limit to follow the installation default again', async () => {
    unwrap(await setLimits({ fleetId, ships: { kind: 'fleet', limit: 25 } }));

    const limits = unwrap(await setLimits({ fleetId, ships: { kind: 'default' } }));

    expect(limits.ships).toEqual({ setting: { kind: 'default' }, applies: 10 });
  });

  it('writes FleetLimitsChanged in the fleet, with the settings it now has', async () => {
    unwrap(await setLimits({ fleetId, ships: { kind: 'fleet', limit: 25 } }));

    expect(core.state.events).toEqual([
      expect.objectContaining({
        fleetId,
        type: 'FleetLimitsChanged',
        actor: { kind: 'system' },
        details: {
          ships: 'fleet',
          shipLimit: 25,
          dailyMessages: 'default',
          dailyMessageLimit: null,
          schedulesPerShip: 'default',
          schedulesPerShipLimit: null,
          minimumScheduleInterval: 'default',
          minimumScheduleIntervalLimit: null,
          mediaStorage: 'default',
          mediaStorageLimit: null,
          retention: 'default',
          retentionDays: null,
        },
      }),
    ]);
  });

  it('writes the media storage limit the fleet now has in FleetLimitsChanged', async () => {
    unwrap(await setLimits({ fleetId, mediaStorage: { kind: 'fleet', limit: 20 * GB } }));

    expect(core.state.events).toMatchObject([{ type: 'FleetLimitsChanged', details: { mediaStorage: 'fleet', mediaStorageLimit: 20 * GB } }]);
  });

  it('writes the retention the fleet now has in FleetLimitsChanged', async () => {
    unwrap(await setLimits({ fleetId, retention: { kind: 'fleet', days: 90 } }));

    expect(core.state.events).toMatchObject([{ type: 'FleetLimitsChanged', details: { retention: 'fleet', retentionDays: 90 } }]);
  });

  it('refuses a retention of 0 days and of part of a day, and changes nothing', async () => {
    await expect(setLimits({ fleetId, retention: { kind: 'fleet', days: 0 } })).resolves.toMatchObject({ isOk: false, error: { kind: 'INVALID_RETENTION' } });
    await expect(setLimits({ fleetId, retention: { kind: 'fleet', days: 2.5 } })).resolves.toMatchObject({ isOk: false, error: { kind: 'INVALID_RETENTION' } });
    expect(core.state.events).toEqual([]);
  });

  it('refuses a negative limit, and a fleet the installation does not host', async () => {
    await expect(setLimits({ fleetId, ships: { kind: 'fleet', limit: -1 } })).resolves.toMatchObject({ isOk: false, error: { kind: 'INVALID_LIMIT' } });
    await expect(setLimits({ fleetId, schedulesPerShip: { kind: 'fleet', limit: -1 } })).resolves.toMatchObject({ isOk: false, error: { kind: 'INVALID_LIMIT' } });
    await expect(setLimits({ fleetId, minimumScheduleInterval: { kind: 'fleet', limit: 1.5 } })).resolves.toMatchObject({ isOk: false, error: { kind: 'INVALID_LIMIT' } });
    await expect(setLimits({ fleetId, mediaStorage: { kind: 'fleet', limit: -1 } })).resolves.toMatchObject({ isOk: false, error: { kind: 'INVALID_LIMIT' } });
    await expect(setLimits({ fleetId: core.ids('fleet'), ships: { kind: 'default' } })).resolves.toMatchObject({ isOk: false, error: { kind: 'FLEET_NOT_FOUND' } });
    expect(core.state.events).toEqual([]);
  });
});
