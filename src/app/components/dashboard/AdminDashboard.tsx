import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  Users,
  DollarSign,
  AlertCircle,
  CheckCircle2,
  FileText,
  MessageSquare,
  CreditCard,
  UserPlus,
  PartyPopper,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLanguage } from '../../context/LanguageContext';
import TodayBoard from './TodayBoard';

type ActionType = 'registration' | 'portfolio' | 'event' | 'outstanding';

interface ActionItem {
  id: string;
  type: ActionType;
  description: string;
  link: string;
  icon: React.ReactNode;
  color: string;
}

interface RecentStudent {
  id: string;
  name: string;
  course: string;
  date: string;
}

interface Activity {
  id: string;
  log: any;
  time: string;
}

export default function AdminDashboard() {
  const { t } = useLanguage();
  const [userRole, setUserRole] = useState('admin');
  const [loading, setLoading] = useState(true);

  const [stats, setStats] = useState({
    activeStudents: 0,
    totalExpected: 0,
    totalPaid: 0,
    outstandingFees: 0,
    collectionRate: 0,
    todayLessonsCount: 0,
    totalLessons: 0,
  });
  const [pendingActions, setPendingActions] = useState<ActionItem[]>([]);
  const [recentStudents, setRecentStudents] = useState<RecentStudent[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);

  useEffect(() => {
    const role = localStorage.getItem('userRole') || 'admin';
    setUserRole(role);
    fetchDashboardData();
  }, []);

  async function fetchDashboardData() {
    setLoading(true);

    const currentMonth = new Date().toISOString().slice(0, 7);
    const today = new Date().toISOString().slice(0, 10);

    const [
      studentsRes,
      recentStudentsRes,
      lessonsRes,
      attendanceRes,
      paymentPlansRes,
      applicationsRes,
      portfolioRes,
      eventsRes,
      auditRes,
    ] = await Promise.all([
      supabase
        .from('students')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'active'),

      supabase
        .from('enrollments')
        .select(`
          id,
          enrolled_at,
          enrollment_status,
          students(id, full_name),
          class_batches(
            courses(course_name)
          )
        `)
        .order('enrolled_at', { ascending: false })
        .limit(5),

      supabase
        .from('lessons')
        .select(`
          id,
          lesson_title,
          lesson_datetime,
          class_batches(
            batch_name,
            courses(course_name),
            enrollments(id, enrollment_status)
          ),
          teachers(
            specialization,
            users(full_name)
          ),
          classrooms(room_name)
        `)
        .order('lesson_datetime', { ascending: true }),

      supabase
        .from('attendance')
        .select('attendance_status, marked_at'),

      supabase
        .from('payment_plans')
        .select(`
          id,
          final_amount,
          installments(amount, status)
        `),

      supabase
        .from('registration_applications')
        .select(`
          id,
          submitted_at,
          students(full_name, course),
          courses(course_name)
        `)
        .eq('application_status', 'pending')
        .order('submitted_at', { ascending: false })
        .limit(3),

      supabase
        .from('portfolio_items')
        .select('id, title, portfolio_status, submitted_at, students(full_name)')
        .eq('portfolio_status', 'submitted')
        .order('submitted_at', { ascending: false })
        .limit(3),

      supabase
        .from('event_occurrences')
        .select('id, starts_at, status, events(title, event_kind)')
        .eq('status', 'scheduled')
        .gte('starts_at', new Date().toISOString())
        .order('starts_at', { ascending: true })
        .limit(3),

      supabase
        .from('audit_logs')
        .select('id, action, module, target_id, old_data, new_data, created_at')
        .order('created_at', { ascending: false })
        .limit(6),
    ]);

    const activeStudents = studentsRes.count || 0;
    const lessons = lessonsRes.data || [];

    const todayLessons = lessons.filter((lesson: any) => {
      if (!lesson.lesson_datetime) return false;
      return new Date(lesson.lesson_datetime).toISOString().slice(0, 10) === today;
    });

    const monthAttendance = (attendanceRes.data || []).filter((record: any) => {
      if (!record.marked_at) return false;
      return String(record.marked_at).slice(0, 7) === currentMonth;
    });

    const presentCount = monthAttendance.filter((a: any) =>
      ['present', 'late'].includes(String(a.attendance_status).toLowerCase())
    ).length;

    const attendanceRate =
      monthAttendance.length > 0
        ? Math.round((presentCount / monthAttendance.length) * 100)
        : 0;

    const paymentPlans = paymentPlansRes.data || [];

    const totalExpected = paymentPlans.reduce(
      (sum: number, plan: any) => sum + Number(plan.final_amount || 0),
      0
    );

    const totalPaid = paymentPlans.reduce((sum: number, plan: any) => {
      const paidAmount = (plan.installments || [])
        .filter((item: any) => String(item.status).toLowerCase() === 'paid')
        .reduce((acc: number, item: any) => acc + Number(item.amount || 0), 0);

      return sum + paidAmount;
    }, 0);

    const outstandingFees = Math.max(totalExpected - totalPaid, 0);
    const collectionRate =
      totalExpected > 0 ? Math.round((totalPaid / totalExpected) * 100) : 0;

    setStats({
      activeStudents,
      totalExpected,
      totalPaid,
      outstandingFees,
      collectionRate,
      todayLessonsCount: todayLessons.length,
      totalLessons: lessons.length,
    });

    const actions: ActionItem[] = [];

    (applicationsRes.data || []).forEach((app: any) => {
      actions.push({
        id: `app-${app.id}`,
        type: 'registration',
        description: `${getStudentName(app.students, t)} • ${getApplicationCourse(app)}`,
        link: '/app/students/approval',
        icon: <UserPlus size={18} />,
        color: 'text-[#d4183d]',
      });
    });

    (portfolioRes.data || []).forEach((item: any) => {
      actions.push({
        id: `portfolio-${item.id}`,
        type: 'portfolio',
        description: `${getStudentName(item.students, t)} • ${item.title || t('dashboard.portfolioSubmissionFallback')}`,
        link: '/app/portfolio/feedback',
        icon: <MessageSquare size={18} />,
        color: 'text-blue-700',
      });
    });

    (eventsRes.data || []).forEach((occurrence: any) => {
      const eventInfo = Array.isArray(occurrence.events)
        ? occurrence.events[0]
        : occurrence.events;

      actions.push({
        id: `event-${occurrence.id}`,
        type: 'event',
        description: `${eventInfo?.title || t('dashboard.academyEventFallback')} • ${formatDateTime(occurrence.starts_at)}`,
        link: '/app/events',
        icon: <PartyPopper size={18} />,
        color: 'text-purple-700',
      });
    });

    if (outstandingFees > 0) {
      actions.push({
        id: 'outstanding-fees',
        type: 'outstanding',
        description: t('dashboard.action.outstandingDesc', {
          amount: `RM ${outstandingFees.toLocaleString()}`,
        }),
        link: '/app/payments/outstanding',
        icon: <CreditCard size={18} />,
        color: 'text-[#d4183d]',
      });
    }

    setPendingActions(actions.slice(0, 6));

    setRecentStudents(
      (recentStudentsRes.data || []).map((enrollment: any) => {
        const student = getSingle(enrollment.students);
        const batch = getSingle(enrollment.class_batches);
        const course = getSingle(batch?.courses);

        return {
          id: student?.id || enrollment.id,
          name: student?.full_name || t('dashboard.fallback.unnamedStudent'),
          course: course?.course_name || '-',
          date: enrollment.enrolled_at
            ? new Date(enrollment.enrolled_at).toISOString().slice(0, 10)
            : '-',
        };
      })
    );

    setActivities(
      (auditRes.data || []).map((log: any) => ({
        id: log.id,
        log,
        time: log.created_at ? new Date(log.created_at).toLocaleString() : '-',
      }))
    );

    setLoading(false);
  }

  const roleTitle =
    userRole === 'owner'
      ? t('dashboard.title.owner')
      : userRole === 'super_admin'
      ? t('dashboard.title.superAdmin')
      : t('dashboard.title.admin');

  // One screen, top to bottom: shortcuts, what needs attention, today,
  // money, then recent students and activity. Today's classes live only in
  // the Today board (no second list or count card).
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl text-[#284342] mb-2">{roleTitle}</h1>
            <p className="text-[#6b6b6b]">{t('dashboard.welcome')}</p>
          </div>
          <Link to="/app/schedule" className="text-sm px-4 py-2 rounded-lg bg-[#284342] text-[#e9da95] hover:bg-[#1a2f2e]">
            {t('today.openPlanner')}
          </Link>
        </div>
        <div className="flex flex-wrap gap-2 mt-4">
          <QuickAction to="/app/students/registration" icon={<Users size={16} />} label={t('dashboard.quickAction.newStudent')} />
          <QuickAction to="/app/students/approval" icon={<AlertCircle size={16} />} label={t('dashboard.quickAction.reviewApplications')} />
          <QuickAction to="/app/payments/installments" icon={<DollarSign size={16} />} label={t('dashboard.quickAction.recordPayment')} />
          <QuickAction to="/app/attendance/daily" icon={<CheckCircle2 size={16} />} label={t('dashboard.quickAction.takeAttendance')} />
          <QuickAction to="/app/portfolio/feedback" icon={<MessageSquare size={16} />} label={t('dashboard.quickAction.reviewPortfolio')} />
          <QuickAction to="/app/events" icon={<PartyPopper size={16} />} label={t('dashboard.quickAction.manageEvents')} />
          <QuickAction to="/app/reports" icon={<FileText size={16} />} label={t('dashboard.quickAction.reports')} />
        </div>
      </div>

      {!loading && pendingActions.length > 0 && (
        <div className="bg-white rounded-xl p-5 border border-[rgba(40,67,66,0.1)]">
          <div className="flex items-center gap-2 mb-3">
            <AlertCircle size={18} className="text-[#d4183d]" />
            <h2 className="text-base text-[#284342]">{t('dashboard.pendingActions')} · {pendingActions.length}</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {pendingActions.map((item) => (
              <Link
                key={item.id}
                to={item.link}
                className="flex items-start gap-3 p-3 rounded-lg bg-[#f8f8f6] hover:bg-[#e9da95]/20 transition-colors"
              >
                <div className={`${item.color} mt-0.5`}>{item.icon}</div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-[#284342]">{t(`dashboard.action.${item.type}`)}</p>
                  <p className="text-xs text-[#6b6b6b] mt-0.5 truncate">{item.description}</p>
                </div>
                <span className="text-xs text-[#284342] shrink-0">{t('dashboard.open')}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <TodayBoard />

      {loading && (
        <div className="bg-white rounded-xl p-6 border border-[rgba(40,67,66,0.1)] text-[#6b6b6b]">
          {t('dashboard.loading')}
        </div>
      )}

      {!loading && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <DashboardStatCard
              title={t('dashboard.card.activeStudents')}
              value={stats.activeStudents}
              subtitle={t('dashboard.card.activeStudentsSub')}
              icon={<Users size={22} />}
              color="#284342"
            />
            <DashboardStatCard
              title={t('dashboard.card.revenue')}
              value={`RM ${stats.totalPaid.toLocaleString()}`}
              subtitle={`${t('dashboard.totalExpected')}: RM ${stats.totalExpected.toLocaleString()}`}
              icon={<DollarSign size={22} />}
              color="#2d8659"
              progress={stats.collectionRate}
              progressLabel={`${t('dashboard.collectionRate')} ${stats.collectionRate}%`}
            />
            <DashboardStatCard
              title={t('dashboard.card.outstanding')}
              value={`RM ${stats.outstandingFees.toLocaleString()}`}
              subtitle={t('dashboard.card.outstandingSub')}
              icon={<CreditCard size={22} />}
              color="#d4183d"
              to="/app/payments/outstanding"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <DashboardPanel
              title={t('dashboard.recentStudents')}
              actionLabel={t('dashboard.viewStudents')}
              actionLink="/app/students/list"
            >
              <div className="space-y-2">
                {recentStudents.length === 0 && (
                  <p className="text-sm text-[#6b6b6b]">{t('dashboard.noRecentStudents')}</p>
                )}
                {recentStudents.map((student) => (
                  <div key={student.id} className="p-3 rounded-lg bg-[#f8f8f6] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-[#284342] truncate">{student.name}</p>
                      <p className="text-xs text-[#6b6b6b] mt-0.5 truncate">{student.course}</p>
                    </div>
                    <span className="text-xs text-[#6b6b6b] shrink-0">{student.date}</span>
                  </div>
                ))}
              </div>
            </DashboardPanel>

            <DashboardPanel
              title={t('dashboard.recentActivities')}
              actionLabel={t('dashboard.viewLogs')}
              actionLink="/app/audit"
            >
              <div className="space-y-2">
                {activities.length === 0 && (
                  <p className="text-sm text-[#6b6b6b]">{t('dashboard.noRecentActivities')}</p>
                )}
                {activities.map((activity) => (
                  <div key={activity.id} className="p-3 rounded-lg bg-[#f8f8f6] flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-[#284342]">{getReadableActivity(activity.log, t)}</p>
                      <p className="text-xs text-[#6b6b6b] mt-0.5">{activity.time}</p>
                    </div>
                    <span className="text-xs text-[#6b6b6b] shrink-0">{activity.log.module || '-'}</span>
                  </div>
                ))}
              </div>
            </DashboardPanel>
          </div>
        </>
      )}
    </div>
  );
}

function DashboardStatCard({
  title,
  value,
  subtitle,
  icon,
  color,
  progress,
  progressLabel,
  to,
}: {
  title: string;
  value: string | number;
  subtitle: string;
  icon: React.ReactNode;
  color: string;
  progress?: number;
  progressLabel?: string;
  to?: string;
}) {
  const body = (
    <>
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-lg" style={{ backgroundColor: `${color}15`, color }}>
          {icon}
        </div>
        <h3 className="text-sm text-[#6b6b6b]">{title}</h3>
      </div>
      <p className="text-2xl text-[#284342] mt-3">{value}</p>
      <p className="text-xs text-[#6b6b6b] mt-1">{subtitle}</p>
      {progress !== undefined && (
        <div className="mt-3">
          <div className="w-full h-2 bg-[#f8f8f6] rounded-full overflow-hidden">
            <div className="h-full bg-[#284342]" style={{ width: `${Math.min(100, progress)}%` }} />
          </div>
          {progressLabel && <p className="text-xs text-[#6b6b6b] mt-1">{progressLabel}</p>}
        </div>
      )}
    </>
  );
  const cls = 'block bg-white rounded-xl p-5 border border-[rgba(40,67,66,0.1)]';
  return to ? (
    <Link to={to} className={cls + ' hover:shadow-lg transition-shadow'}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function DashboardPanel({
  title,
  actionLabel,
  actionLink,
  children,
}: {
  title: string;
  actionLabel: string;
  actionLink: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-xl p-6 border border-[rgba(40,67,66,0.1)]">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl text-[#284342]">{title}</h2>
        <Link to={actionLink} className="text-sm text-[#284342] hover:underline">
          {actionLabel}
        </Link>
      </div>
      {children}
    </div>
  );
}


function QuickAction({
  to,
  icon,
  label,
}: {
  to: string;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <Link
      to={to}
      className="flex items-center gap-2 px-3 py-2 rounded-full border border-[rgba(40,67,66,0.15)] bg-white/70 hover:border-[#e9da95] hover:bg-[#e9da95]/30 transition-colors text-sm text-[#284342]"
    >
      {icon}
      <span>{label}</span>
    </Link>
  );
}

function getSingle(value: any) {
  if (!value) return null;
  if (Array.isArray(value)) return value[0] || null;
  return value;
}

function getTeacherName(teacher: any) {
  if (!teacher) return '-';

  const actualTeacher = getSingle(teacher);
  const user = getSingle(actualTeacher?.users);

  return user?.full_name || actualTeacher?.specialization || '-';
}

function getStudentName(student: any, t: (key: string) => string) {
  const actualStudent = getSingle(student);
  return actualStudent?.full_name || t('dashboard.fallback.unnamedStudent');
}

function getApplicationCourse(app: any) {
  const course = getSingle(app.courses);
  if (course?.course_name) return course.course_name;

  const student = getSingle(app.students);
  return student?.course || '-';
}

function formatDateTime(value: string) {
  if (!value) return '-';
  return new Date(value).toLocaleString();
}

function getReadableActivity(log: any, t: (key: string, params?: Record<string, string | number>) => string) {
  const action = log.action || 'System action';
  const module = log.module || 'System';
  const newData = log.new_data || {};

  if (action === 'Portfolio Submitted') {
    return t('dashboard.activity.portfolioSubmitted', {
      title: newData.title || t('dashboard.fallback.portfolio'),
    });
  }

  if (action === 'Portfolio Approved') {
    return t('dashboard.activity.portfolioApproved', {
      assignment: newData.assignment || t('dashboard.fallback.portfolio'),
      student: newData.student || t('dashboard.fallback.student'),
    });
  }

  if (action === 'Portfolio Revision Requested') {
    return t('dashboard.activity.portfolioRevision', {
      assignment: newData.assignment || t('dashboard.fallback.assignment'),
    });
  }

  if (action === 'Document Uploaded') {
    return t('dashboard.activity.documentUploaded', {
      file: newData.file_name || t('dashboard.fallback.document'),
    });
  }

  if (action === 'Completion Certificate Issued') {
    return t('dashboard.activity.completionCertIssued', {
      student: newData.student || t('dashboard.fallback.student'),
    });
  }

  if (action === 'Full Attendance Certificate Issued') {
    return t('dashboard.activity.attendanceCertIssued', {
      student: newData.student || t('dashboard.fallback.student'),
    });
  }

  if (action === 'Logged In') return t('dashboard.activity.loggedIn');
  if (action === 'Updated Settings') return t('dashboard.activity.settingsUpdated');
  if (action === 'Viewed User Management') return t('dashboard.activity.userMgmtViewed');

  if (module === 'Payments') return t('dashboard.activity.paymentUpdated');
  if (module === 'Attendance') return t('dashboard.activity.attendanceUpdated');
  if (module === 'Portfolio') return t('dashboard.activity.portfolioActivity');
  if (module === 'Certificates') return t('dashboard.activity.certificateActivity');
  if (module === 'Student Management') return t('dashboard.activity.studentUpdated');

  return action;
}