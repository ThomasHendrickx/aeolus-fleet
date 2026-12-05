'use client';

import type { ShipId } from '@aeolus-fleet/common';
import { UserRound } from 'lucide-react';
import { useId, useState } from 'react';

import { Button, Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, dialogSurface, DialogTitle, InlineError, Label } from '@aeolus-fleet/ui';
import { Combobox, type ComboboxOption } from '../../../../components/atoms/combobox';

/** A ship that may own another, by id and name. */
export interface OwnerChoice {
  id: ShipId;
  name: string;
}

interface ChangeOwnerDialogProps {
  shipName: string;
  shipId: ShipId;
  /** The ship that owns it now: in the field when the dialog opens, and Change owner stays off while it is picked. */
  currentOwner: OwnerChoice;
  /** The fleet's active person, agent and app ships whose names hold what was typed; undefined until read. */
  ownerShips: readonly OwnerChoice[] | undefined;
  /** argo, offered last and apart; `isYou` when this session is argo's. Undefined until read. */
  argo: (OwnerChoice & { isYou: boolean }) | undefined;
  /** What was typed in the field: the owner ships whose names hold it are read. */
  onQueryChange?: (query: string) => void;
  hasMoreOwnerShips?: boolean;
  isLoadingMoreOwnerShips?: boolean;
  onLoadMoreOwnerShips?: () => void;
  /** The owner ships could not be read: why, and how to read them again. */
  readFailure?: { message: string; onRetry: () => void };
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  isPending: boolean;
  /** The fleet's reason the last try was refused; the dialog stays open with the pick kept. */
  error?: string;
  onSubmit: (ownerShipId: ShipId) => void;
}

const CURRENT = <span className="text-meta text-muted-foreground">Current</span>;

/** The open dialog's field: it starts at the current owner each time it opens. */
function ChangeOwnerDialogBody({ shipName, shipId, currentOwner, ownerShips, argo, onQueryChange, hasMoreOwnerShips, isLoadingMoreOwnerShips, onLoadMoreOwnerShips, readFailure, isPending, error, onSubmit }: Omit<ChangeOwnerDialogProps, 'isOpen' | 'onOpenChange'>) {
  const ownerId = useId();
  const hintId = useId();
  const [picked, setPicked] = useState<OwnerChoice | null>(currentOwner);
  const canChange = picked !== null && picked.id !== currentOwner.id;
  // The current owner is offered even where the search did not find it, so the field opens with it.
  const otherShips = (ownerShips ?? []).filter((ship) => ship.id !== shipId);
  const isCurrentListed = currentOwner.id === argo?.id || otherShips.some((ship) => ship.id === currentOwner.id);
  const withCurrent = isCurrentListed ? otherShips : [currentOwner, ...otherShips];
  const ships = picked !== null && picked.id !== argo?.id && !withCurrent.some((ship) => ship.id === picked.id) ? [picked, ...withCurrent] : withCurrent;
  const choices: readonly OwnerChoice[] = argo === undefined ? ships : [...ships, argo];
  const options: ComboboxOption[] = ships.map((ship) => ({ value: ship.id, label: ship.name, ...(ship.id === currentOwner.id ? { trailing: CURRENT } : {}) }));
  const apartOptions: ComboboxOption[] =
    argo === undefined
      ? []
      : [
          {
            value: argo.id,
            label: argo.isYou ? `${argo.name} (you)` : argo.name,
            trailing: <span className="text-meta text-muted-foreground">No person answers</span>,
          },
        ];

  return (
    <form
      noValidate
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        if (canChange) {
          onSubmit(picked.id);
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>Change the owner of {shipName}</DialogTitle>
        <DialogDescription>An owner is an active person ship, agent, app or argo.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={ownerId}>Owner</Label>
        <Combobox
          id={ownerId}
          options={options}
          apartOptions={apartOptions}
          hasListButton
          value={picked?.id ?? null}
          onValueChange={(value) => {
            setPicked(choices.find((choice) => choice.id === value) ?? null);
          }}
          {...(onQueryChange === undefined ? {} : { onQueryChange })}
          listAction={hasMoreOwnerShips ? (
            <Button type="button" variant="ghost" disabled={isLoadingMoreOwnerShips} onClick={onLoadMoreOwnerShips}>
              {isLoadingMoreOwnerShips ? 'Loading ships' : 'Load more ships'}
            </Button>
          ) : undefined}
          emptyText={(query) => `No ship is named ${query}.`}
          leadingIcon={<UserRound />}
          placeholder={ownerShips === undefined ? 'Reading the ships' : 'Pick an owner'}
          aria-describedby={hintId}
          data-testid="change-owner-field"
        />
        {readFailure === undefined ? (
          <p id={hintId} className="text-meta text-muted-foreground">
            The owner of {shipName}: its questions, gates and trouble go to that ship.
          </p>
        ) : (
          <div id={hintId}>
            <InlineError title="Couldn’t read the ships" description={`${readFailure.message}. Try again to pick another owner.`} onRetry={readFailure.onRetry} />
          </div>
        )}
      </div>
      {error === undefined ? null : <InlineError title="Couldn’t change the owner" description={`${error.replace(/\.$/, '')}. Nothing changed.`} />}
      <DialogFooter>
        <DialogClose render={<Button type="button" disabled={isPending} />}>Cancel</DialogClose>
        <Button type="submit" variant="primary" isLoading={isPending} disabled={!canChange} data-testid="change-owner-submit">
          {isPending ? 'Changing owner' : 'Change owner'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Change a ship's owner (docs/design/ship-owners, "The Owner control on the
 * ship page"): the fleet's active person, agent and app ships, the current owner marked,
 * then argo apart, the fallback no person answers for. The dialog is the
 * confirm (Q4): Change owner stays off until another owner is picked; a
 * refusal shows the fleet's reason and that nothing changed. Desktop: a
 * dialog; phone: full screen.
 */
export function ChangeOwnerDialog(props: ChangeOwnerDialogProps) {
  const { isOpen, onOpenChange, isPending } = props;
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(isNowOpen) => {
        if (!isPending) {
          onOpenChange(isNowOpen);
        }
      }}
    >
      <DialogContent data-testid="change-owner-dialog" className={dialogSurface.phoneFullScreen}>
        <ChangeOwnerDialogBody {...props} />
      </DialogContent>
    </Dialog>
  );
}
