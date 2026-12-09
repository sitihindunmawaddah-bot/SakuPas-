const SUPABASE_SDK_URL = 'https://esm.sh/@supabase/supabase-js@2.120.0';
const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
const AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function raiseIfError(error) {
  if (error) throw error;
}

export function createAccountService(client) {
  return {
    onAuthStateChange(callback) {
      return client.auth.onAuthStateChange(callback).data.subscription;
    },
    async getSession() {
      const { data, error } = await client.auth.getSession();
      raiseIfError(error);
      return data.session;
    },
    async signUp({ fullName, email, password }) {
      return client.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: new URL('./index.html', window.location.href).href,
        },
      });
    },
    async signIn({ email, password }) {
      return client.auth.signInWithPassword({ email, password });
    },
    async signOut() {
      const { error } = await client.auth.signOut();
      raiseIfError(error);
    },
    async clearSession() {
      const { error } = await client.auth.signOut({ scope: 'local' });
      raiseIfError(error);
    },
    async requestPasswordReset(email) {
      const { error } = await client.auth.resetPasswordForEmail(email, {
        redirectTo: new URL('./index.html', window.location.href).href,
      });
      raiseIfError(error);
    },
    async updatePassword(password) {
      const { error } = await client.auth.updateUser({ password });
      raiseIfError(error);
    },
    async getProfile(userId) {
      const { data, error } = await client
        .from('profiles')
        .select('full_name, avatar_path')
        .eq('user_id', userId)
        .single();
      raiseIfError(error);
      let avatarUrl = '';
      if (data.avatar_path) {
        const { data: signed, error: signedError } = await client.storage
          .from('sakupas-avatars')
          .createSignedUrl(data.avatar_path, 3600);
        raiseIfError(signedError);
        avatarUrl = signed.signedUrl;
      }
      return { fullName: data.full_name, avatarUrl };
    },
    async updateProfile(userId, fullName) {
      const { error: authError } = await client.auth.updateUser({ data: { full_name: fullName } });
      raiseIfError(authError);
      const { error } = await client
        .from('profiles')
        .update({ full_name: fullName })
        .eq('user_id', userId);
      raiseIfError(error);
      return this.getProfile(userId);
    },
    async uploadAvatar(userId, file) {
      if (!AVATAR_TYPES.has(file.type)) throw new Error('Gunakan foto JPG, PNG, atau WebP.');
      if (file.size > MAX_AVATAR_SIZE) throw new Error('Ukuran foto profil maksimal 5 MB.');
      if (!file.size) throw new Error('Berkas foto profil kosong.');
      const path = `${userId}/profile`;
      const { error: uploadError } = await client.storage
        .from('sakupas-avatars')
        .upload(path, file, { upsert: true, contentType: file.type });
      raiseIfError(uploadError);
      const { error } = await client
        .from('profiles')
        .update({ avatar_path: path })
        .eq('user_id', userId);
      raiseIfError(error);
      return this.getProfile(userId);
    },
    async loadFinanceData() {
      const { data, error } = await client.rpc('get_finance_data');
      raiseIfError(error);
      return data;
    },
    async syncFinanceData(state, expectedRevision) {
      const budgets = Object.entries(state.monthlyBudgets).flatMap(([month, categories]) =>
        Object.entries(categories).map(([category, amount]) => ({ month, category, amount })));
      const settings = {
        regionId: state.regionId,
        income: state.income,
        incomeAuto: state.incomeAuto,
        items: state.items,
        manualUmr: state.manualUmr,
        theme: state.theme,
        anakKosMode: state.anakKosMode,
        selectedMonth: state.selectedMonth,
      };
      const { data, error } = await client.rpc('sync_finance_data', {
        p_transactions: state.transactions.map((transaction) => ({
          id: transaction.id,
          type: transaction.type,
          category: transaction.category,
          amount: transaction.amount,
          transaction_date: transaction.date,
          description: transaction.description,
        })),
        p_budgets: budgets,
        p_goals: state.goals.map((goal) => ({
          id: goal.id,
          name: goal.name,
          target_amount: goal.targetAmount,
          current_amount: goal.currentAmount,
          deadline: goal.deadline,
          kind: goal.kind,
        })),
        p_settings: settings,
        p_expected_revision: expectedRevision,
      });
      raiseIfError(error);
      return Number(data);
    },
    async deleteAccount() {
      const { error } = await client.functions.invoke('delete-account', { body: {} });
      raiseIfError(error);
    },
  };
}

export async function initializeAccount() {
  let response;
  try {
    response = await fetch('./assets/js/supabase-config.json', { cache: 'no-store' });
  } catch (error) {
    throw new Error('Konfigurasi Supabase tidak dapat dimuat. Periksa koneksi dan deployment.', { cause: error });
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Konfigurasi Supabase gagal dimuat (${response.status}).`);

  let config;
  try {
    config = await response.json();
  } catch (error) {
    throw new Error('Format konfigurasi Supabase tidak valid.', { cause: error });
  }
  if (typeof config.url !== 'string' || typeof config.anonKey !== 'string'
      || !config.url || !config.anonKey) return null;
  const parsedUrl = new URL(config.url);
  const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(parsedUrl.hostname);
  if (parsedUrl.protocol !== 'https:' && !(parsedUrl.protocol === 'http:' && isLocalHost)) {
    throw new Error('URL Supabase harus menggunakan HTTPS.');
  }
  const keyParts = config.anonKey.split('.');
  let usesServiceRole = config.anonKey.startsWith('sb_secret_');
  if (!usesServiceRole && keyParts.length === 3) {
    try {
      usesServiceRole = JSON.parse(atob(keyParts[1].replaceAll('-', '+').replaceAll('_', '/'))).role === 'service_role';
    } catch {
      usesServiceRole = false;
    }
  }
  if (usesServiceRole) throw new Error('Kunci service-role tidak boleh digunakan di frontend. Gunakan public anon/publishable key.');

  let sdk;
  try {
    sdk = await import(SUPABASE_SDK_URL);
  } catch (error) {
    throw new Error('Library Supabase tidak dapat dimuat. Periksa koneksi CDN.', { cause: error });
  }
  const client = sdk.createClient(config.url, config.anonKey, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
      persistSession: true,
    },
  });
  return createAccountService(client);
}

export function accountErrorMessage(error) {
  const message = String(error?.message || '');
  const known = [
    [/invalid login credentials/i, 'Email atau password salah. Periksa kembali lalu coba lagi.'],
    [/email not confirmed/i, 'Verifikasi email terlebih dahulu melalui tautan yang kami kirim.'],
    [/user already registered/i, 'Email ini sudah terdaftar. Silakan masuk atau gunakan fitur lupa password.'],
    [/password.*(weak|short|characters)/i, 'Password terlalu lemah. Gunakan minimal 8 karakter.'],
    [/rate limit|too many requests/i, 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.'],
    [/network|fetch failed|failed to fetch/i, 'Koneksi ke layanan akun gagal. Periksa internet lalu coba lagi.'],
    [/row-level security|permission denied/i, 'Akses ditolak oleh kebijakan data. Hubungi pengelola aplikasi.'],
    [/FINANCE_DATA_CONFLICT/i, 'Data akun berubah di perangkat lain. Perubahan lokal tetap tersimpan; muat ulang data akun sebelum melanjutkan sinkronisasi.'],
  ];
  return known.find(([pattern]) => pattern.test(message))?.[1]
    || message
    || 'Permintaan akun gagal. Coba lagi beberapa saat.';
}
