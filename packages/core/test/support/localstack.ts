import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { inject } from 'vitest';

import { LOCALSTACK_IMAGE } from '../../src/testing/container-images.js';
import { testContainerLabels } from '../../src/testing/container-sweeper.js';
import { stopContainer } from '../../src/testing/stop-container.js';

/** The one port LocalStack answers every service on. */
const EDGE_PORT = 4566;

/**
 * LocalStack with its KMS and S3 alone, waited for by its log. Its image checks its
 * health every 10 s, and on rootless Podman each run is a systemd unit of its
 * own (#554), so the container is created with no health check. It carries
 * the label of the test run, so the run's sweeper removes it.
 */
class TestLocalStack extends GenericContainer {
  constructor() {
    super(LOCALSTACK_IMAGE);
    this.withLabels(testContainerLabels(inject('testRun')));
    this.withEnvironment({ SERVICES: 'kms,s3' });
    this.withExposedPorts(EDGE_PORT);
    this.withWaitStrategy(Wait.forLogMessage(/^Ready\.$/m));
  }

  protected override async beforeContainerCreated(): Promise<void> {
    this.createOpts.Healthcheck = { Test: ['NONE'] };
    await super.beforeContainerCreated?.();
  }
}

export interface StartedLocalStack {
  readonly kmsEndpoint: string;
  readonly s3Endpoint: string;
  stop(): Promise<void>;
}

export async function startLocalStack(): Promise<StartedLocalStack> {
  const container: StartedTestContainer = await new TestLocalStack().start();
  const endpoint = `http://${container.getHost()}:${String(container.getMappedPort(EDGE_PORT))}`;
  return {
    kmsEndpoint: endpoint,
    s3Endpoint: endpoint,
    stop: async () => {
      await stopContainer({ name: 'LocalStack', stop: () => container.stop() });
    },
  };
}
