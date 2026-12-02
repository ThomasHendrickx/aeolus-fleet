import { PAGE_SIZE_DEFAULT, type ApprovalsStatus, type ApprovalsStatusRead, type PluginReads, type ScopeName, type ShipPosition, type ShipId, type ShipKind, type ShipStatus } from '@aeolus-fleet/common';

import type { Caller } from '../shared/caller.js';
import type { EffectiveScopes } from './effective-scopes.js';
import { readsShip, type ReadReachOf } from './read-reach.js';
import type { Location } from './lease.js';
import { pingStatusOf, type PingStatus } from './ping-status.js';
import type { CrewRequest } from './crew-request.js';
import type { CarriedLabel } from './label.js';
import { statusesAsked, type ShipFilter } from '@aeolus-fleet/common/rules';
import type { ShipSort } from './ship-order.js';
import type { FleetListing, ShipFacts } from './ports.js';
import type { ShipReport } from './ship-report.js';
import type { LeaseActivity } from './lease-activity.js';
import { shipStatus } from './ship.js';
import { NO_PLUGIN_READS } from './plugin-reads.js';

/** The approvals as a read returns them: a trierarch that leaves out problems has none to show (A7). */
function approvalsRead(approvals: ApprovalsStatus): ApprovalsStatusRead {
  return { ...approvals, problems: approvals.problems ?? [] };
}

/** A ship as the fleet snapshot shows it. */
export interface ListedShip {
  id: ShipId;
  name: string;
  type: string;
  /** `operator` for `argo`, which is never released, renamed or retired; `agent` for every other ship. */
  kind: ShipKind;
  status: ShipStatus;
  /**
   * The starting prompt holding the ship's valid secret: when it was issued
   * and whether a session has claimed the ship with it. Null when no secret is
   * valid. An unclaimed one is outstanding: a new prompt would stop it working.
   */
  startingPrompt: { issuedAt: Date; isClaimed: boolean } | null;
  /** Where the session crewing the ship runs, as it reported on claim; null while no session crews it. */
  location: Location | null;
  /** The last call of the session crewing it; null while no session crews it. Observation only. */
  lastSeenAt: Date | null;
  /** The ship's last ping and how it stands; null before any ping. Observation only. */
  ping: PingStatus | null;
  /** What the ship may do: every agent ship sends and receives, and may hold fleet scopes and plugin scopes; argo holds every scope in the fleet. */
  scopes: readonly ScopeName[];
  /** The crew's last report with the version of its details, never the details; null until it reports, and while no session crews the ship. */
  report: Omit<ShipReport, 'details'> | null;
  /** What its trierarch last observed of the crewing session (docs/design/monitoring, 4.3); null for a ship crewed by hand, before any write, and while no session crews it. */
  activity: LeaseActivity | null;
  /** The ship's crew request by its settings version and when it was requested, never its settings; null when it holds none. */
  crewRequest:
    | (Pick<CrewRequest, 'settingsVersion' | 'requestedAt' | 'status' | 'reason' | 'attempt' | 'sessionStartedAt' | 'guard'> & {
        /** The approvals its trierarch reported, an omitted problems list read as none (#2144); null while unknown. */
        approvals: ApprovalsStatusRead | null;
        /** The trierarch ship it is assigned to, by id and name; null while unassigned. */
        assignedTo: { id: ShipId; name: string } | null;
        /** The ship that made it last, by id and name; null for a request made before it was recorded. */
        requestedBy: { id: ShipId; name: string } | null;
        /** The ship that got the starting prompt its crew claimed with: argo for a hand crew, or its trierarch; null while not crewed. */
        crewedBy: { id: ShipId; name: string } | null;
        /** The trierarchs that gave it back before their crew was final, by id and name, oldest first (#382). */
        givenBack: ShipFacts['crewRequestGivenBack'];
      })
    | null;
  /** The label values the ship carries, with their labels, by key then value (decision 0031); none for a ship without. */
  labels: readonly CarriedLabel[];
  /** The harness the crewing session stated, read together with its location; null while no session crews the ship. */
  harness: string | null;
  /** The ship's current model: the last its sessions stated on a send, and when; null before any. */
  model: { id: string; statedAt: Date } | null;
  /** Since when the ship awaits crew: its commission, or when its last session ended (a release or deregister). Null unless it awaits crew. */
  awaitingCrewSince: Date | null;
  /** When the operator retired the ship; null while it is active. */
  retiredAt: Date | null;
  /** The ship that owns it (decision 0045); null for argo and the viewer, which no ship owns. */
  ownerShipId: ShipId | null;
  /** How many open alerts the ship has (decision 0071): the overview's alert badge. */
  openAlertCount: number;
  pluginReads: PluginReads | null;
}

/** A ship outside the caller's read reach: its name, type and status only (decision 0034). */
export interface ShipOutsideReadReach {
  id: ShipId;
  name: string;
  type: string;
  status: ShipStatus;
  isInReadReach: false;
}

