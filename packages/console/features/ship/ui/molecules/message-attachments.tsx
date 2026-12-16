import type { MediaMetadata } from '@aeolus-fleet/common';
import { Paperclip } from 'lucide-react';

const BYTE_COUNT = new Intl.NumberFormat('en-US');

export function MessageAttachments({ media }: { media: readonly MediaMetadata[] | undefined }) {
  if (media === undefined || media.length === 0) return null;
  return (
    <ul aria-label="Attachments" className="mt-2 flex min-w-0 flex-col gap-1">
      {media.map((file) => (
        <li key={file.id} className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-meta text-muted-foreground">
          <Paperclip aria-hidden className="size-(--size-icon-sm) shrink-0" />
          <span className="wrap-anywhere">{file.name ?? 'Unnamed attachment'}</span>
          <span className="wrap-anywhere font-mono text-id">{file.contentType}</span>
          <span className="tabular-nums">{BYTE_COUNT.format(file.bytes)} {file.bytes === 1 ? 'byte' : 'bytes'}</span>
        </li>
      ))}
    </ul>
  );
}
