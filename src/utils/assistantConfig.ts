import type {
  CenterAlertRuleType,
  CenterAssistantCardUpdateMode,
  CenterAssistantConfig,
  CenterAssistantExamCompareMode,
  CenterAssistantMessageMode,
  CenterAssistantRecipientScope,
  ResolvedCenterAssistantConfig,
} from '../types';

export const DEFAULT_ASSISTANT_MESSAGE_TEMPLATE =
  'تحية طيبة لولي أمر الطالب {studentName}، نحيطكم علماً بتسجيل {count} ({ruleTitle}) في مجموعة {groupName} مع {teacherName} خلال آخر {periodDays} يوم ({dates}). نرجو المتابعة والتواصل معنا.';

export const DEFAULT_WELCOME_ALERT_TEMPLATE =
  'أهلاً ومرحباً بولي أمر الطالب {studentName} (كود #{studentCode}) في مجموعة {groupName} ({gradeLevel}) مع {teacherName}. يسعدنا تسجيل أول حضور له في حصة «{sessionTitle}» بتاريخ {sessionDate}، ونتمنى له رحلة تفوق مستمرة.';

export const WELCOME_TEMPLATE_VARIABLES: Array<{
  token: string;
  label: string;
  example: string;
}> = [
  { token: '{studentName}', label: 'اسم الطالب', example: 'أحمد محمد' },
  { token: '{studentCode}', label: 'كود الطالب', example: '101' },
  { token: '{gradeLevel}', label: 'الصف الدراسي', example: 'الصف الأول الإعدادي' },
  { token: '{groupName}', label: 'المجموعة', example: 'مجموعة السبت والثلاثاء' },
  { token: '{teacherName}', label: 'اسم المعلم', example: 'مستر محمد صبحي' },
  { token: '{sessionTitle}', label: 'عنوان الحصة', example: 'حصة — مجموعة النخبة' },
  { token: '{sessionDate}', label: 'تاريخ الحصة', example: '2026-12-11' },
];

export const ASSISTANT_TEMPLATE_VARIABLES: Array<{
  token: string;
  label: string;
  example: string;
}> = [
  { token: '{studentName}', label: 'اسم الطالب', example: 'أحمد محمد' },
  { token: '{count}', label: 'العدد / القيمة', example: '3' },
  { token: '{ruleTitle}', label: 'نوع التنبيه', example: 'الغياب' },
  { token: '{groupName}', label: 'المجموعة', example: 'مجموعة النخبة' },
  { token: '{teacherName}', label: 'اسم المعلم', example: 'مستر محمد صبحي' },
  { token: '{periodDays}', label: 'الفترة بالأيام', example: '14' },
  { token: '{dates}', label: 'التواريخ', example: '2026-12-01، 2026-12-05' },
  { token: '{threshold}', label: 'الحد المضبوط', example: '3' },
  { token: '{gradeLevel}', label: 'الصف الدراسي', example: 'الصف الثالث الثانوي' },
];

export const ASSISTANT_CONFIG_DEFAULTS = {
  enableAttendanceAlerts: true,
  enableExamAlerts: true,
  enableRecitationAlerts: true,
  enableHomeworkAlerts: true,
  enableActivityAlerts: true,
  enableFeesAlerts: true,

  absenceThreshold: 3,
  absencePeriodDays: 14,
  consecutiveAbsenceAlertEnabled: true,
  consecutiveAbsenceThreshold: 3,

  examThresholdPercent: 50,
  examCompareMode: 'full_score' as CenterAssistantExamCompareMode,

  recitationTriggerCount: 1,
  homeworkTriggerCount: 1,
  activityTriggerCount: 1,

  feesDelayDays: 7,
  feesTreatPartialAsDelay: false,

  atRiskAttendanceBelow: 70,
  atRiskExamAvgBelow: 50,
  atRiskConsecutiveAbsences: 3,
  followupAttendanceBelow: 80,
  followupExamAvgBelow: 65,

  messageMode: 'ai' as CenterAssistantMessageMode,
  messageTemplate: DEFAULT_ASSISTANT_MESSAGE_TEMPLATE,
  welcomeTemplate: DEFAULT_WELCOME_ALERT_TEMPLATE,

  recipientScope: 'manager_and_parent' as CenterAssistantRecipientScope,
  cardUpdateMode: 'auto_after_session' as CenterAssistantCardUpdateMode,
} as const;

