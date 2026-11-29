import { beforeEach, describe, expect, it } from 'vitest';

import { crewAboard, initialiseFleet, messagingUseCases, operatorCaller, registryUseCases, sealFleet, SESSION_MODEL } from '../../../test/support/core-fixtures.js';
import { shipWithScopes } from '../../../test/support/crew-fixtures.js';
import { createInMemoryCore, type InMemoryCore } from '../../../test/support/in-memory.js';
import { newKey } from '../../testing/keys.js';
import { refusalOf, unwrap } from '../../testing/result.js';
import type { Crew, ShipCaller } from '../shared/caller.js';
import { DATA_KEY_CACHE_MS } from './data-keys.js';
import { createReadSchedule, type ReadSchedule } from './read-schedule.js';
import type { MessageToSchedule } from './schedule-message.js';

const PAYLOAD = 'Check in at the café';

let core: InMemoryCore;
let argo: ShipCaller;
let scout: Crew;
let read: ReadSchedule;

beforeEach(async () => {
  core = createInMemoryCore('2026-10-29T09:00:00.000Z');
  argo = operatorCaller(await initialiseFleet(core));
  scout = crewAboard(core, await shipWithScopes({ argo, registry: registryUseCases(core) }, { name: 'scout', type: 'reviewer', scopes: ['fleet:read'] }));
  read = createReadSchedule({ uow: core.uow, sealing: core.sealing });
});

function aSchedule(selector: MessageToSchedule['selector'] = { kind: 'ship', name: 'scout' }): MessageToSchedule {
  return { selector, payload: PAYLOAD, model: SESSION_MODEL, idempotencyKey: newKey(), timing: { kind: 'once', at: new Date('2026-10-29T10:00:00.000Z') } };
}

describe('reading one schedule', () => {
  it('answers the stored payload and names the label values the ship can read', async () => {
    const registry = registryUseCases(core);
    const label = unwrap(await registry.defineLabel(argo, { key: 'team', values: ['a'] }));
    const [value] = label.values;
    if (value === undefined) throw new Error('The team label has no value a');
    await registry.assignLabel(argo, { shipId: scout.shipId, valueId: value.id }).then(unwrap);
    const input = aSchedule({ kind: 'label', valueIds: [value.id] });
    const { scheduleId } = unwrap(await messagingUseCases(core).scheduleMessage(scout, input));

    const named = unwrap(await read(scout, { scheduleId }));
    const byId = unwrap(await read({ ...scout, scopes: ['messages:send'] }, { scheduleId }));

    expect(named).toMatchObject({
      payload: PAYLOAD,
      schedule: { id: scheduleId, idempotencyKey: input.idempotencyKey, send: { model: SESSION_MODEL } },
      labelValues: [{ valueId: value.id, key: 'team', value: 'a' }],
    });
    expect(byId.labelValues).toEqual([]);
  });

  it("refuses another ship's sealed schedule before its unavailable key is needed", async () => {
    const companyKey = await sealFleet(core, scout.fleetId);
    const lookout = crewAboard(core, await shipWithScopes({ argo, registry: registryUseCases(core) }, { name: 'lookout', type: 'reviewer', scopes: ['fleet:manage'] }));
    const { scheduleId } = unwrap(await messagingUseCases(core).scheduleMessage(scout, aSchedule()));
    await core.keyVault.disable(companyKey);
    core.clock.advance(DATA_KEY_CACHE_MS + 1);

    const result = await read(lookout, { scheduleId });

    expect(refusalOf(result).kind).toBe('SCHEDULE_NOT_FOUND');
    expect(core.state.events.filter((event) => event.type === 'FleetKeyUnavailable')).toEqual([]);
  });
});
