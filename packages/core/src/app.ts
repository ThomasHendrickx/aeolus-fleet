import type { PluginTarget } from './adapters/http/plugin-targets.js';
import type { FastifyInstance, FastifyServerOptions } from 'fastify';

import type { RateLimit } from './adapters/http/rate-limiter.js';
import { buildHttpServer } from './adapters/http/server.js';
import { createAccountTokenSignatures } from './adapters/crypto/account-token-signatures.js';
import { checkDatabase, createPrismaClient, latestMigration } from './adapters/prisma/client.js';
import { listenForPendingDeliveries } from './adapters/prisma/delivery-notices.js';
import { failureForLog } from './adapters/prisma/failure-log.js';
import { createFleetEventWakeups } from './adapters/prisma/fleet-event-wakeups.js';
import { createPrismaMetadataFillIndexes } from './adapters/prisma/message-metadata-fill.js';
import { createPrismaFleetRepository } from './adapters/prisma/registry.js';
import { createPrismaUnitOfWork } from './adapters/prisma/unit-of-work.js';
import { createFillMessageMetadata } from './domain/messaging/fill-message-metadata.js';
import { ensureIndexAfterStart } from './adapters/prisma/index-after-start.js';
import { createReceiverWakeups } from './adapters/prisma/receiver-wakeups.js';
import { ensureHealthBootstrapIndex } from './adapters/prisma/health-bootstrap-index.js';
import type { Clock } from './domain/shared/clock.js';
import { startMaintenancePass } from './maintenance-pass.js';
import { repeatPass, type RepeatingPass } from './repeating-pass.js';
import { startScheduleTimer } from './schedule-timer.js';
import { createUseCases, systemClock } from './wiring.js';
import type { KeyVault } from './domain/messaging/key-vault.js';
import type { MediaStore } from './domain/messaging/media-store.js';

export interface AppOptions {
  databaseUrl: string;
  pluginTargets?: readonly PluginTarget[];
  /** Where ships reach the fleet: every starting prompt carries the fleet MCP URL under it. */
  publicUrl: string;
  clock?: Clock;
  logger?: FastifyServerOptions['logger'];
  shouldTrustProxy?: boolean;
  signInRateLimit?: RateLimit;
  registerRateLimit?: RateLimit;
  /** The domain the session cookie is set for. Unset: the server's host only. */
  cookieDomain?: string;
  /**
   * The console's origin: state-changing console calls come only from it.
   * Unset: the public URL's origin, for web and server behind one host.
   */
  consoleOrigin?: string;
  /** The installation token that opens the installation procedures; unset, they are off. */
  installationToken?: string;
  /** How often the 10 and 60 minute clocks and the schedules' fallback pass run; every 30 seconds unless a test says otherwise. */
  overduePassMs?: number;
  /** How long after listening, and after each batch, the metadata fill takes its next batch; 100 ms unless a test says otherwise. */
  metadataFillPassMs?: number;
  /** Whether the maintenance pass runs at all: false, only what a test calls runs passes (#1836). Unset, it runs. */
  hasMaintenancePass?: boolean;
  /** the account app's URL, the issuer whose account tokens core trusts (decision 0058); unset, it trusts none. */
  accountTokenIssuer?: string;
  /** The installation's KMS for sealed fleets (decision 0068); unset, no fleet can be sealed. */
  keyVault?: KeyVault;
  /** The server's media store (decision 0076); unset, the server takes no media. */
  mediaStore?: MediaStore;
  /** How many media transfers the server carries at once (decision 0076, R15); 8 unless set. */
  mediaTransfersAtOnce?: number;
}

/** How often core runs the 10 and 60 minute clocks: argo hears of an overdue delivery within this of its clock running out. */
const OVERDUE_PASS_MS = 30_000;
/** How often core takes the metadata fill's next batches, until every fleet's fill is complete (docs/architecture.md, Backfills). */
const METADATA_FILL_PASS_MS = 100;
const BOOTSTRAP_INDEX_RETRY_MS = 1_000;
const PLAIN_PAYLOAD_INDEX_RETRY_MS = 1_000;

/** How long core waits for the account app's key set before it goes on with the keys it holds. */
const KEY_SET_FETCH_TIMEOUT_MS = 5_000;

