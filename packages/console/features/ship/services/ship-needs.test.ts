import { idSchema } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { HANDED_OVERDUE_WAY, minutesAgo, NOTHING_WAITING_WAY, NOW, PLANNER, BUILDER } from '../../../lib/fixtures/ship-page.fixtures';
import type { MessageCardContent, ShipMessageCard } from '../../../lib/ship-message-card';
import { openQuestionsOf, shipNeedsOf, type OpenQuestion } from './ship-needs';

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

  it('says more questions wait than the page read holds, and then names no ship: the rest may wait for another', () => {
    // Given the first page of its open questions, 20, all for planner, and more that follow
    const questions = Array.from({ length: 20 }, (_, index) => aQuestion({ messageId: messageId(`q${String(index).padStart(3, '0')}`), askedAt: minutesAgo(31 - index) }));

    const needs = shipNeedsOf({ way: undefined, openQuestions: questions, hasMoreOpenQuestions: true, openApprovals: 0, now: NOW });

    expect(needs).toEqual([{ kind: 'openQuestions', text: '20+ questions waiting · 31 min', target: { kind: 'message', messageId: messageId('q000') } }]);
  });

  it('shows deliveries, then questions, then approvals', () => {
    const needs = shipNeedsOf({ way: HANDED_OVERDUE_WAY, openQuestions: [aQuestion({})], openApprovals: 1, now: NOW });

    expect(needs.map(({ kind }) => kind)).toEqual(['pendingDeliveries', 'openQuestions', 'openApprovals']);
  });
});

describe('the open questions of a ship, as its header counts them', () => {
  const asked = { messageId: messageId('q001'), questionId: '0b9f6f0e-3a54-4c9e-9a53-2f5f0f0d7a11', asked: PLANNER, askedAt: minutesAgo(31) };
  const question = (isApproval: boolean): MessageCardContent => ({ kind: 'question', question: { id: asked.questionId, title: 'Ship it?', context: '', options: [], pick: null, isApproval, replaces: null } });
  const cardOf = (content: MessageCardContent): ShipMessageCard => ({ id: asked.messageId, sender: BUILDER, recipient: { kind: 'ship', ship: PLANNER }, inReplyTo: null, sentAt: asked.askedAt, model: null, delivery: null, sealing: 'plain', content });

  it('are the questions the fleet answers for it, each with the ship it asked and when', () => {
    expect(openQuestionsOf([asked], new Map([[asked.messageId, cardOf(question(false))]]))).toEqual([{ messageId: asked.messageId, to: PLANNER, askedAt: asked.askedAt, isApproval: false }]);
  });

  it('tell an approval request by its card', () => {
    expect(openQuestionsOf([asked], new Map([[asked.messageId, cardOf(question(true))]]))).toMatchObject([{ isApproval: true }]);
  });

  it('count a question whose card is not read as a question', () => {
    expect(openQuestionsOf([asked], new Map())).toMatchObject([{ messageId: asked.messageId, isApproval: false }]);
    expect(openQuestionsOf([asked], new Map([[asked.messageId, cardOf({ kind: 'unreadable' })]]))).toMatchObject([{ isApproval: false }]);
  });
});
