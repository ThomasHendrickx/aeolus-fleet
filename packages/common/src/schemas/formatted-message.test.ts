import { describe, expect, it } from 'vitest';

import { createIdGenerator } from '../ids/index.js';
import { askInputSchema, stepInputSchema, withdrawInputSchema } from './formatted-message.js';

const newId = createIdGenerator();

const toOne = { selector: { kind: 'ship', name: 'argo' }, model: 'claude-opus-5-5', idempotencyKey: 'mockup-review-1' } as const;
const question = { ...toOne, id: '0b8f4c1e-3c55-4d4f-9a52-6c1f1f7f2a10', title: 'Which header?', context: 'The mockup is attached', options: [{ key: 1, label: 'Left' }] };
const step = { ...toOne, id: '6a1d0e2b-58c4-4f0a-8b0f-3c2e7a9d4b11', title: 'Sign the release', why: 'The screenshot shows the form' };

describe('media on ask and step (decision 0076, R6, scenario 18)', () => {
  it('takes 1 to 10 media ids, in their order, on a question and on a step', () => {
    const ten = Array.from({ length: 10 }, () => newId('media'));

    expect(askInputSchema.parse({ ...question, media: ten }).media).toEqual(ten);
    expect(stepInputSchema.parse({ ...step, media: ten }).media).toEqual(ten);
  });

  it('refuses 11 media ids and an empty list, naming the field', () => {
    for (const media of [Array.from({ length: 11 }, () => newId('media')), []]) {
      for (const parsed of [askInputSchema.safeParse({ ...question, media }), stepInputSchema.safeParse({ ...step, media })]) {
        expect(parsed.success).toBe(false);
        expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['media']);
      }
    }
  });

  it('refuses a media id named twice on a step, naming the field', () => {
    const one = newId('media');
    const parsed = stepInputSchema.safeParse({ ...step, media: [one, one] });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['media']);
  });

  it('takes a question and a step that name none, as before', () => {
    expect(askInputSchema.parse(question)).not.toHaveProperty('media');
    expect(stepInputSchema.parse(step)).not.toHaveProperty('media');
  });

  it('leaves media off a withdrawal, which names only the uuid', () => {
    const parsed = withdrawInputSchema.parse({ ...toOne, target: { kind: 'question', questionId: question.id }, media: [newId('media')] });

    expect(parsed).not.toHaveProperty('media');
  });
});
