// When each user last opened Notifications, kept in this browser.
// The bell shows only what arrived after that, instead of every notification ever.
const key = (userId: string) => `notificationsSeenAt:${userId || 'anon'}`;

export const NOTIFICATIONS_SEEN_EVENT = 'notifications-seen';

export function readNotificationsSeenAt(userId: string): number | null {
  const raw = localStorage.getItem(key(userId));
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function markNotificationsSeen(userId: string) {
  localStorage.setItem(key(userId), String(Date.now()));
  window.dispatchEvent(new Event(NOTIFICATIONS_SEEN_EVENT));
}
