/**
 * Event Search Engine - REAL online search for hosted buyer events.
 *
 * Sources (all keyless and CORS-enabled, so they work from a static PWA):
 *   1. Wikipedia / MediaWiki API  - discovers real trade fairs and hosted buyer
 *      programs, with page extracts and links to the real event pages.
 *   2. Wikidata                  - enriches results with structured country,
 *      location and event-date claims.
 *   3. DuckDuckGo Instant Answer - supplementary discovery (best effort).
 *
 * The engine never fabricates events. When a date cannot be determined from
 * real data it estimates the next occurrence of the event's stated month and
 * flags it with `dateEstimated: true`. Clearly-labelled SAMPLE data for
 * offline demos lives separately in getSampleEvents().
 */

const EVENT_SEARCH_UTILS = (typeof module !== 'undefined' && module.exports)
    ? require('./utils.js')
    : (typeof window !== 'undefined' ? window : {});

const WIKIPEDIA_API = 'https://en.wikipedia.org/w/api.php';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const DDG_API = 'https://api.duckduckgo.com/';

const MONTHS = {
    january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
    july: 6, august: 7, september: 8, october: 9, november: 10, december: 11
};
const MONTH_PATTERN = '(January|February|March|April|May|June|July|August|September|October|November|December)';
const KNOWN_COUNTRIES = [
    'India', 'China', 'Nepal', 'Bangladesh', 'Sri Lanka', 'Pakistan', 'Bhutan',
    'Maldives', 'Afghanistan', 'USA', 'United States', 'United Kingdom', 'UK',
    'Germany', 'France', 'Spain', 'Italy', 'UAE', 'United Arab Emirates',
    'Singapore', 'Thailand', 'Japan', 'Malaysia', 'South Korea', 'Australia',
    'Canada', 'Netherlands', 'Poland', 'Turkey', 'Saudi Arabia', 'Qatar',
    'Oman', 'South Africa', 'Brazil', 'Mexico', 'Indonesia', 'Vietnam',
    'Philippines', 'Hong Kong', 'Taiwan', 'Russia', 'Switzerland', 'Austria',
    'Belgium', 'Sweden', 'Norway', 'Denmark', 'Finland', 'Portugal', 'Greece',
    'Egypt', 'Kenya', 'Israel', 'Jordan', 'Bahrain', 'Kuwait', 'New Zealand',
    'Ireland', 'Czech Republic', 'Hungary', 'Romania', 'Ukraine', 'Chile',
    'Argentina', 'Colombia', 'Peru', 'Morocco', 'Tunisia', 'Myanmar', 'Cambodia',
    'Laos', 'Mongolia', 'Kazakhstan', 'Uzbekistan', 'Azerbaijan', 'Georgia',
    'Cyprus', 'Malta', 'Croatia', 'Serbia', 'Bulgaria', 'Slovakia', 'Slovenia',
    'Lithuania', 'Latvia', 'Estonia', 'Belarus', 'Luxembourg', 'Iceland',
    'United States of America', 'Republic of Korea', 'People\'s Republic of China'
];

const REGION_QUERIES = {
    'india': [
        'hosted buyer programme India trade fair',
        'India international trade fair hosted buyer',
        'FIEO hosted buyer event',
        'ITPO trade fair international buyers',
        'CII FICCI hosted buyer summit India'
    ],
    'china': [
        'Canton Fair hosted buyer programme',
        'China trade fair hosted buyer',
        'ITB China hosted buyer',
        'China import export fair international buyers',
        'China hi-tech fair buyer programme'
    ],
    'south-asia': [
        'Nepal travel mart hosted buyer',
        'Sri Lanka tourism hosted buyer event',
        'Bangladesh trade fair international buyers',
        'South Asia hosted buyer travel mart',
        'Pakistan India Bhutan Maldives trade fair buyer programme'
    ],
    'rest-world': [
        'hosted buyer programme travel trade show',
        'IMEX hosted buyer programme',
        'WTM London hosted buyer',
        'ITB Berlin hosted buyer programme',
        'Arabian Travel Market hosted buyers',
        'FITUR hosted buyer programme',
        'global hosted buyer exhibition travel'
    ],
    'all': [
        'hosted buyer programme travel trade show',
        'hosted buyer trade fair international buyers',
        'travel trade exhibition hosted buyer benefits',
        'world hosted buyer event hotel airfare'
    ]
};

