'use client';

import type { ListedShip, ShipDetail, ShipId } from '@aeolus-fleet/common';
import { Archive, Copy, Ellipsis, Inbox, KeyRound, Pen, Radio, Shapes, SquarePen, UserMinus, UserPlus, UserX, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useState, type ComponentType, type ReactNode } from 'react';

import {
  useFleetLabels,
  useGetStartingPrompt,
  usePingShip,
  useRecrewShip,
  useReleaseShip,
  useRenameShip,
  useRetireShip,
} from '../../../lib/fleet';
import { lazyDialog } from '../../../lib/lazy-dialog';
import { useAccess, type Access } from '../../../lib/access';
import { useConsoleConstants } from '../../../lib/console-constants';
import { retiredLabelsOf, retireLabelLines } from '../../../lib/labels';
import { sessionLocationName } from '../../../lib/location';
import { useIsShipNameTaken } from '../../../lib/ship-name-taken';
import { canPing } from '../../../lib/ping';
import { useShip } from '../../../lib/ship';
import { useSquadronsConnection } from '../../../lib/squadrons';
import { useRemoveMember, useSquadrons } from '../../../lib/squadrons-api';
import type { Squadron } from '../../../lib/squadrons-schemas';
import { otherMembersOfRole } from '../../../lib/squadrons-view';
import { isUnclaimedPromptOut } from '../../../lib/starting-prompt';
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger, showToast } from '@aeolus-fleet/ui';
import type { StartingPromptDialogState } from '../../../components/organisms/starting-prompt-dialog';

// Dialogs load when first opened, not with the page.
const ReleaseDialog = lazyDialog(() => import('../ui/organisms/release-dialog').then((module) => module.ReleaseDialog), (props) => props.isOpen);
const RemoveMemberDialog = lazyDialog(() => import('../../../components/organisms/remove-member-dialog').then((module) => module.RemoveMemberDialog), (props) => props.isOpen);
const RenameDialog = lazyDialog(() => import('../ui/organisms/rename-dialog').then((module) => module.RenameDialog), (props) => props.isOpen);
const RetireDialog = lazyDialog(() => import('../ui/organisms/retire-dialog').then((module) => module.RetireDialog), (props) => props.isOpen);
const StartingPromptDialog = lazyDialog(() => import('../../../components/organisms/starting-prompt-dialog').then((module) => module.StartingPromptDialog), (props) => props.isOpen);

type OpenDialog = 'release' | 'recrew' | 'retire' | 'rename' | 'prompt' | 'remove' | undefined;

/**
 * Where a ship's actions show: buttons on its page; the row menu of FleetTable,
 * a DropdownMenu on desktop and a bottom Sheet on phone; or the one next step
 * in a row's Report cell.
 */
export type ShipActionsLayout = 'buttons' | 'menu' | 'sheet' | 'next';

/** One action: its button label, its menu label, and what it does. */
interface ShipAction {
  key: string;
  label: string;
  menuLabel: string;
  /** Its mark in the row menu and sheet (docs/design/png/FleetTable.png). */
  icon: LucideIcon;
  testId: string;
  onSelect?: () => void;
  href?: string;
  isDisabled?: boolean;
  isLoading?: boolean;
  isDestructive?: boolean;
  isPrimary?: boolean;
  /** Menus only: Message, Copy ship id and Open inbox are not buttons on the ship page. */
  isMenuOnly?: boolean;
  /** What the session must be allowed to offer it; none for what only reads (Copy ship id, Open inbox, Open squadron). */
  needs?: 'canManage' | 'canSend';
}

type Member = Squadron['members'][number];

/** Compose, from the compose feature: app/ passes it in, since a feature never imports another. */
export type ComposeSlot = ComponentType<{ isOpen: boolean; onOpenChange: (isOpen: boolean) => void; toShipId?: ShipId }>;

