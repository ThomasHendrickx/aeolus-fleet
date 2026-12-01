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