export const ASSISTANT_FIELD_BOUNDS: Record<
  | 'absenceThreshold'
  | 'absencePeriodDays'
  | 'consecutiveAbsenceThreshold'
  | 'examThresholdPercent'
  | 'recitationTriggerCount'
  | 'homeworkTriggerCount'
  | 'activityTriggerCount'
  | 'feesDelayDays'
  | 'atRiskAttendanceBelow'
  | 'atRiskExamAvgBelow'
  | 'atRiskConsecutiveAbsences'
  | 'followupAttendanceBelow'
  | 'followupExamAvgBelow',
  { min: number; max: number; label: string; unit: string }
> = {
  absenceThreshold: { min: 1, max: 30, label: 'حد عدد مرات الغياب', unit: 'مرات' },
  absencePeriodDays: { min: 1, max: 90, label: 'فترة حساب الغياب', unit: 'يوم' },
  consecutiveAbsenceThreshold: { min: 1, max: 15, label: 'حد الغياب المتتالي للتنبيه', unit: 'حصص' },
  examThresholdPercent: { min: 1, max: 100, label: 'نسبة تنبيه الامتحان', unit: '%' },
  recitationTriggerCount: { min: 1, max: 20, label: 'حد مرات التسميع للتنبيه', unit: 'مرات' },
  homeworkTriggerCount: { min: 1, max: 20, label: 'حد مرات الواجب للتنبيه', unit: 'مرات' },
  activityTriggerCount: { min: 1, max: 20, label: 'حد مرات النشاط للتنبيه', unit: 'مرات' },
  feesDelayDays: { min: 0, max: 180, label: 'أيام تأخير المصاريف', unit: 'يوم' },
  atRiskAttendanceBelow: { min: 1, max: 100, label: 'حد حضور «في خطر»', unit: '%' },
  atRiskExamAvgBelow: { min: 1, max: 100, label: 'حد متوسط «في خطر»', unit: '%' },
  atRiskConsecutiveAbsences: { min: 1, max: 20, label: 'حد الغياب المتتالي «في خطر»', unit: 'حصص' },
  followupAttendanceBelow: { min: 1, max: 100, label: 'حد حضور «يحتاج متابعة»', unit: '%' },
  followupExamAvgBelow: { min: 1, max: 100, label: 'حد متوسط «يحتاج متابعة»', unit: '%' },
};

function resolveNumericField(
  rawValue: number | null | undefined,
  defaultValue: number,
  min: number,
  max: number
): { value: number; isDefaulted: boolean } {
  if (rawValue === null || rawValue === undefined) {
    return { value: defaultValue, isDefaulted: true };
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num)) {
    return { value: defaultValue, isDefaulted: true };
  }
  const clamped = Math.min(max, Math.max(min, Math.round(num)));
  return { value: clamped, isDefaulted: false };
}

