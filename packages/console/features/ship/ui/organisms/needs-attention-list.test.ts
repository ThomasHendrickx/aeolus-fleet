import { idSchema, type NeedsAttentionDelivery } from '@aeolus-fleet/common';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';

import { NeedsAttentionList } from '../../../../components/organisms/needs-attention-list';

const NOW = new Date('2026-09-28T14:32:00Z');
const ship = { id: idSchema('ship').parse('shp_01m3tbfspe96yf1rnr4ankq8zr'), name: 'tester' };
const sender = { id: idSchema('ship').parse('shp_01m3tbfspe96yf1rnr4ank3k2p'), name: 'builder' };

function delivery(contentType: string, payload: string): NeedsAttentionDelivery {
  return {
    deliveryId: idSchema('delivery').parse('dlv_01m3tbfspe96yf1rnr4ank0001'),
    state: 'notHandled', attempts: 1, isPushed: true, since: NOW.toISOString(), reason: null, ship,
    message: {
      id: idSchema('message').parse('msg_01m3tbfspe96yf1rnr4ank0001'),
      senderLeaseId: null, inReplyTo: null, sender, recipient: { kind: 'ship', ship },
      sentAt: NOW.toISOString(), contentType, payload, isPing: false, isPayloadUnreadable: false,
    },
  };
}

function rowOf(contentType: string, payload: string): string {
  return renderToStaticMarkup(createElement(NeedsAttentionList, {
    deliveries: [delivery(contentType, payload)], state: 'ready', now: NOW,
    pendingIds: new Set<NeedsAttentionDelivery['deliveryId']>(), onRetry: () => undefined, onOpen: () => undefined,
    onDismiss: () => undefined, onResend: () => undefined,
  }));
}

it('shows the Markdown words in both desktop and phone rows without changing controls', () => {
  const html = rowOf('text/markdown', '# **Check** `report` [details](https://example.com)\nNext');

  expect(html.match(/>Check report details<\/span>/g) ?? []).toHaveLength(2);
  expect(html.match(/aria-label="Open the message from builder to tester"/g)).toHaveLength(2);
  expect(html.match(/data-testid="attention-dismiss"/g)).toHaveLength(2);
});

it('keeps literal plain text and JSON in both layouts', () => {
  expect(rowOf('text/plain', '**Check**\nNext').match(/>\*\*Check\*\*<\/span>/g)).toHaveLength(2);
  const json = rowOf('application/json', '{"text":"**Check**"}');
  expect(json.match(/class="block min-w-0 truncate text-foreground font-mono text-id"[^>]*>\{&quot;text&quot;:&quot;\*\*Check\*\*&quot;\}<\/span>/g)).toHaveLength(2);
});
