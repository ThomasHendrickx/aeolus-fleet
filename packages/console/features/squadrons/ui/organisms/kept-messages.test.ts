import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';

import { KeptMessages } from './kept-messages';

const FLAGSHIP = 'shp_01m3tbfspe96yf1rnr4ank0000';
const MESSAGE = 'msg_01m3tbfspe96yf1rnr4ank0001';

function rowOf(contentType: string, payload: string): string {
  return renderToStaticMarkup(createElement(KeptMessages, {
    messages: [{
      deliveryId: 'dlv_01m3tbfspe96yf1rnr4ank0001', messageId: MESSAGE,
      senderShipId: 'shp_01m3tbfspe96yf1rnr4ank0009', senderName: 'reviewer',
      receivedAt: '2026-10-03T11:48:00.000Z', inReplyTo: null, contentType, payload,
    }],
    flagshipId: FLAGSHIP, now: new Date('2026-10-03T12:00:00.000Z'), state: 'ready', onRetry: () => undefined,
  }));
}

it('shows the Markdown words with the sender, content type and full-message link', () => {
  const html = rowOf('text/markdown', '# **Check** `report` [details](https://example.com)\nNext');

  expect(html).toContain('>Check report details</span>');
  expect(html).toContain('>reviewer</span>');
  expect(html).toContain('>text/markdown</span>');
  expect(html).toContain(`href="/ships/${FLAGSHIP}?tab=messages&amp;message=${MESSAGE}"`);
});

it('shows plain text and JSON literally', () => {
  expect(rowOf('text/plain', '**Check**\nNext')).toContain('>**Check**</span>');
  expect(rowOf('application/json', '{"text":"**Check**"}')).toContain('>{&quot;text&quot;:&quot;**Check**&quot;}</span>');
});
