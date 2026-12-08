import { createAwsKmsKeyVault } from './adapters/kms/aws-kms-key-vault.js';
import { createS3MediaStore } from './adapters/s3/s3-media-store.js';
import { migrateDatabase } from './adapters/prisma/migrate.js';
import { startTelemetry } from './adapters/telemetry/telemetry.js';
import { createApp } from './app.js';
import { loadConfig, startupWarnings } from './config.js';

/**
 * `aeolus-core start`: migrates the database, then serves the fleet until
 * SIGINT or SIGTERM. A stop ends the wake streams and closes idle
 * connections at once (see app.ts), then sends the telemetry still buffered.
 * Telemetry starts first, so the server's database client is traced too.
 */
export async function start(): Promise<void> {
  const config = loadConfig(process.env);
  await migrateDatabase(config.databaseUrl);
  const telemetry = await startTelemetry(process.env);
  const server = createApp({
    databaseUrl: config.databaseUrl,
    pluginTargets: config.pluginTargets,
    publicUrl: config.publicUrl,
    logger: { level: config.logLevel },
    shouldTrustProxy: config.shouldTrustProxy,
    cookieDomain: config.cookieDomain,
    consoleOrigin: config.consoleOrigin,
    installationToken: config.installationToken,
    accountTokenIssuer: config.accountTokenIssuer,
    ...(config.kms === undefined ? {} : { keyVault: createAwsKmsKeyVault(config.kms) }),
    ...(config.mediaStore === undefined
      ? {}
      : {
          mediaStore: createS3MediaStore({
            ...config.mediaStore,
            // Called only once the server runs, so the server's own log is there by then.
            log: { warn: (fields, message) => { server.log.warn(fields, message); } },
          }),
        }),
    mediaTransfersAtOnce: config.mediaTransfersAtOnce,
  });
  for (const warning of startupWarnings(config)) {
    server.log.warn(warning);
  }

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      server.log.info({ signal }, 'shutting down');
      void server
        .close()
        .then(() => telemetry?.shutdown())
        .then(() => process.exit(0));
    });
  }

  await server.listen({ host: config.host, port: config.port });
}
