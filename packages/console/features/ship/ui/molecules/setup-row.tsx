import type { ReactNode } from 'react';

/**
 * One row of a card on the Setup tab (docs/design/ship-page, view 4): its
 * label, then its value, with the row's edit action at its end. The label
 * sits above the value on a phone.
 */
export function SetupRow({ label, testId, children }: { label: string; testId?: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} data-testid={testId} className="grid min-w-0 grid-cols-[9.375rem_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5 max-sm:grid-cols-1">
      <span className="py-0.75 text-body text-muted-foreground">{label}</span>
      <div className="flex min-h-6 min-w-0 flex-wrap items-center gap-1.5 text-body wrap-anywhere">{children}</div>
    </div>
  );
}
