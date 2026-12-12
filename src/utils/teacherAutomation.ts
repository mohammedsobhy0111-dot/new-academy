import { doc, serverTimestamp, setDoc, type WriteBatch } from 'firebase/firestore';
import { db } from '../firebase';
import type { Timestamp } from 'firebase/firestore';
import {
  buildWhatsAppUrl,
  calcExamPercentage,
  createDocId,
  DEFAULT_WHATSAPP_CONFIG,
  FIELD_LIMITS,
  resolveTeacherAlertRules,
  todayIsoDate,
  type AlertPriority,
  type AssessmentType,
  type CenterAlertRuleType,
  type CenterWhatsAppConfig,
  type ClassSession,
  type ParentAlert,
  type ResolvedCenterAssistantConfig,
  type SessionCriteriaKey,
  type SessionStudentEntry,
  type Student,
  type StudentRecord,
  type TaskCategory,
  type TeacherAlertRules,
  type TeacherProfile,
} from '../types';
import { getLocalTodayIso, subtractIsoDays } from './absenceAlertsEngine';
import {
  isRuleEnabledInAssistantConfig,
  renderAssistantTemplate,
  resolveAssistantConfig,
} from './assistantConfig';
import {
  extractCustomRatingsFromNotes,
  getCriterionLabel,
  stripCustomRatingsFromNotes,
  type TeacherMethodologyConfig,
} from './methodologyConfig';
import type { ExtendedTeacherAlertRules } from './monthlyReportAutomation';

export interface PrepPlanDescriptor {
  title: string;
  category: TaskCategory;
}

export function buildPrepTaskDescriptor(
  assessmentType: AssessmentType,
  sessionTitle: string,
  gradeLevel?: string
): PrepPlanDescriptor {
  const cleanTitle = sessionTitle.trim() || 'الحصة القادمة';
  const gradeSuffix = gradeLevel && gradeLevel !== 'الكل' ? ` (${gradeLevel})` : '';

  switch (assessmentType) {
    case 'امتحان حصة':
      return {
        title: `تجهيز أسئلة ونموذج امتحان حصة: ${cleanTitle}${gradeSuffix}`.slice(0, 200),
        category: 'امتحان',
      };
    case 'امتحان شامل':
      return {
        title: `تجهيز ومراجعة الامتحان الشامل وتوزيع الدرجات: ${cleanTitle}${gradeSuffix}`.slice(
          0,
          200
        ),
        category: 'امتحان',
      };
    case 'تسميع':
      return {
        title: `تجهيز فقرات وأسئلة التسميع: ${cleanTitle}${gradeSuffix}`.slice(0, 200),
        category: 'تحضير',
      };
    case 'نشاط تفاعلي':
      return {
        title: `تحضير أوراق وأدوات النشاط التفاعلي: ${cleanTitle}${gradeSuffix}`.slice(0, 200),
        category: 'تحضير',
      };
    case 'حصة':
    case 'حصة متابعة':
    default:
      return {
        title: `تحضير الشرح وملزمة الحصة: ${cleanTitle}${gradeSuffix}`.slice(0, 200),
        category: 'تحضير',
      };
  }
}

export function getSessionPrepConditionInfo(assessmentType: AssessmentType): {
  requiredCategory: TaskCategory;
  conditionTitle: string;
  conditionPrompt: string;
} {
  if (assessmentType === 'امتحان شامل') {
    return {
      requiredCategory: 'امتحان',
      conditionTitle: 'شرط قبل بدء الامتحان الشامل',
      conditionPrompt:
        'تأكد من تجهيز نموذج الامتحان الشامل، الدرجة النهائية، وأوراق الإجابة قبل اعتماد الرصد.',
    };
  }
  if (assessmentType === 'امتحان حصة') {
    return {
      requiredCategory: 'امتحان',
      conditionTitle: 'شرط قبل بدء امتحان الحصة',
      conditionPrompt:
        'تأكد من تحضير أسئلة امتحان الحصة وتحديد الدرجة النهائية قبل تسجيل نتائج الطلاب.',
    };
  }
  if (assessmentType === 'تسميع') {
    return {
      requiredCategory: 'تحضير',
      conditionTitle: 'شرط تحضير فقرة التسميع',
      conditionPrompt: 'تأكد من تجهيز نقاط التسميع المقررة قبل تقييم الطلاب.',
    };
  }
  if (assessmentType === 'نشاط تفاعلي') {
    return {
      requiredCategory: 'تحضير',
      conditionTitle: 'شرط تجهيز النشاط التفاعلي',
      conditionPrompt: 'تأكد من تجهيز متطلبات النشاط التفاعلي قبل تسجيل مشاركة الطلاب.',
    };
  }
  return {
    requiredCategory: 'تحضير',
    conditionTitle: 'شرط تحضير الحصة مسبقاً',
    conditionPrompt:
      'تأكد من تحضير محتوى الحصة وخطة الشرح (أو إنهاء مهمة التحضير المفتوحة) قبل رصد الحصة.',
  };
}

