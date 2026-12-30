import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, parse, relative, resolve } from 'node:path';
import { Node, Project, SyntaxKind, type CallExpression } from 'ts-morph';
import { TakeproofError, type RepairReason } from '@takeproof/contracts';
import { resolveDataLocations, type DataLocations } from '../paths.js';

const LOCATOR_METHODS = new Set([
  'locator',
  'getByRole',
  'getByLabel',
  'getByPlaceholder',
  'getByText',
  'getByTitle',
  'getByTestId',
  'getByAltText',
]);

const CHAIN_METHODS = new Set(['first', 'last', 'nth', 'locator', 'filter', 'and', 'or']);

const FORBIDDEN_FRAME_METHODS = new Set(['frameLocator', 'frame', 'contentFrame']);

export interface SafeEditPlan {
  editable: boolean;
  reason?: string;
  /** The same reason with a code, to show it in any language. */
  explanation?: RepairReason;
  oldExpression?: string;
  newExpression?: string;
  updatedContent?: string;
  diff?: string;
  diffHash?: string;
  line: number;
  column: number;
}

export function sha256Buffer(buf: Buffer | string): string {
  return createHash('sha256').update(buf).digest('hex');
}

function detectQuoteStyle(source: string): "'" | '"' {
  let single = 0;
  let double = 0;
  for (let i = 0; i < source.length; i += 1) {
    if (source[i] === "'") single += 1;
    else if (source[i] === '"') double += 1;
  }
  return single >= double ? "'" : '"';
}

export function formatStringLiteral(value: string, quote: "'" | '"' = "'"): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
  if (quote === "'") {
    return `'${escaped.replace(/'/g, "\\'")}'`;
  }
  return `"${escaped.replace(/"/g, '\\"')}"`;
}

/**
 * Rewrites string literals inside a normalized Playwright locator expression safely
 * so quotes, newlines, or code-like text are always valid string literals.
 */
export function sanitizeNormalizedExpression(expr: string, quote: "'" | '"'): string {
  // Parse expression in ts-morph to guarantee it is strictly a valid call chain with literal args
  const project = new Project({ useInMemoryFileSystem: true });
  const sf = project.createSourceFile('expr.ts', `page.${expr.replace(/^page\./, '')};`);
  const stmts = sf.getStatements();
  if (stmts.length !== 1 || !Node.isExpressionStatement(stmts[0])) {
    throw new TakeproofError('REPAIR_NOT_EDITABLE', {
      id: 'expr',
      file: 'expr',
      reason: 'replacement expression is not a single locator call',
      reasonCode: 'edit.replacement',
    });
  }
  // Re-emit string literals with file's preferred quote style
  for (const lit of sf.getDescendantsOfKind(SyntaxKind.StringLiteral)) {
    const val = lit.getLiteralValue();
    lit.replaceWithText(formatStringLiteral(val, quote));
  }
  const text = stmts[0].getExpression().getText();
  return text.replace(/^page\./, '');
}

function isStaticLiteralArg(node: Node): boolean {
  if (
    Node.isStringLiteral(node) ||
    Node.isNoSubstitutionTemplateLiteral(node) ||
    Node.isNumericLiteral(node) ||
    node.getKind() === SyntaxKind.TrueKeyword ||
    node.getKind() === SyntaxKind.FalseKeyword ||
    Node.isRegularExpressionLiteral(node)
  ) {
    return true;
  }
  if (Node.isObjectLiteralExpression(node)) {
    return node.getProperties().every((prop) => {
      if (!Node.isPropertyAssignment(prop)) return false;
      const init = prop.getInitializer();
      return init ? isStaticLiteralArg(init) : false;
    });
  }
  return false;
}

function isPageRoot(expr: Node): boolean {
  const text = expr.getText().trim();
  return text === 'page' || text === 'this.page' || /^[a-zA-Z_$][a-zA-Z0-9_$]*\.page$/.test(text);
}

function isInsideExpectAssertion(node: Node): boolean {
  let current: Node | undefined = node.getParent();
  while (current) {
    if (Node.isCallExpression(current)) {
      const callee = current.getExpression().getText();
      if (callee === 'expect' || callee.startsWith('expect.')) {
        return true;
      }
    }
    current = current.getParent();
  }
  return false;
}

