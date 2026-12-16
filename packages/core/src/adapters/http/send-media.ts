/** Streams responses from the media procedure without buffering files in the server. */
import { Readable } from 'node:stream';
import { isPreviewImage } from '@aeolus-fleet/common/rules';
import type { FastifyReply } from 'fastify';

import type { Context } from '../trpc/context.js';
import { downloadedMediaSchema } from '../trpc/media-download.js';
import { callShip, refusalBody, type MEDIA_DOWNLOADS } from '../trpc/ship-contract.js';

export async function sendMedia({ download, ctx, input, reply, isImagePreview = false }: {
  download: (typeof MEDIA_DOWNLOADS)[number];
  ctx: Context;
  input: unknown;
  reply: FastifyReply;
  isImagePreview?: boolean;
}): Promise<FastifyReply> {
  if (isImagePreview) void reply.header('cache-control', 'no-store');
  const closing = new AbortController();
  reply.raw.once('close', () => { closing.abort(); });
  const result = await callShip(download, {
    ctx,
    input: typeof input === 'object' && input !== null ? { ...input, download: closing.signal } : { download: closing.signal },
    log: reply.request.log,
  });
  if (!result.isOk) return reply.code(result.refusal.httpStatus).send(refusalBody(result.refusal));
  const file = downloadedMediaSchema.parse(result.output);
  if (isImagePreview && !isPreviewImage(file.contentType)) {
    file.close();
    return reply.code(415).send({ message: 'This attachment cannot be opened as an image' });
  }
  const stream = Readable.from(file.bytes, { objectMode: false });
  stream.once('close', () => { file.close(); });
  if (closing.signal.aborted) stream.destroy();
  else closing.signal.addEventListener('abort', () => stream.destroy(), { once: true });
  return reply.headers({
    'content-type': file.contentType,
    'content-length': String(file.length),
    'content-disposition': isImagePreview ? 'inline' : 'attachment',
    ...(isImagePreview ? { 'content-security-policy': "default-src 'none'; sandbox" } : {}),
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  }).send(stream);
}
