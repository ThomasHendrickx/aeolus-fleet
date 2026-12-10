import { TIMELINE_CATEGORIES, type TimelineCategory } from '@aeolus-fleet/common/rules';

/**
 * The kinds a URL's `show` value keeps, comma separated ("turns,tools"), in
 * the order the Show menu lists them, each once; anything else is left out,
 * so a mistyped value shows everything.
 */
export function timelineCategoriesOf(value: string | undefined): TimelineCategory[] {
  const asked = new Set((value ?? '').split(','));
  return TIMELINE_CATEGORIES.map(({ key }) => key).filter((key) => asked.has(key));
}

/** The `show` value of the kinds picked; undefined for every kind. */
export function showValueOf(categories: readonly TimelineCategory[]): string | undefined {
  return categories.length === 0 ? undefined : timelineCategoriesOf(categories.join(',')).join(',');
}
