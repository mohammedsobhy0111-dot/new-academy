export type TableCellValue = string | number | boolean | null | undefined;

function normalizeCell(val: TableCellValue): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\r?\n/g, ' ').trim();
}

function escapeCsvCell(val: TableCellValue): string {
  const str = normalizeCell(val);
  if (/[",\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports structured data as a UTF-8 BOM CSV file that opens cleanly
 * in Microsoft Excel and Google Sheets with full Arabic support.
 */
export function exportTableToCsv(
  filename: string,
  headers: string[],
  rows: TableCellValue[][]
): void {
  if (typeof window === 'undefined') return;
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  const csvContent = `\uFEFF${[headerLine, ...dataLines].join('\r\n')}`;

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  link.href = url;
  link.setAttribute('download', safeName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Copies table data as Tab-Separated Values (TSV) so pasting directly into
 * Excel, Google Sheets, or Word preserves every column cleanly.
 */
export async function copyTableForSpreadsheet(
  headers: string[],
  rows: TableCellValue[][]
): Promise<boolean> {
  const headerLine = headers.map(normalizeCell).join('\t');
  const dataLines = rows.map((row) => row.map(normalizeCell).join('\t'));
  const tsv = [headerLine, ...dataLines].join('\n');

  try {
    await navigator.clipboard.writeText(tsv);
    return true;
  } catch {
    return false;
  }
}
