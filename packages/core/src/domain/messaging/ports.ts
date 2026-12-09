import type { MeetingCall } from './meeting-call.js';
import type { DataKeyId, EventId, DeliveryId, FleetId, LeaseId, MediaId, MediaMetadata, MeetingId, MessageId, ScheduleId, ScheduleState, ShipId, ShipKind } from '@aeolus-fleet/common';

import type { Page, PageQuery } from '../shared/page.js';
import type { DataKeyAge, FleetSealing, KeyAvailability, StoredDataKey } from './fleet-sealing.js';
import type { CompanyKeyReference, WrappedDataKey } from './key-vault.js';
import type { RecoveryKey } from './recovery-key.js';
import type { MediaFile } from './media-file.js';
import type { MediaObject } from './media-store.js';
import type { Meeting } from './meeting.js';
import type { ListedMeeting } from './meeting-list.js';
import type { Delivery, Message } from './message.js';
import type { Overdue, PushedCrew } from './overdue.js';
import type { Schedule } from './schedule.js';
import type { SealedMessagePayload } from './sealed-payload.js';

/** One sender's idempotency key, in its fleet. */
export interface SenderKey {
  fleetId: FleetId;
  senderShipId: ShipId;
  idempotencyKey: string;
}

/** One opener's idempotency key for a meeting, in its fleet. */
export interface OpenerKey {
  fleetId: FleetId;
  openerShipId: ShipId;
  idempotencyKey: string;
}

/** Outbound port: meetings and their participants, always within one fleet (decision 0061). */
export interface CallProgressFact {
  shipId: ShipId;
  deliveredAt: Date | null;
  acknowledgedAt: Date | null;
  isAcknowledged: boolean;
}

export interface MeetingRepository {
  /** Expected ships by id, paged in storage before reading their delivery facts. */
  progressPage(fleetId: FleetId, query: { callId: MessageId } & PageQuery<ShipId>): Promise<Page<CallProgressFact, ShipId>>;
  /** Calls belong to the meeting and are changed only while its row is locked. Answers are derived from contributions on load. */
  createCall(call: MeetingCall): Promise<void>;
  saveCall(call: MeetingCall): Promise<void>;
  findCall(fleetId: FleetId, query: { meetingId: MeetingId; callId: MessageId }): Promise<MeetingCall | undefined>;
  latestCall(fleetId: FleetId, meetingId: MeetingId): Promise<MeetingCall | undefined>;
  /** One-based position within the meeting, counted in its indexed call range. */
  callNumber(fleetId: FleetId, query: { meetingId: MeetingId; callId: MessageId }): Promise<number>;
  closedCallCount(fleetId: FleetId, meetingId: MeetingId): Promise<number>;
  /** One due open meeting held for update, skipping meetings held by another server. */
  claimDue(fleetId: FleetId, query: { at: Date; tried: readonly MeetingId[] }): Promise<Meeting | undefined>;
  /** Earliest durable deadline, for the server's timer. */
  nextEndTime(fleetId: FleetId): Promise<Date | undefined>;
  /** The ship's readable meetings, open first, newest opening then id descending, bounded by the indexed page. */
  listOf(fleetId: FleetId, query: { shipId: ShipId } & PageQuery<string>): Promise<Page<ListedMeeting, string>>;
  /** Stores the meeting with its participants. */
  create(meeting: Meeting): Promise<void>;
  /**
   * Holds the lock on the opener's key until the unit of work ends, so two
   * opens with one key take turns and the second finds the first one's
   * meeting. Taken before anything else an open locks.
   */
  lockOpenerKey(key: OpenerKey): Promise<void>;
  /** The meeting the opener opened with this key, if any. */
  findByOpenerKey(key: OpenerKey): Promise<Meeting | undefined>;
  /** The meeting with its participants, read without a lock. */
  find(fleetId: FleetId, meetingId: MeetingId): Promise<Meeting | undefined>;
  /**
   * The meeting with its participants, held for no key update until the unit of work
   * ends: contributions take turns, and changes wait for them.
   */
  findForNoKeyUpdate(fleetId: FleetId, meetingId: MeetingId): Promise<Meeting | undefined>;
  /**
   * The meeting with its participants, held for update until the unit of work
   * ends: mic changes take turns, and wait for the contributions in flight.
   */
  findForUpdate(fleetId: FleetId, meetingId: MeetingId): Promise<Meeting | undefined>;
  /**
   * Stores the meeting as it is now: its owner, moderator and end, its
   * participants in order, each present, left or revoked, and its mic.
   */
  save(meeting: Meeting): Promise<void>;
  /** The open meetings the ship is present in, each held for update until the unit of work ends, as a retire changes them. */
  listPresentInForUpdate(fleetId: FleetId, shipId: ShipId): Promise<Meeting[]>;
  /** Keeps the newest contribution time in its send transaction. */
  contributed(fleetId: FleetId, contribution: { meetingId: MeetingId; at: Date }): Promise<void>;
  /** A page of the meeting's contributions, newest first by id, read without a lock: the messages sent to it, never its notices. */
  contributions(fleetId: FleetId, query: { meetingId: MeetingId } & PageQuery<MessageId>): Promise<Page<Message, MessageId>>;
}