class EventSearchEngine {
    constructor() {
        this.searchSources = {
            online: ['Wikipedia', 'Wikidata', 'DuckDuckGo Instant Answer'],
            sample: ['Built-in sample dataset (clearly labelled, for offline demos)']
        };
    }

    /** Connectivity check against a same-origin asset (works on any host/path). */
    async checkConnection() {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
        try {
            const response = await fetch('manifest.json', { cache: 'no-store', method: 'GET' });
            return !!response.ok;
        } catch (error) {
            return false;
        }
    }

    /**
     * Search online for hosted buyer events.
     * @returns {Promise<Array>} normalized event objects with real links.
     * @throws when sources fail and no verifiable upcoming result can be returned.
     */
    async searchEvents(options = {}) {
        const {
            region = 'all',
            timeout = 30000,
            multipleSources = true
        } = options;

        // Do not make a same-origin manifest probe a prerequisite for cross-origin
        // API requests. That asset can fail independently of the search APIs;
        // actual source requests below are the authoritative connectivity check.
        const queries = this.buildQueries(region);
        const sourceRequests = [this.searchWikipedia(queries, timeout)];
        if (multipleSources) sourceRequests.push(this.searchDuckDuckGo(queries, timeout));
        const results = await Promise.allSettled(sourceRequests);

        const failures = results.filter(r => r.status === 'rejected');
        let candidates = [];
        results.forEach(r => {
            if (r.status === 'fulfilled') candidates = candidates.concat(r.value);
        });

        const failureMessages = failures.map(result =>
            result.reason && result.reason.message
                ? result.reason.message
                : 'An online search source could not be reached.'
        );

        if (candidates.length === 0) {
            if (failureMessages.length > 0) {
                const otherSourceNote = failures.length < results.length
                    ? ' The other online source returned no matching event candidates.'
                    : '';
                throw new Error(failureMessages.join(' ') + otherSourceNote);
            }
            return [];
        }

        // Enrich with structured Wikidata claims (country / location / dates).
        const claims = await this.fetchWikidataClaims(
            candidates.map(c => c.wikibaseId).filter(Boolean),
            timeout
        ).catch(() => ({}));

        const today = EVENT_SEARCH_UTILS.startOfLocalDay(new Date());
        const events = [];
        candidates.forEach(candidate => {
            const event = this.finalizeCandidate(candidate, claims, today);
            // Only surface upcoming events (stated past dates stay in the data,
            // never rolled forward).
            if (event && EVENT_SEARCH_UTILS.parseDateLocal(event.date) >= today) {
                events.push(event);
            }
        });

        const filteredEvents = this.filterEventsByRegion(this.deduplicateEvents(events), region).slice(0, 60);
        if (filteredEvents.length === 0 && failureMessages.length > 0) {
            throw new Error(failureMessages.join(' ') +
                ' The available source returned no upcoming events with verifiable dates.');
        }
        return filteredEvents;
    }

    buildQueries(region) {
        if (region !== 'all' && REGION_QUERIES[region]) {
            return REGION_QUERIES[region].concat(REGION_QUERIES.all.slice(0, 2));
        }
        return REGION_QUERIES.all;
    }

    /** Fetch helper with a hard timeout so the settings value actually matters. */
    async fetchJson(url, timeoutMs) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
        try {
            const response = await fetch(url, controller ? { signal: controller.signal, cache: 'no-store' } : { cache: 'no-store' });
            if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + url);
            return await response.json();
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /** Turn low-level fetch failures into concise, actionable source errors. */
    formatRequestFailure(error) {
        if (error && error.name === 'AbortError') return 'request timed out';
        const message = String(error && error.message || '');
        const status = message.match(/\bHTTP\s+(\d{3})\b/i);
        if (status) return `HTTP ${status[1]}`;
        if (error && error.name === 'SyntaxError') return 'the API returned invalid JSON';
        if ((error && error.name === 'TypeError') || /failed to fetch|network|cors/i.test(message)) {
            return 'network/CORS request blocked';
        }
        return message ? message.slice(0, 120) : 'unknown request error';
    }

