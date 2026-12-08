import type { DomainError } from '../shared/errors.js';
import { ok, type Result } from '../shared/result.js';
import type { UnitOfWork } from '../shared/unit-of-work.js';
import { limit, retentionDays, type InstallationSettings } from './limits.js';
import type { InstallationSettingsRepository } from './ports.js';

export interface SetInstallationSettingsTx {
  installationSettings: InstallationSettingsRepository;
}

export type SetInstallationSettings = (input: InstallationSettings) => Promise<Result<InstallationSettings, DomainError<'INVALID_LIMIT' | 'INVALID_RETENTION'>>>;

/**
 * Use case: the installation sets its default ship, daily message, schedule
 * and media storage limits and its default retention for fleets and its cap
 * on fleets, each a number or none. A change to a default applies at once to every fleet that follows it. No fleet's event
 * log holds it: the installation's settings belong to no fleet.
 */
export function createSetInstallationSettings(deps: { uow: UnitOfWork<SetInstallationSettingsTx> }): SetInstallationSettings {
  return async (input) => {
    const { defaultShipLimit, defaultDailyMessageLimit, defaultSchedulesPerShipLimit, defaultMinimumScheduleInterval, defaultMediaStorageLimit, defaultRetentionDays, fleetCap } = input;
    for (const value of [defaultShipLimit, defaultDailyMessageLimit, defaultSchedulesPerShipLimit, defaultMinimumScheduleInterval, defaultMediaStorageLimit, fleetCap]) {
      const checked = limit(value);
      if (!checked.isOk) {
        return checked;
      }
    }
    const retention = retentionDays(defaultRetentionDays);
    if (!retention.isOk) {
      return retention;
    }
    const settings: InstallationSettings = {
      defaultShipLimit,
      defaultDailyMessageLimit,
      defaultSchedulesPerShipLimit,
      defaultMinimumScheduleInterval,
      defaultMediaStorageLimit,
      defaultRetentionDays,
      fleetCap,
    };
    await deps.uow.run(async (tx) => {
      await tx.installationSettings.write(settings);
      return ok(undefined);
    });
    return ok(settings);
  };
}
