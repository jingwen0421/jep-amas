import { useEffect, useState } from 'react';
import {
  Plus,
  X,
  Search,
  Pencil,
  ArrowDownToLine,
  ArrowUpFromLine,
  AlertTriangle,
  Package,
  Trash2,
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
const emptyMove = {
  product_id: '',
  direction: 'out' as 'in' | 'out',
  quantity: '1',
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
  const [monthOut, setMonthOut] = useState(0);
  const [usage, setUsage] = useState('all');
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<string>('all');
  const [lowOnly, setLowOnly] = useState(false);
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
    const [p, m, b, monthly] = await Promise.all([
      supabase.from('stock_products').select('id, name, category, usage_type, unit, low_stock_level, active').order('name'),
      supabase
        .from('stock_movements')
        .select('id, product_id, direction, quantity, moved_on, reference, customer_name, notes, created_at')
        .order('moved_on', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase.from('stock_balances').select('product_id, balance'),
      supabase.from('stock_monthly_out').select('total').eq('month', localDate().slice(0,7)+'-01'),
    ]);
    setLoading(false);
    const failure = p.error || m.error || b.error || monthly.error;
    setMonthOut((monthly.data || []).reduce((sum,row)=>sum+Number(row.total),0));
    setLoadError(failure?.message || '');
    setProducts((p.data || []) as Product[]);
    setMovements((m.data || []) as Movement[]);
    setBalances(Object.fromEntries((b.data || []).map(row => [row.product_id, Number(row.balance)])));
  }

  const isLow = (p: Product) => (balances[p.id] || 0) <= p.low_stock_level;
  const productName = (id: string) => products.find((p) => p.id === id)?.name || '-';

  const visibleProducts = products.filter((p) => {
    const q = search.trim().toLowerCase();
    return (
      (showInactive || p.active) &&
      (category === 'all' || p.category === category) &&
      (usage === 'all' || p.usage_type === usage) &&
      (!lowOnly || isLow(p)) &&
      (!q || p.name.toLowerCase().includes(q))
    );
  });

  const lowCount = products.filter((p) => p.active && isLow(p)).length;
  const ledger = movements.filter((m) => !ledgerProduct || m.product_id === ledgerProduct).slice(0, 100);

  function categoryLabel(c: string) {
    return t(`stock.category.${c}`);
  }

  async function saveProduct() {
    if (!productForm) return;
    setError(null);
    if (!productForm.name.trim()) return setError(t('stock.error.name'));
    const payload = {
      name: productForm.name.trim(),
      category: productForm.category,
      usage_type: productForm.usage_type,
      unit: productForm.unit.trim() || null,
      low_stock_level: Number(productForm.low_stock_level) || 0,
      active: productForm.active,
    };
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
    if (loadError) return setError(loadError);
    setError(null);
    const qty = Number(moveForm.quantity);
    if (!moveForm.product_id) return setError(t('stock.error.product'));
    if (!qty || qty <= 0 || !Number.isInteger(qty)) return setError(t('stock.error.quantity'));
    const balance = balances[moveForm.product_id] || 0;
    if (moveForm.direction === 'out' && qty > balance) {
      const ok = await confirmDialog(t('stock.confirmNegative', { balance, qty }));
      if (!ok) return;
    }
    setSaving(true);
    const { error } = await supabase.from('stock_movements').insert({
      product_id: moveForm.product_id,
      direction: moveForm.direction,
      quantity: qty,
      moved_on: moveForm.moved_on || localDate(),
      reference: moveForm.reference.trim() || null,
      customer_name: moveForm.direction === 'out' ? moveForm.customer_name.trim() || null : null,
      notes: moveForm.notes.trim() || null,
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
            onClick={() => {
              setError(null);
              setMoveForm({ ...emptyMove, direction: 'in' });
            }}
            className="px-5 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6] flex items-center gap-2"
          >
            <ArrowDownToLine size={18} /> {t('stock.stockIn')}
          </button>
          <button
            onClick={() => {
              setError(null);
              setMoveForm({ ...emptyMove, direction: 'out' });
            }}
            className="px-5 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] flex items-center gap-2"
          >
            <ArrowUpFromLine size={18} /> {t('stock.stockOut')}
          </button>
          {isAdmin && (
            <button
              onClick={() => {
                setError(null);
                setProductForm({ ...emptyProduct });
              }}
              className="px-5 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6] flex items-center gap-2"
            >
              <Plus size={18} /> {t('stock.addProduct')}
            </button>
          )}
        </div>
      </div>

      {loadError && <p role="alert" className="p-3 bg-red-50 text-red-800 rounded-lg">{loadError}</p>}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)]">
          <p className="text-3xl text-[#284342]">{products.filter((p) => p.active).length}</p>
          <p className="text-sm text-[#6b6b6b]">{t('stock.products')}</p>
        </div>
        <button onClick={() => setLowOnly(!lowOnly)} className="text-left bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)] hover:bg-[#f8f8f6]">
          <p className={`text-3xl ${lowCount ? 'text-red-700' : 'text-green-700'}`}>{lowCount}</p>
          <p className="text-sm text-[#6b6b6b]">{t('stock.lowStock')}</p>
        </button>
        <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)]">
          <p className="text-3xl text-[#284342]">
            {monthOut}
          </p>
          <p className="text-sm text-[#6b6b6b]">{t('stock.outThisMonth')}</p>
        </div>
      </div>

      <div className="bg-white rounded-xl p-4 border border-[rgba(40,67,66,0.1)] flex flex-wrap gap-3 items-center">
        <button className={chip(category === 'all')} onClick={() => setCategory('all')}>{t('stock.category.all')}</button>
        <select aria-label={t('stock.usage')} value={usage} onChange={e => setUsage(e.target.value)} className="px-3 py-2 border rounded-lg bg-white text-sm">
          <option value="all">{t('stock.usage.all')}</option>
          {USE_TYPES.map(u => <option key={u} value={u}>{t(`stock.usage.${u}`)}</option>)}
        </select>
        {CATEGORIES.map((c) => (
          <button key={c} className={chip(category === c)} onClick={() => setCategory(c)}>{categoryLabel(c)}</button>
        ))}
        <button className={chip(lowOnly)} onClick={() => setLowOnly(!lowOnly)}>{t('stock.lowOnly')}</button>
        {isAdmin && (
          <label className="flex items-center gap-2 text-sm text-[#6b6b6b]">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            {t('stock.showInactive')}
          </label>
        )}
        <div className="flex-1 min-w-[200px] relative">
          <Search size={16} className="absolute left-3 top-3 text-[#6b6b6b]" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('stock.search')} className="w-full pl-9 pr-3 py-2 rounded-lg border border-[rgba(40,67,66,0.2)]" />
        </div>
      </div>

      <div className="bg-white rounded-xl border border-[rgba(40,67,66,0.1)] overflow-x-auto">
        <table className="w-full min-w-[720px]">
          <thead className="bg-[#f8f8f6] border-b border-[rgba(40,67,66,0.1)]">
            <tr className="text-left text-sm text-[#284342]">
              <th className="px-4 py-3">{t('stock.col.product')}</th>
              <th className="px-4 py-3">{t('stock.col.category')}</th>
              <th className="px-4 py-3 text-right">{t('stock.col.balance')}</th>
              <th className="px-4 py-3">{t('stock.col.status')}</th>
              <th className="px-4 py-3 text-right">{t('stock.col.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(40,67,66,0.1)]">
            {loading && (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-[#6b6b6b]">{t('stock.loading')}</td></tr>
            )}
            {!loading && visibleProducts.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-[#6b6b6b]">{t('stock.none')}</td></tr>
            )}
            {!loading &&
              visibleProducts.map((p) => {
                const bal = balances[p.id] || 0;
                return (
                  <tr key={p.id} className={`text-sm hover:bg-[#f8f8f6] ${p.active ? '' : 'opacity-60'}`}>
                    <td className="px-4 py-3 text-[#284342]">
                      <button className="flex items-center gap-2 hover:underline" onClick={() => setLedgerProduct(p.id)}>
                        <Package size={16} /> {p.name}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-[#6b6b6b]">{categoryLabel(p.category)}<div className="text-xs">{t(`stock.usage.${p.usage_type}`)}</div></td>
                    <td className="px-4 py-3 text-right text-[#284342]">
                      {bal} {p.unit || ''}
                    </td>
                    <td className="px-4 py-3">
                      {isLow(p) ? (
                        <span className="text-xs px-2 py-1 rounded-full bg-red-50 text-red-700 border border-red-200">
                          {t('stock.status.low', { level: p.low_stock_level })}
                        </span>
                      ) : (
                        <span className="text-xs px-2 py-1 rounded-full bg-green-50 text-green-700">{t('stock.status.ok')}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button title={t('stock.stockIn')} onClick={() => setMoveForm({ ...emptyMove, product_id: p.id, direction: 'in' })} className="p-2 rounded-lg hover:bg-[#f8f8f6] text-[#284342]">
                          <ArrowDownToLine size={16} />
                        </button>
                        <button title={t('stock.stockOut')} onClick={() => setMoveForm({ ...emptyMove, product_id: p.id, direction: 'out' })} className="p-2 rounded-lg hover:bg-[#f8f8f6] text-[#284342]">
                          <ArrowUpFromLine size={16} />
                        </button>
                        {isAdmin && (
                          <button
                            title={t('stock.editProduct')}
                            onClick={() =>
                              setProductForm({
                                id: p.id,
                                name: p.name,
                                category: p.category,
                                usage_type: p.usage_type,
                                unit: p.unit || '',
                                low_stock_level: String(p.low_stock_level),
                                active: p.active,
                              })
                            }
                            className="p-2 rounded-lg hover:bg-[#f8f8f6] text-[#284342]"
                          >
                            <Pencil size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      <div className="bg-white rounded-xl border border-[rgba(40,67,66,0.1)] overflow-x-auto">
        <div className="p-4 bg-[#f8f8f6] border-b border-[rgba(40,67,66,0.1)] flex flex-wrap items-center gap-3 justify-between">
          <h2 className="text-lg text-[#284342]">{t('stock.ledger')}</h2>
          <select value={ledgerProduct} onChange={(e) => setLedgerProduct(e.target.value)} className="px-3 py-2 rounded-lg border border-[rgba(40,67,66,0.2)] bg-white text-sm">
            <option value="">{t('stock.allProducts')}</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <table className="w-full min-w-[720px]">
          <thead className="border-b border-[rgba(40,67,66,0.1)]">
            <tr className="text-left text-sm text-[#284342]">
              <th className="px-4 py-3">{t('stock.col.date')}</th>
              <th className="px-4 py-3">{t('stock.col.product')}</th>
              <th className="px-4 py-3">{t('stock.col.inOut')}</th>
              <th className="px-4 py-3 text-right">{t('stock.col.qty')}</th>
              <th className="px-4 py-3">{t('stock.col.reference')}</th>
              <th className="px-4 py-3">{t('stock.col.customer')}</th>
              {isAdmin && <th className="px-4 py-3" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(40,67,66,0.1)]">
            {ledger.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-[#6b6b6b]">{t('stock.noLines')}</td></tr>
            )}
            {ledger.map((m) => (
              <tr key={m.id} className="text-sm">
                <td className="px-4 py-3 text-[#6b6b6b] whitespace-nowrap">{m.moved_on}</td>
                <td className="px-4 py-3 text-[#284342]">{productName(m.product_id)}</td>
                <td className="px-4 py-3">
                  <span className={`text-xs px-2 py-1 rounded-full ${m.direction === 'in' ? 'bg-green-50 text-green-700' : 'bg-yellow-50 text-yellow-700'}`}>
                    {m.direction === 'in' ? t('stock.in') : t('stock.out')}
                  </span>
                </td>
                <td className="px-4 py-3 text-right text-[#284342]">{m.direction === 'in' ? '+' : '−'}{m.quantity}</td>
                <td className="px-4 py-3 text-[#6b6b6b]">{m.reference || '-'}</td>
                <td className="px-4 py-3 text-[#6b6b6b]">{m.customer_name || m.notes || '-'}</td>
                {isAdmin && (
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => deleteMove(m)} title={t('stock.deleteLine')} className="p-2 rounded-lg hover:bg-red-50 text-red-700">
                      <Trash2 size={14} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {moveForm && (
        <div className="fixed inset-0 bg-black/50 modal-overlay z-50 p-4" {...closeOnBackdrop(() => setMoveForm(null))}>
          <div className="bg-white rounded-xl max-w-lg w-full p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl text-[#284342]">{moveForm.direction === 'in' ? t('stock.stockIn') : t('stock.stockOut')}</h2>
              <button onClick={() => setMoveForm(null)}><X size={20} className="text-[#284342]" /></button>
            </div>
            <div className="space-y-4">
              <div className="flex gap-2">
                <button className={chip(moveForm.direction === 'in')} onClick={() => setMoveForm({ ...moveForm, direction: 'in' })}>{t('stock.in')}</button>
                <button className={chip(moveForm.direction === 'out')} onClick={() => setMoveForm({ ...moveForm, direction: 'out' })}>{t('stock.out')}</button>
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('stock.col.product')}</label>
                <select className={input} value={moveForm.product_id} onChange={(e) => setMoveForm({ ...moveForm, product_id: e.target.value })}>
                  <option value="">{t('stock.chooseProduct')}</option>
                  {products.filter((p) => p.active).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({t('stock.balanceShort', { count: balances[p.id] || 0 })})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('stock.col.qty')}</label>
                  <input type="number" min="1" step="1" className={input} value={moveForm.quantity} onChange={(e) => setMoveForm({ ...moveForm, quantity: e.target.value })} />
                </div>
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('stock.col.date')}</label>
                  <input type="date" className={input} value={moveForm.moved_on} onChange={(e) => setMoveForm({ ...moveForm, moved_on: e.target.value })} />
                </div>
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('stock.field.reference')}</label>
                <input className={input} value={moveForm.reference} onChange={(e) => setMoveForm({ ...moveForm, reference: e.target.value })} placeholder={t('stock.field.referencePlaceholder')} />
              </div>
              {moveForm.direction === 'out' && (
                <div>
                  <label className="block text-sm text-[#284342] mb-2">{t('stock.field.customer')}</label>
                  <input className={input} value={moveForm.customer_name} onChange={(e) => setMoveForm({ ...moveForm, customer_name: e.target.value })} />
                </div>
              )}
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('stock.field.notes')}</label>
                <input className={input} value={moveForm.notes} onChange={(e) => setMoveForm({ ...moveForm, notes: e.target.value })} />
              </div>
            </div>
            {error && (
              <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
                <AlertTriangle size={16} className="text-red-700 mt-0.5 shrink-0" />
                <p className="text-sm text-red-800">{error}</p>
              </div>
            )}
            <div className="flex gap-3 mt-6">
              <button onClick={() => setMoveForm(null)} className="px-6 py-3 rounded-lg border border-[rgba(40,67,66,0.2)] text-[#284342] hover:bg-[#f8f8f6]">{t('classroomAllocation.cancel')}</button>
              <button onClick={saveMove} disabled={saving} className="px-6 py-3 bg-[#284342] text-[#e9da95] rounded-lg hover:bg-[#1a2f2e] disabled:opacity-50">{t('stock.save')}</button>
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
                </div>
              </div>
              <div>
                <label className="block text-sm text-[#284342] mb-2">{t('stock.usage')}</label>
                <select className={input} value={productForm.usage_type} onChange={e => setProductForm({...productForm, usage_type: e.target.value})}>
                  {USE_TYPES.map(u => <option key={u} value={u}>{t(`stock.usage.${u}`)}</option>)}
                </select>
              </div>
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
