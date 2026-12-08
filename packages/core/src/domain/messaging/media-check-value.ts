/**
 * Outbound port: makes a media file's check value, the SHA-256 of its plain
 * bytes in hex, as the bytes pass (decision 0076, R5). Core keeps it with the
 * media file to tell a repeat of a put's key from a reuse, and never answers
 * it.
 */
export interface MediaCheckValues {
  begin(): RunningCheckValue;
}

/** A check value in the making: every byte that passes is added, in order. */
export interface RunningCheckValue {
  add(chunk: Uint8Array): void;
  /** The check value of every byte added. Asked once, at the end. */
  end(): string;
}
