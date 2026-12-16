import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { getCurrentUser } from '../../utils/session';
import {
  Bell,
  CheckCircle2,
  MessageCircle,
  Mail,
  AlertCircle,
  Clock,
  Trash2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Search,
  ArrowRight,
  Receipt,
  UserCheck,
  Palette,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLanguage } from '../../context/LanguageContext';
import { useConfirm } from '../../context/ConfirmDialogContext';
import { markNotificationsSeen, readNotificationsSeenAt } from '../../utils/notificationSeen';
import { canAccessPath } from '../../utils/permissions';

interface NotificationItem {
  id: string;
  user_id?: string | null;
  channel: string;
  title: string;
  message: string;
  delivery_status: string;
  sent_at?: string | null;
  created_at: string;
  type?: string | null;
  priority?: string | null;
  related_module?: string | null;
  contact_phone?: string | null;
}

type Status = 'sent' | 'failed' | 'pending';
type View = 'todo' | 'all' | 'sent' | 'failed' | 'important';

interface NotificationGroup {
  key: string;
  title: string;
  message: string;
  priority: string;
  relatedModule: string | null;
  type: string | null;
  createdAt: string;
  items: NotificationItem[];
}

/**
 * One list, one row per event. The same reminder fans out to one row per
 * channel (in-app, WhatsApp, email); those are shown together on one row with
 * a small chip per channel. Admins get a "To do" view with only what still
 * needs a person: WhatsApp messages to send by hand and anything that failed.
 */
