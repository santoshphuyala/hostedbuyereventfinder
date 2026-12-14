/**
 * Advanced Features Manager
 * Calendar Export, Document Checklist, Weather, Visa, Budget, ROI, Portfolio, AI Matcher
 * Designed by Santosh Phuyal
 */

const FEATURES_UTILS = (typeof module !== 'undefined' && module.exports)
    ? require('./utils.js')
    : (typeof window !== 'undefined' ? window : {});

class FeaturesManager {
    constructor() {
        this.documentChecklists = {};
        this.budgets = {};
        this.roiData = {};
        this.portfolios = {};
        this.userPreferences = {
            passportCountry: 'India',
            industries: [],
            preferredRegions: []
        };
        this.weatherCache = {};
    }

    init() {
        this.loadFromStorage();
        this.setupEventListeners();
        this.loadUserPreferences();
    }

    loadFromStorage() {
        try {
            const stored = localStorage.getItem('featuresData');
            if (stored) {
                const data = JSON.parse(stored);
                if (data && typeof data === 'object') {
                    this.documentChecklists = data.documentChecklists || {};
                    this.budgets = data.budgets || {};
                    this.roiData = data.roiData || {};
                    this.portfolios = data.portfolios || {};
                }
            }

            const prefs = localStorage.getItem('userPreferences');
            if (prefs) {
                const parsed = JSON.parse(prefs);
                if (parsed && typeof parsed === 'object') {
                    this.userPreferences = {
                        passportCountry: String(parsed.passportCountry || 'India'),
                        industries: Array.isArray(parsed.industries) ? parsed.industries.map(String) : [],
                        preferredRegions: Array.isArray(parsed.preferredRegions) ? parsed.preferredRegions.map(String) : []
                    };
                }
            }
        } catch (error) {
            console.warn('Ignoring corrupt features localStorage:', error);
        }
    }

    saveToStorage() {
        try {
            const data = {
                documentChecklists: this.documentChecklists,
                budgets: this.budgets,
                roiData: this.roiData,
                portfolios: this.portfolios
            };
            // Persist the small preferences record first so a quota failure on the
            // larger feature payload does not leave a newly-added photo untracked.
            localStorage.setItem('userPreferences', JSON.stringify(this.userPreferences));
            localStorage.setItem('featuresData', JSON.stringify(data));
            return true;
        } catch (error) {
            console.warn('Could not persist features data (storage may be full):', error);
            return false;
        }
    }

    setupEventListeners() {
        // Calendar export buttons
        document.addEventListener('click', (e) => {
            const btn = e.target.closest('.export-calendar-btn');
            if (btn) {
                e.preventDefault();
                this.exportToCalendar(btn.dataset.eventId);
            }
        });

        // Save user preferences
        const savePrefsBtn = document.getElementById('savePreferencesBtn');
        if (savePrefsBtn) {
            savePrefsBtn.addEventListener('click', () => this.saveUserPreferences());
        }
    }

    // ===== FEATURE 1: CALENDAR EXPORT =====
    /** Build a standards-compliant all-day event and optional deadline ICS file. */
    buildCalendarContent(event) {
        const esc = FEATURES_UTILS.escapeICS;
        const startDate = FEATURES_UTILS.icsDate(event.date);
        if (!startDate) return '';

        const nextDay = (dateString) => {
            const date = FEATURES_UTILS.parseDateLocal(dateString);
            if (!date) return '';
            date.setDate(date.getDate() + 1);
            return FEATURES_UTILS.icsDate(FEATURES_UTILS.toISODate(date));
        };
        const endDate = nextDay(event.date);
        const deadlineDate = event.deadline ? FEATURES_UTILS.icsDate(event.deadline) : '';
        const deadlineEndDate = deadlineDate ? nextDay(event.deadline) : '';
        const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
        const eventBlock = (summary, description, start, end, alarmDays, url = '') =>
            `BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${start}\r\nDTEND;VALUE=DATE:${end}\r\nDTSTAMP:${dtStamp}\r\nSUMMARY:${esc(summary)}\r\nDESCRIPTION:${esc(description)}\r\nLOCATION:${esc(event.city)}${event.city && event.country ? ', ' : ''}${esc(event.country)}\r\n${url ? `URL:${esc(url)}\r\n` : ''}STATUS:CONFIRMED\r\nSEQUENCE:0\r\nBEGIN:VALARM\r\nTRIGGER:-P${alarmDays}D\r\nDESCRIPTION:${esc(summary)}\r\nACTION:DISPLAY\r\nEND:VALARM\r\nEND:VEVENT`;

        const blocks = [eventBlock(
            event.name,
            `${event.description || 'Hosted Buyer Event'}\n\nOrganizer: ${event.organizer || 'N/A'}\n\nBenefits: ${event.benefits.hotel ? 'Hotel ' : ''}${event.benefits.airfare ? 'Airfare' : ''}\n\nWebsite: ${event.website || 'N/A'}\n\nRegistration: ${event.registrationUrl || 'N/A'}`,
            startDate,
            endDate,
            7,
            FEATURES_UTILS.safeUrl(event.website) || FEATURES_UTILS.safeUrl(event.registrationUrl)
        )];

        if (deadlineDate) {
            blocks.push(eventBlock(
                'Registration Deadline: ' + event.name,
                'Last day to register for ' + event.name,
                deadlineDate,
                deadlineEndDate,
                3
            ));
        }

        return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Hosted Buyer Event Finder//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nX-WR-CALNAME:${esc(event.name)}\r\n${blocks.join('\r\n')}\r\nEND:VCALENDAR`;
    }

    exportToCalendar(eventId) {
        const event = this.getEvent(eventId);
        if (!event) return;

        const content = this.buildCalendarContent(event);
        if (!content) {
            this.showToast('This event has no valid date to export.', 'warning');
            return;
        }
        this.downloadICS(content, event.name);
        this.showToast('📅 Calendar event created! Open with your calendar app.', 'success');
    }

