import { describe, expect, it } from 'vitest';
import type { DiscoveredTest } from '@takeproof/contracts';
import {
  buildExactTestPattern,
  buildPathArgForPlaywright,
  extractTickets,
  filterDiscoveredTests,
} from './selection.js';

const sampleTests: DiscoveredTest[] = [
  {
    id: 't1',
    title: 'creates an invoice',
    titlePath: ['billing', 'creates an invoice'],
    tags: ['@TMA-101'],
    tickets: ['TMA-101'],
    projectName: 'desktop',
    file: 'tests/billing/create.pw.ts',
    line: 5,
  },
  {
    id: 't2',
    title: 'deletes an invoice @TMA-102',
    titlePath: ['billing', 'deletes an invoice @TMA-102'],
    tags: [],
    tickets: ['TMA-102'],
    projectName: 'mobile',
    file: 'tests/billing/delete.pw.ts',
    line: 10,
  },
  {
    id: 't3',
    title: 'shows settings',
    titlePath: ['settings', 'shows settings'],
    tags: [],
    tickets: [],
    projectName: 'desktop',
    file: 'tests/settings/view.pw.ts',
    line: 3,
  },
];

describe('test selection', () => {
  it('filters by folder, text, ticket, project and identifiers without widening the original filters', () => {
    expect(
      filterDiscoveredTests(sampleTests, { folder: 'tests/billing' }).map((t) => t.id),
    ).toEqual(['t1', 't2']);
    expect(filterDiscoveredTests(sampleTests, { grep: 'invoice' }).map((t) => t.id)).toEqual([
      't1',
      't2',
    ]);
    expect(filterDiscoveredTests(sampleTests, { ticket: 'TMA-101' }).map((t) => t.id)).toEqual([
      't1',
    ]);
    expect(filterDiscoveredTests(sampleTests, { project: 'mobile' }).map((t) => t.id)).toEqual([
      't2',
    ]);
    expect(
      filterDiscoveredTests(sampleTests, { selectedTestIds: ['t1', 't3'] }).map((t) => t.id),
    ).toEqual(['t1', 't3']);

    // Combined filters intersect (never widen)
    expect(
      filterDiscoveredTests(sampleTests, {
        folder: 'tests/billing',
        project: 'desktop',
        selectedTestIds: ['t1', 't2', 't3'],
      }).map((t) => t.id),
    ).toEqual(['t1']);

    // Escapes regex metacharacters in paths (e.g. parentheses on Windows)
    expect(buildPathArgForPlaywright('/proj', 'tests/(v2)/a+b.pw.ts')).toBe(
      'tests/\\(v2\\)/a\\+b\\.pw\\.ts',
    );
    expect(extractTickets(['@TMA-1', '@TMA-2'], 'Title TMA-9')).toEqual(['TMA-1', 'TMA-2']);
    expect(extractTickets([], 'Title TMA-9')).toEqual(['TMA-9']);
  });

  it('an exact test needs the same project, file and complete title path', () => {
    const exact = { projectName: 'desktop', file: 'tests/billing/create.pw.ts' };
    const select = (test: typeof exact & { titlePath: string[] }) =>
      filterDiscoveredTests(sampleTests, { exactTests: [test] }).map((t) => t.id);
    const titlePath = ['billing', 'creates an invoice'];

    expect(select({ ...exact, titlePath })).toEqual(['t1']);
    expect(select({ ...exact, titlePath, projectName: 'mobile' })).toEqual([]);
    expect(select({ ...exact, titlePath, file: 'tests/billing/delete.pw.ts' })).toEqual([]);
    expect(select({ ...exact, titlePath: ['creates an invoice'] })).toEqual([]);
  });

  it('the file argument matches the path and the encoded URL of the same file only', () => {
    const file = 'tests/año nuevo/50% #1 (a).pw.ts';
    const re = new RegExp(buildPathArgForPlaywright('/proj', file), 'gi');
    expect(`/proj/${file}`.match(re)).not.toBeNull();
    expect(
      'file:///C:/proj/tests/a%C3%B1o%20nuevo/50%25%20%231%20(a).pw.ts'.match(re),
    ).not.toBeNull();
    expect('/proj/tests/other/50% #1 (a).pw.ts'.match(re)).toBeNull();
  });

  it('the exact pattern accepts the tags Playwright adds and nothing else', () => {
    const re = new RegExp(
      buildExactTestPattern({
        projectName: 'desktop',
        suiteFile: 'billing/a.pw.ts',
        titlePath: ['module (x)', 'saves'],
      }),
    );
    expect(re.test('desktop billing/a.pw.ts module (x) saves')).toBe(true);
    expect(re.test(' desktop billing\\a.pw.ts module (x) @slow saves @TMA-1 @smoke')).toBe(true);
    expect(re.test('desktop billing/a.pw.ts module (x) saves more')).toBe(false);
    expect(re.test('desktop billing/a.pw.ts other module (x) saves')).toBe(false);
    expect(re.test('desktop-b billing/a.pw.ts module (x) saves')).toBe(false);
    expect(re.test('desktop old/billing/a.pw.ts module (x) saves')).toBe(false);
  });
});
