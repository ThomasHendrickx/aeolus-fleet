import { createIdGenerator, timelineEntrySchema, type EventType, type TimelineEntry } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { plainText } from '../../../lib/sentence';
import { timelineSentence } from './timeline-sentence';

const newId = createIdGenerator();
const scout = { id: newId('ship'), name: 'scout' };
const planner = { id: newId('ship'), name: 'planner' };
const argo = { id: newId('ship'), name: 'argo' };

function anEntry(type: EventType, overrides: Partial<TimelineEntry> = {}): TimelineEntry {
  return {
    seq: 1,
    id: newId('event'),
    type,
    occurredAt: '2026-10-01T09:00:00.000Z',
    actor: null,
    signedInAccountId: null,
    ship: scout,
    message: null,
    details: {},
    ...overrides,
  };
}

/** The sentence, tone and icon of an entry on scout's page. */
function onScoutsPage(entry: TimelineEntry) {
  const { parts, tone, icon } = timelineSentence(entry, { shipId: scout.id });
  return { sentence: plainText(parts), tone, icon };
}

const fromPlanner = { id: newId('message'), sender: planner, recipient: { kind: 'ship' as const, ship: scout }, contentType: 'text/plain', isPing: false, model: null };
const pingFromArgo = { id: newId('message'), sender: argo, recipient: { kind: 'ship' as const, ship: scout }, contentType: 'application/vnd.aeolus.ping', isPing: true, model: null };
const fromScout = { id: newId('message'), sender: scout, recipient: { kind: 'ship' as const, ship: planner }, contentType: 'text/plain', isPing: false, model: null };

