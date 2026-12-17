import { z } from 'zod';

import { idSchema } from '../ids/index.js';
import { idempotencyKeySchema } from './idempotency-key.js';
import { modelSchema } from './message.js';
import { questionSchema } from './question.js';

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
  sendOutsideConfirmationOutputSchema.extend({ state: z.literal('stored'), questionState: z.literal('open') }),
]);
