import {
  doc,
  serverTimestamp,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  createDocId,
  type AbsenceAlert,
  type AbsenceAlertLifecycleStatus,
  type ClassGroup,
  type ClassSession,
  type NormalizedAttendance,
  type NormalizedAttendanceStatus,
  type NormalizedSession,
  type ResolvedCenterAssistantConfig,
  type SessionAttendanceStatus,
  type Student,
  type TeacherProfile,
} from '../types';
import {
  ASSISTANT_CONFIG_DEFAULTS,
  renderAssistantTemplate,
  resolveAssistantConfig,
} from './assistantConfig';

export const ABSENCE_LOOKBACK_DAYS = ASSISTANT_CONFIG_DEFAULTS.absencePeriodDays;
export const ABSENCE_ALERT_THRESHOLD = ASSISTANT_CONFIG_DEFAULTS.absenceThreshold;

export function sanitizeFirestoreId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned || createDocId('doc');
}

export function buildNormalizedAttendanceDocId(sessionId: string, studentId: string): string {
  return sanitizeFirestoreId(`att_${sessionId}_${studentId}`);
}

export function mapClassAttendanceToNormalized(
  status: SessionAttendanceStatus
): NormalizedAttendanceStatus {
  const s = String(status || '').trim();
  if (s === 'غاب' || s === 'غايب') return 'غايب';
  return 'حاضر';
}

export function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function subtractIsoDays(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() - days);
  return dt.toISOString().slice(0, 10);
}

export function get14DayPeriodWindow(
  referenceDate?: string,
  lookbackDays?: number
): {
  periodStart: string;
  periodEnd: string;
} {
  const days = Math.max(1, Math.round(lookbackDays ?? ASSISTANT_CONFIG_DEFAULTS.absencePeriodDays));
  const periodEnd = referenceDate || getLocalTodayIso();
  const periodStart = subtractIsoDays(periodEnd, days - 1);
  return { periodStart, periodEnd };
}

