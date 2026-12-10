import { describe, expect, it } from 'vitest';

import { historyScenario } from '../../../test/support/history-scenario.js';
import { readReachScenario } from '../../../test/support/read-reach-scenario.js';

describe('reading message cards in a page', () => {
  it('answers each message with its own payload and current delivery state', async () => {
    const scene = await historyScenario();
    const first = await scene.send(scene.planner, { to: { kind: 'ship', shipId: scene.scout.shipId }, payload: 'First' });
    await scene.receive(scene.scout);
    await scene.ack(scene.scout, first);
    const acknowledgedAt = scene.core.clock.now();
    const second = await scene.send(scene.scout, { to: { kind: 'ship', shipId: scene.planner.shipId }, payload: 'Second', inReplyTo: first });
    const sentAt = scene.core.clock.now();

    const cards = await scene.history.readMessageCards(scene.argo, { messageIds: [first, second] });

    expect(cards).toMatchObject([
      { id: first, payload: 'First', delivery: { state: 'acknowledged', since: acknowledgedAt } },
      { id: second, payload: 'Second', inReplyTo: first, delivery: { state: 'pending', since: sentAt } },
    ]);
  });

  it('leaves out messages outside read reach even when requested with readable ones', async () => {
    const fleet = await readReachScenario();
    await fleet.readRulesApply();
    const visible = await fleet.send(fleet.far, { kind: 'ship', shipId: fleet.near.shipId });
    const hidden = await fleet.send(fleet.far, { kind: 'ship', shipId: fleet.argo.shipId });

    const cards = await fleet.history.readMessageCards(fleet.reader, { messageIds: [hidden, visible] });

    expect(cards.map(({ id }) => id)).toEqual([visible]);
  });

  it('does not disclose cards of another fleet', async () => {
    const scene = await historyScenario();
    const message = await scene.send(scene.planner, { to: { kind: 'ship', shipId: scene.scout.shipId } });
    const elsewhere = { ...scene.argo, fleetId: scene.core.ids('fleet') };

    const cards = await scene.history.readMessageCards(elsewhere, { messageIds: [message] });

    expect(cards).toEqual([]);
  });
});
