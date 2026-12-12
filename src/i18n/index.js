import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import pl from "./pl";
import en from "./en";
import { parseIsoDayName } from "../openingHoursUtils";

const LANG_STORAGE_KEY = "sapore_lang";
const DYNAMIC_CACHE_KEY = "sapore_i18n_dynamic_en_v1";
const API_URL = "http://localhost:4000";

function normalizeText(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

function clearLegacyGoogleTranslateCookies() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const host = window.location.hostname;
  document.cookie =
    "googtrans=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
  if (host) {
    document.cookie = `googtrans=; path=/; domain=${host}; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
    document.cookie = `googtrans=; path=/; domain=.${host}; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }
}

function detectInitialLanguage() {
  if (typeof window === "undefined") return "pl";

  const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
  if (saved === "en" || saved === "pl") {
    clearLegacyGoogleTranslateCookies();
    return saved;
  }

  if (typeof document !== "undefined") {
    const match = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
    clearLegacyGoogleTranslateCookies();
    if (match && decodeURIComponent(match[1]).endsWith("/en")) {
      window.localStorage.setItem(LANG_STORAGE_KEY, "en");
      return "en";
    }
  }

  return "pl";
}

function loadCachedDynamicBundle() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DYNAMIC_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function saveCachedDynamicBundle(patch) {
  if (typeof window === "undefined") return;
  try {
    const current = loadCachedDynamicBundle() || {
      categories: {},
      tags: {},
      dishNames: {},
      dishDescriptions: {},
      reviewComments: {},
    };
    const merged = {
      categories: { ...(current.categories || {}), ...(patch.categories || {}) },
      tags: { ...(current.tags || {}), ...(patch.tags || {}) },
      dishNames: { ...(current.dishNames || {}), ...(patch.dishNames || {}) },
      dishDescriptions: {
        ...(current.dishDescriptions || {}),
        ...(patch.dishDescriptions || {}),
      },
      reviewComments: {
        ...(current.reviewComments || {}),
        ...(patch.reviewComments || {}),
      },
    };
    window.localStorage.setItem(DYNAMIC_CACHE_KEY, JSON.stringify(merged));
  } catch {
    // Ignorujemy przekroczenie limitu localStorage
  }
}

const initialLanguage = detectInitialLanguage();

i18n.use(initReactI18next).init({
  resources: {
    pl: { translation: pl },
    en: { translation: en },
  },
  lng: initialLanguage,
  fallbackLng: "pl",
  interpolation: {
    escapeValue: false,
  },
  react: {
    bindI18n: "languageChanged loaded",
    bindI18nStore: "added removed",
  },
});

const cachedBundle = loadCachedDynamicBundle();
if (cachedBundle) {
  i18n.addResourceBundle("en", "translation", cachedBundle, true, true);
}

if (typeof document !== "undefined") {
  document.documentElement.lang = initialLanguage;
}

const trackedDishesByKey = new Map();
const trackedReviewComments = new Set();
const inFlightTexts = new Set();

async function fetchSingleFallbackTranslation(text) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=pl&tl=en&dt=t&q=${encodeURIComponent(
    text,
  )}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Translation fallback failed");
  const data = await res.json();
  if (!Array.isArray(data?.[0])) return null;
  return data[0]
    .map((segment) => (Array.isArray(segment) ? segment[0] : ""))
    .join("")
    .trim();
}

