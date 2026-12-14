/**
 * Saved Records Manager
 * Manages saved events with CRUD, Import/Export, and Reminders
 * Designed by Santosh Phuyal
 */

const SAVED_UTILS = (typeof module !== 'undefined' && module.exports)
    ? require('./utils.js')
    : (typeof window !== 'undefined' ? window : {});

class SavedRecordsManager {
    constructor() {
        this.savedRecords = [];
        this.customEvents = []; // User-submitted events for improving search
    }

    init() {
        this.loadFromStorage();
        this.setupEventListeners();
    }

    loadFromStorage() {
        this.savedRecords = this.readStorageList('savedRecords');
        this.customEvents = this.readStorageList('customEvents');
    }

    readStorageList(key) {
        try {
            const stored = localStorage.getItem(key);
            if (!stored) return [];
            const parsed = JSON.parse(stored);
            if (!Array.isArray(parsed)) return [];
            return parsed
                .filter(item => item && typeof item === 'object')
                .map(item => this.normalizeRecord(item))
                .filter(item => item.name);
        } catch (error) {
            console.warn('Ignoring corrupt localStorage entry:', key, error);
            return [];
        }
    }

    normalizeRecord(raw) {
        const record = SAVED_UTILS.normalizeEvent(raw, this.generateId());
        return {
            ...record,
            id: SAVED_UTILS.sanitizeId(record.id) || this.generateId(),
            organizer: record.organizer || 'N/A',
            savedAt: raw && raw.savedAt ? String(raw.savedAt) : new Date().toISOString(),
            notes: raw && raw.notes !== undefined ? String(raw.notes).slice(0, 4000) : ''
        };
    }

    saveToStorage() {
        try {
            localStorage.setItem('savedRecords', JSON.stringify(this.savedRecords));
            localStorage.setItem('customEvents', JSON.stringify(this.customEvents));
            localStorage.setItem('savedRecordsLastUpdate', new Date().toISOString());
        } catch (error) {
            this.showToast('Could not save to local storage (storage may be full).', 'warning');
        }
    }

    setupEventListeners() {
        // Save All button
        const saveAllBtn = document.getElementById('saveAllBtn');
        if (saveAllBtn) {
            saveAllBtn.addEventListener('click', () => this.saveAllCurrentEvents());
        }

        // Export Saved Records
        const exportSavedJSON = document.getElementById('exportSavedJSON');
        if (exportSavedJSON) {
            exportSavedJSON.addEventListener('click', () => this.exportJSON());
        }

        const exportSavedExcel = document.getElementById('exportSavedExcel');
        if (exportSavedExcel) {
            exportSavedExcel.addEventListener('click', () => this.exportExcel());
        }

        // Import Saved Records
        const importSavedJSON = document.getElementById('importSavedJSON');
        if (importSavedJSON) {
            importSavedJSON.addEventListener('change', (e) => this.importJSON(e));
        }

        const importSavedExcel = document.getElementById('importSavedExcel');
        if (importSavedExcel) {
            importSavedExcel.addEventListener('change', (e) => this.importExcel(e));
        }

        // Custom Event Submit
        const submitCustomEventBtn = document.getElementById('submitCustomEventBtn');
        if (submitCustomEventBtn) {
            submitCustomEventBtn.addEventListener('click', () => this.submitCustomEvent());
        }

        // Sort functionality
        document.querySelectorAll('.sortable-header').forEach(header => {
            header.addEventListener('click', () => {
                const sortBy = header.dataset.sort;
                this.sortRecords(sortBy);
            });
        });

        // Search within saved records
        const searchSaved = document.getElementById('searchSavedRecords');
        if (searchSaved) {
            searchSaved.addEventListener('keyup', () => this.filterSavedRecords());
        }
    }

    /**
     * Save all currently displayed events
     */
    saveAllCurrentEvents() {
        if (!window.app) {
            this.showToast('App not initialized', 'danger');
            return;
        }

        const currentEvents = window.app.getFilteredEvents();

        if (currentEvents.length === 0) {
            this.showToast('No events to save. Please search for events first.', 'warning');
            return;
        }

        let newCount = 0;
        currentEvents.forEach(event => {
            if (this.addRecord(event)) {
                newCount++;
            }
        });

        this.saveToStorage();
        this.renderSavedRecords();

        if (newCount > 0) {
            this.showToast(`Saved ${newCount} new events! (${currentEvents.length - newCount} duplicates skipped)`, 'success');
        } else {
            this.showToast('All events were already saved.', 'info');
        }
    }

