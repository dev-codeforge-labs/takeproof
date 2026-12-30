import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TAKEPROOF_VERSION, type EvidenceDocument, type LanguageCode } from '@takeproof/contracts';
import { createTranslator, normalizeLanguage, type Translator } from '@takeproof/i18n';
import { FAILED_SUBDIR, type PublishedTicketSummary } from '../publish/publish.js';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment);
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function renderCard(
  folder: string,
  ev: EvidenceDocument,
  isFailed: boolean,
  tr: Translator,
): string {
  const baseHref = isFailed
    ? `${FAILED_SUBDIR}/${encodePathSegment(folder)}`
    : encodePathSegment(folder);

  const outcomeLabel = tr.t(`outcome.${ev.outcome}`);
  const outcomeClass = isFailed ? 'badge-failed' : 'badge-passed';

  const warningsHtml =
    ev.warnings.length > 0
      ? `<ul class="warnings" aria-label="${escapeHtml(tr.t('summary.warnings'))}">
          ${ev.warnings
            .map((w) => `<li class="warning-pill">${escapeHtml(tr.t(`warning.${w}`))}</li>`)
            .join('\n          ')}
        </ul>`
      : '';

  const imagesHtml =
    ev.images.length > 0
      ? `<div class="media-block">
          <h4>${escapeHtml(tr.t('summary.screenshots'))}</h4>
          <div class="gallery">
            ${ev.images
              .map(
                (img) => `<figure class="shot">
              <a href="${baseHref}/${encodePathSegment(img.fileName)}">
                <img src="${baseHref}/${encodePathSegment(img.fileName)}" alt="${escapeHtml(ev.title)} - ${escapeHtml(img.label ?? img.fileName)}" loading="lazy" />
              </a>
              <figcaption>${escapeHtml(img.fileName)} (${escapeHtml(tr.formatBytes(img.sizeBytes))})</figcaption>
            </figure>`,
              )
              .join('\n            ')}
          </div>
        </div>`
      : '';

  const videosHtml =
    ev.videos.length > 0
      ? `<div class="media-block">
          <h4>${escapeHtml(tr.t('summary.videos'))}</h4>
          ${ev.videos
            .map(
              (vid) => `<figure class="video-wrap">
            <video controls preload="metadata" aria-label="${escapeHtml(ev.title)} - ${escapeHtml(vid.fileName)}">
              <source src="${baseHref}/${encodePathSegment(vid.fileName)}" type="${escapeHtml(vid.contentType)}" />
            </video>
            <figcaption>${escapeHtml(vid.fileName)} (${escapeHtml(tr.formatBytes(vid.sizeBytes))})</figcaption>
          </figure>`,
            )
            .join('\n          ')}
        </div>`
      : '';

  const noMediaHtml =
    ev.images.length === 0 && ev.videos.length === 0
      ? `<p class="muted">${escapeHtml(tr.t('summary.noMedia'))}</p>`
      : '';

  const diagnosisHtml = ev.diagnosis
    ? `<section class="diagnosis" aria-label="${escapeHtml(tr.t('summary.diagnosisTitle'))}">
        <h4>${escapeHtml(tr.t('summary.diagnosisTitle'))}: ${escapeHtml(tr.t(`diagnosis.${ev.diagnosis.code}.title`))}</h4>
        <p>${escapeHtml(tr.t(`diagnosis.${ev.diagnosis.code}.explanation`))}</p>
        <p><strong>${escapeHtml(tr.t('summary.nextStep'))}:</strong> ${escapeHtml(tr.t(`diagnosis.${ev.diagnosis.code}.nextStep`))}</p>
        ${
          ev.diagnosis.file
            ? `<p class="meta-line">${escapeHtml(tr.t('summary.sourceLocation', { file: ev.diagnosis.file, line: ev.diagnosis.line ?? 0 }))}</p>`
            : ''
        }
        <details>
          <summary>${escapeHtml(tr.t('summary.originalError'))}</summary>
          <pre>${escapeHtml(ev.diagnosis.originalMessage)}</pre>
        </details>
      </section>`
    : '';

  return `<article class="card ${isFailed ? 'card-failed' : 'card-passed'}">
      <div class="card-header">
        <h3>${escapeHtml(ev.title)}</h3>
        <div class="status-row">
          <span class="badge ${outcomeClass}">${escapeHtml(outcomeLabel)}</span>
          ${warningsHtml}
        </div>
      </div>
      <dl class="meta-grid">
        <div><dt>${escapeHtml(tr.t('summary.project', { name: ev.projectName || '-' }))}</dt></div>
        <div><dt>${escapeHtml(tr.t('summary.duration', { duration: formatDuration(ev.durationMs) }))}</dt></div>
        <div><dt>${escapeHtml(tr.t('summary.attempts', { count: ev.attempts }))}</dt></div>
        <div><dt>${escapeHtml(tr.t('summary.assertions', { count: ev.assertionCount }))}</dt></div>
        <div><dt>${escapeHtml(tr.t('summary.totalSize', { size: tr.formatBytes(ev.totalBytes) }))}</dt></div>
        <div><dt>${escapeHtml(tr.t('summary.sourceLocation', { file: ev.file, line: ev.line }))}</dt></div>
      </dl>
      ${diagnosisHtml}
      ${imagesHtml}
      ${videosHtml}
      ${noMediaHtml}
    </article>`;
}

