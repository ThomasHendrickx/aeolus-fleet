import { RELEASE_REPORT_FILES_MAX, type FleetId, type Scope, type ShipId } from '@aeolus-fleet/common';

import type { JsonObject } from '../../src/domain/registry/report-details.js';
import type { ShipCaller } from '../../src/domain/shared/caller.js';
import { newKey } from '../../src/testing/keys.js';
import type { registryUseCases } from './core-fixtures.js';
import { unwrap } from '../../src/testing/result.js';

/**
 * Ships commissioned by argo with the scopes a test needs: the crew request's
 * writers (decision 0029), the trierarch plugin's with crew:assign and a
 * trierarch's with crew:run, or a ship that defines and assigns labels
 * (decision 0031).
 */
export async function shipWithScopes(
  { registry, argo }: { registry: ReturnType<typeof registryUseCases>; argo: ShipCaller },
  ship: { name: string; type: string; scopes: Scope[] },
): Promise<ShipCaller> {
  const added = ship.scopes.filter((scope) => scope !== 'messages:send' && scope !== 'messages:receive');
  const { shipId } = unwrap(await registry.commissionShip(argo, { idempotencyKey: newKey(), name: ship.name, type: ship.type, scopes: added }));
  return callerOf({ fleetId: argo.fleetId, shipId }, ['messages:send', 'messages:receive', ...added]);
}

function callerOf(ship: { fleetId: FleetId; shipId: ShipId }, scopes: Scope[]): ShipCaller {
  return { ...ship, kind: 'agent', scopes };
}

/**
 * Crew settings the fleet takes (decision 0027): a folder workspace and no
 * options, with the change over them. Every crew request a test makes goes
 * through it, as the fleet refuses settings that are not crew settings (#809).
 */
export function aCrewSettings(change: JsonObject = {}): JsonObject {
  return { workspace: { kind: 'folder', name: 'notes' }, options: {}, ...change };
}

function bytesOf(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/**
 * A listed release report of exactly `bytes` as JSON in UTF-8 (docs/design/guard,
 * section 8), every path within its length and every repository within its
 * cap of files.
 */
export function aListedReportOf(bytes: number) {
  type File = { path: string; change: 'untracked' };
  const repositories: { repository: string; files: File[]; total: number; isCut: false }[] = [];
  const report = { state: 'listed' as const, repositories };
  const fileOf = (repository: number, file: number, length = 950): File => ({ path: `${String(repository)}/${String(file)}/`.padEnd(length, 'a'), change: 'untracked' });
  while (bytesOf(report) < bytes) {
    const index = repositories.length;
    const files = Array.from({ length: RELEASE_REPORT_FILES_MAX }, (_, file) => fileOf(index, file));
    repositories.push({ repository: `r${String(index)}`, files, total: files.length, isCut: false });
  }
  const last = repositories.at(-1);
  if (last === undefined) {
    return report;
  }
  // Under the bound by less than one file, counted with the file to come; then that file, of the length that makes it exact.
  const prefix = `${String(repositories.length - 1)}/${String(RELEASE_REPORT_FILES_MAX)}/`;
  const lastPathLength = () => bytes - bytesOf(report) - bytesOf({ path: '', change: 'untracked' }) - 1;
  while (bytesOf(report) >= bytes || lastPathLength() < prefix.length) {
    last.files.pop();
    last.total = last.files.length + 1;
  }
  last.files.push(fileOf(repositories.length - 1, RELEASE_REPORT_FILES_MAX, lastPathLength()));
  return report;
}
