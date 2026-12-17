import type { OutsideCallDelegations } from '../../domain/messaging/change-outside-call-delegation.js';
import { createPrismaOutsideCallDelegations } from './outside-call-delegations.js';
import type { WithdrawOutsideConfirmationTx } from '../../domain/messaging/withdraw-outside-confirmation.js';
import type { SendOutsideConfirmationTx } from '../../domain/messaging/send-outside-confirmation.js';
import { createPrismaConfirmationSendKeys } from './confirmation-send-keys.js';
import type { OutsideCallRepository, ReadOutsideCall } from '../../domain/messaging/register-outside-call.js';
import { createPrismaOutsideCallRepository } from './outside-calls.js';
import type { JourneyActivityExpiry } from '../../domain/shared/expire-journey-activity.js';
import { createPrismaJourneyActivityExpiry } from './fleet-journeys.js';
import type { Clock } from '../../domain/shared/clock.js';
import type { CommissionApprovalRepository } from '../../domain/registry/commission-approval.js';
import { createPrismaCommissionApprovalRepository } from './commission-approvals.js';
import type {
  CallerLookup,
  ConsoleSessionRepository,
  CredentialRepository,
  OperatorAccountRepository,
  SignInTicketRepository,
} from '../../domain/identity/ports.js';
import type { DeliveryRepository, ExchangeList, FleetSealingRepository, MediaFileRepository, MediaUsageRepository, MeetingRepository, MessageMetadataFill, OverdueDeliveryRepository, PrunedExchanges, ScheduleNotifier, ScheduleRepository } from '../../domain/messaging/ports.js';
import type {
  ClearRequestRepository,
  CrewRequestRepository,
  FleetRemoval,
  FleetRepository,
  InFlightDeliveries,
  InstallationRequestRepository,
  InstallationSettingsRepository,
  LabelRepository,
  LeaseRepository,
  DeclaredNetworkRulesRepository,
  NetworkRulesDraftRepository,
  VerifiedFactsRepository,
  AlertRepository,
  ExpectationsRepository,
  ReleaseReportRepository,
  ScopeNamespaceRepository,
  DefinedScopeRepository,
  NetworkSettingsRepository,
  ReachRefusalRepository,
  ShipRepository,
  FeatureFlagRepository,
} from '../../domain/registry/ports.js';
import type { Notifier } from '../../domain/shared/notifier.js';
import type { Result } from '../../domain/shared/result.js';
import type { UnitOfWork } from '../../domain/shared/unit-of-work.js';
import type { HealthSnapshotWriter } from '../../domain/shared/health-snapshot.js';
import type { HistoryPruner } from '../../domain/shared/history-pruning.js';
import { BULK_TRANSACTION_TIME_MS, type Db, type PrismaClient } from './client.js';
import { createPrismaNotifier } from './delivery-notices.js';
import { createPrismaEventLog, type BufferedEventLog } from './event-log.js';
import { createPrismaExchangeList, createPrismaExchangeRollups, type ExchangeRollups } from './exchange-rollups.js';
import { createPrismaPrunedExchanges } from './pruned-exchanges.js';
import { createPrismaHealthSnapshots } from './health-snapshots.js';
import { createPrismaFleetRemoval } from './fleet-removal.js';
import { createPrismaHistoryPruner } from './history-pruner.js';
import { createPrismaMessageMetadataFill } from './message-metadata-fill.js';
import {
  createPrismaCallerLookup,
  createPrismaConsoleSessionRepository,
  createPrismaCredentialRepository,
  createPrismaOperatorAccountRepository,
  createPrismaSignInTicketRepository,
} from './identity.js';
import { createPrismaInstallationRequestRepository, createPrismaInstallationSettings } from './installation.js';
import { createPrismaMediaFileRepository, createPrismaMediaUsageRepository } from './media.js';
import { createPrismaMeetingRepository } from './meetings.js';
import { createPrismaFleetSealingRepository } from './sealings.js';
import { createPrismaFeatureFlagRepository } from './feature-flags.js';
import { createPrismaDeliveryRepository, createPrismaMessageRepository, type BufferedMessageRepository } from './messaging.js';
import { createPrismaOverdueDeliveryRepository } from './overdue.js';
import { createPrismaScheduleNotifier, createPrismaScheduleRepository } from './schedules.js';
import { createPrismaDeclaredNetworkRulesRepository, createPrismaNetworkRulesDraftRepository, createPrismaNetworkSettingsRepository, createPrismaReachRefusalRepository } from './network.js';
import { createPrismaVerifiedFactsRepository } from './verified-facts.js';
import { createPrismaAlertRepository } from './alerts.js';
import { createPrismaExpectationsRepository } from './expectations.js';
import { createPrismaReleaseReportRepository } from './release-reports.js';
import { createPrismaScopeNamespaceRepository } from './scope-namespaces.js';
import { createPrismaDefinedScopeRepository } from './defined-scopes.js';
import {
  createPrismaClearRequestRepository,
  createPrismaCrewRequestRepository,
  createPrismaFleetRepository,
  createPrismaInFlightDeliveries,
  createPrismaLabelRepository,
  createPrismaLeaseRepository,
  createPrismaShipRepository,
} from './registry.js';

