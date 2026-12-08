import type { LucideIcon } from 'lucide-react';
import { Ellipsis } from 'lucide-react';
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';

import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, InlineError, Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@aeolus-fleet/ui';

/**
 * Where a ship's actions show: buttons on its page; the row menu of FleetTable,
 * a DropdownMenu on desktop and a bottom Sheet on phone; or the one next step
 * in a row's Report cell.
 */
export type ShipActionsLayout = 'buttons' | 'menu' | 'sheet' | 'next';

/** One action: its button label, its menu label, and what it does. */
export interface ShipAction {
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
  /** Set apart on the ship page, in the destructive text colour: Release, Retire and Remove from squadron. */
  isSetApart?: boolean;
  isPrimary?: boolean;
  /** Menus only: Message, Copy ship id and Open inbox are not buttons on the ship page. */
  isMenuOnly?: boolean;
  /** What the session must be allowed to offer it; none for what only reads (Copy ship id, Open inbox, Open squadron). */
  needs?: 'canManage' | 'canSend';
}

/** An action that did not start, with why and the way to try it again: nothing changed. */
export interface ShipActionFailure {
  title: string;
  description: string;
  onRetry: () => void;
}

/**
 * A button of the ship page (docs/design/ship-page, view 1): secondary, the
 * one primary action filled, and an action set apart in the destructive text
 * colour on the same outline (docs/design/conventions.md, "Components: which
 * one"). The filled destructive button stays the final confirm's.
 */
function ActionButton({ action, size = 'sm', className }: { action: ShipAction; size?: 'xs' | 'sm'; className?: string }) {
  const variant = action.isPrimary ? 'primary' : 'secondary';
  const look = [action.isSetApart === true && !action.isPrimary ? 'text-destructive-text' : undefined, className].filter((name) => name !== undefined).join(' ');
  if (action.href !== undefined) {
    return (
      <Button size={size} variant={variant} nativeButton={false} data-testid={action.testId} className={look} render={<Link href={action.href} />}>
        {action.label}
      </Button>
    );
  }
  return (
    <Button
      size={size}
      variant={variant}
      data-testid={action.testId}
      data-state={action.isLoading === true ? 'pending' : 'idle'}
      disabled={action.isDisabled}
      isLoading={action.isLoading}
      className={look}
      onClick={action.onSelect}
    >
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

/**
 * A ship's actions in the layout asked for: buttons, a row menu or sheet, or
 * the row's one next step. As buttons (docs/design/ship-page, views 1 and 3)
 * every action stays visible, Release and Retire set apart on the right; an
 * action that did not start says why under them.
 */
export function ShipActionList({ layout, shipName, actions, failure }: { layout: ShipActionsLayout; shipName: string; actions: readonly ShipAction[]; failure?: ShipActionFailure }): ReactNode {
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
    return <ActionButton action={{ ...next, isPrimary: false }} size="xs" className="max-sm:h-(--size-control-touch) max-sm:w-full max-sm:text-body-touch" />;
  }
  if (layout === 'buttons') {
    const shown = actions.filter((action) => action.isMenuOnly !== true);
    const first = shown.filter((action) => action.isSetApart !== true);
    const apart = shown.filter((action) => action.isSetApart === true);
    return shown.length === 0 ? null : (
      <div className="flex min-w-0 flex-col gap-2 max-sm:w-full" data-testid="ship-actions">
        <div className="flex flex-wrap items-center justify-end gap-2 max-sm:justify-start">
          {first.map((action) => (
            <ActionButton key={action.key} action={action} />
          ))}
          {first.length > 0 && apart.length > 0 ? <span aria-hidden className="w-4 max-sm:hidden" /> : null}
          {apart.map((action) => (
            <ActionButton key={action.key} action={action} />
          ))}
        </div>
        {failure === undefined ? null : <InlineError title={failure.title} description={failure.description} onRetry={failure.onRetry} />}
      </div>
    );
  }
  const trigger = (
    <Button size={layout === 'sheet' ? 'touch' : 'xs'} variant="ghost" isIconOnly aria-label={`Actions for ${shipName}`} icon={<Ellipsis />} data-testid="fleet-actions" />
  );
  if (layout === 'sheet') {
    return (
      <Sheet>
        <SheetTrigger render={trigger} />
        <SheetContent side="bottom" data-testid="fleet-row-sheet">
          <SheetHeader>
            <SheetTitle>{shipName}</SheetTitle>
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
