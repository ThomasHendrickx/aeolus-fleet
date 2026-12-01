import {
  accountIdSchema,
  deliveryStateSchema,
  crewRequestSettingsSchema,
  crewStatusSchema,
  approvalsStatusSchema,
  guardStatusSchema,
  reportDetailsSchema,
  reportTaskSchema,
  reportStateSchema,
  turnStateSchema,
  activityKindSchema,
  eventTypeSchema,
  idSchema,
  carriedLabelSchema,
  labelValueSchema,
  locationKindSchema,
  scopeNameSchema,
  shipKindSchema,
  pluginReadsSchema,
  statementSchema,
  type FleetId,
  type LeaseId,
  type ShipId,
} from '@aeolus-fleet/common';
import { z } from 'zod';

const MS_PER_SECOND = 1000;

import type { ConsoleSession } from '../../domain/identity/console-session.js';
import type { AuthenticatedCrew, AuthenticatedShip, CrewTokenLease } from '../../domain/identity/ports.js';
import type { Credential } from '../../domain/identity/credential.js';
import type { OperatorAccount } from '../../domain/identity/operator-account.js';
import type { Delivery, Message } from '../../domain/messaging/message.js';
import type { PushedCrew, WaitingDelivery } from '../../domain/messaging/overdue.js';
import { isSealedPayload, type StoredPayload } from '../../domain/messaging/sealed-payload.js';
import type { ShipReport } from '../../domain/registry/ship-report.js';
import type { StatedStatement } from '../../domain/registry/statement.js';
import type { Turn } from '../../domain/registry/turn.js';
import type { LeaseActivity } from '../../domain/registry/lease-activity.js';
import type { ClearRequest } from '../../domain/registry/clear-request.js';
import type { CrewRequest } from '../../domain/registry/crew-request.js';
import type { Label, LabelOwner, ListedLabel, ShipLabel } from '../../domain/registry/label.js';
import type { Actor, FleetEventNotice, SequencedEvent } from '../../domain/shared/events.js';
import type { DeliveryNotice } from '../../domain/shared/notifier.js';
import type { Fleet } from '../../domain/registry/fleet.js';
import type { Lease } from '../../domain/registry/lease.js';
import type { ShipFacts } from '../../domain/registry/ports.js';
import type { Commissioner, Ship } from '../../domain/registry/ship.js';
import type { ShipCaller, Crew } from '../../domain/shared/caller.js';
import type { Addressee, Recipient } from '../../domain/shared/selector.js';

// Maps database rows to domain objects. A row is outside data: each one is
// parsed with the common schemas, so an id, kind or scope the domain does not
// know fails loudly here instead of travelling on under a type it does not have.
// Raw SQL returns snake_case columns; Prisma's own queries return camelCase.

const fleetRow = z.object({ id: idSchema('fleet'), name: z.string(), createdAt: z.date() });

export function toFleet(row: unknown): Fleet {
  return fleetRow.parse(row);
}

const shipRow = z.object({
  id: idSchema('ship'),
  fleetId: idSchema('fleet'),
  name: z.string(),
  type: z.string(),
  kind: shipKindSchema,
  scopes: z.array(scopeNameSchema),
  note: z.string().nullable(),
  createdAt: z.date(),
  retiredAt: z.date().nullable(),
  removedAt: z.date().nullable(),
  commissionedByKind: z.enum(['ship', 'account', 'installation']).nullable(),
  commissionedBy: z.string().nullable(),
  commissionKey: z.string().nullable(),
  commissionRequestHash: z.string().nullable(),
  ownerShipId: idSchema('ship').nullable(),
  pluginReads: pluginReadsSchema.nullish(),
});

/** The commissioning actor from its two columns: the kind, and the ship's or account's id, or `installation`. */
function commissionerOf(kind: 'ship' | 'account' | 'installation' | null, by: string | null): Commissioner | null {
  if (kind === null || by === null) {
    return null;
  }
  switch (kind) {
    case 'ship':
      return { kind, shipId: idSchema('ship').parse(by) };
    case 'account':
      return { kind, accountId: accountIdSchema.parse(by) };
    case 'installation':
      return { kind };
  }
}

/** The columns that name a commissioning actor; the installation, which has no id, by its name. */
export function commissionerColumns(by: Commissioner | undefined): { commissionedByKind: Commissioner['kind'] | null; commissionedBy: string | null } {
  switch (by?.kind) {
    case undefined:
      return { commissionedByKind: null, commissionedBy: null };
    case 'ship':
      return { commissionedByKind: by.kind, commissionedBy: by.shipId };
    case 'account':
      return { commissionedByKind: by.kind, commissionedBy: by.accountId };
    case 'installation':
      return { commissionedByKind: by.kind, commissionedBy: 'installation' };
  }
}

