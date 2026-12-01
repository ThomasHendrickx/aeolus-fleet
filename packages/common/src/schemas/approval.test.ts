import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { answerJsonSchema, answerSchema, questionJsonSchema, questionSchema } from './question.js';

// The approved example of docs/design/approval-path/README.md, section 4.1.
const REQUEST_ID = '6a0f3c1e-2b4d-4f8a-9e1c-3d5b7f9a1c2e';
const QUESTION_ID = '3f1c2a9e-7b4d-4e8a-9c1f-2d6b8e0a5c47';

function anApproval(overrides: Record<string, unknown> = {}) {
  return {
    requestId: REQUEST_ID,
    ship: { id: 'shp_01m473j7hp3x6gha0gzs1mnf88', name: 'build-7' },
    action: { harness: 'claude-code', tool: 'Bash', input: { command: 'rm -rf build' }, cutBytes: 0 },
    why: { task: { messageId: 'msg_01m473j7hp3x6gha0gzs1mnf88', headline: 'Clean and rebuild the site' } },
    trigger: { kind: 'guard-ask', rule: 'ask.commands rm -rf', set: 'no-destructive', commit: '8d41e07' },
    chain: ['build-7'],
    ...overrides,
  };
}

function anApprovalRequest(approval: unknown = anApproval()) {
  return {
    id: QUESTION_ID,
    title: 'Approve: Run `rm -rf build` (ship build-7)',
    context: 'build-7 asks to run rm -rf build.',
    options: [
      { key: 1, label: 'Allow once', detail: 'This exact action, one time.' },
      { key: 2, label: 'Allow for this session', detail: 'This exact action, as often as the ship needs it, until it is released.' },
      { key: 3, label: 'Deny', detail: '' },
    ],
    pick: { option: 3, why: 'Nothing runs without your yes.' },
    approval,
  };
}

function anAnswerApproval(overrides: Record<string, unknown> = {}) {
  return { requestId: REQUEST_ID, decidedBy: { kind: 'person' }, chain: ['build-7', 'orchestrator-1'], ...overrides };
}

describe('the approval field on a question', () => {
  it('accepts the approved example as it is', () => {
    expect(questionSchema.parse(anApprovalRequest())).toEqual(anApprovalRequest());
  });

  it('keeps a question without approval a question', () => {
    const question = Object.fromEntries(Object.entries(anApprovalRequest()).filter(([key]) => key !== 'approval'));

    expect(questionSchema.parse(question)).toEqual(question);
  });

  it('accepts a request with no handed task', () => {
    expect(questionSchema.safeParse(anApprovalRequest(anApproval({ why: { task: null } }))).success).toBe(true);
  });

  it("accepts Claude Code's permission prompt as the trigger", () => {
    expect(questionSchema.safeParse(anApprovalRequest(anApproval({ trigger: { kind: 'harness-permission' } }))).success).toBe(true);
  });

  it('accepts an input cut at 4 KB, saying how much was cut, and a chain an agent passed up', () => {
    const approval = anApproval({ action: { harness: 'codex', tool: 'shell', input: { command: 'cat big' }, cutBytes: 12_288 }, chain: ['build-7', 'orchestrator-1'] });

    expect(questionSchema.safeParse(anApprovalRequest(approval)).success).toBe(true);
  });

  it.each([
    { label: 'a request id that is no uuid', approval: anApproval({ requestId: 'r1' }), field: 'approval.requestId' },
    { label: 'no request id', approval: anApproval({ requestId: undefined }), field: 'approval.requestId' },
    { label: 'a ship id that is no ship id', approval: anApproval({ ship: { id: 'msg_01m473j7hp3x6gha0gzs1mnf88', name: 'build-7' } }), field: 'approval.ship.id' },
    { label: 'a ship without its name', approval: anApproval({ ship: { id: 'shp_01m473j7hp3x6gha0gzs1mnf88' } }), field: 'approval.ship.name' },
    { label: 'no action', approval: anApproval({ action: undefined }), field: 'approval.action' },
    { label: 'an action without its harness', approval: anApproval({ action: { tool: 'Bash', input: {}, cutBytes: 0 } }), field: 'approval.action.harness' },
    { label: 'an action without its tool', approval: anApproval({ action: { harness: 'claude-code', tool: '', input: {}, cutBytes: 0 } }), field: 'approval.action.tool' },
    { label: 'an input that is no object', approval: anApproval({ action: { harness: 'claude-code', tool: 'Bash', input: 'rm -rf build', cutBytes: 0 } }), field: 'approval.action.input' },
    { label: 'a negative cut', approval: anApproval({ action: { harness: 'claude-code', tool: 'Bash', input: {}, cutBytes: -1 } }), field: 'approval.action.cutBytes' },
    { label: 'a cut that is no whole number', approval: anApproval({ action: { harness: 'claude-code', tool: 'Bash', input: {}, cutBytes: 1.5 } }), field: 'approval.action.cutBytes' },
    { label: 'no why', approval: anApproval({ why: undefined }), field: 'approval.why' },
    { label: 'a why without its task', approval: anApproval({ why: {} }), field: 'approval.why.task' },
    { label: 'a task without its headline', approval: anApproval({ why: { task: { messageId: 'msg_01m473j7hp3x6gha0gzs1mnf88' } } }), field: 'approval.why.task.headline' },
    { label: 'a task message id that is no message id', approval: anApproval({ why: { task: { messageId: 'm1', headline: 'Rebuild' } } }), field: 'approval.why.task.messageId' },
    { label: 'a trigger of another kind', approval: anApproval({ trigger: { kind: 'guess' } }), field: 'approval.trigger.kind' },
    { label: 'a guard ask without its commit', approval: anApproval({ trigger: { kind: 'guard-ask', rule: 'ask.commands rm -rf', set: 'no-destructive' } }), field: 'approval.trigger.commit' },
    { label: 'an empty chain', approval: anApproval({ chain: [] }), field: 'approval.chain' },
    { label: 'a chain that does not start with the asking ship', approval: anApproval({ chain: ['orchestrator-1', 'build-7'] }), field: 'approval.chain' },
    { label: 'a chain entry that is no ship name', approval: anApproval({ chain: ['build-7', 'Orchestrator 1!'] }), field: 'approval.chain.1' },
    { label: 'approval that is no object', approval: 'approve', field: 'approval' },
  ])('refuses $label, naming $field', ({ approval, field }) => {
    const checked = questionSchema.safeParse(anApprovalRequest(approval));

    expect(checked.success).toBe(false);
    expect(checked.error?.issues.map(({ path }) => path.join('.'))).toContain(field);
  });
});

