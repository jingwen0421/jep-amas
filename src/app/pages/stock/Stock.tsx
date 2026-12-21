import { useEffect, useState } from 'react';
import {
  Plus,
  X,
  Search,
  Pencil,
  ArrowRight,
  ClipboardList,
  AlertTriangle,
  Package,
  Trash2,
  History,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { getCurrentUser } from '../../utils/session';
import { useLanguage } from '../../context/LanguageContext';
import { useConfirm } from '../../context/ConfirmDialogContext';
import { localDate } from '../../utils/staff';
import { closeOnBackdrop } from '../../utils/closeOnBackdrop';

// Stock: products and an in/out ledger. Balance = all "in" minus all "out".

const USE_TYPES = ['teaching', 'sample', 'retail', 'unclassified'] as const;
const CATEGORIES = ['cosmetics', 'documents', 'accessories', 'other'] as const;

interface Product {
  id: string;
  name: string;
  category: string;
  usage_type: string;
  unit: string | null;
  low_stock_level: number;
  active: boolean;
}

interface Movement {
  id: string;
  product_id: string;
  direction: 'in' | 'out';
  quantity: number;
  moved_on: string;
  reference: string | null;
  customer_name: string | null;
  notes: string | null;
  created_at: string;
}

const emptyProduct = { id: '', name: '', category: 'cosmetics', usage_type: 'unclassified', unit: '', low_stock_level: '5', active: true };
// The old import placed strings such as "8个" in the unit field. Retain
// them as reference data; never silently treat them as a verified quantity.
const hasImportedQuantity = (p: Product) => /^\s*\d+(?:\.\d+)?\s*\S*/.test(p.unit || '');
const emptyMove = {
  product_id: '',
  direction: 'out' as 'in' | 'out' | 'count',
  quantity: '',
  moved_on: localDate(),
  reference: '',
  customer_name: '',
  notes: '',
};

export default function Stock() {
  const { t } = useLanguage();
  const confirmDialog = useConfirm();
  const currentUser = getCurrentUser();
  const isAdmin = ['admin', 'super_admin'].includes(currentUser.role);

  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [loadError, setLoadError] = useState('');
  const [usageAvailable, setUsageAvailable] = useState(false);
  const [balanceAvailable, setBalanceAvailable] = useState(false);
  const [view, setView] = useState<'inventory' | 'history'>('inventory');
  const [historyDirection, setHistoryDirection] = useState<'all' | 'in' | 'out'>('all');
  const [historyPage, setHistoryPage] = useState(0);
  const [historyCount, setHistoryCount] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyVersion, setHistoryVersion] = useState(0);
  const pageSize = 25;
  const [usage, setUsage] = useState('all');
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<string>('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [checkOnly, setCheckOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState('');
  const [ledgerProduct, setLedgerProduct] = useState<string>('');

  const [productForm, setProductForm] = useState<typeof emptyProduct | null>(null);
  const [moveForm, setMoveForm] = useState<typeof emptyMove | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    setLoading(true);
    const [p, b] = await Promise.all([
      supabase.from('stock_products').select('id, name, category, usage_type, unit, low_stock_level, active').order('name'),
      supabase.from('stock_balances').select('product_id, balance'),
    ]);
    // A preview may share an older database. Keep the existing inventory usable
    // without pretending that the new stock-use field can be saved.
    const missingUsage = Boolean(p.error && /usage_type/i.test(p.error.message) &&
      (p.error.code === '42703' || p.error.code === 'PGRST204' || /does not exist|schema cache/i.test(p.error.message)));
    const legacy = missingUsage
      ? await supabase.from('stock_products').select('id, name, category, unit, low_stock_level, active').order('name')
      : null;
    const failure = (legacy ? legacy.error : p.error) || b.error;
    setUsageAvailable(!p.error);
    if (missingUsage) setUsage('all');
    setBalanceAvailable(!b.error);
    setLoadError(failure?.message || '');
    setProducts(legacy
      ? (legacy.data || []).map(row => ({ ...row, usage_type: 'unclassified' })) as Product[]
      : (p.data || []) as Product[]);
    setLoading(false);
    setBalances(Object.fromEntries((b.data || []).map(row => [row.product_id, Number(row.balance)])));
    setHistoryVersion(v => v + 1);
  }

  useEffect(() => {
    if (view !== 'history') return;
    let alive = true;
    setHistoryLoading(true);
    setHistoryError('');
    let query = supabase.from('stock_movements')
      .select('id, product_id, direction, quantity, moved_on, reference, customer_name, notes, created_at', { count: 'exact' })
      .order('moved_on', { ascending: false }).order('created_at', { ascending: false }).order('id', { ascending: false });
    if (ledgerProduct) query = query.eq('product_id', ledgerProduct);
    if (historyDirection !== 'all') query = query.eq('direction', historyDirection);
    query.range(historyPage * pageSize, (historyPage + 1) * pageSize - 1).then(({data, error, count}) => {
      if (!alive) return;
      setHistoryLoading(false);
      if (error) { setHistoryError(error.message); setMovements([]); setHistoryCount(0); return; }
      const n = count || 0;
      setHistoryCount(n);
      setMovements((data || []) as Movement[]);
      if (historyPage > 0 && historyPage * pageSize >= n) setHistoryPage(Math.max(0, Math.ceil(n/pageSize)-1));
    });
    return () => { alive = false; };
  }, [view, ledgerProduct, historyDirection, historyPage, historyVersion]);

  function openMovement(direction: 'in' | 'out' | 'count', productId = '') {
    setError(null);
    setMoveForm({...emptyMove, moved_on: localDate(), product_id: productId, direction});
  }

  function openHistory(productId = '') {
    setLedgerProduct(productId); setHistoryDirection('all'); setHistoryPage(0); setView('history');
  }

  const needsCheck = (p: Product) => balanceAvailable && hasImportedQuantity(p) && (balances[p.id] ?? 0) === 0;
  const isLow = (p: Product) => balanceAvailable && !needsCheck(p) && ((balances[p.id] ?? 0) <= p.low_stock_level || (balances[p.id] ?? 0) <= 0);
  const productName = (id: string) => products.find((p) => p.id === id)?.name || '-';

  const visibleProducts = products.filter((p) => {
    const q = search.trim().toLowerCase();
    return (
      (showInactive || p.active) &&
      (category === 'all' || p.category === category) &&
      (usage === 'all' || p.usage_type === usage) &&
      (!lowOnly || isLow(p)) &&
      (!checkOnly || needsCheck(p)) &&
      (!q || p.name.toLowerCase().includes(q))
    );
  });

  const lowCount = products.filter((p) => p.active && isLow(p)).length;
  const checkCount = products.filter(p => p.active && needsCheck(p)).length;
  const selectedProduct = products.find(p => p.id === moveForm?.product_id);
  const currentBalance = selectedProduct && balanceAvailable ? balances[selectedProduct.id] ?? 0 : null;
  const previewQty = moveForm?.quantity.trim() ? Number(moveForm.quantity) : null;
  const validQty = previewQty !== null && Number.isSafeInteger(previewQty) && previewQty >= (moveForm?.direction === 'count' ? 0 : 1) && previewQty <= 2147483647;
  const nextBalance = currentBalance === null || !moveForm || !validQty || previewQty === null ? null : moveForm.direction === 'count' ? previewQty : currentBalance + (moveForm.direction === 'in' ? previewQty : -previewQty);
  const ledger = movements;
  const groups = USE_TYPES.map(use => ({use, items: visibleProducts.filter(p => p.usage_type === use)})).filter(g => g.items.length);
  const activeCount = products.filter(p => p.active).length;

  function categoryLabel(c: string) {
    return t(`stock.category.${c}`);
  }

  async function saveProduct() {
    if (!productForm) return;
    setError(null);
    if (!productForm.name.trim()) return setError(t('stock.error.name'));
    const oldUnit = products.find(p=>p.id===productForm.id)?.unit || '';
    if (/^\s*\d/.test(productForm.unit) && productForm.unit.trim() !== oldUnit.trim()) return setError(t('stock.error.unit'));
    const payload = {
      name: productForm.name.trim(),
      category: productForm.category,
      ...(usageAvailable ? { usage_type: productForm.usage_type } : {}),
      unit: productForm.unit.trim() || null,
      low_stock_level: Number(productForm.low_stock_level) || 0,
      active: productForm.active,
    };
    if (loading || loadError) return setError(loadError || t('stock.loading'));
    setSaving(true);
    const { error } = productForm.id
      ? await supabase.from('stock_products').update(payload).eq('id', productForm.id)
      : await supabase.from('stock_products').insert(payload);
    setSaving(false);
    if (error) return setError(error.message);
    setProductForm(null);
    load();
  }

  async function saveMove() {
    if (!moveForm) return;
    if (loading || loadError) return setError(loadError || t('stock.loading'));
    setError(null);
    if (!moveForm.product_id) return setError(t('stock.error.product'));
    if (!validQty || previewQty === null || currentBalance === null) return setError(t(moveForm.direction === 'count' ? 'stock.error.count' : 'stock.error.quantity'));
    if (saving) return;
    setSaving(true);
    // Refresh the recorded balance before writing, particularly for physical counts.
    const fresh = await supabase.from('stock_balances').select('balance').eq('product_id', moveForm.product_id).maybeSingle();
    if (fresh.error) { setSaving(false); return setError(fresh.error.message); }
    const balance = Number(fresh.data?.balance ?? 0);
    if (balance !== currentBalance) {
      setBalances(prev => ({...prev, [moveForm.product_id]: balance}));
      setSaving(false);
      return setError(t('stock.error.changed'));
    }
    const counting = moveForm.direction === 'count';
    const delta = counting ? previewQty - balance : moveForm.direction === 'in' ? previewQty : -previewQty;
    if (delta === 0) { setSaving(false); return setError(t(selectedProduct && needsCheck(selectedProduct) ? 'stock.countMatchesLegacy' : 'stock.countMatches')); }
    if (delta < -2147483647 || delta > 2147483647) { setSaving(false); return setError(t('stock.error.quantity')); }
    if (!counting && delta < 0 && -delta > balance) {
      const ok = await confirmDialog(t('stock.confirmNegative', { balance, qty: -delta }));
      if (!ok) { setSaving(false); return; }
    }
    const { error } = await supabase.from('stock_movements').insert({
      product_id: moveForm.product_id,
      direction: delta > 0 ? 'in' : 'out',
      quantity: Math.abs(delta),
      moved_on: counting ? localDate() : moveForm.moved_on || localDate(),
      reference: counting ? 'STOCK-COUNT' : moveForm.reference.trim() || null,
      customer_name: moveForm.direction === 'out' ? moveForm.customer_name.trim() || null : null,
      notes: counting ? ['Physical stock count: '+previewQty, moveForm.notes.trim()].filter(Boolean).join(' · ') : moveForm.notes.trim() || null,
      created_by: currentUser.id || null,
    });
    setSaving(false);
    if (error) return setError(error.message);
    setMoveForm(null);
    load();
  }

  async function deleteMove(m: Movement) {
    if (!(await confirmDialog(t('stock.confirmDeleteLine'), { variant: 'danger' }))) return;
    const { error } = await supabase.from('stock_movements').delete().eq('id', m.id);
    if (error) return alert(error.message);
    load();
  }

  const input =
    'w-full px-4 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white focus:outline-none focus:ring-2 focus:ring-[#284342]';
  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-full border text-sm ${
      active ? 'bg-[#284342] text-[#e9da95] border-[#284342]' : 'border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6]'
    }`;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl text-[#284342]">{t('stock.title')}</h1>
          <p className="text-[#6b6b6b] mt-1">{t('stock.subtitle')}</p>
        </div>
        <div className="flex gap-3 flex-wrap">
          <button
            onClick={() => openMovement('in')}
            disabled={loading || !!loadError}
            className="px-5 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] flex items-center gap-2 disabled:opacity-50"
          >
            <ClipboardList size={18} /> {t('stock.update')}
          </button>
          {isAdmin && (
            <button
              onClick={() => {
                setError(null);
                setProductForm({ ...emptyProduct, usage_type: usage === 'all' ? 'unclassified' : usage });
              }}
              className="px-5 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6] flex items-center gap-2"
            >
              <Plus size={18} /> {t('stock.addProduct')}
            </button>
          )}
        </div>
      </div>

      {loadError && <p role="alert" className="p-3 bg-red-50 text-red-800 rounded-lg">{loadError}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#284342]/15">
        <div className="flex gap-5">
          <button onClick={() => setView('inventory')} className={'flex items-center gap-2 pb-3 font-medium border-b-2 '+(view==='inventory'?'border-[#284342] text-[#284342]':'border-transparent text-[#6b6b6b]')}><Package size={18}/>{t('stock.view.inventory')}</button>
          <button onClick={() => openHistory()} className={'flex items-center gap-2 pb-3 font-medium border-b-2 '+(view==='history'?'border-[#284342] text-[#284342]':'border-transparent text-[#6b6b6b]')}><History size={18}/>{t('stock.view.history')}</button>
        </div>
        <div className="flex gap-3 pb-3 text-sm items-center">
          <span className="text-[#6b6b6b]">{loading || loadError ? '—' : activeCount} {t('stock.products')}</span>
          <button disabled={loading || !balanceAvailable} onClick={()=>{setView('inventory');setUsage('all');setCategory('all');setSearch('');setCheckOnly(false);setLowOnly(true);}} className={lowCount?'text-red-700 font-medium hover:underline':'text-[#6b6b6b] hover:underline'}>{loading || !balanceAvailable ? '—' : lowCount} {t('stock.lowStock')}</button>
          {checkCount > 0 && <button onClick={()=>{setView('inventory');setUsage('all');setCategory('all');setSearch('');setLowOnly(false);setCheckOnly(true);}} className="font-medium text-amber-800 hover:underline">{checkCount} {t('stock.needsCheck')}</button>}
        </div>
      </div>

      {view === 'inventory' && <div className="space-y-3">
        {usageAvailable ? <div className="flex gap-2 flex-wrap items-center">
          {['all', ...USE_TYPES].map(use => <button key={use} onClick={()=>setUsage(use)} className={chip(usage===use)}>
            {t('stock.usage.'+use)} <span className="opacity-75 ml-1">{products.filter(p=>p.active && (use==='all'||p.usage_type===use)).length}</span>
          </button>)}
        </div> : !loading && !loadError && <p className="text-sm text-[#6b6b6b]">{t('stock.usage.pending')}</p>}
        <div className="flex flex-wrap items-center gap-3 bg-white rounded-xl p-3 border border-[#284342]/10">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={16} className="absolute left-3 top-3 text-[#6b6b6b]" />
            <input value={search} onChange={e=>setSearch(e.target.value)} placeholder={t('stock.search')} className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#284342]/20" />
          </div>
          <select aria-label={t('stock.col.category')} className="px-3 py-2 border border-[#284342]/20 rounded-lg bg-white text-sm" value={category} onChange={e=>setCategory(e.target.value)}>
            <option value="all">{t('stock.category.allTypes')}</option>{CATEGORIES.map(c=><option key={c} value={c}>{categoryLabel(c)}</option>)}
          </select>
          <button disabled={loading || !balanceAvailable} className={chip(lowOnly)} aria-pressed={lowOnly} onClick={()=>{setCheckOnly(false);setLowOnly(v=>!v);}}>{t('stock.lowOnly')}</button>
          {checkCount > 0 && <button className={chip(checkOnly)} aria-pressed={checkOnly} onClick={()=>{setLowOnly(false);setCheckOnly(v=>!v);}}>{t('stock.needsCheck')}</button>}
          {isAdmin && <label className="flex items-center gap-2 text-sm text-[#6b6b6b]"><input type="checkbox" checked={showInactive} onChange={e=>setShowInactive(e.target.checked)}/>{t('stock.showInactive')}</label>}
        </div>
        <div className="bg-white rounded-xl border border-[#284342]/10 overflow-x-auto">
          <table className="w-full min-w-[510px] table-auto">
            <thead className="bg-[#f8f8f6] text-left text-sm text-[#284342]">
              <tr><th className="px-4 py-3">{t('stock.col.product')}</th><th className="px-4 py-3 w-[37%]">{t('stock.col.onHand')}</th><th className="px-4 py-3 text-right">{t('stock.col.actions')}</th></tr>
            </thead>
            <tbody className="divide-y divide-[#284342]/10">
              {loading && <tr><td colSpan={3} className="p-8 text-center text-[#6b6b6b]">{t('stock.loading')}</td></tr>}
              {!loading && !groups.length && !loadError && <tr><td colSpan={3} className="p-8 text-center text-[#6b6b6b]">{t('stock.noMatch')}</td></tr>}
              {!loading && groups.map(g=>[
                ...(usageAvailable ? [<tr key={g.use} className="bg-[#284342]/5"><th colSpan={3} scope="rowgroup" className="px-4 py-2 text-left text-sm font-medium text-[#284342]">{t('stock.usage.'+g.use)} <span className="text-xs text-[#6b6b6b] ml-1">({g.items.length})</span></th></tr>] : []),
                ...g.items.map(p=><tr key={p.id} className={'text-sm hover:bg-[#f8f8f6] '+(!p.active?'opacity-60':'')}>
                  <td className="px-4 py-3"><button className="font-medium text-[#284342] hover:underline text-left" onClick={()=>openHistory(p.id)}>{p.name}</button><div className="text-xs text-[#6b6b6b] mt-0.5">{categoryLabel(p.category)}{!p.active?' · '+t('stock.hidden'):''}</div></td>
                  <td className="px-4 py-3">
                    {needsCheck(p) ? <div className="font-medium text-amber-800">{t('stock.needsCheck')} <span className="font-normal text-xs text-[#6b6b6b]">· {t('stock.recordedBefore')}: 0</span></div> : <div className={'text-base font-semibold tabular-nums whitespace-nowrap '+(isLow(p)?'text-red-700':'text-[#284342]')}>{balanceAvailable ? (balances[p.id] ?? 0) : '—'} <span className="font-normal text-xs text-[#6b6b6b]">{hasImportedQuantity(p) ? '' : p.unit || ''}</span></div>}
                    {hasImportedQuantity(p) && <div className="text-xs text-[#6b6b6b] mt-0.5">{t('stock.importedEntry',{value:p.unit || ''})}</div>}
                    {balanceAvailable && isLow(p) && <div className="text-xs text-red-700 mt-0.5">{(balances[p.id] ?? 0) < 0 ? t('stock.status.negative') : (balances[p.id] ?? 0) === 0 ? t('stock.status.empty') : t('stock.lowStock')}</div>}
                  </td>
                  <td className="px-4 py-3"><div className="flex justify-end items-center gap-1">
                    {p.active && <button disabled={!balanceAvailable || !!loadError} onClick={()=>openMovement(needsCheck(p) ? 'count' : 'out',p.id)} aria-label={t('stock.update')+' '+p.name} className="flex gap-1 items-center text-[#284342] border border-[#284342]/20 hover:bg-[#284342]/5 rounded-md px-3 py-1.5 disabled:opacity-50">{t(needsCheck(p) ? 'stock.count' : 'stock.updateShort')}<ArrowRight size={14}/></button>}
                    {isAdmin && <button title={t('stock.editProduct')} aria-label={t('stock.editProduct')+' '+p.name} onClick={()=>{setError(null);setProductForm({id:p.id,name:p.name,category:p.category,usage_type:p.usage_type,unit:p.unit||'',low_stock_level:String(p.low_stock_level),active:p.active});}} className="p-2 rounded-md hover:bg-[#284342]/5 text-[#284342]"><Pencil size={15}/></button>}
                  </div></td>
                </tr>)
              ])}
            </tbody>
          </table>
        </div>
      </div>}

      {view === 'history' && <div className="space-y-3">
        <div className="p-3 bg-white rounded-xl border border-[#284342]/10 flex items-center gap-3 flex-wrap">
          <select aria-label={t('stock.col.product')} value={ledgerProduct} onChange={e=>{setLedgerProduct(e.target.value);setHistoryPage(0);}} className="px-3 py-2 border border-[#284342]/20 rounded-lg bg-white text-sm max-w-full">
            <option value="">{t('stock.allProducts')}</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}{usageAvailable ? ' · '+t('stock.usage.'+p.usage_type) : ''}</option>)}
          </select>
          {(['all','in','out'] as const).map(dir=><button key={dir} className={chip(historyDirection===dir)} onClick={()=>{setHistoryDirection(dir);setHistoryPage(0);}}>{dir==='all'?t('stock.category.all'):t('stock.'+dir)}</button>)}
          <span className="ml-auto text-sm text-[#6b6b6b]">{t('stock.historyCount',{count:historyCount})}</span>
        </div>
        {historyError && <p role="alert" className="p-3 bg-red-50 text-red-800 rounded-lg">{historyError}</p>}
        <div className="bg-white rounded-xl border border-[#284342]/10 overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead className="bg-[#f8f8f6] text-left text-sm text-[#284342]"><tr>
              <th className="px-4 py-3">{t('stock.col.date')}</th><th className="px-4 py-3">{t('stock.col.product')}</th>
              <th className="px-4 py-3">{t('stock.col.inOut')}</th><th className="px-4 py-3 text-right">{t('stock.col.qty')}</th>
              <th className="px-4 py-3">{t('stock.col.reference')}</th><th className="px-4 py-3">{t('stock.col.customer')}</th>{isAdmin&&<th className="px-4 py-3"/>}
            </tr></thead>
            <tbody className="divide-y divide-[#284342]/10">
              {historyLoading?<tr><td colSpan={isAdmin?7:6} className="p-8 text-center text-[#6b6b6b]">{t('stock.loading')}</td></tr>:ledger.length===0?<tr><td colSpan={isAdmin?7:6} className="p-8 text-center text-[#6b6b6b]">{t('stock.noLines')}</td></tr>:ledger.map(m=><tr key={m.id} className="text-sm hover:bg-[#f8f8f6]">
                <td className="px-4 py-3 text-[#6b6b6b] whitespace-nowrap">{m.moved_on}</td>
                <td className="px-4 py-3 text-[#284342]">{productName(m.product_id)}</td>
                <td className="px-4 py-3"><span className={'text-xs px-2 py-1 rounded-md '+(m.direction==='in'?'bg-green-50 text-green-700':'bg-amber-50 text-amber-800')}>{t('stock.'+m.direction)}</span></td>
                <td className="px-4 py-3 text-right font-medium text-[#284342]">{m.direction==='in'?'+':'−'}{m.quantity}</td>
                <td className="px-4 py-3 text-[#6b6b6b]">{m.reference||'-'}</td>
                <td className="px-4 py-3 text-[#6b6b6b]">{m.customer_name||'-'}{m.notes&&<div className="text-xs mt-1">{m.notes}</div>}</td>
                {isAdmin&&<td className="px-4 py-3 text-right"><button onClick={()=>deleteMove(m)} title={t('stock.deleteLine')} className="p-2 rounded-lg hover:bg-red-50 text-red-700"><Trash2 size={14}/></button></td>}
              </tr>)}
            </tbody>
          </table>
          <div className="flex items-center justify-end gap-2 border-t border-[#284342]/10 p-3 text-sm text-[#6b6b6b]">
            <span>{historyCount?historyPage*pageSize+1:0}–{Math.min((historyPage+1)*pageSize,historyCount)} / {historyCount}</span>
            <button aria-label={t('stock.previous')} disabled={historyLoading||historyPage===0} onClick={()=>setHistoryPage(p=>p-1)} className="p-2 border rounded-md disabled:opacity-30"><ChevronLeft size={16}/></button>
            <button aria-label={t('stock.next')} disabled={historyLoading||(historyPage+1)*pageSize>=historyCount} onClick={()=>setHistoryPage(p=>p+1)} className="p-2 border rounded-md disabled:opacity-30"><ChevronRight size={16}/></button>
          </div>
        </div>
      </div>}

      {moveForm && (
        <div className="fixed inset-0 bg-black/50 modal-overlay z-50 p-4" {...closeOnBackdrop(() => setMoveForm(null))}>
          <div className="bg-white rounded-xl max-w-lg w-full p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl text-[#284342]">{t('stock.update')}</h2>
              <button onClick={() => setMoveForm(null)}><X size={20} className="text-[#284342]" /></button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-[#284342] mb-2" htmlFor="stock-product">{t('stock.col.product')}</label>
                {selectedProduct ? <div className="flex items-center justify-between gap-2 bg-[#f8f8f6] px-4 py-3 rounded-lg"><span className="font-medium text-[#284342]">{selectedProduct.name}</span><button disabled={saving} className="text-sm underline text-[#284342]" onClick={()=>setMoveForm({...moveForm,product_id:'',quantity:''})}>{t('stock.changeProduct')}</button></div> : <select id="stock-product" className={input} value={moveForm.product_id} onChange={e=>{const p=products.find(x=>x.id===e.target.value);setMoveForm({...moveForm,product_id:e.target.value,quantity:'',direction:p&&needsCheck(p)?'count':moveForm.direction});}}>
                  <option value="">{t('stock.chooseProduct')}</option>
                  {products.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.name}{needsCheck(p)?' · '+t('stock.needsCheck'):''}</option>)}
                </select>}
              </div>
              {selectedProduct && hasImportedQuantity(selectedProduct) && <div className="bg-amber-50 rounded-lg px-3 py-2 text-sm text-amber-900">{t('stock.importedEntry',{value:selectedProduct.unit || ''})}. {t('stock.verifyPhysical')}</div>}
              <div className="grid grid-cols-3 gap-2" aria-label={t('stock.changeType')}>
                {(['in','out','count'] as const).map(mode=><button key={mode} disabled={saving} aria-pressed={moveForm.direction===mode} className={'rounded-lg border p-3 text-sm font-medium '+(moveForm.direction===mode?'bg-[#284342] text-[#e9da95] border-[#284342]':'border-[#284342]/20 text-[#284342]')} onClick={()=>{setError(null);setMoveForm({...moveForm,direction:mode,quantity:''});}}>{t(mode==='in'?'stock.received':mode==='out'?'stock.used':'stock.count')}</button>)}
              </div>
              <div>
                <label className="block text-sm font-medium text-[#284342] mb-2" htmlFor="stock-quantity">{t(moveForm.direction==='count'?'stock.physicalQuantity':moveForm.direction==='in'?'stock.receivedQuantity':'stock.usedQuantity')}</label>
                <input id="stock-quantity" type="number" inputMode="numeric" min={moveForm.direction==='count'?0:1} step="1" placeholder="0" className={input+' text-xl tabular-nums'} value={moveForm.quantity} onChange={e=>setMoveForm({...moveForm,quantity:e.target.value})}/>
                {moveForm.direction!=='count' && <div className="flex gap-2 mt-2">{[1,5,10].map(n=><button key={n} className={chip(moveForm.quantity===String(n))} onClick={()=>setMoveForm({...moveForm,quantity:String(n)})}>{n}</button>)}</div>}
              </div>
              <div className="flex items-center justify-between bg-[#f8f8f6] rounded-xl p-4 gap-3">
                <div><div className="text-xs text-[#6b6b6b]">{t('stock.recordedBefore')}</div><div className="text-xl font-semibold tabular-nums text-[#284342]">{currentBalance ?? '—'}</div></div>
                <ArrowRight size={20} className="text-[#6b6b6b]"/>
                <div className="text-right"><div className="text-xs text-[#6b6b6b]">{t('stock.recordedAfter')}</div><div className={'text-xl font-semibold tabular-nums '+(nextBalance!==null&&nextBalance<0?'text-red-700':'text-[#284342]')}>{nextBalance ?? '—'}</div></div>
              </div>
              <details className="border-t border-[#284342]/10 pt-3">
                <summary className="cursor-pointer text-sm text-[#284342] font-medium">{t('stock.moreDetails')} · {moveForm.direction==='count'?localDate():moveForm.moved_on}</summary>
                <div className="space-y-3 pt-3">
                  {moveForm.direction!=='count' && <div>
                    <label className="block text-sm text-[#284342] mb-2">{t('stock.col.date')}</label>
                    <input type="date" className={input} value={moveForm.moved_on} onChange={e=>setMoveForm({...moveForm,moved_on:e.target.value})}/>
                  </div>}
                  {moveForm.direction!=='count' && <div><label className="block text-sm text-[#284342] mb-2">{t('stock.field.reference')}</label><input className={input} value={moveForm.reference} onChange={e=>setMoveForm({...moveForm,reference:e.target.value})}/></div>}
                  {moveForm.direction==='out' && <div><label className="block text-sm text-[#284342] mb-2">{t('stock.field.customer')}</label><input className={input} value={moveForm.customer_name} onChange={e=>setMoveForm({...moveForm,customer_name:e.target.value})}/></div>}
                  <div><label className="block text-sm text-[#284342] mb-2">{t('stock.field.notes')}</label><input className={input} value={moveForm.notes} onChange={e=>setMoveForm({...moveForm,notes:e.target.value})}/></div>
                </div>
              </details>
            </div>
            {error && (
              <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                <AlertTriangle size={16} className="text-red-700 mt-0.5 shrink-0" />
                <p className="text-sm text-red-800">{error}</p>
              </div>
            )}
            <div className="flex gap-3 mt-6">
              <button onClick={() => setMoveForm(null)} className="px-6 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6]">{t('classroomAllocation.cancel')}</button>
              <button onClick={saveMove} disabled={saving || !selectedProduct || !validQty || !balanceAvailable} className="px-6 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] disabled:opacity-50">{t('stock.save')}</button>
            </div>
          </div>
        </div>
      )}

      {productForm && (
        <div className="fixed inset-0 bg-black/50 modal-overlay z-50 p-4" {...closeOnBackdrop(() => setProductForm(null))}>
          <div className="bg-white rounded-xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl text-[#284342]">{productForm.id ? t('stock.editProduct') : t('stock.addProduct')}</h2>
              <button onClick={() => setProductForm(null)}><X size={20} className="text-[#284342]" /></button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('stock.field.name')}</label>
                <input className={input} value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('stock.col.category')}</label>
                  <select className={input} value={productForm.category} onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('stock.field.unit')}</label>
                  <input className={input} value={productForm.unit} onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })} placeholder={t('stock.field.unitPlaceholder')} />
                  <p className="text-xs text-[#6b6b6b] mt-1">{t('stock.unitHint')}</p>
                </div>
              </div>
              {usageAvailable && <div>
                <label className="block text-sm text-[#284342] mb-2">{t('stock.usage')}</label>
                <select className={input} value={productForm.usage_type} onChange={e => setProductForm({...productForm, usage_type: e.target.value})}>
                  {USE_TYPES.map(u => <option key={u} value={u}>{t(`stock.usage.${u}`)}</option>)}
                </select>
              </div>}
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('stock.field.lowLevel')}</label>
                <input type="number" min="0" className={input} value={productForm.low_stock_level} onChange={(e) => setProductForm({ ...productForm, low_stock_level: e.target.value })} />
              </div>
              {productForm.id && (
                <label className="flex items-center gap-2 text-sm text-[#284342]">
                  <input type="checkbox" checked={productForm.active} onChange={(e) => setProductForm({ ...productForm, active: e.target.checked })} />
                  {t('stock.field.active')}
                </label>
              )}
            </div>
            {error && (
              <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                <AlertTriangle size={16} className="text-red-700 mt-0.5 shrink-0" />
                <p className="text-sm text-red-800">{error}</p>
              </div>
            )}
            <div className="flex gap-3 mt-6">
              <button onClick={() => setProductForm(null)} className="px-6 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6]">{t('classroomAllocation.cancel')}</button>
              <button onClick={saveProduct} disabled={saving} className="px-6 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] disabled:opacity-50">{t('stock.save')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
