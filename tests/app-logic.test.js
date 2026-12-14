import HostedBuyerApp from '../app.js';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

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

    it('refreshes tracked event details while preserving status and added date', () => {
        const original = mkEvent({ id: 'event_local', name: 'Canton Fair', country: 'China', status: 'applied', addedDate: '2026-01-01' });
        app.events = [mkEvent({ ...original, status: undefined, addedDate: undefined })];
        app.myEvents = [original];

        app.upsertEvent(mkEvent({
            id: 'event_new',
            name: 'Canton Fair',
            country: 'China',
            date: iso(90),
            deadline: iso(45),
            city: 'Guangzhou'
        }));

        expect(app.myEvents).toHaveLength(1);
        expect(app.myEvents[0].id).toBe('event_local');
        expect(app.myEvents[0].date).toBe(iso(90));
        expect(app.myEvents[0].deadline).toBe(iso(45));
        expect(app.myEvents[0].city).toBe('Guangzhou');
        expect(app.myEvents[0].status).toBe('applied');
        expect(app.myEvents[0].addedDate).toBe('2026-01-01');
    });

    it('merges JSON tracking records by canonical event key across profile IDs', () => {
        const local = mkEvent({ id: 'local_event', name: 'Shared Event', country: 'Germany', status: 'interested', addedDate: '2026-01-01' });
        app.events = [mkEvent({ ...local, status: undefined, addedDate: undefined })];
        app.myEvents = [local];

        const skipped = app.mergeImportedMyEvents([mkEvent({
            id: 'backup_profile_event',
            name: 'shared event',
            country: 'germany',
            date: iso(90),
            status: 'completed',
            addedDate: '2026-02-01'
        })]);

        expect(skipped).toBe(0);
        expect(app.myEvents).toHaveLength(1);
        expect(app.myEvents[0].id).toBe('local_event');
        expect(app.myEvents[0].status).toBe('completed');
        expect(app.myEvents[0].addedDate).toBe('2026-01-01');
        expect(app.myEvents[0].date).toBe(app.events[0].date);
    });
});

describe('HostedBuyerApp.init online refresh', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('always schedules an online refresh, ignoring the legacy opt-out setting', () => {
        vi.useFakeTimers();
        const storage = { getItem: vi.fn(key => key === 'autoRefresh' ? 'false' : null) };
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('EventSearchEngine', class {});

        const app = new HostedBuyerApp();
        ['loadFromStorage', 'setupEventListeners', 'renderEvents', 'updateStats', 'updateRegionCounts']
            .forEach(method => { app[method] = vi.fn(); });
        app.refreshOnlineEvents = vi.fn();

        app.init();
        expect(storage.getItem).not.toHaveBeenCalled();
        expect(app.refreshOnlineEvents).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1000);
        expect(app.refreshOnlineEvents).toHaveBeenCalledOnce();
    });
});

describe('HostedBuyerApp.clearDatabase', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('clears saved records, feature state, preferences, and reminder markers too', () => {
        const values = new Map([
            ['hb-notified-deadline-event_1-7', 'true'],
            ['hostedBuyerEvents', '[{}]'],
            ['myEvents', '[{}]'],
            ['lastUpdated', 'yesterday'],
            ['lastOnlineFetchAt', '2026-12-01T12:00:00.000Z'],
            ['lastOnlineFetchStatus', 'Old fetch result'],
            ['savedRecords', '[{}]'],
            ['customEvents', '[{}]'],
            ['savedRecordsLastUpdate', 'yesterday'],
            ['featuresData', '{"budgets":{"event_1":{}}}'],
            ['userPreferences', '{"passportCountry":"Germany"}'],
            ['autoRefresh', 'false'],
            ['searchMultipleSources', 'false'],
            ['searchTimeout', '90'],
            ['unrelated-setting', 'keep']
        ]);
        const storage = {
            get length() { return values.size; },
            key: index => [...values.keys()][index] || null,
            getItem: key => values.has(key) ? values.get(key) : null,
            removeItem: key => values.delete(key)
        };
        const savedManager = {
            savedRecords: [{ id: 'saved_1' }],
            customEvents: [{ id: 'custom_1' }],
            saveToStorage: vi.fn(),
            renderSavedRecords: vi.fn()
        };
        const featuresManager = {
            documentChecklists: { event_1: [] },
            budgets: { event_1: {} },
            roiData: { event_1: {} },
            portfolios: { event_1: {} },
            weatherCache: { entry: {} },
            userPreferences: { passportCountry: 'Germany', industries: ['Trade'], preferredRegions: [] },
            saveToStorage: vi.fn(),
            loadUserPreferences: vi.fn()
        };
        vi.stubGlobal('confirm', vi.fn(() => true));
        vi.stubGlobal('localStorage', storage);
        vi.stubGlobal('window', { savedManager, featuresManager });
        vi.stubGlobal('document', { getElementById: () => null });

        const app = new HostedBuyerApp();
        app.events = [mkEvent()];
        app.myEvents = [mkEvent()];
        ['saveToStorage', 'renderEvents', 'renderMyEvents', 'updateStats', 'updateRegionCounts', 'updateSettingsUI', 'showToast']
            .forEach(method => { app[method] = vi.fn(); });

        app.clearDatabase();

        expect(app.events).toEqual([]);
        expect(app.myEvents).toEqual([]);
        expect(savedManager.savedRecords).toEqual([]);
        expect(savedManager.customEvents).toEqual([]);
        expect(featuresManager.documentChecklists).toEqual({});
        expect(featuresManager.budgets).toEqual({});
        expect(featuresManager.roiData).toEqual({});
        expect(featuresManager.portfolios).toEqual({});
        expect(featuresManager.userPreferences).toEqual({ passportCountry: 'India', industries: [], preferredRegions: [] });
        expect(values.has('hb-notified-deadline-event_1-7')).toBe(false);
        ['hostedBuyerEvents', 'myEvents', 'lastUpdated', 'lastOnlineFetchAt', 'lastOnlineFetchStatus',
            'savedRecords', 'customEvents', 'savedRecordsLastUpdate', 'featuresData', 'userPreferences'].forEach(key => {
            expect(values.has(key)).toBe(false);
        });
        expect(values.has('autoRefresh')).toBe(false);
        expect(values.has('searchMultipleSources')).toBe(false);
        expect(values.has('searchTimeout')).toBe(false);
        expect(values.get('unrelated-setting')).toBe('keep');
    });
});

describe('HostedBuyerApp.generateId', () => {
    it('generates unique ids', () => {
        const app = new HostedBuyerApp();
        const ids = new Set(Array.from({ length: 100 }, () => app.generateId()));
        expect(ids.size).toBe(100);
    });
});