export function resolveAssistantConfig(
  raw?: Partial<CenterAssistantConfig> | null
): ResolvedCenterAssistantConfig {
  const defaultedFields: Partial<Record<keyof CenterAssistantConfig, boolean>> = {};

  const pickNum = (
    key: keyof typeof ASSISTANT_FIELD_BOUNDS,
    def: number
  ): number => {
    const bounds = ASSISTANT_FIELD_BOUNDS[key];
    const res = resolveNumericField(
      raw?.[key] as number | null | undefined,
      def,
      bounds.min,
      bounds.max
    );
    if (res.isDefaulted) defaultedFields[key] = true;
    return res.value;
  };

  const rawTemplate =
    typeof raw?.messageTemplate === 'string' ? raw.messageTemplate.trim() : '';
  if (!rawTemplate) {
    defaultedFields.messageTemplate = true;
  }

  const rawWelcomeTemplate =
    typeof raw?.welcomeTemplate === 'string' ? raw.welcomeTemplate.trim() : '';
  if (!rawWelcomeTemplate) {
    defaultedFields.welcomeTemplate = true;
  }

  return {
    enableAttendanceAlerts:
      typeof raw?.enableAttendanceAlerts === 'boolean'
        ? raw.enableAttendanceAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableAttendanceAlerts,
    enableExamAlerts:
      typeof raw?.enableExamAlerts === 'boolean'
        ? raw.enableExamAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableExamAlerts,
    enableRecitationAlerts:
      typeof raw?.enableRecitationAlerts === 'boolean'
        ? raw.enableRecitationAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableRecitationAlerts,
    enableHomeworkAlerts:
      typeof raw?.enableHomeworkAlerts === 'boolean'
        ? raw.enableHomeworkAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableHomeworkAlerts,
    enableActivityAlerts:
      typeof raw?.enableActivityAlerts === 'boolean'
        ? raw.enableActivityAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableActivityAlerts,
    enableFeesAlerts:
      typeof raw?.enableFeesAlerts === 'boolean'
        ? raw.enableFeesAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableFeesAlerts,

    absenceThreshold: pickNum('absenceThreshold', ASSISTANT_CONFIG_DEFAULTS.absenceThreshold),
    absencePeriodDays: pickNum('absencePeriodDays', ASSISTANT_CONFIG_DEFAULTS.absencePeriodDays),
    consecutiveAbsenceAlertEnabled:
      typeof raw?.consecutiveAbsenceAlertEnabled === 'boolean'
        ? raw.consecutiveAbsenceAlertEnabled
        : ASSISTANT_CONFIG_DEFAULTS.consecutiveAbsenceAlertEnabled,
    consecutiveAbsenceThreshold: pickNum(
      'consecutiveAbsenceThreshold',
      ASSISTANT_CONFIG_DEFAULTS.consecutiveAbsenceThreshold
    ),

    examThresholdPercent: pickNum(
      'examThresholdPercent',
      ASSISTANT_CONFIG_DEFAULTS.examThresholdPercent
    ),
    examCompareMode:
      raw?.examCompareMode === 'student_average' || raw?.examCompareMode === 'full_score'
        ? raw.examCompareMode
        : ASSISTANT_CONFIG_DEFAULTS.examCompareMode,

    recitationTriggerCount: pickNum(
      'recitationTriggerCount',
      ASSISTANT_CONFIG_DEFAULTS.recitationTriggerCount
    ),
    homeworkTriggerCount: pickNum(
      'homeworkTriggerCount',
      ASSISTANT_CONFIG_DEFAULTS.homeworkTriggerCount
    ),
    activityTriggerCount: pickNum(
      'activityTriggerCount',
      ASSISTANT_CONFIG_DEFAULTS.activityTriggerCount
    ),

    feesDelayDays: pickNum('feesDelayDays', ASSISTANT_CONFIG_DEFAULTS.feesDelayDays),
    feesTreatPartialAsDelay:
      typeof raw?.feesTreatPartialAsDelay === 'boolean'
        ? raw.feesTreatPartialAsDelay
        : ASSISTANT_CONFIG_DEFAULTS.feesTreatPartialAsDelay,

    atRiskAttendanceBelow: pickNum(
      'atRiskAttendanceBelow',
      ASSISTANT_CONFIG_DEFAULTS.atRiskAttendanceBelow
    ),
    atRiskExamAvgBelow: pickNum(
      'atRiskExamAvgBelow',
      ASSISTANT_CONFIG_DEFAULTS.atRiskExamAvgBelow
    ),
    atRiskConsecutiveAbsences: pickNum(
      'atRiskConsecutiveAbsences',
      ASSISTANT_CONFIG_DEFAULTS.atRiskConsecutiveAbsences
    ),
    followupAttendanceBelow: pickNum(
      'followupAttendanceBelow',
      ASSISTANT_CONFIG_DEFAULTS.followupAttendanceBelow
    ),
    followupExamAvgBelow: pickNum(
      'followupExamAvgBelow',
      ASSISTANT_CONFIG_DEFAULTS.followupExamAvgBelow
    ),

    messageMode:
      raw?.messageMode === 'template' || raw?.messageMode === 'ai'
        ? raw.messageMode
        : ASSISTANT_CONFIG_DEFAULTS.messageMode,
    messageTemplate: rawTemplate || DEFAULT_ASSISTANT_MESSAGE_TEMPLATE,
    welcomeTemplate: rawWelcomeTemplate || DEFAULT_WELCOME_ALERT_TEMPLATE,

    recipientScope:
      raw?.recipientScope === 'manager_only' || raw?.recipientScope === 'manager_and_parent'
        ? raw.recipientScope
        : ASSISTANT_CONFIG_DEFAULTS.recipientScope,
    cardUpdateMode:
      raw?.cardUpdateMode === 'manual' || raw?.cardUpdateMode === 'auto_after_session'
        ? raw.cardUpdateMode
        : ASSISTANT_CONFIG_DEFAULTS.cardUpdateMode,

    defaultedFields,
    updatedBy: raw?.updatedBy,
    updatedByEmail: raw?.updatedByEmail,
  };
}