    /** Create a helpful source error from failed or unsuccessful requests. */
    createSourceFailure(source, settled) {
        const requestErrors = settled
            .filter(result => result.status === 'rejected')
            .map(result => this.formatRequestFailure(result.reason));
        const apiErrors = settled
            .filter(result => result.status === 'fulfilled' && result.value && result.value.error)
            .map(result => `API ${String(result.value.error.code || 'error').slice(0, 80)}`);
        const details = [...new Set(requestErrors.concat(apiErrors))];
        const reason = details.length ? details.join('; ') : 'no response';
        return new Error(`${source} search failed (${reason}). Check your connection or try again later.`);
    }

    /** Source 1: Wikipedia full-text search with intros and page metadata. */
    async searchWikipedia(queries, timeout) {
        const limit = Math.max(5, Math.floor(15 / queries.length) + 5);
        const settled = await Promise.allSettled(queries.map(q => {
            const url = WIKIPEDIA_API +
                '?action=query&format=json&formatversion=2&origin=*&redirects=1' +
                '&generator=search&gsrsearch=' + encodeURIComponent(q) +
                '&gsrlimit=' + limit +
                '&prop=extracts|pageprops|info&exintro=1&explaintext=1&exsentences=6&inprop=url';
            return this.fetchJson(url, timeout);
        }));

        const usableResponses = settled.filter(result =>
            result.status === 'fulfilled' && !(result.value && result.value.error)
        );
        if (settled.length > 0 && usableResponses.length === 0) {
            throw this.createSourceFailure('Wikipedia', settled);
        }

        const candidates = [];
        const seenTitles = new Set();
        usableResponses.forEach(result => {
            const pages = (result.value && result.value.query && result.value.query.pages) || [];
            pages.forEach(page => {
                if (!page || !page.title || seenTitles.has(page.title)) return;
                seenTitles.add(page.title);
                const candidate = this.normalizeWikipediaPage(page);
                if (candidate) candidates.push(candidate);
            });
        });
        if (candidates.length === 0 && settled.some(result => result.status === 'rejected')) {
            throw this.createSourceFailure('Wikipedia', settled);
        }
        return candidates;
    }

    /** Source 3: DuckDuckGo Instant Answer (best effort, keyless). */
    async searchDuckDuckGo(queries, timeout) {
        const settled = await Promise.allSettled(queries.slice(0, 3).map(q =>
            this.fetchJson(
                DDG_API + '?format=json&no_html=1&skip_disambig=1&q=' + encodeURIComponent(q + ' hosted buyer event'),
                timeout
            )
        ));

        if (settled.length > 0 && settled.every(result => result.status === 'rejected')) {
            throw this.createSourceFailure('DuckDuckGo', settled);
        }
        const replies = settled.filter(result => result.status === 'fulfilled');
        if (replies.length > 0 && replies.every(result => {
            const meta = result.value && result.value.meta;
            return meta && meta.id === 'just_another_test' && meta.production_state === 'offline';
        })) {
            throw new Error('DuckDuckGo search failed (the Instant Answer API returned its offline test response).');
        }

        const candidates = [];
        settled.forEach(result => {
            if (result.status !== 'fulfilled') return;
            const data = result.value;
            const push = (title, text, url) => {
                const candidate = this.buildCandidate(title, text, url, 'DuckDuckGo');
                if (candidate) candidates.push(candidate);
            };
            if (data.Heading && (data.AbstractText || data.AbstractURL)) {
                push(data.Heading, data.AbstractText || '', data.AbstractURL || '');
            }
            (data.RelatedTopics || []).slice(0, 5).forEach(topic => {
                if (topic && topic.Text && topic.FirstURL) {
                    push(topic.Text.split(' - ')[0], topic.Text, topic.FirstURL);
                }
            });
        });
        if (candidates.length === 0 && settled.some(result => result.status === 'rejected')) {
            throw this.createSourceFailure('DuckDuckGo', settled);
        }
        return candidates;
    }