/** A squadron member's Get new crew line flow, from the squadrons feature, passed in by app/ the same way. */
export type CrewLineFlowSlot = ComponentType<{
  of: { squadronId: string; member: Member; ship: ShipDetail | undefined } | undefined;
  children: (flow: { isReady: boolean; start: () => void; dialog: ReactNode }) => ReactNode;
}>;

interface ShipActionsProps {
  ship: ListedShip;
  /** Where the page names the current session. Other callers use the reported location. */
  sessionLocation?: string | null;
  layout?: ShipActionsLayout;
  compose: ComposeSlot;
  crewLineFlow: CrewLineFlowSlot;
}

/**
 * A ship's actions, each behind its designed dialog (docs/design/console-conventions.md,
 * "Destructive actions"), in the layout asked for: buttons on its page; FleetTable's row
 * menu, a DropdownMenu on desktop and a bottom Sheet on phone; or the row's
 * one next step (Get starting prompt for a ship awaiting crew, Get new crew
 * line for a silent member). The menu holds every action
 * (docs/design/png/FleetTable.png): a crewed ship Message this ship, Copy
 * ship id, Ping, Re-crew, Release, Rename and Retire; a ship awaiting crew
 * Message, Copy ship id, Get starting prompt, Rename and Retire; argo Open
 * inbox and Copy ship id; a retired ship Copy ship id. Ping needs no
 * confirm, and while a ping waits it shows that one instead of sending
 * another. A dialog reads the ship's counts first and opens once it has them,
 * so its numbers are exact and a retire never skips the typed confirm. A new
 * or re-crewed prompt shows once, in the StartingPromptDialog.
 *
 * With squadrons (docs/design/console-conventions.md, "Squadrons"): a flagship offers
 * only Open squadron, since retiring, releasing or renaming it would break its
 * squadron; a member offers Message, Copy ship id, Ping, Get new crew line,
 * Release and Remove from squadron, never Rename, Retire, Re-crew or Get
 * starting prompt. Not configured or not connected, squadrons adds nothing.
 * While a configured squadrons' connection is not yet known, and when
 * connected until its list first answers, only Message, Copy ship id and Ping
 * show, so a member is never offered Retire; a refetch never hides the
 * actions again.
 *
 * Each action shows only when the console session holds its scope (lib/access):
 * a viewer session, which reads only, is offered Copy ship id, Open inbox and
 * Open squadron. The viewer ship itself offers only Copy ship id: it is never
 * released, retired, renamed or pinged, and receives nothing (decision 0022).
 */
export function ShipActions({ ship, sessionLocation = sessionLocationName(ship.location), layout = 'buttons', compose, crewLineFlow: CrewLineFlow }: ShipActionsProps) {
  const connection = useSquadronsConnection();
  const squadrons = useSquadrons();
  const squadron = squadrons.data?.find(
    (each) => each.state !== 'disbanded' && (each.flagship.shipId === ship.id || each.members.some((member) => member.shipId === ship.id)),
  );
  const isMember = squadron !== undefined && squadron.flagship.shipId !== ship.id;
  // A member's new crew line asks first when it ends a session: that needs its in-flight count.
  const memberDetail = useShip(isMember && ship.status !== 'retired' ? ship.id : undefined);
  const member = squadron?.members.find((each) => each.shipId === ship.id);
  // Pending only until the connection is known and, when connected, until the list first answers: a refetch never hides known actions.
  const isMembershipPending = connection === 'unknown' || (connection === 'connected' && !squadrons.isFetched);
  return (
    <CrewLineFlow of={squadron && member ? { squadronId: squadron.id, member, ship: memberDetail.data ?? undefined } : undefined}>
      {(crewLine) => (
        <ShipActionsOf ship={ship} sessionLocation={sessionLocation} layout={layout} compose={compose} squadron={squadron} member={member} isMembershipPending={isMembershipPending} crewLine={crewLine} />
      )}
    </CrewLineFlow>
  );
}

