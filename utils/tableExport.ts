import type { Column } from '../components/ui/DataTable';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function extractValue<T extends Record<string, any>>(row: T, col: Column<T>): string | number {
  if (col.exportValue) return col.exportValue(row);
  const val = row[col.key];
  if (val == null) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  return val;
}

function downloadBlob(content: string | ArrayBuffer, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeCSV(val: string | number): string {
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// ─── CSV Export ──────────────────────────────────────────────────────────────

export function exportToCSV<T extends Record<string, any>>(
  data: T[],
  columns: Column<T>[],
  filename: string,
) {
  // Skip internal columns (like __select)
  const exportCols = columns.filter((c) => !c.key.startsWith('__'));
  const headers = exportCols.map((c) => escapeCSV(c.header)).join(',');
  const rows = data.map((row) =>
    exportCols.map((c) => escapeCSV(extractValue(row, c))).join(','),
  );
  const csv = '\uFEFF' + [headers, ...rows].join('\n'); // BOM for Excel UTF-8
  downloadBlob(csv, `${filename}.csv`, 'text/csv;charset=utf-8;');
}

// ─── Excel Export (lazy-loaded) ──────────────────────────────────────────────

export async function exportToExcel<T extends Record<string, any>>(
  data: T[],
  columns: Column<T>[],
  filename: string,
) {
  const XLSX = await import('xlsx');
  const exportCols = columns.filter((c) => !c.key.startsWith('__'));

  const wsData = [
    exportCols.map((c) => c.header),
    ...data.map((row) => exportCols.map((c) => extractValue(row, c))),
  ];

  const ws = XLSX.utils.aoa_to_sheet(wsData);

  // Auto-size columns
  ws['!cols'] = exportCols.map((col, i) => {
    const maxLen = Math.max(
      col.header.length,
      ...data.slice(0, 100).map((row) => String(extractValue(row, col)).length),
    );
    return { wch: Math.min(maxLen + 2, 50) };
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  XLSX.writeFile(wb, `${filename}.xlsx`);
}
