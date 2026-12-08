import { doc, serverTimestamp, setDoc, type WriteBatch } from 'firebase/firestore';
import { db } from '../firebase';
import {
  buildWhatsAppUrl,
  calcExamPercentage,
  createDocId,
  DEFAULT_WHATSAPP_CONFIG,
  FIELD_LIMITS,
  todayIsoDate,
  type AlertPriority,
  type AssessmentType,
  type CenterWhatsAppConfig,
  type SessionCriteriaKey,
  type SessionStudentEntry,
  type TaskCategory,
  type TeacherAlertRules,
} from '../types';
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
}): EntryAlertEvaluation {
  const { entry, enabledCriteria, examMaxScore, rules, methodology, extendedRules } = params;
  const effectiveThreshold = methodology?.thresholds?.examPassPercent ?? rules.examThresholdPercent;
  const has = (k: SessionCriteriaKey) => {
    if (!enabledCriteria.includes(k)) return false;
    const crit = methodology?.criteria.find((c) => c.key === k);
    return !crit || crit.enabled;
  };
  const reasons: string[] = [];
  let hasAbsenceIssue = false;
  let hasLowScoreIssue = false;

  // 1. Attendance rule
  if (has('attendance') && rules.attendanceRule !== 'off') {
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

  if (has('exam') && rules.examRule !== 'off' && examPct !== null) {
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
    if (has('recitation') && rules.recitationRule !== 'off') {
      const rec = entry.recitationStatus || 'أتقن التسميع';
      if (rec === 'لم يُسمّع') {
        reasons.push('لم يُسمّع المقرر');
      } else if (rec === 'تسميع متوسط' && rules.recitationRule === 'medium_or_below') {
        reasons.push('التسميع: متوسط ويحتاج مراجعة');
      }
    }

    // 4. Homework rule
    if (has('homework') && rules.homeworkRule !== 'off') {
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
    if (has('activity') && rules.activityRule !== 'off') {
      const act = entry.activityStatus || 'متفاعل';
      if (act === 'لم يشارك') {
        reasons.push('لم يشارك في التفاعل داخل الحصة');
      } else if (act === 'مشاركة محدودة' && rules.activityRule === 'limited_or_below') {
        reasons.push('مشاركة محدودة داخل الحصة');
      }
    }
  }

  // 6. Fees rule (applies even if excused/present, or skip if absent unless explicitly desired)
  if (has('fees') && rules.feesRule !== 'off' && isPresent) {
    const fee = entry.feeStatus || (entry.tuitionPaidAmount > 0 ? 'دفع' : 'لم يدفع');
    if (fee === 'لم يدفع') {
      reasons.push('لم يدفع مصاريف الحصة/الشهر');
    } else if (fee === 'دفع جزئي' && rules.feesRule === 'unpaid_or_partial') {
      reasons.push(`دفع جزئي للمصاريف (${entry.tuitionPaidAmount || 0} ج.م)`);
    }
  }

  // 7. Teacher Custom Criteria rule (evaluated from custom ratings embedded in notes)
  if (
    isPresent &&
    methodology &&
    (!extendedRules || extendedRules.customCriteriaRule !== 'off')
  ) {
    const threshold = extendedRules?.customCriteriaThreshold ?? 70;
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
  whatsAppConfig?: CenterWhatsAppConfig;
  teacherId: string;
  ownerId: string;
}): LiveStudentInstantAlert {
  const evaluation = evaluateEntryAlertReasons({
    entry: params.entry,
    enabledCriteria: params.enabledCriteria,
    examMaxScore: params.examMaxScore,
    rules: params.rules,
    methodology: params.methodology,
    extendedRules: params.extendedRules,
  });

  const payload = buildRuleTriggeredAlertFields({
    entry: params.entry,
    parentPhone: params.parentPhone,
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

  const safeSession = (params.sessionId || 'live').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeStudent = params.entry.studentId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const alertId = `palert_auto_${safeSession}_${safeStudent}`.slice(0, 128);
  const waUrl = buildWhatsAppUrl(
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



