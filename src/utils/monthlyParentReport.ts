import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import {
  calcExamPercentage,
  computeStudentMonthlyMetrics,
  FIELD_LIMITS,
  todayIsoDate,
  type ClassSession,
  type Student,
  type StudentMonthlyMetrics,
  type StudentRecord,
  type TeacherProfile,
} from '../types';
import type { TeacherMethodologyConfig } from './methodologyConfig';
import { resolveMonthNumberFromLabel } from './monthlyReportAutomation';
import { recordAuditLog, type AuditActorContext } from './auditLog';

export interface MonthlyAttendanceDateItem {
  date: string;
  title: string;
  reason?: string;
}

export interface MonthlyExamDetailItem {
  title: string;
  date: string;
  score: number;
  maxScore: number;
  percent: number;
}

export interface MonthlyTimelineEntryItem {
  sessionId: string;
  date: string;
  title: string;
  attendance: string;
  absenceReason?: string;
  homeworkStatus: string;
  recitationStatus: string;
  activityStatus: string;
  examLabel?: string;
  achievedSummary: string;
  notes?: string;
}

export interface MonthlyParentReportPayload {
  version: 1;
  studentId: string;
  studentName: string;
  studentCode: string;
  gradeLevel: string;
  groupName: string;
  teacherId: string;
  teacherName: string;
  subjectName: string;
  year: number;
  monthNumber: number;
  monthName: string;
  monthPrefix: string;
  monthLabel: string;

  // 1. Attendance & Discipline
  attendancePercent: number | null;
  totalSessions: number;
  attendedCount: number;
  unexcusedAbsentCount: number;
  excusedCount: number;
  disciplineLabel: string;
  attendedDates: MonthlyAttendanceDateItem[];
  unexcusedAbsentDates: MonthlyAttendanceDateItem[];
  excusedDates: MonthlyAttendanceDateItem[];

  // 2. Exams
  examAvgPercent: number | null;
  examCount: number;
  exams: MonthlyExamDetailItem[];

  // 3. Homework & Recitation + brief qualitative evaluations
  homeworkPercent: number | null;
  homeworkDoneCount: number;
  homeworkIncompleteCount: number;
  homeworkMissedCount: number;
  homeworkTotalCount: number;
  homeworkEvaluation: string;

  recitationPercent: number | null;
  recitationMasteredCount: number;
  recitationMediumCount: number;
  recitationFailedCount: number;
  recitationTotalCount: number;
  recitationEvaluation: string;

  // 4. Activity & Engagement index
  activityPercent: number | null;
  activeCount: number;
  limitedCount: number;
  inactiveCount: number;
  activityTotalCount: number;
  activityEvaluation: string;

  // Overall indicator
  overallLevelPercent: number | null;

  // 5. Monthly timeline
  timeline: MonthlyTimelineEntryItem[];

  // 6. Teacher-approved strengths, weaknesses & next-month recommendation
  narrativeApproved: boolean;
  strengths: string[];
  weaknesses: string[];
  recommendation: string;

  // Lock lifecycle
  isLocked: boolean;
  lockedAt?: string;
  finalSentAt?: string;
  reopenedAt?: string;
  updatedAtIso: string;
}

export interface MonthlyReportTeacherState {
  monthPrefix: string;
  monthLabel: string;
  strengths: string[];
  weaknesses: string[];
  recommendation: string;
  narrativeApproved: boolean;
  narrativeSource: 'manual' | 'ai';
  approvedAt?: string;
  isLocked: boolean;
  lockedAt?: string;
  finalSentAt?: string;
  reopenedAt?: string;
  lockedSnapshot?: MonthlyParentReportPayload | null;
}

export function buildMonthlyReportRecordId(
  studentId: string,
  year: number,
  monthNumber: number
): string {
  const safeStudent = (studentId || 'student').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 90) || 'student';
  const mm = String(Math.max(1, Math.min(12, monthNumber))).padStart(2, '0');
  return `mrep_${year}_${mm}_${safeStudent}`.slice(0, 128);
}