    /** Source 2: batched Wikidata claims for country, location and dates. */
    async fetchWikidataClaims(qids, timeout) {
        const unique = [...new Set(qids.filter(Boolean))];
        if (unique.length === 0) return {};

        const entities = {};
        for (let i = 0; i < unique.length; i += 40) {
            const batch = unique.slice(i, i + 40);
            const url = WIKIDATA_API +
                '?action=wbgetentities&format=json&origin=*&props=claims&ids=' +
                batch.join('|');
            const data = await this.fetchJson(url, timeout);
            Object.assign(entities, data.entities || {});
        }

        // Collect referenced country/location entity ids, then fetch their labels.
        const refIds = new Set();
        const claimValue = (entity, prop) => {
            const claims = (entity && entity.claims && entity.claims[prop]) || [];
            for (const claim of claims) {
                const value = claim && claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value;
                if (value && value.id) return value.id;
            }
            return null;
        };

        const summary = {};
        Object.keys(entities).forEach(qid => {
            const entity = entities[qid];
            const countryId = claimValue(entity, 'P17');
            const locationId = claimValue(entity, 'P276') || claimValue(entity, 'P131');
            const date = this.latestClaimDate(entity);
            if (countryId) refIds.add(countryId);
            if (locationId) refIds.add(locationId);
            summary[qid] = { countryId, locationId, date };
        });

        const labels = {};
        const refList = [...refIds];
        for (let i = 0; i < refList.length; i += 40) {
            const batch = refList.slice(i, i + 40);
            const url = WIKIDATA_API +
                '?action=wbgetentities&format=json&origin=*&props=labels&languages=en&ids=' +
                batch.join('|');
            const data = await this.fetchJson(url, timeout);
            Object.keys(data.entities || {}).forEach(qid => {
                const label = data.entities[qid].labels && data.entities[qid].labels.en;
                if (label && label.value) labels[qid] = label.value;
            });
        }

        Object.keys(summary).forEach(qid => {
            const entry = summary[qid];
            entry.country = entry.countryId ? (labels[entry.countryId] || '') : '';
            entry.location = entry.locationId ? (labels[entry.locationId] || '') : '';
        });
        return summary;
    }

    /** Latest P585/P580/P582 time claim on a Wikidata entity. */
    latestClaimDate(entity) {
        let best = null;
        ['P585', 'P580', 'P582'].forEach(prop => {
            const claims = (entity && entity.claims && entity.claims[prop]) || [];
            claims.forEach(claim => {
                const value = claim && claim.mainsnak && claim.mainsnak.datavalue && claim.mainsnak.datavalue.value;
                if (value && typeof value.time === 'string') {
                    const match = value.time.match(/^[+-]?(\d{4,})-(\d{2})-(\d{2})/);
                    if (match) {
                        const iso = match[1].padStart(4, '0') + '-' + match[2] + '-' + match[3];
                        if (!best || iso > best) best = iso;
                    }
                }
            });
        });
        return best;
    }

    /** Convert a Wikipedia page payload into a search candidate (pure). */
    normalizeWikipediaPage(page) {
        const extract = String(page.extract || '').trim();
        const title = String(page.title || '').trim();
        if (!title || !extract) return null;
        return this.buildCandidate(title, extract, page.fullurl || '', 'Wikipedia',
            (page.pageprops && page.pageprops.wikibase_item) || null);
    }

    /** Build a raw candidate shared by all sources (pure). */
    buildCandidate(name, text, url, foundVia, wikibaseId) {
        const cleanName = String(name || '').trim().replace(/\s+/g, ' ');
        const cleanText = String(text || '').trim().replace(/\s+/g, ' ');
        if (!cleanName || cleanText.length < 20) return null;
        return {
            name: cleanName.slice(0, 200),
            text: cleanText.slice(0, 1200),
            url: EVENT_SEARCH_UTILS.safeUrl(url),
            foundVia,
            wikibaseId: wikibaseId || null
        };
    }

    /** Combine a candidate with Wikidata claims into a finished event, or null. */
    finalizeCandidate(candidate, claims, today) {
        const text = candidate.text;
        const claim = (candidate.wikibaseId && claims[candidate.wikibaseId]) || {};

        let country = EVENT_SEARCH_UTILS.normalizeCountryName(claim.country || '') || this.detectCountry(text);
        country = EVENT_SEARCH_UTILS.normalizeCountryName(country);
        const city = EVENT_SEARCH_UTILS.normalizeCountryName(claim.location || '');

        // Date: prefer structured Wikidata claims; fall back to text extraction.
        let date = EVENT_SEARCH_UTILS.coerceDateString(claim.date || '');
        let dateEstimated = false;
        if (!date || EVENT_SEARCH_UTILS.parseDateLocal(date) < today) {
            const extracted = this.extractDateFromText(text, today);
            if (extracted) {
                date = extracted.date;
                dateEstimated = extracted.estimated;
            } else {
                date = '';
            }
        }
        if (!date) return null; // no honest date -> do not show the event

        const benefits = this.detectBenefits(text);
        return {
            name: candidate.name,
            country,
            city,
            date,
            ...(dateEstimated ? { dateEstimated: true } : {}),
            deadline: '',
            industry: this.detectIndustry(text),
            organizer: this.detectOrganizer(text),
            organizerUrl: '',
            website: candidate.url,
            registrationUrl: '',
            email: '',
            phone: '',
            documents: '',
            description: text.slice(0, 400),
            benefits,
            source: 'online',
            foundVia: candidate.foundVia
        };
    }

