import type { FleetId, ReleaseReportInput, ReleaseReportNotReportedHow, ShipId } from '@aeolus-fleet/common';

import type { EventDetails } from '../shared/events.js';

/**
 * What a ship's last release report says (docs/design/guard, section 8): as
 * its trierarch stated it on confirmCrewRelease, listed or not listed, or not
 * reported with how its crew request went without one.
 */
export type ReleaseReportOutcome = ReleaseReportInput | { state: 'notReported'; how: ReleaseReportNotReportedHow };

/** The last release report of a ship, one per ship, replaced by the next removal of its crew request and gone with the ship. */
export interface ReleaseReport {
  fleetId: FleetId;
  shipId: ShipId;
  /** When its crew request was removed. */
  at: Date;
  outcome: ReleaseReportOutcome;
}

/** What CrewRequestRemoved carries of the report: its state and counts, never the files or the reason. */
export function releaseReportDetails(outcome: ReleaseReportOutcome): EventDetails {
  switch (outcome.state) {
    case 'listed':
      return { releaseReport: 'listed', repositories: outcome.repositories.length, files: outcome.repositories.reduce((sum, { total }) => sum + total, 0) };
    case 'notListed':
      return { releaseReport: 'notListed' };
    case 'notReported':
      return { releaseReport: 'notReported', how: outcome.how };
  }
}
