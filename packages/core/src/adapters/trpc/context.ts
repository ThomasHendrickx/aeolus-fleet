import type { AdvanceOutsideConfirmation } from '../../domain/messaging/advance-outside-confirmation.js';
import type { ChangeOutsideCallDelegation } from '../../domain/messaging/change-outside-call-delegation.js';
import type { WithdrawOutsideConfirmation } from '../../domain/messaging/withdraw-outside-confirmation.js';
import type { SendOutsideConfirmation } from '../../domain/messaging/send-outside-confirmation.js';
import type { ResolveConfirmationSend } from '../../domain/messaging/resolve-confirmation-send.js';
import type { RegisterOutsideCall } from '../../domain/messaging/register-outside-call.js';
import type { FetchMedia } from '../../domain/messaging/fetch-media.js';
import type { AcknowledgeMeetingUpTo } from '../../domain/messaging/acknowledge-meeting-up-to.js';
import type { CloseCall } from '../../domain/messaging/close-call.js';
import type { OpenCall } from '../../domain/messaging/open-call.js';
import type { Lookup } from '../../domain/registry/lookup.js';
import type { SendReach } from '../../domain/registry/send-reach.js';
import type { createReadInstallationJourneys } from '../../domain/registry/read-installation-journeys.js';
import type { CallPlugin } from '../../domain/registry/call-plugin.js';
import type { ApproveCommission } from '../../domain/registry/approve-commission.js';
import type { WithdrawCommissionApproval } from '../../domain/registry/withdraw-commission-approval.js';
import type { FleetId, SystemVersionOutput } from '@aeolus-fleet/common';

