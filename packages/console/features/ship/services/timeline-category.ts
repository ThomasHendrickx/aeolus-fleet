import type { EventType } from '@aeolus-fleet/common';

/**
 * The kinds the Timeline's Show filter offers (docs/design/ship-page, view 2),
 * in the order its menu lists them. Every event has one: its type decides.
 */
export const TIMELINE_CATEGORIES = [
  { key: 'messages', label: 'Messages' },
  { key: 'turns', label: 'Turns' },
  { key: 'tools', label: 'Tool calls' },
  { key: 'deliveries', label: 'Deliveries' },
  { key: 'crew', label: 'Crew' },
  { key: 'setup', label: 'Setup changes' },
  { key: 'alerts', label: 'Alerts' },
] as const;

export type TimelineCategory = (typeof TIMELINE_CATEGORIES)[number]['key'];

/**
 * The kind of an event: what a ship said, scheduled or put as a media file
 * for a message to name is a message; what its
 * session did, a turn or a tool call; what happened to a delivery; who crews
 * it and how; and what changed about the ship or its fleet, a setup change.
 */
export function timelineCategoryOf(type: EventType): TimelineCategory {
  switch (type) {
    case 'MessageAccepted':
    case 'OutsideCallDelegationGranted':
    case 'OutsideCallDelegationRevoked':
    case 'OutsideCallRegistered':
    case 'ConfirmationSendKeySealed':
    case 'OutsideConfirmationWithdrawn':
    case 'OutsideConfirmationAnswered':
    case 'MeetingOpened':
    case 'CallOpened':
    case 'CallAnswered':
    case 'CallClosed':
    case 'ParticipantAdded':
    case 'MicRequested':
    case 'MicRequestWithdrawn':
    case 'MicGiven':
    case 'MicReleased':
    case 'MicTaken':
    case 'MicPatternSet':
    case 'ParticipantLeft':
    case 'ParticipantRejoined':
    case 'ParticipantRevoked':
    case 'OwnershipTransferred':
    case 'ModeratorNamed':
    case 'MeetingEnded':
    case 'MeetingReadUpTo':
    case 'ScheduleCreated':
    case 'ScheduleCancelled':
    case 'ScheduledSendRefused':
    case 'ScheduledSendMissed':
    case 'SchedulePaused':
    case 'ScheduleResumed':
    case 'ScheduleEnded':
    case 'MediaStored':
      return 'messages';
    case 'TurnReported':
    case 'ShipReported':
      return 'turns';
    case 'ToolCallObserved':
      return 'tools';
    case 'LeasePushed':
    case 'DeliveryReceived':
    case 'DeliveryHanded':
    case 'DeliveryAcknowledged':
    case 'DeliveryHandled':
    case 'DeliveryNotHandled':
    case 'DeliveryOverdue':
    case 'DeliveryUndeliverable':
    case 'DeliveryReturned':
    case 'DeliveryAbandoned':
    case 'DeliveryDismissed':
      return 'deliveries';
    case 'ShipClaimed':
    case 'LeaseRevoked':
    case 'CredentialRevoked':
    case 'StartingPromptIssued':
    case 'CrewRequested':
    case 'CrewRequestRemoved':
    case 'CrewAssigned':
    case 'CrewStatusChanged':
    case 'CrewRequestExplained':
    case 'CrewRequestGivenBack':
    case 'WorktreeClearRequested':
    case 'WorktreeCleared':
    case 'WorktreeClearRemoved':
      return 'crew';
    case 'AlertRaised':
    case 'AlertCleared':
      return 'alerts';
    case 'FleetInitialised':
    case 'ShipCommissioned':
    case 'OwnerSet':
    case 'OwnerChanged':
    case 'OperatorPasswordReset':
    case 'OperatorLoginSet':
    case 'ShipRetired':
    case 'ShipRenamed':
    case 'StatementSet':
    case 'SignInTicketIssued':
    case 'FleetLimitsChanged':
    case 'ViewerSessionStarted':
    case 'LabelDefined':
    case 'LabelValuesChanged':
    case 'LabelRetired':
    case 'LabelAssigned':
    case 'LabelUnassigned':
    case 'LabelDeleted':
    case 'NetworkRulesSet':
    case 'NetworkRulesDeclared':
    case 'NetworkRulesDraftSaved':
    case 'NetworkRulesDraftDiscarded':
    case 'NetworkPluginRegistered':
    case 'NetworkPluginUnregistered':
    case 'BuiltInRuleChanged':
    case 'ScopesDeclared':
    case 'ScopesChanged':
    case 'CommissionApproved':
    case 'CommissionApprovalWithdrawn':
    case 'ScopeDefined':
    case 'ScopeDescribed':
    case 'ScopeRemoved':
    case 'PluginConnected':
    case 'PluginDisconnected':
    case 'PluginReadFailed':
    case 'PluginReadRecovered':
    case 'VerifiedFactsSet':
    case 'VerifiedFactsRemoved':
    case 'HistoryPruned':
    case 'MediaRemoved':
    case 'FleetSealingTurnedOn':
    case 'FleetPayloadsSealed':
    case 'FleetKeyUnavailable':
    case 'FleetKeyAvailable':
    case 'FleetDataKeyCreated':
    case 'FleetCompanyKeyChanged':
    case 'FleetRecoveryKeyChanged':
    case 'FleetKeysRecovered':
    case 'FeatureFlagTurnedOn':
    case 'FeatureFlagTurnedOff':
    case 'ExpectationsSet':
      return 'setup';
  }
}
