import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig, startupWarnings } from './config.js';

const databaseUrl = 'postgresql://aeolus:s3cret@localhost:5432/aeolus';
const publicUrl = 'https://fleet.example.com';
const required = { DATABASE_URL: databaseUrl, PUBLIC_URL: publicUrl };const mediaSecret = 'media-store-config-test-secret-1234';
const mediaStore = {
  MEDIA_STORE_BUCKET: 'fleet-media',
  MEDIA_STORE_REGION: 'eu-central-1',
  MEDIA_STORE_ACCESS_KEY_ID: 'media-key-id',
  MEDIA_STORE_SECRET_ACCESS_KEY: mediaSecret,
};

describe('loadConfig', () => {  it('refuses plaintext plugin context dispatch outside the internal network without echoing the shared secret', () => {
    // Given a deployment target carrying a shared secret on a public HTTP endpoint.
    const secret = 'private-plugin-config-test-secret-1234';
    const target = { fleetId: 'flt_00000000000000000000000001', pluginShipId: 'shp_00000000000000000000000002', url: 'http://203.0.113.10/internal/plugin-context', secret };
    // When the server reads its deployment settings.
    const load = () => loadConfig({ ...required, PLUGIN_TARGETS: JSON.stringify([target]) });
    // Then it refuses without exposing the configured secret.
    expect(load).toThrow(/PLUGIN_TARGETS/);
    expect(load).not.toThrow(secret);
  });

  it('configures an internal plugin endpoint independently of fleet data', () => {
    // Given a private-network endpoint and its per-plugin deployment secret.
    const target = { fleetId: 'flt_00000000000000000000000001', pluginShipId: 'shp_00000000000000000000000002', url: 'http://10.1.2.3/internal/plugin-context', secret: 'private-plugin-config-test-secret-1234' };
    // When core reads deployment configuration.
    const config = loadConfig({ ...required, PLUGIN_TARGETS: JSON.stringify([target]) });
    // Then it has exactly the server-configured target.
    expect(config.pluginTargets).toEqual([target]);
  });

  it('applies defaults for everything but the database URL and the public URL', () => {
    expect(loadConfig(required)).toEqual({
      databaseUrl,
      pluginTargets: [],
      publicUrl,
      host: '127.0.0.1',
      port: 4000,
      logLevel: 'info',
      shouldTrustProxy: false,
      cookieDomain: undefined,
      consoleOrigin: publicUrl,
      installationToken: undefined,
      accountTokenIssuer: undefined,
      kms: undefined,
      mediaStore: undefined,
      mediaTransfersAtOnce: 8,
    });
  });

  it("reads the KMS region the installation's principal uses for sealed fleets; without one no fleet can be sealed (decision 0068)", () => {
    expect(loadConfig({ ...required, KMS_REGION: 'eu-west-1' }).kms).toEqual({ region: 'eu-west-1', endpoint: undefined });
  });

  it('reads another KMS endpoint than AWS\'s own, such as LocalStack\'s', () => {
    expect(loadConfig({ ...required, KMS_REGION: 'eu-west-1', KMS_ENDPOINT: 'http://localhost:4566' }).kms).toEqual({
      region: 'eu-west-1',
      endpoint: 'http://localhost:4566',
    });
  });

  it('refuses a KMS endpoint that is no http URL, and one without a region', () => {
    expect(() => loadConfig({ ...required, KMS_REGION: 'eu-west-1', KMS_ENDPOINT: 'localstack' })).toThrow(/KMS_ENDPOINT/);
    expect(() => loadConfig({ ...required, KMS_ENDPOINT: 'http://localhost:4566' })).toThrow(/KMS_REGION/);
  });
  it("reads the media store's bucket, region and keys; without them the server has no media (decision 0076)", () => {
    expect(loadConfig({ ...required, ...mediaStore }).mediaStore).toEqual({
      bucket: 'fleet-media',
      region: 'eu-central-1',
      endpoint: undefined,
      credentials: { accessKeyId: 'media-key-id', secretAccessKey: mediaSecret },
    });
  });

  it("reads another endpoint than AWS S3's own, such as an S3-compatible store's", () => {
    expect(loadConfig({ ...required, ...mediaStore, MEDIA_STORE_ENDPOINT: 'https://objects.example.com' }).mediaStore?.endpoint).toBe('https://objects.example.com');
  });

  it('refuses a media store set in part, naming each variable it misses and never the secret', () => {
    const load = () => loadConfig({ ...required, MEDIA_STORE_BUCKET: 'fleet-media', MEDIA_STORE_SECRET_ACCESS_KEY: mediaSecret });

    expect(load).toThrow(/MEDIA_STORE_REGION: must be set with the other MEDIA_STORE variables/);
    expect(load).toThrow(/MEDIA_STORE_ACCESS_KEY_ID: must be set with the other MEDIA_STORE variables/);
    expect(load).not.toThrow(mediaSecret);
  });

  it('reads how many media transfers the server carries at once, 8 unless set (decision 0076, R15)', () => {
    expect(loadConfig({ ...required, MEDIA_TRANSFERS_AT_ONCE: '20' }).mediaTransfersAtOnce).toBe(20);
  });

  it('refuses a number of media transfers at once that is no whole number of at least 1', () => {
    for (const value of ['0', '-1', '2.5', 'eight']) {
      expect(() => loadConfig({ ...required, MEDIA_TRANSFERS_AT_ONCE: value })).toThrow(/MEDIA_TRANSFERS_AT_ONCE/);
    }
  });

  it('refuses a media store endpoint that is no http URL, and one without a bucket', () => {
    expect(() => loadConfig({ ...required, ...mediaStore, MEDIA_STORE_ENDPOINT: 'objects' })).toThrow(/MEDIA_STORE_ENDPOINT/);
    expect(() => loadConfig({ ...required, MEDIA_STORE_ENDPOINT: 'https://objects.example.com' })).toThrow(/MEDIA_STORE_BUCKET/);
  });

  it("reads the account app's URL, the issuer whose account tokens core trusts; without one it trusts none", () => {
    expect(loadConfig({ ...required, ACCOUNT_TOKEN_ISSUER: 'https://account-app.example.com' }).accountTokenIssuer).toBe('https://account-app.example.com');
  });

  it('refuses an account token issuer that is no https URL', () => {
    expect(() => loadConfig({ ...required, ACCOUNT_TOKEN_ISSUER: 'accountApp' })).toThrow(/ACCOUNT_TOKEN_ISSUER/);
    expect(() => loadConfig({ ...required, ACCOUNT_TOKEN_ISSUER: 'http://account-app.example.com' })).toThrow(/ACCOUNT_TOKEN_ISSUER/);
  });

  it('reads the installation token, which opens the installation procedures; without one they are off', () => {
    const token = 'aeolus_installation_0123456789abcdef0123';

    expect(loadConfig({ ...required, INSTALLATION_TOKEN: token }).installationToken).toBe(token);
  });

  it('refuses an installation token under 32 characters, and never echoes it', () => {
    expect(() => loadConfig({ ...required, INSTALLATION_TOKEN: 'short-token' })).toThrow(/INSTALLATION_TOKEN: .*32/);
    expect(() => loadConfig({ ...required, INSTALLATION_TOKEN: 'short-token' })).not.toThrow(/short-token/);
  });

  it("takes the public URL's origin as the console origin when none is configured: web and server behind one host", () => {
    expect(loadConfig({ ...required, PUBLIC_URL: 'https://Fleet.example.com:443/aeolus/' }).consoleOrigin).toBe(
      'https://fleet.example.com',
    );
  });

  it('reads the cookie domain and the console origin, so the console can run on another host under one domain', () => {
    expect(
      loadConfig({ ...required, COOKIE_DOMAIN: 'fleet.example.com', CONSOLE_ORIGIN: 'https://console.fleet.example.com' }),
    ).toMatchObject({ cookieDomain: 'fleet.example.com', consoleOrigin: 'https://console.fleet.example.com' });
  });

  it.each([
    { label: 'a trailing slash', origin: 'http://localhost:3000/', expected: 'http://localhost:3000' },
    { label: 'capitals in the host', origin: 'https://Console.Fleet.example.com', expected: 'https://console.fleet.example.com' },
    { label: 'the default port', origin: 'https://console.fleet.example.com:443', expected: 'https://console.fleet.example.com' },
  ])('takes the console origin with $label as the origin a browser sends', ({ origin, expected }) => {
    expect(loadConfig({ ...required, CONSOLE_ORIGIN: origin }).consoleOrigin).toBe(expected);
  });

  it.each(['https://fleet.example.com', 'fleet.example.com/console', '.fleet.example.com', 'fleet example.com'])(
    'rejects %j as the cookie domain: it is a domain name alone',
    (domain) => {
      expect(() => loadConfig({ ...required, COOKIE_DOMAIN: domain })).toThrow(/COOKIE_DOMAIN/);
    },
  );

  it.each([
    'console.fleet.example.com',
    'ftp://console.fleet.example.com',
    'https://console.fleet.example.com/sign-in',
    'https://console.fleet.example.com/?next=1',
    'https://operator@console.fleet.example.com',
  ])(
    'rejects %j as the console origin: it is an http or https origin without a path',
    (origin) => {
      expect(() => loadConfig({ ...required, CONSOLE_ORIGIN: origin })).toThrow(/CONSOLE_ORIGIN/);
    },
  );

  it('trusts a reverse proxy only when told to', () => {
    expect(loadConfig({ ...required, TRUST_PROXY: 'true' }).shouldTrustProxy).toBe(true);
    expect(loadConfig({ ...required, TRUST_PROXY: 'false' }).shouldTrustProxy).toBe(false);
    expect(() => loadConfig({ ...required, TRUST_PROXY: 'yes' })).toThrow(/TRUST_PROXY/);
  });

  it('reads host, port and log level', () => {
    const config = loadConfig({ ...required, HOST: '0.0.0.0', PORT: '8080', LOG_LEVEL: 'debug' });

    expect(config).toMatchObject({ host: '0.0.0.0', port: 8080, logLevel: 'debug' });
  });

  it('names a missing public URL, the fleet URL a starting prompt carries', () => {
    expect(() => loadConfig({ DATABASE_URL: databaseUrl })).toThrow(/PUBLIC_URL/);
  });

  it.each(['fleet.example.com', 'ftp://fleet.example.com'])(
    'rejects %j as the public URL: it is http or https',
    (url) => {
      expect(() => loadConfig({ ...required, PUBLIC_URL: url })).toThrow(/PUBLIC_URL/);
    },
  );

  it('takes an http public URL, as on a development machine', () => {
    expect(loadConfig({ ...required, PUBLIC_URL: 'http://127.0.0.1:4000' }).publicUrl).toBe('http://127.0.0.1:4000');
  });

  it('names a missing database URL', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a database URL that is not Postgres', () => {
    expect(() => loadConfig({ DATABASE_URL: 'mysql://aeolus:s3cret@localhost/aeolus' })).toThrow(/DATABASE_URL/);
  });

  it('names every invalid variable at once', () => {
    expect(() => loadConfig({ PORT: 'eighty', LOG_LEVEL: 'loud' })).toThrow(
      /DATABASE_URL[\s\S]*PUBLIC_URL[\s\S]*PORT[\s\S]*LOG_LEVEL/,
    );
  });

  it('never echoes a value, so a password cannot leak', () => {
    const message = errorMessageOf(() =>
      loadConfig({ DATABASE_URL: 'mysql://aeolus:s3cret@localhost/aeolus', PUBLIC_URL: publicUrl }),
    );

    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('s3cret');
  });
});

function errorMessageOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('expected the action to throw');
}

describe('startupWarnings', () => {
  it('is none with https, or on localhost', () => {
    expect(startupWarnings(loadConfig(required))).toEqual([]);
    expect(startupWarnings(loadConfig({ ...required, PUBLIC_URL: 'http://localhost:4000', CONSOLE_ORIGIN: 'http://localhost:3000' }))).toEqual([]);
  });

  it('warns once of a plain http PUBLIC_URL beyond localhost, which the console origin defaults to', () => {
    expect(startupWarnings(loadConfig({ ...required, PUBLIC_URL: 'http://fleet.example.com' }))).toEqual([
      expect.stringMatching(/^PUBLIC_URL is plain http on fleet\.example\.com: /),
    ]);
  });

  it('warns of a plain http CONSOLE_ORIGIN beyond localhost', () => {
    expect(startupWarnings(loadConfig({ ...required, CONSOLE_ORIGIN: 'http://console.example.com' }))).toEqual([
      expect.stringMatching(/^CONSOLE_ORIGIN is plain http on console\.example\.com: /),
    ]);
  });

  it('warns of both, one line each', () => {
    const warnings = startupWarnings(loadConfig({ ...required, PUBLIC_URL: 'http://fleet.example.com', CONSOLE_ORIGIN: 'http://console.example.com' }));

    expect(warnings).toHaveLength(2);
    expect(warnings.every((warning) => !warning.includes('\n'))).toBe(true);
  });
});

