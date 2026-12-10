import { doc, serverTimestamp, setDoc, writeBatch, type Timestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  CENTER_ALERT_RULE_LABELS,
  createDocId,
  FIELD_LIMITS,
  resolveTeacherAlertRules,
  type AnalysisReportRecord,
  type CenterAlertRuleType,
  type CenterPulseMetricsSnapshot,
  type CenterPulseTeacherAttendanceItem,
  type ClassGroup,
  type ClassSession,
  type EnrollmentCard,
  type MonthlyAnalysisNextMetric,
  type MonthlyAnalysisRecommendation,
  type ParentAlert,
  type PortalRegistration,
  type Student,
  type StudentRecord,
  type StudentTeacherLink,
  type TeacherProfile,
} from '../types';
import { attachAuditToBatch, type AuditActorContext } from './auditLog';
import { getLocalTodayIso, sanitizeFirestoreId, subtractIsoDays } from './absenceAlertsEngine';
import {
  buildCenterRuleAlertDocId,
  detectRuleCategoriesFromAlert,
  findOpenRuleAlert,
  scanAllRuleAlertTriggers,
  type CenterRuleAlertCandidate,
} from './teacherAutomation';

export const CENTER_ASSISTANT_LOOKBACK_DAYS = 14;
export const DEFAULT_ATTENDANCE_ALERT_THRESHOLD = 3;
export const NUMERIC_ONLY_MESSAGE_PREFIX = '[أرقام فقط] ';

function tsToIso(ts?: Timestamp): string {
  if (!ts) return '';
  try {
    if (typeof ts.toDate === 'function') {
      return ts.toDate().toISOString().slice(0, 10);
    }
  } catch {
    return '';
  }
  return '';
}

function inDateRange(dateStr: string | undefined, start: string, end: string): boolean {
  if (!dateStr) return false;
  const clean = dateStr.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  return clean >= start && clean <= end;
}

/**
 * Reads numeric absence threshold from teacher_profiles.alertRules.attendanceRule if numeric,
 * otherwise falls back strictly to 3.
 */
export function resolveAttendanceThresholdFromProfile(
  teacherId: string | undefined,
  teacherProfiles: TeacherProfile[]
): number {
  if (!teacherId) return DEFAULT_ATTENDANCE_ALERT_THRESHOLD;
  const profile = teacherProfiles.find((tp) => tp.id === teacherId);
  const rawVal = (profile?.alertRules as Record<string, unknown> | undefined)?.attendanceRule;
  if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 1) {
    return Math.round(rawVal);
  }
  if (typeof rawVal === 'string' && /^\d+$/.test(rawVal.trim())) {
    const parsed = Number(rawVal.trim());
    if (Number.isFinite(parsed) && parsed >= 1) return Math.round(parsed);
  }
  return DEFAULT_ATTENDANCE_ALERT_THRESHOLD;
}

export interface Student14DayClassSessionAbsence {
  studentId: string;
  studentName: string;
  parentPhone: string;
  groupName: string;
  teacherId: string;
  teacherName: string;
  absenceCount: number;
  dates: string[];
  latestDate: string;
  absenceReasons: string[];
  thresholdUsed: number;
}

