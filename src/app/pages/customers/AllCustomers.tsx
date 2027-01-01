import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Search, Plus, ExternalLink, UserPlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getCurrentUser } from '../../utils/session';
import { canAccessPath } from '../../utils/permissions';
import { useLanguage } from '../../context/LanguageContext';

// Everyone the business deals with, in one list: students, enquiries,
// makeup customers, room renters and product buyers. The same person found
// in several places (matched by phone, or by name when there is no phone)
// shows once, with every type they are.

type CustomerType = 'potential' | 'student' | 'makeup_customer' | 'product_buyer' | 'room_renter' | 'vip';
const TYPES: CustomerType[] = ['potential', 'student', 'makeup_customer', 'product_buyer', 'room_renter', 'vip'];

interface Person {
  key: string;
  name: string;
  phone: string;
  email: string;
  types: Set<CustomerType>;
  source: string;
  leadId: string | null;
  leadStatus: string | null;
  studentId: string | null;
  studentStatus: string | null;
  makeupJobs: number;
  bills: Set<string>;
  makeupCompleted: number;
  rentals: number;
  purchases: number;
  since: string | null;
  last: string | null;
}

/** Same phone written differently (+60 12-345 6789 vs 0123456789) = same key. */
function phoneKey(phone?: string | null) {
  const digits = (phone || '').replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(-9) : '';
}

