import type { ScheduleId } from '@aeolus-fleet/common';

import { labelValueTexts, type LabelValueTextsTx } from '../registry/public.js';
import { hasScope, type Crew } from '../shared/caller.js';
import { refuse, type DomainError } from '../shared/errors.js';
import type { HistoryLabelValue } from '../shared/history.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { unsealed, withDataKeys, type DataKeysNeeded, type PayloadSealing } from './data-keys.js';
import type { ScheduleRepository } from './ports.js';
import type { Schedule } from './schedule.js';

export interface ReadScheduleTx extends LabelValueTextsTx {
  schedules: Pick<ScheduleRepository, 'findOwned'>;
}

export interface ReadScheduleOutput {
  schedule: Schedule;
  payload: string;
  labelValues: readonly HistoryLabelValue[];
}

type ReadScheduleRefusal = DomainError<'SCHEDULE_NOT_FOUND' | 'KEY_UNAVAILABLE'>;

export type ReadSchedule = (crew: Crew, input: { scheduleId: ScheduleId }) => Promise<Result<ReadScheduleOutput, ReadScheduleRefusal>>;

/**
 * Reads one schedule in any state for its own crew. The ship procedure checks
 * messages:send. Only the stored payload can require a key, which is obtained
 * outside the unit of work, with the existing key availability events.
 */
export function createReadSchedule(deps: { uow: UnitOfWork<ReadScheduleTx>; sealing: PayloadSealing }): ReadSchedule {
  return (crew, { scheduleId }) => {
    const { fleetId, shipId } = crew;
    return withDataKeys({ sealing: deps.sealing, fleetId }, (held) => deps.uow.run(async (tx): Promise<Result<ReadScheduleOutput, ReadScheduleRefusal | DataKeysNeeded>> => {
      const schedule = await tx.schedules.findOwned(fleetId, { shipId, scheduleId });
      if (schedule === undefined) {
        return refuse('SCHEDULE_NOT_FOUND', `Schedule ${scheduleId} does not exist`);
      }
      const payload = unsealed(held, { row: { fleetId, rowId: scheduleId }, payload: schedule.send.payload });
      if (!payload.isOk) {
        return payload;
      }
      const { selector } = schedule.send;
      const valueIds = selector.kind === 'label' && hasScope(crew, 'fleet:read') ? selector.valueIds : [];
      return ok({ schedule, payload: payload.value, labelValues: await labelValueTexts(tx, { fleetId, valueIds }) });
    }));
  };
}
