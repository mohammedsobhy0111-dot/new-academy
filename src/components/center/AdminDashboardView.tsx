import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  Plus,
  RotateCcw,
  Search,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useCenterStore } from '../../context/CenterStoreContext';
import {
  DEFAULT_GRADE_OPTIONS,
  TERM_MONTHS,
  TERM_OPTIONS,
  getMonthPeriodKey,
  type TermName,
} from '../../types/center';
import { TableExportActions } from './TableExportActions';
import { TeacherDiagnosticsPanel } from './TeacherDiagnosticsPanel';

const TEACHER_LINE_COLORS = ['#0B3B32', '#B8860B', '#0D6E52', '#1D4ED8', '#B91C1C'];

interface AdminDashboardViewProps {
  onOpenAddStudent: (teacherId?: string) => void;
  onJumpToTeacherWorkspace: (teacherId: string) => void;
  onOpenAlertsHub: () => void;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  onOpenAddStudent,
  onJumpToTeacherWorkspace,
  onOpenAlertsHub,
}) => {
  const {
    state,
    analyticsByTeacherId,
    totalCenterRevenue,
    totalTeachersRevenue,
    totalTeachersPayout,
    totalCenterStudents,
    setActivePeriod,
    addTeacher,
    resetDemoData,
    openScorecard,
  } = useCenterStore();

  // 'overview' or specific teacherId for dedicated teacher file tab
  const [activeAdminTab, setActiveAdminTab] = useState<string>('overview');
  const [studentSearch, setStudentSearch] = useState('');
  const [showAddTeacherModal, setShowAddTeacherModal] = useState(false);

  // Add Teacher form state
  const [tName, setTName] = useState('');
  const [tSubject, setTSubject] = useState('');
  const [tPhone, setTPhone] = useState('');
  const [tBio, setTBio] = useState('');
  const [tCommission, setTCommission] = useState('25');
  const [tFixedSalary, setTFixedSalary] = useState('2000');
  const [tMonthlyFee, setTMonthlyFee] = useState('250');
  const [tGrades, setTGrades] = useState<string[]>(['أولى إعدادي', 'ثانية إعدادي', 'ثالثة إعدادي']);

  const pendingAlertsCount = useMemo(
    () => state.alerts.filter((a) => a.status === 'جديد').length,
    [state.alerts]
  );

  const activeMonthSessionsCount = useMemo(
    () =>
      state.sessions.filter(
        (s) => s.term === state.activeTerm && s.monthLabel === state.activeMonth
      ).length,
    [state.sessions, state.activeTerm, state.activeMonth]
  );

  // 1. Revenue comparison per teacher (BarChart)
  const revenueComparisonData = useMemo(() => {
    return state.teachers.map((t) => {
      const a = analyticsByTeacherId.get(t.id);
      const rev = a?.activeMonthRevenue ?? 0;
      const payout = a?.activeTeacherPayout ?? 0;
      const centerNet = Math.max(0, rev - Math.round((rev * (100 - t.centerCommissionPercent)) / 100));
      return {
        name: t.name.replace('مستر ', 'أ. '),
        fullName: t.name,
        subject: t.subject,
        إيراد_المعلم: rev,
        مستحقات_المعلم: payout,
        حصة_السنتر: centerNet,
      };
    });
  }, [state.teachers, analyticsByTeacherId]);

  // 2. Multi-teacher monthly student count & growth curve
  const multiTeacherGrowthChartData = useMemo(() => {
    const monthsSet = new Set<string>();
    state.teachers.forEach((t) => {
      const a = analyticsByTeacherId.get(t.id);
      a?.timeline.forEach((snap) => monthsSet.add(snap.monthLabel));
    });
    const months = Array.from(monthsSet);

    return months.map((month) => {
      const row: Record<string, string | number> = { month };
      state.teachers.forEach((t) => {
        const a = analyticsByTeacherId.get(t.id);
        const snap = a?.timeline.find((s) => s.monthLabel === month);
        row[t.id] = snap ? snap.studentCount : 0;
      });
      return row;
    });
  }, [state.teachers, analyticsByTeacherId]);

  // 3. Multi-teacher monthly payout / salary progression chart
  const multiTeacherSalaryChartData = useMemo(() => {
    const monthsSet = new Set<string>();
    state.teachers.forEach((t) => {
      const a = analyticsByTeacherId.get(t.id);
      a?.timeline.forEach((snap) => monthsSet.add(snap.monthLabel));
    });
    const months = Array.from(monthsSet);

    return months.map((month) => {
      const row: Record<string, string | number> = { month };
      state.teachers.forEach((t) => {
        const a = analyticsByTeacherId.get(t.id);
        const snap = a?.timeline.find((s) => s.monthLabel === month);
        row[t.id] = snap ? snap.teacherPayout : 0;
      });
      return row;
    });
  }, [state.teachers, analyticsByTeacherId]);

  const selectedTeacher = useMemo(
    () => state.teachers.find((t) => t.id === activeAdminTab) || null,
    [state.teachers, activeAdminTab]
  );

  const selectedTeacherAnalytics = useMemo(
    () => (selectedTeacher ? analyticsByTeacherId.get(selectedTeacher.id) || null : null),
    [selectedTeacher, analyticsByTeacherId]
  );

  const selectedTeacherTimelineWithRates = useMemo(() => {
    if (!selectedTeacherAnalytics) return [];
    return selectedTeacherAnalytics.timeline.map((snap, idx, arr) => {
      const prev = idx > 0 ? arr[idx - 1] : null;
      const studentGrowthPct =
        prev && prev.studentCount > 0
          ? Math.round(((snap.studentCount - prev.studentCount) / prev.studentCount) * 100)
          : 0;
      const salaryGrowthPct =
        prev && prev.teacherPayout > 0
          ? Math.round(((snap.teacherPayout - prev.teacherPayout) / prev.teacherPayout) * 100)
          : 0;
      return {
        ...snap,
        نمو_الطلاب_pct: studentGrowthPct,
        زيادة_الراتب_pct: salaryGrowthPct,
      };
    });
  }, [selectedTeacherAnalytics]);

  const selectedTeacherStudents = useMemo(() => {
    if (!selectedTeacher) return [];
    const q = studentSearch.trim().toLowerCase();
    return state.students.filter((s) => {
      if (s.teacherId !== selectedTeacher.id) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.includes(q) ||
        s.gradeLevel.toLowerCase().includes(q) ||
        s.groupName.toLowerCase().includes(q)
      );
    });
  }, [state.students, selectedTeacher, studentSearch]);

  const handleTermChange = (term: TermName) => {
    const months = TERM_MONTHS[term];
    const nextMonth = months.includes(state.activeMonth) ? state.activeMonth : months[0];
    setActivePeriod(term, nextMonth);
  };

  const handleCreateTeacher = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tName.trim() || !tSubject.trim()) return;
    const created = addTeacher({
      name: tName,
      subject: tSubject,
      phone: tPhone || '01000000000',
      bio: tBio || `مدرس مادة ${tSubject}`,
      centerCommissionPercent: Number(tCommission) || 25,
      baseFixedSalary: Number(tFixedSalary) || 2000,
      monthlyFeeDefault: Number(tMonthlyFee) || 250,
      grades: tGrades,
    });
    setShowAddTeacherModal(false);
    setTName('');
    setTSubject('');
    setTPhone('');
    setTBio('');
    setActiveAdminTab(created.id);
  };

  const toggleGradeSelection = (grade: string) => {
    setTGrades((prev) =>
      prev.includes(grade) ? prev.filter((g) => g !== grade) : [...prev, grade]
    );
  };

  const activePeriodKey = getMonthPeriodKey(state.activeTerm, state.activeMonth);

  return (
    <div className="space-y-6">
      {/* Workspace Toolbar: Term/Month + Actions */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0F1E2E]">
            لوحة تحكم إدارة السنتر والتحليلات المالية
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            متابعة شاملة لإيرادات السنتر، وأداء كل مدرس على حدة، ونسب النمو الشهرية وتشخيص المشكلات
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg px-2.5 py-1.5">
            <Calendar className="w-4 h-4 text-[#64748B] shrink-0" />
            <select
              value={state.activeTerm}
              onChange={(e) => handleTermChange(e.target.value as TermName)}
              className="bg-transparent text-xs font-semibold text-[#0F1E2E] focus:outline-none cursor-pointer"
              aria-label="الترم الدراسي"
            >
              {TERM_OPTIONS.map((term) => (
                <option key={term} value={term}>
                  {term}
                </option>
              ))}
            </select>
            <span className="text-slate-300">/</span>
            <select
              value={state.activeMonth}
              onChange={(e) => setActivePeriod(state.activeTerm, e.target.value)}
              className="bg-transparent text-xs font-semibold text-[#0B3B32] focus:outline-none cursor-pointer"
              aria-label="الشهر"
            >
              {TERM_MONTHS[state.activeTerm].map((m) => (
                <option key={m} value={m}>
                  شهر {m}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowAddTeacherModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E5E0D5] bg-white hover:bg-[#FAF8F5] text-xs font-semibold text-[#0F1E2E] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[#0B3B32]" />
            إضافة مدرس
          </button>

          <button
            type="button"
            onClick={resetDemoData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E5E0D5] bg-white hover:bg-[#FAF8F5] text-xs font-medium text-[#4A5568] cursor-pointer whitespace-nowrap shrink-0"
            title="إعادة ضبط البيانات التجريبية"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            إعادة ضبط البيانات
          </button>
        </div>
      </div>

      {/* Teacher Tabs Bar (Center Overview + Individual Teacher Dossier Tabs) */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-1.5 flex items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveAdminTab('overview')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeAdminTab === 'overview'
              ? 'bg-[#0B3B32] text-white'
              : 'text-[#4A5568] hover:bg-[#F3EFE6]'
          }`}
        >
          نظرة شاملة للسنتر ({state.teachers.length} مدرسين)
        </button>

        {state.teachers.map((teacher, idx) => {
          const isSelected = activeAdminTab === teacher.id;
          const a = analyticsByTeacherId.get(teacher.id);
          return (
            <button
              key={teacher.id}
              type="button"
              onClick={() => setActiveAdminTab(teacher.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer ${
                isSelected
                  ? 'bg-[#0B3B32] text-white'
                  : 'text-[#334155] hover:bg-[#F3EFE6]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{
                  backgroundColor: TEACHER_LINE_COLORS[idx % TEACHER_LINE_COLORS.length],
                }}
              />
              <span>{teacher.name}</span>
              <span className={isSelected ? 'text-slate-300' : 'text-[#64748B]'}>
                · {teacher.subject} ({a?.activeStudentCount ?? 0})
              </span>
            </button>
          );
        })}
      </div>

      {/* VIEW 1: CENTER-WIDE OVERVIEW */}
      {activeAdminTab === 'overview' && (
        <div className="space-y-6">
          {/* 4-Metric KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
                <span>إجمالي إيرادات السنتر ({state.activeMonth})</span>
                <Wallet className="w-4 h-4 text-[#0B3B32]" />
              </div>
              <p className="text-2xl font-extrabold text-[#0F1E2E] mt-2 tabular-nums">
                {totalCenterRevenue.toLocaleString('en-US')}{' '}
                <span className="text-sm font-semibold text-[#64748B]">ج.م</span>
              </p>
              <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                إجمالي تحصيل المدرسين معاً: {totalTeachersRevenue.toLocaleString('en-US')} ج.م
              </p>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
                <span>إجمالي رواتب ومستحقات المدرسين</span>
                <TrendingUp className="w-4 h-4 text-blue-700" />
              </div>
              <p className="text-2xl font-extrabold text-[#0F1E2E] mt-2 tabular-nums">
                {totalTeachersPayout.toLocaleString('en-US')}{' '}
                <span className="text-sm font-semibold text-[#64748B]">ج.م</span>
              </p>
              <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                ثابت + نسبة التحصيل لـ {state.teachers.length} مدرسين
              </p>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
                <span>إجمالي الطلاب المسجلين بالسنتر</span>
                <Users className="w-4 h-4 text-emerald-700" />
              </div>
              <p className="text-2xl font-extrabold text-[#0F1E2E] mt-2 tabular-nums">
                {totalCenterStudents}{' '}
                <span className="text-sm font-semibold text-[#64748B]">طالب</span>
              </p>
              <p className="text-xs text-[#64748B] mt-1">
                موزعين على {state.teachers.length} مواد وصفوف متعددة
              </p>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-xs font-medium text-[#64748B]">
                <span>الحصص والتنبيهات التلقائية</span>
                <Bell className="w-4 h-4 text-[#B8860B]" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <p className="text-2xl font-extrabold text-[#0F1E2E] tabular-nums">
                  {activeMonthSessionsCount}{' '}
                  <span className="text-sm font-semibold text-[#64748B]">حصة</span>
                </p>
                <button
                  type="button"
                  onClick={onOpenAlertsHub}
                  className="text-xs font-semibold text-[#8A641E] hover:underline cursor-pointer tabular-nums"
                >
                  {pendingAlertsCount} تنبيه جاهز للإرسال
                </button>
              </div>
              <p className="text-xs text-[#64748B] mt-1">
                {state.activeTerm} · شهر {state.activeMonth}
              </p>
            </div>
          </div>

          {/* Chart Row 1: Teacher Revenue vs Payout BarChart */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-bold text-[#0F1E2E]">
                  مقارنة إيرادات ومستحقات كل مدرس بشكل مستقل ({state.activeMonth})
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  يعرض صافي الإيراد المحصل لكل مادة، ومستحقات المدرس، وحصة إدارة السنتر
                </p>
              </div>
            </div>
            <div className="h-72 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revenueComparisonData} margin={{ top: 10, right: 16, left: 8, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#334155' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                  <Tooltip
                    formatter={(val) => [`${Number(val).toLocaleString('en-US')} ج.م`]}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #E5E0D5',
                      fontSize: '12px',
                      direction: 'rtl',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="إيراد_المعلم" name="إيراد المادة (ج.م)" fill="#0B3B32" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="مستحقات_المعلم" name="راتب ومستحقات المدرس" fill="#B8860B" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="حصة_السنتر" name="نسبة السنتر" fill="#94A3B8" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart Row 2: Two side-by-side Line Charts (Student Growth & Salary Increase) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <div className="mb-4">
                <h2 className="text-base font-bold text-[#0F1E2E]">
                  منحنى نمو أعداد الطلاب شهرياً لكل مدرس
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  تطور عدد الطلاب المسجلين لكل معلم عبر شهور الترم
                </p>
              </div>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={multiTeacherGrowthChartData} margin={{ top: 8, right: 14, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#334155' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                    <Tooltip
                      formatter={(val) => [`${val} طالب`]}
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #E5E0D5',
                        fontSize: '12px',
                        direction: 'rtl',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    {state.teachers.map((t, idx) => (
                      <Line
                        key={t.id}
                        type="monotone"
                        dataKey={t.id}
                        name={t.name.replace('مستر ', 'أ. ')}
                        stroke={TEACHER_LINE_COLORS[idx % TEACHER_LINE_COLORS.length]}
                        strokeWidth={2.5}
                        dot={{ r: 4 }}
                        activeDot={{ r: 6 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <div className="mb-4">
                <h2 className="text-base font-bold text-[#0F1E2E]">
                  منحنى الزيادة الشهرية في رواتب ومستحقات المدرسين
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  تطور مستحقات كل مدرس بالجنيه المصري شهرياً بناءً على التحصيل الفعلي
                </p>
              </div>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={multiTeacherSalaryChartData} margin={{ top: 8, right: 14, left: 8, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" />
                    <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#334155' }} />
                    <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                    <Tooltip
                      formatter={(val) => [`${Number(val).toLocaleString('en-US')} ج.م`]}
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #E5E0D5',
                        fontSize: '12px',
                        direction: 'rtl',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    {state.teachers.map((t, idx) => (
                      <Line
                        key={t.id}
                        type="monotone"
                        dataKey={t.id}
                        name={t.name.replace('مستر ', 'أ. ')}
                        stroke={TEACHER_LINE_COLORS[idx % TEACHER_LINE_COLORS.length]}
                        strokeWidth={2.5}
                        dot={{ r: 4 }}
                        activeDot={{ r: 6 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Comprehensive Per-Teacher Independent Table */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0F1E2E]">
                  بطاقة الأداء المستقلة لكل مدرس ({state.activeMonth})
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  اضغط على «فتح ملف المدرس» للاطلاع على تفاصيله الكاملة وتشخيص المشكلات والتحسين
                </p>
              </div>
              <TableExportActions
                filename={`center_teachers_kpi_${state.activeTerm}_${state.activeMonth}`}
                headers={[
                  'المدرس',
                  'المادة',
                  'عدد الطلاب',
                  'نمو الطلاب الشهري %',
                  'إيراد المادة (ج.م)',
                  'المتبقي غير المحصل (ج.م)',
                  'راتب ومستحقات المدرس (ج.م)',
                  'زيادة الراتب الشهرية %',
                  'نسبة الحضور %',
                  'متوسط الامتحانات %',
                ]}
                rows={state.teachers.map((teacher) => {
                  const a = analyticsByTeacherId.get(teacher.id);
                  return [
                    teacher.name,
                    teacher.subject,
                    a?.activeStudentCount ?? 0,
                    `${a?.studentGrowthPercent ?? 0}%`,
                    a?.activeMonthRevenue ?? 0,
                    a?.activeMonthRemaining ?? 0,
                    a?.activeTeacherPayout ?? 0,
                    `${a?.salaryGrowthPercent ?? 0}%`,
                    a?.attendancePercent !== null && a?.attendancePercent !== undefined
                      ? `${a.attendancePercent}%`
                      : '—',
                    a?.avgExamPercent !== null && a?.avgExamPercent !== undefined
                      ? `${a.avgExamPercent}%`
                      : '—',
                  ];
                })}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-[#FAF8F5] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                    <th className="py-3 px-4">المدرس والمادة</th>
                    <th className="py-3 px-4">عدد الطلاب</th>
                    <th className="py-3 px-4">نمو الطلاب الشهري</th>
                    <th className="py-3 px-4">إيراد المدرس</th>
                    <th className="py-3 px-4">الراتب والمستحقات</th>
                    <th className="py-3 px-4">الزيادة الشهرية في الراتب</th>
                    <th className="py-3 px-4">الحضور والامتحانات</th>
                    <th className="py-3 px-4">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E0D5] text-sm">
                  {state.teachers.map((teacher, idx) => {
                    const a = analyticsByTeacherId.get(teacher.id);
                    if (!a) return null;
                    return (
                      <tr key={teacher.id} className="hover:bg-[#FAF8F5]/80 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{
                                backgroundColor:
                                  TEACHER_LINE_COLORS[idx % TEACHER_LINE_COLORS.length],
                              }}
                            />
                            <div>
                              <p className="font-bold text-[#0F1E2E]">{teacher.name}</p>
                              <p className="text-xs text-[#64748B]">
                                {teacher.subject} · {teacher.grades.length} صفوف
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-bold text-[#0F1E2E] tabular-nums">
                          {a.activeStudentCount} طالب
                        </td>
                        <td className="py-3.5 px-4 tabular-nums">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-bold ${
                              a.studentGrowthPercent >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {a.studentGrowthPercent >= 0 ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            )}
                            {a.studentGrowthPercent >= 0 ? '+' : ''}
                            {a.studentGrowthPercent}%
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-bold text-[#0F1E2E] tabular-nums">
                          {a.activeMonthRevenue.toLocaleString('en-US')} ج.م
                          {a.activeMonthRemaining > 0 && (
                            <span className="block text-xs font-normal text-[#8A641E]">
                              متبقي {a.activeMonthRemaining.toLocaleString('en-US')} ج.م
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-[#0B3B32] tabular-nums">
                          {a.activeTeacherPayout.toLocaleString('en-US')} ج.م
                        </td>
                        <td className="py-3.5 px-4 tabular-nums">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-bold ${
                              a.salaryGrowthPercent >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {a.salaryGrowthPercent >= 0 ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            )}
                            {a.salaryGrowthPercent >= 0 ? '+' : ''}
                            {a.salaryGrowthPercent}%
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#4A5568] tabular-nums">
                          حضور {a.attendancePercent !== null ? `${a.attendancePercent}%` : '—'} ·
                          امتحانات {a.avgExamPercent !== null ? `${a.avgExamPercent}%` : '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => setActiveAdminTab(teacher.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            فتح ملف المدرس
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: DEDICATED TEACHER DOSSIER TAB INSIDE ADMIN */}
      {selectedTeacher && selectedTeacherAnalytics && (
        <div className="space-y-6">
          {/* Teacher File Header */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                <span>ملف متابعة المعلم</span>
                <span>·</span>
                <span className="font-semibold text-[#0B3B32]">{selectedTeacher.subject}</span>
                <span>·</span>
                <span className="tabular-nums">{selectedTeacher.phone}</span>
              </div>
              <h2 className="text-xl font-extrabold text-[#0F1E2E] mt-1">
                {selectedTeacher.name}
              </h2>
              <p className="text-xs text-[#4A5568] mt-1">{selectedTeacher.bio}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onOpenAddStudent(selectedTeacher.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                إضافة طالب للمعلم
              </button>
              <button
                type="button"
                onClick={() => onJumpToTeacherWorkspace(selectedTeacher.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E5E0D5] hover:bg-[#FAF8F5] text-[#0F1E2E] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#0B3B32]" />
                الانتقال لمساحة عمل المعلم
              </button>
            </div>
          </div>

          {/* Individual Teacher KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <p className="text-xs font-medium text-[#64748B]">إجمالي طلاب المعلم</p>
              <div className="flex items-baseline justify-between mt-2">
                <p className="text-2xl font-extrabold text-[#0F1E2E] tabular-nums">
                  {selectedTeacherAnalytics.activeStudentCount} طالب
                </p>
                <span
                  className={`text-xs font-bold tabular-nums ${
                    selectedTeacherAnalytics.studentGrowthPercent >= 0
                      ? 'text-emerald-700'
                      : 'text-red-700'
                  }`}
                >
                  {selectedTeacherAnalytics.studentGrowthPercent >= 0 ? '+' : ''}
                  {selectedTeacherAnalytics.studentGrowthPercent}% نمو شهري
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-1">
                {selectedTeacher.grades.join(' · ')}
              </p>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <p className="text-xs font-medium text-[#64748B]">
                إيراد الشهر ({state.activeMonth})
              </p>
              <p className="text-2xl font-extrabold text-[#0F1E2E] mt-2 tabular-nums">
                {selectedTeacherAnalytics.activeMonthRevenue.toLocaleString('en-US')} ج.م
              </p>
              <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                المتوقع: {selectedTeacherAnalytics.activeMonthExpectedRevenue.toLocaleString('en-US')} ج.م
                · المتبقي: {selectedTeacherAnalytics.activeMonthRemaining.toLocaleString('en-US')} ج.م
              </p>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <p className="text-xs font-medium text-[#64748B]">مستحقات وراتب المعلم</p>
              <div className="flex items-baseline justify-between mt-2">
                <p className="text-2xl font-extrabold text-[#0B3B32] tabular-nums">
                  {selectedTeacherAnalytics.activeTeacherPayout.toLocaleString('en-US')} ج.م
                </p>
                <span
                  className={`text-xs font-bold tabular-nums ${
                    selectedTeacherAnalytics.salaryGrowthPercent >= 0
                      ? 'text-emerald-700'
                      : 'text-red-700'
                  }`}
                >
                  {selectedTeacherAnalytics.salaryGrowthPercent >= 0 ? '+' : ''}
                  {selectedTeacherAnalytics.salaryGrowthPercent}% زيادة شهرية
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                أساسي {selectedTeacher.baseFixedSalary.toLocaleString('en-US')} ج.م +{' '}
                {100 - selectedTeacher.centerCommissionPercent}% من التحصيل
              </p>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <p className="text-xs font-medium text-[#64748B]">جودة المتابعة والحصص</p>
              <p className="text-2xl font-extrabold text-[#0F1E2E] mt-2 tabular-nums">
                {selectedTeacherAnalytics.avgExamPercent !== null
                  ? `${selectedTeacherAnalytics.avgExamPercent}%`
                  : '—'}
                <span className="text-xs font-medium text-[#64748B] mr-1.5">متوسط الامتحانات</span>
              </p>
              <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                الحضور:{' '}
                {selectedTeacherAnalytics.attendancePercent !== null
                  ? `${selectedTeacherAnalytics.attendancePercent}%`
                  : '—'}{' '}
                · {selectedTeacherAnalytics.activeSessionsCount} حصص هذا الشهر
              </p>
            </div>
          </div>

          {/* Teacher Individual Charts: Student Growth & Monthly Salary Progression */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <h3 className="text-base font-bold text-[#0F1E2E]">
                تطور عدد الطلاب ونسبة النمو الشهرية — {selectedTeacher.name}
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5 mb-4">
                أعمدة أعداد الطلاب مع خط نسبة النمو المئوية مقارنة بالشهر السابق
              </p>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={selectedTeacherTimelineWithRates}
                    margin={{ top: 8, right: 12, left: 0, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" />
                    <XAxis dataKey="monthLabel" tick={{ fontSize: 12, fill: '#334155' }} />
                    <YAxis yAxisId="left" allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12, fill: '#0B3B32' }} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #E5E0D5',
                        fontSize: '12px',
                        direction: 'rtl',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      yAxisId="left"
                      dataKey="studentCount"
                      name="عدد الطلاب"
                      fill="#0B3B32"
                      radius={[6, 6, 0, 0]}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="نمو_الطلاب_pct"
                      name="نسبة النمو %"
                      stroke="#B8860B"
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-xl p-5">
              <h3 className="text-base font-bold text-[#0F1E2E]">
                الإيراد الشهري ونسبة زيادة راتب المعلم — {selectedTeacher.name}
              </h3>
              <p className="text-xs text-[#64748B] mt-0.5 mb-4">
                تتبع مباشر لصافي الإيراد ومستحقات المعلم ونسبة الزيادة الشهرية
              </p>
              <div className="h-64 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={selectedTeacherTimelineWithRates}
                    margin={{ top: 8, right: 12, left: 8, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E0D5" />
                    <XAxis dataKey="monthLabel" tick={{ fontSize: 12, fill: '#334155' }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12, fill: '#B8860B' }} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #E5E0D5',
                        fontSize: '12px',
                        direction: 'rtl',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      yAxisId="left"
                      dataKey="revenue"
                      name="إيراد المادة (ج.م)"
                      fill="#94A3B8"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="teacherPayout"
                      name="راتب المعلم (ج.م)"
                      fill="#0B3B32"
                      radius={[6, 6, 0, 0]}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="زيادة_الراتب_pct"
                      name="زيادة الراتب %"
                      stroke="#16A34A"
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Diagnostics & Manager Improvement Plan */}
          <TeacherDiagnosticsPanel
            teacherId={selectedTeacher.id}
            analytics={selectedTeacherAnalytics}
            viewerRole="admin"
          />

          {/* Teacher's Students Snapshot */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0F1E2E]">
                  قائمة طلاب {selectedTeacher.name} ({selectedTeacherStudents.length})
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  متابعة حالة السداد والأكواد الخاصة بالمعلم لشهر {state.activeMonth}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-[#64748B] absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="بحث بالكود أو اسم الطالب..."
                    className="w-full pr-9 pl-3 py-2 text-xs bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                  />
                </div>
                <TableExportActions
                  filename={`teacher_students_${selectedTeacher.name}_${state.activeMonth}`}
                  headers={[
                    'الكود',
                    'اسم الطالب',
                    'السنة الدراسية',
                    'المجموعة',
                    'ولي الأمر',
                    'هاتف ولي الأمر',
                    'هاتف الطالب',
                    'المصروف الشهري (ج.م)',
                    `المدفوع (${state.activeMonth})`,
                    'المتبقي (ج.م)',
                  ]}
                  rows={selectedTeacherStudents.map((st) => {
                    const paid = Number(st.paidByMonth?.[activePeriodKey] ?? 0);
                    const due = st.monthlyFeeAmount || selectedTeacher.monthlyFeeDefault;
                    const remaining = Math.max(0, due - paid);
                    return [
                      `#${st.studentCode}`,
                      st.fullName,
                      st.gradeLevel,
                      st.groupName,
                      st.parentName,
                      st.parentPhone,
                      st.studentPhone,
                      due,
                      paid,
                      remaining,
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
                    <th className="py-3 px-4">اسم الطالب</th>
                    <th className="py-3 px-4">السنة والمجموعة</th>
                    <th className="py-3 px-4">ولي الأمر والهاتف</th>
                    <th className="py-3 px-4">مصاريف {state.activeMonth}</th>
                    <th className="py-3 px-4">بطاقة الأداء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E0D5] text-sm">
                  {selectedTeacherStudents.map((st) => {
                    const paid = Number(st.paidByMonth?.[activePeriodKey] ?? 0);
                    const due = st.monthlyFeeAmount || selectedTeacher.monthlyFeeDefault;
                    const remaining = Math.max(0, due - paid);
                    return (
                      <tr key={st.id} className="hover:bg-[#FAF8F5]/70">
                        <td className="py-3 px-4 font-mono font-bold text-[#0B3B32] tabular-nums">
                          #{st.studentCode}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#0F1E2E]">{st.fullName}</p>
                          <p className="text-xs text-[#64748B]">{st.fatherJob}</p>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#334155]">
                          <span className="font-semibold block">{st.gradeLevel}</span>
                          <span className="text-[#64748B]">{st.groupName}</span>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#334155] tabular-nums">
                          <span className="block font-medium">{st.parentName}</span>
                          <span className="text-[#64748B]">{st.parentPhone}</span>
                        </td>
                        <td className="py-3 px-4 text-xs tabular-nums">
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
                              ? `مدفوع (${paid} ج.م)`
                              : `مدفوع ${paid} / ${due} ج.م (متبقي ${remaining})`}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() =>
                              openScorecard(st.id, state.activeTerm, state.activeMonth)
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8F3F0] hover:bg-[#D5EBE4] text-[#0B3B32] text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            <BarChart3 className="w-3.5 h-3.5" />
                            عرض التقرير الرقمي الشهري
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {selectedTeacherStudents.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-[#64748B]">
                        لا توجد نتائج مطابقة للبحث.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add Teacher Modal */}
      {showAddTeacherModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0F1E2E]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowAddTeacherModal(false)}
        >
          <div
            className="bg-white border border-[#E5E0D5] rounded-2xl max-w-lg w-full shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#E5E0D5] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0F1E2E]">إضافة مدرس جديد للسنتر</h3>
              <button
                type="button"
                onClick={() => setShowAddTeacherModal(false)}
                className="p-1.5 rounded-lg text-[#64748B] hover:text-[#334155] hover:bg-[#F3EFE6] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateTeacher} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    اسم المعلم *
                  </label>
                  <input
                    required
                    type="text"
                    value={tName}
                    onChange={(e) => setTName(e.target.value)}
                    placeholder="مثال: مستر كريم حسن"
                    className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    المادة الدراسية *
                  </label>
                  <input
                    required
                    type="text"
                    value={tSubject}
                    onChange={(e) => setTSubject(e.target.value)}
                    placeholder="مثال: الفيزياء"
                    className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    رقم الهاتف
                  </label>
                  <input
                    type="text"
                    value={tPhone}
                    onChange={(e) => setTPhone(e.target.value)}
                    placeholder="01001234567"
                    className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    الراتب الأساسي (ج.م)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={tFixedSalary}
                    onChange={(e) => setTFixedSalary(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    نسبة السنتر %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={80}
                    value={tCommission}
                    onChange={(e) => setTCommission(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    المصروف الشهري الافتراضي للطالب (ج.م)
                  </label>
                  <input
                    type="number"
                    min={50}
                    value={tMonthlyFee}
                    onChange={(e) => setTMonthlyFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    نبذة مختصرة
                  </label>
                  <input
                    type="text"
                    value={tBio}
                    onChange={(e) => setTBio(e.target.value)}
                    placeholder="خبرة التدريس والمرحلة"
                    className="w-full px-3 py-2 text-sm border border-[#E5E0D5] rounded-lg focus:outline-none focus:border-[#0B3B32]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-2">
                  السنوات الدراسية التي يدرسها المعلم
                </label>
                <div className="flex flex-wrap gap-2">
                  {DEFAULT_GRADE_OPTIONS.map((grade) => {
                    const active = tGrades.includes(grade);
                    return (
                      <button
                        key={grade}
                        type="button"
                        onClick={() => toggleGradeSelection(grade)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          active
                            ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                            : 'bg-white text-[#334155] border-[#E5E0D5] hover:bg-[#FAF8F5]'
                        }`}
                      >
                        {grade}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddTeacherModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#E5E0D5] text-xs font-semibold text-[#334155] hover:bg-[#FAF8F5] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold cursor-pointer"
                >
                  حفظ وإضافة المدرس
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
