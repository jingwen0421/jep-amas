import { Bell } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

const notificationTypeKeys = [
  'settings.notifType.paymentReminders',
  'settings.notifType.classReminders',
  'settings.notifType.registrationNotifications',
  'settings.notifType.certificateReady',
  'settings.notifType.attendanceAlerts',
  'settings.notifType.portfolioSubmitted',
];

export default function NotificationSettings() {
  const { t } = useLanguage();
  return (
    <div className="bg-white rounded-xl p-6 border border-[rgba(40,67,66,0.1)]">
      <SectionTitle icon={<Bell size={22} />} title={t('settings.notificationSettings')} />

      <p className="text-sm text-[#6b6b6b] -mt-3 mb-4">{t('settings.notifChannelsHint')}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[#6b6b6b] border-b border-[rgba(40,67,66,0.1)]">
              <th className="py-2 pr-4 font-normal">{t('settings.notifReminder')}</th>
              <th className="py-2 px-3 font-normal text-center">{t('settings.channel.inApp')}</th>
              <th className="py-2 px-3 font-normal text-center">{t('settings.channel.whatsapp')}</th>
              <th className="py-2 px-3 font-normal text-center">{t('settings.channel.email')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(40,67,66,0.08)]">
            {notificationTypeKeys.map((key) => (
              <tr key={key}>
                <td className="py-2.5 pr-4 text-[#284342]">{t(key)}</td>
                <td className="py-2.5 px-3 text-center"><Toggle label={t('settings.channel.inApp')} /></td>
                <td className="py-2.5 px-3 text-center"><Toggle label={t('settings.channel.whatsapp')} /></td>
                <td className="py-2.5 px-3 text-center"><Toggle label={t('settings.channel.email')} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Toggle({ label }: { label: string }) {
  return (
    <label className="inline-flex items-center cursor-pointer" title={label}>
      <span className="sr-only">{label}</span>

      <input type="checkbox" defaultChecked className="peer sr-only" />

      <span className="relative w-11 h-6 rounded-full bg-[#d9d9d9] transition-colors peer-checked:bg-[#284342] peer-checked:[&>span]:translate-x-5">
        <span className="absolute left-1 top-1 w-4 h-4 rounded-full bg-white transition-transform" />
      </span>
    </label>
  );
}

function SectionTitle({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-3 mb-6">
      <div className="p-3 rounded-lg bg-[#e9da95]/20 text-[#284342]">{icon}</div>
      <h2 className="text-xl text-[#284342]">{title}</h2>
    </div>
  );
}