import utils from '../utils.js';
import { describe, it, expect } from 'vitest';

const {
    escapeHtml, safeUrl, safeMailto, sanitizeId,
    isValidDateString, coerceDateString, coerceExcelDateString, parseDateLocal, toISODate,
    daysUntil, formatDateLocal, icsDate, escapeICS,
    normalizeCountryName, normalizeEvent
} = utils;

describe('escapeHtml', () => {
    it('escapes every dangerous character', () => {
        expect(escapeHtml(`<img src=x onerror="alert('1')">&`))
            .toBe('&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;');
    });

    it('handles null/undefined/numbers', () => {
        expect(escapeHtml(null)).toBe('');
        expect(escapeHtml(undefined)).toBe('');
        expect(escapeHtml(42)).toBe('42');
    });
});

describe('safeUrl', () => {
    it('accepts http and https', () => {
        expect(safeUrl('https://example.com/x')).toBe('https://example.com/x');
        expect(safeUrl('http://example.com')).toBe('http://example.com');
    });

    it('rejects javascript:, data:, and relative URLs', () => {
        expect(safeUrl('javascript:alert(1)')).toBe('');
        expect(safeUrl('JavaScript:alert(1)')).toBe('');
        expect(safeUrl('data:text/html,<script>')).toBe('');
        expect(safeUrl('/relative')).toBe('');
        expect(safeUrl('')).toBe('');
    });
});

describe('safeMailto', () => {
    it('builds mailto links only for plausible addresses', () => {
        expect(safeMailto('a@b.co')).toBe('mailto:a@b.co');
        expect(safeMailto('not-an-email')).toBe('');
        expect(safeMailto('x@y"onclick="alert(1)')).toBe('');
    });
});

describe('sanitizeId', () => {
    it('keeps safe ids and rejects breakouts', () => {
        expect(sanitizeId('event_123_abc')).toBe('event_123_abc');
        expect(sanitizeId("x');alert(1);//")).toBe('');
        expect(sanitizeId('a b')).toBe('');
        expect(sanitizeId('<script>')).toBe('');
        expect(sanitizeId('')).toBe('');
        expect(sanitizeId(null)).toBe('');
    });
});

describe('date utilities (timezone-safe)', () => {
    it('validates strict YYYY-MM-DD calendar dates', () => {
        expect(isValidDateString('2026-03-05')).toBe(true);
        expect(isValidDateString('2026-02-30')).toBe(false);
        expect(isValidDateString('2026-13-01')).toBe(false);
        expect(isValidDateString('05/03/2026')).toBe(false);
        expect(isValidDateString('')).toBe(false);
    });

    it('parseDateLocal returns LOCAL midnight, not UTC midnight', () => {
        const d = parseDateLocal('2026-03-05');
        expect(d.getFullYear()).toBe(2026);
        expect(d.getMonth()).toBe(2);
        expect(d.getDate()).toBe(5);       // would be Mar 4 west of UTC with new Date('YYYY-MM-DD')
        expect(d.getHours()).toBe(0);
    });

    it('coerceDateString accepts ISO datetimes and Date objects', () => {
        expect(coerceDateString('2026-03-05T12:00:00.000Z')).toBe('2026-03-05');
        expect(coerceDateString(new Date(2026, 2, 5))).toBe('2026-03-05');
        expect(coerceDateString('garbage')).toBe('');
        expect(coerceDateString(null)).toBe('');
    });

    it('coerces Excel serial dates using either workbook date system', () => {
        expect(coerceExcelDateString(46450)).toBe('2027-03-04');
        expect(coerceExcelDateString(44988, true)).toBe('2027-03-04');
        expect(coerceExcelDateString(60)).toBe('');
        expect(coerceExcelDateString('2027-03-04')).toBe('2027-03-04');
        expect(coerceExcelDateString(-1)).toBe('');
        expect(coerceExcelDateString('not a date')).toBe('');
    });

    it('daysUntil counts whole local days', () => {
        const from = new Date(2026, 0, 1);
        expect(daysUntil('2026-01-08', from)).toBe(7);
        expect(daysUntil('2025-12-25', from)).toBe(-7);
        expect(daysUntil('2026-01-01', from)).toBe(0);
        expect(daysUntil('', from)).toBe(null);
    });

    it('toISODate round-trips through parseDateLocal', () => {
        const d = parseDateLocal('2026-12-31');
        expect(toISODate(d)).toBe('2026-12-31');
    });

    it('formatDateLocal never shows "Invalid Date"', () => {
        expect(formatDateLocal('2026-03-05')).toContain('2026');
        expect(formatDateLocal('')).toBe('Date TBA');
        expect(formatDateLocal('junk')).toBe('Date TBA');
    });

    it('icsDate produces YYYYMMDD local days', () => {
        expect(icsDate('2026-03-05')).toBe('20260305');
        expect(icsDate('bad')).toBe('');
    });
});

describe('escapeICS', () => {
    it('escapes all newline forms, commas, semicolons and backslashes per RFC 5545', () => {
        expect(escapeICS('a,b;c\nd\\e')).toBe('a\\,b\\;c\\nd\\\\e');
        expect(escapeICS('first\rsecond')).toBe('first\\nsecond');
        expect(escapeICS('first\r\nsecond')).toBe('first\\nsecond');
    });
});

describe('normalizeCountryName', () => {
    it('canonicalizes common variants', () => {
        expect(normalizeCountryName('United States of America')).toBe('USA');
        expect(normalizeCountryName('united kingdom')).toBe('UK');
        expect(normalizeCountryName('United Arab Emirates')).toBe('UAE');
        expect(normalizeCountryName('India')).toBe('India');
        expect(normalizeCountryName('')).toBe('');
    });
});

describe('normalizeEvent', () => {
    it('drops unsafe urls and ids while keeping valid data', () => {
        const e = normalizeEvent({
            id: "bad');id",
            name: '  Test Event  ',
            country: 'United States',
            city: 'New York',
            date: '2026-09-01',
            deadline: 'junk',
            website: 'javascript:alert(1)',
            registrationUrl: 'https://example.com/reg',
            benefits: { hotel: 1, airfare: null }
        }, 'fallback1');

        expect(e.id).toBe('fallback1');
        expect(e.name).toBe('Test Event');
        expect(e.country).toBe('USA');
        expect(e.date).toBe('2026-09-01');
        expect(e.deadline).toBe('');
        expect(e.website).toBe('');
        expect(e.registrationUrl).toBe('https://example.com/reg');
        expect(e.benefits).toEqual({ hotel: true, airfare: false });
    });

    it('keeps a valid supplied id', () => {
        const e = normalizeEvent({ id: 'event_123', name: 'X', date: '2026-05-05' }, 'fallback');
        expect(e.id).toBe('event_123');
    });

    it('preserves tracking fields (status, notes)', () => {
        const e = normalizeEvent({ name: 'X', date: '2026-05-05', status: 'applied', notes: 'hello' }, 'f');
        expect(e.status).toBe('applied');
        expect(e.notes).toBe('hello');
    });
});