export interface RenderSummaryOptions {
  summary: PublishedTicketSummary;
  lang: LanguageCode;
  generatedAt: string;
  skippedCount?: number;
  expectedFailureCount?: number;
}

export function renderSummaryHtml(options: RenderSummaryOptions): string {
  const tr = createTranslator(options.lang);
  const passedEntries = options.summary.entries
    .filter((e) => !e.isFailed)
    .sort((a, b) => a.folder.localeCompare(b.folder));
  const failedEntries = options.summary.entries
    .filter((e) => e.isFailed)
    .sort((a, b) => a.folder.localeCompare(b.folder));

  const totalBytes = options.summary.entries.reduce((sum, e) => sum + e.evidence.totalBytes, 0);
  const totalCount =
    passedEntries.length +
    failedEntries.length +
    (options.skippedCount ?? 0) +
    (options.expectedFailureCount ?? 0);

  const passedSectionHtml =
    passedEntries.length > 0
      ? `<section class="group" aria-labelledby="passed-heading">
      <h2 id="passed-heading">${escapeHtml(tr.t('summary.passedCount', { count: passedEntries.length }))}</h2>
      ${passedEntries.map((e) => renderCard(e.folder, e.evidence, false, tr)).join('\n      ')}
    </section>`
      : '';

  const failedSectionHtml =
    failedEntries.length > 0
      ? `<section class="group group-failed" aria-labelledby="failed-heading">
      <h2 id="failed-heading">${escapeHtml(tr.t('summary.failedSection'))}</h2>
      ${failedEntries.map((e) => renderCard(e.folder, e.evidence, true, tr)).join('\n      ')}
    </section>`
      : '';

  const titleText = tr.t('summary.title', { ticket: options.summary.ticket });

  return `<!doctype html>
<html lang="${escapeHtml(options.lang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(titleText)}</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #111827; background: #f8fafc; line-height: 1.5; }
    main { max-width: 1120px; margin: 0 auto; }
    header { background: #ffffff; border: 1px solid #d1d5db; border-radius: 8px; padding: 20px; margin-bottom: 24px; }
    h1 { margin: 0 0 8px 0; font-size: 1.6rem; color: #0f172a; }
    h2 { font-size: 1.25rem; margin: 24px 0 12px 0; color: #0f172a; }
    h3 { margin: 0; font-size: 1.1rem; color: #0f172a; }
    h4 { margin: 12px 0 8px 0; font-size: 0.95rem; color: #1f2937; }
    .stats { display: flex; flex-wrap: wrap; gap: 12px; list-style: none; padding: 0; margin: 12px 0 0 0; font-size: 0.9rem; color: #374151; }
    .card { background: #ffffff; border: 1px solid #d1d5db; border-radius: 8px; padding: 16px; margin-bottom: 16px; }
    .card-failed { border-left: 5px solid #b91c1c; }
    .card-passed { border-left: 5px solid #15803d; }
    .card-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
    .status-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 0.85rem; font-weight: 600; }
    .badge-passed { background: #dcfce7; color: #14532d; border: 1px solid #86efac; }
    .badge-failed { background: #fee2e2; color: #7f1d1d; border: 1px solid #fca5a5; }
    .warnings { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; margin: 0; padding: 0; }
    .warning-pill { background: #fef3c7; color: #78350f; border: 1px solid #f59e0b; border-radius: 4px; padding: 2px 8px; font-size: 0.82rem; }
    .meta-grid { display: flex; flex-wrap: wrap; gap: 14px; margin: 12px 0; font-size: 0.88rem; color: #374151; }
    .meta-grid dt { font-weight: 500; }
    .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
    figure { margin: 0; }
    .shot img { width: 100%; height: auto; border: 1px solid #cbd5e1; border-radius: 4px; display: block; }
    figcaption { font-size: 0.82rem; color: #374151; margin-top: 4px; word-break: break-word; }
    video { width: 100%; max-width: 720px; border: 1px solid #cbd5e1; border-radius: 4px; background: #000000; }
    .diagnosis { background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; padding: 12px; margin: 12px 0; }
    .diagnosis pre { white-space: pre-wrap; word-break: break-word; background: #ffffff; border: 1px solid #e5e7eb; padding: 10px; border-radius: 4px; font-size: 0.85rem; color: #111827; }
    .muted { color: #4b5563; font-size: 0.9rem; }
    @media print {
      body { background: #ffffff; padding: 0; }
      .card { break-inside: avoid; }
      video { display: none; }
    }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>${escapeHtml(titleText)}</h1>
      <p class="muted">${escapeHtml(tr.t('summary.generatedAt', { date: tr.formatDate(options.generatedAt) }))} · ${escapeHtml(tr.t('summary.toolVersion', { version: TAKEPROOF_VERSION }))}</p>
      <ul class="stats">
        <li>${escapeHtml(tr.t('summary.totalTests', { count: totalCount }))}</li>
        <li>${escapeHtml(tr.t('summary.passedCount', { count: passedEntries.length }))}</li>
        <li>${escapeHtml(tr.t('summary.failedCount', { count: failedEntries.length }))}</li>
        <li>${escapeHtml(tr.t('summary.skippedCount', { count: options.skippedCount ?? 0 }))}</li>
        <li>${escapeHtml(tr.t('summary.expectedFailureCount', { count: options.expectedFailureCount ?? 0 }))}</li>
        <li>${escapeHtml(tr.t('summary.totalSize', { size: tr.formatBytes(totalBytes) }))}</li>
      </ul>
    </header>
    ${passedSectionHtml}
    ${failedSectionHtml}
  </main>
</body>
</html>
`;
}

