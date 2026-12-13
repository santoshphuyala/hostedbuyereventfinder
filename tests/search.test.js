import EventSearchEngine from '../event-search.js';
import { describe, it, expect } from 'vitest';

const getSampleEvents = EventSearchEngine.getSampleEvents;
const engine = new EventSearchEngine();

describe('extractDateFromText', () => {
    it('parses "4-7 March 2026" as a concrete date', () => {
        const r = engine.extractDateFromText('The fair runs 4-7 March 2026 in Berlin.', new Date(2026, 0, 1));
        expect(r.date).toBe('2026-03-04');
        expect(r.estimated).toBe(false);
    });

    it('parses "March 4-7, 2026"', () => {
        const r = engine.extractDateFromText('Held March 4-7, 2026 at the expo centre.', new Date(2026, 0, 1));
        expect(r.date).toBe('2026-03-04');
    });

    it('parses "March 2026" as an estimated mid-month date', () => {
        const r = engine.extractDateFromText('The 2026 edition takes place in March 2026.', new Date(2026, 0, 1));
        expect(r.date).toBe('2026-03-15');
        expect(r.estimated).toBe(true);
    });

    it('rolls recurring "held annually in March" forward to the next occurrence', () => {
        // Today is June 2026 -> next March is March 2027
        const r = engine.extractDateFromText('The summit is held annually in March.', new Date(2026, 5, 1));
        expect(r.date).toBe('2027-03-15');
        expect(r.estimated).toBe(true);
    });

    it('returns null when no date information exists', () => {
        expect(engine.extractDateFromText('A trade fair with hosted buyers.', new Date(2026, 0, 1))).toBe(null);
    });

    it('rejects impossible stated dates instead of normalizing into another month', () => {
        expect(engine.extractDateFromText('The event is February 30, 2027.', new Date(2026, 0, 1))).toBe(null);
        expect(engine.extractDateFromText('The event is 31 February 2027.', new Date(2026, 0, 1))).toBe(null);
        expect(engine.extractDateFromText('The event is February 29, 2028.', new Date(2026, 0, 1)).date).toBe('2028-02-29');
        expect(engine.extractDateFromText('The event is February 29, 2027.', new Date(2026, 0, 1))).toBe(null);
    });
});

describe('detectBenefits', () => {
    it('detects complimentary hotel and airfare from real text', () => {
        const b = engine.detectBenefits('Qualified hosted buyers receive complimentary hotel accommodation and return flights.');
        expect(b.hotel).toBe(true);
        expect(b.airfare).toBe(true);
    });

    it('does not claim benefits without evidence', () => {
        const b = engine.detectBenefits('A large trade fair for the travel industry.');
        expect(b.hotel).toBe(false);
        expect(b.airfare).toBe(false);
    });
});

describe('detectIndustry / detectCountry', () => {
    it('classifies industries from text', () => {
        expect(engine.detectIndustry('international tourism trade fair')).toBe('Tourism');
        expect(engine.detectIndustry('engineering export show for machinery')).toBe('Manufacturing');
        expect(engine.detectIndustry('b2b sourcing and export trade fair')).toBe('Trade');
    });

    it('finds country mentions in text', () => {
        expect(engine.detectCountry('held annually in Berlin, Germany')).toBe('Germany');
        expect(engine.detectCountry('the Singapore Tourism Board event')).toBe('Singapore');
        expect(engine.detectCountry('somewhere unspecified')).toBe('');
    });
});

describe('normalizeWikipediaPage', () => {
    it('builds a candidate with the real page URL and drops stub pages', () => {
        const c = engine.normalizeWikipediaPage({
            title: 'ITB Berlin',
            extract: 'ITB Berlin is the worlds largest tourism trade fair, held annually in March in Berlin, Germany, with a hosted buyer programme.',
            fullurl: 'https://en.wikipedia.org/wiki/ITB_Berlin',
            pageprops: { wikibase_item: 'Q322847' }
        });
        expect(c.name).toBe('ITB Berlin');
        expect(c.url).toBe('https://en.wikipedia.org/wiki/ITB_Berlin');
        expect(c.wikibaseId).toBe('Q322847');
        expect(engine.normalizeWikipediaPage({ title: 'X', extract: '' })).toBe(null);
    });
});