    /**
     * Add a single record (checks for duplicates)
     */
    addRecord(event) {
        const record = this.normalizeRecord({
            ...event,
            savedAt: new Date().toISOString(),
            notes: ''
        });

        if (!record.name) return false;

        // Check for duplicates (stable key: name + country)
        const exists = this.savedRecords.some(existing =>
            existing.name === record.name && existing.country === record.country
        );

        if (exists) {
            return false; // Duplicate, not added
        }

        this.savedRecords.push(record);
        return true; // Added successfully
    }

    /**
     * Update a record
     */
    updateRecord(id, updatedData) {
        const index = this.savedRecords.findIndex(r => r.id === id);
        if (index > -1) {
            this.savedRecords[index] = this.normalizeRecord({ ...this.savedRecords[index], ...updatedData });
            this.saveToStorage();
            this.renderSavedRecords();
            this.showToast('Record updated successfully', 'success');
        }
    }

    /**
     * Delete a record
     */
    deleteRecord(id) {
        if (confirm('Are you sure you want to delete this saved record?')) {
            this.savedRecords = this.savedRecords.filter(r => r.id !== id);
            this.saveToStorage();
            this.renderSavedRecords();
            this.showToast('Record deleted', 'info');
        }
    }

    /**
     * Render saved records in table format
     */
    renderSavedRecords() {
        const container = document.getElementById('savedRecordsTable');
        if (!container) return;

        const tbody = container.querySelector('tbody');
        if (!tbody) return;

        const esc = SAVED_UTILS.escapeHtml;
        const url = SAVED_UTILS.safeUrl;

        if (this.savedRecords.length === 0) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="10" class="text-center py-5">
                        <i class="bi bi-inbox" style="font-size: 3rem; opacity: 0.3;"></i>
                        <p class="mt-3 text-muted">No saved records yet. Search for events and click "Save All".</p>
                    </td>
                </tr>
            `;
            document.getElementById('savedRecordsCount').textContent = '0';
            this.updateDeadlineStats();
            return;
        }

        const today = SAVED_UTILS.startOfLocalDay(new Date());

        tbody.innerHTML = this.savedRecords.map((record, index) => {
            const daysUntilEvent = SAVED_UTILS.daysUntil(record.date);
            const daysUntilDeadline = record.deadline ? SAVED_UTILS.daysUntil(record.deadline) : null;
            const isPast = daysUntilEvent === null || daysUntilEvent < 0;

            // Determine deadline urgency
            let deadlineClass = '';
            let deadlineIcon = '';
            let deadlineText = '';

            if (record.deadline && daysUntilDeadline !== null) {
                if (daysUntilDeadline < 0) {
                    deadlineClass = 'text-muted';
                    deadlineIcon = '<i class="bi bi-x-circle"></i>';
                    deadlineText = 'Expired';
                } else if (daysUntilDeadline <= 3) {
                    deadlineClass = 'text-danger fw-bold';
                    deadlineIcon = '<i class="bi bi-exclamation-triangle-fill"></i>';
                    deadlineText = `${daysUntilDeadline} days left!`;
                } else if (daysUntilDeadline <= 7) {
                    deadlineClass = 'text-warning fw-bold';
                    deadlineIcon = '<i class="bi bi-clock-fill"></i>';
                    deadlineText = `${daysUntilDeadline} days left`;
                } else if (daysUntilDeadline <= 30) {
                    deadlineClass = 'text-info';
                    deadlineIcon = '<i class="bi bi-clock"></i>';
                    deadlineText = `${daysUntilDeadline} days left`;
                } else {
                    deadlineClass = 'text-secondary';
                    deadlineIcon = '<i class="bi bi-calendar"></i>';
                    deadlineText = this.formatDate(record.deadline);
                }
            }

            return `
                <tr class="saved-record-row ${isPast ? 'past-event' : ''}">
                    <td>${index + 1}</td>
                    <td>
                        <strong>${esc(record.name)}</strong>
                        <br>
                        <small class="text-muted">
                            <i class="bi bi-geo-alt"></i> ${esc(record.city)}${record.city && record.country ? ', ' : ''}${esc(record.country)}
                        </small>
                        ${record.industry ? `<br><span class="badge bg-secondary">${esc(record.industry)}</span>` : ''}
                    </td>
                    <td>
                        ${esc(record.organizer)}
                        ${url(record.organizerUrl) ? `<br><a href="${esc(url(record.organizerUrl))}" target="_blank" rel="noopener noreferrer" class="small"><i class="bi bi-link-45deg"></i> Website</a>` : ''}
                    </td>
                    <td>
                        ${url(record.website) ? `<a href="${esc(url(record.website))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-info mb-1"><i class="bi bi-globe"></i> Website</a><br>` : ''}
                        ${url(record.registrationUrl) ? `<a href="${esc(url(record.registrationUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline-primary"><i class="bi bi-pencil-square"></i> Register</a>` : '<span class="text-muted">N/A</span>'}
                    </td>
                    <td>
                        <strong>${this.formatDate(record.date)}</strong>
                        <br>
                        <small class="${isPast ? 'text-muted' : 'text-primary'}">
                            ${isPast ? 'Past event' : `${daysUntilEvent} days away`}
                        </small>
                    </td>
                    <td class="${deadlineClass}">
                        ${record.deadline ? `
                            ${deadlineIcon}
                            <strong>${deadlineText}</strong>
                            <br>
                            <small>${this.formatDate(record.deadline)}</small>
                        ` : '<span class="text-muted">N/A</span>'}
                    </td>
                    <td>
                        ${record.benefits.hotel ? '<span class="badge bg-info me-1">Hotel</span>' : ''}
                        ${record.benefits.airfare ? '<span class="badge bg-success">Airfare</span>' : ''}
                    </td>
                    <td>
                        <small class="text-muted">${this.formatDateTime(record.savedAt)}</small>
                    </td>
                    <td>
                        <div class="btn-group-vertical btn-group-sm">
                            <button class="btn btn-outline-primary" onclick="savedManager.viewDetails('${esc(record.id)}')">
                                <i class="bi bi-eye"></i> View
                            </button>
                            <button class="btn btn-outline-warning" onclick="savedManager.editNotes('${esc(record.id)}')">
                                <i class="bi bi-pencil"></i> Notes
                            </button>
                            <button class="btn btn-outline-danger" onclick="savedManager.deleteRecord('${esc(record.id)}')">
                                <i class="bi bi-trash"></i> Delete
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');

        document.getElementById('savedRecordsCount').textContent = this.savedRecords.length;
        this.updateDeadlineStats();
    }