export function attachNormalizedSessionToBatch(
  batch: WriteBatch,
  params: {
    sessionId: string;
    groupId: string;
    groupName?: string;
    gradeLevel?: string;
    title?: string;
    teacherId: string;
    date: string;
    entries: Array<{
      studentId: string;
      studentName: string;
      attendance: SessionAttendanceStatus;
    }>;
    existingNormalizedSessionIds?: Set<string>;
    existingNormalizedAttendanceIds?: Set<string>;
    ownerId: string;
  }
): void {
  const {
    sessionId,
    groupId,
    groupName,
    gradeLevel,
    title,
    teacherId,
    date,
    entries,
    existingNormalizedSessionIds,
    existingNormalizedAttendanceIds,
    ownerId,
  } = params;

  const cleanSessionId = sanitizeFirestoreId(sessionId);
  const sessionRef = doc(db, 'sessions', cleanSessionId);
  const cleanGroupId = (groupId || '').trim().slice(0, 128);
  const cleanTeacherId = (teacherId || '').trim().slice(0, 128);
  const cleanDate = (date || getLocalTodayIso()).trim().slice(0, 40);

  if (existingNormalizedSessionIds?.has(cleanSessionId)) {
    batch.update(sessionRef, {
      group_id: cleanGroupId,
      date: cleanDate,
      status: 'مكتملة',
      title: (title || '').trim().slice(0, 160),
      group_name: (groupName || '').trim().slice(0, 100),
      grade_level: (gradeLevel || '').trim().slice(0, 80),
      updated_at: serverTimestamp(),
    });
  } else {
    batch.set(sessionRef, {
      id: cleanSessionId,
      group_id: cleanGroupId,
      teacher_id: cleanTeacherId,
      date: cleanDate,
      status: 'مكتملة',
      title: (title || '').trim().slice(0, 160),
      group_name: (groupName || '').trim().slice(0, 100),
      grade_level: (gradeLevel || '').trim().slice(0, 80),
      owner_id: ownerId,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  }

  entries.forEach((entry) => {
    const cleanStudentId = sanitizeFirestoreId(entry.studentId);
    const attId = buildNormalizedAttendanceDocId(cleanSessionId, cleanStudentId);
    const attRef = doc(db, 'attendance', attId);
    const normStatus = mapClassAttendanceToNormalized(entry.attendance);

    if (existingNormalizedAttendanceIds?.has(attId)) {
      batch.update(attRef, {
        status: normStatus,
        group_id: cleanGroupId,
        date: cleanDate,
        student_name: (entry.studentName || '').trim().slice(0, 120),
        updated_at: serverTimestamp(),
      });
    } else {
      batch.set(attRef, {
        id: attId,
        session_id: cleanSessionId,
        student_id: cleanStudentId,
        status: normStatus,
        teacher_id: cleanTeacherId,
        group_id: cleanGroupId,
        date: cleanDate,
        student_name: (entry.studentName || '').trim().slice(0, 120),
        owner_id: ownerId,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
  });
}

export interface Student14DayAbsenceSummary {
  studentId: string;
  studentName: string;
  groupId: string;
  groupName: string;
  teacherId: string;
  teacherName: string;
  absenceCount: number;
  dates: string[];
  latestDate: string;
}

export function compute14DayStudentAbsences(params: {
  normalizedSessions: NormalizedSession[];
  normalizedAttendance: NormalizedAttendance[];
  classSessions: ClassSession[];
  students: Student[];
  groups: ClassGroup[];
  teacherProfiles: TeacherProfile[];
  periodStart: string;
  periodEnd: string;
}): {
  summaries: Student14DayAbsenceSummary[];
  sessionsNeedingBackfill: ClassSession[];
} {
  const {
    normalizedSessions,
    normalizedAttendance,
    classSessions,
    students,
    groups,
    teacherProfiles,
    periodStart,
    periodEnd,
  } = params;

  const studentMap = new Map(students.map((s) => [s.id, s]));
  const groupMap = new Map(groups.map((g) => [g.id, g]));
  const teacherMap = new Map(teacherProfiles.map((tp) => [tp.id, tp]));

  const inPeriod = (dateStr?: string): boolean => {
    if (!dateStr) return false;
    const clean = dateStr.trim().slice(0, 10);
    return clean >= periodStart && clean <= periodEnd;
  };

  const sessionMap = new Map(normalizedSessions.map((s) => [s.id, s]));
  const normalizedAttendanceIdSet = new Set(normalizedAttendance.map((a) => a.id));

  interface AbsenceEvent {
    key: string;
    studentId: string;
    studentName: string;
    date: string;
    groupId: string;
    groupName: string;
    teacherId: string;
    teacherName: string;
  }

  const eventsByKey = new Map<string, AbsenceEvent>();

  const resolveMetadata = (opts: {
    studentId: string;
    fallbackStudentName?: string;
    rawGroupId?: string;
    rawGroupName?: string;
    rawTeacherId?: string;
    rawTeacherName?: string;
  }) => {
    const st = studentMap.get(opts.studentId);
    const groupId = (opts.rawGroupId || st?.primaryGroupId || '').trim();
    const grp = groupId ? groupMap.get(groupId) : undefined;
    const groupName = (
      opts.rawGroupName ||
      grp?.title ||
      st?.groupName ||
      ''
    ).trim();
    const teacherId = (opts.rawTeacherId || grp?.teacherId || st?.teacherId || '').trim();
    const prof = teacherId ? teacherMap.get(teacherId) : undefined;
    const teacherName = (
      opts.rawTeacherName ||
      prof?.name ||
      grp?.teacherName ||
      ''
    ).trim();
    const studentName = (st?.fullName || opts.fallbackStudentName || '').trim();
    return { studentName, groupId, groupName, teacherId, teacherName };
  };

  // 1. Read directly from normalized sessions + attendance tables
  normalizedAttendance.forEach((att) => {
    if (att.status !== 'غايب') return;
    const sess = sessionMap.get(att.session_id);
    if (sess && (sess.status === 'ملغاة' || sess.status === 'cancelled')) {
      return;
    }
    const eventDate = (sess?.date || att.date || '').trim().slice(0, 10);
    if (!inPeriod(eventDate)) return;

    const meta = resolveMetadata({
      studentId: att.student_id,
      fallbackStudentName: att.student_name,
      rawGroupId: sess?.group_id || att.group_id,
      rawGroupName: sess?.group_name,
      rawTeacherId: sess?.teacher_id || att.teacher_id,
    });
    if (!meta.studentName) return;

    const key = `${att.session_id}::${att.student_id}`;
    eventsByKey.set(key, {
      key,
      studentId: att.student_id,
      studentName: meta.studentName,
      date: eventDate,
      groupId: meta.groupId,
      groupName: meta.groupName,
      teacherId: meta.teacherId,
      teacherName: meta.teacherName,
    });
  });

  // 2. Also inspect class_sessions in the 14-day window (for compatibility & backfill)
  const sessionsNeedingBackfill: ClassSession[] = [];
  classSessions.forEach((cs) => {
    if (!inPeriod(cs.sessionDate)) return;
    const cleanSessId = sanitizeFirestoreId(cs.id);
    const hasSessDoc = sessionMap.has(cleanSessId);
    let missingAnyAtt = false;

    cs.entries.forEach((entry) => {
      const attId = buildNormalizedAttendanceDocId(cleanSessId, sanitizeFirestoreId(entry.studentId));
      if (!normalizedAttendanceIdSet.has(attId)) {
        missingAnyAtt = true;
      }
      const attStr = String(entry.attendance || '').trim();
      if (attStr !== 'غاب' && attStr !== 'غايب') return;

      const key = `${cleanSessId}::${entry.studentId}`;
      if (eventsByKey.has(key)) return;

      const meta = resolveMetadata({
        studentId: entry.studentId,
        fallbackStudentName: entry.studentName,
        rawGroupId: cs.groupId,
        rawGroupName: cs.groupName,
        rawTeacherId: cs.teacherId,
        rawTeacherName: cs.instructorName,
      });
      if (!meta.studentName) return;

      eventsByKey.set(key, {
        key,
        studentId: entry.studentId,
        studentName: meta.studentName,
        date: cs.sessionDate.trim().slice(0, 10),
        groupId: meta.groupId,
        groupName: meta.groupName,
        teacherId: meta.teacherId,
        teacherName: meta.teacherName,
      });
    });

    if ((!hasSessDoc || missingAnyAtt) && cs.entries.length > 0) {
      sessionsNeedingBackfill.push(cs);
    }
  });

  // 3. Aggregate per student
  const grouped = new Map<string, AbsenceEvent[]>();
  eventsByKey.forEach((ev) => {
    const arr = grouped.get(ev.studentId) || [];
    arr.push(ev);
    grouped.set(ev.studentId, arr);
  });

  const summaries: Student14DayAbsenceSummary[] = [];
  grouped.forEach((events, studentId) => {
    events.sort((a, b) => a.date.localeCompare(b.date));
    const latest = events[events.length - 1];
    summaries.push({
      studentId,
      studentName: latest.studentName,
      groupId: latest.groupId,
      groupName: latest.groupName,
      teacherId: latest.teacherId,
      teacherName: latest.teacherName,
      absenceCount: events.length,
      dates: events.map((e) => e.date),
      latestDate: latest.date,
    });
  });

  summaries.sort((a, b) => b.absenceCount - a.absenceCount || b.latestDate.localeCompare(a.latestDate));
  return { summaries, sessionsNeedingBackfill };
}

export async function requestAbsenceMessageFromServer(input: {
  studentName: string;
  groupName?: string;
  teacherName?: string;
  absenceCount: number;
  dates: string[];
}): Promise<{ ok: true; message: string } | { ok: false; message: ''; error: string }> {
  try {
    const user = auth.currentUser;
    if (!user) {
      return { ok: false, message: '', error: 'جلسة الدخول غير متاحة.' };
    }
    const idToken = await user.getIdToken();
    const resp = await fetch('/api/alerts/absence-message', {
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
      }),
    });

    if (!resp.ok) {
      const payload = (await resp.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        message: '',
        error: payload.error || 'تعذر توليد رسالة الذكاء الاصطناعي حالياً.',
      };
    }

    const data = (await resp.json()) as { message?: string };
    const cleanMsg = typeof data.message === 'string' ? data.message.trim() : '';
    if (!cleanMsg) {
      return { ok: false, message: '', error: 'لم ترجع رسالة نصية صالحة.' };
    }
    return { ok: true, message: cleanMsg };
  } catch (err) {
    return {
      ok: false,
      message: '',
      error: err instanceof Error ? err.message : 'فشل الاتصال بالخادم لتوليد الرسالة.',
    };
  }
}

export interface ReconcileAlertsResult {
  createdCount: number;
  updatedCount: number;
  backfilledSessionsCount: number;
  aiFailedCount: number;
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function computeStudentConsecutiveAbsencesMap(
  classSessions: ClassSession[],
  normalizedAttendance: NormalizedAttendance[],
  normalizedSessions: NormalizedSession[]
): Map<string, number> {
  const sessionDateById = new Map(normalizedSessions.map((s) => [s.id, s.date || '']));
  const timelineByStudent = new Map<string, Array<{ date: string; absent: boolean }>>();

  normalizedAttendance.forEach((att) => {
    const dt = (att.date || sessionDateById.get(att.session_id) || '').trim().slice(0, 10);
    if (!dt) return;
    const list = timelineByStudent.get(att.student_id) || [];
    list.push({ date: dt, absent: att.status === 'غايب' });
    timelineByStudent.set(att.student_id, list);
  });

  classSessions.forEach((cs) => {
    const dt = (cs.sessionDate || '').trim().slice(0, 10);
    if (!dt) return;
    cs.entries.forEach((entry) => {
      const list = timelineByStudent.get(entry.studentId) || [];
      const attStr = String(entry.attendance || '').trim();
      const alreadyAtDate = list.some((x) => x.date === dt);
      if (!alreadyAtDate) {
        list.push({ date: dt, absent: attStr === 'غاب' || attStr === 'غايب' });
        timelineByStudent.set(entry.studentId, list);
      }
    });
  });

  const result = new Map<string, number>();
  timelineByStudent.forEach((events, sid) => {
    events.sort((a, b) => b.date.localeCompare(a.date));
    let streak = 0;
    for (const ev of events) {
      if (ev.absent) streak += 1;
      else break;
    }
    result.set(sid, streak);
  });
  return result;
}

export async function reconcile14DayAbsenceAlerts(params: {
  normalizedSessions: NormalizedSession[];
  normalizedAttendance: NormalizedAttendance[];
  classSessions: ClassSession[];
  existingAlerts: AbsenceAlert[];
  students: Student[];
  groups: ClassGroup[];
  teacherProfiles: TeacherProfile[];
  scopedTeacherId?: string | null;
  assistantConfig?: ResolvedCenterAssistantConfig;
  ownerId: string;
}): Promise<ReconcileAlertsResult> {
  const {
    normalizedSessions,
    normalizedAttendance,
    classSessions,
    existingAlerts,
    students,
    groups,
    teacherProfiles,
    scopedTeacherId,
    assistantConfig,
    ownerId,
  } = params;

  const cfg = assistantConfig || resolveAssistantConfig(null);
  if (!cfg.enableAttendanceAlerts) {
    return {
      createdCount: 0,
      updatedCount: 0,
      backfilledSessionsCount: 0,
      aiFailedCount: 0,
    };
  }

  const { periodStart, periodEnd } = get14DayPeriodWindow(undefined, cfg.absencePeriodDays);
  const { summaries, sessionsNeedingBackfill } = compute14DayStudentAbsences({
    normalizedSessions,
    normalizedAttendance,
    classSessions,
    students,
    groups,
    teacherProfiles,
    periodStart,
    periodEnd,
  });

  // 1. Backfill normalized sessions & attendance tables for period class_sessions
  let backfilledSessionsCount = 0;
  if (sessionsNeedingBackfill.length > 0) {
    const existingSessIds = new Set(normalizedSessions.map((s) => s.id));
    const existingAttIds = new Set(normalizedAttendance.map((a) => a.id));
    let batch = writeBatch(db);
    let ops = 0;

    for (const cs of sessionsNeedingBackfill) {
      const neededOps = 1 + cs.entries.length;
      if (ops > 0 && ops + neededOps > 420) {
        await batch.commit();
        batch = writeBatch(db);
        ops = 0;
      }
      attachNormalizedSessionToBatch(batch, {
        sessionId: cs.id,
        groupId: cs.groupId || cs.groupName || '',
        groupName: cs.groupName || '',
        gradeLevel: cs.gradeLevel || '',
        title: cs.title || '',
        teacherId: cs.teacherId || scopedTeacherId || '',
        date: cs.sessionDate,
        entries: cs.entries,
        existingNormalizedSessionIds: existingSessIds,
        existingNormalizedAttendanceIds: existingAttIds,
        ownerId,
      });
      ops += neededOps;
      backfilledSessionsCount += 1;
    }

    if (ops > 0) {
      await batch.commit();
    }
  }

  const consecutiveMap = cfg.consecutiveAbsenceAlertEnabled
    ? computeStudentConsecutiveAbsencesMap(classSessions, normalizedAttendance, normalizedSessions)
    : new Map<string, number>();

  // 2. Reconcile students matching threshold OR consecutive absences rule
  const candidates = summaries.filter((s) => {
    const streak = consecutiveMap.get(s.studentId) || 0;
    const meetsCount = s.absenceCount >= cfg.absenceThreshold;
    const meetsStreak =
      cfg.consecutiveAbsenceAlertEnabled && streak >= cfg.consecutiveAbsenceThreshold;
    if (!meetsCount && !meetsStreak) return false;
    if (scopedTeacherId && s.teacherId && s.teacherId !== scopedTeacherId) return false;
    return true;
  });

  let createdCount = 0;
  let updatedCount = 0;
  let aiFailedCount = 0;

  if (candidates.length === 0) {
    return { createdCount, updatedCount, backfilledSessionsCount, aiFailedCount };
  }

  const studentGradeMap = new Map(students.map((st) => [st.id, st.gradeLevel]));

  const buildAlertMessage = async (
    cand: Student14DayAbsenceSummary
  ): Promise<{ message: string; aiStatus: string }> => {
    if (cfg.messageMode === 'template') {
      return {
        message: renderAssistantTemplate(cfg.messageTemplate, {
          studentName: cand.studentName,
          count: cand.absenceCount,
          ruleTitle: 'الغياب',
          groupName: cand.groupName,
          teacherName: cand.teacherName,
          periodDays: cfg.absencePeriodDays,
          dates: cand.dates,
          threshold: cfg.absenceThreshold,
          gradeLevel: studentGradeMap.get(cand.studentId) || '',
        }),
        aiStatus: 'ok',
      };
    }

    const aiRes = await requestAbsenceMessageFromServer({
      studentName: cand.studentName,
      groupName: cand.groupName,
      teacherName: cand.teacherName,
      absenceCount: cand.absenceCount,
      dates: cand.dates,
    });
    if (aiRes.ok) {
      return { message: aiRes.message, aiStatus: 'ok' };
    }
    aiFailedCount += 1;
    return { message: '', aiStatus: 'failed' };
  };

  const writeOperations: Array<
    | {
        kind: 'create';
        alertId: string;
        data: Record<string, unknown>;
      }
    | {
        kind: 'update';
        alertId: string;
        data: Record<string, unknown>;
      }
  > = [];

  for (const cand of candidates) {
    const studentAlerts = existingAlerts.filter(
      (a) =>
        a.student_id === cand.studentId &&
        (a.type === 'absence' || a.type === 'غياب')
    );

    const openAlert = studentAlerts.find(
      (a) => a.status === 'جديد' || a.status === 'تم التواصل'
    );

    const resolvedTeacherId = (cand.teacherId || scopedTeacherId || '').trim().slice(0, 128);
    const resolvedGroupId = (cand.groupId || '').trim().slice(0, 128);

    if (openAlert) {
      // Never create a duplicate open alert for the same student; update the existing open alert only if changed
      const datesChanged = !sameStringArray(openAlert.dates || [], cand.dates);
      const countChanged = openAlert.absence_count !== cand.absenceCount;
      const metaChanged =
        (openAlert.group_id || '') !== resolvedGroupId ||
        (openAlert.group_name || '') !== cand.groupName ||
        (openAlert.student_name || '') !== cand.studentName ||
        (openAlert.teacher_name || '') !== cand.teacherName ||
        (openAlert.period_end || '') !== periodEnd;

      if (!datesChanged && !countChanged && !metaChanged) {
        continue;
      }

      let nextMessage = openAlert.message || '';
      let nextAiStatus = openAlert.ai_status || (nextMessage ? 'ok' : 'failed');

      if (datesChanged || countChanged || cfg.messageMode === 'template') {
        const built = await buildAlertMessage(cand);
        nextMessage = built.message;
        nextAiStatus = built.aiStatus;
      }

      writeOperations.push({
        kind: 'update',
        alertId: openAlert.id,
        data: {
          group_id: resolvedGroupId,
          absence_count: cand.absenceCount,
          dates: cand.dates.slice(0, 60),
          message: nextMessage.slice(0, 1500),
          status: openAlert.status,
          teacher_id: resolvedTeacherId,
          student_name: cand.studentName.slice(0, 120),
          group_name: cand.groupName.slice(0, 100),
          teacher_name: cand.teacherName.slice(0, 120),
          period_start: periodStart,
          period_end: periodEnd,
          ai_status: nextAiStatus,
          updated_at: serverTimestamp(),
        },
      });
      updatedCount += 1;
      continue;
    }

    // No open alert exists. If a closed alert exists for the exact same dates in the same period, do not recreate.
    const samePeriodClosed = studentAlerts.find(
      (a) =>
        a.status === 'مقفول' &&
        sameStringArray(a.dates || [], cand.dates)
    );
    if (samePeriodClosed) {
      continue;
    }

    const built = await buildAlertMessage(cand);

    const alertId = sanitizeFirestoreId(createDocId('alert'));
    writeOperations.push({
      kind: 'create',
      alertId,
      data: {
        id: alertId,
        student_id: cand.studentId,
        group_id: resolvedGroupId,
        type: 'absence',
        absence_count: cand.absenceCount,
        dates: cand.dates.slice(0, 60),
        message: built.message.slice(0, 1500),
        status: 'جديد' as AbsenceAlertLifecycleStatus,
        teacher_id: resolvedTeacherId,
        student_name: cand.studentName.slice(0, 120),
        group_name: cand.groupName.slice(0, 100),
        teacher_name: cand.teacherName.slice(0, 120),
        period_start: periodStart,
        period_end: periodEnd,
        ai_status: built.aiStatus,
        owner_id: ownerId,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      },
    });
    createdCount += 1;
  }

  if (writeOperations.length > 0) {
    let batch = writeBatch(db);
    let count = 0;
    for (const op of writeOperations) {
      const ref = doc(db, 'alerts', op.alertId);
      if (op.kind === 'create') {
        batch.set(ref, op.data);
      } else {
        batch.update(ref, op.data);
      }
      count += 1;
      if (count >= 400) {
        await batch.commit();
        batch = writeBatch(db);
        count = 0;
      }
    }
    if (count > 0) {
      await batch.commit();
    }
  }

  return {
    createdCount,
    updatedCount,
    backfilledSessionsCount,
    aiFailedCount,
  };
}
