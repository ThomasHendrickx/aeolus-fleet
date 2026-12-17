import { idSchema } from '@aeolus-fleet/common';
import { z } from 'zod';

import type { MessageRepository, SenderKey } from '../../domain/messaging/ports.js';
import type { SendOutsideConfirmationTx } from '../../domain/messaging/send-outside-confirmation.js';
import type { Db } from './client.js';
import { Prisma } from './generated/client.js';

const keyRowSchema = z.array(z.union([
  z.object({ messageId: z.null(), questionId: z.null(), requestHash: z.null() }),
  z.object({ messageId: idSchema('message'), questionId: z.uuid(), requestHash: z.string() }),
]));

export function confirmationSendKeyStatement(key: SenderKey): Prisma.Sql {
  return Prisma.sql`
    SELECT message_id AS "messageId", question_id AS "questionId", request_hash AS "requestHash"
    FROM confirmation_send_keys
    WHERE fleet_id = ${key.fleetId} AND sender_ship_id = ${key.senderShipId} AND idempotency_key = ${key.idempotencyKey}
  `;
}

export function createPrismaConfirmationSendKeys(
  db: Db,
  messages: Pick<MessageRepository, 'lockIdempotencyKey'>,
): SendOutsideConfirmationTx['confirmationSendKeys'] {
  return {
    async findForUpdate(key) {
      await messages.lockIdempotencyKey(key);
      const [row] = keyRowSchema.parse(await db.$queryRaw(confirmationSendKeyStatement(key)));
      if (!row) {
        return undefined;
      }
      return row.messageId === null ? { state: 'sealed' } : { state: 'stored', ...row };
    },

    async store(key, stored) {
      await db.$executeRaw`
        INSERT INTO confirmation_send_keys (fleet_id, sender_ship_id, idempotency_key, message_id, question_id, request_hash)
        VALUES (${key.fleetId}, ${key.senderShipId}, ${key.idempotencyKey}, ${stored.messageId}, ${stored.questionId}::uuid, ${stored.requestHash})
      `;
    },

    async seal(key) {
      await db.$executeRaw`
        INSERT INTO confirmation_send_keys (fleet_id, sender_ship_id, idempotency_key)
        VALUES (${key.fleetId}, ${key.senderShipId}, ${key.idempotencyKey})
      `;
    },
  };
}