    downloadICS(content, filename) {
        const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${String(filename).replace(/[^a-z0-9]/gi, '_').slice(0, 60)}.ics`;
        a.click();
        URL.revokeObjectURL(url);
    }

    // ===== FEATURE 2: DOCUMENT CHECKLIST =====
    openDocumentChecklist(eventId) {
        const event = this.getEvent(eventId);
        if (!event) return;

        // Initialize checklist if not exists
        if (!this.documentChecklists[eventId]) {
            const docs = event.documents ? event.documents.split(',').map(d => d.trim()).filter(Boolean) : [
                'Passport Copy',
                'Business Card',
                'Company Profile',
                'Registration Form',
                'Visa (if required)'
            ];

            this.documentChecklists[eventId] = docs.map(doc => ({
                name: doc,
                status: 'pending', // pending, ready, uploaded
                uploadedFile: null,
                notes: ''
            }));
        }

        this.renderDocumentChecklist(eventId, event);
    }

    renderDocumentChecklist(eventId, event) {
        const checklist = this.documentChecklists[eventId] || [];
        const total = checklist.length;
        const ready = checklist.filter(d => d.status === 'ready' || d.status === 'uploaded').length;
        const percentage = total > 0 ? Math.round((ready / total) * 100) : 0;
        const esc = FEATURES_UTILS.escapeHtml;

        const modal = document.getElementById('documentChecklistModal');
        document.getElementById('checklistEventName').textContent = event.name;

        const progressBar = `
            <div class="alert alert-info py-2">
                Files are not uploaded or stored by this app; choosing one records only its filename in this checklist.
            </div>
            <div class="mb-3">
                <div class="d-flex justify-content-between mb-1">
                    <span>Documents Ready: ${ready}/${total}</span>
                    <span>${percentage}%</span>
                </div>
                <div class="progress" style="height: 25px;">
                    <div class="progress-bar ${percentage === 100 ? 'bg-success' : 'bg-primary'}"
                         style="width: ${percentage}%">${percentage}%</div>
                </div>
            </div>
        `;

        const checklistHTML = checklist.map((doc, index) => `
            <div class="document-item mb-3 p-3 border rounded ${doc.status === 'ready' ? 'bg-light' : ''}">
                <div class="d-flex justify-content-between align-items-start">
                    <div class="flex-grow-1">
                        <div class="form-check">
                            <input class="form-check-input" type="checkbox"
                                   id="doc-${esc(eventId)}-${index}"
                                   ${doc.status === 'ready' || doc.status === 'uploaded' ? 'checked' : ''}
                                   onchange="featuresManager.toggleDocumentStatus('${esc(eventId)}', ${index})">
                            <label class="form-check-label" for="doc-${esc(eventId)}-${index}">
                                <strong>${esc(doc.name)}</strong>
                                ${doc.status === 'uploaded' ? '<span class="badge bg-success ms-2">Filename recorded</span>' : ''}
                            </label>
                        </div>
                        ${doc.notes ? `<small class="text-muted d-block mt-1">Note: ${esc(doc.notes)}</small>` : ''}
                    </div>
                    <div class="btn-group-vertical btn-group-sm ms-2">
                        <button class="btn btn-outline-primary" onclick="featuresManager.addDocumentNote('${esc(eventId)}', ${index})">
                            <i class="bi bi-pencil"></i> Note
                        </button>
                        <button class="btn btn-outline-success" onclick="featuresManager.uploadDocument('${esc(eventId)}', ${index})">
                            <i class="bi bi-file-earmark-text"></i> Record filename
                        </button>
                    </div>
                </div>
            </div>
        `).join('');

        document.getElementById('documentChecklistContent').innerHTML = progressBar + checklistHTML;

        const bsModal = new bootstrap.Modal(modal);
        bsModal.show();
    }

    toggleDocumentStatus(eventId, index) {
        const doc = this.documentChecklists[eventId] && this.documentChecklists[eventId][index];
        if (!doc) return;
        doc.status = doc.status === 'ready' ? 'pending' : 'ready';
        this.saveToStorage();

        const event = this.getEvent(eventId);
        this.renderDocumentChecklist(eventId, event);
    }

    addDocumentNote(eventId, index) {
        const doc = this.documentChecklists[eventId] && this.documentChecklists[eventId][index];
        if (!doc) return;
        const note = prompt(`Add note for "${doc.name}":`, doc.notes || '');
        if (note !== null) {
            doc.notes = note;
            this.saveToStorage();

            const event = this.getEvent(eventId);
            this.renderDocumentChecklist(eventId, event);
        }
    }

    uploadDocument(eventId, index) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.pdf,.jpg,.jpeg,.png,.doc,.docx';
        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file && this.documentChecklists[eventId] && this.documentChecklists[eventId][index]) {
                this.documentChecklists[eventId][index].status = 'uploaded';
                this.documentChecklists[eventId][index].uploadedFile = file.name;
                this.saveToStorage();

                const event = this.getEvent(eventId);
                this.renderDocumentChecklist(eventId, event);
                this.showToast(`Filename recorded: ${file.name}. The file contents were not saved.`, 'info');
            }
        };
        input.click();
    }

    // ===== FEATURE 6: WEATHER FORECAST (real data via Open-Meteo, no API key) =====
    showWeather(eventId) {
        const event = this.getEvent(eventId);
        if (!event) return;

        const modal = document.getElementById('weatherModal');
        document.getElementById('weatherEventName').textContent = `${event.name} - ${event.city || 'location TBA'}`;
        document.getElementById('weatherContent').innerHTML =
            '<div class="text-center py-4"><span class="spinner-border text-primary"></span><p class="mt-2 text-muted">Loading weather data...</p></div>';
        const bsModal = new bootstrap.Modal(modal);
        bsModal.show();

        this.fetchWeather(eventId);
    }

    async fetchWeather(eventId) {
        const event = this.getEvent(eventId);
        if (!event) return;

        const cacheKey = `${event.city}-${event.date}`;
        if (this.weatherCache[cacheKey]) {
            this.displayWeather(eventId, this.weatherCache[cacheKey]);
            return;
        }

        try {
            const weatherData = await this.fetchRealWeather(event.city, event.date);
            this.weatherCache[cacheKey] = weatherData;
            this.displayWeather(eventId, weatherData);
        } catch (error) {
            console.warn('Weather fetch failed, using labelled estimate:', error);
            const fallback = this.generateEstimateWeather(event.city, event.date);
            this.weatherCache[cacheKey] = fallback;
            this.displayWeather(eventId, fallback);
        }
    }

    /** Open-Meteo: free, keyless, CORS-enabled. Forecast when close, climatology when far. */
    async fetchRealWeather(city, date) {
        if (!city) throw new Error('No city');
        const target = FEATURES_UTILS.parseDateLocal(date) || FEATURES_UTILS.startOfLocalDay(new Date());
        const dayCountdown = Math.round((target - FEATURES_UTILS.startOfLocalDay(new Date())) / 86400000);

        const geoUrl = 'https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(city);
        const geo = await (await fetch(geoUrl)).json();
        const place = geo.results && geo.results[0];
        if (!place) throw new Error('City not found');

        const targetISO = FEATURES_UTILS.toISODate(target);
        const params = `latitude=${place.latitude}&longitude=${place.longitude}&timezone=auto`;

        if (dayCountdown >= 0 && dayCountdown <= 15) {
            // Real forecast within Open-Meteo's forecast horizon.
            const url = `https://api.open-meteo.com/v1/forecast?${params}&start_date=${targetISO}&end_date=${targetISO}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weathercode`;
            const data = await (await fetch(url)).json();
            const d = data.daily;
            return {
                temp: (d.temperature_2m_max[0] + d.temperature_2m_min[0]) / 2,
                high: d.temperature_2m_max[0],
                low: d.temperature_2m_min[0],
                precipitation: d.precipitation_probability_max ? d.precipitation_probability_max[0] : null,
                description: 'Forecast for ' + targetISO,
                humidity: null,
                icon: '🌤️',
                kind: 'forecast',
                sourceNote: 'Live forecast from Open-Meteo'
            };
        }

