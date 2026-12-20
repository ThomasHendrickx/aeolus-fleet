/**
 * The Aeolus mark (a sail in the wind over the water), as an icon: drawn in
 * the current text colour and sized by its container, as the app icons
 * beside it are. The Aeolus app's own icon in the apps and fleets picker.
 */
import { useId, type SVGProps } from 'react';

/** What an app icon takes: a class, and whether it is hidden from assistive technology. */
export type AeolusMarkProps = Pick<SVGProps<SVGSVGElement>, 'className' | 'aria-hidden'>;

export function AeolusMark({ className, 'aria-hidden': isHidden }: AeolusMarkProps) {
  // The mark shows in the bar and in the panel at once: each copy keeps its own mask.
  const wind = useId();
  return (
    <svg data-testid="aeolus-mark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden={isHidden} className={className}>
      <mask id={wind} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
        <rect width="64" height="64" fill="#fff" />
        <path d="M0 34 C14 29 26 38 64 30" stroke="#000" strokeWidth="5" />
      </mask>
      <g mask={`url(#${wind})`}>
        <path d="M30 6 L15.5 48" stroke="currentColor" strokeWidth="7" strokeLinecap="round" />
        <path d="M34.5 5 C44 17 50.5 31 52.5 48 H34.5 Z" fill="currentColor" />
      </g>
      <path
        d="M7 53.5 H57 L52.4 59.2 C47.5 59.2 46.6 60.9 42.2 60.9 C37.8 60.9 36.6 59.2 32 59.2 C27.4 59.2 26.2 60.9 21.8 60.9 C17.4 60.9 16.5 59.2 11.6 59.2 Z"
        fill="currentColor"
      />
    </svg>
  );
}
