import { idSchema, type FleetId, type MessageId } from '@aeolus-fleet/common';
import { z } from 'zod';

import type { MessageRepository, SenderKey } from '../../domain/messaging/ports.js';
import type { SendOutsideConfirmationTx } from '../../domain/messaging/send-outside-confirmation.js';
import type { ConfirmationIdentity } from '../../domain/messaging/confirmation-answer-send.js';
import type { WithdrawOutsideConfirmationTx } from '../../domain/messaging/withdraw-outside-confirmation.js';
import type { Db } from './client.js';
import { Prisma } from './generated/client.js';

const keyRowSchema = z.array(z.union([
  z.object({ messageId: z.null(), questionId: z.null(), requestHash: z.null() }),
  z.object({
    messageId: idSchema('message'), questionId: z.uuid(), requestHash: z.string(),
    answerMessageId: idSchema('message').nullable(), isWithdrawn: z.boolean(), recipientShipId: idSchema('ship').nullable(), withdrawalMessageId: idSchema('message').nullable(),
  }).transform(({ answerMessageId, recipientShipId, withdrawalMessageId, ...row }) =>
    ({ ...row, answerMessageId: answerMessageId ?? undefined, recipientShipId: recipientShipId ?? undefined, withdrawalMessageId: withdrawalMessageId ?? undefined })),
]));

export function confirmationSendKeyStatement(key: SenderKey): Prisma.Sql {
  return Prisma.sql`
    SELECT message_id AS "messageId", question_id AS "questionId", request_hash AS "requestHash",
           recipient_ship_id AS "recipientShipId", is_withdrawn AS "isWithdrawn", answer_message_id AS "answerMessageId", withdrawal_message_id AS "withdrawalMessageId"
    FROM confirmation_send_keys
    WHERE fleet_id = ${key.fleetId} AND sender_ship_id = ${key.senderShipId} AND idempotency_key = ${key.idempotencyKey}
  `;
}

export function confirmationQuestionStatement(fleetId: FleetId, identity: ConfirmationIdentity): Prisma.Sql {
  return Prisma.sql`
    SELECT message_id AS "messageId", question_id AS "questionId", request_hash AS "requestHash",
           recipient_ship_id AS "recipientShipId", is_withdrawn AS "isWithdrawn", answer_message_id AS "answerMessageId", withdrawal_message_id AS "withdrawalMessageId"
    FROM confirmation_send_keys
    WHERE fleet_id = ${fleetId} AND sender_ship_id = ${identity.senderShipId}
      AND message_id = ${identity.messageId} AND question_id = ${identity.questionId}::uuid
    FOR UPDATE
  `;
}

export function confirmationQuestionExistsStatement(fleetId: FleetId, questionId: string): Prisma.Sql {
  return Prisma.sql`
    SELECT EXISTS (
      SELECT 1 FROM confirmation_send_keys WHERE fleet_id = ${fleetId} AND question_id = ${questionId}::uuid
    ) AS "exists"
  `;
}

export function acceptedConfirmationAnswerStatement(fleetId: FleetId, answerMessageId: MessageId): Prisma.Sql {
  return Prisma.sql`
    SELECT EXISTS (
      SELECT 1 FROM confirmation_send_keys WHERE fleet_id = ${fleetId} AND answer_message_id = ${answerMessageId}
    ) AS "exists"
  `;
}

export function createPrismaConfirmationSendKeys(
  db: Db,
  messages: Pick<MessageRepository, 'lockIdempotencyKey'>,
): SendOutsideConfirmationTx['confirmationSendKeys'] & WithdrawOutsideConfirmationTx['confirmationSendKeys'] {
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
        INSERT INTO confirmation_send_keys (fleet_id, sender_ship_id, idempotency_key, message_id, question_id, request_hash, recipient_ship_id)
        VALUES (${key.fleetId}, ${key.senderShipId}, ${key.idempotencyKey}, ${stored.messageId}, ${stored.questionId}::uuid, ${stored.requestHash}, ${stored.recipientShipId ?? null})
      `;
    },

    async findQuestionForUpdate(fleetId, identity) {
      const [row] = keyRowSchema.parse(await db.$queryRaw(confirmationQuestionStatement(fleetId, identity)));
      return row?.messageId ? { state: 'stored', ...row } : undefined;
    },

    async hasAcceptedAnswer(fleetId, messageId) {
      const [row] = z.array(z.object({ exists: z.boolean() })).parse(await db.$queryRaw(acceptedConfirmationAnswerStatement(fleetId, messageId)));
      return row?.exists === true;
    },

    async hasQuestion(fleetId, questionId) {
      const [row] = z.array(z.object({ exists: z.boolean() })).parse(await db.$queryRaw(confirmationQuestionExistsStatement(fleetId, questionId)));
      return row?.exists === true;
    },

    async recordAnswer(fleetId, answer) {
      await db.$executeRaw`
        UPDATE confirmation_send_keys SET answer_message_id = ${answer.answerMessageId}
        WHERE fleet_id = ${fleetId} AND sender_ship_id = ${answer.senderShipId}
          AND message_id = ${answer.messageId} AND question_id = ${answer.questionId}::uuid
      `;
    },

    async recordWithdrawal(fleetId, closure) {
      await db.$executeRaw`
        UPDATE confirmation_send_keys
        SET is_withdrawn = true, withdrawal_message_id = ${closure.withdrawalMessageId}
        WHERE fleet_id = ${fleetId} AND sender_ship_id = ${closure.senderShipId}
          AND message_id = ${closure.messageId} AND question_id = ${closure.questionId}::uuid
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
