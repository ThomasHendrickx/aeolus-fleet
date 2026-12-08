import { idSchema } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { HANDED_OVERDUE_WAY, minutesAgo, NOTHING_WAITING_WAY, NOW, PLANNER, BUILDER } from '../../../lib/fixtures/ship-page.fixtures';
import { shipNeedsOf } from './ship-needs';
import type { OpenQuestion } from './timeline-stream';

const messageId = (suffix: string) => idSchema('message').parse(`msg_01j8zd2vqzr3a9w6m2v5n7${suffix}`);

function aQuestion(over: Partial<OpenQuestion>): OpenQuestion {
  return { messageId: messageId('q001'), to: PLANNER, askedAt: minutesAgo(31), isApproval: false, ...over };
}

describe('the chips of a ship’s header', () => {
  it('shows nothing while nothing waits', () => {
    expect(shipNeedsOf({ way: NOTHING_WAITING_WAY, openQuestions: [], openApprovals: 0, now: NOW })).toEqual([]);
  });

  it('counts its pending deliveries, with how long the oldest waits, and jumps to that message', () => {
    // Given three deliveries waiting, the oldest handed 12 minutes ago
    const needs = shipNeedsOf({ way: HANDED_OVERDUE_WAY, openQuestions: [], openApprovals: 0, now: NOW });

    expect(needs).toEqual([{ kind: 'pendingDeliveries', text: '3 deliveries pending · 12 min', target: { kind: 'message', messageId: HANDED_OVERDUE_WAY.oldest?.messageId } }]);
  });

  it('counts the questions it asked that wait, names whom they wait for, and jumps to the oldest', () => {
    const needs = shipNeedsOf({ way: undefined, openQuestions: [aQuestion({})], openApprovals: 0, now: NOW });

    expect(needs).toEqual([{ kind: 'openQuestions', text: '1 question waiting for planner · 31 min', target: { kind: 'message', messageId: messageId('q001') } }]);
  });

  it('names no ship when its questions wait for several', () => {
    const questions = [aQuestion({}), aQuestion({ messageId: messageId('q002'), to: BUILDER, askedAt: minutesAgo(5) })];

    expect(shipNeedsOf({ way: undefined, openQuestions: questions, openApprovals: 0, now: NOW })[0]?.text).toBe('2 questions waiting · 31 min');
  });

  it('counts its open approvals and jumps to the request once the Timeline shows it', () => {
    const request = aQuestion({ messageId: messageId('ap01'), isApproval: true });

    const needs = shipNeedsOf({ way: undefined, openQuestions: [request], openApprovals: 1, now: NOW });

    // An approval request is not counted as a question too
    expect(needs).toEqual([{ kind: 'openApprovals', text: '1 approval open', target: { kind: 'message', messageId: messageId('ap01') } }]);
  });

  it('counts the approval requests that wait for a ship crewed by hand, which has no crew request to count them', () => {
    // Given two approval requests the ship asked its owner, and no count from a trierarch
    const requests = [aQuestion({ messageId: messageId('ap01'), isApproval: true }), aQuestion({ messageId: messageId('ap02'), isApproval: true, askedAt: minutesAgo(4) })];

    const needs = shipNeedsOf({ way: undefined, openQuestions: requests, openApprovals: 0, now: NOW });

    // Then they show as approvals, and jump to the oldest
    expect(needs).toEqual([{ kind: 'openApprovals', text: '2 approvals open', target: { kind: 'message', messageId: messageId('ap01') } }]);
  });

  it('jumps to the Setup tab for approvals whose request the Timeline has not loaded', () => {
    expect(shipNeedsOf({ way: undefined, openQuestions: [], openApprovals: 2, now: NOW })).toEqual([{ kind: 'openApprovals', text: '2 approvals open', target: { kind: 'setup' } }]);
  });

  it('shows deliveries, then questions, then approvals', () => {
    const needs = shipNeedsOf({ way: HANDED_OVERDUE_WAY, openQuestions: [aQuestion({})], openApprovals: 1, now: NOW });

    expect(needs.map(({ kind }) => kind)).toEqual(['pendingDeliveries', 'openQuestions', 'openApprovals']);
  });
});