import type { Authenticate } from '../../domain/identity/authenticate.js';
import type { AuthenticateAccount } from '../../domain/identity/authenticate-account.js';
import type { AuthenticateInstallation } from '../../domain/identity/authenticate-installation.js';
import type { CutOffAccount } from '../../domain/identity/cut-off-account.js';
import type { SignOutAccount } from '../../domain/identity/sign-out-account.js';
import type { ReadAccount } from '../../domain/identity/read-account.js';
import type { ReadArgoSignIn } from '../../domain/identity/read-argo-sign-in.js';
import type { SetOperatorLogin } from '../../domain/identity/set-operator-login.js';
import type { SignIn } from '../../domain/identity/sign-in.js';
import type { SignOut } from '../../domain/identity/sign-out.js';
import type { AcknowledgeDelivery } from '../../domain/messaging/acknowledge-delivery.js';
import type { AnswerPing } from '../../domain/messaging/answer-ping.js';
import type { CheckInbox } from '../../domain/messaging/check-inbox.js';
import type { WatchWakeups } from '../../domain/messaging/watch-wakeups.js';
import type { DismissDelivery } from '../../domain/messaging/dismiss-delivery.js';
import type { DeliveryBatchAction } from '../../domain/messaging/delivery-batch-action.js';
import type { MarkDone } from '../../domain/messaging/mark-done.js';
import type { MarkRead } from '../../domain/messaging/mark-read.js';
import type { HandOverDelivery } from '../../domain/messaging/hand-over-delivery.js';
import type { ReadDelivery } from '../../domain/messaging/read-delivery.js';
import type { AcknowledgeUpTo } from '../../domain/messaging/acknowledge-up-to.js';
import type { ReadExchange } from '../../domain/messaging/read-exchange.js';
import type { ReadExchanges } from '../../domain/messaging/read-exchanges.js';
import type { ReadRecord } from '../../domain/messaging/read-record.js';
import type { ReportHandled } from '../../domain/messaging/report-handled.js';
import type { ReportNotHandled } from '../../domain/messaging/report-not-handled.js';
import type { PushReceiveDeliveries } from '../../domain/messaging/push-receive-deliveries.js';
import type { ReceiveDeliveries } from '../../domain/messaging/receive-deliveries.js';
import type { ReceiveReply } from '../../domain/messaging/receive-reply.js';
import type { ReplyToMessage } from '../../domain/messaging/reply-to-message.js';
import type { PingShip } from '../../domain/messaging/ping-ship.js';
import type { ResendDelivery } from '../../domain/messaging/resend-delivery.js';
import type { SendMessage } from '../../domain/messaging/send-message.js';
import type { PutMedia } from '../../domain/messaging/put-media.js';
import type { SendFormattedMessage } from '../../domain/messaging/send-formatted-message.js';
import type { OpenMeeting } from '../../domain/messaging/open-meeting.js';
import type { ScheduleMessage } from '../../domain/messaging/schedule-message.js';
import type { ListSchedules } from '../../domain/messaging/list-schedules.js';
import type { ReadSchedule } from '../../domain/messaging/read-schedule.js';
import type { CancelSchedule } from '../../domain/messaging/cancel-schedule.js';
import type { PauseSchedule } from '../../domain/messaging/pause-schedule.js';
import type { ResumeSchedule } from '../../domain/messaging/resume-schedule.js';
import type { ReadMeeting } from '../../domain/messaging/read-meeting.js';
import type { ListMeetings } from '../../domain/messaging/list-meetings.js';
import type { ChangeMic } from '../../domain/messaging/change-mic.js';
import type { ChangeMeeting } from '../../domain/messaging/change-meeting.js';
import type { AddToMeeting } from '../../domain/messaging/add-to-meeting.js';
import type { ClaimShip } from '../../domain/registry/claim-ship.js';
import type { IssueSignInTicket } from '../../domain/identity/issue-sign-in-ticket.js';
import type { RedeemSignInTicket } from '../../domain/identity/redeem-sign-in-ticket.js';
import type { GetFleetLimits } from '../../domain/registry/get-fleet-limits.js';
import type { DismissNotice } from '../../domain/identity/dismiss-notice.js';
import type { GetGuide } from '../../domain/identity/get-guide.js';
import type { GetNotices } from '../../domain/identity/get-notices.js';
import type { ReadGuide } from '../../domain/identity/read-guide.js';
import type { ReadNotices } from '../../domain/identity/read-notices.js';
import type { RecordGuideProgress } from '../../domain/identity/record-guide-progress.js';
import type { SetGuide } from '../../domain/identity/set-guide.js';
import type { SetNotices } from '../../domain/identity/set-notices.js';
import type { GetInstallationSettings } from '../../domain/registry/get-installation-settings.js';
import type { SetFleetLimits } from '../../domain/registry/set-fleet-limits.js';
import type { SetInstallationSettings } from '../../domain/registry/set-installation-settings.js';
import type { ReadFleetLimits } from '../../domain/shared/read-fleet-limits.js';
import type { CommissionShip } from '../../domain/registry/commission-ship.js';
import type { CreateFleet } from '../../domain/registry/create-fleet.js';
import type { DeleteFleet } from '../../domain/registry/delete-fleet.js';
import type { GetInstallationFleet } from '../../domain/registry/get-installation-fleet.js';
import type { ListInstallationFleets } from '../../domain/registry/list-installation-fleets.js';
import type { Deregister } from '../../domain/registry/deregister.js';
import type { GetShip } from '../../domain/registry/get-ship.js';
import type { ReadListedShip } from '../../domain/registry/read-listed-ship.js';
import type { CountShips } from '../../domain/registry/count-ships.js';
import type { ReadHarbour } from '../../domain/registry/read-harbour.js';
import type { ListShipTypes } from '../../domain/registry/list-ship-types.js';
import type { ReadOnBehalf } from '../../domain/registry/read-on-behalf.js';
import type { GetStartingPrompt } from '../../domain/registry/get-starting-prompt.js';
import type { ListFleet } from '../../domain/registry/list-fleet.js';
import type { RecrewShip } from '../../domain/registry/recrew-ship.js';
import type { ReleaseShip } from '../../domain/registry/release-ship.js';
import type { SetOwner } from '../../domain/registry/set-owner.js';
import type { CheckManage } from '../../domain/registry/check-manage.js';
import type { SetVerifiedFacts } from '../../domain/registry/set-verified-facts.js';
import type { RecordPluginRead } from '../../domain/registry/record-plugin-read.js';
import type { SetExpectations } from '../../domain/registry/set-expectations.js';
import type { ReadOpenAlerts } from '../../domain/registry/read-open-alerts.js';
import type { RaiseAlert } from '../../domain/registry/raise-alert.js';
import type { ClearAlert } from '../../domain/registry/clear-alert.js';
import type { RenameShip } from '../../domain/registry/rename-ship.js';
import type { RetireShip } from '../../domain/registry/retire-ship.js';
import type { Report } from '../../domain/registry/report.js';
import type { SetStatement } from '../../domain/registry/set-statement.js';
import type { Discover } from '../../domain/registry/discover.js';
import type { ReportTurn } from '../../domain/registry/report-turn.js';
import type { Whoami } from '../../domain/registry/whoami.js';
import type { IsDirectChild } from '../../domain/registry/is-direct-child.js';
import type { ReadLastNamedOwner } from '../../domain/registry/read-last-named-owner.js';
import type { ReadReportLog } from '../../domain/registry/report-log.js';
import type { RequestCrew } from '../../domain/registry/request-crew.js';
import type { RemoveCrewRequest } from '../../domain/registry/remove-crew-request.js';
import type { AssignCrew } from '../../domain/registry/assign-crew.js';
import type { ReportCrewStatus } from '../../domain/registry/report-crew-status.js';
import type { ReportActivity } from '../../domain/registry/report-activity.js';
import type { ConfirmCrewRelease } from '../../domain/registry/confirm-crew-release.js';
import type { GiveBack } from '../../domain/registry/give-back-crew-request.js';
import type { ReadAssignedCrewRequests } from '../../domain/registry/read-assigned-crew-requests.js';
import type { ConfirmWorktreeCleared } from '../../domain/registry/confirm-worktree-cleared.js';
import type { ReadClearRequests } from '../../domain/registry/read-clear-requests.js';
import type { RequestWorktreeClear } from '../../domain/registry/request-worktree-clear.js';
import type { ExplainCrewRequest } from '../../domain/registry/explain-crew-request.js';
import type { Ping } from '../../domain/shared/ping.js';
import type { ReadFleetEvents } from '../../domain/shared/read-fleet-events.js';
import type { AssignLabel } from '../../domain/registry/assign-label.js';
import type { DeclareNetworkRules } from '../../domain/registry/declare-network-rules.js';
import type { ChangeLabelValues } from '../../domain/registry/change-label-values.js';
import type { DeclareScopes } from '../../domain/registry/declare-scopes.js';
import type { DefineScope } from '../../domain/registry/define-scope.js';
import type { DescribeScope } from '../../domain/registry/describe-scope.js';
import type { RemoveScope } from '../../domain/registry/remove-scope.js';
import type { GrantScopes } from '../../domain/registry/grant-scopes.js';
import type { DefineLabel } from '../../domain/registry/define-label.js';
import type { ExplainReach } from '../../domain/registry/explain-reach.js';
import type { ReadDeclaredNetworkRules } from '../../domain/registry/read-declared-network-rules.js';
import type { ReadReachRefusals } from '../../domain/registry/read-reach-refusals.js';
import type { ApplyNetworkRules } from '../../domain/registry/apply-network-rules.js';
import type { DiscardNetworkRulesDraft } from '../../domain/registry/discard-network-rules-draft.js';
import type { ReadNetworkRules } from '../../domain/registry/read-network-rules.js';
import type { ExportNetworkRules } from '../../domain/registry/export-network-rules.js';
import type { CheckNetworkRulesFile } from '../../domain/registry/check-network-rules-file.js';
import type { ImportNetworkRules } from '../../domain/registry/import-network-rules.js';
import type { ReadNetworkRulesDraftChanges } from '../../domain/registry/read-network-rules-draft-changes.js';
import type { SaveNetworkRulesDraft } from '../../domain/registry/save-network-rules-draft.js';
import type { ReadBuiltInRules } from '../../domain/registry/read-built-in-rules.js';
import type { SetBuiltInRule } from '../../domain/registry/set-built-in-rule.js';
import type { DeleteLabel } from '../../domain/registry/delete-label.js';
import type { FindLabelValue } from '../../domain/registry/find-label-value.js';
import type { ListLabels } from '../../domain/registry/list-labels.js';
import type { ListScopes } from '../../domain/registry/list-scopes.js';
import type { UnassignLabel } from '../../domain/registry/unassign-label.js';
import type { FollowFleet } from '../../domain/shared/follow-fleet.js';
import type { ReadInbox } from '../../domain/shared/read-inbox.js';
import type { CountOpenInbox } from '../../domain/shared/count-open-inbox.js';
import type { ReadInboxMessage } from '../../domain/shared/read-inbox-message.js';
import type { ReadInboxWithdrawals } from '../../domain/shared/read-inbox-withdrawals.js';
import type { ReadReportTasks } from '../../domain/shared/read-report-tasks.js';
import type { ReadMessage } from '../../domain/shared/read-message.js';
import type { ReadMessageDeliveries } from '../../domain/shared/read-message-deliveries.js';
import type { ReadSentMessage } from '../../domain/shared/read-sent-message.js';
import type { ReadNeedsAttention } from '../../domain/shared/read-needs-attention.js';
import type { ReadFleetName } from '../../domain/registry/read-fleet-name.js';
import type { EffectiveScopes } from '../../domain/registry/effective-scopes.js';
import type { ReadFeatureFlags } from '../../domain/registry/read-feature-flags.js';
import type { SetFeatureFlag } from '../../domain/registry/set-feature-flag.js';
import type { ReadAcknowledged } from '../../domain/shared/read-acknowledged.js';
import type { ReadHealth } from '../../domain/shared/read-health.js';
import type { ReadStuckCount } from '../../domain/shared/read-stuck-count.js';
import type { ReadStuckHistory } from '../../domain/shared/read-stuck-history.js';
import type { ReadStuck } from '../../domain/shared/read-stuck.js';
import type { ReadStuckSummary } from '../../domain/shared/read-stuck-summary.js';
import type { ReadShipWay } from '../../domain/shared/read-ship-way.js';
import type { ReadShipMessages } from '../../domain/shared/read-ship-messages.js';
import type { ReadShipOpenQuestions } from '../../domain/shared/read-ship-open-questions.js';
import type { ReadShipTimeline } from '../../domain/shared/read-ship-timeline.js';
import type { TurnOnSealing } from '../../domain/messaging/turn-on-sealing.js';
import type { ChangeCompanyKey } from '../../domain/messaging/change-company-key.js';
import type { ChangeRecoveryKey } from '../../domain/messaging/change-recovery-key.js';
import type { ReadSealing } from '../../domain/messaging/read-sealing.js';
import type { ReadRecoverySet } from '../../domain/messaging/read-recovery-set.js';
import type { RecoverKeys } from '../../domain/messaging/recover-keys.js';