    /**
     * Extract an event date from free text (pure).
     * Supports "4-7 March 2026", "March 4-7, 2026", "March 2026", and
     * recurring phrases like "held annually in March". Returns
     * { date: 'YYYY-MM-DD', estimated: bool } or null.
     *
     * Stated years are used exactly as written (never rolled forward); only
     * recurring phrases without a year are rolled to their next occurrence.
     */
    extractDateFromText(text, today) {
        const source = String(text || '');
        const now = today ? new Date(today) : EVENT_SEARCH_UTILS.startOfLocalDay(new Date());
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth();

        // "4-7 March 2026" / "4 to 7 March 2026" / "4 March 2026"
        let m = source.match(new RegExp('(\\d{1,2})(?:\\s*(?:-|–|to)\\s*\\d{1,2})?\\s+' + MONTH_PATTERN + '\\s+(20\\d{2})', 'i'));
        if (m) {
            const date = this.composeDate(MONTHS[m[2].toLowerCase()], Number(m[1]), Number(m[3]));
            return date ? { date, estimated: false } : null;
        }
        // "March 4-7, 2026" / "March 4, 2026"
        m = source.match(new RegExp(MONTH_PATTERN + '\\s+(\\d{1,2})(?:\\s*(?:-|–|to)\\s*\\d{1,2})?,?\\s+(20\\d{2})', 'i'));
        if (m) {
            const date = this.composeDate(MONTHS[m[1].toLowerCase()], Number(m[2]), Number(m[3]));
            return date ? { date, estimated: false } : null;
        }
        // "March 2026" (year stated, day estimated)
        m = source.match(new RegExp(MONTH_PATTERN + '\\s+(20\\d{2})', 'i'));
        if (m) {
            const date = this.composeDate(MONTHS[m[1].toLowerCase()], 15, Number(m[2]));
            return date ? { date, estimated: true } : null;
        }
        // "held annually in March" / "every March" / "in March" with no year:
        // roll forward to the next occurrence of that month.
        m = source.match(new RegExp('(?:annually|annual|every|each|in|during|takes place in|held in)\\s+' + MONTH_PATTERN, 'i'));
        if (m) {
            const month = MONTHS[m[1].toLowerCase()];
            const year = (month >= currentMonth) ? currentYear : currentYear + 1;
            const date = this.composeDate(month, 15, year);
            return date ? { date, estimated: true } : null;
        }
        return null;
    }

    composeDate(month, day, year) {
        if (!Number.isInteger(month) || month < 0 || month > 11 ||
            !Number.isInteger(day) || day < 1 || day > 31 ||
            !Number.isInteger(year) || year < 1) return '';
        const date = new Date(year, month, day);
        if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return '';
        return EVENT_SEARCH_UTILS.toISODate(date);
    }

