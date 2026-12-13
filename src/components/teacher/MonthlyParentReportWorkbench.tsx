import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpenCheck,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  Lock,
  MessageCircle,
  Sparkles,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import { auth } from '../../firebase';
import {
  ACADEMIC_MONTH_OPTIONS,
  type ClassGroup,
  type ClassSession,
  type ParentAlert,
  type Student,
  type StudentRecord,
  type TeacherProfile,
} from '../../types';
import type { AuditActorContext } from '../../utils/auditLog';
import type { TeacherMethodologyConfig } from '../../utils/methodologyConfig';
import { resolveMonthNumberFromLabel } from '../../utils/monthlyReportAutomation';
import {
  buildFinalMonthlyWhatsAppMessage,
  compileMonthlyParentReportPayload,
  findMonthlyReportStateRecord,
  isMonthlyReportStateRecord,
  markMonthlyReportAlertSent,
  parseMonthlyReportTeacherState,
  saveMonthlyReportTeacherState,
  type MonthlyReportTeacherState,
} from '../../utils/monthlyParentReport';
import {
  buildParentPortalUrl,
  ensureStudentParentPortalToken,
} from '../../utils/parentPortalToken';
import { ParentVoiceNoteRecorder } from './ParentVoiceNoteRecorder';
import { buildCenterWhatsAppLink } from '../../types/center';

interface MonthlyParentReportWorkbenchProps {
  student: Student;
  sessions: ClassSession[];
  records: StudentRecord[];
  groups: ClassGroup[];
  teacherProfiles: TeacherProfile[];
  parentAlerts: ParentAlert[];
  methodology: TeacherMethodologyConfig;
  teacherId: string;
  ownerId: string;
  auditActor?: AuditActorContext;
  isManagerOnly?: boolean;
  initialMonthName?: string;
  initialYear?: number;
  onClose: () => void;
}