/** One creator's idempotency key for a schedule, in its fleet. */
export interface CreatorKey {
  fleetId: FleetId;
  shipId: ShipId;
  idempotencyKey: string;
}

/** Outbound port: the ships' schedules, always within one fleet (decision 0062). */
export interface ScheduleRepository {
  create(schedule: Schedule): Promise<void>;
  /**
   * Holds the lock on the creator's key until the unit of work ends, so two
   * creations with one key take turns and the second finds the first one's
   * schedule.
   */
  lockCreatorKey(key: CreatorKey): Promise<void>;
  findByCreatorKey(key: CreatorKey): Promise<Schedule | undefined>;
  /** A ship's own schedule in any state, read without a lock. */
  findOwned(fleetId: FleetId, input: { shipId: ShipId; scheduleId: ScheduleId }): Promise<Schedule | undefined>;
  /** The schedule, held for update until the unit of work ends. */
  findForUpdate(fleetId: FleetId, scheduleId: ScheduleId): Promise<Schedule | undefined>;
  /**
   * One active schedule whose next attempt is due by the database's clock,
   * earliest attempt first, held for update until the unit of work ends; one
   * another unit of work holds is skipped, never waited for, so two servers
   * never claim the same schedule (ADR 0003). Those excluded are left out:
   * the ones this pass tried already.
   */
  claimDue(fleetId: FleetId, excluding: readonly ScheduleId[]): Promise<Schedule | undefined>;
  /** Stores the schedule's state, next send time and attempt, last outcome, end and cancel. */
  save(schedule: Schedule): Promise<void>;
  /** How many messages the schedule has sent: what a repeat's count counts. */
  sentCount(fleetId: FleetId, scheduleId: ScheduleId): Promise<number>;
  /**
   * Holds the lock on the ship's schedule count until the unit of work ends,
   * so creations at the schedules per ship limit take turns and never
   * overshoot it.
   */
  lockShipScheduleCount(fleetId: FleetId, shipId: ShipId): Promise<void>;
  /** How many schedules the ship holds active or paused: what the schedules per ship limit counts. */
  countOpenOfShip(fleetId: FleetId, shipId: ShipId): Promise<number>;
  /** The ship's active and paused schedules, oldest first, each held for update, as a retire cancels them. */
  listOpenOfShipForUpdate(fleetId: FleetId, shipId: ShipId): Promise<Schedule[]>;
  /** A page of the ship's schedules in the given states, newest first by id, read without a lock. */
  page(fleetId: FleetId, query: { shipId: ShipId; states: readonly ScheduleState[] } & PageQuery<ScheduleId>): Promise<Page<Schedule, ScheduleId>>;
}

/** Outbound port: when a fleet's next schedule attempt is due, read without a lock, for the servers' timers. */
export interface ScheduleAttempts {
  nextAttemptAt(fleetId: FleetId): Promise<Date | undefined>;
}

/** That a schedule's next attempt is due at a time: a hint for the servers' timers, never its content. */
export interface ScheduleNotice {
  fleetId: FleetId;
  scheduleId: ScheduleId;
  attemptAt: Date;
}

