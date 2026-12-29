import { en } from "../locales/en";
import { es, type MessageKey, type Messages } from "../locales/es";

export type Language = "en" | "es";

const MESSAGES: Record<Language, Messages> = { en, es };

// English, like the rest of the app. Spanish is written but not offered yet:
// when the whole app is translated, take this from the person's settings.
const LANGUAGE: Language = "en";

export type Translate = (
  key: MessageKey,
  values?: Record<string, string | number>,
) => string;

export function isMessageKey(key: string): key is MessageKey {
  return key in en;
}

// Text for the current language, with {name} placeholders filled in. Only the
// setup guide uses it so far; new text goes in src/locales.
export function useI18n(): { t: Translate; lang: Language } {
  const lang = LANGUAGE;
  const t: Translate = (key, values = {}) =>
    MESSAGES[lang][key].replace(/\{(\w+)\}/g, (match, name: string) =>
      name in values ? String(values[name]) : match,
    );
  return { t, lang };
}