/** The commission's columns, set together for a commissioned ship and null for argo. */
function commissionOf(columns: { kind: 'ship' | 'account' | 'installation' | null; by: string | null; idempotencyKey: string | null; requestHash: string | null }): Ship['commission'] {
  const by = commissionerOf(columns.kind, columns.by);
  const { idempotencyKey, requestHash } = columns;
  return by === null || idempotencyKey === null || requestHash === null ? null : { by, idempotencyKey, requestHash };
}

export function toShip(row: unknown): Ship {
  const { commissionedByKind, commissionedBy, commissionKey, commissionRequestHash, ownerShipId, ...ship } = shipRow.parse(row);
  return { ...ship, commission: commissionOf({ kind: commissionedByKind, by: commissionedBy, idempotencyKey: commissionKey, requestHash: commissionRequestHash }), owner: ownerShipId };
}

const shipSqlRow = z
  .object({
    id: idSchema('ship'),
    fleet_id: idSchema('fleet'),
    name: z.string(),
    type: z.string(),
    kind: shipKindSchema,
    scopes: z.array(scopeNameSchema),
    note: z.string().nullable(),
    created_at: z.date(),
    retired_at: z.date().nullable(),
    removed_at: z.date().nullable(),
    commissioned_by_kind: z.enum(['ship', 'account', 'installation']).nullable(),
    commissioned_by: z.string().nullable(),
    commission_key: z.string().nullable(),
    commission_request_hash: z.string().nullable(),
    owner_ship_id: idSchema('ship').nullable(),
    plugin_reads: pluginReadsSchema.nullish(),
  })
  .transform(
    (row): Ship => ({
      id: row.id,
      fleetId: row.fleet_id,
      name: row.name,
      type: row.type,
      kind: row.kind,
      scopes: row.scopes,
      note: row.note,
      createdAt: row.created_at,
      retiredAt: row.retired_at,
      removedAt: row.removed_at,
      commission: commissionOf({ kind: row.commissioned_by_kind, by: row.commissioned_by, idempotencyKey: row.commission_key, requestHash: row.commission_request_hash }),
      owner: row.owner_ship_id,
      pluginReads: row.plugin_reads,
    }),
  );

/** A ship as raw SQL returns it, in snake_case. */
export function toShipFromSql(row: unknown): Ship {
  return shipSqlRow.parse(row);
}

const crewRequestRow = z.object({
  fleetId: idSchema('fleet'),
  shipId: idSchema('ship'),
  settings: crewRequestSettingsSchema,
  settingsVersion: z.int().min(1),
  requestedAt: z.date(),
  requestedBy: idSchema('ship').nullable(),
  assignedTo: idSchema('ship').nullable(),
  status: crewStatusSchema.nullable(),
  reason: z.string().nullable(),
  attempt: z.int().min(0),
  sessionStartedAt: z.date().nullable(),
  guard: guardStatusSchema.nullable(),
  approvals: approvalsStatusSchema.nullable(),
  isFinal: z.boolean(),
  givenBack: z.array(z.object({ trierarchShipId: idSchema('ship'), settingsVersion: z.int().min(1), reason: z.string(), givenBackAt: z.date() })),
});

const clearRequestRow = z.object({
  fleetId: idSchema('fleet'),
  trierarchShipId: idSchema('ship'),
  shipId: idSchema('ship'),
  repository: z.string(),
  requestedBy: idSchema('ship'),
  requestedAt: z.date(),
});

/** A clear request as Prisma reads its row. */
export function toClearRequest(row: unknown): ClearRequest {
  return clearRequestRow.parse(row);
}

/** A crew request as Prisma reads its row. */
export function toCrewRequest(row: unknown): CrewRequest {
  return crewRequestRow.parse(row);
}

/** A label's owner as its columns hold it: a ship, or the installation with no ship. */
function labelOwnerOf(owner_ship_id: ShipId | null): LabelOwner {
  return owner_ship_id === null ? { kind: 'installation' } : { kind: 'ship', shipId: owner_ship_id };
}

const labelSqlRow = z
  .object({ fleet_id: idSchema('fleet'), id: idSchema('label'), key: z.string(), values: z.array(labelValueSchema), owner_ship_id: idSchema('ship').nullable() })
  .transform(({ fleet_id, id, key, values, owner_ship_id }): Label => ({ fleetId: fleet_id, id, key, values, owner: labelOwnerOf(owner_ship_id) }));

