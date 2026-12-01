import type { DiscoveredStatement, LeaseId, ShipId } from '@aeolus-fleet/common';

import { hasScope, isShipCaller, type Caller } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import type { ShownAlert } from './alert.js';
import type { ShipExpectations } from './expectations.js';
import { ok, type Result } from '../shared/result.js';
import { listedShipOf, outsideReadReach, type ListedShip, type ShipOutsideReadReach } from './list-fleet.js';
import type { EffectiveScopes } from './effective-scopes.js';
import { readsShip, type ReadReachOf } from './read-reach.js';
import { checkReaches, type CrewRequest } from './crew-request.js';
import type { FleetListing } from './ports.js';
import { shownReportOf, type ShownReport } from './ship-report.js';
import { discoveredStatementOf } from './statement.js';
import type { ReleaseReportOutcome } from './release-report.js';

/** One ship for its page: as the fleet lists it, with its crew's report whole, when it was commissioned and since when it is crewed. */
export interface ShipDetail extends Omit<ListedShip, 'report' | 'crewRequest'> {
  /** The ship's crew request, settings included; null when it holds none. */
  crewRequest: (NonNullable<ListedShip['crewRequest']> & Pick<CrewRequest, 'settings'>) | null;
  /** The crew's last report, details and their size included; null until it reports, and while no session crews the ship. */
  report: ShownReport | null;
  commissionedAt: Date;
  /** Since when the session crewing it has held it; null while no session does. */
  crewedSince: Date | null;
  /** Present only with fleet:read and target read reach. Null means no open lease at this observation. */
  currentLease?: { id: LeaseId; startedAt: Date } | null;
  /** Its last release report (docs/design/guard, section 8), present only with fleet:read and target read reach; null until its crew request first went. */
  releaseReport?: (ReleaseReportOutcome & { at: Date }) | null;
  /** When the pruning pass removed it: its page is its remnant (decision 0070, D8). Null until then. */
  removedAt: Date | null;
  /** What its crew holds in flight: what a release or a re-crew returns to pending. */
  inFlightDeliveries: number;
  /** Its direct deliveries pending or in flight: what a retire abandons. */
  openDeliveries: number;
  /** Its owner by id and name; null for argo and the viewer (decision 0045). */
  owner: { id: ShipId; name: string } | null;
  /** The ship that commissioned it, such as the gateway's for its proxy ships (decision 0068, B19); null when an account or the installation did, and for argo. */
  commissionedByShipId: ShipId | null;
  /** What it is and offers: its crew's statement while one is stated, else its commission note, else none (decision 0047). */
  statement: DiscoveredStatement;
  /** Its open alerts, newest first (decision 0071): shown above the meta strip until they clear. */
  openAlerts: ShownAlert[];
  /** What its owner, or a ship that manages it, expects of it (decision 0071); each null while not set. */
  expectations: ShipExpectations;
}

export type GetShip = (
  caller: Caller,
  input: { shipId: ShipId },
) => Promise<Result<ShipDetail | ShipOutsideReadReach, DomainError<'SHIP_NOT_FOUND' | 'CREW_REQUEST_NOT_ASSIGNED_TO_CALLER'>>>;

/** The scopes that read every ship; crew:run reads only the ships assigned to the caller's ship. */
const READ_SCOPES = ['fleet:read'] as const;

/**
 * Use case: one ship of the caller's fleet, retired ships included: they keep
 * their page, a removed one its remnant (decision 0070). The caller's scope (fleet:read or crew:run) is
 * checked before this runs; crew:run reads only the ships whose crew requests
 * are assigned to the caller's ship, whole. Any other ship outside the
 * caller's read reach shows its name, type and status only (decision 0034).
 */
export function createGetShip(deps: { listing: FleetListing; readReach: ReadReachOf; scopesOf: EffectiveScopes }): GetShip {
  return async (caller, { shipId }) => {
    const facts = await deps.listing.ship(caller.fleetId, shipId);
    if (!facts) {
      return refuse('SHIP_NOT_FOUND', `No ship ${shipId} in this fleet`);
    }
    const reaches = checkReaches(caller, { ship: facts.ship, current: facts.crewRequest, broadScopes: READ_SCOPES });
    if (!reaches.isOk) {
      return reaches;
    }
    const isAssignedToCaller = isShipCaller(caller) && facts.crewRequest?.assignedTo === caller.shipId;
    const isInReadReach = hasScope(caller, 'fleet:read') && readsShip(await deps.readReach(caller), shipId);
    if (!isAssignedToCaller && !isInReadReach) {
      return ok(outsideReadReach(facts));
    }
    const [counts, stated, openAlerts, expectations, scopes, releaseReport] = await Promise.all([
      deps.listing.deliveryCounts(caller.fleetId, shipId),
      deps.listing.statement(caller.fleetId, shipId),
      deps.listing.openAlertsOn(caller.fleetId, shipId),
      deps.listing.expectationsOn(caller.fleetId, shipId),
      deps.scopesOf(facts.ship),
      isInReadReach ? deps.listing.releaseReportOn(caller.fleetId, shipId) : undefined,
    ]);
    const listed = listedShipOf(facts, scopes);
    return ok({
      ...listed,
      pluginReads: isInReadReach ? listed.pluginReads : null,
      report: facts.openLease?.report ? shownReportOf(facts.openLease.report) : null,
      crewRequest: listed.crewRequest && facts.crewRequest && { ...listed.crewRequest, settings: facts.crewRequest.settings },
      inFlightDeliveries: counts.inFlight,
      openDeliveries: counts.open,
      commissionedAt: facts.ship.createdAt,
      crewedSince: facts.openLease?.startedAt ?? null,
      ...(isInReadReach
        ? { currentLease: facts.openLease && { id: facts.openLease.id, startedAt: facts.openLease.startedAt }, releaseReport: releaseReport ? { ...releaseReport.outcome, at: releaseReport.at } : null }
        : {}),
      removedAt: facts.ship.removedAt,
      owner: facts.owner,
      commissionedByShipId: facts.ship.commission?.by.kind === 'ship' ? facts.ship.commission.by.shipId : null,
      statement: discoveredStatementOf(facts.ship, stated),
      openAlerts,
      expectations,
    });
  };
}
