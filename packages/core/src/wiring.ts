import { createSendReach, type SendReach } from './domain/registry/send-reach.js';
import { createAdvanceOutsideConfirmation, type AdvanceOutsideConfirmation } from './domain/messaging/advance-outside-confirmation.js';
import { createChangeOutsideCallDelegation, type ChangeOutsideCallDelegation } from './domain/messaging/change-outside-call-delegation.js';
import { createWithdrawOutsideConfirmation, type WithdrawOutsideConfirmation } from './domain/messaging/withdraw-outside-confirmation.js';
import { createSendOutsideConfirmation, type SendOutsideConfirmation } from './domain/messaging/send-outside-confirmation.js';
import { createResolveConfirmationSend, type ResolveConfirmationSend } from './domain/messaging/resolve-confirmation-send.js';
import { createRegisterOutsideCall, type RegisterOutsideCall } from './domain/messaging/register-outside-call.js';
import { createFetchMedia, type FetchMedia, type LostMedia } from './domain/messaging/fetch-media.js';
import { createAcknowledgeMeetingUpTo, type AcknowledgeMeetingUpTo } from './domain/messaging/acknowledge-meeting-up-to.js';
import { createCloseCall, type CloseCall } from './domain/messaging/close-call.js';
import { createOpenCall, type OpenCall } from './domain/messaging/open-call.js';
import { createPrismaMeetingRepository } from './adapters/prisma/meetings.js';
import { createEndDueMeetings, type EndDueMeetings } from './domain/messaging/end-due-meetings.js';
import { type Lookup, createLookup } from './domain/registry/lookup.js';
import { createExpireJourneyActivity } from './domain/shared/expire-journey-activity.js';
import { createReadInstallationJourneys } from './domain/registry/read-installation-journeys.js';
import { createPrismaInstallationJourneyReads } from './adapters/prisma/fleet-journeys.js';
import { countPluginReadFailure } from './adapters/telemetry/plugin-reads.js';
import { measureCall } from './adapters/telemetry/calls.js';
import { randomUUID } from 'node:crypto';
import { effectiveScopes, type EffectiveScopes } from './domain/registry/effective-scopes.js';
import { createCallPlugin, type CallPlugin } from './domain/registry/call-plugin.js';
import { createHttpPluginCalls, type PluginDispatchLog } from './adapters/http/plugin-calls.js';
import type { PluginTarget } from './adapters/http/plugin-targets.js';
import { createApproveCommission, type ApproveCommission } from './domain/registry/approve-commission.js';
import { createWithdrawCommissionApproval, type WithdrawCommissionApproval } from './domain/registry/withdraw-commission-approval.js';
import { createIdGenerator, type IdGenerator } from '@aeolus-fleet/common';

