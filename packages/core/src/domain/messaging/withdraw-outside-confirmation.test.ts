import { expect, it } from 'vitest';

import { initialiseFleet, messagingUseCases, operatorCaller } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore } from '../../../test/support/in-memory.js';

it('refuses confirmed withdrawal without a confirmation stored for the authenticated sender', async () => {
  const core = createInMemoryCore('2026-12-17T00:00:00Z');
  const sender = operatorCaller(await initialiseFleet(core));
  const { withdrawOutsideConfirmation } = messagingUseCases(core);

  const result = await withdrawOutsideConfirmation(sender, {
    messageId: core.ids('message'),
    questionId: 'c5276ef6-23ad-472e-9fd5-d43ccda40e18',
  });

  expect(result).toMatchObject({ isOk: false, error: { kind: 'MESSAGE_NOT_FOUND' } });
  expect(core.state.messages).toEqual([]);
  expect(core.state.deliveries).toEqual([]);
});
