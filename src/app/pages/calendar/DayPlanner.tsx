import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, X, AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getCurrentUser } from '../../utils/session';
import { canAccessPath } from '../../utils/permissions';
import { useLanguage } from '../../context/LanguageContext';
import { fetchStaffOptions, localDate, localTime, StaffOption } from '../../utils/staff';

// One screen for the whole day: a row per person (or per room), every
// class, makeup job, room rental and event on a time line, clashes in red,
// and a "Needs action" strip for what must be fixed today.

const START_HOUR = 6;
const END_HOUR = 22;
const HOURS = END_HOUR - START_HOUR;
const ROW_H = 52;

interface CalEvent {
  id: string;
  event_type: string;
  source_table: string;
  source_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  teacher_id: string | null;
  venue_id: string | null;
  status: string;
}

interface Lane {
  id: string;
  label: string;
  sub?: string;
  events: CalEvent[];
  kind: 'staff' | 'room' | 'unassigned' | 'other';
}

const KIND_STYLE: Record<string, string> = {
  lessons: 'bg-[#284342] text-[#f8f8f6] border-[#284342]',
  makeup_classes: 'bg-[#3d5c5a] text-[#f8f8f6] border-[#3d5c5a]',
  service_bookings: 'bg-[#f3e7b3] text-[#284342] border-[#d9c46e]',
  room_rentals: 'bg-[#f6ddd6] text-[#7a2e1c] border-[#e2b2a4]',
  event_occurrences: 'bg-[#dde7f5] text-[#1e3a64] border-[#b5c8e6]',
  appointments: 'bg-white text-[#284342] border-[rgba(40,67,66,0.3)]',
};

function minutesFromStart(iso: string, day: string) {
  const d = new Date(iso);
  const dayStart = new Date(`${day}T00:00:00`);
  return (d.getTime() - dayStart.getTime()) / 60000 - START_HOUR * 60;
}

function overlaps(a: CalEvent, b: CalEvent) {
  return new Date(a.starts_at) < new Date(b.ends_at) && new Date(b.starts_at) < new Date(a.ends_at);
}

/** Put overlapping events on separate rows; returns row index per event id. */
function stack(events: CalEvent[]) {
  const rows: CalEvent[][] = [];
  const rowOf: Record<string, number> = {};
  [...events]
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .forEach((ev) => {
      let r = rows.findIndex((row) => row.every((o) => !overlaps(o, ev)));
      if (r === -1) {
        rows.push([]);
        r = rows.length - 1;
      }
      rows[r].push(ev);
      rowOf[ev.id] = r;
    });
  return { rowOf, rowCount: Math.max(1, rows.length) };
}