export function isMonthlyReportStateRecord(rec: Pick<StudentRecord, 'id'>): boolean {
  return typeof rec.id === 'string' && rec.id.startsWith('mrep_');
}

export function parseMonthlyReportTeacherState(
  record?: StudentRecord | null,
  fallbackMonthPrefix = '',
  fallbackMonthLabel = ''
): MonthlyReportTeacherState {
  const empty: MonthlyReportTeacherState = {
    monthPrefix: fallbackMonthPrefix,
    monthLabel: fallbackMonthLabel,
    strengths: [],
    weaknesses: [],
    recommendation: '',
    narrativeApproved: false,
    narrativeSource: 'manual',
    isLocked: false,
    lockedSnapshot: null,
  };
  if (!record?.reportStateJson) return empty;
  try {
    const parsed = JSON.parse(record.reportStateJson) as Partial<MonthlyReportTeacherState>;
    const toStringArray = (val: unknown) =>
      Array.isArray(val)
        ? val
            .map((v) => (typeof v === 'string' ? v.trim() : ''))
            .filter(Boolean)
            .slice(0, 8)
        : [];
    return {
      monthPrefix: typeof parsed.monthPrefix === 'string' ? parsed.monthPrefix : fallbackMonthPrefix,
      monthLabel: typeof parsed.monthLabel === 'string' ? parsed.monthLabel : fallbackMonthLabel,
      strengths: toStringArray(parsed.strengths),
      weaknesses: toStringArray(parsed.weaknesses),
      recommendation: typeof parsed.recommendation === 'string' ? parsed.recommendation : '',
      narrativeApproved: Boolean(parsed.narrativeApproved),
      narrativeSource: parsed.narrativeSource === 'ai' ? 'ai' : 'manual',
      approvedAt: typeof parsed.approvedAt === 'string' ? parsed.approvedAt : undefined,
      isLocked: Boolean(parsed.isLocked ?? record.isLocked),
      lockedAt: typeof parsed.lockedAt === 'string' ? parsed.lockedAt : undefined,
      finalSentAt: typeof parsed.finalSentAt === 'string' ? parsed.finalSentAt : undefined,
      reopenedAt: typeof parsed.reopenedAt === 'string' ? parsed.reopenedAt : undefined,
      lockedSnapshot:
        parsed.lockedSnapshot && typeof parsed.lockedSnapshot === 'object'
          ? (parsed.lockedSnapshot as MonthlyParentReportPayload)
          : null,
    };
  } catch {
    return {
      ...empty,
      isLocked: Boolean(record.isLocked),
    };
  }
}

export function findMonthlyReportStateRecord(
  records: StudentRecord[],
  studentId: string,
  year: number,
  monthNumber: number
): StudentRecord | undefined {
  const expectedId = buildMonthlyReportRecordId(studentId, year, monthNumber);
  return records.find((r) => r.id === expectedId);
}

export function findAnyLockedMonthlyReportForStudent(
  records: StudentRecord[],
  studentId: string,
  monthPrefix?: string
): { record: StudentRecord; state: MonthlyReportTeacherState } | null {
  const candidates = records.filter((r) => r.studentId === studentId && isMonthlyReportStateRecord(r));
  for (const rec of candidates) {
    const state = parseMonthlyReportTeacherState(rec);
    if (!state.isLocked) continue;
    if (!monthPrefix || state.monthPrefix === monthPrefix || rec.dateLabel.startsWith(monthPrefix)) {
      return { record: rec, state };
    }
  }
  return null;
}