/**
 * Outbound port: tells every core server's timer of a new or advanced
 * schedule. Sent as part of the caller's unit of work: it reaches the
 * servers only once that commits, and never when it rolls back.
 */
export interface ScheduleNotifier {
  scheduleDue(notice: ScheduleNotice): Promise<void>;
}

/** Outbound port: messages, always within one fleet. Never changed once stored. */
/** A question a ship asked another ship that is still open: its message, the ship it asked and its uuid. */
export interface OpenQuestion {
  messageId: MessageId;
  askedShipId: ShipId;
  questionId: string;
}

export interface MessageRepository {
  create(message: Message): Promise<void>;
  /**
   * Holds the lock on the sender's idempotency key until the unit of work
   * ends, so two sends with one key never both find it unused: the second
   * waits, then finds the first one's message. Taken before anything else a
   * send locks.
   */
  lockIdempotencyKey(key: SenderKey): Promise<void>;
  /** The message the sender stored with this key, if any. */
  findByIdempotencyKey(key: SenderKey): Promise<Message | undefined>;
  find(fleetId: FleetId, messageId: MessageId): Promise<Message | undefined>;
  /** A bounded set of stored references, looked up by their fleet-scoped ids. */
  findMany(fleetId: FleetId, messageIds: readonly MessageId[]): Promise<Message[]>;
  /**
   * The questions the ship asked another ship that is not retired and that
   * are still open (decision 0038): a question or a replacement not answered
   * by the ship it asked with an answer naming it, nor withdrawn or replaced
   * by the ship itself. By message id, from after the cursor, at most limit:
   * what it withdraws when it retires (#1632).
   */
  listOpenQuestionsOf(fleetId: FleetId, query: { shipId: ShipId; after?: MessageId; limit: number }): Promise<OpenQuestion[]>;
  /**
   * Holds the fleet's daily message-count lock until the unit of work ends, so
   * two sends at the daily limit never both see room for one more.
   */
  lockDailyCount(fleetId: FleetId): Promise<void>;
  /** How many messages the fleet stored on the UTC day that starts at `day`, of any kind and from any sender. */
  countStoredOn(fleetId: FleetId, day: Date): Promise<number>;
}

/**
 * Outbound port: hashes a send's request text (SHA-256). The message keeps the
 * hash, so a repeat of its key is told from a reuse without storing the
 * request twice.
 */
export interface RequestHasher {
  hash(request: string): string;
}

/** Which deliveries a crew may claim, and at most how many. */
export interface ClaimableDeliveries {
  fleetId: FleetId;
  /** The crew's ship, and its type: deliveries pending for either are the crew's to claim. */
  shipId: ShipId;
  type: string;
  /** The crew's lease: deliveries in flight with it are returned again. */
  leaseId: LeaseId;
  limit: number;
  /** Deliveries this receive has already claimed, left out. */
  excluding: readonly DeliveryId[];
  /** Set to claim only deliveries of replies to this message, in flight or pending. */
  inReplyTo?: MessageId;
  /** Leave handed deliveries out while keeping received deliveries recoverable. */
  shouldSkipHanded?: boolean;
}

/** How many deliveries wait for a crew, and how many of them are forced and not handed over yet. */
export interface ReceivableCount {
  waiting: number;
  forced: number;
}

/** A delivery a crew may claim, with the message it carries. */
export interface ClaimableDelivery {
  delivery: Delivery;
  message: Message;
}

/** A delivery in its ship's record, with the message it carries (Bridge, CC12). */
export interface RecordedDelivery {
  delivery: Delivery;
  message: Message;
}

/** A delivery in an exchange, with the message it carries (docs/design/exchange-read). */
export interface ExchangedDelivery {
  delivery: Delivery;
  message: Message;
}

/**
 * Which part of an exchange to read: the deliveries of the messages the ship
 * and the other ship sent that reached each other, older or newer than the
 * delivery `from` names (or it too, when included), at most `limit`, the
 * ones nearest `from` (the newest without it).
 */
