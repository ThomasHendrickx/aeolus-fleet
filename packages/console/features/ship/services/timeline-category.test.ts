import { EVENT_TYPES } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { TIMELINE_CATEGORIES, timelineCategoryOf } from '@aeolus-fleet/common/rules';

describe('the kind of a Timeline event, for the Show filter', () => {
  it('offers Messages, Turns, Tool calls, Deliveries, Crew, Setup changes and Alerts, in that order', () => {
    expect(TIMELINE_CATEGORIES.map(({ label }) => label)).toEqual(['Messages', 'Turns', 'Tool calls', 'Deliveries', 'Crew', 'Setup changes', 'Alerts']);
  });

  it('gives every event type one of them, so the filter leaves nothing out', () => {
    const keys = new Set<string>(TIMELINE_CATEGORIES.map(({ key }) => key));

    expect(EVENT_TYPES.filter((type) => !keys.has(timelineCategoryOf(type)))).toEqual([]);
  });

  it.each([
    ['TurnReported', 'turns'],
    ['ToolCallObserved', 'tools'],
    ['DeliveryHandled', 'deliveries'],
    ['CrewStatusChanged', 'crew'],
    ['ShipRenamed', 'setup'],
    ['AlertRaised', 'alerts'],
    ['MessageAccepted', 'messages'],
    ['MediaStored', 'messages'],
    ['MediaRemoved', 'setup'],
  ] as const)('counts %s as %s', (type, category) => {
    expect(timelineCategoryOf(type)).toBe(category);
  });
});
