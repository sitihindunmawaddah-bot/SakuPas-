import {
  BUDGET_CATEGORIES,
  CATEGORIES,
  CATEGORY_COLORS,
  CHART_COLORS,
  TRANSACTION_CATEGORIES,
  createDefaultBudget,
  createId,
  formatRupiah,
  resolveUmr,
  salaryStatus,
  summarizeBudget,
  summarizeTransactions,
} from './budget.js';
import { accountErrorMessage, initializeAccount } from './account.js';
import {
  downloadBackup,
  downloadCsv,
  downloadRecoveryData,
  downloadReportCsv,
  downloadReportExcel,
  printBudget,
  printReport,
} from './export.js';
import { clearUserData, getRecoveryStatus, loadState, readBackup, readRecoveryData, saveState } from './storage.js';

const $ = (selector) => document.querySelector(selector);
const elements = {
  region: $('#region-select'), income: $('#income-input'), status: $('#income-status'),
  useUmr: $('#use-umr'), manualUmrWrap: $('#umr-manual-wrap'), manualUmr: $('#umr-manual-input'),
  balance: $('#balance-card'), balanceAmount: $('#balance-amount'), balanceCaption: $('#balance-caption'),
  track: $('#balance-track-fill'), spent: $('#spent-label'), incomeLabel: $('#income-label'), alert: $('#budget-alert'),
  chart: $('#donut-chart'), chartCount: $('#chart-count'), chartLegend: $('#chart-legend'), chartTotal: $('#chart-total'),
  list: $('#budget-list'), total: $('#budget-total'), subtitle: $('#budget-subtitle'), reset: $('#reset-button'),
  add: $('#add-item'), dialog: $('#add-dialog'), form: $('#add-form'), name: $('#new-name'), category: $('#new-category'), amount: $('#new-amount'),
  month: $('#selected-month'), transactionForm: $('#transaction-form'), transactionType: $('#transaction-type'),
  transactionCategory: $('#transaction-category'), transactionAmount: $('#transaction-amount'),
  transactionDate: $('#transaction-date'), transactionDescription: $('#transaction-description'),
  transactionList: $('#transaction-list'), transactionEmpty: $('#transaction-empty'), transactionCount: $('#transaction-count'),
  metricIncome: $('#metric-income'), metricExpense: $('#metric-expense'), metricBalance: $('#metric-balance'), metricSavings: $('#metric-savings'),
  monthlyBudgetForm: $('#monthly-budget-form'), monthlyBudgetCategory: $('#monthly-budget-category'),
  monthlyBudgetAmount: $('#monthly-budget-amount'), monthlyBudgetList: $('#monthly-budget-list'), budgetNotices: $('#budget-notices'),
  anakKosToggle: $('#anak-kos-toggle'), applyAnakKos: $('#apply-anak-kos'),
  goalForm: $('#goal-form'), goalName: $('#goal-name'), goalTarget: $('#goal-target'), goalDate: $('#goal-date'),
  goalsList: $('#goals-list'), goalsEmpty: $('#goals-empty'), emergencyGoal: $('#emergency-goal'),
  monthlyChart: $('#monthly-chart'), categoryChart: $('#category-chart'), categoryCount: $('#category-total-count'), categoryLegend: $('#category-legend'),
  exportCsv: $('#export-csv'), exportExcel: $('#export-excel'), printReport: $('#print-report'),
  legacyCsv: $('#legacy-csv'), legacyPrint: $('#legacy-print'),
  themeToggle: $('#theme-toggle'), backupExport: $('#backup-export'), backupImportTrigger: $('#backup-import-trigger'), backupImport: $('#backup-import'),
  recoveryExport: $('#recovery-export'),
  accountStatus: $('#account-sync-status'), accountStatusText: $('#account-status-text'),
  accountOpen: $('#account-open'), accountLogout: $('#account-logout'), profileOpen: $('#profile-open'),
  cloudRefresh: $('#cloud-refresh'),
  installApp: $('#install-app'),
  accountDialog: $('#account-dialog'), accountDialogTitle: $('#account-dialog-title'),
  accountDialogClose: $('#account-dialog-close'), accountNotice: $('#account-notice'),
  accountTabs: $('#account-tabs'), loginTab: $('#login-tab'), registerTab: $('#register-tab'),
  loginForm: $('#login-form'), loginEmail: $('#login-email'), loginPassword: $('#login-password'),
  registerForm: $('#register-form'), registerName: $('#register-name'), registerEmail: $('#register-email'),
  registerPassword: $('#register-password'), registerConfirmPassword: $('#register-confirm-password'),
  forgotForm: $('#forgot-form'), forgotEmail: $('#forgot-email'), forgotOpen: $('#forgot-password-open'),
  backToLogin: $('#back-to-login'), resetForm: $('#reset-form'), resetPassword: $('#reset-password'),
  resetConfirmPassword: $('#reset-confirm-password'),
  profileDialog: $('#profile-dialog'), profileDialogClose: $('#profile-dialog-close'),
  profileEmail: $('#profile-email'), profileName: $('#profile-name'), profileAvatar: $('#profile-avatar'),
  profileAvatarPreview: $('#profile-avatar-preview'), profileAvatarPlaceholder: $('#profile-avatar-placeholder'),
  profileForm: $('#profile-form'), changePasswordForm: $('#change-password-form'),
  changePassword: $('#change-password'), changeConfirmPassword: $('#change-confirm-password'),
  deleteAccount: $('#delete-account'),
  toast: $('#toast'),
};

let regions = [];
let state = null;
let toastTimer;
let accountService = null;
let accountInitializationError = '';
let deferredInstallPrompt = null;
let currentUser = null;
let accountSubscription = null;
let syncTimer;
let syncRevision = 0;
let syncInFlight = false;
let cloudRevision = 0;
let syncBlocked = false;
let authLoadRevision = 0;
let avatarPreviewUrl = '';
const passwordRecoveryRedirect = new URLSearchParams(window.location.hash.slice(1)).get('type') === 'recovery'
  || new URLSearchParams(window.location.search).get('type') === 'recovery';

const localDate = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
const monthFromDate = (date = new Date()) => localDate(date).slice(0, 7);
const validMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const finitePositive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
const currentRegion = () => regions.find((region) => region.id === state.regionId) || regions[0];
const currentMonthTransactions = () => summarizeTransactions(state.transactions, state.selectedMonth);
const monthBudget = () => state.monthlyBudgets[state.selectedMonth] || {};
const effectiveUmr = (region) => resolveUmr(region, state.manualUmr[region.id]);

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => elements.toast.classList.remove('show'), 2800);
}

function emptyState() {
  const region = regions[0];
  const income = region ? resolveUmr(region) : 0;
  return {
    regionId: region?.id || '',
    income,
    incomeAuto: income > 0,
    items: [],
    transactions: [],
    monthlyBudgets: {},
    goals: [],
    manualUmr: {},
    theme: 'light',
    anakKosMode: false,
    selectedMonth: monthFromDate(),
  };
}

function setAccountStatus(message, kind = '') {
  elements.accountStatusText.textContent = message;
  elements.accountStatus.classList.toggle('is-syncing', kind === 'syncing');
  elements.accountStatus.classList.toggle('is-error', kind === 'error');
}

