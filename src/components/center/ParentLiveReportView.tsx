import React, { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  Award,
  BookOpenCheck,
  CalendarCheck2,
  CheckCircle2,
  FileText,
  GraduationCap,
  Layers,
  Lock,
  Printer,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { db } from '../../firebase';
import type { EnrollmentCard } from '../../types';
import {
  parseFeeItemsSummary,
  parseRecentExamsSummary,
} from '../../utils/parentPortalToken';
import { parseCardMonthlyReportPayload } from '../../utils/monthlyParentReport';
import { getDailyQuote } from '../../utils/dailyQuote';
import { ParentVoiceNotePlayer } from './ParentVoiceNotePlayer';
import { ParentReportCharts } from './ParentReportCharts';
import { ParentReportTiles } from './ParentReportTiles';

interface ParentLiveReportViewProps {
  token: string;
  brandName?: string;
}

export const ParentLiveReportView: React.FC<ParentLiveReportViewProps> = ({
  token,
  brandName = 'نيو أكاديمي',
}) => {
  const [card, setCard] = useState<EnrollmentCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    const cleanToken = (token || '').trim();
    if (!cleanToken || cleanToken.length < 16) {
      setLoading(false);
      setNotFound(true);
      setCard(null);
      return;
    }

    setLoading(true);
    setNotFound(false);

    const unsub = onSnapshot(
      doc(db, 'enrollment_cards', cleanToken),
      (snap) => {
        if (!snap.exists()) {
          setCard(null);
          setNotFound(true);
        } else {
          setCard({
            id: snap.id,
            ...(snap.data() as Omit<EnrollmentCard, 'id'>),
          });
          setNotFound(false);
        }
        setLoading(false);
      },
      () => {
        setCard(null);
        setNotFound(true);
        setLoading(false);
      }
    );

    return () => unsub();
  }, [token]);

  const dailyQuote = useMemo(() => getDailyQuote(), []);

  const recentExams = useMemo(
    () => parseRecentExamsSummary(card?.recentExamsSummary),
    [card?.recentExamsSummary]
  );
  const feeItems = useMemo(
    () => parseFeeItemsSummary(card?.feeItemsSummary),
    [card?.feeItemsSummary]
  );
  const monthly = useMemo(
    () => parseCardMonthlyReportPayload(card?.monthlyReportJson),
    [card?.monthlyReportJson]
  );

  const attendanceDays = useMemo(() => {
    if (!monthly) return [];
    const items: { date: string; status: 'present' | 'excused' | 'absent' }[] = [];
    (monthly.attendedDates || []).forEach((d) => items.push({ date: d.date, status: 'present' }));
    (monthly.excusedDates || []).forEach((d) => items.push({ date: d.date, status: 'excused' }));
    (monthly.unexcusedAbsentDates || []).forEach((d) => items.push({ date: d.date, status: 'absent' }));
    return items.sort((a, b) => a.date.localeCompare(b.date));
  }, [monthly]);

  const examPoints = useMemo(() => {
    if (monthly && monthly.exams && monthly.exams.length > 0) {
      return monthly.exams.map((e) => ({ label: e.title, percent: e.percent }));
    }
    return recentExams.map((e) => ({ label: e.title, percent: e.percent }));
  }, [monthly, recentExams]);

  if (loading) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#FAF8F5] flex flex-col items-center justify-center p-6 text-center"
      >
        <div className="w-12 h-12 rounded-2xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center mb-4">
          <GraduationCap className="w-6 h-6" />
        </div>
        <p className="font-display text-lg font-bold text-[#0F1E2E]">
          جاري تحميل التقرير المباشر للطالب...
        </p>
        <p className="text-xs text-[#64748B] mt-1">بوابة ولي الأمر الآمنة · {brandName}</p>
      </div>
    );
  }

  if (notFound || !card) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#FAF8F5] flex items-center justify-center p-4"
      >
        <div className="bg-white border border-[#E5E0D5] rounded-2xl max-w-md w-full p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-[#0F1E2E]">
            الرابط غير متاح أو تم إيقافه
          </h1>
          <p className="text-sm text-[#4A5568] leading-relaxed">
            قد يكون المعلم قد قام بإعادة توليد رابط جديد لهذا الطالب، مما يوقف الرابط القديم حفاظاً على خصوصية بيانات الطالب. يرجى طلب الرابط المحدّث من معلم المادة.
          </p>
        </div>
      </div>
    );
  }

  const totalDue = Math.max(0, Number(card.monthlyDue) || 0);
  const totalPaid = Math.max(0, Number(card.monthlyPaid) || 0);
  const remainingDue = Math.max(0, totalDue - totalPaid);
  const absentCount =
    typeof card.absentCount === 'number'
      ? card.absentCount
      : Math.max(0, (card.totalSessions || 0) - (card.attendedCount || 0));

  const tuitionColor =
    card.tuitionStatus === 'مدفوع'
      ? 'text-[#0D6E52] bg-[#ECFDF5] border-[#A7F3D0]'
      : card.tuitionStatus === 'جزئي'
      ? 'text-[#B45309] bg-[#FAF5EB] border-[#FDE68A]'
      : 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]';

  const lastUpdatedText = card.reportUpdatedAt?.toDate
    ? card.reportUpdatedAt.toDate().toLocaleDateString('ar-EG', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null;

  return (
    <div dir="rtl" className="min-h-screen bg-[#FAF8F5] text-[#0F1E2E] pb-12">
      {/* Compact Brand Header */}
      <header className="bg-[#0B3B32] text-white print:bg-white print:text-[#0F1E2E] border-b border-[#0B3B32]">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 text-[#F5D08A] flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] text-[#F5D08A] font-semibold">
                {brandName} · تقرير ولي الأمر المباشر
              </p>
              <h1 className="font-display text-lg sm:text-xl font-bold leading-snug">
                {card.displayLabel}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer print:hidden"
          >
            <Printer className="w-4 h-4 text-[#F5D08A]" />
            <span>طباعة</span>
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-5 space-y-5">
        {/* Wide identity header: who this report is for, which month, and the fee state of that month */}
        <section className="relative overflow-hidden rounded-2xl border border-[#9E7221]/40 bg-gradient-to-l from-[#0B3B32] via-[#0B3B32] to-[#14503F] text-white p-5">
          <div className="absolute -top-16 -left-10 w-44 h-44 rounded-full bg-[#F5D08A]/10" />
          <div className="relative flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <p className="text-[11px] font-bold text-[#F5D08A] tracking-wide">
                تقرير الطالب الشهري · {brandName}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold leading-tight">
                {card.displayLabel || card.teacherName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/85 font-semibold">
                {card.studentCode && (
                  <span className="font-mono bg-white/10 border border-white/20 rounded px-2 py-0.5 tabular-nums">
                    كود #{card.studentCode}
                  </span>
                )}
                {card.gradeLevel && <span>{card.gradeLevel}</span>}
                {card.groupName && (
                  <>
                    <span className="text-[#F5D08A]">·</span>
                    <span>{card.groupName}</span>
                  </>
                )}
                {card.teacherName && (
                  <>
                    <span className="text-[#F5D08A]">·</span>
                    <span>{card.teacherName}</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 border border-white/20 text-[11px] font-bold">
                <CalendarCheck2 className="w-3.5 h-3.5 text-[#F5D08A]" />
                <span>{monthly?.monthLabel || card.reportMonthLabel || 'الشهر الحالي'}</span>
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[11px] font-extrabold border ${
                  card.tuitionStatus === 'مدفوع'
                    ? 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
                    : card.tuitionStatus === 'جزئي'
                    ? 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]'
                    : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>
                  المصروفات: {card.tuitionStatus || 'غير مسجّلة'}
                  {typeof card.monthlyPaid === 'number' && card.monthlyPaid > 0
                    ? ` · المدفوع ${card.monthlyPaid} ج.م`
                    : ''}
                </span>
              </span>
            </div>
          </div>
        </section>

        {/* Daily encouragement for the parent - changes every day on its own */}
        <section className="bg-[#FAF5EB] border border-[#9E7221]/30 rounded-2xl p-4 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-white border border-[#9E7221]/25 text-[#8A641E] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-[#8A641E]">اقتباس اليوم</p>
            <p className="text-sm font-semibold text-[#0F1E2E] leading-relaxed mt-1">
              {dailyQuote.text}
            </p>
          </div>
        </section>

        {/* Teacher voice note for the guardian - plays straight from the card, no sign-in */}
        <ParentVoiceNotePlayer
          base64={card.voiceNoteBase64}
          mime={card.voiceNoteMime}
          seconds={card.voiceNoteSeconds}
          teacherName={card.voiceNoteTeacherName || card.teacherName}
        />

        {/* Student Identity Strip */}
        <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                {card.studentCode && (
                  <span className="font-mono font-bold text-[#8A641E] bg-[#FAF5EB] border border-[#9E7221]/30 px-2 py-0.5 rounded tabular-nums">
                    كود #{card.studentCode}
                  </span>
                )}
                <span>{card.gradeLevel}</span>
                {card.groupName && (
                  <>
                    <span>·</span>
                    <span className="font-semibold text-[#0F1E2E]">{card.groupName}</span>
                  </>
                )}
              </div>
              <p className="text-sm font-bold text-[#0B3B32]">
                {card.teacherName} — {card.subjectName}
              </p>
            </div>

            {card.academicStatus && (
              <div className="text-left">
                <span className="text-[11px] text-[#64748B] block">التقييم العام</span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-bold text-[#0D6E52] mt-0.5">
                  <Award className="w-3.5 h-3.5" />
                  <span>
                    {card.academicStatus}
                    {typeof card.overallLevelPercent === 'number'
                      ? ` (${card.overallLevelPercent}%)`
                      : ''}
                  </span>
                </span>
              </div>
            )}
          </div>

          {lastUpdatedText && (
            <p className="text-[11px] text-[#64748B] pt-2 border-t border-[#E5E0D5]">
              محدّث تلقائياً بتاريخ: <strong className="text-[#0F1E2E]">{lastUpdatedText}</strong>
            </p>
          )}
        </section>

        {/* Visual performance dashboard for the guardian */}
        <ParentReportCharts
          overallPercent={card.overallLevelPercent ?? null}
          attendancePercent={card.attendancePercent ?? null}
          homeworkPercent={card.homeworkPercent ?? null}
          examAvgPercent={card.examAvgPercent ?? null}
          activityPercent={card.activityPercent ?? null}
          recitationPercent={card.recitationPercent ?? null}
          exams={examPoints}
          attendanceDays={attendanceDays}
          monthLabel={monthly?.monthLabel}
        />

        {/* Each area is a tappable tile that opens its full evidence */}
        <ParentReportTiles
          data={{
            present: monthly?.attendedDates || [],
            excused: monthly?.excusedDates || [],
            absent: monthly?.unexcusedAbsentDates || [],
            attendedCount: monthly?.attendedCount ?? card.attendedCount ?? 0,
            totalSessions: monthly?.totalSessions ?? card.totalSessions ?? 0,
            exams: monthly?.exams || [],
            examAvgPercent: monthly?.examAvgPercent ?? card.examAvgPercent ?? null,
            homeworkPercent: monthly?.homeworkPercent ?? card.homeworkPercent ?? null,
            homeworkDone: monthly?.homeworkDoneCount ?? 0,
            homeworkIncomplete: monthly?.homeworkIncompleteCount ?? 0,
            homeworkMissed: monthly?.homeworkMissedCount ?? 0,
            homeworkEvaluation: monthly?.homeworkEvaluation,
            activityPercent: monthly?.activityPercent ?? card.activityPercent ?? null,
            activityEvaluation: monthly?.activityEvaluation,
            recitationPercent: monthly?.recitationPercent ?? card.recitationPercent ?? null,
            recitationMastered: monthly?.recitationMasteredCount ?? 0,
            recitationMedium: monthly?.recitationMediumCount ?? 0,
            recitationFailed: monthly?.recitationFailedCount ?? 0,
            recitationEvaluation: monthly?.recitationEvaluation,
            fees: {
              status: card.tuitionStatus,
              paid: card.monthlyPaid,
              due: card.monthlyDue,
            },
          }}
        />

        {/* Live vs Final Locked Monthly Report Banner */}
        {monthly && (
          <section
            className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-2 text-xs ${
              monthly.isLocked
                ? 'bg-[#FEF3C7] border-[#F59E0B]/50 text-[#92400E]'
                : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
            }`}
          >
            <div className="flex items-center gap-2">
              {monthly.isLocked ? (
                <Lock className="w-4 h-4 shrink-0" />
              ) : (
                <CalendarCheck2 className="w-4 h-4 shrink-0" />
              )}
              <span>
                {monthly.isLocked ? (
                  <>
                    <strong>تقييم شهري معتمد ومقفل — شهر {monthly.monthLabel}:</strong> تم إرسال التقييم النهائي من المعلم وإقفال بيانات هذا الشهر.
                  </>
                ) : (
                  <>
                    <strong>متابعة حية لشهر {monthly.monthLabel}:</strong> يتحدث هذا التقرير تلقائياً أولاً بأول طوال الشهر مع كل حصة وامتحان.
                  </>
                )}
              </span>
            </div>
            {monthly.overallLevelPercent !== null && (
              <span className="font-mono font-extrabold bg-white/80 px-2.5 py-1 rounded-lg">
                المستوى العام: {monthly.overallLevelPercent}%
              </span>
            )}
          </section>
        )}

        {/* 1. Attendance & Discipline at top + exact date breakdown underneath */}
        {monthly ? (
          <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D5] pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-[#0F1E2E] flex items-center gap-2">
                  <CalendarCheck2 className="w-4 h-4 text-[#0D6E52]" />
                  <span>نسبة الحضور والانضباط</span>
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">{monthly.disciplineLabel}</p>
              </div>
              <div className="text-left">
                <span className="font-mono text-2xl font-extrabold text-[#0D6E52] tabular-nums">
                  {monthly.attendancePercent !== null ? `${monthly.attendancePercent}%` : '—'}
                </span>
                <p className="text-[11px] text-[#64748B] tabular-nums">
                  حضر {monthly.attendedCount} · غاب بدون عذر {monthly.unexcusedAbsentCount} · اعتذر{' '}
                  {monthly.excusedCount}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl p-3 space-y-1.5">
                <p className="font-bold text-[#065F46]">
                  تفاصيل الحضور ({monthly.attendedDates.length})
                </p>
                {monthly.attendedDates.length === 0 ? (
                  <p className="text-[#64748B]">لم يُسجَّل حضور بعد.</p>
                ) : (
                  <ul className="space-y-1">
                    {monthly.attendedDates.map((d, i) => (
                      <li key={i} className="text-[#0F1E2E]">
                        حضر يوم <strong className="font-mono">{d.date}</strong> ({d.title})
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="bg-[#FEF2F2]/70 border border-[#FECACA] rounded-xl p-3 space-y-1.5">
                <p className="font-bold text-[#991B1B]">
                  غياب بدون عذر ({monthly.unexcusedAbsentDates.length})
                </p>
                {monthly.unexcusedAbsentDates.length === 0 ? (
                  <p className="text-[#0D6E52]">لا يوجد غياب بدون عذر.</p>
                ) : (
                  <ul className="space-y-1">
                    {monthly.unexcusedAbsentDates.map((d, i) => (
                      <li key={i} className="text-[#991B1B]">
                        غاب يوم <strong className="font-mono">{d.date}</strong> ({d.title})
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="bg-[#FAF5EB] border border-[#FDE68A] rounded-xl p-3 space-y-1.5">
                <p className="font-bold text-[#92400E]">
                  اعتذار بعذر ({monthly.excusedDates.length})
                </p>
                {monthly.excusedDates.length === 0 ? (
                  <p className="text-[#64748B]">لا توجد اعتذارات مسجلة.</p>
                ) : (
                  <ul className="space-y-1">
                    {monthly.excusedDates.map((d, i) => (
                      <li key={i} className="text-[#78350F]">
                        اعتذر عن حصة <strong className="font-mono">{d.date}</strong> ({d.title})
                        {d.reason ? ` — ${d.reason}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        ) : (
          <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs text-[#64748B]">
                <span>نسبة الحضور</span>
                <CalendarCheck2 className="w-4 h-4 text-[#0D6E52]" />
              </div>
              <p className="font-mono text-2xl font-extrabold text-[#0D6E52] tabular-nums mt-2">
                {typeof card.attendancePercent === 'number' ? `${card.attendancePercent}%` : '—'}
              </p>
              <p className="text-[11px] text-[#64748B] mt-1 tabular-nums">
                حضر {card.attendedCount ?? 0} من {card.totalSessions ?? 0} حصة
              </p>
            </div>
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs text-[#64748B]">
                <span>مرات الغياب</span>
                <AlertTriangle className="w-4 h-4 text-[#B45309]" />
              </div>
              <p
                className={`font-mono text-2xl font-extrabold tabular-nums mt-2 ${
                  absentCount >= 3 ? 'text-[#B91C1C]' : 'text-[#0F1E2E]'
                }`}
              >
                {absentCount}
              </p>
              <p className="text-[11px] text-[#64748B] mt-1">
                {absentCount === 0 ? 'التزام ممتاز بالحضور' : 'إجمالي غياب مسجل'}
              </p>
            </div>
          </section>
        )}

        {/* 2. Exam Average at top + every exam details underneath */}
        <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D5] pb-3">
            <h2 className="font-display text-base font-bold text-[#0F1E2E] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#9E7221]" />
              <span>متوسط درجات الامتحانات</span>
            </h2>
            <span className="font-mono text-2xl font-extrabold text-[#8A641E] tabular-nums">
              {monthly
                ? monthly.examAvgPercent !== null
                  ? `${monthly.examAvgPercent}%`
                  : '—'
                : typeof card.examAvgPercent === 'number'
                ? `${card.examAvgPercent}%`
                : '—'}
            </span>
          </div>

          {monthly && monthly.exams.length > 0 ? (
            <div className="divide-y divide-[#E5E0D5]">
              {monthly.exams.map((ex, idx) => (
                <div
                  key={`${ex.title}_${idx}`}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
                >
                  <div>
                    <p className="font-bold text-[#0F1E2E]">{ex.title}</p>
                    <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                      {ex.date} · الدرجة: {ex.score}/{ex.maxScore}
                    </p>
                  </div>
                  <span
                    className={`font-mono text-sm font-extrabold tabular-nums px-2.5 py-1 rounded-lg border ${
                      ex.percent >= 75
                        ? 'text-[#0D6E52] bg-[#ECFDF5] border-[#A7F3D0]'
                        : ex.percent >= 50
                        ? 'text-[#8A641E] bg-[#FAF5EB] border-[#FDE68A]'
                        : 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]'
                    }`}
                  >
                    {ex.percent}%
                  </span>
                </div>
              ))}
            </div>
          ) : recentExams.length > 0 ? (
            <div className="divide-y divide-[#E5E0D5]">
              {recentExams.map((ex, idx) => (
                <div
                  key={`${ex.title}_${idx}`}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm"
                >
                  <div>
                    <p className="font-bold text-[#0F1E2E]">{ex.title}</p>
                    <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                      {ex.dateLabel}
                      {ex.scoreLabel ? ` · الدرجة: ${ex.scoreLabel}` : ''}
                    </p>
                  </div>
                  <span
                    className={`font-mono text-sm font-extrabold tabular-nums px-2.5 py-1 rounded-lg border ${
                      ex.percent >= 75
                        ? 'text-[#0D6E52] bg-[#ECFDF5] border-[#A7F3D0]'
                        : ex.percent >= 50
                        ? 'text-[#8A641E] bg-[#FAF5EB] border-[#FDE68A]'
                        : 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]'
                    }`}
                  >
                    {ex.percent}%
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#64748B]">لم تُسجَّل درجات امتحانات خلال هذا الشهر.</p>
          )}
        </section>

        {/* 3 & 4. Homework, Recitation (with concise evaluation) + Activity Index */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[#64748B]">
              <span className="font-bold text-[#0F1E2E]">الالتزام بالواجب</span>
              <BookOpenCheck className="w-4 h-4 text-[#0D6E52]" />
            </div>
            <p className="font-mono text-2xl font-extrabold text-[#0F1E2E] tabular-nums">
              {monthly
                ? monthly.homeworkPercent !== null
                  ? `${monthly.homeworkPercent}%`
                  : '—'
                : typeof card.homeworkPercent === 'number'
                ? `${card.homeworkPercent}%`
                : '—'}
            </p>
            <p className="text-xs text-[#4A5568] leading-relaxed">
              {monthly?.homeworkEvaluation || 'التزام تسليم الواجبات'}
            </p>
          </div>

          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[#64748B]">
              <span className="font-bold text-[#0F1E2E]">التسميع</span>
              <Sparkles className="w-4 h-4 text-[#0B3B32]" />
            </div>
            <p className="font-mono text-2xl font-extrabold text-[#0B3B32] tabular-nums">
              {monthly
                ? monthly.recitationPercent !== null
                  ? `${monthly.recitationPercent}%`
                  : '—'
                : typeof card.recitationPercent === 'number'
                ? `${card.recitationPercent}%`
                : '—'}
            </p>
            <p className="text-xs text-[#4A5568] leading-relaxed">
              {monthly?.recitationEvaluation || 'تقييم التسميع بالحصة'}
            </p>
          </div>

          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[#64748B]">
              <span className="font-bold text-[#0F1E2E]">مؤشر النشاط والتفاعل</span>
              <TrendingUp className="w-4 h-4 text-[#8A641E]" />
            </div>
            <p className="font-mono text-2xl font-extrabold text-[#8A641E] tabular-nums">
              {monthly
                ? monthly.activityPercent !== null
                  ? `${monthly.activityPercent}%`
                  : '—'
                : typeof card.activityPercent === 'number'
                ? `${card.activityPercent}%`
                : '—'}
            </p>
            <p className="text-xs text-[#4A5568] leading-relaxed">
              {monthly?.activityEvaluation || 'التفاعل والمشاركة أثناء الحصص'}
            </p>
          </div>
        </section>

        {/* 5. Monthly Session Timeline */}
        {monthly && (
          <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-[#0F1E2E] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#0B3B32]" />
              <span>الخريطة الزمنية لشهر {monthly.monthLabel}</span>
            </h2>
            {monthly.timeline.length === 0 ? (
              <p className="text-xs text-[#64748B]">لم تُسجَّل حصص في هذا الشهر حتى الآن.</p>
            ) : (
              <div className="space-y-2">
                {monthly.timeline.map((item, idx) => (
                  <div
                    key={`${item.sessionId}_${idx}`}
                    className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#0F1E2E]">{item.title}</span>
                      <span className="font-mono font-bold text-[#8A641E] bg-white border border-[#E5E0D5] px-2 py-0.5 rounded">
                        {item.date}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                          item.attendance === 'حضر' || item.attendance === 'حاضر'
                            ? 'bg-[#ECFDF5] text-[#0D6E52] border-[#A7F3D0]'
                            : item.attendance === 'اعتذر'
                            ? 'bg-[#FAF5EB] text-[#8A641E] border-[#FDE68A]'
                            : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                        }`}
                      >
                        الحضور: {item.attendance || '—'}
                        {item.attendance === 'اعتذر' && item.absenceReason
                          ? ` (${item.absenceReason})`
                          : ''}
                      </span>
                      <span className="px-2 py-0.5 rounded-md border border-[#E5E0D5] bg-white text-[11px] text-[#334155]">
                        التسميع: {item.recitationStatus || '—'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md border border-[#E5E0D5] bg-white text-[11px] text-[#334155]">
                        الواجب: {item.homeworkStatus || '—'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md border border-[#E5E0D5] bg-white text-[11px] text-[#334155]">
                        التفاعل: {item.activityStatus || '—'}
                      </span>
                      {item.examLabel && (
                        <span className="px-2 py-0.5 rounded-md border border-[#9E7221]/40 bg-[#FAF5EB] text-[11px] font-bold text-[#8A641E]">
                          امتحان: {item.examLabel}
                        </span>
                      )}
                    </div>
                    {item.notes && (
                      <p className="text-[11px] text-[#0B3B32]">ملاحظة المعلم: {item.notes}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* 6. Approved Strengths, Weaknesses & Next-Month Recommendation (ONLY shown when teacher approved via "تم") */}
        {monthly &&
          monthly.narrativeApproved &&
          (monthly.strengths.length > 0 ||
            monthly.weaknesses.length > 0 ||
            Boolean(monthly.recommendation.trim())) && (
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {monthly.strengths.length > 0 && (
                <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
                  <h3 className="text-sm font-bold text-[#065F46] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>نقاط القوة</span>
                  </h3>
                  <ul className="space-y-1.5 text-xs text-[#334155]">
                    {monthly.strengths.map((s, i) => (
                      <li key={i} className="bg-[#ECFDF5]/60 rounded-lg px-2.5 py-2">
                        {s}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {monthly.weaknesses.length > 0 && (
                <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
                  <h3 className="text-sm font-bold text-[#92400E] flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    <span>نقاط تحتاج تحسين</span>
                  </h3>
                  <ul className="space-y-1.5 text-xs text-[#334155]">
                    {monthly.weaknesses.map((w, i) => (
                      <li key={i} className="bg-[#FAF5EB] rounded-lg px-2.5 py-2">
                        {w}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {monthly.recommendation.trim() && (
                <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
                  <h3 className="text-sm font-bold text-[#0B3B32] flex items-center gap-1.5">
                    <Award className="w-4 h-4" />
                    <span>توصية المعلم للشهر القادم</span>
                  </h3>
                  <p className="text-xs text-[#334155] leading-relaxed bg-[#FAF8F5] rounded-lg px-3 py-2.5">
                    {monthly.recommendation}
                  </p>
                </div>
              )}
            </section>
          )}

        {/* Tuition / Fees Section */}
        <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#0F1E2E] flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#9E7221]" />
              <span>حالة المصروفات الدراسية</span>
            </h2>
            {card.tuitionStatus && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold ${tuitionColor}`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{card.tuitionStatus}</span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3.5 text-center">
            <div>
              <span className="text-[11px] text-[#64748B] block">المطلوب</span>
              <span className="font-mono text-base font-extrabold text-[#0F1E2E] tabular-nums">
                {totalDue.toLocaleString('en-US')} ج.م
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#64748B] block">المدفوع</span>
              <span className="font-mono text-base font-extrabold text-[#0D6E52] tabular-nums">
                {totalPaid.toLocaleString('en-US')} ج.م
              </span>
            </div>
            <div>
              <span className="text-[11px] text-[#64748B] block">المتبقي</span>
              <span
                className={`font-mono text-base font-extrabold tabular-nums ${
                  remainingDue > 0 ? 'text-[#B91C1C]' : 'text-[#0D6E52]'
                }`}
              >
                {remainingDue.toLocaleString('en-US')} ج.م
              </span>
            </div>
          </div>

          {feeItems.length > 0 && (
            <div className="pt-2 space-y-1.5 text-xs">
              <p className="font-semibold text-[#4A5568]">تفصيل مصروفات المجموعة:</p>
              {feeItems.map((it, idx) => (
                <div
                  key={`${it.name}_${idx}`}
                  className="flex items-center justify-between text-[#334155]"
                >
                  <span>· {it.name}</span>
                  <span className="font-mono font-bold tabular-nums">
                    {it.amount.toLocaleString('en-US')} ج.م
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Teacher Feedback / Latest Alert */}
        {(card.teacherFeedbackNote || card.recentAlertMessage) && (
          <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
            {card.teacherFeedbackNote && (
              <div>
                <h3 className="text-xs font-bold text-[#0B3B32] mb-1">ملاحظات المعلم</h3>
                <p className="text-sm text-[#334155] leading-relaxed bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3">
                  {card.teacherFeedbackNote}
                </p>
              </div>
            )}

            {card.recentAlertMessage && (
              <div>
                <h3 className="text-xs font-bold text-[#8A641E] mb-1">
                  {card.recentAlertTitle || 'آخر إشعار من المعلم'}
                  {card.recentAlertDate ? ` · ${card.recentAlertDate}` : ''}
                </h3>
                <p className="text-sm text-[#334155] leading-relaxed bg-[#FAF5EB] border border-[#9E7221]/30 rounded-xl p-3 whitespace-pre-wrap">
                  {card.recentAlertMessage}
                </p>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
