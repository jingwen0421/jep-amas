import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import {
  Plus,
  Edit,
  Trash2,
  X,
  Save,
  Search,
  RefreshCw,
  Briefcase,
} from "lucide-react";

import {
  createLead,
  updateLead,
  deleteLead,
} from "../../../services/crmService";

import ConvertDealModal from "./ConvertDealModal";
import { useLanguage } from "../../../context/LanguageContext";
import { useConfirm } from "../../../context/ConfirmDialogContext";
import { closeOnBackdrop } from '../../../utils/closeOnBackdrop';
import { supabase } from '../../../lib/supabase';

// Last 9 phone digits, so "012-345 6789" and "+6012 3456789" match (same rule as All Customers).
const phoneKey = (phone?: string) => { const d = (phone || '').replace(/\D/g, ''); return d.length >= 8 ? d.slice(-9) : ''; };

const STATUS = [
  "New",
  "Contacted",
  "Interested",
  "Demo Scheduled",
  "Converted",
  "Lost",
];

// Where the customer came from. The first four are the original values
// (older leads keep them); the rest let staff record the real channel.
// Stored as plain text in crm_leads.source.
const SOURCES = [
  "Company Lead",
  "Self Generated",
  "Walk In",
  "Referral",
  "Facebook",
  "Instagram",
  "Xiaohongshu",
  "TikTok",
  "Google / Website",
  "WhatsApp",
  "Event / Roadshow",
  "Existing Customer",
  "Other",
];

const SOURCE_KEYS: Record<string, string> = {
  "Company Lead": "crm.leadSource.companyLead",
  "Self Generated": "crm.leadSource.selfGenerated",
  "Walk In": "crm.leadSource.walkIn",
  "Referral": "crm.leadSource.referral",
  "Facebook": "crm.leadSource.facebook",
  "Instagram": "crm.leadSource.instagram",
  "Xiaohongshu": "crm.leadSource.xiaohongshu",
  "TikTok": "crm.leadSource.tiktok",
  "Google / Website": "crm.leadSource.website",
  "WhatsApp": "crm.leadSource.whatsapp",
  "Event / Roadshow": "crm.leadSource.event",
  "Existing Customer": "crm.leadSource.existingCustomer",
  "Other": "crm.leadSource.other",
};

function statusLabel(status: string, t: (key: string) => string) {
  switch (status) {
    case "New":
      return t('crm.status.new');
    case "Contacted":
      return t('crm.status.contacted');
    case "Interested":
      return t('crm.status.interested');
    case "Demo Scheduled":
      return t('crm.status.demoScheduled');
    case "Converted":
      return t('crm.status.converted');
    case "Lost":
      return t('crm.status.lost');
    default:
      return status;
  }
}

// What the customer wants, and what kind of customer they are. A person
// can be several at once (e.g. a student who also buys products).
const INTERESTS = ["course", "makeup_service", "products", "room_rental"];
const CUSTOMER_TAGS = ["student", "makeup_customer", "product_buyer", "room_renter", "vip"];

