import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  Plus,
  X,
  Search,
  Pencil,
  Trash2,
  MessageCircle,
  CheckCircle2,
  AlertTriangle,
  Clock,
  MapPin,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getCurrentUser } from '../../utils/session';
import { useLanguage } from '../../context/LanguageContext';
import { useConfirm } from '../../context/ConfirmDialogContext';
import { openWhatsAppChat } from '../../services/communicationService';
import { fetchStaffOptions, localDate, localTime, toIso, StaffOption } from '../../utils/staff';
import { closeOnBackdrop } from '../../utils/closeOnBackdrop';

// Makeup service jobs (bridal, dinner, registration-day…) stored in
// service_bookings. Jobs with a time are synced to the calendar by the DB.

export const SERVICE_TYPES = [
  'Bridal / Wedding',
  'Dinner',
  'Day Makeup',
  'Evening Makeup',
  'Registration (ROM)',
  'Photoshoot',
  'Other',
];

const SERVICE_KEYS: Record<string, string> = {
  'Bridal / Wedding': 'makeup.type.bridal',
  'Dinner': 'makeup.type.dinner',
  'Day Makeup': 'makeup.type.day',
  'Evening Makeup': 'makeup.type.evening',
  'Registration (ROM)': 'makeup.type.registration',
  'Photoshoot': 'makeup.type.photoshoot',
  'Other': 'makeup.type.other',
};

export function serviceLabel(type: string, t: (k: string) => string) {
  return SERVICE_KEYS[type] ? t(SERVICE_KEYS[type]) : type;
}

interface Booking {
  id: string;
  booking_code: string | null;
  client_name: string;
  client_phone: string | null;
  service_type: string;
  staff_id: string | null;
  location: string | null;
  revenue_amount: number;
  deposit_amount: number;
  starts_at: string | null;
  ends_at: string | null;
  status: string;
  confirmed: boolean;
  reminder_sent_at: string | null;
  notes: string | null;
}

type View = 'upcoming' | 'today' | 'needsMua' | 'notConfirmed' | 'past';

const emptyForm = {
  id: '',
  booking_code: '',
  client_name: '',
  client_phone: '',
  service_type: 'Bridal / Wedding',
  staff_id: '',
  location: '',
  date: localDate(),
  start: '',
  end: '',
  revenue_amount: '',
  deposit_amount: '',
  notes: '',
  saveCustomer: true,
  source: 'Instagram',
};

