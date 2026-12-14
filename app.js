// PWA - Hosted Buyer Event Finder v2.1
// Designed by Santosh Phuyal

const APP_UTILS = (typeof module !== 'undefined' && module.exports)
    ? require('./utils.js')
    : (typeof window !== 'undefined' ? window : {});

class HostedBuyerApp {
    constructor() {
        this.events = [];
        this.myEvents = [];
        this.currentEventId = null;
        this.currentRegion = 'all';
        this.searchEngine = null;
        this.filters = {
            search: '',
            benefit: '',
            date: 'all',
            industry: '',
            sort: 'date-asc',
            status: ''
        };
    }

    init() {
        this.searchEngine = new EventSearchEngine();
        this.loadFromStorage();
        this.setupEventListeners();
        this.renderEvents();
        this.updateStats();
        this.updateRegionCounts();

        // Refresh online on every launch; stored events remain visible while the
        // live sources are checked in the background.
        setTimeout(() => this.refreshOnlineEvents(), 1000);
    }

    // Connection Management
    async checkConnectionStatus() {
        const isOnline = this.searchEngine ? await this.searchEngine.checkConnection() : navigator.onLine !== false;
        const statusBar = document.getElementById('connectionStatus');

        if (!statusBar) return isOnline;

        if (!isOnline) {
            statusBar.classList.remove('d-none', 'online');
            document.getElementById('connectionText').textContent = 'Offline - Showing cached events only';
        } else {
            statusBar.classList.add('online');
            document.getElementById('connectionText').textContent = 'Online';
            setTimeout(() => statusBar.classList.add('d-none'), 3000);
        }

        return isOnline;
    }

    // Local Storage Management (tolerant of corrupt/partial data)
    loadFromStorage() {
        this.events = this.readStorageList('hostedBuyerEvents');
        this.myEvents = this.readStorageList('myEvents');

        const lastUpdated = localStorage.getItem('lastUpdated');
        if (lastUpdated) {
            document.getElementById('lastUpdated').textContent = this.formatDateTime(lastUpdated);
        }
        this.renderLastOnlineFetch();
    }

    renderLastOnlineFetch() {
        let timestamp = '';
        let status = '';
        try {
            timestamp = localStorage.getItem('lastOnlineFetchAt') || '';
            status = localStorage.getItem('lastOnlineFetchStatus') || '';
        } catch (error) {
            console.warn('Could not read the last online fetch record:', error);
        }

        const timestampElement = document.getElementById('lastOnlineFetchAt');
        const statusElement = document.getElementById('lastOnlineFetchStatus');
        if (timestampElement) {
            timestampElement.textContent = timestamp ? (this.formatDateTime(timestamp) || 'Unknown') : 'Never';
        }
        if (statusElement) {
            statusElement.textContent = status || 'No online search has been attempted yet';
        }
    }

    recordLastOnlineFetch(status, timestamp = new Date().toISOString()) {
        const safeStatus = String(status || '').slice(0, 500);
        try {
            localStorage.setItem('lastOnlineFetchAt', timestamp);
            localStorage.setItem('lastOnlineFetchStatus', safeStatus);
        } catch (error) {
            console.warn('Could not save the last online fetch record:', error);
        }

        const timestampElement = document.getElementById('lastOnlineFetchAt');
        const statusElement = document.getElementById('lastOnlineFetchStatus');
        if (timestampElement) {
            timestampElement.textContent = this.formatDateTime(timestamp) || 'Unknown';
        }
        if (statusElement) statusElement.textContent = safeStatus;
    }

