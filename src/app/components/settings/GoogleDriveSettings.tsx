import { useEffect, useState } from 'react';
import { HardDrive, ExternalLink, CheckCircle2, AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useLanguage } from '../../context/LanguageContext';
import { checkDriveStatus, DriveStatus, driveFolderId } from '../../services/driveSyncService';

// Settings -> Google Drive. One Drive folder per area of the app. Today
// only "Students' work" is copied automatically (drive-sync); the other
// folders are saved now so staff have one place to open them, and so a
// later Drive feature knows where each kind of file belongs.

export const DRIVE_AREAS = ['student_work', 'customers', 'makeup_jobs', 'stock', 'documents', 'academy_sales'] as const;

function sourceId(area: string, link: string) {
  if (area !== 'academy_sales') return driveFolderId(link);
  return link.trim().match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)(?:\/|$)/)?.[1] || null;
}

export default function GoogleDriveSettings() {
  const { t } = useLanguage();
  const [links, setLinks] = useState<Record<string, string>>({});
  const [tableReady, setTableReady] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [status, setStatus] = useState<DriveStatus | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    supabase
      .from('integration_settings')
      .select('area, folder_url')
      .eq('provider', 'google_drive')
      .then(({ data, error }) => {
        if (error) {
          setTableReady(false);
          return;
        }
        const m: Record<string, string> = {};
        (data || []).forEach((r: any) => (m[r.area] = r.folder_url || ''));
        setLinks(m);
      });
  }, []);

  async function save() {
    setMessage(null);
    const bad = DRIVE_AREAS.find((a) => links[a]?.trim() && !sourceId(a, links[a]));
    if (bad) return setMessage({ ok: false, text: t('drive.badLink', { area: t(`drive.area.${bad}`) }) });
    setSaving(true);
    const rows = DRIVE_AREAS.filter(area => area !== 'academy_sales' || links[area] !== undefined).map((area) => ({
      provider: 'google_drive',
      area,
      folder_url: links[area]?.trim() || null,
      folder_id: links[area]?.trim() ? sourceId(area, links[area]) : null,
    }));
    const { error } = await supabase.from('integration_settings').upsert(rows, { onConflict: 'academy_id,provider,area' });
    setSaving(false);
    setMessage(error ? { ok: false, text: error.message } : { ok: true, text: t('drive.saved') });
  }

  async function test() {
    setChecking(true);
    setStatus(await checkDriveStatus());
    setChecking(false);
  }

  const input =
    'w-full px-3 py-2 rounded-lg border border-[rgba(40,67,66,0.2)] text-sm focus:outline-none focus:border-[#284342]';

  return (
    <div className="bg-white rounded-xl p-6 border border-[rgba(40,67,66,0.1)]">
      <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-lg bg-[#e9da95]/20 text-[#284342]">
            <HardDrive size={22} />
          </div>
          <h2 className="text-xl text-[#284342]">{t('drive.title')}</h2>
        </div>
        <button
          onClick={test}
          disabled={checking}
          className="text-sm px-4 py-2 rounded-lg border border-[rgba(40,67,66,0.25)] text-[#284342] hover:bg-[#f8f8f6] disabled:opacity-50"
        >
          {checking ? t('drive.checking') : t('drive.test')}
        </button>
      </div>
      <p className="text-sm text-[#6b6b6b] mb-5">{t('drive.intro')}</p>

      {status && (
        <div
          className={`mb-5 p-4 rounded-lg text-sm ${
            status.state === 'ready' ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-800'
          }`}
        >
          <p className="flex items-center gap-2">
            {status.state === 'ready' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            {t(`drive.status.${status.state}`)}
          </p>
          {status.serviceAccount && (
            <p className="mt-1">{t('drive.shareWith', { email: status.serviceAccount })}</p>
          )}
          {status.folders.map((f) => (
            <p key={f.area} className="mt-1">
              {t(`drive.area.${f.area}`)}: {f.ok ? `✓ ${f.name || ''}` : `✗ ${f.error || ''}`}
            </p>
          ))}
          {status.error && <p className="mt-1">{status.error}</p>}
        </div>
      )}

      {!tableReady && <p className="mb-4 text-sm text-amber-700">{t('drive.needsMigration')}</p>}

      <div className="space-y-3">
        {DRIVE_AREAS.map((area) => (
          <div key={area} className="grid grid-cols-1 md:grid-cols-[180px_1fr_auto] gap-2 items-center">
            <div>
              <p className="text-sm text-[#284342]">{t(`drive.area.${area}`)}</p>
              <p className="text-xs text-[#6b6b6b]">
                {area === 'student_work' ? t('drive.autoCopy') : area === 'academy_sales' ? t('sales.readOnly') : t('drive.linkOnly')}
              </p>
            </div>
            <input
              className={input}
              placeholder={area === 'academy_sales' ? 'https://docs.google.com/spreadsheets/d/...' : 'https://drive.google.com/drive/folders/...'}
              value={links[area] || ''}
              disabled={!tableReady}
              onChange={(e) => setLinks({ ...links, [area]: e.target.value })}
            />
            {links[area] && sourceId(area, links[area]) ? (
              <a
                href={links[area]}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-[#284342] hover:underline flex items-center gap-1"
              >
                {t('drive.open')} <ExternalLink size={12} />
              </a>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-3 mt-5">
        <button
          onClick={save}
          disabled={saving || !tableReady}
          className="text-sm px-4 py-2 rounded-lg bg-[#284342] text-[#e9da95] hover:bg-[#1a2f2e] disabled:opacity-50"
        >
          {saving ? t('drive.saving') : t('drive.save')}
        </button>
        {message && <p className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-700'}`}>{message.text}</p>}
      </div>
    </div>
  );
}