/** A label as raw SQL returns it, in snake_case. */
export function toLabelFromSql(row: unknown): Label {
  return labelSqlRow.parse(row);
}

const shipLabelRow = z.object({ fleetId: idSchema('fleet'), shipId: idSchema('ship'), labelId: idSchema('label'), valueId: idSchema('labelValue') });

const listedLabelSqlRow = z
  .object({ id: idSchema('label'), key: z.string(), values: z.array(labelValueSchema), owner_ship_id: idSchema('ship').nullable(), owner_name: z.string().nullable() })
  .transform(
    ({ id, key, values, owner_ship_id, owner_name }): ListedLabel => ({
      id,
      key,
      values,
      owner: owner_ship_id === null ? { kind: 'installation' } : { kind: 'ship', id: owner_ship_id, name: owner_name ?? '' },
    }),
  );

/** A label with its owner's name, as the fleet listing reads it. */
export function toListedLabel(row: unknown): ListedLabel {
  return listedLabelSqlRow.parse(row);
}

/** A label a ship carries, as Prisma reads its row. */
export function toShipLabel(row: unknown): ShipLabel {
  return shipLabelRow.parse(row);
}

const shipReportSqlRow = z.object({
  report_state: reportStateSchema.nullable(),
  report_note: z.string().nullable(),
  reported_at: z.date().nullable(),
  report_changed_at: z.date().nullable(),
  report_task: reportTaskSchema.nullable(),
  report_step_at: z.int().nullable(),
  report_step_of: z.int().nullable(),
  report_details: reportDetailsSchema.nullable(),
  // Null where no lease joins: the column itself is never null.
  report_details_version: z.int().min(0).nullable(),
});

/** A lease's report columns as raw SQL reads them; null until its crew reports. */
export function toShipReport(row: unknown): ShipReport | null {
  const parsed = shipReportSqlRow.parse(row);
  const { report_state, report_note, reported_at, report_changed_at, report_task, report_step_at, report_step_of } = parsed;
  return report_state && reported_at
    ? {
        state: report_state,
        note: report_note,
        task: report_task,
        step: report_step_at === null || report_step_of === null ? null : { at: report_step_at, of: report_step_of },
        reportedAt: reported_at,
        reportChangedAt: report_changed_at ?? reported_at,
        details: parsed.report_details,
        detailsVersion: parsed.report_details_version ?? 0,
      }
    : null;
}

const statementSqlRow = z.object({ statement: statementSchema.nullable(), statement_version: z.int() });

/** A lease's statement columns as raw SQL reads them; null until its crew states one. */
export function toStatedStatement(row: unknown): StatedStatement | null {
  const { statement, statement_version } = statementSqlRow.parse(row);
  return statement === null ? null : { statement, version: statement_version };
}

const activitySqlRow = z.object({
  activity_at: z.date().nullable(),
  activity_kind: activityKindSchema.nullable(),
  activity_tool: z.string().nullable(),
  activity_reported_at: z.date().nullable(),
  activity_interval_seconds: z.int().min(1).nullable(),
});

/** A lease's activity columns as raw SQL reads them; null until its trierarch writes. */
export function toLeaseActivity(row: unknown): LeaseActivity | null {
  const { activity_at, activity_kind, activity_tool, activity_reported_at, activity_interval_seconds } = activitySqlRow.parse(row);
  return activity_at && activity_kind && activity_reported_at && activity_interval_seconds !== null
    ? { at: activity_at, kind: activity_kind, tool: activity_tool, reportedAt: activity_reported_at, intervalSeconds: activity_interval_seconds }
    : null;
}

const turnSqlRow = z.object({ turn: turnStateSchema.nullable(), turn_at: z.date().nullable() });

/** A lease's turn columns as raw SQL reads them; null until its hooks report. */
export function toTurn(row: unknown): Turn | null {
  const { turn, turn_at } = turnSqlRow.parse(row);
  return turn && turn_at ? { state: turn, at: turn_at } : null;
}

/** The ship of a lease as raw SQL reads it. */
export function toLeaseShipId(row: unknown): ShipId {
  return z.object({ ship_id: idSchema('ship') }).parse(row).ship_id;
}

/** When a lease's crew last called the fleet, as raw SQL reads it. */
export function toLastSeen(row: unknown): Date {
  return z.object({ last_seen_at: z.date() }).parse(row).last_seen_at;
}