function setAccountNotice(message, kind = '') {
  elements.accountNotice.textContent = message;
  elements.accountNotice.className = `account-notice${kind ? ` is-${kind}` : ''}`;
}

function setAccountView(view) {
  const views = {
    login: [elements.loginForm, 'Masuk ke akun'],
    register: [elements.registerForm, 'Buat akun SakuPas'],
    forgot: [elements.forgotForm, 'Pulihkan password'],
    reset: [elements.resetForm, 'Buat password baru'],
  };
  Object.entries(views).forEach(([name, [form]]) => { form.hidden = name !== view; });
  elements.accountDialogTitle.textContent = views[view][1];
  elements.accountTabs.hidden = view === 'forgot' || view === 'reset';
  elements.loginTab.setAttribute('aria-selected', String(view === 'login'));
  elements.registerTab.setAttribute('aria-selected', String(view === 'register'));
  setAccountNotice('');
}

function setFormBusy(form, busy) {
  form.querySelectorAll('button, input').forEach((control) => {
    control.disabled = busy;
  });
  form.setAttribute('aria-busy', String(busy));
}

function setAccountFormsEnabled(enabled) {
  [elements.loginForm, elements.registerForm, elements.forgotForm, elements.resetForm].forEach((form) => {
    form.querySelectorAll('button, input').forEach((control) => { control.disabled = !enabled; });
  });
  elements.loginTab.disabled = !enabled;
  elements.registerTab.disabled = !enabled;
}

function renderAccountActions() {
  const signedIn = Boolean(currentUser);
  elements.accountOpen.hidden = signedIn;
  elements.profileOpen.hidden = !signedIn;
  elements.accountLogout.hidden = !signedIn;
  elements.cloudRefresh.hidden = !signedIn || !syncBlocked;
  if (signedIn) {
    const label = currentUser.user_metadata?.full_name || currentUser.email || 'Profil';
    elements.profileOpen.textContent = label.length > 22 ? `${label.slice(0, 20)}…` : label;
  } else {
    setAccountStatus(accountService ? 'Mode lokal di perangkat' : 'Akun belum dikonfigurasi');
  }
}

function bindAppNavigation() {
  const links = [...document.querySelectorAll('.app-nav a[data-section], .bottom-nav a[data-section]')];
  const sections = [...new Set(links.map((link) => document.getElementById(link.dataset.section)).filter(Boolean))];
  const activateSection = (sectionId) => {
    links.forEach((link) => {
      if (link.dataset.section === sectionId) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  };

  links.forEach((link) => link.addEventListener('click', () => activateSection(link.dataset.section)));
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) activateSection(visible.target.id);
    }, { rootMargin: '-15% 0px -68% 0px', threshold: [0, 0.25, 0.5] });
    sections.forEach((section) => observer.observe(section));
  }
}

function bindInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    elements.installApp.hidden = false;
  });
  elements.installApp.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    const installPrompt = deferredInstallPrompt;
    deferredInstallPrompt = null;
    elements.installApp.hidden = true;
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch (error) {
      console.error('SakuPas: prompt instalasi gagal.', error);
      showToast('Instalasi belum dapat dimulai. Coba dari menu browser.');
    }
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    elements.installApp.hidden = true;
    showToast('SakuPas berhasil dipasang.');
  });
}

async function registerAppServiceWorker() {
  const isSecureContext = window.isSecureContext;
  if (!('serviceWorker' in navigator) || !isSecureContext) return;
  try {
    await navigator.serviceWorker.register('./sw.js', { scope: './' });
  } catch (error) {
    console.error('SakuPas: mode offline belum dapat diaktifkan.', error);
    showToast('Mode offline belum aktif. Buka aplikasi melalui HTTPS lalu muat ulang.');
  }
}

function clearProfileUI() {
  if (elements.profileDialog.open) elements.profileDialog.close();
  elements.profileEmail.textContent = '';
  elements.profileName.value = '';
  elements.profileAvatarPreview.removeAttribute('src');
  elements.profileAvatarPreview.hidden = true;
  elements.profileAvatarPlaceholder.hidden = false;
  elements.profileAvatar.value = '';
  if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
  avatarPreviewUrl = '';
}

function cloudStateIsEmpty(remote) {
  return !remote?.transactions?.length
    && !Object.keys(remote?.budgets || {}).length
    && !remote?.goals?.length
    && !Object.keys(remote?.settings || {}).length;
}

function hydrateRemoteState(remote) {
  const saved = {
    ...emptyState(),
    ...(remote.settings || {}),
    incomeAuto: remote.settings?.incomeAuto === true,
    transactions: remote.transactions || [],
    monthlyBudgets: remote.budgets || {},
    goals: remote.goals || [],
  };
  if (!regions.some((region) => region.id === saved.regionId)) saved.regionId = regions[0].id;
  if (!saved.selectedMonth) saved.selectedMonth = monthFromDate();
  if (!saved.items?.length) saved.items = createDefaultBudget(regions.find((region) => region.id === saved.regionId), saved.income);
  return saved;
}

function emailVerified(user) {
  return Boolean(user?.email_confirmed_at || user?.confirmed_at);
}

function scheduleCloudSync() {
  if (!accountService || !currentUser || syncBlocked) return;
  syncRevision += 1;
  setAccountStatus('Menunggu sinkronisasi…', 'syncing');
  window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => { void syncCloudState(); }, 650);
}

async function syncCloudState() {
  if (!accountService || !currentUser || syncInFlight) return;
  const revision = syncRevision;
  const userId = currentUser.id;
  const snapshot = structuredClone(state);
  syncInFlight = true;
  try {
    const newRevision = await accountService.syncFinanceData(snapshot, cloudRevision);
    if (currentUser?.id === userId) cloudRevision = newRevision;
    if (currentUser?.id === userId && revision === syncRevision) {
      setAccountStatus('Akun aktif · tersinkron');
    }
  } catch (error) {
    if (currentUser?.id === userId) {
      if (/FINANCE_DATA_CONFLICT/i.test(error?.message || '')) {
        syncBlocked = true;
        renderAccountActions();
        setAccountStatus('Perubahan konflik · data lokal tersimpan', 'error');
        showToast('Data akun berubah di perangkat lain. Cadangkan data lokal, lalu pilih “Muat ulang data akun”.');
        return;
      }
      setAccountStatus('Belum tersinkron · data lokal tersimpan', 'error');
      showToast(`Sinkronisasi gagal: ${accountErrorMessage(error)}`);
    }
  } finally {
    syncInFlight = false;
    if (currentUser && !syncBlocked && revision !== syncRevision) {
      syncTimer = window.setTimeout(() => { void syncCloudState(); }, 0);
    }
  }
}

async function loadAccountProfile(user) {
  try {
    const profile = await accountService.getProfile(user.id);
    if (currentUser?.id !== user.id) return;
    elements.profileName.value = profile.fullName;
    elements.profileEmail.textContent = user.email || '';
    elements.profileAvatarPreview.hidden = !profile.avatarUrl;
    elements.profileAvatarPreview.src = profile.avatarUrl;
    elements.profileAvatarPlaceholder.hidden = Boolean(profile.avatarUrl);
  } catch (error) {
    showToast(`Profil belum dapat dimuat: ${accountErrorMessage(error)}`);
  }
}

