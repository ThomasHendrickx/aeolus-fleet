import { parseArgs } from 'node:util';

import type { RemoveMediaWithoutRows } from '../../domain/messaging/remove-media-without-rows.js';
import type { EndLeasesAfterRestore } from '../../domain/registry/end-leases-after-restore.js';
import type { ListFleets } from '../../domain/registry/list-fleets.js';
import type { CommandIo, ExitCode } from './io.js';

const USAGE = 'Usage: aeolus-core fleet:restored';

/**
 * `fleet:restored`: run once after `pg_restore` and before `aeolus-core
 * start` (docs/design/self-hosting-operations.md, section 5). It first
 * applies the migrations a backup made by an older core lacks, as `start`
 * does. Then, in every fleet of the installation, each in its own unit of
 * work, it ends every open lease but argo's with the reason `restored`, and
 * deletes the fleet's objects in the media store no media file's row names:
 * the media put after the backup (decision 0076; the media design, 5.6).
 * Refused while a core process is connected to the database, whose crews it
 * would cut off mid-work.
 */
export async function fleetRestored(
  args: string[],
  deps: {
    isCoreConnected: () => Promise<boolean>;
    migrateDatabase: () => Promise<void>;
    listFleets: ListFleets;
    endLeasesAfterRestore: EndLeasesAfterRestore;
    removeMediaWithoutRows: RemoveMediaWithoutRows;
    io: CommandIo;
  },
): Promise<ExitCode> {
  const { io } = deps;

  try {
    parseArgs({ args, options: {}, strict: true });
  } catch (error) {
    io.err(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`);
    return 2;
  }
  if (await deps.isCoreConnected()) {
    io.err('A core process is connected to this database: stop every core process first. Nothing changed.');
    return 1;
  }
  await deps.migrateDatabase();

  for (const fleet of await deps.listFleets()) {
    const ended = await deps.endLeasesAfterRestore({ fleetId: fleet.id });
    if (!ended.isOk) {
      io.err(ended.error.message);
      return 1;
    }
    const { endedLeases } = ended.value;
    io.out(`Ended ${String(endedLeases)} ${endedLeases === 1 ? 'lease' : 'leases'} in fleet ${fleet.name}, reason restored.`);
    const settled = await deps.removeMediaWithoutRows(fleet.id);
    if (!settled.isOk) {
      io.err(settled.error.message);
      return 1;
    }
    const { deletedObjects } = settled.value;
    if (deletedObjects > 0) {
      io.out(`Deleted ${String(deletedObjects)} media ${deletedObjects === 1 ? 'object' : 'objects'} no media file names in fleet ${fleet.name}.`);
    }
  }
  return 0;
}
