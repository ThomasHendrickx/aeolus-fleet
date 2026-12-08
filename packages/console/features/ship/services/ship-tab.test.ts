import { describe, expect, it } from 'vitest';

import { shipTabOf } from './ship-tab';

describe('the ship page tab a URL opens', () => {
  it('is Schedules when the URL says so', () => {
    expect(shipTabOf('schedules')).toBe('schedules');
  });

  it('is Setup when the URL says so', () => {
    expect(shipTabOf('setup')).toBe('setup');
  });

  it('is Timeline otherwise, as for the Messages tab the page no longer has', () => {
    expect(shipTabOf(undefined)).toBe('timeline');
    expect(shipTabOf('other')).toBe('timeline');
    expect(shipTabOf('messages')).toBe('timeline');
  });
});
