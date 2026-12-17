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
    callId: z.uuid().nullable(), deadline: z.date().nullable(),
    nextMessageId: idSchema('message').nullable(), nextQuestionId: z.uuid().nullable(),
    answerMessageId: idSchema('message').nullable(), answerOption: z.bigint().transform(Number).pipe(z.int().positive()).nullable(),
    answerHadNote: z.boolean().nullable(), isWithdrawn: z.boolean(), recipientShipId: idSchema('ship').nullable(), withdrawalMessageId: idSchema('message').nullable(),
  }).transform(({ callId, deadline, nextMessageId, nextQuestionId, answerMessageId, answerOption, answerHadNote, recipientShipId, withdrawalMessageId, ...row }) => ({
    ...row,
    callId: callId ?? undefined,
    deadline: deadline ?? undefined,
    nextQuestion: nextMessageId && nextQuestionId ? { messageId: nextMessageId, questionId: nextQuestionId } : undefined,
    acceptedAnswer: answerMessageId !== null && answerOption !== null && answerHadNote !== null
      ? { messageId: answerMessageId, option: answerOption, hasNote: answerHadNote }
      : undefined,
    recipientShipId: recipientShipId ?? undefined,
    withdrawalMessageId: withdrawalMessageId ?? undefined,
  })),
]));

export function confirmationSendKeyStatement(key: SenderKey): Prisma.Sql {
  return Prisma.sql`
    SELECT message_id AS "messageId", question_id AS "questionId", request_hash AS "requestHash",
           recipient_ship_id AS "recipientShipId", is_withdrawn AS "isWithdrawn", answer_message_id AS "answerMessageId",
           call_id AS "callId", deadline, next_message_id AS "nextMessageId", next_question_id AS "nextQuestionId",
           answer_option AS "answerOption", answer_had_note AS "answerHadNote", withdrawal_message_id AS "withdrawalMessageId"
    FROM confirmation_send_keys
    WHERE fleet_id = ${key.fleetId} AND sender_ship_id = ${key.senderShipId} AND idempotency_key = ${key.idempotencyKey}
  `;
}

export function confirmationQuestionStatement(fleetId: FleetId, identity: ConfirmationIdentity): Prisma.Sql {
  return Prisma.sql`
    SELECT message_id AS "messageId", question_id AS "questionId", request_hash AS "requestHash",
           recipient_ship_id AS "recipientShipId", is_withdrawn AS "isWithdrawn", answer_message_id AS "answerMessageId",
           call_id AS "callId", deadline, next_message_id AS "nextMessageId", next_question_id AS "nextQuestionId",
           answer_option AS "answerOption", answer_had_note AS "answerHadNote", withdrawal_message_id AS "withdrawalMessageId"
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
        INSERT INTO confirmation_send_keys (fleet_id, sender_ship_id, idempotency_key, message_id, question_id, request_hash, recipient_ship_id, call_id, deadline)
        VALUES (${key.fleetId}, ${key.senderShipId}, ${key.idempotencyKey}, ${stored.messageId}, ${stored.questionId}::uuid, ${stored.requestHash}, ${stored.recipientShipId ?? null}, ${stored.callId ?? null}::uuid, ${stored.deadline ?? null})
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
        UPDATE confirmation_send_keys SET answer_message_id = ${answer.acceptedAnswer.messageId},
          answer_option = ${BigInt(answer.acceptedAnswer.option)}, answer_had_note = ${answer.acceptedAnswer.hasNote}
        WHERE fleet_id = ${fleetId} AND sender_ship_id = ${answer.senderShipId}
          AND message_id = ${answer.messageId} AND question_id = ${answer.questionId}::uuid
      `;
    },

    async recordWithdrawal(fleetId, closure) {
      await db.$executeRaw`
        UPDATE confirmation_send_keys
        SET is_withdrawn = true, withdrawal_message_id = ${closure.withdrawalMessageId},
          next_message_id = ${closure.nextQuestion?.messageId ?? null}, next_question_id = ${closure.nextQuestion?.questionId ?? null}::uuid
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
