import { createClient } from 'npm:@supabase/supabase-js@2';
import { SignJWT, importPKCS8 } from 'npm:jose@5';

// Mirrors a student's portfolio upload (already in Supabase Storage) into
// Google Drive, under:
//   <root folder>/<course_name>/<batch_name>/<student_name>/<file>
//
// Auth model: a single Google Cloud service account, no per-user OAuth.
// Required secrets (Supabase Dashboard -> Edge Functions -> drive-sync ->
// Secrets):
//   GOOGLE_SERVICE_ACCOUNT_KEY  the full JSON key for the service account
//                               (Drive API must be enabled on its project)
//   DRIVE_ROOT_FOLDER_ID        the Drive folder ID of the students' work
//                               folder, shared with the service account's
//                               client_email (Editor), ideally in a Shared
//                               Drive -- plain personal-Drive folders shared
//                               with a service account can 403 on write.
//
// The root folder can also be set per academy in Settings -> Google Drive
// (integration_settings, area 'student_work'); that wins over the secret.
//
// Folder ids are cached on class_batches.drive_folder_id (course+batch
// level) and enrollments.drive_folder_id (student-within-batch level), so
// repeat uploads for the same student/batch skip the folder lookups.
//
// Body:
//   { portfolioItemId }   copy that portfolio item into Drive
//   { action: 'status' }  report whether Drive is set up, and, if it is,
//                         whether the service account can see each folder
//                         saved in Settings. Changes nothing.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
}

const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

async function getGoogleAccessToken(serviceAccountKeyJson: string): Promise<string> {
  const key = JSON.parse(serviceAccountKeyJson);
  const privateKey = await importPKCS8(key.private_key, 'RS256');

  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/drive',
  })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(key.client_email)
    .setSubject(key.client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(privateKey);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(`Google token exchange failed: ${data.error_description || data.error || res.status}`);
  }

  return data.access_token as string;
}

async function findOrCreateFolder(
  accessToken: string,
  name: string,
  parentId: string
): Promise<string> {
  const escapedName = name.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name = '${escapedName}' and '${parentId}' in parents and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`
  );

  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const listData = await listRes.json();

  if (!listRes.ok) {
    throw new Error(`Drive folder lookup failed: ${listData.error?.message || listRes.status}`);
  }

  if (listData.files && listData.files.length > 0) {
    return listData.files[0].id as string;
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        mimeType: DRIVE_FOLDER_MIME,
        parents: [parentId],
      }),
    }
  );
  const createData = await createRes.json();

  if (!createRes.ok) {
    throw new Error(`Drive folder creation failed: ${createData.error?.message || createRes.status}`);
  }

  return createData.id as string;
}

async function uploadFileToDrive(
  accessToken: string,
  parentId: string,
  fileName: string,
  fileBlob: Blob
): Promise<string> {
  const metadata = { name: fileName, parents: [parentId] };
  const boundary = 'drive_sync_boundary_' + crypto.randomUUID();

  const fileBytes = new Uint8Array(await fileBlob.arrayBuffer());

  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${fileBlob.type || 'application/octet-stream'}\r\n\r\n`
  );
  const epilogue = encoder.encode(`\r\n--${boundary}--`);

  const body = new Uint8Array(preamble.length + fileBytes.length + epilogue.length);
  body.set(preamble, 0);
  body.set(fileBytes, preamble.length);
  body.set(epilogue, preamble.length + fileBytes.length);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  const uploadData = await uploadRes.json();

  if (!uploadRes.ok) {
    throw new Error(`Drive file upload failed: ${uploadData.error?.message || uploadRes.status}`);
  }

  return uploadData.id as string;
}

// Folder saved in Settings -> Google Drive for an area, if any.
async function settingsFolderId(serviceClient: any, academyId: string | null, area: string) {
  if (!academyId) return null;
  const { data, error } = await serviceClient
    .from('integration_settings')
    .select('folder_id, enabled')
    .eq('academy_id', academyId)
    .eq('provider', 'google_drive')
    .eq('area', area)
    .maybeSingle();
  if (error || !data || !data.enabled) return null; // table may not exist yet
  return (data.folder_id as string) || null;
}

