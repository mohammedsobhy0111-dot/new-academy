import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  calcExamPercentage,
  computeStudentMetrics,
  createDocId,
  todayIsoDate,
  type ClassSession,
  type EnrollmentCard,
  type ParentAlert,
  type PortalRegistration,
  type ResolvedCenterAssistantConfig,
  type Student,
  type StudentAnalysisExamSnapshot,
  type StudentAnalysisMetricsSnapshot,
  type StudentAnalysisRecord,
  type StudentRecord,
  type StudentRiskStatus,
  type TuitionStatus,
} from '../types';
import { resolveAssistantConfig } from './assistantConfig';
import type { TeacherMethodologyConfig } from './methodologyConfig';
import { findStudentForRegistration } from './studentCardSync';

export interface DeterministicStudentEvaluation {
  status: StudentRiskStatus;
  reasons: string[];
  metrics: StudentAnalysisMetricsSnapshot;
  recentExamGrades: StudentAnalysisExamSnapshot[];
  notesUsed: string[];
  enrollmentCard: EnrollmentCard | null;
}

export function findMatchingEnrollmentCard(
  student: Student,
  enrollmentCards: EnrollmentCard[],
  registrations: PortalRegistration[] = []
): EnrollmentCard | null {
  if (enrollmentCards.length === 0) return null;

  // 1. Direct studentId match (preferring same teacherId if student has one)
  const directMatches = enrollmentCards.filter((c) => c.studentId === student.id);
  if (directMatches.length > 0) {
    if (student.teacherId) {
      const sameTeacher = directMatches.find((c) => c.teacherId === student.teacherId);
      if (sameTeacher) return sameTeacher;
    }
    return directMatches[0];
  }

  // 2. Fallback via portal_registrations linkage
  for (const reg of registrations) {
    if (!reg.enrollmentCardId) continue;
    const matchedStudent = findStudentForRegistration(reg, [student]);
    if (matchedStudent && matchedStudent.id === student.id) {
      const card = enrollmentCards.find((c) => c.id === reg.enrollmentCardId);
      if (card) return card;
    }
  }

  return null;
}

export function extractLastThreeExamGrades(
  studentId: string,
  records: StudentRecord[]
): {
  grades: StudentAnalysisExamSnapshot[];
  trend: 'صاعد' | 'هابط' | 'مستقر' | 'غير كافٍ';
} {
  const examRecords = records
    .filter(
      (r) =>
        r.studentId === studentId &&
        r.recordType === 'exam_grade' &&
        typeof r.score === 'number' &&
        typeof r.maxScore === 'number' &&
        r.maxScore > 0
    )
    .sort((a, b) => {
      const byDate = (b.dateLabel || '').localeCompare(a.dateLabel || '');
      if (byDate !== 0) return byDate;
      const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      return tb - ta;
    });

  const topThree: StudentAnalysisExamSnapshot[] = examRecords.slice(0, 3).map((rec) => {
    const score = Number(rec.score);
    const maxScore = Number(rec.maxScore);
    const percent = calcExamPercentage(score, maxScore) ?? 0;
    return {
      title: rec.title,
      score,
      maxScore,
      percent,
      dateLabel: rec.dateLabel,
    };
  });

  if (topThree.length < 2) {
    return { grades: topThree, trend: 'غير كافٍ' };
  }

  // topThree is newest -> oldest; compare newest vs oldest of the window
  const newest = topThree[0].percent;
  const oldest = topThree[topThree.length - 1].percent;
  const delta = newest - oldest;

  const trend: 'صاعد' | 'هابط' | 'مستقر' =
    delta >= 5 ? 'صاعد' : delta <= -5 ? 'هابط' : 'مستقر';

  return { grades: topThree, trend };
}

export function extractLatestSessionSignals(
  studentId: string,
  sessions: ClassSession[]
): {
  consecutiveAbsences: number;
  recitationStatus: string;
  activityStatus: string;
} {
  const sorted = [...sessions]
    .filter((s) => s.entries.some((e) => e.studentId === studentId))
    .sort((a, b) => (b.sessionDate || '').localeCompare(a.sessionDate || ''));

  let consecutiveAbsences = 0;
  for (const sess of sorted) {
    const entry = sess.entries.find((e) => e.studentId === studentId);
    if (!entry) continue;
    const att = String(entry.attendance || '').trim();
    if (att === 'غاب' || att === 'غايب') {
      consecutiveAbsences += 1;
    } else {
      break;
    }
  }

  let recitationStatus = 'غير مسجل';
  for (const sess of sorted) {
    const entry = sess.entries.find((e) => e.studentId === studentId);
    if (entry?.recitationStatus) {
      recitationStatus = entry.recitationStatus;
      break;
    }
  }

  let activityStatus = 'غير مسجل';
  for (const sess of sorted) {
    const entry = sess.entries.find((e) => e.studentId === studentId);
    if (entry?.activityStatus) {
      activityStatus = entry.activityStatus;
      break;
    }
  }

  return { consecutiveAbsences, recitationStatus, activityStatus };
}