export interface ExchangeQuery {
  fleetId: FleetId;
  shipId: ShipId;
  otherShipId: ShipId;
  toward: 'older' | 'newer';
  from?: DeliveryId;
  isFromIncluded?: boolean;
  limit: number;
}

/** A row of a person ship's list of exchanges: the other ship as it is now, the newest message between them, and how many of the other ship's deliveries to it are not yet acknowledged. */
export interface ListedExchange {
  otherShip: { id: ShipId; name: string; type: string; kind: ShipKind };
  newestMessage: Message;
  unacknowledged: number;
  unseenPlainMessages: number;
}

/**
 * Outbound port: the rollup of the person ships' lists of exchanges
 * (docs/design/exchange-read, E4, E5), written with the deliveries it counts.
 * Read without a lock.
 */
export interface ExchangeList {
  /** A page of the ship's rows, newest message first, after the newest message the cursor names, retired other ships left out (E10). */
  page(query: { fleetId: FleetId; shipId: ShipId } & PageQuery<MessageId>): Promise<Page<ListedExchange, MessageId>>;
}

/**
 * Outbound port: how far pruning went in each exchange
 * (docs/design/exchange-history), one mark per pair of ships, written only by
 * the pruning batch. Read without a lock.
 */
export interface PrunedExchanges {
  /** The send time of the newest message of the two ships' exchange that pruning removed, whichever of them is named first; null when it removed none. */
  prunedUpTo(fleetId: FleetId, exchange: { shipId: ShipId; otherShipId: ShipId }): Promise<Date | null>;
}

/** Outbound port: deliveries, always within one fleet. */
export interface DeliveryRepository {
  /** Stores the delivery of the message, with its sender and whether it is in an exchange (E3). */
  create(delivery: Delivery, message: Pick<Message, 'senderShipId' | 'meetingId' | 'contentType'>): Promise<void>;
  /**
   * A part of the exchange of the ship and the other ship (E1, E3), each
   * delivery with its message, newest first by id. Only what the fleet still
   * keeps. Locks nothing.
   */
  findExchangePage(query: ExchangeQuery): Promise<ExchangedDelivery[]>;
  /**
   * The other ship's deliveries that reached the ship, up to and including
   * the one named, not yet acknowledged (pending, received or handed), each
   * with its message, oldest first. Each is locked until the unit of work
   * ends, in that order, waiting for one another unit of work holds, so none
   * is skipped and two such reads take turns.
   */
  findUnacknowledgedUpToForUpdate(query: { fleetId: FleetId; shipId: ShipId; otherShipId: ShipId; upTo: DeliveryId }): Promise<ExchangedDelivery[]>;
  /** Acknowledges outstanding contribution deliveries through a message id, holding rows in id order. Associates their exact set with the single event for Health replay. */
  acknowledgeMeetingContributionsUpTo(input: { fleetId: FleetId; meetingId: MeetingId; shipId: ShipId; leaseId: LeaseId; upTo: MessageId; eventId: EventId }): Promise<number>;
  /**
   * A page of the ship's record: the deliveries to it and those of its type
   * it claimed, in any state and whichever lease took them, each with its
   * message, newest first by id, after the delivery the cursor names. Only
   * what the fleet still keeps: what its retention let go is gone. Locks nothing.
   */
  findRecordPage(query: { fleetId: FleetId; shipId: ShipId } & PageQuery<DeliveryId>): Promise<Page<RecordedDelivery, DeliveryId>>;
  /**
   * Up to `limit` deliveries the crew may claim, each with its message: first
   * those in flight with the crew's lease, then those pending for its ship or
   * its type, oldest first within each. Each is locked until the unit of work
   * ends, and one that another unit of work holds is skipped, never waited
   * for: two receivers never get the same delivery (ADR 0003).
   */
  findClaimableForUpdate(query: ClaimableDeliveries): Promise<ClaimableDelivery[]>;
  /**
   * How many deliveries the crew's next receive would hand it: those in
   * flight with its lease, and those pending for its ship or its type; and of
   * those, the forced ones not handed over yet: pending, or received with its
   * lease (decision 0040). Locks nothing and claims nothing.
   */
  countReceivable(query: Omit<ClaimableDeliveries, 'limit' | 'excluding'>): Promise<ReceivableCount>;
  /** The delivery, locked until the unit of work ends. */
  findForUpdate(fleetId: FleetId, deliveryId: DeliveryId): Promise<Delivery | undefined>;
  /** The delivery, read without a lock. */
  find(fleetId: FleetId, deliveryId: DeliveryId): Promise<Delivery | undefined>;
  /**
   * The delivery of a message that reached the ship, read without a lock:
   * the one to it, or one of its type it claimed. A message to a label or a
   * meeting has one per ship (decisions 0061, 0065), so the ship picks it.
   */
  /** Whether any delivery of this message is within the reader's reach. */
  hasDeliveryInReadReach(fleetId: FleetId, query: { messageId: MessageId; shipIds: readonly ShipId[]; types: readonly string[] }): Promise<boolean>;
  findOfMessageReaching(fleetId: FleetId, reached: { messageId: MessageId; shipId: ShipId }): Promise<Delivery | undefined>;
  /**
   * The ping to the ship whose delivery is still open, pending or in flight:
   * at most one, since pings never stack. Locks nothing: a ping holds the ship.
   */
  findOpenPing(fleetId: FleetId, shipId: ShipId): Promise<Message | undefined>;
  /** Stores the delivery's state, its claim and its attempts. */
  update(delivery: Delivery): Promise<void>;
  /**
   * Records that the delivery's recipient read it at `at`, keeping an earlier
   * read: read is how the operator sees a message, not a delivery state.
   */
  markRead(read: { fleetId: FleetId; deliveryId: DeliveryId; at: Date }): Promise<void>;
  /** Forgets that the delivery was read: unread again. */
  markUnread(read: { fleetId: FleetId; deliveryId: DeliveryId }): Promise<void>;
}

