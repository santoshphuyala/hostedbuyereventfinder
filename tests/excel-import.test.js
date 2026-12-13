import HostedBuyerApp from '../app.js';
import { describe, it, expect } from 'vitest';

const row = (overrides = {}) => ({
    'Event Name': 'ITB Berlin',
    Country: 'Germany',
    City: 'Berlin',
    Date: '2027-03-04',
    Deadline: '2027-02-01',
    Industry: 'Tourism',
    Organizer: 'Messe Berlin',
    Hotel: 'Yes',
    Airfare: 'No',
    Website: 'https://www.itb.com',
    'Registration Link': 'https://www.itb.com/register',
    Status: 'applied',
    ...overrides
});

describe('Excel status round-tripping', () => {
    it('imports status into My Events using the canonical event id', () => {
        const app = new HostedBuyerApp();
        const result = app.importExcelRows([row()]);

        expect(result).toEqual({ added: 1, updated: 0, skipped: 0 });
        expect(app.events).toHaveLength(1);
        expect(app.myEvents).toHaveLength(1);
        expect(app.myEvents[0].id).toBe(app.events[0].id);
        expect(app.myEvents[0].status).toBe('applied');
    });

    it('converts Excel date serials in event and deadline cells', () => {
        const app = new HostedBuyerApp();
        const result = app.importExcelRows([row({ Date: 46450, Deadline: 46419, Status: 'applied' })]);

        expect(result).toEqual({ added: 1, updated: 0, skipped: 0 });
        expect(app.events[0].date).toBe('2027-03-04');
        expect(app.events[0].deadline).toBe('2027-02-01');
        expect(app.myEvents[0].date).toBe('2027-03-04');
    });

    it('updates an existing tracked status when a workbook is reimported', () => {
        const app = new HostedBuyerApp();
        app.importExcelRows([row({ Status: 'interested' })]);
        const addedDate = app.myEvents[0].addedDate;
        const result = app.importExcelRows([row({ Status: 'completed' })]);

        expect(result).toEqual({ added: 0, updated: 1, skipped: 0 });
        expect(app.myEvents).toHaveLength(1);
        expect(app.myEvents[0].status).toBe('completed');
        expect(app.myEvents[0].addedDate).toBe(addedDate);
    });

    it('removes a tracked record when the exported status is Not interested', () => {
        const app = new HostedBuyerApp();
        app.importExcelRows([row({ Status: 'confirmed' })]);
        app.importExcelRows([row({ Status: 'Not interested' })]);
        expect(app.myEvents).toHaveLength(0);
    });
});
