/**
 * Shared utility functions for Hosted Buyer Event Finder.
 * Plain script for the browser (attaches to window) AND CommonJS for tests.
 */

/** Escape a value for safe interpolation into HTML text or quoted attributes. */
function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** Return the URL if it is a safe http(s) URL, otherwise ''. */
function safeUrl(value) {
    if (!value) return '';
    const str = String(value).trim();
    return /^https?:\/\//i.test(str) ? str : '';
}

/** Return a mailto: link for a plausible email address, otherwise ''. */
function safeMailto(value) {
    const str = String(value === undefined || value === null ? '' : String(value).trim());
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str) ? 'mailto:' + str : '';
}

/** Return the id if it is safe to embed in attributes/handlers, otherwise ''. */
function sanitizeId(value) {
    const str = value === undefined || value === null ? '' : String(value);
    return /^[A-Za-z0-9_-]{1,64}$/.test(str) ? str : '';
}

/** Strictly validate a 'YYYY-MM-DD' calendar date (local, no timezone drift). */
function isValidDateString(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** Convert any accepted input to a 'YYYY-MM-DD' string, or '' if not parseable. */
function coerceDateString(value) {
    if (value === undefined || value === null || value === '') return '';
    if (value instanceof Date) {
        return isNaN(value.getTime()) ? '' : toISODate(value);
    }
    const str = String(value).trim();
    const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoMatch && isValidDateString(isoMatch[1])) return isoMatch[1];
    return '';
}

/** Parse 'YYYY-MM-DD' as a LOCAL date (UTC parsing shifts the day in many timezones). */
function parseDateLocal(dateString) {
    const str = coerceDateString(dateString);
    if (!str) return null;
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
}

/** Format a Date as a local 'YYYY-MM-DD' string. */
function toISODate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
}

/** Start of the local day for a date. */
function startOfLocalDay(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d;
}

/**
 * Whole days from `from` (default: today, local) until dateString.
 * Returns null when dateString is not a valid date.
 */
function daysUntil(dateString, from) {
    const target = parseDateLocal(dateString);
    if (!target) return null;
    const base = startOfLocalDay(from ? new Date(from) : new Date());
    return Math.round((target - base) / 86400000);
}

/** Human date like "Mar 5, 2026" from a date string; 'Date TBA' when empty/invalid. */
function formatDateLocal(dateString, locale) {
    const date = parseDateLocal(dateString);
    if (!date) return 'Date TBA';
    return date.toLocaleDateString(locale || 'en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** ICS date value (local calendar day as YYYYMMDD) or '' when invalid. */
function icsDate(dateString) {
    return coerceDateString(dateString).replace(/-/g, '');
}

/** Escape text for an .ics property value (RFC 5545). */
function escapeICS(text) {
    return String(text === undefined || text === null ? '' : text)
        .replace(/\\/g, '\\\\')
        .replace(/\r?\n/g, '\\n')
        .replace(/,/g, '\\,')
        .replace(/;/g, '\\;');
}

/**
 * Canonicalize country names to the labels the app's filters expect.
 * (Wikidata/Wikipedia say "United States of America"; the app filters use "USA", etc.)
 */
const COUNTRY_ALIASES = {
    'united states of america': 'USA',
    'united states': 'USA',
    'usa': 'USA',
    'us': 'USA',
    'united kingdom': 'UK',
    'uk': 'UK',
    'great britain': 'UK',
    'united arab emirates': 'UAE',
    'u a e': 'UAE',
    'u.a.e.': 'UAE',
    "people's republic of china": 'China',
    'prc': 'China',
    'republic of korea': 'South Korea',
    'korea, republic of': 'South Korea',
    'democratic people\'s republic of korea': 'North Korea',
    'czech republic': 'Czechia',
    'russian federation': 'Russia',
    'socialist republic of vietnam': 'Vietnam',
    'kingdom of thailand': 'Thailand',
    'republic of singapore': 'Singapore',
    'kingdom of spain': 'Spain',
    'french republic': 'France',
    'federal republic of germany': 'Germany',
    'republic of india': 'India',
    'kingdom of nepal': 'Nepal',
    'people\'s republic of bangladesh': 'Bangladesh',
    'islamic republic of pakistan': 'Pakistan',
    'kingdom of bhutan': 'Bhutan',
    'republic of maldives': 'Maldives',
    'islamic republic of afghanistan': 'Afghanistan',
    'island of sri lanka': 'Sri Lanka',
    'italian republic': 'Italy',
    'commonwealth of australia': 'Australia',
    'dominion of canada': 'Canada'
};

function normalizeCountryName(value) {
    const str = String(value === undefined || value === null ? '' : value).trim();
    if (!str) return '';
    const alias = COUNTRY_ALIASES[str.toLowerCase()];
    return alias || str;
}

/**
 * Normalize any raw event/record object (form, import, storage, search result)
 * into the shape the app expects. Invalid ids are replaced with fallbackId;
 * unusable URLs are dropped; dates are coerced or emptied.
 */
function normalizeEvent(raw, fallbackId) {
    const data = raw && typeof raw === 'object' ? raw : {};
    const benefits = data.benefits && typeof data.benefits === 'object' ? data.benefits : {};
    return {
        id: sanitizeId(data.id) || fallbackId,
        name: String(data.name === undefined || data.name === null ? '' : data.name).trim().slice(0, 200),
        country: normalizeCountryName(data.country),
        city: String(data.city === undefined || data.city === null ? '' : data.city).trim().slice(0, 100),
        date: coerceDateString(data.date),
        deadline: coerceDateString(data.deadline),
        industry: String(data.industry === undefined || data.industry === null ? '' : data.industry).trim().slice(0, 100),
        organizer: String(data.organizer === undefined || data.organizer === null ? '' : data.organizer).trim().slice(0, 200),
        organizerUrl: safeUrl(data.organizerUrl),
        website: safeUrl(data.website),
        registrationUrl: safeUrl(data.registrationUrl),
        email: String(data.email === undefined || data.email === null ? '' : data.email).trim().slice(0, 100),
        phone: String(data.phone === undefined || data.phone === null ? '' : data.phone).trim().slice(0, 50),
        documents: String(data.documents === undefined || data.documents === null ? '' : data.documents).trim().slice(0, 1000),
        description: String(data.description === undefined || data.description === null ? '' : data.description).trim().slice(0, 2000),
        benefits: {
            hotel: !!benefits.hotel,
            airfare: !!benefits.airfare
        },
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: data.updatedAt || new Date().toISOString(),
        source: String(data.source === undefined || data.source === null ? 'manual' : data.source).slice(0, 40),
        ...(data.dateEstimated ? { dateEstimated: true } : {}),
        ...(data.notes !== undefined ? { notes: String(data.notes).slice(0, 4000) } : {}),
        ...(data.status !== undefined ? { status: String(data.status).slice(0, 40) } : {}),
        ...(data.addedDate !== undefined ? { addedDate: String(data.addedDate) } : {}),
        ...(data.savedAt !== undefined ? { savedAt: String(data.savedAt) } : {})
    };
}

const HB_UTILS = {
    escapeHtml,
    safeUrl,
    safeMailto,
    sanitizeId,
    isValidDateString,
    coerceDateString,
    parseDateLocal,
    toISODate,
    startOfLocalDay,
    daysUntil,
    formatDateLocal,
    icsDate,
    escapeICS,
    normalizeCountryName,
    normalizeEvent,
    COUNTRY_ALIASES
};

if (typeof window !== 'undefined') {
    Object.assign(window, HB_UTILS);
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = HB_UTILS;
}