/** Where a wake stream listens: its ship, and the queue of its type, in its fleet. */
export interface ReceiverAddress {
  fleetId: FleetId;
  shipId: ShipId;
  type: string;
}

/**
 * How a wake stream's wait ended: a notice of a delivery pending for its ship
 * or its type, the listener listening again, its time passed (a keep-alive is
 * due), or the stream ended, because its crew closed it or the server stops.
 */
export type WakeStreamOutcome = 'notice' | 'reconnect' | 'timedOut' | 'ended';

/**
 * Outbound port: the wake streams a crew keeps open to be told to look
 * (long-poll design, W1). A wake is a hint, never a delivery: the crew's look
 * finds out in the database what waits for it.
 */
export interface WakeStreams {
  /** Starts watching the ship and its type for one stream; none while the server stops. */
  open(address: ReceiverAddress): WakeStreamWatch | undefined;
}

export interface WakeStreamWatch {
  /**
   * Settles on the next wake, once `waitMs` has passed, or when `signal`
   * aborts or the server stops. Each notice wakes once: one that comes while
   * the stream is not waiting is kept for its next wait.
   */
  next(waitMs: number, signal: AbortSignal): Promise<WakeStreamOutcome>;
  /** Stops watching. */
  stop(): void;
}

/** Outbound port: the fleet's open pushed leases, for the 10 and 60 minute clocks. Read without a lock. */
export interface PushedCrews {
  /**
   * Every open pushed lease of the fleet, with its turn and the deliveries
   * waiting for it: pending for its ship or its type, or received or handed
   * with the lease, each with when it entered its state.
   */
  waiting(fleetId: FleetId): Promise<PushedCrew[]>;
}

/** Outbound port: the deliveries argo was told are overdue, once per lease and delivery. */
export interface OverdueDeliveryRepository {
  /**
   * Stores that argo is told the delivery is overdue on the lease, at `at`,
   * only while the delivery is still in the state it was judged in and argo
   * was not told of it on that lease before. Whether it stored it: two passes
   * at once store it once.
   */
  tell(overdue: Overdue, at: Date): Promise<boolean>;
}

/** A sealed fleet's company key and the wraps of some of its data keys: what unwraps them. */
export interface WrappedDataKeys {
  companyKey: CompanyKeyReference;
  recoveryKey: RecoveryKey | null;
  dataKeys: StoredDataKey[];
}

