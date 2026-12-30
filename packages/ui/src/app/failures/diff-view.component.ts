import { Component, computed, input } from '@angular/core';

export type DiffLineKind = 'header' | 'hunk' | 'add' | 'del' | 'context';

export interface ParsedDiffLine {
  index: number;
  kind: DiffLineKind;
  symbol: string;
  label: string;
  content: string;
}

@Component({
  selector: 'tp-diff-view',
  standalone: true,
  template: `
    <div class="diff-view" role="region" aria-label="Diff" data-testid="diff-view">
      @for (line of parsedLines(); track line.index) {
        <div
          class="diff-line"
          [class.diff-line-header]="line.kind === 'header'"
          [class.diff-line-hunk]="line.kind === 'hunk'"
          [class.diff-line-add]="line.kind === 'add'"
          [class.diff-line-del]="line.kind === 'del'"
          [attr.data-diff-kind]="line.kind"
        >
          <span class="diff-gutter" aria-hidden="true">{{ line.symbol }}</span>
          @if (line.label) {
            <span class="diff-badge">{{ line.label }}</span>
          }
          <code class="diff-code">{{ line.content }}</code>
        </div>
      }
    </div>
  `,
})
export class DiffViewComponent {
  readonly diff = input.required<string>();

  readonly parsedLines = computed<ParsedDiffLine[]>(() => {
    const raw = this.diff();
    if (!raw) return [];
    const lines = raw.split(/\r?\n/);
    return lines.map((line, index): ParsedDiffLine => {
      if (line.startsWith('---') || line.startsWith('+++')) {
        return { index, kind: 'header', symbol: ' ', label: 'FILE', content: line };
      }
      if (line.startsWith('@@')) {
        return { index, kind: 'hunk', symbol: '@', label: 'HUNK', content: line };
      }
      if (line.startsWith('+')) {
        return { index, kind: 'add', symbol: '+', label: 'ADD', content: line.slice(1) };
      }
      if (line.startsWith('-')) {
        return { index, kind: 'del', symbol: '-', label: 'DEL', content: line.slice(1) };
      }
      const content = line.startsWith(' ') ? line.slice(1) : line;
      return { index, kind: 'context', symbol: ' ', label: '', content };
    });
  });
}