export function extractLastThreeNotes(
  student: Student,
  records: StudentRecord[]
): string[] {
  const candidates: string[] = [];

  if (student.generalNote && student.generalNote.trim()) {
    candidates.push(`ملاحظة عامة: ${student.generalNote.trim()}`);
  }
  if (student.attendanceNote && student.attendanceNote.trim()) {
    candidates.push(`ملاحظة الحضور: ${student.attendanceNote.trim()}`);
  }

  const recordNotes = records
    .filter((r) => r.studentId === student.id && r.notes && r.notes.trim())
    .sort((a, b) => (b.dateLabel || '').localeCompare(a.dateLabel || ''));

  for (const rec of recordNotes) {
    const line = `${rec.title} (${rec.dateLabel}): ${rec.notes!.trim()}`;
    if (!candidates.includes(line)) {
      candidates.push(line);
    }
  }

  return candidates.slice(0, 3);
}

export function classifyStudentDeterministicStatus(params: {
  attendancePercent: number | null;
  examAvgPercent: number | null;
  consecutiveAbsences: number;
  tuitionStatus: TuitionStatus;
  assistantConfig?: ResolvedCenterAssistantConfig;
}): {
  status: StudentRiskStatus;
  reasons: string[];
} {
  const { attendancePercent, examAvgPercent, consecutiveAbsences, tuitionStatus } = params;
  const cfg = params.assistantConfig || resolveAssistantConfig(null);
  const riskReasons: string[] = [];
  const followupReasons: string[] = [];

  if (attendancePercent !== null && attendancePercent < cfg.atRiskAttendanceBelow) {
    riskReasons.push(
      `نسبة الحضور ${attendancePercent}% (أقل من ${cfg.atRiskAttendanceBelow}%)`
    );
  }
  if (examAvgPercent !== null && examAvgPercent < cfg.atRiskExamAvgBelow) {
    riskReasons.push(
      `متوسط الامتحانات ${examAvgPercent}% (أقل من ${cfg.atRiskExamAvgBelow}%)`
    );
  }
  if (consecutiveAbsences >= cfg.atRiskConsecutiveAbsences) {
    riskReasons.push(
      `${consecutiveAbsences} غيابات متتالية بدون حضور (الحد ${cfg.atRiskConsecutiveAbsences})`
    );
  }

  if (riskReasons.length > 0) {
    return { status: 'في خطر', reasons: riskReasons };
  }

  if (attendancePercent !== null && attendancePercent < cfg.followupAttendanceBelow) {
    followupReasons.push(
      `نسبة الحضور ${attendancePercent}% (أقل من ${cfg.followupAttendanceBelow}%)`
    );
  }
  if (examAvgPercent !== null && examAvgPercent < cfg.followupExamAvgBelow) {
    followupReasons.push(
      `متوسط الامتحانات ${examAvgPercent}% (أقل من ${cfg.followupExamAvgBelow}%)`
    );
  }
  if (tuitionStatus === 'غير مدفوع') {
    followupReasons.push(`حالة المصاريف: ${tuitionStatus}`);
  } else if (tuitionStatus === 'جزئي' && cfg.feesTreatPartialAsDelay) {
    followupReasons.push('حالة المصاريف: دفع جزئي (يُحسب كتأخير)');
  }

  if (followupReasons.length > 0) {
    return { status: 'يحتاج متابعة', reasons: followupReasons };
  }

  return {
    status: 'مستقر',
    reasons: ['الحضور ومتوسط الدرجات والمصاريف ضمن النطاق المستقر'],
  };
}