const shipFactsSqlRow = z.object({
  lease_id: idSchema('lease').nullable(),
  lease_location: locationKindSchema.nullable(),
  lease_location_description: z.string().nullable(),
  lease_harness: z.string().nullable(),
  lease_started_at: z.date().nullable(),
  lease_last_seen_at: z.date().nullable(),
  secret_issued_at: z.date().nullable(),
  secret_claimed_at: z.date().nullable(),
  ping_sent_at: z.date().nullable(),
  ping_delivery_state: deliveryStateSchema.nullable(),
  ping_answered_at: z.date().nullable(),
  last_model: z.string().nullable(),
  last_model_stated_at: z.date().nullable(),
  last_viewed_at: z.date().nullable(),
  last_lease_ended_at: z.date().nullable(),
  open_alert_count: z.number().int().min(0),
  crew_request_settings: crewRequestSettingsSchema.nullable(),
  crew_request_settings_version: z.int().min(1).nullable(),
  crew_request_requested_at: z.date().nullable(),
  crew_request_assigned_to: idSchema('ship').nullable(),
  crew_request_status: crewStatusSchema.nullable(),
  crew_request_assignee_name: z.string().nullable(),
  crew_request_requested_by: idSchema('ship').nullable(),
  crew_request_requester_name: z.string().nullable(),
  crew_request_reason: z.string().nullable(),
  crew_request_attempt: z.int().min(0).nullable(),
  crew_request_session_started_at: z.date().nullable(),
  crew_request_guard: guardStatusSchema.nullable(),
  crew_request_approvals: approvalsStatusSchema.nullable(),
  crew_request_is_final: z.boolean().nullable(),
  crewed_by_id: idSchema('ship').nullable(),
  crewed_by_name: z.string().nullable(),
  owner_name: z.string().nullable(),
  labels: z.array(carriedLabelSchema),
  crew_request_given_back: z.array(
    z.object({ trierarchShipId: idSchema('ship'), trierarchName: z.string(), settingsVersion: z.int().min(1), reason: z.string(), givenBackAt: z.coerce.date() }),
  ),
});

/** A ship with its open lease's location and its valid secret's dates, as the fleet listing reads it. */
export function toShipFacts(row: unknown): ShipFacts {
  const {
    lease_id,
    lease_location,
    lease_location_description,
    lease_harness,
    lease_started_at,
    lease_last_seen_at,
    secret_issued_at,
    secret_claimed_at,
    ping_sent_at,
    ping_delivery_state,
    ping_answered_at,
    last_model,
    last_model_stated_at,
    last_viewed_at,
    last_lease_ended_at,
    open_alert_count,
    crew_request_settings,
    crew_request_settings_version,
    crew_request_requested_at,
    crew_request_assigned_to,
    crew_request_status,
    crew_request_assignee_name,
    crew_request_requested_by,
    crew_request_requester_name,
    crew_request_reason,
    crew_request_attempt,
    crew_request_session_started_at,
    crew_request_guard,
    crew_request_approvals,
    crew_request_is_final,
    crewed_by_id,
    crewed_by_name,
    owner_name,
    labels,
    crew_request_given_back,
  } = shipFactsSqlRow.parse(row);
  const ship = toShipFromSql(row);
  return {
    ship,
    openLease:
      lease_id && lease_location && lease_started_at
        ? {
            id: lease_id,
            location: { kind: lease_location, description: lease_location_description },
            harness: lease_harness,
            startedAt: lease_started_at,
            // Its claim until its crew calls again.
            lastSeenAt: lease_last_seen_at ?? lease_started_at,
            report: toShipReport(row),
            activity: toLeaseActivity(row),
          }
        : null,
    validSecret: secret_issued_at && { issuedAt: secret_issued_at, claimedAt: secret_claimed_at },
    crewRequest:
      crew_request_settings && crew_request_settings_version !== null && crew_request_requested_at
        ? {
            fleetId: ship.fleetId,
            shipId: ship.id,
            settings: crew_request_settings,
            settingsVersion: crew_request_settings_version,
            requestedAt: crew_request_requested_at,
            requestedBy: crew_request_requested_by,
            assignedTo: crew_request_assigned_to,
            status: crew_request_status,
            reason: crew_request_reason,
            attempt: crew_request_attempt ?? 0,
            sessionStartedAt: crew_request_session_started_at,
            guard: crew_request_guard,
            approvals: crew_request_approvals,
            isFinal: crew_request_is_final ?? false,
            givenBack: crew_request_given_back.map(({ trierarchShipId, settingsVersion, reason, givenBackAt }) => ({ trierarchShipId, settingsVersion, reason, givenBackAt })),
          }
        : null,
    crewRequestGivenBack: crew_request_given_back.map(({ trierarchShipId, trierarchName, settingsVersion, reason, givenBackAt }) => ({
      trierarch: { id: trierarchShipId, name: trierarchName },
      settingsVersion,
      reason,
      givenBackAt,
    })),
    crewRequestAssignee:
      crew_request_assigned_to && crew_request_assignee_name !== null ? { id: crew_request_assigned_to, name: crew_request_assignee_name } : null,
    crewRequestRequester:
      crew_request_requested_by && crew_request_requester_name !== null ? { id: crew_request_requested_by, name: crew_request_requester_name } : null,
    labels,
    crewedBy: crewed_by_id && crewed_by_name !== null ? { id: crewed_by_id, name: crewed_by_name } : null,
    owner: ship.owner && owner_name !== null ? { id: ship.owner, name: owner_name } : null,
    lastPing:
      ping_sent_at && ping_delivery_state
        ? { sentAt: ping_sent_at, deliveryState: ping_delivery_state, answeredWithPongAt: ping_answered_at }
        : null,
    lastModel: last_model && last_model_stated_at ? { id: last_model, statedAt: last_model_stated_at } : null,
    lastViewedAt: last_viewed_at,
    lastLeaseEndedAt: last_lease_ended_at,
    openAlertCount: open_alert_count,
  };
}

