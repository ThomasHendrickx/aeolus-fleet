import { idSchema, type Scope } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { crewShip, identityUseCases, initialiseFleet, messagingUseCases, operatorCaller, registryUseCases, sealFleet, SESSION_MODEL } from '../../../test/support/core-fixtures.js';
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

async function aCrew(name: string, scope: Scope): Promise<Crew> {
  const ship = await shipWithScopes({ argo, registry: registryUseCases(core) }, { name, type: 'reviewer', scopes: [scope] });
  return unwrap(await identityUseCases(core).authenticate.byCrewToken(crewShip(core, ship)));
}

beforeEach(async () => {
  core = createInMemoryCore('2026-10-29T09:00:00.000Z');
  argo = operatorCaller(await initialiseFleet(core));
  scout = await aCrew('scout', 'fleet:read');
  read = createReadSchedule({ uow: core.uow, sealing: core.sealing });
});

function aSchedule(selector: MessageToSchedule['selector'] = { kind: 'ship', name: 'scout' }): MessageToSchedule {
  return { selector, payload: PAYLOAD, model: SESSION_MODEL, idempotencyKey: newKey(), timing: { kind: 'once', at: new Date('2026-10-29T10:00:00.000Z') } };
}

describe('reading one schedule', () => {
  it('answers the stored payload and names the label values the ship can read', async () => {
    const registry = registryUseCases(core);
    const label = unwrap(await registry.defineLabel(argo, { key: 'team', values: ['a'] }));
    const valueId = idSchema('labelValue').parse(label.values[0]?.id);
    const recipient = await shipWithScopes({ argo, registry }, { name: 'chief', type: 'chief-of-staff', scopes: [] });
    unwrap(await registry.assignLabel(argo, { shipId: recipient.shipId, valueId }));
    const input = aSchedule({ kind: 'label', valueIds: [valueId] });
    const { scheduleId } = unwrap(await messagingUseCases(core).scheduleMessage(scout, input));

    const named = unwrap(await read(scout, { scheduleId }));
    const byId = unwrap(await read({ ...scout, scopes: ['messages:send'] }, { scheduleId }));

    expect(named).toMatchObject({
      payload: PAYLOAD,
      schedule: { id: scheduleId, idempotencyKey: input.idempotencyKey, send: { model: SESSION_MODEL } },
      labelValues: [{ valueId, key: 'team', value: 'a' }],
    });
    expect(byId.labelValues).toEqual([]);
  });

  it("refuses another ship's sealed schedule before its unavailable key is needed", async () => {
    const companyKey = await sealFleet(core, scout.fleetId);
    const lookout = await aCrew('lookout', 'fleet:manage');
    const { scheduleId } = unwrap(await messagingUseCases(core).scheduleMessage(scout, aSchedule()));
    await core.keyVault.disable(companyKey);
    core.clock.advance(DATA_KEY_CACHE_MS + 1);

    const result = await read(lookout, { scheduleId });

    expect(refusalOf(result).kind).toBe('SCHEDULE_NOT_FOUND');
    expect(core.state.events.filter((event) => event.type === 'FleetKeyUnavailable')).toEqual([]);
  });
});
