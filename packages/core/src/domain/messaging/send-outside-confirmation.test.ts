import { sendOutsideConfirmationInputSchema } from '@aeolus-fleet/common';
import { expect, it } from 'vitest';

import { aQuestion } from '../../../test/support/formatted-message-fixtures.js';
import { initialiseFleet, messagingUseCases, operatorCaller } from '../../../test/support/core-fixtures.js';
import { createInMemoryCore } from '../../../test/support/in-memory.js';

it('refuses to create a question for an unregistered outside call', async () => {
  const core = createInMemoryCore('2026-12-17T00:00:00Z');
  const caller = operatorCaller(await initialiseFleet(core));
  const { sendOutsideConfirmation } = messagingUseCases(core);
  const input = sendOutsideConfirmationInputSchema.parse({
    callId: 'c5276ef6-23ad-472e-9fd5-d43ccda40e18',
    deadline: '2026-12-17T01:00:00Z',
    idempotencyKey: 'outside-call-hop-one',
    question: aQuestion(),
  });

  const result = await sendOutsideConfirmation(caller, input);

  expect(result).toMatchObject({ isOk: false, error: { kind: 'DELIVERY_NOT_FOUND' } });
  expect(core.state.messages).toEqual([]);
  expect(core.state.deliveries).toEqual([]);
});