describe('finalizeCandidate', () => {
    it('produces an event with an honest date and real links', () => {
        const today = new Date(2026, 0, 1);
        const event = engine.finalizeCandidate({
            name: 'Example Travel Mart',
            text: 'A tourism trade fair held annually in March in Kathmandu, Nepal with a hosted buyer programme and complimentary hotel accommodation.',
            url: 'https://example.org/mart',
            foundVia: 'Wikipedia',
            wikibaseId: null
        }, {}, today);

        expect(event).toBeTruthy();
        expect(event.name).toBe('Example Travel Mart');
        expect(event.country).toBe('Nepal');
        expect(event.date).toBe('2026-03-15');
        expect(event.dateEstimated).toBe(true);
        expect(event.website).toBe('https://example.org/mart');
        expect(event.benefits.hotel).toBe(true);
        expect(event.source).toBe('online');
    });

    it('drops candidates with no determinable date instead of fabricating one', () => {
        const today = new Date(2026, 0, 1);
        const event = engine.finalizeCandidate({
            name: 'Undated Event',
            text: 'A trade fair that happens sometimes in an unspecified place.',
            url: 'https://example.org/x',
            foundVia: 'Wikipedia',
            wikibaseId: null
        }, {}, today);
        expect(event).toBe(null);
    });

    it('prefers structured Wikidata claims for country and date', () => {
        const today = new Date(2026, 0, 1);
        const event = engine.finalizeCandidate({
            name: 'Canton Fair',
            text: 'A trade fair in Guangzhou.',
            url: 'https://example.org/canton',
            foundVia: 'Wikipedia',
            wikibaseId: 'Q123'
        }, {
            Q123: { country: 'China', location: 'Guangzhou', date: '2026-04-15' }
        }, today);
        expect(event.country).toBe('China');
        expect(event.city).toBe('Guangzhou');
        expect(event.date).toBe('2026-04-15');
        expect(event.dateEstimated).toBeUndefined();
    });
});

describe('deduplicateEvents', () => {
    it('collapses the same event even when its date shifted between runs', () => {
        const list = engine.deduplicateEvents([
            { name: 'ITB Berlin', country: 'Germany', date: '2027-03-04' },
            { name: 'itb berlin', country: 'germany', date: '2027-03-05' },
            { name: 'WTM London', country: 'UK', date: '2027-11-02' }
        ]);
        expect(list.length).toBe(2);
    });
});

describe('filterEventsByRegion', () => {
    const events = [
        { name: 'A', country: 'India' },
        { name: 'B', country: 'China' },
        { name: 'C', country: 'Nepal' },
        { name: 'D', country: 'Germany' }
    ];

    it('filters by region, keeping Afghanistan in south-asia (matches app.js)', () => {
        expect(engine.filterEventsByRegion(events, 'india').map(e => e.name)).toEqual(['A']);
        expect(engine.filterEventsByRegion(events, 'south-asia').map(e => e.name)).toEqual(['C']);
        expect(engine.filterEventsByRegion(events, 'rest-world').map(e => e.name)).toEqual(['D']);
        expect(engine.filterEventsByRegion(events, 'all').length).toBe(4);
        expect(engine.filterEventsByRegion([{ name: 'X', country: 'Afghanistan' }], 'south-asia').length).toBe(1);
    });
});

describe('getSampleEvents', () => {
    it('returns clearly-labelled sample data with consistent names and dates', () => {
        const samples = getSampleEvents();
        expect(samples.length).toBeGreaterThan(10);
        samples.forEach(s => {
            expect(s.source).toBe('sample');
            expect(s.description).toMatch(/^\[Sample record/);
            // name year must match the computed date year (no more "2025" in 2027)
            const year = s.date.slice(0, 4);
            expect(s.name.endsWith(year)).toBe(true);
        });
    });
});
