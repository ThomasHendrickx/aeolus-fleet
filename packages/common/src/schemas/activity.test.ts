import { expect, it } from 'vitest';

import { reportActivityInputSchema } from './activity.js';

it('carries a refused tool call as the latest session activity (#2070)', () => {
  const input = { intervalSeconds: 30, activities: [{ shipId: 'shp_01m3tbfspe96yf1rnr4ank9h1a', at: '2026-11-24T08:00:00.000Z', kind: 'refused', tool: 'Bash', reason: 'Command refused by the guard' }] };

  const read = reportActivityInputSchema.safeParse(input);

  expect(read).toMatchObject({ success: true, data: input });
});

it('accepts a tool refusal report without a reason', () => {
  const input = { intervalSeconds: 30, activities: [{ shipId: 'shp_01m3tbfspe96yf1rnr4ank9h1a', at: '2026-11-24T08:00:00.000Z', kind: 'refused', tool: 'Bash' }] };

  const read = reportActivityInputSchema.safeParse(input);

  expect(read).toMatchObject({ success: true, data: input });
});

it.each(['asked', 'answered'])('carries %s with the tool name as the latest session activity (#2122)', (kind) => {
  const input = { intervalSeconds: 30, activities: [{ shipId: 'shp_01m3tbfspe96yf1rnr4ank9h1a', at: '2026-11-24T08:00:00.000Z', kind, tool: 'Bash' }] };

  expect(reportActivityInputSchema.safeParse(input)).toMatchObject({ success: true, data: input });
});

it.each(['asked', 'answered'])('refuses %s without a tool name (#2122)', (kind) => {
  const shipId = 'shp_01m3tbfspe96yf1rnr4ank9h1a';
  const at = '2026-11-24T08:00:00.000Z';

  expect(reportActivityInputSchema.safeParse({ intervalSeconds: 30, activities: [{ shipId, at, kind }] }).success).toBe(false);
  expect(reportActivityInputSchema.safeParse({ intervalSeconds: 30, activities: [{ shipId, at, kind, tool: '  ' }] }).success).toBe(false);
});
