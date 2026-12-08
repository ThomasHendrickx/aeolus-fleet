import { describe, expect, it } from 'vitest';

import { createIdGenerator } from '../ids/index.js';
import {
  CONTENT_TYPE_DEFAULT,
  CONTENT_TYPE_MAX_LENGTH,
  contentTypeSchema,
  isMediaType,
  MODEL_MAX_LENGTH,
  modelSchema,
  PAYLOAD_MAX_BYTES,
  payloadBytes,
  selectorSchema,
  sendInputSchema,
  sendOutputSchema,
} from './message.js';

const newId = createIdGenerator();
const VALUE_ID = newId('labelValue');

describe('payloadBytes', () => {
  it.each([
    { label: 'an ASCII character', payload: 'a', bytes: 1 },
    { label: 'a two-byte character', payload: 'é', bytes: 2 },
    { label: 'a three-byte character', payload: '€', bytes: 3 },
    { label: 'a four-byte character', payload: '😀', bytes: 4 },
    { label: 'nothing', payload: '', bytes: 0 },
  ])('counts $label in UTF-8 bytes', ({ payload, bytes }) => {
    expect(payloadBytes(payload)).toBe(bytes);
  });
});

describe('PAYLOAD_MAX_BYTES', () => {
  it('is 256 KB', () => {
    expect(PAYLOAD_MAX_BYTES).toBe(256 * 1024);
  });
});

describe('isMediaType', () => {
  it.each([
    'text/plain',
    'application/json',
    'text/html',
    'application/vnd.aeolus.review+json',
    'APPLICATION/JSON',
    'text/markdown; charset=utf-8',
    'text/plain;charset=UTF-8',
    'text/plain; charset="utf-8"; format=flowed',
    'multipart/form-data; boundary="a \\"quoted\\" boundary"',
    'text/plain;',
  ])('takes %j: type/subtype with optional parameters (RFC 9110)', (contentType) => {
    expect(isMediaType(contentType)).toBe(true);
  });

  it.each([
    '',
    'text',
    'text/',
    '/plain',
    'text/plain/extra',
    'text/pl ain',
    ' text/plain',
    'text/plain ',
    'text/plain; charset',
    'text/plain; =utf-8',
    'text/plain; charset="unterminated',
    'tëxt/plain',
  ])('refuses %j', (contentType) => {
    expect(isMediaType(contentType)).toBe(false);
  });
});

describe('the content type', () => {
  it('is text/plain unless the sender says otherwise', () => {
    expect(CONTENT_TYPE_DEFAULT).toBe('text/plain');
  });
});

describe('contentTypeSchema', () => {
  it('keeps the content type exactly as sent: case and parameters stay', () => {
    expect(contentTypeSchema.parse('Text/Markdown;  charset="UTF-8"')).toBe('Text/Markdown;  charset="UTF-8"');
  });

  it(`accepts ${CONTENT_TYPE_MAX_LENGTH} characters and refuses one more`, () => {
    const atTheLimit = `application/${'x'.repeat(CONTENT_TYPE_MAX_LENGTH - 'application/'.length)}`;

    expect(contentTypeSchema.safeParse(atTheLimit).success).toBe(true);
    expect(contentTypeSchema.safeParse(`${atTheLimit}x`).success).toBe(false);
  });

  it('refuses what is not a media type', () => {
    expect(contentTypeSchema.safeParse('plain text').success).toBe(false);
  });
});

describe('selectorSchema', () => {
  it.each([
    ['a ship by id', { kind: 'ship', shipId: newId('ship') }],
    ['a ship by name', { kind: 'ship', name: 'scout' }],
    ['argo by name', { kind: 'ship', name: 'argo' }],
    ['a type', { kind: 'type', type: 'reviewer' }],
    ['a meeting (decision 0061)', { kind: 'meeting', meetingId: newId('meeting') }],
    ['a label selection of one value (decision 0065)', { kind: 'label', valueIds: [newId('labelValue')] }],
    ['a label selection of the 20 values a ship carries', { kind: 'label', valueIds: Array.from({ length: 20 }, () => newId('labelValue')) }],
  ])('accepts %s', (_label, selector) => {
    expect(selectorSchema.parse(selector)).toEqual(selector);
  });

  it.each([
    ['a ship with both id and name', { kind: 'ship', shipId: newId('ship'), name: 'scout' }],
    ['a ship with neither id nor name', { kind: 'ship' }],
    ['a ship id of another kind', { kind: 'ship', shipId: newId('fleet') }],
    ['a name that is not a handle', { kind: 'ship', name: 'Sea Scout' }],
    ['a type that is not a handle', { kind: 'type', type: 'Reviewer' }],
    ['a type with a name', { kind: 'type', type: 'reviewer', name: 'scout' }],
    ['a group, which comes later', { kind: 'group', group: 'reviewers' }],
    ['a meeting id of another kind', { kind: 'meeting', meetingId: newId('message') }],
    ['a label selection of no value', { kind: 'label', valueIds: [] }],
    ['a label selection of 21 values, more than a ship carries', { kind: 'label', valueIds: Array.from({ length: 21 }, () => newId('labelValue')) }],
    ['a label selection naming a value twice', { kind: 'label', valueIds: [VALUE_ID, VALUE_ID] }],
    ['a label selection by texts', { kind: 'label', valueIds: ['team=a'] }],
    ['a label value id of another kind', { kind: 'label', valueIds: [newId('label')] }],
  ])('rejects %s', (_label, selector) => {
    expect(selectorSchema.safeParse(selector).success).toBe(false);
  });
});

