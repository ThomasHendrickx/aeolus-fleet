/** Bytes for the media tests: made to tell apart, given as a stream and read back from one. */

/** How many bytes a chunk of a stream holds, as a request body arrives in chunks. */
export const CHUNK_BYTES = 64 * 1024;

/** Bytes that differ from place to place, so a chunk lost, repeated or moved shows. Another seed gives other bytes. */
export function someBytes(length: number, seed = 1): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) {
    bytes[index] = (index * 31 + seed * 17) % 251;
  }
  return bytes;
}

/** The bytes as a stream of chunks, as a request body arrives. */
export async function* inChunks(bytes: Uint8Array, chunkBytes = CHUNK_BYTES): AsyncGenerator<Uint8Array> {
  for (let start = 0; start < bytes.length; start += chunkBytes) {
    await Promise.resolve();
    yield bytes.subarray(start, start + chunkBytes);
  }
}

/** Every byte a stream gives. */
export async function bytesOf(stream: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}