        // Far-away date: real climatology from the archive API (same dates, last 2 years).
        const year = target.getFullYear();
        const samples = [];
        for (const pastYear of [year - 1, year - 2]) {
            const start = FEATURES_UTILS.toISODate(new Date(pastYear, target.getMonth(), target.getDate()));
            const url = `https://archive-api.open-meteo.com/v1/archive?${params}&start_date=${start}&end_date=${start}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum`;
            try {
                const data = await (await fetch(url)).json();
                const d = data.daily;
                if (d && d.temperature_2m_max && d.temperature_2m_max[0] !== null) {
                    samples.push({
                        high: d.temperature_2m_max[0],
                        low: d.temperature_2m_min[0],
                        precip: d.precipitation_sum[0]
                    });
                }
            } catch (e) { /* one missing year is fine */ }
        }
        if (samples.length === 0) throw new Error('No archive data');

        const avg = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length;
        return {
            temp: avg(samples.map(s => (s.high + s.low) / 2)),
            high: avg(samples.map(s => s.high)),
            low: avg(samples.map(s => s.low)),
            precipitation: avg(samples.map(s => s.precip)),
            description: `Typical for ${target.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`,
            humidity: null,
            icon: '🌤️',
            kind: 'climatology',
            sourceNote: `Typical conditions based on recorded weather on this date in ${samples.length === 2 ? 'the last 2 years' : 'a recent year'} (Open-Meteo archive) - not a forecast`
        };
    }

    /** Clearly-labelled seasonal estimate used only when the network is unavailable. */
    generateEstimateWeather(city, date) {
        const month = (FEATURES_UTILS.parseDateLocal(date) || new Date()).getMonth();
        const seasons = {
            'New Delhi': { temp: [15, 20, 28, 35, 38, 35, 30, 28, 28, 25, 18, 15], desc: ['Clear', 'Sunny', 'Hot', 'Very Hot', 'Extreme Heat', 'Monsoon', 'Rainy', 'Humid', 'Pleasant', 'Cool', 'Cold', 'Cold'] },
            'Dubai': { temp: [20, 22, 26, 30, 35, 38, 40, 40, 36, 32, 26, 22], desc: ['Sunny', 'Sunny', 'Hot', 'Very Hot', 'Extreme', 'Extreme', 'Extreme', 'Extreme', 'Hot', 'Warm', 'Pleasant', 'Sunny'] },
            'Berlin': { temp: [2, 3, 8, 13, 18, 21, 23, 22, 18, 12, 7, 3], desc: ['Cold', 'Cold', 'Cool', 'Mild', 'Pleasant', 'Warm', 'Warm', 'Warm', 'Mild', 'Cool', 'Cold', 'Cold'] },
            'London': { temp: [5, 6, 9, 11, 15, 18, 20, 20, 17, 13, 9, 6], desc: ['Rainy', 'Rainy', 'Cloudy', 'Showers', 'Mild', 'Pleasant', 'Warm', 'Warm', 'Mild', 'Rainy', 'Rainy', 'Cold'] },
            'Singapore': { temp: [27, 28, 28, 29, 29, 29, 28, 28, 28, 28, 27, 27], desc: ['Humid', 'Humid', 'Humid', 'Hot', 'Hot', 'Hot', 'Hot', 'Hot', 'Humid', 'Humid', 'Humid', 'Humid'] }
        };

        const cityData = seasons[city] || { temp: [20, 20, 22, 24, 26, 28, 28, 28, 26, 24, 22, 20], desc: ['Pleasant', 'Pleasant', 'Mild', 'Warm', 'Warm', 'Hot', 'Hot', 'Hot', 'Warm', 'Mild', 'Pleasant', 'Pleasant'] };

        return {
            temp: cityData.temp[month] + (Math.random() * 4 - 2),
            description: cityData.desc[month],
            humidity: 50 + Math.random() * 30,
            icon: this.getWeatherIcon(cityData.desc[month]),
            kind: 'estimate',
            sourceNote: 'OFFLINE ESTIMATE - seasonal averages only, not live weather data'
        };
    }

    getWeatherIcon(desc) {
        const icons = {
            'Sunny': '☀️', 'Clear': '🌤️', 'Cloudy': '☁️', 'Rainy': '🌧️',
            'Hot': '🌡️', 'Cold': '❄️', 'Pleasant': '🌤️', 'Humid': '💧',
            'Monsoon': '⛈️', 'Showers': '🌦️'
        };
        return icons[desc] || '🌤️';
    }

    displayWeather(eventId, weather) {
        const esc = FEATURES_UTILS.escapeHtml;
        const weatherDiv = document.getElementById('weatherContent');
        if (weatherDiv) {
            weatherDiv.innerHTML = `
                <div class="weather-info text-center">
                    <div style="font-size: 3rem;">${weather.icon}</div>
                    <h3>${Math.round(weather.temp)}°C</h3>
                    <p class="mb-1">${esc(weather.description)}</p>
                    ${weather.high !== undefined ? `<p class="text-muted mb-1">High ${Math.round(weather.high)}°C / Low ${Math.round(weather.low)}°C</p>` : ''}
                    ${weather.humidity !== null && weather.humidity !== undefined ? `<p class="text-muted mb-1">💧 ${Math.round(weather.humidity)}% humidity</p>` : ''}
                    ${weather.precipitation !== null && weather.precipitation !== undefined ? `<p class="text-muted mb-1">🌧️ ${Math.round(weather.precipitation)}% expected precipitation</p>` : ''}
                    <small class="text-muted d-block mt-2">${esc(weather.sourceNote || '')}</small>
                </div>
            `;
        }
    }

    // ===== FEATURE 7: VISA REQUIREMENTS =====
    checkVisaRequirements(eventId) {
        const event = this.getEvent(eventId);
        if (!event) return;

        const visaInfo = this.getVisaInfo(this.userPreferences.passportCountry, event.country);
        const esc = FEATURES_UTILS.escapeHtml;

        const modal = document.getElementById('visaRequirementsModal');
        document.getElementById('visaEventName').textContent = event.name;
        document.getElementById('visaRequirementsContent').innerHTML = `
            <div class="row">
                <div class="col-md-6">
                    <h6>Your Passport</h6>
                    <p class="lead">${this.getCountryFlag(this.userPreferences.passportCountry)} ${esc(this.userPreferences.passportCountry)}</p>
                </div>
                <div class="col-md-6">
                    <h6>Event Country</h6>
                    <p class="lead">${this.getCountryFlag(event.country)} ${esc(event.country)}</p>
                </div>
            </div>

            <div class="alert ${visaInfo.required ? 'alert-warning' : 'alert-success'} mt-3">
                <h5>
                    ${visaInfo.required ? '⚠️ Visa Required' : '✅ No Visa Required'}
                </h5>
                <p class="mb-0">${esc(visaInfo.message)}</p>
            </div>

            ${visaInfo.required ? `
                <div class="visa-details mt-3">
                    <h6>Visa Details</h6>
                    <table class="table table-sm">
                        <tr>
                            <th>Visa Type:</th>
                            <td>${esc(visaInfo.type)}</td>
                        </tr>
                        <tr>
                            <th>Processing Time:</th>
                            <td>${esc(visaInfo.processingTime)}</td>
                        </tr>
                        <tr>
                            <th>Validity:</th>
                            <td>${esc(visaInfo.validity)}</td>
                        </tr>
                        <tr>
                            <th>Estimated Fee:</th>
                            <td>💰 ${esc(visaInfo.fee)}</td>
                        </tr>
                    </table>

                    <h6 class="mt-3">Required Documents</h6>
                    <ul>
                        ${(visaInfo.documents || []).map(doc => `<li>${esc(doc)}</li>`).join('')}
                    </ul>

                    ${FEATURES_UTILS.safeUrl(visaInfo.applyUrl) ? `
                        <a href="${esc(FEATURES_UTILS.safeUrl(visaInfo.applyUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
                            <i class="bi bi-link-45deg"></i> Apply for Visa
                        </a>
                    ` : ''}
                </div>
            ` : ''}
        `;

        const bsModal = new bootstrap.Modal(modal);
        bsModal.show();
    }

    getVisaInfo(fromCountry, toCountry) {
        // Simplified visa rules (expand with real data)
        const visaRules = {
            'India': {
                'Germany': { required: true, type: 'Schengen Business Visa', processingTime: '15-20 days', validity: '90 days', fee: '€80', documents: ['Passport (valid 6 months)', 'Invitation letter', 'Bank statements (3 months)', 'Travel insurance', 'Flight booking', 'Hotel booking'], applyUrl: 'https://visa.germany.info' },
                'UAE': { required: true, type: 'Business Visa', processingTime: '3-5 days', validity: '30 days', fee: 'AED 300', documents: ['Passport copy', 'Invitation letter', 'Company NOC', 'Photos'], applyUrl: 'https://smartservices.ica.gov.ae' },
                'UK': { required: true, type: 'Standard Visitor Visa', processingTime: '15 days', validity: '6 months', fee: '£100', documents: ['Passport', 'Invitation letter', 'Bank statements', 'Employment letter'], applyUrl: 'https://www.gov.uk/standard-visitor-visa' },
                'USA': { required: true, type: 'B-1 Business Visa', processingTime: '3-5 weeks', validity: '10 years', fee: '$160', documents: ['DS-160 form', 'Passport', 'Invitation letter', 'Interview appointment'], applyUrl: 'https://travel.state.gov' },
                'Singapore': { required: false, type: 'Visa-free', processingTime: 'N/A', validity: '30 days', fee: 'Free', documents: ['Valid passport'], applyUrl: '', message: 'Indian passport holders can enter Singapore visa-free for up to 30 days for tourism/business.' },
                'Thailand': { required: true, type: 'Visa on Arrival', processingTime: 'On arrival', validity: '15 days', fee: '2,000 THB', documents: ['Passport', 'Return ticket', 'Hotel booking'], applyUrl: '' },
                'Nepal': { required: false, type: 'Visa-free', processingTime: 'N/A', validity: 'Unlimited', fee: 'Free', documents: ['Valid ID'], applyUrl: '', message: 'Indian citizens do not require a visa for Nepal.' },
                'India': { required: false, type: 'N/A', processingTime: 'N/A', validity: 'N/A', fee: 'N/A', documents: [], applyUrl: '', message: 'No visa required for domestic events.' }
            }
        };

        const countryRules = visaRules[fromCountry] || {};
        const rule = countryRules[toCountry] || {
            required: true,
            type: 'Business Visa',
            processingTime: '10-15 days',
            validity: '30-90 days',
            fee: 'Varies',
            documents: ['Valid passport', 'Invitation letter', 'Hotel booking', 'Return ticket'],
            applyUrl: '',
            message: 'Please check with the embassy for specific visa requirements.'
        };

        if (!rule.message) {
            rule.message = rule.required
                ? `You will need a ${rule.type} to attend this event.`
                : 'You can enter without a visa.';
        }

        return rule;
    }

    // ===== FEATURE 8: BUDGET CALCULATOR =====
    openBudgetCalculator(eventId) {
        const event = this.getEvent(eventId);
        if (!event) return;

        // Initialize all editable cost values in USD. Non-USD visa fees are
        // shown separately in their native currency and are not added blindly.
        if (!this.budgets[eventId]) {
            const visaInfo = this.getVisaInfo(this.userPreferences.passportCountry, event.country);
            const visaFeeUSD = visaInfo.required ? this.parseFee(visaInfo.fee) : 0;

            this.budgets[eventId] = {
                currency: 'USD',
                visa: visaFeeUSD,
                insurance: 30,
                localTransport: 50,
                meals: 100,
                miscellaneous: 50,
                customItems: []
            };
        } else if (!this.budgets[eventId].currency) {
            // Older builds parsed the numeric part of any visa fee as dollars.
            // If the stored value is still exactly that generated default, reset
            // it so a EUR/AED/THB amount is not silently counted as USD.
            const visaInfo = this.getVisaInfo(this.userPreferences.passportCountry, event.country);
            const legacyAmount = String(visaInfo.fee || '').match(/[\d,]+/);
            if (visaInfo.required && !this.isUSDFee(visaInfo.fee) && legacyAmount &&
                Number(this.budgets[eventId].visa) === Number(legacyAmount[0].replace(/,/g, ''))) {
                this.budgets[eventId].visa = 0;
            }
            this.budgets[eventId].currency = 'USD';
            this.saveToStorage();
        }

        this.renderBudgetCalculator(eventId, event);
    }

    /** Whether a fee is explicitly denominated in US dollars. */
    isUSDFee(feeStr) {
        return /^\s*(?:\$|USD\b)/i.test(String(feeStr || ''));
    }

    /** Parse only explicitly USD-denominated fees; never strip other currency units. */
    parseFee(feeStr) {
        const match = String(feeStr || '').match(/^\s*(?:\$|USD\b)\s*([\d,]+(?:\.\d+)?)/i);
        return match ? parseFloat(match[1].replace(/,/g, '')) : 0;
    }

    budgetTotal(eventId) {
        const budget = this.budgets[eventId];
        if (!budget) return 0;
        return budget.visa + budget.insurance + budget.localTransport + budget.meals + budget.miscellaneous +
            budget.customItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    }

    renderBudgetCalculator(eventId, event) {
        const budget = this.budgets[eventId];
        if (!budget) return;
        const total = this.budgetTotal(eventId);
        const esc = FEATURES_UTILS.escapeHtml;
        const visaInfo = this.getVisaInfo(this.userPreferences.passportCountry, event.country);
        const visaFeeNote = visaInfo.required && !this.isUSDFee(visaInfo.fee)
            ? `<small class="form-text text-muted">Visa guidance lists ${esc(visaInfo.fee)}. No currency conversion is applied; enter the USD equivalent above if you want it included.</small>`
            : '';

        const modal = document.getElementById('budgetCalculatorModal');
        document.getElementById('budgetEventName').textContent = event.name;

        const budgetHTML = `
            <div class="mb-3">
                <h6>Complimentary (Covered by Organizer)</h6>
                <div class="bg-success bg-opacity-10 p-3 rounded">
                    ${event.benefits.hotel ? '<div>✅ Hotel Accommodation: <strong>FREE</strong></div>' : ''}
                    ${event.benefits.airfare ? '<div>✅ Return Airfare: <strong>FREE</strong></div>' : ''}
                    ${!event.benefits.hotel && !event.benefits.airfare ? '<div class="text-muted">No complimentary benefits recorded for this event.</div>' : ''}
                </div>
            </div>

            <div class="mb-3">
                <h6>Your Estimated Costs (USD)</h6>
                ${visaFeeNote}
                <table class="table table-sm">
                    <tr>
                        <td>Visa Fees (USD)</td>
                        <td>
                            <input type="number" class="form-control form-control-sm" value="${budget.visa}"
                                   onchange="featuresManager.updateBudgetItem('${esc(eventId)}', 'visa', this.value)">
                        </td>
                    </tr>
                    <tr>
                        <td>Travel Insurance</td>
                        <td>
                            <input type="number" class="form-control form-control-sm" value="${budget.insurance}"
                                   onchange="featuresManager.updateBudgetItem('${esc(eventId)}', 'insurance', this.value)">
                        </td>
                    </tr>
                    <tr>
                        <td>Local Transport</td>
                        <td>
                            <input type="number" class="form-control form-control-sm" value="${budget.localTransport}"
                                   onchange="featuresManager.updateBudgetItem('${esc(eventId)}', 'localTransport', this.value)">
                        </td>
                    </tr>
                    <tr>
                        <td>Meals (not covered)</td>
                        <td>
                            <input type="number" class="form-control form-control-sm" value="${budget.meals}"
                                   onchange="featuresManager.updateBudgetItem('${esc(eventId)}', 'meals', this.value)">
                        </td>
                    </tr>
                    <tr>
                        <td>Miscellaneous</td>
                        <td>
                            <input type="number" class="form-control form-control-sm" value="${budget.miscellaneous}"
                                   onchange="featuresManager.updateBudgetItem('${esc(eventId)}', 'miscellaneous', this.value)">
                        </td>
                    </tr>
                    ${budget.customItems.map((item, idx) => `
                        <tr>
                            <td>${esc(item.name)}</td>
                            <td class="d-flex gap-1">
                                <input type="number" class="form-control form-control-sm" value="${Number(item.amount) || 0}"
                                       onchange="featuresManager.updateCustomBudgetItem('${esc(eventId)}', ${idx}, this.value)">
                                <button class="btn btn-sm btn-danger" onclick="featuresManager.removeCustomBudgetItem('${esc(eventId)}', ${idx})">
                                    <i class="bi bi-trash"></i>
                                </button>
                            </td>
                        </tr>
                    `).join('')}
                </table>

                <button class="btn btn-sm btn-outline-primary" onclick="featuresManager.addCustomBudgetItem('${esc(eventId)}')">
                    <i class="bi bi-plus-circle"></i> Add Custom Item
                </button>
            </div>

            <div class="alert alert-primary">
                <h5 class="mb-0">💰 Total Estimated Budget: <strong>USD ${total}</strong></h5>
            </div>

            <div class="mt-3">
                <button class="btn btn-success" onclick="featuresManager.exportBudgetPDF('${esc(eventId)}')">
                    <i class="bi bi-file-pdf"></i> Export Budget PDF
                </button>
            </div>
        `;

        document.getElementById('budgetCalculatorContent').innerHTML = budgetHTML;

        const bsModal = new bootstrap.Modal(modal);
        bsModal.show();
    }

    updateBudgetItem(eventId, field, value) {
        if (!this.budgets[eventId]) return;
        this.budgets[eventId][field] = parseFloat(value) || 0;
        this.saveToStorage();

        const event = this.getEvent(eventId);
        this.renderBudgetCalculator(eventId, event);
    }

    addCustomBudgetItem(eventId) {
        if (!this.budgets[eventId]) return;
        const name = prompt('Item name:');
        if (name) {
            const amount = parseFloat(prompt('Amount (USD):')) || 0;
            this.budgets[eventId].customItems.push({ name: String(name).slice(0, 100), amount });
            this.saveToStorage();

            const event = this.getEvent(eventId);
            this.renderBudgetCalculator(eventId, event);
        }
    }

    updateCustomBudgetItem(eventId, index, value) {
        if (!this.budgets[eventId] || !this.budgets[eventId].customItems[index]) return;
        this.budgets[eventId].customItems[index].amount = parseFloat(value) || 0;
        this.saveToStorage();

        const event = this.getEvent(eventId);
        this.renderBudgetCalculator(eventId, event);
    }

    removeCustomBudgetItem(eventId, index) {
        if (!this.budgets[eventId]) return;
        this.budgets[eventId].customItems.splice(index, 1);
        this.saveToStorage();

        const event = this.getEvent(eventId);
        this.renderBudgetCalculator(eventId, event);
    }

    /** Real PDF export via jsPDF (loaded from CDN), with a CSV fallback. */
    exportBudgetPDF(eventId) {
        const event = this.getEvent(eventId);
        const budget = this.budgets[eventId];
        if (!event || !budget) {
            this.showToast('Open the budget calculator first.', 'warning');
            return;
        }

        const rows = [
            ['Visa Fees', budget.visa],
            ['Travel Insurance', budget.insurance],
            ['Local Transport', budget.localTransport],
            ['Meals (not covered)', budget.meals],
            ['Miscellaneous', budget.miscellaneous],
            ...budget.customItems.map(item => [item.name, Number(item.amount) || 0])
        ];
        const total = this.budgetTotal(eventId);

        if (typeof window.jspdf !== 'undefined' && window.jspdf.jsPDF) {
            const doc = new window.jspdf.jsPDF();
            doc.setFontSize(16);
            doc.text('Event Budget - ' + event.name, 14, 18);
            doc.setFontSize(10);
            doc.text(`${event.city || ''}${event.city && event.country ? ', ' : ''}${event.country || ''}  |  ${event.date || 'date TBA'}`, 14, 26);

            let y = 38;
            doc.setFont(undefined, 'bold');
            doc.text('Covered by organizer:', 14, y);
            doc.setFont(undefined, 'normal');
            y += 8;
            if (event.benefits.hotel) { doc.text('- Hotel accommodation: FREE', 18, y); y += 7; }
            if (event.benefits.airfare) { doc.text('- Return airfare: FREE', 18, y); y += 7; }
            if (!event.benefits.hotel && !event.benefits.airfare) { doc.text('- None recorded', 18, y); y += 7; }

            y += 6;
            doc.setFont(undefined, 'bold');
            doc.text('Your estimated costs (USD):', 14, y);
            doc.setFont(undefined, 'normal');
            y += 8;
            rows.forEach(([label, amount]) => {
                doc.text(String(label), 18, y);
                doc.text('USD ' + amount, 120, y);
                y += 7;
                if (y > 275) { doc.addPage(); y = 20; }
            });
            y += 6;
            doc.setFont(undefined, 'bold');
            doc.text('Total estimated budget: USD ' + total, 14, y);

            doc.save(`budget-${String(event.name).replace(/[^a-z0-9]/gi, '_').slice(0, 40)}.pdf`);
            this.showToast('📄 Budget PDF downloaded.', 'success');
        } else {
            // CSV fallback when the PDF library is unavailable
            const csv = ['Item,Amount (USD)']
                .concat(rows.map(([label, amount]) => `"${String(label).replace(/"/g, '""')}",${amount}`))
                .concat([`"TOTAL",${total}`])
                .join('\n');
            this.downloadTextFile(csv, `budget-${String(event.name).replace(/[^a-z0-9]/gi, '_').slice(0, 40)}.csv`, 'text/csv');
            this.showToast('PDF library unavailable - budget exported as CSV instead.', 'info');
        }
    }

    // ===== FEATURE 11: ROI TRACKER =====
    openROITracker(eventId) {
        const event = this.getEvent(eventId);
        if (!event) return;

        if (!this.roiData[eventId]) {
            this.roiData[eventId] = {
                contactsMade: 0,
                leadsGenerated: 0,
                meetingsScheduled: 0,
                dealsClosed: 0,
                revenueGenerated: 0,
                notes: ''
            };
        }

        this.renderROITracker(eventId, event);
    }

    renderROITracker(eventId, event) {
        const roi = this.roiData[eventId];
        if (!roi) return;
        const totalCost = this.budgetTotal(eventId);
        const roiPercentage = totalCost > 0 ? Math.round(((roi.revenueGenerated - totalCost) / totalCost) * 100) : 0;
        const esc = FEATURES_UTILS.escapeHtml;

        const modal = document.getElementById('roiTrackerModal');
        document.getElementById('roiEventName').textContent = event.name;

        const roiHTML = `
            <div class="row mb-3">
                <div class="col-md-3">
                    <label class="form-label">Contacts Made</label>
                    <input type="number" class="form-control" value="${roi.contactsMade}"
                           onchange="featuresManager.updateROI('${esc(eventId)}', 'contactsMade', this.value)">
                </div>
                <div class="col-md-3">
                    <label class="form-label">Leads Generated</label>
                    <input type="number" class="form-control" value="${roi.leadsGenerated}"
                           onchange="featuresManager.updateROI('${esc(eventId)}', 'leadsGenerated', this.value)">
                </div>
                <div class="col-md-3">
                    <label class="form-label">Meetings Scheduled</label>
                    <input type="number" class="form-control" value="${roi.meetingsScheduled}"
                           onchange="featuresManager.updateROI('${esc(eventId)}', 'meetingsScheduled', this.value)">
                </div>
                <div class="col-md-3">
                    <label class="form-label">Deals Closed</label>
                    <input type="number" class="form-control" value="${roi.dealsClosed}"
                           onchange="featuresManager.updateROI('${esc(eventId)}', 'dealsClosed', this.value)">
                </div>
            </div>

            <div class="mb-3">
                <label class="form-label">Revenue Generated (USD)</label>
                <input type="number" class="form-control" value="${roi.revenueGenerated}"
                       onchange="featuresManager.updateROI('${esc(eventId)}', 'revenueGenerated', this.value)">
            </div>

            <div class="mb-3">
                <label class="form-label">Notes</label>
                <textarea class="form-control" rows="3"
                          onchange="featuresManager.updateROI('${esc(eventId)}', 'notes', this.value)">${esc(roi.notes)}</textarea>
            </div>

            <div class="row">
                <div class="col-md-6">
                    <div class="alert alert-info">
                        <strong>Total Investment:</strong> USD ${totalCost}
                    </div>
                </div>
                <div class="col-md-6">
                    <div class="alert ${roiPercentage > 0 ? 'alert-success' : 'alert-danger'}">
                        <strong>ROI:</strong> ${roiPercentage > 0 ? '+' : ''}${roiPercentage}%
                    </div>
                </div>
            </div>

            ${roi.revenueGenerated > 0 ? `
                <div class="alert alert-success">
                    <h5>🎉 Success!</h5>
                    <p class="mb-0">You generated <strong>USD ${roi.revenueGenerated}</strong> from an investment of <strong>USD ${totalCost}</strong></p>
                    <p class="mb-0">Net Profit: <strong>USD ${roi.revenueGenerated - totalCost}</strong></p>
                </div>
            ` : ''}
        `;

        document.getElementById('roiTrackerContent').innerHTML = roiHTML;

        const bsModal = new bootstrap.Modal(modal);
        bsModal.show();
    }

    updateROI(eventId, field, value) {
        if (!this.roiData[eventId]) return;
        if (field === 'notes') {
            this.roiData[eventId][field] = String(value).slice(0, 4000);
        } else {
            this.roiData[eventId][field] = parseFloat(value) || 0;
        }
        this.saveToStorage();

        const event = this.getEvent(eventId);
        this.renderROITracker(eventId, event);
    }

    // ===== FEATURE 12: EVENT PORTFOLIO =====
    openEventPortfolio(eventId) {
        const event = this.getEvent(eventId);
        if (!event) return;

        if (!this.portfolios[eventId]) {
            this.portfolios[eventId] = {
                photos: [],
                notes: '',
                highlights: []
            };
        }

        this.renderEventPortfolio(eventId, event);
    }

    renderEventPortfolio(eventId, event) {
        const portfolio = this.portfolios[eventId];
        if (!portfolio) return;
        const esc = FEATURES_UTILS.escapeHtml;

        const modal = document.getElementById('eventPortfolioModal');
        document.getElementById('portfolioEventName').textContent = event.name;

        const portfolioHTML = `
            <div class="mb-3">
                <label class="btn btn-primary">
                    <i class="bi bi-camera"></i> Upload Photos
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple style="display: none;"
                           onchange="featuresManager.uploadPortfolioPhotos('${esc(eventId)}', this.files)">
                </label>
            </div>

            <div class="row g-2 mb-3">
                ${portfolio.photos.length > 0 ? portfolio.photos.map((photo, idx) => `
                    <div class="col-md-3 col-6">
                        <div class="portfolio-photo-item">
                            <img src="${esc(photo.url)}" class="img-fluid rounded" alt="Event photo">
                            <button class="btn btn-sm btn-danger position-absolute top-0 end-0 m-1"
                                    onclick="featuresManager.deletePortfolioPhoto('${esc(eventId)}', ${idx})">
                                <i class="bi bi-x"></i>
                            </button>
                        </div>
                    </div>
                `).join('') : '<p class="text-muted">No photos uploaded yet</p>'}
            </div>

            <div class="mb-3">
                <label class="form-label">Event Notes</label>
                <textarea class="form-control" rows="4"
                          onchange="featuresManager.updatePortfolioNotes('${esc(eventId)}', this.value)">${esc(portfolio.notes)}</textarea>
            </div>

            <div class="mb-3">
                <label class="form-label">Key Highlights</label>
                ${portfolio.highlights.map((h, idx) => `
                    <div class="input-group mb-2">
                        <input type="text" class="form-control" value="${esc(h)}" readonly>
                        <button class="btn btn-outline-danger" onclick="featuresManager.deleteHighlight('${esc(eventId)}', ${idx})">
                            <i class="bi bi-trash"></i>
                        </button>
                    </div>
                `).join('')}
                <button class="btn btn-sm btn-outline-primary" onclick="featuresManager.addHighlight('${esc(eventId)}')">
                    <i class="bi bi-plus-circle"></i> Add Highlight
                </button>
            </div>

            <div class="mt-3">
                <button class="btn btn-success" onclick="featuresManager.exportPortfolio('${esc(eventId)}')">
                    <i class="bi bi-file-pdf"></i> Export Portfolio PDF
                </button>
            </div>
        `;

        document.getElementById('eventPortfolioContent').innerHTML = portfolioHTML;

        const bsModal = new bootstrap.Modal(modal);
        bsModal.show();
    }

    canStorePortfolioPhoto(dataUrl) {
        const existingLength = Object.values(this.portfolios).reduce((total, portfolio) =>
            total + (Array.isArray(portfolio.photos) ? portfolio.photos.reduce((sum, photo) =>
                sum + String(photo.url || '').length, 0) : 0), 0);
        // Keep base64 photo data below 2 MiB, leaving room in localStorage for
        // the rest of the app's feature state and other saved records.
        return existingLength + String(dataUrl || '').length <= 2 * 1024 * 1024;
    }

    uploadPortfolioPhotos(eventId, files) {
        if (!this.portfolios[eventId]) return;
        const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
        const maxFileSize = 1024 * 1024;

        for (const file of files) {
            if (!allowedTypes.has(file.type) || file.size > maxFileSize) {
                this.showToast('Choose a PNG, JPEG, or WebP image under 1 MiB.', 'warning');
                continue;
            }

            const reader = new FileReader();
            reader.onload = (e) => {
                const dataUrl = String(e.target.result || '');
                if (!this.canStorePortfolioPhoto(dataUrl)) {
                    this.showToast('Portfolio photo storage limit reached. Delete photos before adding more.', 'warning');
                    return;
                }

                const photo = {
                    url: dataUrl,
                    name: file.name,
                    uploadedAt: new Date().toISOString()
                };
                this.portfolios[eventId].photos.push(photo);
                if (!this.saveToStorage()) {
                    const index = this.portfolios[eventId].photos.indexOf(photo);
                    if (index >= 0) this.portfolios[eventId].photos.splice(index, 1);
                    this.showToast('Could not save this photo; browser storage is full.', 'warning');
                }

                const event = this.getEvent(eventId);
                this.renderEventPortfolio(eventId, event);
            };
            reader.onerror = () => this.showToast('Could not read the selected photo.', 'warning');
            reader.readAsDataURL(file);
        }
    }

    deletePortfolioPhoto(eventId, index) {
        if (!this.portfolios[eventId]) return;
        if (confirm('Delete this photo?')) {
            this.portfolios[eventId].photos.splice(index, 1);
            this.saveToStorage();

            const event = this.getEvent(eventId);
            this.renderEventPortfolio(eventId, event);
        }
    }

    updatePortfolioNotes(eventId, notes) {
        if (!this.portfolios[eventId]) return;
        this.portfolios[eventId].notes = String(notes).slice(0, 8000);
        this.saveToStorage();
    }

    addHighlight(eventId) {
        if (!this.portfolios[eventId]) return;
        const highlight = prompt('Add a highlight:');
        if (highlight) {
            this.portfolios[eventId].highlights.push(String(highlight).slice(0, 300));
            this.saveToStorage();

            const event = this.getEvent(eventId);
            this.renderEventPortfolio(eventId, event);
        }
    }

    deleteHighlight(eventId, index) {
        if (!this.portfolios[eventId]) return;
        this.portfolios[eventId].highlights.splice(index, 1);
        this.saveToStorage();

        const event = this.getEvent(eventId);
        this.renderEventPortfolio(eventId, event);
    }

    /** Real PDF export via jsPDF (photos + notes + highlights), with a fallback. */
    exportPortfolio(eventId) {
        const event = this.getEvent(eventId);
        const portfolio = this.portfolios[eventId];
        if (!event || !portfolio) {
            this.showToast('Open the event portfolio first.', 'warning');
            return;
        }

        if (typeof window.jspdf !== 'undefined' && window.jspdf.jsPDF) {
            const doc = new window.jspdf.jsPDF();
            doc.setFontSize(16);
            doc.text('Event Portfolio - ' + event.name, 14, 18);
            doc.setFontSize(10);
            doc.text(`${event.city || ''}${event.city && event.country ? ', ' : ''}${event.country || ''}  |  ${event.date || 'date TBA'}`, 14, 26);

            let y = 38;
            if (portfolio.highlights.length > 0) {
                doc.setFont(undefined, 'bold');
                doc.text('Key highlights:', 14, y);
                doc.setFont(undefined, 'normal');
                y += 8;
                portfolio.highlights.forEach(h => {
                    doc.text('- ' + h, 18, y);
                    y += 7;
                });
            }
            if (portfolio.notes) {
                y += 4;
                doc.setFont(undefined, 'bold');
                doc.text('Notes:', 14, y);
                doc.setFont(undefined, 'normal');
                y += 8;
                doc.splitTextToSize(portfolio.notes, 180).forEach(line => {
                    doc.text(line, 18, y);
                    y += 7;
                    if (y > 275) { doc.addPage(); y = 20; }
                });
            }

            portfolio.photos.forEach(photo => {
                try {
                    doc.addPage();
                    doc.setFontSize(11);
                    doc.text(photo.name || 'Photo', 14, 18);
                    if (String(photo.url).startsWith('data:image')) {
                        const fmt = photo.url.startsWith('data:image/png') ? 'PNG' : 'JPEG';
                        doc.addImage(photo.url, fmt, 14, 24, 182, 120);
                    }
                } catch (e) { /* skip unloadable images */ }
            });

            doc.save(`portfolio-${String(event.name).replace(/[^a-z0-9]/gi, '_').slice(0, 40)}.pdf`);
            this.showToast('📄 Portfolio PDF downloaded.', 'success');
        } else {
            this.showToast('PDF library unavailable - cannot export the portfolio.', 'warning');
        }
    }

    downloadTextFile(content, filename, mime) {
        const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    // ===== FEATURE 13: AI EVENT MATCHER =====
    getAIRecommendations() {
        const allEvents = (typeof window !== 'undefined' && window.app) ? window.app.events : [];
        const myEvents = (typeof window !== 'undefined' && window.app) ? window.app.myEvents : [];

        // Simple scoring algorithm
        const scored = allEvents.map(event => {
            let score = 0;

            // Premium events get higher score
            if (event.benefits.hotel && event.benefits.airfare) score += 30;

            // Match user industries
            if (this.userPreferences.industries.includes(event.industry)) score += 25;

            // Match preferred regions
            if (this.userPreferences.preferredRegions.includes(event.country)) score += 20;

            // Events with upcoming deadlines get priority
            if (event.deadline) {
                const daysToDeadline = FEATURES_UTILS.daysUntil(event.deadline);
                if (daysToDeadline !== null && daysToDeadline > 0 && daysToDeadline <= 30) score += 15;
            }

            // Similar to previously attended events
            const similarAttended = myEvents.filter(me =>
                me.industry === event.industry || me.country === event.country
            ).length;
            score += similarAttended * 5;

            // Recently added events
            const daysSinceAdded = event.createdAt ?
                Math.ceil((new Date() - new Date(event.createdAt)) / (1000 * 60 * 60 * 24)) : 999;
            if (daysSinceAdded <= 7) score += 10;

            return { ...event, aiScore: score };
        });

        // Sort by score and return top 5
        return scored.sort((a, b) => b.aiScore - a.aiScore).slice(0, 5);
    }

    renderAIRecommendations() {
        const recommendations = this.getAIRecommendations();
        const container = document.getElementById('aiRecommendations');

        if (!container) return;

        const esc = FEATURES_UTILS.escapeHtml;

        if (recommendations.length === 0) {
            container.innerHTML = '<p class="text-muted">No recommendations available. Search for events first.</p>';
            return;
        }

        container.innerHTML = recommendations.map(event => `
            <div class="recommendation-card mb-3 p-3 border rounded">
                <div class="d-flex justify-content-between align-items-start">
                    <div>
                        <h6>${esc(event.name)}</h6>
                        <small class="text-muted">
                            <i class="bi bi-geo-alt"></i> ${esc(event.city)}${event.city && event.country ? ', ' : ''}${esc(event.country)} |
                            <i class="bi bi-calendar"></i> ${this.formatDate(event.date)}
                        </small>
                        <div class="mt-2">
                            ${event.benefits.hotel ? '<span class="badge bg-info me-1">Hotel</span>' : ''}
                            ${event.benefits.airfare ? '<span class="badge bg-success">Airfare</span>' : ''}
                        </div>
                    </div>
                    <div class="text-end">
                        <div class="badge bg-primary">
                            ${event.aiScore}% Match
                        </div>
                    </div>
                </div>
                <div class="mt-2">
                    <button class="btn btn-sm btn-primary" onclick="app.showEventDetails('${esc(event.id)}')">
                        <i class="bi bi-eye"></i> View
                    </button>
                    <button class="btn btn-sm btn-success" onclick="app.markInterested('${esc(event.id)}')">
                        <i class="bi bi-star"></i> Save
                    </button>
                </div>
            </div>
        `).join('');
    }

    saveUserPreferences() {
        const passportSelect = document.getElementById('userPassportCountry');
        const passport = passportSelect ? passportSelect.value : 'India';
        const industries = Array.from(document.querySelectorAll('input[name="userIndustries"]:checked'))
            .map(cb => cb.value);
        const regions = Array.from(document.querySelectorAll('input[name="userRegions"]:checked'))
            .map(cb => cb.value);

        this.userPreferences = {
            passportCountry: passport,
            industries: industries,
            preferredRegions: regions
        };

        this.saveToStorage();
        this.showToast('✅ Preferences saved! AI recommendations updated.', 'success');
        this.renderAIRecommendations();
    }

    loadUserPreferences() {
        const passportSelect = document.getElementById('userPassportCountry');
        if (passportSelect) {
            passportSelect.value = this.userPreferences.passportCountry;
        }

        document.querySelectorAll('input[name="userIndustries"]').forEach(checkbox => {
            checkbox.checked = this.userPreferences.industries.includes(checkbox.value);
        });
        document.querySelectorAll('input[name="userRegions"]').forEach(checkbox => {
            checkbox.checked = this.userPreferences.preferredRegions.includes(checkbox.value);
        });
    }

    // Utility functions
    getEvent(eventId) {
        if (typeof window === 'undefined') return null;
        if (window.app && Array.isArray(window.app.events)) {
            const fromApp = window.app.events.find(e => e.id === eventId);
            if (fromApp) return fromApp;
        }
        const saved = window.savedManager && Array.isArray(window.savedManager.savedRecords)
            ? window.savedManager.savedRecords
            : [];
        return saved.find(e => e.id === eventId) || null;
    }

    getCountryFlag(country) {
        const flags = {
            'India': '🇮🇳', 'UAE': '🇦🇪', 'USA': '🇺🇸', 'UK': '🇬🇧',
            'Germany': '🇩🇪', 'Singapore': '🇸🇬', 'China': '🇨🇳',
            'Thailand': '🇹🇭', 'Japan': '🇯🇵', 'France': '🇫🇷',
            'Spain': '🇪🇸', 'Italy': '🇮🇹', 'Nepal': '🇳🇵',
            'Sri Lanka': '🇱🇰', 'Bangladesh': '🇧🇩'
        };
        return flags[country] || '🌍';
    }

    formatDate(dateString) {
        return FEATURES_UTILS.formatDateLocal(dateString);
    }

    showToast(message, type = 'info') {
        if (typeof window !== 'undefined' && window.app && window.app.showToast) {
            window.app.showToast(message, type);
        } else {
            alert(message);
        }
    }
}

// Initialize (browser only)
let featuresManager;
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        featuresManager = new FeaturesManager();
        window.featuresManager = featuresManager;
        featuresManager.init();
    });
}

if (typeof window !== 'undefined') {
    window.FeaturesManager = FeaturesManager;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = FeaturesManager;
}
