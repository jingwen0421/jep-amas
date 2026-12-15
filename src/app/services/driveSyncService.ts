import { supabase } from '../lib/supabase';

// Mirrors a student's portfolio upload into Google Drive via the
// `drive-sync` Edge Function. Fire-and-forget from the caller's
// perspective — a Drive failure should never block or roll back the
// student's portfolio submission, which has already succeeded by the
// time this runs.
export async function syncPortfolioItem(portfolioItemId: string) {
  const { data, error } = await supabase.functions.invoke('drive-sync', {
    body: { portfolioItemId },
  });

  if (error) {
    return { success: false, error: error.message || 'Failed to reach the Drive sync service.' };
  }

  if (data?.error) {
    return { success: false, error: data.error as string };
  }

  return { success: true, driveFileId: data?.driveFileId as string | undefined };
}

/** Folder id from a Drive folder link (or a bare id). */
export function driveFolderId(link: string): string | null {
  const s = link.trim();
  const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) || s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{10,}$/.test(s) ? s : null;
}

export interface DriveStatus {
  // ready: key set and every saved folder reachable; notConfigured: no
  // Google key on the server yet; folderProblem: a folder can't be opened
  // by the service account; oldFunction: drive-sync needs redeploying
  // to answer status checks; unreachable: the function didn't answer.
  state: 'ready' | 'notConfigured' | 'folderProblem' | 'oldFunction' | 'unreachable';
  serviceAccount?: string | null;
  folders: { area: string; ok: boolean; name?: string; error?: string }[];
  error?: string;
}

/** Ask drive-sync whether Google Drive is set up. Changes nothing. */
export async function checkDriveStatus(): Promise<DriveStatus> {
  const { data, error } = await supabase.functions.invoke('drive-sync', { body: { action: 'status' } });
  if (error) {
    // The deployed version before the status action answers 400
    // "portfolioItemId is required".
    let body: any = null;
    try {
      body = await (error as any).context?.json?.();
    } catch {
      body = null;
    }
    if (body?.error && String(body.error).includes('portfolioItemId')) return { state: 'oldFunction', folders: [] };
    return { state: 'unreachable', folders: [], error: error.message };
  }
  const folders = (data?.folders || []) as DriveStatus['folders'];
  const state = !data?.configured
    ? 'notConfigured'
    : data.error || folders.some((f) => !f.ok)
    ? 'folderProblem'
    : 'ready';
  return { state, serviceAccount: data?.serviceAccount, folders, error: data?.error };
}
