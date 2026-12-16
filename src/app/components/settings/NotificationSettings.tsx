import { useEffect, useState } from 'react';
import { Bell, Check, Loader2 } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  NOTIFICATION_KINDS,
  type ChannelSwitches,
  type NotificationChannel,
  type NotificationKind,
  loadNotificationPreferences,
  saveNotificationPreference,
  switchesFor,
} from '../../services/notificationPreferences';

const CHANNELS: { id: NotificationChannel; labelKey: string }[] = [
  { id: 'in_app', labelKey: 'settings.channel.inApp' },
  { id: 'whatsapp', labelKey: 'settings.channel.whatsapp' },
  { id: 'email', labelKey: 'settings.channel.email' },
];

// Each switch saves as soon as it is clicked; nothing else to press.
export default function NotificationSettings() {
  const { t } = useLanguage();
  const [prefs, setPrefs] = useState<Record<NotificationKind, ChannelSwitches> | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    loadNotificationPreferences(true).then((loaded) => {
      const all = {} as Record<NotificationKind, ChannelSwitches>;
      NOTIFICATION_KINDS.forEach(({ kind }) => (all[kind] = { ...switchesFor(loaded, kind) }));
      setPrefs(all);
    });
  }, []);

  async function toggle(kind: NotificationKind, channel: NotificationChannel) {
    if (!prefs) return;
    const before = prefs[kind];
    const next = { ...before, [channel]: !before[channel] };
    setPrefs({ ...prefs, [kind]: next });
    setSaving(`${kind}.${channel}`);
    setStatus(null);
    const error = await saveNotificationPreference(kind, next);
    setSaving(null);
    if (error) {
      setPrefs((p) => (p ? { ...p, [kind]: before } : p));
      setStatus({ ok: false, text: t('settings.notifSaveFailed', { message: error }) });
    } else {
      setStatus({ ok: true, text: t('settings.notifSaved') });
    }
  }

  return (
    <div className="bg-white rounded-xl p-6 border border-[rgba(40,67,66,0.1)]">
      <div className="flex items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-lg bg-[#e9da95]/20 text-[#284342]">
            <Bell size={22} />
          </div>
          <h2 className="text-xl text-[#284342]">{t('settings.notificationSettings')}</h2>
        </div>
        {status && (
          <span
            className={`text-sm flex items-center gap-1 ${status.ok ? 'text-green-700' : 'text-red-700'}`}
            role="status"
          >
            {status.ok && <Check size={16} />}
            {status.text}
          </span>
        )}
      </div>

      <p className="text-sm text-[#6b6b6b] -mt-3 mb-4">{t('settings.notifChannelsHint')}</p>

      {!prefs ? (
        <p className="text-sm text-[#6b6b6b] flex items-center gap-2">
          <Loader2 size={16} className="animate-spin" /> {t('settings.notifLoading')}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[#6b6b6b] border-b border-[rgba(40,67,66,0.1)]">
                <th className="py-2 pr-4 font-normal">{t('settings.notifReminder')}</th>
                {CHANNELS.map((c) => (
                  <th key={c.id} className="py-2 px-3 font-normal text-center">
                    {t(c.labelKey)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(40,67,66,0.08)]">
              {NOTIFICATION_KINDS.map(({ kind, labelKey }) => (
                <tr key={kind}>
                  <td className="py-2.5 pr-4 text-[#284342]">{t(labelKey)}</td>
                  {CHANNELS.map((c) => (
                    <td key={c.id} className="py-2.5 px-3 text-center">
                      <Toggle
                        label={`${t(labelKey)}: ${t(c.labelKey)}`}
                        checked={prefs[kind][c.id]}
                        busy={saving === `${kind}.${c.id}`}
                        onChange={() => toggle(kind, c.id)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Toggle({
  label,
  checked,
  busy,
  onChange,
}: {
  label: string;
  checked: boolean;
  busy: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      disabled={busy}
      onClick={onChange}
      className={`relative inline-flex w-11 h-6 rounded-full transition-colors ${
        checked ? 'bg-[#284342]' : 'bg-[#d9d9d9]'
      } ${busy ? 'opacity-60' : ''}`}
    >
      <span
        className={`absolute left-1 top-1 w-4 h-4 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-5' : ''
        }`}
      />
    </button>
  );
}
