import type { FleetId, RetentionSetting } from '@aeolus-fleet/common';

import type { Caller } from './caller.js';
import type { Clock } from './clock.js';
import { nextUtcDayStart, utcDayStart } from './utc-day.js';

/** Outbound port: what a fleet's limits apply to, read outside a unit of work. */
export interface FleetLimitReads {
  /** The ship, daily message and media storage limits and retention that apply, including how retention is set. */
  configured(fleetId: FleetId): Promise<{
    ships: { applies: number | null };
    dailyMessages: { applies: number | null };
    mediaStorage: { applies: number | null };
    retention: { applies: number | null; setting: RetentionSetting };
  }>;
  /** Its ships that are not retired, argo included and the viewer excluded. */
  activeShips(fleetId: FleetId): Promise<number>;
  /** The messages it stored on the UTC day that starts at `day`, of any kind and from any sender. */
  messagesOn(fleetId: FleetId, day: Date): Promise<number>;
  /** The plain bytes of the media files it holds, from its usage rollup (decision 0076). */
  mediaBytes(fleetId: FleetId): Promise<number>;
  /** Where its finished history begins: the cutoff its last finished pruning pass reached; null while no pass finished. */
  keptFrom(fleetId: FleetId): Promise<Date | null>;
}

export interface FleetLimitsRead {
  ships: { limit: number | null; count: number };
  dailyMessages: { limit: number | null; count: number; resetsAt: Date };
  /** The bytes of media the fleet may hold, null: no limit, 0: no media; and the plain bytes of the media files it holds (decision 0076). */
  mediaStorage: { limit: number | null; used: number };
  /** The days the fleet keeps its finished history, null: kept for good; and where its kept history begins, null while nothing was pruned. */
  retention: { days: number | null; isSetForFleet: boolean; keptFrom: Date | null };
}

export type ReadFleetLimits = (caller: Caller) => Promise<FleetLimitsRead>;

/**
 * Use case: the caller's fleet's ship and daily message limits, with what
 * each counts by the same measures the limits are enforced by: its ships that
 * are not retired, argo included and the viewer excluded, and the messages it stored since 00:00 UTC,
 * which count again from the next 00:00 UTC; its media storage limit with
 * the bytes its media files use (decision 0076); and its retention, so every
 * fleet manager sees how long the fleet keeps its finished history and where
 * it begins (the timeline, the thread and Health say so). The
 * console shows from it when the fleet is at a limit. The caller's scope
 * (fleet:read) is checked before this runs.
 */
export function createReadFleetLimits(deps: { limits: FleetLimitReads; clock: Clock }): ReadFleetLimits {
  return async ({ fleetId }) => {
    const now = deps.clock.now();
    const [configured, ships, messages, mediaBytes, keptFrom] = await Promise.all([
      deps.limits.configured(fleetId),
      deps.limits.activeShips(fleetId),
      deps.limits.messagesOn(fleetId, utcDayStart(now)),
      deps.limits.mediaBytes(fleetId),
      deps.limits.keptFrom(fleetId),
    ]);
    return {
      ships: { limit: configured.ships.applies, count: ships },
      dailyMessages: { limit: configured.dailyMessages.applies, count: messages, resetsAt: nextUtcDayStart(now) },
      mediaStorage: { limit: configured.mediaStorage.applies, used: mediaBytes },
      retention: { days: configured.retention.applies, isSetForFleet: configured.retention.setting.kind === 'fleet', keptFrom },
    };
  };
}
