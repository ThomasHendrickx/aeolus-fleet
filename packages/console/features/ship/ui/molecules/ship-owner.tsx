import type { ShipId } from '@aeolus-fleet/common';
import Link from 'next/link';

import { Button, Skeleton } from '@aeolus-fleet/ui';

/** Who owns the ship: a person ship owns itself; any other its owner's ship, named once read. */
export type ShipOwnerView = { kind: 'itself' } | { kind: 'ship'; id: ShipId; name: string | undefined; isYou: boolean };

interface ShipOwnerProps {
  owner: ShipOwnerView;
  /** Opens Change owner; no button without it (no fleet:owner, a retired ship, a person ship). */
  onChange?: () => void;
}

/**
 * The Owner row's value on the ship page (docs/design/ship-owners, "The
 * Owner control on the ship page"): the owner's ship, linked to its page,
 * "argo (you)" when argo owns it and the session is argo's; a person ship
 * "Owns itself". Change owner sits on its row, at its end (Q1;
 * docs/design/ship-page, view 4), as Add label sits on the labels' row.
 */
export function ShipOwner({ owner, onChange }: ShipOwnerProps) {
  if (owner.kind === 'itself') {
    return <span data-testid="ship-owner-name">Owns itself</span>;
  }
  return (
    <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <span className="min-w-0">
        {owner.name === undefined ? (
          <Skeleton className="h-5 w-24" />
        ) : (
          <Link href={`/ships/${owner.id}`} data-testid="ship-owner-name" className="font-medium text-foreground underline underline-offset-2 wrap-anywhere">
            {owner.isYou ? `${owner.name} (you)` : owner.name}
          </Link>
        )}
      </span>
      {onChange === undefined ? null : (
        <Button type="button" size="xs" onClick={onChange} data-testid="ship-owner-change">
          Change owner…
        </Button>
      )}
    </span>
  );
}