export default function DayPlanner() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const currentUser = getCurrentUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const day = searchParams.get('date') || localDate();
  const [groupBy, setGroupBy] = useState<'staff' | 'room'>(
    searchParams.get('by') === 'room' ? 'room' : 'staff'
  );

  const [events, setEvents] = useState<CalEvent[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [rooms, setRooms] = useState<{ id: string; name: string }[]>([]);
  const [unconfirmed, setUnconfirmed] = useState<Set<string>>(new Set());
  const [pendingReschedules, setPendingReschedules] = useState(0);
  const [loading, setLoading] = useState(true);
  const [slot, setSlot] = useState<{ laneId: string; laneKind: string; time: string } | null>(null);

  const can = (path: string) => canAccessPath(currentUser.role, path);

  useEffect(() => {
    fetchStaffOptions().then(setStaff);
    supabase
      .from('classrooms')
      .select('id, room_name')
      .order('room_name')
      .then(({ data }) => setRooms((data || []).map((r: any) => ({ id: r.id, name: r.room_name }))));
    supabase
      .from('reschedule_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .then(({ count }) => setPendingReschedules(count || 0));
  }, []);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  async function load() {
    setLoading(true);
    const dayStart = new Date(`${day}T00:00:00`).toISOString();
    const dayEnd = new Date(`${day}T23:59:59`).toISOString();
    const { data, error } = await supabase
      .from('calendar_events')
      .select('id, event_type, source_table, source_id, title, starts_at, ends_at, teacher_id, venue_id, status')
      .neq('status', 'cancelled')
      .lt('starts_at', dayEnd)
      .gt('ends_at', dayStart)
      .order('starts_at');
    if (error) console.error('Failed to load day:', error.message);
    const list = (data || []) as CalEvent[];
    setEvents(list);

    const bookingIds = list.filter((e) => e.source_table === 'service_bookings').map((e) => e.source_id);
    if (bookingIds.length) {
      const { data: sb } = await supabase.from('service_bookings').select('id, confirmed').in('id', bookingIds);
      setUnconfirmed(new Set((sb || []).filter((b: any) => !b.confirmed).map((b: any) => b.id)));
    } else {
      setUnconfirmed(new Set());
    }
    setLoading(false);
  }

  function shiftDay(delta: number) {
    const d = new Date(`${day}T12:00:00`);
    d.setDate(d.getDate() + delta);
    setDay(localDate(d));
  }

  function setDay(value: string) {
    const next = new URLSearchParams(searchParams);
    next.set('date', value);
    setSearchParams(next, { replace: true });
    setSlot(null);
  }

  function chooseGroup(by: 'staff' | 'room') {
    setGroupBy(by);
    const next = new URLSearchParams(searchParams);
    next.set('by', by);
    setSearchParams(next, { replace: true });
    setSlot(null);
  }

  const lanes: Lane[] = useMemo(() => {
    if (groupBy === 'room') {
      const byRoom: Lane[] = rooms.map((r) => ({
        id: r.id,
        label: r.name,
        kind: 'room',
        events: events.filter((e) => e.venue_id === r.id),
      }));
      const noRoom = events.filter((e) => !e.venue_id || !rooms.some((r) => r.id === e.venue_id));
      if (noRoom.length) byRoom.push({ id: 'none', label: t('planner.noRoom'), sub: t('planner.noRoomSub'), kind: 'other', events: noRoom });
      return byRoom;
    }
    const byStaff: Lane[] = staff.map((s) => ({
      id: s.id,
      label: s.name,
      kind: 'staff',
      events: events.filter((e) => e.teacher_id === s.id),
    }));
    // Busy people first, then the rest, so the day reads top-down.
    byStaff.sort((a, b) => Number(b.events.length > 0) - Number(a.events.length > 0));
    const unassigned = events.filter((e) => !e.teacher_id && e.source_table === 'service_bookings');
    byStaff.push({ id: 'unassigned', label: t('planner.unassigned'), sub: t('planner.unassignedSub'), kind: 'unassigned', events: unassigned });
    const other = events.filter((e) => !e.teacher_id && e.source_table !== 'service_bookings');
    if (other.length) byStaff.push({ id: 'other', label: t('planner.roomsEvents'), sub: t('planner.roomsEventsSub'), kind: 'other', events: other });
    return byStaff;
  }, [groupBy, rooms, staff, events, t]);

  // A clash = two events in one staff/room lane at the same time.
  const clashIds = useMemo(() => {
    const ids = new Set<string>();
    lanes
      .filter((l) => l.kind === 'staff' || l.kind === 'room')
      .forEach((l) =>
        l.events.forEach((a, i) =>
          l.events.slice(i + 1).forEach((b) => {
            if (overlaps(a, b)) {
              ids.add(a.id);
              ids.add(b.id);
            }
          })
        )
      );
    return ids;
  }, [lanes]);

  const unassignedJobs = events.filter((e) => e.source_table === 'service_bookings' && !e.teacher_id);
  const unconfirmedJobs = events.filter((e) => e.source_table === 'service_bookings' && unconfirmed.has(e.source_id));
  const counts = {
    lessons: events.filter((e) => e.source_table === 'lessons' || e.source_table === 'makeup_classes').length,
    service_bookings: events.filter((e) => e.source_table === 'service_bookings').length,
    room_rentals: events.filter((e) => e.source_table === 'room_rentals').length,
    event_occurrences: events.filter((e) => e.source_table === 'event_occurrences').length,
  };

  function openEvent(e: CalEvent) {
    const date = localDate(new Date(e.starts_at));
    const target: Record<string, string> = {
      lessons: `/app/attendance/daily?date=${date}&lesson=${e.source_id}`,
      makeup_classes: '/app/attendance/makeup',
      service_bookings: '/app/makeup-bookings',
      room_rentals: `/app/classes/allocation?date=${date}`,
      event_occurrences: '/app/events',
    };
    const path = target[e.source_table] || '/app/calendar';
    if (can(path.split('?')[0])) navigate(path);
  }

  function clickLane(ev: React.MouseEvent<HTMLDivElement>, lane: Lane) {
    if (ev.target !== ev.currentTarget) return;
    const rect = ev.currentTarget.getBoundingClientRect();
    const mins = Math.max(0, Math.min(HOURS * 60 - 30, ((ev.clientX - rect.left) / rect.width) * HOURS * 60));
    const rounded = Math.floor(mins / 30) * 30 + START_HOUR * 60;
    const time = `${String(Math.floor(rounded / 60)).padStart(2, '0')}:${String(rounded % 60).padStart(2, '0')}`;
    setSlot({ laneId: lane.id, laneKind: lane.kind, time });
  }

  const quickAdds = slot
    ? [
        {
          label: t('planner.add.makeup'),
          path: `/app/makeup-bookings?new=1&date=${day}&time=${slot.time}${slot.laneKind === 'staff' ? `&staff=${slot.laneId}` : ''}`,
        },
        { label: t('planner.add.class'), path: `/app/classes/scheduling?date=${day}` },
        {
          label: t('planner.add.rental'),
          path: `/app/classes/allocation?new=1&date=${day}&time=${slot.time}${slot.laneKind === 'room' ? `&room=${slot.laneId}` : ''}`,
        },
        { label: t('planner.add.event'), path: '/app/events' },
      ].filter((q) => can(q.path.split('?')[0]))
    : [];

  const isToday = day === localDate();
  const nowLeft = isToday ? (minutesFromStart(new Date().toISOString(), day) / (HOURS * 60)) * 100 : -1;
  const dayLabel = new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });

  const needs = [
    clashIds.size > 0 && { key: 'clash', title: t('planner.needs.clash', { count: clashIds.size }), sub: t('planner.needs.clashSub'), to: null },
    unassignedJobs.length > 0 && {
      key: 'mua',
      title: t('planner.needs.noMua', { count: unassignedJobs.length }),
      sub: unassignedJobs.map((e) => `${localTime(e.starts_at)} ${e.title}`).join(' · '),
      to: '/app/makeup-bookings',
    },
    unconfirmedJobs.length > 0 && {
      key: 'confirm',
      title: t('planner.needs.notConfirmed', { count: unconfirmedJobs.length }),
      sub: unconfirmedJobs.map((e) => `${localTime(e.starts_at)} ${e.title}`).join(' · '),
      to: '/app/makeup-bookings',
    },
    pendingReschedules > 0 && {
      key: 'resched',
      title: t('planner.needs.reschedules', { count: pendingReschedules }),
      sub: t('planner.needs.reschedulesSub'),
      to: '/app/reschedule-requests',
    },
  ].filter(Boolean) as { key: string; title: string; sub: string; to: string | null }[];

  const seg = (active: boolean) =>
    `px-4 py-2 rounded-lg text-sm transition-colors ${active ? 'bg-[#e9da95]/60 text-[#284342]' : 'text-[#284342] hover:bg-[#f8f8f6]'}`;

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl text-[#284342]">{t('planner.title')}</h1>
          <p className="text-[#6b6b6b] mt-1">{t('planner.subtitle')}</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {can('/app/makeup-bookings') && (
            <Link to={`/app/makeup-bookings?new=1&date=${day}`} className="px-5 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e]">
              + {t('planner.add.makeup')}
            </Link>
          )}
          {can('/app/classes/scheduling') && (
            <Link to={`/app/classes/scheduling?date=${day}`} className="px-5 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6]">
              + {t('planner.add.class')}
            </Link>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl p-3 border border-[rgba(40,67,66,0.1)] flex flex-wrap items-center gap-3">
        <button onClick={() => shiftDay(-1)} className="p-2 rounded-lg border border-[rgba(40,67,66,0.2)] hover:bg-[#f8f8f6]" aria-label={t('planner.prev')}>
          <ChevronLeft size={18} />
        </button>
        <button onClick={() => setDay(localDate())} className="px-4 py-2 rounded-lg border border-[rgba(40,67,66,0.2)] text-sm hover:bg-[#f8f8f6]">
          {t('planner.today')}
        </button>
        <button onClick={() => shiftDay(1)} className="p-2 rounded-lg border border-[rgba(40,67,66,0.2)] hover:bg-[#f8f8f6]" aria-label={t('planner.next')}>
          <ChevronRight size={18} />
        </button>
        <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="px-3 py-2 rounded-lg border border-[rgba(40,67,66,0.2)] text-sm" />
        <span className="text-lg text-[#284342]">{dayLabel}</span>
        <div className="flex-1" />
        <div className="flex gap-1 p-1 rounded-lg border border-[rgba(40,67,66,0.12)]">
          <span className={seg(true)}>{t('planner.day')}</span>
          {can('/app/calendar') && (
            <Link to="/app/calendar" className={seg(false)}>
              {t('planner.weekMonth')}
            </Link>
          )}
        </div>
        <div className="flex gap-1 p-1 rounded-lg border border-[rgba(40,67,66,0.12)]">
          <button className={seg(groupBy === 'staff')} onClick={() => chooseGroup('staff')}>{t('planner.byStaff')}</button>
          <button className={seg(groupBy === 'room')} onClick={() => chooseGroup('room')}>{t('planner.byRoom')}</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        {[
          ['lessons', t('planner.legend.classes'), counts.lessons],
          ['service_bookings', t('planner.legend.makeup'), counts.service_bookings],
          ['room_rentals', t('planner.legend.rentals'), counts.room_rentals],
          ['event_occurrences', t('planner.legend.events'), counts.event_occurrences],
        ].map(([k, label, n]) => (
          <span key={k as string} className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-[rgba(40,67,66,0.1)]">
            <span className={`w-3 h-3 rounded-sm border ${KIND_STYLE[k as string]}`} />
            {label} <b>{n as number}</b>
          </span>
        ))}
      </div>

      {needs.length > 0 && (
        <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)]">
          <p className="text-[#284342] mb-3 flex items-center gap-2">
            <AlertTriangle size={16} className="text-[#c2410c]" />
            {t('planner.needs.title')}
            <span className="text-xs px-2 py-0.5 rounded-full bg-red-50 text-red-700">{needs.length}</span>
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {needs.map((n) => (
              <div key={n.key} className="p-3 rounded-lg bg-[#f8f8f6] border border-[rgba(40,67,66,0.08)]">
                <p className="text-sm text-[#284342]">{n.title}</p>
                <p className="text-xs text-[#6b6b6b] mt-1 line-clamp-2">{n.sub}</p>
                {n.to && can(n.to) && (
                  <Link to={n.to} className="inline-block mt-2 text-xs px-3 py-1.5 rounded-md bg-[#284342] text-[#e9da95]">
                    {t('planner.needs.fix')}
                  </Link>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-[rgba(40,67,66,0.1)] overflow-x-auto">
        <div className="min-w-[960px] p-4">
          <div className="flex">
            <div className="w-40 shrink-0" />
            <div className="flex-1 relative h-6">
              {Array.from({ length: HOURS }, (_, i) => (
                <span key={i} className="absolute text-xs text-[#6b6b6b]" style={{ left: `${(i / HOURS) * 100}%` }}>
                  {String(START_HOUR + i).padStart(2, '0')}
                </span>
              ))}
            </div>
          </div>

          {loading && <p className="py-8 text-center text-[#6b6b6b]">{t('planner.loading')}</p>}

          {!loading &&
            lanes.map((lane) => {
              const { rowOf, rowCount } = stack(lane.events);
              return (
                <div key={lane.id} className="flex border-t border-[rgba(40,67,66,0.08)]">
                  <div className="w-40 shrink-0 py-2 pr-3">
                    <p className="text-sm text-[#284342] truncate">{lane.label}</p>
                    {lane.sub && <p className="text-[11px] text-[#6b6b6b] truncate">{lane.sub}</p>}
                  </div>
                  <div
                    className="flex-1 relative cursor-copy"
                    style={{
                      height: rowCount * ROW_H + 8,
                      backgroundImage: `repeating-linear-gradient(to right, rgba(40,67,66,0.07) 0 1px, transparent 1px calc(100% / ${HOURS}))`,
                    }}
                    onClick={(e) => clickLane(e, lane)}
                    title={t('planner.clickToAdd')}
                  >
                    {nowLeft >= 0 && nowLeft <= 100 && (
                      <span className="absolute top-0 bottom-0 w-px bg-[#c2410c] pointer-events-none" style={{ left: `${nowLeft}%` }} />
                    )}
                    {slot && slot.laneId === lane.id && (
                      <span
                        className="absolute top-1 rounded-md border-2 border-dashed border-[#284342] bg-[#e9da95]/30 pointer-events-none"
                        style={{
                          left: `${((Number(slot.time.slice(0, 2)) * 60 + Number(slot.time.slice(3)) - START_HOUR * 60) / (HOURS * 60)) * 100}%`,
                          width: `${(60 / (HOURS * 60)) * 100}%`,
                          height: ROW_H - 6,
                        }}
                      />
                    )}
                    {lane.events.map((e) => {
                      const start = Math.max(0, minutesFromStart(e.starts_at, day));
                      const end = Math.min(HOURS * 60, minutesFromStart(e.ends_at, day));
                      if (end <= 0 || start >= HOURS * 60) return null;
                      const clash = clashIds.has(e.id);
                      const unconf = e.source_table === 'service_bookings' && unconfirmed.has(e.source_id);
                      return (
                        <button
                          key={e.id}
                          onClick={() => openEvent(e)}
                          title={`${localTime(e.starts_at)}–${localTime(e.ends_at)} ${e.title}`}
                          className={`absolute rounded-md border px-2 py-1 text-left overflow-hidden ${KIND_STYLE[e.source_table] || KIND_STYLE.appointments} ${
                            clash ? 'ring-2 ring-[#c2410c]' : ''
                          } ${!e.teacher_id && e.source_table === 'service_bookings' ? 'border-dashed' : ''}`}
                          style={{
                            left: `${(start / (HOURS * 60)) * 100}%`,
                            width: `calc(${((end - start) / (HOURS * 60)) * 100}% - 2px)`,
                            top: 4 + rowOf[e.id] * ROW_H,
                            height: ROW_H - 6,
                          }}
                        >
                          <span className="block text-xs truncate font-medium">
                            {localTime(e.starts_at)} {e.title}
                          </span>
                          <span className="block text-[11px] truncate opacity-80">
                            {clash ? t('planner.clash') : unconf ? t('planner.notConfirmed') : `${localTime(e.starts_at)}–${localTime(e.ends_at)}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

          {!loading && lanes.length === 0 && <p className="py-8 text-center text-[#6b6b6b]">{t('planner.noLanes')}</p>}
        </div>
      </div>

      {slot && (
        <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.15)] shadow-sm flex flex-wrap items-center gap-3">
          <span className="text-sm text-[#284342]">
            {t('planner.newAt', { time: slot.time, lane: lanes.find((l) => l.id === slot.laneId)?.label || '' })}
          </span>
          {quickAdds.map((q) => (
            <Link key={q.label} to={q.path} className="text-sm px-3 py-1.5 rounded-full border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#e9da95]/40">
              {q.label}
            </Link>
          ))}
          <button onClick={() => setSlot(null)} className="ml-auto p-1 rounded hover:bg-[#f8f8f6]" aria-label={t('planner.close')}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
