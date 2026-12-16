import { supabase } from '../lib/supabase';

// Settings -> Notification Settings: which channels each kind of reminder uses.
// Stored in notification_preferences (one row per academy + kind). A kind with
// no row, or a notification whose type isn't one of these kinds (a message
// someone writes by hand, a broadcast), is always sent.

export type NotificationKind =
  | 'payment'
  | 'class'
  | 'registration'
  | 'certificate'
  | 'attendance'
  | 'portfolio';

export type NotificationChannel = 'in_app' | 'whatsapp' | 'email';

export type ChannelSwitches = Record<NotificationChannel, boolean>;

export const NOTIFICATION_KINDS: { kind: NotificationKind; labelKey: string }[] = [
  { kind: 'payment', labelKey: 'settings.notifType.paymentReminders' },
  { kind: 'class', labelKey: 'settings.notifType.classReminders' },
  { kind: 'registration', labelKey: 'settings.notifType.registrationNotifications' },
  { kind: 'certificate', labelKey: 'settings.notifType.certificateReady' },
  { kind: 'attendance', labelKey: 'settings.notifType.attendanceAlerts' },
  { kind: 'portfolio', labelKey: 'settings.notifType.portfolioSubmitted' },
];

// notifications.type values written by the app -> the setting that controls them.
const TYPE_TO_KIND: Record<string, NotificationKind> = {
  payment: 'payment',
  receipt: 'payment',
  class_reminder: 'class',
  makeup_class: 'class',
  appointment: 'class',
  student: 'registration',
  certificate: 'certificate',
  attendance: 'attendance',
  portfolio: 'portfolio',
};

export function kindForType(type?: string | null): NotificationKind | null {
  return (type && TYPE_TO_KIND[type]) || null;
}

const ALL_ON: ChannelSwitches = { in_app: true, whatsapp: true, email: true };

let cache: { at: number; prefs: Partial<Record<NotificationKind, ChannelSwitches>> } | null = null;
const CACHE_MS = 60_000;

export async function loadNotificationPreferences(force = false) {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.prefs;

  const { data, error } = await supabase
    .from('notification_preferences')
    .select('kind, in_app, whatsapp, email');

  const prefs: Partial<Record<NotificationKind, ChannelSwitches>> = {};
  if (error) {
    // Can't read the settings (signed out, table missing): send as before.
    console.warn('Could not load notification settings:', error.message);
  } else {
    (data || []).forEach((row) => {
      prefs[row.kind as NotificationKind] = {
        in_app: row.in_app,
        whatsapp: row.whatsapp,
        email: row.email,
      };
    });
  }
  cache = { at: Date.now(), prefs };
  return prefs;
}

export function switchesFor(
  prefs: Partial<Record<NotificationKind, ChannelSwitches>>,
  kind: NotificationKind
): ChannelSwitches {
  return prefs[kind] || ALL_ON;
}

/** Is this channel switched on for a notification of this type? */
export async function isChannelEnabled(type: string | null | undefined, channel: NotificationChannel) {
  const kind = kindForType(type);
  if (!kind) return true;
  const prefs = await loadNotificationPreferences();
  return switchesFor(prefs, kind)[channel];
}

export async function saveNotificationPreference(kind: NotificationKind, switches: ChannelSwitches) {
  const { error } = await supabase
    .from('notification_preferences')
    .upsert({ kind, ...switches }, { onConflict: 'academy_id,kind' });
  if (!error && cache) cache.prefs[kind] = { ...switches };
  return error ? error.message : null;
}