/** The actions once the ship's squadron, if any, and its crew line flow are known. */
function ShipActionsOf({
  ship,
  sessionLocation,
  layout,
  compose: Compose,
  squadron,
  member,
  isMembershipPending,
  crewLine,
}: {
  ship: ListedShip;
  sessionLocation: string | null;
  layout: ShipActionsLayout;
  compose: ComposeSlot;
  squadron: Squadron | undefined;
  member: Member | undefined;
  isMembershipPending: boolean;
  crewLine: { isReady: boolean; start: () => void; dialog: ReactNode };
}) {
  const access = useAccess();
  const { shipHandleMaxLength } = useConsoleConstants();
  const [dialog, setDialog] = useState<OpenDialog>();
  const [isComposing, setIsComposing] = useState(false);
  const [replacedPrompt, setReplacedPrompt] = useState<{ issuedAt: string } | undefined>(undefined);
  const getStartingPrompt = useGetStartingPrompt();
  const releaseShip = useReleaseShip();
  const retireShip = useRetireShip();
  const recrewShip = useRecrewShip();
  const renameShip = useRenameShip();
  const pingShip = usePingShip();
  const [typedName, setTypedName] = useState('');
  const isNameTaken = useIsShipNameTaken(dialog === 'rename' ? typedName : '');
  const labels = useFleetLabels();
  const counted = useShip(dialog === 'release' || dialog === 'recrew' || dialog === 'retire' || dialog === 'remove' ? ship.id : undefined);
  const removeMember = useRemoveMember();

  const close = () => {
    setDialog(undefined);
  };
  const issued = getStartingPrompt.data ?? recrewShip.data;
  const promptState: StartingPromptDialogState = issued ? 'shown' : getStartingPrompt.isError ? 'error' : 'issuing';

  const issuePrompt = () => {
    recrewShip.reset();
    getStartingPrompt.mutate({ shipId: ship.id });
  };
  const requestPrompt = () => {
    getStartingPrompt.reset();
    recrewShip.reset();
    // No confirm: the dialog says the prompt it replaces stops working.
    setReplacedPrompt(isUnclaimedPromptOut(ship) && ship.startingPrompt ? { issuedAt: ship.startingPrompt.issuedAt } : undefined);
    setDialog('prompt');
    getStartingPrompt.mutate({ shipId: ship.id });
  };
  const open = (next: Exclude<OpenDialog, 'prompt' | undefined>) => () => {
    releaseShip.reset();
    retireShip.reset();
    recrewShip.reset();
    renameShip.reset();
    removeMember.reset();
    setDialog(next);
  };

  const ping = () => {
    pingShip.mutate(
      { shipId: ship.id },
      {
        onSuccess: ({ isNew }) => {
          showToast(
            isNew
              ? { title: `Pinged ${ship.name}`, description: 'Its session answers with pong on its next turn.', tone: 'success' }
              : { title: `A ping already waits for ${ship.name}`, description: 'Pings never stack: this is the one shown.', tone: 'info' },
          );
        },
        onError: (error) => {
          showToast({ title: `Couldn’t ping ${ship.name}`, description: error.message, tone: 'error' });
        },
      },
    );
  };

  const copyId = async () => {
    // The clipboard is missing outside a secure context, and may refuse: either way the id is shown to copy by hand.
    try {
      await navigator.clipboard.writeText(ship.id);
      showToast({ title: 'Ship id copied', description: ship.id, tone: 'success' });
    } catch {
      showToast({ title: 'Couldn’t copy the ship id', description: ship.id, tone: 'error' });
    }
  };
  const isFlagship = squadron?.flagship.shipId === ship.id;
  const message: ShipAction = { key: 'message', label: 'Message', menuLabel: 'Message this ship…', icon: SquarePen, testId: 'fleet-ship-message', onSelect: () => { setIsComposing(true); }, isMenuOnly: true, needs: 'canSend' };
  const copy: ShipAction = { key: 'copy', label: 'Copy ship id', menuLabel: 'Copy ship id', icon: Copy, testId: 'fleet-ship-copy-id', onSelect: () => { void copyId(); }, isMenuOnly: true };
  // Only a session can answer a ping: none is offered while the ship awaits crew.
  const pings: ShipAction[] = canPing(ship) ? [{ key: 'ping', label: 'Ping', menuLabel: 'Ping', icon: Radio, testId: 'fleet-ship-ping', onSelect: ping, isLoading: pingShip.isPending, needs: 'canManage' }] : [];
  const actions: ShipAction[] = [];
  if (ship.kind === 'operator') {
    actions.push({ key: 'inbox', label: 'Open inbox', menuLabel: 'Open inbox', icon: Inbox, testId: 'fleet-ship-open-inbox', href: '/inbox', isMenuOnly: true }, copy);
  } else if (ship.status === 'retired' || ship.kind === 'viewer') {
    actions.push(copy);
  } else if (isFlagship) {
    actions.push({ key: 'squadron', label: 'Open squadron', menuLabel: 'Open squadron', icon: Shapes, testId: 'fleet-ship-open-squadron', href: `/squadrons/${squadron.id}` });
  } else if (isMembershipPending) {
    actions.push(message, copy, ...pings);
  } else if (member && squadron) {
    actions.push(message, copy, ...pings, {
      key: 'crew-line',
      label: 'Get new crew line',
      menuLabel: 'Get new crew line…',
      icon: KeyRound,
      testId: 'fleet-ship-new-crew-line',
      onSelect: crewLine.start,
      needs: 'canManage',
      isDisabled: !crewLine.isReady,
      isPrimary: member.health === 'silent',
    });
    if (ship.status === 'crewed') {
      actions.push({ key: 'release', label: 'Release', menuLabel: 'Release ship…', icon: UserX, testId: 'fleet-ship-release', onSelect: open('release'), needs: 'canManage' });
    }
    if (squadron.state === 'sailing' || squadron.state === 'standing-down') {
      actions.push({ key: 'remove', label: 'Remove from squadron', menuLabel: 'Remove from squadron…', icon: UserMinus, testId: 'fleet-ship-remove', onSelect: open('remove'), isDestructive: true, needs: 'canManage' });
    }
  } else {
    actions.push(message, copy);
    if (ship.status === 'awaitingCrew') {
      actions.push({ key: 'prompt', label: 'Get starting prompt', menuLabel: 'Get starting prompt…', icon: KeyRound, testId: 'fleet-ship-prompt', onSelect: requestPrompt, needs: 'canManage' });
    } else {
      actions.push(
        ...pings,
        { key: 'recrew', label: 'Re-crew', menuLabel: 'Re-crew…', icon: UserPlus, testId: 'fleet-ship-recrew', onSelect: open('recrew'), needs: 'canManage' },
        { key: 'release', label: 'Release', menuLabel: 'Release ship…', icon: UserX, testId: 'fleet-ship-release', onSelect: open('release'), needs: 'canManage' },
      );
    }
    actions.push(
      { key: 'rename', label: 'Rename', menuLabel: 'Rename…', icon: Pen, testId: 'fleet-ship-rename', onSelect: open('rename'), needs: 'canManage' },
      { key: 'retire', label: 'Retire', menuLabel: 'Retire ship…', icon: Archive, testId: 'fleet-ship-retire', onSelect: open('retire'), isDestructive: true, needs: 'canManage' },
    );
  }

  return (
    <>
      <ActionsIn layout={layout} ship={ship} actions={allowedActions(actions, access)} />
      <ReleaseDialog
        shipName={ship.name}
        sessionLocation={sessionLocation}
        inFlightCount={counted.data?.inFlightDeliveries ?? 0}
        mode={dialog === 'recrew' ? 'recrew' : 'release'}
        isOpen={(dialog === 'release' || dialog === 'recrew') && counted.data !== undefined}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            close();
          }
        }}
        isPending={releaseShip.isPending || recrewShip.isPending}
        error={(dialog === 'recrew' ? recrewShip.error : releaseShip.error)?.message}
        onConfirm={() => {
          if (dialog === 'recrew') {
            recrewShip.mutate(
              { shipId: ship.id },
              {
                onSuccess: () => {
                  // A crewed ship's prompt was claimed: the new one replaces no unclaimed prompt.
                  setReplacedPrompt(undefined);
                  setDialog('prompt');
                },
              },
            );
          } else {
            releaseShip.mutate({ shipId: ship.id }, { onSuccess: close });
          }
        }}
      />
      <RetireDialog
        shipName={ship.name}
        openDeliveries={counted.data?.openDeliveries ?? 0}
        isCrewed={ship.status === 'crewed'}
        isOpen={dialog === 'retire' && counted.data !== undefined}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            close();
          }
        }}
        isPending={retireShip.isPending}
        error={retireShip.error?.message}
        onConfirm={() => {
          retireShip.mutate({ shipId: ship.id }, { onSuccess: close });
        }}
        labelLines={labels.data === undefined ? undefined : retireLabelLines(retiredLabelsOf(ship, { labels: labels.data }))}
      />
      {squadron && member && (
        <RemoveMemberDialog
          squadronId={squadron.id}
          member={member}
          othersOfRole={otherMembersOfRole(squadron, member.shipId)}
          openDeliveries={counted.data?.openDeliveries ?? 0}
          inFlightDeliveries={counted.data?.inFlightDeliveries ?? 0}
          isOpen={dialog === 'remove' && counted.data !== undefined}
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              close();
            }
          }}
          isPending={removeMember.isPending}
          error={removeMember.error?.message}
          onConfirm={() => {
            removeMember.mutate({ squadronId: squadron.id, shipId: member.shipId }, { onSuccess: close });
          }}
        />
      )}
      <RenameDialog
        shipName={ship.name}
        shipHandleMaxLength={shipHandleMaxLength}
        takenNames={isNameTaken === true ? [typedName] : []}
        onNameChange={setTypedName}
        isOpen={dialog === 'rename'}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            close();
          }
        }}
        isPending={renameShip.isPending}
        error={renameShip.error?.message}
        onSubmit={(name) => {
          renameShip.mutate({ shipId: ship.id, name }, { onSuccess: close });
        }}
      />
      <StartingPromptDialog
        shipName={ship.name}
        state={promptState}
        prompt={issued?.prompt}
        crewLines={issued?.crewLines}
        replacesUnclaimed={replacedPrompt}
        error={getStartingPrompt.error?.message}
        isOpen={dialog === 'prompt'}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            getStartingPrompt.reset();
            recrewShip.reset();
            close();
          }
        }}
        onConfirm={issuePrompt}
      />
      {crewLine.dialog}
      {isComposing && <Compose isOpen onOpenChange={setIsComposing} toShipId={ship.id} />}
    </>
  );
}

