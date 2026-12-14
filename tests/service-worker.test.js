import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, it, expect, vi } from 'vitest';

const source = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');

describe('service-worker cache lifecycle', () => {
    it('deletes only older caches owned by this app during activation', async () => {
        const handlers = {};
        const deleted = [];
        const names = [
            'hosted-buyer-v1',
            'hosted-buyer-v2',
            'hosted-buyer-v3',
            'hosted-buyer-v4',
            'hosted-buyer-v5',
            'hosted-buyer-v6',
            'hosted-buyer-v7',
            'another-app-cache',
            'workbox-precache-v1'
        ];
        const self = {
            addEventListener: (name, handler) => { handlers[name] = handler; },
            clients: { claim: vi.fn().mockResolvedValue(undefined) },
            skipWaiting: vi.fn().mockResolvedValue(undefined)
        };
        const caches = {
            keys: vi.fn().mockResolvedValue(names),
            delete: vi.fn(async name => { deleted.push(name); return true; })
        };

        runInNewContext(source, { self, caches });
        let activation;
        handlers.activate({ waitUntil: promise => { activation = promise; } });
        await activation;

        expect(deleted).toEqual(['hosted-buyer-v1', 'hosted-buyer-v2', 'hosted-buyer-v3', 'hosted-buyer-v4', 'hosted-buyer-v5', 'hosted-buyer-v6']);
        expect(caches.delete).toHaveBeenCalledTimes(6);
        expect(self.clients.claim).toHaveBeenCalledOnce();
    });
});