describe('the approval field on an answer', () => {
  it.each([
    { label: 'a person decided', decidedBy: { kind: 'person' } },
    { label: 'an agent decided', decidedBy: { kind: 'agent', name: 'orchestrator-1' } },
    { label: 'an app decided', decidedBy: { kind: 'app', name: 'bridge' } },
  ])('accepts an option with approval: $label', ({ decidedBy }) => {
    const answer = { questionId: QUESTION_ID, option: 1, approval: anAnswerApproval({ decidedBy }) };

    expect(answerSchema.parse(answer)).toEqual(answer);
  });

  it('accepts a note alone with approval, which denies', () => {
    const answer = { questionId: QUESTION_ID, note: 'Not on main.', approval: anAnswerApproval() };

    expect(answerSchema.parse(answer)).toEqual(answer);
  });

  it('keeps an answer without approval an answer', () => {
    expect(answerSchema.parse({ questionId: QUESTION_ID, option: 3 })).toEqual({ questionId: QUESTION_ID, option: 3 });
  });

  it.each([
    { label: 'a request id that is no uuid', approval: anAnswerApproval({ requestId: 'r1' }), field: 'approval.requestId' },
    { label: 'no decidedBy', approval: anAnswerApproval({ decidedBy: undefined }), field: 'approval.decidedBy' },
    { label: 'a person named', approval: anAnswerApproval({ decidedBy: { kind: 'person', name: 'Thomas' } }), field: 'approval.decidedBy' },
    { label: 'an agent without its name', approval: anAnswerApproval({ decidedBy: { kind: 'agent' } }), field: 'approval.decidedBy.name' },
    { label: 'a decider of another kind', approval: anAnswerApproval({ decidedBy: { kind: 'argo' } }), field: 'approval.decidedBy.kind' },
    { label: 'no chain', approval: anAnswerApproval({ chain: undefined }), field: 'approval.chain' },
    { label: 'an empty chain', approval: anAnswerApproval({ chain: [] }), field: 'approval.chain' },
  ])('refuses $label, naming $field', ({ approval, field }) => {
    const checked = answerSchema.safeParse({ questionId: QUESTION_ID, option: 1, approval });

    expect(checked.success).toBe(false);
    expect(checked.error?.issues.flatMap(issuePaths)).toContain(field);
  });
});

/** An issue's path, and the paths inside it when it is a union's: the answer is a union of an option and a note alone. */
function issuePaths(issue: z.core.$ZodIssue): string[] {
  const own = issue.path.join('.');
  if (issue.code !== 'invalid_union') {
    return [own];
  }
  return [own, ...issue.errors.flat().flatMap((inner) => issuePaths({ ...inner, path: [...issue.path, ...inner.path] }))];
}

describe('the exported JSON Schema', () => {
  it("carries the question's approval field, optional", () => {
    expect(questionJsonSchema).toEqual(z.toJSONSchema(questionSchema));
    expect(questionJsonSchema).toMatchObject({
      properties: { approval: { required: ['requestId', 'ship', 'action', 'why', 'trigger', 'chain'] } },
    });
    expect(questionJsonSchema.required).not.toContain('approval');
  });

  it("carries the answer's approval field, optional, in each answer form", () => {
    expect(answerJsonSchema).toEqual(z.toJSONSchema(answerSchema));
    const approval = { type: 'object', required: ['requestId', 'decidedBy', 'chain'] };
    expect(answerJsonSchema).toMatchObject({
      anyOf: [
        { required: ['questionId', 'option'], properties: { approval } },
        { required: ['questionId', 'note'], properties: { approval } },
      ],
    });
  });
});