/** Where the sealing pass goes on from in a fleet's messages: the last one it read, by when it was made and its id. */
export interface SealingCursor {
  createdAt: Date;
  id: MessageId;
}

/** What one batch of the sealing pass reads, each row held until its unit of work ends: plain messages after its cursor, oldest first, and plain schedules. */
export interface PlainPayloads {
  queuedWords?: { id: MessageId; payload: string }[];
  messages: Message[];
  schedules: Schedule[];
}

/** A row's payload sealed for that row, and its request hash that leaves the payload out (B10). */
export interface SealedRowPayload<Id extends MessageId | ScheduleId> {
  id: Id;
  payload: SealedMessagePayload;
  requestHash: string;
}

/** What one batch of the sealing pass stores in place of what it read. */
export interface SealedPayloads {
  queuedWords?: { id: MessageId; payload: SealedMessagePayload }[];
  messages: SealedRowPayload<MessageId>[];
  schedules: SealedRowPayload<ScheduleId>[];
}

/** Outbound port: the fleets' sealing and their data keys (decision 0068), always within one fleet. */
export interface FleetSealingRepository {
  /** The fleet's sealing, none while it is not sealed, read without a lock. */
  find(fleetId: FleetId): Promise<FleetSealing | undefined>;
  /** The fleet's sealing, none while it is not sealed, held for update until the unit of work ends. */
  findForUpdate(fleetId: FleetId): Promise<FleetSealing | undefined>;
  /** Whether the fleet stores a payload plain: a message's or a schedule's. */
  storesPlainPayload(fleetId: FleetId): Promise<boolean>;
  /** How many payloads a fleet not yet sealing has to seal: the messages it stored, pruned ones too, and its plain schedules. */
  payloadsToSeal(fleetId: FleetId): Promise<number>;
  /** Marks the fleet sealing or sealed under its company key, with its first data key, current. */
  turnOn(sealing: FleetSealing, firstKey: StoredDataKey): Promise<void>;
  /** The fleet's data keys, oldest first, each with when it was made and whether it is current: never a wrap. */
  dataKeyAges(fleetId: FleetId): Promise<DataKeyAge[]>;
  /** The id of the fleet's current data key: the one that seals; none while it is not sealed. */
  currentDataKeyId(fleetId: FleetId): Promise<DataKeyId | undefined>;
  /**
   * Sets the company key's availability when it changes from available to
   * unavailable or back, and answers whether it changed: of two calls racing
   * the same change, one changes it. A sealed fleet only.
   */
  changeKeyAvailability(fleetId: FleetId, availability: KeyAvailability): Promise<boolean>;
  /** The company key and the named data keys of a sealed fleet, wrapped, read without a lock; none while it is not sealed. */
  wrappedDataKeys(fleetId: FleetId, dataKeyIds: readonly DataKeyId[]): Promise<WrappedDataKeys | undefined>;
  /** The fleets whose sealing reads sealing, across the installation: the ones the sealing pass has work in (B5). */
  sealingFleetIds(): Promise<FleetId[]>;
  /** Takes the fleet's sealing lock if no other unit of work holds it, until this one ends: answers whether it did. */
  tryLockSealing(fleetId: FleetId): Promise<boolean>;
  /**
   * Up to `limit` plain messages after the cursor, oldest first, and up to
   * `limit` plain schedules, each held until the unit of work ends; a row
   * another unit of work holds is skipped, not waited for.
   */
  plainPayloads(fleetId: FleetId, input: { after: SealingCursor | null; limit: number }): Promise<PlainPayloads>;
  /** Stores each payload sealed in place of its plain one, with its request hash that leaves the payload out. */
  sealPayloads(fleetId: FleetId, sealed: SealedPayloads): Promise<void>;
  /** Adds the payloads a batch of the sealing pass sealed to a sealing fleet's progress. */
  countSealed(fleetId: FleetId, count: number): Promise<void>;
  /** Marks a sealing fleet sealed since the given time: it stores no payload plain. */
  markSealed(fleetId: FleetId, at: Date): Promise<void>;
  /** The sealed fleets whose current data key was made at or before the cutoff, across the installation: the ones a new data key is due in (B13a). */
  fleetsDueANewDataKey(cutoff: Date): Promise<FleetId[]>;
  /** Makes the given data key the fleet's current one; the one current before stays, to unseal what it sealed. */
  addCurrentDataKey(dataKey: StoredDataKey): Promise<void>;
  /** Takes the fleet's sealing lock, waiting for the unit of work that holds it, until this one ends. */
  lockSealing(fleetId: FleetId): Promise<void>;
  /** Names the fleet's new company key and stores each data key's wrap by it. */
  changeCompanyKey(fleetId: FleetId, change: { companyKey: CompanyKeyReference; dataKeys: readonly { id: DataKeyId; wrappedByCompanyKey: WrappedDataKey }[] }): Promise<void>;
  /** Names the fleet's new recovery key and stores each data key's wrap to it. */
  changeRecoveryKey(fleetId: FleetId, change: { recoveryKey: RecoveryKey; dataKeys: readonly { id: DataKeyId; wrappedByRecoveryKey: WrappedDataKey }[] }): Promise<void>;
}