/** Every port a use case can ask for in its unit of work, bound to one transaction. */
export interface PrismaTx {
  journeyActivity: JourneyActivityExpiry;
  fleets: FleetRepository;
  ships: ShipRepository;
  leases: LeaseRepository;
  crewRequests: CrewRequestRepository;
  clearRequests: ClearRequestRepository;
  labels: LabelRepository;
  networkSettings: NetworkSettingsRepository;
  declaredNetworkRules: DeclaredNetworkRulesRepository;
  networkRulesDrafts: NetworkRulesDraftRepository;
  scopeNamespaces: ScopeNamespaceRepository;
  definedScopes: DefinedScopeRepository;
  commissionApprovals: CommissionApprovalRepository;
  verifiedFacts: VerifiedFactsRepository;
  alerts: AlertRepository;
  expectations: ExpectationsRepository;
  releaseReports: ReleaseReportRepository;
  reachRefusals: ReachRefusalRepository;
  inFlightDeliveries: InFlightDeliveries;
  credentials: CredentialRepository;
  operatorAccounts: OperatorAccountRepository;
  consoleSessions: ConsoleSessionRepository;
  signInTickets: SignInTicketRepository;
  messages: BufferedMessageRepository;
  deliveries: DeliveryRepository;
  meetings: MeetingRepository;
  outsideCalls: OutsideCallRepository & ReadOutsideCall;
  outsideCallDelegations: OutsideCallDelegations;
  confirmationSendKeys: SendOutsideConfirmationTx['confirmationSendKeys'] & WithdrawOutsideConfirmationTx['confirmationSendKeys'];
  mediaFiles: MediaFileRepository;
  mediaUsage: MediaUsageRepository;
  sealings: FleetSealingRepository;
  featureFlags: FeatureFlagRepository;
  schedules: ScheduleRepository;
  overdueDeliveries: OverdueDeliveryRepository;
  events: BufferedEventLog;
  /** The rollup of the list of exchanges, written at commit. */
  exchangeRollups: ExchangeRollups;
  exchanges: ExchangeList;
  prunedExchanges: PrunedExchanges;
  notifier: Notifier;
  scheduleNotifier: ScheduleNotifier;
  installationRequests: InstallationRequestRepository;
  installationSettings: InstallationSettingsRepository;
  healthSnapshots: HealthSnapshotWriter;
  historyPruner: HistoryPruner;
  messageMetadataFill: MessageMetadataFill;
  fleetRemoval: FleetRemoval;
}

