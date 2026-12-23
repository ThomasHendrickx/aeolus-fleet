import { z } from 'zod';

import { idSchema } from '../ids/index.js';
import { harnessSchema } from '../schemas/ship.js';
import { TRIERARCH_NAME_MAX_LENGTH, trierarchNameSchema } from './names.js';

/** The operating systems a trierarch names its machine by, for the trierarch plugin's os label (#102); any other is left out. */
export const MACHINE_OS = ['macos', 'linux', 'windows'] as const;

/** The architectures a trierarch names its machine by, for the trierarch plugin's arch label (#102); any other is left out. */
export const MACHINE_ARCH = ['arm64', 'amd64'] as const;

/** Where a trierarch runs its sessions: on the host or each in a container of its own (decision 0039). */
export const SESSION_RUNTIMES = ['host', 'container'] as const;

/**
 * The details of a trierarch's report (aeolus-fleet-trierarch's docs/trierarch.md, "What a trierarch
 * reports"; decision 0028): what its machine can do, read from its local
 * configuration and what runs. The trierarch plugin places crew requests
 * from them. No entry per ship: each crew request carries its own status.
 * Every object refuses unknown fields.
 */
/** A folder's name under the trierarch's worktree root, as it is on disk: one name, never a path. */
const worktreeFolderNameSchema = z
  .string()
  .min(1)
  .max(TRIERARCH_NAME_MAX_LENGTH)
  .refine((name) => !/[/\\]/.test(name) && name !== '.' && name !== '..', 'A folder name is one name, never a path');

const byteCountSchema = z.int().nonnegative();
const tokenCountSchema = z.int().nonnegative();

/** A share of a whole, from 0 to 100. */
export const percentSchema = z.number().min(0).max(100);

/**
 * The machine's load as the trierarch last read it (#400): memory, swap, CPU
 * and the disk its worktree root is on, machine totals only.
 */
const machineLoadSchema = z.strictObject({
  memory: z.strictObject({ totalBytes: byteCountSchema, availableBytes: byteCountSchema }),
  /** None where the platform does not say it. */
  swap: z.strictObject({ totalBytes: byteCountSchema, usedBytes: byteCountSchema }).optional(),
  /** The 1-minute load average, over this many cores. */
  cpu: z.strictObject({ cores: z.int().positive(), loadAverage: z.number().nonnegative() }),
  /** The filesystem the trierarch's worktree root is on. */
  disk: z.strictObject({ totalBytes: byteCountSchema, freeBytes: byteCountSchema }),
});

/** Which subscription it is: a SHA-256 in lowercase hex the trierarch makes, the same on every trierarch of the fleet on that subscription. */
export const subscriptionIdSchema = z.string().regex(/^[0-9a-f]{64}$/, 'A subscription id is a SHA-256 in lowercase hex');

/** How much of one harness's subscription is used, per window, as the trierarch read it. */
export const subscriptionReadingSchema = z.strictObject({
  harness: harnessSchema,
  /** None when the trierarch cannot tell. */
  subscriptionId: subscriptionIdSchema.optional(),
  /** When the numbers were true (ISO 8601 in UTC), so for Codex when Codex wrote the count; with no windows, when the trierarch last tried. */
  readAt: z.iso.datetime(),
  /** Empty with a subscriptionId: the subscription exists, its use is not known. */
  windows: z.array(z.strictObject({ windowMinutes: z.int().positive(), usedPercent: percentSchema, resetsAt: z.iso.datetime() })),
});

/** The logins a session runs on (aeolus-fleet-trierarch's api keys design, K5): its harness's subscription, or an API key kept on the computer. */
export const SESSION_LOGINS = ['subscription', 'apiKey'] as const;

const sessionLoginSchema = z.enum(SESSION_LOGINS);

/** Where a harness's API key stands (K8): none on the computer, ready, refused by its vendor, or out of credit. */
export const KEY_STATES = ['none', 'ready', 'refused', 'outOfCredit'] as const;

/** The tokens of one model, with their cost estimated from the trierarch's price table (null for a model it does not price). */
export const modelUsageSchema = z.strictObject({
  model: z.string().min(1),
  /** The login of the sessions that used them (K8), so a ship's cost on the key is the sum of its apiKey entries. None from a trierarch before 0.34.0. */
  login: sessionLoginSchema.optional(),
  tokens: z.strictObject({ input: tokenCountSchema, output: tokenCountSchema, cacheRead: tokenCountSchema, cacheWrite: tokenCountSchema }),
  estimatedCostUsd: z.number().nonnegative().nullable(),
});

/**
 * What the trierarch reads of its harnesses' usage (#353): how much of each
 * harness's subscription is used, per window, and the tokens each ship it
 * crews used per model, with their cost estimated from its price table (null
 * for a model the table does not price).
 */
const harnessUsageSchema = z.strictObject({
  subscriptions: z.array(subscriptionReadingSchema),
  ships: z.array(
    z.strictObject({
      shipId: idSchema('ship'),
      models: z.array(modelUsageSchema),
      /** Working time in minutes, omitted when unknown. */
      activeMinutes: z.number().nonnegative().optional(),
    }),
  ),
});

/** The longest reason a harness is not offered: one line for the console. */
export const NOT_OFFERED_REASON_MAX_LENGTH = 280;

/** Standard base64 of a NaCl public key (32 bytes): 43 characters, then one "=" after a character whose low four bits are zero. No Node API, as the console parses this too. */
const SEALING_PUBLIC_KEY_BASE64 = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;

