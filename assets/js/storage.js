const STORAGE_KEY = 'sakupas-state-v1';
const RECOVERY_KEY = 'sakupas-state-recovery-v1';
const PLANNER_CATEGORIES = ['Kebutuhan pokok', 'Kewajiban', 'Tabungan', 'Gaya hidup'];
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const recoveryWarnings = new Map();

function scopedKey(key, userId) {
  return userId ? `${key}:${userId}` : key;
}

function validDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : 0;
}

function normalizeState(input) {
  const saved = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const budgets = {};
  if (saved.monthlyBudgets && typeof saved.monthlyBudgets === 'object') {
    for (const [month, entries] of Object.entries(saved.monthlyBudgets)) {
      if (!MONTH_PATTERN.test(month) || !entries || typeof entries !== 'object') continue;
      budgets[month] = Object.fromEntries(
        Object.entries(entries)
          .filter(([category]) => typeof category === 'string' && category.length <= 40)
          .map(([category, amount]) => [category, validAmount(amount)])
          .filter(([, amount]) => amount > 0),
      );
    }
  }

  const transactions = Array.isArray(saved.transactions)
    ? saved.transactions.filter((item) => item && typeof item === 'object'
      && (item.type === 'income' || item.type === 'expense')
      && typeof item.id === 'string'
      && typeof item.category === 'string'
      && validDate(item.date)
      && validAmount(item.amount) > 0)
      .map((item) => ({
        id: item.id,
        type: item.type,
        category: item.category.slice(0, 40),
        amount: validAmount(item.amount),
        date: item.date,
        description: typeof item.description === 'string' ? item.description.slice(0, 80) : '',
      }))
    : [];
  const goals = Array.isArray(saved.goals)
    ? saved.goals.filter((goal) => goal && typeof goal === 'object'
      && typeof goal.id === 'string'
      && typeof goal.name === 'string'
      && validAmount(goal.targetAmount) > 0)
      .map((goal) => ({
        id: goal.id,
        name: goal.name.slice(0, 50),
        targetAmount: validAmount(goal.targetAmount),
        currentAmount: Math.min(validAmount(goal.currentAmount), validAmount(goal.targetAmount)),
        deadline: validDate(goal.deadline) ? goal.deadline : '',
        kind: goal.kind === 'emergency' ? 'emergency' : 'savings',
      }))
    : [];
  const manualUmr = {};
  if (saved.manualUmr && typeof saved.manualUmr === 'object') {
    for (const [regionId, amount] of Object.entries(saved.manualUmr)) {
      const value = validAmount(amount);
      if (value > 0) manualUmr[regionId] = value;
    }
  }

  return {
    schemaVersion: 2,
    regionId: typeof saved.regionId === 'string' ? saved.regionId : '',
    income: validAmount(saved.income),
    incomeAuto: saved.incomeAuto === true,
    items: Array.isArray(saved.items)
      ? saved.items.filter((item) => item && typeof item.name === 'string')
        .map((item, index) => ({
          id: typeof item.id === 'string' ? item.id : `legacy-item-${index}`,
          name: item.name.trim().slice(0, 40) || 'Pos anggaran',
          category: PLANNER_CATEGORIES.includes(item.category) ? item.category : 'Kebutuhan pokok',
          amount: validAmount(item.amount),
          icon: typeof item.icon === 'string' ? item.icon.slice(0, 8) : '🧾',
        }))
      : [],
    transactions,
    monthlyBudgets: budgets,
    goals,
    manualUmr,
    theme: saved.theme === 'dark' ? 'dark' : 'light',
    anakKosMode: saved.anakKosMode === true,
    selectedMonth: typeof saved.selectedMonth === 'string' && MONTH_PATTERN.test(saved.selectedMonth) ? saved.selectedMonth : '',
  };
}

export function loadState(userId = '') {
  const key = scopedKey(STORAGE_KEY, userId);
  let saved;
  try {
    saved = window.localStorage.getItem(key);
  } catch (error) {
    console.warn('SakuPas: penyimpanan browser tidak dapat dibaca.', error);
    return null;
  }
  if (!saved) return null;
  try {
    const state = JSON.parse(saved);
    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      saveRecoveryCopy(saved, userId);
      return null;
    }
    return normalizeState(state);
  } catch (error) {
    saveRecoveryCopy(saved, userId);
    console.warn('SakuPas: data tersimpan tidak dapat dibaca.', error);
    return null;
  }
}

function saveRecoveryCopy(content, userId = '') {
  try {
    window.localStorage.setItem(scopedKey(RECOVERY_KEY, userId), content);
    recoveryWarnings.set(userId, 'Data lama tidak terbaca; salinan mentah disimpan untuk pemulihan.');
  } catch (error) {
    recoveryWarnings.set(userId, 'Data lama tidak terbaca dan browser gagal menyimpan salinan pemulihan.');
    console.error('SakuPas: salinan pemulihan gagal disimpan.', error);
  }
}

export function getRecoveryStatus(userId = '') {
  return recoveryWarnings.get(userId) || '';
}

export function readRecoveryData(userId = '') {
  try {
    return window.localStorage.getItem(scopedKey(RECOVERY_KEY, userId)) || '';
  } catch (error) {
    console.warn('SakuPas: salinan pemulihan tidak dapat dibaca.', error);
    return '';
  }
}

export function saveState(state, userId = '') {
  try {
    window.localStorage.setItem(scopedKey(STORAGE_KEY, userId), JSON.stringify(normalizeState(state)));
    return true;
  } catch (error) {
    console.warn('SakuPas: perubahan tidak dapat disimpan di browser.', error);
    return false;
  }
}

export function clearUserData(userId) {
  if (!userId) return false;
  try {
    window.localStorage.removeItem(scopedKey(STORAGE_KEY, userId));
    window.localStorage.removeItem(scopedKey(RECOVERY_KEY, userId));
    recoveryWarnings.delete(userId);
    return true;
  } catch (error) {
    console.error('SakuPas: cache akun gagal dihapus.', error);
    return false;
  }
}

export async function readBackup(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch (error) {
    throw new Error('Berkas cadangan bukan JSON yang valid.', { cause: error });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Format berkas cadangan tidak dikenali.');
  }
  const hasState = Array.isArray(parsed.transactions) || Array.isArray(parsed.items) || typeof parsed.regionId === 'string';
  if ((parsed.app && parsed.app !== 'SakuPas') || !hasState) {
    throw new Error('Berkas ini bukan cadangan SakuPas yang didukung.');
  }
  return normalizeState(parsed);
}