/** The use cases procedures can call. Wired once at startup. */
export interface UseCases {
  installationJourneys: ReturnType<typeof createReadInstallationJourneys>;
  ping: Ping;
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
  authenticate: Authenticate;
  authenticateAccount: AuthenticateAccount;
  authenticateInstallation: AuthenticateInstallation;
  cutOffAccount: CutOffAccount;
  signOutAccount: SignOutAccount;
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
  turnOnSealing: TurnOnSealing;
  changeCompanyKey: ChangeCompanyKey;
  changeRecoveryKey: ChangeRecoveryKey;
  readSealing: ReadSealing;
  readRecoverySet: ReadRecoverySet;
  recoverKeys: RecoverKeys;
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
  reportLog: ReadReportLog;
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
  deregister: Deregister;
  sendMessage: SendMessage;
  putMedia: PutMedia;
  fetchMedia: FetchMedia;
  sendFormattedMessage: SendFormattedMessage;
  registerOutsideCall: RegisterOutsideCall;
  changeOutsideCallDelegation: ChangeOutsideCallDelegation;
  sendOutsideConfirmation: SendOutsideConfirmation;
  resolveOutsideConfirmation: ResolveConfirmationSend;
  advanceOutsideConfirmation: AdvanceOutsideConfirmation;
  withdrawOutsideConfirmation: WithdrawOutsideConfirmation;
  openCall: OpenCall;
  closeCall: CloseCall;
  openMeeting: OpenMeeting;
  scheduleMessage: ScheduleMessage;
  listSchedules: ListSchedules;
  readSchedule: ReadSchedule;
  cancelSchedule: CancelSchedule;
  pauseSchedule: PauseSchedule;
  resumeSchedule: ResumeSchedule;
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
  createFleet: CreateFleet;
  deleteFleet: DeleteFleet;
  listInstallationFleets: ListInstallationFleets;
  getInstallationFleet: GetInstallationFleet;
  readFeatureFlags: ReadFeatureFlags;
  scopesOf: EffectiveScopes;
  setFeatureFlag: SetFeatureFlag;
  issueSignInTicket: IssueSignInTicket;
  redeemSignInTicket: RedeemSignInTicket;
  getInstallationSettings: GetInstallationSettings;
  setInstallationSettings: SetInstallationSettings;
  getFleetLimits: GetFleetLimits;
  readFleetName: ReadFleetName;
  setFleetLimits: SetFleetLimits;
  readFleetLimits: ReadFleetLimits;
}

