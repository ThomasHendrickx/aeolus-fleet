import { createIdGenerator } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { acceptConfirmationSend, resolveConfirmationSend, type ConfirmationSendKey } from './confirmation-send-key.js';

const ids = createIdGenerator();
const messageId = ids('message');
const questionId = 'c5276ef6-23ad-472e-9fd5-d43ccda40e18';
const created: ConfirmationSendKey = { state: 'stored', messageId, questionId, requestHash: 'first request' };

describe('an outside confirmation send key', () => {
  it('seals an unused key and refuses a delayed creation', () => {
    const resolution = resolveConfirmationSend(undefined);

    expect(resolution).toEqual({ state: 'sealed' });
    expect(acceptConfirmationSend(resolution, 'first request')).toMatchObject({
      isOk: false, error: { kind: 'IDEMPOTENCY_KEY_REUSED' },
    });
  });

  it('returns the original question identity when creation won before sealing', () => {
    expect(resolveConfirmationSend(created)).toEqual(created);
  });

  it('replays the original identity from the durable key after history is pruned', () => {
    expect(acceptConfirmationSend(created, 'first request')).toEqual({ isOk: true, value: created });
  });

  it('refuses the same key for a different request', () => {
    expect(acceptConfirmationSend(created, 'other request')).toMatchObject({
      isOk: false, error: { kind: 'IDEMPOTENCY_KEY_REUSED' },
    });
  });
});
