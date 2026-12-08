import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Copy,
  MessageCircle,
  Send,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useCenterStore } from '../../context/CenterStoreContext';
import {
  DEFAULT_CENTER_AUTOMATION_RULES,
  TERM_MONTHS,
  TERM_OPTIONS,
  buildCenterWhatsAppLink,
  type CenterAlert,
  type StudentMonthlyReportData,
  type TermName,
} from '../../types/center';
import { buildStudentMonthlyReport } from '../../utils/centerAnalyticsEngine';
import { MonthlyReportModal } from './MonthlyReportModal';
import { TableExportActions } from './TableExportActions';

type HubTab = 'alerts' | 'reports' | 'rules';
type AlertFilter = 'all' | 'absence' | 'low_exam' | 'thank_you' | 'new' | 'sent';

export const AlertsAndReportsHub: React.FC = () => {
  const {
    state,
    setActivePeriod,
    updateTeacherRules,
    markAlertSent,
    deleteAlert,
    addManualAlert,
    openScorecard,
  } = useCenterStore();

  const [hubTab, setHubTab] = useState<HubTab>('alerts');
  const [teacherFilter, setTeacherFilter] = useState<string>('all');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewReport, setPreviewReport] = useState<StudentMonthlyReportData | null>(null);

  // Manual message composer state
  const [manualStudentId, setManualStudentId] = useState<string>(state.students[0]?.id || '');
  const [manualTitle, setManualTitle] = useState('');
  const [manualMessage, setManualMessage] = useState('');

  // Rules editor teacher
  const [rulesTeacherId, setRulesTeacherId] = useState<string>(state.teachers[0]?.id || '');

  const teachersById = useMemo(
    () => new Map(state.teachers.map((t) => [t.id, t])),
    [state.teachers]
  );

  const filteredAlerts = useMemo(() => {
    return state.alerts.filter((a) => {
      if (teacherFilter !== 'all' && a.teacherId !== teacherFilter) return false;
      if (alertFilter === 'absence' && a.alertType !== 'absence') return false;
      if (alertFilter === 'low_exam' && a.alertType !== 'low_exam') return false;
      if (alertFilter === 'thank_you' && a.alertType !== 'thank_you') return false;
      if (alertFilter === 'new' && a.status !== 'جديد') return false;
      if (alertFilter === 'sent' && a.status !== 'تم الإرسال') return false;
      return true;
    });
  }, [state.alerts, teacherFilter, alertFilter]);

  const counts = useMemo(() => {
    const base =
      teacherFilter === 'all'
        ? state.alerts
        : state.alerts.filter((a) => a.teacherId === teacherFilter);
    return {
      all: base.length,
      absence: base.filter((a) => a.alertType === 'absence').length,
      low_exam: base.filter((a) => a.alertType === 'low_exam').length,
      thank_you: base.filter((a) => a.alertType === 'thank_you').length,
      newCount: base.filter((a) => a.status === 'جديد').length,
    };
  }, [state.alerts, teacherFilter]);

  const allReportsForPeriod = useMemo(() => {
    return state.students
      .filter((s) => (teacherFilter === 'all' ? true : s.teacherId === teacherFilter))
      .map((st) => {
        const t = teachersById.get(st.teacherId);
        if (!t) return null;
        return buildStudentMonthlyReport({
          student: st,
          teacher: t,
          sessions: state.sessions,
          term: state.activeTerm,
          monthLabel: state.activeMonth,
        });
      })
      .filter((r): r is StudentMonthlyReportData => r !== null);
  }, [state.students, state.sessions, state.activeTerm, state.activeMonth, teacherFilter, teachersById]);

  const activeRules =
    state.rulesByTeacher[rulesTeacherId] || DEFAULT_CENTER_AUTOMATION_RULES;

  const handleCopyAlert = async (alert: CenterAlert) => {
    try {
      await navigator.clipboard.writeText(alert.message);
      setCopiedId(alert.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSendManualAlert = (e: React.FormEvent) => {
    e.preventDefault();
    const st = state.students.find((s) => s.id === manualStudentId);
    if (!st || !manualMessage.trim()) return;
    addManualAlert({
      teacherId: st.teacherId,
      studentId: st.id,
      studentCode: st.studentCode,
      studentName: st.fullName,
      parentName: st.parentName,
      parentPhone: st.parentPhone,
      gradeLevel: st.gradeLevel,
      term: state.activeTerm,
      monthLabel: state.activeMonth,
      alertType: 'manual',
      title: manualTitle.trim() || `رسالة متابعة لولي أمر ${st.fullName}`,
      message: manualMessage.trim(),
      priority: 'عادي',
      status: 'جديد',
    });
    setManualTitle('');
    setManualMessage('');
  };

  const handleTermChange = (term: TermName) => {
    const months = TERM_MONTHS[term];
    const nextMonth = months.includes(state.activeMonth) ? state.activeMonth : months[0];
    setActivePeriod(term, nextMonth);
  };

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-[#0F1E2E]">
            مركز تنبيهات واتساب والتقارير الشهرية التلقائية
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            إرسال رسائل الغياب، ضعف الدرجات، رسائل الشكر والتقدير، وتقارير نهاية الشهر لأولياء الأمور
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={teacherFilter}
            onChange={(e) => setTeacherFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
          >
            <option value="all">جميع المدرسين ({state.teachers.length})</option>
            {state.teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} — {t.subject}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg px-2.5 py-1.5">
            <select
              value={state.activeTerm}
              onChange={(e) => handleTermChange(e.target.value as TermName)}
              className="bg-transparent text-xs font-semibold text-[#0F1E2E] focus:outline-none"
            >
              {TERM_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <span className="text-slate-300">/</span>
            <select
              value={state.activeMonth}
              onChange={(e) => setActivePeriod(state.activeTerm, e.target.value)}
              className="bg-transparent text-xs font-semibold text-[#0B3B32] focus:outline-none"
            >
              {TERM_MONTHS[state.activeTerm].map((m) => (
                <option key={m} value={m}>
                  شهر {m}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setHubTab('alerts')}
          className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
            hubTab === 'alerts' ? 'bg-[#0B3B32] text-white' : 'text-[#4A5568] hover:bg-[#F3EFE6]'
          }`}
        >
          صندوق رسائل واتساب ({counts.newCount} جديد)
        </button>
        <button
          type="button"
          onClick={() => setHubTab('reports')}
          className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
            hubTab === 'reports' ? 'bg-[#0B3B32] text-white' : 'text-[#4A5568] hover:bg-[#F3EFE6]'
          }`}
        >
          التقارير الشهرية لأولياء الأمور ({allReportsForPeriod.length})
        </button>
        <button
          type="button"
          onClick={() => setHubTab('rules')}
          className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
            hubTab === 'rules' ? 'bg-[#0B3B32] text-white' : 'text-[#4A5568] hover:bg-[#F3EFE6]'
          }`}
        >
          ضبط قواعد التنبيه والشكر التلقائي
        </button>
      </div>

      {/* TAB 1: ALERTS QUEUE + MANUAL MESSAGE */}
      {hubTab === 'alerts' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', `الكل (${counts.all})`],
                    ['new', `جديد (${counts.newCount})`],
                    ['absence', `غياب (${counts.absence})`],
                    ['low_exam', `درجات (${counts.low_exam})`],
                    ['thank_you', `شكر وتقدير (${counts.thank_you})`],
                    ['sent', 'تم الإرسال'],
                  ] as [AlertFilter, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAlertFilter(key)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      alertFilter === key
                        ? 'bg-[#0B3B32] text-white'
                        : 'bg-[#F3EFE6] text-[#334155] hover:bg-[#E5E0D5]/70'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-[#E5E0D5]">
              {filteredAlerts.map((alert) => {
                const t = teachersById.get(alert.teacherId);
                return (
                  <div key={alert.id} className="p-5 space-y-2.5 hover:bg-[#FAF8F5]/60">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-bold ${
                            alert.alertType === 'thank_you'
                              ? 'text-emerald-700'
                              : alert.alertType === 'absence'
                              ? 'text-red-700'
                              : alert.alertType === 'low_exam'
                              ? 'text-[#8A641E]'
                              : 'text-[#334155]'
                          }`}
                        >
                          {alert.priority}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="font-mono font-bold text-[#0B3B32] tabular-nums">
                          #{alert.studentCode}
                        </span>
                        <span className="font-semibold text-[#0F1E2E]">{alert.studentName}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-[#64748B]">
                          {t?.name} ({alert.gradeLevel})
                        </span>
                      </div>

                      <span
                        className={`text-xs font-semibold ${
                          alert.status === 'تم الإرسال' ? 'text-emerald-700' : 'text-[#8A641E]'
                        }`}
                      >
                        {alert.status}
                      </span>
                    </div>

                    <p className="text-sm font-bold text-[#0F1E2E]">{alert.title}</p>
                    <p className="text-xs leading-relaxed text-[#334155] bg-[#FAF8F5] rounded-lg p-3">
                      {alert.message}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-xs text-[#64748B] tabular-nums">
                        ولي الأمر: {alert.parentName} ({alert.parentPhone})
                      </span>

                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={buildCenterWhatsAppLink(alert.parentPhone, alert.message)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => markAlertSent(alert.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          إرسال واتساب
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyAlert(alert)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E0D5] hover:bg-[#FAF8F5] text-xs font-semibold text-[#334155] cursor-pointer"
                        >
                          {copiedId === alert.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedId === alert.id ? 'نُسخت' : 'نسخ'}
                        </button>
                        {alert.status === 'جديد' && (
                          <button
                            type="button"
                            onClick={() => markAlertSent(alert.id)}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E5E0D5] hover:bg-[#FAF8F5] text-xs font-semibold text-[#334155] cursor-pointer"
                          >
                            تعليم كمُرسَل
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteAlert(alert.id)}
                          className="p-1.5 rounded-lg text-[#64748B] hover:text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}

              {filteredAlerts.length === 0 && (
                <div className="p-10 text-center text-xs text-[#64748B]">
                  لا توجد رسائل مطابقة للتصنيف المحدد.
                </div>
              )}
            </div>
          </div>

          {/* Manual WhatsApp Alert Composer */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 h-fit space-y-4">
            <div className="flex items-center gap-2">
              <Send className="w-4 h-4 text-[#0B3B32]" />
              <h3 className="text-base font-bold text-[#0F1E2E]">إرسال رسالة خاصة لولي أمر</h3>
            </div>
            <p className="text-xs text-[#64748B]">
              صياغة تنبيه أو إشعار مخصص وإضافته مباشرة إلى قائمة الإرسال أو فتحه في واتساب.
            </p>
            <form onSubmit={handleSendManualAlert} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  اختر الطالب
                </label>
                <select
                  value={manualStudentId}
                  onChange={(e) => setManualStudentId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#E5E0D5] rounded-lg bg-[#FAF8F5] focus:outline-none focus:border-[#0B3B32]"
                >
                  {state.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      #{s.studentCode} — {s.fullName} ({s.gradeLevel})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  عنوان الرسالة
                </label>
                <input
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="مثال: تذكير بموعد المراجعة النهائية"
                  className="w-full px-3 py-2 text-xs border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  نص الرسالة *
                </label>
                <textarea
                  required
                  rows={4}
                  value={manualMessage}
                  onChange={(e) => setManualMessage(e.target.value)}
                  placeholder="اكتب نص الرسالة الموجهة لولي الأمر..."
                  className="w-full px-3 py-2 text-xs border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer"
              >
                إضافة إلى صندوق التنبيهات
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: AUTOMATIC MONTHLY PARENT REPORTS */}
      {hubTab === 'reports' && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0F1E2E]">
                التقارير الشهرية المجمعة — {state.activeTerm} · شهر {state.activeMonth}
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                يُنشأ تلقائياً لكل طالب بناءً على حضوره ودرجات امتحاناته والتزامه وحالة السداد
              </p>
            </div>
            <TableExportActions
              filename={`monthly_reports_${state.activeTerm}_${state.activeMonth}`}
              headers={[
                'الكود',
                'الطالب',
                'المعلم',
                'المادة',
                'السنة الدراسية',
                'نسبة الحضور %',
                'الحصص المحضورة',
                'متوسط الامتحان %',
                'التزام الواجب %',
                'التسميع %',
                'النشاط %',
                'حالة المصاريف',
                'المدفوع (ج.م)',
                'المتبقي (ج.م)',
              ]}
              rows={allReportsForPeriod.map((rep) => [
                `#${rep.student.studentCode}`,
                rep.student.fullName,
                rep.teacher.name,
                rep.teacher.subject,
                rep.student.gradeLevel,
                `${rep.attendancePercent}%`,
                `${rep.presentCount}/${rep.sessionsCount}`,
                rep.avgExamPercent !== null ? `${rep.avgExamPercent}%` : '—',
                `${rep.homeworkPercent}%`,
                `${rep.recitationPercent}%`,
                `${rep.activityPercent}%`,
                rep.feeStatusLabel,
                rep.monthlyPaid,
                rep.monthlyRemaining,
              ])}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#FAF8F5] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                  <th className="py-3 px-4">الكود والطالب</th>
                  <th className="py-3 px-4">المعلم والصف</th>
                  <th className="py-3 px-4">الحضور</th>
                  <th className="py-3 px-4">متوسط الامتحان</th>
                  <th className="py-3 px-4">الواجب والتسميع</th>
                  <th className="py-3 px-4">المصاريف</th>
                  <th className="py-3 px-4">التقرير</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5] text-xs">
                {allReportsForPeriod.map((rep) => (
                  <tr key={rep.student.id} className="hover:bg-[#FAF8F5]/70">
                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-[#0B3B32] ml-1.5 tabular-nums">
                        #{rep.student.studentCode}
                      </span>
                      <span className="font-bold text-[#0F1E2E]">{rep.student.fullName}</span>
                    </td>
                    <td className="py-3 px-4 text-[#4A5568]">
                      <span className="block font-semibold text-[#0F1E2E]">{rep.teacher.name}</span>
                      <span>{rep.student.gradeLevel}</span>
                    </td>
                    <td className="py-3 px-4 font-bold tabular-nums">
                      {rep.attendancePercent}% ({rep.presentCount}/{rep.sessionsCount})
                    </td>
                    <td className="py-3 px-4 font-bold text-[#0B3B32] tabular-nums">
                      {rep.avgExamPercent !== null ? `${rep.avgExamPercent}%` : '—'}
                    </td>
                    <td className="py-3 px-4 tabular-nums">
                      واجب {rep.homeworkPercent}% · تسميع {rep.recitationPercent}%
                    </td>
                    <td className="py-3 px-4 font-bold">
                      <span
                        className={
                          rep.monthlyRemaining === 0
                            ? 'text-emerald-700'
                            : rep.monthlyPaid > 0
                            ? 'text-[#8A641E]'
                            : 'text-red-700'
                        }
                      >
                        {rep.feeStatusLabel}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            openScorecard(rep.student.id, state.activeTerm, state.activeMonth)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E8F3F0] hover:bg-[#D5EBE4] font-semibold text-[#0B3B32] cursor-pointer whitespace-nowrap"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          عرض التقرير الرقمي الشهري
                        </button>
                        <a
                          href={buildCenterWhatsAppLink(
                            rep.student.parentPhone,
                            rep.formattedReportText
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          واتساب
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: AUTOMATION RULES PER TEACHER */}
      {hubTab === 'rules' && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E0D5] pb-4">
            <div className="flex items-center gap-2.5">
              <Settings2 className="w-5 h-5 text-[#0B3B32]" />
              <div>
                <h2 className="text-base font-bold text-[#0F1E2E]">
                  قواعد التنبيه التلقائي ورسائل الشكر والتقدير
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  تُطبَّق هذه الشروط فور حفظ أي حصة لإصدار تنبيهات الغياب وضعف الدرجات أو رسائل التقدير
                </p>
              </div>
            </div>

            <select
              value={rulesTeacherId}
              onChange={(e) => setRulesTeacherId(e.target.value)}
              className="px-3 py-2 text-xs font-bold bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg"
            >
              {state.teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {t.subject}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
            <div className="bg-[#FAF8F5] rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#0F1E2E]">تنبيهات الغياب وضعف الدرجات</h3>
              <label className="flex items-center justify-between gap-3 bg-white border border-[#E5E0D5] rounded-lg p-3 cursor-pointer">
                <span className="text-xs font-semibold text-[#0F1E2E]">
                  إرسال تنبيه تلقائي عند الغياب بدون عذر مسبق
                </span>
                <input
                  type="checkbox"
                  checked={activeRules.triggerOnUnexcusedAbsence}
                  onChange={(e) =>
                    updateTeacherRules(rulesTeacherId, {
                      ...activeRules,
                      triggerOnUnexcusedAbsence: e.target.checked,
                    })
                  }
                />
              </label>

              <label className="flex items-center justify-between gap-3 bg-white border border-[#E5E0D5] rounded-lg p-3 cursor-pointer">
                <span className="text-xs font-semibold text-[#0F1E2E]">
                  إرسال إشعار لطيف عند الغياب بعذر مسبق
                </span>
                <input
                  type="checkbox"
                  checked={activeRules.triggerOnExcusedAbsence}
                  onChange={(e) =>
                    updateTeacherRules(rulesTeacherId, {
                      ...activeRules,
                      triggerOnExcusedAbsence: e.target.checked,
                    })
                  }
                />
              </label>

              <div className="bg-white border border-[#E5E0D5] rounded-lg p-3 space-y-2">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-xs font-semibold text-[#0F1E2E]">
                    إرسال تنبيه تلقائي عند انخفاض درجة الامتحان
                  </span>
                  <input
                    type="checkbox"
                    checked={activeRules.triggerOnLowExam}
                    onChange={(e) =>
                      updateTeacherRules(rulesTeacherId, {
                        ...activeRules,
                        triggerOnLowExam: e.target.checked,
                      })
                    }
                  />
                </label>
                <div className="flex items-center gap-2 text-xs text-[#4A5568]">
                  <span>إصدار التنبيه إذا قلت النسبة عن:</span>
                  <input
                    type="number"
                    min={10}
                    max={95}
                    value={activeRules.examMinPercent}
                    onChange={(e) =>
                      updateTeacherRules(rulesTeacherId, {
                        ...activeRules,
                        examMinPercent: Number(e.target.value) || 60,
                      })
                    }
                    className="w-16 px-2 py-1 border border-[#E5E0D5] rounded tabular-nums"
                  />
                  <span>%</span>
                </div>
              </div>
            </div>

            <div className="bg-[#FAF8F5] rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-emerald-800">
                رسائل الشكر والتقدير التلقائية للمتفوقين
              </h3>
              <label className="flex items-center justify-between gap-3 bg-white border border-[#E5E0D5] rounded-lg p-3 cursor-pointer">
                <span className="text-xs font-semibold text-[#0F1E2E]">
                  تفعيل رسالة شكر وتقدير لولي الأمر عند تحقيق جميع المعايير
                </span>
                <input
                  type="checkbox"
                  checked={activeRules.triggerOnPositiveAchievement}
                  onChange={(e) =>
                    updateTeacherRules(rulesTeacherId, {
                      ...activeRules,
                      triggerOnPositiveAchievement: e.target.checked,
                    })
                  }
                />
              </label>

              <div className="bg-white border border-[#E5E0D5] rounded-lg p-3 space-y-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-[#334155] font-semibold">
                    الحد الأدنى لنسبة الامتحان (عند وجود امتحان):
                  </span>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    value={activeRules.thankYouMinExamPercent}
                    onChange={(e) =>
                      updateTeacherRules(rulesTeacherId, {
                        ...activeRules,
                        thankYouMinExamPercent: Number(e.target.value) || 85,
                      })
                    }
                    className="w-16 px-2 py-1 border border-[#E5E0D5] rounded tabular-nums"
                  />
                  <span>%</span>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeRules.thankYouRequireHomework}
                    onChange={(e) =>
                      updateTeacherRules(rulesTeacherId, {
                        ...activeRules,
                        thankYouRequireHomework: e.target.checked,
                      })
                    }
                  />
                  <span>اشتراط إتمام الواجب المنزلي</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeRules.thankYouRequireRecitation}
                    onChange={(e) =>
                      updateTeacherRules(rulesTeacherId, {
                        ...activeRules,
                        thankYouRequireRecitation: e.target.checked,
                      })
                    }
                  />
                  <span>اشتراط إتقان التسميع</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeRules.thankYouRequireActivity}
                    onChange={(e) =>
                      updateTeacherRules(rulesTeacherId, {
                        ...activeRules,
                        thankYouRequireActivity: e.target.checked,
                      })
                    }
                  />
                  <span>اشتراط التفاعل والمشاركة داخل الحصة</span>
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      <MonthlyReportModal report={previewReport} onClose={() => setPreviewReport(null)} />
    </div>
  );
};
