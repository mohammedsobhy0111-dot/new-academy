import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import {
  CALENDAR_MONTH_NAME_TO_NUMBER,
  computeStudentMonthlyMetrics,
  FIELD_LIMITS,
  todayIsoDate,
  type AlertPriority,
  type ClassSession,
  type ParentAlert,
  type Student,
  type StudentMonthlyMetrics,
  type StudentRecord,
  type TeacherProfile,
} from '../types';
import {
  buildCustomMonthlyParentReportText,
  type TeacherMethodologyConfig,
} from './methodologyConfig';
import { buildParentPortalUrl } from './parentPortalToken';
import { buildPortalUrl } from './portalUrls';
import { DEFAULT_TEACHER_TEMPLATES, renderCenterTemplate } from './templatesConfig';

export type CustomCriteriaAlertRule = 'off' | 'below_threshold';

export interface ExtendedTeacherAlertRules {
  customCriteriaRule: CustomCriteriaAlertRule;
  customCriteriaThreshold: number;
  customAlertPrefix: string;
  instantAlertAutoSync: boolean;
}

export const DEFAULT_EXTENDED_ALERT_RULES: ExtendedTeacherAlertRules = {
  customCriteriaRule: 'below_threshold',
  customCriteriaThreshold: 70,
  customAlertPrefix: '',
  instantAlertAutoSync: true,
};

function getExtendedAlertRulesKey(teacherId: string): string {
  return `na_teacher_ext_alert_rules_${teacherId || 'default'}`;
}

export function resolveExtendedAlertRules(
  raw?: Partial<ExtendedTeacherAlertRules> | null
): ExtendedTeacherAlertRules {
  const th = Number(raw?.customCriteriaThreshold);
  return {
    customCriteriaRule:
      raw?.customCriteriaRule === 'off' ? 'off' : 'below_threshold',
    customCriteriaThreshold:
      Number.isFinite(th) && th >= 10 && th <= 100
        ? Math.round(th)
        : DEFAULT_EXTENDED_ALERT_RULES.customCriteriaThreshold,
    customAlertPrefix:
      typeof raw?.customAlertPrefix === 'string'
        ? raw.customAlertPrefix.slice(0, 140)
        : '',
    instantAlertAutoSync:
      typeof raw?.instantAlertAutoSync === 'boolean'
        ? raw.instantAlertAutoSync
        : true,
  };
}

export function loadExtendedAlertRules(teacherId: string): ExtendedTeacherAlertRules {
  try {
    if (typeof window === 'undefined') return { ...DEFAULT_EXTENDED_ALERT_RULES };
    const raw = window.localStorage.getItem(getExtendedAlertRulesKey(teacherId));
    if (!raw) return { ...DEFAULT_EXTENDED_ALERT_RULES };
    return resolveExtendedAlertRules(
      JSON.parse(raw) as Partial<ExtendedTeacherAlertRules>
    );
  } catch {
    return { ...DEFAULT_EXTENDED_ALERT_RULES };
  }
}

export function saveExtendedAlertRules(
  teacherId: string,
  rules: ExtendedTeacherAlertRules
): ExtendedTeacherAlertRules {
  const resolved = resolveExtendedAlertRules(rules);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(
        getExtendedAlertRulesKey(teacherId),
        JSON.stringify(resolved)
      );
    }
  } catch {
    // Ignore storage quota issues
  }
  return resolved;
}

export function buildMonthlyReportAlertId(
  year: number,
  monthNumber: number,
  studentId: string
): string {
  const mm = String(Math.max(1, Math.min(12, Math.trunc(monthNumber)))).padStart(
    2,
    '0'
  );
  const safeStudent = studentId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `palert_mrep_${Math.trunc(year)}_${mm}_${safeStudent}`.slice(0, 128);
}

export interface CompiledMonthlyReportItem {
  alertId: string;
  student: Student;
  metrics: StudentMonthlyMetrics;
  hasMonthActivity: boolean;
  title: string;
  message: string;
  priority: AlertPriority;
  scorecardUrl: string;
  existingAlert?: ParentAlert;
}