export const MonthlyParentReportWorkbench: React.FC<MonthlyParentReportWorkbenchProps> = ({
  student,
  sessions,
  records,
  groups,
  teacherProfiles,
  parentAlerts,
  methodology,
  teacherId,
  ownerId,
  auditActor,
  isManagerOnly = false,
  initialMonthName,
  initialYear,
  onClose,
}) => {
  const defaultMonthIndex = new Date().getMonth();
  const [monthName, setMonthName] = useState<string>(
    initialMonthName || ACADEMIC_MONTH_OPTIONS[defaultMonthIndex] || 'يناير'
  );
  const [year, setYear] = useState<number>(initialYear || new Date().getFullYear());

  const monthNumber = useMemo(() => resolveMonthNumberFromLabel(monthName), [monthName]);
  const monthPrefix = useMemo(
    () => `${year}-${String(monthNumber).padStart(2, '0')}`,
    [year, monthNumber]
  );

  const teacherObj = useMemo(
    () => teacherProfiles.find((tp) => tp.id === (student.teacherId || teacherId)) || null,
    [teacherProfiles, student.teacherId, teacherId]
  );

  const stateRecord = useMemo(
    () => findMonthlyReportStateRecord(records, student.id, year, monthNumber),
    [records, student.id, year, monthNumber]
  );

  const persistedState = useMemo(
    () => parseMonthlyReportTeacherState(stateRecord, monthPrefix, `${monthName} ${year}`),
    [stateRecord, monthPrefix, monthName, year]
  );

  const [strengthsText, setStrengthsText] = useState('');
  const [weaknessesText, setWeaknessesText] = useState('');
  const [recommendationText, setRecommendationText] = useState('');
  const [narrativeApproved, setNarrativeApproved] = useState(false);
  const [narrativeSource, setNarrativeSource] = useState<'manual' | 'ai'>('manual');

  const [generatingAi, setGeneratingAi] = useState(false);
  const [savingAction, setSavingAction] = useState<
    null | 'approve' | 'draft' | 'send_lock' | 'reopen' | 'copy_link'
  >(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'warn' | 'error'; text: string } | null>(
    null
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [finalWhatsAppUrl, setFinalWhatsAppUrl] = useState<string | null>(null);

  // Sync draft editor when month/year or persisted record changes
  useEffect(() => {
    setStrengthsText(persistedState.strengths.join('\n'));
    setWeaknessesText(persistedState.weaknesses.join('\n'));
    setRecommendationText(persistedState.recommendation);
    setNarrativeApproved(persistedState.narrativeApproved);
    setNarrativeSource(persistedState.narrativeSource);
    setFinalWhatsAppUrl(null);
    setFeedback(null);
  }, [
    student.id,
    year,
    monthNumber,
    persistedState.isLocked,
    persistedState.narrativeApproved,
    persistedState.approvedAt,
    persistedState.lockedAt,
    persistedState.reopenedAt,
  ]);

  const parsedStrengths = useMemo(
    () =>
      strengthsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6),
    [strengthsText]
  );

  const parsedWeaknesses = useMemo(
    () =>
      weaknessesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6),
    [weaknessesText]
  );

  const effectiveDraftState: MonthlyReportTeacherState = useMemo(
    () => ({
      ...persistedState,
      monthPrefix,
      monthLabel: `${monthName} ${year}`,
      strengths: parsedStrengths,
      weaknesses: parsedWeaknesses,
      recommendation: recommendationText.trim(),
      narrativeApproved,
      narrativeSource,
    }),
    [
      persistedState,
      monthPrefix,
      monthName,
      year,
      parsedStrengths,
      parsedWeaknesses,
      recommendationText,
      narrativeApproved,
      narrativeSource,
    ]
  );

  const payload = useMemo(
    () =>
      compileMonthlyParentReportPayload({
        student,
        sessions,
        records,
        year,
        monthNumber,
        monthName,
        teacher: teacherObj,
        methodology,
        savedState: effectiveDraftState,
        forParentOutput: false,
      }),
    [student, sessions, records, year, monthNumber, monthName, teacherObj, methodology, effectiveDraftState]
  );

  const isLocked = Boolean(persistedState.isLocked);

  const collectedTeacherNotes = useMemo(() => {
    const out: string[] = [];
    payload.timeline.forEach((item) => {
      if (item.notes && item.notes.trim()) {
        out.push(`${item.date}: ${item.notes.trim()}`);
      }
    });
    records
      .filter(
        (r) =>
          r.studentId === student.id &&
          !isMonthlyReportStateRecord(r) &&
          (r.dateLabel || '').startsWith(monthPrefix) &&
          r.notes?.trim()
      )
      .forEach((r) => {
        out.push(`${r.dateLabel}: ${r.notes!.trim()}`);
      });
    if (student.generalNote?.trim()) {
      out.push(`ملاحظة عامة: ${student.generalNote.trim()}`);
    }
    return out.slice(0, 12);
  }, [payload.timeline, records, student.id, student.generalNote, monthPrefix]);

  const handleGenerateWithAi = async () => {
    if (isLocked || generatingAi) return;
    setGeneratingAi(true);
    setFeedback(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setFeedback({ tone: 'error', text: 'يرجى تسجيل الدخول بحساب المعلم أولاً.' });
        return;
      }

      const resp = await fetch('/api/reports/monthly-narrative', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          studentName: student.fullName,
          gradeLevel: student.gradeLevel,
          monthLabel: `${monthName} ${year}`,
          attendancePercent: payload.attendancePercent,
          attendedCount: payload.attendedCount,
          unexcusedAbsentCount: payload.unexcusedAbsentCount,
          excusedCount: payload.excusedCount,
          examAvgPercent: payload.examAvgPercent,
          exams: payload.exams,
          homeworkPercent: payload.homeworkPercent,
          homeworkEvaluation: payload.homeworkEvaluation,
          recitationPercent: payload.recitationPercent,
          recitationEvaluation: payload.recitationEvaluation,
          activityPercent: payload.activityPercent,
          activityEvaluation: payload.activityEvaluation,
          teacherNotes: collectedTeacherNotes,
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        strengths?: string[];
        weaknesses?: string[];
        recommendation?: string;
        error?: string;
      };

      if (!resp.ok || !Array.isArray(data.strengths)) {
        setFeedback({
          tone: 'error',
          text: data.error || 'تعذر توليد المسودة بالذكاء الاصطناعي.',
        });
        return;
      }

      setStrengthsText(data.strengths.join('\n'));
      setWeaknessesText((data.weaknesses || []).join('\n'));
      setRecommendationText(data.recommendation || '');
      // Strictly keep narrativeApproved false until the teacher reviews, edits if desired, and clicks "تم"
      setNarrativeApproved(false);
      setNarrativeSource('ai');
      setFeedback({
        tone: 'warn',
        text: 'تم توليد المسودة من بيانات الطالب المسجلة فقط. راجعها وعدّلها كما تشاء ثم اضغط «تم» لاعتماد ظهورها لولي الأمر.',
      });
    } catch {
      setFeedback({
        tone: 'error',
        text: 'حدث خطأ أثناء الاتصال بخدمة الذكاء الاصطناعي.',
      });
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleApproveAndSave = async () => {
    if (isLocked || savingAction) return;
    if (parsedStrengths.length === 0 && parsedWeaknesses.length === 0 && !recommendationText.trim()) {
      setFeedback({
        tone: 'warn',
        text: 'اكتب نقاط القوة أو التحسين أو التوصية أولاً (أو ولّدها بالذكاء الاصطناعي) قبل الضغط على «تم».',
      });
      return;
    }

    setSavingAction('approve');
    setFeedback(null);
    try {
      const approvedAt = new Date().toISOString();
      const nextState: MonthlyReportTeacherState = {
        ...effectiveDraftState,
        narrativeApproved: true,
        approvedAt,
        isLocked: false,
      };
      await saveMonthlyReportTeacherState({
        student,
        year,
        monthNumber,
        monthName,
        teacherId: student.teacherId || teacherId,
        ownerId,
        state: nextState,
        auditAction: 'report_approve',
        auditSummary: `اعتماد نقاط القوة والضعف والتوصية (تم) في تقرير شهر ${monthName} ${year} للطالب «${student.fullName}»`,
        auditActor,
      });

      // Refresh live card with approved narrative if portal token exists
      if (student.parentPortalToken) {
        const updatedRec: StudentRecord = {
          id: `mrep_${year}_${String(monthNumber).padStart(2, '0')}_${student.id}`,
          studentId: student.id,
          studentName: student.fullName,
          recordType: 'custom',
          title: `التقرير الشهري — ${monthName} ${year}`,
          dateLabel: `${monthPrefix}-01`,
          reportStateJson: JSON.stringify(nextState),
          isLocked: false,
          ownerId,
        };
        const mergedRecords = [
          ...records.filter((r) => r.id !== updatedRec.id),
          updatedRec,
        ];
        await ensureStudentParentPortalToken({
          student,
          sessions,
          records: mergedRecords,
          groups,
          teacherProfiles,
          parentAlerts,
          skipRecentAlertSync: isManagerOnly,
          auditActor,
        }).catch(() => undefined);
      }

      setNarrativeApproved(true);
      setFeedback({
        tone: 'success',
        text: 'تم اعتماد نقاط القوة والضعف والتوصية، وأصبحت جاهزة للظهور في التقرير الشهري لولي الأمر.',
      });
    } catch {
      setFeedback({
        tone: 'error',
        text: 'تعذر حفظ واعتماد التقرير، يرجى المحاولة مرة أخرى.',
      });
    } finally {
      setSavingAction(null);
    }
  };

  const handleCopyPortalLink = async () => {
    if (savingAction) return;
    setSavingAction('copy_link');
    setFeedback(null);
    try {
      const res = await ensureStudentParentPortalToken({
        student,
        sessions,
        records,
        groups,
        teacherProfiles,
        parentAlerts,
        skipRecentAlertSync: isManagerOnly,
        auditActor,
      });
      await navigator.clipboard.writeText(res.url).catch(() => undefined);
      setCopiedLink(true);
      setFeedback({
        tone: 'success',
        text: `تم نسخ رابط التقرير المباشر لولي الأمر: ${res.url}`,
      });
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setFeedback({ tone: 'error', text: 'تعذر توليد أو نسخ رابط ولي الأمر.' });
    } finally {
      setSavingAction(null);
    }
  };

  const handleSendFinalAndLock = async () => {
    if (savingAction || isManagerOnly) return;
    setSavingAction('send_lock');
    setFeedback(null);
    try {
      const nowIso = new Date().toISOString();
      const lockedPayload = compileMonthlyParentReportPayload({
        student,
        sessions,
        records,
        year,
        monthNumber,
        monthName,
        teacher: teacherObj,
        methodology,
        savedState: {
          ...effectiveDraftState,
          isLocked: false, // compile fresh latest data first, then freeze
        },
        forParentOutput: true,
      });

      const frozenSnapshot = {
        ...lockedPayload,
        isLocked: true,
        lockedAt: nowIso,
        finalSentAt: nowIso,
      };

      const tokenRes = await ensureStudentParentPortalToken({
        student,
        sessions,
        records,
        groups,
        teacherProfiles,
        parentAlerts,
        skipRecentAlertSync: isManagerOnly,
        auditActor,
      });

      const studentWithToken: Student = {
        ...student,
        parentPortalToken: tokenRes.token,
      };

      const finalState: MonthlyReportTeacherState = {
        ...effectiveDraftState,
        isLocked: true,
        lockedAt: nowIso,
        finalSentAt: nowIso,
        lockedSnapshot: frozenSnapshot,
      };

      await saveMonthlyReportTeacherState({
        student: studentWithToken,
        year,
        monthNumber,
        monthName,
        teacherId: student.teacherId || teacherId,
        ownerId,
        state: finalState,
        auditAction: 'report_lock',
        auditSummary: `إرسال التقييم النهائي عبر واتساب وإقفال تقرير شهر ${monthName} ${year} للطالب «${student.fullName}»`,
        auditActor,
      });

      const waMessage = buildFinalMonthlyWhatsAppMessage({
        payload: frozenSnapshot,
        portalUrl: tokenRes.url,
      });

      await markMonthlyReportAlertSent({
        student: studentWithToken,
        year,
        monthNumber,
        monthName,
        teacherId: student.teacherId || teacherId,
        ownerId,
        title: `التقييم الشهري النهائي — ${monthName} ${year}`,
        message: waMessage,
        isManagerOnly,
      }).catch(() => undefined);

      const waUrl = buildCenterWhatsAppLink(student.parentPhone || '', waMessage);
      setFinalWhatsAppUrl(waUrl);

      setFeedback({
        tone: 'success',
        text: `تم إقفال تقرير شهر ${monthName} ${year} للقراءة فقط وتجهيز رسالة التقييم النهائي لولي الأمر — اضغط «فتح رسالة واتساب النهائية» لإرسالها يدوياً.`,
      });
    } catch {
      setFeedback({
        tone: 'error',
        text: 'تعذر إقفال التقرير أو فتح واتساب، يرجى المحاولة مرة أخرى.',
      });
    } finally {
      setSavingAction(null);
    }
  };

  const handleReopenReport = async () => {
    if (!isLocked || savingAction) return;
    setSavingAction('reopen');
    setFeedback(null);
    try {
      const reopenedAt = new Date().toISOString();
      const reopenedState: MonthlyReportTeacherState = {
        ...persistedState,
        isLocked: false,
        reopenedAt,
        lockedSnapshot: null,
      };

      await saveMonthlyReportTeacherState({
        student,
        year,
        monthNumber,
        monthName,
        teacherId: student.teacherId || teacherId,
        ownerId,
        state: reopenedState,
        auditAction: 'report_reopen',
        auditSummary: `إعادة فتح التقرير الشهري المقفل لشهر ${monthName} ${year} للطالب «${student.fullName}» للتعديل`,
        auditActor,
      });

      if (student.parentPortalToken) {
        const updatedRec: StudentRecord = {
          id: `mrep_${year}_${String(monthNumber).padStart(2, '0')}_${student.id}`,
          studentId: student.id,
          studentName: student.fullName,
          recordType: 'custom',
          title: `التقرير الشهري — ${monthName} ${year}`,
          dateLabel: `${monthPrefix}-01`,
          reportStateJson: JSON.stringify(reopenedState),
          isLocked: false,
          ownerId,
        };
        const mergedRecords = [
          ...records.filter((r) => r.id !== updatedRec.id),
          updatedRec,
        ];
        await ensureStudentParentPortalToken({
          student,
          sessions,
          records: mergedRecords,
          groups,
          teacherProfiles,
          parentAlerts,
          skipRecentAlertSync: isManagerOnly,
          auditActor,
        }).catch(() => undefined);
      }

      setFeedback({
        tone: 'warn',
        text: `تمت «إعادة فتح» تقرير شهر ${monthName} ${year} وتسجيل الإجراء في سجل العمليات (audit_logs). يمكنك الآن التعديل وإعادة الإرسال.`,
      });
    } catch {
      setFeedback({
        tone: 'error',
        text: 'تعذر إعادة فتح التقرير، يرجى المحاولة مرة أخرى.',
      });
    } finally {
      setSavingAction(null);
    }
  };

  const portalHref = student.parentPortalToken
    ? buildParentPortalUrl(student.parentPortalToken)
    : null;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-[#0F1E2E]/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-2xl w-full max-w-5xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden my-auto">
        {/* Top Header */}
        <div className="bg-[#0B3B32] text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <p className="text-[11px] text-[#F5D08A] font-semibold">
              التقرير الشهري لولي الأمر · متابعة حية وتقييم نهاية الشهر
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold mt-0.5">
              {student.fullName}{' '}
              <span className="font-mono text-sm text-[#F5D08A] font-semibold">
                (#{student.studentCode})
              </span>
            </h2>
            <p className="text-xs text-white/80 mt-0.5">
              {student.gradeLevel}
              {student.groupName ? ` · ${student.groupName}` : ''}
              {teacherObj?.name ? ` · ${teacherObj.name}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={monthName}
              onChange={(e) => setMonthName(e.target.value)}
              className="px-3 py-1.5 bg-white text-[#0F1E2E] rounded-lg text-xs font-bold"
            >
              {ACADEMIC_MONTH_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="px-2.5 py-1.5 bg-white text-[#0F1E2E] rounded-lg text-xs font-mono font-bold"
            >
              {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(
                (yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                )
              )}
            </select>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Lock Lifecycle Banner */}
          {isLocked ? (
            <div className="bg-[#FEF3C7] border border-[#F59E0B]/50 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Lock className="w-5 h-5 text-[#92400E] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-extrabold text-[#92400E]">
                    التقرير مقفل (للقراءة فقط) بعد إرسال التقييم النهائي
                  </p>
                  <p className="text-xs text-[#78350F] mt-0.5">
                    تم الإقفال بتاريخ:{' '}
                    <span className="font-mono font-bold">
                      {(persistedState.lockedAt || '').slice(0, 10) || '—'}
                    </span>
                    . لن تتأثر بيانات هذا التقرير بأي تعديل إلا بعد الضغط على «إعادة فتح التقرير».
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingAction === 'reopen'}
                onClick={() => void handleReopenReport()}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F1E2E] text-white text-xs font-bold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Unlock className="w-3.5 h-3.5 text-[#F5D08A]" />
                <span>{savingAction === 'reopen' ? 'جاري الفتح...' : 'إعادة فتح التقرير'}</span>
              </button>
            </div>
          ) : (
            <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#065F46]">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#0D6E52] shrink-0" />
                <span>
                  <strong>تحديث مستمر أولاً بأول:</strong> يقرأ التقرير جميع حصص وامتحانات شهر{' '}
                  <strong>{payload.monthLabel}</strong> مباشرة حتى ترسل التقييم النهائي آخر الشهر وتقفله.
                </span>
              </div>
              {persistedState.reopenedAt && (
                <span className="px-2 py-0.5 rounded bg-white border border-[#A7F3D0] font-semibold">
                  أُعيد فتحه في {persistedState.reopenedAt.slice(0, 10)}
                </span>
              )}
            </div>
          )}

          {feedback && (
            <div
              className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                feedback.tone === 'success'
                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#0D6E52]'
                  : feedback.tone === 'warn'
                  ? 'bg-[#FEF3C7] border-[#FDE68A] text-[#92400E]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              }`}
            >
              <span className="break-all">{feedback.text}</span>
              <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* 1. Attendance & Discipline + Underlying Dates */}
          <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E0D5] pb-3">
              <div className="flex items-center gap-2">
                <CalendarCheck2 className="w-5 h-5 text-[#0D6E52]" />
                <div>
                  <h3 className="text-sm font-extrabold text-[#0F1E2E]">
                    ١) نسبة الحضور والانضباط
                  </h3>
                  <p className="text-xs text-[#64748B]">{payload.disciplineLabel}</p>
                </div>
              </div>
              <div className="flex items-center gap-3 text-left">
                <span className="font-mono text-2xl font-extrabold text-[#0D6E52] tabular-nums">
                  {payload.attendancePercent !== null ? `${payload.attendancePercent}%` : '—'}
                </span>
                <span className="text-xs text-[#64748B] tabular-nums">
                  ({payload.attendedCount} حضور · {payload.unexcusedAbsentCount} بدون عذر ·{' '}
                  {payload.excusedCount} بعذر)
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl p-3 space-y-2">
                <p className="font-bold text-[#065F46]">
                  أيام الحضور ({payload.attendedDates.length})
                </p>
                {payload.attendedDates.length === 0 ? (
                  <p className="text-[#64748B]">لم يُسجَّل حضور بعد.</p>
                ) : (
                  <ul className="space-y-1">
                    {payload.attendedDates.map((d, i) => (
                      <li key={i} className="text-[#0F1E2E]">
                        حضر يوم <strong className="font-mono">{d.date}</strong> ({d.title})
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="bg-[#FEF2F2]/70 border border-[#FECACA] rounded-xl p-3 space-y-2">
                <p className="font-bold text-[#991B1B]">
                  غياب بدون عذر ({payload.unexcusedAbsentDates.length})
                </p>
                {payload.unexcusedAbsentDates.length === 0 ? (
                  <p className="text-[#0D6E52]">لا يوجد غياب بدون عذر.</p>
                ) : (
                  <ul className="space-y-1">
                    {payload.unexcusedAbsentDates.map((d, i) => (
                      <li key={i} className="text-[#991B1B]">
                        غاب بدون عذر يوم <strong className="font-mono">{d.date}</strong> ({d.title})
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="bg-[#FAF5EB] border border-[#FDE68A] rounded-xl p-3 space-y-2">
                <p className="font-bold text-[#92400E]">
                  اعتذار عن حصص ({payload.excusedDates.length})
                </p>
                {payload.excusedDates.length === 0 ? (
                  <p className="text-[#64748B]">لا توجد حصص باعتذار.</p>
                ) : (
                  <ul className="space-y-1">
                    {payload.excusedDates.map((d, i) => (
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

          {/* 2. Exam Average & Every Exam Detail */}
          <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D5] pb-3">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-[#9E7221]" />
                <h3 className="text-sm font-extrabold text-[#0F1E2E]">
                  ٢) متوسط درجات الامتحانات ({payload.examCount} امتحان)
                </h3>
              </div>
              <span className="font-mono text-2xl font-extrabold text-[#8A641E] tabular-nums">
                {payload.examAvgPercent !== null ? `${payload.examAvgPercent}%` : '—'}
              </span>
            </div>

            {payload.exams.length === 0 ? (
              <p className="text-xs text-[#64748B]">لا توجد درجات امتحانات مسجلة خلال هذا الشهر.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {payload.exams.map((ex, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-bold text-[#0F1E2E]">{ex.title}</p>
                      <p className="text-[11px] font-mono text-[#64748B]">{ex.date}</p>
                    </div>
                    <div className="text-left font-mono tabular-nums">
                      <span className="font-extrabold text-[#0B3B32]">{ex.score}/{ex.maxScore}</span>
                      <span className="block text-[11px] text-[#8A641E] font-bold">
                        {ex.percent}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3 & 4. Homework, Recitation & Activity Index */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#0F1E2E] flex items-center gap-1.5">
                  <BookOpenCheck className="w-4 h-4 text-[#0B3B32]" />
                  الالتزام بالواجب
                </span>
                <span className="font-mono text-lg font-extrabold text-[#0B3B32] tabular-nums">
                  {payload.homeworkPercent !== null ? `${payload.homeworkPercent}%` : '—'}
                </span>
              </div>
              <p className="text-xs text-[#4A5568] leading-relaxed bg-[#FAF8F5] rounded-xl p-2.5">
                {payload.homeworkEvaluation}
              </p>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#0F1E2E] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#9E7221]" />
                  التزام التسميع
                </span>
                <span className="font-mono text-lg font-extrabold text-[#8A641E] tabular-nums">
                  {payload.recitationPercent !== null ? `${payload.recitationPercent}%` : '—'}
                </span>
              </div>
              <p className="text-xs text-[#4A5568] leading-relaxed bg-[#FAF8F5] rounded-xl p-2.5">
                {payload.recitationEvaluation}
              </p>
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#0F1E2E] flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-[#0D6E52]" />
                  مؤشر النشاط والتفاعل
                </span>
                <span className="font-mono text-lg font-extrabold text-[#0D6E52] tabular-nums">
                  {payload.activityPercent !== null ? `${payload.activityPercent}%` : '—'}
                </span>
              </div>
              <p className="text-xs text-[#4A5568] leading-relaxed bg-[#FAF8F5] rounded-xl p-2.5">
                {payload.activityEvaluation}
              </p>
            </div>
          </section>

          {/* 5. Monthly Session Timeline */}
          <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[#0F1E2E]">
              ٥) الخريطة الزمنية للشهر ({payload.timeline.length} حصة)
            </h3>
            {payload.timeline.length === 0 ? (
              <p className="text-xs text-[#64748B]">لم تُعقد حصص لهذا الطالب خلال هذا الشهر.</p>
            ) : (
              <div className="space-y-2">
                {payload.timeline.map((item, i) => (
                  <div
                    key={item.sessionId + i}
                    className="p-3 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#8A641E] bg-white border border-[#E5E0D5] px-2 py-0.5 rounded">
                          {item.date}
                        </span>
                        <span className="font-bold text-[#0F1E2E]">{item.title}</span>
                      </div>
                      <p className="text-[#4A5568]">{item.achievedSummary}</p>
                      {item.notes && (
                        <p className="text-[11px] text-[#0B3B32]">ملاحظة: {item.notes}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 6. Strengths, Weaknesses & Next-Month Recommendation + Mandatory "تم" Approval Gate */}
          <section className="bg-white border-2 border-[#0B3B32]/25 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E0D5] pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#0F1E2E] flex items-center gap-2">
                  <Compass className="w-4 h-4 text-[#0B3B32]" />
                  <span>٦) نقاط القوة والتحسين وتوصية الشهر القادم</span>
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  لا تظهر هذه البنود في تقرير ولي الأمر ولا في رسالة الواتساب النهائية إلا بعد مراجعتها والضغط على «تم».
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    narrativeApproved
                      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#0D6E52]'
                      : 'bg-[#FEF3C7] border-[#FDE68A] text-[#92400E]'
                  }`}
                >
                  {narrativeApproved ? 'معتمد للعرض لولي الأمر ✓' : 'مسودة — لم تُعتمد بعد'}
                </span>

                <button
                  type="button"
                  disabled={isLocked || generatingAi}
                  onClick={() => void handleGenerateWithAi()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/45 text-[#8A641E] text-xs font-bold rounded-lg hover:bg-[#F3ECD9] disabled:opacity-50 cursor-pointer"
                >
                  {generatingAi ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>{generatingAi ? 'جاري التوليد...' : 'توليد من البيانات بالذكاء الاصطناعي'}</span>
                </button>
              </div>
            </div>

            {!narrativeApproved && (
              <div className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] px-3.5 py-2.5 rounded-xl text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  المسودة الحالية غير ظاهرة لولي الأمر. راجع النصوص أو عدّلها يدوياً ثم اضغط زر «تم» بالأسفل لاعتمادها.
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#065F46]">
                  نقاط القوة (سطر لكل نقطة)
                </label>
                <textarea
                  rows={4}
                  disabled={isLocked}
                  value={strengthsText}
                  onChange={(e) => {
                    setStrengthsText(e.target.value);
                    setNarrativeApproved(false);
                    setNarrativeSource('manual');
                  }}
                  placeholder="مثال: انتظام ممتاز في الحضور وأداء متقن في التسميع..."
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-xs text-[#0F1E2E] disabled:opacity-60"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#92400E]">
                  نقاط تحتاج تحسين (سطر لكل نقطة)
                </label>
                <textarea
                  rows={4}
                  disabled={isLocked}
                  value={weaknessesText}
                  onChange={(e) => {
                    setWeaknessesText(e.target.value);
                    setNarrativeApproved(false);
                    setNarrativeSource('manual');
                  }}
                  placeholder="مثال: استكمال جميع أسئلة الواجب قبل الحصة..."
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-xs text-[#0F1E2E] disabled:opacity-60"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#0B3B32]">
                  توصية المعلم للشهر القادم
                </label>
                <textarea
                  rows={4}
                  disabled={isLocked}
                  value={recommendationText}
                  onChange={(e) => {
                    setRecommendationText(e.target.value);
                    setNarrativeApproved(false);
                    setNarrativeSource('manual');
                  }}
                  placeholder="مثال: حل 10 مسائل مراجعة أسبوعياً والتركيز على وحدة الهندسة..."
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-xs text-[#0F1E2E] disabled:opacity-60"
                />
              </div>
            </div>

            {!isLocked && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={savingAction === 'approve'}
                  onClick={() => void handleApproveAndSave()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#0B3B32] text-white text-xs font-extrabold rounded-xl hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-4 h-4 text-[#F5D08A]" />
                  <span>{savingAction === 'approve' ? 'جاري الاعتماد...' : 'تم — اعتماد للظهور لولي الأمر'}</span>
                </button>
              </div>
            )}
          </section>
        </div>

        {/* Sticky Footer Actions */}
        <div className="bg-white border-t border-[#E5E0D5] px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingAction === 'copy_link'}
              onClick={() => void handleCopyPortalLink()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-bold rounded-xl hover:border-[#0B3B32] cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
              ) : (
                <Link2 className="w-3.5 h-3.5 text-[#9E7221]" />
              )}
              <span>{copiedLink ? 'تم نسخ الرابط ✓' : 'نسخ رابط ولي الأمر'}</span>
            </button>

            {portalHref && (
              <a
                href={portalHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#D8D1C4] text-[#0B3B32] text-xs font-bold rounded-xl hover:bg-[#FAF8F5]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>معاينة بوابة ولي الأمر</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}

            {student.parentPortalToken && (
              <ParentVoiceNoteRecorder
                cardId={student.parentPortalToken}
                teacherName={teacherObj?.name || undefined}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {finalWhatsAppUrl && (
              <a
                href={finalWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0D6E52] text-white text-xs font-extrabold rounded-xl hover:opacity-95"
              >
                <MessageCircle className="w-4 h-4" />
                <span>فتح رسالة واتساب النهائية</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {!isManagerOnly && !isLocked && (
              <button
                type="button"
                disabled={savingAction === 'send_lock'}
                onClick={() => void handleSendFinalAndLock()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-[#0D6E52] text-white text-xs font-extrabold rounded-xl hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                {savingAction === 'send_lock' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <MessageCircle className="w-4 h-4" />
                )}
                <span>
                  {savingAction === 'send_lock'
                    ? 'جاري الإقفال والتجهيز...'
                    : 'إرسال التقييم النهائي واتساب وإقفال التقرير'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