export function compute14DayAbsencesFromClassSessions(params: {
  classSessions: ClassSession[];
  students: Student[];
  groups: ClassGroup[];
  teacherProfiles: TeacherProfile[];
  scopedTeacherId?: string | null;
}): {
  periodStart: string;
  periodEnd: string;
  rows: Student14DayClassSessionAbsence[];
} {
  const periodEnd = getLocalTodayIso();
  const periodStart = subtractIsoDays(periodEnd, CENTER_ASSISTANT_LOOKBACK_DAYS - 1);

  const studentMap = new Map(params.students.map((s) => [s.id, s]));
  const groupMap = new Map(params.groups.map((g) => [g.id, g]));
  const teacherMap = new Map(params.teacherProfiles.map((t) => [t.id, t]));

  interface RawAbsenceHit {
    studentId: string;
    studentName: string;
    parentPhone: string;
    groupName: string;
    teacherId: string;
    teacherName: string;
    date: string;
    absenceReason: string;
  }

  const hitsByStudent = new Map<string, RawAbsenceHit[]>();

  params.classSessions.forEach((sess) => {
    const sessDate = (sess.sessionDate || '').trim().slice(0, 10);
    if (!inDateRange(sessDate, periodStart, periodEnd)) return;

    sess.entries.forEach((entry) => {
      const attStr = String(entry.attendance || '').trim();
      if (attStr !== 'غاب' && attStr !== 'غايب') return;

      const st = studentMap.get(entry.studentId);
      const teacherId = (sess.teacherId || st?.teacherId || '').trim();
      if (params.scopedTeacherId && teacherId !== params.scopedTeacherId) return;

      const grp = sess.groupId ? groupMap.get(sess.groupId) : undefined;
      const groupName = (
        sess.groupName ||
        grp?.title ||
        st?.groupName ||
        'بدون جروب'
      ).trim();

      const prof = teacherId ? teacherMap.get(teacherId) : undefined;
      const teacherName = (
        sess.instructorName ||
        prof?.name ||
        grp?.teacherName ||
        'غير محدد'
      ).trim();

      const studentName = (st?.fullName || entry.studentName || '').trim();
      if (!studentName) return;

      const list = hitsByStudent.get(entry.studentId) || [];
      list.push({
        studentId: entry.studentId,
        studentName,
        parentPhone: (st?.parentPhone || '').trim(),
        groupName,
        teacherId,
        teacherName,
        date: sessDate,
        absenceReason: (entry.absenceReason || '').trim(),
      });
      hitsByStudent.set(entry.studentId, list);
    });
  });

  const rows: Student14DayClassSessionAbsence[] = [];
  hitsByStudent.forEach((hits, studentId) => {
    hits.sort((a, b) => a.date.localeCompare(b.date));
    const latest = hits[hits.length - 1];
    const thresholdUsed = resolveAttendanceThresholdFromProfile(
      latest.teacherId,
      params.teacherProfiles
    );
    const absenceReasons = Array.from(
      new Set(hits.map((h) => h.absenceReason).filter(Boolean))
    );

    rows.push({
      studentId,
      studentName: latest.studentName,
      parentPhone: latest.parentPhone,
      groupName: latest.groupName,
      teacherId: latest.teacherId,
      teacherName: latest.teacherName,
      absenceCount: hits.length,
      dates: hits.map((h) => h.date),
      latestDate: latest.date,
      absenceReasons,
      thresholdUsed,
    });
  });

  rows.sort((a, b) => b.absenceCount - a.absenceCount || b.latestDate.localeCompare(a.latestDate));
  return { periodStart, periodEnd, rows };
}

export async function requestCenterAssistantAbsenceMessage(input: {
  studentName: string;
  groupName?: string;
  teacherName?: string;
  absenceCount: number;
  dates: string[];
  absenceReasons?: string[];
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  try {
    const user = auth.currentUser;
    if (!user) {
      return { ok: false, error: 'يجب تسجيل الدخول أولاً.' };
    }
    const idToken = await user.getIdToken();
    const resp = await fetch('/api/center-assistant/absence-message', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        studentName: input.studentName,
        ...(input.groupName ? { groupName: input.groupName } : {}),
        ...(input.teacherName ? { teacherName: input.teacherName } : {}),
        absenceCount: input.absenceCount,
        dates: input.dates,
        ...(input.absenceReasons && input.absenceReasons.length > 0
          ? { absenceReasons: input.absenceReasons }
          : {}),
      }),
    });
    const payload = (await resp.json().catch(() => ({}))) as { message?: string; error?: string };
    if (!resp.ok || !payload.message?.trim()) {
      return {
        ok: false,
        error: payload.error || 'تعذر توليد رسالة الغياب عبر الذكاء الاصطناعي.',
      };
    }
    return { ok: true, message: payload.message.trim() };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'فشل الاتصال بالخادم.',
    };
  }
}