function inspectLocatorChain(call: CallExpression): {
  valid: boolean;
  reason?: string;
  explanation?: RepairReason;
  rootText?: string;
  outermostLocatorCall?: CallExpression;
} {
  // Walk up chained locator calls (.first(), .nth(0), .locator(...))
  let outermost: CallExpression = call;
  while (true) {
    const parent = outermost.getParent();
    if (
      parent &&
      Node.isPropertyAccessExpression(parent) &&
      parent.getExpression() === outermost &&
      Node.isCallExpression(parent.getParent())
    ) {
      const methodName = parent.getName();
      if (CHAIN_METHODS.has(methodName) || LOCATOR_METHODS.has(methodName)) {
        outermost = parent.getParent() as CallExpression;
        continue;
      }
    }
    break;
  }

  if (isInsideExpectAssertion(outermost)) {
    return {
      valid: false,
      reason: 'Locator is inside an expect() assertion (SPEC R8)',
      explanation: { code: 'edit.assertion', params: {} },
    };
  }

  // Walk down chain to verify every call uses static literals and originates from a page root
  let cur: Node = outermost;
  let sawLocatorMethod = false;
  while (Node.isCallExpression(cur)) {
    const expr = cur.getExpression();
    if (!Node.isPropertyAccessExpression(expr)) {
      return {
        valid: false,
        reason: 'Unsupported locator expression shape',
        explanation: { code: 'edit.shape', params: {} },
      };
    }
    const method = expr.getName();
    if (FORBIDDEN_FRAME_METHODS.has(method)) {
      return {
        valid: false,
        reason: 'Frame locators cannot be edited automatically',
        explanation: { code: 'edit.frame', params: {} },
      };
    }
    if (!LOCATOR_METHODS.has(method) && !CHAIN_METHODS.has(method)) {
      return {
        valid: false,
        reason: `Unsupported method "${method}" in locator chain`,
        explanation: { code: 'edit.method', params: { method } },
      };
    }
    if (LOCATOR_METHODS.has(method)) {
      sawLocatorMethod = true;
    }

    for (const arg of cur.getArguments()) {
      if (Node.isTemplateExpression(arg)) {
        return {
          valid: false,
          reason: 'Template strings with variables cannot be edited automatically',
          explanation: { code: 'edit.template', params: {} },
        };
      }
      if (!isStaticLiteralArg(arg)) {
        return {
          valid: false,
          reason:
            'Selectors built from variables or computed values cannot be edited automatically',
          explanation: { code: 'edit.computed', params: {} },
        };
      }
    }

    cur = expr.getExpression();
  }

  if (!sawLocatorMethod) {
    return {
      valid: false,
      reason: 'No locator creation method found',
      explanation: { code: 'edit.shape', params: {} },
    };
  }

  if (!isPageRoot(cur)) {
    return {
      valid: false,
      reason: `Locator root "${cur.getText()}" is not a page root (only page or this.page can be edited)`,
      explanation: { code: 'edit.root', params: { root: cur.getText() } },
    };
  }

  return { valid: true, rootText: cur.getText(), outermostLocatorCall: outermost };
}

