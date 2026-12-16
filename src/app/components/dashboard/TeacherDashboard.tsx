import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  Calendar,
  Clock,
  ClipboardList,
  CalendarClock,
  BadgeCheck,
  PartyPopper,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getCurrentUser } from '../../utils/session';
import { getCurrentTeacherId } from '../../utils/teacherAccess';
import { useLanguage } from '../../context/LanguageContext';
import TodayBoard from './TodayBoard';
import { localDate } from '../../utils/staff';

interface TodayLesson {
  id: string;
  title: string;
  time: string;
  room: string;
  studentCount: number;
  confirmed: boolean;
}

interface UnconfirmedLesson {
  id: string;
  title: string;
  date: string;
  time: string;
  room: string;
}

interface UpcomingEvent {
  id: string;
  title: string;
  datetime: string;
  eventKind: string;
}

export default function TeacherDashboard() {
  const currentUser = getCurrentUser();
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [teacherId, setTeacherId] = useState('');

  const [todayLessons, setTodayLessons] = useState<TodayLesson[]>([]);
  const [unconfirmedLessons, setUnconfirmedLessons] = useState<UnconfirmedLesson[]>([]);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [totalStudents, setTotalStudents] = useState(0);
  const [myEvents, setMyEvents] = useState<UpcomingEvent[]>([]);
  const [availabilityCount, setAvailabilityCount] = useState(0);
  const [toReview, setToReview] = useState(0);
  const [reschedules, setReschedules] = useState(0);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    setLoading(true);

    const id = await getCurrentTeacherId();
    setTeacherId(id);

    if (!id) {
      setLoading(false);
      return;
    }

    const today = localDate();

    const [lessonsRes, eventStaffRes, availabilityRes] = await Promise.all([
      supabase
        .from('lessons')
        .select(`
          id,
          lesson_title,
          lesson_datetime,
          teacher_confirmed_at,
          classrooms(room_name),
          course_modules(title),
          lesson_participants(id)
        `)
        .eq('teacher_id', id)
        .order('lesson_datetime', { ascending: true }),

      supabase
        .from('event_staff')
        .select(`
          id,
          event_occurrences(
            id,
            starts_at,
            status,
            events(title, event_kind)
          )
        `)
        .eq('user_id', currentUser.id)
        .limit(10),

      supabase
        .from('teacher_availability')
        .select('id', { count: 'exact', head: true })
        .eq('teacher_id', id)
        .eq('status', 'active')
        .gte('available_date', today),
    ]);

    const lessons = lessonsRes.data || [];

    const todays = lessons.filter(
      (l: any) => l.lesson_datetime && localDate(new Date(l.lesson_datetime)) === today
    );

    setTodayLessons(
      todays.map((lesson: any) => {
        const room = getSingle(lesson.classrooms);
        const module = getSingle(lesson.course_modules);

        return {
          id: lesson.id,
          title: module?.title || lesson.lesson_title || t('dashboard.teacher.fallback.class'),
          time: new Date(lesson.lesson_datetime).toTimeString().slice(0, 5),
          room: room?.room_name || '-',
          studentCount: (lesson.lesson_participants || []).length,
          confirmed: !!lesson.teacher_confirmed_at,
        };
      })
    );

    const nowIso = new Date().toISOString();
    setUnconfirmedLessons(
      lessons
        .filter((l: any) => !l.teacher_confirmed_at && l.lesson_datetime >= nowIso)
        .map((lesson: any) => {
          const room = getSingle(lesson.classrooms);
          const module = getSingle(lesson.course_modules);
          const dt = new Date(lesson.lesson_datetime);

          return {
            id: lesson.id,
            title: module?.title || lesson.lesson_title || t('dashboard.teacher.fallback.class'),
            date: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
            time: dt.toTimeString().slice(0, 5),
            room: room?.room_name || '-',
          };
        })
        .slice(0, 6)
    );

    const uniqueStudents = new Set<string>();
    lessons.forEach((lesson: any) => {
      (lesson.lesson_participants || []).forEach((p: any) => {
        if (p?.id) uniqueStudents.add(p.id);
      });
    });
    setTotalStudents(uniqueStudents.size);

    const nowIsoForEvents = new Date().toISOString();
    setMyEvents(
      (eventStaffRes.data || [])
        .map((row: any) => getSingle(row.event_occurrences))
        .filter(
          (occ: any) =>
            occ && occ.status === 'scheduled' && occ.starts_at >= nowIsoForEvents
        )
        .sort((a: any, b: any) => String(a.starts_at).localeCompare(String(b.starts_at)))
        .slice(0, 5)
        .map((occ: any) => {
          const eventInfo = getSingle(occ.events);
          return {
            id: occ.id,
            title: eventInfo?.title || t('dashboard.teacher.fallback.academyEvent'),
            datetime: occ.starts_at,
            eventKind: eventInfo?.event_kind || 'event',
          };
        })
    );

    setAvailabilityCount(availabilityRes.count || 0);

    // Things waiting for this teacher: student work to review, and
    // reschedule requests for their own classes.
    const [reviewRes, reschedRes] = await Promise.all([
      supabase
        .from('portfolio_items')
        .select('id, lessons!inner(teacher_id)', { count: 'exact', head: true })
        .eq('portfolio_status', 'submitted')
        .eq('lessons.teacher_id', id),
      supabase
        .from('reschedule_requests')
        .select('id, calendar_events!reschedule_requests_calendar_event_id_fkey!inner(teacher_id)', { count: 'exact', head: true })
        .eq('status', 'pending')
        .eq('calendar_events.teacher_id', id),
    ]);
    if (reviewRes.error) console.warn('Work to review:', reviewRes.error.message);
    if (reschedRes.error) console.warn('Reschedule requests:', reschedRes.error.message);
    setToReview(reviewRes.count || 0);
    setReschedules(reschedRes.count || 0);
    setLoading(false);
  }

  async function confirmLesson(lessonId: string) {
    setConfirmingId(lessonId);

    const { error } = await supabase
      .from('lessons')
      .update({ teacher_confirmed_at: new Date().toISOString() })
      .eq('id', lessonId);

    setConfirmingId(null);

    if (error) {
      console.error('Error confirming class:', error.message);
      return;
    }

    load();
  }

  const waiting = [
    {
      key: 'confirm',
      count: unconfirmedLessons.length,
      label: t('dashboard.teacher.needsConfirmation'),
      sub: t('dashboard.teacher.classesNotConfirmed'),
      to: '#confirm',
      icon: <BadgeCheck size={18} />,
    },
    {
      key: 'review',
      count: toReview,
      label: t('dashboard.teacher.toReview'),
      sub: t('dashboard.teacher.toReviewSub'),
      to: '/app/portfolio/feedback',
      icon: <ClipboardList size={18} />,
    },
    {
      key: 'reschedule',
      count: reschedules,
      label: t('nav.rescheduleRequests'),
      sub: t('dashboard.teacher.rescheduleSub'),
      to: '/app/reschedule-requests',
      icon: <CalendarClock size={18} />,
    },
    {
      key: 'availability',
      count: availabilityCount,
      label: t('dashboard.teacher.unavailableWindows'),
      sub: t('dashboard.teacher.markedUnavailable'),
      to: '/app/appointments/availability',
      icon: <Calendar size={18} />,
    },
  ];

  const myClassesCard = (
    <div className="bg-white rounded-xl p-5 border border-[rgba(40,67,66,0.1)]">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="text-base text-[#284342] flex items-center gap-2">
          <Clock size={18} />
          {t('dashboard.teacher.todayClasses')} · {todayLessons.length}
        </h2>
        <span className="text-xs text-[#6b6b6b]">
          {t('dashboard.teacher.myStudents')}: {totalStudents}
        </span>
      </div>
      {todayLessons.length === 0 && <p className="text-sm text-[#6b6b6b]">{t('dashboard.teacher.noClassesToday')}</p>}
      <div className="space-y-2">
        {todayLessons.map((lesson) => (
          <div key={lesson.id} className="p-3 rounded-lg bg-[#f8f8f6]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-[#6b6b6b]">{lesson.time}</span>
              <p className="text-sm text-[#284342]">{lesson.title}</p>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full ${
                  lesson.confirmed ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
                }`}
              >
                {lesson.confirmed ? t('dashboard.teacher.confirmed') : t('dashboard.teacher.unconfirmed')}
              </span>
            </div>
            <p className="text-xs text-[#6b6b6b] mt-1">
              {lesson.room} · {lesson.studentCount} {t('dashboard.teacher.studentsSuffix')}
            </p>
            <div className="flex gap-2 mt-2">
              {!lesson.confirmed && (
                <button
                  onClick={() => confirmLesson(lesson.id)}
                  disabled={confirmingId === lesson.id}
                  className="text-xs px-3 py-1.5 rounded-md border border-[rgba(40,67,66,0.25)] text-[#284342] hover:bg-white disabled:opacity-50"
                >
                  {confirmingId === lesson.id ? t('dashboard.teacher.confirming') : t('dashboard.teacher.confirm')}
                </button>
              )}
              <Link
                to={`/app/attendance/daily?date=${localDate()}&lesson=${lesson.id}`}
                className="text-xs px-3 py-1.5 rounded-md bg-[#284342] text-[#e9da95]"
              >
                {t('dashboard.teacher.takeAttendance')}
              </Link>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl text-[#284342]">{t('nav.myDay')}</h1>
          <p className="text-[#6b6b6b] mt-1">{t('dashboard.teacher.welcome', { name: currentUser.name })}</p>
        </div>
        <Link to="/app/schedule" className="text-sm px-4 py-2 rounded-lg bg-[#284342] text-[#e9da95] hover:bg-[#1a2f2e]">
          {t('today.openPlanner')}
        </Link>
      </div>

      {loading && (
        <div className="bg-white rounded-xl p-6 border border-[rgba(40,67,66,0.1)] text-[#6b6b6b]">
          {t('dashboard.teacher.loading')}
        </div>
      )}

      {!loading && !teacherId && (
        <div className="bg-white rounded-xl p-6 border border-[rgba(40,67,66,0.1)] text-[#6b6b6b]">
          {t('dashboard.teacher.noProfile')}
        </div>
      )}

      {!loading && teacherId && (
        <>
          <div>
            <h2 className="text-lg text-[#284342] mb-3">{t('dashboard.teacher.waitingForYou')}</h2>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {waiting.map((w) =>
                w.to.startsWith('#') ? (
                  <a key={w.key} href={w.to} className={waitingClass(w.count)}>
                    <WaitingBody {...w} />
                  </a>
                ) : (
                  <Link key={w.key} to={w.to} className={waitingClass(w.count)}>
                    <WaitingBody {...w} />
                  </Link>
                )
              )}
            </div>
          </div>

          <TodayBoard teacherId={teacherId} classesSlot={myClassesCard} />

          {unconfirmedLessons.length > 0 && (
            <div id="confirm" className="bg-white rounded-xl p-5 border border-[rgba(40,67,66,0.1)]">
              <h2 className="text-base text-[#284342] mb-3 flex items-center gap-2">
                <BadgeCheck size={18} /> {t('dashboard.teacher.awaitingConfirmation')}
              </h2>
              <div className="space-y-2">
                {unconfirmedLessons.map((lesson) => (
                  <div key={lesson.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#f8f8f6]">
                    <div className="min-w-0">
                      <p className="text-sm text-[#284342] truncate">{lesson.title}</p>
                      <p className="text-xs text-[#6b6b6b]">
                        {lesson.date} · {lesson.time} · {lesson.room}
                      </p>
                    </div>
                    <button
                      onClick={() => confirmLesson(lesson.id)}
                      disabled={confirmingId === lesson.id}
                      className="shrink-0 text-xs px-3 py-1.5 rounded-md bg-[#284342] text-[#e9da95] disabled:opacity-50"
                    >
                      {confirmingId === lesson.id ? t('dashboard.teacher.confirming') : t('dashboard.teacher.confirm')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl p-5 border border-[rgba(40,67,66,0.1)]">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base text-[#284342] flex items-center gap-2">
                <PartyPopper size={18} /> {t('dashboard.teacher.myEvents')}
              </h2>
              <Link to="/app/events" className="text-xs text-[#284342] hover:underline">
                {t('dashboard.teacher.viewAll')}
              </Link>
            </div>
            {myEvents.length === 0 && <p className="text-sm text-[#6b6b6b]">{t('dashboard.teacher.noUpcomingEvents')}</p>}
            <div className="space-y-2">
              {myEvents.map((evt) => (
                <div key={evt.id} className="p-3 rounded-lg bg-[#f8f8f6] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-[#284342] truncate">{evt.title}</p>
                    <p className="text-xs text-[#6b6b6b] capitalize">{evt.eventKind.replace(/_/g, ' ')}</p>
                  </div>
                  <span className="text-xs text-[#6b6b6b] shrink-0">{new Date(evt.datetime).toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function waitingClass(count: number) {
  return `block p-4 rounded-xl border transition-colors ${
    count > 0
      ? 'bg-[#e9da95]/25 border-[#e9da95] hover:bg-[#e9da95]/40'
      : 'bg-white border-[rgba(40,67,66,0.1)] hover:bg-[#f8f8f6]'
  }`;
}

function WaitingBody({ count, label, sub, icon }: { count: number; label: string; sub: string; icon: React.ReactNode }) {
  return (
    <>
      <div className="flex items-center justify-between text-[#284342]">
        {icon}
        <span className="text-2xl">{count}</span>
      </div>
      <p className="text-sm text-[#284342] mt-2">{label}</p>
      <p className="text-xs text-[#6b6b6b]">{sub}</p>
    </>
  );
}

function getSingle(value: any) {
  if (!value) return null;
  return Array.isArray(value) ? value[0] || null : value;
}
