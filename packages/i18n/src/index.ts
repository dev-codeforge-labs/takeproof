export { SUPPORTED_LANGUAGES, type LanguageCode } from '@takeproof/contracts';
export {
  ALL_CATALOGUES,
  getCatalogue,
  type AllCatalogues,
  type Catalogue,
  type TranslationKey,
} from './catalogues.js';
export {
  createTranslator,
  detectLanguage,
  interpolate,
  normalizeLanguage,
  translateReason,
  type DetectLanguageOptions,
  type TranslationParams,
  type Translator,
} from './translator.js';
export {
  extractPlaceholders,
  validateCatalogues,
  type ValidateCataloguesOptions,
} from './validate.js';