export function buildStudentAnalysisEvaluation(params: {
  student: Student;
  enrollmentCards?: EnrollmentCard[];
  registrations?: PortalRegistration[];
  sessions: ClassSession[];
  records: StudentRecord[];
  parentAlerts: ParentAlert[];
  methodology?: TeacherMethodologyConfig;
  assistantConfig?: ResolvedCenterAssistantConfig;
}): DeterministicStudentEvaluation {
  const {
    student,
    enrollmentCards = [],
    registrations = [],
    sessions,
    records,
    parentAlerts,
    methodology,
    assistantConfig,
  } = params;

  const cfg = assistantConfig || resolveAssistantConfig(null);
  const matchedCard = findMatchingEnrollmentCard(student, enrollmentCards, registrations);
  const computed = computeStudentMetrics(student.id, sessions, records, methodology);

  const hasCardData = Boolean(
    matchedCard &&
      (typeof matchedCard.attendancePercent === 'number' ||
        typeof matchedCard.totalSessions === 'number' ||
        typeof matchedCard.examAvgPercent === 'number' ||
        typeof matchedCard.homeworkPercent === 'number')
  );

  const attendancePercent =
    typeof matchedCard?.attendancePercent === 'number'
      ? matchedCard.attendancePercent
      : computed.attendancePercent;
  const attendedCount =
    typeof matchedCard?.attendedCount === 'number'
      ? matchedCard.attendedCount
      : computed.attendedCount;
  const totalSessions =
    typeof matchedCard?.totalSessions === 'number'
      ? matchedCard.totalSessions
      : computed.totalSessions;
  const homeworkPercent =
    typeof matchedCard?.homeworkPercent === 'number'
      ? matchedCard.homeworkPercent
      : computed.homeworkPercent;
  const examAvgPercent =
    typeof matchedCard?.examAvgPercent === 'number'
      ? matchedCard.examAvgPercent
      : computed.examAvgPercent;

  const { grades: recentExamGrades, trend: examTrend } = extractLastThreeExamGrades(
    student.id,
    records
  );
  const { consecutiveAbsences, recitationStatus, activityStatus } = extractLatestSessionSignals(
    student.id,
    sessions
  );

  const openAlertsCount = parentAlerts.filter(
    (a) => a.studentId === student.id && a.status !== 'تمت المتابعة'
  ).length;

  const tuitionStatus: TuitionStatus = student.tuitionStatus;
  const tuitionAmountDue = Math.max(0, Number(student.tuitionAmountDue) || 0);
  const tuitionAmountPaid = Math.max(0, Number(student.tuitionAmountPaid) || 0);

  const classification = classifyStudentDeterministicStatus({
    attendancePercent,
    examAvgPercent,
    consecutiveAbsences,
    tuitionStatus,
    assistantConfig: cfg,
  });

  const notesUsed = extractLastThreeNotes(student, records);

  return {
    status: classification.status,
    reasons: classification.reasons,
    enrollmentCard: matchedCard,
    recentExamGrades,
    notesUsed,
    metrics: {
      attendancePercent,
      attendedCount,
      totalSessions,
      homeworkPercent,
      examAvgPercent,
      consecutiveAbsences,
      recentExamsCount: recentExamGrades.length,
      examTrend,
      recitationStatus,
      activityStatus,
      tuitionStatus,
      tuitionAmountDue,
      tuitionAmountPaid,
      openAlertsCount,
      metricsSource: hasCardData ? 'enrollment_cards' : 'computed_fallback',
    },
  };
}

export function getRiskStatusStyle(status: StudentRiskStatus): {
  label: StudentRiskStatus;
  badgeClass: string;
  textClass: string;
  dotClass: string;
} {
  if (status === 'في خطر') {
    return {
      label: 'في خطر',
      badgeClass: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
      textClass: 'text-[#B91C1C]',
      dotClass: 'bg-[#B91C1C]',
    };
  }
  if (status === 'يحتاج متابعة') {
    return {
      label: 'يحتاج متابعة',
      badgeClass: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
      textClass: 'text-[#B45309]',
      dotClass: 'bg-[#D97706]',
    };
  }
  return {
    label: 'مستقر',
    badgeClass: 'bg-[#ECFDF5] text-[#0D6E52] border-[#A7F3D0]',
    textClass: 'text-[#0D6E52]',
    dotClass: 'bg-[#0D6E52]',
  };
}

export interface StudentAnalysisAiApiResponse {
  statusOneLine: string;
  strongestPoint: string;
  weakestPoint: string;
  actionSteps: string[];
}

