import { useEffect, useState } from 'react';
import { Clock, Save, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLanguage } from '../../context/LanguageContext';
import { getCurrentUser } from '../../utils/session';
import { localDate } from '../../utils/staff';

type Student = { id: string; full_name: string; status: string; academy_id: string };
type Log = { student_id: string; academy_id?: string; arrival: string; lunch_start: string; lunch_end: string; departure: string; makeup_count: number; notes: string };
const blank = (id: string): Log => ({ student_id: id, arrival: '', lunch_start: '', lunch_end: '', departure: '', makeup_count: 0, notes: '' });
const timeFields = ['arrival', 'lunch_start', 'lunch_end', 'departure'] as const;
const input = 'w-full min-w-[95px] px-2 py-2 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white text-sm disabled:bg-gray-100';

export default function StudentDailyLogs() {
  const { t } = useLanguage();
  const user = getCurrentUser();
  const canEdit = ['admin', 'super_admin'].includes(user.role);
  const [date, setDate] = useState(localDate());
  const [students, setStudents] = useState<Student[]>([]);
  const [rows, setRows] = useState<Record<string, Log>>({});
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [savedCounts, setSavedCounts] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(''); setSaved('');
    Promise.all([
      supabase.from('students').select('id, full_name, status, academy_id').order('full_name'),
      supabase.from('student_daily_logs').select('*').eq('log_date', date),
      supabase.from('student_makeup_totals').select('student_id, total'),
    ]).then(([s,l,m]) => {
      if (cancelled) return;
      setLoading(false);
      const failure = s.error || l.error || m.error;
      if (failure) {
        const pending = /student_daily_logs|student_makeup_totals/i.test(failure.message) && /schema cache|does not exist|not find/i.test(failure.message);
        setError(pending ? t('dailyLog.setup') : failure.message); setStudents([]); return;
      }
      const records: Record<string, Log> = {};
      (l.data || []).forEach(r => {
        records[r.student_id] = {...r, arrival: r.arrival?.slice(0,5) || '', lunch_start: r.lunch_start?.slice(0,5) || '', lunch_end: r.lunch_end?.slice(0,5) || '', departure: r.departure?.slice(0,5) || '', makeup_count: Number(r.makeup_count), notes: r.notes || ''};
      });
      setRows(records);
      setSavedCounts(Object.fromEntries(Object.values(records).map(r => [r.student_id, r.makeup_count])));
      setTotals(Object.fromEntries((m.data || []).map(r => [r.student_id, Number(r.total)])));
      setStudents((s.data || []).filter(r => r.status === 'active' || records[r.id]));
    });
    return () => { cancelled = true; };
  }, [date]);

  const edit = (id: string, patch: Partial<Log>) => {
    setSaved('');
    setRows(prev => ({...prev, [id]: {...(prev[id] || blank(id)), ...patch}}));
  };
  async function save(student: Student) {
    const r = rows[student.id] || blank(student.id);
    setError(''); setSaved('');
    const times = timeFields.map(k => r[k]).filter(Boolean);
    if (((r.lunch_start || r.departure) && !r.arrival) || (r.lunch_end && !r.lunch_start) || times.some((v,i) => i > 0 && v < times[i-1])) {
      setError(t('dailyLog.invalidTimes')); return;
    }
    if (!Number.isInteger(r.makeup_count) || r.makeup_count < 0) { setError(t('dailyLog.invalidCount')); return; }
    setSaving(student.id);
    const { error: err } = await supabase.from('student_daily_logs').upsert({
      student_id: student.id, academy_id: student.academy_id, log_date: date,
      arrival: r.arrival || null, lunch_start: r.lunch_start || null, lunch_end: r.lunch_end || null, departure: r.departure || null,
      makeup_count: r.makeup_count, notes: r.notes.trim() || null, updated_by: user.id || null,
    }, { onConflict: 'student_id,log_date' });
    setSaving('');
    if (err) { setError(err.message); return; }
    setTotals(prev => ({...prev, [student.id]: (prev[student.id] || 0) - (savedCounts[student.id] || 0) + r.makeup_count}));
    setSavedCounts(prev => ({...prev, [student.id]: r.makeup_count}));
    setSaved(student.full_name);
  }
  return <div className="space-y-5">
    <div><h1 className="text-3xl text-[#284342]">{t('nav.studentDailyLogs')}</h1><p className="text-[#6b6b6b] mt-1">{t('dailyLog.subtitle')}</p></div>
    <div className="flex flex-wrap items-center gap-3 bg-white rounded-xl p-4 border border-[#284342]/10">
      <Clock size={20} className="text-[#284342]"/>
      <label className="text-sm text-[#284342]">{t('dailyLog.date')} <input type="date" className="ml-2 border rounded-lg p-2" value={date} disabled={!!saving} onChange={e => {if(e.target.value) setDate(e.target.value);}} /></label>
      <div className="relative min-w-[200px] flex-1"><Search size={16} className="absolute left-3 top-3 text-gray-500"/><input className="w-full border rounded-lg py-2 pl-9 pr-3" value={search} onChange={e=>setSearch(e.target.value)} placeholder={t('dailyLog.search')}/></div>
    </div>
    {error && <p role="alert" className="p-3 rounded-lg bg-red-50 text-red-800">{error}</p>}
    {saved && <p role="status" className="p-3 rounded-lg bg-green-50 text-green-800">{t('dailyLog.saved', {name:saved})}</p>}
    <div className="bg-white rounded-xl border border-[#284342]/10 overflow-x-auto">
      <table className="w-full min-w-[1050px] text-sm">
        <thead className="bg-[#f8f8f6] text-left text-[#284342]"><tr>
          <th className="p-3">{t('dailyLog.student')}</th>{timeFields.map(k=><th key={k} className="p-3">{t('dailyLog.'+k)}</th>)}
          <th className="p-3">{t('dailyLog.count')}</th><th className="p-3">{t('dailyLog.total')}</th><th className="p-3">{t('dailyLog.notes')}</th>{canEdit && <th className="p-3">{t('dailyLog.save')}</th>}
        </tr></thead>
        <tbody className="divide-y divide-[#284342]/10">
          {loading ? <tr><td colSpan={9} className="p-8 text-center">{t('dailyLog.loading')}</td></tr> : error && !students.length ? null : !students.filter(s=>s.full_name.toLowerCase().includes(search.toLowerCase())).length ? <tr><td colSpan={9} className="p-8 text-center">{t('dailyLog.empty')}</td></tr> : students.filter(s=>s.full_name.toLowerCase().includes(search.toLowerCase())).map(s=>{
            const r=rows[s.id] || blank(s.id);
            const disabled=!canEdit || !!saving;
            return <tr key={s.id}><td className="p-3 font-medium text-[#284342]">{s.full_name}</td>
              {timeFields.map(k=><td key={k} className="p-2"><input aria-label={s.full_name+' '+t('dailyLog.'+k)} type="time" value={r[k]} disabled={disabled} className={input} onChange={e=>edit(s.id,{[k]:e.target.value})}/></td>)}
              <td className="p-2"><input aria-label={s.full_name+' '+t('dailyLog.count')} type="number" min="0" step="1" className={input} value={r.makeup_count} disabled={disabled} onChange={e=>edit(s.id,{makeup_count:Number(e.target.value)})}/></td>
              <td className="p-3 text-center font-medium">{totals[s.id] || 0}</td>
              <td className="p-2"><input aria-label={s.full_name+' '+t('dailyLog.notes')} className={input} value={r.notes} disabled={disabled} onChange={e=>edit(s.id,{notes:e.target.value})}/></td>
              {canEdit && <td className="p-2"><button disabled={!!saving} onClick={()=>save(s)} className="flex items-center gap-1 px-3 py-2 rounded-lg bg-[#284342] text-[#e9da95] disabled:opacity-50"><Save size={15}/>{t('dailyLog.save')}</button></td>}
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </div>;
}
