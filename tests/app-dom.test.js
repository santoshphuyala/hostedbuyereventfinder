import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import HostedBuyerApp from '../app.js';
import EventSearchEngine from '../event-search.js';
import SavedRecordsManager from '../saved.js';
import FeaturesManager from '../features.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

const pageHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('browser DOM flows', () => {
    let dom;

    const mountPage = (url = 'https://example.test/') => {
        dom = new JSDOM(pageHtml, {
            url,
            // Enable the page's inline button handlers; external scripts are not loaded.
            runScripts: 'dangerously'
        });
        vi.stubGlobal('document', dom.window.document);
        vi.stubGlobal('window', dom.window);
        vi.stubGlobal('localStorage', dom.window.localStorage);
        vi.stubGlobal('bootstrap', {
            Modal: class {
                show() {}
                hide() {}
            }
        });
        return dom.window.document;
    };

    afterEach(() => {
        if (dom) dom.window.close();
        dom = null;
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('shows the persisted last online fetch record when Discover opens', () => {
        const document = mountPage();
        localStorage.setItem('lastOnlineFetchAt', '2026-12-01T12:00:00.000Z');
        localStorage.setItem('lastOnlineFetchStatus', 'Previous search: 2 events found');

        const app = new HostedBuyerApp();
        app.loadFromStorage();

        expect(document.getElementById('lastOnlineFetchAt').textContent).not.toBe('Never');
        expect(document.getElementById('lastOnlineFetchStatus').textContent)
            .toBe('Previous search: 2 events found');
    });

    it('opens details for a tracked past event from the My Events card', () => {
        const document = mountPage();
        const app = new HostedBuyerApp();
        app.events = [];
        app.myEvents = [{
            id: 'past_event',
            name: 'Past Trade Fair',
            country: 'Germany',
            city: 'Berlin',
            date: '2020-03-04',
            deadline: '2020-02-01',
            industry: 'Trade',
            organizer: 'Organizer',
            benefits: { hotel: true, airfare: false },
            description: 'Historical tracking record',
            documents: '',
            status: 'completed',
            addedDate: '2020-01-01'
        }];
        dom.window.app = app;

        app.renderMyEvents();
        const viewButton = document.querySelector('#myEventsList button.btn-primary');
        expect(viewButton).not.toBeNull();
        viewButton.click();

        expect(app.currentEventId).toBe('past_event');
        expect(document.getElementById('detailEventName').textContent).toBe('Past Trade Fair');
        expect(document.getElementById('eventDetailsContent').textContent).toContain('Historical tracking record');
        expect(document.getElementById('eventDetailsContent').textContent).toContain('completed');
    });

    it('clears all stores and search preferences through the Settings button', () => {
        const document = mountPage();
        const storage = dom.window.localStorage;
        storage.setItem('autoRefresh', 'false'); // legacy key from older app versions
        storage.setItem('lastOnlineFetchAt', '2026-12-01T12:00:00.000Z');
        storage.setItem('lastOnlineFetchStatus', 'Previous search: 2 events found');
        storage.setItem('searchMultipleSources', 'false');
        storage.setItem('searchTimeout', '90');
        storage.setItem('hostedBuyerEvents', '[{}]');
        storage.setItem('myEvents', '[{}]');
        storage.setItem('lastUpdated', 'yesterday');
        storage.setItem('savedRecords', '[{}]');
        storage.setItem('customEvents', '[{}]');
        storage.setItem('savedRecordsLastUpdate', 'yesterday');
        storage.setItem('featuresData', '{"budgets":{"event_1":{"visa":100}}}');
        storage.setItem('userPreferences', '{"passportCountry":"Nepal"}');
        storage.setItem('hb-notified-deadline-event_1-7', 'true');
        storage.setItem('unrelated-setting', 'keep');

        const app = new HostedBuyerApp();
        app.events = [{
            id: 'event_1', name: 'Event', country: 'India', city: 'Delhi',
            date: '2099-05-01', deadline: '', industry: 'Trade', organizer: 'Org',
            benefits: { hotel: false, airfare: false }, source: 'manual'
        }];
        app.myEvents = [{ ...app.events[0], status: 'applied', addedDate: '2026-01-01' }];

        const savedManager = new SavedRecordsManager();
        savedManager.savedRecords = [{ ...app.events[0], id: 'saved_1', savedAt: '2026-01-01' }];
        savedManager.customEvents = [{ ...app.events[0], id: 'custom_1' }];
        const featuresManager = new FeaturesManager();
        featuresManager.documentChecklists = { event_1: [{ name: 'Passport', status: 'uploaded' }] };
        featuresManager.budgets = { event_1: { visa: 100 } };
        featuresManager.roiData = { event_1: { revenueGenerated: 200 } };
        featuresManager.portfolios = { event_1: { photos: [] } };
        featuresManager.userPreferences = {
            passportCountry: 'Nepal', industries: ['Trade'], preferredRegions: ['UAE']
        };
        document.getElementById('ind-trade').checked = true;
        document.getElementById('reg-uae').checked = true;

        dom.window.app = app;
        dom.window.savedManager = savedManager;
        dom.window.featuresManager = featuresManager;
        vi.stubGlobal('confirm', vi.fn(() => true));
        app.showToast = vi.fn();
        app.setupEventListeners();

        document.getElementById('clearDatabase').click();

        expect(app.events).toEqual([]);
        expect(app.myEvents).toEqual([]);
        expect(savedManager.savedRecords).toEqual([]);
        expect(savedManager.customEvents).toEqual([]);
        expect(featuresManager.documentChecklists).toEqual({});
        expect(featuresManager.budgets).toEqual({});
        expect(featuresManager.roiData).toEqual({});
        expect(featuresManager.portfolios).toEqual({});
        expect(featuresManager.userPreferences).toEqual({
            passportCountry: 'India', industries: [], preferredRegions: []
        });
        [
            'hostedBuyerEvents', 'myEvents', 'lastUpdated',
            'lastOnlineFetchAt', 'lastOnlineFetchStatus',
            'savedRecords', 'customEvents', 'savedRecordsLastUpdate',
            'featuresData', 'userPreferences', 'hb-notified-deadline-event_1-7'
        ].forEach(key => expect(storage.getItem(key)).toBeNull());
        expect(storage.getItem('autoRefresh')).toBeNull();
        expect(storage.getItem('searchMultipleSources')).toBeNull();
        expect(storage.getItem('searchTimeout')).toBeNull();
        expect(storage.getItem('unrelated-setting')).toBe('keep');
        expect(document.getElementById('ind-trade').checked).toBe(false);
        expect(document.getElementById('reg-uae').checked).toBe(false);
        expect(document.getElementById('userPassportCountry').value).toBe('India');
        expect(document.getElementById('autoRefresh')).toBeNull();
        expect(document.getElementById('searchMultipleSources').checked).toBe(true);
        expect(document.getElementById('lastOnlineFetchAt').textContent).toBe('Never');
        expect(document.getElementById('lastOnlineFetchStatus').textContent)
            .toBe('No online search has been attempted yet');
        expect(document.getElementById('lastUpdated').textContent).toBe('Never');
    });

    it('passes the source and timeout preferences from Settings into online search', async () => {
        const document = mountPage();
        const app = new HostedBuyerApp();
        const searchEngine = {
            searchEvents: vi.fn().mockResolvedValue([]),
            enrichEventData: vi.fn()
        };
        app.searchEngine = searchEngine;
        app.checkConnectionStatus = vi.fn().mockResolvedValue(true);
        app.showToast = vi.fn();
        app.setupEventListeners();

        const multipleSources = document.getElementById('searchMultipleSources');
        multipleSources.checked = false;
        multipleSources.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
        document.getElementById('searchTimeout').value = '45';
        document.getElementById('searchTimeout').dispatchEvent(new dom.window.Event('change', { bubbles: true }));

        await app.refreshOnlineEvents();

        expect(localStorage.getItem('searchMultipleSources')).toBe('false');
        expect(searchEngine.searchEvents).toHaveBeenCalledWith({
            region: 'all', timeout: 45000, multipleSources: false
        });
    });

    it('surfaces online-source failures and restores the Search Online controls', async () => {
        const document = mountPage();
        const app = new HostedBuyerApp();
        const message = 'Wikipedia search failed (network/CORS request blocked). Check your connection or try again later.';
        app.searchEngine = { searchEvents: vi.fn().mockRejectedValue(new Error(message)) };
        vi.spyOn(console, 'error').mockImplementation(() => {});
        app.checkConnectionStatus = vi.fn().mockResolvedValue(false);
        app.showToast = vi.fn();

        await app.refreshOnlineEvents();

        expect(document.getElementById('onlineEventCount').textContent).toBe(message);
        expect(document.getElementById('lastOnlineFetchAt').textContent).not.toBe('Never');
        expect(document.getElementById('lastOnlineFetchStatus').textContent).toBe(`Failed: ${message}`);
        expect(localStorage.getItem('lastOnlineFetchAt')).toBeTruthy();
        expect(localStorage.getItem('lastOnlineFetchStatus')).toBe(`Failed: ${message}`);
        expect(app.searchEngine.searchEvents).toHaveBeenCalledOnce();
        expect(app.showToast).toHaveBeenCalledWith(message, 'warning');
        expect(app.checkConnectionStatus).not.toHaveBeenCalled();
        expect(document.getElementById('refreshOnlineBtn').disabled).toBe(false);
        expect(document.getElementById('refreshText').textContent).toBe('Search Online');
        expect(document.getElementById('loadingIndicator').classList.contains('d-none')).toBe(true);
    });

    it('starts absolute online-source requests from the Search Online button on a project path', async () => {
        const document = mountPage('https://example.test/hostedbuyereventfinder/#');
        const fetchMock = vi.fn(async url => ({
            ok: true,
            json: async () => String(url).startsWith('https://api.duckduckgo.com/')
                ? { Heading: '', RelatedTopics: [], meta: { id: 'just_another_test', production_state: 'offline' } }
                : { query: { pages: [] } }
        }));
        vi.stubGlobal('fetch', fetchMock);
        vi.spyOn(console, 'error').mockImplementation(() => {});

        const app = new HostedBuyerApp();
        app.searchEngine = new EventSearchEngine();
        app.checkConnectionStatus = vi.fn().mockResolvedValue(false);
        app.showToast = vi.fn();
        app.setupEventListeners();

        document.getElementById('refreshOnlineBtn').click();

        await vi.waitFor(() => {
            expect(document.getElementById('onlineEventCount').textContent)
                .toContain('DuckDuckGo search failed');
        });

        const requestedUrls = fetchMock.mock.calls.map(([url]) => String(url));
        expect(requestedUrls).toHaveLength(7);
        expect(requestedUrls.filter(url => url.startsWith('https://en.wikipedia.org/w/api.php'))).toHaveLength(4);
        expect(requestedUrls.filter(url => url.startsWith('https://api.duckduckgo.com/'))).toHaveLength(3);
        expect(requestedUrls).not.toContain('manifest.json');
        expect(app.checkConnectionStatus).not.toHaveBeenCalled();
    });

    it('imports a JSON backup and links tracking status to the local canonical event', async () => {
        const document = mountPage();
        vi.stubGlobal('FileReader', dom.window.FileReader);
        const app = new HostedBuyerApp();
        const futureDate = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
        app.events = [{
            id: 'event_local', name: 'Shared Fair', country: 'Germany', city: 'Berlin',
            date: futureDate, deadline: '', industry: 'Trade', organizer: 'Organizer',
            benefits: { hotel: true, airfare: false }, source: 'manual'
        }];
        app.myEvents = [{
            ...app.events[0], status: 'interested', addedDate: '2026-01-01', notes: 'local note'
        }];
        dom.window.app = app;

        let finishImport;
        const importFinished = new Promise(resolve => { finishImport = resolve; });
        app.showToast = vi.fn(finishImport);
        app.setupEventListeners();

        const backup = {
            events: [{
                id: 'backup_profile_event', name: 'shared fair', country: 'germany',
                city: 'Berlin', date: futureDate, deadline: '', industry: 'Trade',
                organizer: 'Organizer', benefits: { hotel: true, airfare: true }
            }],
            myEvents: [{
                id: 'backup_profile_event', name: 'shared fair', country: 'germany',
                date: futureDate, status: 'completed', addedDate: '2026-02-01', notes: 'backup note'
            }]
        };
        const file = new dom.window.File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' });
        const input = document.getElementById('importJSON');
        Object.defineProperty(input, 'files', { configurable: true, value: [file] });
        input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
        await importFinished;

        expect(app.events).toHaveLength(1);
        expect(app.events[0].id).toBe('event_local');
        expect(app.events[0].benefits.airfare).toBe(true);
        expect(app.myEvents).toHaveLength(1);
        expect(app.myEvents[0].id).toBe('event_local');
        expect(app.myEvents[0].status).toBe('completed');
        expect(app.myEvents[0].addedDate).toBe('2026-01-01');
        expect(app.myEvents[0].notes).toBe('backup note');
    });

    it('records a selected document filename without saving its contents', () => {
        const document = mountPage();
        const event = {
            id: 'event_docs', name: 'Document Fair', country: 'Germany', city: 'Berlin',
            date: '2099-05-01', benefits: { hotel: false, airfare: false }, documents: ''
        };
        const app = { events: [event], showToast: vi.fn() };
        const manager = new FeaturesManager();
        dom.window.app = app;
        dom.window.featuresManager = manager;

        const createElement = document.createElement.bind(document);
        vi.spyOn(document, 'createElement').mockImplementation(tagName => {
            const element = createElement(tagName);
            if (tagName.toLowerCase() === 'input') {
                element.click = () => {
                    Object.defineProperty(element, 'files', {
                        configurable: true,
                        value: [new dom.window.File(['private document bytes'], 'passport.pdf')]
                    });
                    element.dispatchEvent(new dom.window.Event('change'));
                };
            }
            return element;
        });

        manager.openDocumentChecklist(event.id);
        expect(document.getElementById('documentChecklistContent').textContent)
            .toContain('Files are not uploaded or stored by this app');
        manager.uploadDocument(event.id, 0);

        expect(manager.documentChecklists[event.id][0].status).toBe('uploaded');
        expect(manager.documentChecklists[event.id][0].uploadedFile).toBe('passport.pdf');
        expect(document.getElementById('documentChecklistContent').textContent).toContain('Filename recorded');
        const saved = localStorage.getItem('featuresData');
        expect(saved).toContain('passport.pdf');
        expect(saved).not.toContain('private document bytes');
        expect(app.showToast).toHaveBeenCalledWith(
            'Filename recorded: passport.pdf. The file contents were not saved.', 'info'
        );
    });

    it('discloses weather requests and protects every CDN stylesheet/script with SRI', () => {
        const document = mountPage();
        const app = new HostedBuyerApp();
        app.events = [{
            id: 'weather_event', name: 'Weather Trade Fair', country: 'Germany',
            city: 'Berlin', date: '2099-05-01', deadline: '', industry: 'Trade',
            organizer: 'Organizer', benefits: { hotel: false, airfare: false }, source: 'manual'
        }];
        app.renderEvents();
        expect(document.getElementById('eventsGrid').textContent).toContain('Sends event city to Open-Meteo');

        const disclosure = document.getElementById('weatherPrivacyNotice').textContent;
        expect(disclosure).toContain('Open-Meteo');
        expect(disclosure).toContain('event city');
        expect(disclosure).toContain('Saved records');

        const cdnAssets = [...document.querySelectorAll(
            'link[rel="stylesheet"][href^="https://"], script[src^="https://"]'
        )];
        expect(cdnAssets.length).toBeGreaterThan(0);
        cdnAssets.forEach(asset => {
            expect(asset.getAttribute('integrity')).toMatch(/^sha384-[A-Za-z0-9+/]+=*$/);
            expect(asset.getAttribute('crossorigin')).toBe('anonymous');
        });
    });
});
