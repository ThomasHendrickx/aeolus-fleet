import type { FleetId } from '@aeolus-fleet/common';

import { appliedLimits, type AppliedLimitsTx } from '../registry/public.js';
import { refuse, type DomainError } from '../shared/errors.js';
import { ok, type Result } from '../shared/result.js';

/**
 * Whether a media file of `size` bytes fits a fleet that holds `used` bytes
 * of media, in the caller's unit of work (decision 0076, M9): the fleet's
 * media bytes with the file stay within its media storage limit. No limit
 * takes every file; a limit of 0 is no media, so it takes none, a file of 0
 * bytes included. The refusal names used, limit and size.
 */
export async function withinMediaStorageLimit(
  tx: AppliedLimitsTx,
  file: { fleetId: FleetId; used: number; size: number },
): Promise<Result<undefined, DomainError<'MEDIA_STORAGE_LIMIT'>>> {
  const { fleetId, used, size } = file;
  const { mediaStorage: limit } = await appliedLimits(tx, fleetId);
  if (limit === null || (limit > 0 && used + size <= limit)) {
    return ok(undefined);
  }
  return refuse(
    'MEDIA_STORAGE_LIMIT',
    `The fleet holds ${String(used)} bytes of media and its media storage limit is ${String(limit)} bytes, so a file of ${String(size)} bytes does not fit: nothing is stored`,
  );
}