export function writeTicketSummary(options: RenderSummaryOptions): string {
  const html = renderSummaryHtml(options);
  const outPath = join(options.summary.ticketDir, 'summary.html');
  writeFileSync(outPath, html, 'utf8');
  return outPath;
}

/**
 * Prepares a summary for the ZIP file, which never has the media of failed tests (SPEC 6).
 * The failures and their diagnoses stay, and a note says what is missing.
 * Every text of the summary is escaped, so the quotes and tags searched here are only those of its template.
 */
export function withoutFailedMedia(html: string): string {
  const lang = normalizeLanguage(/<html lang="([^"]*)"/.exec(html)?.[1]) ?? 'en';
  const note = createTranslator(lang).t('summary.failedMediaExcluded');
  let removed = false;
  const withoutFigures = html.replace(/\s*<figure\b[^>]*>[\s\S]*?<\/figure>/g, (figure) => {
    if (!figure.includes(`="${FAILED_SUBDIR}/`)) return figure;
    removed = true;
    return '';
  });
  if (!removed) return html;
  return withoutFigures
    .replace(
      /\s*<div class="media-block">\s*<h4>[^<]*<\/h4>\s*(?:<div class="gallery">\s*<\/div>\s*)?<\/div>/g,
      '',
    )
    .replace(
      /<h2 id="failed-heading">[^<]*<\/h2>/,
      (heading) => `${heading}\n      <p class="muted">${escapeHtml(note)}</p>`,
    );
}
