import { pluginTargetsSchema, type PluginTarget } from './adapters/http/plugin-targets.js';
import { plainHttpWarning } from '@aeolus-fleet/common/rules';
import { z } from 'zod';

import { DEFAULT_MEDIA_TRANSFERS_AT_ONCE } from './domain/messaging/media-transfers.js';

/** A domain name alone, such as example.com: no scheme, port, path or leading dot. */
const DOMAIN_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;

/** An http or https origin: a URL with no user, path, query or fragment. A trailing slash is allowed. */
function isOrigin(value: string): boolean {
  const url = URL.parse(value);
  return (
    url !== null &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '' &&
    !value.endsWith('?') &&
    !value.endsWith('#')
  );
}

/** The shortest installation token the server takes: long enough that guessing it is hopeless. */
const INSTALLATION_TOKEN_MIN_LENGTH = 32;
/** What a media store needs, all or none: its bucket, the bucket's region and the bucket's own keys. */
const MEDIA_STORE_VARIABLES = ['MEDIA_STORE_BUCKET', 'MEDIA_STORE_REGION', 'MEDIA_STORE_ACCESS_KEY_ID', 'MEDIA_STORE_SECRET_ACCESS_KEY'] as const;

const environmentSchema = z.object({
  PLUGIN_TARGETS: z.string().default('[]').transform((value, context): unknown => {
    try { return JSON.parse(value); } catch { context.addIssue({ code: 'custom', message: 'must be a JSON array' }); return z.NEVER; }
  }).pipe(pluginTargetsSchema),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must be a postgres:// or postgresql:// URL' }),
  PUBLIC_URL: z.url({ protocol: /^https?$/, error: 'must be an http:// or https:// URL' }),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(0).max(65_535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: z.enum(['true', 'false'], { error: 'must be true or false' }).default('false'),
  COOKIE_DOMAIN: z.string().regex(DOMAIN_NAME, 'must be a domain name like example.com').optional(),
  CONSOLE_ORIGIN: z
    .url({ protocol: /^https?$/, error: 'must be an http:// or https:// origin' })
    .refine(isOrigin, 'must be an origin without a path, like https://console.example.com')
    .transform((origin) => new URL(origin).origin)
    .optional(),
  INSTALLATION_TOKEN: z.string().min(INSTALLATION_TOKEN_MIN_LENGTH, `must be at least ${String(INSTALLATION_TOKEN_MIN_LENGTH)} characters`).optional(),
  ACCOUNT_TOKEN_ISSUER: z.url({ protocol: /^https$/, error: 'must be an https:// URL' }).optional(),
  KMS_REGION: z.string().min(1).optional(),
  KMS_ENDPOINT: z.url({ protocol: /^https?$/, error: 'must be an http:// or https:// URL' }).optional(),
  MEDIA_STORE_BUCKET: z.string().min(1).optional(),
  MEDIA_STORE_REGION: z.string().min(1).optional(),
  MEDIA_STORE_ENDPOINT: z.url({ protocol: /^https?$/, error: 'must be an http:// or https:// URL' }).optional(),
  MEDIA_STORE_ACCESS_KEY_ID: z.string().min(1).optional(),
  MEDIA_STORE_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  MEDIA_TRANSFERS_AT_ONCE: z.coerce.number({ error: 'must be a whole number of at least 1' }).int('must be a whole number of at least 1').min(1, 'must be a whole number of at least 1').default(DEFAULT_MEDIA_TRANSFERS_AT_ONCE),
}).refine((environment) => environment.KMS_ENDPOINT === undefined || environment.KMS_REGION !== undefined, {
  path: ['KMS_REGION'],
  message: 'must be set with KMS_ENDPOINT',
}).superRefine((environment, context) => {
  const isAnySet = MEDIA_STORE_VARIABLES.some((name) => environment[name] !== undefined) || environment.MEDIA_STORE_ENDPOINT !== undefined;
  for (const name of MEDIA_STORE_VARIABLES) {
    if (isAnySet && environment[name] === undefined) {
      context.addIssue({ code: 'custom', path: [name], message: 'must be set with the other MEDIA_STORE variables' });
    }
  }
});

/** What `aeolus-core migrate` reads: the database alone. */
const databaseEnvironmentSchema = z.object({ DATABASE_URL: environmentSchema.shape.DATABASE_URL });
/** The media store the environment names, when it names one: the schema found its variables set together. */
function mediaStoreOf(environment: z.infer<typeof environmentSchema>): MediaStoreConfig | undefined {
  const { MEDIA_STORE_BUCKET, MEDIA_STORE_REGION, MEDIA_STORE_ENDPOINT, MEDIA_STORE_ACCESS_KEY_ID, MEDIA_STORE_SECRET_ACCESS_KEY } = environment;
  if (
    MEDIA_STORE_BUCKET === undefined ||
    MEDIA_STORE_REGION === undefined ||
    MEDIA_STORE_ACCESS_KEY_ID === undefined ||
    MEDIA_STORE_SECRET_ACCESS_KEY === undefined
  ) {
    return undefined;
  }
  return {
    bucket: MEDIA_STORE_BUCKET,
    region: MEDIA_STORE_REGION,
    endpoint: MEDIA_STORE_ENDPOINT,
    credentials: { accessKeyId: MEDIA_STORE_ACCESS_KEY_ID, secretAccessKey: MEDIA_STORE_SECRET_ACCESS_KEY },
  };
}

export interface Config {
  databaseUrl: string;
  pluginTargets: readonly PluginTarget[];
  /** Where ships reach the fleet: every starting prompt carries the fleet MCP URL under it. */
  publicUrl: string;
  host: string;
  port: number;
  logLevel: string;
  /** True behind a reverse proxy: the client address comes from X-Forwarded-For. */
  shouldTrustProxy: boolean;
  /** The domain the session cookie is set for, so every host under it receives it. Unset: the server's host only. */
  cookieDomain: string | undefined;
  /**
   * The console's origin: state-changing console calls come only from it, and
   * a console on another host may call from it with credentials (CORS).
   * Defaults to the public URL's origin: web and server behind one host.
   */
  consoleOrigin: string;
  /**
   * The token a hosting service presents to the installation procedures
   * (docs/architecture.md, "Installation"). Unset: they are off, as on a
   * self-hosted server.
   */
  installationToken: string | undefined;
  /**
   * the account app's URL, the issuer whose account tokens core trusts, its keys
   * fetched over HTTPS (decision 0058). Unset: no account token is trusted.
   */
  accountTokenIssuer: string | undefined;
  /**
   * The AWS KMS the installation's one principal seals fleets through
   * (decision 0068): its region, and another endpoint than AWS's own when set.
   * The principal's credentials come from the AWS SDK's own chain. Unset: no
   * fleet can be sealed.
   */
  kms: KmsConfig | undefined;
  /**
   * The media store: the installation's one bucket in S3-compatible object
   * storage, with the bucket's own keys, and another endpoint than AWS S3's
   * own when set (decision 0076). Unset: the server has no media, and
   * nothing else changes.
   */
  mediaStore: MediaStoreConfig | undefined;
  /** How many media transfers the server carries at once; past it a put is refused SERVICE_UNAVAILABLE (decision 0076, R15). */
  mediaTransfersAtOnce: number;
}

export interface MediaStoreConfig {
  bucket: string;
  region: string;
  endpoint: string | undefined;
  credentials: { accessKeyId: string; secretAccessKey: string };
}

export interface KmsConfig {
  region: string;
  endpoint: string | undefined;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/** Every invalid variable, one line each, never its value. */
function configErrorOf(error: z.ZodError): ConfigError {
  const problems = error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
  return new ConfigError(`Invalid configuration:\n${problems.join('\n')}`);
}

/** Reads DATABASE_URL alone, for a command that needs nothing else. Throws a ConfigError when it is invalid. */
export function loadDatabaseUrl(environment: Record<string, string | undefined>): string {
  const result = databaseEnvironmentSchema.safeParse(environment);
  if (!result.success) {
    throw configErrorOf(result.error);
  }
  return result.data.DATABASE_URL;
}

/**
 * Reads the server configuration from environment variables. Throws a
 * ConfigError naming every invalid variable. Values are never echoed, because
 * the database URL carries a password.
 */
export function loadConfig(environment: Record<string, string | undefined>): Config {
  const result = environmentSchema.safeParse(environment);
  if (!result.success) {
    throw configErrorOf(result.error);
  }

  const { DATABASE_URL, PUBLIC_URL, HOST, PORT, LOG_LEVEL, TRUST_PROXY, COOKIE_DOMAIN, CONSOLE_ORIGIN, INSTALLATION_TOKEN, ACCOUNT_TOKEN_ISSUER, KMS_REGION, KMS_ENDPOINT } = result.data;
  return {
    databaseUrl: DATABASE_URL,
    pluginTargets: result.data.PLUGIN_TARGETS,
    publicUrl: PUBLIC_URL,
    host: HOST,
    port: PORT,
    logLevel: LOG_LEVEL,
    shouldTrustProxy: TRUST_PROXY === 'true',
    cookieDomain: COOKIE_DOMAIN,
    consoleOrigin: CONSOLE_ORIGIN ?? new URL(PUBLIC_URL).origin,
    installationToken: INSTALLATION_TOKEN,
    accountTokenIssuer: ACCOUNT_TOKEN_ISSUER,
    kms: KMS_REGION === undefined ? undefined : { region: KMS_REGION, endpoint: KMS_ENDPOINT },
    mediaStore: mediaStoreOf(result.data),
    mediaTransfersAtOnce: result.data.MEDIA_TRANSFERS_AT_ONCE,
  };
}

/**
 * What the server warns of when it starts, one line each: a plain http
 * PUBLIC_URL or CONSOLE_ORIGIN beyond localhost. The console origin is named
 * only when it is not the public URL's own.
 */
export function startupWarnings(config: Pick<Config, 'publicUrl' | 'consoleOrigin'>): string[] {
  const isOwnOrigin = config.consoleOrigin === new URL(config.publicUrl).origin;
  return [
    plainHttpWarning('PUBLIC_URL', config.publicUrl),
    isOwnOrigin ? undefined : plainHttpWarning('CONSOLE_ORIGIN', config.consoleOrigin),
  ].filter((warning) => warning !== undefined);
}