export function parseCardMonthlyReportPayload(
  rawJson?: string | null
): MonthlyParentReportPayload | null {
  if (!rawJson || !rawJson.trim()) return null;
  try {
    const parsed = JSON.parse(rawJson) as MonthlyParentReportPayload;
    if (!parsed || typeof parsed !== 'object' || !parsed.studentId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function buildDisciplineLabel(
  attendancePercent: number | null,
  unexcusedCount: number,
  totalSessions: number
): string {
  if (totalSessions === 0 || attendancePercent === null) return 'لم تبدأ الحصص بعد';
  if (attendancePercent >= 90 && unexcusedCount === 0) return 'انضباط ممتاز ومنتظم';
  if (attendancePercent >= 80 && unexcusedCount <= 1) return 'انضباط جيد جداً';
  if (attendancePercent >= 70) return 'انضباط مقبول ويحتاج مزيداً من الانتظام';
  return 'يحتاج متابعة عاجلة في الحضور والانضباط';
}

function buildHomeworkEvaluation(done: number, incomplete: number, missed: number, pct: number | null): string {
  const total = done + incomplete + missed;
  if (total === 0 || pct === null) return 'لم تُسجَّل واجبات منزلية خلال هذا الشهر.';
  if (pct >= 85) {
    return `التزام ممتاز بالواجب: أتم ${done} من ${total} واجبات بنسبة ${pct}% دون تقصير مؤثر.`;
  }
  if (pct >= 65) {
    return `التزام جيد بالواجب (${done} مكتمل، ${incomplete} غير مكتمل، ${missed} لم يُسلَّم بنسبة ${pct}%).`;
  }
  return `يحتاج متابعة في الواجب: سلّم ${done} واكتمل جزئياً ${incomplete} وتخلّف عن ${missed} من أصل ${total}.`;
}

function buildRecitationEvaluation(
  mastered: number,
  medium: number,
  failed: number,
  pct: number | null
): string {
  const total = mastered + medium + failed;
  if (total === 0 || pct === null) return 'لم يُرصَد تسميع خلال هذا الشهر.';
  if (pct >= 85) {
    return `أداء متقن في التسميع: أتقن في ${mastered} من ${total} مرات بنسبة ${pct}%.`;
  }
  if (pct >= 65) {
    return `مستوى جيد في التسميع (${mastered} أتقن، ${medium} متوسط، ${failed} لم يُسمّع بنسبة ${pct}%).`;
  }
  return `يحتاج تكثيف المراجعة والتسميع: ${failed} لم يُسمّع و${medium} متوسط من أصل ${total}.`;
}

function buildActivityEvaluation(
  active: number,
  limited: number,
  inactive: number,
  pct: number | null
): string {
  const total = active + limited + inactive;
  if (total === 0 || pct === null) return 'لم يُرصَد مؤشر نشاط وتفاعل خلال هذا الشهر.';
  if (pct >= 85) {
    return `تفاعل إيجابي ومشاركة فعّالة داخل الحصص (${active} من ${total} حصص بنسبة ${pct}%).`;
  }
  if (pct >= 60) {
    return `مشاركة متوسطة (${active} نشط، ${limited} محدود، ${inactive} غير متفاعل بنسبة ${pct}%).`;
  }
  return `مؤشر تفاعل منخفض (${pct}%) — يحتاج تحفيزاً ومشاركة أكبر داخل الحصة.`;
}

export function getActiveMonthYearForStudent(
  studentId: string,
  sessions: ClassSession[],
  records: StudentRecord[]
): { year: number; monthNumber: number; monthName: string } {
  const now = new Date();
  const monthNames = [
    'يناير',
    'فبراير',
    'مارس',
    'أبريل',
    'مايو',
    'يونيو',
    'يوليو',
    'أغسطس',
    'سبتمبر',
    'أكتوبر',
    'نوفمبر',
    'ديسمبر',
  ];

  const dates: string[] = [];
  sessions.forEach((s) => {
    if (s.entries.some((e) => e.studentId === studentId) && /^\d{4}-\d{2}/.test(s.sessionDate || '')) {
      dates.push(s.sessionDate);
    }
  });
  records.forEach((r) => {
    if (
      r.studentId === studentId &&
      !isMonthlyReportStateRecord(r) &&
      /^\d{4}-\d{2}/.test(r.dateLabel || '')
    ) {
      dates.push(r.dateLabel);
    }
  });

  if (dates.length > 0) {
    dates.sort((a, b) => b.localeCompare(a));
    const latest = dates[0];
    const [yrStr, moStr] = latest.split('-');
    const yr = Number(yrStr);
    const mo = Number(moStr);
    if (yr >= 2020 && mo >= 1 && mo <= 12) {
      return { year: yr, monthNumber: mo, monthName: monthNames[mo - 1] };
    }
  }

  const fallbackMo = now.getMonth() + 1;
  return {
    year: now.getFullYear(),
    monthNumber: fallbackMo,
    monthName: monthNames[fallbackMo - 1],
  };
}

export function compileMonthlyParentReportPayload(params: {
  student: Student;
  sessions: ClassSession[];
  records: StudentRecord[];
  year: number;
  monthNumber?: number;
  monthName: string;
  teacher?: TeacherProfile | null;
  methodology?: TeacherMethodologyConfig;
  savedState?: MonthlyReportTeacherState | null;
  forParentOutput?: boolean; // when true, hides unapproved narrative & honors lockedSnapshot
  precomputedMetrics?: StudentMonthlyMetrics;
}): MonthlyParentReportPayload {
  const {
    student,
    sessions,
    records,
    year,
    monthName,
    teacher,
    methodology,
    savedState,
    forParentOutput = true,
  } = params;

  const monthNumber = params.monthNumber || resolveMonthNumberFromLabel(monthName);
  const mm = String(Math.max(1, Math.min(12, monthNumber))).padStart(2, '0');
  const monthPrefix = `${year}-${mm}`;
  const monthLabel = `${monthName} ${year}`;

  // If this month is locked and has a frozen snapshot, return the frozen locked snapshot
  if (savedState?.isLocked && savedState.lockedSnapshot) {
    const snap = savedState.lockedSnapshot;
    const approvedOnly = forParentOutput ? snap.narrativeApproved : true;
    return {
      ...snap,
      isLocked: true,
      lockedAt: savedState.lockedAt || snap.lockedAt,
      finalSentAt: savedState.finalSentAt || snap.finalSentAt,
      reopenedAt: savedState.reopenedAt || snap.reopenedAt,
      narrativeApproved: snap.narrativeApproved,
      strengths: approvedOnly ? snap.strengths : [],
      weaknesses: approvedOnly ? snap.weaknesses : [],
      recommendation: approvedOnly ? snap.recommendation : '',
    };
  }

  const studentRecordsClean = records.filter(
    (r) => r.studentId === student.id && !isMonthlyReportStateRecord(r)
  );

  const metrics =
    params.precomputedMetrics ||
    computeStudentMonthlyMetrics(
      student.id,
      sessions,
      studentRecordsClean,
      year,
      monthNumber,
      methodology
    );

  const monthSessions = sessions
    .filter((s) => (s.sessionDate || '').startsWith(monthPrefix))
    .map((s) => {
      const entry = s.entries.find((e) => e.studentId === student.id);
      return entry ? { session: s, entry } : null;
    })
    .filter((item): item is { session: ClassSession; entry: ClassSession['entries'][number] } =>
      Boolean(item)
    )
    .sort((a, b) => a.session.sessionDate.localeCompare(b.session.sessionDate));

  const attendedDates: MonthlyAttendanceDateItem[] = [];
  const unexcusedAbsentDates: MonthlyAttendanceDateItem[] = [];
  const excusedDates: MonthlyAttendanceDateItem[] = [];

  const exams: MonthlyExamDetailItem[] = [];
  const examDedup = new Set<string>();

  let homeworkDoneCount = 0;
  let homeworkIncompleteCount = 0;
  let homeworkMissedCount = 0;

  let recitationMasteredCount = 0;
  let recitationMediumCount = 0;
  let recitationFailedCount = 0;

  let activeCount = 0;
  let limitedCount = 0;
  let inactiveCount = 0;

  const timeline: MonthlyTimelineEntryItem[] = [];

  monthSessions.forEach(({ session, entry }) => {
    if (entry.attendance === 'حضر') {
      attendedDates.push({ date: session.sessionDate, title: session.title });
    } else if (entry.attendance === 'اعتذر') {
      excusedDates.push({
        date: session.sessionDate,
        title: session.title,
        reason: entry.absenceReason?.trim() || undefined,
      });
    } else {
      unexcusedAbsentDates.push({
        date: session.sessionDate,
        title: session.title,
        reason: entry.absenceReason?.trim() || undefined,
      });
    }

    if (entry.homeworkStatus === 'عمل الواجب') homeworkDoneCount += 1;
    else if (entry.homeworkStatus === 'غير مكتمل') homeworkIncompleteCount += 1;
    else if (entry.homeworkStatus === 'لم يعمل الواجب') homeworkMissedCount += 1;

    if (entry.recitationStatus === 'أتقن التسميع') recitationMasteredCount += 1;
    else if (entry.recitationStatus === 'تسميع متوسط') recitationMediumCount += 1;
    else if (entry.recitationStatus === 'لم يُسمّع') recitationFailedCount += 1;

    if (entry.activityStatus === 'تفاعل ممتاز' || entry.activityStatus === 'متفاعل') {
      activeCount += 1;
    } else if (entry.activityStatus === 'مشاركة محدودة') {
      limitedCount += 1;
    } else if (entry.activityStatus === 'لم يشارك') {
      inactiveCount += 1;
    }

    let examLabel: string | undefined;
    const examPct =
      entry.examPercentage ??
      calcExamPercentage(entry.examScore, entry.examMaxScore ?? session.examMaxScore);
    if (examPct !== null) {
      const score = Number(entry.examScore ?? 0);
      const maxScore = Math.max(1, Number(entry.examMaxScore ?? session.examMaxScore) || 100);
      examLabel = `${score}/${maxScore} (${examPct}%)`;
      const key = `${session.sessionDate}__${session.title.trim().toLowerCase()}`;
      if (!examDedup.has(key)) {
        examDedup.add(key);
        exams.push({
          title: session.title,
          date: session.sessionDate,
          score,
          maxScore,
          percent: examPct,
        });
      }
    }

    const parts: string[] = [entry.attendance];
    if (entry.attendance === 'اعتذر' && entry.absenceReason?.trim()) {
      parts[0] = `اعتذر (${entry.absenceReason.trim()})`;
    }
    if (entry.recitationStatus) parts.push(`تسميع: ${entry.recitationStatus}`);
    if (entry.homeworkStatus && entry.homeworkStatus !== 'لا يوجد واجب') {
      parts.push(`واجب: ${entry.homeworkStatus}`);
    }
    if (entry.activityStatus) parts.push(`تفاعل: ${entry.activityStatus}`);
    if (examLabel) parts.push(`امتحان: ${examLabel}`);
    const baseNote = (session.sessionNotes || '').trim();
    const achievedSummary = baseNote ? `${baseNote} — ${parts.join(' · ')}` : parts.join(' · ');

    timeline.push({
      sessionId: session.id,
      date: session.sessionDate,
      title: session.title,
      attendance: entry.attendance,
      absenceReason: entry.absenceReason?.trim() || undefined,
      homeworkStatus: entry.homeworkStatus,
      recitationStatus: entry.recitationStatus || '—',
      activityStatus: entry.activityStatus || '—',
      examLabel,
      achievedSummary: achievedSummary.slice(0, 220),
      notes: (entry.notes || '').trim().slice(0, 180) || undefined,
    });
  });

  // Include manual exam_grade records from student_records in this month
  studentRecordsClean
    .filter((r) => r.recordType === 'exam_grade' && (r.dateLabel || '').startsWith(monthPrefix))
    .sort((a, b) => a.dateLabel.localeCompare(b.dateLabel))
    .forEach((r) => {
      if (typeof r.score !== 'number' || typeof r.maxScore !== 'number' || r.maxScore <= 0) {
        return;
      }
      const key = `${r.dateLabel}__${r.title.trim().toLowerCase()}`;
      if (examDedup.has(key)) return;
      examDedup.add(key);
      const percent = Math.min(100, Math.max(0, Math.round((r.score / r.maxScore) * 100)));
      exams.push({
        title: r.title,
        date: r.dateLabel,
        score: r.score,
        maxScore: r.maxScore,
        percent,
      });
    });

  exams.sort((a, b) => a.date.localeCompare(b.date));

  const examAvgPercent =
    exams.length > 0
      ? Math.round(exams.reduce((sum, e) => sum + e.percent, 0) / exams.length)
      : metrics.examAvgPercent;

  const homeworkTotalCount = homeworkDoneCount + homeworkIncompleteCount + homeworkMissedCount;
  const recitationTotalCount = recitationMasteredCount + recitationMediumCount + recitationFailedCount;
  const activityTotalCount = activeCount + limitedCount + inactiveCount;

  const narrativeApproved = Boolean(savedState?.narrativeApproved);
  const exposeNarrative = forParentOutput ? narrativeApproved : true;

  return {
    version: 1,
    studentId: student.id,
    studentName: student.fullName,
    studentCode: student.studentCode,
    gradeLevel: student.gradeLevel,
    groupName: student.groupName,
    teacherId: student.teacherId || teacher?.id || '',
    teacherName: teacher?.name || 'معلم المادة',
    subjectName: teacher?.subject || 'المتابعة التعليمية',
    year,
    monthNumber,
    monthName,
    monthPrefix,
    monthLabel,

    attendancePercent: metrics.attendancePercent,
    totalSessions: metrics.totalSessions,
    attendedCount: metrics.attendedCount,
    unexcusedAbsentCount: metrics.absentCount,
    excusedCount: metrics.excusedCount,
    disciplineLabel: buildDisciplineLabel(
      metrics.attendancePercent,
      metrics.absentCount,
      metrics.totalSessions
    ),
    attendedDates,
    unexcusedAbsentDates,
    excusedDates,

    examAvgPercent,
    examCount: exams.length,
    exams,

    homeworkPercent: metrics.homeworkPercent,
    homeworkDoneCount,
    homeworkIncompleteCount,
    homeworkMissedCount,
    homeworkTotalCount,
    homeworkEvaluation: buildHomeworkEvaluation(
      homeworkDoneCount,
      homeworkIncompleteCount,
      homeworkMissedCount,
      metrics.homeworkPercent
    ),

    recitationPercent: metrics.recitationPercent,
    recitationMasteredCount,
    recitationMediumCount,
    recitationFailedCount,
    recitationTotalCount,
    recitationEvaluation: buildRecitationEvaluation(
      recitationMasteredCount,
      recitationMediumCount,
      recitationFailedCount,
      metrics.recitationPercent
    ),

    activityPercent: metrics.activityPercent,
    activeCount,
    limitedCount,
    inactiveCount,
    activityTotalCount,
    activityEvaluation: buildActivityEvaluation(
      activeCount,
      limitedCount,
      inactiveCount,
      metrics.activityPercent
    ),

    overallLevelPercent: metrics.overallLevelPercent,
    timeline,

    narrativeApproved,
    strengths: exposeNarrative ? savedState?.strengths || [] : [],
    weaknesses: exposeNarrative ? savedState?.weaknesses || [] : [],
    recommendation: exposeNarrative ? savedState?.recommendation || '' : '',

    isLocked: Boolean(savedState?.isLocked),
    lockedAt: savedState?.lockedAt,
    finalSentAt: savedState?.finalSentAt,
    reopenedAt: savedState?.reopenedAt,
    updatedAtIso: new Date().toISOString(),
  };
}

export function serializeMonthlyReportForCard(
  payload: MonthlyParentReportPayload,
  maxBytes = 18500
): string {
  // Always ensure unapproved narrative is stripped from card output
  const safePayload: MonthlyParentReportPayload = {
    ...payload,
    strengths: payload.narrativeApproved ? payload.strengths.slice(0, 6) : [],
    weaknesses: payload.narrativeApproved ? payload.weaknesses.slice(0, 6) : [],
    recommendation: payload.narrativeApproved ? payload.recommendation.slice(0, 800) : '',
  };

  let json = JSON.stringify(safePayload);
  if (json.length <= maxBytes) return json;

  // Compact timeline notes if needed while keeping all dates and grades intact
  const compacted: MonthlyParentReportPayload = {
    ...safePayload,
    timeline: safePayload.timeline.map((t) => ({
      ...t,
      achievedSummary: t.achievedSummary.slice(0, 100),
      notes: undefined,
    })),
  };
  json = JSON.stringify(compacted);
  if (json.length <= maxBytes) return json;

  const minimalTimeline: MonthlyParentReportPayload = {
    ...compacted,
    timeline: compacted.timeline.slice(-24),
    exams: compacted.exams.slice(-20),
    attendedDates: compacted.attendedDates.slice(-24),
    unexcusedAbsentDates: compacted.unexcusedAbsentDates.slice(-24),
    excusedDates: compacted.excusedDates.slice(-24),
  };
  return JSON.stringify(minimalTimeline).slice(0, maxBytes);
}

export async function saveMonthlyReportTeacherState(params: {
  student: Student;
  year: number;
  monthNumber: number;
  monthName: string;
  teacherId: string;
  ownerId: string;
  state: MonthlyReportTeacherState;
  auditAction?: 'report_approve' | 'report_lock' | 'report_reopen';
  auditSummary?: string;
  auditActor?: AuditActorContext;
}): Promise<string> {
  const {
    student,
    year,
    monthNumber,
    monthName,
    teacherId,
    ownerId,
    state,
    auditAction,
    auditSummary,
    auditActor,
  } = params;

  const docId = buildMonthlyReportRecordId(student.id, year, monthNumber);
  const mm = String(Math.max(1, Math.min(12, monthNumber))).padStart(2, '0');
  const monthPrefix = `${year}-${mm}`;

  const statusLabel = state.isLocked
    ? 'مقفل بعد الإرسال'
    : state.narrativeApproved
    ? 'معتمد ومفتوح'
    : 'مسودة مفتوحة';

  const serializedState = JSON.stringify({
    ...state,
    monthPrefix,
    monthLabel: `${monthName} ${year}`,
  }).slice(0, 24000);

  const batch = writeBatch(db);
  batch.set(doc(db, 'student_records', docId), {
    studentId: student.id,
    studentName: student.fullName.slice(0, FIELD_LIMITS.fullNameMax),
    recordType: 'custom' as const,
    title: `التقرير الشهري — ${monthName} ${year}`.slice(0, FIELD_LIMITS.recordTitleMax),
    statusLabel: statusLabel.slice(0, FIELD_LIMITS.statusLabelMax),
    dateLabel: `${monthPrefix}-01`,
    notes: `${monthName} ${year} · ${statusLabel}`.slice(0, FIELD_LIMITS.notesMax),
    reportStateJson: serializedState,
    isLocked: Boolean(state.isLocked),
    teacherId: (student.teacherId || teacherId || '').slice(0, 128),
    groupId: (student.primaryGroupId || '').slice(0, 128),
    ownerId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (student.parentPortalToken && state.lockedSnapshot) {
    batch.update(doc(db, 'enrollment_cards', student.parentPortalToken), {
      monthlyReportJson: serializeMonthlyReportForCard(state.lockedSnapshot),
      reportMonthLabel: `${monthName} ${year}`.slice(0, 60),
      isReportLocked: Boolean(state.isLocked),
      reportUpdatedAt: serverTimestamp(),
    });
  } else if (student.parentPortalToken && !state.isLocked) {
    batch.update(doc(db, 'enrollment_cards', student.parentPortalToken), {
      isReportLocked: false,
      reportUpdatedAt: serverTimestamp(),
    });
  }

  await batch.commit();

  if (auditActor && auditAction && auditSummary) {
    await recordAuditLog(auditActor, {
      action: auditAction,
      targetType: 'monthly_parent_report',
      targetId: docId,
      targetName: `${student.fullName} — ${monthName} ${year}`,
      teacherId: student.teacherId || teacherId || '',
      summary: auditSummary,
    });
  }

  return docId;
}

export async function markMonthlyReportAlertSent(params: {
  student: Student;
  year: number;
  monthNumber: number;
  monthName: string;
  teacherId: string;
  ownerId: string;
  title: string;
  message: string;
  isManagerOnly?: boolean;
}): Promise<void> {
  const { student, year, monthNumber, teacherId, ownerId, title, message, isManagerOnly } = params;
  const mm = String(Math.max(1, Math.min(12, monthNumber))).padStart(2, '0');
  const alertId = `palert_mrep_${year}_${mm}_${student.id}`.slice(0, 128);
  await setDoc(doc(db, 'parent_alerts', alertId), {
    studentId: student.id.slice(0, 128),
    studentName: student.fullName.slice(0, FIELD_LIMITS.fullNameMax),
    parentPhone: isManagerOnly ? '' : (student.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax),
    title: title.slice(0, FIELD_LIMITS.titleMax),
    message: message.slice(0, FIELD_LIMITS.alertMessageMax),
    priority: 'عادي' as const,
    status: 'تم الإرسال' as const,
    teacherId: (student.teacherId || teacherId || '').slice(0, 128),
    ownerId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export function buildFinalMonthlyWhatsAppMessage(params: {
  payload: MonthlyParentReportPayload;
  portalUrl: string;
}): string {
  const { payload, portalUrl } = params;
  const lines: string[] = [
    `التقييم الشهري النهائي — شهر ${payload.monthLabel}`,
    `الطالب: ${payload.studentName} (#${payload.studentCode})`,
    `${payload.gradeLevel}${payload.groupName ? ` · ${payload.groupName}` : ''} · ${payload.teacherName}`,
    '',
    `• الحضور والانضباط: ${payload.attendancePercent !== null ? `${payload.attendancePercent}%` : '—'} (حضر ${payload.attendedCount} · غاب بدون عذر ${payload.unexcusedAbsentCount} · بعذر ${payload.excusedCount})`,
    `• متوسط الامتحانات: ${payload.examAvgPercent !== null ? `${payload.examAvgPercent}%` : '—'} (${payload.examCount} امتحان)`,
    `• التزام الواجب: ${payload.homeworkPercent !== null ? `${payload.homeworkPercent}%` : '—'} — ${payload.homeworkEvaluation}`,
    `• التسميع: ${payload.recitationPercent !== null ? `${payload.recitationPercent}%` : '—'} — ${payload.recitationEvaluation}`,
    `• النشاط والتفاعل: ${payload.activityPercent !== null ? `${payload.activityPercent}%` : '—'}`,
  ];

  if (payload.narrativeApproved) {
    if (payload.strengths.length > 0) {
      lines.push('', `نقاط القوة: ${payload.strengths.join(' | ')}`);
    }
    if (payload.weaknesses.length > 0) {
      lines.push(`نقاط تحتاج تحسين: ${payload.weaknesses.join(' | ')}`);
    }
    if (payload.recommendation.trim()) {
      lines.push(`توصية المعلم للشهر القادم: ${payload.recommendation.trim()}`);
    }
  }

  lines.push('', `رابط التقرير الشهري التفاعلي الكامل:`, portalUrl, `التاريخ: ${todayIsoDate()}`);
  return lines.join('\n').slice(0, 1200);
}