async function handleStatus(userClient: any, serviceClient: any, googleKey?: string, rootSecret?: string) {
  const { data: auth } = await userClient.auth.getUser();
  const { data: me } = await serviceClient
    .from('users')
    .select('academy_id')
    .eq('auth_user_id', auth?.user?.id || '')
    .maybeSingle();
  const academyId = (me?.academy_id as string) || null;

  let serviceAccount: string | null = null;
  try {
    serviceAccount = googleKey ? JSON.parse(googleKey).client_email || null : null;
  } catch {
    serviceAccount = null;
  }

  const result: any = {
    configured: !!googleKey,
    serviceAccount,
    rootFolderSecret: !!rootSecret,
    folders: [] as { area: string; folderId: string; ok: boolean; name?: string; error?: string }[],
  };
  if (!googleKey) return json(result);

  let rows: any[] = [];
  if (academyId) {
    const { data } = await serviceClient
      .from('integration_settings')
      .select('area, folder_id')
      .eq('academy_id', academyId)
      .eq('provider', 'google_drive');
    rows = data || [];
  }
  if (rootSecret && !rows.some((r) => r.area === 'student_work' && r.folder_id)) {
    rows.push({ area: 'student_work', folder_id: rootSecret });
  }

  try {
    const token = await getGoogleAccessToken(googleKey);
    for (const r of rows.filter((x) => x.folder_id)) {
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(r.folder_id)}?fields=id,name&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const d = await res.json();
      result.folders.push(
        res.ok
          ? { area: r.area, folderId: r.folder_id, ok: true, name: d.name }
          : { area: r.area, folderId: r.folder_id, ok: false, error: d.error?.message || String(res.status) }
      );
    }
  } catch (err) {
    result.error = (err as Error).message;
  }
  return json(result);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return json({ error: 'Missing Authorization header' }, 401);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const googleKey = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_KEY');
  const rootSecret = Deno.env.get('DRIVE_ROOT_FOLDER_ID');

  // RLS on portfolio_items keys off student_id (owner) / staff -- so a row
  // coming back through the caller's own JWT *is* the authorization check.
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const serviceClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  if (body?.action === 'status') {
    return handleStatus(userClient, serviceClient, googleKey, rootSecret);
  }

  const { portfolioItemId } = body || {};
  if (!portfolioItemId) {
    return json({ error: '"portfolioItemId" is required.' }, 400);
  }

  const { data: item, error: itemError } = await userClient
    .from('portfolio_items')
    .select('id, academy_id, student_id, lesson_id, title, file_url')
    .eq('id', portfolioItemId)
    .single();

  if (itemError || !item) {
    return json({ error: 'Portfolio item not found or not accessible.' }, 403);
  }

  const rootFolderId = (await settingsFolderId(serviceClient, item.academy_id, 'student_work')) || rootSecret;

  if (!googleKey || !rootFolderId) {
    return json(
      { error: 'Drive sync is not configured yet. Set GOOGLE_SERVICE_ACCOUNT_KEY for this Edge Function, and the students\' work folder in Settings -> Google Drive (or DRIVE_ROOT_FOLDER_ID).' },
      500
    );
  }

  const { data: student, error: studentError } = await serviceClient
    .from('students')
    .select('full_name')
    .eq('id', item.student_id)
    .single();

  if (studentError || !student) {
    return json({ error: `Could not resolve student: ${studentError?.message}` }, 500);
  }

  const { data: lesson, error: lessonError } = await serviceClient
    .from('lessons')
    .select('batch_id')
    .eq('id', item.lesson_id)
    .single();

  if (lessonError || !lesson) {
    return json({ error: `Could not resolve lesson/batch: ${lessonError?.message}` }, 500);
  }

  const { data: batch, error: batchError } = await serviceClient
    .from('class_batches')
    .select('id, batch_name, course_id, drive_folder_id, courses(course_name)')
    .eq('id', lesson.batch_id)
    .single();

  if (batchError || !batch) {
    return json({ error: `Could not resolve batch/course: ${batchError?.message}` }, 500);
  }

  const { data: enrollment, error: enrollmentError } = await serviceClient
    .from('enrollments')
    .select('id, drive_folder_id')
    .eq('student_id', item.student_id)
    .eq('batch_id', batch.id)
    .maybeSingle();

  if (enrollmentError) {
    return json({ error: `Could not resolve enrollment: ${enrollmentError.message}` }, 500);
  }

  try {
    const accessToken = await getGoogleAccessToken(googleKey);

    let batchFolderId = batch.drive_folder_id as string | null;

    if (!batchFolderId) {
      const courseName = (batch as any).courses?.course_name || 'Unnamed Course';
      const courseFolderId = await findOrCreateFolder(accessToken, courseName, rootFolderId);
      batchFolderId = await findOrCreateFolder(accessToken, batch.batch_name, courseFolderId);

      await serviceClient
        .from('class_batches')
        .update({ drive_folder_id: batchFolderId })
        .eq('id', batch.id);
    }

    let studentFolderId = enrollment?.drive_folder_id as string | null | undefined;

    if (!studentFolderId) {
      studentFolderId = await findOrCreateFolder(accessToken, student.full_name, batchFolderId);

      if (enrollment) {
        await serviceClient
          .from('enrollments')
          .update({ drive_folder_id: studentFolderId })
          .eq('id', enrollment.id);
      }
    }

    const fileRes = await fetch(item.file_url);
    if (!fileRes.ok) {
      throw new Error(`Could not download source file from storage: ${fileRes.status}`);
    }
    const fileBlob = await fileRes.blob();
    const fileName = decodeURIComponent(item.file_url.split('/').pop() || item.title);

    const driveFileId = await uploadFileToDrive(accessToken, studentFolderId!, fileName, fileBlob);

    return json({ success: true, driveFileId });
  } catch (err) {
    console.error('drive-sync failed:', (err as Error).message);
    return json({ success: false, error: (err as Error).message }, 500);
  }
});