export default function MakeupBookings() {
  const { t } = useLanguage();
  const confirmDialog = useConfirm();
  const currentUser = getCurrentUser();
  const isAdmin = ['admin', 'super_admin'].includes(currentUser.role);
  const canEdit = isAdmin || ['teacher', 'assistant_teacher'].includes(currentUser.role);
  const [searchParams, setSearchParams] = useSearchParams();

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>(searchParams.has('customer') ? 'past' : 'upcoming');
  const [search, setSearch] = useState(searchParams.get('customer') || '');

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchStaffOptions().then(setStaff);
    fetchBookings();
  }, []);

  // Quick add from the day planner: ?new=1&date=&time=&staff=
  useEffect(() => {
    if (searchParams.get('new') !== '1' || !canEdit) return;
    const time = searchParams.get('time') || '';
    const endHour = time ? String(Math.min(23, Number(time.slice(0, 2)) + 2)).padStart(2, '0') + time.slice(2) : '';
    setForm({
      ...emptyForm,
      date: searchParams.get('date') || localDate(),
      start: time,
      end: endHour,
      staff_id: searchParams.get('staff') || '',
    });
    setError(null);
    setShowForm(true);
    const next = new URLSearchParams(searchParams);
    ['new', 'date', 'time', 'staff'].forEach((k) => next.delete(k));
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  async function fetchBookings() {
    setLoading(true);
    const { data, error } = await supabase
      .from('service_bookings')
      .select(
        'id, booking_code, client_name, client_phone, service_type, staff_id, location, revenue_amount, deposit_amount, starts_at, ends_at, status, confirmed, reminder_sent_at, notes'
      )
      .order('starts_at', { ascending: true, nullsFirst: false });
    setLoading(false);
    if (error) {
      console.error('Failed to fetch makeup bookings:', error.message);
      return;
    }
    setBookings((data || []) as Booking[]);
  }

  const staffName = (id: string | null) => staff.find((s) => s.id === id)?.name || null;

  const today = localDate();
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      const day = b.starts_at ? localDate(new Date(b.starts_at)) : null;
      const active = b.status !== 'cancelled' && b.status !== 'completed';
      const upcoming = !day || day >= today;
      let viewMatch = true;
      if (view === 'upcoming') viewMatch = upcoming && active;
      if (view === 'today') viewMatch = day === today && b.status !== 'cancelled';
      if (view === 'needsMua') viewMatch = upcoming && active && !b.staff_id;
      if (view === 'notConfirmed') viewMatch = upcoming && active && !b.confirmed;
      if (view === 'past') viewMatch = !upcoming || !active;
      const searchMatch =
        !q ||
        b.client_name.toLowerCase().includes(q) ||
        (b.booking_code || '').toLowerCase().includes(q) ||
        (b.client_phone || '').includes(q) || (!!q.replace(/\D/g, '') && (b.client_phone || '').replace(/\D/g, '').endsWith(q.replace(/\D/g, '').slice(-9)));
      return viewMatch && searchMatch;
    });
  }, [bookings, view, search, today]);

  const counts = useMemo(() => {
    const upcoming = bookings.filter((b) => {
      const day = b.starts_at ? localDate(new Date(b.starts_at)) : null;
      return (!day || day >= today) && b.status !== 'cancelled' && b.status !== 'completed';
    });
    return {
      upcoming: upcoming.length,
      today: bookings.filter((b) => b.starts_at && localDate(new Date(b.starts_at)) === today && b.status !== 'cancelled').length,
      needsMua: upcoming.filter((b) => !b.staff_id).length,
      notConfirmed: upcoming.filter((b) => !b.confirmed).length,
    };
  }, [bookings, today]);

  function openAdd() {
    setForm({ ...emptyForm, date: localDate() });
    setError(null);
    setShowForm(true);
  }

  function openEdit(b: Booking) {
    setForm({
      ...emptyForm,
      id: b.id,
      booking_code: b.booking_code || '',
      client_name: b.client_name,
      client_phone: b.client_phone || '',
      service_type: b.service_type,
      staff_id: b.staff_id || '',
      location: b.location || '',
      date: b.starts_at ? localDate(new Date(b.starts_at)) : localDate(),
      start: b.starts_at ? localTime(b.starts_at) : '',
      end: b.ends_at ? localTime(b.ends_at) : '',
      revenue_amount: b.revenue_amount ? String(b.revenue_amount) : '',
      deposit_amount: b.deposit_amount ? String(b.deposit_amount) : '',
      notes: b.notes || '',
      saveCustomer: false,
    });
    setError(null);
    setShowForm(true);
  }

  async function save() {
    setError(null);
    if (!form.client_name.trim()) return setError(t('makeup.error.client'));
    if (!form.date || !form.start || !form.end) return setError(t('makeup.error.time'));
    if (form.end <= form.start) return setError(t('makeup.error.endAfterStart'));

    const payload: Record<string, unknown> = {
      booking_code: form.booking_code.trim() || null,
      client_name: form.client_name.trim(),
      client_phone: form.client_phone.trim() || null,
      service_type: form.service_type,
      staff_id: form.staff_id || null,
      location: form.location.trim() || null,
      starts_at: toIso(form.date, form.start),
      ends_at: toIso(form.date, form.end),
      revenue_amount: form.revenue_amount ? Number(form.revenue_amount) : 0,
      deposit_amount: form.deposit_amount ? Number(form.deposit_amount) : 0,
      notes: form.notes.trim() || null,
    };

    setSaving(true);
    const { error } = form.id
      ? await supabase.from('service_bookings').update(payload).eq('id', form.id)
      : await supabase.from('service_bookings').insert({ ...payload, created_by: currentUser.id || null });

    if (error) {
      setSaving(false);
      setError(error.message);
      return;
    }

    // Keep the customer in Customers so we know who they are and where they came from.
    if (!form.id && form.saveCustomer) {
      const { error: leadError } = await supabase.from('crm_leads').insert({
        name: form.client_name.trim(),
        phone: form.client_phone.trim(),
        source: form.source,
        status: 'Converted',
        owner_id: null,
        note: `${serviceLabel(form.service_type, t)} · ${form.date}`,
        customer_tags: ['makeup_customer'],
        interested_in: ['makeup_service'],
      });
      if (leadError) console.warn('Booking saved; customer not added:', leadError.message);
    }

    setSaving(false);
    setShowForm(false);
    fetchBookings();
  }

  async function patch(id: string, updates: Partial<Booking>) {
    const { error } = await supabase.from('service_bookings').update(updates).eq('id', id);
    if (error) {
      alert(error.message);
      return;
    }
    fetchBookings();
  }

  function sendReminder(b: Booking) {
    if (!b.client_phone) {
      alert(t('makeup.noPhone'));
      return;
    }
    const when = b.starts_at
      ? `${localDate(new Date(b.starts_at))} ${localTime(b.starts_at)}`
      : '';
    openWhatsAppChat(
      b.client_phone,
      t('makeup.reminderMessage', {
        name: b.client_name,
        service: serviceLabel(b.service_type, t),
        when,
        location: b.location || '-',
      })
    );
    patch(b.id, { reminder_sent_at: new Date().toISOString() });
  }

  async function remove(b: Booking) {
    if (!(await confirmDialog(t('makeup.confirmDelete', { name: b.client_name }), { variant: 'danger' }))) return;
    const { error } = await supabase.from('service_bookings').delete().eq('id', b.id);
    if (error) {
      alert(error.message);
      return;
    }
    fetchBookings();
  }

  const views: { id: View; label: string; count?: number }[] = [
    { id: 'upcoming', label: t('makeup.view.upcoming'), count: counts.upcoming },
    { id: 'today', label: t('makeup.view.today'), count: counts.today },
    { id: 'needsMua', label: t('makeup.view.needsMua'), count: counts.needsMua },
    { id: 'notConfirmed', label: t('makeup.view.notConfirmed'), count: counts.notConfirmed },
    { id: 'past', label: t('makeup.view.past') },
  ];

  const input =
    'w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl text-[#284342]">{['teacher', 'assistant_teacher'].includes(currentUser.role) ? t('nav.myMakeupJobs') : t('makeup.title')}</h1>
          <p className="text-[#6b6b6b] mt-1">{t('makeup.subtitle')}</p>
        </div>
        {canEdit && (
          <button
            onClick={openAdd}
            className="px-6 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] transition-colors flex items-center gap-2"
          >
            <Plus size={20} />
            {t('makeup.add')}
          </button>
        )}
      </div>

      <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)] flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2">
          {views.map((v) => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              className={`px-3 py-1.5 rounded-full border text-sm ${
                view === v.id
                  ? 'bg-[#284342] text-[#e9da95] border-[#284342]'
                  : 'border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6]'
              }`}
            >
              {v.label}
              {v.count != null && ` · ${v.count}`}
            </button>
          ))}
        </div>
        <div className="flex-1 min-w-[200px] relative">
          <Search size={16} className="absolute left-3 top-3 text-[#6b6b6b]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('makeup.search')}
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-[rgba(40,67,66,0.2)]"
          />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-[rgba(40,67,66,0.1)] overflow-x-auto">
        <table className="w-full min-w-[900px]">
          <thead className="bg-[#f8f8f6] border-b border-[rgba(40,67,66,0.1)]">
            <tr className="text-left text-sm text-[#284342]">
              <th className="px-4 py-3">{t('makeup.col.when')}</th>
              <th className="px-4 py-3">{t('makeup.col.client')}</th>
              <th className="px-4 py-3">{t('makeup.col.service')}</th>
              <th className="px-4 py-3">{t('makeup.col.mua')}</th>
              <th className="px-4 py-3">{t('makeup.col.price')}</th>
              <th className="px-4 py-3">{t('makeup.col.status')}</th>
              <th className="px-4 py-3 text-right">{t('makeup.col.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(40,67,66,0.1)]">
            {loading && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-[#6b6b6b]">{t('makeup.loading')}</td>
              </tr>
            )}
            {!loading && visible.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-[#6b6b6b]">{t('makeup.none')}</td>
              </tr>
            )}
            {!loading &&
              visible.map((b) => (
                <tr key={b.id} className="text-sm hover:bg-[#f8f8f6]">
                  <td className="px-4 py-3 text-[#284342] whitespace-nowrap">
                    {b.starts_at ? (
                      <>
                        <div>{localDate(new Date(b.starts_at))}</div>
                        <div className="text-xs text-[#6b6b6b] flex items-center gap-1">
                          <Clock size={12} /> {localTime(b.starts_at)}
                          {b.ends_at && `–${localTime(b.ends_at)}`}
                        </div>
                      </>
                    ) : (
                      <span className="text-[#6b6b6b]">{t('makeup.noTime')}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-[#284342]">
                      {b.booking_code && <span className="text-xs text-[#6b6b6b] mr-1">{b.booking_code}</span>}
                      {b.client_name}
                    </div>
                    <div className="text-xs text-[#6b6b6b]">{b.client_phone || '-'}</div>
                  </td>
                  <td className="px-4 py-3 text-[#284342]">
                    {serviceLabel(b.service_type, t)}
                    {b.location && (
                      <div className="text-xs text-[#6b6b6b] flex items-center gap-1">
                        <MapPin size={12} /> {b.location}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {staffName(b.staff_id) || (
                      <span className="text-xs px-2 py-1 rounded-full bg-red-50 text-red-700 border border-red-200">
                        {t('makeup.noMua')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[#284342] whitespace-nowrap">
                    RM {Number(b.revenue_amount || 0).toFixed(2)}
                    {Number(b.deposit_amount) > 0 && (
                      <div className="text-xs text-[#6b6b6b]">
                        {t('makeup.depositShort', { amount: Number(b.deposit_amount).toFixed(2) })}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col gap-1 items-start">
                      {b.status === 'completed' ? (
                        <span className="text-xs px-2 py-1 rounded-full bg-green-50 text-green-700">{t('makeup.status.completed')}</span>
                      ) : b.status === 'cancelled' ? (
                        <span className="text-xs px-2 py-1 rounded-full bg-gray-100 text-gray-600">{t('makeup.status.cancelled')}</span>
                      ) : b.confirmed ? (
                        <span className="text-xs px-2 py-1 rounded-full bg-green-50 text-green-700">{t('makeup.status.confirmed')}</span>
                      ) : (
                        <span className="text-xs px-2 py-1 rounded-full bg-yellow-50 text-yellow-700">{t('makeup.status.notConfirmed')}</span>
                      )}
                      {b.reminder_sent_at && (
                        <span className="text-[11px] text-[#6b6b6b]">
                          {t('makeup.reminded', { date: localDate(new Date(b.reminder_sent_at)) })}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => sendReminder(b)}
                        title={t('makeup.sendReminder')}
                        className="p-2 rounded-lg hover:bg-green-50 text-green-700"
                      >
                        <MessageCircle size={16} />
                      </button>
                      {canEdit && b.status === 'scheduled' && (
                        <button
                          onClick={() => patch(b.id, b.confirmed ? { status: 'completed' } : { confirmed: true })}
                          title={b.confirmed ? t('makeup.markDone') : t('makeup.markConfirmed')}
                          className="p-2 rounded-lg hover:bg-[#f8f8f6] text-[#284342]"
                        >
                          <CheckCircle2 size={16} />
                        </button>
                      )}
                      {canEdit && (
                        <button
                          onClick={() => openEdit(b)}
                          title={t('makeup.edit')}
                          className="p-2 rounded-lg hover:bg-[#f8f8f6] text-[#284342]"
                        >
                          <Pencil size={16} />
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          onClick={() => remove(b)}
                          title={t('makeup.delete')}
                          className="p-2 rounded-lg hover:bg-red-50 text-red-700"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black/50 modal-overlay z-50 p-4" {...closeOnBackdrop(() => setShowForm(false))}>
          <div className="bg-white rounded-xl max-w-2xl w-full p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl text-[#284342]">{form.id ? t('makeup.edit') : t('makeup.add')}</h2>
              <button onClick={() => setShowForm(false)}>
                <X size={20} className="text-[#284342]" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.client')}</label>
                <input className={input} value={form.client_name} onChange={(e) => setForm({ ...form, client_name: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.phone')}</label>
                <input className={input} value={form.client_phone} onChange={(e) => setForm({ ...form, client_phone: e.target.value })} placeholder="012-345 6789" />
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.service')}</label>
                <select className={input} value={form.service_type} onChange={(e) => setForm({ ...form, service_type: e.target.value })}>
                  {!SERVICE_TYPES.includes(form.service_type) && <option value={form.service_type}>{form.service_type}</option>}
                  {SERVICE_TYPES.map((s) => (
                    <option key={s} value={s}>{serviceLabel(s, t)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.code')}</label>
                <input className={input} value={form.booking_code} onChange={(e) => setForm({ ...form, booking_code: e.target.value })} placeholder="E2401" />
              </div>
              <div className="sm:col-span-2 grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.date')}</label>
                  <input type="date" className={input} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.start')}</label>
                  <input type="time" className={input} value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.end')}</label>
                  <input type="time" className={input} value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.mua')}</label>
                <select className={input} value={form.staff_id} onChange={(e) => setForm({ ...form, staff_id: e.target.value })}>
                  <option value="">{t('makeup.field.muaLater')}</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.location')}</label>
                <input className={input} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder={t('makeup.field.locationPlaceholder')} />
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.price')}</label>
                <input type="number" min="0" step="0.01" className={input} value={form.revenue_amount} onChange={(e) => setForm({ ...form, revenue_amount: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.deposit')}</label>
                <input type="number" min="0" step="0.01" className={input} value={form.deposit_amount} onChange={(e) => setForm({ ...form, deposit_amount: e.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm text-[#284342] mb-2">{t('makeup.field.notes')}</label>
                <textarea rows={2} className={input} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>

              {!form.id && (
                <div className="sm:col-span-2 p-4 rounded-lg bg-[#f8f8f6] border border-[rgba(40,67,66,0.1)] space-y-3">
                  <label className="flex items-center gap-2 text-sm text-[#284342]">
                    <input type="checkbox" checked={form.saveCustomer} onChange={(e) => setForm({ ...form, saveCustomer: e.target.checked })} />
                    {t('makeup.field.saveCustomer')}
                  </label>
                  {form.saveCustomer && (
                    <div>
                      <label className="block text-xs text-[#6b6b6b] mb-1">{t('crm.leads.whereFrom')}</label>
                      <select className={input} value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
                        {['Instagram', 'Facebook', 'Xiaohongshu', 'TikTok', 'Google / Website', 'WhatsApp', 'Walk In', 'Referral', 'Event / Roadshow', 'Existing Customer', 'Other'].map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>

            {error && (
              <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                <AlertTriangle size={16} className="text-red-700 mt-0.5 shrink-0" />
                <p className="text-sm text-red-800">{error}</p>
              </div>
            )}

            <div className="flex items-center gap-3 mt-6">
              <button onClick={() => setShowForm(false)} className="px-6 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6]">
                {t('classroomAllocation.cancel')}
              </button>
              {form.id && (
                <button
                  onClick={async () => {
                    await patch(form.id, { status: 'cancelled' });
                    setShowForm(false);
                  }}
                  className="px-6 py-3 rounded-lg border border-red-200 text-red-700 hover:bg-red-50"
                >
                  {t('makeup.cancelBooking')}
                </button>
              )}
              <button onClick={save} disabled={saving} className="px-6 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] disabled:opacity-50">
                {saving ? t('makeup.saving') : t('makeup.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
