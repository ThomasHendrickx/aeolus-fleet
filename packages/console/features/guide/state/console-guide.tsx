'use client';

import { useAnchorInView, useConsoleGuide, useGuideAnchor, useStepSide, useTourStarted } from '../../../lib/guide';
import { TourStep } from '../ui/molecules/tour-step';

/** The installation's guide for this console session (decision 0024): the step it is at, while the guide is open. */
export function ConsoleGuide() {
  const { view, restartRevision, onBack, onNext, onSkip, onFinish } = useConsoleGuide();
  const anchor = useGuideAnchor(view?.step);
  useAnchorInView(anchor);
  const side = useStepSide();
  useTourStarted(view);
  if (!view) {
    return null;
  }
  return (
    <TourStep
      title={view.step.title}
      text={view.step.text}
      actions={view.step.actions}
      index={view.index}
      total={view.total}
      restartRevision={restartRevision}
      anchor={anchor}
      side={side}
      onBack={onBack}
      onNext={onNext}
      onSkip={onSkip}
      onFinish={onFinish}
    />
  );
}
