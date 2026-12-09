export const CATEGORIES = ['Kebutuhan pokok', 'Kewajiban', 'Tabungan', 'Gaya hidup'];
export const CATEGORY_COLORS = {
  'Kebutuhan pokok': '#74a970',
  'Kewajiban': '#e7aa64',
  'Tabungan': '#587fb3',
  'Gaya hidup': '#c37aa3',
};
export const TRANSACTION_CATEGORIES = {
  income: ['Gaji', 'Freelance', 'Bonus', 'Investasi', 'Hadiah', 'Lainnya'],
  expense: ['Kebutuhan pokok', 'Tempat tinggal', 'Makan', 'Transportasi', 'Tagihan', 'Kesehatan', 'Pendidikan', 'Hiburan', 'Belanja', 'Tabungan', 'Lainnya'],
};
export const BUDGET_CATEGORIES = TRANSACTION_CATEGORIES.expense;
export const CHART_COLORS = ['#74a970', '#e7aa64', '#587fb3', '#c37aa3', '#54a6a0', '#8e79b8', '#d1785e', '#93a84f', '#75879d', '#cfaa4e', '#879084'];

export function createId() {
  return globalThis.crypto?.randomUUID?.() || `sakupas-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function formatRupiah(value) {
  const amount = Math.max(0, Math.round(Number(value) || 0));
  return `Rp${new Intl.NumberFormat('id-ID').format(amount)}`;
}

export function resolveUmr(region, manualValue = 0) {
  const official = Number(region?.umr);
  if (Number.isFinite(official) && official > 0) return official;
  const manual = Number(manualValue);
  return Number.isFinite(manual) && manual > 0 ? manual : 0;
}

export function createDefaultBudget(region, income) {
  const estimates = region?.estimasi_dasar || {};
  const essentials = [
    { id: createId(), name: 'Kos / tempat tinggal', category: 'Kebutuhan pokok', amount: Number(estimates.kos) || 0, icon: '🏠' },
    { id: createId(), name: 'Makan', category: 'Kebutuhan pokok', amount: Number(estimates.makan) || 0, icon: '🍛' },
    { id: createId(), name: 'Transportasi', category: 'Kebutuhan pokok', amount: Number(estimates.transport) || 0, icon: '🚌' },
    { id: createId(), name: 'Utilitas & kuota', category: 'Kebutuhan pokok', amount: Number(estimates.utilitas_kuota) || 0, icon: '📱' },
  ];
  const baseTotal = essentials.reduce((sum, item) => sum + item.amount, 0);
  const remainder = Math.max(0, Math.round((Number(income) || 0) - baseTotal));
  if (remainder > 0) {
    essentials.push({ id: createId(), name: 'Tabungan / dana darurat', category: 'Tabungan', amount: Math.round(remainder * 0.5), icon: '🐷' });
    essentials.push({ id: createId(), name: 'Kebutuhan fleksibel', category: 'Gaya hidup', amount: remainder - Math.round(remainder * 0.5), icon: '☕' });
  }
  return essentials;
}

export function summarizeBudget(items, income, region) {
  const total = items.reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0);
  const salary = Math.max(0, Number(income) || 0);
  const essentials = region?.estimasi_dasar ? Object.values(region.estimasi_dasar).reduce((sum, value) => sum + (Number(value) || 0), 0) : 0;
  const grouped = Object.fromEntries(CATEGORIES.map((category) => [category, items.filter((item) => item.category === category).reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0)]));
  return { total, remaining: salary - total, salary, essentials, essentialGap: Math.max(0, essentials - salary), grouped };
}

export function salaryStatus(income, umr) {
  const salary = Number(income) || 0;
  if (!salary) return { text: 'Masukkan pendapatan untuk melihat perbandingan UMR.', level: 'neutral' };
  const reference = Number(umr);
  if (!Number.isFinite(reference) || reference <= 0) return { text: 'Referensi UMR resmi belum tersedia untuk daerah ini.', level: 'neutral' };
  const ratio = salary / reference;
  if (ratio < 0.95) return { text: `Di bawah UMR — ${formatRupiah(reference - salary)} di bawah referensi UMR.`, level: 'below' };
  if (ratio > 1.05) return { text: `Di atas UMR — ${formatRupiah(salary - reference)} di atas referensi UMR.`, level: 'above' };
  return { text: 'Setara UMR — pendapatanmu berada di kisaran referensi UMR.', level: 'equal' };
}

export function summarizeTransactions(transactions, month) {
  const current = transactions.filter((item) => item.date.startsWith(month));
  const income = current.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amount, 0);
  const expense = current.filter((item) => item.type === 'expense').reduce((sum, item) => sum + item.amount, 0);
  const byCategory = Object.fromEntries(BUDGET_CATEGORIES.map((category) => [category, 0]));
  current.filter((item) => item.type === 'expense').forEach((item) => {
    byCategory[item.category] = (byCategory[item.category] || 0) + item.amount;
  });
  return { income, expense, balance: income - expense, byCategory, transactions: current };
}