const leaseSqlRow = z
  .object({
    id: idSchema('lease'),
    fleet_id: idSchema('fleet'),
    ship_id: idSchema('ship'),
    location: locationKindSchema,
    location_description: z.string().nullable(),
    harness: z.string().nullable(),
    crew_token_hash: z.string().nullable(),
    started_at: z.date(),
    ended_at: z.date().nullable(),
  })
  .transform(
    (row): Lease => ({
      id: row.id,
      fleetId: row.fleet_id,
      shipId: row.ship_id,
      location: { kind: row.location, description: row.location_description },
      harness: row.harness,
      crewTokenHash: row.crew_token_hash,
      startedAt: row.started_at,
      endedAt: row.ended_at,
    }),
  );

export function toLease(row: unknown): Lease {
  return leaseSqlRow.parse(row);
}

const credentialSqlRow = z
  .object({
    id: idSchema('credential'),
    fleet_id: idSchema('fleet'),
    ship_id: idSchema('ship'),
    secret_hash: z.string(),
    issued_at: z.date(),
    claimed_at: z.date().nullable(),
    invalidated_at: z.date().nullable(),
  })
  .transform(
    (row): Credential => ({
      id: row.id,
      fleetId: row.fleet_id,
      shipId: row.ship_id,
      secretHash: row.secret_hash,
      issuedAt: row.issued_at,
      claimedAt: row.claimed_at,
      invalidatedAt: row.invalidated_at,
    }),
  );

export function toCredential(row: unknown): Credential {
  return credentialSqlRow.parse(row);
}

const operatorAccountSqlRow = z
  .object({
    id: idSchema('operator'),
    fleet_id: idSchema('fleet'),
    email: z.string().nullable(),
    password_hash: z.string().nullable(),
    created_at: z.date(),
  })
  .transform(
    (row): OperatorAccount => ({
      id: row.id,
      fleetId: row.fleet_id,
      email: row.email,
      passwordHash: row.password_hash,
      createdAt: row.created_at,
    }),
  );

export function toOperatorAccount(row: unknown): OperatorAccount {
  return operatorAccountSqlRow.parse(row);
}

const consoleSessionSqlRow = z
  .object({
    id: idSchema('consoleSession'),
    fleet_id: idSchema('fleet'),
    ship_id: idSchema('ship'),
    lease_id: idSchema('lease').nullable(),
    idle_limit_seconds: z.number(),
    ends_by: z.date().nullable(),
    device: z.string(),
    account_id: accountIdSchema.nullable(),
    token_hash: z.string(),
    created_at: z.date(),
    last_used_at: z.date(),
    expires_at: z.date(),
    ended_at: z.date().nullable(),
    end_reason: z.enum(['takenOver', 'signedOut', 'passwordReset', 'accountCutOff']).nullable(),
  })
  .transform(
    (row): ConsoleSession => ({
      id: row.id,
      fleetId: row.fleet_id,
      shipId: row.ship_id,
      leaseId: row.lease_id,
      idleLimitMs: row.idle_limit_seconds * MS_PER_SECOND,
      endsBy: row.ends_by,
      device: row.device,
      accountId: row.account_id,
      tokenHash: row.token_hash,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      expiresAt: row.expires_at,
      endedAt: row.ended_at,
      endReason: row.end_reason,
    }),
  );

