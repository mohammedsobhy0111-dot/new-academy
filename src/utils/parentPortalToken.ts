import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import {
  computeGroupTotalFee,
  computeStudentMetrics,
  matchesSubjectFilter,
  type ClassGroup,
  type ClassSession,
  type EnrollmentCard,
  type ParentAlert,
  type Student,
  type StudentRecord,
  type TeacherProfile,
} from '../types';
import { attachAuditToBatch, type AuditActorContext } from './auditLog';
import { buildPortalUrl } from './portalUrls';
import {
  compileMonthlyParentReportPayload,
  findMonthlyReportStateRecord,
  getActiveMonthYearForStudent,
  parseMonthlyReportTeacherState,
  serializeMonthlyReportForCard,
} from './monthlyParentReport';

/**
 * Generates an unguessable 160-bit cryptographically random token safe as a Firestore document ID.
 */
export function generateParentPortalToken(): string {
  const bytes = new Uint8Array(20);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `pt_${hex}`;
}

export function buildParentPortalUrl(token: string): string {
  return buildPortalUrl({ parent: token });
}

export interface LiveExamItemSummary {
  title: string;
  percent: number;
  scoreLabel?: string;
  dateLabel: string;
}

export interface LiveFeeItemSummary {
  name: string;
  amount: number;
}

export function serializeRecentExamsSummary(exams: LiveExamItemSummary[]): string {
  try {
    return JSON.stringify(exams.slice(0, 6)).slice(0, 1200);
  } catch {
    return '[]';
  }
}

export function parseRecentExamsSummary(raw?: string): LiveExamItemSummary[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.title === 'string' && typeof item.percent === 'number')
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function serializeFeeItemsSummary(
  group?: Pick<ClassGroup, 'monthlyFee' | 'extraFeeItems'> | null
): string {
  if (!group) return '';
  const items: LiveFeeItemSummary[] = [];
  if (typeof group.monthlyFee === 'number' && group.monthlyFee > 0) {
    items.push({ name: 'المصروفات الأساسية للمجموعة', amount: Math.round(group.monthlyFee) });
  }
  if (Array.isArray(group.extraFeeItems)) {
    group.extraFeeItems.forEach((extra) => {
      if (extra?.name && Number.isFinite(Number(extra.amount))) {
        items.push({
          name: String(extra.name).slice(0, 80),
          amount: Math.max(0, Math.round(Number(extra.amount))),
        });
      }
    });
  }
  if (items.length === 0) return '';
  try {
    return JSON.stringify(items.slice(0, 15)).slice(0, 800);
  } catch {
    return '';
  }
}

export function parseFeeItemsSummary(raw?: string): LiveFeeItemSummary[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.name === 'string' && typeof item.amount === 'number')
      .slice(0, 15);
  } catch {
    return [];
  }
}