export default function NotificationCenter() {
  const { t, language } = useLanguage();
  const confirmDialog = useConfirm();
  const currentUser = getCurrentUser();

  // Leadership sees the academy-wide log (matches notifications_select_leadership
  // in RLS); everyone else sees only their own notifications.
  const isLeadership =
    currentUser.role === 'super_admin' ||
    currentUser.role === 'admin' ||
    currentUser.role === 'owner';
  const isPersonalView = !isLeadership;
  // Marking sent / deleting is admin only (notifications_update_admin / _delete_admin).
  const canManage = currentUser.role === 'super_admin' || currentUser.role === 'admin';

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [view, setView] = useState<View | null>(null);
  const [channel, setChannel] = useState('all');
  // Anything newer than the last visit gets a "New" dot.
  const [seenBefore] = useState(() => readNotificationsSeenAt(currentUser.id));

  useEffect(() => {
    fetchNotifications();
    markNotificationsSeen(currentUser.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function fetchNotifications() {
    setLoading(true);
    let query = supabase
      .from('notifications')
      .select(
        'id, user_id, channel, title, message, delivery_status, sent_at, created_at, type, priority, related_module, contact_phone'
      )
      .order('created_at', { ascending: false })
      .limit(500);

    if (isPersonalView) query = query.eq('user_id', currentUser.id);

    const { data, error } = await query;
    if (error) console.error('Error fetching notifications:', error.message);
    setNotifications(data || []);
    setLoading(false);
  }

  async function markAsSent(ids: string[]) {
    if (!canManage || ids.length === 0) return;
    const { error } = await supabase
      .from('notifications')
      .update({ delivery_status: 'sent', sent_at: new Date().toISOString() })
      .in('id', ids);
    if (error) {
      alert(t('notifications.updateFailed', { message: error.message }));
      return;
    }
    fetchNotifications();
  }

  async function deleteNotification(ids: string[]) {
    if (!canManage || ids.length === 0) return;
    const confirmed = await confirmDialog(
      ids.length > 1
        ? t('notifications.confirmDeleteMulti', { count: ids.length })
        : t('notifications.confirmDelete'),
      { variant: 'danger', confirmLabel: t('common.delete') }
    );
    if (!confirmed) return;
    const { error } = await supabase.from('notifications').delete().in('id', ids);
    if (error) {
      alert(t('notifications.deleteFailed', { message: error.message }));
      return;
    }
    fetchNotifications();
  }

  function sendOnWhatsApp(item: NotificationItem) {
    const digits = item.contact_phone ? item.contact_phone.replace(/\D/g, '') : '';
    window.open(`https://wa.me/${digits}?text=${encodeURIComponent(item.message)}`, '_blank');
  }

  const groups = useMemo(() => groupNotifications(notifications), [notifications]);

  const counts = useMemo(() => {
    const c = { todo: 0, all: groups.length, sent: 0, failed: 0, important: 0 };
    groups.forEach((g) => {
      const s = aggregateStatus(g.items);
      if (needsAction(g)) c.todo += 1;
      if (s === 'sent') c.sent += 1;
      if (s === 'failed') c.failed += 1;
      if (g.priority === 'high') c.important += 1;
    });
    return c;
  }, [groups]);

  // Start admins on "To do" when there is something to do.
  const activeView: View = view ?? (!isPersonalView && counts.todo > 0 ? 'todo' : 'all');

  const visible = groups.filter((g) => {
    const s = aggregateStatus(g.items);
    if (activeView === 'todo' && !needsAction(g)) return false;
    if (activeView === 'sent' && s !== 'sent') return false;
    if (activeView === 'failed' && s !== 'failed') return false;
    if (activeView === 'important' && g.priority !== 'high') return false;
    if (channel !== 'all' && !g.items.some((i) => i.channel === channel)) return false;
    const q = searchTerm.trim().toLowerCase();
    if (q) {
      const hay = `${g.title} ${stripHtml(g.message)} ${g.relatedModule || ''} ${g.items
        .map((i) => i.contact_phone || '')
        .join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const days = groupByDay(visible, language, t);

  const views: { id: View; label: string; count: number }[] = isPersonalView
    ? [
        { id: 'all', label: t('notifications.view.all'), count: counts.all },
        { id: 'important', label: t('notifications.view.important'), count: counts.important },
      ]
    : [
        { id: 'todo', label: t('notifications.view.todo'), count: counts.todo },
        { id: 'all', label: t('notifications.view.all'), count: counts.all },
        { id: 'sent', label: t('notifications.view.sent'), count: counts.sent },
        { id: 'failed', label: t('notifications.view.failed'), count: counts.failed },
      ];

  const channels = [
    { id: 'all', label: t('notifications.filter.allChannels') },
    { id: 'in_app', label: t('notifications.channel.inApp') },
    { id: 'whatsapp', label: t('notifications.channel.whatsapp') },
    { id: 'email', label: t('notifications.channel.email') },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl text-[#284342]">
            {isPersonalView ? t('notifications.myTitle') : t('notifications.title')}
          </h1>
          <p className="text-[#6b6b6b] mt-1">
            {isPersonalView ? t('notifications.mySubtitle') : t('notifications.subtitle')}
          </p>
        </div>
        <button
          onClick={fetchNotifications}
          className="px-4 py-2 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6] flex items-center gap-2 text-sm shrink-0"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          {t('notifications.refresh')}
        </button>
      </div>

      <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)] space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {views.map((v) => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              className={`px-3 py-1.5 rounded-full border text-sm ${
                activeView === v.id
                  ? 'bg-[#284342] text-[#e9da95] border-[#284342]'
                  : 'border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6]'
              } ${v.id === 'todo' && v.count > 0 && activeView !== 'todo' ? 'border-amber-300 bg-amber-50' : ''}`}
            >
              {v.label} · {v.count}
            </button>
          ))}
          <div className="relative ml-auto w-full sm:w-72">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6b6b6b]" />
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('notifications.searchPlaceholder')}
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[rgba(40,67,66,0.2)] text-sm"
            />
          </div>
        </div>
        {!isPersonalView && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-[#6b6b6b]">{t('notifications.sentBy')}</span>
            {channels.map((c) => (
              <button
                key={c.id}
                onClick={() => setChannel(c.id)}
                className={`px-2.5 py-1 rounded-full text-xs border ${
                  channel === c.id
                    ? 'bg-[#e9da95]/50 border-[#d8c77a] text-[#284342]'
                    : 'border-transparent text-[#6b6b6b] hover:bg-[#f8f8f6]'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
        {activeView === 'todo' && !isPersonalView && (
          <p className="text-xs text-[#6b6b6b]">{t('notifications.todoHint')}</p>
        )}
      </div>

      {loading && (
        <div className="bg-white rounded-xl p-8 text-center text-[#6b6b6b] border border-[rgba(40,67,66,0.1)]">
          {t('notifications.loading')}
        </div>
      )}

      {!loading && days.length === 0 && (
        <div className="bg-white rounded-xl p-10 text-center border border-[rgba(40,67,66,0.1)]">
          <CheckCircle2 size={28} className="mx-auto text-green-700 mb-2" />
          <p className="text-[#284342]">
            {activeView === 'todo' ? t('notifications.todoEmpty') : t('notifications.empty')}
          </p>
        </div>
      )}

      {!loading &&
        days.map((day) => (
          <section key={day.key} className="space-y-2">
            <h2 className="text-xs uppercase tracking-wide text-[#6b6b6b] px-1">
              {day.label} · {day.groups.length}
            </h2>
            <div className="bg-white rounded-xl border border-[rgba(40,67,66,0.1)] divide-y divide-[rgba(40,67,66,0.08)] overflow-hidden">
              {day.groups.map((group) => (
                <NotificationRow
                  key={group.key}
                  group={group}
                  isNew={!!seenBefore && new Date(group.createdAt).getTime() > seenBefore}
                  showDelivery={!isPersonalView}
                  canManage={canManage}
                  onMarkSent={markAsSent}
                  onDelete={deleteNotification}
                  onSendWhatsApp={sendOnWhatsApp}
                />
              ))}
            </div>
          </section>
        ))}
    </div>
  );
}

function NotificationRow({
  group,
  isNew,
  showDelivery,
  canManage,
  onMarkSent,
  onDelete,
  onSendWhatsApp,
}: {
  group: NotificationGroup;
  isNew: boolean;
  showDelivery: boolean;
  canManage: boolean;
  onMarkSent: (ids: string[]) => void;
  onDelete: (ids: string[]) => void;
  onSendWhatsApp: (item: NotificationItem) => void;
}) {
  const { t, language } = useLanguage();
  const [expanded, setExpanded] = useState(false);

  const preview = stripHtml(group.message);
  const isLong = preview.length > 140;
  const pendingIds = group.items.filter((i) => i.delivery_status === 'pending').map((i) => i.id);
  const whatsappToSend = group.items.find(
    (i) => i.channel === 'whatsapp' && i.delivery_status !== 'sent'
  );
  const role = getCurrentUser().role;
  const target = relatedPath(group);
  const link = target && canAccessPath(role, target) ? target : null;
  const kind = kindOf(group);
  const time = new Date(group.createdAt);

  return (
    <div className={`p-4 flex items-start gap-3 hover:bg-[#f8f8f6]/70 ${needsAction(group) && showDelivery ? 'bg-amber-50/40' : ''}`}>
      <div className={`p-2.5 rounded-lg shrink-0 ${kind.bg}`}>{kind.icon}</div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          {isNew && <span className="w-2 h-2 rounded-full bg-[#c9a227]" title={t('notifications.new')} />}
          <h3 className="text-[#284342] font-medium">{group.title}</h3>
          {group.priority === 'high' && (
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
              {t('notifications.priority.high')}
            </span>
          )}
        </div>

        {preview && (
          <p className={`text-sm text-[#6b6b6b] mt-0.5 ${expanded ? 'whitespace-pre-line' : 'line-clamp-2'}`}>
            {expanded || !isLong ? preview : `${preview.slice(0, 140)}…`}
            {isLong && (
              <button
                onClick={() => setExpanded((p) => !p)}
                className="ml-1 inline-flex items-center gap-0.5 text-xs text-[#284342] hover:underline"
              >
                {expanded ? t('notifications.showLess') : t('notifications.showMore')}
                {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            )}
          </p>
        )}

        <div className="flex items-center gap-2 flex-wrap mt-2 text-xs text-[#6b6b6b]">
          <span title={time.toLocaleString()}>
            {time.toLocaleTimeString(language === 'zh' ? 'zh-CN' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}
          </span>
          {group.relatedModule && <span>· {group.relatedModule}</span>}
          {showDelivery &&
            group.items.map((item) => (
              <ChannelChip key={item.id} item={item} t={t} />
            ))}
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
        {canManage && whatsappToSend && (
          <button
            onClick={() => onSendWhatsApp(whatsappToSend)}
            className="px-3 py-1.5 rounded-lg bg-green-700 text-white text-xs flex items-center gap-1.5 hover:bg-green-800"
            title={whatsappToSend.contact_phone || ''}
          >
            <MessageCircle size={14} />
            {t('notifications.sendWhatsapp')}
          </button>
        )}
        {canManage && pendingIds.length > 0 && needsAction(group) && (
          <button
            onClick={() => onMarkSent(pendingIds)}
            className="px-3 py-1.5 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] text-xs flex items-center gap-1.5 hover:bg-[#f8f8f6]"
          >
            <CheckCircle2 size={14} />
            {t('notifications.markDone')}
          </button>
        )}
        {link && (
          <Link
            to={link}
            className="px-3 py-1.5 rounded-lg text-[#284342] text-xs flex items-center gap-1 hover:bg-[#e9da95]/30"
          >
            {t('notifications.open')} <ArrowRight size={13} />
          </Link>
        )}
        {canManage && (
          <button
            onClick={() => onDelete(group.items.map((i) => i.id))}
            className="p-1.5 rounded-lg hover:bg-red-50"
            title={t('common.delete')}
          >
            <Trash2 size={15} className="text-red-600" />
          </button>
        )}
      </div>
    </div>
  );
}

function ChannelChip({ item, t }: { item: NotificationItem; t: (k: string) => string }) {
  const s = item.delivery_status;
  const tone =
    s === 'sent'
      ? 'bg-green-50 text-green-700 border-green-200'
      : s === 'failed'
      ? 'bg-red-50 text-red-700 border-red-200'
      : 'bg-amber-50 text-amber-800 border-amber-200';
  const Icon = item.channel === 'whatsapp' ? MessageCircle : item.channel === 'email' ? Mail : Bell;
  const channelLabel =
    item.channel === 'in_app'
      ? t('notifications.channel.inApp')
      : item.channel === 'whatsapp'
      ? t('notifications.channel.whatsapp')
      : item.channel === 'email'
      ? t('notifications.channel.email')
      : item.channel;
  const statusKey = `notifications.status.${s}`;
  const statusLabel = t(statusKey) === statusKey ? s : t(statusKey);
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${tone}`}>
      <Icon size={11} />
      {channelLabel}: {statusLabel}
    </span>
  );
}

// ---------- helpers ----------

function stripHtml(message: string) {
  if (!message) return '';
  if (!/<[a-z][\s\S]*>/i.test(message)) return message;
  const parsed = new DOMParser().parseFromString(message.replace(/</g, ' <'), 'text/html');
  return (parsed.body.textContent || '').replace(/\s+/g, ' ').trim();
}

const PRIORITY_RANK: Record<string, number> = { high: 2, normal: 1, low: 0 };

// Rows fired together by one event (same title + module, same minute) become one group.
function groupNotifications(items: NotificationItem[]): NotificationGroup[] {
  const groups = new Map<string, NotificationGroup>();
  items.forEach((item) => {
    const minute = Math.floor(new Date(item.created_at).getTime() / 60000);
    const key = `${item.related_module || 'system'}|${item.title}|${minute}`;
    const g = groups.get(key);
    if (!g) {
      groups.set(key, {
        key,
        title: item.title,
        message: item.message,
        priority: item.priority || 'normal',
        relatedModule: item.related_module || null,
        type: item.type || null,
        createdAt: item.created_at,
        items: [item],
      });
      return;
    }
    g.items.push(item);
    // Prefer a plain-text message (in-app / WhatsApp) over an HTML email body.
    if (/<[a-z][\s\S]*>/i.test(g.message) && !/<[a-z][\s\S]*>/i.test(item.message)) g.message = item.message;
    if ((PRIORITY_RANK[item.priority || 'normal'] || 0) > (PRIORITY_RANK[g.priority] || 0)) g.priority = item.priority || 'normal';
    if (!g.type || g.type === 'email') g.type = item.type || g.type;
    if (new Date(item.created_at) < new Date(g.createdAt)) g.createdAt = item.created_at;
  });
  return Array.from(groups.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

function aggregateStatus(items: NotificationItem[]): Status {
  if (items.some((i) => i.delivery_status === 'failed')) return 'failed';
  if (items.every((i) => i.delivery_status === 'sent')) return 'sent';
  return 'pending';
}

// What still needs a person: a WhatsApp message nobody has sent yet, or a failure.
// (A pending in-app row is just waiting to be read, so it isn't a job for the office.)
function needsAction(g: NotificationGroup) {
  return g.items.some(
    (i) =>
      i.delivery_status === 'failed' ||
      (i.channel === 'whatsapp' && i.delivery_status === 'pending')
  );
}

function groupByDay(
  groups: NotificationGroup[],
  language: string,
  t: (k: string) => string
) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const out: { key: string; label: string; groups: NotificationGroup[] }[] = [];
  groups.forEach((g) => {
    const d = new Date(g.createdAt);
    d.setHours(0, 0, 0, 0);
    const key = d.toISOString();
    let day = out[out.length - 1];
    if (!day || day.key !== key) {
      const label =
        d.getTime() === today.getTime()
          ? t('notifications.day.today')
          : d.getTime() === yesterday.getTime()
          ? t('notifications.day.yesterday')
          : d.toLocaleDateString(language === 'zh' ? 'zh-CN' : 'en-GB', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric',
            });
      day = { key, label, groups: [] };
      out.push(day);
    }
    day.groups.push(g);
  });
  return out;
}

function kindOf(g: NotificationGroup) {
  const text = `${g.type || ''} ${g.relatedModule || ''} ${g.title}`.toLowerCase();
  if (/receipt|payment|fee|installment/.test(text))
    return { icon: <Receipt size={18} className="text-red-700" />, bg: 'bg-red-50' };
  if (/registration|approv|account|student/.test(text))
    return { icon: <UserCheck size={18} className="text-[#284342]" />, bg: 'bg-[#e9da95]/30' };
  if (/portfolio|work|feedback/.test(text))
    return { icon: <Palette size={18} className="text-blue-700" />, bg: 'bg-blue-50' };
  if (/attendance|appointment|class|lesson|reschedule/.test(text))
    return { icon: <Clock size={18} className="text-amber-700" />, bg: 'bg-amber-50' };
  if (/whatsapp/.test(text))
    return { icon: <MessageCircle size={18} className="text-green-700" />, bg: 'bg-green-50' };
  if (g.priority === 'high')
    return { icon: <AlertCircle size={18} className="text-red-700" />, bg: 'bg-red-50' };
  return { icon: <Bell size={18} className="text-[#284342]" />, bg: 'bg-[#f3f1ea]' };
}

// Where to go to deal with it.
function relatedPath(g: NotificationGroup): string | null {
  const text = `${g.type || ''} ${g.relatedModule || ''} ${g.title}`.toLowerCase();
  if (/receipt/.test(text)) return '/app/payments/receipts';
  if (/payment|fee|installment|outstanding/.test(text)) return '/app/payments/outstanding';
  if (/registration/.test(text)) return '/app/students/approval';
  if (/account approved|account/.test(text)) return null;
  if (/portfolio|feedback/.test(text)) return '/app/portfolio/submissions';
  if (/attendance/.test(text)) return '/app/attendance/daily';
  if (/reschedule/.test(text)) return '/app/reschedule-requests';
  if (/appointment|availability/.test(text)) return '/app/schedule';
  return null;
}