export function isRuleEnabledInAssistantConfig(
  ruleType: CenterAlertRuleType,
  config: ResolvedCenterAssistantConfig
): boolean {
  switch (ruleType) {
    case 'attendance':
      return config.enableAttendanceAlerts;
    case 'exam':
      return config.enableExamAlerts;
    case 'recitation':
      return config.enableRecitationAlerts;
    case 'homework':
      return config.enableHomeworkAlerts;
    case 'activity':
      return config.enableActivityAlerts;
    case 'fees':
      return config.enableFeesAlerts;
    default:
      return true;
  }
}

export interface AssistantConfigDraft {
  enableAttendanceAlerts: boolean;
  enableExamAlerts: boolean;
  enableRecitationAlerts: boolean;
  enableHomeworkAlerts: boolean;
  enableActivityAlerts: boolean;
  enableFeesAlerts: boolean;

  absenceThreshold: string;
  absencePeriodDays: string;
  consecutiveAbsenceAlertEnabled: boolean;
  consecutiveAbsenceThreshold: string;

  examThresholdPercent: string;
  examCompareMode: CenterAssistantExamCompareMode;

  recitationTriggerCount: string;
  homeworkTriggerCount: string;
  activityTriggerCount: string;

  feesDelayDays: string;
  feesTreatPartialAsDelay: boolean;

  atRiskAttendanceBelow: string;
  atRiskExamAvgBelow: string;
  atRiskConsecutiveAbsences: string;
  followupAttendanceBelow: string;
  followupExamAvgBelow: string;

  messageMode: CenterAssistantMessageMode;
  messageTemplate: string;
  welcomeTemplate: string;

  recipientScope: CenterAssistantRecipientScope;
  cardUpdateMode: CenterAssistantCardUpdateMode;
}

function numToDraftString(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '';
  return String(Math.round(Number(val)));
}

