import { z } from 'zod';

import { idSchema } from '../ids/index.js';
import { trierarchNameSchema } from './names.js';

/** Resolved rules travel before every assignment, including when no sets apply. */
export const TRIERARCH_GUARD_RULES_CONTENT_TYPE = 'application/vnd.aeolus.trierarch.guard-rules+json';

const commandSchema = z.strictObject({ command: z.string().min(1), args: z.array(z.string()).optional() });
const commandListsSchema = z.strictObject({ allow: z.array(commandSchema).optional(), deny: z.array(commandSchema).optional() });
const gitActionSchema = z.enum(['push', 'force-push', 'skip-hooks', 'rewrite-history', 'delete-branch', 'change-remote', 'change-config', 'commit', 'discard-work']);
// Section 7.1: a push destination is the push's resolved remote name and destination branch, each a glob.
const pushDestinationSchema = z.strictObject({ remote: z.string().min(1), branch: z.string().min(1) });
const pushDestinationListsSchema = z.strictObject({ allow: z.array(pushDestinationSchema).optional(), deny: z.array(pushDestinationSchema).optional() });
// Globs narrow repository-relative writes; absolute paths and parent segments cannot name that boundary.
const writeGlobSchema = z.string().min(1).regex(/^(?![/\\])(?![A-Za-z]:)(?!.*(?:^|[/\\])\.\.(?:[/\\]|$)).+$/, 'A write glob is relative to a repository and contains no parent segment');
const toolSchema = z.string().regex(/^(?:shell|file-write|file-read|web|agent|mcp:[^/\s]+\/[^/\s]+)$/, 'A tool is a harness-neutral kind or mcp:<server>/<tool> with optional star globs');

/** The inner rules block of sections 4.1 and 7.1; each type is optional and unknown fields are refused. */
export const guardRulesSchema = z.strictObject({
  commands: commandListsSchema.optional(),
  git: z.strictObject({ deny: z.array(gitActionSchema).optional(), push: pushDestinationListsSchema.optional() }).optional(),
  writePaths: z.strictObject({ allow: z.array(writeGlobSchema).optional(), deny: z.array(writeGlobSchema).optional() }).optional(),
  tools: z.strictObject({ allow: z.array(toolSchema).optional(), deny: z.array(toolSchema).optional() }).optional(),
  background: z.strictObject({ deny: z.boolean().optional() }).optional(),
  // Section 7.4: the matchers of commands.deny and git.deny, refused at once and asked of the ship's owner.
  ask: z.strictObject({ commands: z.array(commandSchema).optional(), git: z.array(gitActionSchema).optional() }).optional(),
});

/** A YAML rule-set document. The plugin also checks file-name agreement and the 64 KB source-byte limit. */
export const guardRuleSetSchema = z.strictObject({
  name: trierarchNameSchema,
  description: z.string().optional(),
  rules: guardRulesSchema.optional(),
});

/** Editors validate the same document as the plugin and trierarch. */
export const guardRuleSetJsonSchema = z.toJSONSchema(guardRuleSetSchema);

const OVERSIGHT_GRACE_MIN_SECONDS = 30;
const OVERSIGHT_GRACE_MAX_SECONDS = 86_400;

/** Section 4.4: full resolved rules pinned to this ship's settings version, without repository credentials. */
export const trierarchGuardRulesMessageSchema = z.strictObject({
  fleetId: idSchema('fleet'),
  pluginShipId: idSchema('ship'),
  shipId: idSchema('ship'),
  settingsVersion: z.int().positive(),
  oversightGraceSeconds: z.int().min(OVERSIGHT_GRACE_MIN_SECONDS).max(OVERSIGHT_GRACE_MAX_SECONDS),
  sets: z.array(z.strictObject({
    name: trierarchNameSchema,
    repository: z.string().min(1),
    commit: z.string().min(1),
    file: z.string().min(1),
    floor: z.boolean(),
    rules: guardRulesSchema,
  })),
});

export type GuardRules = z.infer<typeof guardRulesSchema>;
export type GuardRuleSet = z.infer<typeof guardRuleSetSchema>;
export type TrierarchGuardRulesMessage = z.infer<typeof trierarchGuardRulesMessageSchema>;
