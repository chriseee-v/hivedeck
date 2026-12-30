/**
 * Voice phrase configuration — per-language stop/cancel/wake phrases.
 *
 * Primary runtime config file: ~/.nerve/voice-phrases.json
 * Legacy fallback (read-only): <PROJECT_ROOT>/voice-phrases.json
 *
 * Format (v2 — per-language):
 * {
 *   "en": { "stopPhrases": [...], "cancelPhrases": [...] },
 *   "fr": { "stopPhrases": [...], "cancelPhrases": [...] }
 * }
 *
 * Legacy flat format (v1):
 * { "stopPhrases": [...], "cancelPhrases": [...] }
 *   → interpreted as the "en" entry.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_VOICE_PHRASES } from './constants.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const LEGACY_CONFIG_PATH = path.join(PROJECT_ROOT, 'voice-phrases.json');
const CONFIG_PATH = process.env.NERVE_VOICE_PHRASES_PATH || path.join(process.env.HOME || os.homedir(), '.nerve', 'voice-phrases.json');
let cached = null;
let cachedMtime = 0;
let cachedPath = '';
/** Check if object is legacy v1 flat format (has stopPhrases at top level). */
function isLegacyFormat(raw) {
    return (typeof raw === 'object' &&
        raw !== null &&
        'stopPhrases' in raw &&
        Array.isArray(raw.stopPhrases));
}
function resolveReadPath() {
    if (fs.existsSync(CONFIG_PATH))
        return CONFIG_PATH;
    if (fs.existsSync(LEGACY_CONFIG_PATH))
        return LEGACY_CONFIG_PATH;
    return null;
}
function parseStore(raw) {
    // Legacy flat format (v1) — interpret as English-only.
    if (isLegacyFormat(raw)) {
        return {
            en: {
                stopPhrases: raw.stopPhrases,
                cancelPhrases: Array.isArray(raw.cancelPhrases) ? raw.cancelPhrases : DEFAULT_VOICE_PHRASES.en.cancelPhrases,
            },
        };
    }
    // v2 format — validate entries
    if (!raw || typeof raw !== 'object')
        return {};
    const store = {};
    for (const [lang, val] of Object.entries(raw)) {
        if (typeof val !== 'object' || val === null)
            continue;
        const v = val;
        const entry = {
            stopPhrases: Array.isArray(v.stopPhrases) ? v.stopPhrases : [],
            cancelPhrases: Array.isArray(v.cancelPhrases) ? v.cancelPhrases : [],
        };
        if (Array.isArray(v.wakePhrases) && v.wakePhrases.length > 0) {
            const primaryWake = v.wakePhrases
                .map((phrase) => phrase.trim())
                .find((phrase) => phrase.length > 0);
            if (primaryWake) {
                entry.wakePhrases = [primaryWake];
            }
        }
        store[lang] = entry;
    }
    return store;
}
/** Read the full per-language phrases store. */
function readStore() {
    try {
        const readPath = resolveReadPath();
        if (!readPath)
            return {};
        const stat = fs.statSync(readPath);
        if (cached && readPath === cachedPath && stat.mtimeMs === cachedMtime)
            return cached;
        const raw = JSON.parse(fs.readFileSync(readPath, 'utf-8'));
        const store = parseStore(raw);
        cached = store;
        cachedPath = readPath;
        cachedMtime = stat.mtimeMs;
        return store;
    }
    catch {
        // File missing or invalid — return empty (defaults come from constants)
        return {};
    }
}
/** Write the full store atomically to disk and refresh cache on success. */
function writeStore(store) {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    const payload = `${JSON.stringify(store, null, 2)}\n`;
    const tmpPath = `${CONFIG_PATH}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
        fs.writeFileSync(tmpPath, payload, 'utf-8');
        fs.renameSync(tmpPath, CONFIG_PATH);
        cached = store;
        cachedPath = CONFIG_PATH;
        cachedMtime = fs.statSync(CONFIG_PATH).mtimeMs;
    }
    catch (err) {
        try {
            fs.unlinkSync(tmpPath);
        }
        catch {
            // Ignore temp file cleanup errors.
        }
        throw err;
    }
}
/**
 * Get voice phrases for a specific language.
 * Returns only that language's phrase set (custom > defaults), without English merge.
 * Falls back to English only if the requested language has no configured/default set.
 */
export function getVoicePhrases(lang) {
    const store = readStore();
    const effectiveLang = (lang || 'en').toLowerCase();
    const langPhrases = (Object.hasOwn(store, effectiveLang) ? store[effectiveLang] : undefined)
        || (Object.hasOwn(DEFAULT_VOICE_PHRASES, effectiveLang) ? DEFAULT_VOICE_PHRASES[effectiveLang] : undefined);
    if (langPhrases) {
        return langPhrases;
    }
    return (Object.hasOwn(store, 'en') ? store['en'] : undefined) || DEFAULT_VOICE_PHRASES.en;
}
/**
 * Get phrases for a specific language only (no English merge).
 * Used by the settings UI to show what's configured per-language.
 */
export function getLanguagePhrases(lang) {
    const store = readStore();
    return Object.hasOwn(store, lang) ? store[lang] : null;
}
/**
 * Check if custom phrases have been configured for a language.
 */
export function hasCustomPhrases(lang) {
    const store = readStore();
    return Object.hasOwn(store, lang);
}
/**
 * Save custom phrases for a specific language.
 */
export function setLanguagePhrases(lang, phrases) {
    const store = readStore();
    const entry = {
        stopPhrases: phrases.stopPhrases.filter(p => p.trim().length > 0),
        cancelPhrases: phrases.cancelPhrases.filter(p => p.trim().length > 0),
    };
    if (phrases.wakePhrases?.length) {
        const primaryWake = phrases.wakePhrases
            .map((phrase) => phrase.trim())
            .find((phrase) => phrase.length > 0);
        if (primaryWake) {
            entry.wakePhrases = [primaryWake];
        }
    }
    const nextStore = {
        ...store,
        [lang]: entry,
    };
    writeStore(nextStore);
}
/**
 * Get the full store (for admin/debug).
 */
export function getAllPhrases() {
    return readStore();
}
