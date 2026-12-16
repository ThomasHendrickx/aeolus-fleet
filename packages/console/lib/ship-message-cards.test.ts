import { ANSWER_CONTENT_TYPE, QUESTION_CONTENT_TYPE, REPLACEMENT_CONTENT_TYPE, WITHDRAWAL_CONTENT_TYPE, idSchema, type MessageDetail } from '@aeolus-fleet/common';
import { describe, expect, it } from 'vitest';

import { DIRECT_MESSAGE, LABEL_MESSAGE } from './fixtures/ship-page.fixtures';
import { CARD_BODY_MAX_LINES, shipMessageCardOf } from './ship-message-cards';

const QUESTION_ID = '0b9f6f0e-3a54-4c9e-9a53-2f5f0f0d7a11';
const NEW_QUESTION_ID = '5d0c9d4e-8a0b-4f3c-b1a2-6e7f8091a2b3';

const QUESTION = {
  id: QUESTION_ID,
  title: 'Dashboard Q5: how runners show on Runs',
  context: 'The Runs page lists runs from every runner.',
  options: [
    { key: 1, label: 'A Runner column' },
    { key: 2, label: 'A runner filter', detail: 'Hidden until used' },
  ],
  pick: { option: 1, why: 'Matches how the single-runner page works today.' },
};

function aMessage(over: Partial<MessageDetail>): MessageDetail {
  return { ...DIRECT_MESSAGE, ...over };
}

describe('a message of a ship’s Timeline, laid out on the web app’s server', () => {
  it('carries the image attachment metadata into the ship timeline row', () => {
    const media = [{ id: idSchema('media').parse('med_01ma0fd9r1k41vrn84q47h38x5'), name: 'screenshot.jpg', contentType: 'image/jpeg', bytes: 114027 }];
    const message = aMessage({ media });

    const card = shipMessageCardOf(message);

    expect(card).toMatchObject({ media });
  });

  it('shows a question by its title, context, numbered options and the ship’s pick with why', () => {
    // Given a message of the question content type
    const message = aMessage({ contentType: QUESTION_CONTENT_TYPE, payload: JSON.stringify(QUESTION) });

    // When it is laid out
    const card = shipMessageCardOf(message);

    // Then the card holds the question's fields
    expect(card.content).toEqual({
      kind: 'question',
      question: {
        id: QUESTION_ID,
        title: 'Dashboard Q5: how runners show on Runs',
        context: 'The Runs page lists runs from every runner.',
        options: [
          { key: 1, label: 'A Runner column', detail: '' },
          { key: 2, label: 'A runner filter', detail: 'Hidden until used' },
        ],
        pick: { option: 1, why: 'Matches how the single-runner page works today.' },
        isApproval: false,
        replaces: null,
      },
    });
  });

  it('shows an answer by the question it names, its option and its note', () => {
    const message = aMessage({ contentType: ANSWER_CONTENT_TYPE, payload: JSON.stringify({ questionId: QUESTION_ID, option: 2, note: 'A column and a filter' }) });

    expect(shipMessageCardOf(message).content).toEqual({ kind: 'answer', answer: { questionId: QUESTION_ID, option: 2, note: 'A column and a filter' } });
  });

  it('shows an answer with a note alone as no option', () => {
    const message = aMessage({ contentType: ANSWER_CONTENT_TYPE, payload: JSON.stringify({ questionId: QUESTION_ID, note: 'Need more context' }) });

    expect(shipMessageCardOf(message).content).toEqual({ kind: 'answer', answer: { questionId: QUESTION_ID, option: null, note: 'Need more context' } });
  });

  it('shows a withdrawal by the question it withdraws', () => {
    const message = aMessage({ contentType: WITHDRAWAL_CONTENT_TYPE, payload: JSON.stringify({ questionId: QUESTION_ID }) });

    expect(shipMessageCardOf(message).content).toEqual({ kind: 'withdrawal', questionId: QUESTION_ID });
  });

  it('shows a replacement as the new question, naming the question it replaces', () => {
    const message = aMessage({ contentType: REPLACEMENT_CONTENT_TYPE, payload: JSON.stringify({ questionId: QUESTION_ID, question: { ...QUESTION, id: NEW_QUESTION_ID } }) });

    const { content } = shipMessageCardOf(message);

    expect(content.kind === 'question' ? { id: content.question.id, replaces: content.question.replaces } : null).toEqual({ id: NEW_QUESTION_ID, replaces: QUESTION_ID });
  });

  it('lays a Markdown text out as its headline and body, never as raw Markdown', () => {
    const message = aMessage({ contentType: 'text/markdown', payload: 'design-dashboard: #42 purpose approved\n\n- Alex approved the **purpose**\n- Nine question cards are with alex-person' });

    const { content } = shipMessageCardOf(message);

    expect(content).toMatchObject({
      kind: 'text',
      isCut: false,
      text: {
        headline: 'design-dashboard: #42 purpose approved',
        body: [
          {
            kind: 'list',
            items: [
              [{ kind: 'paragraph', children: [{ kind: 'text', text: 'Alex approved the ' }, { kind: 'strong', children: [{ kind: 'text', text: 'purpose' }] }] }],
              [{ kind: 'paragraph', children: [{ kind: 'text', text: 'Nine question cards are with alex-person' }] }],
            ],
          },
        ],
      },
    });
  });

  it('cuts a long text at a line, never inside a word, and says it is cut', () => {
    // Given a text whose body is one line longer than a card carries
    const body = Array.from({ length: CARD_BODY_MAX_LINES + 1 }, (_, line) => `line ${String(line + 1)} of the report`);
    const message = aMessage({ contentType: 'text/plain', payload: ['Nightly report', ...body].join('\n') });

    // When it is laid out
    const { content } = shipMessageCardOf(message);

    // Then the card carries whole lines up to the limit and says more follows
    expect(content).toMatchObject({ kind: 'text', isCut: true, text: { headline: 'Nightly report', lineCount: CARD_BODY_MAX_LINES } });
    expect(JSON.stringify(content)).toContain(`line ${String(CARD_BODY_MAX_LINES)} of the report`);
    expect(JSON.stringify(content)).not.toContain(`line ${String(CARD_BODY_MAX_LINES + 1)} of the report`);
  });

  it('shows a question whose payload does not parse as the text it is', () => {
    const message = aMessage({ contentType: QUESTION_CONTENT_TYPE, payload: '{"title":"No options"}' });

    expect(shipMessageCardOf(message).content.kind).toBe('text');
  });

  it('says a sealed payload whose key is not reachable is unreadable', () => {
    const message = aMessage({ payload: '', isPayloadUnreadable: true, isPayloadSealed: true });

    const card = shipMessageCardOf(message);

    expect(card.content).toEqual({ kind: 'unreadable' });
    expect(card.sealing).toBe('keyNotReachable');
  });

  it('carries its one delivery as it stands, and none for a send with several deliveries', () => {
    expect(shipMessageCardOf(DIRECT_MESSAGE).delivery).toEqual({ state: 'acknowledged', since: '2026-09-28T14:27:40Z' });
    expect(shipMessageCardOf(LABEL_MESSAGE).delivery).toBeNull();
  });

  it('names the message it answers', () => {
    expect(shipMessageCardOf(DIRECT_MESSAGE).inReplyTo).toBe(DIRECT_MESSAGE.inReplyTo);
  });
});
