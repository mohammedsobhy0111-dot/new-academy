import React, { useState } from 'react';
import { Check, Copy, MessageCircle, Printer, X } from 'lucide-react';
import { buildCenterWhatsAppLink, type StudentMonthlyReportData } from '../../types/center';

interface MonthlyReportModalProps {
  report: StudentMonthlyReportData | null;
  onClose: () => void;
}

export const MonthlyReportModal: React.FC<MonthlyReportModalProps> = ({ report, onClose }) => {
  const [copied, setCopied] = useState(false);

  if (!report) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(report.formattedReportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const whatsappUrl = buildCenterWhatsAppLink(
    report.student.parentPhone,
    report.formattedReportText
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1E2E]/55 backdrop-blur-[2px] flex items-center justify-center p-4 print:static print:bg-white print:p-0"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#E5E0D5] rounded-2xl max-w-2xl w-full shadow-xl overflow-hidden print:border-none print:shadow-none print:max-w-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E5E0D5] flex items-center justify-between print:hidden">
          <div>
            <h3 className="text-base font-bold text-[#0F1E2E]">
              معاينة التقرير الشهري التلقائي لولي الأمر
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              {report.student.fullName} (#{report.student.studentCode}) · شهر {report.monthLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#334155] hover:bg-[#F3EFE6] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto print:max-h-none print:overflow-visible print:p-4">
          {/* Printable Report Header */}
          <div className="border-b border-[#E5E0D5] pb-4 flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold text-[#0B3B32]">سنتر نيو أكاديمي التعليمي</p>
              <h4 className="text-lg font-extrabold text-[#0F1E2E] mt-1">
                التقرير الشهري لأداء الطالب: {report.student.fullName}
              </h4>
              <p className="text-xs text-[#4A5568] mt-1">
                المعلم: {report.teacher.name} ({report.teacher.subject}) · {report.student.gradeLevel}
              </p>
            </div>
            <div className="text-left text-xs text-[#4A5568] tabular-nums">
              <p className="font-mono font-bold text-[#0B3B32] text-sm">
                كود #{report.student.studentCode}
              </p>
              <p className="mt-0.5">
                {report.term} · شهر {report.monthLabel}
              </p>
              <p className="mt-0.5">{report.student.groupName}</p>
            </div>
          </div>

          {/* 4 Summary Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-[#FAF8F5] rounded-xl p-3.5">
              <span className="text-[11px] text-[#64748B] block">نسبة الحضور</span>
              <span className="text-lg font-extrabold text-[#0F1E2E] tabular-nums">
                {report.attendancePercent}%
              </span>
              <span className="text-[11px] text-[#64748B] block tabular-nums">
                {report.presentCount} من {report.sessionsCount} حصص
              </span>
            </div>

            <div className="bg-[#FAF8F5] rounded-xl p-3.5">
              <span className="text-[11px] text-[#64748B] block">متوسط الامتحانات</span>
              <span className="text-lg font-extrabold text-[#0B3B32] tabular-nums">
                {report.avgExamPercent !== null ? `${report.avgExamPercent}%` : '—'}
              </span>
              <span className="text-[11px] text-[#64748B] block tabular-nums">
                {report.examCount} اختبارات
              </span>
            </div>

            <div className="bg-[#FAF8F5] rounded-xl p-3.5">
              <span className="text-[11px] text-[#64748B] block">الواجب والتسميع</span>
              <span className="text-lg font-extrabold text-[#0F1E2E] tabular-nums">
                {report.homeworkPercent}%
              </span>
              <span className="text-[11px] text-[#64748B] block tabular-nums">
                تسميع {report.recitationPercent}% · نشاط {report.activityPercent}%
              </span>
            </div>

            <div className="bg-[#FAF8F5] rounded-xl p-3.5">
              <span className="text-[11px] text-[#64748B] block">المصاريف الشهرية</span>
              <span
                className={`text-sm font-extrabold block mt-0.5 ${
                  report.monthlyRemaining === 0
                    ? 'text-emerald-700'
                    : report.monthlyPaid > 0
                    ? 'text-[#8A641E]'
                    : 'text-red-700'
                }`}
              >
                {report.feeStatusLabel}
              </span>
              <span className="text-[11px] text-[#64748B] block tabular-nums">
                {report.monthlyPaid} / {report.monthlyDue} ج.م
              </span>
            </div>
          </div>

          {/* Absence Breakdown & Evaluation */}
          <div className="bg-[#FAF8F5] rounded-xl p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4A5568] tabular-nums">
              <span>ولي الأمر: {report.student.parentName} ({report.student.parentPhone})</span>
              <span>
                غياب بعذر: {report.excusedAbsenceCount} · غياب بدون عذر:{' '}
                <strong className={report.unexcusedAbsenceCount > 0 ? 'text-red-700' : ''}>
                  {report.unexcusedAbsenceCount}
                </strong>
              </span>
            </div>
            <div className="pt-2 border-t border-[#E5E0D5]">
              <p className="text-sm font-bold text-[#0F1E2E]">{report.evaluationTitle}</p>
              <p className="text-xs leading-relaxed text-[#334155] mt-1">{report.summaryText}</p>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
            >
              <MessageCircle className="w-4 h-4" />
              إرسال عبر واتساب لولي الأمر
            </a>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E5E0D5] hover:bg-[#FAF8F5] text-[#0F1E2E] text-xs font-semibold cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
              {copied ? 'تم النسخ' : 'نسخ نص التقرير'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E5E0D5] hover:bg-[#FAF8F5] text-[#0F1E2E] text-xs font-semibold cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              طباعة / حفظ PDF
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#0B3B32] text-white text-xs font-semibold hover:bg-[#093029] cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
