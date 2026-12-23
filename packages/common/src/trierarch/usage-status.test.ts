import { describe, expect, it } from 'vitest';

import { usageStatusSchema } from './usage-status.js';

const KNOWN = {
  state: 'known',
  subscriptionId: '3f1c'.repeat(16),
  harness: 'claude-code',
  usedPercent: 90,
  elapsedPercent: 98,
  startsAt: '2026-12-18T15:21:36.000Z',
  resetsAt: '2026-12-25T15:21:36.000Z',
  readAt: '2026-12-25T11:42:00.000Z',
};

const UNKNOWN = { state: 'unknown', subscriptionId: '77d0'.repeat(16), harness: 'claude-code', readAt: '2026-12-23T22:10:00.000Z' };

describe('usageStatusSchema (usage status design, 4.1)', () => {
  it('takes known and unknown subscriptions, with the trierarchs whose subscription has no id kept apart', () => {
    const status = {
      subscriptions: [KNOWN, UNKNOWN, { ...UNKNOWN, subscriptionId: 'a92b'.repeat(16), harness: 'codex', readAt: null }],
      unidentified: [{ trierarchShipId: 'shp_01m473j7hp3x6gha0gzs1mnf88', harness: 'claude-code' }],
    };

    expect(usageStatusSchema.safeParse(status)).toEqual({ success: true, data: status });
  });

  it.each(['usedPercent', 'elapsedPercent'])('refuses a known subscription without its %s', (percent) => {
    const entry = Object.fromEntries(Object.entries(KNOWN).filter(([field]) => field !== percent));

    expect(usageStatusSchema.safeParse({ subscriptions: [entry], unidentified: [] }).error?.issues).toMatchObject([
      { code: 'invalid_type', path: ['subscriptions', 0, percent] },
    ]);
  });

  it.each(['usedPercent', 'elapsedPercent'])('refuses an unknown subscription with a %s', (percent) => {
    expect(usageStatusSchema.safeParse({ subscriptions: [{ ...UNKNOWN, [percent]: 0 }], unidentified: [] }).error?.issues).toMatchObject([
      { code: 'unrecognized_keys', keys: [percent], path: ['subscriptions', 0] },
    ]);
  });
});
