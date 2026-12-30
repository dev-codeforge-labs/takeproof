import { writeFileSync } from 'node:fs';

/**
 * Used only with `--list`. It saves the first `baseURL` of the resolved configuration, which the JSON
 * report of older Playwright versions leaves out.
 */
export default class BaseUrlReporter {
  onBegin(config: any): void {
    const outputFile = process.env['TAKEPROOF_BASE_URL_FILE'];
    if (!outputFile) return;
    const urls = (config?.projects ?? []).map((project: any) => project?.use?.baseURL);
    const baseUrl = urls.find((url: unknown) => typeof url === 'string' && url.length > 0);
    if (baseUrl) writeFileSync(outputFile, baseUrl, 'utf8');
  }

  printsToStdio(): boolean {
    return false;
  }
}
