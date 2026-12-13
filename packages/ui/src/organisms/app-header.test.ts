import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { createIdGenerator } from '@aeolus-fleet/common';
import { appSwitcherOf } from '@aeolus-fleet/common/rules';
import { AppHeader } from './app-header.js';

const ACCOUNT = {
  name: undefined,
  signedInAs: undefined,
  theme: undefined,
  themes: [],
  hasTheme: false,
  onThemeChange: () => undefined,
  shortcuts: [],
  helpUrl: 'https://example.com/help',
  onSignOut: () => undefined,
  isSigningOut: false,
};

describe('the header while the fleet in view is not known yet', () => {
  it('shows the shape of the title, not a blank', () => {
    const html = renderToStaticMarkup(createElement(AppHeader, { switcher: undefined, account: ACCOUNT }));

    expect(html).toContain('data-testid="app-switcher-loading"');
  });
});

const newId = createIdGenerator();
const AEOLUS = { id: newId('fleet'), name: 'Aeolus' };

/** The bar's markup, the account button left out: the wordmark changes only the bar's start. */
function barOf(app: 'console' | 'aeolus', layout: 'desktop' | 'phone'): string {
  const switcher = appSwitcherOf({ list: undefined, fleet: AEOLUS, app: app === 'console' ? 'console' : 'gateway' });
  const props = app === 'console' ? { switcher, layout } : { switcher: { ...switcher, appLabel: 'Aeolus' }, layout, home: { href: '/' } };
  return renderToStaticMarkup(createElement(AppHeader, props)).replaceAll(AEOLUS.id, '<fleet id>');
}

describe('the bar of the app named Aeolus', () => {
  it.each(['desktop', 'phone'] as const)('shows the wordmark as the link to Aeolus home in place of the app icon and name (%s)', (layout) => {
    const html = barOf('aeolus', layout);

    expect(html).toMatch(/<a [^>]*href="\/"[^>]*aria-label="Aeolus home"|<a [^>]*aria-label="Aeolus home"[^>]*href="\/"/);
    expect(html).toContain('data-testid="aeolus-wordmark"');
    expect(html).not.toContain('data-testid="app-switcher-app-name"');
  });
});

describe('the console bar', () => {
  it.each(['desktop', 'phone'] as const)('stays as it is today: the Ship icon and Console, no wordmark and no home link (%s)', async (layout) => {
    const html = barOf('console', layout);

    expect(html).not.toContain('Aeolus home');
    await expect(html).toMatchFileSnapshot(`__snapshots__/console-bar-${layout}.html`);
  });
});
