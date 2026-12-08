import { describe, expect, it } from 'vitest';

import {
  composeRefusedNotice,
  hasLimits,
  keptFromLine,
  messageLimitNotice,
  messageLimitReached,
  meterCaption,
  meterState,
  resetTime,
  retentionLine,
  shipLimitNotice,
  shipLimitReached,
} from './limits';

const RESETS = '2026-10-05T00:00:00.000Z';

describe('the limits the console shows', () => {
  it('finds the fleet at its ship limit only when a limit applies and its ships reach it', () => {
    expect(shipLimitReached({ ships: { limit: 10, count: 10 }, dailyMessages: { limit: null, count: 0, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: false, keptFrom: null } })).toBe(10);
    expect(shipLimitReached({ ships: { limit: 10, count: 9 }, dailyMessages: { limit: null, count: 0, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: false, keptFrom: null } })).toBeUndefined();
    expect(shipLimitReached({ ships: { limit: null, count: 99 }, dailyMessages: { limit: null, count: 0, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: false, keptFrom: null } })).toBeUndefined();
    expect(shipLimitReached(undefined)).toBeUndefined();
  });

  it('finds the daily message limit reached only when a limit applies and today reaches it', () => {
    expect(messageLimitReached({ ships: { limit: null, count: 1 }, dailyMessages: { limit: 1000, count: 1000, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: false, keptFrom: null } })).toEqual({ limit: 1000, resetsAt: RESETS });
    expect(messageLimitReached({ ships: { limit: null, count: 1 }, dailyMessages: { limit: 1000, count: 999, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: false, keptFrom: null } })).toBeUndefined();
    expect(messageLimitReached({ ships: { limit: null, count: 1 }, dailyMessages: { limit: null, count: 5000, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: false, keptFrom: null } })).toBeUndefined();
  });

  it('words when the count resets in UTC', () => {
    expect(resetTime(RESETS)).toBe('00:00 UTC');
  });

  it('words the three notices as designed', () => {
    expect(shipLimitNotice(10)).toEqual({
      title: 'Your fleet is at its ship limit',
      description: 'This fleet can have 10 ships, so it can’t take a new one. Limits are listed on your account.',
    });
    expect(messageLimitNotice({ limit: 1000, resetsAt: RESETS })).toEqual({
      title: 'Your fleet reached today’s message limit',
      description: 'It sent 1,000 messages today, its daily limit. New messages are refused until the limit resets at 00:00 UTC.',
    });
    expect(composeRefusedNotice({ limit: 1000, resetsAt: RESETS })).toEqual({
      title: 'This message wasn’t sent',
      description: 'Your fleet reached its limit of 1,000 messages today. Sending works again after the limit resets at 00:00 UTC.',
    });
  });
});

describe('the retention line', () => {
  it('says for how many days finished history is kept', () => {
    expect(retentionLine({ days: 30, isSetForFleet: false, keptFrom: null })).toBe('Finished history is kept for 30 days');
    expect(retentionLine({ days: 1000, isSetForFleet: false, keptFrom: null })).toBe('Finished history is kept for 1,000 days');
  });

  it('says one day in the singular', () => {
    expect(retentionLine({ days: 1, isSetForFleet: false, keptFrom: null })).toBe('Finished history is kept for 1 day');
  });

  it('says it is kept for good when no retention applies', () => {
    expect(retentionLine({ days: null, isSetForFleet: false, keptFrom: null })).toBe('Finished history is kept for good');
  });
});

describe('where the kept history begins', () => {
  it('says from when the fleet keeps its finished history, and that older open deliveries stay', () => {
    expect(keptFromLine(new Date(2026, 8, 4, 13, 0).toISOString())).toBe('This fleet keeps its finished history from 4 Sep 2026, 13:00. Older open deliveries stay.');
  });
});

describe('the limit meters', () => {
  it('stand below, at or over the limit, or show no limit when none applies', () => {
    expect(meterState({ count: 7, limit: 10 })).toBe('below');
    expect(meterState({ count: 10, limit: 10 })).toBe('at');
    expect(meterState({ count: 12, limit: 10 })).toBe('over');
    expect(meterState({ count: 5, limit: null })).toBe('none');
  });

  it('say what is left, that the limit is reached, or how far over it the count is', () => {
    expect(meterCaption({ count: 7, limit: 10 })).toBe('3 left');
    expect(meterCaption({ count: 588, limit: 2000 })).toBe('1,412 left');
    expect(meterCaption({ count: 10, limit: 10 })).toBe('Limit reached');
    expect(meterCaption({ count: 12, limit: 10 })).toBe('2 over the limit');
    expect(meterCaption({ count: 5, limit: null })).toBeUndefined();
  });

  it('are shown when only a retention applies', () => {
    expect(hasLimits({ ships: { limit: null, count: 1 }, dailyMessages: { limit: null, count: 0, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: 30, isSetForFleet: false, keptFrom: null } })).toBe(true);
  });

  it('are shown even without quotas when retention is explicitly set to unlimited', () => {
    const limits = { ships: { limit: null, count: 1 }, dailyMessages: { limit: null, count: 0, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: true, keptFrom: null } };

    expect(hasLimits(limits)).toBe(true);
    expect(retentionLine(limits.retention)).toBe('Finished history is kept for good');
  });

  it('are shown when any limit applies, and not without one', () => {
    expect(hasLimits({ ships: { limit: 10, count: 1 }, dailyMessages: { limit: null, count: 0, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: false, keptFrom: null } })).toBe(true);
    expect(hasLimits({ ships: { limit: null, count: 1 }, dailyMessages: { limit: 1000, count: 0, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: false, keptFrom: null } })).toBe(true);
    expect(hasLimits({ ships: { limit: null, count: 1 }, dailyMessages: { limit: null, count: 0, resetsAt: RESETS }, mediaStorage: { limit: null, used: 0 }, retention: { days: null, isSetForFleet: false, keptFrom: null } })).toBe(false);
    expect(hasLimits(undefined)).toBe(false);
  });
});
