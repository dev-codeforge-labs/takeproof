import type {
  ElementDescriptor,
  ElementFingerprint,
  RepairAlternative,
  RepairConfidence,
  RepairReason,
} from '@takeproof/contracts';

export const RANKING_WEIGHTS = {
  testId: 30,
  role: 20,
  accessibleName: 25,
  labelPlaceholderTitle: 10,
  container: 10,
  tagAndClasses: 5,
} as const;

export const MIN_CANDIDATE_SCORE = 40;
export const MEDIUM_SCORE_THRESHOLD = 65;
export const MEDIUM_GAP_THRESHOLD = 10;
export const HIGH_SCORE_THRESHOLD = 85;
export const HIGH_GAP_THRESHOLD = 15;

/**
 * Risky action keywords across all six supported languages (en, es, fr, de, it, pt) per SPEC 8.3:
 * deleting, paying, sending, signing, or cancelling.
 */
export const RISKY_ACTION_WORDS: Readonly<Record<string, readonly string[]>> = {
  en: [
    'delete',
    'remove',
    'erase',
    'pay',
    'purchase',
    'buy',
    'checkout',
    'send',
    'submit',
    'sign',
    'cancel',
  ],
  es: [
    'eliminar',
    'borrar',
    'suprimir',
    'pagar',
    'comprar',
    'enviar',
    'firmar',
    'cancelar',
    'anular',
  ],
  fr: ['supprimer', 'effacer', 'payer', 'acheter', 'envoyer', 'soumettre', 'signer', 'annuler'],
  de: [
    'loeschen',
    'löschen',
    'entfernen',
    'bezahlen',
    'zahlen',
    'kaufen',
    'senden',
    'absenden',
    'unterschreiben',
    'signieren',
    'stornieren',
    'abbrechen',
  ],
  it: [
    'elimina',
    'eliminare',
    'cancella',
    'cancellare',
    'rimuovi',
    'rimuovere',
    'paga',
    'pagare',
    'acquista',
    'acquistare',
    'invia',
    'inviare',
    'firma',
    'firmare',
    'annulla',
    'annullare',
  ],
  pt: [
    'eliminar',
    'apagar',
    'remover',
    'pagar',
    'comprar',
    'enviar',
    'submeter',
    'assinar',
    'cancelar',
    'anular',
  ],
};

const ALL_RISKY_WORDS: readonly string[] = Array.from(
  new Set(
    Object.values(RISKY_ACTION_WORDS)
      .flat()
      .map((w) => normalizeText(w)),
  ),
);

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[n]!;
}

/**
 * SPEC 8.2: 1 minus the normalised Levenshtein distance, after lower case and trimming.
 */
export function textSimilarity(a: string, b: string): number {
  const na = a.toLowerCase().trim();
  const nb = b.toLowerCase().trim();
  if (!na && !nb) return 1;
  if (!na || !nb) return 0;
  const maxLen = Math.max(na.length, nb.length);
  return Math.max(0, 1 - levenshteinDistance(na, nb) / maxLen);
}