export function toAssistantConfigDraft(
  raw?: Partial<CenterAssistantConfig> | null
): AssistantConfigDraft {
  return {
    enableAttendanceAlerts:
      typeof raw?.enableAttendanceAlerts === 'boolean'
        ? raw.enableAttendanceAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableAttendanceAlerts,
    enableExamAlerts:
      typeof raw?.enableExamAlerts === 'boolean'
        ? raw.enableExamAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableExamAlerts,
    enableRecitationAlerts:
      typeof raw?.enableRecitationAlerts === 'boolean'
        ? raw.enableRecitationAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableRecitationAlerts,
    enableHomeworkAlerts:
      typeof raw?.enableHomeworkAlerts === 'boolean'
        ? raw.enableHomeworkAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableHomeworkAlerts,
    enableActivityAlerts:
      typeof raw?.enableActivityAlerts === 'boolean'
        ? raw.enableActivityAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableActivityAlerts,
    enableFeesAlerts:
      typeof raw?.enableFeesAlerts === 'boolean'
        ? raw.enableFeesAlerts
        : ASSISTANT_CONFIG_DEFAULTS.enableFeesAlerts,

    absenceThreshold: numToDraftString(raw?.absenceThreshold),
    absencePeriodDays: numToDraftString(raw?.absencePeriodDays),
    consecutiveAbsenceAlertEnabled:
      typeof raw?.consecutiveAbsenceAlertEnabled === 'boolean'
        ? raw.consecutiveAbsenceAlertEnabled
        : ASSISTANT_CONFIG_DEFAULTS.consecutiveAbsenceAlertEnabled,
    consecutiveAbsenceThreshold: numToDraftString(raw?.consecutiveAbsenceThreshold),

    examThresholdPercent: numToDraftString(raw?.examThresholdPercent),
    examCompareMode:
      raw?.examCompareMode === 'student_average' || raw?.examCompareMode === 'full_score'
        ? raw.examCompareMode
        : ASSISTANT_CONFIG_DEFAULTS.examCompareMode,

    recitationTriggerCount: numToDraftString(raw?.recitationTriggerCount),
    homeworkTriggerCount: numToDraftString(raw?.homeworkTriggerCount),
    activityTriggerCount: numToDraftString(raw?.activityTriggerCount),

    feesDelayDays: numToDraftString(raw?.feesDelayDays),
    feesTreatPartialAsDelay:
      typeof raw?.feesTreatPartialAsDelay === 'boolean'
        ? raw.feesTreatPartialAsDelay
        : ASSISTANT_CONFIG_DEFAULTS.feesTreatPartialAsDelay,

    atRiskAttendanceBelow: numToDraftString(raw?.atRiskAttendanceBelow),
    atRiskExamAvgBelow: numToDraftString(raw?.atRiskExamAvgBelow),
    atRiskConsecutiveAbsences: numToDraftString(raw?.atRiskConsecutiveAbsences),
    followupAttendanceBelow: numToDraftString(raw?.followupAttendanceBelow),
    followupExamAvgBelow: numToDraftString(raw?.followupExamAvgBelow),

    messageMode:
      raw?.messageMode === 'template' || raw?.messageMode === 'ai'
        ? raw.messageMode
        : ASSISTANT_CONFIG_DEFAULTS.messageMode,
    messageTemplate:
      typeof raw?.messageTemplate === 'string' ? raw.messageTemplate : '',
    welcomeTemplate:
      typeof raw?.welcomeTemplate === 'string' ? raw.welcomeTemplate : '',

    recipientScope:
      raw?.recipientScope === 'manager_only' || raw?.recipientScope === 'manager_and_parent'
        ? raw.recipientScope
        : ASSISTANT_CONFIG_DEFAULTS.recipientScope,
    cardUpdateMode:
      raw?.cardUpdateMode === 'manual' || raw?.cardUpdateMode === 'auto_after_session'
        ? raw.cardUpdateMode
        : ASSISTANT_CONFIG_DEFAULTS.cardUpdateMode,
  };
}

