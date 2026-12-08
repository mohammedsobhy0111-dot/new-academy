import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  Hash,
  MessageCircle,
  Phone,
  Search,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useCenterStore } from '../../context/CenterStoreContext';
import {
  TERM_MONTHS,
  TERM_OPTIONS,
  buildCenterWhatsAppLink,
  buildDayOneWelcomeWhatsAppText,
  buildScorecardShareUrl,
  calcPct,
  getMonthPeriodKey,
  type StudentMonthlyReportData,
  type TermName,
} from '../../types/center';
import { buildStudentMonthlyReport } from '../../utils/centerAnalyticsEngine';
import { MonthlyReportModal } from './MonthlyReportModal';
import { TableExportActions } from './TableExportActions';

export const StudentPortalView: React.FC = () => {
  const { state, setActivePeriod, openScorecard } = useCenterStore();

  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    state.students[0]?.id || ''
  );
  const [codeLookup, setCodeLookup] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('all');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [previewReport, setPreviewReport] = useState<StudentMonthlyReportData | null>(null);

  const visibleStudents = useMemo(() => {
    return state.students
      .filter((s) => (teacherFilter === 'all' ? true : s.teacherId === teacherFilter))
      .sort((a, b) => Number(a.studentCode) - Number(b.studentCode));
  }, [state.students, teacherFilter]);

  const student = useMemo(
    () =>
      state.students.find((s) => s.id === selectedStudentId) ||
      visibleStudents[0] ||
      null,
    [state.students, selectedStudentId, visibleStudents]
  );

  const teacher = useMemo(
    () => (student ? state.teachers.find((t) => t.id === student.teacherId) || null : null),
    [state.teachers, student]
  );

  const studentSessionRows = useMemo(() => {
    if (!student) return [];
    const rows: Array<{
      sessionId: string;
      title: string;
      sessionDate: string;
      term: TermName;
      monthLabel: string;
      hasExam: boolean;
      examMaxScore: number;
      entry: (typeof state.sessions)[number]['entries'][number];
      examPct: number | null;
    }> = [];

    state.sessions.forEach((sess) => {
      if (sess.teacherId !== student.teacherId) return;
      const entry = sess.entries.find((e) => e.studentId === student.id);
      if (!entry) return;
      const examPct = sess.hasExam
        ? calcPct(entry.examScore, entry.examMaxScore || sess.examMaxScore)
        : null;
      rows.push({
        sessionId: sess.id,
        title: sess.title,
        sessionDate: sess.sessionDate,
        term: sess.term,
        monthLabel: sess.monthLabel,
        hasExam: sess.hasExam,
        examMaxScore: entry.examMaxScore || sess.examMaxScore,
        entry,
        examPct,
      });
    });

    return rows.sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  }, [state.sessions, student]);

  const examChartData = useMemo(() => {
    return [...studentSessionRows]
      .reverse()
      .filter((r) => r.examPct !== null)
      .map((r) => ({
        date: r.sessionDate.slice(5),
        title: r.title,
        النسبة: r.examPct as number,
      }));
  }, [studentSessionRows]);

  const studentAlerts = useMemo(() => {
    if (!student) return [];
    return state.alerts.filter((a) => a.studentId === student.id);
  }, [state.alerts, student]);

  const monthlyReport = useMemo(() => {
    if (!student || !teacher) return null;
    return buildStudentMonthlyReport({
      student,
      teacher,
      sessions: state.sessions,
      term: state.activeTerm,
      monthLabel: state.activeMonth,
    });
  }, [student, teacher, state.sessions, state.activeTerm, state.activeMonth]);

  const handleCodeSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = codeLookup.trim().replace('#', '');
    if (!clean) return;
    const match = state.students.find(
      (s) =>
        (teacherFilter === 'all' || s.teacherId === teacherFilter) &&
        (s.studentCode === clean || s.fullName.includes(clean))
    );
    if (!match) {
      setLookupError(`لم يتم العثور على طالب بالكود أو الاسم «${clean}»`);
      return;
    }
    setLookupError(null);
    setSelectedStudentId(match.id);
  };

  const handleTermChange = (term: TermName) => {
    const months = TERM_MONTHS[term];
    const nextMonth = months.includes(state.activeMonth) ? state.activeMonth : months[0];
    setActivePeriod(term, nextMonth);
  };

  if (!student || !teacher) {
    return (
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-8 text-center text-sm text-[#4A5568]">
        لا توجد بيانات طلاب لعرضها في البوابة حالياً.
      </div>
    );
  }

  const periodKey = getMonthPeriodKey(state.activeTerm, state.activeMonth);
  const due = student.monthlyFeeAmount || teacher.monthlyFeeDefault;
  const paid = Number(student.paidByMonth?.[periodKey] ?? 0);
  const remaining = Math.max(0, due - paid);

  return (
    <div className="space-y-6">
      {/* Lookup & Student Selector Toolbar */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl px-5 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-extrabold text-[#0F1E2E]">
              بوابة الطالب وولي الأمر
            </h1>
            <p className="text-xs text-[#64748B] mt-0.5">
              استعلام مباشر بكود الطالب عن سجل الحضور، درجات الاختبارات، التقرير الشهري، والتنبيهات
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={teacherFilter}
              onChange={(e) => setTeacherFilter(e.target.value)}
              className="px-3 py-2 text-xs font-semibold bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg"
            >
              <option value="all">كل المدرسين</option>
              {state.teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.subject})
                </option>
              ))}
            </select>

            <form onSubmit={handleCodeSearch} className="flex items-center gap-1.5">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={codeLookup}
                  onChange={(e) => setCodeLookup(e.target.value)}
                  placeholder="ادخل كود الطالب (101)..."
                  className="w-48 pr-8 pl-3 py-2 text-xs bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
                />
              </div>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer"
              >
                عرض الملف
              </button>
            </form>
          </div>
        </div>

        {lookupError && <p className="text-xs font-semibold text-red-700">{lookupError}</p>}

        {/* Quick student switcher chips for effortless testing */}
        <div className="pt-2 border-t border-[#E5E0D5] flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="text-xs text-[#64748B] ml-1 shrink-0">تبديل سريع للطالب:</span>
          {visibleStudents.slice(0, 10).map((s) => {
            const active = s.id === student.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setLookupError(null);
                  setSelectedStudentId(s.id);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                  active
                    ? 'bg-[#0B3B32] text-white border-slate-900'
                    : 'bg-white text-[#334155] border-[#E5E0D5] hover:bg-[#FAF8F5]'
                }`}
              >
                <span className="font-mono ml-1">#{s.studentCode}</span>
                {s.fullName.split(' ').slice(0, 2).join(' ')}
              </button>
            );
          })}
        </div>
      </div>

      {/* Student Identity & Profile Card */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="lg:col-span-2 space-y-2">
          <div className="flex items-center gap-3">
            <div className="px-3 py-1.5 rounded-lg bg-[#0B3B32] text-white font-mono text-lg font-bold inline-flex items-center gap-1 tabular-nums">
              <Hash className="w-4 h-4" />
              {student.studentCode}
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-[#0F1E2E]">{student.fullName}</h2>
              <p className="text-xs text-[#4A5568]">
                {student.gradeLevel} · {student.groupName}
              </p>
            </div>
          </div>

          <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#4A5568]">
            <div className="flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-[#0B3B32]" />
              <span>
                المعلم: <strong className="text-[#0F1E2E]">{teacher.name}</strong> ({teacher.subject})
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-[#0B3B32]" />
              <span>
                ولي الأمر: <strong className="text-[#0F1E2E]">{student.parentName}</strong> (
                {student.fatherJob})
              </span>
            </div>
            <div className="flex items-center gap-1.5 tabular-nums">
              <Phone className="w-3.5 h-3.5 text-[#64748B]" />
              <span>هاتف الطالب: {student.studentPhone}</span>
            </div>
            <div className="flex items-center gap-1.5 tabular-nums">
              <Phone className="w-3.5 h-3.5 text-[#64748B]" />
              <span>هاتف ولي الأمر: {student.parentPhone}</span>
            </div>
          </div>
        </div>

        {/* Active Period Selector & Tuition Status */}
        <div className="bg-[#FAF8F5] rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between text-xs text-[#4A5568]">
            <span className="font-bold">فترة التقرير</span>
            <Calendar className="w-4 h-4 text-[#0B3B32]" />
          </div>
          <div className="flex items-center gap-1.5">
            <select
              value={state.activeTerm}
              onChange={(e) => handleTermChange(e.target.value as TermName)}
              className="flex-1 px-2 py-1.5 text-xs bg-white border border-[#E5E0D5] rounded-lg font-semibold"
            >
              {TERM_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={state.activeMonth}
              onChange={(e) => setActivePeriod(state.activeTerm, e.target.value)}
              className="flex-1 px-2 py-1.5 text-xs bg-white border border-[#E5E0D5] rounded-lg font-semibold text-[#0B3B32]"
            >
              {TERM_MONTHS[state.activeTerm].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div className="text-xs tabular-nums">
            <span className="text-[#64748B] block">مصاريف شهر {state.activeMonth}:</span>
            <span
              className={`font-bold ${
                remaining === 0
                  ? 'text-emerald-700'
                  : paid > 0
                  ? 'text-[#8A641E]'
                  : 'text-red-700'
              }`}
            >
              {remaining === 0
                ? `مدفوعة بالكامل (${paid} ج.م)`
                : `مدفوع ${paid} من ${due} ج.م (متبقي ${remaining} ج.م)`}
            </span>
          </div>
        </div>

        {/* Monthly Report Summary Action */}
        <div className="bg-[#FAF8F5] rounded-xl p-4 flex flex-col justify-between space-y-3">
          <div>
            <span className="text-xs font-bold text-[#4A5568] block">
              التقرير الشهري التلقائي
            </span>
            <p className="text-sm font-extrabold text-[#0F1E2E] mt-1">
              {monthlyReport?.evaluationTitle || 'متابعة مستمرة'}
            </p>
            <p className="text-xs text-[#64748B] mt-1 tabular-nums">
              حضور {monthlyReport?.attendancePercent ?? 100}% · متوسط الامتحان{' '}
              {monthlyReport?.avgExamPercent !== null && monthlyReport?.avgExamPercent !== undefined
                ? `${monthlyReport.avgExamPercent}%`
                : '—'}
            </p>
          </div>
          <button
            type="button"
            disabled={!monthlyReport}
            onClick={() =>
              openScorecard(student.id, state.activeTerm, state.activeMonth)
            }
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer"
          >
            <BarChart3 className="w-4 h-4" />
            عرض التقرير الرقمي الشهري
          </button>
        </div>
      </div>

      {/* Day-1 Competitive Edge: First Session Fingerprint Card */}
      {student.firstSessionDiagnostic?.enabled && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D5] pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#0B3B32] shrink-0" />
              <div>
                <h3 className="text-base font-bold text-[#0F1E2E]">
                  بصمة الحصة الأولى — بطاقة الترحيب والتشخيص الأولي
                </h3>
                <p className="text-xs text-[#64748B] tabular-nums">
                  كود الطالب #{student.studentCode} · {student.groupName} · بتاريخ{' '}
                  {student.firstSessionDiagnostic.recordedDate}
                </p>
              </div>
            </div>

            <a
              href={buildCenterWhatsAppLink(
                student.parentPhone,
                buildDayOneWelcomeWhatsAppText(
                  student,
                  teacher,
                  buildScorecardShareUrl(student.id, state.activeTerm, state.activeMonth)
                )
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
            >
              <MessageCircle className="w-4 h-4" />
              إرسال رسالة اليوم الأول لولي الأمر
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="bg-[#FAF8F5] rounded-xl p-3.5">
              <span className="text-[#64748B] block">حضور الحصة الأولى</span>
              <strong className="text-emerald-700 text-sm block mt-0.5">
                {student.firstSessionDiagnostic.attendanceStatus}
              </strong>
            </div>
            <div className="bg-[#FAF8F5] rounded-xl p-3.5">
              <span className="text-[#64748B] block">مستوى التفاعل المبدئي</span>
              <strong className="text-[#0F1E2E] text-sm block mt-0.5">
                {student.firstSessionDiagnostic.initialEngagement}
              </strong>
            </div>
            <div className="bg-[#FAF8F5] rounded-xl p-3.5">
              <span className="text-[#64748B] block">أول نقطة تركيز وتحسين</span>
              <strong className="text-[#0B3B32] block mt-0.5 leading-relaxed">
                {student.firstSessionDiagnostic.focusTopic}
              </strong>
            </div>
          </div>

          {student.firstSessionDiagnostic.welcomeNote && (
            <p className="text-xs text-[#334155] bg-[#FAF8F5] rounded-xl px-4 py-2.5">
              <strong className="text-[#0F1E2E]">ملاحظة المعلم الترحيبية: </strong>
              {student.firstSessionDiagnostic.welcomeNote}
            </p>
          )}
        </div>
      )}

      {/* Exam Chart + Alerts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-[#E5E0D5] rounded-xl p-5">
          <h3 className="text-base font-bold text-[#0F1E2E]">
            منحنى تطور درجات الامتحانات ({student.fullName})
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5 mb-4">
            تتبع نسبة الدرجات (%) عبر اختبارات الحصص المسجلة
          </p>
          {examChartData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#64748B] bg-[#FAF8F5] rounded-xl">
              لم تُرصد درجات امتحانات لهذا الطالب بعد.
            </div>
          ) : (
            <div className="h-60 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={examChartData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#334155' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val) => [`${val}%`, 'النسبة']}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                      direction: 'rtl',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="النسبة"
                    stroke="#0F766E"
                    fill="#CCFBF1"
                    strokeWidth={2.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Student Alerts & Thank-You Inbox */}
        <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-[#E5E0D5] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#0B3B32]" />
              <h3 className="text-base font-bold text-[#0F1E2E]">
                التنبيهات ورسائل التقدير
              </h3>
            </div>
            <span className="text-xs text-[#64748B] tabular-nums">{studentAlerts.length}</span>
          </div>
          <div className="divide-y divide-[#E5E0D5] max-h-72 overflow-y-auto flex-1">
            {studentAlerts.map((a) => (
              <div key={a.id} className="p-4 space-y-1">
                <span
                  className={`text-xs font-bold ${
                    a.alertType === 'thank_you'
                      ? 'text-emerald-700'
                      : a.alertType === 'absence'
                      ? 'text-red-700'
                      : 'text-[#8A641E]'
                  }`}
                >
                  {a.priority} · شهر {a.monthLabel}
                </span>
                <p className="text-xs font-bold text-[#0F1E2E]">{a.title}</p>
                <p className="text-xs leading-relaxed text-[#4A5568]">{a.message}</p>
              </div>
            ))}
            {studentAlerts.length === 0 && (
              <div className="p-8 text-center text-xs text-[#64748B]">
                لا توجد تنبيهات مسجلة لهذا الطالب حتى الآن.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Attendance & Evaluations History Table */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-bold text-[#0F1E2E]">
            سجل الحضور والتقييمات التفصيلي ({studentSessionRows.length} حصص)
          </h3>
          <TableExportActions
            filename={`سجل_${student.fullName}_${student.studentCode}`}
            headers={[
              'التاريخ',
              'الترم',
              'الشهر',
              'عنوان الحصة',
              'الحضور',
              'الدرجة',
              'النسبة %',
              'التسميع',
              'الواجب',
              'النشاط',
            ]}
            rows={studentSessionRows.map((row) => [
              row.sessionDate,
              row.term,
              row.monthLabel,
              row.title,
              row.entry.attendance,
              row.examPct !== null ? `${row.entry.examScore}/${row.examMaxScore}` : '—',
              row.examPct !== null ? `${row.examPct}%` : '—',
              row.entry.recitation,
              row.entry.homework,
              row.entry.activity,
            ])}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse text-xs">
            <thead>
              <tr className="bg-[#FAF8F5] border-b border-[#E5E0D5] text-[#4A5568] font-semibold">
                <th className="py-3 px-4">التاريخ والشهر</th>
                <th className="py-3 px-4">عنوان الحصة</th>
                <th className="py-3 px-4">حالة الحضور</th>
                <th className="py-3 px-4">درجة الامتحان</th>
                <th className="py-3 px-4">التسميع</th>
                <th className="py-3 px-4">الواجب المنزلي</th>
                <th className="py-3 px-4">النشاط والمشاركة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E0D5]">
              {studentSessionRows.map((row) => (
                <tr key={row.sessionId} className="hover:bg-[#FAF8F5]/70">
                  <td className="py-3 px-4 tabular-nums text-[#4A5568]">
                    <span className="font-semibold text-[#0F1E2E] block">{row.sessionDate}</span>
                    <span>
                      {row.term} · {row.monthLabel}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-bold text-[#0F1E2E]">{row.title}</td>
                  <td className="py-3 px-4 font-bold">
                    <span
                      className={
                        row.entry.attendance === 'حاضر'
                          ? 'text-emerald-700'
                          : row.entry.attendance === 'غائب بعذر مسبق'
                          ? 'text-[#8A641E]'
                          : 'text-red-700'
                      }
                    >
                      {row.entry.attendance}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-bold tabular-nums">
                    {row.examPct !== null
                      ? `${row.entry.examScore}/${row.examMaxScore} (${row.examPct}%)`
                      : '—'}
                  </td>
                  <td className="py-3 px-4 text-[#334155]">{row.entry.recitation}</td>
                  <td className="py-3 px-4 text-[#334155]">{row.entry.homework}</td>
                  <td className="py-3 px-4 text-[#334155]">{row.entry.activity}</td>
                </tr>
              ))}
              {studentSessionRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#64748B]">
                    لم تُسجل حصص لهذا الطالب بعد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <MonthlyReportModal report={previewReport} onClose={() => setPreviewReport(null)} />
    </div>
  );
};