export function buildLiveParentCardFields(params: {
  student: Student;
  token: string;
  sessions: ClassSession[];
  records: StudentRecord[];
  groups?: ClassGroup[];
  teacherProfiles?: TeacherProfile[];
  parentAlerts?: ParentAlert[];
  skipRecentAlertSync?: boolean;
}): Record<string, unknown> {
  const {
    student,
    token,
    sessions,
    records,
    groups = [],
    teacherProfiles = [],
    parentAlerts = [],
    skipRecentAlertSync = false,
  } = params;

  const matchedGroup =
    groups.find(
      (g) =>
        (student.primaryGroupId && g.id === student.primaryGroupId) ||
        (g.title === student.groupName && (!student.teacherId || g.teacherId === student.teacherId))
    ) || null;

  const teacherObj =
    teacherProfiles.find((tp) => tp.id === (student.teacherId || matchedGroup?.teacherId)) || null;
  const resolvedTeacherId = (student.teacherId || teacherObj?.id || matchedGroup?.teacherId || '').slice(0, 128);
  const resolvedTeacherName = (teacherObj?.name || matchedGroup?.teacherName || 'معلم السنتر').slice(0, 120);
  const resolvedSubject = (teacherObj?.subject || matchedGroup?.subject || 'المتابعة الدراسية').slice(0, 120);

  const scopedSessions = sessions.filter((sess) => {
    if (resolvedTeacherId && sess.teacherId) return sess.teacherId === resolvedTeacherId;
    if (resolvedTeacherName && sess.instructorName?.includes(resolvedTeacherName)) return true;
    if (resolvedSubject && matchesSubjectFilter(sess.title, resolvedSubject)) return true;
    return !resolvedTeacherId;
  });

  const scopedRecords = records.filter((rec) => {
    if (resolvedTeacherId && rec.teacherId) return rec.teacherId === resolvedTeacherId;
    return !resolvedTeacherId;
  });

  const metrics = computeStudentMetrics(student.id, scopedSessions, scopedRecords);

  const recentExamsSummary = serializeRecentExamsSummary(
    metrics.recentExams.map((ex) => ({
      title: ex.title.slice(0, 80),
      percent: ex.percent,
      scoreLabel: ex.maxScore ? `${ex.score}/${ex.maxScore}` : undefined,
      dateLabel: ex.dateLabel.slice(0, 20),
    }))
  );

  const groupComputedFee = matchedGroup ? computeGroupTotalFee(matchedGroup) : 0;
  const monthlyDue = Math.max(
    0,
    Number(student.tuitionAmountDue) || groupComputedFee || 0
  );
  const monthlyPaid = Math.max(0, Number(student.tuitionAmountPaid) || 0);
  const feeItemsSummary = serializeFeeItemsSummary(matchedGroup);

  const matchingAlerts = skipRecentAlertSync
    ? []
    : parentAlerts
        .filter((a) => a.studentId === student.id && (!resolvedTeacherId || !a.teacherId || a.teacherId === resolvedTeacherId))
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : Date.now();
          const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : Date.now();
          return tb - ta;
        });

  const latestAlert = matchingAlerts[0];
  const latestExam = metrics.recentExams[0];

  const payload: Record<string, unknown> = {
    roleType: 'parent',
    displayLabel: student.fullName.slice(0, 120),
    gradeLevel: (student.gradeLevel || 'عام').slice(0, 80),
    subjectName: resolvedSubject,
    teacherId: resolvedTeacherId,
    teacherName: resolvedTeacherName,
    status: 'مسجل بالسنتر',
    studentId: student.id.slice(0, 128),
    studentCode: (student.studentCode || '').slice(0, 32),
    groupName: (matchedGroup?.title || student.groupName || '').slice(0, 100),
    academicStatus: student.academicStatus,
    tuitionStatus: student.tuitionStatus,
    monthlyDue,
    monthlyPaid,
    totalSessions: metrics.totalSessions,
    attendedCount: metrics.attendedCount,
    absentCount: metrics.absentCount,
    parentPortalToken: token.slice(0, 128),
    recentExamsSummary,
    reportUpdatedAt: serverTimestamp(),
  };

  if (feeItemsSummary) {
    payload.feeItemsSummary = feeItemsSummary;
  }
  if (typeof metrics.overallLevelPercent === 'number') {
    payload.overallLevelPercent = metrics.overallLevelPercent;
  }
  if (typeof metrics.attendancePercent === 'number') {
    payload.attendancePercent = metrics.attendancePercent;
  }
  if (typeof metrics.homeworkPercent === 'number') {
    payload.homeworkPercent = metrics.homeworkPercent;
  }
  if (typeof metrics.recitationPercent === 'number') {
    payload.recitationPercent = metrics.recitationPercent;
  }
  if (typeof metrics.activityPercent === 'number') {
    payload.activityPercent = metrics.activityPercent;
  }
  if (typeof metrics.examAvgPercent === 'number') {
    payload.examAvgPercent = metrics.examAvgPercent;
  }
  if (latestExam) {
    payload.latestExamTitle = latestExam.title.slice(0, 160);
    payload.latestExamPercent = latestExam.percent;
    payload.latestExamDate = latestExam.dateLabel.slice(0, 40);
  }
  if (student.generalNote && student.generalNote.trim()) {
    payload.teacherFeedbackNote = student.generalNote.trim().slice(0, 500);
  } else if (student.attendanceNote && student.attendanceNote.trim()) {
    payload.teacherFeedbackNote = student.attendanceNote.trim().slice(0, 500);
  }
  if (latestAlert && !skipRecentAlertSync) {
    payload.recentAlertTitle = latestAlert.title.slice(0, 160);
    payload.recentAlertMessage = latestAlert.message.slice(0, 1200);
    payload.recentAlertPriority = latestAlert.priority;
    payload.recentAlertDate = new Date().toISOString().slice(0, 10);
  }

  // Compile live monthly parent report for the active month (honoring locked snapshots and "تم" approval gate)
  const activePeriod = getActiveMonthYearForStudent(student.id, scopedSessions, scopedRecords);
  const stateRecord = findMonthlyReportStateRecord(
    records,
    student.id,
    activePeriod.year,
    activePeriod.monthNumber
  );
  const mm = String(activePeriod.monthNumber).padStart(2, '0');
  const savedState = parseMonthlyReportTeacherState(
    stateRecord,
    `${activePeriod.year}-${mm}`,
    `${activePeriod.monthName} ${activePeriod.year}`
  );
  const monthlyPayload = compileMonthlyParentReportPayload({
    student,
    sessions: scopedSessions,
    records: scopedRecords,
    year: activePeriod.year,
    monthNumber: activePeriod.monthNumber,
    monthName: activePeriod.monthName,
    teacher: teacherObj,
    savedState,
    forParentOutput: true,
  });

  payload.monthlyReportJson = serializeMonthlyReportForCard(monthlyPayload);
  payload.reportMonthLabel = monthlyPayload.monthLabel.slice(0, 60);
  payload.isReportLocked = Boolean(savedState.isLocked);

  return payload;
}