export async function generateAndSaveStudentAnalysis(params: {
  student: Student;
  evaluation: DeterministicStudentEvaluation;
  teacherId?: string;
  ownerId: string;
}): Promise<StudentAnalysisRecord> {
  const { student, evaluation, teacherId, ownerId } = params;
  const user = auth.currentUser;
  if (!user) {
    throw new Error('يجب تسجيل الدخول كمعلم أولاً لتشغيل التحليل.');
  }

  const idToken = await user.getIdToken();
  const resp = await fetch('/api/assistant/analyze-student', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      studentName: student.fullName,
      status: evaluation.status,
      statusReasons: evaluation.reasons,
      metrics: evaluation.metrics,
      recentExamGrades: evaluation.recentExamGrades,
      notesUsed: evaluation.notesUsed,
    }),
  });

  const payload = (await resp.json().catch(() => ({}))) as Partial<StudentAnalysisAiApiResponse> & {
    error?: string;
  };

  if (!resp.ok) {
    throw new Error(payload.error || 'تعذر توليد تحليل الطالب من خدمة الذكاء الاصطناعي.');
  }

  if (
    typeof payload.statusOneLine !== 'string' ||
    typeof payload.strongestPoint !== 'string' ||
    typeof payload.weakestPoint !== 'string' ||
    !Array.isArray(payload.actionSteps) ||
    payload.actionSteps.length !== 3
  ) {
    throw new Error('استجابة التحليل غير مكتملة من الخادم، أعد المحاولة.');
  }

  const statusOneLine = payload.statusOneLine.trim().slice(0, 400);
  const strongestPoint = payload.strongestPoint.trim().slice(0, 500);
  const weakestPoint = payload.weakestPoint.trim().slice(0, 500);
  const actionSteps = payload.actionSteps.slice(0, 3).map((s) => String(s).trim().slice(0, 500));

  const analysisText = [
    `الحالة: ${statusOneLine}`,
    `أقوى نقطة: ${strongestPoint}`,
    `أضعف نقطة: ${weakestPoint}`,
    'خطوات التعامل:',
    ...actionSteps.map((st, idx) => `${idx + 1}. ${st}`),
  ]
    .join('\n')
    .slice(0, 3000);

  const docId = createDocId('anl');
  const resolvedTeacherId = (teacherId || student.teacherId || '').slice(0, 128);
  const dateStr = todayIsoDate();

  const metricsSanitized: Record<string, number | string> = {
    attendedCount: evaluation.metrics.attendedCount,
    totalSessions: evaluation.metrics.totalSessions,
    consecutiveAbsences: evaluation.metrics.consecutiveAbsences,
    recentExamsCount: evaluation.metrics.recentExamsCount,
    examTrend: evaluation.metrics.examTrend,
    recitationStatus: evaluation.metrics.recitationStatus.slice(0, 80),
    activityStatus: evaluation.metrics.activityStatus.slice(0, 80),
    tuitionStatus: evaluation.metrics.tuitionStatus,
    tuitionAmountDue: evaluation.metrics.tuitionAmountDue,
    tuitionAmountPaid: evaluation.metrics.tuitionAmountPaid,
    openAlertsCount: evaluation.metrics.openAlertsCount,
    metricsSource: evaluation.metrics.metricsSource,
  };
  if (evaluation.metrics.attendancePercent !== null) {
    metricsSanitized.attendancePercent = evaluation.metrics.attendancePercent;
  }
  if (evaluation.metrics.homeworkPercent !== null) {
    metricsSanitized.homeworkPercent = evaluation.metrics.homeworkPercent;
  }
  if (evaluation.metrics.examAvgPercent !== null) {
    metricsSanitized.examAvgPercent = evaluation.metrics.examAvgPercent;
  }

  const firestoreDoc = {
    studentId: student.id.slice(0, 128),
    studentName: student.fullName.slice(0, 120),
    teacherId: resolvedTeacherId,
    date: dateStr,
    status: evaluation.status,
    metrics: metricsSanitized,
    recentExamGrades: evaluation.recentExamGrades.slice(0, 3).map((ex) => ({
      title: ex.title.slice(0, 150),
      score: ex.score,
      maxScore: ex.maxScore,
      percent: ex.percent,
      dateLabel: ex.dateLabel.slice(0, 40),
    })),
    notesUsed: evaluation.notesUsed.slice(0, 3).map((n) => n.slice(0, 500)),
    statusOneLine,
    strongestPoint,
    weakestPoint,
    actionSteps,
    analysisText,
    ownerId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'student_analysis', docId), firestoreDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `student_analysis/${docId}`);
  }

  return {
    id: docId,
    studentId: student.id,
    studentName: student.fullName,
    teacherId: resolvedTeacherId,
    date: dateStr,
    status: evaluation.status,
    metrics: evaluation.metrics,
    recentExamGrades: evaluation.recentExamGrades,
    notesUsed: evaluation.notesUsed,
    statusOneLine,
    strongestPoint,
    weakestPoint,
    actionSteps,
    analysisText,
    ownerId,
  };
}
