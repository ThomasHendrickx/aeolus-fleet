import { commissionApprovalUseSchema } from './commission-approval.js';
import { z } from 'zod';
import { pluginReadsSchema } from './plugin-reads.js';

import { commissionedShipKindSchema, eventTypeSchema, locationKindSchema, scopeNameSchema, shipKindSchema, shipStatusSchema } from '../fleet/index.js';
import { idSchema } from '../ids/index.js';
import { accountIdSchema } from './account-token.js';
import { SHIP_HANDLE_MAX_LENGTH, SHIP_HANDLE_MESSAGE, SHIP_HANDLE_PATTERN } from '../rules/ship-handle.js';
import { idempotencyKeySchema } from './idempotency-key.js';
import { listedCrewRequestSchema } from './crew-request.js';
import { carriedLabelSchema, SHIP_LABELS_MAX } from './label.js';
import { pageOutputOf } from './page.js';
import { listedActivitySchema } from './activity.js';
import { listedReportSchema } from './report.js';

/**
 * Inputs and outputs of the fleet procedures: commission a ship, get its
 * starting prompt, release it, list the fleet, follow its events live.
 */

export { SHIP_HANDLE_MAX_LENGTH, SHIP_HANDLE_PATTERN } from '../rules/ship-handle.js';

/** A ship's name or type, by the rule in rules/ship-handle.ts. */
export const shipHandleSchema = z
  .string()
  .max(SHIP_HANDLE_MAX_LENGTH, SHIP_HANDLE_MESSAGE)
  .regex(SHIP_HANDLE_PATTERN, SHIP_HANDLE_MESSAGE);

export const SHIP_NOTE_MAX_LENGTH = 500;

/**
 * Input of `fleet.commission`. The note is free text for the operator;
 * whitespace around it is dropped. `scopes` adds scopes, core or a
 * plugin's, to the scopes every ship has; none when left out.
 * `idempotencyKey` is the caller's own key, as for a send: a retry with the
 * same key and the same request commissions no second ship.
 */
export const commissionShipInputSchema = z.object({
  name: shipHandleSchema,
  type: shipHandleSchema,
  /** What the ship is; an agent when left out (decision 0044). */
  kind: commissionedShipKindSchema.optional(),
  scopes: z.array(scopeNameSchema).optional(),
  /** The label values it carries from the start: each of a label the commissioner defined, or one it carries (decision 0053). */
  valueIds: z.array(idSchema('labelValue')).max(SHIP_LABELS_MAX).optional(),
  /** The actual requesting ship; naming one needs fleet:on-behalf (decision 0045). */
  ownerOf: idSchema('ship').optional(),
  /** Omitted or requester-owner inherits the requester's owner; requester selects the requesting ship itself. Requires ownerOf and cannot accompany owner. */
  ownership: z.enum(['requester', 'requester-owner']).optional(),
  approval: commissionApprovalUseSchema.optional(),
  /**
   * The owner argo picked for an app ship the gateway commissions, an active person, agent, app or argo; naming one needs fleet:on-behalf.
   * argo signed in to the console names it for every agent ship it commissions, an active person ship (decision 0045).
   */
  owner: idSchema('ship').optional(),
  note: z
    .string()
    .trim()
    .max(SHIP_NOTE_MAX_LENGTH, `A note is at most ${SHIP_NOTE_MAX_LENGTH} characters`)
    .optional(),
  idempotencyKey: idempotencyKeySchema,
}).refine((input) => input.ownership === undefined || (input.ownerOf !== undefined && input.owner === undefined), {
  message: 'ownership requires ownerOf and cannot accompany owner',
  path: ['ownership'],
});

export type CommissionShipInput = z.infer<typeof commissionShipInputSchema>;

/** Input of `fleet.getStartingPrompt`. */
export const getStartingPromptInputSchema = z.object({ shipId: idSchema('ship') });

/**
 * One crew line: the starting prompt's identity in one line for a harness
 * with the Aeolus Fleet plugin, `/aeolus-fleet:crew <fleetUrl> <shipId> <secret>` for
 * Claude Code, `$aeolus-fleet-crew <fleetUrl> <shipId> <secret>` for Codex,
 * and the same `/aeolus-fleet:crew <fleetUrl> <shipId> <secret>` for Copilot.
 */
export const crewLineSchema = z.object({ harness: z.string(), line: z.string() });

