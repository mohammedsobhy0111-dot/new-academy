import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Layers,
  MessageCircle,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { useCenterStore } from '../../context/CenterStoreContext';
import {
  DEFAULT_GRADE_OPTIONS,
  TERM_MONTHS,
  TERM_OPTIONS,
  buildCenterWhatsAppLink,
  calcPct,
  getMonthPeriodKey,
  type CenterSession,
  type StudentMonthlyReportData,
  type TermName,
} from '../../types/center';
import { buildStudentMonthlyReport } from '../../utils/centerAnalyticsEngine';
import { NewSessionModal } from './NewSessionModal';
import { MonthlyReportModal } from './MonthlyReportModal';
import { TableExportActions } from './TableExportActions';
import { TeacherDiagnosticsPanel } from './TeacherDiagnosticsPanel';

interface TeacherWorkspaceViewProps {
  selectedTeacherId: string;
  onSelectTeacherId: (teacherId: string) => void;
  onOpenAddStudent: (teacherId: string, gradeLevel: string, term: TermName, monthLabel: string) => void;
}

type WorkspaceSubTab = 'students' | 'sessions' | 'reports' | 'alerts_diagnostics';

export const TeacherWorkspaceView: React.FC<TeacherWorkspaceViewProps> = ({
  selectedTeacherId,
  onSelectTeacherId,
  onOpenAddStudent,
}) => {
  const {
    state,
    analyticsByTeacherId,
    setActivePeriod,
    addTeacherGrade,
    addTeacherGroup,
    recordStudentMonthlyPayment,
    deleteStudent,
    deleteSession,
    markAlertSent,
    deleteAlert,
    openScorecard,
  } = useCenterStore();

  const teacher = useMemo(
    () => state.teachers.find((t) => t.id === selectedTeacherId) || state.teachers[0],
    [state.teachers, selectedTeacherId]
  );

  const [selectedGrade, setSelectedGrade] = useState(teacher?.grades[0] || 'أولى إعدادي');
  const [subTab, setSubTab] = useState<WorkspaceSubTab>('students');
  const [studentQuery, setStudentQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('كل المجموعات');

  // Inline quick add grade/group
  const [newGradeSelect, setNewGradeSelect] = useState('');
  const [newGroupInput, setNewGroupInput] = useState('');

  // Inline payment editing per student
  const [editingPaymentStudentId, setEditingPaymentStudentId] = useState<string | null>(null);
  const [paymentDraft, setPaymentDraft] = useState('');

  // Session Modal state
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [editingSession, setEditingSession] = useState<CenterSession | null>(null);
  const [lastSessionToast, setLastSessionToast] = useState<string | null>(null);

  // Expanded session card + Monthly report preview modal
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [previewReport, setPreviewReport] = useState<StudentMonthlyReportData | null>(null);

  useEffect(() => {
    if (!teacher) return;
    if (!teacher.grades.includes(selectedGrade)) {
      setSelectedGrade(teacher.grades[0] || 'أولى إعدادي');
    }
    setGroupFilter('كل المجموعات');
  }, [teacher, selectedGrade]);

  const teacherAnalytics = teacher ? analyticsByTeacherId.get(teacher.id) || null : null;

  const gradeStudents = useMemo(() => {
    if (!teacher) return [];
    return state.students
      .filter((s) => s.teacherId === teacher.id && s.gradeLevel === selectedGrade)
      .sort((a, b) => Number(a.studentCode) - Number(b.studentCode));
  }, [state.students, teacher, selectedGrade]);

  const gradeGroups = useMemo(() => {
    if (!teacher) return [];
    const set = new Set<string>(teacher.groupsByGrade[selectedGrade] || []);
    gradeStudents.forEach((s) => set.add(s.groupName));
    return Array.from(set);
  }, [teacher, selectedGrade, gradeStudents]);

  const filteredStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    return gradeStudents.filter((s) => {
      if (groupFilter !== 'كل المجموعات' && s.groupName !== groupFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.includes(q) ||
        s.parentName.toLowerCase().includes(q) ||
        s.studentPhone.includes(q) ||
        s.parentPhone.includes(q)
      );
    });
  }, [gradeStudents, groupFilter, studentQuery]);

  const monthGradeSessions = useMemo(() => {
    if (!teacher) return [];
    return state.sessions
      .filter(
        (s) =>
          s.teacherId === teacher.id &&
          s.gradeLevel === selectedGrade &&
          s.term === state.activeTerm &&
          s.monthLabel === state.activeMonth
      )
      .sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
  }, [state.sessions, teacher, selectedGrade, state.activeTerm, state.activeMonth]);

  const periodKey = getMonthPeriodKey(state.activeTerm, state.activeMonth);

  // Grade + Month financial & attendance KPIs
  const gradeMonthMetrics = useMemo(() => {
    let collected = 0;
    let dueTotal = 0;
    gradeStudents.forEach((st) => {
      dueTotal += st.monthlyFeeAmount || teacher?.monthlyFeeDefault || 250;
      collected += Number(st.paidByMonth?.[periodKey] ?? 0);
    });

    let totalAttendanceEntries = 0;
    let presentEntries = 0;
    const examPcts: number[] = [];

    monthGradeSessions.forEach((sess) => {
      sess.entries.forEach((e) => {
        totalAttendanceEntries += 1;
        if (e.attendance === 'حاضر') presentEntries += 1;
        if (sess.hasExam && e.examScore !== undefined) {
          const pct = calcPct(e.examScore, e.examMaxScore || sess.examMaxScore);
          if (pct !== null) examPcts.push(pct);
        }
      });
    });

    return {
      collected,
      remaining: Math.max(0, dueTotal - collected),
      attendancePct:
        totalAttendanceEntries > 0
          ? Math.round((presentEntries / totalAttendanceEntries) * 100)
          : null,
      examAvgPct:
        examPcts.length > 0
          ? Math.round(examPcts.reduce((a, b) => a + b, 0) / examPcts.length)
          : null,
    };
  }, [gradeStudents, teacher, periodKey, monthGradeSessions]);

  const gradeMonthlyReports = useMemo(() => {
    if (!teacher) return [];
    return gradeStudents.map((st) =>
      buildStudentMonthlyReport({
        student: st,
        teacher,
        sessions: state.sessions,
        term: state.activeTerm,
        monthLabel: state.activeMonth,
      })
    );
  }, [teacher, gradeStudents, state.sessions, state.activeTerm, state.activeMonth]);

  const teacherAlerts = useMemo(() => {
    if (!teacher) return [];
    return state.alerts.filter((a) => a.teacherId === teacher.id);
  }, [state.alerts, teacher]);

  if (!teacher) {
    return (
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-8 text-center text-sm text-[#4A5568]">
        لا يوجد مدرسون مسجلون حالياً.
      </div>
    );
  }

  const handleTermSwitch = (term: TermName) => {
    const months = TERM_MONTHS[term];
    const nextMonth = months.includes(state.activeMonth) ? state.activeMonth : months[0];
    setActivePeriod(term, nextMonth);
  };

  const handleAddGrade = () => {
    if (!newGradeSelect) return;
    addTeacherGrade(teacher.id, newGradeSelect);
    setSelectedGrade(newGradeSelect);
    setNewGradeSelect('');
  };

  const handleAddGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupInput.trim()) return;
    addTeacherGroup(teacher.id, selectedGrade, newGroupInput);
    setNewGroupInput('');
  };

  const remainingGradeOptions = DEFAULT_GRADE_OPTIONS.filter(
    (g) => !teacher.grades.includes(g)
  );

  return (
    <div className="space-y-6">
      {/* 1. Teacher Identity & Switcher Bar */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-xs font-semibold text-[#0B3B32]">مساحة عمل المعلم</span>
          <h1 className="text-xl font-extrabold text-[#0F1E2E] mt-0.5">
            {teacher.name} — {teacher.subject}
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            إدارة السنوات الدراسية، الترمات، الشهور، الحصص، التقييمات، والمصاريف الشهرية
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={teacher.id}
            onChange={(e) => onSelectTeacherId(e.target.value)}
            className="px-3 py-2 text-xs font-bold bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] cursor-pointer"
            aria-label="تبديل حساب المعلم"
          >
            {state.teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.subject})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              onOpenAddStudent(teacher.id, selectedGrade, state.activeTerm, state.activeMonth)
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E5E0D5] bg-white hover:bg-[#FAF8F5] text-xs font-semibold text-[#0F1E2E] cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4 text-[#0B3B32]" />
            إضافة طالب
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingSession(null);
              setShowSessionModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            إضافة حصة جديدة
          </button>
        </div>
      </div>

      {lastSessionToast && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-900">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{lastSessionToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setLastSessionToast(null)}
            className="text-emerald-700 hover:underline font-semibold cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* 2. Hierarchy Navigator: Years (Grades) -> Terms -> Months */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-4">
        {/* Level 1: Years / Grade Levels */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#64748B] ml-1">السنوات الدراسية:</span>
            {teacher.grades.map((grade) => {
              const count = state.students.filter(
                (s) => s.teacherId === teacher.id && s.gradeLevel === grade
              ).length;
              const active = selectedGrade === grade;
              return (
                <button
                  key={grade}
                  type="button"
                  onClick={() => setSelectedGrade(grade)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0B3B32] text-white'
                      : 'bg-[#F3EFE6] text-[#334155] hover:bg-[#E5E0D5]/70'
                  }`}
                >
                  {grade}{' '}
                  <span className={active ? 'text-slate-300' : 'text-[#64748B]'}>({count})</span>
                </button>
              );
            })}
          </div>

          {remainingGradeOptions.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={newGradeSelect}
                onChange={(e) => setNewGradeSelect(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-[#E5E0D5] rounded-lg bg-[#FAF8F5]"
              >
                <option value="">+ إضافة سنة دراسية...</option>
                {remainingGradeOptions.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              {newGradeSelect && (
                <button
                  type="button"
                  onClick={handleAddGrade}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0B3B32] text-white text-xs font-semibold cursor-pointer"
                >
                  إضافة
                </button>
              )}
            </div>
          )}
        </div>

        {/* Level 2 & 3: Terms + Months */}
        <div className="pt-3 border-t border-[#E5E0D5] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[#64748B] ml-1">الترم الدراسي:</span>
            <div className="inline-flex bg-[#F3EFE6] p-1 rounded-lg">
              {TERM_OPTIONS.map((term) => {
                const active = state.activeTerm === term;
                return (
                  <button
                    key={term}
                    type="button"
                    onClick={() => handleTermSwitch(term)}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-bold cursor-pointer whitespace-nowrap ${
                      active ? 'bg-white text-[#0B3B32] shadow-xs' : 'text-[#4A5568]'
                    }`}
                  >
                    {term}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-[#64748B] ml-1">الشهور:</span>
            {TERM_MONTHS[state.activeTerm].map((m) => {
              const active = state.activeMonth === m;
              const hasSess = state.sessions.some(
                (s) =>
                  s.teacherId === teacher.id &&
                  s.gradeLevel === selectedGrade &&
                  s.term === state.activeTerm &&
                  s.monthLabel === m
              );
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setActivePeriod(state.activeTerm, m)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap border ${
                    active
                      ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                      : 'bg-white text-[#334155] border-[#E5E0D5] hover:bg-[#FAF8F5]'
                  }`}
                >
                  {m}
                  {hasSess && !active && (
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5 align-middle" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. Live Stats Strip for Active Grade + Month */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>طلاب {selectedGrade}</span>
            <Users className="w-4 h-4 text-[#0B3B32]" />
          </div>
          <p className="text-xl font-extrabold text-[#0F1E2E] mt-1.5 tabular-nums">
            {gradeStudents.length} طالب
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">{gradeGroups.length} مجموعات</p>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>حصص شهر {state.activeMonth}</span>
            <ClipboardCheck className="w-4 h-4 text-blue-700" />
          </div>
          <p className="text-xl font-extrabold text-[#0F1E2E] mt-1.5 tabular-nums">
            {monthGradeSessions.length} حصص
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">{state.activeTerm}</p>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>تحصيل شهر {state.activeMonth}</span>
            <Wallet className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="text-xl font-extrabold text-[#0F1E2E] mt-1.5 tabular-nums">
            {gradeMonthMetrics.collected.toLocaleString('en-US')} ج.م
          </p>
          <p className="text-[11px] text-[#8A641E] mt-0.5 tabular-nums">
            {gradeMonthMetrics.remaining > 0
              ? `متبقي ${gradeMonthMetrics.remaining.toLocaleString('en-US')} ج.م`
              : 'تحصيل مكتمل 100%'}
          </p>
        </div>

        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>الحضور والاختبارات</span>
            <Layers className="w-4 h-4 text-[#64748B]" />
          </div>
          <p className="text-xl font-extrabold text-[#0F1E2E] mt-1.5 tabular-nums">
            {gradeMonthMetrics.attendancePct !== null
              ? `${gradeMonthMetrics.attendancePct}% حضور`
              : 'لا توجد حصص'}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
            متوسط الامتحانات:{' '}
            {gradeMonthMetrics.examAvgPct !== null ? `${gradeMonthMetrics.examAvgPct}%` : '—'}
          </p>
        </div>
      </div>

      {/* 4. Sub-Navigation Tabs Inside Grade/Month */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-1.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSubTab('students')}
          className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
            subTab === 'students' ? 'bg-[#0B3B32] text-white' : 'text-[#4A5568] hover:bg-[#F3EFE6]'
          }`}
        >
          الطلاب والمصاريف ({gradeStudents.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('sessions')}
          className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
            subTab === 'sessions' ? 'bg-[#0B3B32] text-white' : 'text-[#4A5568] hover:bg-[#F3EFE6]'
          }`}
        >
          الحصص والمتابعة ({monthGradeSessions.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('reports')}
          className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
            subTab === 'reports' ? 'bg-[#0B3B32] text-white' : 'text-[#4A5568] hover:bg-[#F3EFE6]'
          }`}
        >
          التقارير الشهرية لأولياء الأمور
        </button>
        <button
          type="button"
          onClick={() => setSubTab('alerts_diagnostics')}
          className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
            subTab === 'alerts_diagnostics'
              ? 'bg-[#0B3B32] text-white'
              : 'text-[#4A5568] hover:bg-[#F3EFE6]'
          }`}
        >
          التنبيهات والتشخيص ({teacherAlerts.filter((a) => a.status === 'جديد').length})
        </button>
      </div>

      {/* SUB-TAB 1: STUDENTS & MONTHLY TUITION FEES */}
      {subTab === 'students' && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-[#64748B] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="بحث بكود الطالب (101) أو الاسم..."
                  className="w-full pr-9 pl-3 py-2 text-xs bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                />
              </div>

              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
              >
                <option value="كل المجموعات">كل المجموعات</option>
                {gradeGroups.map((grp) => (
                  <option key={grp} value={grp}>
                    {grp}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <form onSubmit={handleAddGroup} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newGroupInput}
                  onChange={(e) => setNewGroupInput(e.target.value)}
                  placeholder="اسم مجموعة جديدة..."
                  className="w-40 px-3 py-1.5 text-xs border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg border border-[#E5E0D5] hover:bg-[#FAF8F5] text-xs font-semibold text-[#334155] cursor-pointer whitespace-nowrap"
                >
                  + مجموعة
                </button>
              </form>

              <TableExportActions
                filename={`students_${teacher.subject}_${selectedGrade}_${state.activeMonth}`}
                headers={[
                  'الكود',
                  'اسم الطالب',
                  'اسم ولي الأمر',
                  'وظيفة الأب',
                  'هاتف الطالب',
                  'هاتف ولي الأمر',
                  'السنة الدراسية',
                  'المجموعة',
                  'المصروف الشهري (ج.م)',
                  `المدفوع (${state.activeMonth})`,
                  'المتبقي (ج.م)',
                  'حالة السداد',
                ]}
                rows={filteredStudents.map((st) => {
                  const due = st.monthlyFeeAmount || teacher.monthlyFeeDefault;
                  const paid = Number(st.paidByMonth?.[periodKey] ?? 0);
                  const remaining = Math.max(0, due - paid);
                  const statusLabel = remaining === 0 ? 'خالص' : paid > 0 ? 'مدفوع جزئياً' : 'غير مدفوع';
                  return [
                    `#${st.studentCode}`,
                    st.fullName,
                    st.parentName,
                    st.fatherJob,
                    st.studentPhone,
                    st.parentPhone,
                    st.gradeLevel,
                    st.groupName,
                    due,
                    paid,
                    remaining,
                    statusLabel,
                  ];
                })}
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#FAF8F5] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                  <th className="py-3 px-4">الكود</th>
                  <th className="py-3 px-4">الطالب ووظيفة الأب</th>
                  <th className="py-3 px-4">المجموعة</th>
                  <th className="py-3 px-4">هاتف الطالب / ولي الأمر</th>
                  <th className="py-3 px-4">مصاريف شهر {state.activeMonth}</th>
                  <th className="py-3 px-4">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5] text-sm">
                {filteredStudents.map((st) => {
                  const due = st.monthlyFeeAmount || teacher.monthlyFeeDefault;
                  const paid = Number(st.paidByMonth?.[periodKey] ?? 0);
                  const remaining = Math.max(0, due - paid);
                  const isEditingPay = editingPaymentStudentId === st.id;

                  return (
                    <tr key={st.id} className="hover:bg-[#FAF8F5]/70">
                      <td className="py-3 px-4 font-mono font-bold text-[#0B3B32] tabular-nums">
                        #{st.studentCode}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-[#0F1E2E]">{st.fullName}</p>
                        <p className="text-xs text-[#64748B]">
                          ولي الأمر: {st.parentName} · {st.fatherJob}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#334155]">{st.groupName}</td>
                      <td className="py-3 px-4 text-xs text-[#334155] tabular-nums">
                        <span className="block">طالب: {st.studentPhone}</span>
                        <span className="text-[#64748B]">ولي أمر: {st.parentPhone}</span>
                      </td>
                      <td className="py-3 px-4 text-xs tabular-nums">
                        {isEditingPay ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              value={paymentDraft}
                              onChange={(e) => setPaymentDraft(e.target.value)}
                              className="w-20 px-2 py-1 border border-[#0B3B32] rounded bg-white text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                recordStudentMonthlyPayment(
                                  st.id,
                                  state.activeTerm,
                                  state.activeMonth,
                                  Number(paymentDraft) || 0
                                );
                                setEditingPaymentStudentId(null);
                              }}
                              className="px-2 py-1 rounded bg-[#0B3B32] text-white font-semibold cursor-pointer"
                            >
                              حفظ
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-bold ${
                                remaining === 0
                                  ? 'text-emerald-700'
                                  : paid > 0
                                  ? 'text-[#8A641E]'
                                  : 'text-red-700'
                              }`}
                            >
                              {paid} / {due} ج.م
                              {remaining > 0 ? ` (متبقي ${remaining})` : ' · خالص'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPaymentStudentId(st.id);
                                setPaymentDraft(String(due));
                              }}
                              className="text-[#0B3B32] hover:underline font-semibold cursor-pointer"
                            >
                              تحديث السداد
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              openScorecard(st.id, state.activeTerm, state.activeMonth)
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#E8F3F0] hover:bg-[#D5EBE4] text-xs font-semibold text-[#0B3B32] cursor-pointer whitespace-nowrap"
                          >
                            <BarChart3 className="w-3.5 h-3.5" />
                            عرض التقرير الرقمي الشهري
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteStudent(st.id)}
                            className="p-1.5 rounded-lg text-[#64748B] hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            title="حذف الطالب"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredStudents.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-[#64748B]">
                      لا يوجد طلاب في {selectedGrade} مطابقون للبحث. يمكنك إضافة طالب جديد بالكود
                      التلقائي من الزر بالأعلى.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: SESSIONS & EVALUATION LOG */}
      {subTab === 'sessions' && (
        <div className="space-y-4">
          {monthGradeSessions.length > 0 && (
            <div className="bg-white border border-[#E5E0D5] rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#0F1E2E]">
                  سجل الحصص والدرجات والتقييمات — {selectedGrade} ({state.activeMonth})
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                  إجمالي الحصص المسجلة: {monthGradeSessions.length} حصص
                </p>
              </div>
              <TableExportActions
                filename={`sessions_${teacher.subject}_${selectedGrade}_${state.activeMonth}`}
                headers={[
                  'التاريخ',
                  'عنوان الحصة',
                  'المجموعة',
                  'كود الطالب',
                  'اسم الطالب',
                  'الحضور',
                  'الدرجة',
                  'الدرجة النهائية',
                  'النسبة %',
                  'التسميع',
                  'الواجب المنزلي',
                  'النشاط',
                  'مدفوع في الحصة (ج.م)',
                ]}
                rows={monthGradeSessions.flatMap((sess) =>
                  sess.entries.map((entry) => {
                    const maxScore = entry.examMaxScore || sess.examMaxScore;
                    const pct = sess.hasExam ? calcPct(entry.examScore, maxScore) : null;
                    return [
                      sess.sessionDate,
                      sess.title,
                      sess.groupName,
                      `#${entry.studentCode}`,
                      entry.studentName,
                      entry.attendance,
                      sess.hasExam && entry.examScore !== undefined ? entry.examScore : '—',
                      sess.hasExam ? maxScore : '—',
                      pct !== null ? `${pct}%` : '—',
                      entry.recitation,
                      entry.homework,
                      entry.activity,
                      entry.feePaidInSession ?? 0,
                    ];
                  })
                )}
              />
            </div>
          )}

          {monthGradeSessions.length === 0 ? (
            <div className="bg-white border border-[#E5E0D5] rounded-xl p-10 text-center">
              <ClipboardCheck className="w-8 h-8 text-[#64748B] mx-auto mb-2" />
              <p className="text-sm font-bold text-[#0F1E2E]">
                لا توجد حصص مسجلة في {selectedGrade} لشهر {state.activeMonth}
              </p>
              <p className="text-xs text-[#64748B] mt-1 mb-4">
                ابدأ بإضافة حصة لتسجيل الحضور بالغياب بعذر أو بدون عذر والامتحان والتسميع والواجب والنشاط.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingSession(null);
                  setShowSessionModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                إضافة أول حصة لهذا الشهر
              </button>
            </div>
          ) : (
            monthGradeSessions.map((sess) => {
              const presentCount = sess.entries.filter((e) => e.attendance === 'حاضر').length;
              const unexcusedCount = sess.entries.filter(
                (e) => e.attendance === 'غائب بدون عذر'
              ).length;
              const excusedCount = sess.entries.filter(
                (e) => e.attendance === 'غائب بعذر مسبق'
              ).length;
              const isExpanded = expandedSessionId === sess.id;

              return (
                <div
                  key={sess.id}
                  className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden"
                >
                  <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] tabular-nums">
                        <span>{sess.sessionDate}</span>
                        <span>·</span>
                        <span>{sess.groupName}</span>
                        {sess.hasExam && (
                          <>
                            <span>·</span>
                            <span className="text-[#0B3B32] font-semibold">
                              امتحان من {sess.examMaxScore}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-[#0F1E2E] mt-1">{sess.title}</h3>
                      <p className="text-xs text-[#4A5568] mt-1 tabular-nums">
                        حضور: <strong className="text-emerald-700">{presentCount}</strong> · غياب
                        بعذر: <strong className="text-[#8A641E]">{excusedCount}</strong> · غياب بدون
                        عذر: <strong className="text-red-700">{unexcusedCount}</strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSessionId(isExpanded ? null : sess.id)
                        }
                        className="px-3 py-1.5 rounded-lg border border-[#E5E0D5] hover:bg-[#FAF8F5] text-xs font-semibold text-[#0F1E2E] cursor-pointer"
                      >
                        {isExpanded ? 'إخفاء التفاصيل' : 'عرض سجل الطلاب'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSession(sess);
                          setShowSessionModal(true);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        تعديل الرصد
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSession(sess.id)}
                        className="p-1.5 rounded-lg text-[#64748B] hover:text-red-700 hover:bg-red-50 cursor-pointer"
                        title="حذف الحصة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-[#E5E0D5] overflow-x-auto">
                      <table className="w-full text-right border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#FAF8F5] border-b border-[#E5E0D5] text-[#4A5568]">
                            <th className="py-2.5 px-4">الكود</th>
                            <th className="py-2.5 px-4">الطالب</th>
                            <th className="py-2.5 px-4">الحضور</th>
                            <th className="py-2.5 px-4">الامتحان</th>
                            <th className="py-2.5 px-4">التسميع</th>
                            <th className="py-2.5 px-4">الواجب</th>
                            <th className="py-2.5 px-4">النشاط</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E0D5]">
                          {sess.entries.map((entry) => {
                            const pct = sess.hasExam
                              ? calcPct(entry.examScore, entry.examMaxScore || sess.examMaxScore)
                              : null;
                            return (
                              <tr key={entry.studentId}>
                                <td className="py-2.5 px-4 font-mono font-bold text-[#0B3B32] tabular-nums">
                                  #{entry.studentCode}
                                </td>
                                <td className="py-2.5 px-4 font-semibold text-[#0F1E2E]">
                                  {entry.studentName}
                                </td>
                                <td className="py-2.5 px-4">
                                  <span
                                    className={`font-semibold ${
                                      entry.attendance === 'حاضر'
                                        ? 'text-emerald-700'
                                        : entry.attendance === 'غائب بعذر مسبق'
                                        ? 'text-[#8A641E]'
                                        : 'text-red-700'
                                    }`}
                                  >
                                    {entry.attendance}
                                  </span>
                                </td>
                                <td className="py-2.5 px-4 tabular-nums">
                                  {pct !== null
                                    ? `${entry.examScore}/${entry.examMaxScore || sess.examMaxScore} (${pct}%)`
                                    : '—'}
                                </td>
                                <td className="py-2.5 px-4">{entry.recitation}</td>
                                <td className="py-2.5 px-4">{entry.homework}</td>
                                <td className="py-2.5 px-4">{entry.activity}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SUB-TAB 3: AUTOMATIC MONTHLY PARENT REPORTS */}
      {subTab === 'reports' && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0F1E2E]">
                التقارير الشهرية التلقائية لأولياء الأمور — {selectedGrade} ({state.activeMonth})
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5">
                يتجمع تلقائياً من حصص الشهر ودرجات الاختبارات والواجبات والمصاريف مع جاهزية الإرسال والطباعة
              </p>
            </div>
            <TableExportActions
              filename={`reports_${teacher.subject}_${selectedGrade}_${state.activeMonth}`}
              headers={[
                'الكود',
                'اسم الطالب',
                'التقييم العام',
                'نسبة الحضور %',
                'الحصص المحضورة',
                'متوسط الامتحانات %',
                'التزام الواجب %',
                'التسميع %',
                'النشاط %',
                'حالة المصاريف',
                'المدفوع (ج.م)',
                'المتبقي (ج.م)',
              ]}
              rows={gradeMonthlyReports.map((rep) => [
                `#${rep.student.studentCode}`,
                rep.student.fullName,
                rep.evaluationTitle,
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

          <div className="divide-y divide-[#E5E0D5]">
            {gradeMonthlyReports.map((rep) => (
              <div
                key={rep.student.id}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-[#FAF8F5]/70"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-[#0B3B32] tabular-nums">
                      #{rep.student.studentCode}
                    </span>
                    <span className="font-bold text-[#0F1E2E] text-sm">
                      {rep.student.fullName}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="text-[#4A5568]">{rep.evaluationTitle}</span>
                  </div>
                  <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                    حضور {rep.attendancePercent}% ({rep.presentCount}/{rep.sessionsCount}) · متوسط
                    الامتحانات: {rep.avgExamPercent !== null ? `${rep.avgExamPercent}%` : '—'} ·
                    الواجب {rep.homeworkPercent}% · المصاريف: {rep.feeStatusLabel}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      openScorecard(rep.student.id, state.activeTerm, state.activeMonth)
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    واتساب ولي الأمر
                  </a>
                </div>
              </div>
            ))}
            {gradeMonthlyReports.length === 0 && (
              <div className="p-8 text-center text-xs text-[#64748B]">
                لا يوجد طلاب في هذا الصف لعرض تقاريرهم الشهرية.
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: TEACHER ALERTS & DIAGNOSTICS */}
      {subTab === 'alerts_diagnostics' && (
        <div className="space-y-6">
          {teacherAnalytics && (
            <TeacherDiagnosticsPanel
              teacherId={teacher.id}
              analytics={teacherAnalytics}
              viewerRole="teacher"
            />
          )}

          <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E0D5] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0F1E2E]">
                  رسائل أولياء الأمور التلقائية للمعلم ({teacherAlerts.length})
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  رسائل الغياب والدرجات ورسائل الشكر والتقدير الناتجة عن الحصص
                </p>
              </div>
            </div>
            <div className="divide-y divide-[#E5E0D5]">
              {teacherAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="px-5 py-4 flex flex-wrap items-start justify-between gap-4"
                >
                  <div className="space-y-1 flex-1 min-w-[260px]">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-bold ${
                          alert.alertType === 'thank_you'
                            ? 'text-emerald-700'
                            : alert.alertType === 'absence'
                            ? 'text-red-700'
                            : 'text-[#8A641E]'
                        }`}
                      >
                        {alert.priority}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono font-semibold text-[#0B3B32] tabular-nums">
                        #{alert.studentCode}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-semibold text-[#0F1E2E]">{alert.gradeLevel}</span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={
                          alert.status === 'تم الإرسال'
                            ? 'text-emerald-700 font-semibold'
                            : 'text-[#64748B]'
                        }
                      >
                        {alert.status}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-[#0F1E2E]">{alert.title}</p>
                    <p className="text-xs leading-relaxed text-[#4A5568]">{alert.message}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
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
                    {alert.status === 'جديد' && (
                      <button
                        type="button"
                        onClick={() => markAlertSent(alert.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-[#E5E0D5] text-xs font-semibold text-[#334155] hover:bg-[#FAF8F5] cursor-pointer"
                      >
                        تم الإرسال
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
              ))}
              {teacherAlerts.length === 0 && (
                <div className="p-8 text-center text-xs text-[#64748B]">
                  لا توجد تنبيهات مسجلة لهذا المعلم حالياً.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <NewSessionModal
        isOpen={showSessionModal}
        onClose={() => {
          setShowSessionModal(false);
          setEditingSession(null);
        }}
        teacherId={teacher.id}
        gradeLevel={selectedGrade}
        term={state.activeTerm}
        monthLabel={state.activeMonth}
        editingSession={editingSession}
        onSaved={(summary) => {
          setLastSessionToast(
            `تم حفظ «${summary.title}» وتحديث التقارير — أُصدر ${summary.absenceAlertsCount} تنبيه غياب، ${summary.lowExamAlertsCount} تنبيه درجة، و${summary.thankYouAlertsCount} رسالة شكر وتقدير.`
          );
        }}
      />

      <MonthlyReportModal
        report={previewReport}
        onClose={() => setPreviewReport(null)}
      />
    </div>
  );
};