/**
 * The key crew-time MCP secrets are sealed to for this trierarch
 * (aeolus-fleet-trierarch's docs/design/crew-mcp-servers.md): the public half
 * only, in base64.
 */
const sealingKeySchema = z.strictObject({
  scheme: z.literal('nacl-sealed-box'),
  publicKey: z.base64().regex(SEALING_PUBLIC_KEY_BASE64, 'A public key is 32 bytes'),
});

export const trierarchReportDetailsSchema = z.strictObject({
  /** Harnesses whose guard this trierarch enforces; omitted by older reporters. Placement belongs to the plugin. */
  guardedHarnesses: z.array(harnessSchema).optional(),
  harnesses: z.array(
    z.strictObject({
      harness: harnessSchema,
      /** The JSON Schema a crew request's options for this harness are checked against. */
      options: z.record(z.string(), z.json()),
      /** The flags every launch of this harness gets, as the configuration makes them. */
      flags: z.array(z.string()),
      /**
       * Which of those flags are risky, as the trierarch's adapter for the
       * harness knows them, so a reader needs no harness knowledge (#326).
       * None from a trierarch before 0.20.0, which marked none.
       */
      riskyFlags: z.array(z.string()).optional(),
      /** The harness's version, as the trierarch detected it (#365). None from a harness not detected, or a trierarch before 0.20.2. */
      version: z.string().min(1).optional(),
      /** When the trierarch last confirmed this harness's models (ISO 8601 in UTC); null while none is. None with no version. */
      modelsConfirmedAt: z.iso.datetime().nullable().optional(),
      /**
       * The login the harness's sessions run on by default, and its API key's
       * state, never the key (K7, K8), with since when (ISO 8601 in UTC) where
       * the trierarch knows it. None from a trierarch before 0.34.0.
       */
      /**
       * The MCP servers on its list it can start this harness with, by name
       * (aeolus-fleet-trierarch's docs/design/crew-mcp-servers.md, M4): the
       * console offers only these, and placement leaves out a machine that
       * does not offer every one a request names. None from a trierarch
       * before crew-time MCP servers, which offers none.
       */
      mcpServers: z.array(trierarchNameSchema).optional(),
      /**
       * The MCP servers on its list that need a sign-in the harness has not
       * done, by name (#2112). A subset of mcpServers: a name may be in both
       * lists. None from a
       * trierarch before it sends the field.
       */
      mcpServersNotSignedIn: z.array(trierarchNameSchema).optional(),
      login: z.strictObject({ default: sessionLoginSchema, key: z.enum(KEY_STATES), keyStateAt: z.iso.datetime().optional() }).optional(),
    }),
  ),
  workspaces: z.strictObject({ repositories: z.array(trierarchNameSchema), folders: z.array(trierarchNameSchema) }),
  /** How many ships the machine crews at most, and how many sessions run at once. */
  caps: z.strictObject({ ships: z.int().positive(), running: z.int().positive() }),
  /** Worktrees kept because they had changes, by the ship they belonged to and their repository: paths stay on the machine (decision 0032). */
  kept: z.array(z.strictObject({ shipId: idSchema('ship'), repository: trierarchNameSchema })),
  /** Worktrees under the trierarch's root with no assigned request: reported, never deleted. */
  orphans: z.array(z.strictObject({ repository: worktreeFolderNameSchema, name: worktreeFolderNameSchema })),
  /**
   * The machine it runs on, for the trierarch plugin to label its ship by
   * (aeolus-fleet-trierarch's docs/trierarch.md, "Machine labels"): an os or arch outside the known
   * ones is left out. None from a trierarch before 0.20.0.
   */
  machine: z.strictObject({ os: z.enum(MACHINE_OS).optional(), arch: z.enum(MACHINE_ARCH).optional() }).optional(),
  /**
   * Where the machine runs its sessions, as its configuration picks it
   * (decision 0039): a fact to show, no label, and placement never reads it.
   * None from a trierarch before 0.25.0, which ran them on the host.
   */
  runtime: z.enum(SESSION_RUNTIMES).optional(),
  /**
   * The configured harnesses the trierarch cannot serve now, each with why,
   * such as its Aeolus Fleet plugin missing (#1212): left out of `harnesses` and
   * `workspaces`, offered again once the cause is gone. None from a trierarch
   * before 0.31.0, or with every harness offered.
   */
  notOffered: z.array(z.strictObject({ harness: harnessSchema, reason: z.string().min(1).max(NOT_OFFERED_REASON_MAX_LENGTH) })).optional(),
  /**
   * The login of each ship it crews (K8): its running or last session's, and
   * `next` when its next start would use the other one (K3). None from a
   * trierarch before 0.34.0.
   */
  logins: z.array(z.strictObject({ shipId: idSchema('ship'), login: sessionLoginSchema, next: sessionLoginSchema.optional() })).optional(),
  /** None from a trierarch before 0.31.0. */
  load: machineLoadSchema.optional(),
  /** None from a trierarch before 0.31.0. */
  usage: harnessUsageSchema.optional(),
  /** None from a trierarch before crew-time MCP servers. */
  sealingKey: sealingKeySchema.optional(),
  /** The trierarch's own version. */
  version: z.string().min(1),
});

export type TrierarchReportDetails = z.infer<typeof trierarchReportDetailsSchema>;
