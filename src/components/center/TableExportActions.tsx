import React, { useState } from 'react';
import { Check, Copy, FileSpreadsheet } from 'lucide-react';
import {
  copyTableForSpreadsheet,
  exportTableToCsv,
  type TableCellValue,
} from '../../utils/tableExport';

interface TableExportActionsProps {
  filename: string;
  headers: string[];
  rows: TableCellValue[][];
  disabled?: boolean;
}

export const TableExportActions: React.FC<TableExportActionsProps> = ({
  filename,
  headers,
  rows,
  disabled = false,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCsv = () => {
    if (disabled || rows.length === 0) return;
    exportTableToCsv(filename, headers, rows);
  };

  const handleCopy = async () => {
    if (disabled || rows.length === 0) return;
    const ok = await copyTableForSpreadsheet(headers, rows);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isDisabled = disabled || rows.length === 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={isDisabled}
        onClick={handleCsv}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E0D5] bg-white hover:bg-[#FAF8F5] disabled:opacity-45 text-xs font-semibold text-[#0F1E2E] cursor-pointer whitespace-nowrap shrink-0"
      >
        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
        تصدير جدول CSV / Excel
      </button>

      <button
        type="button"
        disabled={isDisabled}
        onClick={handleCopy}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E0D5] bg-white hover:bg-[#FAF8F5] disabled:opacity-45 text-xs font-semibold text-[#0F1E2E] cursor-pointer whitespace-nowrap shrink-0"
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-emerald-700" />
        ) : (
          <Copy className="w-3.5 h-3.5 text-[#0B3B32]" />
        )}
        {copied ? 'تم نسخ الجدول' : 'نسخ الجدول'}
      </button>
    </div>
  );
};