import { argon2idPasswordHasher } from './adapters/crypto/passwords.js';
import { cryptoRandomTokens, sha256Hasher } from './adapters/crypto/secrets.js';
import type { PrismaClient } from './adapters/prisma/client.js';
import { createPrismaFleetEventFeed } from './adapters/prisma/event-log.js';
import { createPrismaFleetCounter } from './adapters/prisma/fleet-counter.js';
import { createPrismaShipHistory } from './adapters/prisma/history.js';
import { createPrismaHealthRecords } from './adapters/prisma/health.js';
import { createPrismaHealthSnapshots } from './adapters/prisma/health-snapshots.js';
import { createPrismaPushedCrews } from './adapters/prisma/overdue.js';
import {
  createPrismaFleetListing,
  createPrismaFleetRepository,
  createPrismaClearRequestRepository,
  createPrismaCrewRequestRepository,
  createPrismaLeaseRepository,
  createPrismaShipRepository,
} from './adapters/prisma/registry.js';
import {
  createPrismaAccountCutOffs,
  createPrismaGuideProgress,
  createPrismaHostedFleets,
  createPrismaNoticeDismissals,
  createPrismaOperatorAccountLookup,
} from './adapters/prisma/identity.js';
import { createReceiverWakeups } from './adapters/prisma/receiver-wakeups.js';
import {
  createPrismaFleetLimitReads,
  createPrismaGuideRepository,
  createPrismaInstallationFleets,
  createPrismaInstallationSettings,
  createPrismaNoticeRepository,
} from './adapters/prisma/installation.js';
import { createPrismaDeclaredNetworkRulesRepository, createPrismaReachRefusalRepository } from './adapters/prisma/network.js';
import { createPrismaScopeNamespaceRepository } from './adapters/prisma/scope-namespaces.js';
import { createPrismaDefinedScopeRepository } from './adapters/prisma/defined-scopes.js';
import { createPrismaBulkUnitOfWork, createPrismaCallers, createPrismaSnapshotUnitOfWork, createPrismaUnitOfWork } from './adapters/prisma/unit-of-work.js';
import { createAuthenticate, type Authenticate } from './domain/identity/authenticate.js';
import { createAuthenticateAccount, type AuthenticateAccount } from './domain/identity/authenticate-account.js';
import { createAuthenticateInstallation, type AuthenticateInstallation } from './domain/identity/authenticate-installation.js';
import { createCutOffAccount, type CutOffAccount } from './domain/identity/cut-off-account.js';
import { createSignOutAccount, type SignOutAccount } from './domain/identity/sign-out-account.js';
import type { AccountTokenSignatures } from './domain/identity/ports.js';
import { createDismissNotice, type DismissNotice } from './domain/identity/dismiss-notice.js';
import { createGetGuide, type GetGuide } from './domain/identity/get-guide.js';
import { createGetNotices, type GetNotices } from './domain/identity/get-notices.js';
import { createIssueSignInLink, type IssueSignInLink } from './domain/identity/issue-sign-in-link.js';
import { createIssueSignInTicket, type IssueSignInTicket } from './domain/identity/issue-sign-in-ticket.js';
import { createRedeemSignInTicket, type RedeemSignInTicket } from './domain/identity/redeem-sign-in-ticket.js';
import { createReadAccount, type ReadAccount } from './domain/identity/read-account.js';
import { createReadArgoSignIn, type ReadArgoSignIn } from './domain/identity/read-argo-sign-in.js';
import { createReadGuide, type ReadGuide } from './domain/identity/read-guide.js';
import { createReadNotices, type ReadNotices } from './domain/identity/read-notices.js';
import { createRecordGuideProgress, type RecordGuideProgress } from './domain/identity/record-guide-progress.js';
import { createSetGuide, type SetGuide } from './domain/identity/set-guide.js';
import { createResetOperatorPassword, type ResetOperatorPassword } from './domain/identity/reset-operator-password.js';
import { createEndLeasesAfterRestore, type EndLeasesAfterRestore } from './domain/registry/end-leases-after-restore.js';
import { createSetNotices, type SetNotices } from './domain/identity/set-notices.js';
import { createSetOperatorLogin, type SetOperatorLogin } from './domain/identity/set-operator-login.js';
import { createSignIn, type SignIn } from './domain/identity/sign-in.js';
import { createSignOut, type SignOut } from './domain/identity/sign-out.js';
import { createAcknowledgeDelivery, type AcknowledgeDelivery } from './domain/messaging/acknowledge-delivery.js';
import { createHandOverDelivery, type HandOverDelivery } from './domain/messaging/hand-over-delivery.js';
import { createReadDelivery, type ReadDelivery } from './domain/messaging/read-delivery.js';
import { createAcknowledgeUpTo, type AcknowledgeUpTo } from './domain/messaging/acknowledge-up-to.js';
import { createReadExchange, type ReadExchange } from './domain/messaging/read-exchange.js';
import { createReadExchanges, type ReadExchanges } from './domain/messaging/read-exchanges.js';
import { createReadRecord, type ReadRecord } from './domain/messaging/read-record.js';
import { createReportHandled, type ReportHandled } from './domain/messaging/report-handled.js';
import { createReportNotHandled, type ReportNotHandled } from './domain/messaging/report-not-handled.js';
import { createTellOverdueDeliveries, type TellOverdueDeliveries } from './domain/messaging/tell-overdue-deliveries.js';
import { createScheduleMessage, type ScheduleMessage } from './domain/messaging/schedule-message.js';
import { createListSchedules, type ListSchedules } from './domain/messaging/list-schedules.js';
import { createReadSchedule, type ReadSchedule } from './domain/messaging/read-schedule.js';
import { createCancelSchedule, type CancelSchedule } from './domain/messaging/cancel-schedule.js';
import { createPauseSchedule, type PauseSchedule } from './domain/messaging/pause-schedule.js';
import { createResumeSchedule, type ResumeSchedule } from './domain/messaging/resume-schedule.js';
import { createSendDueSchedules, type SendDueSchedules } from './domain/messaging/send-due-schedules.js';
import { createPrismaScheduleAttempts } from './adapters/prisma/schedules.js';
import { createAnswerPing, type AnswerPing } from './domain/messaging/answer-ping.js';
import { createCheckInbox, type CheckInbox } from './domain/messaging/check-inbox.js';
import { createWatchWakeups, type WatchWakeups } from './domain/messaging/watch-wakeups.js';
import { createDismissDelivery, type DismissDelivery } from './domain/messaging/dismiss-delivery.js';
import { deliveryBatchAction, type DeliveryBatchAction } from './domain/messaging/delivery-batch-action.js';
import { createMarkDone, type MarkDone } from './domain/messaging/mark-done.js';
import { createMarkRead, type MarkRead } from './domain/messaging/mark-read.js';
import type { WakeStreams } from './domain/messaging/ports.js';
import { createPushReceiveDeliveries, type PushReceiveDeliveries } from './domain/messaging/push-receive-deliveries.js';
import { createReceiveDeliveries, type ReceiveDeliveries } from './domain/messaging/receive-deliveries.js';
import { createReceiveReply, type ReceiveReply } from './domain/messaging/receive-reply.js';
import { createReplyToMessage, type ReplyToMessage } from './domain/messaging/reply-to-message.js';
import { createResendDelivery, type ResendDelivery } from './domain/messaging/resend-delivery.js';
import { createPingShip, type PingShip } from './domain/messaging/ping-ship.js';
import { createSendMessage, type SendMessage } from './domain/messaging/send-message.js';
import { createPutMedia, type PutMedia } from './domain/messaging/put-media.js';
import type { MediaStore } from './domain/messaging/media-store.js';
import { DEFAULT_MEDIA_TRANSFERS_AT_ONCE, mediaTransfers } from './domain/messaging/media-transfers.js';
import { createRemoveUnusedMedia, type RemoveUnusedMedia } from './domain/messaging/remove-unused-media.js';
import { createPrismaMediaFileRepository } from './adapters/prisma/media.js';
import { aesGcmMediaSealer } from './adapters/crypto/media-sealer.js';
import { sha256MediaCheckValues } from './adapters/crypto/media-check-values.js';
import { createSendFormattedMessage, type SendFormattedMessage } from './domain/messaging/send-formatted-message.js';
import { createTurnOnSealing, type TurnOnSealing } from './domain/messaging/turn-on-sealing.js';
import { createChangeCompanyKey, type ChangeCompanyKey } from './domain/messaging/change-company-key.js';
import { createChangeRecoveryKey, type ChangeRecoveryKey } from './domain/messaging/change-recovery-key.js';
import { createReadSealing, type ReadSealing } from './domain/messaging/read-sealing.js';
import { createReadRecoverySet, type ReadRecoverySet } from './domain/messaging/read-recovery-set.js';
import { createRecoverKeys, type RecoverKeys } from './domain/messaging/recover-keys.js';
import { createSealStoredPayloads, type SealStoredPayloads } from './domain/messaging/seal-stored-payloads.js';
import { createRotateDataKeys, type RotateDataKeys } from './domain/messaging/rotate-data-keys.js';
import { createFleetDataKeys } from './domain/messaging/data-keys.js';
import type { KeyVault } from './domain/messaging/key-vault.js';
import { aesGcmPayloadSealer } from './adapters/crypto/payload-sealer.js';
import { ageRecoveryKeys } from './adapters/crypto/age-recovery-keys.js';
import { noKeyVault } from './adapters/kms/no-key-vault.js';
import { createPrismaFleetSealingRepository } from './adapters/prisma/sealings.js';
import { createOpenMeeting, type OpenMeeting } from './domain/messaging/open-meeting.js';
import { createReadMeeting, type ReadMeeting } from './domain/messaging/read-meeting.js';
import { createListMeetings, type ListMeetings } from './domain/messaging/list-meetings.js';
import { createChangeMic, type ChangeMic } from './domain/messaging/change-mic.js';
import { createChangeMeeting, type ChangeMeeting } from './domain/messaging/change-meeting.js';
import { createAddToMeeting, type AddToMeeting } from './domain/messaging/add-to-meeting.js';
import { createClaimShip, type ClaimShip } from './domain/registry/claim-ship.js';
import { createCommissionShip, type CommissionShip } from './domain/registry/commission-ship.js';
import { createDeregister, type Deregister } from './domain/registry/deregister.js';
import { createGetStartingPrompt, type GetStartingPrompt } from './domain/registry/get-starting-prompt.js';
import { createGetShip, type GetShip } from './domain/registry/get-ship.js';
import { createReadOpenAlerts, type ReadOpenAlerts } from './domain/registry/read-open-alerts.js';
import { createReadListedShip, type ReadListedShip } from './domain/registry/read-listed-ship.js';
import { createCountShips, type CountShips } from './domain/registry/count-ships.js';
import { createReadHarbour, type ReadHarbour } from './domain/registry/read-harbour.js';
import { createListShipTypes, type ListShipTypes } from './domain/registry/list-ship-types.js';
import { createReadOnBehalf, type ReadOnBehalf } from './domain/registry/read-on-behalf.js';
import { createInitialiseFleet, type InitialiseFleet } from './domain/registry/initialise-fleet.js';
import { createListFleet, type ListFleet } from './domain/registry/list-fleet.js';
import { createReadReachOf } from './domain/registry/read-reach.js';
import { createListFleets, type ListFleets } from './domain/registry/list-fleets.js';
import { createRecrewShip, type RecrewShip } from './domain/registry/recrew-ship.js';
import { createReleaseShip, type ReleaseShip } from './domain/registry/release-ship.js';
import { createRenameShip, type RenameShip } from './domain/registry/rename-ship.js';
import { createSetOwner, type SetOwner } from './domain/registry/set-owner.js';
import { createCheckManage, type CheckManage } from './domain/registry/check-manage.js';
import { createSetVerifiedFacts, type SetVerifiedFacts } from './domain/registry/set-verified-facts.js';
import { createRecordPluginRead, type RecordPluginRead } from './domain/registry/record-plugin-read.js';
import { createSetExpectations, type SetExpectations } from './domain/registry/set-expectations.js';
import { createRaiseAlert, type RaiseAlert } from './domain/registry/raise-alert.js';
import { createClearAlert, type ClearAlert } from './domain/registry/clear-alert.js';
import { createRetireShip, type RetireShip } from './domain/registry/retire-ship.js';
import { createReport, type Report } from './domain/registry/report.js';
import { createSetStatement, type SetStatement } from './domain/registry/set-statement.js';
import { createDiscover, type Discover } from './domain/registry/discover.js';
import { createReportTurn, type ReportTurn } from './domain/registry/report-turn.js';
import { createRequestCrew, type RequestCrew } from './domain/registry/request-crew.js';
import { createRemoveCrewRequest, type RemoveCrewRequest } from './domain/registry/remove-crew-request.js';
import { createAssignCrew, type AssignCrew } from './domain/registry/assign-crew.js';
import { createReportCrewStatus, type ReportCrewStatus } from './domain/registry/report-crew-status.js';
import { createReportActivity, type ReportActivity } from './domain/registry/report-activity.js';
import { createConfirmCrewRelease, type ConfirmCrewRelease } from './domain/registry/confirm-crew-release.js';
import { createGiveBackCrewRequest, type GiveBack } from './domain/registry/give-back-crew-request.js';
import { createReadAssignedCrewRequests, type ReadAssignedCrewRequests } from './domain/registry/read-assigned-crew-requests.js';
import { createConfirmWorktreeCleared, type ConfirmWorktreeCleared } from './domain/registry/confirm-worktree-cleared.js';
import { createReadClearRequests, type ReadClearRequests } from './domain/registry/read-clear-requests.js';
import { createRequestWorktreeClear, type RequestWorktreeClear } from './domain/registry/request-worktree-clear.js';
import { createExplainCrewRequest, type ExplainCrewRequest } from './domain/registry/explain-crew-request.js';
import { createDeclareScopes, type DeclareScopes } from './domain/registry/declare-scopes.js';
import { createDefineScope, type DefineScope } from './domain/registry/define-scope.js';
import { createDescribeScope, type DescribeScope } from './domain/registry/describe-scope.js';
import { createRemoveScope, type RemoveScope } from './domain/registry/remove-scope.js';
import { createGrantScopes, type GrantScopes } from './domain/registry/grant-scopes.js';
import { createDefineLabel, type DefineLabel } from './domain/registry/define-label.js';
import { createExplainReach, type ExplainReach } from './domain/registry/explain-reach.js';
import { createReadReachRefusals, type ReadReachRefusals } from './domain/registry/read-reach-refusals.js';
import { createDeclareNetworkRules, type DeclareNetworkRules } from './domain/registry/declare-network-rules.js';
import { createReadDeclaredNetworkRules, type ReadDeclaredNetworkRules } from './domain/registry/read-declared-network-rules.js';
import { createApplyNetworkRules, type ApplyNetworkRules } from './domain/registry/apply-network-rules.js';
import { createDiscardNetworkRulesDraft, type DiscardNetworkRulesDraft } from './domain/registry/discard-network-rules-draft.js';
import { createReadNetworkRules, type ReadNetworkRules } from './domain/registry/read-network-rules.js';
import { createExportNetworkRules, type ExportNetworkRules } from './domain/registry/export-network-rules.js';
import { createCheckNetworkRulesFile, type CheckNetworkRulesFile } from './domain/registry/check-network-rules-file.js';
import { createImportNetworkRules, type ImportNetworkRules } from './domain/registry/import-network-rules.js';
import { createReadNetworkRulesDraftChanges, type ReadNetworkRulesDraftChanges } from './domain/registry/read-network-rules-draft-changes.js';
import { createSaveNetworkRulesDraft, type SaveNetworkRulesDraft } from './domain/registry/save-network-rules-draft.js';
import { createReadBuiltInRules, type ReadBuiltInRules } from './domain/registry/read-built-in-rules.js';
import { createSetBuiltInRule, type SetBuiltInRule } from './domain/registry/set-built-in-rule.js';
import { createChangeLabelValues, type ChangeLabelValues } from './domain/registry/change-label-values.js';
import { createAssignLabel, type AssignLabel } from './domain/registry/assign-label.js';
import { createUnassignLabel, type UnassignLabel } from './domain/registry/unassign-label.js';
import { createListLabels, type ListLabels } from './domain/registry/list-labels.js';
import { createListScopes, type ListScopes } from './domain/registry/list-scopes.js';
import { createDeleteLabel, type DeleteLabel } from './domain/registry/delete-label.js';
import { createFindLabelValue, type FindLabelValue } from './domain/registry/find-label-value.js';
import { createReadReportLog, type ReadReportLog } from './domain/registry/report-log.js';
import { createWhoami, type Whoami } from './domain/registry/whoami.js';
import { createIsDirectChild, type IsDirectChild } from './domain/registry/is-direct-child.js';
import { createReadLastNamedOwner, type ReadLastNamedOwner } from './domain/registry/read-last-named-owner.js';
import type { Clock } from './domain/shared/clock.js';
import { createPing, type Ping } from './domain/shared/ping.js';
import { createReadFleetEvents, type ReadFleetEvents } from './domain/shared/read-fleet-events.js';
import { createFollowFleet, type FollowFleet } from './domain/shared/follow-fleet.js';
import { createCreateFleet, type CreateFleet } from './domain/registry/create-fleet.js';
import { createGetFleetLimits, type GetFleetLimits } from './domain/registry/get-fleet-limits.js';
import { createReadFleetName, type ReadFleetName } from './domain/registry/read-fleet-name.js';
import { createReadFeatureFlags, type ReadFeatureFlags } from './domain/registry/read-feature-flags.js';
import { createSetFeatureFlag, type SetFeatureFlag } from './domain/registry/set-feature-flag.js';
import { featureFlagSource, type FeatureFlagReads } from './domain/registry/feature-flag.js';
import { createPrismaFeatureFlagRepository } from './adapters/prisma/feature-flags.js';
import { createGetInstallationSettings, type GetInstallationSettings } from './domain/registry/get-installation-settings.js';
import { createSetFleetLimits, type SetFleetLimits } from './domain/registry/set-fleet-limits.js';
import { createSetInstallationSettings, type SetInstallationSettings } from './domain/registry/set-installation-settings.js';
import { createReadFleetLimits, type ReadFleetLimits } from './domain/shared/read-fleet-limits.js';
import { createDeleteFleet, type DeleteFleet } from './domain/registry/delete-fleet.js';
import { createGetInstallationFleet, type GetInstallationFleet } from './domain/registry/get-installation-fleet.js';
import { createListInstallationFleets, type ListInstallationFleets } from './domain/registry/list-installation-fleets.js';
import { createReadInbox, type ReadInbox } from './domain/shared/read-inbox.js';
import { createCountOpenInbox, type CountOpenInbox } from './domain/shared/count-open-inbox.js';
import { createReadInboxMessage, type ReadInboxMessage } from './domain/shared/read-inbox-message.js';
import { createReadInboxWithdrawals, type ReadInboxWithdrawals } from './domain/shared/read-inbox-withdrawals.js';
import { createReadReportTasks, type ReadReportTasks } from './domain/shared/read-report-tasks.js';
import { createReadMessage, type ReadMessage } from './domain/shared/read-message.js';
import { createReadMessageDeliveries, type ReadMessageDeliveries } from './domain/shared/read-message-deliveries.js';
import { createReadSentMessage, type ReadSentMessage } from './domain/shared/read-sent-message.js';
import { createReadShipWay, type ReadShipWay } from './domain/shared/read-ship-way.js';
import { createReadNeedsAttention, type ReadNeedsAttention } from './domain/shared/read-needs-attention.js';
import { createReadAcknowledged, type ReadAcknowledged } from './domain/shared/read-acknowledged.js';
import { createReadHealth, type ReadHealth } from './domain/shared/read-health.js';
import { createReadStuckCount, type ReadStuckCount } from './domain/shared/read-stuck-count.js';
import { createReadStuckHistory, type ReadStuckHistory } from './domain/shared/read-stuck-history.js';
import { createReadStuck, type ReadStuck } from './domain/shared/read-stuck.js';
import { createReadStuckSummary, type ReadStuckSummary } from './domain/shared/read-stuck-summary.js';
import { createCloseHealthSnapshots, type CloseHealthSnapshots } from './domain/shared/close-health-snapshots.js';
import { createRemoveDeletedFleets, type RemoveDeletedFleets } from './domain/registry/remove-deleted-fleets.js';
import { createRemoveFleetMedia } from './domain/messaging/remove-fleet-media.js';
import { createRemoveMediaWithoutRows, type RemoveMediaWithoutRows } from './domain/messaging/remove-media-without-rows.js';
import { createPruneHistory, type PruneHistory } from './domain/shared/prune-history.js';
import { createReadShipMessages, type ReadShipMessages } from './domain/shared/read-ship-messages.js';
import { createReadShipOpenQuestions, type ReadShipOpenQuestions } from './domain/shared/read-ship-open-questions.js';
import { createReadShipTimeline, type ReadShipTimeline } from './domain/shared/read-ship-timeline.js';

