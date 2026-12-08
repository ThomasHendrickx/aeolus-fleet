'use client';

import type { ListedShip, ShipDetail, ShipId } from '@aeolus-fleet/common';
import { Archive, Copy, Inbox, KeyRound, Pen, Radio, Shapes, SquarePen, UserMinus, UserPlus, UserX } from 'lucide-react';
import { useState, type ComponentType, type ReactNode } from 'react';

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
import { retiredLabelsOf, retireLabelLines } from '../../../lib/labels';
import { useIsShipNameTaken } from '../../../lib/ship-name-taken';
import { canPing } from '../../../lib/ping';
import { useShip } from '../../../lib/ship';
import { useSquadronsConnection } from '../../../lib/squadrons';
import { useRemoveMember, useSquadrons } from '../../../lib/squadrons-api';
import type { Squadron } from '../../../lib/squadrons-schemas';
import { otherMembersOfRole } from '../../../lib/squadrons-view';
import { isUnclaimedPromptOut } from '../../../lib/starting-prompt';
import { showToast } from '@aeolus-fleet/ui';
import type { StartingPromptDialogState } from '../../../components/organisms/starting-prompt-dialog';
import { ShipActionList, type ShipAction, type ShipActionFailure, type ShipActionsLayout } from '../ui/organisms/ship-action-list';

// Dialogs load when first opened, not with the page.
const ReleaseDialog = lazyDialog(() => import('../ui/organisms/release-dialog').then((module) => module.ReleaseDialog), (props) => props.isOpen);
const RemoveMemberDialog = lazyDialog(() => import('../../../components/organisms/remove-member-dialog').then((module) => module.RemoveMemberDialog), (props) => props.isOpen);
const RenameDialog = lazyDialog(() => import('../ui/organisms/rename-dialog').then((module) => module.RenameDialog), (props) => props.isOpen);
const RetireDialog = lazyDialog(() => import('../ui/organisms/retire-dialog').then((module) => module.RetireDialog), (props) => props.isOpen);
const StartingPromptDialog = lazyDialog(() => import('../../../components/organisms/starting-prompt-dialog').then((module) => module.StartingPromptDialog), (props) => props.isOpen);

type OpenDialog = 'release' | 'recrew' | 'retire' | 'rename' | 'prompt' | 'remove' | undefined;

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
  layout?: ShipActionsLayout;
  compose: ComposeSlot;
  crewLineFlow: CrewLineFlowSlot;
  /** The ship has a problem (docs/design/ship-page, view 3): what crews it anew is the page's primary button. */
  isCrewActionPrimary?: boolean;
}

/** The dialogs that read the ship's counts before they open, so their numbers are exact. */
const COUNTED_DIALOGS: ReadonlySet<OpenDialog> = new Set<OpenDialog>(['release', 'recrew', 'retire', 'remove']);

/** Where a crewed ship's session runs, as the release dialog names it. */
function sessionLocationOf(ship: ListedShip): string | null {
  if (ship.location === null) {
    return null;
  }
  return ship.location.description ?? ship.location.kind.toLowerCase();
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
 * so its numbers are exact and a retire never skips the typed confirm; its
 * button shows it is working from the press until the dialog opens, and says
 * so under the buttons when the counts cannot be read. A new or re-crewed
 * prompt shows once, in the StartingPromptDialog. A release, a rename and a
 * retire that worked each say so in a Toast.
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
export function ShipActions({ ship, layout = 'buttons', compose, crewLineFlow: CrewLineFlow, isCrewActionPrimary = false }: ShipActionsProps) {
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
        <ShipActionsOf ship={ship} layout={layout} compose={compose} squadron={squadron} member={member} isMembershipPending={isMembershipPending} crewLine={crewLine} isCrewActionPrimary={isCrewActionPrimary} />
      )}
    </CrewLineFlow>
  );
}

