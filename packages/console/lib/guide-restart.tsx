'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

interface GuideRestart {
  revision: number;
  restart: () => void;
}

const GuideRestartContext = createContext<GuideRestart | undefined>(undefined);

/** The signed-in console's explicit Take the tour activations, separate from the guide's server progress. */
export function GuideRestartProvider({ children }: { children: ReactNode }) {
  const [revision, setRevision] = useState(0);
  return <GuideRestartContext value={{ revision, restart: () => { setRevision((previous) => previous + 1); } }}>{children}</GuideRestartContext>;
}

export function useGuideRestart(): GuideRestart {
  const restart = useContext(GuideRestartContext);
  if (restart === undefined) {
    throw new Error('useGuideRestart runs inside the signed-in console frame');
  }
  return restart;
}
