import { describe, expect, it } from 'vitest';

import { reportCrewStatusInputSchema } from './crew-request.js';
import { approvalsStatusSchema } from './approvals.js';

const entry = {
  at: '2026-12-01T10:00:00.000Z',
  action: 'Bash: rm -rf build',
  trigger: { kind: 'guard-ask', rule: 'ask.commands rm -rf', set: 'no-destructive', commit: '8d41e07' },
  outcome: 'allowed-once',
  decidedBy: { kind: 'person' },
  chain: ['build-7'],
};

describe('approvals in a crew status (#2122)', () => {
  it('keeps the open count and the recent entries as the trierarch wrote them', () => {
    const approvals = { open: 1, recent: [entry, { ...entry, trigger: { kind: 'harness-permission' }, outcome: 'not-asked', decidedBy: null, chain: [] }] };

    expect(approvalsStatusSchema.parse(approvals)).toEqual(approvals);
  });

  it.each(['allowed-once', 'allowed-session', 'denied', 'not-asked', 'withdrawn'])('accepts the outcome %s', (outcome) => {
    expect(approvalsStatusSchema.safeParse({ open: 0, recent: [{ ...entry, outcome }] }).success).toBe(true);
  });

  it('refuses an unknown outcome, more than 20 recent entries and a decider with a ship id', () => {
    expect(approvalsStatusSchema.safeParse({ open: 0, recent: [{ ...entry, outcome: 'maybe' }] }).success).toBe(false);
    expect(approvalsStatusSchema.safeParse({ open: 0, recent: Array.from({ length: 21 }, () => entry) }).success).toBe(false);
    expect(approvalsStatusSchema.safeParse({ open: 0, recent: [{ ...entry, decidedBy: { kind: 'person', shipId: 'shp_01m3tbfspe96yf1rnr4ank9h1a' } }] }).success).toBe(false);
  });

  it('rides on reportCrewStatus, optional', () => {
    const base = { shipId: 'shp_01m3tbfspe96yf1rnr4ank9h1a', status: 'running' };

    expect(reportCrewStatusInputSchema.safeParse(base).success).toBe(true);
    expect(reportCrewStatusInputSchema.safeParse({ ...base, approvals: { open: 0, recent: [entry] } })).toMatchObject({ success: true });
  });
});

const askingFailed = {
  kind: 'asking-failed',
  at: '2026-12-02T10:04:00.000Z',
  firstAt: '2026-12-02T10:00:00.000Z',
  count: 4,
  action: 'Bash: rm -rf build',
  trigger: { kind: 'harness-permission' },
  cause: 'The fleet did not answer whoami.',
};

const answerNotCounted = {
  kind: 'answer-not-counted',
  at: '2026-12-02T10:05:00.000Z',
  firstAt: '2026-12-02T10:05:00.000Z',
  count: 1,
  action: 'Bash: git push origin main',
  trigger: { kind: 'guard-ask', rule: 'ask.commands git push', set: 'no-push', commit: '8d41e07' },
  cause: 'owner',
  messageId: 'msg_01m8vc45a920c40h6kd9ex6p84',
};

describe('approval problems in a crew status (#2144)', () => {
  it('accepts an asking failure and a rejected answer, newest first, as the trierarch wrote them', () => {
    const approvals = { open: 1, recent: [], problems: [answerNotCounted, askingFailed] };

    expect(approvalsStatusSchema.parse(approvals)).toEqual(approvals);
  });

  it.each(['question', 'owner', 'root', 'decided-by'])('accepts the failed check %s on a rejected answer', (cause) => {
    expect(approvalsStatusSchema.safeParse({ open: 1, recent: [], problems: [{ ...answerNotCounted, cause }] }).success).toBe(true);
  });

  it('accepts approvals without problems and keeps them omitted', () => {
    expect(approvalsStatusSchema.parse({ open: 0, recent: [] })).toEqual({ open: 0, recent: [] });
  });

  it.each([
    ['an unknown kind', { ...askingFailed, kind: 'send-failed' }],
    ['a stray key', { ...answerNotCounted, sender: 'build-7' }],
    ['a messageId on an asking failure', { ...askingFailed, messageId: answerNotCounted.messageId }],
    ['a rejected answer without its messageId', { ...answerNotCounted, messageId: undefined }],
    ['a rejected answer with a free text cause', { ...answerNotCounted, cause: 'The answer came from build-7.' }],
    ['an asking failure with an empty cause', { ...askingFailed, cause: '' }],
    ['an asking failure with a cause over 500 characters', { ...askingFailed, cause: 'x'.repeat(501) }],
    ['a count of 0', { ...askingFailed, count: 0 }],
    ['a first time later than the latest', { ...askingFailed, firstAt: '2026-12-02T10:05:00.000Z' }],
    ['a messageId that is no message id', { ...answerNotCounted, messageId: 'shp_01m3tbfspe96yf1rnr4ank9h1a' }],
  ])('refuses %s', (_name, problem) => {
    expect(approvalsStatusSchema.safeParse({ open: 1, recent: [], problems: [problem] }).success).toBe(false);
  });

  it('refuses more than 20 problems', () => {
    expect(approvalsStatusSchema.safeParse({ open: 1, recent: [], problems: Array.from({ length: 21 }, () => askingFailed) }).success).toBe(false);
  });
});