export interface CenterAssistantAlertsSyncResult {
  createdCount: number;
  skippedExistingOpenCount: number;
  aiFailedCount: number;
  createdByRule: Record<CenterAlertRuleType, number>;
}

export function isOpenAbsenceParentAlertInPeriod(
  alert: ParentAlert,
  studentId: string,
  periodStart: string,
  periodEnd: string
): boolean {
  if (alert.studentId !== studentId) return false;
  if (alert.status !== 'جديد' && alert.status !== 'تم الإرسال') return false;
  if (!(alert.title || '').includes('غياب')) return false;
  const createdDate = tsToIso(alert.createdAt);
  if (!createdDate) return true;
  return inDateRange(createdDate, periodStart, periodEnd);
}

export function evaluateAllCenterAssistantRuleAlerts(params: {
  students: Student[];
  classSessions: ClassSession[];
  records: StudentRecord[];
  groups: ClassGroup[];
  parentAlerts: ParentAlert[];
  teacherProfiles: TeacherProfile[];
  scopedTeacherId?: string | null;
}): {
  periodStart: string;
  periodEnd: string;
  absences14d: Student14DayClassSessionAbsence[];
  candidates: CenterRuleAlertCandidate[];
} {
  const {
    students,
    classSessions,
    records,
    groups,
    parentAlerts,
    teacherProfiles,
    scopedTeacherId,
  } = params;

  const absence14dResult = compute14DayAbsencesFromClassSessions({
    classSessions,
    students,
    groups,
    teacherProfiles,
    scopedTeacherId,
  });

  const ruleCandidates = scanAllRuleAlertTriggers({
    students,
    sessions: classSessions,
    records,
    alerts: parentAlerts,
    teacherProfiles,
    scopedTeacherId: scopedTeacherId || undefined,
  });

  const studentMap = new Map(students.map((s) => [s.id, s]));
  const profileMap = new Map(teacherProfiles.map((p) => [p.id, p]));
  const absence14dMap = new Map(absence14dResult.rows.map((r) => [r.studentId, r]));

  const mergedByKey = new Map<string, CenterRuleAlertCandidate>();

  for (const cand of ruleCandidates) {
    if (cand.ruleType === 'attendance') {
      const abs14 = absence14dMap.get(cand.studentId);
      if (abs14 && abs14.absenceCount >= abs14.thresholdUsed) {
        mergedByKey.set(cand.candidateKey, {
          ...cand,
          priority: abs14.absenceCount >= 5 ? 'عاجل' : cand.priority,
          reasonSummary: `غياب ${abs14.absenceCount} مرات خلال آخر 14 يوم (آخرها ${abs14.latestDate})${
            abs14.absenceReasons.length > 0 ? ` — ${abs14.absenceReasons.join(' · ')}` : ''
          }`,
          sourceDate: abs14.latestDate,
          title: `تنبيه غياب (${abs14.absenceCount} حصص · آخر غياب ${abs14.latestDate}) · ${abs14.groupName}`.slice(
            0,
            FIELD_LIMITS.titleMax
          ),
        });
        continue;
      }
    }
    mergedByKey.set(cand.candidateKey, cand);
  }

  // Also ensure students meeting the 14-day absence threshold are added if attendanceRule is not 'off'
  for (const abs14 of absence14dResult.rows) {
    if (abs14.absenceCount < abs14.thresholdUsed) continue;
    const candKey = `${abs14.studentId}__attendance`;
    if (mergedByKey.has(candKey)) continue;

    const st = studentMap.get(abs14.studentId);
    const resolvedTid = scopedTeacherId || abs14.teacherId || st?.teacherId || '';
    const profile = resolvedTid ? profileMap.get(resolvedTid) : undefined;
    const rules = resolveTeacherAlertRules(profile?.alertRules);
    if (rules.attendanceRule === 'off') continue;

    const existingOpenAlert = findOpenRuleAlert(parentAlerts, abs14.studentId, 'attendance') || null;
    mergedByKey.set(candKey, {
      candidateKey: candKey,
      ruleType: 'attendance',
      studentId: abs14.studentId,
      studentName: abs14.studentName,
      parentPhone: (abs14.parentPhone || st?.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax),
      gradeLevel: st?.gradeLevel || '',
      groupName: abs14.groupName,
      teacherId: resolvedTid,
      priority: abs14.absenceCount >= 5 ? 'عاجل' : 'مهم',
      reasonSummary: `غياب ${abs14.absenceCount} مرات خلال آخر 14 يوم (آخرها ${abs14.latestDate})`,
      sourceDate: abs14.latestDate,
      sourceLabel: abs14.groupName,
      title: `تنبيه غياب (${abs14.absenceCount} حصص · آخر غياب ${abs14.latestDate}) · ${abs14.groupName}`.slice(
        0,
        FIELD_LIMITS.titleMax
      ),
      message: `${NUMERIC_ONLY_MESSAGE_PREFIX}غياب ${abs14.absenceCount} مرات خلال آخر 14 يوم (${abs14.dates.join('، ')})`.slice(
        0,
        FIELD_LIMITS.alertMessageMax
      ),
      existingOpenAlert,
    });
  }

  return {
    periodStart: absence14dResult.periodStart,
    periodEnd: absence14dResult.periodEnd,
    absences14d: absence14dResult.rows,
    candidates: Array.from(mergedByKey.values()),
  };
}

