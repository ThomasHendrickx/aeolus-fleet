/** Read current send reach between a subscriber and an app ship without using the subscriber's lease. */
import type { ShipId } from '@aeolus-fleet/common';

import { hasScope, type ShipCaller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { reaching, rulesInForceOf, shipAsItIs, type CheckReachTx } from './check-reach.js';
import { allowsReach } from './network-settings.js';

type SendReachTx = Pick<CheckReachTx, 'ships' | 'labels' | 'networkSettings' | 'declaredNetworkRules'>;

export type SendReach = (caller: ShipCaller, input: { senderShipId: ShipId; recipientShipId: ShipId }) => Promise<Result<{ isReachable: boolean }, DomainError<'SCOPE_NOT_HELD'>>>;

export function createSendReach(deps: { uow: UnitOfWork<SendReachTx> }): SendReach {
  return async (caller, { senderShipId, recipientShipId }) => {
    if (caller.kind !== 'app' || !hasScope(caller, 'fleet:read') || !hasScope(caller, 'fleet:on-behalf')) {
      return refuse('SCOPE_NOT_HELD', 'Checking delegated send reach needs an app ship with fleet:read and fleet:on-behalf');
    }
    const { fleetId } = caller;
    return deps.uow.run(async (tx) => {
      const settings = await tx.networkSettings.findForShare(fleetId);
      const sender = await tx.ships.find(fleetId, senderShipId);
      const recipient = await tx.ships.find(fleetId, recipientShipId);
      if (sender?.retiredAt !== null || sender.removedAt !== null || sender.kind === 'operator' || sender.kind === 'viewer' ||
          !sender.scopes.includes('messages:send') || recipient?.kind !== 'app' || recipient.retiredAt !== null || recipient.removedAt !== null ||
          sender.id === recipient.id) {
        return ok({ isReachable: false });
      }
      const rules = await rulesInForceOf(tx, settings);
      const [from, to] = await Promise.all([shipAsItIs(tx, sender), shipAsItIs(tx, recipient)]);
      return ok({ isReachable: allowsReach(rules, { verb: 'send', sender: reaching(from), recipient: reaching(to), isAnswerToSender: false }) });
    });
  };
}
