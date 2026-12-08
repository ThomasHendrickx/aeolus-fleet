import type { ComputerSide, ShipWay } from '@aeolus-fleet/common';

import { sinceTime } from '../../../lib/relative-time';
import { holderWordsOf, type WayLine, type WayMachine } from './message-way';

/**
 * How a ship's deliveries reach it (#756), as its Setup tab says it beside
 * its crew request (docs/design/ship-page, view 4): the part that serves its
 * lease, and that part silent when the trierarch plugin says so. Its turn and
 * what waits for it are the Timeline's and the header's.
 */

function servedByLine(by: ComputerSide | null): WayLine {
  if (by === null) {
    return { icon: 'pull', tone: 'neutral', text: 'Pull: nobody wakes it' };
  }
  return { ...holderWordsOf(by), tone: 'neutral' };
}

/** "Trierarch on mac-host-1 silent since 10:02", when the trierarch plugin says its machine is silent. */
function silentLines(by: ComputerSide | null, context: { now: Date; machines: readonly WayMachine[] }): WayLine[] {
  if (by?.kind !== 'trierarch') {
    return [];
  }
  const machine = context.machines.find((each) => each.shipId === by.trierarch.id);
  if (!machine?.isSilent) {
    return [];
  }
  const seen = machine.lastSeenAt === null ? '' : ` since ${sinceTime(new Date(machine.lastSeenAt), context.now)}`;
  return [{ icon: 'silent', tone: 'attention', text: `Trierarch on ${by.trierarch.name} silent${seen}` }];
}

/**
 * The delivery way of a ship: the part that serves its lease (the trierarch
 * on its computer, the plugin watcher, what its lease stated wakes it, or
 * none on a pull lease), then a silent trierarch. Nothing while no session
 * crews it.
 */
export function deliveryWayLines(way: ShipWay, context: { now: Date; machines?: readonly WayMachine[] }): WayLine[] {
  const { now, machines = [] } = context;
  if (way.lease === null) {
    return [];
  }
  const { by } = way.lease;
  return [servedByLine(by), ...silentLines(by, { now, machines })];
}
