import { readFileSync } from 'node:fs';
import { runInContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const pageHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('browser script loading', () => {
    let dom;

    afterEach(() => {
        if (dom) dom.window.close();
        dom = null;
    });

    it('loads the page scripts together and wires Search Online without network access', () => {
        dom = new JSDOM(pageHtml, {
            url: 'https://example.test/hostedbuyereventfinder/',
            runScripts: 'outside-only'
        });
        const context = dom.getInternalVMContext();

        // Execute local script files as separate classic scripts, in the exact
        // order used by index.html. This catches global lexical redeclarations
        // that CommonJS-based unit tests cannot detect.
        const localScripts = [...dom.window.document.querySelectorAll('script[src]')]
            .map(script => script.getAttribute('src'))
            .filter(src => new URL(src, dom.window.location.href).origin === dom.window.location.origin);
        expect(localScripts).toContain('app.js');

        localScripts.forEach(src => {
            const script = readFileSync(new URL(`../${src}`, import.meta.url), 'utf8');
            runInContext(script, context, { filename: src });
        });

        const app = runInContext('new HostedBuyerApp()', context);
        const searchEngine = { searchEvents: vi.fn(() => new Promise(() => {})) };
        app.searchEngine = searchEngine;
        app.showToast = vi.fn();
        dom.window.app = app;
        app.setupEventListeners();

        dom.window.document.getElementById('refreshOnlineBtn').click();

        expect(searchEngine.searchEvents).toHaveBeenCalledOnce();
        expect(searchEngine.searchEvents).toHaveBeenCalledWith({
            region: 'all', timeout: 30000, multipleSources: true
        });
        expect(dom.window.document.getElementById('refreshOnlineBtn').disabled).toBe(true);
        expect(dom.window.document.getElementById('refreshText').textContent).toBe('Searching...');
        expect(dom.window.document.getElementById('lastOnlineFetchStatus').textContent)
            .toBe('Searching online sources...');
    });
});