export type CrewLine = z.infer<typeof crewLineSchema>;

/**
 * Output of `fleet.getStartingPrompt` and `fleet.recrew`: the starting
 * prompt, holding the ship's new secret, one crew line per harness, and the
 * secret itself, for a client that registers the ship for a session of its
 * own. Shown once; the secret is never readable again.
 */
export const startingPromptOutputSchema = z.object({
  shipId: idSchema('ship'),
  prompt: z.string(),
  crewLines: z.array(crewLineSchema),
  secret: z.string(),
});

export type StartingPromptOutput = z.infer<typeof startingPromptOutputSchema>;

/**
 * Output of `fleet.commission`: the ship, and on the first commission its
 * starting prompt, crew lines and secret, shown once. A repeat under the same key
 * answers neither (the secret is never readable again), and says how its
 * starting prompt stands; get a new one with `fleet.getStartingPrompt`.
 */
export const commissionShipOutputSchema = z.object({
  shipId: idSchema('ship'),
  prompt: z.string().nullable(),
  crewLines: z.array(crewLineSchema).nullable(),
  secret: z.string().nullable(),
  /** When its valid secret was issued (ISO 8601 in UTC) and whether a session claimed it; null when it has none. */
  startingPrompt: z.object({ issuedAt: z.iso.datetime(), isClaimed: z.boolean() }).nullable(),
});

export type CommissionShipOutput = z.infer<typeof commissionShipOutputSchema>;

/** Output of `fleet.lastNamedOwner`: the person ship the caller named as owner at its last commission, by id and name, or null (decision 0045). */
export const lastNamedOwnerOutputSchema = z.object({ owner: z.object({ id: idSchema('ship'), name: z.string() }).nullable() });

export type LastNamedOwnerOutput = z.infer<typeof lastNamedOwnerOutputSchema>;

/** Input of `fleet.release`: the crewed ship whose session loses it. */
export const releaseShipInputSchema = z.object({ shipId: idSchema('ship') });

export type ReleaseShipInput = z.infer<typeof releaseShipInputSchema>;

/** Output of `fleet.release`: nothing; the OK is the answer. */
export const releaseShipOutputSchema = z.strictObject({});

/** Input of `fleet.rename`: the ship and its new name, a handle as at commissioning. Never argo or a retired ship. */
export const renameShipInputSchema = z.object({ shipId: idSchema('ship'), name: shipHandleSchema });

/** Output of `fleet.rename`: nothing; the OK is the answer. */
export const renameShipOutputSchema = z.strictObject({});


/** Input of `fleet.setOwner`: the ship and its new direct owner, an active person, agent, app or argo (decision 0045). Needs fleet:owner and manage reach. */
export const setOwnerInputSchema = z.object({ shipId: idSchema('ship'), ownerShipId: idSchema('ship') });

/** Output of `fleet.setOwner`: nothing; the OK is the answer. */
export const setOwnerOutputSchema = z.strictObject({});

/** Input of `fleet.checkManage`: the ship the caller asks whether it manages (design gateway-scopes 4.2). */
export const checkManageInputSchema = z.object({ shipId: idSchema('ship') });

/** Output of `fleet.checkManage`: nothing; the OK is the answer, NOT_REACHABLE the refusal. */
export const checkManageOutputSchema = z.strictObject({});

/** Input of `fleet.retire`: the ship to end for good. Never argo. */
export const retireShipInputSchema = z.object({ shipId: idSchema('ship') });

/** Output of `fleet.retire`: how many of its direct deliveries it abandoned. */
export const retireShipOutputSchema = z.object({ abandonedDeliveries: z.int().min(0) });

/**
 * Input of `fleet.recrew`: a crewed ship whose session is gone. The answer is
 * a new starting prompt, as from `fleet.getStartingPrompt`.
 */
export const recrewShipInputSchema = z.object({ shipId: idSchema('ship') });

/**
 * How a ship's last ping stands: waiting for an answer, answered with pong,
 * acknowledged with a plain ack, or undeliverable: handed out again and again and
 * never acknowledged.
 */
export const PING_STATES = ['waiting', 'answered', 'acknowledged', 'undeliverable'] as const;

export const pingStateSchema = z.enum(PING_STATES);

export type PingState = z.infer<typeof pingStateSchema>;