async function applyAccountSession(session, event = '') {
  if (event === 'PASSWORD_RECOVERY') {
    setAccountView('reset');
    if (!elements.accountDialog.open) elements.accountDialog.showModal();
  }
  const user = session?.user || null;
  if (user && !emailVerified(user)) {
    clearProfileUI();
    currentUser = null;
    renderAccountActions();
    setAccountView('login');
    setAccountNotice('Verifikasi email melalui tautan yang kami kirim sebelum masuk.', 'error');
    const revision = ++authLoadRevision;
    try { await accountService.signOut(); } catch (error) {
      if (revision !== authLoadRevision) return;
      setAccountNotice(`Sesi belum dapat ditutup: ${accountErrorMessage(error)}`, 'error');
    }
    return;
  }

  if (user?.id === currentUser?.id) {
    currentUser = user;
    renderAccountActions();
    if (event === 'PASSWORD_RECOVERY') return;
    return;
  }

  const revision = ++authLoadRevision;
  window.clearTimeout(syncTimer);
  syncRevision += 1;
  cloudRevision = 0;
  syncBlocked = false;
  clearProfileUI();
  currentUser = user;
  elements.recoveryExport.hidden = true;
  renderAccountActions();
  if (!user) {
    state = loadState() || emptyState();
    elements.recoveryExport.hidden = !readRecoveryData();
    if (!regions.some((region) => region.id === state.regionId)) state.regionId = regions[0].id;
    if (!state.selectedMonth) state.selectedMonth = monthFromDate();
    if (!state.items.length) state.items = createDefaultBudget(currentRegion(), state.income);
    renderRegionOptions();
    renderAll();
    if (event === 'SIGNED_OUT') showToast('Kamu sudah keluar. Data akun tidak ditampilkan pada mode lokal.');
    return;
  }

  setAccountStatus('Memuat data akun…', 'syncing');
  const cachedState = loadState(user.id);
  state = cachedState || emptyState();
  const recoveryWarning = getRecoveryStatus(user.id);
  if (recoveryWarning) {
    elements.recoveryExport.hidden = !readRecoveryData(user.id);
    showToast(recoveryWarning);
  }
  if (!regions.some((region) => region.id === state.regionId)) state.regionId = regions[0].id;
  if (!state.selectedMonth) state.selectedMonth = monthFromDate();
  if (!state.items.length) state.items = createDefaultBudget(currentRegion(), state.income);
  renderRegionOptions();
  renderAll();
  try {
    const remote = await accountService.loadFinanceData();
    if (revision !== authLoadRevision || currentUser?.id !== user.id) return;
    cloudRevision = Number(remote.revision) || 0;
    if (!cloudStateIsEmpty(remote)) {
      state = hydrateRemoteState(remote);
      saveState(state, user.id);
      renderRegionOptions();
      renderAll();
      setAccountStatus('Akun aktif · tersinkron');
    } else {
      saveState(state, user.id);
      scheduleCloudSync();
    }
    elements.profileEmail.textContent = user.email || '';
    renderAccountActions();
    void loadAccountProfile(user);
  } catch (error) {
    syncBlocked = true;
    renderAccountActions();
    setAccountStatus('Offline · data perangkat digunakan', 'error');
    showToast(`Data akun belum dapat dimuat: ${accountErrorMessage(error)}`);
  }
}

async function reloadAccountData() {
  if (!accountService || !currentUser || !syncBlocked) return;
  const userId = currentUser.id;
  downloadBackup(state);
  elements.cloudRefresh.disabled = true;
  setAccountStatus('Memuat data akun terbaru…', 'syncing');
  try {
    const remote = await accountService.loadFinanceData();
    if (currentUser?.id !== userId) return;
    state = hydrateRemoteState(remote);
    cloudRevision = Number(remote.revision) || 0;
    syncBlocked = false;
    saveState(state, userId);
    renderRegionOptions();
    renderAll();
    renderAccountActions();
    setAccountStatus('Akun aktif · tersinkron');
    showToast('Data cloud dimuat. Cadangan lokal diunduh sebelum pemuatan ulang.');
  } catch (error) {
    syncBlocked = true;
    renderAccountActions();
    setAccountStatus('Data akun belum dimuat', 'error');
    showToast(`Data akun belum dapat dimuat: ${accountErrorMessage(error)}`);
  } finally {
    elements.cloudRefresh.disabled = false;
  }
}

function persist() {
  if (!saveState(state, currentUser?.id)) showToast('Data belum tersimpan. Unduh cadangan dan kosongkan ruang browser bila perlu.');
  if (currentUser) scheduleCloudSync();
}

function appendOptions(select, options, selectedValue) {
  select.replaceChildren();
  options.forEach((value) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    select.append(option);
  });
  if (selectedValue && options.includes(selectedValue)) select.value = selectedValue;
}

function renderRegionOptions() {
  elements.region.replaceChildren();
  regions.forEach((region) => {
    const option = document.createElement('option');
    option.value = region.id;
    option.textContent = region.nama_daerah;
    elements.region.append(option);
  });
  elements.region.value = state.regionId;
}

function renderUmr() {
  const region = currentRegion();
  const officialUmr = finitePositive(region.umr) ? Number(region.umr) : 0;
  const manualValue = Number(state.manualUmr[region.id]) || 0;
  const umr = officialUmr || manualValue;
  elements.manualUmrWrap.hidden = Boolean(officialUmr);
  elements.manualUmr.value = manualValue || '';
  elements.useUmr.disabled = !umr;
  elements.useUmr.title = umr ? 'Isi ulang pendapatan dari nilai UMR/UMP' : 'Belum ada nilai UMR untuk wilayah ini';
  const status = salaryStatus(state.income, umr);
  elements.status.className = `income-status ${status.level}`;
  const match = status.text.match(/^(Di bawah UMR|Di atas UMR|Setara UMR)/);
  if (match) {
    const strong = document.createElement('strong');
    strong.textContent = match[0];
    const note = manualValue && !officialUmr ? ' (menggunakan nilai manual)' : '';
    elements.status.replaceChildren(strong, document.createTextNode(`${status.text.slice(match[0].length)}${note}`));
  } else elements.status.textContent = status.text;
}

