import type { DiscoveredStatement } from '@aeolus-fleet/common';

/** A sentence ends at a full stop, question or exclamation mark followed by white space, or at a line's end. */
const FIRST_SENTENCE = /^[^\n]*?[.!?](?=\s|$)/;

/**
 * The line under a ship's name (docs/design/ship-page, view 1): the opening
 * sentence of its crew's summary, which says what the ship does for a person
 * (the ship protocol's statement rule); the Setup tab shows the statement in
 * full. Before a crew states one, its commission note. Null without either.
 */
export function statementSummaryOf(statement: DiscoveredStatement): string | null {
  if (statement === null) {
    return null;
  }
  if (statement.by === 'commission') {
    return statement.note;
  }
  const summary = statement.summary.trim();
  const sentence = FIRST_SENTENCE.exec(summary)?.[0] ?? summary.split('\n')[0] ?? summary;
  return sentence === '' ? null : sentence;
}