/** The actions the console session may offer: those it holds the scope for. */
function allowedActions(actions: readonly ShipAction[], access: Access): ShipAction[] {
  return actions.filter((action) => action.needs === undefined || access[action.needs]);
}

/** Buttons, ghost for Rename and the destructive ones, as the ship page shows them. */
function ActionButton({ action, className }: { action: ShipAction; className?: string }) {
  const variant = action.isPrimary ? 'primary' : action.isDestructive || action.key === 'rename' ? 'ghost' : 'secondary';
  if (action.href !== undefined) {
    return (
      <Button size="xs" variant={variant} nativeButton={false} data-testid={action.testId} className={className} render={<Link href={action.href} />}>
        {action.label}
      </Button>
    );
  }
  return (
    <Button size="xs" variant={variant} data-testid={action.testId} disabled={action.isDisabled} isLoading={action.isLoading} className={className} onClick={action.onSelect}>
      {action.label}
    </Button>
  );
}

/**
 * Where a menu or sheet draws a separator before an action, as
 * docs/design/png/FleetTable.png groups them: after the menu-only actions
 * (Message, Copy ship id), and before the destructive one.
 */
function startsGroup(actions: readonly ShipAction[], index: number): boolean {
  const before = actions[index - 1];
  const action = actions[index];
  if (before === undefined || action === undefined) {
    return false;
  }
  return (before.isMenuOnly === true && action.isMenuOnly !== true) || (action.isDestructive === true && before.isDestructive !== true);
}