function renderPlanner() {
  elements.list.replaceChildren();
  if (!state.items.length) {
    const empty = document.createElement('p');
    empty.className = 'edit-hint';
    empty.textContent = 'Belum ada pos rencana. Tambahkan atau reset rekomendasi.';
    elements.list.append(empty);
    return;
  }
  state.items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'budget-item';
    const title = document.createElement('div');
    title.className = 'item-title';
    const icon = document.createElement('span');
    icon.className = 'item-emoji';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = item.icon || '🧾';
    const nameWrap = document.createElement('div');
    nameWrap.className = 'item-name-wrap';
    const name = document.createElement('input');
    name.className = 'item-name';
    name.maxLength = 40;
    name.setAttribute('aria-label', 'Nama pos anggaran');
    name.value = item.name;
    name.dataset.field = 'name';
    const category = document.createElement('select');
    category.className = 'item-category';
    category.setAttribute('aria-label', 'Kategori pos anggaran');
    category.dataset.field = 'category';
    CATEGORIES.forEach((label) => {
      const option = document.createElement('option');
      option.value = label;
      option.textContent = label;
      category.append(option);
    });
    category.value = item.category;
    nameWrap.append(name, category);
    title.append(icon, nameWrap);
    const amount = document.createElement('input');
    amount.className = 'item-amount';
    amount.type = 'number';
    amount.min = '0';
    amount.step = '10000';
    amount.inputMode = 'numeric';
    amount.setAttribute('aria-label', `Nominal ${item.name}`);
    amount.value = Math.round(item.amount);
    amount.dataset.field = 'amount';
    const remove = document.createElement('button');
    remove.className = 'delete-item';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Hapus ${item.name}`);
    remove.addEventListener('click', () => {
      state.items = state.items.filter((entry) => entry.id !== item.id);
      persist();
      renderPlanner();
      renderPlannerSummary();
    });
    [name, category, amount].forEach((input) => {
      input.addEventListener('input', () => updatePlannerItem(item.id, input.dataset.field, input.value, false));
      input.addEventListener('change', () => updatePlannerItem(item.id, input.dataset.field, input.value, true));
    });
    row.append(title, amount, remove);
    elements.list.append(row);
  });
}

function updatePlannerItem(id, field, value, shouldRender) {
  const item = state.items.find((entry) => entry.id === id);
  if (!item) return;
  if (field === 'amount') item.amount = Math.max(0, Number(value) || 0);
  else item[field] = value;
  persist();
  if (shouldRender) renderPlanner();
  renderPlannerSummary();
}

function renderPlannerSummary() {
  const region = currentRegion();
  const income = Math.max(0, Number(state.income) || 0);
  const summary = summarizeBudget(state.items, income, region);
  const isDeficit = income > 0 && summary.remaining < 0;
  elements.total.textContent = formatRupiah(summary.total);
  elements.balanceAmount.textContent = isDeficit
    ? `−${formatRupiah(Math.abs(summary.remaining))}`
    : formatRupiah(income ? summary.remaining : 0);
  elements.balanceCaption.textContent = isDeficit
    ? 'Total rencana melebihi pendapatan bulanan.'
    : income ? 'Bandingkan rencana dengan pemasukan yang kamu masukkan.' : 'Masukkan pendapatan untuk membandingkan rencana.';
  elements.balance.classList.toggle('is-deficit', isDeficit);
  elements.balanceAmount.style.color = isDeficit ? '#ffd4cc' : '';
  elements.spent.textContent = `Rencana ${formatRupiah(summary.total)}`;
  elements.incomeLabel.textContent = `dari ${formatRupiah(income)}`;
  const usedPercent = income ? Math.min(100, Math.max(0, summary.total / income * 100)) : 0;
  elements.track.style.width = `${usedPercent}%`;
  elements.alert.hidden = !isDeficit;
  if (isDeficit) {
    elements.alert.textContent = `Rencana melebihi pendapatan sebesar ${formatRupiah(Math.abs(summary.remaining))}.`;
  }
  elements.subtitle.textContent = `Rencana awal untuk ${region.nama_daerah}; bukan transaksi aktual. Sesuaikan sesuai kebutuhanmu.`;
}

function renderDashboard() {
  const summary = currentMonthTransactions();
  const savings = state.goals.reduce((total, goal) => total + goal.currentAmount, 0);
  elements.metricIncome.textContent = formatRupiah(summary.income);
  elements.metricExpense.textContent = formatRupiah(summary.expense);
  elements.metricBalance.textContent = summary.balance < 0 ? `−${formatRupiah(Math.abs(summary.balance))}` : formatRupiah(summary.balance);
  elements.metricBalance.classList.toggle('negative-value', summary.balance < 0);
  elements.metricSavings.textContent = formatRupiah(savings);
}

function formatTransactionDate(value) {
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(date);
}

function renderTransactions() {
  const transactions = state.transactions
    .filter((item) => item.date.startsWith(state.selectedMonth))
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date));
  elements.transactionList.replaceChildren();
  elements.transactionCount.textContent = `${transactions.length} transaksi`;
  elements.transactionEmpty.hidden = transactions.length > 0;
  transactions.forEach((item) => {
    const row = document.createElement('li');
    row.className = 'transaction-row';
    const description = document.createElement('div');
    description.className = 'transaction-main';
    const title = document.createElement('strong');
    title.textContent = item.description || item.category;
    const details = document.createElement('span');
    details.textContent = `${item.category} · ${formatTransactionDate(item.date)}`;
    description.append(title, details);
    const amount = document.createElement('strong');
    amount.className = item.type === 'income' ? 'transaction-income' : 'transaction-expense';
    amount.textContent = `${item.type === 'income' ? '+' : '−'}${formatRupiah(item.amount)}`;
    const remove = document.createElement('button');
    remove.className = 'delete-item';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Hapus transaksi ${item.description || item.category}`);
    remove.addEventListener('click', () => {
      state.transactions = state.transactions.filter((transaction) => transaction.id !== item.id);
      persist();
      renderAll();
      showToast('Transaksi dihapus.');
    });
    row.append(description, amount, remove);
    elements.transactionList.append(row);
  });
}

function renderMonthlyBudgets() {
  const budgets = monthBudget();
  const summary = currentMonthTransactions();
  elements.monthlyBudgetList.replaceChildren();
  const notices = [];
  Object.entries(budgets).sort(([a], [b]) => a.localeCompare(b)).forEach(([category, limit]) => {
    const spent = summary.byCategory[category] || 0;
    const ratio = limit > 0 ? spent / limit : 0;
    if (ratio >= 1) notices.push(`${category}: batas terlampaui (${formatRupiah(spent)} dari ${formatRupiah(limit)}).`);
    else if (ratio >= 0.8) notices.push(`${category}: sudah terpakai ${Math.floor(ratio * 100)}% dari batas.`);

    const row = document.createElement('article');
    row.className = 'monthly-budget-row';
    const top = document.createElement('div');
    top.className = 'monthly-budget-top';
    const name = document.createElement('strong');
    name.textContent = category;
    const amount = document.createElement('span');
    amount.textContent = `${formatRupiah(spent)} / ${formatRupiah(limit)}`;
    const progress = document.createElement('progress');
    progress.max = 100;
    progress.value = Math.min(100, ratio * 100);
    progress.setAttribute('aria-label', `Anggaran ${category}: ${Math.floor(ratio * 100)} persen terpakai`);
    if (ratio >= 1) progress.classList.add('over-budget');
    else if (ratio >= 0.8) progress.classList.add('near-budget');
    const remove = document.createElement('button');
    remove.className = 'text-button';
    remove.type = 'button';
    remove.textContent = 'Hapus batas';
    remove.addEventListener('click', () => {
      delete state.monthlyBudgets[state.selectedMonth][category];
      if (!Object.keys(state.monthlyBudgets[state.selectedMonth]).length) delete state.monthlyBudgets[state.selectedMonth];
      persist();
      renderMonthlyBudgets();
    });
    top.append(name, amount, remove);
    row.append(top, progress);
    elements.monthlyBudgetList.append(row);
  });
  elements.budgetNotices.replaceChildren();
  if (notices.length) {
    notices.forEach((notice) => {
      const message = document.createElement('p');
      message.textContent = notice;
      elements.budgetNotices.append(message);
    });
  } else {
    const message = document.createElement('p');
    message.textContent = 'Belum ada batas yang mendekati atau melewati ambang.';
    elements.budgetNotices.append(message);
  }
}

