import { describe, expect, it } from 'vitest';

import { createIdGenerator } from '../ids/index.js';
import {
  deregisterOutputSchema,
  HARNESS_MAX_LENGTH,
  harnessSchema,
  KNOWN_HARNESSES,
  locationSchema,
  registerInputSchema,
  registerOutputSchema,
  whoamiOutputSchema,
} from './ship.js';

const newId = createIdGenerator();

describe('locationSchema', () => {
  it.each(['DEVICE', 'CLOUD', 'SERVER'])('accepts %s without a description', (kind) => {
    expect(locationSchema.parse({ kind })).toEqual({ kind });
  });

  it('accepts OTHER with a description, without the whitespace around it', () => {
    expect(locationSchema.parse({ kind: 'OTHER', description: ' a ci runner \n' })).toEqual({
      kind: 'OTHER',
      description: 'a ci runner',
    });
  });

  it('accepts a description of 100 characters', () => {
    expect(locationSchema.safeParse({ kind: 'OTHER', description: 'a'.repeat(100) }).success).toBe(true);
  });

  it.each([
    ['OTHER without a description', { kind: 'OTHER' }],
    ['OTHER with an empty description', { kind: 'OTHER', description: '   ' }],
    ['a description over 100 characters', { kind: 'OTHER', description: 'a'.repeat(101) }],
    ['a description on DEVICE', { kind: 'DEVICE', description: 'my laptop' }],
    ['an unknown kind', { kind: 'LAPTOP' }],
    ['a kind in lowercase', { kind: 'device' }],
  ])('rejects %s', (_label, location) => {
    expect(locationSchema.safeParse(location).success).toBe(false);
  });
});

describe('harnessSchema', () => {
  it.each(KNOWN_HARNESSES)('accepts the known harness %s', (harness) => {
    expect(harnessSchema.parse(harness)).toBe(harness);
  });

  it('takes any other harness as free text, trimmed and in lower case', () => {
    expect(harnessSchema.parse('  Gemini CLI ')).toBe('gemini cli');
  });

  it('accepts a harness of exactly 50 characters', () => {
    expect(harnessSchema.safeParse('h'.repeat(HARNESS_MAX_LENGTH)).success).toBe(true);
  });

  it.each([
    ['an empty harness', ''],
    ['only spaces', '  '],
    ['a harness over 50 characters', 'h'.repeat(HARNESS_MAX_LENGTH + 1)],
  ])('rejects %s', (_label, candidate) => {
    expect(harnessSchema.safeParse(candidate).success).toBe(false);
  });
});

describe('registerInputSchema', () => {
  const input = { shipId: newId('ship'), secret: 'aeolus_sk_v1_abc', location: { kind: 'CLOUD' }, harness: 'claude-code' };

  it('accepts a ship id, its secret, a location and the harness the session runs in', () => {
    expect(registerInputSchema.parse(input)).toEqual(input);
  });

  it('accepts a register that states no harness: the harness stays unknown, never a default (aeolus-fleet#1408)', () => {
    const unstated = { shipId: input.shipId, secret: input.secret, location: input.location };

    expect(registerInputSchema.parse(unstated)).toEqual(unstated);
  });

  it.each([
    ['an id of another kind', { ...input, shipId: newId('fleet') }],
    ['an empty secret', { ...input, secret: '' }],
    ['a secret over 256 characters', { ...input, secret: 'a'.repeat(257) }],
    ['a missing location', { shipId: input.shipId, secret: input.secret, harness: input.harness }],
  ])('rejects %s', (_label, candidate) => {
    expect(registerInputSchema.safeParse(candidate).success).toBe(false);
  });
});

describe('registerOutputSchema', () => {
  it('accepts the crew token', () => {
    expect(registerOutputSchema.parse({ crewToken: 'aeolus_ct_v1_abc' })).toEqual({ crewToken: 'aeolus_ct_v1_abc' });
  });
});

describe('whoamiOutputSchema', () => {
  const output = { shipId: newId('ship'), fleetId: newId('fleet'), name: 'scout', type: 'reviewer', ownerShipId: newId('ship'), ownerName: 'argo', ownerRoot: 'argo', ownerKind: 'argo' };

  it("accepts the ship's id, fleet, name, type and owner", () => {
    expect(whoamiOutputSchema.parse(output)).toEqual(output);
  });

  it("accepts argo's, which has no owner", () => {
    const argo = { ...output, ownerShipId: null, ownerName: null, ownerKind: null };

    expect(whoamiOutputSchema.parse(argo)).toEqual(argo);
  });

  it('rejects a missing owner', () => {
    expect(whoamiOutputSchema.safeParse({ ...output, ownerShipId: undefined }).success).toBe(false);
  });

  // The Aeolus Fleet plugin's scripts read name, shipId and type as the last of their key in the answer (#819's reader).
  it("names the owner in keys of its own, never a second name, shipId or type", () => {
    expect(JSON.stringify(whoamiOutputSchema.parse(output)).match(/"(name|shipId|type)"/g)).toEqual(['"shipId"', '"name"', '"type"']);
  });

  it('rejects a fleet id of another kind', () => {
    expect(whoamiOutputSchema.safeParse({ ...output, fleetId: newId('ship') }).success).toBe(false);
  });
});

describe('deregisterOutputSchema', () => {
  it('is empty: the OK is the answer', () => {
    expect(deregisterOutputSchema.parse({})).toEqual({});
  });
});
