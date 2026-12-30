import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { ALL_CATALOGUES, extractPlaceholders } from '@takeproof/i18n';

const PACKAGES = resolve(dirname(fileURLToPath(import.meta.url)), '../../packages');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.ts$/.test(entry.name) && !/\.(?:test|spec)\.ts$/.test(entry.name) ? [full] : [];
  });
}

/** Placeholders of the message that an error created with a literal code leaves without a value. */
function findMissingParams(fileName: string, source: string): string[] {
  const missing: string[] = [];
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && node.expression.getText() === 'TakeproofError') {
      const [code, params] = node.arguments ?? [];
      const isKnown = !params || ts.isObjectLiteralExpression(params);
      const props = params && ts.isObjectLiteralExpression(params) ? [...params.properties] : [];
      if (code && ts.isStringLiteral(code) && isKnown && !props.some(ts.isSpreadAssignment)) {
        const given = new Set(props.map((prop) => prop.name?.getText()));
        const template = ALL_CATALOGUES.en[`error.${code.text}`] ?? '';
        for (const name of extractPlaceholders(template)) {
          if (!given.has(name)) {
            const { line } = file.getLineAndCharacterOfPosition(node.getStart());
            missing.push(`${fileName}:${line + 1} ${code.text} {${name}}`);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return missing;
}

describe('error parameters', () => {
  it('every error gives a value to each placeholder of its message', () => {
    const missing = ['bridge', 'cli', 'contracts', 'core', 'server'].flatMap((name) =>
      sourceFiles(join(PACKAGES, name, 'src')).flatMap((file) =>
        findMissingParams(file.slice(PACKAGES.length + 1), readFileSync(file, 'utf8')),
      ),
    );
    expect(missing).toEqual([]);
  });

  it('detects a missing parameter and accepts a complete error', () => {
    const complete = `new TakeproofError('SESSION_INVALID_URL', { url })`;
    const incomplete = `new TakeproofError('SESSION_INVALID_URL', { address: 1 })`;
    expect(findMissingParams('a.ts', complete)).toEqual([]);
    expect(findMissingParams('a.ts', incomplete)).toEqual(['a.ts:1 SESSION_INVALID_URL {url}']);
  });
});