function renderGoals() {
  elements.goalsList.replaceChildren();
  elements.goalsEmpty.hidden = state.goals.length > 0;
  state.goals.forEach((goal) => {
    const card = document.createElement('article');
    card.className = 'goal-card';
    const header = document.createElement('div');
    header.className = 'goal-top';
    const title = document.createElement('div');
    const name = document.createElement('h3');
    name.textContent = goal.name;
    const kind = document.createElement('span');
    kind.className = 'goal-kind';
    kind.textContent = goal.kind === 'emergency' ? 'Dana darurat' : 'Target tabungan';
    title.append(name, kind);
    const deleteButton = document.createElement('button');
    deleteButton.className = 'delete-item';
    deleteButton.type = 'button';
    deleteButton.textContent = '×';
    deleteButton.setAttribute('aria-label', `Hapus target ${goal.name}`);
    deleteButton.addEventListener('click', () => {
      state.goals = state.goals.filter((entry) => entry.id !== goal.id);
      persist();
      renderAll();
    });
    header.append(title, deleteButton);
    const progress = document.createElement('progress');
    progress.max = 100;
    progress.value = Math.min(100, goal.currentAmount / goal.targetAmount * 100);
    progress.setAttribute('aria-label', `Progres ${goal.name}`);
    const amounts = document.createElement('p');
    amounts.className = 'goal-amounts';
    amounts.textContent = `${formatRupiah(goal.currentAmount)} dari ${formatRupiah(goal.targetAmount)}${goal.deadline ? ` · tujuan ${formatTransactionDate(goal.deadline)}` : ''}`;
    const contributionForm = document.createElement('form');
    contributionForm.className = 'contribution-form';
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.step = '10000';
    input.inputMode = 'numeric';
    input.placeholder = 'Nominal setoran';
    input.setAttribute('aria-label', `Nominal setoran untuk ${goal.name}`);
    input.required = true;
    const contribute = document.createElement('button');
    contribute.className = 'button-secondary';
    contribute.type = 'submit';
    contribute.textContent = 'Catat setoran';
    contribute.disabled = goal.currentAmount >= goal.targetAmount;
    contributionForm.append(input, contribute);
    contributionForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const amount = Number(input.value);
      if (!finitePositive(amount)) return;
      if (amount > goal.targetAmount - goal.currentAmount) {
        showToast('Setoran melebihi sisa target.');
        return;
      }
      goal.currentAmount += amount;
      persist();
      renderAll();
      showToast('Setoran target berhasil dicatat.');
    });
    card.append(header, progress, amounts, contributionForm);
    elements.goalsList.append(card);
  });
}

function svgElement(name, attributes = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
  return node;
}

function addMonth(month, offset) {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(year, value - 1 + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function renderMonthlyChart() {
  elements.monthlyChart.replaceChildren();
  const months = Array.from({ length: 6 }, (_, index) => addMonth(state.selectedMonth, index - 5));
  const values = months.map((month) => summarizeTransactions(state.transactions, month));
  if (!values.some((value) => value.income || value.expense)) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'Grafik akan tampil setelah ada transaksi.';
    elements.monthlyChart.append(empty);
    return;
  }
  const svg = svgElement('svg', { viewBox: '0 0 640 230', role: 'img', 'aria-label': 'Grafik pemasukan dan pengeluaran selama enam bulan' });
  const maxValue = Math.max(1, ...values.flatMap((value) => [value.income, value.expense]));
  const chartHeight = 155;
  values.forEach((value, index) => {
    const x = 25 + index * 101;
    const group = svgElement('g', { tabindex: '0', role: 'button', 'aria-label': `${months[index]}: pemasukan ${formatRupiah(value.income)}, pengeluaran ${formatRupiah(value.expense)}` });
    const incomeHeight = value.income / maxValue * chartHeight;
    const expenseHeight = value.expense / maxValue * chartHeight;
    group.append(
      svgElement('rect', { x: x + 17, y: 184 - incomeHeight, width: 25, height: incomeHeight, rx: 5, fill: '#4d9b69' }),
      svgElement('rect', { x: x + 47, y: 184 - expenseHeight, width: 25, height: expenseHeight, rx: 5, fill: '#e49b62' }),
    );
    const label = svgElement('text', { x: x + 45, y: 207, 'text-anchor': 'middle' });
    label.textContent = new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(new Date(`${months[index]}-01T12:00:00`));
    group.append(label);
    const selectMonth = () => {
      state.selectedMonth = months[index];
      elements.month.value = state.selectedMonth;
      persist();
      renderAll();
    };
    group.addEventListener('click', selectMonth);
    group.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectMonth();
      }
    });
    svg.append(group);
  });
  elements.monthlyChart.append(svg);
}

function renderCategoryChart() {
  const summary = currentMonthTransactions();
  const categories = Object.entries(summary.byCategory).filter(([, amount]) => amount > 0);
  elements.categoryCount.textContent = String(categories.length);
  elements.categoryLegend.replaceChildren();
  if (!categories.length) {
    elements.categoryChart.style.background = 'conic-gradient(#dce5d8 0 100%)';
    const empty = document.createElement('li');
    empty.textContent = 'Belum ada pengeluaran pada periode ini.';
    elements.categoryLegend.append(empty);
    return;
  }
  const total = categories.reduce((sum, [, amount]) => sum + amount, 0);
  let offset = 0;
  const slices = categories.map(([category, amount], index) => {
    const size = amount / total * 100;
    const color = CHART_COLORS[index % CHART_COLORS.length];
    const slice = `${color} ${offset}% ${offset + size}%`;
    offset += size;
    const item = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = 'legend-dot';
    dot.style.backgroundColor = color;
    const label = document.createElement('span');
    label.textContent = category;
    const value = document.createElement('strong');
    value.className = 'legend-value';
    value.textContent = `${formatRupiah(amount)} · ${Math.round(size)}%`;
    item.append(dot, label, value);
    elements.categoryLegend.append(item);
    return slice;
  });
  elements.categoryChart.style.background = `conic-gradient(${slices.join(',')})`;
  elements.categoryChart.setAttribute('aria-label', `Pengeluaran ${formatRupiah(total)} pada ${categories.length} kategori`);
}

function renderTheme() {
  document.documentElement.dataset.theme = state.theme;
  document.querySelector('meta[name="theme-color"]').content = state.theme === 'dark' ? '#141a16' : '#f6f7f2';
  elements.themeToggle.textContent = state.theme === 'dark' ? 'Mode terang' : 'Mode gelap';
  elements.themeToggle.setAttribute('aria-pressed', String(state.theme === 'dark'));
}

function renderAll() {
  elements.month.value = state.selectedMonth;
  elements.income.value = state.income || '';
  elements.anakKosToggle.checked = state.anakKosMode;
  elements.applyAnakKos.disabled = !state.anakKosMode;
  renderUmr();
  renderPlanner();
  renderPlannerSummary();
  renderDashboard();
  renderTransactions();
  renderMonthlyBudgets();
  renderGoals();
  renderMonthlyChart();
  renderCategoryChart();
  renderTheme();
}

