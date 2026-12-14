// The interface language. English is the base dictionary and the fallback; every other dictionary
// carries exactly its keys (the type checker holds them to it). This module imports no other module of
// the plugin, so any layer above storage and layout may use it; storage and layout report codes instead.
import { en } from "./en.ts";
import { chineseName, zh } from "./zh.ts";
import type { Entry, MessageParams } from "../types/i18n.ts";

export type Language = "en" | "zh";
export type LanguageSetting = "auto" | Language;
export type MessageKey = keyof typeof en;
export type Dictionary = { [K in MessageKey]: Entry };

const DICTIONARIES: Record<Language, Dictionary> = { en, zh };

/** Each language named in itself, as a language picker shows it whatever the interface language. */
const LANGUAGE_NAMES: Record<Language, string> = { en: "English", zh: chineseName };

let current: Language = "en";

function isLanguageSetting(value: unknown): value is LanguageSetting {
  return value === "auto" || value === "en" || value === "zh";
}

/**
 * The language a setting means. "auto" follows the host's language code: any Chinese (zh, zh-TW, …)
 * reads Simplified Chinese, everything else English.
 */
function resolveLanguage(setting: LanguageSetting, host: string): Language {
  if (setting !== "auto") return setting;
  return /^zh(?:[-_]|$)/i.test(host) ? "zh" : "en";
}

function setLanguage(language: Language) {
  current = language;
}

function language(): Language {
  return current;
}

/** The BCP 47 tag for Intl formatting and collation in the current language. */
function locale(): string {
  return current === "zh" ? "zh-CN" : "en";
}

/** The message for `key` in the current language, with `{name}` placeholders filled from `params`. */
function t(key: MessageKey, params?: MessageParams): string {
  const entry = DICTIONARIES[current][key] ?? en[key];
  const text = typeof entry === "function" ? entry(params ?? {}) : entry;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => Object.hasOwn(params, name) ? String(params[name]) : whole);
}

export { DICTIONARIES, isLanguageSetting, LANGUAGE_NAMES, language, locale, resolveLanguage, setLanguage, t };
