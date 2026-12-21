import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ClipboardCheck, Sparkles, DoorOpen, PhoneCall, Package, ArrowRight } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLanguage } from '../../context/LanguageContext';
import { getCurrentUser } from '../../utils/session';
import { canAccessPath } from '../../utils/permissions';
import { fetchStaffOptions, localDate, localTime } from '../../utils/staff';
import { isImportedStockAmount } from '../../utils/stock';

// The day on one screen: today's classes (with a link straight into
// attendance), makeup jobs, which rooms are busy right now, enquiries to
// follow up and stock running low. Each card links to the page that does
// the job, already filtered.

interface Ev {
  id: string;
  source_table: string;
  source_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  venue_id: string | null;
  teacher_id: string | null;
}

// With teacherId the board shows only that person's makeup jobs, and
// classesSlot (the teacher's own class list) takes the place of the
// academy-wide classes card. Rooms stay academy-wide so they can still see
// what is free.
export default function TodayBoard({
  teacherId,
  classesSlot,
}: { teacherId?: string; classesSlot?: React.ReactNode } = {}) {
  const { t } = useLanguage();
  const role = getCurrentUser().role;
  const can = (p: string) => canAccessPath(role, p);
  const today = localDate();

  const [events, setEvents] = useState<Ev[]>([]);
  const [rooms, setRooms] = useState<{ id: string; name: string }[]>([]);
  const [unconfirmed, setUnconfirmed] = useState<Set<string>>(new Set());
  const [followUps, setFollowUps] = useState<{ id: string; name: string; source: string; status: string }[]>([]);
  const [lowStock, setLowStock] = useState<{ id: string; name: string; balance: number }[] | null>(null);
  const [stockCheckCount, setStockCheckCount] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const [staffNames, setStaffNames] = useState<Record<string, string>>({});

  useEffect(() => {
    load();
    fetchStaffOptions().then((list) => setStaffNames(Object.fromEntries(list.map((x) => [x.id, x.name]))));
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    const start = new Date(`${today}T00:00:00`).toISOString();
    const end = new Date(`${today}T23:59:59`).toISOString();
    const [ev, rm, leads] = await Promise.all([
      supabase
        .from('calendar_events')
        .select('id, source_table, source_id, title, starts_at, ends_at, venue_id, teacher_id')
        .neq('status', 'cancelled')
        .lt('starts_at', end)
        .gt('ends_at', start)
        .order('starts_at'),
      supabase.from('classrooms').select('id, room_name').order('room_name'),
      can('/app/crm')
        ? supabase
            .from('crm_leads')
            .select('id, name, source, status')
            .in('status', ['New', 'Contacted', 'Interested'])
            .order('created_at', { ascending: false })
            .limit(6)
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const list = (ev.data || []) as Ev[];
    setEvents(list);
    setRooms((rm.data || []).map((r: any) => ({ id: r.id, name: r.room_name })));
    setFollowUps((leads.data || []) as any[]);

    const jobIds = list.filter((e) => e.source_table === 'service_bookings').map((e) => e.source_id);
    if (jobIds.length) {
      const { data } = await supabase.from('service_bookings').select('id, confirmed').in('id', jobIds);
      setUnconfirmed(new Set((data || []).filter((b: any) => !b.confirmed).map((b: any) => b.id)));
    }

    if (can('/app/stock')) {
      const [p, m] = await Promise.all([
        supabase.from('stock_products').select('id, name, low_stock_level, unit').eq('active', true),
        supabase.from('stock_balances').select('product_id, balance'),
      ]);
      if (!p.error && !m.error) {
        const bal: Record<string, number> = {};
        (m.data || []).forEach((mv: any) => {
          bal[mv.product_id] = Number(mv.balance);
        });
        const needsCount = (x: any) => isImportedStockAmount(x.unit) && (bal[x.id] ?? 0) === 0;
        setStockCheckCount((p.data || []).filter(needsCount).length);
        setLowStock(
          (p.data || [])
            .filter((x: any) => !needsCount(x) && ((bal[x.id] ?? 0) <= x.low_stock_level || (bal[x.id] ?? 0) <= 0))
            .map((x: any) => ({ id: x.id, name: x.name, balance: bal[x.id] ?? 0 }))
        );
      }
    }
  }

  const classes = events.filter((e) => e.source_table === 'lessons' || e.source_table === 'makeup_classes');
  const jobs = events.filter(
    (e) => e.source_table === 'service_bookings' && (!teacherId || e.teacher_id === teacherId)
  );
  const busyNow = (roomId: string) =>
    events.find((e) => e.venue_id === roomId && new Date(e.starts_at) <= now && now < new Date(e.ends_at));
  const nextIn = (roomId: string) =>
    events.find((e) => e.venue_id === roomId && new Date(e.starts_at) > now);

  const card = 'bg-white rounded-xl p-5 border border-[rgba(40,67,66,0.1)]';
  const head = (icon: React.ReactNode, title: string, to?: string) => (
    <div className="flex items-center justify-between gap-3 mb-3">
      <h2 className="text-base text-[#284342] flex items-center gap-2 min-w-0">
        {icon}
        {title}
      </h2>
      {to && can(to.split('?')[0]) && (
        <Link to={to} className="shrink-0 text-xs text-[#284342] hover:underline flex items-center gap-1">
          {t('today.open')} <ArrowRight size={12} />
        </Link>
      )}
    </div>
  );
  const empty = (text: string) => <p className="text-sm text-[#6b6b6b]">{text}</p>;

  return (
    <div className="space-y-4">

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {classesSlot ?? (<div className={card}>
          {head(<ClipboardCheck size={18} />, t('today.classes', { count: classes.length }), '/app/schedule')}
          {classes.length === 0 && empty(t('today.noClasses'))}
          <div className="space-y-2">
            {classes.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#f8f8f6]">
                <div className="min-w-0">
                  <p className="text-sm text-[#284342] truncate">{c.title}</p>
                  <p className="text-xs text-[#6b6b6b]">
                    {localTime(c.starts_at)}–{localTime(c.ends_at)}
                    {c.teacher_id && staffNames[c.teacher_id] && ` · ${staffNames[c.teacher_id]}`}
                    {c.venue_id && ` · ${rooms.find((r) => r.id === c.venue_id)?.name || ''}`}
                  </p>
                </div>
                {c.source_table === 'lessons' && can('/app/attendance/daily') && (
                  <Link
                    to={`/app/attendance/daily?date=${today}&lesson=${c.source_id}`}
                    className="shrink-0 text-xs px-3 py-1.5 rounded-md bg-[#284342] text-[#e9da95]"
                  >
                    {t('unifiedCalendar.takeAttendance')}
                  </Link>
                )}
              </div>
            ))}
          </div>
        </div>)}

        <div className={card}>
          {head(<Sparkles size={18} />, t('today.makeupJobs', { count: jobs.length }), '/app/makeup-bookings')}
          {jobs.length === 0 && empty(t('today.noJobs'))}
          <div className="space-y-2">
            {jobs.map((j) => (
              <div key={j.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#f8f8f6]">
                <div className="min-w-0">
                  <p className="text-sm text-[#284342] truncate">{j.title}</p>
                  <p className="text-xs text-[#6b6b6b]">{localTime(j.starts_at)}</p>
                </div>
                <span
                  className={`shrink-0 text-[11px] px-2 py-1 rounded-full ${
                    !j.teacher_id
                      ? 'bg-red-50 text-red-700'
                      : unconfirmed.has(j.source_id)
                      ? 'bg-yellow-50 text-yellow-700'
                      : 'bg-green-50 text-green-700'
                  }`}
                >
                  {!j.teacher_id ? t('makeup.noMua') : unconfirmed.has(j.source_id) ? t('makeup.status.notConfirmed') : t('makeup.status.confirmed')}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className={card}>
          {head(<DoorOpen size={18} />, t('today.roomsNow'), '/app/classes/allocation')}
          {rooms.length === 0 && empty(t('classroomAllocation.rooms.none'))}
          <div className="space-y-2">
            {rooms.map((r) => {
              const busy = busyNow(r.id);
              const next = nextIn(r.id);
              return (
                <div key={r.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#f8f8f6]">
                  <div className="min-w-0">
                    <p className="text-sm text-[#284342] truncate">{r.name}</p>
                    <p className="text-xs text-[#6b6b6b] truncate">
                      {busy
                        ? t('today.until', { title: busy.title, time: localTime(busy.ends_at) })
                        : next
                        ? t('today.next', { time: localTime(next.starts_at), title: next.title })
                        : t('today.freeAllDay')}
                    </p>
                  </div>
                  <span className={`shrink-0 text-[11px] px-2 py-1 rounded-full ${busy ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
                    {busy ? t('classroomAllocation.status.occupied') : t('classroomAllocation.status.available')}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {can('/app/crm') && (
          <div className={card}>
            {head(<PhoneCall size={18} />, t('today.followUps', { count: followUps.length }), '/app/crm')}
            {followUps.length === 0 && empty(t('today.noFollowUps'))}
            <div className="space-y-2">
              {followUps.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#f8f8f6]">
                  <p className="text-sm text-[#284342] truncate">{l.name}</p>
                  <span className="shrink-0 text-[11px] px-2 py-1 rounded-full border text-[#284342]">{l.source || '-'}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {lowStock && (
          <div className={card}>
            {head(<Package size={18} />, t('today.lowStock', { count: lowStock.length }), '/app/stock')}
            {stockCheckCount > 0 && <p className="text-sm text-amber-800 mb-2">{stockCheckCount} {t('stock.needsCheck')}</p>}
            {lowStock.length === 0 && stockCheckCount === 0 && empty(t('today.stockOk'))}
            <div className="space-y-2">
              {lowStock.slice(0, 6).map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#f8f8f6]">
                  <p className="text-sm text-[#284342] truncate">{s.name}</p>
                  <span className="shrink-0 text-[11px] px-2 py-1 rounded-full bg-red-50 text-red-700">
                    {t('stock.balanceShort', { count: s.balance })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