function applyAnakKosBudget() {
  const estimates = currentRegion().estimasi_dasar;
  const suggestions = {
    'Tempat tinggal': Number(estimates.kos) || 0,
    Makan: Number(estimates.makan) || 0,
    Transportasi: Number(estimates.transport) || 0,
    Tagihan: Number(estimates.utilitas_kuota) || 0,
  };
  const existing = state.monthlyBudgets[state.selectedMonth] || {};
  const added = Object.entries(suggestions).filter(([category]) => !existing[category]);
  if (!added.length) {
    showToast('Batas Anak Kos sudah tersedia. Ubah nominalnya di daftar anggaran.');
    return;
  }
  state.monthlyBudgets[state.selectedMonth] = { ...existing, ...Object.fromEntries(added) };
  persist();
  renderMonthlyBudgets();
  showToast('Rekomendasi Anak Kos ditambahkan sebagai batas awal.');
}

function createEmergencyGoal() {
  if (state.goals.some((goal) => goal.kind === 'emergency')) {
    showToast('Target dana darurat sudah ada.');
    return;
  }
  const totalNeeds = Object.values(currentRegion().estimasi_dasar).reduce((sum, value) => sum + (Number(value) || 0), 0);
  if (!totalNeeds) {
    showToast('Estimasi kebutuhan wilayah belum tersedia.');
    return;
  }
  state.goals.push({
    id: createId(),
    name: 'Dana darurat (3 bulan kebutuhan dasar)',
    targetAmount: totalNeeds * 3,
    currentAmount: 0,
    deadline: '',
    kind: 'emergency',
  });
  persist();
  renderAll();
  showToast('Target dana darurat dibuat dari estimasi biaya wilayah.');
}

function bindEvents() {
  elements.region.addEventListener('change', (event) => {
    const selected = regions.find((region) => region.id === event.target.value);
    if (!selected) return;
    state.regionId = selected.id;
    const umr = effectiveUmr(selected);
    if (umr > 0) state.income = umr;
    state.incomeAuto = umr > 0;
    persist();
    renderAll();
    showToast(state.incomeAuto
      ? `Gaji awal disesuaikan dengan UMR/UMP ${selected.umr_tahun ? `${selected.umr_tahun} ` : ''}${selected.nama_daerah}. Periksa kembali nominal gaji bersihmu.`
      : `Wilayah diperbarui ke ${selected.nama_daerah}. Nilai gaji dipertahankan; sesuaikan secara manual bila perlu.`);
  });
  elements.income.addEventListener('input', (event) => {
    state.income = Math.max(0, Number(event.target.value) || 0);
    state.incomeAuto = false;
    persist();
    renderUmr();
    renderPlannerSummary();
  });
  elements.manualUmr.addEventListener('input', (event) => {
    const value = Number(event.target.value);
    if (Number.isFinite(value) && value > 0) state.manualUmr[currentRegion().id] = value;
    else delete state.manualUmr[currentRegion().id];
    if (state.incomeAuto) state.income = effectiveUmr(currentRegion());
    persist();
    renderUmr();
    elements.income.value = state.income || '';
  });
  elements.useUmr.addEventListener('click', () => {
    const amount = effectiveUmr(currentRegion());
    if (!amount) return;
    state.income = amount;
    state.incomeAuto = true;
    persist();
    renderAll();
    showToast('Gaji bersih disesuaikan kembali dengan nilai UMR/UMP acuan.');
  });
  elements.reset.addEventListener('click', () => {
    state.items = createDefaultBudget(currentRegion(), state.income);
    persist();
    renderPlanner();
    renderPlannerSummary();
    showToast('Rencana kembali ke estimasi awal wilayah.');
  });
  elements.add.addEventListener('click', () => {
    elements.form.reset();
    elements.dialog.showModal();
    elements.name.focus();
  });
  elements.form.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = elements.name.value.trim();
    if (!name) return;
    const icons = { 'Kebutuhan pokok': '🧺', Kewajiban: '🧾', Tabungan: '🐷', 'Gaya hidup': '✨' };
    state.items.push({
      id: createId(),
      name,
      category: elements.category.value,
      amount: Math.max(0, Number(elements.amount.value) || 0),
      icon: icons[elements.category.value] || '🧾',
    });
    elements.dialog.close();
    persist();
    renderPlanner();
    renderPlannerSummary();
    showToast('Pos rencana ditambahkan.');
  });
  elements.month.addEventListener('change', () => {
    if (!validMonth(elements.month.value)) return;
    state.selectedMonth = elements.month.value;
    persist();
    renderAll();
  });
  elements.transactionType.addEventListener('change', () => {
    appendOptions(elements.transactionCategory, TRANSACTION_CATEGORIES[elements.transactionType.value]);
  });
  elements.transactionForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const amount = Number(elements.transactionAmount.value);
    if (!finitePositive(amount) || !elements.transactionDate.value) {
      showToast('Masukkan nominal lebih dari nol dan tanggal yang valid.');
      return;
    }
    state.transactions.push({
      id: createId(),
      type: elements.transactionType.value,
      category: elements.transactionCategory.value,
      amount,
      date: elements.transactionDate.value,
      description: elements.transactionDescription.value.trim().slice(0, 80),
    });
    persist();
    elements.transactionForm.reset();
    elements.transactionType.value = 'expense';
    appendOptions(elements.transactionCategory, TRANSACTION_CATEGORIES.expense);
    elements.transactionDate.value = localDate();
    renderAll();
    showToast('Transaksi disimpan.');
  });
  elements.monthlyBudgetForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const amount = Number(elements.monthlyBudgetAmount.value);
    if (!finitePositive(amount)) {
      showToast('Batas anggaran harus lebih besar dari nol.');
      return;
    }
    const category = elements.monthlyBudgetCategory.value;
    state.monthlyBudgets[state.selectedMonth] = { ...monthBudget(), [category]: amount };
    persist();
    elements.monthlyBudgetForm.reset();
    renderMonthlyBudgets();
    showToast(`Batas ${category} disimpan untuk ${state.selectedMonth}.`);
  });
  elements.anakKosToggle.addEventListener('change', () => {
    state.anakKosMode = elements.anakKosToggle.checked;
    persist();
    elements.applyAnakKos.disabled = !state.anakKosMode;
    showToast(state.anakKosMode ? 'Mode Anak Kos aktif.' : 'Mode Anak Kos nonaktif.');
  });
  elements.applyAnakKos.addEventListener('click', applyAnakKosBudget);
  elements.goalForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = elements.goalName.value.trim();
    const targetAmount = Number(elements.goalTarget.value);
    if (!name || !finitePositive(targetAmount)) {
      showToast('Isi nama dan target dengan nominal yang valid.');
      return;
    }
    state.goals.push({
      id: createId(),
      name,
      targetAmount,
      currentAmount: 0,
      deadline: elements.goalDate.value,
      kind: 'savings',
    });
    persist();
    elements.goalForm.reset();
    renderAll();
    showToast('Target tabungan ditambahkan.');
  });
  elements.emergencyGoal.addEventListener('click', createEmergencyGoal);
  elements.themeToggle.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    persist();
    renderTheme();
  });
  elements.backupExport.addEventListener('click', () => downloadBackup(state));
  elements.recoveryExport.addEventListener('click', () => {
    const recovery = readRecoveryData(currentUser?.id);
    if (recovery) downloadRecoveryData(recovery);
    else showToast('Tidak ada salinan pemulihan yang tersedia.');
  });
  elements.backupImportTrigger.addEventListener('click', () => elements.backupImport.click());
  elements.backupImport.addEventListener('change', async () => {
    const [file] = elements.backupImport.files;
    if (!file) return;
    try {
      const imported = await readBackup(file);
      if (!window.confirm('Pulihkan cadangan? Data yang ada saat ini akan diganti.')) return;
      state = imported;
      if (!regions.some((region) => region.id === state.regionId)) state.regionId = regions[0].id;
      if (!state.selectedMonth) state.selectedMonth = monthFromDate();
      if (!state.items.length) state.items = createDefaultBudget(currentRegion(), state.income);
      persist();
      renderRegionOptions();
      renderAll();
      showToast('Cadangan berhasil dipulihkan.');
    } catch (error) {
      showToast(error.message || 'Cadangan tidak dapat dipulihkan.');
    } finally {
      elements.backupImport.value = '';
    }
  });
  elements.exportCsv.addEventListener('click', () => downloadReportCsv({ month: state.selectedMonth, transactions: state.transactions }));
  elements.exportExcel.addEventListener('click', () => downloadReportExcel({ month: state.selectedMonth, transactions: state.transactions }));
  elements.printReport.addEventListener('click', printReport);
  elements.legacyCsv.addEventListener('click', () => downloadCsv({
    region: currentRegion(),
    income: state.income,
    items: state.items,
    ...summarizeBudget(state.items, state.income, currentRegion()),
  }));
  elements.legacyPrint.addEventListener('click', () => printBudget({ region: currentRegion(), income: state.income, items: state.items }));
  window.addEventListener('offline', () => showToast('Kamu sedang offline. Data tersimpan di perangkat akan tetap tersedia.'));
}