export async function createPrepTask(params: {
  assessmentType: AssessmentType;
  sessionTitle: string;
  gradeLevel?: string;
  dueDate?: string;
  teacherId?: string;
  ownerId: string;
}): Promise<string> {
  const id = createDocId('tsk');
  const desc = buildPrepTaskDescriptor(
    params.assessmentType,
    params.sessionTitle,
    params.gradeLevel
  );
  await setDoc(doc(db, 'teacher_tasks', id), {
    title: desc.title,
    category: desc.category,
    dueDate: (params.dueDate || todayIsoDate()).slice(0, 40),
    isDone: false,
    teacherId: (params.teacherId || '').slice(0, 128),
    ownerId: params.ownerId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export function attachTaskToBatch(
  batch: WriteBatch,
  params: {
    taskId?: string;
    title: string;
    category: TaskCategory;
    dueDate?: string;
    teacherId?: string;
    ownerId: string;
  }
): string {
  const id = (params.taskId || createDocId('tsk')).slice(0, 128);
  batch.set(doc(db, 'teacher_tasks', id), {
    title: params.title.trim().slice(0, 200),
    category: params.category,
    dueDate: (params.dueDate || todayIsoDate()).slice(0, 40),
    isDone: false,
    teacherId: (params.teacherId || '').slice(0, 128),
    ownerId: params.ownerId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return id;
}

export function buildAutoAbsenceAlertFields(params: {
  studentId: string;
  studentName: string;
  parentPhone?: string;
  sessionTitle: string;
  assessmentType: AssessmentType;
  gradeLevel: string;
  sessionDate: string;
  absenceReason?: string;
  teacherId: string;
  ownerId: string;
}) {
  const priority: AlertPriority = params.absenceReason?.trim() ? 'مهم' : 'عاجل';
  const reasonSnippet = params.absenceReason?.trim()
    ? ` (السبب المسجل: ${params.absenceReason.trim()})`
    : '';

  return {
    studentId: params.studentId.slice(0, 128),
    studentName: params.studentName.slice(0, FIELD_LIMITS.fullNameMax),
    parentPhone: (params.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax),
    title: `إشعار غياب تلقائي: ${params.studentName} — ${params.sessionTitle}`.slice(
      0,
      FIELD_LIMITS.titleMax
    ),
    message:
      `تحية طيبة لولي أمر الطالب ${params.studentName}، نحيطكم علماً بتغيب الطالب يوم ${params.sessionDate} عن ${params.assessmentType} «${params.sessionTitle}» (${params.gradeLevel})${reasonSnippet}. نرجو المتابعة والتواصل مع إدارة نيو أكاديمي.`.slice(
        0,
        FIELD_LIMITS.alertMessageMax
      ),
    priority,
    status: 'جديد' as const,
    teacherId: params.teacherId.slice(0, 128),
    ownerId: params.ownerId,
  };
}

export function buildAutoLowScoreAlertFields(params: {
  studentId: string;
  studentName: string;
  parentPhone?: string;
  sessionTitle: string;
  assessmentType: AssessmentType;
  score: number;
  maxScore: number;
  percentage: number;
  sessionDate: string;
  teacherId: string;
  ownerId: string;
}) {
  return {
    studentId: params.studentId.slice(0, 128),
    studentName: params.studentName.slice(0, FIELD_LIMITS.fullNameMax),
    parentPhone: (params.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax),
    title: `تنبيه نتيجة اختبار (${params.percentage}%): ${params.studentName}`.slice(
      0,
      FIELD_LIMITS.titleMax
    ),
    message:
      `تحية طيبة لولي أمر الطالب ${params.studentName}، حصل الطالب على ${params.score} من ${params.maxScore} (${params.percentage}%) في ${params.assessmentType} «${params.sessionTitle}» بتاريخ ${params.sessionDate}. نوصي بمتابعة المراجعة مع المعلم قبل الحصة القادمة.`.slice(
        0,
        FIELD_LIMITS.alertMessageMax
      ),
    priority: 'مهم' as AlertPriority,
    status: 'جديد' as const,
    teacherId: params.teacherId.slice(0, 128),
    ownerId: params.ownerId,
  };
}

export function buildAutoSessionReportAlertFields(params: {
  studentId: string;
  studentName: string;
  parentPhone?: string;
  sessionTitle: string;
  assessmentType: AssessmentType;
  gradeLevel: string;
  sessionDate: string;
  attendance: string;
  absenceReason?: string;
  examScore?: number;
  examMaxScore?: number;
  examPercentage?: number;
  homeworkStatus?: string;
  studiedStatus?: string;
  recitationStatus?: string;
  activityStatus?: string;
  feeSummary?: string;
  teacherNote?: string;
  includeFullReport: boolean;
  teacherId: string;
  ownerId: string;
}) {
  const hasExam =
    params.examScore !== undefined &&
    params.examMaxScore !== undefined &&
    params.examPercentage !== undefined;
  const isLowScore = hasExam && (params.examPercentage ?? 100) < 60;
  const priority: AlertPriority = isLowScore ? 'مهم' : 'عادي';

  const title = hasExam
    ? `تقرير نتيجة ${params.assessmentType} (${params.examPercentage}%): ${params.studentName}`
    : `تقرير الحصة اليومي: ${params.studentName} — ${params.sessionTitle}`;

  const lines: string[] = [
    `تحية طيبة لولي أمر الطالب ${params.studentName} (${params.gradeLevel})، إليكم تقرير ${params.assessmentType} «${params.sessionTitle}» بتاريخ ${params.sessionDate}:`,
    `• الحضور: ${params.attendance === 'غاب' ? 'لم يحضر' : params.attendance}${params.absenceReason ? ` (${params.absenceReason})` : ''}`,
  ];

  if (hasExam) {
    lines.push(
      `• درجة الامتحان: ${params.examScore} من ${params.examMaxScore} (${params.examPercentage}%)`
    );
  }
  if (params.includeFullReport) {
    if (params.homeworkStatus) lines.push(`• الواجب: ${params.homeworkStatus}`);
    if (params.studiedStatus) lines.push(`• المذاكرة: ${params.studiedStatus}`);
    if (params.recitationStatus) lines.push(`• التسميع: ${params.recitationStatus}`);
    if (params.activityStatus) lines.push(`• التفاعل: ${params.activityStatus}`);
    if (params.feeSummary) lines.push(`• المصاريف: ${params.feeSummary}`);
  }
  if (params.teacherNote?.trim()) {
    lines.push(`• ملاحظة المعلم: ${params.teacherNote.trim()}`);
  }

  return {
    studentId: params.studentId.slice(0, 128),
    studentName: params.studentName.slice(0, FIELD_LIMITS.fullNameMax),
    parentPhone: (params.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax),
    title: title.slice(0, FIELD_LIMITS.titleMax),
    message: lines.join('\n').slice(0, FIELD_LIMITS.alertMessageMax),
    priority,
    status: 'جديد' as const,
    teacherId: params.teacherId.slice(0, 128),
    ownerId: params.ownerId,
  };
}

export interface EntryAlertEvaluation {
  shouldNotify: boolean;
  reasons: string[];
  priority: AlertPriority;
  hasAbsenceIssue: boolean;
  hasLowScoreIssue: boolean;
  kind: 'absence' | 'low_score' | 'report';
}

export function evaluateEntryAlertReasons(params: {
  entry: SessionStudentEntry;
  enabledCriteria: SessionCriteriaKey[];
  examMaxScore: number;
  rules: TeacherAlertRules;
  methodology?: TeacherMethodologyConfig;
  extendedRules?: ExtendedTeacherAlertRules;
  assistantConfig?: ResolvedCenterAssistantConfig;
}): EntryAlertEvaluation {
  const {
    entry,
    enabledCriteria,
    examMaxScore,
    rules,
    methodology,
    extendedRules,
    assistantConfig,
  } = params;
  const cfg = assistantConfig || resolveAssistantConfig(null);
  const effectiveThreshold = assistantConfig
    ? cfg.examThresholdPercent
    : methodology?.thresholds?.examPassPercent ?? cfg.examThresholdPercent;
  const has = (k: SessionCriteriaKey) => {
    if (!enabledCriteria.includes(k)) return false;
    const crit = methodology?.criteria.find((c) => c.key === k);
    return !crit || crit.enabled;
  };
  const reasons: string[] = [];
  let hasAbsenceIssue = false;
  let hasLowScoreIssue = false;

  // 1. Attendance rule
  if (cfg.enableAttendanceAlerts && has('attendance') && rules.attendanceRule !== 'off') {
    if (entry.attendance === 'غاب') {
      hasAbsenceIssue = true;
      const reasonSuffix = entry.absenceReason?.trim()
        ? ` (${entry.absenceReason.trim()})`
        : '';
      reasons.push(`غياب عن الحصة${reasonSuffix}`);
    } else if (entry.attendance === 'اعتذر' && rules.attendanceRule === 'absent_or_excused') {
      hasAbsenceIssue = true;
      const reasonSuffix = entry.absenceReason?.trim()
        ? ` (${entry.absenceReason.trim()})`
        : '';
      reasons.push(`اعتذار عن الحضور${reasonSuffix}`);
    }
  }

  // Only check in-class criteria when student attended (or for fees if explicitly unpaid)
  const isPresent = entry.attendance === 'حضر' || !has('attendance');

  // 2. Exam score / percentage rule
  const examPct =
    entry.examScore !== undefined
      ? entry.examPercentage ?? calcExamPercentage(entry.examScore, entry.examMaxScore || examMaxScore)
      : null;

  if (cfg.enableExamAlerts && has('exam') && rules.examRule !== 'off' && examPct !== null) {
    if (examPct < effectiveThreshold) {
      hasLowScoreIssue = true;
      reasons.push(
        `درجة أقل من ${effectiveThreshold}% (${entry.examScore}/${entry.examMaxScore || examMaxScore} = ${examPct}%)`
      );
    } else if (rules.examRule === 'all_scored') {
      reasons.push(
        `نتيجة الاختبار: ${entry.examScore}/${entry.examMaxScore || examMaxScore} (${examPct}%)`
      );
    }
  }

  if (isPresent) {
    // 3. Recitation rule
    if (cfg.enableRecitationAlerts && has('recitation') && rules.recitationRule !== 'off') {
      const rec = entry.recitationStatus || 'أتقن التسميع';
      if (rec === 'لم يُسمّع') {
        reasons.push('لم يُسمّع المقرر');
      } else if (rec === 'تسميع متوسط' && rules.recitationRule === 'medium_or_below') {
        reasons.push('التسميع: متوسط ويحتاج مراجعة');
      }
    }

    // 4. Homework rule
    if (cfg.enableHomeworkAlerts && has('homework') && rules.homeworkRule !== 'off') {
      if (entry.homeworkStatus === 'لم يعمل الواجب') {
        reasons.push('لم يعمل الواجب المنزلي');
      } else if (
        entry.homeworkStatus === 'غير مكتمل' &&
        rules.homeworkRule === 'incomplete_or_below'
      ) {
        reasons.push('الواجب المنزلي غير مكتمل');
      }
    }

    // 5. Activity rule
    if (cfg.enableActivityAlerts && has('activity') && rules.activityRule !== 'off') {
      const act = entry.activityStatus || 'متفاعل';
      if (act === 'لم يشارك') {
        reasons.push('لم يشارك في التفاعل داخل الحصة');
      } else if (act === 'مشاركة محدودة' && rules.activityRule === 'limited_or_below') {
        reasons.push('مشاركة محدودة داخل الحصة');
      }
    }
  }

  // 6. Fees rule
  if (cfg.enableFeesAlerts && has('fees') && rules.feesRule !== 'off' && isPresent) {
    const fee = entry.feeStatus || (entry.tuitionPaidAmount > 0 ? 'دفع' : 'لم يدفع');
    if (fee === 'لم يدفع') {
      reasons.push('لم يدفع مصاريف الحصة/الشهر');
    } else if (fee === 'دفع جزئي' && cfg.feesTreatPartialAsDelay) {
      reasons.push(`دفع جزئي للمصاريف (${entry.tuitionPaidAmount || 0} ج.م)`);
    }
  }

  // 7. Teacher Custom Criteria rule (evaluated from custom ratings embedded in notes)
  if (
    isPresent &&
    methodology &&
    (!extendedRules || extendedRules.customCriteriaRule !== 'off')
  ) {
    const threshold = extendedRules?.customCriteriaThreshold ?? cfg.followupExamAvgBelow;
    const customRatings = extractCustomRatingsFromNotes(entry.notes);
    methodology.criteria
      .filter((c) => c.isCustom && c.enabled)
      .forEach((c) => {
        const val = customRatings[c.key];
        if (val !== undefined && val < threshold) {
          reasons.push(`${c.label}: أقل من المطلوب (${val}% / الحد ${threshold}%)`);
        }
      });
  }

  const shouldNotify = reasons.length > 0 || (rules.includeFullDailyReport && isPresent);
  const priority: AlertPriority =
    hasAbsenceIssue && !entry.absenceReason?.trim()
      ? 'عاجل'
      : hasAbsenceIssue || hasLowScoreIssue || reasons.length >= 2
      ? 'مهم'
      : reasons.length > 0
      ? 'مهم'
      : 'عادي';
  const kind: 'absence' | 'low_score' | 'report' = hasAbsenceIssue
    ? 'absence'
    : hasLowScoreIssue
    ? 'low_score'
    : 'report';

  return {
    shouldNotify,
    reasons,
    priority,
    hasAbsenceIssue,
    hasLowScoreIssue,
    kind,
  };
}

export function buildRuleTriggeredAlertFields(params: {
  entry: SessionStudentEntry;
  parentPhone?: string;
  sessionTitle: string;
  assessmentType: AssessmentType;
  gradeLevel: string;
  sessionDate: string;
  enabledCriteria: SessionCriteriaKey[];
  examMaxScore: number;
  rules: TeacherAlertRules;
  evaluation: EntryAlertEvaluation;
  methodology?: TeacherMethodologyConfig;
  extendedRules?: ExtendedTeacherAlertRules;
  teacherId: string;
  ownerId: string;
}) {
  const { entry, evaluation, enabledCriteria, examMaxScore, rules, methodology, extendedRules } =
    params;
  const has = (k: SessionCriteriaKey) => enabledCriteria.includes(k);
  const canReportCrit = (key: string, reportOpt = true) => {
    if (!methodology) return true;
    const crit = methodology.criteria.find((c) => c.key === key);
    return reportOpt && (!crit || (crit.enabled && crit.includeInReport));
  };

  const examPct =
    entry.examScore !== undefined
      ? entry.examPercentage ?? calcExamPercentage(entry.examScore, entry.examMaxScore || examMaxScore)
      : null;

  let title: string;
  if (evaluation.hasAbsenceIssue) {
    title = `إشعار غياب: ${entry.studentName} — ${params.sessionTitle}`;
  } else if (evaluation.reasons.length > 0) {
    title = `متابعة ولي الأمر (${evaluation.reasons.length} ملاحظات): ${entry.studentName}`;
  } else if (examPct !== null) {
    title = `تقرير نتيجة ${params.assessmentType} (${examPct}%): ${entry.studentName}`;
  } else {
    title = `تقرير الحصة اليومي: ${entry.studentName} — ${params.sessionTitle}`;
  }

  const lines: string[] = [];
  if (extendedRules?.customAlertPrefix?.trim()) {
    lines.push(extendedRules.customAlertPrefix.trim());
  }
  if (methodology?.reportOptions?.customIntroText?.trim()) {
    lines.push(methodology.reportOptions.customIntroText.trim());
  }

  lines.push(
    `تحية طيبة لولي أمر الطالب ${entry.studentName} (${params.gradeLevel})، بخصوص ${params.assessmentType} «${params.sessionTitle}» بتاريخ ${params.sessionDate}:`
  );

  if (evaluation.reasons.length > 0) {
    evaluation.reasons.forEach((reason) => {
      lines.push(`• ${reason}`);
    });
  }

  if (rules.includeFullDailyReport) {
    const rOpts = methodology?.reportOptions;
    if (
      has('attendance') &&
      !evaluation.hasAbsenceIssue &&
      canReportCrit('attendance', rOpts?.includeAttendanceSummary ?? true)
    ) {
      const lbl = methodology ? getCriterionLabel(methodology, 'attendance', 'الحضور') : 'الحضور';
      lines.push(`• ${lbl}: ${entry.attendance}`);
    }
    if (
      has('exam') &&
      examPct !== null &&
      !evaluation.reasons.some((r) => r.includes('الاختبار') || r.includes('درجة')) &&
      canReportCrit('exam', rOpts?.includeExamScores ?? true)
    ) {
      const lbl = methodology ? getCriterionLabel(methodology, 'exam', 'الدرجة') : 'الدرجة';
      lines.push(`• ${lbl}: ${entry.examScore}/${entry.examMaxScore || examMaxScore} (${examPct}%)`);
    }
    if (
      has('homework') &&
      !evaluation.reasons.some((r) => r.includes('الواجب')) &&
      canReportCrit('homework', rOpts?.includeHomework ?? true)
    ) {
      const lbl = methodology ? getCriterionLabel(methodology, 'homework', 'الواجب') : 'الواجب';
      lines.push(`• ${lbl}: ${entry.homeworkStatus}`);
    }
    if (has('studied') && canReportCrit('studied', rOpts?.includeStudied ?? true)) {
      const lbl = methodology ? getCriterionLabel(methodology, 'studied', 'المذاكرة') : 'المذاكرة';
      lines.push(`• ${lbl}: ${entry.studiedStatus}`);
    }
    if (
      has('recitation') &&
      entry.recitationStatus &&
      !evaluation.reasons.some((r) => r.includes('التسميع') || r.includes('يُسمّع')) &&
      canReportCrit('recitation', rOpts?.includeRecitation ?? true)
    ) {
      const lbl = methodology ? getCriterionLabel(methodology, 'recitation', 'التسميع') : 'التسميع';
      lines.push(`• ${lbl}: ${entry.recitationStatus}`);
    }
    if (
      has('activity') &&
      entry.activityStatus &&
      !evaluation.reasons.some((r) => r.includes('تفاعل') || r.includes('مشاركة')) &&
      canReportCrit('activity', rOpts?.includeActivity ?? true)
    ) {
      const lbl = methodology ? getCriterionLabel(methodology, 'activity', 'النشاط') : 'النشاط';
      lines.push(`• ${lbl}: ${entry.activityStatus}`);
    }
    if (
      has('fees') &&
      !evaluation.reasons.some((r) => r.includes('مصاريف') || r.includes('دفع')) &&
      canReportCrit('fees', rOpts?.includeFees ?? true)
    ) {
      const lbl = methodology ? getCriterionLabel(methodology, 'fees', 'المصاريف') : 'المصاريف';
      lines.push(
        `• ${lbl}: ${entry.feeStatus || 'لم يدفع'}${entry.tuitionPaidAmount > 0 ? ` (${entry.tuitionPaidAmount} ج.م)` : ''}`
      );
    }

    if (methodology && (rOpts?.includeCustomCriteria ?? true)) {
      const customRatings = extractCustomRatingsFromNotes(entry.notes);
      methodology.criteria
        .filter((c) => c.isCustom && c.enabled && c.includeInReport)
        .forEach((c) => {
          const val = customRatings[c.key];
          if (val !== undefined) {
            lines.push(`• ${c.label}: ${val}%`);
          }
        });
    }
  }

  const cleanHumanNote = stripCustomRatingsFromNotes(entry.notes);
  if (cleanHumanNote && (methodology?.reportOptions?.includeTeacherNotes ?? true)) {
    lines.push(`• ملاحظة المعلم: ${cleanHumanNote}`);
  }

  if (methodology?.reportOptions?.customFooterText?.trim()) {
    lines.push(methodology.reportOptions.customFooterText.trim());
  }

  return {
    studentId: entry.studentId.slice(0, 128),
    studentName: entry.studentName.slice(0, FIELD_LIMITS.fullNameMax),
    parentPhone: (params.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax),
    title: title.slice(0, FIELD_LIMITS.titleMax),
    message: lines.join('\n').slice(0, FIELD_LIMITS.alertMessageMax),
    priority: evaluation.priority,
    status: 'جديد' as const,
    teacherId: params.teacherId.slice(0, 128),
    ownerId: params.ownerId,
  };
}

export interface LiveStudentInstantAlert {
  alertId: string;
  evaluation: EntryAlertEvaluation;
  payload: ReturnType<typeof buildRuleTriggeredAlertFields>;
  waUrl: string;
}

export function buildSessionAlertDocId(
  sessionId: string,
  studentId: string,
  kind: 'absence' | 'report'
): string {
  const safeSession = (sessionId || 'live').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeStudent = (studentId || 'std').replace(/[^a-zA-Z0-9_-]/g, '_');
  const prefix = kind === 'absence' ? 'palert_abs' : 'palert_rep';
  return `${prefix}_${safeSession}_${safeStudent}`.slice(0, 128);
}

export function evaluateStudentLiveInstantAlert(params: {
  sessionId: string;
  entry: SessionStudentEntry;
  parentPhone?: string;
  sessionTitle: string;
  assessmentType: AssessmentType;
  gradeLevel: string;
  sessionDate: string;
  enabledCriteria: SessionCriteriaKey[];
  examMaxScore: number;
  rules: TeacherAlertRules;
  methodology?: TeacherMethodologyConfig;
  extendedRules?: ExtendedTeacherAlertRules;
  assistantConfig?: ResolvedCenterAssistantConfig;
  whatsAppConfig?: CenterWhatsAppConfig;
  teacherId: string;
  ownerId: string;
}): LiveStudentInstantAlert {
  const cfg = params.assistantConfig || resolveAssistantConfig(null);
  const evaluation = evaluateEntryAlertReasons({
    entry: params.entry,
    enabledCriteria: params.enabledCriteria,
    examMaxScore: params.examMaxScore,
    rules: params.rules,
    methodology: params.methodology,
    extendedRules: params.extendedRules,
    assistantConfig: cfg,
  });

  const payload = buildRuleTriggeredAlertFields({
    entry: params.entry,
    parentPhone: cfg.recipientScope === 'manager_only' ? '' : params.parentPhone,
    sessionTitle: params.sessionTitle,
    assessmentType: params.assessmentType,
    gradeLevel: params.gradeLevel,
    sessionDate: params.sessionDate,
    enabledCriteria: params.enabledCriteria,
    examMaxScore: params.examMaxScore,
    rules: params.rules,
    evaluation,
    methodology: params.methodology,
    extendedRules: params.extendedRules,
    teacherId: params.teacherId,
    ownerId: params.ownerId,
  });

  if (cfg.messageMode === 'template' && evaluation.reasons.length > 0) {
    payload.message = renderAssistantTemplate(cfg.messageTemplate, {
      studentName: params.entry.studentName,
      count: evaluation.reasons.length,
      ruleTitle: evaluation.hasAbsenceIssue ? 'الغياب' : params.assessmentType,
      groupName: params.sessionTitle,
      teacherName: '',
      periodDays: cfg.absencePeriodDays,
      dates: params.sessionDate,
      threshold: evaluation.hasLowScoreIssue ? cfg.examThresholdPercent : cfg.absenceThreshold,
      gradeLevel: params.gradeLevel,
    });
  }

  const alertId = buildSessionAlertDocId(
    params.sessionId,
    params.entry.studentId,
    evaluation.hasAbsenceIssue ? 'absence' : 'report'
  );
  const waUrl =
    cfg.recipientScope === 'manager_only'
      ? ''
      : buildWhatsAppUrl(
          params.parentPhone,
          payload.message,
          params.whatsAppConfig || DEFAULT_WHATSAPP_CONFIG
        );

  return {
    alertId,
    evaluation,
    payload,
    waUrl,
  };
}

export interface CenterRuleAlertCandidate {
  candidateKey: string;
  ruleType: CenterAlertRuleType;
  studentId: string;
  studentName: string;
  parentPhone: string;
  gradeLevel: string;
  groupName: string;
  teacherId: string;
  priority: AlertPriority;
  reasonSummary: string;
  sourceDate: string;
  sourceLabel: string;
  title: string;
  message: string;
  existingOpenAlert: ParentAlert | null;
}

export function buildCenterRuleAlertDocId(
  ruleType: CenterAlertRuleType,
  studentId: string,
  refDate: string
): string {
  const safeStudent = (studentId || 'std').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 44);
  const safeDate = (refDate || todayIsoDate()).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  const rand = Math.random().toString(36).slice(2, 6);
  return `palert_rule_${ruleType}_${safeStudent}_${safeDate}_${rand}`.slice(0, 128);
}

export function detectRuleCategoriesFromAlert(
  alert: Pick<ParentAlert, 'id' | 'title' | 'message'>
): CenterAlertRuleType[] {
  const matched = new Set<CenterAlertRuleType>();
  const id = (alert.id || '').toLowerCase();

  const prefixes: CenterAlertRuleType[] = [
    'attendance',
    'exam',
    'recitation',
    'homework',
    'activity',
    'fees',
  ];
  for (const rule of prefixes) {
    if (id.startsWith(`palert_rule_${rule}_`)) {
      matched.add(rule);
    }
  }
  if (id.startsWith('palert_abs_')) {
    matched.add('attendance');
  }

  const title = alert.title || '';
  const body = `${title}\n${alert.message || ''}`;

  if (/تنبيه غياب|إشعار غياب|غياب عن الحصة|اعتذار عن الحضور/.test(body)) {
    matched.add('attendance');
  }
  if (/تنبيه امتحان|نتيجة اختبار|تقرير نتيجة|درجة أقل من|درجة الامتحان/.test(body)) {
    matched.add('exam');
  }
  if (/تنبيه تسميع|لم يُسمّع|تسميع: متوسط|التسميع/.test(title) || /لم يُسمّع|تسميع: متوسط/.test(body)) {
    matched.add('recitation');
  }
  if (/تنبيه واجب|الواجب المنزلي غير مكتمل|لم يعمل الواجب/.test(body) || /تنبيه واجب/.test(title)) {
    matched.add('homework');
  }
  if (/تنبيه نشاط|تفاعل|لم يشارك في التفاعل|مشاركة محدودة/.test(body) || /تنبيه نشاط/.test(title)) {
    matched.add('activity');
  }
  if (/تنبيه مصاريف|لم يدفع مصاريف|دفع جزئي للمصاريف|تأخر سداد المصاريف/.test(body) || /تنبيه مصاريف/.test(title)) {
    matched.add('fees');
  }

  return Array.from(matched);
}

export function detectRuleCategoryFromAlert(
  alert: Pick<ParentAlert, 'id' | 'title' | 'message'>
): CenterAlertRuleType | null {
  const cats = detectRuleCategoriesFromAlert(alert);
  return cats[0] || null;
}

export function findOpenRuleAlert(
  alerts: ParentAlert[],
  studentId: string,
  ruleType: CenterAlertRuleType
): ParentAlert | undefined {
  return alerts.find(
    (alert) =>
      alert.studentId === studentId &&
      alert.status !== 'تمت المتابعة' &&
      detectRuleCategoriesFromAlert(alert).includes(ruleType)
  );
}

export function hasOpenRuleAlert(
  alerts: ParentAlert[],
  studentId: string,
  ruleType: CenterAlertRuleType
): boolean {
  return Boolean(findOpenRuleAlert(alerts, studentId, ruleType));
}

function tsToIsoDate(ts?: Timestamp): string {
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

function diffIsoDays(endIso: string, startIso: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec((endIso || '').trim().slice(0, 10));
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec((startIso || '').trim().slice(0, 10));
  if (!m1 || !m2) return 0;
  const d1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const d2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.max(0, Math.floor((d1 - d2) / 86400000));
}

export function scanAllRuleAlertTriggers(params: {
  students: Student[];
  sessions: ClassSession[];
  records: StudentRecord[];
  alerts: ParentAlert[];
  teacherProfiles: TeacherProfile[];
  scopedTeacherId?: string;
  assistantConfig?: ResolvedCenterAssistantConfig;
}): CenterRuleAlertCandidate[] {
  const {
    students,
    sessions,
    records,
    alerts,
    teacherProfiles,
    scopedTeacherId,
    assistantConfig,
  } = params;
  const cfg = assistantConfig || resolveAssistantConfig(null);
  const today = getLocalTodayIso();
  const periodStart = subtractIsoDays(today, Math.max(1, cfg.absencePeriodDays) - 1);

  const inLookback = (dateStr?: string): boolean => {
    const clean = (dateStr || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
    return clean >= periodStart && clean <= today;
  };

  const profileMap = new Map<string, TeacherProfile>();
  teacherProfiles.forEach((p) => profileMap.set(p.id, p));

  const sortedSessions = [...sessions].sort((a, b) =>
    (b.sessionDate || '').localeCompare(a.sessionDate || '')
  );
  const sortedExamRecords = [...records]
    .filter(
      (r) =>
        r.recordType === 'exam_grade' &&
        typeof r.score === 'number' &&
        typeof r.maxScore === 'number' &&
        r.maxScore > 0
    )
    .sort((a, b) => (b.dateLabel || '').localeCompare(a.dateLabel || ''));

  const targetStudents = scopedTeacherId
    ? students.filter(
        (s) =>
          s.teacherId === scopedTeacherId ||
          (Array.isArray(s.assignedTeacherIds) && s.assignedTeacherIds.includes(scopedTeacherId))
      )
    : students;

  const candidates: CenterRuleAlertCandidate[] = [];

  for (const student of targetStudents) {
    const resolvedTeacherId = scopedTeacherId || student.teacherId || '';
    const profile = resolvedTeacherId ? profileMap.get(resolvedTeacherId) : undefined;
    const teacherName = profile?.name || 'المعلم';
    const rules = resolveTeacherAlertRules(profile?.alertRules);
    const parentPhone =
      cfg.recipientScope === 'manager_only'
        ? ''
        : (student.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax);

    const studentSessions = sortedSessions
      .map((s) => ({
        session: s,
        entry: s.entries.find((e) => e.studentId === student.id),
      }))
      .filter((item): item is { session: ClassSession; entry: SessionStudentEntry } =>
        Boolean(item.entry)
      );

    const pushCandidate = (
      ruleType: CenterAlertRuleType,
      priority: AlertPriority,
      reasonSummary: string,
      sourceDate: string,
      sourceLabel: string,
      title: string,
      defaultMessage: string,
      templateVars: {
        count: number | string;
        dates: string[] | string;
        threshold: number | string;
      }
    ) => {
      if (!isRuleEnabledInAssistantConfig(ruleType, cfg)) return;
      const existingOpenAlert = findOpenRuleAlert(alerts, student.id, ruleType) || null;
      const ruleTitles: Record<CenterAlertRuleType, string> = {
        attendance: 'الغياب',
        exam: 'نتيجة الامتحان',
        recitation: 'التسميع',
        homework: 'الواجب المنزلي',
        activity: 'التفاعل والنشاط',
        fees: 'تأخر المصاريف',
      };
      const resolvedMessage =
        cfg.messageMode === 'template'
          ? renderAssistantTemplate(cfg.messageTemplate, {
              studentName: student.fullName,
              count: templateVars.count,
              ruleTitle: ruleTitles[ruleType],
              groupName: student.groupName,
              teacherName,
              periodDays: cfg.absencePeriodDays,
              dates: templateVars.dates,
              threshold: templateVars.threshold,
              gradeLevel: student.gradeLevel,
            })
          : defaultMessage;

      candidates.push({
        candidateKey: `${student.id}__${ruleType}`,
        ruleType,
        studentId: student.id,
        studentName: student.fullName,
        parentPhone,
        gradeLevel: student.gradeLevel,
        groupName: student.groupName,
        teacherId: resolvedTeacherId,
        priority,
        reasonSummary,
        sourceDate,
        sourceLabel,
        title: title.slice(0, FIELD_LIMITS.titleMax),
        message: resolvedMessage.slice(0, FIELD_LIMITS.alertMessageMax),
        existingOpenAlert,
      });
    };

    // 1. Attendance rule (lookback period absences OR consecutive absences)
    if (cfg.enableAttendanceAlerts && rules.attendanceRule !== 'off' && studentSessions.length > 0) {
      const absencesInPeriod = studentSessions.filter(({ session, entry }) => {
        if (!inLookback(session.sessionDate)) return false;
        const att = String(entry.attendance || '').trim();
        const isAbs = att === 'غاب' || att === 'غايب';
        const isExc = att === 'اعتذر' && rules.attendanceRule === 'absent_or_excused';
        return isAbs || isExc;
      });

      let consecutiveCount = 0;
      const consecutiveDates: string[] = [];
      for (const { session, entry } of studentSessions) {
        const att = String(entry.attendance || '').trim();
        const isAbs = att === 'غاب' || att === 'غايب';
        const isExc = att === 'اعتذر' && rules.attendanceRule === 'absent_or_excused';
        if (isAbs || isExc) {
          consecutiveCount += 1;
          consecutiveDates.push(session.sessionDate);
        } else {
          break;
        }
      }

      const periodTriggered = absencesInPeriod.length >= cfg.absenceThreshold;
      const streakTriggered =
        cfg.consecutiveAbsenceAlertEnabled &&
        consecutiveCount >= cfg.consecutiveAbsenceThreshold;

      if (periodTriggered || streakTriggered) {
        const hitList = periodTriggered
          ? absencesInPeriod
          : studentSessions.slice(0, consecutiveCount);
        const dates = hitList.map((h) => h.session.sessionDate).reverse();
        const latestItem = hitList[0];
        const latestReasons = Array.from(
          new Set(hitList.map((h) => (h.entry.absenceReason || '').trim()).filter(Boolean))
        );
        const reasonSnippet =
          latestReasons.length > 0 ? ` (${latestReasons.join(' · ')})` : '';
        const effectiveCount = periodTriggered ? absencesInPeriod.length : consecutiveCount;
        const urgentLimit = cfg.absenceThreshold + 2;
        const priority: AlertPriority =
          effectiveCount >= urgentLimit ||
          (streakTriggered && consecutiveCount >= cfg.atRiskConsecutiveAbsences)
            ? 'عاجل'
            : 'مهم';

        const reasonSummary = streakTriggered && !periodTriggered
          ? `غياب متتالي ${consecutiveCount} حصص (الحد ${cfg.consecutiveAbsenceThreshold})${reasonSnippet}`
          : `غياب ${absencesInPeriod.length} مرات خلال آخر ${cfg.absencePeriodDays} يوم (الحد ${cfg.absenceThreshold})${reasonSnippet}`;

        pushCandidate(
          'attendance',
          priority,
          reasonSummary,
          latestItem.session.sessionDate,
          latestItem.session.title,
          `تنبيه غياب (${effectiveCount} حصص): ${student.fullName} — ${student.groupName}`,
          `تحية طيبة لولي أمر الطالب ${student.fullName} (${student.gradeLevel})، نحيطكم علماً بتسجيل ${reasonSummary} في مجموعة ${student.groupName}. نرجو المتابعة والتواصل مع إدارة السنتر.`,
          {
            count: effectiveCount,
            dates,
            threshold: streakTriggered && !periodTriggered ? cfg.consecutiveAbsenceThreshold : cfg.absenceThreshold,
          }
        );
      }
    }

    // 2. Exam rule (full_score vs student_average comparison)
    if (cfg.enableExamAlerts && rules.examRule !== 'off') {
      const recExams = sortedExamRecords
        .filter((r) => r.studentId === student.id)
        .map((r) => {
          const score = Number(r.score);
          const maxScore = Number(r.maxScore);
          return {
            title: r.title,
            score,
            maxScore,
            percent: calcExamPercentage(score, maxScore) ?? 0,
            date: r.dateLabel || '',
          };
        });

      const sessExams = studentSessions
        .filter((item) => typeof item.entry.examScore === 'number')
        .map((item) => {
          const maxScore = item.entry.examMaxScore || item.session.examMaxScore || 100;
          const score = item.entry.examScore ?? 0;
          return {
            title: item.session.title,
            score,
            maxScore,
            percent: item.entry.examPercentage ?? calcExamPercentage(score, maxScore) ?? 0,
            date: item.session.sessionDate || '',
          };
        });

      const allExams = [...recExams, ...sessExams].sort((a, b) => b.date.localeCompare(a.date));
      const latestExam = allExams[0] || null;

      if (latestExam) {
        const priorExams = allExams.slice(1);
        const priorAvg =
          priorExams.length > 0
            ? Math.round(priorExams.reduce((sum, x) => sum + x.percent, 0) / priorExams.length)
            : null;
        const effectiveExamThreshold =
          cfg.examCompareMode === 'student_average' && priorAvg !== null
            ? Math.round(priorAvg * (cfg.examThresholdPercent / 100))
            : cfg.examThresholdPercent;

        const isBelow = latestExam.percent < effectiveExamThreshold;
        if (isBelow || rules.examRule === 'all_scored') {
          const priority: AlertPriority = isBelow ? 'مهم' : 'عادي';
          const compareLabel =
            cfg.examCompareMode === 'student_average' && priorAvg !== null
              ? `متوسطه السابق ${priorAvg}% (حد ${cfg.examThresholdPercent}% من المتوسط = ${effectiveExamThreshold}%)`
              : `${effectiveExamThreshold}% من الدرجة الكاملة`;
          const reasonSummary = isBelow
            ? `درجة أقل من ${compareLabel} (حصل على ${latestExam.percent}%)`
            : `رصد نتيجة امتحان (${latestExam.percent}%)`;
          const title = isBelow
            ? `تنبيه امتحان (${latestExam.percent}%): ${student.fullName}`
            : `تقرير نتيجة امتحان (${latestExam.percent}%): ${student.fullName}`;
          const message = isBelow
            ? `تحية طيبة لولي أمر الطالب ${student.fullName}، حصل الطالب على ${latestExam.score} من ${latestExam.maxScore} (${latestExam.percent}%) في «${latestExam.title}» بتاريخ ${latestExam.date}، وهي أقل من الحد المطلوب (${compareLabel}). نوصي بمتابعة المراجعة مع المعلم.`
            : `تحية طيبة لولي أمر الطالب ${student.fullName}، نحيطكم بنتيجة الطالب في «${latestExam.title}» بتاريخ ${latestExam.date}: ${latestExam.score} من ${latestExam.maxScore} (${latestExam.percent}%).`;

          pushCandidate(
            'exam',
            priority,
            reasonSummary,
            latestExam.date,
            latestExam.title,
            title,
            message,
            {
              count: `${latestExam.percent}%`,
              dates: latestExam.date,
              threshold: `${effectiveExamThreshold}%`,
            }
          );
        }
      }
    }

    // 3. Recitation rule (enabled + trigger count within lookback window)
    if (cfg.enableRecitationAlerts && rules.recitationRule !== 'off') {
      const recHits = studentSessions.filter((item) => {
        if (!inLookback(item.session.sessionDate)) return false;
        const att = String(item.entry.attendance || '').trim();
        if (att !== 'حضر' && att !== 'حاضر') return false;
        const recStatus = item.entry.recitationStatus;
        if (!recStatus) return false;
        return (
          recStatus === 'لم يُسمّع' ||
          (recStatus === 'تسميع متوسط' && rules.recitationRule === 'medium_or_below')
        );
      });

      if (recHits.length >= cfg.recitationTriggerCount) {
        const latestRecItem = recHits[0];
        const recStatus = latestRecItem.entry.recitationStatus || 'لم يُسمّع';
        const dates = recHits.map((h) => h.session.sessionDate).reverse();
        pushCandidate(
          'recitation',
          recStatus === 'لم يُسمّع' ? 'مهم' : 'عادي',
          `التسميع: ${recHits.length} مرة (${recStatus}) — ${latestRecItem.session.title}`,
          latestRecItem.session.sessionDate,
          latestRecItem.session.title,
          `تنبيه تسميع (${recHits.length} حصص · ${recStatus}): ${student.fullName}`,
          `تحية طيبة لولي أمر الطالب ${student.fullName}، تم تسجيل عدم إتقان التسميع (${recStatus}) ${recHits.length} مرة خلال آخر ${cfg.absencePeriodDays} يوم (آخرها حصة «${latestRecItem.session.title}» بتاريخ ${latestRecItem.session.sessionDate}). نرجو المتابعة لضمان التحضير قبل الحصة القادمة.`,
          {
            count: recHits.length,
            dates,
            threshold: cfg.recitationTriggerCount,
          }
        );
      }
    }

    // 4. Homework rule (enabled + trigger count within lookback window)
    if (cfg.enableHomeworkAlerts && rules.homeworkRule !== 'off') {
      const hwHits = studentSessions.filter((item) => {
        if (!inLookback(item.session.sessionDate)) return false;
        const att = String(item.entry.attendance || '').trim();
        if (att !== 'حضر' && att !== 'حاضر') return false;
        const hw = item.entry.homeworkStatus;
        return (
          hw === 'لم يعمل الواجب' ||
          (hw === 'غير مكتمل' && rules.homeworkRule === 'incomplete_or_below')
        );
      });

      if (hwHits.length >= cfg.homeworkTriggerCount) {
        const latestHwItem = hwHits[0];
        const hw = latestHwItem.entry.homeworkStatus;
        const dates = hwHits.map((h) => h.session.sessionDate).reverse();
        pushCandidate(
          'homework',
          hw === 'لم يعمل الواجب' ? 'مهم' : 'عادي',
          `الواجب: ${hwHits.length} مرة (${hw}) — ${latestHwItem.session.title}`,
          latestHwItem.session.sessionDate,
          latestHwItem.session.title,
          `تنبيه واجب (${hwHits.length} حصص · ${hw}): ${student.fullName}`,
          `تحية طيبة لولي أمر الطالب ${student.fullName}، تكرر تقصير الواجب المنزلي («${hw}») ${hwHits.length} مرة خلال آخر ${cfg.absencePeriodDays} يوم (آخرها حصة «${latestHwItem.session.title}» بتاريخ ${latestHwItem.session.sessionDate}). نرجو متابعة إنجاز الواجب بانتظام.`,
          {
            count: hwHits.length,
            dates,
            threshold: cfg.homeworkTriggerCount,
          }
        );
      }
    }

    // 5. Activity rule (enabled + trigger count within lookback window)
    if (cfg.enableActivityAlerts && rules.activityRule !== 'off') {
      const actHits = studentSessions.filter((item) => {
        if (!inLookback(item.session.sessionDate)) return false;
        const att = String(item.entry.attendance || '').trim();
        if (att !== 'حضر' && att !== 'حاضر') return false;
        const act = item.entry.activityStatus;
        if (!act) return false;
        return (
          act === 'لم يشارك' ||
          (act === 'مشاركة محدودة' && rules.activityRule === 'limited_or_below')
        );
      });

      if (actHits.length >= cfg.activityTriggerCount) {
        const latestActItem = actHits[0];
        const act = latestActItem.entry.activityStatus || 'لم يشارك';
        const dates = actHits.map((h) => h.session.sessionDate).reverse();
        pushCandidate(
          'activity',
          'عادي',
          `النشاط: ${actHits.length} مرة (${act}) — ${latestActItem.session.title}`,
          latestActItem.session.sessionDate,
          latestActItem.session.title,
          `تنبيه نشاط (${actHits.length} حصص · ${act}): ${student.fullName}`,
          `تحية طيبة لولي أمر الطالب ${student.fullName}، لوحظ ضعف التفاعل والنشاط («${act}») ${actHits.length} مرة خلال آخر ${cfg.absencePeriodDays} يوم (آخرها حصة «${latestActItem.session.title}» بتاريخ ${latestActItem.session.sessionDate}). نشجع الطالب على المشاركة المستمرة داخل الحصة.`,
          {
            count: actHits.length,
            dates,
            threshold: cfg.activityTriggerCount,
          }
        );
      }
    }

    // 6. Fees rule (delay days threshold + whether partial counts as delayed)
    if (cfg.enableFeesAlerts && rules.feesRule !== 'off') {
      const isStudentUnpaid = student.tuitionStatus === 'غير مدفوع';
      const isStudentPartial = student.tuitionStatus === 'جزئي' && cfg.feesTreatPartialAsDelay;
      const remaining = Math.max(
        0,
        (Number(student.tuitionAmountDue) || 0) - (Number(student.tuitionAmountPaid) || 0)
      );

      const latestPaymentRec = records
        .filter((r) => r.studentId === student.id && r.recordType === 'tuition_payment')
        .sort((a, b) => (b.dateLabel || '').localeCompare(a.dateLabel || ''))[0];

      const unpaidSessions = studentSessions.filter((item) => {
        const f = item.entry.feeStatus;
        return f === 'لم يدفع' || (f === 'دفع جزئي' && cfg.feesTreatPartialAsDelay);
      });
      const oldestUnpaidSession = unpaidSessions[unpaidSessions.length - 1];

      const refDate =
        latestPaymentRec?.dateLabel ||
        oldestUnpaidSession?.session.sessionDate ||
        student.dayOneRecordedDate ||
        tsToIsoDate(student.createdAt) ||
        today;

      const delayDays = diffIsoDays(today, refDate);

      if ((isStudentUnpaid || isStudentPartial) && delayDays >= cfg.feesDelayDays) {
        const feeDesc = isStudentUnpaid ? 'غير مدفوع' : 'دفع جزئي';
        pushCandidate(
          'fees',
          isStudentUnpaid ? 'مهم' : 'عادي',
          `المصاريف: ${feeDesc} (متبقي ${remaining} ج.م · تأخير ${delayDays} يوم)`,
          refDate,
          student.groupName,
          `تنبيه مصاريف (${feeDesc}): ${student.fullName}`,
          `تحية طيبة لولي أمر الطالب ${student.fullName}، نذكّركم بحالة سداد المصاريف (${feeDesc}) المتأخرة منذ ${delayDays} يوم — المبلغ المتبقي ${remaining} ج.م من إجمالي ${student.tuitionAmountDue} ج.م. نرجو تسوية المتبقي مع إدارة السنتر.`,
          {
            count: `${remaining} ج.م`,
            dates: refDate,
            threshold: `${cfg.feesDelayDays} يوم`,
          }
        );
      } else if (student.tuitionStatus !== 'مدفوع' && unpaidSessions.length > 0) {
        const targetSess = unpaidSessions[0];
        const sessDelayDays = diffIsoDays(today, targetSess.session.sessionDate);
        if (sessDelayDays >= cfg.feesDelayDays) {
          const feeStatus = targetSess.entry.feeStatus || 'لم يدفع';
          pushCandidate(
            'fees',
            feeStatus === 'لم يدفع' ? 'مهم' : 'عادي',
            `مصاريف الحصة: ${feeStatus} (تأخير ${sessDelayDays} يوم)`,
            targetSess.session.sessionDate,
            targetSess.session.title,
            `تنبيه مصاريف (${feeStatus}): ${student.fullName}`,
            `تحية طيبة لولي أمر الطالب ${student.fullName}، نحيطكم علماً بأن مصاريف حصة «${targetSess.session.title}» بتاريخ ${targetSess.session.sessionDate} مسجلة بحالة: «${feeStatus}» (تأخير ${sessDelayDays} يوم). نرجو المتابعة مع إدارة السنتر.`,
            {
              count: `${sessDelayDays} يوم`,
              dates: targetSess.session.sessionDate,
              threshold: `${cfg.feesDelayDays} يوم`,
            }
          );
        }
      }
    }
  }

  return candidates;
}