export function outsideReadReach({ ship, openLease }: ShipFacts): ShipOutsideReadReach {
  return { id: ship.id, name: ship.name, type: ship.type, status: shipStatus(ship, { isCrewed: openLease !== null }), isInReadReach: false };
}

export type ListFleet = (
  caller: Caller,
  input?: ShipFilter & { sort?: ShipSort; cursor?: ShipPosition; limit?: number },
) => Promise<{ ships: (ListedShip | ShipOutsideReadReach)[]; nextCursor: ShipPosition | null }>;

/**
 * Use case: a page of the ships of the caller's fleet, `argo` included:
 * those the filter selects (ship-filter), in the sort's order (ship-order),
 * after the cursor's position, PAGE_SIZE_DEFAULT unless the caller asks a
 * size, and the position the next page starts after, null on the last page (decision 4 of the performance
 * design). Only active ships unless the status filter asks for retired ones. With label value ids only the ships that carry every one of them
 * (decision 0031). A ship outside the caller's read reach shows its name,
 * type and status only, and is never filtered or sorted by anything else
 * (decision 0034). Never a
 * secret, a crew token or their hashes. The caller's scope (fleet:read) is
 * checked before this runs.
 */
export function createListFleet(deps: { listing: FleetListing; readReach: ReadReachOf; scopesOf: EffectiveScopes }): ListFleet {
  return async (caller, input) => {
    const { cursor, limit = PAGE_SIZE_DEFAULT, sort, status, ...rest } = input ?? {};
    const filter = { ...rest, status: statusesAsked(status) };
    const reach = await deps.readReach(caller);
    // One ship past the page tells whether another page follows.
    const read = await deps.listing.ships(caller.fleetId, { after: cursor, limit: limit + 1, filter, sort, reach });
    const page = read.slice(0, limit);
    const ships = await Promise.all(page.map(async ({ facts }) =>
      readsShip(reach, facts.ship.id) ? listedShipOf(facts, await deps.scopesOf(facts.ship)) : outsideReadReach(facts),
    ));
    const last = page.at(-1);
    return { ships, nextCursor: read.length > limit && last !== undefined ? last.position : null };
  };
}

/** A ship as the fleet snapshot shows it, from what the listing read about it. */
export function listedShipOf({
  ship,
  openLease,
  validSecret,
  crewRequest,
  crewRequestAssignee,
  crewRequestRequester,
  crewRequestGivenBack,
  labels,
  crewedBy,
  lastPing,
  lastModel,
  lastViewedAt,
  lastLeaseEndedAt,
  openAlertCount,
}: ShipFacts, scopes: readonly ScopeName[]): ListedShip {
  const status = shipStatus(ship, { isCrewed: openLease !== null });
  return {
    id: ship.id,
    name: ship.name,
    type: ship.type,
    kind: ship.kind,
    status,
    startingPrompt: validSecret && { issuedAt: validSecret.issuedAt, isClaimed: validSecret.claimedAt !== null },
    location: openLease?.location ?? null,
    // The viewer ship holds no lease: it was last seen when its most recent viewer session was used.
    lastSeenAt: openLease?.lastSeenAt ?? lastViewedAt,
    ping: pingStatusOf(lastPing),
    scopes,
    report: openLease?.report ? listedReportOf(openLease.report) : null,
    activity: openLease?.activity ?? null,
    crewRequest: crewRequest && {
      settingsVersion: crewRequest.settingsVersion,
      requestedAt: crewRequest.requestedAt,
      assignedTo: crewRequestAssignee,
      requestedBy: crewRequestRequester,
      status: crewRequest.status,
      reason: crewRequest.reason,
      crewedBy,
      attempt: crewRequest.attempt,
      sessionStartedAt: crewRequest.sessionStartedAt,
      guard: crewRequest.guard,
      approvals: crewRequest.approvals && approvalsRead(crewRequest.approvals),
      givenBack: crewRequestGivenBack,
    },
    labels,
    harness: openLease?.harness ?? null,
    model: lastModel,
    awaitingCrewSince: status === 'awaitingCrew' ? latestOf(ship.createdAt, lastLeaseEndedAt) : null,
    retiredAt: ship.retiredAt,
    ownerShipId: ship.owner,
    openAlertCount,
    pluginReads: ship.kind === 'plugin' && ship.retiredAt === null ? ship.pluginReads ?? NO_PLUGIN_READS : null,
  };
}

function listedReportOf({ state, note, task, step, reportedAt, reportChangedAt, detailsVersion }: ShipReport): ListedShip['report'] {
  return { state, note, task, step, reportedAt, reportChangedAt, detailsVersion };
}

function latestOf(first: Date, second: Date | null): Date {
  return second !== null && second > first ? second : first;
}
