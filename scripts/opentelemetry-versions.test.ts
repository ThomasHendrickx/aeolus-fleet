import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

describe('OpenTelemetry dependencies', () => {
  it('installs one SDK and exporter release line', () => {
    const lock = z.object({ packages: z.record(z.string(), z.object({ version: z.string().optional() })) }).parse(
      JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8')),
    );
    const versions = (name: string) => Object.entries<{ version?: string }>(lock.packages)
      .filter(([path]) => path.endsWith(`/node_modules/@opentelemetry/${name}`) || path === `node_modules/@opentelemetry/${name}`)
      .map(([, pkg]) => pkg.version);

    expect(new Set(versions('api'))).toEqual(new Set(['1.10.0']));
    expect(new Set(versions('sdk-trace'))).toEqual(new Set(['3.1.2']));
    expect(new Set(versions('sdk-metrics'))).toEqual(new Set(['3.1.2']));
    expect(new Set(versions('sdk-node'))).toEqual(new Set(['0.302.0']));
    for (const protocol of ['grpc', 'http', 'proto']) {
      expect(new Set(versions(`exporter-trace-otlp-${protocol}`))).toEqual(new Set(['0.302.0']));
    }
    expect(versions('sdk-trace-base')).toEqual([]);
  });
});