export async function reconcileAllRuleParentAlerts(params: {
  candidates: CenterRuleAlertCandidate[];
  absences14d: Student14DayClassSessionAbsence[];
  existingParentAlerts: ParentAlert[];
  ownerId: string;
  auditActor?: AuditActorContext;
}): Promise<CenterAssistantAlertsSyncResult> {
  const { candidates, absences14d, existingParentAlerts, ownerId, auditActor } = params;

  const createdByRule: Record<CenterAlertRuleType, number> = {
    attendance: 0,
    exam: 0,
    recitation: 0,
    homework: 0,
    activity: 0,
    fees: 0,
  };

  let createdCount = 0;
  let skippedExistingOpenCount = 0;
  let aiFailedCount = 0;

  if (candidates.length === 0) {
    return { createdCount, skippedExistingOpenCount, aiFailedCount, createdByRule };
  }

  const abs14Map = new Map(absences14d.map((a) => [a.studentId, a]));
  const inBatchOpenKeys = new Set<string>();
  let batch = writeBatch(db);
  let batchOps = 0;

  for (const cand of candidates) {
    const batchKey = `${cand.studentId}__${cand.ruleType}`;
    const alreadyOpen =
      inBatchOpenKeys.has(batchKey) ||
      Boolean(cand.existingOpenAlert) ||
      Boolean(findOpenRuleAlert(existingParentAlerts, cand.studentId, cand.ruleType));

    if (alreadyOpen) {
      skippedExistingOpenCount += 1;
      continue;
    }

    let finalMessage = cand.message;

    // Enrich 14-day attendance alerts via server-side Gemini when >= threshold, with graceful fallback
    if (cand.ruleType === 'attendance') {
      const abs14 = abs14Map.get(cand.studentId);
      if (abs14 && abs14.absenceCount >= abs14.thresholdUsed) {
        const aiRes = await requestCenterAssistantAbsenceMessage({
          studentName: abs14.studentName,
          groupName: abs14.groupName,
          teacherName: abs14.teacherName,
          absenceCount: abs14.absenceCount,
          dates: abs14.dates,
          absenceReasons: abs14.absenceReasons,
        });
        if (aiRes.ok) {
          finalMessage = aiRes.message;
        } else {
          aiFailedCount += 1;
          finalMessage = `${NUMERIC_ONLY_MESSAGE_PREFIX}غياب ${abs14.absenceCount} مرات خلال آخر 14 يوم (${abs14.dates.join('، ')})`;
        }
      }
    }

    const alertId = sanitizeFirestoreId(
      buildCenterRuleAlertDocId(cand.ruleType, cand.studentId, cand.sourceDate)
    );

    batch.set(doc(db, 'parent_alerts', alertId), {
      studentId: cand.studentId.slice(0, 128),
      studentName: cand.studentName.slice(0, 120),
      ...(cand.parentPhone ? { parentPhone: cand.parentPhone.slice(0, 32) } : {}),
      title: cand.title.slice(0, FIELD_LIMITS.titleMax),
      message: finalMessage.slice(0, FIELD_LIMITS.alertMessageMax),
      priority: cand.priority,
      status: 'جديد',
      teacherId: cand.teacherId.slice(0, 128),
      ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    attachAuditToBatch(batch, auditActor, {
      action: 'alert_create',
      targetType: 'parent_alert',
      targetId: alertId,
      targetName: cand.studentName,
      teacherId: cand.teacherId,
      summary: `إنشاء تنبيه ${CENTER_ALERT_RULE_LABELS[cand.ruleType]} (${cand.reasonSummary}) للطالب ${cand.studentName}`,
    });

    inBatchOpenKeys.add(batchKey);
    batchOps += 2;
    createdCount += 1;
    createdByRule[cand.ruleType] += 1;

    if (batchOps >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      batchOps = 0;
    }
  }

  if (batchOps > 0) {
    await batch.commit();
  }

  return { createdCount, skippedExistingOpenCount, aiFailedCount, createdByRule };
}

export { detectRuleCategoriesFromAlert };

export async function reconcileParentAbsenceAlerts(params: {
  candidates: Student14DayClassSessionAbsence[];
  existingParentAlerts: ParentAlert[];
  periodStart: string;
  periodEnd: string;
  ownerId: string;
  auditActor?: AuditActorContext;
}): Promise<CenterAssistantAlertsSyncResult> {
  const { candidates, existingParentAlerts, periodStart, periodEnd, ownerId, auditActor } = params;

  const overThreshold = candidates.filter((c) => c.absenceCount >= c.thresholdUsed);
  let createdCount = 0;
  let skippedExistingOpenCount = 0;
  let aiFailedCount = 0;
  const emptyByRule: Record<CenterAlertRuleType, number> = {
    attendance: 0,
    exam: 0,
    recitation: 0,
    homework: 0,
    activity: 0,
    fees: 0,
  };

  if (overThreshold.length === 0) {
    return { createdCount, skippedExistingOpenCount, aiFailedCount, createdByRule: emptyByRule };
  }

  let batch = writeBatch(db);
  let batchOps = 0;

  for (const cand of overThreshold) {
    const hasOpen = existingParentAlerts.some((a) =>
      isOpenAbsenceParentAlertInPeriod(a, cand.studentId, periodStart, periodEnd)
    );
    if (hasOpen) {
      skippedExistingOpenCount += 1;
      continue;
    }

    const aiRes = await requestCenterAssistantAbsenceMessage({
      studentName: cand.studentName,
      groupName: cand.groupName,
      teacherName: cand.teacherName,
      absenceCount: cand.absenceCount,
      dates: cand.dates,
      absenceReasons: cand.absenceReasons,
    });

    if (!aiRes.ok) {
      aiFailedCount += 1;
    }

    const alertId = sanitizeFirestoreId(createDocId('pa'));
    const priority = cand.absenceCount >= 5 ? 'عاجل' : 'مهم';
    const title = `تنبيه غياب (${cand.absenceCount} حصص · آخر غياب ${cand.latestDate}) · ${cand.groupName}`.slice(
      0,
      160
    );
    const message = (
      aiRes.ok
        ? aiRes.message
        : `${NUMERIC_ONLY_MESSAGE_PREFIX}غياب ${cand.absenceCount} مرات خلال آخر 14 يوم (${cand.dates.join('، ')})`
    ).slice(0, 1200);

    batch.set(doc(db, 'parent_alerts', alertId), {
      studentId: cand.studentId,
      studentName: cand.studentName.slice(0, 120),
      ...(cand.parentPhone ? { parentPhone: cand.parentPhone.slice(0, 32) } : {}),
      title,
      message,
      priority,
      status: 'جديد',
      teacherId: cand.teacherId.slice(0, 128),
      ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    attachAuditToBatch(batch, auditActor, {
      action: 'alert_create',
      targetType: 'parent_alert',
      targetId: alertId,
      targetName: cand.studentName,
      teacherId: cand.teacherId,
      summary: `إنشاء تنبيه غياب (${cand.absenceCount} مرات في ${cand.groupName}) للطالب ${cand.studentName}`,
    });

    batchOps += 2;
    createdCount += 1;

    if (batchOps >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      batchOps = 0;
    }
  }

  if (batchOps > 0) {
    await batch.commit();
  }

  return {
    createdCount,
    skippedExistingOpenCount,
    aiFailedCount,
    createdByRule: { ...emptyByRule, attendance: createdCount },
  };
}

export interface CenterPulseComputedPayload {
  periodStart: string;
  periodEnd: string;
  prevPeriodStart: string;
  prevPeriodEnd: string;
  currentMetrics: CenterPulseMetricsSnapshot;
  previousMetrics: CenterPulseMetricsSnapshot;
  teacherAttendanceBreakdown: CenterPulseTeacherAttendanceItem[];
}

export function computeCenterPulse30DayComparison(params: {
  enrollmentCards: EnrollmentCard[];
  registrations: PortalRegistration[];
  studentLinks: StudentTeacherLink[];
  students: Student[];
  classSessions: ClassSession[];
  teacherProfiles: TeacherProfile[];
}): CenterPulseComputedPayload {
  const periodEnd = getLocalTodayIso();
  const periodStart = subtractIsoDays(periodEnd, 29);
  const prevPeriodEnd = subtractIsoDays(periodStart, 1);
  const prevPeriodStart = subtractIsoDays(prevPeriodEnd, 29);

  const computeWindow = (start: string, end: string): CenterPulseMetricsSnapshot => {
    // 1. enrollment_cards: attendancePercent, attendedCount, totalSessions, homeworkPercent, examAvgPercent
    const cardsInWindow = params.enrollmentCards.filter((card) => {
      const d = tsToIso(card.reportUpdatedAt) || tsToIso(card.submittedAt);
      return inDateRange(d, start, end);
    });

    let attendedCount = 0;
    let totalSessions = 0;
    const attPercents: number[] = [];
    const hwPercents: number[] = [];
    const examPercents: number[] = [];

    cardsInWindow.forEach((c) => {
      if (typeof c.attendedCount === 'number' && Number.isFinite(c.attendedCount)) {
        attendedCount += c.attendedCount;
      }
      if (typeof c.totalSessions === 'number' && Number.isFinite(c.totalSessions)) {
        totalSessions += c.totalSessions;
      }
      if (typeof c.attendancePercent === 'number' && Number.isFinite(c.attendancePercent)) {
        attPercents.push(c.attendancePercent);
      }
      if (typeof c.homeworkPercent === 'number' && Number.isFinite(c.homeworkPercent)) {
        hwPercents.push(c.homeworkPercent);
      }
      if (typeof c.examAvgPercent === 'number' && Number.isFinite(c.examAvgPercent)) {
        examPercents.push(c.examAvgPercent);
      }
    });

    const attendancePercent =
      totalSessions > 0
        ? Math.min(100, Math.round((attendedCount / totalSessions) * 100))
        : attPercents.length > 0
        ? Math.round(attPercents.reduce((s, v) => s + v, 0) / attPercents.length)
        : 0;
    const homeworkPercent =
      hwPercents.length > 0
        ? Math.round(hwPercents.reduce((s, v) => s + v, 0) / hwPercents.length)
        : 0;
    const examAvgPercent =
      examPercents.length > 0
        ? Math.round(examPercents.reduce((s, v) => s + v, 0) / examPercents.length)
        : 0;

    // 2. portal_registrations count
    const newRegistrationsCount = params.registrations.filter((r) =>
      inDateRange(tsToIso(r.submittedAt), start, end)
    ).length;

    // 3. student_teacher where status === 'منسحب'
    const droppedSet = new Set<string>();
    params.studentLinks.forEach((l) => {
      if (String(l.status || '').trim() !== 'منسحب') return;
      const d = tsToIso(l.updatedAt) || tsToIso(l.createdAt);
      if (inDateRange(d, start, end)) {
        droppedSet.add(l.studentId);
      }
    });

    // 4. students.tuitionAmountDue & tuitionAmountPaid
    const studentsInWindow = params.students.filter((st) => {
      const d = tsToIso(st.updatedAt) || tsToIso(st.createdAt) || (st.dayOneRecordedDate || '').slice(0, 10);
      return inDateRange(d, start, end);
    });
    const tuitionAmountDue = Math.round(
      studentsInWindow.reduce((sum, st) => sum + (Number(st.tuitionAmountDue) || 0), 0)
    );
    const tuitionAmountPaid = Math.round(
      studentsInWindow.reduce((sum, st) => sum + (Number(st.tuitionAmountPaid) || 0), 0)
    );
    const collectionPercent =
      tuitionAmountDue > 0
        ? Math.min(200, Math.round((tuitionAmountPaid / tuitionAmountDue) * 100))
        : 0;

    // 5. class_sessions count in window
    const sessionsCount = params.classSessions.filter((cs) =>
      inDateRange(cs.sessionDate, start, end)
    ).length;

    return {
      attendancePercent,
      attendedCount,
      totalSessions,
      homeworkPercent,
      examAvgPercent,
      newRegistrationsCount,
      droppedLinksCount: droppedSet.size,
      tuitionAmountDue,
      tuitionAmountPaid,
      collectionPercent,
      cardsCount: cardsInWindow.length,
      sessionsCount,
    };
  };

  const currentMetrics = computeWindow(periodStart, periodEnd);
  const previousMetrics = computeWindow(prevPeriodStart, prevPeriodEnd);

  // Per-teacher average attendance from class_sessions in current 30d vs prev 30d
  const teacherAgg = new Map<
    string,
    {
      teacherId: string;
      teacherName: string;
      subject: string;
      curPresent: number;
      curTotal: number;
      curSessions: number;
      prevPresent: number;
      prevTotal: number;
    }
  >();

  params.teacherProfiles.forEach((tp) => {
    if (!tp.isVisible) return;
    teacherAgg.set(tp.id, {
      teacherId: tp.id,
      teacherName: tp.name,
      subject: tp.subject,
      curPresent: 0,
      curTotal: 0,
      curSessions: 0,
      prevPresent: 0,
      prevTotal: 0,
    });
  });

  params.classSessions.forEach((sess) => {
    const tid = (sess.teacherId || '').trim();
    if (!tid) return;
    const isCur = inDateRange(sess.sessionDate, periodStart, periodEnd);
    const isPrev = inDateRange(sess.sessionDate, prevPeriodStart, prevPeriodEnd);
    if (!isCur && !isPrev) return;

    const existing = teacherAgg.get(tid) || {
      teacherId: tid,
      teacherName: sess.instructorName || tid,
      subject: 'غير محدد',
      curPresent: 0,
      curTotal: 0,
      curSessions: 0,
      prevPresent: 0,
      prevTotal: 0,
    };

    if (isCur) existing.curSessions += 1;
    sess.entries.forEach((e) => {
      const att = String(e.attendance || '').trim();
      const isPresent = att === 'حضر' || att === 'حاضر';
      if (isCur) {
        existing.curTotal += 1;
        if (isPresent) existing.curPresent += 1;
      } else if (isPrev) {
        existing.prevTotal += 1;
        if (isPresent) existing.prevPresent += 1;
      }
    });

    teacherAgg.set(tid, existing);
  });

  const teacherAttendanceBreakdown: CenterPulseTeacherAttendanceItem[] = Array.from(
    teacherAgg.values()
  ).map((t) => ({
    teacherId: t.teacherId,
    teacherName: t.teacherName,
    subject: t.subject,
    attendancePercent: t.curTotal > 0 ? Math.round((t.curPresent / t.curTotal) * 100) : 0,
    prevAttendancePercent: t.prevTotal > 0 ? Math.round((t.prevPresent / t.prevTotal) * 100) : 0,
    sessionsCount: t.curSessions,
  }));

  return {
    periodStart,
    periodEnd,
    prevPeriodStart,
    prevPeriodEnd,
    currentMetrics,
    previousMetrics,
    teacherAttendanceBreakdown,
  };
}

export async function runAndSaveCenterPulseReport(params: {
  pulse: CenterPulseComputedPayload;
  ownerId: string;
}): Promise<AnalysisReportRecord> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('يجب تسجيل الدخول كمدير لتشغيل نبض السنتر.');
  }
  const idToken = await user.getIdToken();
  const resp = await fetch('/api/center-assistant/pulse', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      periodStart: params.pulse.periodStart,
      periodEnd: params.pulse.periodEnd,
      prevPeriodStart: params.pulse.prevPeriodStart,
      prevPeriodEnd: params.pulse.prevPeriodEnd,
      currentMetrics: params.pulse.currentMetrics,
      previousMetrics: params.pulse.previousMetrics,
      teacherAttendanceBreakdown: params.pulse.teacherAttendanceBreakdown.slice(0, 40),
    }),
  });

  const payload = (await resp.json().catch(() => ({}))) as {
    error?: string;
    changesSummary?: string;
    probableCause?: string;
    confidenceLevel?: 'عالي' | 'متوسط' | 'ضعيف';
    insufficientData?: boolean;
    recommendations?: MonthlyAnalysisRecommendation[];
    nextMonthMetric?: MonthlyAnalysisNextMetric;
  };

  if (!resp.ok || !payload.changesSummary || !Array.isArray(payload.recommendations)) {
    throw new Error(
      payload.error || 'تعذر تحليل نبض السنتر عبر الخادم. تأكد من مفتاح GEMINI_API_KEY.'
    );
  }

  const reportId = sanitizeFirestoreId(createDocId('rep'));
  const reportDate = getLocalTodayIso();

  const docData = {
    id: reportId,
    reportDate,
    periodStart: params.pulse.periodStart,
    periodEnd: params.pulse.periodEnd,
    prevPeriodStart: params.pulse.prevPeriodStart,
    prevPeriodEnd: params.pulse.prevPeriodEnd,
    currentMetrics: params.pulse.currentMetrics,
    previousMetrics: params.pulse.previousMetrics,
    teacherAttendanceBreakdown: params.pulse.teacherAttendanceBreakdown.slice(0, 40),
    changesSummary: payload.changesSummary.slice(0, 2500),
    probableCause: (payload.probableCause || 'البيانات غير كافية.').slice(0, 2000),
    confidenceLevel:
      payload.confidenceLevel === 'عالي' ||
      payload.confidenceLevel === 'متوسط' ||
      payload.confidenceLevel === 'ضعيف'
        ? payload.confidenceLevel
        : 'ضعيف',
    insufficientData: Boolean(payload.insufficientData),
    recommendations: payload.recommendations.slice(0, 3),
    nextMonthMetric: payload.nextMonthMetric || {
      metricKey: 'attendancePercent',
      metricLabel: 'نسبة الحضور العامة',
      targetValue: `${params.pulse.currentMetrics.attendancePercent}%`,
      rationale: 'متابعة المؤشر الرئيسي للسنتر.',
    },
    ownerId: params.ownerId,
    createdAt: serverTimestamp(),
  };

  await setDoc(doc(db, 'analysis_reports', reportId), docData);

  return {
    ...docData,
    createdAt: undefined,
  };
}