/** What the request carried to say who it is. Neither is trusted until a use case checks it. */
export interface RequestCredentials {
  /** A crew token from `Authorization: Bearer`. */
  bearer?: string;
  /** A console session token from the session cookie. */
  sessionToken?: string;
  /** The ship a plugin reads on behalf of, as the `Aeolus-On-Behalf-Of` header named it (decision 0034). */
  onBehalfOf?: string;
  /** An account token the account app signed, from the `Aeolus-Account-Token` header; a bearer crew token beside it names the ship that presented it (decision 0058). */
  accountToken?: string;
  /** An account token from the console's account token cookie: an account signed in to the console (accounts design, F1). */
  accountTokenCookie?: string;
  /** The fleet the installation acts in, from the `Aeolus-Fleet` header, beside the installation token (decision 0057); tRPC only. */
  fleet?: string;
}

/** Writes the console session cookie on the response. */
export interface SessionCookie {
  set(token: string, expiresAt: Date): void;
  clear(): void;
  /** Keeps an account's token in its cookie until the token ends. */
  setAccountToken(token: string, endsAt: Date): void;
  clearAccountToken(): void;
}

/** Wakes a live subscription when its fleet has committed events. */
export interface FleetEventWatches {
  watch(fleetId: FleetId): {
    /** True when woken; false when the subscription ended or the server stops. */
    next(signal: AbortSignal): Promise<boolean>;
    stop(): void;
  };
}