function toggle(list: string[] = [], value: string) {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function sourceLabel(source: string, t: (key: string) => string) {
  const key = SOURCE_KEYS[source];
  return key ? t(key) : source || "-";
}

export default function LeadsSection({
  leads,
  salesPeople,
  currentUser,
  refresh,
}: any) {
  const { t } = useLanguage();
  const confirmDialog = useConfirm();

  const isAdmin = ["admin", "super_admin"].includes(currentUser?.role);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [sourceFilter, setSourceFilter] = useState("All");
  const [tagFilter, setTagFilter] = useState("All");
  const [showUnassigned, setShowUnassigned] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [billInput, setBillInput] = useState("");
  const addBill = () => {
    const more = billInput.split(/[,，\s]+/).map((b) => b.trim()).filter(Boolean);
    if (more.length) setForm((f) => ({ ...f, bill_numbers: [...new Set([...f.bill_numbers, ...more])] }));
    setBillInput("");
  };

  // Completed make-up visits per phone, counted from Make-up Bookings (only visits booked in the system).
  const [makeupVisits, setMakeupVisits] = useState<Record<string, number>>({});
  useEffect(() => {
    let alive = true;
    supabase.from("service_bookings").select("client_phone, status").eq("status", "completed").then(({ data }) => {
      if (!alive || !data) return;
      const m: Record<string, number> = {};
      for (const b of data as any[]) { const k = phoneKey(b.client_phone); if (k) m[k] = (m[k] || 0) + 1; }
      setMakeupVisits(m);
    });
    return () => { alive = false; };
  }, []);
  const visitsOf = (phone?: string) => makeupVisits[phoneKey(phone)] || 0;
  const [showConvert, setShowConvert] = useState<any>(null);
  const [editing, setEditing] = useState<any>(null);

  const [form, setForm] = useState({
    name: "",
    phone: "",
    source: "Company Lead",
    owner_id: "",
    status: "New",
    note: "",
    interested_in: [] as string[],
    customer_tags: [] as string[],
    bill_numbers: [] as string[],
  });

  // Prefilled add from All Customers: ?new=1&name=&phone=&tag=
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    const tag = searchParams.get("tag");
    setEditing(null);
    setForm({
      name: searchParams.get("name") || "",
      phone: searchParams.get("phone") || "",
      source: "Walk In",
      owner_id: isAdmin ? "" : currentUser?.id,
      status: "New",
      note: "",
      interested_in: [],
      customer_tags: tag && CUSTOMER_TAGS.includes(tag) ? [tag] : [],
      bill_numbers: [],
    });
    setShowModal(true);
    const next = new URLSearchParams(searchParams);
    ["new", "name", "phone", "tag"].forEach((k) => next.delete(k));
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  function openAdd() {
    setEditing(null);

    setForm({
      name: "",
      phone: "",
      source: "Company Lead",
      owner_id: isAdmin ? "" : currentUser.id,
      status: "New",
      note: "",
      interested_in: [],
      customer_tags: [],
      bill_numbers: [],
    });

    setShowModal(true);
  }

  function openEdit(lead: any) {
    setEditing(lead);

    setForm({
      name: lead.name,
      phone: lead.phone,
      source: lead.source,
      owner_id: lead.owner_id,
      status: lead.status,
      note: lead.note || "",
      interested_in: lead.interested_in || [],
      customer_tags: lead.customer_tags || [],
      bill_numbers: lead.bill_numbers || [],
    });

    setShowModal(true);
  }

  async function save() {
    if (!form.name) {
      alert(t('crm.leads.customerNameRequired'));
      return;
    }

    // Only send the new tag fields when used, so saving still works on a
    // database that hasn't had the 2026-12-15 migration applied yet.
    // A bill number typed but not yet added with the button still counts.
    const bills = [...new Set([...form.bill_numbers, ...billInput.split(/[,，\s]+/)].map((b) => b.trim()).filter(Boolean))];
    const payload: any = { ...form, bill_numbers: bills };
    // Only send bill numbers once the column exists (migration 2026-12-29), so saving keeps working before it.
    const hasBillColumn = leads.some((l: any) => Array.isArray(l.bill_numbers));
    if (!hasBillColumn && !bills.length) delete payload.bill_numbers;
    const hasTagColumns = leads.some((l: any) => Array.isArray(l.customer_tags));
    if (!hasTagColumns && !form.interested_in.length && !form.customer_tags.length) {
      delete payload.interested_in;
      delete payload.customer_tags;
    }

    try {
      if (editing) {
        await updateLead(editing.id, payload);
      } else {
        await createLead({
          ...payload,
          owner_id: isAdmin ? form.owner_id : currentUser.id,
        });
      }
    } catch (error: any) {
      alert(error?.message || String(error));
      return;
    }

    setBillInput("");
    setShowModal(false);
    refresh();
  }

  async function remove(id: string) {
    if (!(await confirmDialog(t('crm.leads.confirmDeleteLead'), { variant: 'danger' })))
      return;

    await deleteLead(id);
    refresh();
  }

  async function changeStatus(id: string, status: string) {
    await updateLead(id, { status });
    refresh();
  }

  // =====================================================
  // FILTER
  // =====================================================

  const filtered = leads.filter((lead: any) => {
    const searchMatch =
      lead.name.toLowerCase().includes(search.toLowerCase()) ||
      lead.phone.includes(search) ||
      (lead.bill_numbers || []).some((b: string) => b.toLowerCase().includes(search.trim().toLowerCase()));

    const statusMatch = filter === "All" || lead.status === filter;

    const unassignedMatch = !showUnassigned || lead.owner_id === null;

    const sourceMatch = sourceFilter === "All" || lead.source === sourceFilter;

    const tagMatch =
      tagFilter === "All" ||
      (tagFilter === "potential"
        ? !(lead.customer_tags || []).length && lead.status !== "Converted"
        : (lead.customer_tags || []).includes(tagFilter));

    return searchMatch && statusMatch && unassignedMatch && sourceMatch && tagMatch;
  });

  // How many leads came from each source, busiest first, so staff can see
  // at a glance which channels bring customers in.
  const sourceCounts = Object.entries(
    leads.reduce((acc: Record<string, number>, lead: any) => {
      const key = lead.source || "Other";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {})
  ).sort((a: any, b: any) => b[1] - a[1]) as [string, number][];

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-semibold text-[#284342]">
          {t('crm.leads.title')}
        </h2>

        <button
          onClick={openAdd}
          className="flex items-center gap-2 bg-[#284342] text-[#e9da95] px-5 py-3 rounded-xl"
        >
          <Plus size={18} />
          {t('crm.leads.addLead')}
        </button>
      </div>

      {sourceCounts.length > 0 && (
        <div className="bg-white border rounded-2xl p-4">
          <p className="text-sm text-[#284342] mb-3">
            {t('crm.leads.whereFrom')}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setSourceFilter("All")}
              className={`px-3 py-1.5 rounded-full border text-sm ${
                sourceFilter === "All"
                  ? "bg-[#284342] text-[#e9da95] border-[#284342]"
                  : "hover:bg-gray-100"
              }`}
            >
              {t('crm.leads.sourceAll')} · {leads.length}
            </button>
            {sourceCounts.map(([source, count]) => (
              <button
                key={source}
                onClick={() =>
                  setSourceFilter(sourceFilter === source ? "All" : source)
                }
                className={`px-3 py-1.5 rounded-full border text-sm ${
                  sourceFilter === source
                    ? "bg-[#284342] text-[#e9da95] border-[#284342]"
                    : "hover:bg-gray-100"
                }`}
              >
                {sourceLabel(source, t)} · {count}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white border rounded-2xl p-4 flex gap-4 items-center">
        <div className="flex-1 relative">
          <Search size={18} className="absolute left-3 top-3 text-gray-400" />

          <input
            className="w-full border rounded-xl pl-10 py-3"
            placeholder={t('crm.leads.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="border rounded-xl px-4 py-3"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="All">{t('crm.leads.statusAll')}</option>

          {STATUS.map((status) => (
            <option key={status} value={status}>
              {statusLabel(status, t)}
            </option>
          ))}
        </select>

        <select
          className="border rounded-xl px-4 py-3"
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
        >
          <option value="All">{t('crm.tag.all')}</option>
          <option value="potential">{t('crm.tag.potential')}</option>
          {CUSTOMER_TAGS.map((tag) => (
            <option key={tag} value={tag}>
              {t(`crm.tag.${tag}`)}
            </option>
          ))}
        </select>

        {isAdmin && (
          <button
            onClick={() => setShowUnassigned(!showUnassigned)}
            className={`px-4 py-3 rounded-xl border text-sm font-medium ${
              showUnassigned
                ? "bg-[#284342] text-[#e9da95]"
                : "hover:bg-gray-100"
            }`}
          >
            {t('crm.leads.unassignedFilter')}
          </button>
        )}

        <button onClick={refresh} className="p-3 rounded-xl hover:bg-gray-100">
          <RefreshCw size={18} />
        </button>
      </div>

      <div className="bg-white border rounded-2xl overflow-hidden">
        <table className="w-full table-fixed">
          <thead className="bg-gray-50">
            <tr>
              <th className="w-[20%] p-4 text-left text-sm">
                {t('crm.leads.colCustomer')}
              </th>
              <th className="w-[15%] text-left text-sm">
                {t('crm.leads.colPhone')}
              </th>
              <th className="w-[15%] text-left text-sm">
                {t('crm.leads.colSource')}
              </th>
              <th className="w-[15%] text-left text-sm">
                {t('crm.leads.colStatus')}
              </th>
              <th className="w-[15%] text-left text-sm">
                {t('crm.leads.colOwner')}
              </th>
              <th className="w-[20%] text-center text-sm">
                {t('crm.leads.colAction')}
              </th>
            </tr>
          </thead>

          <tbody>
            {filtered.map((lead: any) => (
              <tr key={lead.id} className="border-t hover:bg-gray-50">
                <td className="p-4">
                  <div className="truncate">{lead.name}</div>
                  {((lead.bill_numbers || []).length > 0 || visitsOf(lead.phone) > 0) && (
                    <div className="text-xs text-gray-500 mt-0.5 flex flex-wrap gap-x-3">
                      {(lead.bill_numbers || []).length > 0 && <span>{t('crm.leads.billNumbers')}: {(lead.bill_numbers || []).join(' · ')}</span>}
                      {visitsOf(lead.phone) > 0 && <span className="text-[#284342] font-medium">{t('crm.leads.makeupVisits', { count: visitsOf(lead.phone) })}</span>}
                    </div>
                  )}
                  {((lead.customer_tags || []).length > 0 || (lead.interested_in || []).length > 0) && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {(lead.customer_tags || []).map((tag: string) => (
                        <span key={tag} className="text-[11px] px-2 py-0.5 rounded-full bg-[#284342] text-[#e9da95]">
                          {t(`crm.tag.${tag}`)}
                        </span>
                      ))}
                      {(lead.interested_in || []).map((i: string) => (
                        <span key={i} className="text-[11px] px-2 py-0.5 rounded-full border text-[#284342]">
                          {t(`crm.interest.${i}`)}
                        </span>
                      ))}
                    </div>
                  )}
                </td>
                <td className="truncate">{lead.phone}</td>
                <td>{sourceLabel(lead.source, t)}</td>

                <td>
                  <select
                    value={lead.status}
                    onChange={(e) => changeStatus(lead.id, e.target.value)}
                    className="border rounded-lg px-2 py-1 text-sm"
                  >
                    {STATUS.map((status) => (
                      <option key={status} value={status}>
                        {statusLabel(status, t)}
                      </option>
                    ))}
                  </select>
                </td>

                <td>
                  {lead.owner?.full_name ? (
                    lead.owner.full_name
                  ) : (
                    <span className="text-red-500 text-sm">
                      {t('crm.leads.unassignedLabel')}
                    </span>
                  )}
                </td>

                <td>
                  <div className="flex justify-center gap-2">
                    {lead.status !== "Converted" && (
                      <button
                        onClick={() => setShowConvert(lead)}
                        className="p-2 rounded-lg text-green-700 hover:bg-green-50"
                        title={t('crm.leads.convertToDeal')}
                      >
                        <Briefcase size={16} />
                      </button>
                    )}

                    <button
                      onClick={() => openEdit(lead)}
                      className="p-2 rounded-lg hover:bg-gray-100"
                    >
                      <Edit size={16} />
                    </button>

                    <button
                      onClick={() => remove(lead.id)}
                      className="p-2 rounded-lg text-red-500 hover:bg-red-50"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* =====================================================
      ADD / EDIT MODAL
      ===================================================== */}

      {showModal && (
        <div className="fixed inset-0 bg-black/30 modal-overlay z-50 p-4" {...closeOnBackdrop(() => setShowModal(false))}>
          <div className="bg-white rounded-2xl w-full max-w-xl p-8 space-y-5">
            <div className="flex justify-between items-center">
              <h3 className="text-xl font-semibold text-[#284342]">
                {editing ? t('crm.leads.editLead') : t('crm.leads.addLead')}
              </h3>

              <button
                onClick={() => setShowModal(false)}
                className="p-2 rounded-lg hover:bg-gray-100"
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label className="form-label">{t('crm.leads.customerName')}</label>

              <input
                className="input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>

            <div>
              <label className="form-label">{t('crm.leads.phoneLabel')}</label>

              <input
                className="input"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
              {visitsOf(form.phone) > 0 && <p className="text-xs text-[#284342] mt-1">{t('crm.leads.makeupVisits', { count: visitsOf(form.phone) })}</p>}
            </div>

            <div>
              <label className="form-label">{t('crm.leads.billNumbers')}</label>
              {form.bill_numbers.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {form.bill_numbers.map((b) => (
                    <span key={b} className="inline-flex items-center gap-1 text-sm px-2.5 py-1 rounded-full border bg-gray-50">
                      {b}
                      <button type="button" aria-label={t('crm.leads.removeBill') + ' ' + b} className="text-gray-400 hover:text-red-600"
                        onClick={() => setForm({ ...form, bill_numbers: form.bill_numbers.filter((x) => x !== b) })}><X size={14} /></button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <input className="input" value={billInput} placeholder={t('crm.leads.billPlaceholder')}
                  onChange={(e) => setBillInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addBill(); } }} />
                <button type="button" className="px-3 rounded-lg border text-sm whitespace-nowrap hover:bg-gray-100" onClick={addBill}>{t('crm.leads.addBill')}</button>
              </div>
              <p className="text-xs text-gray-500 mt-1">{t('crm.leads.billHelp')}</p>
            </div>

            <div>
              <label className="form-label">{t('crm.leads.leadSourceLabel')}</label>

              <select
                className="input"
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
              >
                {form.source && !SOURCES.includes(form.source) && (
                  <option value={form.source}>{form.source}</option>
                )}
                {SOURCES.map((source) => (
                  <option key={source} value={source}>
                    {sourceLabel(source, t)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="form-label">{t('crm.leads.interestedIn')}</label>
              <div className="flex flex-wrap gap-2">
                {INTERESTS.map((i) => (
                  <button
                    type="button"
                    key={i}
                    onClick={() => setForm({ ...form, interested_in: toggle(form.interested_in, i) })}
                    className={`px-3 py-1.5 rounded-full border text-sm ${
                      form.interested_in.includes(i) ? "bg-[#284342] text-[#e9da95] border-[#284342]" : "hover:bg-gray-100"
                    }`}
                  >
                    {t(`crm.interest.${i}`)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="form-label">{t('crm.leads.customerType')}</label>
              <div className="flex flex-wrap gap-2">
                {CUSTOMER_TAGS.map((tag) => (
                  <button
                    type="button"
                    key={tag}
                    onClick={() => setForm({ ...form, customer_tags: toggle(form.customer_tags, tag) })}
                    className={`px-3 py-1.5 rounded-full border text-sm ${
                      form.customer_tags.includes(tag) ? "bg-[#284342] text-[#e9da95] border-[#284342]" : "hover:bg-gray-100"
                    }`}
                  >
                    {t(`crm.tag.${tag}`)}
                  </button>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-1">{t('crm.leads.customerTypeHint')}</p>
            </div>

            {/* ================================
            ADMIN ONLY ASSIGN SALES
            ================================ */}

            {isAdmin && (
              <div>
                <label className="form-label">{t('crm.leads.salespersonLabel')}</label>

                <select
                  className="input"
                  value={form.owner_id}
                  onChange={(e) => setForm({ ...form, owner_id: e.target.value })}
                >
                  <option value="">{t('crm.leads.unassignedLabel')}</option>

                  {salesPeople.map((person: any) => (
                    <option key={person.id} value={person.id}>
                      {person.full_name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="form-label">{t('crm.leads.statusLabel')}</label>

              <select
                className="input"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {STATUS.map((status) => (
                  <option key={status} value={status}>
                    {statusLabel(status, t)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="form-label">{t('crm.leads.notesLabel')}</label>

              <textarea
                className="input"
                rows={3}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </div>

            <button onClick={save} className="btn-primary">
              <Save size={17} />
              {t('crm.leads.saveLead')}
            </button>
          </div>
        </div>
      )}

      {/* =====================================================
      CONVERT TO DEAL
      ===================================================== */}

      {showConvert && (
        <ConvertDealModal
          lead={showConvert}
          salesPeople={salesPeople}
          close={() => setShowConvert(null)}
          refresh={refresh}
        />
      )}
    </div>
  );
}