    /** Detect only explicit, affirmative support; bare mentions are not benefits. */
    detectBenefits(text) {
        const clauses = String(text || '')
            .split(/[.!?;\r\n]|\b(?:but|however|whereas|although)\b/i)
            .map(clause => clause.trim())
            .filter(Boolean);
        const supportWords = '(?:complimentary|free|covered|sponsored|provided|supplied|included|includes?|funded|paid|reimbursed)';
        const hotelPattern = '(?:hotels?(?:\\s+(?:accommodations?|rooms?|lodgings?|stays?))?|accommodations?|lodgings?|stays?)';
        const airfarePattern = '(?:air\\s?fares?|air travel|flights?|air tickets?)';
        const allBenefitItems = `(?:${hotelPattern}|${airfarePattern})`;
        const prefixModifiers = '(?:return|round|trip|international|overnight|one|two|three|\\d+|nights?|to|for|the|hosted|qualified|eligible|buyers?)';
        const listItemPattern = `(?:[\\s-]+${prefixModifiers}){0,3}[\\s-]+\\b${allBenefitItems}\\b`;
        const supportedListPrefix = new RegExp(
            `\\b${supportWords}\\b${listItemPattern}(?:\\s*(?:,|and|or|&)${listItemPattern}){0,2}`,
            'i'
        );

        const isProvided = (itemPattern) => {
            // Post-positive cues must attach to the benefit itself. Avoid broad
            // proximity such as "the hotel offers free breakfast".
            const positiveSuffix = new RegExp(
                `\\b${itemPattern}\\b(?:[\\s-]+(?:is|are|was|were|will\\s+be|has\\s+been|have\\s+been|fully|partly)){0,2}[\\s-]+\\b${supportWords}\\b`,
                'i'
            );
            const sharedSuffix = new RegExp(
                `\\b${itemPattern}\\b(?:\\s*(?:,|and|or|&)${listItemPattern}){0,2}(?:\\s+(?:is|are|was|were|will\\s+be|has\\s+been|have\\s+been))?\\s+\\b${supportWords}\\b`,
                'i'
            );
            const hostedBuyerReceives = new RegExp(
                `\\b(?:hosted|qualified|eligible)\\s+buyers?\\b[\\s\\S]{0,80}\\b(?:receive|receives)\\b[\\s\\S]{0,35}\\b${itemPattern}\\b`,
                'i'
            );
            const negative = new RegExp(
                `\\b(?:no|neither|nor|without|not(?!\\s+only)|never|excluding|excluded|unavailable|does\\s+not|doesn't|is\\s+not|isn't|are\\s+not|aren't|will\\s+not|won't)\\b(?:[\\s-]+\\w+){0,6}[\\s-]+\\b${itemPattern}\\b` +
                `|\\b${itemPattern}\\b(?:[\\s-]+\\w+){0,5}\\s+\\b(?:not|never|isn't|aren't|wasn't|weren't|excluded|unavailable)\\b(?:[\\s-]+\\w+){0,2}\\s+\\b${supportWords}\\b` +
                `|\\b(?:discount(?:ed)?|subsidized|at\\s+(?:a\\s+)?(?:special|reduced|discounted)\\s+rate)\\b[\\s\\S]{0,50}\\b${itemPattern}\\b` +
                `|\\b${itemPattern}\\b[\\s\\S]{0,50}\\b(?:discount(?:ed)?|subsidized|at\\s+(?:a\\s+)?(?:special|reduced|discounted)\\s+rate|own\\s+expense|self[- ]funded|paid\\s+by\\s+(?:the\\s+)?(?:buyer|attendee|traveler))\\b`,
                'i'
            );
            return clauses.some(clause => {
                const prefixMatch = supportedListPrefix.exec(clause);
                const positivePrefix = prefixMatch && new RegExp(`\\b${itemPattern}\\b`, 'i').test(prefixMatch[0]);
                const positive = !!positivePrefix || positiveSuffix.test(clause) ||
                    sharedSuffix.test(clause) || hostedBuyerReceives.test(clause);
                return positive && !negative.test(clause);
            });
        };

        return {
            hotel: isProvided(hotelPattern),
            airfare: isProvided(airfarePattern)
        };
    }

    detectIndustry(text) {
        const source = String(text || '').toLowerCase();
        const map = [
            ['Tourism', ['tourism', 'travel', 'hospitality', 'destination']],
            ['MICE', ['mice', 'meetings industry', 'incentive travel', 'convention']],
            ['Technology', ['technology', 'hi-tech', 'high tech', 'it fair', 'digital', 'startup']],
            ['Healthcare', ['pharma', 'healthcare', 'medical', 'health']],
            ['Manufacturing', ['engineering', 'manufacturing', 'machinery', 'industrial']],
            ['Trade', ['trade fair', 'trade show', 'export', 'import', 'sourcing', 'b2b', 'commerce']]
        ];
        for (const [industry, keywords] of map) {
            if (keywords.some(k => source.includes(k))) return industry;
        }
        return '';
    }

