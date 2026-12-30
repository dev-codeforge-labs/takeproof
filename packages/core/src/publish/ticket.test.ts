import { describe, expect, it } from 'vitest';
import { NO_TICKET_FOLDER, detectTicketsForTest } from './ticket.js';

describe('ticket detection', () => {
  it('tags win over the title, several tickets, custom pattern and none', () => {
    // Tags win over title
    expect(detectTicketsForTest(['@TMA-101'], 'Creates invoice TMA-999')).toEqual(['TMA-101']);

    // Several tickets in tags
    expect(detectTicketsForTest(['@TMA-101', '@TMA-102', '@smoke'], 'Title')).toEqual([
      'TMA-101',
      'TMA-102',
    ]);

    // Several tickets in title when tags have none
    expect(detectTicketsForTest(['@smoke'], 'Handles PROJ-1 and PROJ-2')).toEqual([
      'PROJ-1',
      'PROJ-2',
    ]);

    // Custom pattern
    expect(detectTicketsForTest([], 'Issue #4521 and #4522', '#\\d+')).toEqual(['#4521', '#4522']);

    // No match -> no-ticket
    expect(detectTicketsForTest(['@smoke'], 'Plain test title')).toEqual([NO_TICKET_FOLDER]);
  });
});