export interface UseCases {
  endDueMeetings: EndDueMeetings;
  expireJourneyActivity: () => Promise<void>;
  installationJourneys: ReturnType<typeof createReadInstallationJourneys>;
  ping: Ping;
  initialiseFleet: InitialiseFleet;
  listFleets: ListFleets;
  approveCommission: ApproveCommission;
  withdrawCommissionApproval: WithdrawCommissionApproval;
  commissionShip: CommissionShip;
  getStartingPrompt: GetStartingPrompt;
  releaseShip: ReleaseShip;
  retireShip: RetireShip;
  renameShip: RenameShip;
  setOwner: SetOwner;
  checkManage: CheckManage;
  callPlugin: CallPlugin;
  setVerifiedFacts: SetVerifiedFacts;
  setExpectations: SetExpectations;
  recordPluginRead: RecordPluginRead;
  raiseAlert: RaiseAlert;
  readOpenAlerts: ReadOpenAlerts;
  clearAlert: ClearAlert;
  recrewShip: RecrewShip;
  listFleet: ListFleet;
  getShip: GetShip;
  readListedShip: ReadListedShip;
  countShips: CountShips;
  readHarbour: ReadHarbour;
  listShipTypes: ListShipTypes;
  readOnBehalf: ReadOnBehalf;
  claimShip: ClaimShip;
  whoami: Whoami;
  isDirectChild: IsDirectChild;
  readLastNamedOwner: ReadLastNamedOwner;
  report: Report;
  setStatement: SetStatement;
  lookup: Lookup;
  sendReach: SendReach;
  discover: Discover;
  reportTurn: ReportTurn;
  requestCrew: RequestCrew;
  removeCrewRequest: RemoveCrewRequest;
  assignCrew: AssignCrew;
  reportCrewStatus: ReportCrewStatus;
  reportActivity: ReportActivity;
  confirmCrewRelease: ConfirmCrewRelease;
  giveBackCrewRequest: GiveBack;
  readAssignedCrewRequests: ReadAssignedCrewRequests;
  requestWorktreeClear: RequestWorktreeClear;
  readClearRequests: ReadClearRequests;
  confirmWorktreeCleared: ConfirmWorktreeCleared;
  explainCrewRequest: ExplainCrewRequest;
  defineLabel: DefineLabel;
  declareScopes: DeclareScopes;
  defineScope: DefineScope;
  describeScope: DescribeScope;
  removeScope: RemoveScope;
  grantScopes: GrantScopes;
  listScopes: ListScopes;
  saveNetworkRulesDraft: SaveNetworkRulesDraft;
  discardNetworkRulesDraft: DiscardNetworkRulesDraft;
  applyNetworkRules: ApplyNetworkRules;
  readNetworkRules: ReadNetworkRules;
  exportNetworkRules: ExportNetworkRules;
  checkNetworkRulesFile: CheckNetworkRulesFile;
  importNetworkRules: ImportNetworkRules;
  readNetworkRulesDraftChanges: ReadNetworkRulesDraftChanges;
  setBuiltInRule: SetBuiltInRule;
  readBuiltInRules: ReadBuiltInRules;
  readReachRefusals: ReadReachRefusals;
  declareNetworkRules: DeclareNetworkRules;
  readDeclaredNetworkRules: ReadDeclaredNetworkRules;
  explainReach: ExplainReach;
  changeLabelValues: ChangeLabelValues;
  assignLabel: AssignLabel;
  unassignLabel: UnassignLabel;
  listLabels: ListLabels;
  deleteLabel: DeleteLabel;
  findLabelValue: FindLabelValue;
  reportLog: ReadReportLog;
  deregister: Deregister;
  sendMessage: SendMessage;
  putMedia: PutMedia;
  fetchMedia: FetchMedia;
  removeUnusedMedia: RemoveUnusedMedia;
  removeMediaWithoutRows: RemoveMediaWithoutRows;
  sendFormattedMessage: SendFormattedMessage;
  registerOutsideCall: RegisterOutsideCall;
  changeOutsideCallDelegation: ChangeOutsideCallDelegation;
  sendOutsideConfirmation: SendOutsideConfirmation;
  resolveOutsideConfirmation: ResolveConfirmationSend;
  advanceOutsideConfirmation: AdvanceOutsideConfirmation;
  withdrawOutsideConfirmation: WithdrawOutsideConfirmation;
  turnOnSealing: TurnOnSealing;
  changeCompanyKey: ChangeCompanyKey;
  changeRecoveryKey: ChangeRecoveryKey;
  readSealing: ReadSealing;
  readRecoverySet: ReadRecoverySet;
  recoverKeys: RecoverKeys;
  openCall: OpenCall;
  closeCall: CloseCall;
  openMeeting: OpenMeeting;
  readMeeting: ReadMeeting;
  listMeetings: ListMeetings;
  changeMic: ChangeMic;
  changeMeeting: ChangeMeeting;
  addToMeeting: AddToMeeting;
  receiveDeliveries: ReceiveDeliveries;
  receiveReply: ReceiveReply;
  pushReceiveDeliveries: PushReceiveDeliveries;
  handOverDelivery: HandOverDelivery;
  reportHandled: ReportHandled;
  readDelivery: ReadDelivery;
  readRecord: ReadRecord;
  readExchange: ReadExchange;
  readExchanges: ReadExchanges;
  reportNotHandled: ReportNotHandled;
  /** One pass of the 10 and 60 minute clocks; core runs it, never the API. */
  tellOverdueDeliveries: TellOverdueDeliveries;
  scheduleMessage: ScheduleMessage;
  listSchedules: ListSchedules;
  readSchedule: ReadSchedule;
  cancelSchedule: CancelSchedule;
  pauseSchedule: PauseSchedule;
  resumeSchedule: ResumeSchedule;
  /** Sends every schedule that is due; core runs it on its timer and its pass, never the API. */
  sendDueSchedules: SendDueSchedules;
  closeHealthSnapshots: CloseHealthSnapshots;
  /** One pruning pass of every fleet with a retention (decision 0066); core runs it, never the API. */
  pruneHistory: PruneHistory;
  removeDeletedFleets: RemoveDeletedFleets;
  sealStoredPayloads: SealStoredPayloads;
  /** Makes a new data key current in every sealed fleet whose current one is 30 days old (decision 0068); core runs it, never the API. */
  rotateDataKeys: RotateDataKeys;
  acknowledgeDelivery: AcknowledgeDelivery;
  acknowledgeUpTo: AcknowledgeUpTo;
  acknowledgeMeetingUpTo: AcknowledgeMeetingUpTo;
  answerPing: AnswerPing;
  pingShip: PingShip;
  checkInbox: CheckInbox;
  watchWakeups: WatchWakeups;
  dismissDelivery: DismissDelivery;
  resendDelivery: ResendDelivery;
  dismissDeliveryBatch: DeliveryBatchAction;
  resendDeliveryBatch: DeliveryBatchAction;
  markRead: MarkRead;
  markDone: MarkDone;
  replyToMessage: ReplyToMessage;
  readFleetEvents: ReadFleetEvents;
  followFleet: FollowFleet;
  readShipTimeline: ReadShipTimeline;
  readShipMessages: ReadShipMessages;
  readShipOpenQuestions: ReadShipOpenQuestions;
  readMessage: ReadMessage;
  readReportTasks: ReadReportTasks;
  readMessageDeliveries: ReadMessageDeliveries;
  sentMessage: ReadSentMessage;
  readShipWay: ReadShipWay;
  readNeedsAttention: ReadNeedsAttention;
  readHealth: ReadHealth;
  readStuckCount: ReadStuckCount;
  readStuck: ReadStuck;
  readStuckSummary: ReadStuckSummary;
  readStuckHistory: ReadStuckHistory;
  readAcknowledged: ReadAcknowledged;
  readInbox: ReadInbox;
  readInboxMessage: ReadInboxMessage;
  readInboxWithdrawals: ReadInboxWithdrawals;
  countOpenInbox: CountOpenInbox;
  signIn: SignIn;
  signOut: SignOut;
  readAccount: ReadAccount;
  readArgoSignIn: ReadArgoSignIn;
  setOperatorLogin: SetOperatorLogin;
  setNotices: SetNotices;
  getNotices: GetNotices;
  readNotices: ReadNotices;
  dismissNotice: DismissNotice;
  setGuide: SetGuide;
  getGuide: GetGuide;
  readGuide: ReadGuide;
  recordGuideProgress: RecordGuideProgress;
  resetOperatorPassword: ResetOperatorPassword;
  endLeasesAfterRestore: EndLeasesAfterRestore;
  authenticate: Authenticate;
  authenticateAccount: AuthenticateAccount;
  authenticateInstallation: AuthenticateInstallation;
  cutOffAccount: CutOffAccount;
  signOutAccount: SignOutAccount;
  createFleet: CreateFleet;
  deleteFleet: DeleteFleet;
  listInstallationFleets: ListInstallationFleets;
  getInstallationFleet: GetInstallationFleet;
  readFeatureFlags: ReadFeatureFlags;
  scopesOf: EffectiveScopes;
  setFeatureFlag: SetFeatureFlag;
  issueSignInTicket: IssueSignInTicket;
  issueSignInLink: IssueSignInLink;
  redeemSignInTicket: RedeemSignInTicket;
  getInstallationSettings: GetInstallationSettings;
  setInstallationSettings: SetInstallationSettings;
  getFleetLimits: GetFleetLimits;
  readFleetName: ReadFleetName;
  setFleetLimits: SetFleetLimits;
  readFleetLimits: ReadFleetLimits;
}