    /**
     * Update deadline statistics
     */
    updateDeadlineStats() {
        const urgentEl = document.getElementById('urgentDeadlines');
        const upcomingEl = document.getElementById('upcomingEventsCount');
        if (!urgentEl || !upcomingEl) return;

        const urgent = this.savedRecords.filter(r => {
            if (!r.deadline) return false;
            const days = SAVED_UTILS.daysUntil(r.deadline);
            return days !== null && days >= 0 && days <= 7;
        }).length;

        const upcoming = this.savedRecords.filter(r => {
            const days = SAVED_UTILS.daysUntil(r.date);
            return days !== null && days >= 0 && days <= 30;
        }).length;

        urgentEl.textContent = urgent;
        upcomingEl.textContent = upcoming;
    }

    /**
     * View details
     */
    viewDetails(id) {
        const record = this.savedRecords.find(r => r.id === id);
        if (!record) return;

        const esc = SAVED_UTILS.escapeHtml;
        const url = SAVED_UTILS.safeUrl;

        const modal = new bootstrap.Modal(document.getElementById('savedRecordDetailsModal'));
        document.getElementById('savedRecordDetailsContent').innerHTML = `
            <div class="row">
                <div class="col-md-6">
                    <h6><i class="bi bi-calendar-event"></i> Event Information</h6>
                    <p><strong>Name:</strong> ${esc(record.name)}</p>
                    <p><strong>Location:</strong> ${esc(record.city)}${record.city && record.country ? ', ' : ''}${esc(record.country)}</p>
                    <p><strong>Date:</strong> ${this.formatDate(record.date)}</p>
                    ${record.deadline ? `<p><strong>Deadline:</strong> ${this.formatDate(record.deadline)}</p>` : ''}
                    ${record.industry ? `<p><strong>Industry:</strong> ${esc(record.industry)}</p>` : ''}
                </div>
                <div class="col-md-6">
                    <h6><i class="bi bi-building"></i> Organizer</h6>
                    <p><strong>${esc(record.organizer)}</strong></p>
                    ${url(record.organizerUrl) ? `<p><a href="${esc(url(record.organizerUrl))}" target="_blank" rel="noopener noreferrer">Organizer Website</a></p>` : ''}
                    ${url(record.website) ? `<p><a href="${esc(url(record.website))}" target="_blank" rel="noopener noreferrer">Event Website</a></p>` : ''}
                    ${url(record.registrationUrl) ? `<p><a href="${esc(url(record.registrationUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Register Now</a></p>` : ''}
                </div>
                <div class="col-12 mt-3">
                    <h6><i class="bi bi-gift"></i> Benefits</h6>
                    <p>
                        ${record.benefits.hotel ? '<span class="badge bg-info me-1">Complimentary Hotel</span>' : ''}
                        ${record.benefits.airfare ? '<span class="badge bg-success">Complimentary Airfare</span>' : ''}
                        ${!record.benefits.hotel && !record.benefits.airfare ? '<span class="text-muted">None recorded</span>' : ''}
                    </p>
                </div>
                ${record.description ? `
                    <div class="col-12 mt-3">
                        <h6><i class="bi bi-info-circle"></i> Description</h6>
                        <p>${esc(record.description)}</p>
                    </div>
                ` : ''}
                ${record.documents ? `
                    <div class="col-12 mt-3">
                        <h6><i class="bi bi-file-text"></i> Required Documents</h6>
                        <ul>
                            ${record.documents.split(',').map(doc => `<li>${esc(doc.trim())}</li>`).join('')}
                        </ul>
                    </div>
                ` : ''}
                ${record.notes ? `
                    <div class="col-12 mt-3">
                        <h6><i class="bi bi-sticky"></i> Your Notes</h6>
                        <p class="bg-light p-3 rounded">${esc(record.notes)}</p>
                    </div>
                ` : ''}
                <div class="col-12 mt-3">
                    <small class="text-muted">Saved on: ${this.formatDateTime(record.savedAt)}</small>
                </div>
            </div>
        `;
        modal.show();
    }

    /**
     * Edit notes
     */
    editNotes(id) {
        const record = this.savedRecords.find(r => r.id === id);
        if (!record) return;

        const notes = prompt('Add notes for this event:', record.notes || '');
        if (notes !== null) {
            this.updateRecord(id, { notes: notes });
        }
    }

    /**
     * Sort records
     */
    sortRecords(sortBy) {
        this.savedRecords.sort((a, b) => {
            switch (sortBy) {
                case 'name':
                    return a.name.localeCompare(b.name);
                case 'date':
                    return (SAVED_UTILS.parseDateLocal(a.date)?.getTime() || 0) - (SAVED_UTILS.parseDateLocal(b.date)?.getTime() || 0);
                case 'deadline':
                    if (!a.deadline && !b.deadline) return 0;
                    if (!a.deadline) return 1;
                    if (!b.deadline) return -1;
                    return (SAVED_UTILS.parseDateLocal(a.deadline)?.getTime() || 0) - (SAVED_UTILS.parseDateLocal(b.deadline)?.getTime() || 0);
                case 'organizer':
                    return String(a.organizer).localeCompare(String(b.organizer));
                default:
                    return 0;
            }
        });
        this.renderSavedRecords();
    }

    /**
     * Filter saved records
     */
    filterSavedRecords() {
        const searchInput = document.getElementById('searchSavedRecords');
        if (!searchInput) return;
        const search = searchInput.value.toLowerCase();
        const rows = document.querySelectorAll('.saved-record-row');

        rows.forEach(row => {
            const text = row.textContent.toLowerCase();
            row.style.display = text.includes(search) ? '' : 'none';
        });
    }

    /**
     * Export to JSON
     */
    exportJSON() {
        const data = {
            savedRecords: this.savedRecords,
            exportedAt: new Date().toISOString(),
            totalRecords: this.savedRecords.length,
            exportedBy: 'Hosted Buyer Event Finder - Saved Records',
            version: '2.1.0'
        };

        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `saved-records-${this.getTimestamp()}.json`;
        a.click();
        URL.revokeObjectURL(url);

        this.showToast('Saved records exported as JSON', 'success');
    }

    /**
     * Export to Excel
     */
    exportExcel() {
        const ws_data = [
            ['SN', 'Event Name', 'Country', 'City', 'Organizer', 'Industry', 'Event Date',
                'Registration Deadline', 'Days Until Event', 'Days Until Deadline',
                'Hotel', 'Airfare', 'Website', 'Registration URL', 'Email', 'Documents', 'Notes', 'Saved On']
        ];

        this.savedRecords.forEach((record, index) => {
            const daysUntilEvent = SAVED_UTILS.daysUntil(record.date);
            const daysUntilDeadline = record.deadline ? SAVED_UTILS.daysUntil(record.deadline) : 'N/A';

            ws_data.push([
                index + 1,
                record.name,
                record.country,
                record.city,
                record.organizer,
                record.industry || 'N/A',
                record.date,
                record.deadline || 'N/A',
                daysUntilEvent === null ? 'N/A' : daysUntilEvent,
                daysUntilDeadline === null ? 'N/A' : daysUntilDeadline,
                record.benefits.hotel ? 'Yes' : 'No',
                record.benefits.airfare ? 'Yes' : 'No',
                record.website || 'N/A',
                record.registrationUrl || 'N/A',
                record.email || 'N/A',
                record.documents || 'N/A',
                record.notes || '',
                record.savedAt
            ]);
        });

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(ws_data);

        // Auto-size columns
        ws['!cols'] = [
            { wch: 5 }, { wch: 30 }, { wch: 15 }, { wch: 15 }, { wch: 25 },
            { wch: 15 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
            { wch: 8 }, { wch: 8 }, { wch: 30 }, { wch: 30 }, { wch: 25 },
            { wch: 40 }, { wch: 30 }, { wch: 20 }
        ];

        XLSX.utils.book_append_sheet(wb, ws, 'Saved Records');

        XLSX.writeFile(wb, `saved-records-${this.getTimestamp()}.xlsx`);
        this.showToast('Saved records exported as Excel', 'success');
    }

    /**
     * Import from JSON (Smart - no duplicates)
     */
    importJSON(e) {
        const file = e.target.files[0];
        if (!file) return;
        e.target.value = '';

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = JSON.parse(event.target.result);

                if (!data.savedRecords || !Array.isArray(data.savedRecords)) {
                    throw new Error('Invalid format');
                }

                let newCount = 0;
                let duplicateCount = 0;

                data.savedRecords.forEach(item => {
                    const record = this.normalizeRecord(item);
                    if (!record.name) {
                        duplicateCount++;
                        return;
                    }

                    // Check for duplicates
                    const exists = this.savedRecords.some(r =>
                        r.name === record.name && r.country === record.country
                    );

                    if (!exists) {
                        this.savedRecords.push(record);
                        newCount++;
                    } else {
                        duplicateCount++;
                    }
                });

                this.saveToStorage();
                this.renderSavedRecords();

                this.showToast(
                    `Imported ${newCount} new records. ${duplicateCount} duplicates skipped.`,
                    'success'
                );
            } catch (error) {
                this.showToast('Error importing JSON file: ' + error.message, 'danger');
            }
        };
        reader.readAsText(file);
    }

    /** Normalize one Saved Records worksheet row, including Excel date serials. */
    normalizeExcelRow(row, date1904 = false) {
        return this.normalizeRecord({
            name: row['Event Name'],
            country: row['Country'],
            city: row['City'],
            organizer: row['Organizer'],
            industry: row['Industry'] !== 'N/A' ? row['Industry'] : '',
            date: SAVED_UTILS.coerceExcelDateString(row['Event Date'], date1904),
            deadline: row['Registration Deadline'] !== 'N/A'
                ? SAVED_UTILS.coerceExcelDateString(row['Registration Deadline'], date1904)
                : '',
            benefits: {
                hotel: row['Hotel'] === 'Yes',
                airfare: row['Airfare'] === 'Yes'
            },
            website: row['Website'] !== 'N/A' ? row['Website'] : '',
            registrationUrl: row['Registration URL'] !== 'N/A' ? row['Registration URL'] : '',
            email: row['Email'] !== 'N/A' ? row['Email'] : '',
            documents: row['Documents'] !== 'N/A' ? row['Documents'] : '',
            notes: row['Notes'] || '',
            savedAt: row['Saved On'] || new Date().toISOString()
        });
    }

    /**
     * Import from Excel (Smart - no duplicates)
     */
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

                let newCount = 0;
                let duplicateCount = 0;

                jsonData.forEach(row => {
                    const record = this.normalizeExcelRow(row, date1904);

                    if (!record.name) {
                        duplicateCount++;
                        return;
                    }

                    // Check for duplicates
                    const exists = this.savedRecords.some(r =>
                        r.name === record.name && r.country === record.country
                    );

                    if (!exists) {
                        this.savedRecords.push(record);
                        newCount++;
                    } else {
                        duplicateCount++;
                    }
                });

                this.saveToStorage();
                this.renderSavedRecords();

                this.showToast(
                    `Imported ${newCount} new records. ${duplicateCount} duplicates skipped.`,
                    'success'
                );
            } catch (error) {
                this.showToast('Error importing Excel file: ' + error.message, 'danger');
            }
        };
        reader.readAsArrayBuffer(file);
    }

    /**
     * Submit custom event
     */
    submitCustomEvent() {
        const value = (elementId) => {
            const el = document.getElementById(elementId);
            return el ? el.value.trim() : '';
        };
        const checked = (elementId) => {
            const el = document.getElementById(elementId);
            return el ? el.checked : false;
        };

        const customEvent = {
            name: value('customEventName'),
            organizer: value('customEventOrganizer'),
            country: value('customEventCountry'),
            city: value('customEventCity'),
            date: value('customEventDate'),
            deadline: value('customEventDeadline'),
            website: value('customEventWebsite'),
            registrationUrl: value('customEventRegUrl'),
            email: value('customEventEmail'),
            industry: value('customEventIndustry'),
            benefits: {
                hotel: checked('customBenefitHotel'),
                airfare: checked('customBenefitAirfare')
            },
            description: value('customEventDescription'),
            documents: value('customEventDocuments'),
            submittedBy: 'User',
            submittedAt: new Date().toISOString()
        };

        // Validate required fields
        if (!customEvent.name || !customEvent.country || !customEvent.city ||
            !SAVED_UTILS.isValidDateString(SAVED_UTILS.coerceDateString(customEvent.date))) {
            this.showToast('Please fill all required fields (including a valid date)', 'warning');
            return;
        }

        // Add to custom events for future search improvement
        const normalized = this.normalizeRecord(customEvent);
        this.customEvents.push(normalized);

        // Also add to saved records
        this.addRecord(normalized);

        this.saveToStorage();
        this.renderSavedRecords();

        // Close modal and reset form
        const modal = bootstrap.Modal.getInstance(document.getElementById('customEventModal'));
        if (modal) modal.hide();
        document.getElementById('customEventForm').reset();

        this.showToast('Custom event added successfully!', 'success');
    }

    /**
     * Get custom events for search engine
     */
    getCustomEventsForSearch() {
        return this.customEvents;
    }

    // Utility functions
    generateId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return 'saved_' + crypto.randomUUID().replace(/-/g, '').slice(0, 21);
        }
        return 'saved_' + Date.now() + '_' + Math.random().toString(36).slice(2, 11);
    }

    getTimestamp() {
        return new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
    }

    formatDate(dateString) {
        return SAVED_UTILS.formatDateLocal(dateString);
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

    showToast(message, type = 'info') {
        if (window.app && window.app.showToast) {
            window.app.showToast(message, type);
        } else {
            alert(message);
        }
    }
}

// Initialize on page load (browser only)
let savedManager;
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        savedManager = new SavedRecordsManager();
        // NOTE: must also live on `window` - other modules look up window.savedManager.
        window.savedManager = savedManager;
        savedManager.init();
    });
}

if (typeof window !== 'undefined') {
    window.SavedRecordsManager = SavedRecordsManager;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = SavedRecordsManager;
}
