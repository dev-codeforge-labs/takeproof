import type { LanguageCode } from '@takeproof/contracts';
import en from '../locales/en.json' with { type: 'json' };
import es from '../locales/es.json' with { type: 'json' };
import fr from '../locales/fr.json' with { type: 'json' };
import de from '../locales/de.json' with { type: 'json' };
import it from '../locales/it.json' with { type: 'json' };
import pt from '../locales/pt.json' with { type: 'json' };

export type TranslationKey = keyof typeof en;
export type Catalogue = Readonly<Record<string, string>>;
export type AllCatalogues = Readonly<Record<LanguageCode, Catalogue>>;

export const ALL_CATALOGUES: AllCatalogues = {
  en,
  es,
  fr,
  de,
  it,
  pt,
};

export function getCatalogue(lang: LanguageCode): Catalogue {
  return ALL_CATALOGUES[lang];
}
