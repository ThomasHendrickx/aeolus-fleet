import type { AccountId, FleetId } from '@aeolus-fleet/common';
import { cookies } from 'next/headers';

import { accountNameFor, accountNamesFor } from './account-name';
import type { PluginAnswer } from './plugin-answer';
import { sessionCookieOf } from './plugin-call';

/** The console read of the signed-in account's name (lib/account-name.ts), with the operator's session cookie: none while the account app gives none. */
export async function readAccountName(fleetId?: FleetId): Promise<PluginAnswer<string | null>> {
  const cookie = sessionCookieOf((await cookies()).toString());
  return { kind: 'answered', data: await accountNameFor({ environment: process.env, cookie, fleetId }) };
}

/** The console read of several accounts' names (lib/account-name.ts), with the operator's session cookie: only those the account app names. */
export async function readAccountNames(accountIds: readonly AccountId[], fleetId?: FleetId): Promise<PluginAnswer<Partial<Record<AccountId, string>>>> {
  const cookie = sessionCookieOf((await cookies()).toString());
  return { kind: 'answered', data: await accountNamesFor({ environment: process.env, cookie, fleetId, accountIds }) };
}
