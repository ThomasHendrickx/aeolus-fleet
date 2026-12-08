import { ANSWER_CONTENT_TYPE, createIdGenerator, type MessageId } from '@aeolus-fleet/common';
import { beforeEach, describe, expect, it } from 'vitest';

import { modelOf } from '../../../test/support/core-fixtures.js';
import { aQuestion } from '../../../test/support/formatted-message-fixtures.js';
import { historyScenario, type HistoryScenario } from '../../../test/support/history-scenario.js';
import { readReachScenario, type ReadReachScenario } from '../../../test/support/read-reach-scenario.js';
import { newKey } from '../../testing/keys.js';
import { unwrap } from '../../testing/result.js';
import type { ShipCaller } from './caller.js';

const newId = createIdGenerator();
const uuid = (digit: number) => `${String(digit).repeat(8)}-${String(digit).repeat(4)}-4${String(digit).repeat(3)}-8${String(digit).repeat(3)}-${String(digit).repeat(12)}`;

type Scene = Pick<HistoryScenario, 'core' | 'messaging'>;

/** One ship asks another a question: the message that asks it, and when. */
async function ask(scene: Scene, asked: { from: ShipCaller; of: ShipCaller; questionId: string }): Promise<{ messageId: MessageId; at: Date }> {
  scene.core.clock.advance(1_000);
  const { messageId } = unwrap(
    await scene.messaging.sendFormattedMessage(asked.from, {
      selector: { kind: 'ship', shipId: asked.of.shipId },
      message: { kind: 'question', question: aQuestion({ id: asked.questionId }) },
      ...modelOf(asked.from),
      idempotencyKey: newKey(),
    }),
  );
  return { messageId, at: scene.core.clock.now() };
}

/** The asked ship answers the question, in reply to the message that asked it. */
async function answer(scene: Scene, answered: { by: ShipCaller; to: ShipCaller; question: MessageId; questionId: string }): Promise<void> {
  scene.core.clock.advance(1_000);
  unwrap(
    await scene.messaging.sendMessage(answered.by, {
      selector: { kind: 'ship', shipId: answered.to.shipId },
      payload: JSON.stringify({ questionId: answered.questionId, option: 2 }),
      contentType: ANSWER_CONTENT_TYPE,
      inReplyTo: answered.question,
      ...modelOf(answered.by),
      idempotencyKey: newKey(),
    }),
  );
}

