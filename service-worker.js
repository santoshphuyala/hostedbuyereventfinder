/*
 * Service worker for Hosted Buyer Event Finder.
 *
 * All paths are RELATIVE so the app works from any sub-path
 * (e.g. https://user.github.io/repo/) - absolute '/...' paths break
 * GitHub Pages project sites.
 */
const CACHE_NAME = 'hosted-buyer-v5';
const APP_SHELL = [
    './',
    './index.html',
    './styles.css',
    './manifest.json',
    './utils.js',
    './event-search.js',
    './app.js',
    './saved.js',
    './features.js',
    './notifications.js',
    './service-worker-register.js',
    './icon-192.png',
    './icon-512.png',
    // CDN dependencies used by index.html (fonts included so icons render offline)
    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css',
    'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.10.0/font/bootstrap-icons.css',
    'https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/js/bootstrap.bundle.min.js',
    'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.10.0/font/fonts/bootstrap-icons.woff2?2ab2cbbe07fcebb53bdaa7313bb290f2',
    'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
    'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.js',
    'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js'
];

// Install: precache the app shell. Individual failures are logged but do not
// abort the whole install (a single missing CDN file used to break offline).
self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache =>
            Promise.allSettled(APP_SHELL.map(url => cache.add(url)))
        ).then(() => self.skipWaiting())
    );
});

// Activate: drop old cache versions and take control immediately.
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(cacheNames =>
            Promise.all(
                cacheNames
                    .filter(cacheName => cacheName.startsWith('hosted-buyer-v') && cacheName !== CACHE_NAME)
                    .map(cacheName => caches.delete(cacheName))
            )
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    const request = event.request;

    // Only handle GET; let everything else pass through untouched.
    if (request.method !== 'GET') return;

    // Navigations: network-first (fresh HTML), fall back to the cached shell.
    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request)
                .then(response => {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
                    return response;
                })
                .catch(() => caches.match(request).then(hit => hit || caches.match('./index.html')))
        );
        return;
    }

    // Everything else: cache-first with background refresh (stale-while-revalidate).
    event.respondWith(
        caches.match(request).then(cached => {
            const networkFetch = fetch(request)
                .then(response => {
                    if (response && response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
                    }
                    return response;
                })
                .catch(() => cached);

            return cached || networkFetch;
        })
    );
});