/** Checks account tokens with the keys the account app publishes at its `/.well-known/jwks.json`; none without an issuer. */
function accountTokenSignaturesOf(issuer: string | undefined, clock: Clock) {
  if (issuer === undefined) {
    return undefined;
  }
  const keySetUrl = `${issuer.replace(/\/$/, '')}/.well-known/jwks.json`;
  return createAccountTokenSignatures({
    issuer,
    now: () => clock.now(),
    fetchKeySet: async () => {
      const response = await fetch(keySetUrl, { signal: AbortSignal.timeout(KEY_SET_FETCH_TIMEOUT_MS) });
      if (!response.ok) {
        throw new Error(`accountApp answered ${String(response.status)} for its key set`);
      }
      return response.json();
    },
  });
}

/**
 * Wires adapters to use cases and returns the HTTP server, not yet listening.
 * The delivery listener starts at once and wakes the wake streams and live
 * subscriptions, and tells the schedule timer of new and advanced schedules;
 * the timer sends each schedule at its time (decision 0062). The 10 and 60
 * minute clocks, the stuck snapshot's close and the schedules' fallback
 * pass every 30 seconds.
 * Closing the server also stops both and disconnects the database.
 */
export function createApp(options: AppOptions): FastifyInstance {
  const prisma = createPrismaClient(options.databaseUrl);
  const clock = options.clock ?? systemClock;
  const wakeStreams = createReceiverWakeups();
  const fleetEvents = createFleetEventWakeups();

  const useCases = createUseCases({
    prisma,
    pluginTargets: options.pluginTargets,
    pluginLog: (facts) => { server.log.info(facts, 'plugin dispatch'); },
    logLostMedia: (facts) => { server.log.warn(facts, 'named media file is missing from the store: MEDIA_LOST'); },
    clock,
    wakeStreams,
    accountTokenSignatures: accountTokenSignaturesOf(options.accountTokenIssuer, clock),
    ...(options.keyVault === undefined ? {} : { keyVault: options.keyVault }),
    ...(options.mediaStore === undefined ? {} : { mediaStore: options.mediaStore }),
    ...(options.mediaTransfersAtOnce === undefined ? {} : { mediaTransfersAtOnce: options.mediaTransfersAtOnce }),
    hasInstallation: options.installationToken !== undefined,
  });
  const server = buildHttpServer({
    useCases,
    fleetUrl: options.publicUrl,
    installationToken: options.installationToken,
    fleetEvents,
    checkDatabase: () => checkDatabase(prisma),
    latestMigration: () => latestMigration(prisma),
    clock,
    logger: options.logger,
    shouldTrustProxy: options.shouldTrustProxy,
    signInRateLimit: options.signInRateLimit,
    registerRateLimit: options.registerRateLimit,
    cookieDomain: options.cookieDomain,
    consoleOrigin: options.consoleOrigin ?? new URL(options.publicUrl).origin,
  });

  const scheduleSendFailed = (fleetId: string, error: unknown) => {
    server.log.warn({ ...failureForLog(error), fleetId }, 'a schedule failed to send: sending it again on the next pass');
  };
  const scheduleTimer = startScheduleTimer({
    send: () => useCases.sendDueSchedules(scheduleSendFailed),
    now: () => Date.now(),
    onError: (error) => {
      server.log.warn(failureForLog(error), 'the schedule timer failed to send: the next pass sends what is due');
    },
  });

  const meetingTimer = startScheduleTimer({
    send: () => useCases.endDueMeetings((fleetId, error) => {
      server.log.warn({ ...failureForLog(error), fleetId }, 'a meeting deadline failed: ending it again next pass');
    }),
    now: () => clock.now().getTime(),
    onError: (error) => {
      server.log.warn(failureForLog(error), 'the meeting timer failed: the next pass ends what is due');
    },
  });
  const listener = listenForPendingDeliveries({
    databaseUrl: options.databaseUrl,
    onNotice: (notice) => {
      wakeStreams.deliveryPending(notice);
    },
    onFleetEvent: (notice) => {
      fleetEvents.eventCommitted(notice);
    },
    onScheduleDue: (notice) => {
      scheduleTimer.told(notice.attemptAt);
    },
    onMeetingDeadline: (at) => { meetingTimer.told(at); },
    onListening: () => {
      // Maintenance recovers missed deadlines; listening itself takes no query connection.
      wakeStreams.wakeAll();
      fleetEvents.wakeAll();
    },
    onError: (error) => {
      server.log.warn(failureForLog(error), 'delivery listener lost its connection: listening again shortly');
    },
  });

  const overduePasses = options.hasMaintenancePass === false ? undefined : startMaintenancePass({
    useCases,
    log: server.log,
    scheduleTimer,
    meetingTimer,
    scheduleSendFailed,
    everyMs: options.overduePassMs ?? OVERDUE_PASS_MS,
  });

  // Closing aborts index builds, so a stop never waits for them; the next start builds them again.
  const indexBuild = new AbortController();
  const fillMessageMetadata = createFillMessageMetadata({ fleets: createPrismaFleetRepository(prisma), indexes: createPrismaMetadataFillIndexes(options.databaseUrl, indexBuild.signal), uow: createPrismaUnitOfWork(prisma) });

  // After listening, so no fill holds start: one batch of each fleet per
  // pass, until every fleet's fill is complete.
  let metadataFill: RepeatingPass | undefined;
  server.addHook('onListen', (done) => {
    metadataFill = repeatPass({
      pass: async () => {
        const { isComplete } = await fillMessageMetadata((fleetId, error) => {
          server.log.warn({ ...failureForLog(error), fleetId }, 'the metadata fill failed for a fleet: taking its batch again next pass');
        });
        if (isComplete) {
          void metadataFill?.stop();
        }
      },
      everyMs: options.metadataFillPassMs ?? METADATA_FILL_PASS_MS,
      onError: (error) => {
        server.log.warn(failureForLog(error), 'the metadata fill failed: passing again shortly');
      },
    });
    done();
  });

  let plainPayloadIndex: RepeatingPass | undefined;
  server.addHook('onListen', (done) => {
    plainPayloadIndex = repeatPass({
      pass: async () => {
        if (await ensureIndexAfterStart({
          name: 'messages_plain_payload_idx',
          create: `
            CREATE INDEX CONCURRENTLY IF NOT EXISTS messages_plain_payload_idx
            ON messages (fleet_id, created_at, id) WHERE payload IS NOT NULL`,
        }, { databaseUrl: options.databaseUrl, signal: indexBuild.signal })) {
          void plainPayloadIndex?.stop();
        }
      },
      everyMs: PLAIN_PAYLOAD_INDEX_RETRY_MS,
      onError: (error) => { server.log.warn(failureForLog(error), 'plain payload index build failed: retrying while serving'); },
    });
    done();
  });

  let bootstrapIndex: RepeatingPass | undefined;
  server.addHook('onListen', (done) => {
    bootstrapIndex = repeatPass({
      pass: async () => {
        if (await ensureHealthBootstrapIndex(options.databaseUrl, indexBuild.signal)) {
          void bootstrapIndex?.stop();
        }
      },
      everyMs: BOOTSTRAP_INDEX_RETRY_MS,
      onError: (error) => { server.log.warn(failureForLog(error), 'snapshot bootstrap index build failed: retrying while serving'); },
    });
    done();
  });

  // Before the server stops taking requests and waits for the ones it holds:
  // every wake stream and live subscription ends.
  // Connections idle at that moment close at once (Fastify's default); one
  // whose request ends later is told to close with its answer, or it would
  // stay open, idle, until its keep-alive timeout.
  let isStopping = false;
  server.addHook('preClose', (done) => {
    isStopping = true;
    wakeStreams.endAll();
    fleetEvents.endAll();
    done();
  });
  server.addHook('onSend', async (_request, reply) => {
    if (isStopping) {
      void reply.header('connection', 'close');
    }
  });

  server.addHook('onClose', async () => {
    indexBuild.abort();
    await metadataFill?.stop();
    await bootstrapIndex?.stop();
    await plainPayloadIndex?.stop();
    await overduePasses?.stop();
    await scheduleTimer.stop();
    await meetingTimer.stop();
    await listener.close();
    await prisma.$disconnect();
  });

  return server;
}
