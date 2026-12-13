import FeaturesManager from '../features.js';
import { describe, it, expect } from 'vitest';

describe('calendar export', () => {
    const manager = new FeaturesManager();

    it('writes valid UTC DTSTAMP values and exclusive all-day end dates', () => {
        const content = manager.buildCalendarContent({
            name: 'Sample Fair',
            country: 'Germany',
            city: 'Berlin',
            date: '2027-03-04',
            deadline: '2027-02-01',
            description: 'Trade fair',
            organizer: 'Organizer',
            website: 'https://example.org',
            registrationUrl: '',
            benefits: { hotel: true, airfare: false }
        });

        expect(content).toContain('DTSTART;VALUE=DATE:20270304\r\nDTEND;VALUE=DATE:20270305');
        expect(content).toContain('DTSTART;VALUE=DATE:20270201\r\nDTEND;VALUE=DATE:20270202');
        expect(content.match(/DTSTAMP:\d{8}T\d{6}Z/g)).toHaveLength(2);
        expect(content).not.toContain('DTSTAMP;VALUE=DATE');
        expect(content).toContain('URL:https://example.org\r\n');
        expect(content.endsWith('END:VCALENDAR')).toBe(true);
    });

    it('does not generate an event when the date is invalid', () => {
        expect(manager.buildCalendarContent({ date: '2027-02-30' })).toBe('');
    });
});

describe('portfolio photo storage limits', () => {
    it('caps aggregate base64 photo data before localStorage is used', () => {
        const manager = new FeaturesManager();
        manager.portfolios.one = { photos: [{ url: 'x'.repeat(2 * 1024 * 1024 - 1) }] };
        expect(manager.canStorePortfolioPhoto('x')).toBe(true);
        expect(manager.canStorePortfolioPhoto('xx')).toBe(false);
    });
});