/**
 * The installation token (docs/architecture.md, "Installation"): the one the
 * server is configured with, none when the installation procedures are off,
 * and the one the request presented in x-aeolus-installation-token.
 */
export interface InstallationCredential {
  configured: string | undefined;
  presented: string | undefined;
}

/** Where a procedure writes what the server must keep a record of, such as a deleted fleet, and at debug what finds a fault, such as the step a read waits on. */
export interface ProcedureLog {
  info(details: Record<string, unknown>, message: string): void;
  debug(details: Record<string, unknown>, message: string): void;
}

export interface Context {
  useCases: UseCases;
  installation: InstallationCredential;
  log: ProcedureLog;
  /** Where ships reach the fleet, the public URL: what starting prompts and crew lines carry. */
  fleetUrl: string;
  /** The versions the server process runs and its database's latest migration (null when unknown or before the first). */
  readVersion: () => Promise<SystemVersionOutput>;
  fleetEvents: FleetEventWatches;
  credentials: RequestCredentials;
  /**
   * Whether the door takes the console session: `/trpc` does. The doors for
   * ships (REST, MCP) take the crew token alone, so a refusal there names only
   * the crew token; a ship has no console to sign in to.
   */
  canUseConsoleSession: boolean;
  sessionCookie: SessionCookie;
  /** The User-Agent header the request carried, if any: what a console sign-in names its device by. */
  userAgent: string | undefined;
  /** The Origin header the request carried, if any. A browser sends one with every POST. */
  origin: string | undefined;
  /** The console's origin: the only one state-changing console calls may come from. */
  consoleOrigin: string;
  /** Who is asking, for rate limits: the client address. */
  clientKey: string;
  /** This request's own id: a server failure answers with it, and its log line carries it. */
  requestId: string;
  /** Counts sign-in attempts per client; false when over the limit. */
  takeSignInAttempt: (clientKey: string) => boolean;
  /** When a client over the sign-in limit may try again. */
  signInRetryAt: (clientKey: string) => Date;
  /**
   * Failed register attempts per client, apart from sign-in attempts: only a
   * wrong ship id or secret counts, never a successful claim (ADR 0015).
   */
  registerFailures: {
    hasRoom(clientKey: string): boolean;
    count(clientKey: string): void;
  };
}
