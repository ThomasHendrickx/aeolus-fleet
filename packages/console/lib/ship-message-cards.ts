import { answerSchema, isAnswerContentType, isQuestionContentType, isReplacementContentType, isWithdrawalContentType, questionSchema, replacementSchema, withdrawalSchema, type MessageCardDetail, type MessageDetail, type Question } from '@aeolus-fleet/common';

import { messageTextOf } from './message-text';
import { payloadSealingOf } from './payload-sealing';
import type { CardQuestion, MessageCardContent, ShipMessageCard } from './ship-message-card';

/**
 * A message of a ship's Timeline laid out on the web app's server (decision
 * 0033): the fleet carries questions, answers and withdrawals as any message
 * and never reads them, so the console's server parses each payload here and
 * lays a text out for reading. A payload that does not parse as what its
 * content type says shows as the text it is.
 */

/** How many lines of a text's body a card carries: a longer one is cut at a line, and its sheet shows the whole payload. */
export const CARD_BODY_MAX_LINES = 40;

/** A payload as JSON; undefined when it is not JSON. */
function jsonOf(payload: string): unknown {
  try {
    return JSON.parse(payload);
  } catch {
    return undefined;
  }
}

function cardQuestionOf(question: Question, replaces: string | null): CardQuestion {
  return {
    id: question.id,
    title: question.title,
    context: question.context,
    options: question.options.map(({ key, label, detail }) => ({ key, label, detail })),
    pick: question.pick ?? null,
    isApproval: question.approval !== undefined,
    replaces,
  };
}

/** The text of a message, its body cut at a line when it is longer than a card carries. */
function textContentOf({ contentType, payload }: { contentType: string; payload: string }): MessageCardContent {
  const lines = payload.split('\n');
  // The first line is the headline: the body's lines follow it.
  const isCut = lines.length - 1 > CARD_BODY_MAX_LINES;
  return { kind: 'text', text: messageTextOf({ contentType, payload: isCut ? lines.slice(0, CARD_BODY_MAX_LINES + 1).join('\n') : payload }), isCut };
}

function contentOf(message: Pick<MessageDetail, 'contentType' | 'payload' | 'isPayloadUnreadable'>): MessageCardContent {
  if (message.isPayloadUnreadable) {
    return { kind: 'unreadable' };
  }
  const { contentType, payload } = message;
  if (isQuestionContentType(contentType)) {
    const question = questionSchema.safeParse(jsonOf(payload));
    if (question.success) {
      return { kind: 'question', question: cardQuestionOf(question.data, null) };
    }
  }
  if (isReplacementContentType(contentType)) {
    const replacement = replacementSchema.safeParse(jsonOf(payload));
    if (replacement.success) {
      return { kind: 'question', question: cardQuestionOf(replacement.data.question, replacement.data.questionId) };
    }
  }
  if (isAnswerContentType(contentType)) {
    const answer = answerSchema.safeParse(jsonOf(payload));
    if (answer.success) {
      return { kind: 'answer', answer: { questionId: answer.data.questionId, option: 'option' in answer.data ? answer.data.option : null, note: answer.data.note ?? null } };
    }
  }
  if (isWithdrawalContentType(contentType)) {
    const withdrawal = withdrawalSchema.safeParse(jsonOf(payload));
    if (withdrawal.success) {
      return { kind: 'withdrawal', questionId: withdrawal.data.questionId };
    }
  }
  return textContentOf(message);
}

/** The card of one message as `fleet.message` answers it. */
export function shipMessageCardOf(message: MessageDetail | MessageCardDetail): ShipMessageCard {
  return {
    id: message.id,
    sender: message.sender,
    recipient: message.recipient,
    inReplyTo: message.inReplyTo,
    sentAt: message.sentAt,
    model: message.model,
    delivery: message.deliveryCount > 1 ? null : { state: message.delivery.state, since: 'since' in message.delivery ? message.delivery.since : message.delivery.way.since },
    sealing: payloadSealingOf(message),
    content: contentOf(message),
  };
}