    readStorageList(key) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            const fallback = () => this.generateId();
            return parsed
                .filter(item => item && typeof item === 'object')
                .map(item => APP_UTILS.normalizeEvent(item, fallback()))
                .filter(item => item.name);
        } catch (error) {
            console.warn('Ignoring corrupt localStorage entry:', key, error);
            return [];
        }
    }

    saveToStorage() {
        try {
            localStorage.setItem('hostedBuyerEvents', JSON.stringify(this.events));
            localStorage.setItem('myEvents', JSON.stringify(this.myEvents));
            localStorage.setItem('lastUpdated', new Date().toISOString());
        } catch (error) {
            this.showToast('Could not save to local storage (storage may be full).', 'warning');
        }
        document.getElementById('lastUpdated').textContent = this.formatDateTime(new Date().toISOString());
    }

    /** Stable dedupe key: name + country (dates shift between search runs). */
    eventKey(name, country) {
        return String(name || '').toLowerCase().trim() + '|' + String(country || '').toLowerCase().trim();
    }

    /** Refresh the stored event snapshot in My Events without losing its tracking state. */
    syncTrackedEvent(event) {
        const key = this.eventKey(event.name, event.country);
        const index = this.myEvents.findIndex(item =>
            item.id === event.id || this.eventKey(item.name, item.country) === key
        );
        if (index === -1) return;

        const tracked = this.myEvents[index];
        this.myEvents[index] = APP_UTILS.normalizeEvent({
            ...event,
            status: tracked.status || 'interested',
            addedDate: tracked.addedDate || new Date().toISOString(),
            ...(tracked.notes !== undefined ? { notes: tracked.notes } : {})
        }, event.id);
    }

    /**
     * Insert or update an event by stable key.
     * @returns {'added'|'updated'|'skipped'}
     */
    upsertEvent(rawEvent) {
        const event = APP_UTILS.normalizeEvent(rawEvent, this.generateId());
        if (!event.name) return 'skipped';

        const key = this.eventKey(event.name, event.country);
        const index = this.events.findIndex(e => this.eventKey(e.name, e.country) === key);
        if (index === -1) {
            this.events.push(event);
            this.syncTrackedEvent(event);
            return 'added';
        }
        // Keep the stored id/createdAt; refresh mutable fields when the search
        // returns better information (dates, links, deadlines).
        const existing = this.events[index];
        this.events[index] = APP_UTILS.normalizeEvent({
            ...existing,
            date: event.date || existing.date,
            dateEstimated: event.dateEstimated || existing.dateEstimated,
            deadline: event.deadline || existing.deadline,
            city: event.city || existing.city,
            industry: event.industry || existing.industry,
            organizer: event.organizer || existing.organizer,
            organizerUrl: event.organizerUrl || existing.organizerUrl,
            website: event.website || existing.website,
            registrationUrl: event.registrationUrl || existing.registrationUrl,
            email: event.email || existing.email,
            phone: event.phone || existing.phone,
            documents: event.documents || existing.documents,
            description: event.description || existing.description,
            benefits: {
                hotel: event.benefits.hotel || existing.benefits.hotel,
                airfare: event.benefits.airfare || existing.benefits.airfare
            },
            updatedAt: new Date().toISOString()
        }, existing.id);
        this.syncTrackedEvent(this.events[index]);
        return 'updated';
    }

    // Online Search (real online sources - see event-search.js)
    async refreshOnlineEvents() {
        const btn = document.getElementById('refreshOnlineBtn');
        const icon = document.getElementById('refreshIcon');
        const text = document.getElementById('refreshText');
        const loading = document.getElementById('loadingIndicator');
        const onlineCount = document.getElementById('onlineEventCount');

        // Start feedback immediately and let the actual API requests determine
        // connectivity; the same-origin status probe must not gate online search.
        if (btn) btn.disabled = true;
        if (icon) icon.classList.add('rotating');
        if (text) text.textContent = 'Searching...';
        if (loading) loading.classList.remove('d-none');
        if (onlineCount) onlineCount.textContent = 'Contacting online search sources...';
        const onlineFetchStartedAt = new Date().toISOString();
        this.recordLastOnlineFetch('Searching online sources...', onlineFetchStartedAt);

        try {
            const newEvents = await this.searchEngine.searchEvents({
                region: this.currentRegion,
                timeout: parseInt(localStorage.getItem('searchTimeout') || 30, 10) * 1000,
                multipleSources: localStorage.getItem('searchMultipleSources') !== 'false'
            });

            let added = 0;
            let updated = 0;
            for (const event of newEvents) {
                const enriched = await this.searchEngine.enrichEventData(event);
                const result = this.upsertEvent(enriched);
                if (result === 'added') added++;
                if (result === 'updated') updated++;
            }

            // Remove past events
            this.removePastEvents();

            this.saveToStorage();
            this.renderEvents();
            this.updateRegionCounts();

            const summary = newEvents.length === 0
                ? 'No upcoming events with verifiable dates were found. Try another region or search source.'
                : `${newEvents.length} events found online - ${added} new added${updated ? `, ${updated} updated` : ''}`;
            if (onlineCount) onlineCount.textContent = summary;
            this.recordLastOnlineFetch(summary, onlineFetchStartedAt);
            this.showToast(summary, added > 0 ? 'success' : 'info');

        } catch (error) {
            const message = error && error.message
                ? error.message
                : 'Online search failed. Check your connection and try again.';
            console.error('Search error:', error);
            if (onlineCount) onlineCount.textContent = message;
            this.recordLastOnlineFetch(`Failed: ${message}`, onlineFetchStartedAt);
            this.showToast(message, 'warning');
        } finally {
            if (btn) btn.disabled = false;
            if (icon) icon.classList.remove('rotating');
            if (text) text.textContent = 'Search Online';
            if (loading) loading.classList.add('d-none');
        }
    }

    // Remove past events (and date-less ones)
    removePastEvents() {
        const today = APP_UTILS.startOfLocalDay(new Date());

        const beforeCount = this.events.length;
        this.events = this.events.filter(event => {
            const eventDate = APP_UTILS.parseDateLocal(event.date);
            return eventDate && eventDate >= today;
        });

        const removed = beforeCount - this.events.length;
        if (removed > 0) {
            this.saveToStorage();
            return removed;
        }
        return 0;
    }

    // Event Listeners
    setupEventListeners() {
        // Navigation
        document.querySelectorAll('.nav-link[data-tab]').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                this.switchTab(link.dataset.tab);

                document.querySelectorAll('.nav-link[data-tab]').forEach(l => l.classList.remove('active'));
                link.classList.add('active');
            });
        });

        // Regional tabs
        document.querySelectorAll('.regional-tabs .nav-link').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                this.currentRegion = link.dataset.region;

                document.querySelectorAll('.regional-tabs .nav-link').forEach(l => l.classList.remove('active'));
                link.classList.add('active');

                this.renderEvents();
            });
        });

        // Refresh online
        document.getElementById('refreshOnlineBtn').addEventListener('click', () => this.refreshOnlineEvents());

        // Search and Filters
        document.getElementById('searchBtn').addEventListener('click', () => this.applyFilters());
        document.getElementById('searchInput').addEventListener('keyup', (e) => {
            if (e.key === 'Enter') this.applyFilters();
        });

        document.getElementById('benefitFilter').addEventListener('change', () => this.applyFilters());
        document.getElementById('dateFilter').addEventListener('change', () => this.applyFilters());
        document.getElementById('industryFilter').addEventListener('change', () => this.applyFilters());
        document.getElementById('sortFilter').addEventListener('change', () => this.applyFilters());
        document.getElementById('statusFilter').addEventListener('change', () => this.renderMyEvents());

        const timeFilter = document.getElementById('myEventsTimeFilter');
        if (timeFilter) {
            timeFilter.addEventListener('change', () => this.renderMyEvents());
        }

        // Quick Filters
        document.querySelectorAll('.quick-filter').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const filter = e.currentTarget.dataset.filter;
                this.applyQuickFilter(filter);
            });
        });

        document.getElementById('clearFilters').addEventListener('click', () => this.clearFilters());

        // Add/Edit Event
        document.getElementById('saveEventBtn').addEventListener('click', () => this.saveEvent());

        // Import/Export
        document.getElementById('exportJSON').addEventListener('click', () => this.exportJSON());
        document.getElementById('exportExcel').addEventListener('click', () => this.exportExcel());
        document.getElementById('importJSON').addEventListener('change', (e) => this.importJSON(e));
        document.getElementById('importExcel').addEventListener('change', (e) => this.importExcel(e));

        // Database Management
        document.getElementById('clearPastEvents').addEventListener('click', () => this.clearPastEventsUI());
        document.getElementById('clearDatabase').addEventListener('click', () => this.clearDatabase());
        document.getElementById('loadSampleData').addEventListener('click', () => this.loadSampleData());

        // Test connection
        document.getElementById('testConnectionBtn').addEventListener('click', () => this.testConnection());

        // Settings
        document.getElementById('searchMultipleSources').addEventListener('change', (e) => {
            localStorage.setItem('searchMultipleSources', e.target.checked);
        });

        document.getElementById('searchTimeout').addEventListener('change', (e) => {
            localStorage.setItem('searchTimeout', e.target.value);
        });

        // Modal reset
        document.getElementById('addEventModal').addEventListener('hidden.bs.modal', () => {
            this.resetEventForm();
        });
    }

    async testConnection() {
        const btn = document.getElementById('testConnectionBtn');
        const originalText = btn.innerHTML;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Testing...';
        btn.disabled = true;

        const isOnline = await this.checkConnectionStatus();

        setTimeout(() => {
            btn.innerHTML = originalText;
            btn.disabled = false;

            if (isOnline) {
                this.showToast('Connection successful! You are online.', 'success');
            } else {
                this.showToast('No internet connection detected.', 'danger');
            }
        }, 1000);
    }

    // Tab Switching
    switchTab(tabName) {
        document.querySelectorAll('.tab-content').forEach(tab => {
            tab.classList.remove('active');
        });

        const targetTab = document.getElementById(`${tabName}-tab`);
        if (targetTab) {
            targetTab.classList.add('active');

            if (tabName === 'my-events') {
                this.renderMyEvents();
                this.updateStats();
            } else if (tabName === 'ai-insights') {
                this.generateInsights();
                if (window.featuresManager) {
                    window.featuresManager.renderAIRecommendations();
                }
            } else if (tabName === 'settings') {
                this.updateSettingsUI();
            } else if (tabName === 'saved-records') {
                if (window.savedManager) {
                    window.savedManager.renderSavedRecords();
                }
            }
        }
    }

    updateSettingsUI() {
        const today = APP_UTILS.startOfLocalDay(new Date());

        const totalEvents = this.events.length;
        const upcomingEvents = this.events.filter(e => {
            const d = APP_UTILS.parseDateLocal(e.date);
            return d && d >= today;
        }).length;
        const pastEvents = totalEvents - upcomingEvents;

        document.getElementById('totalEvents').textContent = totalEvents;
        document.getElementById('upcomingEvents').textContent = upcomingEvents;
        document.getElementById('pastEvents').textContent = pastEvents;

        // Load settings
        document.getElementById('searchMultipleSources').checked = localStorage.getItem('searchMultipleSources') !== 'false';
        document.getElementById('searchTimeout').value = localStorage.getItem('searchTimeout') || 30;
    }

    // Update region counts
    updateRegionCounts() {
        const counts = {
            all: 0,
            india: 0,
            china: 0,
            'south-asia': 0,
            'rest-world': 0
        };

        const southAsiaCountries = ['Nepal', 'Bangladesh', 'Sri Lanka', 'Pakistan', 'Bhutan', 'Maldives', 'Afghanistan'];

        const today = APP_UTILS.startOfLocalDay(new Date());

        this.events.forEach(event => {
            const eventDate = APP_UTILS.parseDateLocal(event.date);
            if (!eventDate || eventDate < today) return;

            counts.all++;

            if (event.country === 'India') {
                counts.india++;
            } else if (event.country === 'China') {
                counts.china++;
            } else if (southAsiaCountries.includes(event.country)) {
                counts['south-asia']++;
            } else {
                counts['rest-world']++;
            }
        });

        Object.keys(counts).forEach(region => {
            const badge = document.getElementById(`count-${region}`);
            if (badge) {
                badge.textContent = counts[region];
            }
        });
    }

    // Filter Functions
    applyFilters() {
        this.filters.search = document.getElementById('searchInput').value.toLowerCase();
        this.filters.benefit = document.getElementById('benefitFilter').value;
        this.filters.date = document.getElementById('dateFilter').value;
        this.filters.industry = document.getElementById('industryFilter').value;
        this.filters.sort = document.getElementById('sortFilter').value;

        this.renderEvents();
    }

    applyQuickFilter(filterType) {
        switch (filterType) {
            case 'premium':
                document.getElementById('benefitFilter').value = 'both';
                break;
            case 'urgent':
                document.getElementById('sortFilter').value = 'deadline';
                break;
            case 'upcoming':
                document.getElementById('dateFilter').value = '3months';
                break;
        }
        this.applyFilters();
    }

    clearFilters() {
        document.getElementById('searchInput').value = '';
        document.getElementById('benefitFilter').value = '';
        document.getElementById('dateFilter').value = 'all';
        document.getElementById('industryFilter').value = '';
        document.getElementById('sortFilter').value = 'date-asc';

        this.filters = {
            search: '',
            benefit: '',
            date: 'all',
            industry: '',
            sort: 'date-asc'
        };

        this.renderEvents();
    }

    // Filter and Sort Events
    getFilteredEvents() {
        const today = APP_UTILS.startOfLocalDay(new Date());

        let filtered = this.events.filter(event => {
            const eventDate = APP_UTILS.parseDateLocal(event.date);
            return eventDate && eventDate >= today;
        });

        // Region filter
        if (this.currentRegion !== 'all') {
            const southAsiaCountries = ['Nepal', 'Bangladesh', 'Sri Lanka', 'Pakistan', 'Bhutan', 'Maldives', 'Afghanistan'];

            filtered = filtered.filter(event => {
                if (this.currentRegion === 'india') {
                    return event.country === 'India';
                } else if (this.currentRegion === 'china') {
                    return event.country === 'China';
                } else if (this.currentRegion === 'south-asia') {
                    return southAsiaCountries.includes(event.country);
                } else if (this.currentRegion === 'rest-world') {
                    return event.country !== 'India' &&
                        event.country !== 'China' &&
                        !southAsiaCountries.includes(event.country);
                }
                return true;
            });
        }

        // Search filter
        if (this.filters.search) {
            filtered = filtered.filter(event =>
                event.name.toLowerCase().includes(this.filters.search) ||
                event.country.toLowerCase().includes(this.filters.search) ||
                event.city.toLowerCase().includes(this.filters.search) ||
                (event.industry && event.industry.toLowerCase().includes(this.filters.search)) ||
                (event.organizer && event.organizer.toLowerCase().includes(this.filters.search))
            );
        }

        // Benefit filter
        if (this.filters.benefit) {
            if (this.filters.benefit === 'both') {
                filtered = filtered.filter(event => event.benefits.hotel && event.benefits.airfare);
            } else if (this.filters.benefit === 'hotel') {
                filtered = filtered.filter(event => event.benefits.hotel);
            } else if (this.filters.benefit === 'airfare') {
                filtered = filtered.filter(event => event.benefits.airfare);
            }
        }

        // Industry filter
        if (this.filters.industry) {
            filtered = filtered.filter(event => event.industry === this.filters.industry);
        }

        // Date filter
        if (this.filters.date !== 'all') {
            const ranges = {
                '1month': 1,
                '3months': 3,
                '6months': 6,
                '1year': 12,
                '2years': 24
            };

            const months = ranges[this.filters.date];
            const futureDate = new Date();
            futureDate.setMonth(futureDate.getMonth() + months);

            filtered = filtered.filter(event => {
                const eventDate = APP_UTILS.parseDateLocal(event.date);
                return eventDate && eventDate <= futureDate;
            });
        }

        // Sort
        filtered.sort((a, b) => {
            switch (this.filters.sort) {
                case 'date-asc':
                    return APP_UTILS.parseDateLocal(a.date) - APP_UTILS.parseDateLocal(b.date);
                case 'date-desc':
                    return APP_UTILS.parseDateLocal(b.date) - APP_UTILS.parseDateLocal(a.date);
                case 'priority': {
                    const aPriority = (a.benefits.hotel && a.benefits.airfare) ? 1 : 0;
                    const bPriority = (b.benefits.hotel && b.benefits.airfare) ? 1 : 0;
                    return bPriority - aPriority;
                }
                case 'deadline':
                    if (!a.deadline && !b.deadline) return 0;
                    if (!a.deadline) return 1;
                    if (!b.deadline) return -1;
                    return APP_UTILS.parseDateLocal(a.deadline) - APP_UTILS.parseDateLocal(b.deadline);
                case 'name':
                    return a.name.localeCompare(b.name);
                default:
                    return 0;
            }
        });

        return filtered;
    }

    // Render Events
    renderEvents() {
        const filtered = this.getFilteredEvents();
        const container = document.getElementById('eventsGrid');
        document.getElementById('eventCount').textContent = filtered.length;

        const regionLabels = {
            'all': '',
            'india': '(India)',
            'china': '(China)',
            'south-asia': '(South Asia)',
            'rest-world': '(Rest of World)'
        };
        document.getElementById('regionLabel').textContent = regionLabels[this.currentRegion];

        if (filtered.length === 0) {
            container.innerHTML = `
                <div class="col-12">
                    <div class="empty-state">
                        <i class="bi bi-inbox"></i>
                        <h4>No Upcoming Events Found</h4>
                        <p>Try adjusting your filters or search for events online</p>
                        <button class="btn btn-primary mt-3" onclick="app.refreshOnlineEvents()">
                            <i class="bi bi-arrow-clockwise"></i> Search Online
                        </button>
                    </div>
                </div>
            `;
            return;
        }

        container.innerHTML = filtered.map(event => this.createEventCard(event)).join('');

        // Add event listeners
        document.querySelectorAll('.view-details-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const eventId = btn.dataset.eventId;
                this.showEventDetails(eventId);
            });
        });

        document.querySelectorAll('.mark-interested-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const eventId = btn.dataset.eventId;
                this.markInterested(eventId);
            });
        });
    }

    createEventCard(event) {
        const isPremium = event.benefits.hotel && event.benefits.airfare;
        const isInterested = this.myEvents.some(e => e.id === event.id);
        const today = APP_UTILS.startOfLocalDay(new Date());
        const daysUntilEvent = APP_UTILS.daysUntil(event.date);
        const esc = APP_UTILS.escapeHtml;
        const url = APP_UTILS.safeUrl;

        const sourceBadge = event.source === 'sample'
            ? '<span class="badge bg-secondary ms-1">Sample</span>'
            : (event.source === 'online' ? '<span class="badge bg-success ms-1">Online</span>' : '');

        const dateNote = event.dateEstimated
            ? '<small class="text-muted">Date estimated - check organizer page</small>'
            : (daysUntilEvent > 0 ? `<small>${daysUntilEvent} days away</small>` : '<small>Today</small>');

        // Check deadline urgency
        let deadlineClass = '';
        let deadlineText = '';
        if (event.deadline) {
            const daysToDeadline = APP_UTILS.daysUntil(event.deadline);
            if (daysToDeadline !== null && daysToDeadline <= 7 && daysToDeadline > 0) {
                deadlineClass = 'urgent';
                deadlineText = `⚠️ Only ${daysToDeadline} days to apply!`;
            }
        }

        return `
            <div class="col-md-6 col-lg-4">
                <div class="event-card">
                    <div class="event-card-header">
                        ${isPremium ? '<div class="priority-badge"><i class="bi bi-star-fill"></i> Premium</div>' : ''}
                        <h5 class="mb-1">${esc(event.name)}${sourceBadge}</h5>
                        <p class="mb-0"><i class="bi bi-geo-alt-fill"></i> ${esc(event.city)}${event.city && event.country ? ', ' : ''}${esc(event.country)}</p>
                    </div>
                    <div class="event-card-body">
                        <div class="mb-2">
                            ${event.benefits.hotel ? '<span class="benefit-badge benefit-hotel"><i class="bi bi-building"></i> Hotel</span>' : ''}
                            ${event.benefits.airfare ? '<span class="benefit-badge benefit-airfare"><i class="bi bi-airplane"></i> Airfare</span>' : ''}
                        </div>

                        ${event.industry ? `<p class="mb-1"><strong>Industry:</strong> ${esc(event.industry)}</p>` : ''}
                        ${event.organizer ? `<p class="mb-1"><small><i class="bi bi-building"></i> ${esc(event.organizer)}</small></p>` : ''}

                        <div class="event-date ${deadlineClass}">
                            <i class="bi bi-calendar-event"></i> ${this.formatDate(event.date)}
                            <br>
                            ${dateNote}
                        </div>

                        ${event.deadline ? `
                            <p class="mb-1 mt-2 ${deadlineClass ? 'text-danger fw-bold' : 'text-warning'}">
                                <i class="bi bi-clock"></i> <strong>Deadline:</strong> ${this.formatDate(event.deadline)}
                                ${deadlineText ? `<br><small>${deadlineText}</small>` : ''}
                            </p>
                        ` : ''}

                        ${url(event.registrationUrl) || url(event.website) || url(event.organizerUrl) ? `
                            <div class="event-links">
                                ${url(event.registrationUrl) ? `<a href="${esc(url(event.registrationUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-primary"><i class="bi bi-pencil-square"></i> Register</a>` : ''}
                                ${url(event.website) ? `<a href="${esc(url(event.website))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-info"><i class="bi bi-link-45deg"></i> Website</a>` : ''}
                                ${url(event.organizerUrl) ? `<a href="${esc(url(event.organizerUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-secondary"><i class="bi bi-building"></i> Organizer</a>` : ''}
                            </div>
                        ` : ''}

                        <div class="event-actions">
                            <button class="btn btn-sm btn-primary view-details-btn" data-event-id="${esc(event.id)}">
                                <i class="bi bi-eye"></i> Details
                            </button>
                            <button class="btn btn-sm ${isInterested ? 'btn-success' : 'btn-outline-warning'} mark-interested-btn"
                                    data-event-id="${esc(event.id)}">
                                <i class="bi ${isInterested ? 'bi-check-circle-fill' : 'bi-star'}"></i>
                                ${isInterested ? 'Interested' : 'Mark'}
                            </button>
                        </div>

                        <div class="dropdown mt-2">
                            <button class="btn btn-sm btn-secondary dropdown-toggle w-100" type="button"
                                    data-bs-toggle="dropdown">
                                Quick Actions
                            </button>
                            <ul class="dropdown-menu">
                                <li><a class="dropdown-item export-calendar-btn" href="#" data-event-id="${esc(event.id)}">
                                    <i class="bi bi-calendar-plus"></i> Add to Calendar
                                </a></li>
                                <li><a class="dropdown-item" href="#" onclick="featuresManager.openDocumentChecklist('${esc(event.id)}')">
                                    <i class="bi bi-clipboard-check"></i> Document Checklist
                                </a></li>
                                <li><a class="dropdown-item" href="#" onclick="featuresManager.checkVisaRequirements('${esc(event.id)}')">
                                    <i class="bi bi-passport"></i> Check Visa
                                </a></li>
                                <li><a class="dropdown-item" href="#" onclick="featuresManager.openBudgetCalculator('${esc(event.id)}')">
                                    <i class="bi bi-calculator"></i> Budget Calculator
                                </a></li>
                                <li><a class="dropdown-item" href="#" onclick="featuresManager.showWeather('${esc(event.id)}')">
                                    <i class="bi bi-cloud-sun"></i> Weather Forecast
                                    <small class="d-block text-muted ms-4">Sends event city to Open-Meteo</small>
                                </a></li>
                                <li><hr class="dropdown-divider"></li>
                                <li><a class="dropdown-item" href="#" onclick="featuresManager.openROITracker('${esc(event.id)}')">
                                    <i class="bi bi-graph-up"></i> ROI Tracker
                                </a></li>
                                <li><a class="dropdown-item" href="#" onclick="featuresManager.openEventPortfolio('${esc(event.id)}')">
                                    <i class="bi bi-images"></i> Event Portfolio
                                </a></li>
                            </ul>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    // Event Details
    showEventDetails(eventId) {
        // Past events are pruned from Discover, but tracked snapshots remain as
        // history and should still be inspectable from My Events.
        const event = this.events.find(e => e.id === eventId) || this.myEvents.find(e => e.id === eventId);
        if (!event) return;

        this.currentEventId = eventId;
        document.getElementById('detailEventName').textContent = event.name;

        const myEvent = this.myEvents.find(e => e.id === eventId);
        const status = myEvent ? myEvent.status : 'Not interested';
        const esc = APP_UTILS.escapeHtml;
        const url = APP_UTILS.safeUrl;
        const mailto = APP_UTILS.safeMailto;

        document.getElementById('eventDetailsContent').innerHTML = `
            <div class="row">
                <div class="col-md-6">
                    <h6><i class="bi bi-geo-alt-fill"></i> Location</h6>
                    <p>${esc(event.city)}${event.city && event.country ? ', ' : ''}${esc(event.country)}</p>
                </div>
                <div class="col-md-6">
                    <h6><i class="bi bi-calendar-event"></i> Event Date</h6>
                    <p>${this.formatDate(event.date)}${event.dateEstimated ? ' <small class="text-muted">(estimated)</small>' : ''}</p>
                </div>
                ${event.deadline ? `
                    <div class="col-md-6">
                        <h6><i class="bi bi-clock"></i> Application Deadline</h6>
                        <p>${this.formatDate(event.deadline)}</p>
                    </div>
                ` : ''}
                ${event.industry ? `
                    <div class="col-md-6">
                        <h6><i class="bi bi-briefcase"></i> Industry</h6>
                        <p>${esc(event.industry)}</p>
                    </div>
                ` : ''}
                ${event.organizer ? `
                    <div class="col-md-6">
                        <h6><i class="bi bi-building"></i> Organizer</h6>
                        <p>${esc(event.organizer)}</p>
                    </div>
                ` : ''}
                <div class="col-12">
                    <h6><i class="bi bi-gift"></i> Benefits</h6>
                    <p>
                        ${event.benefits.hotel ? '<span class="badge bg-info me-1"><i class="bi bi-building"></i> Complimentary Hotel</span>' : ''}
                        ${event.benefits.airfare ? '<span class="badge bg-success"><i class="bi bi-airplane"></i> Complimentary Airfare</span>' : ''}
                        ${!event.benefits.hotel && !event.benefits.airfare ? '<span class="text-muted">No complimentary benefits recorded</span>' : ''}
                    </p>
                </div>
                ${event.description ? `
                    <div class="col-12">
                        <h6><i class="bi bi-info-circle"></i> Description</h6>
                        <p>${esc(event.description)}</p>
                    </div>
                ` : ''}
                ${event.documents ? `
                    <div class="col-12">
                        <h6><i class="bi bi-file-text"></i> Required Documents</h6>
                        <div class="document-list">
                            <ul>
                                ${event.documents.split(',').map(doc => `<li>${esc(doc.trim())}</li>`).join('')}
                            </ul>
                        </div>
                    </div>
                ` : ''}
                <div class="col-12">
                    <h6><i class="bi bi-link-45deg"></i> Links</h6>
                    <div class="d-flex gap-2 flex-wrap">
                        ${url(event.registrationUrl) ? `<a href="${esc(url(event.registrationUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-primary"><i class="bi bi-pencil-square"></i> Registration</a>` : ''}
                        ${url(event.website) ? `<a href="${esc(url(event.website))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-info"><i class="bi bi-globe"></i> Event Website</a>` : ''}
                        ${url(event.organizerUrl) ? `<a href="${esc(url(event.organizerUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-secondary"><i class="bi bi-building"></i> Organizer Website</a>` : ''}
                        ${!url(event.registrationUrl) && !url(event.website) && !url(event.organizerUrl) ? '<span class="text-muted">No links recorded</span>' : ''}
                    </div>
                </div>
                ${event.email ? `
                    <div class="col-md-6 mt-3">
                        <h6><i class="bi bi-envelope"></i> Contact Email</h6>
                        <p>${mailto(event.email) ? `<a href="${esc(mailto(event.email))}">${esc(event.email)}</a>` : esc(event.email)}</p>
                    </div>
                ` : ''}
                ${event.phone ? `
                    <div class="col-md-6 mt-3">
                        <h6><i class="bi bi-telephone"></i> Contact Phone</h6>
                        <p>${esc(event.phone)}</p>
                    </div>
                ` : ''}
                <div class="col-12 mt-3">
                    <h6><i class="bi bi-flag"></i> Status</h6>
                    <p><span class="badge bg-${this.getStatusColor(status)}">${esc(status)}</span></p>
                </div>
            </div>
        `;

        const modal = new bootstrap.Modal(document.getElementById('eventDetailsModal'));
        modal.show();

        document.getElementById('editEventBtn').onclick = () => {
            modal.hide();
            this.editEvent(eventId);
        };

        document.getElementById('deleteEventBtn').onclick = () => {
            if (confirm('Are you sure you want to delete this event?')) {
                this.deleteEvent(eventId);
                modal.hide();
            }
        };
    }

    // Mark as Interested
    markInterested(eventId) {
        const event = this.events.find(e => e.id === eventId);
        if (!event) return;

        const existingIndex = this.myEvents.findIndex(e => e.id === eventId);

        if (existingIndex > -1) {
            this.myEvents.splice(existingIndex, 1);
            this.showToast('Removed from interested events', 'info');
        } else {
            this.myEvents.push(APP_UTILS.normalizeEvent({
                ...event,
                status: 'interested',
                addedDate: new Date().toISOString()
            }, this.generateId()));
            this.showToast('Added to interested events!', 'success');
        }

        this.saveToStorage();
        this.renderEvents();
        this.updateStats();
    }

    // My Events (past events stay visible so history/Completed records persist)
    renderMyEvents() {
        const container = document.getElementById('myEventsList');
        const statusFilter = document.getElementById('statusFilter').value;
        const timeFilterEl = document.getElementById('myEventsTimeFilter');
        const timeFilter = timeFilterEl ? timeFilterEl.value : 'all';

        const today = APP_UTILS.startOfLocalDay(new Date());

        let filtered = this.myEvents.slice();
        if (timeFilter === 'upcoming') {
            filtered = filtered.filter(e => {
                const d = APP_UTILS.parseDateLocal(e.date);
                return d && d >= today;
            });
        } else if (timeFilter === 'past') {
            filtered = filtered.filter(e => {
                const d = APP_UTILS.parseDateLocal(e.date);
                return !d || d < today;
            });
        }

        filtered.sort((a, b) => {
            const da = APP_UTILS.parseDateLocal(a.date);
            const db = APP_UTILS.parseDateLocal(b.date);
            return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
        });

        if (statusFilter) {
            filtered = filtered.filter(e => e.status === statusFilter);
        }

        if (filtered.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <i class="bi bi-bookmark-x"></i>
                    <h4>${this.myEvents.length === 0 ? 'No Interested Events' : 'No Events Match the Current Filters'}</h4>
                    <p>${this.myEvents.length === 0 ? 'Mark events as interested from the Discover tab' : 'Try changing the status or time filter'}</p>
                </div>
            `;
            return;
        }

        const esc = APP_UTILS.escapeHtml;

        container.innerHTML = filtered.map(event => {
            const eventDate = APP_UTILS.parseDateLocal(event.date);
            const isPast = !eventDate || eventDate < today;
            return `
            <div class="my-event-item status-${esc(event.status)} ${isPast ? 'past-event' : ''}">
                <div class="row align-items-center">
                    <div class="col-md-8">
                        <h5>${esc(event.name)} ${isPast ? '<span class="badge bg-secondary">Past</span>' : ''}</h5>
                        <p class="mb-1"><i class="bi bi-geo-alt"></i> ${esc(event.city)}${event.city && event.country ? ', ' : ''}${esc(event.country)}</p>
                        <p class="mb-1"><i class="bi bi-calendar"></i> ${this.formatDate(event.date)}</p>
                        ${event.deadline ? `<p class="mb-1"><i class="bi bi-clock text-danger"></i> Deadline: ${this.formatDate(event.deadline)}</p>` : ''}
                        <div class="mt-2">
                            ${event.benefits.hotel ? '<span class="badge bg-info me-1">Hotel</span>' : ''}
                            ${event.benefits.airfare ? '<span class="badge bg-success">Airfare</span>' : ''}
                        </div>
                    </div>
                    <div class="col-md-4">
                        <select class="form-select status-select mb-2" data-event-id="${esc(event.id)}">
                            <option value="interested" ${event.status === 'interested' ? 'selected' : ''}>Interested</option>
                            <option value="applied" ${event.status === 'applied' ? 'selected' : ''}>Applied</option>
                            <option value="confirmed" ${event.status === 'confirmed' ? 'selected' : ''}>Confirmed</option>
                            <option value="completed" ${event.status === 'completed' ? 'selected' : ''}>Completed</option>
                            <option value="rejected" ${event.status === 'rejected' ? 'selected' : ''}>Rejected</option>
                        </select>
                        <button class="btn btn-sm btn-primary w-100 mb-2" onclick="app.showEventDetails('${esc(event.id)}')">
                            <i class="bi bi-eye"></i> View Details
                        </button>
                        <button class="btn btn-sm btn-danger w-100" onclick="app.removeFromInterested('${esc(event.id)}')">
                            <i class="bi bi-trash"></i> Remove
                        </button>
                    </div>
                </div>
            </div>
        `;
        }).join('');

        document.querySelectorAll('.status-select').forEach(select => {
            select.addEventListener('change', (e) => {
                const eventId = e.target.dataset.eventId;
                const newStatus = e.target.value;
                this.updateEventStatus(eventId, newStatus);
            });
        });
    }

    updateEventStatus(eventId, newStatus) {
        const event = this.myEvents.find(e => e.id === eventId);
        if (event) {
            event.status = newStatus;
            this.saveToStorage();
            this.updateStats();
            this.showToast(`Status updated to ${newStatus}`, 'success');
        }
    }

    removeFromInterested(eventId) {
        if (confirm('Remove this event from your list?')) {
            const index = this.myEvents.findIndex(e => e.id === eventId);
            if (index > -1) {
                this.myEvents.splice(index, 1);
                this.saveToStorage();
                this.renderMyEvents();
                this.updateStats();
                this.showToast('Event removed', 'info');
            }
        }
    }

    // Stats count every tracked event (including past/completed ones),
    // otherwise "Completed" could never be non-zero.
    updateStats() {
        const countStatus = (status) => this.myEvents.filter(e => e.status === status).length;

        document.getElementById('interestedCount').textContent = countStatus('interested');
        document.getElementById('appliedCount').textContent = countStatus('applied');
        document.getElementById('confirmedCount').textContent = countStatus('confirmed');
        document.getElementById('completedCount').textContent = countStatus('completed');
    }

    // CRUD Operations
    saveEvent() {
        const id = APP_UTILS.sanitizeId(document.getElementById('eventId').value);
        const value = (elementId) => document.getElementById(elementId).value.trim();

        const name = value('eventName');
        const country = value('eventCountry');
        const city = value('eventCity');
        const date = APP_UTILS.coerceDateString(value('eventDate'));
        const deadline = APP_UTILS.coerceDateString(value('eventDeadline'));

        if (!name || !country || !city || !date) {
            this.showToast('Please fill in the event name, country, city and a valid date.', 'warning');
            return;
        }

        const existing = id ? this.events.find(e => e.id === id) : null;
        const eventData = APP_UTILS.normalizeEvent({
            id: existing ? existing.id : '',
            name,
            country,
            city,
            date,
            deadline,
            industry: value('eventIndustry'),
            benefits: {
                hotel: document.getElementById('benefitHotel').checked,
                airfare: document.getElementById('benefitAirfare').checked
            },
            organizer: value('eventOrganizer'),
            organizerUrl: value('eventOrganizerUrl'),
            website: value('eventWebsite'),
            registrationUrl: value('eventRegistrationUrl'),
            email: value('eventEmail'),
            phone: value('eventPhone'),
            documents: value('eventDocuments'),
            description: value('eventDescription'),
            createdAt: existing ? existing.createdAt : new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            source: existing ? existing.source : 'manual'
        }, this.generateId());

        if (existing) {
            const index = this.events.findIndex(e => e.id === existing.id);
            this.events[index] = eventData;
            this.showToast('Event updated successfully!', 'success');
        } else {
            this.events.push(eventData);
            this.showToast('Event added successfully!', 'success');
        }
        this.syncTrackedEvent(eventData);

        this.saveToStorage();
        this.renderEvents();
        this.updateRegionCounts();

        const modal = bootstrap.Modal.getInstance(document.getElementById('addEventModal'));
        if (modal) modal.hide();
        this.resetEventForm();
    }

    editEvent(eventId) {
        const event = this.events.find(e => e.id === eventId);
        if (!event) return;

        document.getElementById('modalTitle').textContent = 'Edit Event';
        document.getElementById('eventId').value = event.id;
        document.getElementById('eventName').value = event.name;
        document.getElementById('eventCountry').value = event.country;
        document.getElementById('eventCity').value = event.city;
        document.getElementById('eventDate').value = event.date;
        document.getElementById('eventDeadline').value = event.deadline || '';
        document.getElementById('eventIndustry').value = event.industry || '';
        document.getElementById('benefitHotel').checked = event.benefits.hotel;
        document.getElementById('benefitAirfare').checked = event.benefits.airfare;
        document.getElementById('eventOrganizer').value = event.organizer || '';
        document.getElementById('eventOrganizerUrl').value = event.organizerUrl || '';
        document.getElementById('eventWebsite').value = event.website || '';
        document.getElementById('eventRegistrationUrl').value = event.registrationUrl || '';
        document.getElementById('eventEmail').value = event.email || '';
        document.getElementById('eventPhone').value = event.phone || '';
        document.getElementById('eventDocuments').value = event.documents || '';
        document.getElementById('eventDescription').value = event.description || '';

        const modal = new bootstrap.Modal(document.getElementById('addEventModal'));
        modal.show();
    }

    deleteEvent(eventId) {
        this.events = this.events.filter(e => e.id !== eventId);
        this.myEvents = this.myEvents.filter(e => e.id !== eventId);
        this.saveToStorage();
        this.renderEvents();
        this.updateRegionCounts();
        this.showToast('Event deleted', 'info');
    }

    resetEventForm() {
        document.getElementById('modalTitle').textContent = 'Add New Event';
        document.getElementById('eventForm').reset();
        document.getElementById('eventId').value = '';
    }

    // AI Insights
    generateInsights() {
        const container = document.getElementById('insightsContainer');
        const recsContainer = document.getElementById('recommendationsContainer');

        const today = APP_UTILS.startOfLocalDay(new Date());

        const upcomingEvents = this.events.filter(e => {
            const d = APP_UTILS.parseDateLocal(e.date);
            return d && d >= today;
        });
        const totalEvents = upcomingEvents.length;
        const premiumEvents = upcomingEvents.filter(e => e.benefits.hotel && e.benefits.airfare).length;
        const indiaEvents = upcomingEvents.filter(e => e.country === 'India').length;

        const countries = [...new Set(upcomingEvents.map(e => e.country).filter(Boolean))];
        const esc = APP_UTILS.escapeHtml;

        const topCountry = this.getTopCountry();

        const avgEventsPerMonth = this.getAvgEventsPerMonth();

        container.innerHTML = `
            <div class="col-md-4">
                <div class="insight-card" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);">
                    <h5><i class="bi bi-calendar-check"></i> Upcoming Events</h5>
                    <div class="insight-value">${totalEvents}</div>
                    <p class="mb-0">Across ${countries.length} countries</p>
                </div>
            </div>
            <div class="col-md-4">
                <div class="insight-card" style="background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%);">
                    <h5><i class="bi bi-star-fill"></i> Premium Events</h5>
                    <div class="insight-value">${premiumEvents}</div>
                    <p class="mb-0">${totalEvents > 0 ? Math.round(premiumEvents / totalEvents * 100) : 0}% offer both benefits</p>
                </div>
            </div>
            <div class="col-md-4">
                <div class="insight-card" style="background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%);">
                    <h5><i class="bi bi-flag"></i> India Events</h5>
                    <div class="insight-value">${indiaEvents}</div>
                    <p class="mb-0">Upcoming in India</p>
                </div>
            </div>
            <div class="col-md-4">
                <div class="insight-card" style="background: linear-gradient(135deg, #43e97b 0%, #38f9d7 100%);">
                    <h5><i class="bi bi-graph-up"></i> Top Country</h5>
                    <div class="insight-value" style="font-size: 1.5rem;">${esc(topCountry.name)}</div>
                    <p class="mb-0">${topCountry.count} events</p>
                </div>
            </div>
            <div class="col-md-4">
                <div class="insight-card" style="background: linear-gradient(135deg, #fa709a 0%, #fee140 100%);">
                    <h5><i class="bi bi-calendar3"></i> Monthly Average</h5>
                    <div class="insight-value">${avgEventsPerMonth.toFixed(1)}</div>
                    <p class="mb-0">Events per month</p>
                </div>
            </div>
            <div class="col-md-4">
                <div class="insight-card" style="background: linear-gradient(135deg, #30cfd0 0%, #330867 100%);">
                    <h5><i class="bi bi-bookmark-star"></i> Your Interest</h5>
                    <div class="insight-value">${this.myEvents.length}</div>
                    <p class="mb-0">Events tracked</p>
                </div>
            </div>
        `;

        const recommendations = this.getRecommendations();
        recsContainer.innerHTML = recommendations.map(rec => `
            <div class="col-md-6">
                <div class="recommendation-card">
                    <h6><i class="bi bi-lightbulb-fill text-warning"></i> ${esc(rec.title)}</h6>
                    <p class="mb-2">${esc(rec.description)}</p>
                    <span class="badge bg-primary">${esc(rec.category)}</span>
                </div>
            </div>
        `).join('');

        this.generateTrendsChart();
    }

    getTopCountry() {
        const today = APP_UTILS.startOfLocalDay(new Date());

        const upcomingEvents = this.events.filter(e => {
            const d = APP_UTILS.parseDateLocal(e.date);
            return d && d >= today;
        });
        const countryCount = {};

        upcomingEvents.forEach(e => {
            countryCount[e.country] = (countryCount[e.country] || 0) + 1;
        });

        let topCountry = { name: 'N/A', count: 0 };
        for (const [country, count] of Object.entries(countryCount)) {
            if (count > topCountry.count) {
                topCountry = { name: country, count };
            }
        }
        return topCountry;
    }

    getAvgEventsPerMonth() {
        const today = APP_UTILS.startOfLocalDay(new Date());

        const upcomingEvents = this.events.filter(e => {
            const d = APP_UTILS.parseDateLocal(e.date);
            return d && d >= today;
        });

        if (upcomingEvents.length === 0) return 0;

        const dates = upcomingEvents.map(e => APP_UTILS.parseDateLocal(e.date)).filter(Boolean);
        if (dates.length === 0) return 0;
        const maxDate = new Date(Math.max(...dates.map(d => d.getTime())));

        const months = (maxDate.getFullYear() - today.getFullYear()) * 12 +
            (maxDate.getMonth() - today.getMonth()) + 1;

        return upcomingEvents.length / (months || 1);
    }

    getRecommendations() {
        const recs = [];
        const today = APP_UTILS.startOfLocalDay(new Date());

        const upcomingEvents = this.events.filter(e => {
            const d = APP_UTILS.parseDateLocal(e.date);
            return d && d >= today;
        });

        const premiumEvents = upcomingEvents.filter(e =>
            e.benefits.hotel && e.benefits.airfare
        );

        if (premiumEvents.length > 0) {
            recs.push({
                title: 'Premium Opportunities Available',
                description: `${premiumEvents.length} events offer both hotel and airfare. These provide maximum value!`,
                category: 'High Priority'
            });
        }

        const urgentEvents = upcomingEvents.filter(e => {
            if (!e.deadline) return false;
            const daysUntil = APP_UTILS.daysUntil(e.deadline);
            return daysUntil !== null && daysUntil > 0 && daysUntil <= 30;
        });

        if (urgentEvents.length > 0) {
            recs.push({
                title: 'Urgent Application Deadlines',
                description: `${urgentEvents.length} events have deadlines within 30 days. Apply soon!`,
                category: 'Time Sensitive'
            });
        }

        const indiaUpcoming = upcomingEvents.filter(e => e.country === 'India');

        if (indiaUpcoming.length > 0) {
            recs.push({
                title: 'India Events',
                description: `${indiaUpcoming.length} upcoming events in India. No international travel needed!`,
                category: 'Local Opportunity'
            });
        }

        const countries = [...new Set(upcomingEvents.map(e => e.country).filter(Boolean))];
        if (countries.length > 5) {
            recs.push({
                title: 'Global Reach',
                description: `Events available in ${countries.length} countries. Consider expanding your network internationally!`,
                category: 'Strategy'
            });
        }

        if (recs.length === 0) {
            recs.push({
                title: 'Search for Events',
                description: 'Click "Search Online" to find the latest hosted buyer events.',
                category: 'Action Needed'
            });
        }

        return recs;
    }

    generateTrendsChart() {
        const ctx = document.getElementById('trendsChart');
        if (!ctx || typeof Chart === 'undefined') return;

        const today = APP_UTILS.startOfLocalDay(new Date());

        const upcomingEvents = this.events.filter(e => {
            const d = APP_UTILS.parseDateLocal(e.date);
            return d && d >= today;
        });

        const monthCounts = {};
        upcomingEvents.forEach(event => {
            const date = APP_UTILS.parseDateLocal(event.date);
            const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            monthCounts[key] = (monthCounts[key] || 0) + 1;
        });

        const sortedMonths = Object.keys(monthCounts).sort();
        const labels = sortedMonths.map(m => {
            const [year, month] = m.split('-');
            const date = new Date(year, month - 1);
            return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
        });
        const data = sortedMonths.map(m => monthCounts[m]);

        // Destroy existing chart if it exists
        if (window.trendsChartInstance) {
            window.trendsChartInstance.destroy();
        }

        window.trendsChartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Upcoming Events',
                    data: data,
                    borderColor: 'rgb(75, 192, 192)',
                    backgroundColor: 'rgba(75, 192, 192, 0.2)',
                    tension: 0.1,
                    fill: true
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: {
                        display: true
                    },
                    title: {
                        display: true,
                        text: 'Event Distribution Over Time'
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        ticks: {
                            stepSize: 1
                        }
                    }
                }
            }
        });
    }

    // Import/Export
    exportJSON() {
        const data = {
            events: this.events,
            myEvents: this.myEvents,
            exportedAt: new Date().toISOString(),
            version: '2.1.0',
            exportedBy: 'Santosh Phuyal - Hosted Buyer Event Finder'
        };

        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `hosted-buyer-events-${this.getTimestamp()}.json`;
        a.click();
        URL.revokeObjectURL(url);

        this.showToast('Data exported as JSON', 'success');
    }

    exportExcel() {
        const ws_data = [
            ['Event Name', 'Country', 'City', 'Date', 'Deadline', 'Industry', 'Organizer', 'Hotel', 'Airfare',
                'Website', 'Registration Link', 'Email', 'Phone', 'Documents', 'Status']
        ];

        this.events.forEach(event => {
            const myEvent = this.myEvents.find(e => e.id === event.id);
            ws_data.push([
                event.name,
                event.country,
                event.city,
                event.date,
                event.deadline || '',
                event.industry || '',
                event.organizer || '',
                event.benefits.hotel ? 'Yes' : 'No',
                event.benefits.airfare ? 'Yes' : 'No',
                event.website || '',
                event.registrationUrl || '',
                event.email || '',
                event.phone || '',
                event.documents || '',
                myEvent ? myEvent.status : 'Not interested'
            ]);
        });

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(ws_data);

        // Auto-size columns
        const max_width = ws_data.reduce((w, r) => Math.max(w, r.length), 10);
        ws['!cols'] = Array(max_width).fill({ wch: 15 });

        XLSX.utils.book_append_sheet(wb, ws, 'Events');

        XLSX.writeFile(wb, `hosted-buyer-events-${this.getTimestamp()}.xlsx`);
        this.showToast('Data exported as Excel', 'success');
    }

    /** Merge backup tracking records onto the current event ids, even across profiles. */
    mergeImportedMyEvents(items) {
        let skipped = 0;
        items.forEach(item => {
            const imported = APP_UTILS.normalizeEvent(item, this.generateId());
            if (!imported.name) { skipped++; return; }

            const key = this.eventKey(imported.name, imported.country);
            const canonical = this.events.find(event => event.id === imported.id) ||
                this.events.find(event => this.eventKey(event.name, event.country) === key);
            const canonicalId = canonical ? canonical.id : imported.id;
            const index = this.myEvents.findIndex(record =>
                record.id === canonicalId || this.eventKey(record.name, record.country) === key
            );
            const existing = index >= 0 ? this.myEvents[index] : null;
            const base = canonical || imported;
            const tracked = APP_UTILS.normalizeEvent({
                ...base,
                status: imported.status || (existing && existing.status) || 'interested',
                addedDate: (existing && existing.addedDate) || imported.addedDate || new Date().toISOString(),
                ...(imported.notes !== undefined
                    ? { notes: imported.notes }
                    : (existing && existing.notes !== undefined ? { notes: existing.notes } : {}))
            }, canonicalId);

            if (index > -1) this.myEvents[index] = tracked;
            else this.myEvents.push(tracked);
        });
        return skipped;
    }

    /** JSON import: validates the shape and MERGES (never replaces silently). */
    importJSON(e) {
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = '';

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = JSON.parse(event.target.result);

                let added = 0;
                let updated = 0;
                let skipped = 0;

                if (data.events !== undefined) {
                    if (!Array.isArray(data.events)) throw new Error('Invalid format: "events" must be an array');
                    data.events.forEach(item => {
                        const result = this.upsertEvent(item);
                        if (result === 'added') added++;
                        else if (result === 'updated') updated++;
                        else skipped++;
                    });
                }

                if (data.myEvents !== undefined) {
                    if (!Array.isArray(data.myEvents)) throw new Error('Invalid format: "myEvents" must be an array');
                    skipped += this.mergeImportedMyEvents(data.myEvents);
                }

                if (data.events === undefined && data.myEvents === undefined) {
                    throw new Error('Invalid format: no "events" or "myEvents" array found');
                }

                this.removePastEvents();
                this.saveToStorage();
                this.renderEvents();
                this.updateStats();
                this.updateRegionCounts();
                this.showToast(`Import complete: ${added} added, ${updated} updated${skipped ? `, ${skipped} skipped` : ''}`, 'success');
            } catch (error) {
                this.showToast('Error importing JSON file: ' + error.message, 'danger');
            }
        };
        reader.readAsText(file);
    }

    /** Import worksheet rows and preserve the exported tracking status. */
    importExcelRows(rows, date1904 = false) {
        let added = 0;
        let updated = 0;
        let skipped = 0;
        const validStatuses = new Set(['interested', 'applied', 'confirmed', 'completed', 'rejected']);

        rows.forEach(row => {
            const result = this.upsertEvent({
                name: row['Event Name'],
                country: row['Country'],
                city: row['City'],
                date: APP_UTILS.coerceExcelDateString(row['Date'], date1904),
                deadline: APP_UTILS.coerceExcelDateString(row['Deadline'], date1904),
                industry: row['Industry'] || '',
                organizer: row['Organizer'] || '',
                benefits: {
                    hotel: String(row['Hotel']).toLowerCase() === 'yes',
                    airfare: String(row['Airfare']).toLowerCase() === 'yes'
                },
                website: row['Website'] || '',
                registrationUrl: row['Registration Link'] || '',
                email: row['Email'] || '',
                phone: row['Phone'] || '',
                documents: row['Documents'] || '',
                source: 'import'
            });
            if (result === 'added') added++;
            else if (result === 'updated') updated++;
            else skipped++;

            const event = this.events.find(item =>
                this.eventKey(item.name, item.country) ===
                this.eventKey(row['Event Name'], APP_UTILS.normalizeCountryName(row['Country'])));
            if (!event) return;

            const trackedIndex = this.myEvents.findIndex(item => item.id === event.id);
            const status = String(row['Status'] || '').trim().toLowerCase();
            if (validStatuses.has(status)) {
                const existing = trackedIndex >= 0 ? this.myEvents[trackedIndex] : null;
                const trackedEvent = APP_UTILS.normalizeEvent({
                    ...event,
                    status,
                    addedDate: existing ? existing.addedDate : new Date().toISOString()
                }, event.id);
                if (trackedIndex >= 0) this.myEvents[trackedIndex] = trackedEvent;
                else this.myEvents.push(trackedEvent);
            } else if (status === 'not interested' && trackedIndex >= 0) {
                this.myEvents.splice(trackedIndex, 1);
            }
        });

        return { added, updated, skipped };
    }

    /** Excel import: normalizes rows and skips duplicates instead of piling them up. */
    importExcel(e) {
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = '';

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = new Uint8Array(event.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const worksheet = workbook.Sheets[workbook.SheetNames[0]];
                const jsonData = XLSX.utils.sheet_to_json(worksheet);
                const date1904 = !!(workbook.Workbook && workbook.Workbook.WBProps && workbook.Workbook.WBProps.date1904);

                const { added, updated, skipped } = this.importExcelRows(jsonData, date1904);

                this.removePastEvents();
                this.saveToStorage();
                this.renderEvents();
                this.renderMyEvents();
                this.updateStats();
                this.updateRegionCounts();
                this.showToast(`Excel import complete: ${added} added, ${updated} updated${skipped ? `, ${skipped} skipped` : ''}`, 'success');
            } catch (error) {
                this.showToast('Error importing Excel file: ' + error.message, 'danger');
            }
        };
        reader.readAsArrayBuffer(file);
    }

    // Database Management
    clearPastEventsUI() {
        if (confirm('Are you sure you want to clear all past events?')) {
            const removed = this.removePastEvents();
            this.renderEvents();
            this.updateRegionCounts();
            this.showToast(`Removed ${removed} past events`, 'info');
        }
    }

    clearDatabase() {
        if (!confirm('Are you sure you want to clear all app data and preferences, including saved records, notes, budgets, portfolios, and reminder history? This cannot be undone!')) {
            return;
        }

        this.events = [];
        this.myEvents = [];

        const savedManager = typeof window !== 'undefined' ? window.savedManager : null;
        if (savedManager) {
            savedManager.savedRecords = [];
            savedManager.customEvents = [];
            savedManager.renderSavedRecords();
        }

        const featuresManager = typeof window !== 'undefined' ? window.featuresManager : null;
        if (featuresManager) {
            featuresManager.documentChecklists = {};
            featuresManager.budgets = {};
            featuresManager.roiData = {};
            featuresManager.portfolios = {};
            featuresManager.weatherCache = {};
            featuresManager.userPreferences = {
                passportCountry: 'India',
                industries: [],
                preferredRegions: []
            };
            featuresManager.loadUserPreferences();
        }

        // Notification permission belongs to the browser, but per-event delivery
        // markers are app data and should be cleared with the tracked records.
        try {
            if (typeof localStorage !== 'undefined') {
                for (let i = localStorage.length - 1; i >= 0; i--) {
                    const key = localStorage.key(i);
                    if (key && key.startsWith('hb-notified-')) localStorage.removeItem(key);
                }
                [
                    'hostedBuyerEvents', 'myEvents', 'lastUpdated',
                    'lastOnlineFetchAt', 'lastOnlineFetchStatus',
                    'savedRecords', 'customEvents', 'savedRecordsLastUpdate',
                    'featuresData', 'userPreferences',
                    'autoRefresh', 'searchMultipleSources', 'searchTimeout'
                ].forEach(key => localStorage.removeItem(key));
            }
        } catch (error) {
            console.warn('Could not clear app data from localStorage:', error);
        }

        const lastUpdated = document.getElementById('lastUpdated');
        if (lastUpdated) lastUpdated.textContent = 'Never';
        this.renderLastOnlineFetch();

        this.renderEvents();
        this.renderMyEvents();
        this.updateStats();
        this.updateRegionCounts();
        this.updateSettingsUI();
        this.showToast('All app data and preferences cleared', 'info');
    }

    /** Loads the built-in, clearly-labelled sample dataset (not a fake online search). */
    loadSampleData() {
        if (!confirm('Add the built-in sample dataset to your events? Sample records are labelled "Sample" and are illustrative only.')) {
            return;
        }

        const samples = (typeof getSampleEvents === 'function') ? getSampleEvents() : [];
        let added = 0;
        samples.forEach(sample => {
            const enriched = {
                ...sample,
                id: this.generateId(),
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            };
            if (this.upsertEvent(enriched) === 'added') added++;
        });

        this.removePastEvents();
        this.saveToStorage();
        this.renderEvents();
        this.updateRegionCounts();
        this.showToast(`Sample data loaded: ${added} new sample events added (labelled "Sample").`, 'success');
    }

    // Utility Functions
    generateId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return 'event_' + crypto.randomUUID().replace(/-/g, '').slice(0, 21);
        }
        return 'event_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11);
    }

    getTimestamp() {
        const now = new Date();
        return now.toISOString().replace(/[:.]/g, '-').substring(0, 19);
    }

    formatDate(dateString) {
        return APP_UTILS.formatDateLocal(dateString);
    }

    formatDateTime(dateString) {
        const date = new Date(dateString);
        if (isNaN(date.getTime())) return '';
        return date.toLocaleString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }

    getStatusColor(status) {
        const colors = {
            'interested': 'info',
            'applied': 'warning',
            'confirmed': 'success',
            'completed': 'secondary',
            'rejected': 'danger'
        };
        return colors[status] || 'secondary';
    }

    showToast(message, type = 'info') {
        let container = document.querySelector('.toast-container');
        if (!container) {
            container = document.createElement('div');
            container.className = 'toast-container';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `custom-toast alert alert-${type}`;
        toast.innerHTML = `
            <div class="d-flex align-items-center">
                <i class="bi bi-${type === 'success' ? 'check-circle' : type === 'danger' ? 'x-circle' : 'info-circle'} me-2"></i>
                <div>${APP_UTILS.escapeHtml(message)}</div>
            </div>
        `;

        container.appendChild(toast);

        setTimeout(() => {
            toast.remove();
        }, 4000);
    }
}

// Initialize App (browser only)
let app;
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        app = new HostedBuyerApp();
        window.app = app;
        app.init();
    });

    // Handle offline/online status
    window.addEventListener('online', () => {
        if (app) app.checkConnectionStatus();
    });

    window.addEventListener('offline', () => {
        if (app) app.checkConnectionStatus();
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = HostedBuyerApp;
}
