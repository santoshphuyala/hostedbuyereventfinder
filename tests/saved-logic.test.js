import SavedRecordsManager from '../saved.js';
import { describe, it, expect, beforeEach } from 'vitest';

const iso = (daysFromNow) => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    return d.toISOString().slice(0, 10);
};

const mkRecord = (over = {}) => ({
    id: 'saved_' + Math.random().toString(36).slice(2, 8),
    name: 'Record Event',
    country: 'India',
    city: 'Delhi',
    date: iso(40),
    deadline: iso(20),
    organizer: 'Org',
    benefits: { hotel: true, airfare: false },
    ...over
});

describe('SavedRecordsManager.addRecord', () => {
    let mgr;
    beforeEach(() => {
        mgr = new SavedRecordsManager();
    });

    it('adds records and skips duplicates by name + country', () => {
        expect(mgr.addRecord(mkRecord({ name: 'ITB Berlin', country: 'Germany' }))).toBe(true);
        expect(mgr.addRecord(mkRecord({ name: 'ITB Berlin', country: 'Germany', date: iso(99) }))).toBe(false);
        expect(mgr.savedRecords.length).toBe(1);
    });

    it('rejects name-less records', () => {
        expect(mgr.addRecord(mkRecord({ name: '  ' }))).toBe(false);
        expect(mgr.savedRecords.length).toBe(0);
    });

    it('sanitizes hostile ids and fills required record fields', () => {
        mgr.addRecord(mkRecord({ id: "x');alert(1);//", name: 'Safe' }));
        const record = mgr.savedRecords[0];
        expect(record.id).toMatch(/^saved_[A-Za-z0-9_-]+$/);
        expect(record.organizer).toBe('Org');
        expect(record.savedAt).toBeTruthy();
        expect(record.notes).toBe('');
    });

    it('defaults a missing organizer to N/A', () => {
        mgr.addRecord(mkRecord({ name: 'NoOrg', organizer: undefined }));
        expect(mgr.savedRecords[0].organizer).toBe('N/A');
    });

    it('coerces bad dates to empty strings instead of Invalid Date', () => {
        mgr.addRecord(mkRecord({ name: 'BadDate', date: 'junk', deadline: 'nope' }));
        expect(mgr.savedRecords[0].date).toBe('');
        expect(mgr.savedRecords[0].deadline).toBe('');
    });
});

describe('SavedRecordsManager Excel row normalization', () => {
    it('converts numeric date serials from Excel instead of storing Date TBA', () => {
        const mgr = new SavedRecordsManager();
        const record = mgr.normalizeExcelRow({
            'Event Name': 'ITB Berlin',
            Country: 'Germany',
            City: 'Berlin',
            'Event Date': 46450,
            'Registration Deadline': 46419,
            Hotel: 'Yes',
            Airfare: 'No'
        });

        expect(record.date).toBe('2027-03-04');
        expect(record.deadline).toBe('2027-02-01');
    });
});

describe('SavedRecordsManager.normalizeRecord', () => {
    it('strips javascript: URLs', () => {
        const mgr = new SavedRecordsManager();
        const record = mgr.normalizeRecord(mkRecord({
            name: 'X',
            website: 'javascript:alert(1)',
            organizerUrl: 'https://real.example'
        }));
        expect(record.website).toBe('');
        expect(record.organizerUrl).toBe('https://real.example');
    });

    it('is idempotent (double normalization is stable)', () => {
        const mgr = new SavedRecordsManager();
        const once = mgr.normalizeRecord(mkRecord({ name: 'Stable' }));
        const twice = mgr.normalizeRecord(once);
        expect(twice.id).toBe(once.id);
        expect(twice.name).toBe('Stable');
    });
});