/** An exchange's key in its fleet: the person ship and the ship it exchanged with. */
export interface ExchangeKey {
  shipId: ShipId;
  otherShipId: ShipId;
}

/**
 * Where a fleet's metadata fill stands (docs/architecture.md, Backfills): the
 * last message it visited by id, the last exchange it visited by key, and
 * whether both walks reached the end.
 */
export interface MetadataFillCursor {
  afterMessageId: MessageId | null;
  afterExchange: ExchangeKey | null;
  isComplete: boolean;
}

/**
 * Outbound port: the fill after start of what the question id and unseen
 * plain message migrations left empty, always within one fleet. A message
 * stored since then holds its question ids and an exchange made since then
 * its count, so each walk ends.
 */
export interface MessageMetadataFill {
  /** The fleet's cursor, held for update until the unit of work ends; a fleet never visited starts at the beginning. */
  lockCursor(fleetId: FleetId): Promise<MetadataFillCursor>;
  /** Fills the question ids of the next messages by id after `after`, at most limit; the ids it visited, in order. */
  fillQuestionIds(fleetId: FleetId, query: { after: MessageId | null; limit: number }): Promise<MessageId[]>;
  /** Counts the unseen plain messages of each of the next exchanges by key after `after` that holds none, at most limit; the keys it visited, in order. */
  fillUnseenPlainMessages(fleetId: FleetId, query: { after: ExchangeKey | null; limit: number }): Promise<ExchangeKey[]>;
  saveCursor(fleetId: FleetId, cursor: MetadataFillCursor): Promise<void>;
}

/** Outbound port: the indexes the fill and the reads of what it has not filled yet use, built while core serves, without holding writes. */
export interface MetadataFillIndexes {
  /** Builds each one that is not there or not valid; false means a build stopped or another core holds it. */
  build(): Promise<boolean>;
}

/** A ship's put, by the key the ship gave it. */
export interface PutKey {
  fleetId: FleetId;
  shipId: ShipId;
  idempotencyKey: string;
}