/** The ship's actions in the layout asked for: buttons, a row menu or sheet, or the row's one next step. */
function ActionsIn({ layout, ship, actions }: { layout: ShipActionsLayout; ship: ListedShip; actions: readonly ShipAction[] }): ReactNode {
  if (layout === 'next') {
    // At most one next step: a starting prompt for a ship awaiting crew, a new crew line for a silent member.
    const next = actions.find((action) => action.key === 'prompt' || (action.key === 'crew-line' && action.isPrimary === true));
    if (next === undefined) {
      return null;
    }
    // The fleet overview's list draws the starting prompt as plain muted words in the Report cell (docs/design/fleet-overview).
    if (next.key === 'prompt') {
      return (
        <Button size="xs" variant="ghost" data-testid={next.testId} disabled={next.isDisabled} isLoading={next.isLoading} className="-ml-2 font-normal text-muted-foreground max-sm:h-(--size-control-touch) max-sm:text-body-touch" onClick={next.onSelect}>
          Get the starting prompt
        </Button>
      );
    }
    // On phone the next step is a full-width touch target (docs/design/console-conventions.md, "Components: which one").
    return <ActionButton action={{ ...next, isPrimary: false }} className="max-sm:h-(--size-control-touch) max-sm:w-full max-sm:text-body-touch" />;
  }
  if (layout === 'buttons') {
    const shown = actions.filter((action) => action.isMenuOnly !== true);
    return shown.length === 0 ? null : (
      <div className="flex flex-wrap items-center justify-end gap-2 max-sm:justify-start">
        {shown.map((action) => (
          <ActionButton key={action.key} action={action} />
        ))}
      </div>
    );
  }
  const trigger = (
    <Button size={layout === 'sheet' ? 'touch' : 'xs'} variant="ghost" isIconOnly aria-label={`Actions for ${ship.name}`} icon={<Ellipsis />} data-testid="fleet-actions" />
  );
  if (layout === 'sheet') {
    return (
      <Sheet>
        <SheetTrigger render={trigger} />
        <SheetContent side="bottom" data-testid="fleet-row-sheet">
          <SheetHeader>
            <SheetTitle>{ship.name}</SheetTitle>
          </SheetHeader>
          <ul className="flex flex-col pb-2">
            {actions.map((action, index) => (
              <li key={action.key} className={startsGroup(actions, index) ? 'mt-1 border-t border-border pt-1' : undefined}>
                <SheetClose
                  render={
                    action.href === undefined ? (
                      <button type="button" disabled={action.isDisabled} onClick={action.onSelect} />
                    ) : (
                      <Link href={action.href} />
                    )
                  }
                  data-testid={action.testId}
                  className={`flex h-(--size-control-touch) w-full items-center gap-3 px-4 text-left text-body-touch disabled:opacity-45 [&_svg]:size-(--size-icon) [&_svg]:shrink-0 ${action.isDestructive ? 'text-destructive-text' : 'text-foreground'}`}
                >
                  <action.icon aria-hidden />
                  {action.menuLabel.replace(/…$/, '')}
                </SheetClose>
              </li>
            ))}
          </ul>
          <div className="px-4 pb-4">
            <SheetClose render={<Button size="touch" className="w-full" />}>Cancel</SheetClose>
          </div>
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent>
        {actions.map((action, index) => (
          <Fragment key={action.key}>
            {startsGroup(actions, index) ? <DropdownMenuSeparator /> : null}
            {action.href === undefined ? (
              <DropdownMenuItem
                data-testid={action.testId}
                disabled={action.isDisabled}
                variant={action.isDestructive ? 'destructive' : 'default'}
                onClick={action.onSelect}
              >
                <action.icon aria-hidden />
                {action.menuLabel}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem data-testid={action.testId} render={<Link href={action.href} />}>
                <action.icon aria-hidden />
                {action.menuLabel}
              </DropdownMenuItem>
            )}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