function extractWords(text: string): string[] {
  return normalizeText(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function findRiskyWords(text: string): string[] {
  const words = new Set(extractWords(text));
  return ALL_RISKY_WORDS.filter((risky) => words.has(risky));
}

export function candidateRequiresConfirmation(
  candidate: ElementDescriptor,
  referenceText: string,
): boolean {
  const candText = `${candidate.accessibleName} ${candidate.visibleText} ${candidate.label} ${candidate.title}`;
  const candRisky = findRiskyWords(candText);
  if (candRisky.length === 0) return false;
  const refNorm = normalizeText(referenceText);
  const refWords = new Set(extractWords(referenceText));
  // Allowed without extra confirmation ONLY if the original selector or fingerprint had the same risky name
  for (const risky of candRisky) {
    if (!refWords.has(risky) && !refNorm.includes(risky)) {
      return true;
    }
  }
  return false;
}

export interface SelectorHints {
  testId?: string;
  role?: string;
  accessibleName?: string;
  label?: string;
  placeholder?: string;
  title?: string;
  tag?: string;
  stableClasses?: string[];
  rawSelector: string;
}

export function parseSelectorHints(rawSelector: string, action?: string): SelectorHints {
  const hints: SelectorHints = { rawSelector };

  const testIdMatch =
    /getByTestId\(\s*['"]([^'"]+)['"]\s*\)|data-testid\s*=\s*['"]?([^'"\]]+)/i.exec(rawSelector);
  if (testIdMatch) hints.testId = testIdMatch[1] ?? testIdMatch[2];

  // The probe writes the options as JSON, `{"name":"Save"}`, and Playwright as `{ name: 'Save' }`
  const roleMatch =
    /getByRole\(\s*['"]([^'"]+)['"](?:\s*,\s*\{[^}]*?\bname['"]?\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'))?/i.exec(
      rawSelector,
    );
  if (roleMatch) {
    hints.role = roleMatch[1];
    const name = (roleMatch[2] ?? roleMatch[3])?.replace(/\\(.)/g, '$1');
    if (name) hints.accessibleName = name;
  }

  const labelMatch = /getByLabel\(\s*['"]([^'"]+)['"]/i.exec(rawSelector);
  if (labelMatch) hints.label = labelMatch[1];

  const placeholderMatch = /getByPlaceholder\(\s*['"]([^'"]+)['"]/i.exec(rawSelector);
  if (placeholderMatch) hints.placeholder = placeholderMatch[1];

  const titleMatch = /getByTitle\(\s*['"]([^'"]+)['"]/i.exec(rawSelector);
  if (titleMatch) hints.title = titleMatch[1];

  const textMatch = /getByText\(\s*['"]([^'"]+)['"]/i.exec(rawSelector);
  if (textMatch && !hints.accessibleName) hints.accessibleName = textMatch[1];

  const idMatch = /#([a-zA-Z0-9_-]+)/.exec(rawSelector);
  if (idMatch && !hints.accessibleName && !hints.testId) {
    const idWords = (idMatch[1] ?? '')
      .replace(/[-_]+/g, ' ')
      .replace(/\bbtn\b/gi, '')
      .trim();
    if (idWords) hints.accessibleName = idWords;
    if (/btn|button/i.test(idMatch[1] ?? '') && !hints.role) {
      hints.role = 'button';
    }
  }

  const classMatches = Array.from(rawSelector.matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g)).map(
    (m) => m[1] ?? '',
  );
  if (classMatches.length > 0) hints.stableClasses = classMatches;

  if (!hints.role && action) {
    if (action === 'fill' || action === 'type') hints.role = 'textbox';
    else if (action === 'check' || action === 'uncheck') hints.role = 'checkbox';
    else if (action === 'selectOption') hints.role = 'combobox';
  }

  return hints;
}

export interface RankedCandidate {
  element: ElementDescriptor;
  locatorExpression: string;
  score: number;
  confidence: RepairConfidence;
  reasons: RepairReason[];
  requiresConfirmation: boolean;
  eligibleForAutoTrial: boolean;
}

export interface RankingInput {
  candidates: readonly ElementDescriptor[];
  failedSelector: string;
  action?: string;
  fingerprint?: ElementFingerprint;
}

export interface RankingOutput {
  best: RankedCandidate | null;
  candidates: RankedCandidate[];
  alternatives: RepairAlternative[];
}

function scoreCandidate(
  candidate: ElementDescriptor,
  reference: {
    testId?: string;
    role?: string;
    accessibleName?: string;
    label?: string;
    placeholder?: string;
    title?: string;
    container?: string;
    tag?: string;
    stableClasses?: readonly string[];
  },
): { score: number; reasons: RepairReason[] } {
  let obtained = 0;
  let totalWeight = 0;
  const reasons: RepairReason[] = [];

  if (reference.testId) {
    totalWeight += RANKING_WEIGHTS.testId;
    if (candidate.testId && candidate.testId === reference.testId) {
      obtained += RANKING_WEIGHTS.testId;
      reasons.push({ code: 'match.testId', params: { value: candidate.testId } });
    }
  }

  if (reference.role) {
    totalWeight += RANKING_WEIGHTS.role;
    if (candidate.role && candidate.role.toLowerCase() === reference.role.toLowerCase()) {
      obtained += RANKING_WEIGHTS.role;
      reasons.push({ code: 'match.role', params: { value: candidate.role } });
    }
  }

  if (reference.accessibleName) {
    totalWeight += RANKING_WEIGHTS.accessibleName;
    const candName = candidate.accessibleName || candidate.visibleText;
    if (candName) {
      const sim = textSimilarity(reference.accessibleName, candName);
      obtained += RANKING_WEIGHTS.accessibleName * sim;
      if (sim > 0) {
        reasons.push({
          code: 'match.accessibleName',
          params: { similarity: Math.round(sim * 100), value: candName },
        });
      }
    }
  }

  const refLpt = reference.label || reference.placeholder || reference.title;
  if (refLpt) {
    totalWeight += RANKING_WEIGHTS.labelPlaceholderTitle;
    const candLpt = candidate.label || candidate.placeholder || candidate.title;
    if (candLpt) {
      const sim = textSimilarity(refLpt, candLpt);
      if (sim >= 0.8) {
        obtained += RANKING_WEIGHTS.labelPlaceholderTitle * sim;
        reasons.push({ code: 'match.label', params: { value: candLpt } });
      }
    }
  }

  if (reference.container) {
    totalWeight += RANKING_WEIGHTS.container;
    if (
      candidate.container &&
      normalizeText(candidate.container) === normalizeText(reference.container)
    ) {
      obtained += RANKING_WEIGHTS.container;
      reasons.push({ code: 'match.container', params: { value: candidate.container } });
    }
  }

  if (reference.tag || (reference.stableClasses && reference.stableClasses.length > 0)) {
    totalWeight += RANKING_WEIGHTS.tagAndClasses;
    let subScore = 0;
    let subTotal = 0;
    if (reference.tag) {
      subTotal += 1;
      if (candidate.tag.toLowerCase() === reference.tag.toLowerCase()) subScore += 1;
    }
    if (reference.stableClasses && reference.stableClasses.length > 0) {
      subTotal += 1;
      const candSet = new Set(candidate.stableClasses);
      const overlap = reference.stableClasses.filter((c) => candSet.has(c)).length;
      subScore += overlap / reference.stableClasses.length;
    }
    if (subTotal > 0 && subScore > 0) {
      obtained += RANKING_WEIGHTS.tagAndClasses * (subScore / subTotal);
      reasons.push({ code: 'match.tagClasses', params: { tag: candidate.tag } });
    }
  }

  if (totalWeight === 0) {
    return { score: 0, reasons: [] };
  }

  const score = Math.round((obtained / totalWeight) * 10000) / 100;
  return { score, reasons };
}

export function rankRepairCandidates(input: RankingInput): RankingOutput {
  const hasFingerprint = Boolean(input.fingerprint);
  const hints = parseSelectorHints(input.failedSelector, input.action);
  const ref = input.fingerprint
    ? {
        testId: input.fingerprint.element.testId || undefined,
        role: input.fingerprint.element.role || undefined,
        accessibleName: input.fingerprint.element.accessibleName || undefined,
        label: input.fingerprint.element.label || undefined,
        placeholder: input.fingerprint.element.placeholder || undefined,
        title: input.fingerprint.element.title || undefined,
        container: input.fingerprint.element.container || undefined,
        tag: input.fingerprint.element.tag || undefined,
        stableClasses: input.fingerprint.element.stableClasses,
      }
    : hints;

  const referenceNameText = [
    input.failedSelector,
    input.fingerprint?.element.accessibleName ?? '',
    input.fingerprint?.element.visibleText ?? '',
    input.fingerprint?.element.label ?? '',
  ].join(' ');

  const scored: {
    element: ElementDescriptor;
    score: number;
    reasons: RepairReason[];
    requiresConfirmation: boolean;
  }[] = [];

  for (const cand of input.candidates) {
    if (!cand.normalizedLocator || !cand.normalizedLocator.trim()) continue;

    // Must accept the action when actionability metadata is available (SPEC 8.2)
    if (
      input.action &&
      cand.actionableFor &&
      cand.actionableFor.length > 0 &&
      !cand.actionableFor.includes(input.action)
    ) {
      continue;
    }

    // Must have the role of the fingerprint when there is one (SPEC 8.2)
    if (
      input.fingerprint?.element.role &&
      cand.role.toLowerCase() !== input.fingerprint.element.role.toLowerCase()
    ) {
      continue;
    }

    const { score, reasons } = scoreCandidate(cand, ref);
    if (score < MIN_CANDIDATE_SCORE) continue;

    // Require at least one identity signal (testId, label/placeholder/title, or accessibleName similarity >= 0.35)
    // when the reference specifies one, so an unrelated button in the same container is never proposed (P5.S3).
    const refHasIdentity = Boolean(
      ref.testId || ref.accessibleName || ref.label || ref.placeholder || ref.title,
    );
    if (refHasIdentity) {
      const matchedTestId = Boolean(ref.testId && cand.testId === ref.testId);
      const matchedName = Boolean(
        ref.accessibleName &&
        textSimilarity(ref.accessibleName, cand.accessibleName || cand.visibleText) >= 0.35,
      );
      const refLpt = ref.label || ref.placeholder || ref.title;
      const candLpt = cand.label || cand.placeholder || cand.title;
      const matchedLpt = Boolean(refLpt && candLpt && textSimilarity(refLpt, candLpt) >= 0.6);
      if (!matchedTestId && !matchedName && !matchedLpt) {
        continue;
      }
    }

    const requiresConfirmation = candidateRequiresConfirmation(cand, referenceNameText);
    // Never propose a low-confidence destructive action (e.g., "Delete") as a replacement for a removed element (SPEC 8.3).
    if (requiresConfirmation && score < MEDIUM_SCORE_THRESHOLD) {
      continue;
    }
    scored.push({ element: cand, score, reasons, requiresConfirmation });
  }

  // Deterministic order-independent sorting (P5.S3 acceptance criterion)
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.element.normalizedLocator.localeCompare(b.element.normalizedLocator);
  });

  const ranked: RankedCandidate[] = scored.map((item, idx) => {
    const nextScore = idx === 0 && scored.length > 1 ? scored[1]!.score : 0;
    const prevScore = idx > 0 ? scored[idx - 1]!.score : -1;
    const isTied =
      (idx === 0 && scored.length > 1 && item.score === scored[1]!.score) ||
      (idx > 0 && item.score === prevScore);

    let confidence: RepairConfidence = 'low';
    if (!isTied && idx === 0) {
      const gap = scored.length > 1 ? item.score - nextScore : item.score;
      if (hasFingerprint && item.score >= HIGH_SCORE_THRESHOLD && gap >= HIGH_GAP_THRESHOLD) {
        confidence = 'high';
      } else if (item.score >= MEDIUM_SCORE_THRESHOLD && gap >= MEDIUM_GAP_THRESHOLD) {
        confidence = 'medium';
      }
    }

    const eligibleForAutoTrial =
      (confidence === 'high' || confidence === 'medium') && !item.requiresConfirmation;

    return {
      element: item.element,
      locatorExpression: item.element.normalizedLocator,
      score: item.score,
      confidence,
      reasons: item.reasons,
      requiresConfirmation: item.requiresConfirmation,
      eligibleForAutoTrial,
    };
  });

  const best = ranked[0] ?? null;
  const alternatives: RepairAlternative[] = ranked.slice(1, 5).map((r) => ({
    locatorExpression: r.locatorExpression,
    score: r.score,
    confidence: r.confidence,
    reasons: r.reasons,
    requiresConfirmation: r.requiresConfirmation,
  }));

  return {
    best,
    candidates: ranked,
    alternatives,
  };
}