    detectOrganizer(text) {
        const m = String(text || '').match(/\b(?:organis|organiz)(?:ed|es|ing)?\s+by\s+([A-Z][^.,;)]{2,80})/);
        return m ? m[1].trim().replace(/\s+&\s+.*$/, '') : '';
    }

    detectCountry(text) {
        const source = String(text || '');
        for (const country of KNOWN_COUNTRIES) {
            const re = new RegExp('\\b' + country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
            if (re.test(source)) return country;
        }
        return '';
    }

    /** Region filter - country lists kept in sync with app.js. */
    filterEventsByRegion(events, region) {
        const regionMapping = {
            'india': ['India'],
            'china': ['China'],
            'south-asia': ['Nepal', 'Bangladesh', 'Sri Lanka', 'Pakistan', 'Bhutan', 'Maldives', 'Afghanistan'],
            'rest-world': []
        };

        if (region === 'all') return events;
        if (region === 'rest-world') {
            const others = new Set(regionMapping.india
                .concat(regionMapping.china)
                .concat(regionMapping['south-asia']));
            return events.filter(event => !others.has(event.country));
        }
        const countries = regionMapping[region] || [];
        return events.filter(event => countries.includes(event.country));
    }

    /** Drop duplicates by stable key: name + country (dates can shift between runs). */
    deduplicateEvents(events) {
        const unique = [];
        const seen = new Set();
        events.forEach(event => {
            const key = String(event.name || '').toLowerCase() + '|' + String(event.country || '').toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                unique.push(event);
            }
        });
        unique.sort((a, b) => String(a.date).localeCompare(String(b.date)));
        return unique;
    }

    /** Attach ids/timestamps before storing a search result. */
    async enrichEventData(event) {
        return {
            ...event,
            id: this.generateId(),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            source: event.source || 'online'
        };
    }

    generateId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return 'event_' + crypto.randomUUID().replace(/-/g, '').slice(0, 21);
        }
        return 'event_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11);
    }
}

/**
 * Clearly-labelled SAMPLE dataset for offline demos and the
 * "Load Sample Data" button. The events below model real recurring hosted
 * buyer programmes, but the per-run dates are illustrative - every record is
 * marked source: 'sample' and rendered with a "Sample" badge in the UI.
 */