/**
 * One ship in `fleet.list`. `startingPrompt` is the prompt holding the ship's
 * valid secret, when there is one: when it was issued and whether a session
 * has claimed the ship with it. `location` is where the session crewing the
 * ship runs, as it reported on claim, and `harness` what it runs in; both
 * null while no session crews it. `lastSeenAt` is its session's last call.
 * `model` is the ship's current model: the last one its sessions stated on a
 * send, with when; null before any.
 */
export const listedShipSchema = z.object({
  id: idSchema('ship'),
  name: z.string(),
  type: z.string(),
  /** `operator` for `argo`, `agent` for every other ship. */
  kind: shipKindSchema,
  status: shipStatusSchema,
  startingPrompt: z
    .object({
      /** ISO 8601 in UTC. */
      issuedAt: z.iso.datetime(),
      isClaimed: z.boolean(),
    })
    .nullable(),
  location: z
    .object({
      kind: locationKindSchema,
      /** Set for OTHER only. */
      description: z.string().nullable(),
    })
    .nullable(),
  /**
   * When the session crewing the ship last called the fleet (ISO 8601 in UTC):
   * observation only, nothing acts on it. Null while no session crews it.
   */
  lastSeenAt: z.iso.datetime().nullable(),
  /**
   * The ship's last ping (ISO 8601 in UTC): when argo sent it, how it stands,
   * and when pong answered it. Null before any ping, or once the operator
   * dismissed the last one. Observation only.
   */
  ping: z
    .object({
      state: pingStateSchema,
      sentAt: z.iso.datetime(),
      answeredAt: z.iso.datetime().nullable(),
    })
    .nullable(),
  /** The harness the crewing session stated, read together with `location`; null while none crews it. */
  harness: z.string().nullable(),
  /** The last model the ship's sessions stated on a send, and when (ISO 8601 in UTC); null before any, and for argo. */
  model: z.object({ id: z.string(), statedAt: z.iso.datetime() }).nullable(),
  /** The ship's held scopes. argo holds every core, plugin and fleet scope (decision 0046). */
  scopes: z.array(scopeNameSchema),
  /**
   * The crew's last report (ISO 8601 in UTC): its state, its note, when it
   * last reported and the version of its details, never the details
   * themselves. Null until the crew reports, and for a ship no session crews.
   */
  report: listedReportSchema.nullable(),
  /**
   * What its trierarch last observed of the crewing session (docs/design/monitoring, 4.3):
   * null for a ship crewed by hand, before its trierarch writes any, and for a ship no session crews.
   */
  activity: listedActivitySchema.nullable(),
  /** The ship's crew request (decision 0029); null when it holds none. */
  crewRequest: listedCrewRequestSchema.nullable(),
  /** The label values the ship carries, with their labels, by key then value (decision 0031). */
  labels: z.array(carriedLabelSchema),
  /** Since when the ship awaits crew (ISO 8601 in UTC): its commission, or the end of its last session. Null unless it awaits crew. */
  awaitingCrewSince: z.iso.datetime().nullable(),
  /** When the operator retired the ship (ISO 8601 in UTC); null while it is active. */
  retiredAt: z.iso.datetime().nullable(),
  /** The ship that owns it (decision 0045); null for argo and the viewer, which no ship owns. */
  ownerShipId: idSchema('ship').nullable(),
  /** How many open alerts the ship has (decision 0071); `fleet.openAlerts` lists them. */
  openAlertCount: z.int().min(0),
  pluginReads: pluginReadsSchema.nullable(),
});

export type ListedShip = z.infer<typeof listedShipSchema>;

/** A ship outside the caller's read reach (decision 0034): its name, type and status only. */
export const shipOutsideReadReachSchema = z.object({
  id: idSchema('ship'),
  name: z.string(),
  type: z.string(),
  status: shipStatusSchema,
  isInReadReach: z.literal(false),
});

export type ShipOutsideReadReach = z.infer<typeof shipOutsideReadReachSchema>;

export { isInReadReach } from '../rules/read-reach.js';

/**
 * Output of `fleet.list`: a page of the ships in the caller's fleet, `argo`
 * included, in the order asked, those outside its read reach by name, type
 * and status only; and the cursor the next page starts after, null on the
 * last.
 */
export const fleetListOutputSchema = pageOutputOf(z.union([listedShipSchema, shipOutsideReadReachSchema]), z.string());

/** Output of `fleet.listedShip`: one ship exactly as `fleet.list` lists it. */
export const listedShipOutputSchema = z.union([listedShipSchema, shipOutsideReadReachSchema]);

