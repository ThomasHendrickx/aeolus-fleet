import type { LocationKind } from '@aeolus-fleet/common';
import { Package, Sparkles } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { HarnessUnknown } from '../../../../components/molecules/harness-unknown';
import { harnessWord } from '../../../../lib/harness';
import { locationKindWord } from '../../../../lib/location';
import { isSoftwareModel, modelStatedWords } from '../../../../lib/model-tag';

const LINK = 'rounded-xs text-foreground underline-offset-3 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

export interface ShipFactsProps {
  /** The harness its session stated; null while no session crews it. */
  harness: string | null;
  /** An agent ship crewed by a session that stated no harness (aeolus-fleet#1408). */
  isHarnessUnknown?: boolean;
  /** Where its session runs; null while none does. */
  location: { kind: LocationKind; description: string | null } | null;
  /** The last model its sessions stated, and when. */
  model: { id: string; statedAt: string } | null;
  /** The computer that serves it: its trierarch, linked, or the place its session named. */
  computer: { name: string; href?: string } | null;
  /** Its owner's ship; none for argo and the viewer, which no ship owns. */
  owner: { name: string; href: string } | null;
  /** The Usage page filtered to this ship; none without the trierarch plugin. */
  usageHref?: string;
  now: Date;
}

/**
 * The one line of key facts under a ship's statement (docs/design/ship-page,
 * view 1): its harness and where it runs, its model, the computer that serves
 * it, its owner and its usage, each apart by a middle dot. A fact the ship
 * does not have leaves the line; the line wraps on a narrow screen.
 */
export function ShipFacts({ harness, isHarnessUnknown = false, location, model, computer, owner, usageHref, now }: ShipFactsProps) {
  const runsOn = [harness === null ? null : harnessWord(harness), location === null ? null : location.kind === 'OTHER' && location.description !== null ? location.description : locationKindWord(location.kind)].filter((word) => word !== null);
  const ModelIcon = model !== null && isSoftwareModel(model.id) ? Package : Sparkles;
  const facts: { key: string; fact: ReactNode }[] = [
    ...(runsOn.length === 0 && !isHarnessUnknown
      ? []
      : [
          {
            key: 'runs-on',
            fact: (
              <span data-testid="ship-runs-on" className="inline-flex items-center gap-1.5">
                {harness === null && isHarnessUnknown ? <HarnessUnknown /> : null}
                {runsOn.join(' · ')}
              </span>
            ),
          },
        ]),
    ...(model === null
      ? []
      : [
          {
            key: 'model',
            fact: (
              <span data-testid="ship-model" title={modelStatedWords(model, now)} className="inline-flex min-w-0 items-center gap-1.25 font-mono text-id text-foreground [&_svg]:size-(--size-icon-sm) [&_svg]:shrink-0">
                <ModelIcon aria-hidden />
                <span className="wrap-anywhere">{model.id}</span>
              </span>
            ),
          },
        ]),
    ...(computer === null
      ? []
      : [
          {
            key: 'computer',
            fact: (
              <span data-testid="ship-computer">
                on{' '}
                {computer.href === undefined ? (
                  <span className="text-foreground">{computer.name}</span>
                ) : (
                  <Link href={computer.href} className={LINK}>
                    {computer.name}
                  </Link>
                )}
              </span>
            ),
          },
        ]),
    ...(owner === null
      ? []
      : [
          {
            key: 'owner',
            fact: (
              <span data-testid="ship-owned-by">
                owned by{' '}
                <Link href={owner.href} className={LINK}>
                  {owner.name}
                </Link>
              </span>
            ),
          },
        ]),
    ...(usageHref === undefined
      ? []
      : [
          {
            key: 'usage',
            fact: (
              <Link href={usageHref} data-testid="ship-usage" className={LINK}>
                Usage
              </Link>
            ),
          },
        ]),
  ];
  if (facts.length === 0) {
    return null;
  }
  return (
    <ul data-testid="ship-facts" aria-label="Key facts" className="flex min-w-0 flex-wrap items-center gap-y-0.5 text-meta text-muted-foreground">
      {facts.map(({ key, fact }, index) => (
        <li key={key} className="inline-flex min-w-0 items-center">
          {index === 0 ? null : (
            <span aria-hidden className="px-2">
              ·
            </span>
          )}
          {fact}
        </li>
      ))}
    </ul>
  );
}
