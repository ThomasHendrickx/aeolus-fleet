import { describe, expect, it } from 'vitest';

import { MAC_HOST_1, NOT_CREWED_WAY, NOTHING_WAITING_WAY, NOW, PULL_WAY, TRIERARCH_WAY, WATCHER_BUSY_WAY, minutesAgo } from '../../../lib/fixtures/ship-page.fixtures';
import { clockTime } from '../../../lib/relative-time';
import { deliveryWayLines } from './ship-way';

const textsOf = (lines: ReturnType<typeof deliveryWayLines>) => lines.map((line) => line.text);

describe('the delivery way of a ship', () => {
  it('names the plugin watcher that serves a session crewed by hand, and neither its turn nor what waits', () => {
    expect(textsOf(deliveryWayLines(WATCHER_BUSY_WAY, { now: NOW }))).toEqual(['Plugin watcher']);
  });

  it('names the trierarch on its computer, and says so when the trierarch plugin finds it silent (3.1)', () => {
    const silent = { shipId: MAC_HOST_1.id, isSilent: true, lastSeenAt: minutesAgo(9) };

    expect(textsOf(deliveryWayLines(TRIERARCH_WAY, { now: NOW }))).toEqual(['Trierarch on mac-host-1']);
    expect(deliveryWayLines(TRIERARCH_WAY, { now: NOW, machines: [silent] })[1]).toEqual({
      icon: 'silent',
      tone: 'attention',
      text: `Trierarch on mac-host-1 silent since ${clockTime(new Date(minutesAgo(9)))}`,
    });
  });

  it('reads a pull lease as served by no trierarch and no plugin (4.2)', () => {
    expect(textsOf(deliveryWayLines(PULL_WAY, { now: NOW }))).toEqual(['Pull: nobody wakes it']);
  });

  it('shows nothing while no session crews the ship', () => {
    expect(deliveryWayLines(NOT_CREWED_WAY, { now: NOW })).toEqual([]);
  });

  it.each([
    ['gateway', 'Gateway'],
    ['personApp', "Person's app"],
    ['adapter', 'Adapter'],
  ] as const)('names the %s its lease stated as what wakes the ship (interop 5.1)', (kind, words) => {
    expect(textsOf(deliveryWayLines({ ...NOTHING_WAITING_WAY, lease: { by: { kind }, turn: null } }, { now: NOW }))).toEqual([words]);
  });
});
