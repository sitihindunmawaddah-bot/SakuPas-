import { formatRupiah } from './budget.js';

function downloadBlob(blob, filename) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

function reportRows({ month, transactions }) {
  const monthly = transactions.filter((item) => item.date.startsWith(month));
  const income = monthly.filter((item) => item.type === 'income').reduce((sum, item) => sum + item.amount, 0);
  const expense = monthly.filter((item) => item.type === 'expense').reduce((sum, item) => sum + item.amount, 0);
  return [
    ['SakuPas — Laporan Bulanan'],
    ['Periode', month],
    ['Total pemasukan', income],
    ['Total pengeluaran', expense],
    ['Saldo transaksi', income - expense],
    [],
    ['Tanggal', 'Jenis', 'Kategori', 'Catatan', 'Nominal'],
    ...monthly.slice().sort((a, b) => a.date.localeCompare(b.date))
      .map((item) => [item.date, item.type === 'income' ? 'Pemasukan' : 'Pengeluaran', item.category, item.description, item.amount]),
  ];
}

export function downloadCsv({ region, income, items, total, remaining }) {
  const rows = [
    ['SakuPas — Rincian Anggaran'],
    ['Domisili', region.nama_daerah],
    ['Gaji bersih bulanan', income],
    [],
    ['Nama pos', 'Kategori', 'Nominal per bulan'],
    ...items.map(({ name, category, amount }) => [name, category, Math.round(Number(amount) || 0)]),
    [],
    ['Total rencana', Math.round(Number(total) || 0)],
    ['Sisa uang', Math.round(Number(remaining) || 0)],
  ];
  const content = `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
  downloadBlob(new Blob([content], { type: 'text/csv;charset=utf-8;' }), `sakupas-anggaran-${new Date().toISOString().slice(0, 10)}.csv`);
}

export function downloadReportCsv(report) {
  const content = `\uFEFF${reportRows(report).map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
  downloadBlob(new Blob([content], { type: 'text/csv;charset=utf-8;' }), `sakupas-laporan-${report.month}.csv`);
}

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function downloadReportExcel(report) {
  const table = reportRows(report).map((row) => `<Row>${row.map((value) => {
    const type = typeof value === 'number' && Number.isFinite(value) ? 'Number' : 'String';
    return `<Cell><Data ss:Type="${type}">${xmlEscape(value)}</Data></Cell>`;
  }).join('')}</Row>`).join('');
  const workbook = `<?xml version="1.0" encoding="UTF-8"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Laporan"><Table>${table}</Table></Worksheet></Workbook>`;
  downloadBlob(new Blob([workbook], { type: 'application/vnd.ms-excel;charset=utf-8;' }), `sakupas-laporan-${report.month}.xml`);
}

export function downloadBackup(state) {
  const backup = {
    app: 'SakuPas',
    exportedAt: new Date().toISOString(),
    ...state,
  };
  downloadBlob(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8;' }), `sakupas-cadangan-${new Date().toISOString().slice(0, 10)}.json`);
}

export function downloadRecoveryData(content) {
  downloadBlob(new Blob([content], { type: 'application/json;charset=utf-8;' }), `sakupas-pemulihan-mentah-${new Date().toISOString().slice(0, 10)}.json`);
}

export function printBudget({ region, income, items }) {
  const previousTitle = document.title;
  document.title = `Anggaran SakuPas — ${region.nama_daerah} — ${formatRupiah(income)}`;
  window.addEventListener('afterprint', () => { document.title = previousTitle; }, { once: true });
  window.print();
}

export function printReport() {
  const restore = () => document.body.classList.remove('printing-report');
  document.body.classList.add('printing-report');
  window.addEventListener('afterprint', restore, { once: true });
  window.print();
}
