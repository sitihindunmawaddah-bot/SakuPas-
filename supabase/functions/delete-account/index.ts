import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';

const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const allowedOrigins = (Deno.env.get('SUPABASE_ALLOWED_ORIGIN') || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Origin': origin,
    'Vary': 'Origin',
  };
}

function respond(status, body, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin');
  if (!origin || !allowedOrigins.includes(origin)) return new Response('Origin not allowed', { status: 403 });
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (request.method !== 'POST') return respond(405, { error: 'Metode tidak diizinkan.' }, origin);

  const authorization = request.headers.get('authorization') || '';
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return respond(401, { error: 'Sesi login tidak valid. Silakan masuk kembali.' }, origin);

  try {
    if (!supabaseUrl || !serviceRoleKey) {
      return respond(500, { error: 'Penghapusan akun belum dikonfigurasi dengan aman.' }, origin);
    }
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: userData, error: userError } = await admin.auth.getUser(accessToken);
    if (userError || !userData.user) {
      return respond(401, { error: 'Sesi login sudah kedaluwarsa. Silakan masuk kembali.' }, origin);
    }

    const userId = userData.user.id;
    const avatars = admin.storage.from('sakupas-avatars');
    const { data: files, error: listError } = await avatars.list(userId, { limit: 100 });
    if (listError) throw listError;
    const filePaths = (files || [])
      .filter((file) => file.id)
      .map((file) => `${userId}/${file.name}`);
    if (filePaths.length) {
      const { error: removeError } = await avatars.remove(filePaths);
      if (removeError) throw removeError;
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) throw deleteError;
    return respond(200, { message: 'Akun dan data terkait berhasil dihapus.' }, origin);
  } catch (error) {
    console.error('SakuPas: account deletion failed.', error);
    return respond(500, { error: 'Akun belum dapat dihapus. Coba lagi; sebagian foto profil mungkin telah terhapus.' }, origin);
  }
});
