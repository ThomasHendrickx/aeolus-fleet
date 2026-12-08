import type { MessageId, ShipDetail, ShipWay } from '@aeolus-fleet/common';

import { alertShipPanel } from '../../../lib/alert';
import { crewRequestStage, restartWords } from '../../../lib/crew-request';
import { duration, inlineRelativeTime } from '../../../lib/relative-time';

/**
 * What is wrong with a ship, as its header leads with it (docs/design/ship-page,
 * view 3): a problem replaces the state word of its report, which then reads
 * as its last report. A crew request that crashed or is restarting, a ship
 * awaiting crew, a message untaken past the 10 minute clock, a session
 * working past the 60 minute clock without taking its messages (decision
 * 0040), and each open alert (decision 0071).
 */

/** Something is wrong, act now; or it waits on a person (docs/design/conventions.md, "Colour"). */
export type ProblemTone = 'attention' | 'waiting';

export interface ShipProblem {
  kind: 'crewCrashed' | 'crewRestarting' | 'awaitingCrew' | 'messageUntaken' | 'workingWithoutTaking' | 'alert';
  /** Unique among a ship's problems. */
  key: string;
  tone: ProblemTone;
  /** What is wrong, in one line: "Crew request crashed on trierarch-1". */
  what: string;
  /** Since when, in ISO 8601; null when the page does not know. */
  since: string | null;
  /** What else is known: "3 restarts", "argo told at 10 min". */
  detail: string | null;
  /** The message it is about, which the Timeline shows. */
  messageId: MessageId | null;
}

/** "No starting prompt issued", or "Prompt issued 6 min ago, not claimed yet". */
function promptWords(ship: Pick<ShipDetail, 'startingPrompt'>, now: Date): string {
  if (ship.startingPrompt === null) {
    return 'No starting prompt issued';
  }
  return `Prompt issued ${inlineRelativeTime(new Date(ship.startingPrompt.issuedAt), now)}${ship.startingPrompt.isClaimed ? ', claimed' : ', not claimed yet'}`;
}

function crewProblems(ship: ShipDetail, crewStatusChangedAt: string | undefined): ShipProblem[] {
  const stage = crewRequestStage(ship);
  if (stage.kind !== 'assigned' || (stage.status !== 'crashed' && stage.status !== 'restarting')) {
    return [];
  }
  const isCrashed = stage.status === 'crashed';
  return [
    {
      kind: isCrashed ? 'crewCrashed' : 'crewRestarting',
      key: 'crew',
      tone: isCrashed ? 'attention' : 'waiting',
      what: `Crew request ${isCrashed ? 'crashed' : 'restarting'} on ${stage.trierarch.name}`,
      since: crewStatusChangedAt ?? null,
      detail: restartWords(stage) ?? null,
      messageId: null,
    },
  ];
}

function awaitingCrewProblems(ship: ShipDetail, now: Date): ShipProblem[] {
  if (ship.status !== 'awaitingCrew') {
    return [];
  }
  return [{ kind: 'awaitingCrew', key: 'awaiting-crew', tone: 'waiting', what: 'Awaiting crew', since: ship.awaitingCrewSince, detail: promptWords(ship, now), messageId: null }];
}

/** The oldest delivery waiting, once a clock of decision 0040 ran out on it: the 60 minute one while its session is busy, else a 10 minute one. */
function overdueProblems(way: ShipWay | undefined, now: Date): ShipProblem[] {
  const oldest = way?.oldest;
  const overdue = oldest?.delivery.way.overdue;
  if (oldest === undefined || oldest === null || overdue === undefined || overdue === null) {
    return [];
  }
  const { since } = oldest.delivery.way;
  const waited = duration(new Date(since), now);
  const told = `argo told at ${String(overdue.minutes)} min`;
  if (overdue.clock === 'busy') {
    return [{ kind: 'workingWithoutTaking', key: 'overdue', tone: 'attention', what: `Working ${waited} without taking its messages`, since, detail: told, messageId: oldest.messageId }];
  }
  return [
    {
      kind: 'messageUntaken',
      key: 'overdue',
      tone: 'attention',
      what: `A message untaken for ${waited}`,
      since,
      detail: overdue.clock === 'notConfirmed' ? `handed, not confirmed · ${told}` : told,
      messageId: oldest.messageId,
    },
  ];
}

/** Each open alert, but the overdue delivery the header already names. */
function alertProblems(ship: ShipDetail, { shown, now }: { shown: readonly ShipProblem[]; now: Date }): ShipProblem[] {
  const overdueMessageId = shown.find((problem) => problem.key === 'overdue')?.messageId ?? null;
  return ship.openAlerts
    .filter((alert) => !(alert.signal === 'delivery-overdue' && alert.facts.messageId === overdueMessageId))
    .map((alert) => {
      const { headline, detail, caption } = alertShipPanel(alert, now);
      // The caption opens with since when, which the header shows from `since`.
      const facts = [detail, ...caption.split(' · ').slice(1)].filter((fact) => fact !== null && fact !== '');
      const messageId = 'messageId' in alert.facts ? alert.facts.messageId : null;
      return { kind: 'alert' as const, key: alert.id, tone: 'attention' as const, what: headline, since: alert.since, detail: facts.length === 0 ? null : facts.join(' · '), messageId };
    });
}

/**
 * A ship's problems, the one its header leads with first; none for a ship
 * that is doing its job, and none for a retired ship, which does none.
 */
export function shipProblemsOf(ship: ShipDetail, context: { way: ShipWay | undefined; crewStatusChangedAt?: string; now: Date }): ShipProblem[] {
  if (ship.status === 'retired') {
    return [];
  }
  const { way, crewStatusChangedAt, now } = context;
  const own = [...crewProblems(ship, crewStatusChangedAt), ...awaitingCrewProblems(ship, now), ...overdueProblems(way, now)];
  return [...own, ...alertProblems(ship, { shown: own, now })];
}
