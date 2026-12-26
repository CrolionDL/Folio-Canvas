import { readCardDefaults } from "../cards/defaults.ts";
import { DEFAULT_PREFERENCES, isTextKind } from "../board/common.ts";
import { isLanguageSetting } from "../i18n/index.ts";
import type { Preferences } from "../types/preferences.ts";

export const SETTINGS_VERSION = 1;

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(s => typeof s === "string");
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function valid(key: keyof Preferences, value: unknown) {
  switch (key) {
    case "language": return isLanguageSetting(value);
    case "colorScheme": return value === "folio" || value === "theme";
    case "menuColors": return value === "violet" || value === "neutral";
    case "canvasTheme": return value === "system" || value === "light" || value === "dark";
    case "doubleClick": return value === "none" || (typeof value === "string" && isTextKind(value));
    case "pasteText": return typeof value === "string" && isTextKind(value);
    case "grid": return value === "none" || value === "dots" || value === "lines";
    case "blankDrag": return value === "select" || value === "pan";
    case "toolbarSide": return value === "left" || value === "right" || value === "top" || value === "bottom";
    case "toolbarSize": return value === "compact" || value === "normal" || value === "large";
    case "edgeRoute": return value === "" || value === "curve" || value === "straight" || value === "elbow";
    case "fontSize": return typeof value === "number" && Number.isFinite(value) && value >= 8 && value <= 144;
    case "gridSize": return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
    case "arrangeGap": return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
    case "hiddenTools": return value === null || strings(value);
    case "toolOrder": return strings(value);
    case "folders": return strings(value) && value.every(s => s.trim().length > 0);
    case "shortcuts": return record(value) && Object.values(value).every(s => typeof s === "string");
    default: return typeof value === typeof DEFAULT_PREFERENCES[key];
  }
}

// The disk version is metadata, never a preference that a board can toggle.
export function readPreferences(input: unknown) {
  const settings = structuredClone(DEFAULT_PREFERENCES);
  if (input == null) return { settings, writable: true };
  if (!record(input) || (Object.hasOwn(input, "settingsVersion") && input.settingsVersion !== SETTINGS_VERSION))
    return { settings, writable: false };
  for (const key of Object.keys(settings) as (keyof Preferences)[]) {
    if (key === "cardDefaults") settings.cardDefaults = readCardDefaults(input.cardDefaults);
    else if (Object.hasOwn(input, key) && valid(key, input[key]))
      Object.assign(settings, { [key]: structuredClone(input[key]) });
  }
  return { settings, writable: true };
}