export const systemClock: Clock = { now: () => new Date() };

/** Where no the account app signs account tokens, as on a self-hosted server: no account token is trusted. */
const NO_ACCOUNT_TOKEN_SIGNATURES: AccountTokenSignatures = { verify: () => Promise.resolve(undefined) };

/**
 * Wires every use case to Postgres through Prisma. The HTTP app and the server
 * commands share it.
 *
 * `wakeStreams` feed the wake streams; the HTTP app feeds them from the
 * delivery listener. No call waits (decision 0072), so nothing else is woken.
 */
export function createUseCases(options: {
  prisma: PrismaClient;
  pluginTargets?: readonly PluginTarget[];
  pluginLog?: (facts: PluginDispatchLog) => void;
  clock?: Clock;
  ids?: IdGenerator;
  /** Feed the wake streams (long-poll design, W1); without them a stream wakes only at open and sends keep-alives. */
  wakeStreams?: WakeStreams;
  /** the account app's signatures on account tokens (decision 0058); without them, no account token is trusted. */
  accountTokenSignatures?: AccountTokenSignatures;
  /** The installation's KMS for sealed fleets (decision 0068); without it, no fleet can be sealed. */
  keyVault?: KeyVault;
  /** The server's media store (decision 0076); without it, the server takes no media. */
  mediaStore?: MediaStore;
  /** Reports a named media object missing from the store, without its contents or name. */
  logLostMedia?: (facts: LostMedia) => void;
  /** How many media transfers the server carries at once (decision 0076, R15); 8 unless set. */
  mediaTransfersAtOnce?: number;
  /** Whether the server has an installation token, so the installation sets each fleet's feature flags; without one each flag has its own value (decision 0069). */
  hasInstallation?: boolean;
  /** How long one fleet's pruning pass runs before it leaves the rest to the next hour; 10 seconds unless a test says otherwise (0 ends it after its first batch). */
  pruneBudgetMs?: number;
}): UseCases {
  const { prisma } = options;
  const clock = options.clock ?? systemClock;
  const ids = options.ids ?? createIdGenerator();
  const uow = createPrismaUnitOfWork(prisma, clock);
  const readReach = createReadReachOf({ uow });
  const transfers = mediaTransfers(options.mediaTransfersAtOnce ?? DEFAULT_MEDIA_TRANSFERS_AT_ONCE);
  const scopeCatalogue = { scopeNamespaces: createPrismaScopeNamespaceRepository(prisma), definedScopes: createPrismaDefinedScopeRepository(prisma) };
  const scopesOf = effectiveScopes.bind(undefined, scopeCatalogue);
  const shipReads = { listing: createPrismaFleetListing(prisma), readReach, scopesOf };
  // A fleet delete and a retire grow with the fleet's history and the ship's pending deliveries.
  const bulkUow = createPrismaBulkUnitOfWork(prisma, clock);
  const secrets = { hasher: sha256Hasher, random: cryptoRandomTokens };
  const wakeStreams = options.wakeStreams ?? createReceiverWakeups();
  const notices = createPrismaNoticeRepository(prisma);
  const dismissals = createPrismaNoticeDismissals(prisma);
  const guide = createPrismaGuideRepository(prisma);
  const guideProgress = createPrismaGuideProgress(prisma);
  const accountCutOffs = createPrismaAccountCutOffs(prisma);
  const hostedFleets = createPrismaHostedFleets(prisma);
  const healthReads = { health: createPrismaHealthRecords(prisma), snapshots: createPrismaHealthSnapshots(prisma) };
  const keyVault = options.keyVault ?? noKeyVault;
  const sealings = createPrismaFleetSealingRepository(prisma);
  const featureFlags: FeatureFlagReads = {
    source: featureFlagSource({ hasInstallation: options.hasInstallation === true, hasKeyVault: options.keyVault !== undefined }),
    flags: createPrismaFeatureFlagRepository(prisma),
  };
  const sealing = { sealer: aesGcmPayloadSealer, dataKeys: createFleetDataKeys({ sealings, vault: keyVault, sealer: aesGcmPayloadSealer, recoveryKeys: ageRecoveryKeys, clock, uow, ids }) };
  const dismissDelivery = createDismissDelivery({ uow, clock, ids, readReach });
  const resendDelivery = createResendDelivery({ uow, clock, ids, hasher: sha256Hasher, readReach, sealing });

  return {
    ping: createPing({ clock, fleets: createPrismaFleetCounter(prisma) }),
    initialiseFleet: createInitialiseFleet({ uow, clock, ids }),
    listFleets: createListFleets({ fleets: createPrismaFleetRepository(prisma) }),
    createFleet: createCreateFleet({ uow, clock, ids, hasher: sha256Hasher }),
    deleteFleet: createDeleteFleet({ uow: bulkUow, clock, hasher: sha256Hasher }),
    issueSignInTicket: createIssueSignInTicket({ uow, clock, ids, hasher: sha256Hasher, random: cryptoRandomTokens }),
    issueSignInLink: createIssueSignInLink({ uow, clock, ids, hasher: sha256Hasher, random: cryptoRandomTokens }),
    getInstallationSettings: createGetInstallationSettings({ settings: createPrismaInstallationSettings(prisma) }),
    setInstallationSettings: createSetInstallationSettings({ uow }),
    getFleetLimits: createGetFleetLimits({ uow }),
    readFleetName: createReadFleetName({ uow }),
    readFeatureFlags: createReadFeatureFlags({ featureFlags: featureFlags.flags, source: featureFlags.source }),
    setFeatureFlag: createSetFeatureFlag({ uow, clock, ids }),
    setFleetLimits: createSetFleetLimits({ uow, clock, ids }),
    setNotices: createSetNotices({ notices }),
    getNotices: createGetNotices({ notices }),
    readNotices: createReadNotices({ notices, dismissals }),
    dismissNotice: createDismissNotice({ notices, dismissals, clock }),
    setGuide: createSetGuide({ guide }),
    getGuide: createGetGuide({ guide }),
    readGuide: createReadGuide({ guide, progress: guideProgress }),
    recordGuideProgress: createRecordGuideProgress({ guide, progress: guideProgress, clock }),
    readFleetLimits: createReadFleetLimits({ limits: createPrismaFleetLimitReads(prisma), clock }),
    redeemSignInTicket: createRedeemSignInTicket({ uow, clock, ids, hasher: sha256Hasher, random: cryptoRandomTokens }),
    listInstallationFleets: createListInstallationFleets({
      fleets: createPrismaInstallationFleets(prisma),
      settings: createPrismaInstallationSettings(prisma),
      health: createPrismaHealthRecords(prisma),
      snapshots: createPrismaHealthSnapshots(prisma),
      clock,
    }),
    getInstallationFleet: createGetInstallationFleet({
      fleets: createPrismaInstallationFleets(prisma),
      settings: createPrismaInstallationSettings(prisma),
      health: createPrismaHealthRecords(prisma),
      snapshots: createPrismaHealthSnapshots(prisma),
      clock,
    }),
    approveCommission: createApproveCommission({ uow, clock, ids }),
    withdrawCommissionApproval: createWithdrawCommissionApproval({ uow, clock, ids }),
    commissionShip: createCommissionShip({ uow, clock, ids, secrets }),
    getStartingPrompt: createGetStartingPrompt({ uow, clock, ids, secrets }),
    releaseShip: createReleaseShip({ uow, clock, ids }),
    retireShip: createRetireShip({ uow: bulkUow, clock, ids, hasher: sha256Hasher, sealing }),
    renameShip: createRenameShip({ uow, clock, ids }),
    setOwner: createSetOwner({ uow, clock, ids }),
    callPlugin: createCallPlugin({ uow: { run: (work) => measureCall('fleet.callPlugin.admission', async () => {
      const value = await uow.run(work);
      return { value, outcome: { code: value.isOk ? 'OK' : 'REFUSED', isServerFailure: false } };
    }) }, clock, ids, requestId: randomUUID, transport: createHttpPluginCalls({ targets: options.pluginTargets ?? [], now: () => clock.now(), log: options.pluginLog }) }),
    checkManage: createCheckManage({ uow, clock, ids }),
    setVerifiedFacts: createSetVerifiedFacts({ uow, clock, ids }),
    setExpectations: createSetExpectations({ uow, clock, ids }),
    recordPluginRead: createRecordPluginRead({ uow, clock, ids, countFailure: countPluginReadFailure }),
    raiseAlert: createRaiseAlert({ uow, clock, ids }),
    clearAlert: createClearAlert({ uow, clock, ids }),
    recrewShip: createRecrewShip({ uow, clock, ids, secrets }),
    listFleet: createListFleet(shipReads),
    scopesOf,
    getShip: createGetShip(shipReads),
    readOpenAlerts: createReadOpenAlerts({ listing: createPrismaFleetListing(prisma), readReach }),
    readListedShip: createReadListedShip(shipReads),
    countShips: createCountShips({ listing: createPrismaFleetListing(prisma), readReach }),
    readHarbour: createReadHarbour({ listing: createPrismaFleetListing(prisma), readReach }),
    listShipTypes: createListShipTypes({ listing: createPrismaFleetListing(prisma), readReach }),
    readOnBehalf: createReadOnBehalf({ ships: createPrismaShipRepository(prisma) }),
    claimShip: createClaimShip({ uow, clock, ids, secrets }),
    whoami: createWhoami({ ships: createPrismaShipRepository(prisma) }),
    isDirectChild: createIsDirectChild({ ships: createPrismaShipRepository(prisma) }),
    readLastNamedOwner: createReadLastNamedOwner({ ships: createPrismaShipRepository(prisma) }),
    report: createReport({ uow, clock, ids }),
    setStatement: createSetStatement({ uow, clock, ids }),
    sendReach: createSendReach({ uow: createPrismaSnapshotUnitOfWork(prisma, clock) }),
    lookup: createLookup({ uow: createPrismaSnapshotUnitOfWork(prisma, clock) }),
    discover: createDiscover({ uow }),
    reportTurn: createReportTurn({ uow, clock, ids }),
    requestCrew: createRequestCrew({ uow, clock, ids }),
    removeCrewRequest: createRemoveCrewRequest({ uow, clock, ids }),
    assignCrew: createAssignCrew({ uow, clock, ids }),
    reportCrewStatus: createReportCrewStatus({ uow, clock, ids }),
    reportActivity: createReportActivity({ uow, clock, ids }),
    confirmCrewRelease: createConfirmCrewRelease({ uow, clock, ids }),
    giveBackCrewRequest: createGiveBackCrewRequest({ uow, clock, ids }),
    readAssignedCrewRequests: createReadAssignedCrewRequests({ crewRequests: createPrismaCrewRequestRepository(prisma), ships: createPrismaShipRepository(prisma) }),
    explainCrewRequest: createExplainCrewRequest({ uow, clock, ids }),
    requestWorktreeClear: createRequestWorktreeClear({ uow, clock, ids }),
    readClearRequests: createReadClearRequests({ clearRequests: createPrismaClearRequestRepository(prisma), readReach }),
    confirmWorktreeCleared: createConfirmWorktreeCleared({ uow, clock, ids }),
    defineLabel: createDefineLabel({ uow, clock, ids }),
    declareScopes: createDeclareScopes({ uow, clock, ids }),
    defineScope: createDefineScope({ uow, clock, ids }),
    describeScope: createDescribeScope({ uow, clock, ids }),
    removeScope: createRemoveScope({ uow, clock, ids }),
    grantScopes: createGrantScopes({ uow, clock, ids }),
    listScopes: createListScopes({ ...scopeCatalogue, ships: createPrismaShipRepository(prisma) }),
    saveNetworkRulesDraft: createSaveNetworkRulesDraft({ uow, clock, ids }),
    discardNetworkRulesDraft: createDiscardNetworkRulesDraft({ uow, clock, ids }),
    applyNetworkRules: createApplyNetworkRules({ uow, clock, ids }),
    readNetworkRules: createReadNetworkRules({ uow }),
    exportNetworkRules: createExportNetworkRules({ uow, clock }),
    checkNetworkRulesFile: createCheckNetworkRulesFile({ uow }),
    importNetworkRules: createImportNetworkRules({ uow, clock, ids }),
    readNetworkRulesDraftChanges: createReadNetworkRulesDraftChanges({ uow, readReach }),
    setBuiltInRule: createSetBuiltInRule({ uow, clock, ids }),
    readBuiltInRules: createReadBuiltInRules({ uow }),
    readReachRefusals: createReadReachRefusals({ reachRefusals: createPrismaReachRefusalRepository(prisma), readReach }),
    declareNetworkRules: createDeclareNetworkRules({ uow, clock, ids }),
    readDeclaredNetworkRules: createReadDeclaredNetworkRules({ declaredNetworkRules: createPrismaDeclaredNetworkRulesRepository(prisma) }),
    explainReach: createExplainReach({ uow, readReach }),
    changeLabelValues: createChangeLabelValues({ uow, clock, ids }),
    assignLabel: createAssignLabel({ uow, clock, ids }),
    unassignLabel: createUnassignLabel({ uow, clock, ids }),
    listLabels: createListLabels({ listing: createPrismaFleetListing(prisma), readReach }),
    deleteLabel: createDeleteLabel({ uow, clock, ids }),
    findLabelValue: createFindLabelValue({ listing: createPrismaFleetListing(prisma) }),
    reportLog: createReadReportLog({ leases: createPrismaLeaseRepository(prisma) }),
    deregister: createDeregister({ uow, clock, ids }),
    sendMessage: createSendMessage({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    removeUnusedMedia: createRemoveUnusedMedia({ uow, clock, ids, store: options.mediaStore, mediaFiles: createPrismaMediaFileRepository(prisma) }),
    removeMediaWithoutRows: createRemoveMediaWithoutRows({ store: options.mediaStore, mediaFiles: createPrismaMediaFileRepository(prisma) }),
    fetchMedia: createFetchMedia({ uow, readReach, store: options.mediaStore, transfers, sealing, sealer: aesGcmMediaSealer, ...(options.logLostMedia === undefined ? {} : { logLostMedia: options.logLostMedia }) }),
    putMedia: createPutMedia({ uow, clock, ids, store: options.mediaStore, checkValues: sha256MediaCheckValues, sealing, sealer: aesGcmMediaSealer, transfers }),
    sendOutsideConfirmation: createSendOutsideConfirmation({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    advanceOutsideConfirmation: createAdvanceOutsideConfirmation({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    withdrawOutsideConfirmation: createWithdrawOutsideConfirmation({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    resolveOutsideConfirmation: createResolveConfirmationSend({ uow, clock, ids }),
    registerOutsideCall: createRegisterOutsideCall({ uow, clock, ids }),
    changeOutsideCallDelegation: createChangeOutsideCallDelegation({ uow, clock, ids }),
    sendFormattedMessage: createSendFormattedMessage({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    turnOnSealing: createTurnOnSealing({ uow, clock, ids, vault: keyVault, sealer: aesGcmPayloadSealer, recoveryKeys: ageRecoveryKeys, sealings, featureFlags }),
    changeCompanyKey: createChangeCompanyKey({ uow, clock, ids, vault: keyVault, sealer: aesGcmPayloadSealer, sealings, featureFlags }),
    changeRecoveryKey: createChangeRecoveryKey({ uow, clock, ids, recoveryKeys: ageRecoveryKeys, sealing, sealings, featureFlags }),
    readSealing: createReadSealing({ sealings }),
    readRecoverySet: createReadRecoverySet({ sealings, featureFlags }),
    recoverKeys: createRecoverKeys({ uow, clock, ids, vault: keyVault, sealer: aesGcmPayloadSealer, sealings, featureFlags }),
    closeCall: createCloseCall({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    openCall: createOpenCall({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    openMeeting: createOpenMeeting({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    readMeeting: createReadMeeting({ uow, sealing }),
    listMeetings: createListMeetings({ uow }),
    changeMic: createChangeMic({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    changeMeeting: createChangeMeeting({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    addToMeeting: createAddToMeeting({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    receiveDeliveries: createReceiveDeliveries({
      uow,
      clock,
      ids,
      sealing,
    }),
    receiveReply: createReceiveReply({
      uow,
      clock,
      ids,
      sealing,
    }),
    pushReceiveDeliveries: createPushReceiveDeliveries({
      uow,
      clock,
      ids,
      sealing,
    }),
    handOverDelivery: createHandOverDelivery({ uow, clock, ids }),
    reportHandled: createReportHandled({ uow, clock, ids }),
    readDelivery: createReadDelivery({ uow, sealing }),
    readRecord: createReadRecord({ uow, sealing }),
    readExchange: createReadExchange({ uow, sealing }),
    readExchanges: createReadExchanges({ uow, sealing }),
    reportNotHandled: createReportNotHandled({ uow, clock, ids }),
    tellOverdueDeliveries: createTellOverdueDeliveries({ fleets: createPrismaFleetRepository(prisma), pushedCrews: createPrismaPushedCrews(prisma), uow, clock, ids }),
    scheduleMessage: createScheduleMessage({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    listSchedules: createListSchedules({ uow, clock, ids }),
    readSchedule: createReadSchedule({ uow, sealing }),
    cancelSchedule: createCancelSchedule({ uow, clock, ids }),
    pauseSchedule: createPauseSchedule({ uow, clock, ids }),
    resumeSchedule: createResumeSchedule({ uow, clock, ids }),
    sendDueSchedules: createSendDueSchedules({ fleets: createPrismaFleetRepository(prisma), scheduleAttempts: createPrismaScheduleAttempts(prisma), uow, clock, ids, hasher: sha256Hasher, sealing }),
    closeHealthSnapshots: createCloseHealthSnapshots({ fleets: createPrismaFleetRepository(prisma), uow: createPrismaSnapshotUnitOfWork(prisma, clock), clock }),
    removeDeletedFleets: createRemoveDeletedFleets({
      fleets: createPrismaFleetRepository(prisma),
      uow: bulkUow,
      clock,
      media: createRemoveFleetMedia({ store: options.mediaStore, mediaFiles: createPrismaMediaFileRepository(prisma) }),
    }),
    endDueMeetings: createEndDueMeetings({ uow, fleets: createPrismaFleetRepository(prisma), meetings: createPrismaMeetingRepository(prisma), clock, ids, hasher: sha256Hasher, sealing }),
    expireJourneyActivity: createExpireJourneyActivity({ uow, clock }),
    installationJourneys: createReadInstallationJourneys({ reads: createPrismaInstallationJourneyReads(prisma), clock }),
    pruneHistory: createPruneHistory({ fleets: createPrismaFleetRepository(prisma), uow: bulkUow, clock, ids, budgetMs: options.pruneBudgetMs }),
    sealStoredPayloads: createSealStoredPayloads({ sealings, uow, clock, ids, hasher: sha256Hasher, sealing, media: { store: options.mediaStore, sealer: aesGcmMediaSealer } }),
    rotateDataKeys: createRotateDataKeys({ sealings, uow, clock, ids, dataKeys: sealing.dataKeys }),
    acknowledgeDelivery: createAcknowledgeDelivery({ uow, clock, ids }),
    acknowledgeMeetingUpTo: createAcknowledgeMeetingUpTo({ uow, clock, ids }),
    acknowledgeUpTo: createAcknowledgeUpTo({ uow, clock, ids }),
    answerPing: createAnswerPing({ uow, clock, ids }),
    pingShip: createPingShip({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    checkInbox: createCheckInbox({ uow }),
    watchWakeups: createWatchWakeups({ uow, wakeStreams }),
    dismissDelivery,
    resendDelivery,
    dismissDeliveryBatch: (caller, input) => deliveryBatchAction(dismissDelivery, { caller, ...input }),
    resendDeliveryBatch: (caller, input) => deliveryBatchAction(resendDelivery, { caller, ...input }),
    markRead: createMarkRead({ uow, clock }),
    markDone: createMarkDone({ uow, clock, ids }),
    replyToMessage: createReplyToMessage({ uow, clock, ids, hasher: sha256Hasher, sealing }),
    readFleetEvents: createReadFleetEvents({ feed: createPrismaFleetEventFeed(prisma), history: createPrismaShipHistory(prisma), readReach }),
    followFleet: createFollowFleet({
      feed: createPrismaFleetEventFeed(prisma),
      history: createPrismaShipHistory(prisma),
      readReach,
    }),
    readShipTimeline: createReadShipTimeline({ history: createPrismaShipHistory(prisma), readReach }),
    readShipMessages: createReadShipMessages({ history: createPrismaShipHistory(prisma), readReach , sealing }),
    readShipOpenQuestions: createReadShipOpenQuestions({ history: createPrismaShipHistory(prisma), readReach }),
    readReportTasks: createReadReportTasks({ history: createPrismaShipHistory(prisma), readReach }),
    readMessage: createReadMessage({ mediaFiles: createPrismaMediaFileRepository(prisma), history: createPrismaShipHistory(prisma), readReach , sealing }),
    readMessageDeliveries: createReadMessageDeliveries({ history: createPrismaShipHistory(prisma), readReach }),
    sentMessage: createReadSentMessage({ history: createPrismaShipHistory(prisma) }),
    readShipWay: createReadShipWay({ history: createPrismaShipHistory(prisma), uow, clock, ids }),
    readNeedsAttention: createReadNeedsAttention({ mediaFiles: createPrismaMediaFileRepository(prisma), history: createPrismaShipHistory(prisma), readReach , sealing }),
    readHealth: createReadHealth({ ...healthReads, clock, readReach, sealings }),
    readStuckCount: createReadStuckCount({ ...healthReads, clock, readReach }),
    readStuck: createReadStuck({ ...healthReads, clock, readReach }),
    readStuckSummary: createReadStuckSummary({ ...healthReads, clock, readReach }),
    readStuckHistory: createReadStuckHistory({ ...healthReads, clock, readReach }),
    readAcknowledged: createReadAcknowledged({ ...healthReads, clock, readReach }),
    readInbox: createReadInbox({ mediaFiles: createPrismaMediaFileRepository(prisma), history: createPrismaShipHistory(prisma), ships: createPrismaShipRepository(prisma), readReach , sealing }),
    readInboxMessage: createReadInboxMessage({ mediaFiles: createPrismaMediaFileRepository(prisma), history: createPrismaShipHistory(prisma), ships: createPrismaShipRepository(prisma), readReach , sealing }),
    readInboxWithdrawals: createReadInboxWithdrawals({ mediaFiles: createPrismaMediaFileRepository(prisma), history: createPrismaShipHistory(prisma), ships: createPrismaShipRepository(prisma), readReach , sealing }),
    countOpenInbox: createCountOpenInbox({ history: createPrismaShipHistory(prisma), ships: createPrismaShipRepository(prisma), readReach }),
    signIn: createSignIn({
      uow,
      accounts: createPrismaOperatorAccountLookup(prisma),
      clock,
      ids,
      ...secrets,
      passwords: argon2idPasswordHasher,
    }),
    signOut: createSignOut({ uow, clock, ids }),
    readAccount: createReadAccount({ uow }),
    readArgoSignIn: createReadArgoSignIn({ uow, clock }),
    // Without the account app's signatures core trusts no account, and argo's own sign-in is the way in.
    setOperatorLogin: createSetOperatorLogin({ uow, clock, ids, accounts: createPrismaOperatorAccountLookup(prisma), passwords: argon2idPasswordHasher, isSelfHosted: options.accountTokenSignatures === undefined }),
    resetOperatorPassword: createResetOperatorPassword({ uow, clock, ids, passwords: argon2idPasswordHasher }),
    endLeasesAfterRestore: createEndLeasesAfterRestore({ uow, clock, ids }),
    authenticate: createAuthenticate({ callers: createPrismaCallers(prisma), hasher: sha256Hasher, clock }),
    authenticateAccount: createAuthenticateAccount({
      signatures: options.accountTokenSignatures ?? NO_ACCOUNT_TOKEN_SIGNATURES,
      cutOffs: accountCutOffs,
      fleets: hostedFleets,
      clock,
    }),
    authenticateInstallation: createAuthenticateInstallation({ fleets: hostedFleets }),
    cutOffAccount: createCutOffAccount({ cutOffs: accountCutOffs, uow, clock, ids }),
    signOutAccount: createSignOutAccount({ uow, clock, ids }),
  };
}
