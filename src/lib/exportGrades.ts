import * as XLSX from 'xlsx';

function escapeCsv(val: unknown): string {
  const str = val == null ? '' : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsvWithBom(filename: string, headers: string[], rows: unknown[][]) {
  const lines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((r) => r.map(escapeCsv).join(',')),
  ];
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadXlsx(opts: {
  filename: string;
  sheetName: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  isRTL: boolean;
}) {
  const aoa = [opts.headers, ...opts.rows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Auto-size columns cleanly so Arabic names & timestamps fit without truncation
  ws['!cols'] = opts.headers.map((h, colIdx) => {
    let maxLen = String(h).length;
    for (const r of opts.rows) {
      const cellLen = String(r[colIdx] ?? '').length;
      if (cellLen > maxLen) maxLen = cellLen;
    }
    return { wch: Math.min(48, Math.max(12, maxLen + 4)) };
  });

  ws['!views'] = [{ rightToLeft: opts.isRTL }];

  const wb = XLSX.utils.book_new();
  const safeSheet = opts.sheetName.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Grades';
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  XLSX.writeFile(wb, opts.filename);
}

export function openPrintableReport(opts: {
  title: string;
  subtitle: string;
  stats: Array<{ label: string; value: string | number }>;
  headers: string[];
  rows: Array<Array<string | number>>;
  isRTL: boolean;
}) {
  const dir = opts.isRTL ? 'rtl' : 'ltr';
  const ths = opts.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
  const trs = opts.rows
    .map(
      (r) =>
        `<tr>${r.map((c) => `<td>${escapeHtml(String(c ?? ''))}</td>`).join('')}</tr>`,
    )
    .join('');

  const statCards = opts.stats
    .map(
      (s) => `
      <div class="stat">
        <div class="stat-label">${escapeHtml(s.label)}</div>
        <div class="stat-val">${escapeHtml(String(s.value))}</div>
      </div>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="${opts.isRTL ? 'ar' : 'en'}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(opts.title)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet" />
  <style>
    body { font-family: 'Cairo', system-ui, sans-serif; color: #1A1A1A; margin: 24px; background: #fff; }
    .head { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #D08030; padding-bottom: 12px; margin-bottom: 18px; }
    .brand { font-weight: 800; font-size: 18px; color: #1B1B1B; }
    .brand span { color: #C46339; }
    h1 { margin: 0; font-size: 20px; font-weight: 800; }
    .sub { color: #5F5A54; font-size: 13px; margin-top: 2px; }
    .stats { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 18px; }
    .stat { border: 1px solid #E6DDD2; background: #FAF7F2; border-radius: 10px; padding: 8px 14px; min-width: 110px; }
    .stat-label { font-size: 11px; color: #5F5A54; font-weight: 700; }
    .stat-val { font-size: 17px; font-weight: 800; color: #1A1A1A; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #E6DDD2; padding: 7px 10px; text-align: start; }
    th { background: #1B1B1B; color: #fff; font-weight: 700; }
    tr:nth-child(even) td { background: #FAF7F2; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <div class="head">
    <div>
      <h1>${escapeHtml(opts.title)}</h1>
      <div class="sub">${escapeHtml(opts.subtitle)}</div>
    </div>
    <div class="brand">NELEARN <span>نيليرن</span></div>
  </div>
  <div class="stats">${statCards}</div>
  <table>
    <thead><tr>${ths}</tr></thead>
    <tbody>${trs}</tbody>
  </table>
  <script>window.onload = () => { setTimeout(() => window.print(), 300); };</script>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