export function toConsoleSession(row: unknown): ConsoleSession {
  return consoleSessionSqlRow.parse(row);
}

/** The ship a secret or a session token resolves to. */
const callerSqlRow = z.object({
  ship_id: idSchema('ship'),
  fleet_id: idSchema('fleet'),
  kind: shipKindSchema,
  scopes: z.array(scopeNameSchema),
});

export function toAuthenticatedShip(row: unknown): AuthenticatedShip {
  const { ship_id, fleet_id, kind, scopes } = callerSqlRow.parse(row);
  return { shipId: ship_id, fleetId: fleet_id, kind, scopes };
}

const crewSqlRow = z.object({ lease_id: idSchema('lease') });

/** The crew of a crew token: its ship, and the lease the token belongs to. */
function toAuthenticatedCrew(row: unknown): AuthenticatedCrew {
  const { lease_id } = crewSqlRow.parse(row);
  return { ...toAuthenticatedShip(row), leaseId: lease_id };
}

const crewTokenLeaseSqlRow = z.object({ is_open: z.boolean() });

/** The lease a crew token belongs to: open, with its crew, or ended. */
export function toCrewTokenLease(row: unknown): CrewTokenLease {
  const { is_open } = crewTokenLeaseSqlRow.parse(row);
  return is_open ? { isOpen: true, crew: toAuthenticatedCrew(row) } : { isOpen: false };
}

const consoleSessionCallerSqlRow = z.object({ console_session_id: idSchema('consoleSession'), lease_id: idSchema('lease').nullable(), account_id: accountIdSchema.nullable(), expires_at: z.date() });

/**
 * The caller of a console session: its ship, the session it came through,
 * the account that signed in as argo, if one did, and the lease the session holds (a viewer session holds none), with the
 * expiry its use moved to.
 */
export function toConsoleSessionCaller(row: unknown): { caller: ShipCaller | Crew; expiresAt: Date } {
  const { console_session_id, lease_id, account_id, expires_at } = consoleSessionCallerSqlRow.parse(row);
  const caller: ShipCaller = { ...toAuthenticatedShip(row), consoleSessionId: console_session_id, ...(account_id === null ? {} : { signedInAccountId: account_id }) };
  return { caller: lease_id === null ? caller : { ...caller, leaseId: lease_id }, expiresAt: expires_at };
}

/** A message's or a schedule's payload columns: plain, or sealed whole with its plain byte count (decision 0068). */
const payloadColumns = z.union([
  z
    .object({ payload: z.string(), sealedDataKeyId: z.null(), sealedNonce: z.null(), sealedCiphertext: z.null(), sealedPayloadBytes: z.null() })
    .transform((row): StoredPayload => row.payload),
  z
    .object({ payload: z.null(), sealedDataKeyId: idSchema('dataKey'), sealedNonce: z.instanceof(Uint8Array), sealedCiphertext: z.instanceof(Uint8Array), sealedPayloadBytes: z.int().min(0) })
    .transform((row): StoredPayload => ({
      sealed: { dataKeyId: row.sealedDataKeyId, nonce: new Uint8Array(row.sealedNonce), ciphertext: new Uint8Array(row.sealedCiphertext) },
      plainBytes: row.sealedPayloadBytes,
    })),
]);

/** A message's or a schedule's payload from its columns (decision 0068). */
export function storedPayloadOf(row: unknown): StoredPayload {
  return payloadColumns.parse(row);
}

/** A payload as a message's or a schedule's columns hold it: plain in `payload`, or sealed in the sealed columns. */
export function payloadColumnsOf(payload: StoredPayload): { payload: string | null; sealedDataKeyId: string | null; sealedNonce: Uint8Array<ArrayBuffer> | null; sealedCiphertext: Uint8Array<ArrayBuffer> | null; sealedPayloadBytes: number | null } {
  return isSealedPayload(payload)
    ? { payload: null, sealedDataKeyId: payload.sealed.dataKeyId, sealedNonce: payload.sealed.nonce, sealedCiphertext: payload.sealed.ciphertext, sealedPayloadBytes: payload.plainBytes }
    : { payload, sealedDataKeyId: null, sealedNonce: null, sealedCiphertext: null, sealedPayloadBytes: null };
}

