import { idSchema } from '@aeolus-fleet/common';

import { shipTabOf } from '../../../../features/ship/services/ship-tab';
import { timelineCategoriesOf } from '../../../../features/ship/services/timeline-filter';
import { ShipPageFor } from './ship-page';

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * A ship's page. Its id, tab, open message and Timeline filter (`show`, the
 * kinds; `with`, one ship) come from the URL and are parsed here, on the web
 * app's server (decision 0033); the page itself is ship-page.tsx.
 */
export default async function ShipPage({ params, searchParams }: { params: Promise<{ shipId: string }>; searchParams: Promise<SearchParams> }) {
  const parsed = idSchema('ship').safeParse((await params).shipId);
  const query = await searchParams;
  // A malformed id names no ship; any well-formed one is looked up, so the
  // header says Ship not found either way.
  const shipId = parsed.success ? parsed.data : idSchema('ship').parse(`shp_${'0'.repeat(26)}`);
  const messageId = idSchema('message').safeParse(first(query.message)).data;
  const withShipId = idSchema('ship').safeParse(first(query.with)).data;
  return (
    <ShipPageFor
      shipId={shipId}
      view={{
        tab: shipTabOf(first(query.tab)),
        categories: timelineCategoriesOf(first(query.show)),
        ...(messageId === undefined ? {} : { messageId }),
        ...(withShipId === undefined ? {} : { withShipId }),
      }}
    />
  );
}