function nameKey(name?: string | null) {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function earlier(a: string | null, b?: string | null) {
  if (!b) return a;
  return !a || b < a ? b : a;
}

function later(a: string | null, b?: string | null) {
  if (!b) return a;
  return !a || b > a ? b : a;
}

const TYPE_STYLE: Record<CustomerType, string> = {
  potential: 'border border-dashed border-[#284342] text-[#284342]',
  student: 'bg-[#284342] text-[#e9da95]',
  makeup_customer: 'bg-[#f3e7b3] text-[#284342]',
  product_buyer: 'bg-[#dde7f5] text-[#1e3a64]',
  room_renter: 'bg-[#f6ddd6] text-[#7a2e1c]',
  vip: 'bg-[#e9da95] text-[#284342] font-medium',
};

export default function AllCustomers() {
  const { t } = useLanguage();
  const role = getCurrentUser().role;
  const can = (p: string) => canAccessPath(role, p);

  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [sourceError, setSourceError] = useState(false);
  const [type, setType] = useState<'all' | CustomerType>('all');
  const [source, setSource] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    setLoading(true);
    setSourceError(false);
    // Each source is read separately; one the user can't read (or a table
    // not created yet) is simply left out instead of breaking the list.
    const safe = async (q: PromiseLike<{ data: any; error: any }>) => {
      const { data, error } = await q;
      if (error) { console.warn('All customers: skipped a source:', error.message); setSourceError(true); }
      return (data || []) as any[];
    };
    const [students, leads, jobs, rentals, sales] = await Promise.all([
      can('/app/students/list') ? safe(supabase.from('students').select('id, full_name, phone, email, status, created_at')) : Promise.resolve([]),
      can('/app/crm') ? safe(supabase.from('crm_leads').select('*')) : Promise.resolve([]),
      can('/app/makeup-bookings')
        ? safe(supabase.from('service_bookings').select('client_name, client_phone, starts_at, created_at, status, booking_code'))
        : Promise.resolve([]),
      can('/app/classes/allocation')
        ? safe(supabase.from('room_rentals').select('renter_name, renter_contact, starts_at, status'))
        : Promise.resolve([]),
      can('/app/stock')
        ? safe(supabase.from('stock_movements').select('customer_name, moved_on').eq('direction', 'out').not('customer_name', 'is', null))
        : Promise.resolve([]),
    ]);

    const byKey = new Map<string, Person>();
    const byPhone = new Map<string, Person>();
    const byName = new Map<string, Person>();

    function find(name: string, phone?: string | null) {
      const pk = phoneKey(phone);
      if (pk && byPhone.has(pk)) return byPhone.get(pk)!;
      const nk = nameKey(name);
      // Match by name only when this record has no phone to go on, or the
      // match found by name has no phone either.
      const byN = nk ? byName.get(nk) : undefined;
      if (byN && (!pk || !phoneKey(byN.phone))) return byN;
      const person: Person = {
        key: pk ? `p:${pk}` : `n:${nk}:${byKey.size}`,
        name: name.trim() || '-',
        phone: phone || '',
        email: '',
        types: new Set(),
        source: '',
        leadId: null,
        leadStatus: null,
        studentId: null,
        studentStatus: null,
        makeupJobs: 0,
        bills: new Set(),
        makeupCompleted: 0,
        rentals: 0,
        purchases: 0,
        since: null,
        last: null,
      };
      byKey.set(person.key, person);
      if (pk) byPhone.set(pk, person);
      if (nk && !byName.has(nk)) byName.set(nk, person);
      return person;
    }

    function addPhone(p: Person, phone?: string | null) {
      const pk = phoneKey(phone);
      if (pk && !phoneKey(p.phone)) {
        p.phone = phone || '';
        byPhone.set(pk, p);
      }
    }

    students.forEach((s) => {
      const p = find(s.full_name || '', s.phone);
      addPhone(p, s.phone);
      p.name = s.full_name || p.name;
      p.email = s.email || p.email;
      p.studentId = s.id;
      p.studentStatus = s.status;
      p.types.add('student');
      p.since = earlier(p.since, s.created_at);
    });

    leads.forEach((l) => {
      const p = find(l.name || '', l.phone);
      addPhone(p, l.phone);
      p.leadId = p.leadId || l.id;
      p.leadStatus = p.leadStatus || l.status;
      p.source = p.source || l.source || '';
      (l.customer_tags || []).forEach((tag: string) => TYPES.includes(tag as CustomerType) && p.types.add(tag as CustomerType));
      (l.bill_numbers || []).forEach((b: string) => b && p.bills.add(b));
      p.since = earlier(p.since, l.created_at);
      p.last = later(p.last, l.updated_at || l.created_at);
    });

    jobs.forEach((j) => {
      if (j.status === 'cancelled') return;
      const p = find(j.client_name || '', j.client_phone);
      addPhone(p, j.client_phone);
      p.types.add('makeup_customer');
      p.makeupJobs += 1;
      if (j.booking_code) p.bills.add(j.booking_code);
      if (j.status === 'completed') p.makeupCompleted += 1;
      p.since = earlier(p.since, j.created_at);
      p.last = later(p.last, j.starts_at || j.created_at);
    });

    rentals.forEach((r) => {
      if (r.status === 'cancelled') return;
      const p = find(r.renter_name || '', r.renter_contact);
      addPhone(p, r.renter_contact);
      p.types.add('room_renter');
      p.rentals += 1;
      p.last = later(p.last, r.starts_at);
    });

    sales.forEach((m) => {
      const p = find(m.customer_name || '');
      p.types.add('product_buyer');
      p.purchases += 1;
      p.last = later(p.last, m.moved_on);
    });

    // Someone we only know as an enquiry, who hasn't bought or enrolled yet.
    byKey.forEach((p) => {
      const real = [...p.types].some((x) => x !== 'vip');
      if (!real && p.leadId && p.leadStatus !== 'Converted') p.types.add('potential');
    });

    setPeople(
      [...byKey.values()].sort((a, b) => (b.last || b.since || '').localeCompare(a.last || a.since || ''))
    );
    setLoading(false);
  }

  const sources = useMemo(() => {
    const m = new Map<string, number>();
    people.forEach((p) => m.set(p.source || '', (m.get(p.source || '') || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [people]);

  const typeCounts = useMemo(() => {
    const c: Record<string, number> = {};
    people.forEach((p) => p.types.forEach((x) => (c[x] = (c[x] || 0) + 1)));
    return c;
  }, [people]);

  const visible = people.filter((p) => {
    const q = search.trim().toLowerCase();
    return (
      (type === 'all' || p.types.has(type)) &&
      (source === 'all' || (p.source || '') === source) &&
      (!q || p.name.toLowerCase().includes(q) || p.phone.includes(q) || p.email.toLowerCase().includes(q) || [...p.bills].some((b) => b.toLowerCase().includes(q)))
    );
  });

  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-full border text-sm ${
      active ? 'bg-[#284342] text-[#e9da95] border-[#284342]' : 'border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6]'
    }`;

  const activity = (p: Person) =>
    [
      p.studentId && t('customers.activity.student', { status: p.studentStatus || '-' }),
      p.makeupJobs > 0 && t('customers.activity.completedMakeup', { count: p.makeupCompleted, total: p.makeupJobs }),
      p.rentals && t('customers.activity.rentals', { count: p.rentals }),
      p.purchases && t('customers.activity.purchases', { count: p.purchases }),
      p.leadId && !p.studentId && !p.makeupJobs && !p.rentals && !p.purchases && t('customers.activity.enquiry', { status: p.leadStatus || '-' }),
    ]
      .filter(Boolean)
      .join(' · ');

  const addLeadLink = (p?: Person) => {
    const qs = new URLSearchParams({ tab: 'leads', new: '1' });
    if (p) {
      qs.set('name', p.name);
      if (p.phone) qs.set('phone', p.phone);
      const tag = [...p.types].find((x) => x !== 'potential');
      if (tag) qs.set('tag', tag);
    }
    return `/app/crm?${qs.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl text-[#284342]">{t('customers.title')}</h1>
          <p className="text-[#6b6b6b] mt-1">{t('customers.subtitle')}</p>
        </div>
        <div className="flex gap-3 flex-wrap">
          {can('/app/crm') && (
            <Link to={addLeadLink()} className="px-5 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] flex items-center gap-2">
              <Plus size={18} /> {t('customers.addPotential')}
            </Link>
          )}
          {can('/app/students/registration') && (
            <Link to="/app/students/registration" className="px-5 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6] flex items-center gap-2">
              <UserPlus size={18} /> {t('customers.registerStudent')}
            </Link>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)] space-y-3">
        <div className="flex flex-wrap gap-2">
          <button className={chip(type === 'all')} onClick={() => setType('all')}>
            {t('customers.type.all')} · {people.length}
          </button>
          {TYPES.map((x) => (
            <button key={x} className={chip(type === x)} onClick={() => setType(type === x ? 'all' : x)}>
              {t(`customers.type.${x}`)} · {typeCounts[x] || 0}
            </button>
          ))}
        </div>
        {sources.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-[#6b6b6b] mr-1">{t('crm.leads.whereFrom')}</span>
            <button className={chip(source === 'all')} onClick={() => setSource('all')}>{t('customers.type.all')}</button>
            {sources.map(([s, n]) => (
              <button key={s || '-'} className={chip(source === s)} onClick={() => setSource(source === s ? 'all' : s)}>
                {s || t('customers.unknownSource')} · {n}
              </button>
            ))}
          </div>
        )}
        <div className="relative">
          <Search size={16} className="absolute left-3 top-3 text-[#6b6b6b]" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('customers.search')} className="w-full pl-9 pr-3 py-2 rounded-lg border border-[rgba(40,67,66,0.2)]" />
        </div>
      </div>

      {sourceError && <p role="alert" className="p-3 bg-amber-50 text-amber-900 rounded-lg">{t("customers.sourceError")}</p>}
      <div className="bg-white rounded-xl border border-[rgba(40,67,66,0.1)] overflow-x-auto">
        <table className="w-full min-w-[860px]">
          <thead className="bg-[#f8f8f6] border-b border-[rgba(40,67,66,0.1)]">
            <tr className="text-left text-sm text-[#284342]">
              <th className="px-4 py-3">{t('customers.col.name')}</th>
              <th className="px-4 py-3">{t('customers.col.type')}</th>
              <th className="px-4 py-3">{t('customers.col.source')}</th>
              <th className="px-4 py-3">{t('customers.col.activity')}</th>
              <th className="px-4 py-3">{t('customers.col.last')}</th>
              <th className="px-4 py-3 text-right">{t('customers.col.open')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(40,67,66,0.1)]">
            {loading && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-[#6b6b6b]">{t('customers.loading')}</td></tr>
            )}
            {!loading && visible.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-[#6b6b6b]">{t('customers.none')}</td></tr>
            )}
            {!loading &&
              visible.map((p) => (
                <tr key={p.key} className="text-sm hover:bg-[#f8f8f6]">
                  <td className="px-4 py-3">
                    <div className="text-[#284342]">{p.name}</div>
                    <div className="text-xs text-[#6b6b6b]">{[p.phone, p.email].filter(Boolean).join(' · ') || '-'}</div>
                    {p.bills.size > 0 && (
                      <div className="text-xs text-[#6b6b6b] mt-0.5 line-clamp-2" title={[...p.bills].join(' · ')}>
                        {t('crm.leads.billNumbers')}: {[...p.bills].sort().join(' · ')}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {TYPES.filter((x) => p.types.has(x)).map((x) => (
                        <span key={x} className={`text-[11px] px-2 py-0.5 rounded-full ${TYPE_STYLE[x]}`}>
                          {t(`customers.type.${x}`)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[#284342]">
                    {p.source || (
                      can('/app/crm') ? (
                        <Link to={addLeadLink(p)} className="text-xs text-[#6b6b6b] underline hover:text-[#284342]">
                          {t('customers.recordSource')}
                        </Link>
                      ) : (
                        <span className="text-[#6b6b6b]">-</span>
                      )
                    )}
                  </td>
                  <td className="px-4 py-3 text-[#6b6b6b]">{activity(p) || '-'}</td>
                  <td className="px-4 py-3 text-[#6b6b6b] whitespace-nowrap">{(p.last || p.since || '').slice(0, 10) || '-'}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2 flex-wrap">
                      {p.studentId && can('/app/students/profile') && (
                        <Link to={`/app/students/profile/${p.studentId}`} className="text-xs px-2 py-1 rounded-md border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-white flex items-center gap-1">
                          {t('customers.open.student')} <ExternalLink size={12} />
                        </Link>
                      )}
                      {p.leadId && can('/app/crm') && (
                        <Link to="/app/crm?tab=leads" className="text-xs px-2 py-1 rounded-md border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-white flex items-center gap-1">
                          {t('customers.open.enquiry')} <ExternalLink size={12} />
                        </Link>
                      )}
                      {p.makeupJobs > 0 && can('/app/makeup-bookings') && (
                        <Link to={`/app/makeup-bookings?customer=${encodeURIComponent(p.phone || p.name)}`} className="text-xs px-2 py-1 rounded-md border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-white flex items-center gap-1">
                          {t('customers.open.bookings')} <ExternalLink size={12} />
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!loading && <p className="text-xs text-[#6b6b6b]">{t('customers.matchNote')}</p>}
    </div>
  );
}