const messageRow = z.object({
  id: idSchema('message'),
  fleetId: idSchema('fleet'),
  senderShipId: idSchema('ship'),
  senderLeaseId: idSchema('lease').nullable(),
  questionId: z.string().nullable(),
  askedQuestionId: z.string().nullable(),
  answeredQuestionId: z.string().nullable(),
  contentType: z.string(),
  model: z.string().nullable(),
  idempotencyKey: z.string(),
  requestHash: z.string(),
  inReplyToMessageId: idSchema('message').nullable(),
  resendOfMessageId: idSchema('message').nullable(),
  meetingId: idSchema('meeting').nullable(),
  callId: idSchema('message').nullable().optional(),
  isLate: z.boolean().optional(),
  scheduleId: idSchema('schedule').nullable(),
  sendTime: z.date().nullable(),
  createdAt: z.date(),
});

/**
 * The selector columns of a message: a ship's id for a ship selector, a type
 * for a type selector, the meeting for a meeting selector, the value ids as
 * sent for a label selector.
 */
const selectorColumns = z.union([
  z
    .object({ selectorKind: z.literal('ship'), selectorShipId: idSchema('ship'), selectorType: z.null() })
    .transform((row): Recipient => ({ kind: 'ship', shipId: row.selectorShipId })),
  z
    .object({ selectorKind: z.literal('type'), selectorShipId: z.null(), selectorType: z.string() })
    .transform((row): Recipient => ({ kind: 'type', type: row.selectorType })),
  z
    .object({ selectorKind: z.literal('meeting'), selectorShipId: z.null(), selectorType: z.null(), meetingId: idSchema('meeting') })
    .transform((row): Addressee => ({ kind: 'meeting', meetingId: row.meetingId })),
  z
    .object({ selectorKind: z.literal('label'), selectorShipId: z.null(), selectorType: z.null(), selectorValueIds: z.array(idSchema('labelValue')).min(1) })
    .transform((row): Addressee => ({ kind: 'label', valueIds: row.selectorValueIds })),
]);

export function toMessage(row: unknown): Message {
  return { ...messageRow.parse(row), payload: storedPayloadOf(row), selector: selectorColumns.parse(row) };
}

const recipientSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ship'), shipId: idSchema('ship') }),
  z.object({ kind: z.literal('type'), type: z.string() }),
]);

const deliveryNoticeSchema = z.object({
  fleetId: idSchema('fleet'),
  deliveryId: idSchema('delivery'),
  recipient: recipientSchema,
});

/** A pending delivery's notice, as the payload of its NOTIFY carries it. */
export function toDeliveryNotice(payload: unknown): DeliveryNotice {
  return deliveryNoticeSchema.parse(payload);
}

const fleetEventNoticeSchema = z.object({ fleetId: idSchema('fleet'), seq: z.number().int().positive() });

export function toFleetEventNotice(payload: unknown): FleetEventNotice {
  return fleetEventNoticeSchema.parse(payload);
}

/** A sequence number as Postgres returns a bigint; well within a safe integer for any fleet. */
const seqSchema = z.bigint().transform(Number);

export function toLastEventSeq(row: unknown): number {
  return z.object({ last_event_seq: seqSchema }).parse(row).last_event_seq;
}

/** A delivery's recipient columns: a ship's id, or a type. */
const recipientSqlColumns = z.union([
  z
    .object({ recipient_ship_id: idSchema('ship'), recipient_type: z.null() })
    .transform((row): Recipient => ({ kind: 'ship', shipId: row.recipient_ship_id })),
  z
    .object({ recipient_ship_id: z.null(), recipient_type: z.string() })
    .transform((row): Recipient => ({ kind: 'type', type: row.recipient_type })),
]);

const deliverySqlRow = z.object({
  id: idSchema('delivery'),
  fleet_id: idSchema('fleet'),
  message_id: idSchema('message'),
  state: deliveryStateSchema,
  claimed_by_ship_id: idSchema('ship').nullable(),
  claimed_by_lease_id: idSchema('lease').nullable(),
  attempts: z.int().nonnegative(),
  hand_over_number: z.int().positive().nullable(),
  handed_once_more_at: z.date().nullable(),
  is_forced: z.boolean(),
  created_at: z.date(),
});

/** A delivery as raw SQL returns it, in snake_case. */
export function toDeliveryFromSql(row: unknown): Delivery {
  const delivery = deliverySqlRow.parse(row);
  return {
    id: delivery.id,
    fleetId: delivery.fleet_id,
    messageId: delivery.message_id,
    recipient: recipientSqlColumns.parse(row),
    state: delivery.state,
    claimedByShipId: delivery.claimed_by_ship_id,
    claimedByLeaseId: delivery.claimed_by_lease_id,
    attempts: delivery.attempts,
    handOverNumber: delivery.hand_over_number,
    handedOnceMoreAt: delivery.handed_once_more_at,
    isForced: delivery.is_forced,
    createdAt: delivery.created_at,
  };
}

