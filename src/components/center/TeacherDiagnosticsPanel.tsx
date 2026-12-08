import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Compass,
  TrendingUp,
  X,
} from 'lucide-react';
import type { TeacherDiagnosticIssue } from '../../types/center';
import { diagnoseTeacherIssues, type TeacherLiveAnalytics } from '../../utils/centerAnalyticsEngine';
import { useCenterStore } from '../../context/CenterStoreContext';

interface TeacherDiagnosticsPanelProps {
  teacherId: string;
  analytics: TeacherLiveAnalytics;
  viewerRole: 'admin' | 'teacher';
}

export const TeacherDiagnosticsPanel: React.FC<TeacherDiagnosticsPanelProps> = ({
  teacherId,
  analytics,
  viewerRole,
}) => {
  const { state } = useCenterStore();
  const [selectedIssue, setSelectedIssue] = useState<TeacherDiagnosticIssue | null>(null);

  const teacherStudents = useMemo(
    () => state.students.filter((s) => s.teacherId === teacherId),
    [state.students, teacherId]
  );

  const teacherSessions = useMemo(
    () => state.sessions.filter((s) => s.teacherId === teacherId),
    [state.sessions, teacherId]
  );

  const issues = useMemo(
    () =>
      diagnoseTeacherIssues(
        analytics,
        teacherStudents,
        teacherSessions,
        state.activeTerm,
        state.activeMonth
      ),
    [analytics, teacherStudents, teacherSessions, state.activeTerm, state.activeMonth]
  );

  const severityMeta = (severity: TeacherDiagnosticIssue['severity']) => {
    if (severity === 'high') {
      return {
        label: 'أولوية قصوى',
        textClass: 'text-red-700',
        dotClass: 'bg-red-600',
        icon: AlertTriangle,
      };
    }
    if (severity === 'medium') {
      return {
        label: 'يحتاج متابعة',
        textClass: 'text-[#8A641E]',
        dotClass: 'bg-amber-600',
        icon: Compass,
      };
    }
    return {
      label: 'مؤشر إيجابي',
      textClass: 'text-emerald-700',
      dotClass: 'bg-emerald-600',
      icon: TrendingUp,
    };
  };

  return (
    <section className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#0F1E2E]">
            تشخيص المشكلات وخطة التحسين للمعلم
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            {viewerRole === 'admin'
              ? 'تحليل إداري فوري لنقاط القوة والتعثر في أداء المعلم — اضغط على أي بند لعرض سبب المشكلة وخطة العلاج'
              : 'مؤشرات التحسين الذكية من منظور إدارة السنتر لرفع التحصيل ونسبة الحضور — اضغط على أي بند للتفاصيل'}
          </p>
        </div>
        <span className="text-xs font-medium text-[#64748B] tabular-nums">
          {issues.length} مؤشرات مرصودة · {state.activeMonth}
        </span>
      </div>

      {issues.length === 0 ? (
        <div className="p-8 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
          <p className="text-sm font-semibold text-[#0F1E2E]">
            الأداء مستقر بالكامل ولا توجد مشكلات حرجة مرصودة حالياً
          </p>
          <p className="text-xs text-[#64748B] mt-1">
            تستمر المتابعة التلقائية مع كل حصة أو اختبار جديد يتم تسجيله.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#E5E0D5]">
          {issues.map((issue) => {
            const meta = severityMeta(issue.severity);
            const Icon = meta.icon;
            return (
              <button
                key={issue.id}
                type="button"
                onClick={() => setSelectedIssue(issue)}
                className="w-full text-right px-5 py-4 hover:bg-[#FAF8F5] transition-colors flex items-center justify-between gap-4 cursor-pointer group"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs mb-1">
                    <span className={`inline-flex items-center gap-1.5 font-semibold ${meta.textClass}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                      {meta.label}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="text-[#64748B]">{issue.affectedScope}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Icon className={`w-4 h-4 shrink-0 ${meta.textClass}`} />
                    <p className="text-sm font-bold text-[#0F1E2E] group-hover:text-[#0B3B32] transition-colors">
                      {issue.title}
                    </p>
                  </div>
                  <p className="text-xs text-[#4A5568] mt-1 tabular-nums">{issue.metricLabel}</p>
                </div>

                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B3B32] shrink-0 whitespace-nowrap">
                  تحليل المدير وخطة العلاج
                  <ChevronLeft className="w-4 h-4" />
                </span>
              </button>
            );
          })}
        </div>
      )}

      {selectedIssue && (
        <div
          className="fixed inset-0 z-50 bg-[#0F1E2E]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setSelectedIssue(null)}
        >
          <div
            className="bg-white border border-[#E5E0D5] rounded-2xl max-w-xl w-full shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E5E0D5] flex items-start justify-between gap-4">
              <div>
                <p className={`text-xs font-semibold ${severityMeta(selectedIssue.severity).textClass}`}>
                  {severityMeta(selectedIssue.severity).label} · {selectedIssue.affectedScope}
                </p>
                <h4 className="text-lg font-bold text-[#0F1E2E] mt-1">{selectedIssue.title}</h4>
                <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                  {selectedIssue.metricLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIssue(null)}
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#334155] hover:bg-[#F3EFE6] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              <div>
                <h5 className="text-xs font-bold uppercase tracking-wide text-[#64748B] mb-1.5">
                  رؤية المدير وتشخيص السبب الجذري
                </h5>
                <p className="text-sm leading-relaxed text-[#0F1E2E] bg-[#FAF8F5] rounded-xl p-4">
                  {selectedIssue.managerAnalysis}
                </p>
              </div>

              <div>
                <h5 className="text-xs font-bold uppercase tracking-wide text-[#64748B] mb-2">
                  خطوات خطة التحسين المقترحة
                </h5>
                <ol className="space-y-2.5">
                  {selectedIssue.improvementPlan.map((step, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 text-sm text-[#0F1E2E] bg-[#FAF8F5]/70 rounded-xl px-4 py-3"
                    >
                      <span className="w-5 h-5 rounded-md bg-[#0B3B32] text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="pt-2 border-t border-[#E5E0D5] flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs text-[#64748B] block">الأثر المتوقع بعد التنفيذ</span>
                  <span className="text-sm font-bold text-emerald-700">
                    {selectedIssue.expectedImpact}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedIssue(null)}
                  className="px-4 py-2 rounded-lg bg-[#0B3B32] text-white text-xs font-semibold hover:bg-[#093029] cursor-pointer whitespace-nowrap shrink-0"
                >
                  إغلاق التقرير
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