export function compileMonthlyReportsForStudents(params: {
  students: Student[];
  sessions: ClassSession[];
  records: StudentRecord[];
  year: number;
  monthNumber: number;
  monthName: string;
  teacher?: TeacherProfile | null;
  methodology: TeacherMethodologyConfig;
  existingAlerts?: ParentAlert[];
  teacherId: string;
  reportTemplate?: string;
  reportAttachmentLink?: string;
}): CompiledMonthlyReportItem[] {
  const {
    students,
    sessions,
    records,
    year,
    monthNumber,
    monthName,
    teacher,
    methodology,
    existingAlerts = [],
    teacherId,
    reportTemplate,
    reportAttachmentLink,
  } = params;

  const existingById = new Map(existingAlerts.map((a) => [a.id, a]));

  return students.map((student) => {
    const metrics = computeStudentMonthlyMetrics(
      student.id,
      sessions,
      records,
      year,
      monthNumber,
      methodology
    );

    const hasMonthActivity =
      metrics.totalSessions > 0 ||
      metrics.examCount > 0 ||
      metrics.monthlyPaidAmount > 0;

    const scorecardUrl = student.parentPortalToken
      ? buildParentPortalUrl(student.parentPortalToken)
      : buildPortalUrl({
          scorecard: student.id,
          source: 'firestore',
          month: monthName,
          teacher: teacher?.id || student.teacherId || teacherId,
        });

    const useCustomReportTemplate =
      Boolean(reportTemplate && reportTemplate.trim()) &&
      reportTemplate?.trim() !== DEFAULT_TEACHER_TEMPLATES.reportTemplate;

    const message = (
      useCustomReportTemplate
        ? renderCenterTemplate(reportTemplate, {
            studentName: student.fullName,
            groupName: student.groupName,
            teacherName: teacher?.name || 'المعلم',
            date: todayIsoDate(),
            gradeLevel: student.gradeLevel,
            attendancePercent: metrics.attendancePercent,
            examAvgPercent: metrics.examAvgPercent,
            homeworkPercent: metrics.homeworkPercent,
            feesStatus: student.tuitionStatus,
            portalLink: scorecardUrl,
            attachmentLink: reportAttachmentLink || '',
          })
        : buildCustomMonthlyParentReportText({
            student,
            teacher,
            metrics,
            monthName,
            targetYear: year,
            methodology,
            shareUrl: scorecardUrl,
          })
    ).slice(0, FIELD_LIMITS.alertMessageMax);

    const priority: AlertPriority =
      metrics.overallLevelPercent !== null && metrics.overallLevelPercent < 60
        ? 'مهم'
        : metrics.absentCount >= 2
        ? 'مهم'
        : 'عادي';

    const title = `التقرير الشهري التلقائي (${monthName} ${year}): ${student.fullName}`.slice(
      0,
      FIELD_LIMITS.titleMax
    );

    const alertId = buildMonthlyReportAlertId(year, monthNumber, student.id);

    return {
      alertId,
      student,
      metrics,
      hasMonthActivity,
      title,
      message,
      priority,
      scorecardUrl,
      existingAlert: existingById.get(alertId),
    };
  });
}

export async function queueMonthlyReportsToFirestore(params: {
  items: CompiledMonthlyReportItem[];
  teacherId: string;
  ownerId: string;
  onlyWithActivity?: boolean;
  overwriteExisting?: boolean;
  lockedStudentIds?: Set<string>;
}): Promise<{ queuedCount: number; skippedCount: number }> {
  const {
    items,
    teacherId,
    ownerId,
    onlyWithActivity = true,
    overwriteExisting = false,
    lockedStudentIds,
  } = params;

  if (!ownerId) return { queuedCount: 0, skippedCount: items.length };

  const candidates = items.filter((item) => {
    if (onlyWithActivity && !item.hasMonthActivity) return false;
    if (lockedStudentIds && lockedStudentIds.has(item.student.id)) return false;
    if (!overwriteExisting && item.existingAlert) return false;
    return true;
  });

  if (candidates.length === 0) {
    return { queuedCount: 0, skippedCount: items.length };
  }

  let queuedCount = 0;
  const CHUNK_SIZE = 100;

  for (let i = 0; i < candidates.length; i += CHUNK_SIZE) {
    const chunk = candidates.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((item) => {
      const ref = doc(db, 'parent_alerts', item.alertId);
      const effectiveTeacherId = (
        item.student.teacherId ||
        teacherId ||
        ''
      ).slice(0, 128);
      batch.set(ref, {
        studentId: item.student.id.slice(0, 128),
        studentName: item.student.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        parentPhone: (item.student.parentPhone || '').slice(
          0,
          FIELD_LIMITS.parentPhoneMax
        ),
        title: item.title,
        message: item.message,
        priority: item.priority,
        status: item.existingAlert?.status || ('جديد' as const),
        teacherId: effectiveTeacherId,
        ownerId,
        createdAt: item.existingAlert?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      queuedCount += 1;
    });
    await batch.commit();
  }

  return { queuedCount, skippedCount: items.length - queuedCount };
}

export function getAutoMonthlyPreferenceKey(teacherId: string): string {
  return `na_auto_monthly_reports_enabled_${teacherId || 'default'}`;
}

export function loadAutoMonthlyReportsEnabled(teacherId: string): boolean {
  try {
    if (typeof window === 'undefined') return true;
    const val = window.localStorage.getItem(
      getAutoMonthlyPreferenceKey(teacherId)
    );
    return val === null ? true : val === '1';
  } catch {
    return true;
  }
}

export function saveAutoMonthlyReportsEnabled(
  teacherId: string,
  enabled: boolean
): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(
        getAutoMonthlyPreferenceKey(teacherId),
        enabled ? '1' : '0'
      );
    }
  } catch {
    // Ignore
  }
}

export function resolveMonthNumberFromLabel(monthLabel: string): number {
  const clean = monthLabel.replace(/^شهر\s+/, '').trim();
  return CALENDAR_MONTH_NAME_TO_NUMBER[clean] || new Date().getMonth() + 1;
}
