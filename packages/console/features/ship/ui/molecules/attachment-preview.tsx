import { Button } from '@aeolus-fleet/ui';
import { useState } from 'react';

/** Opens a raster image in its message row and reports the browser's load outcome. */
export function AttachmentPreview({ name, url }: { name: string; url: string }) {
  const [state, setState] = useState<'idle' | 'pending' | 'success' | 'failure'>('idle');
  const isPending = state === 'pending';
  const isOpen = state === 'success';
  const label = isOpen ? 'Close image' : isPending ? 'Opening image…' : state === 'failure' ? 'Try again' : 'Open image';

  return (
    <div data-state={state} className="contents">
      <Button
        size="xs"
        variant="ghost"
        data-testid="ship-attachment-preview"
        aria-label={`${label}: ${name}`}
        aria-expanded={isOpen}
        isLoading={isPending}
        onClick={() => { setState(isOpen ? 'idle' : 'pending'); }}
      >
        {label}
      </Button>
      {state === 'failure' ? <p role="alert" className="basis-full">Couldn’t open the image. Try again.</p> : null}
      {isPending || isOpen ? (
        <div className={isPending ? 'hidden' : 'basis-full'}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Only the browser loads this image with the console session. */}
          <img
            src={url}
            alt={name}
            crossOrigin="use-credentials"
            className="max-w-full rounded-md"
            onLoad={() => { setState('success'); }}
            onError={() => { setState('failure'); }}
          />
        </div>
      ) : null}
    </div>
  );
}
