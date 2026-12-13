import type { z } from 'zod';

import { measureCall } from './call-telemetry';
import { hasSessionCookie, type SessionState } from './console-gate';
import type { PluginAnswer } from './plugin-answer';

/**
 * A console read: what a page asks of the web app's server, answered by the
 * route handler at /api/reads/<name> (decision 0033). Reads go through a
 * route handler, not a server function, because Next.js runs a browser's
 * server functions one at a time: a read through one would wait behind a
 * mutation still running.
 */
export interface ConsoleRead<I, T> {
  /** The input the read takes, parsed here from the request's `input`: outside data. */
  input: z.ZodType<I>;
  // A method, so a read of any input fits ConsoleReads; the handler only ever pairs a read with its own input.
  read(input: I): Promise<PluginAnswer<T>>;
  /**
   * What the read changes besides answering: 'none' starts it beside the
   * session check; 'writesSharedState' (a cache every request shares, for
   * one) starts it only once the session is live, so a refused session
   * leaves that state untouched (#2149).
   */
  sideEffects: ReadSideEffects;
}

export type ReadSideEffects = 'none' | 'writesSharedState';

/** A console read that may write shared state, a cache included: it starts only once its session is live. */
export function consoleRead<I, T>(input: z.ZodType<I>, read: (input: I) => Promise<PluginAnswer<T>>): ConsoleRead<I, T> {
  return { input, read, sideEffects: 'writesSharedState' };
}

/** A console read that changes nothing besides answering: it starts beside its session check. */
export function consoleReadWithoutSideEffects<I, T>(input: z.ZodType<I>, read: (input: I) => Promise<PluginAnswer<T>>): ConsoleRead<I, T> {
  return { input, read, sideEffects: 'none' };
}

export type ConsoleReads = Readonly<Record<string, ConsoleRead<unknown, unknown>>>;

const NO_SUCH_READ: PluginAnswer<never> = { kind: 'refused', message: 'The console has no such read' };
const SESSION_ENDED: PluginAnswer<never> = { kind: 'refused', message: 'Your console session ended: sign in again' };
/** The server's own words and refusal, so the page says why it went to sign in, as it does for a tRPC call (lib/session.ts). */
const SIGNED_IN_ELSEWHERE = { kind: 'refused', message: 'You signed in somewhere else, which ended this console session', refusal: 'SIGNED_IN_ELSEWHERE' } as const;
const UNREADABLE: PluginAnswer<never> = { kind: 'refused', message: 'The console cannot read that' };
const UNAUTHORIZED = 401;
const NOT_FOUND = 404;
const BAD_REQUEST = 400;

/** The request's `input`, JSON in the query string; undefined without one, or when it is not JSON. */
function inputOf(request: Request): { isReadable: boolean; value: unknown } {
  const input = new URL(request.url).searchParams.get('input');
  if (input === null) {
    return { isReadable: true, value: undefined };
  }
  try {
    return { isReadable: true, value: JSON.parse(input) };
  } catch {
    return { isReadable: false, value: undefined };
  }
}

/**
 * Answers the named read, for its input: the read's answer, a refusal
 * included, as JSON. Only a live session is read for: every name answers an
 * ended session with the same 401, so the page goes to sign in (saying so
 * when the operator signed in somewhere else), and answers
 * as one it does not have while the session check does not answer; either
 * way nothing tells which reads or plugins this console has.
 */
export function answerConsoleRead(request: Request, options: { name: string; reads: ConsoleReads; sessionOf: (request: Request) => Promise<SessionState> }): Promise<Response> {
  // Measured by the read's name, or as one unknown read: the name comes from the request.
  const call = Object.hasOwn(options.reads, options.name) ? `reads.${options.name}` : 'reads.unknown';
  return measureCall(call, () => answer(request, options));
}

/** The named read, when it has no side effects: only such a read may start before its session is known. */
function isReadWithoutSideEffects({ name, reads }: { name: string; reads: ConsoleReads }): boolean {
  const named = Object.hasOwn(reads, name) ? reads[name] : undefined;
  return named?.sideEffects === 'none';
}

/** The named read for the request's input, started; or why there is none: no such read, or an input it does not take. */
function startedRead(request: Request, { name, reads }: { name: string; reads: ConsoleReads }): Promise<PluginAnswer<unknown>> | { refusal: Response } {
  // Only the reads' own names: an inherited one, such as toString, is no read.
  const named = Object.hasOwn(reads, name) ? reads[name] : undefined;
  if (named === undefined) {
    return { refusal: Response.json(NO_SUCH_READ, { status: NOT_FOUND }) };
  }
  const raw = inputOf(request);
  const parsed = named.input.safeParse(raw.value);
  if (!raw.isReadable || !parsed.success) {
    return { refusal: Response.json(UNREADABLE, { status: BAD_REQUEST }) };
  }
  return named.read(parsed.data);
}

/**
 * A read without side effects starts beside the session check, not after it
 * (#2149): each read carries the request's own sign-in to whatever it asks,
 * which checks it again, so starting early reads nothing the session may not,
 * and the answer still waits for the check. A read that writes shared state,
 * a cache included, starts only once the session is live, and a request
 * without a sign-in cookie starts none early.
 */
async function answer(request: Request, { name, reads, sessionOf }: { name: string; reads: ConsoleReads; sessionOf: (request: Request) => Promise<SessionState> }): Promise<Response> {
  const read = hasSessionCookie(request) && isReadWithoutSideEffects({ name, reads }) ? startedRead(request, { name, reads }) : undefined;
  // A read whose session ends is let go; its failure is no answer to anyone.
  if (read instanceof Promise) {
    read.catch(() => undefined);
  }
  const session = await sessionOf(request);
  if (session === 'ended') {
    return Response.json(SESSION_ENDED, { status: UNAUTHORIZED });
  }
  if (session === 'signedInElsewhere') {
    return Response.json(SIGNED_IN_ELSEWHERE, { status: UNAUTHORIZED });
  }
  if (session === 'unknown') {
    return Response.json(NO_SUCH_READ, { status: NOT_FOUND });
  }
  const live = read ?? startedRead(request, { name, reads });
  return live instanceof Promise ? Response.json(await live) : live.refusal;
}