function getSampleEvents() {
    const today = EVENT_SEARCH_UTILS.startOfLocalDay(new Date());
    const getDate = (daysFromNow) => {
        const date = new Date(today);
        date.setDate(date.getDate() + daysFromNow);
        return EVENT_SEARCH_UTILS.toISODate(date);
    };
    const yearOf = (daysFromNow) => {
        const date = new Date(today);
        date.setDate(date.getDate() + daysFromNow);
        return date.getFullYear();
    };
    const sample = (name, country, city, days, deadlineDays, industry, benefits, organizer, website, description) => ({
        name: name + ' ' + yearOf(days),
        country, city,
        date: getDate(days),
        deadline: deadlineDays === null ? '' : getDate(deadlineDays),
        industry,
        benefits,
        organizer,
        organizerUrl: EVENT_SEARCH_UTILS.safeUrl(website),
        website: EVENT_SEARCH_UTILS.safeUrl(website),
        registrationUrl: '',
        email: '',
        phone: '',
        documents: '',
        description: '[Sample record - verify dates and benefits with the organizer.] ' + description,
        source: 'sample'
    });

    return [
        sample('FIEO Global Sourcing Show', 'India', 'New Delhi', 45, 20, 'Trade', { hotel: true, airfare: true },
            'FIEO (Federation of Indian Export Organisations)', 'https://www.fieo.org',
            "FIEO's flagship event for international buyers. Complimentary accommodation and air travel for qualified buyers."),
        sample('India International Trade Fair', 'India', 'New Delhi', 60, 35, 'Trade', { hotel: true, airfare: false },
            'ITPO (India Trade Promotion Organisation)', 'https://www.indiatradefair.com',
            "Asia's large trade fair organised by the Ministry of Commerce. International buyers get hotel accommodation."),
        sample('CII Partnership Summit', 'India', 'Mumbai', 90, 60, 'Trade', { hotel: true, airfare: true },
            'CII (Confederation of Indian Industry)', 'https://www.cii.in',
            "CII's flagship B2B event. Premium hosted buyer programme with travel and stay support."),
        sample('FICCI Global Business Summit', 'India', 'New Delhi', 120, 90, 'Trade', { hotel: true, airfare: true },
            'FICCI', 'https://www.ficci.in',
            "India's premier business event organised by FICCI. Hosted buyer benefits available."),
        sample('SATTE (South Asia Travel & Tourism Exchange)', 'India', 'New Delhi', 180, 150, 'Tourism', { hotel: true, airfare: false },
            'FICCI', 'https://www.satte.in',
            "South Asia's leading travel and tourism exhibition supported by the Ministry of Tourism."),
        sample('Canton Fair (China Import and Export Fair)', 'China', 'Guangzhou', 75, 45, 'Trade', { hotel: true, airfare: true },
            'China Foreign Trade Centre', 'https://www.cantonfair.org.cn',
            "China's largest trade fair backed by the Ministry of Commerce with buyer support programmes."),
        sample('ITB China', 'China', 'Shanghai', 105, 75, 'Tourism', { hotel: true, airfare: true },
            'Messe Berlin', 'https://www.itb-china.com',
            "China's B2B travel trade show with hosted buyer programmes."),
        sample('China Hi-Tech Fair', 'China', 'Shenzhen', 135, 105, 'Technology', { hotel: true, airfare: false },
            'China Hi-Tech Fair Committee', 'http://www.chtf.com',
            'Government-organised tech fair with a buyer hospitality programme.'),
        sample('Nepal Travel Mart', 'Nepal', 'Kathmandu', 465, 435, 'Tourism', { hotel: true, airfare: true },
            'Nepal Tourism Board', 'https://www.ntb.gov.np',
            'Government-organised travel trade show with hosted buyer support.'),
        sample('Sri Lanka Travel Trade Meet', 'Sri Lanka', 'Colombo', 495, 465, 'Tourism', { hotel: true, airfare: false },
            'Sri Lanka Tourism Promotion Bureau', 'https://www.srilanka.travel',
            'Tourism board event with hosted buyer benefits.'),
        sample('Bangladesh Trade Fair', 'Bangladesh', 'Dhaka', 525, 495, 'Trade', { hotel: true, airfare: true },
            'Export Promotion Bureau, Bangladesh', 'https://www.epb.gov.bd',
            'International buyer programme run by the Export Promotion Bureau.'),
        sample('IMEX America', 'USA', 'Las Vegas', 165, 135, 'MICE', { hotel: true, airfare: true },
            'IMEX Group', 'https://www.imexamerica.com',
            'Worldwide exhibition for incentive travel, meetings and events, with a hosted buyer programme.'),
        sample('Arabian Travel Market', 'UAE', 'Dubai', 225, 195, 'Tourism', { hotel: true, airfare: true },
            'RX (Reed Travel Exhibitions)', 'https://www.arabiantravelmarket.com',
            'Leading Middle East travel event with hosted buyer programmes.'),
        sample('ITB Asia', 'Singapore', 'Singapore', 285, 255, 'Tourism', { hotel: true, airfare: true },
            'Messe Berlin (Singapore)', 'https://www.itb-asia.com',
            "Asia's leading travel trade show with a hosted buyer programme."),
        sample('ITB Berlin', 'Germany', 'Berlin', 345, 315, 'Tourism', { hotel: true, airfare: true },
            'Messe Berlin GmbH', 'https://www.itb.com',
            "The world's largest tourism trade fair with an extensive hosted buyer programme."),
        sample('WTM London', 'UK', 'London', 375, 345, 'Tourism', { hotel: false, airfare: true },
            'RX (Reed Travel Exhibitions)', 'https://www.wtm.com',
            'World Travel Market London - hosted buyer programmes vary by year.'),
        sample('FITUR Madrid', 'Spain', 'Madrid', 405, 375, 'Tourism', { hotel: true, airfare: true },
            'IFEMA Madrid', 'https://www.fitur.es',
            'International tourism trade fair with hosted buyer programmes.'),
        sample('PATA Travel Mart', 'Thailand', 'Bangkok', 555, 525, 'Tourism', { hotel: true, airfare: true },
            'PATA', 'https://www.pata.org',
            "Asia Pacific's premier travel trade show with hosted buyer support.")
    ];
}

if (typeof window !== 'undefined') {
    window.EventSearchEngine = EventSearchEngine;
    window.getSampleEvents = getSampleEvents;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = EventSearchEngine;
    module.exports.getSampleEvents = getSampleEvents;
    module.exports.REGION_QUERIES = REGION_QUERIES;
}
