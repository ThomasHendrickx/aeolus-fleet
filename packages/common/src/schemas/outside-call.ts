import { z } from 'zod';

import { idSchema } from '../ids/index.js';
import { idempotencyKeySchema } from './idempotency-key.js';
import { modelSchema } from './message.js';
import { outsideConfirmationAnswerSchema, questionSchema } from './question.js';

export const registerOutsideCallInputSchema = z.object({
  callId: z.uuid(),
  deliveryId: idSchema('delivery'),
  callingShipId: idSchema('ship'),
});

export const registerOutsideCallOutputSchema = registerOutsideCallInputSchema.pick({ callId: true });

export const sendOutsideConfirmationInputSchema = z.object({
  callId: z.uuid(),
  idempotencyKey: idempotencyKeySchema,
  model: modelSchema.optional(),
  deadline: z.iso.datetime(),
  question: questionSchema,
});

export const sendOutsideConfirmationOutputSchema = z.object({
  messageId: idSchema('message'),
  questionId: z.uuid(),
});

export const resolveOutsideConfirmationInputSchema = z.object({ idempotencyKey: idempotencyKeySchema });
export const resolveOutsideConfirmationOutputSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('sealed') }),
  sendOutsideConfirmationOutputSchema.extend({ state: z.literal('stored'), nextQuestion: sendOutsideConfirmationOutputSchema.optional(), questionState: z.enum(['open', 'withdrawn', 'answered']) }),
]);

export const withdrawOutsideConfirmationInputSchema = z.object({
  messageId: idSchema('message'),
  questionId: z.uuid(),
  model: modelSchema.optional(),
});

export const storedOutsideConfirmationAnswerSchema = outsideConfirmationAnswerSchema.extend({ messageId: idSchema('message') });
export type StoredOutsideConfirmationAnswer = z.infer<typeof storedOutsideConfirmationAnswerSchema>;

const answeredOutsideConfirmationSchema = z.object({
  state: z.literal('answered'), answer: storedOutsideConfirmationAnswerSchema,
});

const prunedOutsideConfirmationAnswerSchema = outsideConfirmationAnswerSchema.pick({ option: true }).extend({
  state: z.literal('answerPruned'), answerMessageId: idSchema('message'), wasNoteDeleted: z.boolean(),
});

export const withdrawOutsideConfirmationOutputSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('withdrawn'), withdrawalMessageId: idSchema('message').nullable() }),
  answeredOutsideConfirmationSchema,
  prunedOutsideConfirmationAnswerSchema,
]);

export const outsideConfirmationQuestionSchema = questionSchema.safeExtend({
  callId: z.uuid(),
  deadline: z.iso.datetime(),
});

export const outsideCallDelegationInputSchema = z.object({
  proxyShipId: idSchema('ship'),
  callId: z.uuid(),
  agentShipId: idSchema('ship'),
});

export const outsideCallDelegationOutputSchema = z.strictObject({});

export const advanceOutsideConfirmationInputSchema = sendOutsideConfirmationInputSchema.extend({
  previous: sendOutsideConfirmationOutputSchema,
  recipientShipId: idSchema('ship'),
  relayReplyMessageId: idSchema('message').optional(),
});

export const advanceOutsideConfirmationOutputSchema = z.discriminatedUnion('state', [
  sendOutsideConfirmationOutputSchema.extend({ state: z.literal('stored') }),
  answeredOutsideConfirmationSchema,
  prunedOutsideConfirmationAnswerSchema,
]);