function bindAccountEvents() {
  const openAccountDialog = (view = 'login') => {
    setAccountView(view);
    if (!accountService) {
      setAccountNotice(accountInitializationError
        || 'Fitur akun belum dikonfigurasi. Pengelola perlu mengatur Supabase dan deployment GitHub Pages.', 'error');
    }
    if (!elements.accountDialog.open) elements.accountDialog.showModal();
  };
  elements.accountOpen.addEventListener('click', () => openAccountDialog());
  elements.cloudRefresh.addEventListener('click', () => { void reloadAccountData(); });
  elements.accountDialogClose.addEventListener('click', () => elements.accountDialog.close());
  elements.profileDialogClose.addEventListener('click', () => elements.profileDialog.close());
  elements.loginTab.addEventListener('click', () => setAccountView('login'));
  elements.registerTab.addEventListener('click', () => setAccountView('register'));
  elements.registerName.addEventListener('input', () => elements.registerName.setCustomValidity(''));
  elements.forgotOpen.addEventListener('click', () => setAccountView('forgot'));
  elements.backToLogin.addEventListener('click', () => setAccountView('login'));
  elements.profileOpen.addEventListener('click', async () => {
    if (!currentUser) return;
    await loadAccountProfile(currentUser);
    elements.profileDialog.showModal();
  });
  elements.accountLogout.addEventListener('click', async () => {
    if (!accountService || !currentUser) return;
    elements.accountLogout.disabled = true;
    try {
      await accountService.signOut();
      await applyAccountSession(null, 'SIGNED_OUT');
    } catch (error) {
      showToast(`Logout gagal: ${accountErrorMessage(error)}`);
    } finally {
      elements.accountLogout.disabled = false;
    }
  });

  elements.loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!accountService) return openAccountDialog();
    setFormBusy(elements.loginForm, true);
    try {
      const { error } = await accountService.signIn({
        email: elements.loginEmail.value.trim(),
        password: elements.loginPassword.value,
      });
      if (error) throw error;
      const session = await accountService.getSession();
      if (session?.user) {
        if (!emailVerified(session.user)) {
          await applyAccountSession(session, 'SIGNED_IN');
          return;
        }
        await applyAccountSession(session, 'SIGNED_IN');
        elements.accountDialog.close();
        showToast('Berhasil masuk ke akun SakuPas.');
      } else {
        setAccountNotice('Periksa email untuk menyelesaikan verifikasi akun sebelum masuk.', 'success');
      }
    } catch (error) {
      setAccountNotice(accountErrorMessage(error), 'error');
    } finally {
      setFormBusy(elements.loginForm, false);
    }
  });

  elements.registerConfirmPassword.addEventListener('input', () => elements.registerConfirmPassword.setCustomValidity(''));
  elements.registerPassword.addEventListener('input', () => elements.registerConfirmPassword.setCustomValidity(''));
  elements.registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!accountService) return openAccountDialog('register');
    if (elements.registerPassword.value !== elements.registerConfirmPassword.value) {
      elements.registerConfirmPassword.setCustomValidity('Konfirmasi password harus sama.');
      elements.registerConfirmPassword.reportValidity();
      return;
    }
    const fullName = elements.registerName.value.trim();
    if (!fullName) {
      elements.registerName.setCustomValidity('Nama lengkap wajib diisi.');
      elements.registerName.reportValidity();
      return;
    }
    setFormBusy(elements.registerForm, true);
    try {
      const { data, error } = await accountService.signUp({
        fullName,
        email: elements.registerEmail.value.trim(),
        password: elements.registerPassword.value,
      });
      if (error) throw error;
      if (data.session?.user) {
        if (!emailVerified(data.session.user)) {
          await applyAccountSession(data.session, 'SIGNED_IN');
          return;
        }
        await applyAccountSession(data.session, 'SIGNED_IN');
        elements.accountDialog.close();
        showToast('Akun berhasil dibuat dan siap digunakan.');
      } else {
        setAccountNotice('Akun dibuat. Buka email verifikasi dari Supabase untuk mengaktifkan akun sebelum masuk.', 'success');
        elements.registerForm.reset();
      }
    } catch (error) {
      setAccountNotice(accountErrorMessage(error), 'error');
    } finally {
      setFormBusy(elements.registerForm, false);
    }
  });

  elements.forgotForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!accountService) return openAccountDialog('forgot');
    setFormBusy(elements.forgotForm, true);
    try {
      await accountService.requestPasswordReset(elements.forgotEmail.value.trim());
      setAccountNotice('Jika email tersebut terdaftar, tautan pemulihan sudah dikirim. Periksa kotak masuk dan folder spam.', 'success');
    } catch (error) {
      setAccountNotice(accountErrorMessage(error), 'error');
    } finally {
      setFormBusy(elements.forgotForm, false);
    }
  });

  elements.resetConfirmPassword.addEventListener('input', () => elements.resetConfirmPassword.setCustomValidity(''));
  elements.resetPassword.addEventListener('input', () => elements.resetConfirmPassword.setCustomValidity(''));
  elements.resetForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!accountService) return openAccountDialog('reset');
    if (elements.resetPassword.value !== elements.resetConfirmPassword.value) {
      elements.resetConfirmPassword.setCustomValidity('Konfirmasi password harus sama.');
      elements.resetConfirmPassword.reportValidity();
      return;
    }
    setFormBusy(elements.resetForm, true);
    try {
      await accountService.updatePassword(elements.resetPassword.value);
      elements.resetForm.reset();
      setAccountNotice('Password berhasil diperbarui. Kamu sekarang dapat menggunakan password baru.', 'success');
      setTimeout(() => {
        if (elements.accountDialog.open) elements.accountDialog.close();
      }, 1000);
    } catch (error) {
      setAccountNotice(accountErrorMessage(error), 'error');
    } finally {
      setFormBusy(elements.resetForm, false);
    }
  });

  elements.profileAvatar.addEventListener('change', () => {
    const [file] = elements.profileAvatar.files;
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      elements.profileAvatar.value = '';
      showToast('Gunakan foto JPG, PNG, atau WebP hingga 5 MB.');
      return;
    }
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    avatarPreviewUrl = URL.createObjectURL(file);
    elements.profileAvatarPreview.src = avatarPreviewUrl;
    elements.profileAvatarPreview.hidden = false;
    elements.profileAvatarPlaceholder.hidden = true;
  });
  elements.profileForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!accountService || !currentUser) return;
    setFormBusy(elements.profileForm, true);
    try {
      const name = elements.profileName.value.trim();
      if (!name) throw new Error('Nama lengkap wajib diisi.');
      let profile = await accountService.updateProfile(currentUser.id, name);
      const [photo] = elements.profileAvatar.files;
      if (photo) profile = await accountService.uploadAvatar(currentUser.id, photo);
      currentUser.user_metadata = { ...currentUser.user_metadata, full_name: name };
      elements.profileName.value = profile.fullName;
      elements.profileAvatarPreview.src = profile.avatarUrl;
      elements.profileAvatarPreview.hidden = !profile.avatarUrl;
      elements.profileAvatarPlaceholder.hidden = Boolean(profile.avatarUrl);
      elements.profileAvatar.value = '';
      if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
      avatarPreviewUrl = '';
      renderAccountActions();
      elements.profileDialog.close();
      showToast('Profil berhasil diperbarui.');
    } catch (error) {
      showToast(`Profil belum dapat disimpan: ${accountErrorMessage(error)}`);
    } finally {
      setFormBusy(elements.profileForm, false);
    }
  });

  elements.changeConfirmPassword.addEventListener('input', () => elements.changeConfirmPassword.setCustomValidity(''));
  elements.changePassword.addEventListener('input', () => elements.changeConfirmPassword.setCustomValidity(''));
  elements.changePasswordForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!accountService || !currentUser) return;
    if (elements.changePassword.value !== elements.changeConfirmPassword.value) {
      elements.changeConfirmPassword.setCustomValidity('Konfirmasi password harus sama.');
      elements.changeConfirmPassword.reportValidity();
      return;
    }
    setFormBusy(elements.changePasswordForm, true);
    try {
      await accountService.updatePassword(elements.changePassword.value);
      elements.changePasswordForm.reset();
      showToast('Password berhasil diganti.');
    } catch (error) {
      showToast(`Password belum dapat diganti: ${accountErrorMessage(error)}`);
    } finally {
      setFormBusy(elements.changePasswordForm, false);
    }
  });

  elements.deleteAccount.addEventListener('click', async () => {
    if (!accountService || !currentUser) return;
    const confirmed = window.confirm('Hapus akun dan seluruh data cloud secara permanen? Tindakan ini tidak dapat dibatalkan.');
    if (!confirmed) return;
    const userId = currentUser.id;
    elements.deleteAccount.disabled = true;
    try {
      await accountService.deleteAccount();
      await accountService.clearSession();
      if (!clearUserData(userId)) throw new Error('Akun di server sudah dihapus, tetapi cache perangkat gagal dibersihkan. Hapus data situs dari pengaturan browser.');
      await applyAccountSession(null, 'SIGNED_OUT');
      elements.profileDialog.close();
      setAccountView('login');
      setAccountNotice('Akun dan data cloud berhasil dihapus.', 'success');
      elements.accountDialog.showModal();
    } catch (error) {
      showToast(`Akun belum dapat dihapus: ${accountErrorMessage(error)}`);
    } finally {
      elements.deleteAccount.disabled = false;
    }
  });
}