export function buildUnifiedDiff(filePath: string, before: string, after: string): string {
  const normBefore = before.replace(/\r\n/g, '\n').split('\n');
  const normAfter = after.replace(/\r\n/g, '\n').split('\n');

  let firstDiff = 0;
  while (
    firstDiff < normBefore.length &&
    firstDiff < normAfter.length &&
    normBefore[firstDiff] === normAfter[firstDiff]
  ) {
    firstDiff += 1;
  }

  let lastBefore = normBefore.length - 1;
  let lastAfter = normAfter.length - 1;
  while (
    lastBefore > firstDiff &&
    lastAfter > firstDiff &&
    normBefore[lastBefore] === normAfter[lastAfter]
  ) {
    lastBefore -= 1;
    lastAfter -= 1;
  }

  const ctxStart = Math.max(0, firstDiff - 2);
  const ctxEndBefore = Math.min(normBefore.length - 1, lastBefore + 2);
  const ctxEndAfter = Math.min(normAfter.length - 1, lastAfter + 2);

  const lines: string[] = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -${ctxStart + 1},${ctxEndBefore - ctxStart + 1} +${ctxStart + 1},${ctxEndAfter - ctxStart + 1} @@`,
  ];

  for (let i = ctxStart; i < firstDiff; i += 1) {
    lines.push(` ${normBefore[i]}`);
  }
  for (let i = firstDiff; i <= lastBefore; i += 1) {
    lines.push(`-${normBefore[i]}`);
  }
  for (let i = firstDiff; i <= lastAfter; i += 1) {
    lines.push(`+${normAfter[i]}`);
  }
  for (let i = lastBefore + 1; i <= ctxEndBefore; i += 1) {
    lines.push(` ${normBefore[i]}`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Pure AST-based locator edit planner (SPEC 8.4, P5.S5).
 * Preserves BOM, CRLF/LF, trailing newline absence/presence, and quote style.
 * Verifies AST before and after so ONLY the target locator node differs.
 */
export function planSafeLocatorEdit(params: {
  sourceText: string;
  filePath: string;
  line: number;
  column?: number;
  newNormalizedLocator: string;
}): SafeEditPlan {
  const hasBom = params.sourceText.startsWith('\uFEFF');
  const body = hasBom ? params.sourceText.slice(1) : params.sourceText;
  const usesCrlf = body.includes('\r\n');
  const quote = detectQuoteStyle(body);

  const project = new Project({ useInMemoryFileSystem: true });
  const ext =
    params.filePath.endsWith('.js') ||
    params.filePath.endsWith('.mjs') ||
    params.filePath.endsWith('.cjs')
      ? 'target.js'
      : 'target.ts';
  const sf = project.createSourceFile(ext, body);

  // Find candidate locator CallExpressions on the target line
  const callsOnLine = sf.getDescendantsOfKind(SyntaxKind.CallExpression).filter((call) => {
    const startLine = sf.getLineAndColumnAtPos(call.getStart()).line;
    if (startLine !== params.line) return false;
    const expr = call.getExpression();
    if (!Node.isPropertyAccessExpression(expr)) return false;
    const name = expr.getName();
    return LOCATOR_METHODS.has(name) || FORBIDDEN_FRAME_METHODS.has(name);
  });

  if (callsOnLine.length === 0) {
    return {
      editable: false,
      reason: `No locator creation call found at line ${params.line}`,
      explanation: { code: 'edit.callMissing', params: { line: params.line } },
      line: params.line,
      column: params.column ?? 1,
    };
  }

  // Pick closest call to requested column (or first locator creation call on line)
  const sortedCalls = [...callsOnLine].sort((a, b) => {
    const colA = sf.getLineAndColumnAtPos(a.getStart()).column;
    const colB = sf.getLineAndColumnAtPos(b.getStart()).column;
    if (params.column !== undefined) {
      return Math.abs(colA - params.column) - Math.abs(colB - params.column);
    }
    return colA - colB;
  });

  const targetCall = sortedCalls[0]!;
  const inspection = inspectLocatorChain(targetCall);
  if (!inspection.valid || !inspection.outermostLocatorCall || !inspection.rootText) {
    const loc = sf.getLineAndColumnAtPos(targetCall.getStart());
    return {
      editable: false,
      reason: inspection.reason ?? 'Locator expression cannot be edited safely',
      explanation: inspection.explanation ?? { code: 'edit.shape', params: {} },
      oldExpression: targetCall.getText(),
      line: loc.line,
      column: loc.column,
    };
  }

  const targetNode = inspection.outermostLocatorCall;
  const oldExpression = targetNode.getText();
  const loc = sf.getLineAndColumnAtPos(targetNode.getStart());

  const sanitizedSuffix = sanitizeNormalizedExpression(params.newNormalizedLocator, quote);
  const newExpression = `${inspection.rootText}.${sanitizedSuffix}`;

  const startPos = targetNode.getStart();
  const endPos = targetNode.getEnd();
  const updatedBody = body.slice(0, startPos) + newExpression + body.slice(endPos);

  // Verify AST integrity: re-parse updated code and confirm zero syntactic errors & identical statement count
  const verifyProj = new Project({ useInMemoryFileSystem: true });
  const verifySf = verifyProj.createSourceFile(ext, updatedBody);
  const syntacticDiagnostics = verifyProj
    .getProgram()
    .compilerObject.getSyntacticDiagnostics(verifySf.compilerNode);
  if (syntacticDiagnostics.length > 0) {
    return {
      editable: false,
      reason: 'Generated replacement produced a syntax error',
      explanation: { code: 'edit.replacement', params: {} },
      oldExpression,
      line: loc.line,
      column: loc.column,
    };
  }
  if (verifySf.getStatements().length !== sf.getStatements().length) {
    return {
      editable: false,
      reason: 'Replacement altered statement structure',
      explanation: { code: 'edit.replacement', params: {} },
      oldExpression,
      line: loc.line,
      column: loc.column,
    };
  }

  // Ensure exact line ending style & BOM preservation
  let finalText = updatedBody;
  if (usesCrlf) {
    finalText = finalText.replace(/\r?\n/g, '\r\n');
  }
  if (hasBom) {
    finalText = `\uFEFF${finalText}`;
  }

  const diff = buildUnifiedDiff(params.filePath.replace(/\\/g, '/'), params.sourceText, finalText);
  const diffHash = sha256Buffer(diff);

  return {
    editable: true,
    oldExpression,
    newExpression,
    updatedContent: finalText,
    diff,
    diffHash,
    line: loc.line,
    column: loc.column,
  };
}

function normalizePath(p: string): string {
  const r = resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

export function assertSafeTargetFile(projectRoot: string, filePath: string): string {
  const resolvedRoot = resolve(projectRoot);
  const resolvedTarget = resolve(resolvedRoot, filePath);

  if (!existsSync(resolvedTarget)) {
    throw new TakeproofError('REPAIR_FILE_FORBIDDEN', { file: filePath });
  }

  const realRoot = realpathSync(resolvedRoot);
  const realTarget = realpathSync(resolvedTarget);
  const normRoot = normalizePath(realRoot);
  const normTarget = normalizePath(realTarget);
  const rel = relative(normRoot, normTarget);

  if (!rel || rel.startsWith('..') || parse(rel).root) {
    throw new TakeproofError('REPAIR_FILE_FORBIDDEN', { file: filePath });
  }
  const segments = rel.replace(/\\/g, '/').split('/');
  if (segments.includes('node_modules')) {
    throw new TakeproofError('REPAIR_FILE_FORBIDDEN', { file: filePath });
  }
  if (lstatSync(resolvedTarget).isSymbolicLink()) {
    // Reject symlinks even if pointing inside, or any link leaving project
    const linkReal = realpathSync(resolvedTarget);
    const linkRel = relative(normRoot, normalizePath(linkReal));
    if (!linkRel || linkRel.startsWith('..')) {
      throw new TakeproofError('REPAIR_FILE_FORBIDDEN', { file: filePath });
    }
  }

  return realTarget;
}

export interface AppliedFileEdit {
  targetPath: string;
  backupPath: string;
  originalHash: string;
}

/**
 * The ONLY code path allowed to write to a target project file (P5.S5 acceptance criterion, R3).
 * Checks containment, node_modules exclusion, file hash match, saves byte-exact backup, and writes atomically.
 */
export function applySafeEditToFile(params: {
  projectRoot: string;
  filePath: string;
  proposalId: string;
  expectedFileHash: string;
  updatedContent: string;
  locations?: DataLocations;
}): AppliedFileEdit {
  const realTarget = assertSafeTargetFile(params.projectRoot, params.filePath);
  const currentBytes = readFileSync(realTarget);
  const currentHash = sha256Buffer(currentBytes);

  if (currentHash !== params.expectedFileHash) {
    throw new TakeproofError('REPAIR_FILE_CHANGED', {
      id: params.proposalId,
      file: params.filePath,
    });
  }

  const locations = params.locations ?? resolveDataLocations();
  const backupsDir = join(locations.dataDir, 'backups');
  mkdirSync(backupsDir, { recursive: true });
  const backupPath = join(backupsDir, `${params.proposalId}-${currentHash.slice(0, 8)}.bak`);
  writeFileSync(backupPath, currentBytes);

  const tmpTarget = join(dirname(realTarget), `.takeproof-edit-${params.proposalId}.tmp`);
  writeFileSync(tmpTarget, params.updatedContent, 'utf8');
  renameSync(tmpTarget, realTarget);

  return {
    targetPath: realTarget,
    backupPath,
    originalHash: currentHash,
  };
}

export function restoreFileFromBackup(backupPath: string, targetPath: string): void {
  const bytes = readFileSync(backupPath);
  const tmpRestore = `${targetPath}.restore.tmp`;
  writeFileSync(tmpRestore, bytes);
  renameSync(tmpRestore, targetPath);
}