function parseDraftNullableInt(
  rawStr: string,
  min: number,
  max: number
): number | null {
  const clean = rawStr.trim();
  if (!clean) return null;
  const n = Number(clean);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function draftToConfigInput(draft: AssistantConfigDraft): Omit<CenterAssistantConfig, 'updatedAt'> {
  return {
    enableAttendanceAlerts: Boolean(draft.enableAttendanceAlerts),
    enableExamAlerts: Boolean(draft.enableExamAlerts),
    enableRecitationAlerts: Boolean(draft.enableRecitationAlerts),
    enableHomeworkAlerts: Boolean(draft.enableHomeworkAlerts),
    enableActivityAlerts: Boolean(draft.enableActivityAlerts),
    enableFeesAlerts: Boolean(draft.enableFeesAlerts),

    absenceThreshold: parseDraftNullableInt(
      draft.absenceThreshold,
      ASSISTANT_FIELD_BOUNDS.absenceThreshold.min,
      ASSISTANT_FIELD_BOUNDS.absenceThreshold.max
    ),
    absencePeriodDays: parseDraftNullableInt(
      draft.absencePeriodDays,
      ASSISTANT_FIELD_BOUNDS.absencePeriodDays.min,
      ASSISTANT_FIELD_BOUNDS.absencePeriodDays.max
    ),
    consecutiveAbsenceAlertEnabled: Boolean(draft.consecutiveAbsenceAlertEnabled),
    consecutiveAbsenceThreshold: parseDraftNullableInt(
      draft.consecutiveAbsenceThreshold,
      ASSISTANT_FIELD_BOUNDS.consecutiveAbsenceThreshold.min,
      ASSISTANT_FIELD_BOUNDS.consecutiveAbsenceThreshold.max
    ),

    examThresholdPercent: parseDraftNullableInt(
      draft.examThresholdPercent,
      ASSISTANT_FIELD_BOUNDS.examThresholdPercent.min,
      ASSISTANT_FIELD_BOUNDS.examThresholdPercent.max
    ),
    examCompareMode: draft.examCompareMode,

    recitationTriggerCount: parseDraftNullableInt(
      draft.recitationTriggerCount,
      ASSISTANT_FIELD_BOUNDS.recitationTriggerCount.min,
      ASSISTANT_FIELD_BOUNDS.recitationTriggerCount.max
    ),
    homeworkTriggerCount: parseDraftNullableInt(
      draft.homeworkTriggerCount,
      ASSISTANT_FIELD_BOUNDS.homeworkTriggerCount.min,
      ASSISTANT_FIELD_BOUNDS.homeworkTriggerCount.max
    ),
    activityTriggerCount: parseDraftNullableInt(
      draft.activityTriggerCount,
      ASSISTANT_FIELD_BOUNDS.activityTriggerCount.min,
      ASSISTANT_FIELD_BOUNDS.activityTriggerCount.max
    ),

    feesDelayDays: parseDraftNullableInt(
      draft.feesDelayDays,
      ASSISTANT_FIELD_BOUNDS.feesDelayDays.min,
      ASSISTANT_FIELD_BOUNDS.feesDelayDays.max
    ),
    feesTreatPartialAsDelay: Boolean(draft.feesTreatPartialAsDelay),

    atRiskAttendanceBelow: parseDraftNullableInt(
      draft.atRiskAttendanceBelow,
      ASSISTANT_FIELD_BOUNDS.atRiskAttendanceBelow.min,
      ASSISTANT_FIELD_BOUNDS.atRiskAttendanceBelow.max
    ),
    atRiskExamAvgBelow: parseDraftNullableInt(
      draft.atRiskExamAvgBelow,
      ASSISTANT_FIELD_BOUNDS.atRiskExamAvgBelow.min,
      ASSISTANT_FIELD_BOUNDS.atRiskExamAvgBelow.max
    ),
    atRiskConsecutiveAbsences: parseDraftNullableInt(
      draft.atRiskConsecutiveAbsences,
      ASSISTANT_FIELD_BOUNDS.atRiskConsecutiveAbsences.min,
      ASSISTANT_FIELD_BOUNDS.atRiskConsecutiveAbsences.max
    ),
    followupAttendanceBelow: parseDraftNullableInt(
      draft.followupAttendanceBelow,
      ASSISTANT_FIELD_BOUNDS.followupAttendanceBelow.min,
      ASSISTANT_FIELD_BOUNDS.followupAttendanceBelow.max
    ),
    followupExamAvgBelow: parseDraftNullableInt(
      draft.followupExamAvgBelow,
      ASSISTANT_FIELD_BOUNDS.followupExamAvgBelow.min,
      ASSISTANT_FIELD_BOUNDS.followupExamAvgBelow.max
    ),

    messageMode: draft.messageMode,
    messageTemplate: draft.messageTemplate.trim().slice(0, 1200) || null,
    welcomeTemplate: draft.welcomeTemplate.trim().slice(0, 1200) || null,

    recipientScope: draft.recipientScope,
    cardUpdateMode: draft.cardUpdateMode,
  };
}

export function renderAssistantTemplate(
  template: string,
  vars: {
    studentName?: string;
    count?: number | string;
    ruleTitle?: string;
    groupName?: string;
    teacherName?: string;
    periodDays?: number | string;
    dates?: string[] | string;
    threshold?: number | string;
    gradeLevel?: string;
  }
): string {
  const base = template.trim() || DEFAULT_ASSISTANT_MESSAGE_TEMPLATE;
  const datesStr = Array.isArray(vars.dates)
    ? vars.dates.join('، ') || 'غير محدد'
    : vars.dates || 'غير محدد';

  const replacements: Record<string, string> = {
    '{studentName}': vars.studentName || 'الطالب',
    '{count}': vars.count !== undefined ? String(vars.count) : '0',
    '{ruleTitle}': vars.ruleTitle || 'تنبيه متابعة',
    '{groupName}': vars.groupName || 'المجموعة',
    '{teacherName}': vars.teacherName || 'المعلم',
    '{periodDays}': vars.periodDays !== undefined ? String(vars.periodDays) : '14',
    '{dates}': datesStr,
    '{threshold}': vars.threshold !== undefined ? String(vars.threshold) : '',
    '{gradeLevel}': vars.gradeLevel || '',
  };

  let out = base;
  Object.entries(replacements).forEach(([token, val]) => {
    out = out.split(token).join(val);
  });
  return out.slice(0, 1200);
}

export function renderWelcomeAlertTemplate(
  template: string | null | undefined,
  vars: {
    studentName?: string;
    studentCode?: string;
    gradeLevel?: string;
    groupName?: string;
    teacherName?: string;
    sessionTitle?: string;
    sessionDate?: string;
  }
): string {
  const base = (template || '').trim() || DEFAULT_WELCOME_ALERT_TEMPLATE;
  const replacements: Record<string, string> = {
    '{studentName}': vars.studentName || 'الطالب',
    '{studentCode}': vars.studentCode || '—',
    '{gradeLevel}': vars.gradeLevel || 'الصف الدراسي',
    '{groupName}': vars.groupName || 'المجموعة',
    '{teacherName}': vars.teacherName || 'المعلم',
    '{sessionTitle}': vars.sessionTitle || 'الحصة',
    '{sessionDate}': vars.sessionDate || '',
  };
  let out = base;
  Object.entries(replacements).forEach(([token, val]) => {
    out = out.split(token).join(val);
  });
  return out.slice(0, 1200);
}

export function buildAssistantConfigDiffSummary(
  prevResolved: ResolvedCenterAssistantConfig,
  nextResolved: ResolvedCenterAssistantConfig
): string {
  const changes: string[] = [];

  if (prevResolved.enableAttendanceAlerts !== nextResolved.enableAttendanceAlerts) {
    changes.push(`تنبيه الغياب=${nextResolved.enableAttendanceAlerts ? 'مفعّل' : 'متوقف'}`);
  }
  if (prevResolved.enableExamAlerts !== nextResolved.enableExamAlerts) {
    changes.push(`تنبيه الامتحان=${nextResolved.enableExamAlerts ? 'مفعّل' : 'متوقف'}`);
  }
  if (prevResolved.enableRecitationAlerts !== nextResolved.enableRecitationAlerts) {
    changes.push(`تنبيه التسميع=${nextResolved.enableRecitationAlerts ? 'مفعّل' : 'متوقف'}`);
  }
  if (prevResolved.enableHomeworkAlerts !== nextResolved.enableHomeworkAlerts) {
    changes.push(`تنبيه الواجب=${nextResolved.enableHomeworkAlerts ? 'مفعّل' : 'متوقف'}`);
  }
  if (prevResolved.enableActivityAlerts !== nextResolved.enableActivityAlerts) {
    changes.push(`تنبيه النشاط=${nextResolved.enableActivityAlerts ? 'مفعّل' : 'متوقف'}`);
  }
  if (prevResolved.enableFeesAlerts !== nextResolved.enableFeesAlerts) {
    changes.push(`تنبيه المصاريف=${nextResolved.enableFeesAlerts ? 'مفعّل' : 'متوقف'}`);
  }

  if (prevResolved.absenceThreshold !== nextResolved.absenceThreshold) {
    changes.push(`حد الغياب=${nextResolved.absenceThreshold}`);
  }
  if (prevResolved.absencePeriodDays !== nextResolved.absencePeriodDays) {
    changes.push(`فترة الغياب=${nextResolved.absencePeriodDays}يوم`);
  }
  if (prevResolved.consecutiveAbsenceAlertEnabled !== nextResolved.consecutiveAbsenceAlertEnabled) {
    changes.push(
      `الغياب المتتالي=${nextResolved.consecutiveAbsenceAlertEnabled ? 'مفعّل' : 'متوقف'}`
    );
  }
  if (prevResolved.examThresholdPercent !== nextResolved.examThresholdPercent) {
    changes.push(`حد الامتحان=${nextResolved.examThresholdPercent}%`);
  }
  if (prevResolved.examCompareMode !== nextResolved.examCompareMode) {
    changes.push(
      `مقارنة الامتحان=${nextResolved.examCompareMode === 'student_average' ? 'متوسط الطالب' : 'الدرجة الكاملة'}`
    );
  }
  if (prevResolved.recitationTriggerCount !== nextResolved.recitationTriggerCount) {
    changes.push(`حد التسميع=${nextResolved.recitationTriggerCount}`);
  }
  if (prevResolved.homeworkTriggerCount !== nextResolved.homeworkTriggerCount) {
    changes.push(`حد الواجب=${nextResolved.homeworkTriggerCount}`);
  }
  if (prevResolved.activityTriggerCount !== nextResolved.activityTriggerCount) {
    changes.push(`حد النشاط=${nextResolved.activityTriggerCount}`);
  }
  if (prevResolved.feesDelayDays !== nextResolved.feesDelayDays) {
    changes.push(`تأخير المصاريف=${nextResolved.feesDelayDays}يوم`);
  }
  if (prevResolved.feesTreatPartialAsDelay !== nextResolved.feesTreatPartialAsDelay) {
    changes.push(`الجزئي كتأخير=${nextResolved.feesTreatPartialAsDelay ? 'نعم' : 'لا'}`);
  }
  if (
    prevResolved.atRiskAttendanceBelow !== nextResolved.atRiskAttendanceBelow ||
    prevResolved.atRiskExamAvgBelow !== nextResolved.atRiskExamAvgBelow
  ) {
    changes.push(
      `في خطر=(حضور<${nextResolved.atRiskAttendanceBelow}%، امتحان<${nextResolved.atRiskExamAvgBelow}%)`
    );
  }
  if (
    prevResolved.followupAttendanceBelow !== nextResolved.followupAttendanceBelow ||
    prevResolved.followupExamAvgBelow !== nextResolved.followupExamAvgBelow
  ) {
    changes.push(
      `متابعة=(حضور<${nextResolved.followupAttendanceBelow}%، امتحان<${nextResolved.followupExamAvgBelow}%)`
    );
  }
  if (prevResolved.messageMode !== nextResolved.messageMode) {
    changes.push(`الرسالة=${nextResolved.messageMode === 'ai' ? 'AI' : 'قالب ثابت'}`);
  } else if (
    nextResolved.messageMode === 'template' &&
    prevResolved.messageTemplate !== nextResolved.messageTemplate
  ) {
    changes.push('تعديل القالب الثابت');
  }
  if (prevResolved.welcomeTemplate !== nextResolved.welcomeTemplate) {
    changes.push('تعديل قالب الترحيب');
  }
  if (prevResolved.recipientScope !== nextResolved.recipientScope) {
    changes.push(
      `المستلم=${nextResolved.recipientScope === 'manager_only' ? 'المدير فقط' : 'المدير وولي الأمر'}`
    );
  }
  if (prevResolved.cardUpdateMode !== nextResolved.cardUpdateMode) {
    changes.push(
      `بطاقة الطالب=${nextResolved.cardUpdateMode === 'manual' ? 'يدوي' : 'تلقائي'}`
    );
  }

  if (changes.length === 0) {
    return 'تحديث إعدادات مساعد السنتر (تطبيق أو مراجعة القيم الحالية)';
  }
  return `تحديث إعدادات مساعد السنتر: ${changes.join(' · ')}`.slice(0, 300);
}