/**
 * Output of `fleet.shipCounts`: the ships in the caller's read reach counted per
 * kind, only the kinds there are: active (not retired), crewed, awaiting crew,
 * retired, needing crew with the trierarch plugin connected and without it,
 * and the active ship that has awaited crew longest.
 */
export const shipCountsOutputSchema = z.array(
  z.object({
    kind: shipKindSchema,
    active: z.int().min(0),
    crewed: z.int().min(0),
    awaitingCrew: z.int().min(0),
    retired: z.int().min(0),
    needsCrew: z.object({ withTrierarchs: z.int().min(0), withoutTrierarchs: z.int().min(0) }),
    longestWait: z.object({ id: idSchema('ship'), name: z.string(), awaitingCrewSince: z.iso.datetime() }).nullable(),
  }),
);

/** Up to 15 digits: every number below 2^53, so it stays an exact JavaScript number. */
const STREAM_POSITION_PATTERN = /^\d{1,15}$/;

/**
 * Input of the `fleet.events` subscription: the number of the last event the
 * browser applied. tRPC sends it back as `lastEventId` when it reconnects;
 * none means the browser has not loaded the fleet yet.
 */
export const fleetEventsInputSchema = z.object({
  lastEventId: z.string().regex(STREAM_POSITION_PATTERN, 'A position is the number of an event').nullish(),
});

export type FleetEventsInput = z.infer<typeof fleetEventsInputSchema>;

/**
 * One committed event as the live fleet view hears it: its number in the
 * fleet's stream (commit order, without gaps), what happened and when, who
 * caused it, and which ship, message and delivery it concerns. Never its
 * details.
 */
export const liveFleetEventSchema = z.object({
  seq: z.number().int().positive(),
  id: idSchema('event'),
  type: eventTypeSchema,
  /** ISO 8601 in UTC. */
  occurredAt: z.iso.datetime(),
  /** Who caused it (decision 0057): a ship, an account, the installation or the system. */
  actorKind: z.enum(['ship', 'account', 'installation', 'system']),
  /** The ship that caused it; null for any other actor. */
  actorShipId: idSchema('ship').nullable(),
  /** The account that caused it, by its id only; null for any other actor. */
  actorAccountId: accountIdSchema.nullable(),
  /** The account signed in to the console as argo when argo caused it, by its id only; null otherwise (decision 0054). */
  actorSignedInAccountId: accountIdSchema.nullable(),
  shipId: idSchema('ship').nullable(),
  messageId: idSchema('message').nullable(),
  deliveryId: idSchema('delivery').nullable(),
});

export type LiveFleetEvent = z.infer<typeof liveFleetEventSchema>;

/**
 * What the `fleet.events` subscription sends: the next event, or `resync`,
 * which tells the browser to load the fleet again and apply what follows.
 */
export const fleetStreamItemSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('event'), event: liveFleetEventSchema }),
  z.object({ kind: z.literal('resync') }),
]);

export type FleetStreamItem = z.infer<typeof fleetStreamItemSchema>;

/** A retention as configured: a whole number of days of at least 1, or null for kept for good (decision 0066). */
export const retentionDaysSchema = z.int().min(1).nullable();

/** How a fleet's retention is set: it follows the installation default, or is set for the fleet to a number of days or to none. */
export const retentionSettingSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('default') }),
  z.strictObject({ kind: z.literal('fleet'), days: retentionDaysSchema }),
]);

export type RetentionSetting = z.infer<typeof retentionSettingSchema>;

/**
 * The calling fleet's ship and daily message limits, with what each counts:
 * its ships that are not retired (argo included), and the messages it stored
 * since 00:00 UTC, which count again from `resetsAt`. A limit of null is none.
 * Beside them its retention: the days it keeps its finished history, null
 * for kept for good (decision 0066), with the fleet's configured setting.
 */
export const fleetLimitsOutputSchema = z.object({
  ships: z.object({ limit: z.int().min(0).nullable(), count: z.int().min(0) }),
  dailyMessages: z.object({ limit: z.int().min(0).nullable(), count: z.int().min(0), resetsAt: z.iso.datetime() }),
  retention: z.object({ days: retentionDaysSchema, setting: retentionSettingSchema, keptFrom: z.iso.datetime().nullable() }),
});

export type FleetLimitsOutput = z.infer<typeof fleetLimitsOutputSchema>;
