import { accountOutputSchema, consoleSessionOutputSchema, type AccountId, type FleetId } from '@aeolus-fleet/common';
import { z } from 'zod';

import { basicAuthOf, accountAppFrom, type AccountApp } from './account-app';
import { serverInternalUrlFrom } from './server-url';

/**
 * Accounts by the name the account app gives them (decisions 0054, 0058), read by the
 * web app's server only: the session's fleet (and, for the menu, its account)
 * from the fleet server with the operator's cookie, then the account app with the
 * console's client credentials. Asked each time they are shown and never stored, so core
 * keeps no email. Deleted user for an account the account app deleted for good (410).
 * None for argo's own sign-in, without the account app, or while the account app gives none:
 * the console shows the account's id then.
 */

/** What the console names an account the account app deleted for good, which has no name any more. */
export const DELETED_USER = 'Deleted user';

/** the account app's answer for an account it deleted for good. */
const DELETED_STATUS = 410;

type Environment = Readonly<Record<string, string | undefined>>;

const nameAnswerSchema = z.object({ name: z.string().min(1) });

/** One query of the fleet server with the operator's cookie, its data parsed. */
async function query<T>(call: { serverUrl: string; procedure: string; cookie: string; output: z.ZodType<T>; fetchImplementation: typeof fetch }): Promise<T> {
  const response = await call.fetchImplementation(`${call.serverUrl}/trpc/${call.procedure}`, { headers: { cookie: call.cookie } });
  if (!response.ok) {
    throw new Error(`${call.procedure} answered ${String(response.status)}`);
  }
  return z.object({ result: z.object({ data: call.output }) }).parse(await response.json()).result.data;
}

/** The name the account app gives one account of the fleet, Deleted user for one it deleted; none when it gives none. */
export async function askAccountApp(call: { accountApp: AccountApp; fleetId: string; accountId: string; fetchImplementation: typeof fetch }): Promise<string | null> {
  const asked = new URL(`${call.accountApp.url}/api/console/account-name`);
  asked.search = new URLSearchParams({ fleetId: call.fleetId, accountId: call.accountId }).toString();
  try {
    const response = await call.fetchImplementation(asked.toString(), { headers: { authorization: basicAuthOf(call.accountApp) } });
    if (response.status === DELETED_STATUS) {
      return DELETED_USER;
    }
    if (!response.ok) {
      return null;
    }
    return nameAnswerSchema.parse(await response.json()).name;
  } catch {
    return null;
  }
}

/** The name of the account signed in as argo in this console session. */
export async function accountNameFor(input: { environment: Environment; cookie: string; fleetId?: FleetId; fetchImplementation?: typeof fetch }): Promise<string | null> {
  const { environment, cookie, fetchImplementation = fetch } = input;
  const accountApp = accountAppFrom(environment);
  if (accountApp === undefined) {
    return null;
  }
  try {
    const serverUrl = serverInternalUrlFrom(environment);
    const [fleetId, account] = await Promise.all([
      input.fleetId ?? query({ serverUrl, procedure: 'console.session', cookie, output: consoleSessionOutputSchema, fetchImplementation }).then((session) => session.fleetId),
      query({ serverUrl, procedure: 'console.account', cookie, output: accountOutputSchema, fetchImplementation }),
    ]);
    const accountId = account.kind === 'account' ? account.accountId : (account.session.accountId ?? null);
    if (accountId === null) {
      return null;
    }
    return await askAccountApp({ accountApp, fleetId, accountId, fetchImplementation });
  } catch {
    return null;
  }
}

/**
 * The names of these accounts of the session's fleet, such as those an
 * event names as signed in as argo, each asked once: only those the account app
 * names, so the rest show by their id.
 */
export async function accountNamesFor(input: {
  environment: Environment;
  cookie: string;
  fleetId?: FleetId;
  accountIds: readonly AccountId[];
  fetchImplementation?: typeof fetch;
}): Promise<Partial<Record<AccountId, string>>> {
  const { environment, cookie, accountIds, fetchImplementation = fetch } = input;
  const accountApp = accountAppFrom(environment);
  if (accountApp === undefined || accountIds.length === 0) {
    return {};
  }
  try {
    const fleetId = input.fleetId ?? (await query({ serverUrl: serverInternalUrlFrom(environment), procedure: 'console.session', cookie, output: consoleSessionOutputSchema, fetchImplementation })).fleetId;
    const named = await Promise.all(
      [...new Set(accountIds)].map(async (accountId) => ({ accountId, name: await askAccountApp({ accountApp, fleetId, accountId, fetchImplementation }) })),
    );
    return Object.fromEntries(named.flatMap(({ accountId, name }) => (name === null ? [] : [[accountId, name]])));
  } catch {
    return {};
  }
}
