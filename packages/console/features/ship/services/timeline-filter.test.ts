import { describe, expect, it } from 'vitest';

import { showValueOf, timelineCategoriesOf } from './timeline-filter';

describe('the kinds the Timeline’s Show filter keeps, from the URL', () => {
  it('keeps the kinds the URL names, in the menu’s order, each once', () => {
    expect(timelineCategoriesOf('tools,turns,tools')).toEqual(['turns', 'tools']);
  });

  it('keeps every kind for no value or a value it does not know', () => {
    expect(timelineCategoriesOf(undefined)).toEqual([]);
    expect(timelineCategoriesOf('everything')).toEqual([]);
  });

  it('writes the kinds picked back as the URL’s value, and none as no value', () => {
    expect(showValueOf(['tools', 'turns'])).toBe('turns,tools');
    expect(showValueOf([])).toBeUndefined();
  });
});