function validRegionData(data) {
  return Array.isArray(data) && data.length > 0 && data.every((region) => region
    && typeof region.id === 'string'
    && typeof region.nama_daerah === 'string'
    && region.estimasi_dasar
    && typeof region.estimasi_dasar === 'object');
}

async function init() {
  try {
    const response = await fetch('./data/data-umr.json');
    if (!response.ok) throw new Error(`Data daerah gagal dimuat (${response.status}).`);
    const data = await response.json();
    if (!validRegionData(data)) throw new Error('Format data wilayah belum valid.');
    regions = data;
  } catch (error) {
    const errorPanel = document.createElement('section');
    errorPanel.className = 'panel load-error';
    const title = document.createElement('h1');
    title.textContent = 'Data wilayah belum dapat dimuat';
    const message = document.createElement('p');
    message.textContent = `${error.message} Buka aplikasi melalui web server lalu muat ulang halaman.`;
    errorPanel.append(title, message);
    document.querySelector('main').replaceChildren(errorPanel);
    console.error('SakuPas: inisialisasi data gagal.', error);
    return;
  }
  state = loadState() || emptyState();
  if (!regions.some((region) => region.id === state.regionId)) state.regionId = regions[0].id;
  if (!state.selectedMonth) state.selectedMonth = monthFromDate();
  if (!state.items.length) state.items = createDefaultBudget(currentRegion(), state.income);
  renderRegionOptions();
  appendOptions(elements.transactionCategory, TRANSACTION_CATEGORIES.expense);
  appendOptions(elements.monthlyBudgetCategory, BUDGET_CATEGORIES);
  elements.transactionDate.value = localDate();
  elements.goalDate.min = localDate();
  bindEvents();
  bindAccountEvents();
  bindAppNavigation();
  bindInstallPrompt();
  void registerAppServiceWorker();
  persist();
  renderAll();
  renderAccountActions();
  const warning = getRecoveryStatus();
  if (warning) {
    elements.recoveryExport.hidden = !readRecoveryData();
    showToast(warning);
  }

  try {
    accountService = await initializeAccount();
    if (!accountService) {
      setAccountFormsEnabled(false);
      renderAccountActions();
      return;
    }
    setAccountFormsEnabled(true);
    accountSubscription = accountService.onAuthStateChange((event, session) => {
      window.setTimeout(() => { void applyAccountSession(session, event); }, 0);
    });
    await applyAccountSession(
      await accountService.getSession(),
      passwordRecoveryRedirect ? 'PASSWORD_RECOVERY' : 'INITIAL_SESSION',
    );
  } catch (error) {
    accountInitializationError = accountErrorMessage(error);
    setAccountFormsEnabled(false);
    setAccountStatus('Akun tidak tersedia', 'error');
    console.error('SakuPas: layanan akun gagal diinisialisasi.', error);
  }
}

init();
