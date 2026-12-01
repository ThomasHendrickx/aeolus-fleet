import { z } from 'zod';

import { idSchema } from '../ids/index.js';
import { shipHandleSchema } from './fleet.js';
import { harnessSchema } from './ship.js';

/**
 * The approval path (docs/design/approval-path/README.md, section 4.1): an
 * approval request is a question (decision 0038) whose payload carries an
 * optional `approval` field, and its answer may carry one too. Core
 * shape-checks them as it checks every new question and never acts on them;
 * the asking ship's trierarch and every relaying owner read them.
 */

const textSchema = z.string().min(1);

/** The names of the ships a request passed: the asking ship first, each agent adding its own as it passes it up. */
const chainSchema = z.array(shipHandleSchema).min(1);

/** What a request names of its trigger: a guard `ask` rule, with its set and commit, or the harness's own permission prompt. */
const triggerSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('guard-ask'), rule: textSchema, set: textSchema, commit: textSchema }),
  z.object({ kind: z.literal('harness-permission') }),
]);

/** The request's `approval`: the asking ship, the exact action (known secrets masked, cut at 4 KB), why, the trigger and the chain. */
export const approvalRequestSchema = z
  .object({
    requestId: z.uuid(),
    ship: z.object({ id: idSchema('ship'), name: shipHandleSchema }),
    action: z.object({
      harness: harnessSchema,
      tool: textSchema,
      input: z.record(z.string(), z.unknown()),
      /** How many bytes of the input were cut at 4 KB; 0 when none. */
      cutBytes: z.int().min(0),
    }),
    /** The handed task, or null when none is handed. */
    why: z.object({ task: z.object({ messageId: idSchema('message'), headline: textSchema }).nullable() }),
    trigger: triggerSchema,
    chain: chainSchema,
  })
  .refine(({ ship, chain }) => chain[0] === ship.name, { message: 'The chain starts with the asking ship', path: ['chain'] });

export type ApprovalRequest = z.infer<typeof approvalRequestSchema>;

/** Who decided: an agent or app by its ship name, or a person, never named down the chain. */
const decidedBySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('agent'), name: shipHandleSchema }),
  z.strictObject({ kind: z.literal('app'), name: shipHandleSchema }),
  z.strictObject({ kind: z.literal('person') }),
]);

/** The answer's `approval`: the request it decides, who decided, and the chain it came down. */
export const approvalAnswerSchema = z.object({ requestId: z.uuid(), decidedBy: decidedBySchema, chain: chainSchema });

export type ApprovalAnswer = z.infer<typeof approvalAnswerSchema>;
