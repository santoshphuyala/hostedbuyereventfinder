import HostedBuyerApp from '../app.js';
import { describe, it, expect, beforeEach } from 'vitest';

// Future-proof dates relative to "today"
const iso = (daysFromNow) => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    return d.toISOString().slice(0, 10);
};

const mkEvent = (over = {}) => ({
    id: 'e_' + Math.random().toString(36).slice(2, 8),
    name: 'Test Event',
    country: 'India',
    city: 'Mumbai',
    date: iso(30),
    deadline: iso(10),
    industry: 'Trade',
    organizer: 'Org',
    benefits: { hotel: true, airfare: true },
    source: 'manual',
    ...over
});

describe('HostedBuyerApp.getFilteredEvents', () => {
    let app;
    beforeEach(() => {
        app = new HostedBuyerApp();
    });

    it('excludes past and date-less events', () => {
        app.events = [
            mkEvent({ name: 'Future', date: iso(30) }),
            mkEvent({ name: 'Past', date: iso(-5) }),
            mkEvent({ name: 'NoDate', date: '' })
        ];
        const names = app.getFilteredEvents().map(e => e.name);
        expect(names).toEqual(['Future']);
    });

    it('filters by region consistently', () => {
        app.events = [
            mkEvent({ name: 'IN', country: 'India' }),
            mkEvent({ name: 'CN', country: 'China' }),
            mkEvent({ name: 'NP', country: 'Nepal' }),
            mkEvent({ name: 'DE', country: 'Germany' }),
            mkEvent({ name: 'AF', country: 'Afghanistan' })
        ];
        app.currentRegion = 'south-asia';
        expect(app.getFilteredEvents().map(e => e.name).sort()).toEqual(['AF', 'NP']);
        app.currentRegion = 'rest-world';
        expect(app.getFilteredEvents().map(e => e.name)).toEqual(['DE']);
    });

    it('filters by benefits and search text', () => {
        app.events = [
            mkEvent({ name: 'Premium Summit', benefits: { hotel: true, airfare: true } }),
            mkEvent({ name: 'Hotel Only', benefits: { hotel: true, airfare: false } }),
            mkEvent({ name: 'Air Only', benefits: { hotel: false, airfare: true } })
        ];
        app.filters.benefit = 'both';
        expect(app.getFilteredEvents().map(e => e.name)).toEqual(['Premium Summit']);
        app.filters.benefit = '';
        app.filters.search = 'hotel';
        expect(app.getFilteredEvents().map(e => e.name)).toEqual(['Hotel Only']);
    });

    it('sorts by date, priority, deadline and name', () => {
        app.events = [
            mkEvent({ name: 'B', date: iso(50), benefits: { hotel: true, airfare: true }, deadline: iso(20) }),
            mkEvent({ name: 'A', date: iso(10), benefits: { hotel: true, airfare: false }, deadline: iso(5) }),
            mkEvent({ name: 'C', date: iso(30), benefits: { hotel: true, airfare: true }, deadline: '' })
        ];
        app.filters.sort = 'date-asc';
        expect(app.getFilteredEvents().map(e => e.name)).toEqual(['A', 'C', 'B']);
        app.filters.sort = 'priority';
        // premium (both benefits) first: B and C before A
        expect(app.getFilteredEvents().map(e => e.name)).toEqual(['B', 'C', 'A']);
        app.filters.sort = 'deadline';
        expect(app.getFilteredEvents().map(e => e.name)).toEqual(['A', 'B', 'C']);
        app.filters.sort = 'name';
        expect(app.getFilteredEvents().map(e => e.name)).toEqual(['A', 'B', 'C']);
    });
});

describe('HostedBuyerApp.upsertEvent (search merge)', () => {
    let app;
    beforeEach(() => {
        app = new HostedBuyerApp();
    });

    it('adds new events and updates existing ones without duplicating', () => {
        expect(app.upsertEvent(mkEvent({ name: 'ITB Berlin', country: 'Germany', date: iso(60) }))).toBe('added');
        // Same event a day later with a shifted date must UPDATE, not duplicate
        expect(app.upsertEvent(mkEvent({ name: 'itb berlin', country: 'germany', date: iso(61), deadline: iso(40) }))).toBe('updated');
        expect(app.events.length).toBe(1);
        expect(app.events[0].deadline).toBe(iso(40));
    });

    it('keeps the original id on update (stable identity for tracked records)', () => {
        app.upsertEvent(mkEvent({ id: 'event_keep', name: 'WTM', country: 'UK' }));
        app.upsertEvent(mkEvent({ id: 'event_other', name: 'WTM', country: 'UK', city: 'London' }));
        expect(app.events[0].id).toBe('event_keep');
        expect(app.events[0].city).toBe('London');
    });

    it('rejects events without a name and sanitizes hostile ids', () => {
        expect(app.upsertEvent({ name: '', date: iso(5) })).toBe('skipped');
        const result = app.upsertEvent(mkEvent({ id: "x');alert(1);//", name: 'Safe' }));
        expect(result).toBe('added');
        expect(app.events[0].id).toMatch(/^[A-Za-z0-9_-]+$/);
    });

    it('drops javascript: urls on ingest', () => {
        app.upsertEvent(mkEvent({ name: 'Evil', website: 'javascript:alert(1)', registrationUrl: 'https://ok.example' }));
        expect(app.events[0].website).toBe('');
        expect(app.events[0].registrationUrl).toBe('https://ok.example');
    });
});

describe('HostedBuyerApp.generateId', () => {
    it('generates unique ids', () => {
        const app = new HostedBuyerApp();
        const ids = new Set(Array.from({ length: 100 }, () => app.generateId()));
        expect(ids.size).toBe(100);
    });
});