/** The actions once the ship's squadron, if any, and its crew line flow are known. */
function ShipActionsOf({
  ship,
  layout,
  compose: Compose,
  squadron,
  member,
  isMembershipPending,
  crewLine,
  isCrewActionPrimary,
}: {
  ship: ListedShip;
  layout: ShipActionsLayout;
  compose: ComposeSlot;
  squadron: Squadron | undefined;
  member: Member | undefined;
  isMembershipPending: boolean;
  crewLine: { isReady: boolean; start: () => void; dialog: ReactNode };
  isCrewActionPrimary: boolean;
}) {
  const access = useAccess();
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
  const counted = useShip(COUNTED_DIALOGS.has(dialog) ? ship.id : undefined);
  const removeMember = useRemoveMember();
  // From the press until its dialog opens, the button shows it is reading the counts.
  const isCounting = (asked: OpenDialog) => dialog === asked && counted.data === undefined && !counted.isError;
  const failure: ShipActionFailure | undefined =
    COUNTED_DIALOGS.has(dialog) && counted.isError
      ? {
          title: `Couldn’t read ${ship.name}’s deliveries`,
          description: `${counted.error.message} Nothing changed.`,
          onRetry: () => {
            void counted.refetch();
          },
        }
      : undefined;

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
      isPrimary: member.health === 'silent' || isCrewActionPrimary,
    });
    if (ship.status === 'crewed') {
      actions.push({ key: 'release', label: 'Release…', menuLabel: 'Release ship…', icon: UserX, testId: 'fleet-ship-release', onSelect: open('release'), isLoading: isCounting('release'), isSetApart: true, needs: 'canManage' });
    }
    if (squadron.state === 'sailing' || squadron.state === 'standing-down') {
      actions.push({ key: 'remove', label: 'Remove from squadron…', menuLabel: 'Remove from squadron…', icon: UserMinus, testId: 'fleet-ship-remove', onSelect: open('remove'), isLoading: isCounting('remove'), isDestructive: true, isSetApart: true, needs: 'canManage' });
    }
  } else {
    actions.push(message, copy);
    if (ship.status === 'awaitingCrew') {
      actions.push({ key: 'prompt', label: 'Get starting prompt', menuLabel: 'Get starting prompt…', icon: KeyRound, testId: 'fleet-ship-prompt', onSelect: requestPrompt, isPrimary: isCrewActionPrimary, needs: 'canManage' });
    } else {
      actions.push(
        ...pings,
        { key: 'recrew', label: 'Re-crew…', menuLabel: 'Re-crew…', icon: UserPlus, testId: 'fleet-ship-recrew', onSelect: open('recrew'), isLoading: isCounting('recrew'), isPrimary: isCrewActionPrimary, needs: 'canManage' },
        { key: 'release', label: 'Release…', menuLabel: 'Release ship…', icon: UserX, testId: 'fleet-ship-release', onSelect: open('release'), isLoading: isCounting('release'), isSetApart: true, needs: 'canManage' },
      );
    }
    actions.push(
      { key: 'rename', label: 'Rename…', menuLabel: 'Rename…', icon: Pen, testId: 'fleet-ship-rename', onSelect: open('rename'), needs: 'canManage' },
      { key: 'retire', label: 'Retire…', menuLabel: 'Retire ship…', icon: Archive, testId: 'fleet-ship-retire', onSelect: open('retire'), isLoading: isCounting('retire'), isDestructive: true, isSetApart: true, needs: 'canManage' },
    );
  }

  return (
    <>
      <ShipActionList layout={layout} shipName={ship.name} actions={allowedActions(actions, access)} failure={failure} />
      <ReleaseDialog
        shipName={ship.name}
        sessionLocation={sessionLocationOf(ship)}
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
            releaseShip.mutate(
              { shipId: ship.id },
              {
                onSuccess: () => {
                  close();
                  showToast({ title: `Released ${ship.name}`, description: 'It awaits crew.', tone: 'success' });
                },
              },
            );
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
          retireShip.mutate(
            { shipId: ship.id },
            {
              onSuccess: () => {
                close();
                showToast({ title: `Retired ${ship.name}`, description: 'Its page is read-only now.', tone: 'success' });
              },
            },
          );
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
          renameShip.mutate(
            { shipId: ship.id, name },
            {
              onSuccess: () => {
                close();
                showToast({ title: `Renamed ${ship.name} to ${name}`, tone: 'success' });
              },
            },
          );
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
