import { doc, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  createDocId,
  todayIsoDate,
  type CenterRule,
  type CenterRuleEvaluationItem,
  type CenterRuleMetric,
  type ClassSession,
  type MonthlyAnalysisNextMetric,
  type MonthlyAnalysisRecommendation,
  type MonthlyCenterAnalysis,
  type MonthlyMetricsSnapshot,
  type NormalizedAttendance,
  type NormalizedSession,
  type Student,
  type StudentRecord,
  type StudentTeacherLink,
  type TeacherProfile,
  type TeacherSessionsBreakdownItem,
} from '../types';

export interface CenterPeriodDatasetInput {
  students: Student[];
  records: StudentRecord[];
  classSessions: ClassSession[];
  normalizedSessions: NormalizedSession[];
  normalizedAttendance: NormalizedAttendance[];
  studentLinks: StudentTeacherLink[];
  teacherProfiles: TeacherProfile[];
}

export interface ComputedPeriodResult {
  startDate: string;
  endDate: string;
  metrics: MonthlyMetricsSnapshot;
  teacherBreakdown: TeacherSessionsBreakdownItem[];
}

function timestampToIsoDate(ts?: Timestamp): string {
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

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const base = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return isoDate;
  base.setDate(base.getDate() + deltaDays);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthKey(): string {
  return todayIsoDate().slice(0, 7);
}

export function getPreviousMonthKey(monthKey: string): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  let year = Number(match[1]);
  let month = Number(match[2]) - 1;
  if (month <= 0) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function formatMonthKeyArabic(monthKey: string): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  const year = match[1];
  const monthIdx = Number(match[2]);
  const months = [
    '',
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
  return `${months[monthIdx] || match[2]} ${year}`;
}

export function getMonthDateBounds(monthKey: string): { startDate: string; endDate: string } {
  return {
    startDate: `${monthKey}-01`,
    endDate: `${monthKey}-31`,
  };
}

export function getWeekDateBounds(isPrevious = false): { startDate: string; endDate: string } {
  const today = todayIsoDate();
  if (isPrevious) {
    return {
      startDate: shiftIsoDays(today, -13),
      endDate: shiftIsoDays(today, -7),
    };
  }
  return {
    startDate: shiftIsoDays(today, -6),
    endDate: today,
  };
}

function inDateRange(dateStr: string | undefined, startDate: string, endDate: string): boolean {
  if (!dateStr) return false;
  const clean = dateStr.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  return clean >= startDate && clean <= endDate;
}

export function computeCenterMetricsForRange(
  input: CenterPeriodDatasetInput,
  startDate: string,
  endDate: string
): ComputedPeriodResult {
  const cancelledSessionIds = new Set<string>();
  const normSessionDateById = new Map<string, string>();
  const normSessionById = new Map<string, NormalizedSession>();

  input.normalizedSessions.forEach((ns) => {
    normSessionById.set(ns.id, ns);
    if (ns.date) normSessionDateById.set(ns.id, ns.date.slice(0, 10));
    if (ns.status === 'ملغاة' || ns.status === 'cancelled') {
      cancelledSessionIds.add(ns.id);
    }
  });

  // 1. Attendance & Absences (deduplicated per session_id + student_id)
  const seenAttendanceKeys = new Set<string>();
  let totalAttRecords = 0;
  let presentCount = 0;
  let absenceCount = 0;

  input.normalizedAttendance.forEach((att) => {
    if (cancelledSessionIds.has(att.session_id)) return;
    const sessDate = (att.date || normSessionDateById.get(att.session_id) || '').slice(0, 10);
    if (!inDateRange(sessDate, startDate, endDate)) return;
    const key = `${att.session_id}::${att.student_id}`;
    if (seenAttendanceKeys.has(key)) return;
    seenAttendanceKeys.add(key);

    totalAttRecords += 1;
    if (att.status === 'حاضر' || att.status === 'متأخر') {
      presentCount += 1;
    } else if (att.status === 'غايب') {
      absenceCount += 1;
    }
  });

  input.classSessions.forEach((cs) => {
    if (cancelledSessionIds.has(cs.id)) return;
    const sessDate = (cs.sessionDate || '').slice(0, 10);
    if (!inDateRange(sessDate, startDate, endDate)) return;

    cs.entries.forEach((entry) => {
      const key = `${cs.id}::${entry.studentId}`;
      if (seenAttendanceKeys.has(key)) return;
      seenAttendanceKeys.add(key);

      totalAttRecords += 1;
      if (entry.attendance === 'حضر') {
        presentCount += 1;
      } else if (entry.attendance === 'غاب') {
        absenceCount += 1;
      }
    });
  });

  const attendanceRate =
    totalAttRecords > 0 ? Math.round((presentCount / totalAttRecords) * 100) : 0;

  // 2. Monthly Revenue (from student_records tuition_payment + unlogged session tuition payments)
  let monthlyRevenue = 0;
  let revenueRecordsCount = 0;
  const recordedTuitionFingerprints = new Set<string>();

  input.records.forEach((rec) => {
    if (rec.recordType !== 'tuition_payment') return;
    const dateStr = (rec.dateLabel || timestampToIsoDate(rec.createdAt)).slice(0, 10);
    if (!inDateRange(dateStr, startDate, endDate)) return;
    const amount = Number(rec.amount) || 0;
    if (amount <= 0) return;
    monthlyRevenue += amount;
    revenueRecordsCount += 1;
    recordedTuitionFingerprints.add(`${rec.studentId}::${dateStr}::${Math.round(amount)}`);
  });

  input.classSessions.forEach((cs) => {
    if (cancelledSessionIds.has(cs.id)) return;
    const dateStr = (cs.sessionDate || '').slice(0, 10);
    if (!inDateRange(dateStr, startDate, endDate)) return;
    cs.entries.forEach((entry) => {
      const paid = Number(entry.tuitionPaidAmount) || 0;
      if (paid <= 0) return;
      const fp = `${entry.studentId}::${dateStr}::${Math.round(paid)}`;
      if (recordedTuitionFingerprints.has(fp)) return;
      recordedTuitionFingerprints.add(fp);
      monthlyRevenue += paid;
      revenueRecordsCount += 1;
    });
  });

  // 3. New students created/registered in range
  let newStudentsCount = 0;
  input.students.forEach((st) => {
    const createdDate = timestampToIsoDate(st.createdAt) || (st.dayOneRecordedDate || '').slice(0, 10);
    if (inDateRange(createdDate, startDate, endDate)) {
      newStudentsCount += 1;
    }
  });

  // 4. Dropped students (status منسحب or متوقف updated/created in range)
  const droppedStudentIds = new Set<string>();
  input.studentLinks.forEach((link) => {
    const statusStr = String(link.status || '');
    if (statusStr !== 'منسحب' && statusStr !== 'متوقف') return;
    const refDate = timestampToIsoDate(link.updatedAt) || timestampToIsoDate(link.createdAt);
    if (inDateRange(refDate, startDate, endDate)) {
      droppedStudentIds.add(link.studentId);
    }
  });

  // 5. Teacher sessions count & average sessions per teacher
  const activeSessionIdsByTeacher = new Map<string, Set<string>>();
  const seenSessions = new Set<string>();

  const registerSession = (sessionId: string, teacherId: string | undefined) => {
    if (!sessionId || seenSessions.has(sessionId)) return;
    seenSessions.add(sessionId);
    const tid = (teacherId || 'unassigned').trim() || 'unassigned';
    const set = activeSessionIdsByTeacher.get(tid) || new Set<string>();
    set.add(sessionId);
    activeSessionIdsByTeacher.set(tid, set);
  };

  input.classSessions.forEach((cs) => {
    if (cancelledSessionIds.has(cs.id)) return;
    if (!inDateRange(cs.sessionDate, startDate, endDate)) return;
    registerSession(cs.id, cs.teacherId);
  });

  input.normalizedSessions.forEach((ns) => {
    if (cancelledSessionIds.has(ns.id)) return;
    if (!inDateRange(ns.date, startDate, endDate)) return;
    registerSession(ns.id, ns.teacher_id);
  });

  const teacherBreakdown: TeacherSessionsBreakdownItem[] = [];
  const profileMap = new Map(input.teacherProfiles.map((tp) => [tp.id, tp]));

  input.teacherProfiles.forEach((tp) => {
    const count = activeSessionIdsByTeacher.get(tp.id)?.size || 0;
    if (tp.isVisible || count > 0) {
      teacherBreakdown.push({
        teacherId: tp.id,
        teacherName: tp.name,
        subject: tp.subject,
        sessionsCount: count,
      });
    }
  });

  activeSessionIdsByTeacher.forEach((sessSet, tid) => {
    if (!profileMap.has(tid) && tid !== 'unassigned') {
      teacherBreakdown.push({
        teacherId: tid,
        teacherName: tid,
        subject: 'غير محدد',
        sessionsCount: sessSet.size,
      });
    }
  });

  const totalSessionsCount = seenSessions.size;
  const activeTeachersCount = Math.max(
    teacherBreakdown.length,
    input.teacherProfiles.filter((t) => t.isVisible).length
  );
  const teacherAvgSessions =
    activeTeachersCount > 0
      ? Number((totalSessionsCount / activeTeachersCount).toFixed(1))
      : 0;

  return {
    startDate,
    endDate,
    metrics: {
      attendanceRate,
      absenceCount,
      monthlyRevenue: Math.round(monthlyRevenue),
      newStudentsCount,
      droppedStudentsCount: droppedStudentIds.size,
      teacherAvgSessions,
      totalSessionsCount,
      activeTeachersCount,
      attendanceRecordsCount: totalAttRecords,
      revenueRecordsCount,
    },
    teacherBreakdown,
  };
}

export function extractRuleMetricValue(
  metrics: MonthlyMetricsSnapshot,
  metric: CenterRuleMetric
): number {
  switch (metric) {
    case 'attendance_rate':
      return metrics.attendanceRate;
    case 'absence_count':
      return metrics.absenceCount;
    case 'monthly_revenue':
      return metrics.monthlyRevenue;
    case 'new_students':
      return metrics.newStudentsCount;
    case 'dropped_students':
      return metrics.droppedStudentsCount;
    case 'teacher_avg_sessions':
      return metrics.teacherAvgSessions;
  }
}

export function evaluateRuleCondition(
  rule: CenterRule,
  currentValue: number,
  previousValue: number
): boolean {
  if (rule.operator === 'gt') {
    return currentValue > rule.threshold;
  }
  if (rule.operator === 'lt') {
    return currentValue < rule.threshold;
  }
  // drop_pct: percentage drop relative to previousValue
  if (previousValue <= 0) return false;
  const dropPercent = ((previousValue - currentValue) / previousValue) * 100;
  return dropPercent >= rule.threshold;
}

export function evaluateAllCenterRules(
  rules: CenterRule[],
  input: CenterPeriodDatasetInput,
  anchorMonthKey: string
): CenterRuleEvaluationItem[] {
  const prevMonthKey = getPreviousMonthKey(anchorMonthKey);
  const curMonthBounds = getMonthDateBounds(anchorMonthKey);
  const prevMonthBounds = getMonthDateBounds(prevMonthKey);
  const curWeekBounds = getWeekDateBounds(false);
  const prevWeekBounds = getWeekDateBounds(true);

  const curMonth = computeCenterMetricsForRange(
    input,
    curMonthBounds.startDate,
    curMonthBounds.endDate
  );
  const prevMonth = computeCenterMetricsForRange(
    input,
    prevMonthBounds.startDate,
    prevMonthBounds.endDate
  );
  const curWeek = computeCenterMetricsForRange(
    input,
    curWeekBounds.startDate,
    curWeekBounds.endDate
  );
  const prevWeek = computeCenterMetricsForRange(
    input,
    prevWeekBounds.startDate,
    prevWeekBounds.endDate
  );

  return rules.map((rule) => {
    const curMetrics = rule.period === 'week' ? curWeek.metrics : curMonth.metrics;
    const prevMetrics = rule.period === 'week' ? prevWeek.metrics : prevMonth.metrics;
    const currentValue = extractRuleMetricValue(curMetrics, rule.metric);
    const previousValue = extractRuleMetricValue(prevMetrics, rule.metric);
    const triggered = rule.is_active
      ? evaluateRuleCondition(rule, currentValue, previousValue)
      : false;

    return {
      ruleId: rule.id,
      name: rule.name,
      metric: rule.metric,
      operator: rule.operator,
      threshold: rule.threshold,
      period: rule.period,
      severity: rule.severity,
      currentValue,
      previousValue,
      triggered,
    };
  });
}

export async function runAndSaveMonthlyAnalysis(params: {
  monthKey: string;
  dataset: CenterPeriodDatasetInput;
  rules: CenterRule[];
  ownerId: string;
}): Promise<MonthlyCenterAnalysis> {
  const { monthKey, dataset, rules, ownerId } = params;
  const prevMonthKey = getPreviousMonthKey(monthKey);

  const curBounds = getMonthDateBounds(monthKey);
  const prevBounds = getMonthDateBounds(prevMonthKey);

  const curComputed = computeCenterMetricsForRange(dataset, curBounds.startDate, curBounds.endDate);
  const prevComputed = computeCenterMetricsForRange(
    dataset,
    prevBounds.startDate,
    prevBounds.endDate
  );

  const activeRules = rules.filter((r) => r.is_active);
  const rulesSnapshot = evaluateAllCenterRules(activeRules, dataset, monthKey);

  const user = auth.currentUser;
  if (!user) {
    throw new Error('يجب تسجيل الدخول كمدير لتشغيل التحليل الشهري.');
  }

  const idToken = await user.getIdToken();
  const resp = await fetch('/api/assistant/analyze-month', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      monthKey,
      prevMonthKey,
      currentMetrics: curComputed.metrics,
      previousMetrics: prevComputed.metrics,
      teacherBreakdown: curComputed.teacherBreakdown.slice(0, 40),
      rulesEvaluation: rulesSnapshot.slice(0, 50),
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
      payload.error || 'تعذر إتمام التحليل الشهري عبر الخادم. تأكد من مفتاح GEMINI_API_KEY.'
    );
  }

  const analysisId = createDocId('man');
  const analysisDate = todayIsoDate();

  const docData = {
    id: analysisId,
    month_key: monthKey,
    prev_month_key: prevMonthKey,
    analysis_date: analysisDate,
    current_metrics: curComputed.metrics,
    previous_metrics: prevComputed.metrics,
    teacher_breakdown: curComputed.teacherBreakdown.slice(0, 40),
    rules_snapshot: rulesSnapshot.slice(0, 50),
    changes_summary: payload.changesSummary.slice(0, 2500),
    probable_cause: (payload.probableCause || 'البيانات غير كافية.').slice(0, 2000),
    confidence_level:
      payload.confidenceLevel === 'عالي' ||
      payload.confidenceLevel === 'متوسط' ||
      payload.confidenceLevel === 'ضعيف'
        ? payload.confidenceLevel
        : 'ضعيف',
    insufficient_data: Boolean(payload.insufficientData),
    recommendations: payload.recommendations.slice(0, 3),
    next_month_metric: payload.nextMonthMetric || {
      metricKey: 'attendance_rate',
      metricLabel: 'نسبة الحضور',
      targetValue: `${curComputed.metrics.attendanceRate}%`,
      rationale: 'متابعة المؤشر الأساسي للسنتر.',
    },
    ai_status: 'ok',
    owner_id: ownerId,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
  };

  await setDoc(doc(db, 'monthly_analyses', analysisId), docData);

  return {
    ...docData,
    created_at: undefined,
    updated_at: undefined,
  };
}