/** Outbound port: stores and finds media files (decision 0076), always within one fleet. */
export interface MediaFileRepository {
  /** Stores a new put in progress. */
  create(file: MediaFile): Promise<void>;
  /** The stored media file the ship put with this key, when there is one. */
  findStoredByIdempotencyKey(key: PutKey): Promise<MediaFile | undefined>;
  /** Stores the media file's new state. */
  save(file: MediaFile): Promise<void>;
  /** Removes a put in progress, once the media store holds nothing of it. */
  removeInProgress(fleetId: FleetId, mediaId: MediaId): Promise<void>;
  /** The media file, held until the unit of work ends; none once its row is gone. */
  findForUpdate(fleetId: FleetId, mediaId: MediaId): Promise<MediaFile | undefined>;
  /** The fleets, across the installation, holding a put in progress started before `startedBefore`, a stored media file no message named stored before `storedBefore`, or a media file marked removed: the ones the pass has work in (R11, R12). */
  fleetsWithMediaToRemove(cutoffs: { startedBefore: Date; storedBefore: Date }): Promise<FleetId[]>;
  /** Up to `limit` of the fleet's puts in progress started before the time, each held until the unit of work ends; one another unit of work holds is skipped, not waited for. */
  takePutsInProgress(fleetId: FleetId, take: { startedBefore: Date; limit: number }): Promise<MediaFile[]>;
  /** Up to `limit` of the fleet's media files marked removed, whose objects may still be in the store. */
  findRemoved(fleetId: FleetId, limit: number): Promise<MediaFile[]>;
  /** Deletes the rows of media files marked removed, once the store holds none of their objects. */
  deleteRemoved(fleetId: FleetId, mediaIds: readonly MediaId[]): Promise<void>;
  /** Up to `limit` of the fleet's stored media files no message named, stored before the time, oldest first, each held until the unit of work ends; a file another unit of work holds is skipped (R11). */
  takeUnnamed(fleetId: FleetId, take: { storedBefore: Date; limit: number }): Promise<MediaFile[]>;
  /** Up to `limit` of a deleted fleet's media files, in whatever state, with their names gone (R13). */
  findOfFleet(fleetId: FleetId, limit: number): Promise<MediaFile[]>;
  /** Deletes a deleted fleet's media files and any name of them, once the store holds none of their objects (R13). */
  deleteOfFleet(fleetId: FleetId, mediaIds: readonly MediaId[]): Promise<void>;
  /** Up to `limit` of the fleet's stored media files kept plain, or sealed with their plain object still to delete, oldest first: what the sealing pass works on (R17). */
  toSeal(fleetId: FleetId, limit: number): Promise<MediaFile[]>;
  /** Whether the fleet may hold a plain object: a media file in any state not sealed, a put in progress plain included, or one sealed whose plain object is still to delete. A sealing fleet reads sealed only once none is left (R17). */
  storesPlainMedia(fleetId: FleetId): Promise<boolean>;
  /** Of the fleet's objects, the ones a media file's row names by its id and its object's number (the media design, 5.6). */
  withRows(fleetId: FleetId, objects: readonly MediaObject[]): Promise<MediaObject[]>;
  /**
   * Of the media ids, the ones of the fleet's stored media files the ship may
   * name: one it put, or one a message it sent or a delivery reached it with
   * names (R6, M5). Each is held, shared, until the unit of work ends, so
   * nothing removes it before the names commit.
   */
  holdNameable(fleetId: FleetId, naming: { shipId: ShipId; mediaIds: readonly MediaId[] }): Promise<MediaId[]>;
  /** By message id, only named media metadata, in each message's order; one batch for a page (R7). */
  namesOf(fleetId: FleetId, messageIds: readonly MessageId[]): Promise<Map<MessageId, MediaMetadata[]>>;
  /** The stored media file named by this exact message, without locking it. */
  findNamedStored(fleetId: FleetId, query: { messageId: MessageId; mediaId: MediaId }): Promise<MediaFile | undefined>;
  /** The ids of the media files a message names, in their order. */
  namedBy(fleetId: FleetId, messageId: MessageId): Promise<MediaId[]>;
  /** Stores the message's names of the media files, in their order, and marks each named from now when no message named it before. */
  name(message: { fleetId: FleetId; messageId: MessageId }, named: { mediaIds: readonly MediaId[]; at: Date }): Promise<void>;
}

/** A fleet's media usage: its stored media files and their plain bytes (decision 0076, R16). */
export interface MediaUsage {
  files: number;
  bytes: number;
}

/**
 * Outbound port: each fleet's media usage, a rollup written in the units of
 * work that store and remove a media file, never counted from history.
 */
export interface MediaUsageRepository {
  /** The fleet's usage as it stands, held by nothing. A fleet that stored no media file reads zero. */
  find(fleetId: FleetId): Promise<MediaUsage>;
  /**
   * The fleet's usage, held until the unit of work ends, so the fleet's puts
   * commit one at a time. A fleet that stored no media file reads zero.
   */
  findForUpdate(fleetId: FleetId): Promise<MediaUsage>;
  save(fleetId: FleetId, usage: MediaUsage): Promise<void>;
}