describe('modelSchema', () => {
  it('takes the exact model id a session states, trimmed', () => {
    expect(modelSchema.parse('  claude-opus-5-5 ')).toBe('claude-opus-5-5');
  });

  it('takes auto, stated when the harness chooses the model per request', () => {
    expect(modelSchema.parse('auto')).toBe('auto');
  });

  it('accepts an id of exactly 100 characters', () => {
    expect(modelSchema.safeParse('m'.repeat(MODEL_MAX_LENGTH)).success).toBe(true);
  });

  it.each([
    ['an empty model', ''],
    ['only spaces', '   '],
    ['a model with a space inside', 'claude opus'],
    ['a model over 100 characters', 'm'.repeat(MODEL_MAX_LENGTH + 1)],
  ])('rejects %s', (_label, candidate) => {
    expect(modelSchema.safeParse(candidate).success).toBe(false);
  });
});

describe('sendInputSchema', () => {
  const input = {
    selector: { kind: 'ship', name: 'scout' },
    payload: '{"review":"https://github.com/ThomasHendrickx/aeolus-fleet/pull/22"}',
    contentType: 'application/json',
    idempotencyKey: 'review-22',
  };

  it('accepts a selector, a payload, its content type and an idempotency key', () => {
    expect(sendInputSchema.parse(input)).toEqual(input);
  });

  it('takes 1 to 10 media ids, in their order (decision 0076, R6)', () => {
    const ten = Array.from({ length: 10 }, () => newId('media'));

    expect(sendInputSchema.parse({ ...input, media: ten }).media).toEqual(ten);
  });

  it('refuses 11 media ids, one id twice and an empty list, naming the field (decision 0076, scenario 14)', () => {
    const one = newId('media');
    for (const media of [Array.from({ length: 11 }, () => newId('media')), [one, one], []]) {
      const parsed = sendInputSchema.safeParse({ ...input, media });

      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['media']);
    }
  });

  it('accepts any media type as the content type, as sent', () => {
    const contentType = 'application/vnd.aeolus.review+json; version=2';

    expect(sendInputSchema.parse({ ...input, contentType }).contentType).toBe(contentType);
  });

  it('accepts a send without a content type: the sender leaves it to the default', () => {
    const withoutContentType = { selector: input.selector, payload: input.payload, idempotencyKey: input.idempotencyKey };

    expect(sendInputSchema.parse(withoutContentType)).toEqual(withoutContentType);
  });

  it('accepts the model the sending session runs', () => {
    expect(sendInputSchema.parse({ ...input, model: 'claude-opus-5-5' })).toEqual({ ...input, model: 'claude-opus-5-5' });
  });

  it('accepts a send without a model: argo states none, and the fleet refuses it from any other ship', () => {
    expect(sendInputSchema.parse(input)).toEqual(input);
  });

  it('accepts a forced send: act now (decision 0040)', () => {
    expect(sendInputSchema.parse({ ...input, isForced: true })).toEqual({ ...input, isForced: true });
  });

  it('refuses an isForced that is not true or false', () => {
    expect(sendInputSchema.safeParse({ ...input, isForced: 'yes' }).success).toBe(false);
  });

  it('accepts the message it replies to', () => {
    const inReplyTo = newId('message');

    expect(sendInputSchema.parse({ ...input, inReplyTo })).toEqual({ ...input, inReplyTo });
  });

  it('takes the payload exactly as sent: JSON that does not parse, and whitespace, stay', () => {
    const payload = '  {not json ';

    expect(sendInputSchema.parse({ ...input, payload }).payload).toBe(payload);
  });

  it.each([
    ['256 KB of one-byte characters', 'a'.repeat(PAYLOAD_MAX_BYTES)],
    ['256 KB of two-byte characters', 'é'.repeat(PAYLOAD_MAX_BYTES / 2)],
  ])('accepts a payload of exactly %s', (_label, payload) => {
    expect(sendInputSchema.safeParse({ ...input, payload }).success).toBe(true);
  });

  it.each([
    ['one-byte characters', 'a'.repeat(PAYLOAD_MAX_BYTES + 1)],
    ['two-byte characters and one more byte', `${'é'.repeat(PAYLOAD_MAX_BYTES / 2)}a`],
  ])('rejects a payload one byte over 256 KB: %s', (_label, payload) => {
    expect(sendInputSchema.safeParse({ ...input, payload }).success).toBe(false);
  });

  it('accepts an idempotency key of 256 characters', () => {
    expect(sendInputSchema.safeParse({ ...input, idempotencyKey: 'k'.repeat(256) }).success).toBe(true);
  });

  it.each([
    ['an empty idempotency key', { ...input, idempotencyKey: '' }],
    ['an idempotency key over 256 characters', { ...input, idempotencyKey: 'k'.repeat(257) }],
    ['no idempotency key', { selector: input.selector, payload: input.payload, contentType: input.contentType }],
    ['a payload that is not text', { ...input, payload: { review: 22 } }],
    ['a content type that is not a media type', { ...input, contentType: 'json' }],
    ['an unknown selector', { ...input, selector: { kind: 'fleet' } }],
    ['a reply to an id of another kind', { ...input, inReplyTo: newId('delivery') }],
  ])('rejects %s', (_label, candidate) => {
    expect(sendInputSchema.safeParse(candidate).success).toBe(false);
  });
});

describe('sendOutputSchema', () => {
  it('accepts the message id', () => {
    const messageId = newId('message');

    expect(sendOutputSchema.parse({ messageId })).toEqual({ messageId });
  });

  it('rejects an id of another kind', () => {
    expect(sendOutputSchema.safeParse({ messageId: newId('delivery') }).success).toBe(false);
  });
});
