import { describe, expect, it } from 'vitest';
import { MAX_FOLDER_NAME_LENGTH, computeTestFolderNames } from './naming.js';

describe('folder naming', () => {
  it('accents, reserved names, length, trailing dots and collisions', () => {
    const longTitle = 'a'.repeat(85);
    const items = [
      { testId: 'id-1', title: 'Creación de Factura Año', projectName: 'chromium' },
      { testId: 'id-2', title: 'CON', projectName: 'chromium' },
      { testId: 'id-3', title: 'NUL.', projectName: 'chromium' },
      { testId: 'id-4', title: longTitle, projectName: 'chromium' },
      { testId: 'id-5', title: 'ends with dot.', projectName: 'chromium' },
      { testId: 'id-6', title: 'Duplicate Name', projectName: 'chromium' },
      { testId: 'id-7', title: 'Duplicate Name', projectName: 'chromium' },
    ];

    const names = computeTestFolderNames(items, false);
    expect(names.get('id-1')).toBe('creacion-de-factura-ano');
    expect(names.get('id-2')).toMatch(/^con-[0-9a-f]{8}$/);
    expect(names.get('id-3')).toMatch(/^nul-[0-9a-f]{8}$/);
    expect(names.get('id-4')!.length).toBeLessThanOrEqual(MAX_FOLDER_NAME_LENGTH);
    expect(names.get('id-4')).toMatch(/-[0-9a-f]{8}$/);
    expect(names.get('id-5')).toMatch(/^ends-with-dot-[0-9a-f]{8}$/);
    expect(names.get('id-6')).not.toBe(names.get('id-7'));
    expect(names.get('id-6')).toMatch(/^duplicate-name-[0-9a-f]{8}$/);
    expect(names.get('id-7')).toMatch(/^duplicate-name-[0-9a-f]{8}$/);

    // Multiple projects qualify names with project name
    const multi = computeTestFolderNames(
      [
        { testId: 'm-1', title: 'opens home', projectName: 'desktop' },
        { testId: 'm-2', title: 'opens home', projectName: 'mobile' },
      ],
      true,
    );
    expect(multi.get('m-1')).toBe('desktop-opens-home');
    expect(multi.get('m-2')).toBe('mobile-opens-home');
  });

  it('names do not depend on the order of the tests', () => {
    const listA = [
      { testId: 't-alpha', title: 'Same Title', projectName: 'p' },
      { testId: 't-beta', title: 'Same Title', projectName: 'p' },
      { testId: 't-gamma', title: 'Unique Title', projectName: 'p' },
    ];
    const listB = [...listA].reverse();

    const mapA = computeTestFolderNames(listA, false);
    const mapB = computeTestFolderNames(listB, false);

    for (const item of listA) {
      expect(mapA.get(item.testId)).toBe(mapB.get(item.testId));
    }
  });
});
