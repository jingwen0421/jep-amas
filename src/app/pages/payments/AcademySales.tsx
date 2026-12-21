import { useEffect, useState } from 'react';
import { RefreshCw, ExternalLink, Search } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLanguage } from '../../context/LanguageContext';

type Sales = {title:string; tabs:string[]; tab:string; values:string[][]; limited:boolean; syncedAt:string};
export default function AcademySales() {
  const {t} = useLanguage();
  const [data,setData] = useState<Sales|null>(null);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState('');
  const [search,setSearch] = useState('');
  const [link,setLink] = useState('');
  const [ready,setReady] = useState(false);
  async function refresh(tab?:string) {
    setLoading(true); setError(''); setData(null);
    try {
      const {data:result,error:err} = await supabase.functions.invoke('drive-sync',{body:{action:'sales',tab}});
      if (err) {
        let message = err.message;
        try { message = (await (err as any).context?.json())?.error || message; } catch {}
        throw new Error(message);
      }
      if (result?.error || !Array.isArray(result?.values)) throw new Error(result?.error || t('sales.failed'));
      setData(result as Sales); setReady(true);
    } catch (e) { setError(e instanceof Error ? e.message : t('sales.failed')); }
    finally { setLoading(false); }
  }
  useEffect(()=>{
    supabase.from('integration_settings').select('folder_url').eq('provider','google_drive').eq('area','academy_sales').maybeSingle()
      .then(({data:r,error:err})=>{ const url=r?.folder_url || ''; if(/^https:\/\/docs\.google\.com\/spreadsheets\/d\//.test(url)){setLink(url);refresh();}else setError(err ? t('sales.failed') : t('sales.setup')); });
  },[]);
  const rows=data?.values || [];
  const width=rows.reduce((max,row)=>Math.max(max,row.length),0);
  // The academy's workbook uses a grouped payment heading above a bilingual
  // date/name header. If a different layout is encountered, retain all rows.
  const headerIndex=rows.slice(0,8).findIndex(row=>row.some(cell=>/日期|\bdate\b/i.test(String(cell))) && row.some(cell=>/姓名|\bname\b/i.test(String(cell))));
  const visible=rows.map((row,index)=>({row,index})).filter(({row,index})=>index>headerIndex && row.some(cell=>String(cell??'').trim()) && (!search.trim() || row.some(cell=>String(cell).toLowerCase().includes(search.trim().toLowerCase()))));
  function colLabel(n:number) { let label=''; for(let x=n+1;x>0;x=Math.floor((x-1)/26))label=String.fromCharCode(65+(x-1)%26)+label;return label; }
  const headers=Array.from({length:width},(_,i)=>String((headerIndex>=0?rows[headerIndex]?.[i]:null)|| (headerIndex>0?rows[headerIndex-1]?.[i]:null)||colLabel(i)).trim()||colLabel(i));
  return <div className="space-y-5">
    <div className="flex justify-between items-start flex-wrap gap-3">
      <div><h1 className="text-3xl text-[#284342]">{t('nav.academySales')}</h1><p className="text-[#6b6b6b] mt-1">{t('sales.readOnly')}</p></div>
      <div className="flex gap-2">
        {link && <a href={link} target="_blank" rel="noreferrer" className="px-4 py-2 flex items-center gap-2 border rounded-lg text-[#284342]"><ExternalLink size={16}/>{t('sales.open')}</a>}
        <button onClick={()=>refresh(data?.tab)} disabled={loading || !link} className="px-4 py-2 bg-[#284342] text-[#e9da95] rounded-lg flex items-center gap-2 disabled:opacity-50"><RefreshCw size={16} className={loading?'animate-spin':''}/>{t('sales.sync')}</button>
      </div>
    </div>
    {loading && <p role="status" className="p-5 text-[#6b6b6b]">{t('sales.loading')}</p>}
    {error && <div role="alert" className="p-4 bg-amber-50 text-amber-900 rounded-lg"><p>{error}</p>{link && !ready && <p className="text-sm mt-1">{t('sales.setupSync')}</p>}</div>}
    {data && <>
      <div className="p-4 bg-white rounded-xl border border-[#284342]/10 flex items-center gap-3 flex-wrap">
        <select aria-label={t('sales.tab')} className="p-2 border rounded-lg" disabled={loading} value={data.tab} onChange={e=>refresh(e.target.value)}>
          {data.tabs.map(tab=><option key={tab}>{tab}</option>)}
        </select>
        <div className="relative flex-1 min-w-[180px]"><Search size={16} className="absolute left-3 top-3 text-gray-500"/><input className="w-full border rounded-lg py-2 px-9" value={search} onChange={e=>setSearch(e.target.value)} placeholder={t('sales.search')}/></div>
        <p className="text-xs text-[#6b6b6b]">{t('sales.lastSync')} {new Date(data.syncedAt).toLocaleString()}</p>
      </div>
      {data.limited && <p className="text-amber-800 bg-amber-50 p-3 rounded-lg">{t('sales.limit')}</p>}
      <div className="overflow-auto max-h-[65vh] bg-white rounded-xl border border-[#284342]/10">
      {width ? <table className="min-w-full text-sm text-left"><thead className="sticky top-0 bg-[#f8f8f6] text-[#284342]"><tr><th className="p-3">#</th>{headers.map((label,i)=><th key={i} className="p-3 min-w-[120px]">{label}</th>)}</tr></thead>
        <tbody className="divide-y">{visible.map(({row,index})=><tr key={index}><td className="p-3 text-gray-500">{index+1}</td>{Array.from({length:width},(_,i)=><td key={i} className="p-3 whitespace-pre-wrap border-l border-gray-100">{row[i] || ''}</td>)}</tr>)}</tbody></table> : <p className="p-8">{t('sales.empty')}</p>}
      </div>
    </>}
  </div>;
}
