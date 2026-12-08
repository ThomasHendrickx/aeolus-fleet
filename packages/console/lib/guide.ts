import type { consoleGuideOutputSchema, GuideStep } from '@aeolus-fleet/common';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { z } from 'zod';

import { showToast } from '@aeolus-fleet/ui';
import { useAnalytics } from './analytics-client';
import { useGuideRestart } from './guide-restart';
import { useTRPC } from './trpc';

type ConsoleGuide = z.output<typeof consoleGuideOutputSchema>;
type GuideProgress = NonNullable<ConsoleGuide>['progress'];

/** The step a session shows, with its place in the guide; undefined while the guide is skipped or finished, or there is none. */
export interface GuideView {
  step: GuideStep;
  index: number;
  total: number;
}

/** The step to show (decision 0024): the session's, while the guide is open. */
export function guideViewOf(guide: ConsoleGuide | undefined): GuideView | undefined {
  if (guide?.progress.state !== 'open') {
    return undefined;
  }
  const step = guide.steps[guide.progress.step];
  return step === undefined ? undefined : { step, index: guide.progress.step, total: guide.steps.length };
}

/** A step's page without its query: what the current pathname is compared with. */
export function pathnameOf(path: string): string {
  return path.split(/[?#]/)[0] ?? path;
}

/** The step's anchor in this page, only when it is on its own page; null otherwise, which shows it centred. */
function anchorQuery(step: GuideStep, pathname: string): string | undefined {
  return step.anchor !== undefined && pathnameOf(step.path) === pathname ? `[data-testid="${step.anchor}"]` : undefined;
}

/** The first visible element the selector finds: a part hidden at this width (a desktop table on phone) points at nothing. */
function visibleElement(selector: string | undefined): Element | null {
  if (selector === undefined) {
    return null;
  }
  return [...document.querySelectorAll(selector)].find((element) => element.getClientRects().length > 0) ?? null;
}

/** Follows the page for the element: it can appear once its data loads, or show only at some widths. */
function subscribeToPage(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
  window.addEventListener('resize', onChange);
  return () => {
    observer.disconnect();
    window.removeEventListener('resize', onChange);
  };
}

/** The element a step points at, on this page: the page is an outside system the guide only reads. */
export function useGuideAnchor(step: GuideStep | undefined): Element | null {
  const pathname = usePathname();
  const selector = step ? anchorQuery(step, pathname) : undefined;
  return useSyncExternalStore(
    subscribeToPage,
    () => visibleElement(selector),
    () => null,
  );
}

/**
 * Brings a step's anchor into view before its popover shows (#690): an anchor
 * below the fold would leave the popover pointing at nothing the visitor sees.
 * Centred, so the popover has room beside it. Parts above the anchor can load
 * after it and push it down (#1194), so it stays centred while the page grows,
 * until the visitor scrolls, touches or presses a key. Called once, where the
 * guide shows.
 */
export function useAnchorInView(anchor: Element | null): void {
  // The page's scroll is an outside system the guide moves, before paint.
  useLayoutEffect(() => {
    if (anchor === null) {
      return undefined;
    }
    const centre = () => {
      anchor.scrollIntoView({ block: 'center', inline: 'nearest' });
    };
    centre();
    const pageGrowth = new ResizeObserver(centre);
    pageGrowth.observe(document.body);
    const visitorMoves = ['wheel', 'touchstart', 'keydown'] as const;
    const stop = () => {
      pageGrowth.disconnect();
      for (const move of visitorMoves) {
        window.removeEventListener(move, stop);
      }
    };
    for (const move of visitorMoves) {
      window.addEventListener(move, stop, { passive: true });
    }
    return stop;
  }, [anchor]);
}

/** A window this narrow shows a step's popover about as wide as the window (#721). */
const NARROW_WINDOW = '(width < 40rem)';

/** Follows the window's width across the narrow window's edge. */
function subscribeToNarrowWindow(onChange: () => void): () => void {
  const query = window.matchMedia(NARROW_WINDOW);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

/**
 * The side of its anchor a step's popover takes (#721). On a narrow window it
 * spans the width, so it goes above the anchor, in the room centring the
 * anchor leaves (#690), and what follows the anchor stays in sight; on a
 * wider one, below. Either way it goes to the other side when its own has no
 * room.
 */
export function useStepSide(): 'top' | 'bottom' {
  return useSyncExternalStore(
    subscribeToNarrowWindow,
    () => (window.matchMedia(NARROW_WINDOW).matches ? 'top' : 'bottom'),
    () => 'bottom',
  );
}

/**
 * Tracks tour_started when the guide shows its first step after not showing:
 * by itself on the session's first page, or from Take the tour. Called once,
 * where the guide shows.
 */
export function useTourStarted(view: GuideView | undefined): void {
  const { track } = useAnalytics();
  const wasShowing = useRef(false);
  const isShowing = view !== undefined;
  const isAtFirstStep = view?.index === 0;
  // The analytics provider is an outside system the guide tells it opened.
  useEffect(() => {
    if (isShowing && !wasShowing.current && isAtFirstStep) {
      track({ name: 'tour_started' });
    }
    wasShowing.current = isShowing;
  }, [isShowing, isAtFirstStep, track]);
}

/**
 * The guide this console session shows (decision 0024) and how to move in
 * it: Back and Next keep the step on the server and go to its page; Skip and
 * Finish hide it for the session; Take the tour opens it at the first step
 * again. A move shows at once and says so in a toast when the server refuses
 * it, then shows what the server keeps.
 */
export function useConsoleGuide(): {
  view: GuideView | undefined;
  restartRevision: number;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
  onFinish: () => void;
  /** Undefined while no guide is for the session: the account menu then offers no Take the tour. */
  onTakeTour: (() => void) | undefined;
} {
  const trpc = useTRPC();
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { revision: restartRevision, restart } = useGuideRestart();
  const guide = useQuery(trpc.console.guide.queryOptions());
  const queryKey = trpc.console.guide.queryKey();
  const record = useMutation(
    trpc.console.recordGuideProgress.mutationOptions({
      onMutate: (progress) => {
        queryClient.setQueryData(queryKey, (held) => (held ? { ...held, progress } : held));
      },
      onError: () => {
        showToast({ title: 'Couldn’t keep your place in the tour', description: 'The server did not answer. Try again.', tone: 'error' });
      },
      onSettled: () => queryClient.invalidateQueries({ queryKey }),
    }),
  );
  const { track } = useAnalytics();
  const steps = guide.data?.steps ?? [];
  const at = guide.data?.progress.step ?? 0;
  const view = guideViewOf(guide.data ?? undefined);
  const moveTo = (progress: GuideProgress) => {
    record.mutate(progress);
    const step = steps[progress.step];
    if (progress.state === 'open' && step !== undefined && pathnameOf(step.path) !== pathname) {
      router.push(step.path);
    }
  };

  const reach = (step: number) => {
    moveTo({ step, state: 'open' });
    track({ name: 'tour_step_reached', step: step + 1, total: steps.length });
  };

  return {
    view,
    restartRevision,
    onBack: () => {
      reach(Math.max(at - 1, 0));
    },
    onNext: () => {
      reach(Math.min(at + 1, steps.length - 1));
    },
    onSkip: () => {
      moveTo({ step: at, state: 'skipped' });
      track({ name: 'tour_skipped', step: at + 1 });
    },
    onFinish: () => {
      moveTo({ step: at, state: 'finished' });
      track({ name: 'tour_finished' });
    },
    onTakeTour: steps.length === 0 ? undefined : () => {
      moveTo({ step: 0, state: 'open' });
      restart();
    },
  };
}
