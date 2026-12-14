/**
 * Push Notifications Manager
 * Deadline alerts and event reminders for tracked events.
 *
 * Uses ServiceWorkerRegistration.showNotification() when available so that
 * notification actions work (plain `new Notification()` silently ignores the
 * `actions` option), and falls back to the page-context API otherwise.
 */

const NOTIFICATIONS_UTILS = (typeof module !== 'undefined' && module.exports)
    ? require('./utils.js')
    : (typeof window !== 'undefined' ? window : {});

class NotificationsManager {
    constructor() {
        this.permission = 'default';
    }

    init() {
        this.checkPermission();
        this.setupEventListeners();
        this.scheduleNotifications();
    }

    checkPermission() {
        if (typeof Notification !== 'undefined') {
            this.permission = Notification.permission;
        }
    }

    async requestPermission() {
        if (typeof Notification === 'undefined') {
            alert('This browser does not support notifications');
            return false;
        }

        const permission = await Notification.requestPermission();
        this.permission = permission;

        if (permission === 'granted') {
            this.showToast('✅ Notifications enabled! You\'ll receive deadline alerts.', 'success');
            this.sendTestNotification();
            return true;
        } else {
            this.showToast('❌ Notifications disabled. Enable them in browser settings.', 'warning');
            return false;
        }
    }

    /**
     * Show a notification via the service worker when possible
     * (required for `actions` to appear), else via the page context.
     */
    async notify(title, options) {
        const registration = (typeof navigator !== 'undefined' && navigator.serviceWorker)
            ? await navigator.serviceWorker.getRegistration().catch(() => null)
            : null;

        if (registration && typeof registration.showNotification === 'function') {
            try {
                await registration.showNotification(title, options);
                return;
            } catch (e) { /* fall through to page-context notification */ }
        }
        new Notification(title, options);
    }

    sendTestNotification() {
        if (this.permission === 'granted') {
            this.notify('🎉 Notifications Enabled!', {
                body: 'You will now receive alerts for event deadlines',
                icon: 'icon-192.png',
                badge: 'icon-192.png',
                tag: 'test-notification'
            });
        }
    }

    sendDeadlineNotification(event, daysLeft) {
        if (this.permission !== 'granted') return;

        const urgency = daysLeft <= 3 ? '⚠️ URGENT:' : '📅';

        this.notify(`${urgency} Event Deadline Alert`, {
            body: `${event.name} registration closes in ${daysLeft} day${daysLeft !== 1 ? 's' : ''}!`,
            icon: 'icon-192.png',
            badge: 'icon-192.png',
            tag: `deadline-${event.id}`,
            requireInteraction: daysLeft <= 3,
            actions: [
                { action: 'view', title: 'View Event' },
                { action: 'dismiss', title: 'Dismiss' }
            ]
        });
    }

    sendEventReminderNotification(event, daysLeft) {
        if (this.permission !== 'granted') return;

        this.notify('📅 Upcoming Event', {
            body: `${event.name} starts in ${daysLeft} day${daysLeft !== 1 ? 's' : ''}! ${event.city || ''}${event.city && event.country ? ', ' : ''}${event.country || ''}`,
            icon: 'icon-192.png',
            badge: 'icon-192.png',
            tag: `event-${event.id}`
        });
    }

    scheduleNotifications() {
        // Check every hour for deadline alerts
        setInterval(() => {
            this.checkDeadlines();
        }, 3600000); // 1 hour

        // Initial check
        setTimeout(() => this.checkDeadlines(), 5000);
    }

    /** All tracked events: both My Events and Saved Records. */
    trackedEvents() {
        const byId = new Map();
        const collect = (list) => {
            (Array.isArray(list) ? list : []).forEach(event => {
                if (event && event.id) byId.set(event.id, event);
            });
        };
        if (typeof window !== 'undefined') {
            if (window.app) collect(window.app.myEvents);
            if (window.savedManager) collect(window.savedManager.savedRecords);
        }
        return [...byId.values()];
    }

    checkDeadlines() {
        if (this.permission !== 'granted') return;

        const today = NOTIFICATIONS_UTILS.startOfLocalDay(new Date());

        this.trackedEvents().forEach(event => {
            // Deadline alerts at 7, 3 and 1 day before the deadline
            if (event.deadline) {
                const daysUntilDeadline = NOTIFICATIONS_UTILS.daysUntil(event.deadline, today);

                if ([7, 3, 1].includes(daysUntilDeadline)) {
                    const notifiedKey = `hb-notified-deadline-${event.id}-${daysUntilDeadline}`;
                    if (!localStorage.getItem(notifiedKey)) {
                        this.sendDeadlineNotification(event, daysUntilDeadline);
                        try { localStorage.setItem(notifiedKey, 'true'); } catch (e) { /* storage full */ }
                    }
                }
            }

            // Event reminder 3 days before the event
            const daysUntilEvent = NOTIFICATIONS_UTILS.daysUntil(event.date, today);

            if (daysUntilEvent === 3) {
                const notifiedKey = `hb-notified-event-${event.id}`;
                if (!localStorage.getItem(notifiedKey)) {
                    this.sendEventReminderNotification(event, daysUntilEvent);
                    try { localStorage.setItem(notifiedKey, 'true'); } catch (e) { /* storage full */ }
                }
            }
        });
    }

    setupEventListeners() {
        const enableBtn = document.getElementById('enableNotificationsBtn');
        if (enableBtn) {
            enableBtn.addEventListener('click', () => this.requestPermission());
        }
    }

    showToast(message, type) {
        if (typeof window !== 'undefined' && window.app && window.app.showToast) {
            window.app.showToast(message, type);
        }
    }
}

// Initialize (browser only)
let notificationsManager;
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        notificationsManager = new NotificationsManager();
        window.notificationsManager = notificationsManager;
        notificationsManager.init();
    });
}

if (typeof window !== 'undefined') {
    window.NotificationsManager = NotificationsManager;
}
if (typeof module !== 'undefined' && module.exports) {
    module.exports = NotificationsManager;
}
