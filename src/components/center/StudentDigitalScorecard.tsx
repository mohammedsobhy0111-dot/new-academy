import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Award,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Link2,
  MessageCircle,
  Minus,
  Printer,
  TrendingUp,
  UserCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  buildCenterWhatsAppLink,
  buildDayOneWelcomeWhatsAppText,
  buildScorecardShareUrl,
  type CenterSession,
  type CenterStudent,
  type CenterTeacher,
  type TermName,
} from '../../types/center';
import { buildStudentDigitalScorecard } from '../../utils/centerAnalyticsEngine';

export interface ApprovedMonthlyNarrativeProp {
  approved: boolean;
  strengths: string[];
  weaknesses: string[];
  recommendation: string;
  isLocked?: boolean;
}

interface StudentDigitalScorecardProps {
  student: CenterStudent;
  teacher: CenterTeacher;
  sessions: CenterSession[];
  term: TermName;
  monthLabel: string;
  approvedNarrative?: ApprovedMonthlyNarrativeProp | null;
  onClose: () => void;
  closeLabel?: string;
}

export const StudentDigitalScorecard: React.FC<StudentDigitalScorecardProps> = ({
  student,
  teacher,
  sessions,
  term,
  monthLabel,
  approvedNarrative,
  onClose,
  closeLabel = 'إغلاق التقرير',
}) => {
  const scorecard = useMemo(
    () =>
      buildStudentDigitalScorecard({
        student,
        teacher,
        sessions,
        term,
        monthLabel,
      }),
    [student, teacher, sessions, term, monthLabel]
  );

  const { report } = scorecard;

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    scorecard.sessionTimeline[scorecard.sessionTimeline.length - 1]?.sessionId || null
  );
  const [linkCopied, setLinkCopied] = useState(false);

  useEffect(() => {
    const latest =
      scorecard.sessionTimeline[scorecard.sessionTimeline.length - 1]?.sessionId || null;
    setSelectedSessionId(latest);
  }, [student.id, term, monthLabel, scorecard.sessionTimeline.length]);

  const activeSessionDetail = useMemo(
    () =>
      scorecard.sessionTimeline.find((s) => s.sessionId === selectedSessionId) ||
      scorecard.sessionTimeline[scorecard.sessionTimeline.length - 1] ||
      null,
    [scorecard.sessionTimeline, selectedSessionId]
  );

  const shareUrl = useMemo(
    () => buildScorecardShareUrl(student.id, term, monthLabel),
    [student.id, term, monthLabel]
  );

  const whatsappSummaryMessage = useMemo(() => {
    const examText =
      report.avgExamPercent !== null ? `${report.avgExamPercent}%` : 'بدون اختبارات';
    return [
      `تحية طيبة لولي أمر الطالب ${student.fullName} (كود #${student.studentCode})`,
      `مرفق لسيادتكم بطاقة الأداء الرقمية لشهر ${monthLabel} (${term}) في مادة ${teacher.subject} مع ${teacher.name}:`,
      `• المؤشر العام للأداء: ${scorecard.overallScore}% (${scorecard.ratingLabel})`,
      `• الحضور: ${report.attendancePercent}% (${report.presentCount}/${report.sessionsCount} حصص)`,
      `• متوسط الامتحانات: ${examText} · الواجب والتسميع: ${scorecard.homeworkRecitationPercent}%`,
      `• حالة المصاريف: ${report.feeStatusLabel}`,
      `لمعاينة بطاقة الأداء التفاعلية بالكامل:`,
      shareUrl,
    ].join('\n');
  }, [student, teacher, monthLabel, term, report, scorecard, shareUrl]);

  const whatsappUrl = useMemo(
    () => buildCenterWhatsAppLink(student.parentPhone, whatsappSummaryMessage),
    [student.parentPhone, whatsappSummaryMessage]
  );

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2200);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const gaugeColor =
    scorecard.ratingTone === 'emerald'
      ? '#059669'
      : scorecard.ratingTone === 'teal'
      ? '#0F766E'
      : scorecard.ratingTone === 'amber'
      ? '#D97706'
      : '#DC2626';

  const gaugeData = [
    { name: 'الأداء', value: scorecard.overallScore },
    { name: 'المتبقي', value: Math.max(0, 100 - scorecard.overallScore) },
  ];

  const renderDeltaBadge = (delta: number | null, prevMonth: string | null) => {
    if (delta === null || !prevMonth) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B]">
          <Minus className="w-3 h-3" />
          لا تتوفر بيانات مقارنة لشهر سابق
        </span>
      );
    }
    if (delta > 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 tabular-nums">
          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          +{delta}% تحسن عن شهر {prevMonth}
        </span>
      );
    }
    if (delta < 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 tabular-nums">
          <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
          {delta}% مقارنة بشهر {prevMonth}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4A5568] tabular-nums">
        <Minus className="w-3 h-3 shrink-0" />
        ثابت مقارنة بشهر {prevMonth}
      </span>
    );
  };

  const feeToneClass =
    report.monthlyRemaining === 0
      ? 'text-emerald-300'
      : report.monthlyPaid > 0
      ? 'text-amber-300'
      : 'text-red-300';

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-[#F6FAF8] overflow-y-auto print:static print:bg-white print:overflow-visible"
    >
      {/* Top Action Toolbar (Share / Copy Link / Print / Close) */}
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-[#E5E0D5] print:hidden">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E5E0D5] hover:bg-[#FAF8F5] text-xs font-bold text-[#0F1E2E] cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowRight className="w-4 h-4" />
            {closeLabel}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-4 h-4" />
              مشاركة عبر واتساب
            </a>

            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E5E0D5] bg-white hover:bg-[#FAF8F5] text-[#0F1E2E] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {linkCopied ? (
                <Check className="w-4 h-4 text-emerald-700" />
              ) : (
                <Link2 className="w-4 h-4 text-[#0B3B32]" />
              )}
              {linkCopied ? 'تم نسخ رابط التقرير' : 'نسخ رابط التقرير'}
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              طباعة / حفظ PDF
            </button>
          </div>
        </div>
      </div>

      {/* Main Executive Scorecard Container */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6 print:py-2 print:px-2">
        {/* 1. Executive Header Masthead */}
        <section
          className="text-white rounded-2xl p-5 sm:p-7"
          style={{ background: 'linear-gradient(135deg, #0B3B32 0%, #093029 58%, #8A641E 100%)' }}
        >
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span className="font-semibold text-[#F5D08A]">
                  بطاقة الأداء الرقمية التفاعلية للطالب
                </span>
                <span>·</span>
                <span>سنتر نيو أكاديمي</span>
              </div>

              <div className="flex flex-wrap items-baseline gap-3">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                  {student.fullName}
                </h1>
                <span className="font-mono text-base sm:text-lg font-bold text-[#F5D08A] tabular-nums">
                  #{student.studentCode}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm text-slate-300 pt-1">
                <span>
                  السنة الدراسية: <strong className="text-white">{student.gradeLevel}</strong>
                </span>
                <span className="text-[#4A5568]">·</span>
                <span>
                  المجموعة: <strong className="text-white">{student.groupName}</strong>
                </span>
                <span className="text-[#4A5568]">·</span>
                <span>
                  المعلم: <strong className="text-white">{teacher.name}</strong> ({teacher.subject})
                </span>
              </div>
            </div>

            <div className="flex flex-row md:flex-col justify-between md:items-end gap-3 border-t md:border-t-0 border-white/15 pt-4 md:pt-0 shrink-0">
              <div className="md:text-left">
                <span className="text-[11px] text-[#64748B] block">الفترة الدراسية</span>
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white mt-0.5">
                  <Calendar className="w-4 h-4 text-[#F5D08A]" />
                  شهر {monthLabel} · {term}
                </span>
              </div>

              <div className="md:text-left">
                <span className="text-[11px] text-[#64748B] block">
                  مصاريف شهر {monthLabel}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-sm font-bold mt-0.5 tabular-nums ${feeToneClass}`}
                >
                  <Wallet className="w-4 h-4" />
                  {report.feeStatusLabel === 'مدفوع بالكامل' ? 'مدفوع' : report.feeStatusLabel}
                  <span className="text-xs font-normal text-slate-300">
                    ({report.monthlyPaid}/{report.monthlyDue} ج.م)
                  </span>
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Day-1 Competitive Edge: First Session Fingerprint Card */}
        {student.firstSessionDiagnostic?.enabled && (
          <section className="bg-white border border-[#E8D5AC] rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D5] pb-3">
              <div>
                <span className="text-[11px] font-bold text-[#8A641E] tabular-nums">
                  بصمة الحصة الأولى والتشخيص الأولي · {student.firstSessionDiagnostic.recordedDate}
                </span>
                <h2 className="text-base font-bold text-[#0F1E2E] mt-0.5">
                  بطاقة الانطباع الأول والتركيز الأساسي للطالب (#{student.studentCode})
                </h2>
              </div>

              <a
                href={buildCenterWhatsAppLink(
                  student.parentPhone,
                  buildDayOneWelcomeWhatsAppText(student, teacher, shareUrl)
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B3B32] hover:bg-[#093029] text-white text-xs font-semibold print:hidden"
              >
                <MessageCircle className="w-3.5 h-3.5 text-[#F5D08A]" />
                إرسال بطاقة اليوم الأول لولي الأمر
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
              <div className="bg-[#FAF5EB] rounded-xl p-3.5">
                <span className="text-[#8A641E] block">أول نقطة تركيز وتحسين</span>
                <strong className="text-[#0B3B32] block mt-0.5 leading-relaxed">
                  {student.firstSessionDiagnostic.focusTopic}
                </strong>
              </div>
            </div>

            {student.firstSessionDiagnostic.welcomeNote && (
              <p className="text-xs text-[#334155] bg-[#FAF8F5] rounded-xl px-4 py-2.5">
                <strong className="text-[#0F1E2E]">رسالة المعلم الترحيبية: </strong>
                {student.firstSessionDiagnostic.welcomeNote}
              </p>
            )}
          </section>
        )}

        {/* 2. Overall KPI Gauge + 4 Executive KPI Cards */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Overall KPI Score Donut Card (4 cols on desktop) */}
          <div className="lg:col-span-4 bg-white border border-[#E5E0D5] rounded-2xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#0F1E2E]">المؤشر العام للأداء</h2>
                <Award
                  className="w-5 h-5 shrink-0"
                  style={{ color: gaugeColor }}
                />
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                التقييم المركب للحضور والامتحانات والواجب والتسميع والنشاط
              </p>
            </div>

            <div className="relative h-48 w-full flex items-center justify-center my-2">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={gaugeData}
                    dataKey="value"
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={80}
                    startAngle={90}
                    endAngle={-270}
                    stroke="none"
                    isAnimationActive={false}
                  >
                    <Cell fill={gaugeColor} />
                    <Cell fill="#E2E8F0" />
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-3xl font-extrabold text-[#0F1E2E] tabular-nums">
                  {scorecard.overallScore}%
                </span>
                <span
                  className="text-xs font-bold mt-0.5"
                  style={{ color: gaugeColor }}
                >
                  {scorecard.ratingLabel}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E5E0D5] flex items-center justify-between text-xs text-[#4A5568] tabular-nums">
              <span>إجمالي الحصص المرصودة</span>
              <span className="font-bold text-[#0F1E2E]">{report.sessionsCount} حصص</span>
            </div>
          </div>

          {/* 4 KPI Cards Grid (8 cols on desktop) */}
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* KPI 1: Attendance & Discipline */}
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 flex flex-col justify-between space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-[#64748B] block">
                    نسبة الحضور والانضباط
                  </span>
                  <p className="text-2xl font-extrabold text-[#0F1E2E] mt-1 tabular-nums">
                    {report.attendancePercent}%
                  </p>
                </div>
                <UserCheck className="w-5 h-5 text-[#0B3B32] shrink-0" />
              </div>

              <div className="grid grid-cols-3 gap-2 text-center bg-[#FAF8F5] rounded-xl p-2.5 text-xs tabular-nums">
                <div>
                  <span className="text-[11px] text-[#64748B] block">حضر</span>
                  <strong className="text-emerald-700 font-bold">{report.presentCount}</strong>
                </div>
                <div>
                  <span className="text-[11px] text-[#64748B] block">غاب بعذر</span>
                  <strong className="text-[#8A641E] font-bold">
                    {report.excusedAbsenceCount}
                  </strong>
                </div>
                <div>
                  <span className="text-[11px] text-[#64748B] block">بدون عذر</span>
                  <strong className="text-red-700 font-bold">
                    {report.unexcusedAbsenceCount}
                  </strong>
                </div>
              </div>

              <div className="pt-1">
                {renderDeltaBadge(scorecard.attendanceDelta, scorecard.previousMonthLabel)}
              </div>
            </div>

            {/* KPI 2: Exam Average + Mini Sparkline */}
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 flex flex-col justify-between space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-[#64748B] block">
                    متوسط درجات الامتحانات
                  </span>
                  <p className="text-2xl font-extrabold text-[#0B3B32] mt-1 tabular-nums">
                    {report.avgExamPercent !== null ? `${report.avgExamPercent}%` : '—'}
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                  {report.examCount} اختبارات
                </span>
              </div>

              {scorecard.examSparkline.length > 0 ? (
                <div className="h-14 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={scorecard.examSparkline}
                      margin={{ top: 4, right: 4, left: 4, bottom: 2 }}
                    >
                      <Tooltip
                        formatter={(val) => [`${val}%`, 'الدرجة']}
                        labelFormatter={(_, payload) =>
                          payload?.[0]?.payload?.sessionTitle || ''
                        }
                        contentStyle={{
                          borderRadius: '8px',
                          border: '1px solid #E2E8F0',
                          fontSize: '11px',
                          direction: 'rtl',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="scorePct"
                        stroke="#0F766E"
                        fill="#CCFBF1"
                        strokeWidth={2}
                        dot={{ r: 3, fill: '#0F766E' }}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-14 flex items-center justify-center bg-[#FAF8F5] rounded-xl text-[11px] text-[#64748B]">
                  لم تُعقد امتحانات مرصودة هذا الشهر
                </div>
              )}

              <div className="pt-1">
                {renderDeltaBadge(scorecard.examDelta, scorecard.previousMonthLabel)}
              </div>
            </div>

            {/* KPI 3: Homework & Recitation */}
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 flex flex-col justify-between space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-[#64748B] block">
                    الالتزام بالواجب والتسميع
                  </span>
                  <p className="text-2xl font-extrabold text-[#0F1E2E] mt-1 tabular-nums">
                    {scorecard.homeworkRecitationPercent}%
                  </p>
                </div>
                <ClipboardCheck className="w-5 h-5 text-blue-700 shrink-0" />
              </div>

              <div className="space-y-1.5 text-xs tabular-nums">
                <div className="flex items-center justify-between text-[#4A5568]">
                  <span>الواجب المنزلي ({report.homeworkPercent}%)</span>
                  <span>التسميع ({report.recitationPercent}%)</span>
                </div>
                <div className="h-2 w-full bg-[#F3EFE6] rounded-full overflow-hidden flex">
                  <div
                    className="bg-[#0B3B32] h-full"
                    style={{ width: `${scorecard.homeworkRecitationPercent}%` }}
                  />
                </div>
              </div>

              <div className="pt-1">
                {renderDeltaBadge(
                  scorecard.homeworkRecitationDelta,
                  scorecard.previousMonthLabel
                )}
              </div>
            </div>

            {/* KPI 4: Activity & Participation */}
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 flex flex-col justify-between space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-[#64748B] block">
                    مؤشر النشاط والمشاركة
                  </span>
                  <p className="text-2xl font-extrabold text-[#0F1E2E] mt-1 tabular-nums">
                    {report.activityPercent}%
                  </p>
                </div>
                <TrendingUp className="w-5 h-5 text-emerald-700 shrink-0" />
              </div>

              <div className="bg-[#FAF8F5] rounded-xl p-2.5 text-xs text-[#334155] tabular-nums flex items-center justify-between">
                <span>حصص بتفاعل إيجابي</span>
                <strong className="text-[#0F1E2E]">
                  {scorecard.activeParticipationCount} من {report.presentCount} حضور
                </strong>
              </div>

              <div className="pt-1">
                {renderDeltaBadge(scorecard.activityDelta, scorecard.previousMonthLabel)}
              </div>
            </div>
          </div>
        </section>

        {/* 3. Session Timeline / Heatmap */}
        <section className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0F1E2E]">
                الخريطة الزمنية لحصص شهر {monthLabel}
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                اضغط على أي حصة لاستعراض تفاصيل الدرجة والواجب وملاحظة المعلم
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[#4A5568]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                حصة ممتازة
              </span>
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-[#B8860B]" />
                تقصير / بعذر
              </span>
              <span className="inline-flex items-center gap-1.5">
                <XCircle className="w-3.5 h-3.5 text-red-600" />
                غياب بدون عذر / تعثر
              </span>
            </div>
          </div>

          {scorecard.sessionTimeline.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">
              لم يتم رصد حصص لهذا الطالب في شهر {monthLabel} حتى الآن.
            </div>
          ) : (
            <div className="p-5 space-y-5">
              {/* Clickable Heatmap Tiles */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {scorecard.sessionTimeline.map((item, idx) => {
                  const isSelected = activeSessionDetail?.sessionId === item.sessionId;
                  const toneClasses =
                    item.heatmapTone === 'excellent'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : item.heatmapTone === 'warning'
                      ? 'bg-[#FAF5EB] border-[#E8D5AC] text-amber-900'
                      : 'bg-red-50 border-red-200 text-red-900';

                  const ToneIcon =
                    item.heatmapTone === 'excellent'
                      ? CheckCircle2
                      : item.heatmapTone === 'warning'
                      ? AlertTriangle
                      : XCircle;

                  return (
                    <button
                      key={item.sessionId}
                      type="button"
                      onClick={() => setSelectedSessionId(item.sessionId)}
                      className={`text-right rounded-xl p-3.5 border transition-all cursor-pointer ${toneClasses} ${
                        isSelected
                          ? 'ring-2 ring-[#0B3B32] ring-offset-1'
                          : 'hover:opacity-90'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                        <span className="font-bold">حصة {idx + 1}</span>
                        <span>{item.sessionDate}</span>
                      </div>
                      <p className="text-xs font-bold mt-1.5 line-clamp-1">{item.title}</p>
                      <div className="mt-2 flex items-center justify-between gap-1 text-[11px] font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <ToneIcon className="w-3.5 h-3.5 shrink-0" />
                          {item.heatmapLabel}
                        </span>
                        {item.examPercent !== null && (
                          <span className="font-mono font-bold tabular-nums">
                            {item.examPercent}%
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Session Full Details Bar */}
              {activeSessionDetail && (
                <div className="bg-[#FAF8F5] rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D5] pb-3">
                    <div>
                      <span className="text-[11px] font-semibold text-[#0B3B32] tabular-nums">
                        تفاصيل الحصة المختارة · {activeSessionDetail.sessionDate}
                      </span>
                      <h3 className="text-sm sm:text-base font-bold text-[#0F1E2E] mt-0.5">
                        {activeSessionDetail.title}
                      </h3>
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        activeSessionDetail.heatmapTone === 'excellent'
                          ? 'text-emerald-700'
                          : activeSessionDetail.heatmapTone === 'warning'
                          ? 'text-[#8A641E]'
                          : 'text-red-700'
                      }`}
                    >
                      {activeSessionDetail.heatmapLabel}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div>
                      <span className="text-[#64748B] block">الحضور</span>
                      <strong className="text-[#0F1E2E] mt-0.5 block">
                        {activeSessionDetail.attendance}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#64748B] block">درجة الامتحان</span>
                      <strong className="text-[#0F1E2E] mt-0.5 block tabular-nums">
                        {activeSessionDetail.examPercent !== null
                          ? `${activeSessionDetail.examScore}/${activeSessionDetail.examMaxScore} (${activeSessionDetail.examPercent}%)`
                          : 'لا يوجد امتحان'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#64748B] block">حالة الواجب</span>
                      <strong className="text-[#0F1E2E] mt-0.5 block">
                        {activeSessionDetail.homework}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#64748B] block">التسميع</span>
                      <strong className="text-[#0F1E2E] mt-0.5 block">
                        {activeSessionDetail.recitation}
                      </strong>
                    </div>
                    <div>
                      <span className="text-[#64748B] block">المشاركة والنشاط</span>
                      <strong className="text-[#0F1E2E] mt-0.5 block">
                        {activeSessionDetail.activity}
                      </strong>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#E5E0D5] text-xs text-[#334155]">
                    <span className="font-bold text-[#0F1E2E]">ملاحظة المعلم: </span>
                    <span>{activeSessionDetail.teacherNote}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* 3.5 Exact Attendance & Absence Dates Breakdown */}
        {scorecard.sessionTimeline.length > 0 && (
          <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-[#0F1E2E]">
              تفصيل أيام الحضور والغياب والاعتذار — شهر {monthLabel}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-1">
                <p className="font-bold text-emerald-900">أيام الحضور</p>
                {scorecard.sessionTimeline
                  .filter((s) => s.attendance === 'حاضر')
                  .map((s) => (
                    <p key={s.sessionId} className="text-[#0F1E2E]">
                      حضر يوم <strong className="font-mono">{s.sessionDate}</strong> ({s.title})
                    </p>
                  ))}
              </div>
              <div className="bg-red-50/70 border border-red-200 rounded-xl p-3 space-y-1">
                <p className="font-bold text-red-900">غياب بدون عذر</p>
                {scorecard.sessionTimeline.filter((s) => s.attendance === 'غائب بدون عذر').length ===
                0 ? (
                  <p className="text-emerald-700">لا يوجد غياب بدون عذر</p>
                ) : (
                  scorecard.sessionTimeline
                    .filter((s) => s.attendance === 'غائب بدون عذر')
                    .map((s) => (
                      <p key={s.sessionId} className="text-red-900">
                        غاب يوم <strong className="font-mono">{s.sessionDate}</strong> ({s.title})
                      </p>
                    ))
                )}
              </div>
              <div className="bg-[#FAF5EB] border border-[#E8D5AC] rounded-xl p-3 space-y-1">
                <p className="font-bold text-[#8A641E]">اعتذار بعذر</p>
                {scorecard.sessionTimeline.filter((s) => s.attendance === 'غائب بعذر مسبق').length ===
                0 ? (
                  <p className="text-[#64748B]">لا توجد حصص بعذر</p>
                ) : (
                  scorecard.sessionTimeline
                    .filter((s) => s.attendance === 'غائب بعذر مسبق')
                    .map((s) => (
                      <p key={s.sessionId} className="text-[#78350F]">
                        اعتذر عن حصة <strong className="font-mono">{s.sessionDate}</strong> ({s.title})
                      </p>
                    ))
                )}
              </div>
            </div>
          </section>
        )}

        {/* 4. Executive Analysis & Next Month Plan — strictly gated by teacher "تم" approval */}
        {approvedNarrative?.approved && (
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Strengths */}
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-bold">نقاط القوة</h3>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm leading-relaxed text-[#334155]">
                {(approvedNarrative.strengths.length > 0
                  ? approvedNarrative.strengths
                  : scorecard.strengths
                ).map((item, i) => (
                  <li key={i} className="bg-emerald-50/70 rounded-xl px-3.5 py-2.5">
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            {/* Areas to Improve */}
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#8A641E]">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-bold">نقاط تحتاج إلى تحسين</h3>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm leading-relaxed text-[#334155]">
                {(approvedNarrative.weaknesses.length > 0
                  ? approvedNarrative.weaknesses
                  : scorecard.improvements
                ).map((item, i) => (
                  <li key={i} className="bg-[#FAF5EB]/70 rounded-xl px-3.5 py-2.5">
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            {/* Teacher Recommendation for Next Month */}
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-[#0B3B32]">
                <Compass className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-bold">توصية المعلم للشهر القادم</h3>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm leading-relaxed text-[#334155]">
                {(approvedNarrative.recommendation.trim()
                  ? [approvedNarrative.recommendation.trim()]
                  : scorecard.nextMonthRecommendations
                ).map((item, i) => (
                  <li key={i} className="bg-[#FAF8F5] rounded-xl px-3.5 py-2.5 flex items-start gap-2">
                    <span className="w-5 h-5 rounded-md bg-[#0B3B32] text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      {i + 1}
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