const eventRowSchema = z.object({
  id: idSchema('event'),
  fleetId: idSchema('fleet'),
  type: eventTypeSchema,
  occurredAt: z.date(),
  actorKind: z.enum(['ship', 'account', 'installation', 'system']),
  actorShipId: idSchema('ship').nullable(),
  actorAccountId: accountIdSchema.nullable(),
  actorThroughShipId: idSchema('ship').nullable(),
  actorSignedInAccountId: accountIdSchema.nullable(),
  shipId: idSchema('ship').nullable(),
  messageId: idSchema('message').nullable(),
  deliveryId: idSchema('delivery').nullable(),
  details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  seq: seqSchema,
});

/** An event row as Prisma reads it; a missing subject stays absent, as the core wrote it. */
export function toSequencedEvent(row: unknown): SequencedEvent {
  const { actorKind, actorShipId, actorAccountId, actorThroughShipId, actorSignedInAccountId, shipId, messageId, deliveryId, ...event } = eventRowSchema.parse(row);
  return {
    ...event,
    actor: actorOf({ actorKind, actorShipId, actorAccountId, actorThroughShipId, actorSignedInAccountId }),
    ...(shipId === null ? {} : { shipId }),
    ...(messageId === null ? {} : { messageId }),
    ...(deliveryId === null ? {} : { deliveryId }),
  };
}

/** The actor an event's columns name; the table's check keeps them consistent (decision 0057). */
function actorOf(columns: Pick<z.infer<typeof eventRowSchema>, 'actorKind' | 'actorShipId' | 'actorAccountId' | 'actorThroughShipId' | 'actorSignedInAccountId'>): Actor {
  const { actorKind, actorShipId, actorAccountId, actorThroughShipId, actorSignedInAccountId } = columns;
  if (actorKind === 'ship' && actorShipId !== null) {
    return actorSignedInAccountId === null ? { kind: 'ship', shipId: actorShipId } : { kind: 'ship', shipId: actorShipId, signedInAccountId: actorSignedInAccountId };
  }
  if (actorKind === 'account' && actorAccountId !== null) {
    return { kind: 'account', accountId: actorAccountId, throughShipId: actorThroughShipId };
  }
  return actorKind === 'installation' ? { kind: 'installation' } : { kind: 'system' };
}

const abandonedDeliverySqlRow = z.object({ id: idSchema('delivery'), message_id: idSchema('message'), created_at: z.date() });

/** A delivery a retire abandoned, as its UPDATE returns it. */
export function toAbandonedDelivery(row: unknown) {
  const { id, message_id, created_at } = abandonedDeliverySqlRow.parse(row);
  return { deliveryId: id, messageId: message_id, createdAt: created_at };
}

const pushedCrewSqlRow = z.object({
  lease_id: idSchema('lease'),
  ship_id: idSchema('ship'),
  pushed_at: z.date(),
  is_person: z.boolean(),
  owner_ship_id: idSchema('ship').nullable(),
  turn: turnStateSchema.nullable(),
  turn_at: z.date().nullable(),
});

/** An open pushed lease as raw SQL returns it, before its waiting deliveries are added. */
export function toPushedCrewFromSql(fleetId: FleetId, row: unknown): PushedCrew {
  const lease = pushedCrewSqlRow.parse(row);
  return {
    fleetId,
    shipId: lease.ship_id,
    leaseId: lease.lease_id,
    pushedAt: lease.pushed_at,
    isPerson: lease.is_person,
    ownerShipId: lease.owner_ship_id,
    turn: lease.turn === null || lease.turn_at === null ? null : { state: lease.turn, at: lease.turn_at },
    waiting: [],
  };
}

const waitingDeliverySqlRow = z.object({
  lease_id: idSchema('lease'),
  delivery_id: idSchema('delivery'),
  message_id: idSchema('message'),
  state: z.enum(['pending', 'received', 'handed']),
  since: z.date(),
  created_at: z.date(),
});

/** A delivery waiting for a pushed lease as raw SQL returns it, with the lease it waits for. */
export function toWaitingDeliveryFromSql(row: unknown): { leaseId: LeaseId; delivery: WaitingDelivery } {
  const waiting = waitingDeliverySqlRow.parse(row);
  return {
    leaseId: waiting.lease_id,
    delivery: { deliveryId: waiting.delivery_id, messageId: waiting.message_id, state: waiting.state, since: waiting.since, sentAt: waiting.created_at },
  };
}