describe('timelineSentence', () => {
  it('shows whether the guard allowed or refused each tool call, with the refusal reason', () => {
    const call = { ...anEntry('ShipReported'), type: 'ToolCallObserved' };
    const allowed = timelineEntrySchema.parse({ ...call, details: { tool: 'Read', outcome: 'allowed' } });
    const refused = timelineEntrySchema.parse({ ...call, details: { tool: 'Write', outcome: 'refused', reason: 'Path outside the allowed directory' } });

    expect(onScoutsPage(allowed).sentence).toBe('Read allowed');
    expect(onScoutsPage(refused).sentence).toBe('Write refused. Path outside the allowed directory');
  });

  it('says the fleet was initialised', () => {
    expect(onScoutsPage(anEntry('FleetInitialised'))).toEqual({ sentence: 'Fleet initialised', tone: 'ended', icon: 'fleet' });
  });

  it('says who commissioned the ship and as what type', () => {
    expect(onScoutsPage(anEntry('ShipCommissioned', { actor: argo, details: { type: 'reviewer' } }))).toEqual({
      sentence: 'Commissioned by argo as reviewer',
      tone: 'ended',
      icon: 'commissioned',
    });
  });

  it('names no one for a ship the system commissioned', () => {
    expect(onScoutsPage(anEntry('ShipCommissioned', { details: { type: 'operator' } })).sentence).toBe(
      'Commissioned as operator',
    );
  });

  it('says a starting prompt was issued', () => {
    expect(onScoutsPage(anEntry('StartingPromptIssued'))).toEqual({
      sentence: 'Starting prompt issued',
      tone: 'ended',
      icon: 'prompt',
    });
  });

  it('says where the claiming session runs: its description when it gave one', () => {
    const claimed = anEntry('ShipClaimed', { details: { location: 'SERVER', locationDescription: 'hetzner-1' } });

    expect(onScoutsPage(claimed)).toEqual({ sentence: 'Claimed by a session on hetzner-1', tone: 'ok', icon: 'claimed' });
  });

  it('says where the claiming session runs: its kind without a description', () => {
    const claimed = anEntry('ShipClaimed', { details: { location: 'DEVICE', locationDescription: null } });

    expect(onScoutsPage(claimed).sentence).toBe('Claimed by a session on Device');
  });

  it.each([
    ['released', 'Released by argo.'],
    ['deregistered', 'Its session deregistered.'],
    ['takenOver', 'Taken over by a new console session.'],
    ['signedOut', 'The operator signed out.'],
    ['passwordReset', 'Its session ended with the operator password reset.'],
    ['accountCutOff', 'Its session ended: the account signed in as argo was cut off.'],
    ['restored', 'Its session ended: the fleet was restored from a backup.'],
  ])('words a lease that ended because it was %s', (reason, sentence) => {
    const ended = anEntry('LeaseRevoked', { actor: argo, details: { reason, returnedDeliveries: 0 } });

    expect(onScoutsPage(ended)).toEqual({ sentence, tone: 'waiting', icon: 'released' });
  });

  it('counts the in-flight deliveries a lease end sent back to pending', () => {
    const one = anEntry('LeaseRevoked', { actor: argo, details: { reason: 'released', returnedDeliveries: 1 } });
    const three = anEntry('LeaseRevoked', { actor: argo, details: { reason: 'released', returnedDeliveries: 3 } });

    expect(onScoutsPage(one).sentence).toBe('Released by argo. 1 in-flight delivery went back to pending.');
    expect(onScoutsPage(three).sentence).toBe('Released by argo. 3 in-flight deliveries went back to pending.');
  });

  it('says the secret was invalidated', () => {
    expect(onScoutsPage(anEntry('CredentialRevoked'))).toEqual({
      sentence: 'Secret invalidated',
      tone: 'ended',
      icon: 'secret',
    });
  });

  it("says argo's email and password were set", () => {
    expect(onScoutsPage(anEntry('OperatorLoginSet'))).toEqual({
      sentence: 'Email and password set',
      tone: 'waiting',
      icon: 'password',
    });
  });

  it('says the operator password was reset', () => {
    expect(onScoutsPage(anEntry('OperatorPasswordReset'))).toEqual({
      sentence: 'Operator password reset',
      tone: 'waiting',
      icon: 'password',
    });
  });

  it("says the fleet's limits changed", () => {
    expect(onScoutsPage(anEntry('FleetLimitsChanged'))).toEqual({ sentence: 'Fleet limits changed', tone: 'ended', icon: 'fleet' });
  });

  it('says the finished history past the retention was pruned', () => {
    expect(onScoutsPage(anEntry('HistoryPruned'))).toEqual({ sentence: 'Finished history past the retention pruned', tone: 'ended', icon: 'fleet' });
  });

  it('says the sealing pass left no payload of the fleet stored plain', () => {
    expect(onScoutsPage(anEntry('FleetPayloadsSealed'))).toEqual({ sentence: 'Every stored payload sealed', tone: 'ended', icon: 'fleet' });
  });

  it('says a new data key of the fleet is current', () => {
    expect(onScoutsPage(anEntry('FleetDataKeyCreated'))).toEqual({ sentence: 'New data key made', tone: 'ended', icon: 'fleet' });
  });

  it('says the fleet moved its data keys to a new company key', () => {
    expect(onScoutsPage(anEntry('FleetCompanyKeyChanged'))).toEqual({ sentence: 'Company key changed', tone: 'ended', icon: 'fleet' });
  });

  it('says the fleet wrapped its data keys to a new recovery key', () => {
    expect(onScoutsPage(anEntry('FleetRecoveryKeyChanged'))).toEqual({ sentence: 'Recovery key changed', tone: 'ended', icon: 'fleet' });
  });

  it('says the company recovered the fleet data keys under a new company key with its recovery key', () => {
    expect(onScoutsPage(anEntry('FleetKeysRecovered'))).toEqual({ sentence: 'Data keys recovered', tone: 'ended', icon: 'fleet' });
  });

  it('says someone started viewing the fleet through the viewer ship', () => {
    expect(onScoutsPage(anEntry('ViewerSessionStarted'))).toEqual({
      sentence: 'Someone started viewing the fleet',
      tone: 'ended',
      icon: 'password',
    });
  });

  it('says a sign-in ticket was issued for the operator', () => {
    expect(onScoutsPage(anEntry('SignInTicketIssued'))).toEqual({
      sentence: 'Sign-in ticket issued',
      tone: 'ended',
      icon: 'password',
    });
  });

  it('says the ship sent a message to a ship', () => {
    expect(onScoutsPage(anEntry('MessageAccepted', { actor: scout, ship: planner, message: fromScout }))).toEqual({
      sentence: 'Sent a message to planner',
      tone: 'ended',
      icon: 'sent',
    });
  });

  it('says the ship sent a message to any ship of a type', () => {
    const toType = { ...fromScout, recipient: { kind: 'type' as const, type: 'reviewer' } };

    expect(onScoutsPage(anEntry('MessageAccepted', { actor: scout, ship: null, message: toType })).sentence).toBe(
      'Sent a message to any ship of type reviewer',
    );
  });

  it('says the ship received a message', () => {
    expect(onScoutsPage(anEntry('MessageAccepted', { actor: planner, message: fromPlanner }))).toEqual({
      sentence: 'Received a message from planner',
      tone: 'ended',
      icon: 'received',
    });
  });

  it('words the same accepted message and its reply from each ship perspective', () => {
    const original = anEntry('MessageAccepted', { actor: planner, ship: scout, message: fromPlanner });
    const reply = anEntry('MessageAccepted', { actor: scout, ship: planner, message: fromScout });

    const onPlanner = { shipId: planner.id };
    const onScout = { shipId: scout.id };

    expect(timelineSentence(original, onPlanner)).toEqual({
      parts: [{ kind: 'text', text: 'Sent a message to ' }, { kind: 'ship', party: scout }],
      tone: 'ended',
      icon: 'sent',
    });
    expect(timelineSentence(original, onScout)).toEqual({
      parts: [{ kind: 'text', text: 'Received a message from ' }, { kind: 'ship', party: planner }],
      tone: 'ended',
      icon: 'received',
    });
    expect(timelineSentence(reply, onScout)).toEqual({
      parts: [{ kind: 'text', text: 'Sent a message to ' }, { kind: 'ship', party: planner }],
      tone: 'ended',
      icon: 'sent',
    });
    expect(timelineSentence(reply, onPlanner)).toEqual({
      parts: [{ kind: 'text', text: 'Received a message from ' }, { kind: 'ship', party: scout }],
      tone: 'ended',
      icon: 'received',
    });
    const delivery = timelineSentence(anEntry('DeliveryReceived', { actor: scout, message: fromPlanner }), onScout);
    expect(plainText(delivery.parts)).toBe('Received a message from planner');
    expect(delivery.parts).toContainEqual({ kind: 'ship', party: planner });
    expect(delivery).toMatchObject({ tone: 'active', icon: 'received' });
  });

  it('says the session is pushed from its first push receive', () => {
    expect(onScoutsPage(anEntry('LeasePushed', { actor: scout }))).toEqual({
      sentence: 'Pushed: its trierarch or plugin watcher receives for its session',
      tone: 'ok',
      icon: 'received',
    });
  });

  it('says the ship received a message by a push receive, and received it again', () => {
    expect(onScoutsPage(anEntry('DeliveryReceived', { actor: scout, message: fromPlanner }))).toEqual({
      sentence: 'Received a message from planner',
      tone: 'active',
      icon: 'received',
    });
    expect(onScoutsPage(anEntry('DeliveryReceived', { actor: scout, message: fromPlanner, details: { again: true } })).sentence).toBe(
      'Received again a message from planner',
    );
  });

  it('says the ship took a message it claimed', () => {
    expect(onScoutsPage(anEntry('DeliveryHanded', { actor: scout, message: fromPlanner }))).toEqual({
      sentence: 'Took a message from planner',
      tone: 'active',
      icon: 'received',
    });
  });

  it('names another ship that took a message', () => {
    const reviewer = { id: newId('ship'), name: 'reviewer-02' };

    expect(onScoutsPage(anEntry('DeliveryHanded', { actor: reviewer, message: fromScout })).sentence).toBe(
      'reviewer-02 took a message from scout',
    );
  });

  it('says the ship acknowledged a message', () => {
    expect(onScoutsPage(anEntry('DeliveryAcknowledged', { actor: scout, message: fromPlanner }))).toEqual({
      sentence: 'Acknowledged a message from planner',
      tone: 'ok',
      icon: 'acknowledged',
    });
  });

  it('says the ship took a confirmed message once more after its turn died', () => {
    expect(onScoutsPage(anEntry('DeliveryHanded', { actor: scout, message: fromPlanner, details: { onceMore: true } })).sentence).toBe(
      'Took once more a message from planner',
    );
  });

  it('says the ship handled a message: the turn that took it ended by itself', () => {
    expect(onScoutsPage(anEntry('DeliveryHandled', { actor: scout, message: fromPlanner }))).toEqual({
      sentence: 'Handled a message from planner',
      tone: 'ok',
      icon: 'acknowledged',
    });
  });

  it('says a message was not handled: its turn died twice', () => {
    expect(onScoutsPage(anEntry('DeliveryNotHandled', { actor: scout, message: fromPlanner }))).toEqual({
      sentence: 'A message from planner was not handled: its turn died twice',
      tone: 'attention',
      icon: 'undeliverable',
    });
  });

  it('says a message is overdue, by the clock that ran out, and that argo was told', () => {
    const overdue = (details: Record<string, string | number>) => onScoutsPage(anEntry('DeliveryOverdue', { actor: null, message: fromPlanner, details })).sentence;
    expect(onScoutsPage(anEntry('DeliveryOverdue', { actor: null, message: fromPlanner, details: { clock: 'notConfirmed', minutes: 10 } }))).toEqual({
      sentence: 'A message from planner is overdue: handed, not confirmed for 10 min, argo told',
      tone: 'attention',
      icon: 'undeliverable',
    });
    expect(overdue({ clock: 'idle', minutes: 10 })).toBe('A message from planner is overdue: waiting 10 min while its session is idle, argo told');
    expect(overdue({ clock: 'busy', minutes: 60 })).toBe('A message from planner is overdue: waiting 60 min while its session is busy, argo told');
  });

  it("says the session's turn started or ended, as its hooks reported it", () => {
    expect(onScoutsPage(anEntry('TurnReported', { actor: scout, details: { turn: 'busy' } }))).toEqual({
      sentence: 'Turn started: busy',
      tone: 'active',
      icon: 'reported',
    });
    expect(onScoutsPage(anEntry('TurnReported', { actor: scout, details: { turn: 'idle' } }))).toEqual({
      sentence: 'Turn ended: idle',
      tone: 'ended',
      icon: 'reported',
    });
  });

  it('says argo pinged the ship, on its page', () => {
    expect(onScoutsPage(anEntry('MessageAccepted', { actor: argo, ship: scout, message: pingFromArgo }))).toEqual({
      sentence: 'Pinged by argo',
      tone: 'ended',
      icon: 'received',
    });
  });

  it("says argo pinged the ship, on argo's page", () => {
    const { parts } = timelineSentence(anEntry('MessageAccepted', { actor: argo, ship: scout, message: pingFromArgo }), { shipId: argo.id });

    expect(plainText(parts)).toBe('Pinged scout');
  });

  it('says the ship took the ping', () => {
    expect(onScoutsPage(anEntry('DeliveryHanded', { actor: scout, message: pingFromArgo })).sentence).toBe(
      'Took a ping from argo',
    );
  });

  it('says the ship answered the ping with pong', () => {
    expect(
      onScoutsPage(anEntry('DeliveryAcknowledged', { actor: scout, message: pingFromArgo, details: { answer: 'pong' } })),
    ).toEqual({ sentence: 'Answered a ping from argo with pong', tone: 'ok', icon: 'acknowledged' });
  });

  it("says on argo's page that the ship answered its ping with pong", () => {
    const entry = anEntry('DeliveryAcknowledged', { actor: scout, message: pingFromArgo, details: { answer: 'pong' } });

    expect(plainText(timelineSentence(entry, { shipId: argo.id }).parts)).toBe('scout answered a ping from argo with pong');
  });

  it('says the ship acknowledged a ping without pong', () => {
    expect(onScoutsPage(anEntry('DeliveryAcknowledged', { actor: scout, message: pingFromArgo })).sentence).toBe(
      'Acknowledged a ping from argo',
    );
  });

  it('says a ping went back to pending', () => {
    expect(onScoutsPage(anEntry('DeliveryReturned', { message: pingFromArgo })).sentence).toBe(
      'A ping from argo went back to pending',
    );
  });

  it('says what the crew reported, with its note, its tone by the state', () => {
    expect(onScoutsPage(anEntry('ShipReported', { actor: scout, details: { state: 'blocked', note: 'waiting for review' } }))).toEqual({
      sentence: 'Reported blocked: waiting for review',
      tone: 'waiting',
      icon: 'reported',
    });
  });

  it('says the crew stated what its ship is and offers, with the version and how many capabilities', () => {
    expect(onScoutsPage(anEntry('StatementSet', { actor: scout, details: { version: 2, capabilities: 3 } }))).toEqual({
      sentence: 'Stated what it is and offers: 3 capabilities, version 2',
      tone: 'ended',
      icon: 'reported',
    });
  });

  it('says what the crew reported without a note', () => {
    expect(onScoutsPage(anEntry('ShipReported', { actor: scout, details: { state: 'working', note: null } }))).toMatchObject({
      sentence: 'Reported working',
      tone: 'active',
    });
  });

  it('says a message went back to pending', () => {
    expect(onScoutsPage(anEntry('DeliveryReturned', { message: fromPlanner }))).toEqual({
      sentence: 'A message from planner went back to pending',
      tone: 'waiting',
      icon: 'returned',
    });
  });

  it('says a message became undeliverable', () => {
    expect(onScoutsPage(anEntry('DeliveryUndeliverable', { actor: scout, message: fromPlanner }))).toEqual({
      sentence: 'A message from planner became undeliverable',
      tone: 'attention',
      icon: 'undeliverable',
    });
  });

  it('says who retired the ship and how many deliveries that abandoned', () => {
    expect(onScoutsPage(anEntry('ShipRetired', { actor: argo, details: { abandonedDeliveries: 2 } }))).toEqual({
      sentence: 'Retired by argo. 2 deliveries abandoned.',
      tone: 'ended',
      icon: 'retired',
    });
    expect(onScoutsPage(anEntry('ShipRetired', { actor: argo, details: { abandonedDeliveries: 0 } })).sentence).toBe(
      'Retired by argo.',
    );
  });

  it('says a message was abandoned', () => {
    expect(onScoutsPage(anEntry('DeliveryAbandoned', { actor: argo, message: fromPlanner }))).toEqual({
      sentence: 'A message from planner was abandoned',
      tone: 'ended',
      icon: 'abandoned',
    });
  });

  it('says what a ship was renamed from and to, and by whom', () => {
    expect(onScoutsPage(anEntry('ShipRenamed', { actor: argo, details: { from: 'lookout', to: 'scout' } }))).toEqual({
      sentence: 'Renamed from lookout to scout by argo',
      tone: 'ended',
      icon: 'renamed',
    });
  });

  it('says who requested a crew for the ship, and who removed the request', () => {
    expect(onScoutsPage(anEntry('CrewRequested', { actor: argo, details: { settingsVersion: 1 } }))).toEqual({
      sentence: 'Crew requested by argo',
      tone: 'waiting',
      icon: 'claimed',
    });
    expect(onScoutsPage(anEntry('CrewRequestRemoved', { actor: argo }))).toEqual({
      sentence: 'Crew request removed by argo',
      tone: 'ended',
      icon: 'released',
    });
  });

  it('says why the crew request can not be placed, and who said so', () => {
    expect(onScoutsPage(anEntry('CrewRequestExplained', { actor: argo, details: { reason: 'no room' } }))).toEqual({
      sentence: 'Crew request can not be placed: no room by argo',
      tone: 'waiting',
      icon: 'reported',
    });
  });

  it('says the crew request was given back, why, and by which trierarch (#382)', () => {
    expect(onScoutsPage(anEntry('CrewRequestGivenBack', { actor: argo, details: { reason: 'mac-mini: claude-code 2.1.293 refused claude-opus-5-5' } }))).toEqual({
      sentence: 'Crew request given back: mac-mini: claude-code 2.1.293 refused claude-opus-5-5 by argo',
      tone: 'waiting',
      icon: 'released',
    });
  });

  it('says a kept worktree was asked to be cleared, how its trierarch confirmed it, or that the request went with the trierarch (decision 0032)', () => {
    expect(onScoutsPage(anEntry('WorktreeClearRequested', { actor: argo, details: { worktreeShipId: argo.id, repository: 'aeolus-fleet' } }))).toEqual({
      sentence: 'Clearing of the kept aeolus-fleet worktree requested by argo',
      tone: 'waiting',
      icon: 'reported',
    });
    expect(onScoutsPage(anEntry('WorktreeCleared', { actor: argo, details: { worktreeShipId: argo.id, repository: 'aeolus-fleet', outcome: 'removed' } }))).toEqual({
      sentence: 'Kept aeolus-fleet worktree cleared by argo',
      tone: 'ended',
      icon: 'retired',
    });
    expect(onScoutsPage(anEntry('WorktreeCleared', { actor: argo, details: { worktreeShipId: argo.id, repository: 'aeolus-fleet', outcome: 'not-kept' } }))).toMatchObject({
      sentence: 'Kept aeolus-fleet worktree cleared (none was kept) by argo',
    });
    expect(onScoutsPage(anEntry('WorktreeClearRemoved', { actor: argo, details: { worktreeShipId: argo.id, repository: 'aeolus-fleet' } }))).toEqual({
      sentence: 'Clearing of the kept aeolus-fleet worktree dropped by argo',
      tone: 'ended',
      icon: 'released',
    });
  });

  it('says who assigned the crew request, and how the trierarch says the crew stands', () => {
    expect(onScoutsPage(anEntry('CrewAssigned', { actor: argo, details: { assignedTo: argo.id } }))).toEqual({
      sentence: 'Crew request assigned by argo',
      tone: 'waiting',
      icon: 'claimed',
    });
    expect(onScoutsPage(anEntry('CrewStatusChanged', { actor: argo, details: { status: 'running' } }))).toEqual({
      sentence: 'Crew running by argo',
      tone: 'active',
      icon: 'reported',
    });
    expect(onScoutsPage(anEntry('CrewStatusChanged', { actor: argo, details: { status: 'crashed' } }))).toMatchObject({ tone: 'attention' });
  });

  it('says the network rules were set, how many and at which version, and by whom', () => {
    expect(onScoutsPage(anEntry('NetworkRulesSet', { actor: argo, details: { version: 2, rules: 3 } }))).toEqual({
      sentence: 'Network rules set: 3 rules, version 2 by argo',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('says the network rules were cleared, back to all-to-all', () => {
    expect(onScoutsPage(anEntry('NetworkRulesSet', { actor: argo, details: { version: 3, rules: null } }))).toEqual({
      sentence: 'Network rules cleared: every ship reaches every ship, version 3 by argo',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('says a ship declared network rules, how many, and by whom', () => {
    expect(onScoutsPage(anEntry('NetworkRulesDeclared', { actor: argo, details: { rules: 2 } }))).toEqual({
      sentence: 'Network rules declared: 2 rules by argo',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('says a draft of the network rules was saved, how many rules and against which version', () => {
    expect(onScoutsPage(anEntry('NetworkRulesDraftSaved', { actor: argo, details: { rules: 2, savedAgainstVersion: 3 } }))).toEqual({
      sentence: 'Network rules draft saved: 2 rules, against version 3 by argo',
      tone: 'ended',
      icon: 'fleet',
    });
    expect(onScoutsPage(anEntry('NetworkRulesDraftSaved', { actor: argo, details: { rules: null, savedAgainstVersion: 3 } })).sentence).toBe(
      'Network rules draft saved: every ship reaches every ship, against version 3 by argo',
    );
  });

  it('says the draft of the network rules was discarded', () => {
    expect(onScoutsPage(anEntry('NetworkRulesDraftDiscarded', { actor: argo, details: {} }))).toEqual({ sentence: 'Network rules draft discarded by argo', tone: 'ended', icon: 'fleet' });
  });

  it('says declared network rules were withdrawn', () => {
    expect(onScoutsPage(anEntry('NetworkRulesDeclared', { actor: argo, details: { rules: 0 } }))).toEqual({
      sentence: 'Declared network rules withdrawn by argo',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('says a plugin declared its namespace and how many scopes (decision 0046)', () => {
    expect(onScoutsPage(anEntry('ScopesDeclared', { actor: scout, details: { namespace: 'squadrons', scopes: 2 } }))).toEqual({
      sentence: 'Scopes declared: namespace squadrons, 2 scopes by scout',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('says what scopes a ship was granted and revoked, and by whom (decision 0046)', () => {
    expect(onScoutsPage(anEntry('ScopesChanged', { actor: argo, details: { added: 'fleet:read squadrons:form', removed: 'labels:define' } }))).toEqual({
      sentence: 'Scopes changed: granted fleet:read squadrons:form, revoked labels:define by argo',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('says only what changed', () => {
    expect(onScoutsPage(anEntry('ScopesChanged', { actor: argo, details: { added: 'fleet:read', removed: '' } })).sentence).toBe('Scopes changed: granted fleet:read by argo');
    expect(onScoutsPage(anEntry('ScopesChanged', { actor: argo, details: { added: '', removed: 'squadrons:form' } })).sentence).toBe('Scopes changed: revoked squadrons:form by argo');
  });

  it('says which of the fleet\'s scopes was defined, described or removed, and by whom (design gateway-scopes, 4.1)', () => {
    expect(onScoutsPage(anEntry('ScopeDefined', { actor: argo, details: { scope: 'crm:read-leads' } })).sentence).toBe('Scope crm:read-leads defined by argo');
    expect(onScoutsPage(anEntry('ScopeDescribed', { actor: argo, details: { scope: 'crm:read-leads' } })).sentence).toBe('Scope crm:read-leads described by argo');
    expect(onScoutsPage(anEntry('ScopeRemoved', { actor: argo, details: { scope: 'crm:read-leads' } })).sentence).toBe('Scope crm:read-leads removed by argo');
  });

  it('says one scope in the singular', () => {
    expect(onScoutsPage(anEntry('ScopesDeclared', { actor: scout, details: { namespace: 'squadrons', scopes: 1 } })).sentence).toBe('Scopes declared: namespace squadrons, 1 scope by scout');
  });

  it('says a networking plugin registered, what happens while it is unavailable, at which version', () => {
    expect(onScoutsPage(anEntry('NetworkPluginRegistered', { actor: argo, details: { version: 4, whileUnavailable: 'keep-latest', notRespondingAfterSeconds: 120 } }))).toEqual({
      sentence: 'Networking plugin registered: while unavailable keep-latest, version 4 by argo',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('says argo connected the ship as a plugin, which reads every ship', () => {
    expect(onScoutsPage(anEntry('PluginConnected', { actor: argo, details: {} }))).toEqual({ sentence: 'Connected as a plugin: reads every ship by argo', tone: 'ended', icon: 'fleet' });
  });

  it('says the ship is no longer a connected plugin, and why', () => {
    expect(onScoutsPage(anEntry('PluginDisconnected', { actor: argo, details: { why: 'released' } })).sentence).toBe('No longer a connected plugin: released by argo');
  });

  it('shows plugin read failure and recovery with the actor who recorded them', () => {
    expect(onScoutsPage(anEntry('PluginReadFailed', { actor: argo }))).toEqual({
      sentence: 'Plugin read failed by argo', tone: 'attention', icon: 'fleet',
    });
    expect(onScoutsPage(anEntry('PluginReadRecovered', { actor: scout }))).toEqual({
      sentence: 'Plugin read recovered by scout', tone: 'ended', icon: 'fleet',
    });
  });

  it('says the watch raised an alert on the ship, and what parted (decision 0071)', () => {
    expect(onScoutsPage(anEntry('AlertRaised', { actor: argo, details: { alertId: 'alt_x', signal: 'delivery-unacknowledged', occurrenceKey: 'dlv_x' } }))).toEqual({
      sentence: 'Alert raised: delivery unacknowledged by argo',
      tone: 'attention',
      icon: 'undeliverable',
    });
  });

  it('says an alert on the ship cleared, by the watch or as the ship retired (decision 0071)', () => {
    expect(onScoutsPage(anEntry('AlertCleared', { actor: argo, details: { alertId: 'alt_x', signal: 'ping-unanswered', why: 'cleared' } }))).toEqual({
      sentence: 'Alert cleared: ping unanswered by argo',
      tone: 'ended',
      icon: 'acknowledged',
    });
    expect(onScoutsPage(anEntry('AlertCleared', { actor: argo, details: { alertId: 'alt_x', signal: 'ping-unanswered', why: 'retired' } })).sentence).toBe('Alert cleared: ping unanswered, the ship retired');
  });

  it('says who set expectations on the ship, or cleared them (decision 0071)', () => {
    expect(onScoutsPage(anEntry('ExpectationsSet', { actor: argo, details: { reportChangesWithin: 60, taskDoneBy: '2026-10-31T18:00:00.000Z' } }))).toEqual({
      sentence: 'Expectations set by argo',
      tone: 'ended',
      icon: 'reported',
    });
    expect(onScoutsPage(anEntry('ExpectationsSet', { actor: argo, details: { reportChangesWithin: null, taskDoneBy: null } })).sentence).toBe('Expectations cleared by argo');
  });

  it('says how many verified facts a writer set about the ship, and who', () => {
    expect(onScoutsPage(anEntry('VerifiedFactsSet', { actor: argo, details: { facts: 2 } }))).toEqual({ sentence: 'Verified facts set: 2 by argo', tone: 'ended', icon: 'reported' });
  });

  it('says the verified facts of a writer about the ship went, as the ship or the writer retired', () => {
    expect(onScoutsPage(anEntry('VerifiedFactsRemoved', { actor: argo, details: { writerKind: 'ship', writer: 'shp_x', facts: 2, why: 'writerRetired' } }))).toEqual({
      sentence: 'Verified facts removed: 2, their writer retired',
      tone: 'ended',
      icon: 'reported',
    });
    expect(onScoutsPage(anEntry('VerifiedFactsRemoved', { actor: argo, details: { writerKind: 'account', writer: 'acc-mathilde', facts: 1, why: 'shipRetired' } })).sentence).toBe(
      'Verified facts removed: 1, the ship retired',
    );
  });

  it('says a writer withdrew its verified facts about the ship when it set none', () => {
    expect(onScoutsPage(anEntry('VerifiedFactsSet', { actor: argo, details: { facts: 0 } })).sentence).toBe('Verified facts withdrawn by argo');
  });

  it('says the networking plugin unregistered, back to all-to-all', () => {
    expect(onScoutsPage(anEntry('NetworkPluginUnregistered', { actor: argo, details: { version: 5 } }))).toEqual({
      sentence: 'Networking plugin unregistered: every ship reaches every ship, version 5 by argo',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('says the networking plugin turned open off for a verb, and the version', () => {
    expect(onScoutsPage(anEntry('BuiltInRuleChanged', { actor: argo, details: { rule: 'open', verb: 'send', isOn: false, version: 6 } }))).toEqual({
      sentence: 'Built-in rule open for send turned off, version 6 by argo',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('says argo turned the viewer reading on', () => {
    expect(onScoutsPage(anEntry('BuiltInRuleChanged', { actor: argo, details: { rule: 'viewerRead', isOn: true, version: 7 } }))).toEqual({
      sentence: 'Built-in rule viewer read turned on, version 7 by argo',
      tone: 'ended',
      icon: 'fleet',
    });
  });

  it('names the label its owner deleted', () => {
    expect(onScoutsPage(anEntry('LabelDeleted', { actor: argo, details: { key: 'os' } }))).toEqual({
      sentence: 'Label os deleted',
      tone: 'ended',
      icon: 'retired',
    });
  });

  it('names the label its owner defined, changed or retired, with its values', () => {
    expect(onScoutsPage(anEntry('LabelDefined', { actor: argo, details: { key: 'os', values: 'macos,linux' } }))).toEqual({
      sentence: 'Label os defined: macos, linux',
      tone: 'ended',
      icon: 'reported',
    });
    expect(onScoutsPage(anEntry('LabelValuesChanged', { actor: argo, details: { key: 'os', values: 'macos' } }))).toEqual({
      sentence: 'Label os values changed: macos',
      tone: 'ended',
      icon: 'reported',
    });
    expect(onScoutsPage(anEntry('LabelRetired', { actor: argo, details: { key: 'os' } }))).toEqual({
      sentence: 'Label os retired',
      tone: 'ended',
      icon: 'retired',
    });
  });

  it('says how a ship got its owner at commission (decision 0045)', () => {
    expect(onScoutsPage(anEntry('OwnerSet', { actor: argo, details: { ownerShipId: 'shp_argo', how: 'argoByDefault' } }))).toEqual({
      sentence: 'Owner set: argo by default',
      tone: 'ended',
      icon: 'commissioned',
    });
    expect(onScoutsPage(anEntry('OwnerSet', { actor: argo, details: { ownerShipId: 'shp_thomas', how: 'inherited' } }))).toEqual({
      sentence: "Owner set: its commissioner's owner",
      tone: 'ended',
      icon: 'commissioned',
    });
    expect(onScoutsPage(anEntry('OwnerSet', { actor: { id: newId('ship'), name: 'gateway' }, details: { ownerShipId: 'shp_thomas', how: 'named' } }))).toEqual({
      sentence: 'Owner set: named by gateway',
      tone: 'ended',
      icon: 'commissioned',
    });
  });

  it('says a ship changed owner by argo', () => {
    expect(onScoutsPage(anEntry('OwnerChanged', { actor: argo, details: { why: 'setByArgo' } }))).toEqual({
      sentence: 'Owner changed by argo',
      tone: 'ended',
      icon: 'renamed',
    });
  });

  it.each([planner, argo])('names and links the new owner $name when the previous owner retired', (owner) => {
    // Given a retirement transfer, caused by a different ship from the new owner.
    const entry = anEntry('OwnerChanged', { actor: scout, details: { why: 'ownerRetired', toShipId: owner.id } });
    const names = new Map([[owner.id, owner.name]]);

    // When its timeline sentence is shown.
    const sentence = timelineSentence(entry, { shipId: scout.id, ownerNames: names });

    // Then the actual new owner is named and links to its ship page.
    expect({ sentence: plainText(sentence.parts), tone: sentence.tone, icon: sentence.icon }).toEqual({
      sentence: `Owner retired: ${owner.name} owns it now`,
      tone: 'ended',
      icon: 'renamed',
    });
    expect(sentence.parts).toEqual([
      { kind: 'text', text: 'Owner retired: ' },
      { kind: 'ship', party: owner, href: `/ships/${owner.id}` },
      { kind: 'text', text: ' owns it now' },
    ]);
  });

  it('keeps the new owner linked by id while its name is unavailable', () => {
    // Given a retirement transfer whose owner name has not been read.
    const entry = anEntry('OwnerChanged', { details: { why: 'ownerRetired', toShipId: planner.id } });

    // When the timeline is shown before the name arrives or after a lookup failure.
    const { parts } = timelineSentence(entry, { shipId: scout.id });

    // Then it identifies the recorded owner rather than inventing argo.
    expect(parts).toContainEqual({ kind: 'ship', party: { id: planner.id, name: planner.id }, href: `/ships/${planner.id}` });
  });

  it('says which label and value a ship was given or lost, and by whom', () => {
    expect(onScoutsPage(anEntry('LabelAssigned', { actor: argo, details: { key: 'os', value: 'macos' } }))).toEqual({
      sentence: 'Labelled os=macos by argo',
      tone: 'ended',
      icon: 'reported',
    });
    expect(onScoutsPage(anEntry('LabelUnassigned', { actor: argo, details: { key: 'os', value: 'macos' } }))).toEqual({
      sentence: 'Label os=macos removed by argo',
      tone: 'ended',
      icon: 'reported',
    });
  });

  it('says who dismissed an undeliverable message', () => {
    expect(onScoutsPage(anEntry('DeliveryDismissed', { actor: argo, message: fromPlanner }))).toEqual({
      sentence: 'A message from planner was dismissed by argo',
      tone: 'ended',
      icon: 'dismissed',
    });
  });

  it('says a session ended because the ship was retired', () => {
    expect(onScoutsPage(anEntry('LeaseRevoked', { actor: argo, details: { reason: 'retired', returnedDeliveries: 0 } })).sentence).toBe(
      'Its session ended: the ship was retired.',
    );
  });

  it('keeps each ship as its own part, so it renders as a ShipName', () => {
    const { parts } = timelineSentence(anEntry('MessageAccepted', { actor: planner, message: fromPlanner }), { shipId: scout.id });

    expect(parts).toEqual([
      { kind: 'text', text: 'Received a message from ' },
      { kind: 'ship', party: planner },
    ]);
  });

  it('says the ship opened a meeting, and of how many ships (decision 0061)', () => {
    expect(onScoutsPage(anEntry('MeetingOpened', { actor: scout, details: { meetingId: newId('meeting'), participants: 3 } }))).toEqual({
      sentence: 'Opened a meeting of 3 ships',
      tone: 'ok',
      icon: 'sent',
    });
  });

  it('says the ship joined a meeting, and who added it (decision 0061)', () => {
    expect(onScoutsPage(anEntry('ParticipantAdded', { actor: planner, details: { meetingId: newId('meeting') } }))).toEqual({
      sentence: 'Joined a meeting, added by planner',
      tone: 'ok',
      icon: 'received',
    });
  });

  it.each<{ type: EventType; sentence: string; actor: typeof scout; details: Record<string, string>; icon: string }>([
    { type: 'MicRequested', sentence: 'Requested the mic in a meeting', actor: scout, details: {}, icon: 'sent' },
    { type: 'MicRequestWithdrawn', sentence: 'Withdrew its mic request in a meeting', actor: scout, details: {}, icon: 'sent' },
    { type: 'MicGiven', sentence: 'Got the mic in a meeting, given by planner', actor: planner, details: { pattern: 'moderator' }, icon: 'received' },
    { type: 'MicGiven', sentence: 'Got the mic in a meeting, first in line', actor: planner, details: { pattern: 'fifo' }, icon: 'received' },
    { type: 'MicReleased', sentence: 'Released the mic in a meeting', actor: scout, details: {}, icon: 'sent' },
    { type: 'MicTaken', sentence: 'Lost the mic in a meeting, taken by planner', actor: planner, details: {}, icon: 'received' },
    { type: 'MicPatternSet', sentence: "Set a meeting's mic to first in line", actor: scout, details: { pattern: 'fifo' }, icon: 'sent' },
    { type: 'MicPatternSet', sentence: "Set a meeting's mic to the moderator's pick", actor: scout, details: { pattern: 'moderator' }, icon: 'sent' },
    { type: 'ParticipantLeft', sentence: 'Left a meeting', actor: scout, details: {}, icon: 'sent' },
    { type: 'ParticipantRejoined', sentence: 'Rejoined a meeting', actor: scout, details: {}, icon: 'sent' },
    { type: 'ParticipantRevoked', sentence: 'Taken off a meeting, by planner', actor: planner, details: {}, icon: 'received' },
    { type: 'OwnershipTransferred', sentence: 'Got the ownership of a meeting, from planner', actor: planner, details: {}, icon: 'received' },
    { type: 'ModeratorNamed', sentence: 'Became the moderator of a meeting, named by planner', actor: planner, details: {}, icon: 'received' },
    { type: 'MeetingReadUpTo', sentence: 'Marked a meeting read up to a contribution', actor: scout, details: {}, icon: 'received' },
    { type: 'MeetingEnded', sentence: 'Ended a meeting', actor: scout, details: {}, icon: 'sent' },
  ])('says $type as "$sentence" (decision 0061)', ({ type, sentence, actor, details, icon }) => {
    expect(onScoutsPage(anEntry(type, { actor, details: { meetingId: newId('meeting'), ...details } }))).toEqual({ sentence, tone: 'ok', icon });
  });

  it.each<{ type: EventType; sentence: string; actor: typeof scout; details: Record<string, string>; tone: string; icon: string }>([
    { type: 'ScheduleCreated', sentence: 'Scheduled a message', actor: scout, details: {}, tone: 'ok', icon: 'sent' },
    { type: 'ScheduleCancelled', sentence: 'Cancelled a scheduled message', actor: scout, details: { reason: 'ship' }, tone: 'ended', icon: 'released' },
    { type: 'ScheduleCancelled', sentence: 'A scheduled message was cancelled by planner', actor: planner, details: { reason: 'manager' }, tone: 'ended', icon: 'released' },
    { type: 'ScheduleCancelled', sentence: 'A scheduled message was cancelled as the ship retired', actor: planner, details: { reason: 'retired' }, tone: 'ended', icon: 'released' },
    { type: 'ScheduledSendRefused', sentence: 'A scheduled send was refused: NOT_REACHABLE', actor: scout, details: { code: 'NOT_REACHABLE' }, tone: 'waiting', icon: 'undeliverable' },
    { type: 'ScheduledSendMissed', sentence: 'A scheduled send time was missed', actor: scout, details: { sendTime: '2026-10-25T10:00:00.000Z', strategy: 'skip' }, tone: 'waiting', icon: 'undeliverable' },
    { type: 'SchedulePaused', sentence: 'A scheduled message paused after a refused send', actor: scout, details: { reason: 'refused' }, tone: 'waiting', icon: 'reported' },
    { type: 'SchedulePaused', sentence: 'Paused a scheduled message', actor: scout, details: { reason: 'ship' }, tone: 'waiting', icon: 'reported' },
    { type: 'SchedulePaused', sentence: 'A scheduled message was paused by planner', actor: planner, details: { reason: 'manager' }, tone: 'waiting', icon: 'reported' },
    { type: 'ScheduleResumed', sentence: 'Resumed a scheduled message', actor: scout, details: {}, tone: 'ok', icon: 'sent' },
    { type: 'ScheduleEnded', sentence: 'A scheduled message ended', actor: scout, details: {}, tone: 'ended', icon: 'sent' },
  ])('says $type as "$sentence" (decision 0062)', ({ type, sentence, actor, details, tone, icon }) => {
    expect(onScoutsPage(anEntry(type, { actor, details: { scheduleId: newId('schedule'), ...details } }))).toEqual({ sentence, tone, icon });
  });
});

it.each<{ type: EventType; sentence: string }>([
  { type: 'CallOpened', sentence: 'Opened a call in a meeting' },
  { type: 'CallAnswered', sentence: 'Answered a call in a meeting' },
  { type: 'CallClosed', sentence: 'Closed a call in a meeting' },
])('words the meeting event $type', ({ type, sentence }) => {
  // Given a recorded call event on this ship's timeline.
  const entry = anEntry(type);
  // When the timeline formats it.
  const result = onScoutsPage(entry);
  // Then it names the change in meeting language.
  expect(result).toEqual({ sentence, tone: 'ok', icon: 'sent' });
});