describe("reading a ship's open questions", () => {
  let scene: HistoryScenario;

  beforeEach(async () => {
    scene = await historyScenario();
  });

  const openOf = async (shipId = scene.scout.shipId) => unwrap(await scene.history.readShipOpenQuestions(scene.argo, { shipId }));

  it('gives the questions it asked that wait for an answer, oldest first, each with the ship it asked and when', async () => {
    // Given scout asked planner, then lookout, and neither answered
    const first = await ask(scene, { from: scene.scout, of: scene.planner, questionId: uuid(1) });
    const second = await ask(scene, { from: scene.scout, of: scene.lookout, questionId: uuid(2) });

    // When its open questions are read
    const open = await openOf();

    // Then both wait, the older first
    expect(open).toEqual({
      items: [
        { messageId: first.messageId, questionId: uuid(1), asked: { id: scene.planner.shipId, name: 'planner' }, askedAt: first.at },
        { messageId: second.messageId, questionId: uuid(2), asked: { id: scene.lookout.shipId, name: 'lookout' }, askedAt: second.at },
      ],
      nextCursor: null,
    });
  });

  it('leaves out a question the asked ship answered and one the ship withdrew', async () => {
    // Given scout asked planner three questions
    const answered = await ask(scene, { from: scene.scout, of: scene.planner, questionId: uuid(1) });
    await ask(scene, { from: scene.scout, of: scene.planner, questionId: uuid(2) });
    const waiting = await ask(scene, { from: scene.scout, of: scene.planner, questionId: uuid(3) });
    // And planner answered the first, and scout withdrew the second
    await answer(scene, { by: scene.planner, to: scene.scout, question: answered.messageId, questionId: uuid(1) });
    unwrap(
      await scene.messaging.sendFormattedMessage(scene.scout, {
        selector: { kind: 'ship', shipId: scene.planner.shipId },
        message: { kind: 'withdrawal', target: { kind: 'question', questionId: uuid(2) } },
        ...modelOf(scene.scout),
        idempotencyKey: newKey(),
      }),
    );

    const open = await openOf();

    // Then only the third waits
    expect(open.items.map(({ messageId }) => messageId)).toEqual([waiting.messageId]);
  });

  it('still gives a question it asked however many messages it sent since', async () => {
    // Given scout asked planner, then sent more messages than a page of its timeline holds
    const asked = await ask(scene, { from: scene.scout, of: scene.planner, questionId: uuid(1) });
    for (let sent = 0; sent < 25; sent += 1) {
      await scene.send(scene.scout, { to: { kind: 'ship', shipId: scene.lookout.shipId } });
    }

    const open = await openOf();

    expect(open.items.map(({ messageId }) => messageId)).toEqual([asked.messageId]);
  });

  it('gives no question of another ship, and none the ship was asked', async () => {
    await ask(scene, { from: scene.planner, of: scene.scout, questionId: uuid(1) });
    await ask(scene, { from: scene.planner, of: scene.lookout, questionId: uuid(2) });

    await expect(openOf()).resolves.toEqual({ items: [], nextCursor: null });
  });

  it('pages them: a page holds its limit, and the next starts after its cursor', async () => {
    const first = await ask(scene, { from: scene.scout, of: scene.planner, questionId: uuid(1) });
    const second = await ask(scene, { from: scene.scout, of: scene.planner, questionId: uuid(2) });
    const third = await ask(scene, { from: scene.scout, of: scene.planner, questionId: uuid(3) });

    const page = unwrap(await scene.history.readShipOpenQuestions(scene.argo, { shipId: scene.scout.shipId, limit: 2 }));
    const next = unwrap(await scene.history.readShipOpenQuestions(scene.argo, { shipId: scene.scout.shipId, limit: 2, cursor: second.messageId }));

    expect([page.items.map(({ messageId }) => messageId), page.nextCursor]).toEqual([[first.messageId, second.messageId], second.messageId]);
    expect([next.items.map(({ messageId }) => messageId), next.nextCursor]).toEqual([[third.messageId], null]);
  });

  it('refuses a ship the fleet does not have', async () => {
    await expect(scene.history.readShipOpenQuestions(scene.argo, { shipId: newId('ship') })).resolves.toMatchObject({ isOk: false, error: { kind: 'SHIP_NOT_FOUND' } });
  });
});

describe("reading a ship's open questions within read reach (decision 0034)", () => {
  let fleet: ReadReachScenario;

  beforeEach(async () => {
    fleet = await readReachScenario();
    await fleet.readRulesApply();
  });

  it('gives only the questions the caller reads, through the ship or the ship it asked', async () => {
    // Given far, which reader does not read, asked near, which it reads, and argo, which it does not
    const ofNear = await ask(fleet, { from: fleet.far, of: fleet.near, questionId: uuid(1) });
    await ask(fleet, { from: fleet.far, of: fleet.argo, questionId: uuid(2) });

    const open = unwrap(await fleet.history.readShipOpenQuestions(fleet.reader, { shipId: fleet.far.shipId }));

    expect(open.items.map(({ messageId }) => messageId)).toEqual([ofNear.messageId]);
  });

  it('gives every question of a ship the caller reads', async () => {
    const ofFar = await ask(fleet, { from: fleet.near, of: fleet.far, questionId: uuid(1) });

    const open = unwrap(await fleet.history.readShipOpenQuestions(fleet.reader, { shipId: fleet.near.shipId }));

    expect(open.items.map(({ messageId }) => messageId)).toEqual([ofFar.messageId]);
  });
});
