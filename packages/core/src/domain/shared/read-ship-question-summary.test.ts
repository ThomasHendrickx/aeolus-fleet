import { describe, expect, it } from 'vitest';
import { ANSWER_CONTENT_TYPE, REPLACEMENT_CONTENT_TYPE, type MessageId } from '@aeolus-fleet/common';

import { aQuestion } from '../../../test/support/formatted-message-fixtures.js';
import { historyScenario } from '../../../test/support/history-scenario.js';
import { modelOf, sealFleet } from '../../../test/support/core-fixtures.js';
import { readReachScenario } from '../../../test/support/read-reach-scenario.js';
import { unwrap } from '../../testing/result.js';
import { newKey } from '../../testing/keys.js';

describe('the server summary of open questions', () => {
  it.each([false, true])('counts past one page and distinguishes approvals from ordinary questions (sealed: %s)', async (isSealed) => {
    const scene = await historyScenario();
    if (isSealed) await sealFleet(scene.core, scene.fleetId);
    const questions: MessageId[] = [];
    for (let index = 0; index < 25; index += 1) {
      const question = aQuestion({ id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` });
      const sent = unwrap(await scene.messaging.sendFormattedMessage(scene.scout, { selector: { kind: 'ship', shipId: scene.planner.shipId }, message: { kind: 'question', question }, ...modelOf(scene.scout), idempotencyKey: newKey() }));
      questions.push(sent.messageId);
    }
    const approval = aQuestion({ id: '00000000-0000-4000-8000-000000000026', approval: {
      requestId: '6a0f3c1e-2b4d-4f8a-9e1c-3d5b7f9a1c2e', ship: { id: scene.scout.shipId, name: 'scout' },
      action: { harness: 'claude-code', tool: 'Bash', input: { command: 'npm test' }, cutBytes: 0 }, why: { task: null }, trigger: { kind: 'harness-permission' }, chain: ['scout'],
    } });
    const requested = unwrap(await scene.messaging.sendFormattedMessage(scene.scout, { selector: { kind: 'ship', shipId: scene.planner.shipId }, message: { kind: 'question', question: approval }, ...modelOf(scene.scout), idempotencyKey: newKey() }));

    const summary = unwrap(await scene.history.readShipQuestionSummary(scene.argo, { shipId: scene.scout.shipId }));

    expect(summary).toMatchObject({ questions: { count: 25, oldest: { messageId: questions[0] }, isOneShip: true }, approvals: { count: 1, oldest: { messageId: requested.messageId } } });
  });

  it('excludes answers, withdrawals and replaced questions and keeps the replacement itself', async () => {
    const scene = await historyScenario();
    const selector = { kind: 'ship' as const, shipId: scene.planner.shipId };
    const ask = async (id: string) => unwrap(await scene.messaging.sendFormattedMessage(scene.scout, { selector, message: { kind: 'question', question: aQuestion({ id }) }, ...modelOf(scene.scout), idempotencyKey: newKey() }));
    const answeredId = '00000000-0000-4000-8000-000000000001';
    const withdrawnId = '00000000-0000-4000-8000-000000000002';
    const replacedId = '00000000-0000-4000-8000-000000000003';
    const answered = await ask(answeredId);
    await ask(withdrawnId);
    await ask(replacedId);
    unwrap(await scene.messaging.sendMessage(scene.planner, { selector: { kind: 'ship', shipId: scene.scout.shipId }, contentType: ANSWER_CONTENT_TYPE, payload: JSON.stringify({ questionId: answeredId, option: 2 }), inReplyTo: answered.messageId, ...modelOf(scene.planner), idempotencyKey: newKey() }));
    unwrap(await scene.messaging.sendFormattedMessage(scene.scout, { selector, message: { kind: 'withdrawal', target: { kind: 'question', questionId: withdrawnId } }, ...modelOf(scene.scout), idempotencyKey: newKey() }));
    const replacement = unwrap(await scene.messaging.sendMessage(scene.scout, { selector, contentType: REPLACEMENT_CONTENT_TYPE, payload: JSON.stringify({ questionId: replacedId, question: aQuestion({ id: '00000000-0000-4000-8000-000000000004' }) }), ...modelOf(scene.scout), idempotencyKey: newKey() }));

    const summary = unwrap(await scene.history.readShipQuestionSummary(scene.argo, { shipId: scene.scout.shipId }));

    expect(summary.questions).toMatchObject({ count: 1, oldest: { messageId: replacement.messageId } });
    expect(summary.approvals.count).toBe(0);
  });

  it('counts only questions within the reader’s reach', async () => {
    const fleet = await readReachScenario();
    await fleet.readRulesApply();
    const visible = unwrap(await fleet.messaging.sendFormattedMessage(fleet.far, { selector: { kind: 'ship', shipId: fleet.near.shipId }, message: { kind: 'question', question: aQuestion() }, ...modelOf(fleet.far), idempotencyKey: newKey() }));
    unwrap(await fleet.messaging.sendFormattedMessage(fleet.far, { selector: { kind: 'ship', shipId: fleet.argo.shipId }, message: { kind: 'question', question: aQuestion({ id: '00000000-0000-4000-8000-000000000002' }) }, ...modelOf(fleet.far), idempotencyKey: newKey() }));

    const summary = unwrap(await fleet.history.readShipQuestionSummary(fleet.reader, { shipId: fleet.far.shipId }));

    expect(summary.questions).toMatchObject({ count: 1, oldest: { messageId: visible.messageId } });
  });
});