async function translateBatchPlToEn(texts) {
  if (!texts.length) return {};

  try {
    const res = await fetch(`${API_URL}/api/i18n/translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texts, source: "pl", target: "en" }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.translations && Object.keys(data.translations).length > 0) {
        return data.translations;
      }
    }
  } catch {
    // Fallback poniżej gdy backend nie został jeszcze zrestartowany
  }

  const results = {};
  await Promise.all(
    texts.map(async (txt) => {
      try {
        const translated = await fetchSingleFallbackTranslation(txt);
        if (translated) {
          results[txt] = translated;
        }
      } catch {
        // Zostawiamy oryginał w razie braku sieci
      }
    }),
  );
  return results;
}

function hasCaseInsensitiveKey(mapObj, rawKey) {
  if (!mapObj || !rawKey) return false;
  if (Object.prototype.hasOwnProperty.call(mapObj, rawKey)) return true;
  const lower = rawKey.toLowerCase();
  return Object.keys(mapObj).some((k) => k.toLowerCase() === lower);
}

export async function ensureDynamicDishesTranslated(dishesList) {
  if (Array.isArray(dishesList)) {
    for (const d of dishesList) {
      if (!d) continue;
      const key = `${d.is_kids_dish ? "k" : "r"}-${d.id}-${d.name}-${d.description}`;
      trackedDishesByKey.set(key, d);
    }
  }

  if (i18n.language !== "en") return;

  const enBundle = i18n.getResourceBundle("en", "translation") || {};
  const categoriesMap = enBundle.categories || {};
  const tagsMap = enBundle.tags || {};
  const namesMap = enBundle.dishNames || {};
  const descsMap = enBundle.dishDescriptions || {};

  const missingCategories = new Set();
  const missingTags = new Set();
  const missingNames = new Set();
  const missingDescs = new Set();

  for (const dish of trackedDishesByKey.values()) {
    const cat = normalizeText(dish.category_name);
    if (cat && !hasCaseInsensitiveKey(categoriesMap, cat) && !inFlightTexts.has(`c:${cat}`)) {
      missingCategories.add(cat);
    }

    const tag = normalizeText(dish.tag);
    if (tag && !hasCaseInsensitiveKey(tagsMap, tag) && !inFlightTexts.has(`t:${tag}`)) {
      missingTags.add(tag);
    }

    const name = normalizeText(dish.name);
    if (name && !hasCaseInsensitiveKey(namesMap, name) && !inFlightTexts.has(`n:${name}`)) {
      missingNames.add(name);
    }

    const desc = normalizeText(dish.description);
    if (desc && !hasCaseInsensitiveKey(descsMap, desc) && !inFlightTexts.has(`d:${desc}`)) {
      missingDescs.add(desc);
    }
  }

  const allUniqueTexts = Array.from(
    new Set([
      ...missingCategories,
      ...missingTags,
      ...missingNames,
      ...missingDescs,
    ]),
  );

  if (allUniqueTexts.length === 0) return;

  for (const c of missingCategories) inFlightTexts.add(`c:${c}`);
  for (const tg of missingTags) inFlightTexts.add(`t:${tg}`);
  for (const n of missingNames) inFlightTexts.add(`n:${n}`);
  for (const d of missingDescs) inFlightTexts.add(`d:${d}`);

  try {
    const translations = await translateBatchPlToEn(allUniqueTexts);
    const patch = {
      categories: {},
      tags: {},
      dishNames: {},
      dishDescriptions: {},
    };
    let hasAny = false;

    for (const c of missingCategories) {
      if (translations[c]) {
        patch.categories[c] = translations[c];
        hasAny = true;
      }
    }
    for (const tg of missingTags) {
      if (translations[tg]) {
        patch.tags[tg] =
          tg === tg.toUpperCase()
            ? translations[tg].toUpperCase()
            : translations[tg];
        hasAny = true;
      }
    }
    for (const n of missingNames) {
      if (translations[n]) {
        patch.dishNames[n] = translations[n];
        hasAny = true;
      }
    }
    for (const d of missingDescs) {
      if (translations[d]) {
        patch.dishDescriptions[d] = translations[d];
        hasAny = true;
      }
    }

    if (hasAny) {
      saveCachedDynamicBundle(patch);
      i18n.addResourceBundle("en", "translation", patch, true, true);
    }
  } finally {
    for (const c of missingCategories) inFlightTexts.delete(`c:${c}`);
    for (const tg of missingTags) inFlightTexts.delete(`t:${tg}`);
    for (const n of missingNames) inFlightTexts.delete(`n:${n}`);
    for (const d of missingDescs) inFlightTexts.delete(`d:${d}`);
  }
}

i18n.on("languageChanged", (lng) => {
  const normalized = lng === "en" ? "en" : "pl";
  if (typeof window !== "undefined") {
    window.localStorage.setItem(LANG_STORAGE_KEY, normalized);
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = normalized;
  }
  if (normalized === "en") {
    if (trackedDishesByKey.size > 0) {
      ensureDynamicDishesTranslated([]);
    }
    if (trackedReviewComments.size > 0) {
      ensureDynamicReviewsTranslated([]);
    }
  }
});

export async function ensureDynamicReviewsTranslated(reviewsList) {
  if (Array.isArray(reviewsList)) {
    for (const r of reviewsList) {
      const c = normalizeText(r?.comment);
      if (c) trackedReviewComments.add(c);
    }
  }

  if (i18n.language !== "en") return;

  const enBundle = i18n.getResourceBundle("en", "translation") || {};
  const commentsMap = enBundle.reviewComments || {};
  const missingComments = [];

  for (const comment of trackedReviewComments) {
    if (
      !hasCaseInsensitiveKey(commentsMap, comment) &&
      !inFlightTexts.has(`r:${comment}`)
    ) {
      missingComments.push(comment);
    }
  }

  if (missingComments.length === 0) return;

  for (const c of missingComments) inFlightTexts.add(`r:${c}`);

  try {
    const translations = await translateBatchPlToEn(missingComments);
    const patch = { reviewComments: {} };
    let hasAny = false;

    for (const c of missingComments) {
      if (translations[c]) {
        patch.reviewComments[c] = translations[c];
        hasAny = true;
      }
    }

    if (hasAny) {
      saveCachedDynamicBundle(patch);
      i18n.addResourceBundle("en", "translation", patch, true, true);
    }
  } finally {
    for (const c of missingComments) inFlightTexts.delete(`r:${c}`);
  }
}

export function translateReviewComment(comment) {
  if (!comment) return "";
  const raw = normalizeText(comment);
  if (i18n.language !== "en") return raw;
  const map =
    i18n.getResourceBundle("en", "translation")?.reviewComments || {};
  if (map[raw]) return map[raw];
  const foundKey = Object.keys(map).find(
    (k) => k.toLowerCase() === raw.toLowerCase(),
  );
  return foundKey ? map[foundKey] : raw;
}

// Pomocniki do tłumaczenia wartości pochodzących z bazy danych (kategorie, tagi, nazwy i opisy dań, dni tygodnia)
export function translateCategoryName(categoryName, t = i18n.t) {
  if (!categoryName) return "";
  const raw = normalizeText(categoryName);
  if (i18n.exists(`categories.${raw}`)) {
    return t(`categories.${raw}`);
  }
  const categoriesMap =
    i18n.getResourceBundle(i18n.language, "translation")?.categories || {};
  const foundKey = Object.keys(categoriesMap).find(
    (k) => k.toLowerCase() === raw.toLowerCase(),
  );
  return foundKey ? categoriesMap[foundKey] : raw;
}

export function translateTag(tag, t = i18n.t) {
  if (!tag) return "";
  const raw = normalizeText(tag);
  if (i18n.language !== "en") return raw;
  if (i18n.exists(`tags.${raw}`)) {
    return t(`tags.${raw}`);
  }
  const tagsMap = i18n.getResourceBundle("en", "translation")?.tags || {};
  const foundKey = Object.keys(tagsMap).find(
    (k) => k.toLowerCase() === raw.toLowerCase(),
  );
  if (!foundKey) return raw;
  const translated = tagsMap[foundKey];
  return raw === raw.toUpperCase() ? translated.toUpperCase() : translated;
}

export function translateDishName(name) {
  if (!name) return "";
  const raw = normalizeText(name);
  if (i18n.language !== "en") return raw;
  const map = i18n.getResourceBundle("en", "translation")?.dishNames || {};
  if (map[raw]) return map[raw];
  const foundKey = Object.keys(map).find(
    (k) => k.toLowerCase() === raw.toLowerCase(),
  );
  return foundKey ? map[foundKey] : raw;
}

export function translateDishDescription(description) {
  if (!description) return "";
  const raw = normalizeText(description);
  if (i18n.language !== "en") return raw;
  const map =
    i18n.getResourceBundle("en", "translation")?.dishDescriptions || {};
  if (map[raw]) return map[raw];
  const foundKey = Object.keys(map).find(
    (k) => k.toLowerCase() === raw.toLowerCase(),
  );
  return foundKey ? map[foundKey] : raw;
}

export function translateDaysLabel(daysLabel, t = i18n.t) {
  if (!daysLabel) return "";
  const raw = normalizeText(daysLabel);
  if (i18n.language !== "en") return raw;

  const parts = raw.split(/\s*(?:[-–—]|\bdo\b)\s*/i);
  if (parts.length >= 2) {
    const startIso = parseIsoDayName(parts[0]);
    const endIso = parseIsoDayName(parts[1]);
    if (startIso !== null && endIso !== null) {
      return `${t(`days.${startIso}`)}–${t(`days.rangeEnd.${endIso}`)}`;
    }
  }

  const singleIso = parseIsoDayName(parts[0]);
  if (singleIso !== null) {
    return t(`days.${singleIso}`);
  }
  return raw;
}

export function translatePrepTimeLabel(prepLabel) {
  if (!prepLabel) return "";
  const raw = String(prepLabel);
  if (i18n.language !== "en") return raw;
  return raw.replace(/godz\./gi, "h");
}

export default i18n;