export async function ensureStudentParentPortalToken(params: {
  student: Student;
  sessions: ClassSession[];
  records: StudentRecord[];
  groups?: ClassGroup[];
  teacherProfiles?: TeacherProfile[];
  parentAlerts?: ParentAlert[];
  skipRecentAlertSync?: boolean;
  auditActor?: AuditActorContext;
}): Promise<{ token: string; url: string; createdNew: boolean }> {
  const { student } = params;
  const existingToken = (student.parentPortalToken || '').trim();
  const token = existingToken || generateParentPortalToken();
  const cardRef = doc(db, 'enrollment_cards', token);
  const existingCardSnap = await getDoc(cardRef).catch(() => null);
  const cardPayload = buildLiveParentCardFields({
    ...params,
    token,
  });

  const batch = writeBatch(db);
  if (!existingToken) {
    batch.update(doc(db, 'students', student.id), {
      parentPortalToken: token,
      updatedAt: serverTimestamp(),
    });
  }

  if (existingCardSnap && existingCardSnap.exists()) {
    const prevSubmittedAt = (existingCardSnap.data() as EnrollmentCard).submittedAt;
    batch.update(cardRef, {
      ...cardPayload,
      submittedAt: prevSubmittedAt || serverTimestamp(),
    });
  } else {
    batch.set(cardRef, {
      ...cardPayload,
      submittedAt: serverTimestamp(),
    });
  }

  if (!existingToken) {
    attachAuditToBatch(batch, params.auditActor, {
      action: 'student_update',
      targetType: 'student',
      targetId: student.id,
      targetName: student.fullName,
      teacherId: student.teacherId || '',
      summary: `توليد رابط بوابة ولي الأمر للطالب ${student.fullName}`,
    });
  }

  await batch.commit();
  return {
    token,
    url: buildParentPortalUrl(token),
    createdNew: !existingToken,
  };
}

export async function regenerateStudentParentPortalToken(params: {
  student: Student;
  sessions: ClassSession[];
  records: StudentRecord[];
  groups?: ClassGroup[];
  teacherProfiles?: TeacherProfile[];
  parentAlerts?: ParentAlert[];
  skipRecentAlertSync?: boolean;
  auditActor?: AuditActorContext;
}): Promise<{ token: string; url: string; previousToken: string }> {
  const { student } = params;
  const previousToken = (student.parentPortalToken || '').trim();
  const newToken = generateParentPortalToken();
  const cardPayload = buildLiveParentCardFields({
    ...params,
    token: newToken,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), {
    parentPortalToken: newToken,
    updatedAt: serverTimestamp(),
  });

  if (previousToken) {
    const oldRef = doc(db, 'enrollment_cards', previousToken);
    const oldSnap = await getDoc(oldRef).catch(() => null);
    if (oldSnap && oldSnap.exists()) {
      batch.delete(oldRef);
    }
  }

  batch.set(doc(db, 'enrollment_cards', newToken), {
    ...cardPayload,
    submittedAt: serverTimestamp(),
  });

  attachAuditToBatch(batch, params.auditActor, {
    action: 'student_update',
    targetType: 'student',
    targetId: student.id,
    targetName: student.fullName,
    teacherId: student.teacherId || '',
    summary: `إعادة توليد رابط ولي الأمر وإيقاف الرابط السابق للطالب ${student.fullName}`,
  });

  await batch.commit();
  return {
    token: newToken,
    url: buildParentPortalUrl(newToken),
    previousToken,
  };
}