export function createPrismaTx(db: Db, clock?: Clock): PrismaTx {
  const exchangeRollups = createPrismaExchangeRollups(db);
  const messages = createPrismaMessageRepository(db);
  const deliveries = createPrismaDeliveryRepository(db, exchangeRollups);
  return {
    journeyActivity: createPrismaJourneyActivityExpiry(db),
    exchangeRollups,
    exchanges: createPrismaExchangeList(db),
    prunedExchanges: createPrismaPrunedExchanges(db),
    fleets: createPrismaFleetRepository(db),
    ships: createPrismaShipRepository(db),
    leases: createPrismaLeaseRepository(db),
    crewRequests: createPrismaCrewRequestRepository(db),
    clearRequests: createPrismaClearRequestRepository(db),
    labels: createPrismaLabelRepository(db),
    networkSettings: createPrismaNetworkSettingsRepository(db),
    declaredNetworkRules: createPrismaDeclaredNetworkRulesRepository(db),
    networkRulesDrafts: createPrismaNetworkRulesDraftRepository(db),
    scopeNamespaces: createPrismaScopeNamespaceRepository(db),
    definedScopes: createPrismaDefinedScopeRepository(db),
    commissionApprovals: createPrismaCommissionApprovalRepository(db),
    verifiedFacts: createPrismaVerifiedFactsRepository(db),
    alerts: createPrismaAlertRepository(db),
    expectations: createPrismaExpectationsRepository(db),
    releaseReports: createPrismaReleaseReportRepository(db),
    reachRefusals: createPrismaReachRefusalRepository(db),
    inFlightDeliveries: createPrismaInFlightDeliveries(db, exchangeRollups),
    credentials: createPrismaCredentialRepository(db),
    operatorAccounts: createPrismaOperatorAccountRepository(db),
    consoleSessions: createPrismaConsoleSessionRepository(db),
    signInTickets: createPrismaSignInTicketRepository(db),
    messages,
    deliveries,
    confirmationSendKeys: createPrismaConfirmationSendKeys(db, messages),
    outsideCallDelegations: createPrismaOutsideCallDelegations(db),
    outsideCalls: createPrismaOutsideCallRepository(db, { messages, deliveries }),
    meetings: createPrismaMeetingRepository(db),
    mediaFiles: createPrismaMediaFileRepository(db),
    mediaUsage: createPrismaMediaUsageRepository(db),
    sealings: createPrismaFleetSealingRepository(db),
    featureFlags: createPrismaFeatureFlagRepository(db),
    schedules: createPrismaScheduleRepository(db),
    overdueDeliveries: createPrismaOverdueDeliveryRepository(db),
    events: createPrismaEventLog(db, clock),
    installationRequests: createPrismaInstallationRequestRepository(db),
    installationSettings: createPrismaInstallationSettings(db),
    notifier: createPrismaNotifier(db),
    scheduleNotifier: createPrismaScheduleNotifier(db),
    healthSnapshots: createPrismaHealthSnapshots(db),
    historyPruner: createPrismaHistoryPruner(db),
    messageMetadataFill: createPrismaMessageMetadataFill(db),
    fleetRemoval: createPrismaFleetRemoval(db),
  };
}

/** Thrown inside the transaction only to roll a refused unit of work back. */
class Refused extends Error {
  override name = 'Refused';
}

/**
 * Runs each use case in one interactive transaction (read committed). Every
 * write, events included, commits together; the events are written last, so
 * their numbers follow commit order (event-log.ts), the messages are
 * counted on their days after them (messaging.ts), and the exchanges'
 * rollup is written last (exchange-rollups.ts). A refusal or a thrown error rolls
 * all of it back; Prisma rolls back only on a throw, so a refusal is thrown
 * inside the transaction and returned outside it.
 */
export function createPrismaUnitOfWork(prisma: PrismaClient, clock?: Clock): UnitOfWork<PrismaTx> {
  return createUnitOfWork(prisma, { clock });
}

/** The same unit of work for a bulk operation, such as a fleet delete: it may run up to BULK_TRANSACTION_TIME_MS. */
export function createPrismaBulkUnitOfWork(prisma: PrismaClient, clock?: Clock): UnitOfWork<PrismaTx> {
  return createUnitOfWork(prisma, { timeout: BULK_TRANSACTION_TIME_MS, clock });
}

/**
 * The unit of work of the stuck snapshot's close: repeatable read, so the
 * events, ships, leases and deliveries it folds and replays are one moment's,
 * and the events up to a seq are all there; it may run as long as a bulk one.
 */
export function createPrismaSnapshotUnitOfWork(prisma: PrismaClient, clock?: Clock): UnitOfWork<PrismaTx> {
  return createUnitOfWork(prisma, { timeout: BULK_TRANSACTION_TIME_MS, isolationLevel: 'RepeatableRead', clock });
}

/** A unit of work whose transactions take the given options over the client's. */
function createUnitOfWork(prisma: PrismaClient, options: { timeout?: number; isolationLevel?: 'RepeatableRead'; clock?: Clock }): UnitOfWork<PrismaTx> {
  const { clock, ...transactionOptions } = options;
  return {
    run: async <T, E>(work: (tx: PrismaTx) => Promise<Result<T, E>>): Promise<Result<T, E>> => {
      const outcome: { refusal?: Result<T, E> } = {};
      try {
        return await prisma.$transaction(async (tx) => {
          const unit = createPrismaTx(tx, clock);
          const result = await work(unit);
          if (!result.isOk) {
            outcome.refusal = result;
            throw new Refused();
          }
          await unit.events.flush();
          await unit.messages.flush();
          await unit.exchangeRollups.flush();
          return result;
        }, transactionOptions);
      } catch (error) {
        if (error instanceof Refused && outcome.refusal) {
          return outcome.refusal;
        }
        throw error;
      }
    },
  };
}

/** ShipCaller lookups run outside a unit of work: each is one statement. */
export function createPrismaCallers(prisma: PrismaClient): CallerLookup {
  return createPrismaCallerLookup(prisma);
}
