import {
  calcExamPercentage,
  computeStudentMetrics,
  getPercentageTierLabel,
  matchesTeacherOwnership,
  studentBelongsToTeacher,
  type AcademicStatus,
  type Accomplishment,
  type Announcement,
  type AuditLogEntry,
  type ClassGroup,
  type ClassSession,
  type FormResponse,
  type Honor,
  type LessonSummary,
  type ParentAlert,
  type PortalRegistration,
  type RecordType,
  type ScheduleItem,
  type SessionAssessmentType,
  type Student,
  type StudentRecord,
  type StudentTeacherLink,
  type SupportMessage,
  type SurveyForm,
  type TeacherPageTab,
  type TeacherProfile,
  type TeacherTask,
} from '../types';
import {
  isSystemConfigTab,
  type TeacherMethodologyConfig,
} from './methodologyConfig';

export interface DiagnosticPoint {
  id: string;
  title: string;
  detail: string;
  metricBadge: string;
  category: 'academic' | 'attendance' | 'financial' | 'content' | 'operations';
}

export interface ActionNeedItem {
  id: string;
  priority: 'عاجل' | 'مهم' | 'تحسين';
  title: string;
  reason: string;
  metricBadge: string;
  targetSection?:
    | 'students'
    | 'sessions'
    | 'parent_alerts'
    | 'registrations'
    | 'content'
    | 'groups'
    | 'manual';
  targetContentTab?: 'schedules' | 'announcements' | 'summaries' | 'honors';
}

export interface Teacher360Diagnostics {
  scopeName: string;
  scopeSubject: string;
  overallHealthScore: number;
  healthLabel: 'أداء استثنائي' | 'أداء قوي ومستقر' | 'متوسط ويحتاج تطوير' | 'يحتاج تدخلاً عاجلاً';
  metrics: {
    totalStudents: number;
    totalGroups: number;
    activeGroups: number;
    totalSessions: number;
    attendanceRate: number;
    presentCount: number;
    excusedCount: number;
    absentCount: number;
    examCount: number;
    examAvgRate: number;
    comprehensiveExamCount: number;
    comprehensiveAvgRate: number;
    homeworkRate: number;
    studiedRate: number;
    recitationRate: number;
    activityRate: number;
    totalDue: number;
    totalPaid: number;
    totalRemaining: number;
    collectionRate: number;
    paidCount: number;
    partialCount: number;
    unpaidCount: number;
  };
  inventory: {
    sessionsByType: Record<SessionAssessmentType, number>;
    manualRecordsByType: Record<RecordType, number>;
    totalManualRecords: number;
    writtenSessionNotes: number;
    writtenEntryNotes: number;
    documentedAbsenceReasons: number;
    totalWrittenNotes: number;
    summariesCount: number;
    publishedSummariesCount: number;
    totalKeyPointsWritten: number;
    honorsCount: number;
    publishedHonorsCount: number;
    announcementsCount: number;
    pinnedAnnouncementsCount: number;
    accomplishmentsCount: number;
    schedulesCount: number;
    activeSchedulesCount: number;
    pageTabsCount: number;
    completedTopicsCount: number;
    upcomingTopicsCount: number;
    tasksTotal: number;
    tasksDone: number;
    tasksPending: number;
    alertsTotal: number;
    alertsPending: number;
    alertsUrgent: number;
    alertsResolved: number;
    alertResolutionRate: number;
    registrationsTotal: number;
    registrationsNew: number;
    registrationsContacted: number;
    registrationsEnrolled: number;
    supportTotal: number;
    supportUnread: number;
    supportReplied: number;
    formsCount: number;
    activeFormsCount: number;
    formResponsesCount: number;
    auditLogsCount: number;
    totalTrackedItemsCount: number;
  };
  tierCounts: Record<AcademicStatus, number>;
  gradeInsights: Array<{
    grade: string;
    studentCount: number;
    attendanceRate: number;
    absences: number;
    avgLevel: number | null;
    remainingDue: number;
  }>;
  strengths: DiagnosticPoint[];
  weaknesses: DiagnosticPoint[];
  needsActionPlan: ActionNeedItem[];
}

export interface ComputeDiagnostics360Params {
  teacher?: TeacherProfile | null;
  students: Student[];
  records: StudentRecord[];
  sessions: ClassSession[];
  groups: ClassGroup[];
  parentAlerts: ParentAlert[];
  studentLinks?: StudentTeacherLink[];
  schedules?: ScheduleItem[];
  registrations?: PortalRegistration[];
  honors?: Honor[];
  summaries?: LessonSummary[];
  announcements?: Announcement[];
  accomplishments?: Accomplishment[];
  teacherTasks?: TeacherTask[];
  supportMessages?: SupportMessage[];
  forms?: SurveyForm[];
  formResponses?: FormResponse[];
  auditLogs?: AuditLogEntry[];
  teacherPageTabs?: TeacherPageTab[];
  methodology?: TeacherMethodologyConfig;
  selectedMonth?: string; // 'all' | 'YYYY-MM'
  selectedGrade?: string; // 'الكل' | grade
}

export function computeTeacher360Diagnostics({
  teacher = null,
  students,
  records,
  sessions,
  groups,
  parentAlerts,
  studentLinks = [],
  schedules = [],
  registrations = [],
  honors = [],
  summaries = [],
  announcements = [],
  accomplishments = [],
  teacherTasks = [],
  supportMessages = [],
  forms = [],
  formResponses = [],
  auditLogs = [],
  teacherPageTabs = [],
  methodology,
  selectedMonth = 'all',
  selectedGrade = 'الكل',
}: ComputeDiagnostics360Params): Teacher360Diagnostics {
  // 1. Scope datasets to teacher (if provided) or entire center
  const baseStudents = teacher
    ? students.filter((s) => studentBelongsToTeacher(s, teacher.id, studentLinks))
    : students;

  const gradeFilteredStudents =
    selectedGrade === 'الكل'
      ? baseStudents
      : baseStudents.filter((s) => s.gradeLevel === selectedGrade);
  const studentIdSet = new Set(gradeFilteredStudents.map((s) => s.id));

  const scopeSessions = (
    teacher
      ? sessions.filter((s) =>
          matchesTeacherOwnership(s.teacherId, teacher, s.instructorName, s.title)
        )
      : sessions
  ).filter((s) => {
    const matchM = selectedMonth === 'all' || (s.sessionDate || '').startsWith(selectedMonth);
    const matchG =
      selectedGrade === 'الكل' || s.gradeLevel === 'الكل' || s.gradeLevel === selectedGrade;
    return matchM && matchG;
  });

  const scopeRecords = (
    teacher ? records.filter((r) => r.teacherId === teacher.id) : records
  ).filter((r) => {
    const matchM = selectedMonth === 'all' || (r.dateLabel || '').startsWith(selectedMonth);
    const matchG = selectedGrade === 'الكل' || studentIdSet.has(r.studentId);
    return matchM && matchG;
  });

  const scopeGroups = teacher ? groups.filter((g) => g.teacherId === teacher.id) : groups;
  const scopeAlerts = (
    teacher ? parentAlerts.filter((a) => a.teacherId === teacher.id) : parentAlerts
  ).filter((a) => {
    const iso = a.createdAt?.toDate ? a.createdAt.toDate().toISOString().slice(0, 7) : '';
    const matchM = selectedMonth === 'all' || !iso || iso === selectedMonth;
    const matchG = selectedGrade === 'الكل' || Boolean(a.studentId && studentIdSet.has(a.studentId));
    return matchM && matchG;
  });

  const scopeSchedules = teacher
    ? schedules.filter((s) =>
        matchesTeacherOwnership(s.teacherId, teacher, s.instructor, s.title)
      )
    : schedules;
  const scopeRegistrations = teacher
    ? registrations.filter((r) =>
        matchesTeacherOwnership(r.teacherId, teacher, r.teacherName, r.subjectName)
      )
    : registrations;
  const scopeHonors = teacher
    ? honors.filter((h) => h.teacherId === teacher.id)
    : honors;
  const scopeSummaries = teacher
    ? summaries.filter((s) =>
        matchesTeacherOwnership(s.teacherId, teacher, s.subject, s.title)
      )
    : summaries;
  const scopeAnnouncements = teacher
    ? announcements.filter((a) => a.teacherId === teacher.id)
    : announcements;
  const scopeAccomplishments = teacher
    ? accomplishments.filter((a) =>
        matchesTeacherOwnership(a.teacherId, teacher, a.subjectOrTrack, a.title)
      )
    : accomplishments;
  const scopeTasks = teacher
    ? teacherTasks.filter((t) => t.teacherId === teacher.id)
    : teacherTasks;
  const scopeSupport = teacher
    ? supportMessages.filter(
        (m) =>
          m.teacherId === teacher.id ||
          matchesTeacherOwnership(m.teacherId, teacher, m.teacherName, m.subjectName)
      )
    : supportMessages;
  const scopeForms = teacher
    ? forms.filter((f) => !f.teacherId || f.teacherId === teacher.id)
    : forms;
  const scopeResponses = teacher
    ? formResponses.filter((r) => !r.teacherId || r.teacherId === teacher.id)
    : formResponses;
  const scopeAudit = teacher
    ? auditLogs.filter((a) => a.teacherId === teacher.id)
    : auditLogs;
  const scopePageTabs = teacherPageTabs.filter(
    (t) => !isSystemConfigTab(t) && (!teacher || t.teacherId === teacher.id)
  );

  // 2. Compute core academic, attendance, criteria, & financial totals
  const sessionsByType: Record<SessionAssessmentType, number> = {
    'حصة': 0,
    'حصة متابعة': 0,
    'امتحان حصة': 0,
    'امتحان شامل': 0,
    تسميع: 0,
    'نشاط تفاعلي': 0,
  };

  let attTotal = 0;
  let presentCount = 0;
  let excusedCount = 0;
  let absentCount = 0;

  let hwCount = 0;
  let hwSum = 0;
  let studiedCount = 0;
  let studiedSum = 0;
  let recitCount = 0;
  let recitSum = 0;
  let actCount = 0;
  let actSum = 0;

  let examCount = 0;
  let examPctSum = 0;
  let comprehensiveExamCount = 0;
  let comprehensivePctSum = 0;

  let writtenSessionNotes = 0;
  let writtenEntryNotes = 0;
  let documentedAbsenceReasons = 0;
  let sessionCollectedTotal = 0;

  scopeSessions.forEach((sess) => {
    const aType: SessionAssessmentType = sess.assessmentType || 'حصة متابعة';
    sessionsByType[aType] = (sessionsByType[aType] || 0) + 1;
    if (sess.sessionNotes?.trim()) writtenSessionNotes += 1;

    const criteria = sess.enabledCriteria || ['attendance', 'homework', 'studied'];
    const hasExam =
      criteria.includes('exam') || aType === 'امتحان حصة' || aType === 'امتحان شامل';

    sess.entries.forEach((entry) => {
      if (selectedGrade !== 'الكل' && !studentIdSet.has(entry.studentId)) return;

      if (entry.notes?.trim()) writtenEntryNotes += 1;
      if (entry.absenceReason?.trim()) documentedAbsenceReasons += 1;
      if (Number(entry.tuitionPaidAmount) > 0) {
        sessionCollectedTotal += Number(entry.tuitionPaidAmount) || 0;
      }

      if (criteria.includes('attendance') || !sess.enabledCriteria) {
        attTotal += 1;
        if (entry.attendance === 'حضر') presentCount += 1;
        else if (entry.attendance === 'اعتذر') excusedCount += 1;
        else absentCount += 1;
      }

      if (criteria.includes('homework') && entry.homeworkStatus !== 'لا يوجد واجب') {
        hwCount += 1;
        if (entry.homeworkStatus === 'عمل الواجب') hwSum += 100;
        else if (entry.homeworkStatus === 'غير مكتمل') hwSum += 50;
      }

      if (criteria.includes('studied')) {
        studiedCount += 1;
        if (entry.studiedStatus === 'كان مذاكر') studiedSum += 100;
        else if (entry.studiedStatus === 'نصف مذاكرة') studiedSum += 50;
      }

      if (entry.recitationStatus) {
        recitCount += 1;
        if (entry.recitationStatus === 'أتقن التسميع') recitSum += 100;
        else if (entry.recitationStatus === 'تسميع متوسط') recitSum += 60;
      }

      if (entry.activityStatus) {
        actCount += 1;
        if (entry.activityStatus === 'تفاعل ممتاز') actSum += 100;
        else if (entry.activityStatus === 'متفاعل') actSum += 80;
        else if (entry.activityStatus === 'مشاركة محدودة') actSum += 45;
      }

      const maxS = entry.examMaxScore ?? sess.examMaxScore;
      if (
        hasExam &&
        typeof entry.examScore === 'number' &&
        typeof maxS === 'number' &&
        maxS > 0
      ) {
        const pct = entry.examPercentage ?? calcExamPercentage(entry.examScore, maxS) ?? 0;
        examCount += 1;
        examPctSum += pct;
        if (aType === 'امتحان شامل' || sess.title.includes('شامل')) {
          comprehensiveExamCount += 1;
          comprehensivePctSum += pct;
        }
      }
    });
  });

  const manualRecordsByType: Record<RecordType, number> = {
    exam_grade: 0,
    tuition_payment: 0,
    attendance: 0,
    homework: 0,
    custom: 0,
  };

  let recordCollectedTotal = 0;

  scopeRecords.forEach((r) => {
    manualRecordsByType[r.recordType] = (manualRecordsByType[r.recordType] || 0) + 1;
    if (r.notes?.trim()) writtenEntryNotes += 1;
    if (r.recordType === 'tuition_payment') {
      recordCollectedTotal += Number(r.amount) || 0;
    } else if (
      r.recordType === 'exam_grade' &&
      typeof r.maxScore === 'number' &&
      r.maxScore > 0
    ) {
      const pct = calcExamPercentage(r.score, r.maxScore);
      if (pct !== null) {
        examCount += 1;
        examPctSum += pct;
        if (r.title.includes('شامل')) {
          comprehensiveExamCount += 1;
          comprehensivePctSum += pct;
        }
      }
    }
  });

  const totalDue = gradeFilteredStudents.reduce(
    (acc, s) => acc + Math.max(0, Number(s.tuitionAmountDue) || 0),
    0
  );
  const totalPaid =
    selectedMonth === 'all'
      ? gradeFilteredStudents.reduce(
          (acc, s) => acc + Math.max(0, Number(s.tuitionAmountPaid) || 0),
          0
        )
      : sessionCollectedTotal + recordCollectedTotal;

  const totalRemaining =
    selectedMonth === 'all'
      ? gradeFilteredStudents.reduce(
          (acc, s) =>
            acc +
            Math.max(
              0,
              (Number(s.tuitionAmountDue) || 0) - (Number(s.tuitionAmountPaid) || 0)
            ),
          0
        )
      : Math.max(0, totalDue - totalPaid);

  const collectionRate =
    totalDue > 0
      ? Math.min(100, Math.round((totalPaid / totalDue) * 100))
      : totalPaid > 0
      ? 100
      : 0;

  const paidCount = gradeFilteredStudents.filter((s) => s.tuitionStatus === 'مدفوع').length;
  const partialCount = gradeFilteredStudents.filter((s) => s.tuitionStatus === 'جزئي').length;
  const unpaidCount = gradeFilteredStudents.filter((s) => s.tuitionStatus === 'غير مدفوع').length;

  const attendanceRate = attTotal > 0 ? Math.round((presentCount / attTotal) * 100) : 0;
  const examAvgRate = examCount > 0 ? Math.round(examPctSum / examCount) : 0;
  const comprehensiveAvgRate =
    comprehensiveExamCount > 0
      ? Math.round(comprehensivePctSum / comprehensiveExamCount)
      : 0;
  const homeworkRate = hwCount > 0 ? Math.round(hwSum / hwCount) : 0;
  const studiedRate = studiedCount > 0 ? Math.round(studiedSum / studiedCount) : 0;
  const recitationRate = recitCount > 0 ? Math.round(recitSum / recitCount) : 0;
  const activityRate = actCount > 0 ? Math.round(actSum / actCount) : 0;

  // 3. Tier & Grade Breakdown
  const tierCounts: Record<AcademicStatus, number> = {
    ممتاز: 0,
    'جيد جدا': 0,
    جيد: 0,
    'يحتاج متابعة': 0,
    متعثر: 0,
  };

  const gradeStatsMap = new Map<
    string,
    {
      grade: string;
      studentCount: number;
      attPresent: number;
      attTotal: number;
      absences: number;
      levelSum: number;
      levelCount: number;
      remainingDue: number;
    }
  >();

  gradeFilteredStudents.forEach((st) => {
    const m = computeStudentMetrics(st.id, scopeSessions, scopeRecords, methodology);
    const tier =
      m.overallLevelPercent !== null
        ? getPercentageTierLabel(m.overallLevelPercent, methodology?.thresholds).label
        : st.academicStatus || 'جيد';
    tierCounts[tier] = (tierCounts[tier] || 0) + 1;

    const g = st.gradeLevel || 'غير محدد';
    if (!gradeStatsMap.has(g)) {
      gradeStatsMap.set(g, {
        grade: g,
        studentCount: 0,
        attPresent: 0,
        attTotal: 0,
        absences: 0,
        levelSum: 0,
        levelCount: 0,
        remainingDue: 0,
      });
    }
    const gRow = gradeStatsMap.get(g)!;
    gRow.studentCount += 1;
    gRow.attPresent += m.attendedCount;
    gRow.attTotal += m.totalSessions;
    gRow.absences += m.absentCount;
    gRow.remainingDue += Math.max(
      0,
      (Number(st.tuitionAmountDue) || 0) - (Number(st.tuitionAmountPaid) || 0)
    );
    if (m.overallLevelPercent !== null) {
      gRow.levelSum += m.overallLevelPercent;
      gRow.levelCount += 1;
    }
  });

  const gradeInsights = Array.from(gradeStatsMap.values())
    .map((g) => ({
      grade: g.grade,
      studentCount: g.studentCount,
      attendanceRate: g.attTotal > 0 ? Math.round((g.attPresent / g.attTotal) * 100) : 0,
      absences: g.absences,
      avgLevel: g.levelCount > 0 ? Math.round(g.levelSum / g.levelCount) : null,
      remainingDue: g.remainingDue,
    }))
    .sort((a, b) => b.studentCount - a.studentCount);

  // 4. Content & Operational Inventory
  const alertsPending = scopeAlerts.filter((a) => a.status === 'جديد').length;
  const alertsUrgent = scopeAlerts.filter((a) => a.priority === 'عاجل' && a.status !== 'تمت المتابعة').length;
  const alertsResolved = scopeAlerts.filter((a) => a.status === 'تمت المتابعة').length;
  const alertResolutionRate =
    scopeAlerts.length > 0 ? Math.round((alertsResolved / scopeAlerts.length) * 100) : 100;

  const tasksDone = scopeTasks.filter((t) => t.isDone).length;
  const tasksPending = scopeTasks.length - tasksDone;

  const registrationsNew = scopeRegistrations.filter((r) => r.status === 'جديد').length;
  const registrationsContacted = scopeRegistrations.filter(
    (r) => r.status === 'تم التواصل'
  ).length;
  const registrationsEnrolled = scopeRegistrations.filter(
    (r) => r.status === 'مسجل بالسنتر'
  ).length;

  const supportUnread = scopeSupport.filter((m) => m.status === 'جديد').length;
  const supportReplied = scopeSupport.filter((m) => m.status === 'تم الرد').length;

  const publishedSummariesCount = scopeSummaries.filter((s) => s.isPublished).length;
  const totalKeyPointsWritten = scopeSummaries.reduce(
    (acc, s) => acc + (Array.isArray(s.keyPoints) ? s.keyPoints.length : 0),
    0
  );
  const publishedHonorsCount = scopeHonors.filter((h) => h.isPublished).length;
  const pinnedAnnouncementsCount = scopeAnnouncements.filter((a) => a.isPinned).length;
  const activeSchedulesCount = scopeSchedules.filter((s) => s.isActive).length;
  const completedTopicsCount = scopePageTabs.reduce(
    (acc, t) => acc + (Array.isArray(t.completedTopics) ? t.completedTopics.length : 0),
    0
  );
  const upcomingTopicsCount = scopePageTabs.reduce(
    (acc, t) => acc + (Array.isArray(t.upcomingTopics) ? t.upcomingTopics.length : 0),
    0
  );
  const activeFormsCount = scopeForms.filter((f) => f.isActive).length;

  const totalWrittenNotes = writtenSessionNotes + writtenEntryNotes + documentedAbsenceReasons;
  const totalTrackedItemsCount =
    gradeFilteredStudents.length +
    scopeSessions.length +
    scopeRecords.length +
    scopeAlerts.length +
    scopeSummaries.length +
    scopeHonors.length +
    scopeAnnouncements.length +
    scopeAccomplishments.length +
    scopeTasks.length +
    scopeRegistrations.length +
    scopeSupport.length +
    scopeForms.length +
    scopeResponses.length +
    scopePageTabs.length +
    scopeSchedules.length +
    totalWrittenNotes;

  // 5. Overall Health Score (0-100)
  const scoreComponents: Array<{ val: number; w: number }> = [];
  if (attTotal > 0) scoreComponents.push({ val: attendanceRate, w: 30 });
  if (examCount > 0) scoreComponents.push({ val: examAvgRate, w: 30 });
  if (hwCount > 0) scoreComponents.push({ val: homeworkRate, w: 15 });
  if (totalDue > 0) scoreComponents.push({ val: collectionRate, w: 15 });
  if (scopeAlerts.length > 0) scoreComponents.push({ val: alertResolutionRate, w: 10 });

  const overallHealthScore =
    scoreComponents.length > 0
      ? Math.round(
          scoreComponents.reduce((acc, c) => acc + c.val * c.w, 0) /
            scoreComponents.reduce((acc, c) => acc + c.w, 0)
        )
      : gradeFilteredStudents.length > 0
      ? 72
      : 0;

  const healthLabel: Teacher360Diagnostics['healthLabel'] =
    overallHealthScore >= 85
      ? 'أداء استثنائي'
      : overallHealthScore >= 70
      ? 'أداء قوي ومستقر'
      : overallHealthScore >= 50
      ? 'متوسط ويحتاج تطوير'
      : 'يحتاج تدخلاً عاجلاً';

  // 6. Automated Strengths, Weaknesses & Actionable Needs ("محتاجين إيه")
  const strengths: DiagnosticPoint[] = [];
  const weaknesses: DiagnosticPoint[] = [];
  const needsActionPlan: ActionNeedItem[] = [];

  // Attendance analysis
  if (attTotal > 0) {
    if (attendanceRate >= 85) {
      strengths.push({
        id: 'str_att',
        title: 'التزام مرتفع بالحضور',
        detail: `نسبة حضور قوية (${attendanceRate}%) عبر ${scopeSessions.length} حصة مرصودة (${presentCount} حضور مقابل ${absentCount} غياب).`,
        metricBadge: `${attendanceRate}% حضور`,
        category: 'attendance',
      });
    } else if (attendanceRate < 75) {
      weaknesses.push({
        id: 'wk_att',
        title: 'انخفاض ملحوظ في نسبة الحضور',
        detail: `بلغت نسبة الحضور ${attendanceRate}% فقط مع تسجيل ${absentCount} حالة غياب من أصل ${attTotal} سجل حضور.`,
        metricBadge: `${absentCount} غياب`,
        category: 'attendance',
      });
      needsActionPlan.push({
        id: 'act_att',
        priority: 'عاجل',
        title: 'إطلاق متابعة فورية لحالات الغياب المتكرر',
        reason: `يوجد ${absentCount} حالة غياب مسجلة؛ نحتاج تفعيل تنبيهات الغياب والتواصل مع أولياء الأمور لرفع الحضور فوق 85%.`,
        metricBadge: `${attendanceRate}% حالياً`,
        targetSection: 'parent_alerts',
      });
    }
  } else if (gradeFilteredStudents.length > 0) {
    weaknesses.push({
      id: 'wk_no_sessions',
      title: 'لم يتم رصد حصص حضور بعد',
      detail: `يوجد ${gradeFilteredStudents.length} طالب مسجل بدون حصص حضور أو تقييمات مرصودة حتى الآن.`,
      metricBadge: '0 حصص',
      category: 'attendance',
    });
    needsActionPlan.push({
      id: 'act_first_sess',
      priority: 'عاجل',
      title: 'بدء رصد الحصص والحضور بالكود',
      reason: 'نحتاج تسجيل أول حصة متابعة لتفعيل حساب النسب المئوية والتقارير الشهرية للطلاب.',
      metricBadge: '+ حصة جديدة',
      targetSection: 'sessions',
    });
  }

  // Grade Hotspot analysis
  const highestAbsenceGrade = [...gradeInsights]
    .filter((g) => g.absences > 0)
    .sort((a, b) => b.absences - a.absences)[0];
  if (highestAbsenceGrade && highestAbsenceGrade.absences >= 3) {
    weaknesses.push({
      id: 'wk_grade_abs',
      title: `أعلى معدل غياب في ${highestAbsenceGrade.grade}`,
      detail: `سجّل ${highestAbsenceGrade.grade} عدد ${highestAbsenceGrade.absences} حالة غياب (نسبة حضور ${highestAbsenceGrade.attendanceRate}%).`,
      metricBadge: `${highestAbsenceGrade.absences} غياب`,
      category: 'attendance',
    });
  }

  const strongestGrade = [...gradeInsights]
    .filter((g) => g.attendanceRate >= 85 && g.studentCount > 0)
    .sort((a, b) => b.attendanceRate - a.attendanceRate)[0];
  if (strongestGrade) {
    strengths.push({
      id: 'str_best_grade',
      title: `تميّز انضباط ${strongestGrade.grade}`,
      detail: `أعلى انضباط بين الصفوف بنسبة حضور ${strongestGrade.attendanceRate}% لعدد ${strongestGrade.studentCount} طالب.`,
      metricBadge: `${strongestGrade.attendanceRate}%`,
      category: 'attendance',
    });
  }

  // Exam & Academic analysis
  if (examCount > 0) {
    if (examAvgRate >= 75) {
      strengths.push({
        id: 'str_exam',
        title: 'تفوق في متوسط درجات الامتحانات',
        detail: `حقق الطلاب متوسط ${examAvgRate}% عبر ${examCount} تقييم اختبار${
          comprehensiveExamCount > 0 ? ` (منها ${comprehensiveExamCount} امتحان شامل بمتوسط ${comprehensiveAvgRate}%)` : ''
        }.`,
        metricBadge: `${examAvgRate}% متوسط`,
        category: 'academic',
      });
    } else if (examAvgRate < 65) {
      weaknesses.push({
        id: 'wk_exam',
        title: 'تراجع متوسط درجات الامتحانات',
        detail: `متوسط الامتحانات الحالي ${examAvgRate}% عبر ${examCount} تقييم، وهو أقل من المستوى المستهدف (75%).`,
        metricBadge: `${examAvgRate}%`,
        category: 'academic',
      });
      needsActionPlan.push({
        id: 'act_exam_remedial',
        priority: 'عاجل',
        title: 'عقد حصة مراجعة وحل نماذج للطلاب الأقل من 65%',
        reason: `متوسط الامتحانات (${examAvgRate}%) يشير إلى حاجة الطلاب لتثبيت المفاهيم الأساسية قبل الاختبار الشامل القادم.`,
        metricBadge: `${examCount} اختبار`,
        targetSection: 'sessions',
      });
    }
  } else if (scopeSessions.length > 0) {
    weaknesses.push({
      id: 'wk_no_exams',
      title: 'لا توجد امتحانات مرصودة بالدرجات',
      detail: 'الحصص المسجلة تفتقر إلى اختبارات قصيرة أو امتحانات شاملة لقياس التحصيل العلمي بنسبة مئوية.',
      metricBadge: '0 امتحانات',
      category: 'academic',
    });
    needsActionPlan.push({
      id: 'act_add_exam',
      priority: 'مهم',
      title: 'إضافة امتحان حصة أو امتحان شامل',
      reason: 'رصد درجات امتحان قصير يرفع دقة التقييم العام ويُفعّل تكريم الأوائل في لوحة الشرف.',
      metricBadge: 'قياس المستوى',
      targetSection: 'sessions',
    });
  }

  // Homework, Studied, Recitation, Activity analysis
  if (hwCount > 0) {
    if (homeworkRate >= 80) {
      strengths.push({
        id: 'str_hw',
        title: 'انضباط ممتاز في تسليم الواجبات',
        detail: `بلغت نسبة التزام الطلاب بالواجب المنزلي ${homeworkRate}% خلال التقييمات المرصودة.`,
        metricBadge: `${homeworkRate}% واجب`,
        category: 'academic',
      });
    } else if (homeworkRate < 65) {
      weaknesses.push({
        id: 'wk_hw',
        title: 'ضعف الالتزام بالواجب المنزلي',
        detail: `نسبة أداء الواجب المنزلي ${homeworkRate}% فقط؛ مما يؤثر مباشرة على استيعاب الدروس.`,
        metricBadge: `${homeworkRate}%`,
        category: 'academic',
      });
      needsActionPlan.push({
        id: 'act_hw',
        priority: 'مهم',
        title: 'تشديد متابعة الواجب المنزلي وإشعار ولي الأمر',
        reason: `نحتاج مراجعة الواجب في بداية كل حصة وتفعيل التنبيه التلقائي عند عدم الحل.`,
        metricBadge: `${homeworkRate}% حالياً`,
        targetSection: 'sessions',
      });
    }
  }

  if (studiedCount > 0 && studiedRate < 65) {
    weaknesses.push({
      id: 'wk_studied',
      title: 'تراجع مؤشر المذاكرة والاستعداد',
      detail: `نسبة الاستعداد والمذاكرة قبل الحصة وصلت إلى ${studiedRate}% فقط.`,
      metricBadge: `${studiedRate}% مذاكرة`,
      category: 'academic',
    });
  } else if (studiedCount > 0 && studiedRate >= 80) {
    strengths.push({
      id: 'str_studied',
      title: 'جاهزية ومذاكرة عالية قبل الحصص',
      detail: `سجّل الطلاب نسبة ${studiedRate}% في بند المذاكرة والاستعداد.`,
      metricBadge: `${studiedRate}%`,
      category: 'academic',
    });
  }

  if (recitCount > 0 && recitationRate >= 80) {
    strengths.push({
      id: 'str_recit',
      title: 'قوة في التسميع والحفظ الدوري',
      detail: `نسبة إتقان التسميع بلغت ${recitationRate}% عبر ${recitCount} تقييم تسميع.`,
      metricBadge: `${recitationRate}% تسميع`,
      category: 'academic',
    });
  } else if (recitCount > 0 && recitationRate < 65) {
    weaknesses.push({
      id: 'wk_recit',
      title: 'حاجة لتكثيف فقرات التسميع',
      detail: `متوسط إتقان التسميع ${recitationRate}%؛ يُفضل تخصيص وقت إضافي للتسميع الشفهي والتحريري.`,
      metricBadge: `${recitationRate}%`,
      category: 'academic',
    });
  }

  if (actCount > 0 && activityRate >= 75) {
    strengths.push({
      id: 'str_act',
      title: 'تفاعل ومشاركة قوية داخل الحصة',
      detail: `حقق الطلاب ${activityRate}% في مؤشر النشاط التفاعلي والمشاركة.`,
      metricBadge: `${activityRate}% تفاعل`,
      category: 'academic',
    });
  }

  // Academic tiers
  const topTierCount = (tierCounts['ممتاز'] || 0) + (tierCounts['جيد جدا'] || 0);
  const weakTierCount = (tierCounts['يحتاج متابعة'] || 0) + (tierCounts['متعثر'] || 0);
  if (gradeFilteredStudents.length > 0 && topTierCount / gradeFilteredStudents.length >= 0.5) {
    strengths.push({
      id: 'str_tiers',
      title: 'قاعدة طلابية متفوقة (ممتاز / جيد جداً)',
      detail: `${topTierCount} من أصل ${gradeFilteredStudents.length} طالب ضمن فئتي الامتياز والجيد جداً.`,
      metricBadge: `${Math.round((topTierCount / gradeFilteredStudents.length) * 100)}% متفوقون`,
      category: 'academic',
    });
  }
  if (weakTierCount > 0) {
    weaknesses.push({
      id: 'wk_weak_students',
      title: `وجود ${weakTierCount} طالب في نطاق المتابعة أو التعثر`,
      detail: `يصنف ${tierCounts['يحتاج متابعة'] || 0} طالب «يحتاج متابعة» و${tierCounts['متعثر'] || 0} «متعثر» طبقاً لنسب التقييم.`,
      metricBadge: `${weakTierCount} طلاب`,
      category: 'academic',
    });
    needsActionPlan.push({
      id: 'act_support_weak',
      priority: 'مهم',
      title: `وضع خطة دعم مركزة لعدد ${weakTierCount} طالب`,
      reason: 'إرسال تقاريرهم التفصيلية لأولياء الأمور ومتابعة واجباتهم وحضورهم بشكل أسبوعي.',
      metricBadge: `${weakTierCount} حالة`,
      targetSection: 'students',
    });
  }

  // Financial analysis
  if (totalDue > 0) {
    if (collectionRate >= 80) {
      strengths.push({
        id: 'str_fin',
        title: 'انتظام مالي ونسبة تحصيل قوية',
        detail: `تم تحصيل ${totalPaid.toLocaleString('en-US')} ج.م بنسبة ${collectionRate}% من إجمالي المستحق (${paidCount} طالب مسدد بالكامل).`,
        metricBadge: `${collectionRate}% تحصيل`,
        category: 'financial',
      });
    } else if (totalRemaining > 0) {
      weaknesses.push({
        id: 'wk_fin',
        title: 'تأخر في تحصيل المصاريف الدراسية',
        detail: `نسبة التحصيل ${collectionRate}% فقط؛ يتبقى ${totalRemaining.toLocaleString('en-US')} ج.م لدى ${unpaidCount + partialCount} طالب (${unpaidCount} غير مدفوع · ${partialCount} جزئي).`,
        metricBadge: `${totalRemaining.toLocaleString('en-US')} ج.م`,
        category: 'financial',
      });
      needsActionPlan.push({
        id: 'act_fin',
        priority: collectionRate < 50 ? 'عاجل' : 'مهم',
        title: `متابعة تحصيل ${totalRemaining.toLocaleString('en-US')} ج.م متبقية`,
        reason: `تذكير أولياء الأمور لعدد ${unpaidCount + partialCount} طالب عبر تقرير المصاريف الشهري.`,
        metricBadge: `${unpaidCount + partialCount} طالب`,
        targetSection: 'students',
      });
    }
  }

  // Alerts, Support, Registrations, Tasks & Content analysis
  if (scopeAlerts.length > 0 && alertResolutionRate >= 80 && alertsPending === 0) {
    strengths.push({
      id: 'str_alerts',
      title: 'استجابة سريعة لتنبيهات أولياء الأمور',
      detail: `تمت متابعة ${alertsResolved} تنبيه بنسبة إنجاز ${alertResolutionRate}% بدون تنبيهات معلقة.`,
      metricBadge: `${alertResolutionRate}% إنجاز`,
      category: 'operations',
    });
  }
  if (alertsPending > 0) {
    weaknesses.push({
      id: 'wk_alerts',
      title: `${alertsPending} تنبيهات أولياء أمور بانتظار الإرسال/المتابعة`,
      detail: `من بينها ${alertsUrgent} تنبيه عاجل لم يُغلق بعد عبر الواتساب أو المتابعة.`,
      metricBadge: `${alertsPending} تنبيه`,
      category: 'operations',
    });
    needsActionPlan.push({
      id: 'act_alerts',
      priority: alertsUrgent > 0 ? 'عاجل' : 'مهم',
      title: `إغلاق وإرسال ${alertsPending} تنبيه غياب ومتابعة`,
      reason: 'سرعة إخطار ولي الأمر تحسن الانضباط وتمنع تكرار الغياب في الحصص التالية.',
      metricBadge: `${alertsUrgent} عاجل`,
      targetSection: 'parent_alerts',
    });
  }

  if (registrationsNew > 0) {
    needsActionPlan.push({
      id: 'act_regs',
      priority: 'مهم',
      title: `التواصل مع ${registrationsNew} طلب تسجيل جديد`,
      reason: 'طلبات واردة من البوابة لم تُراجع بعد؛ متابعتها ترفع عدد الطلاب النشطين.',
      metricBadge: `${registrationsNew} جديد`,
      targetSection: 'registrations',
    });
  }

  if (supportUnread > 0) {
    weaknesses.push({
      id: 'wk_support',
      title: `${supportUnread} رسائل دعم واستفسار غير مقروءة`,
      detail: 'استفسارات مرسلة من الطلاب أو أولياء الأمور تحتاج رداً سريعاً.',
      metricBadge: `${supportUnread} رسالة`,
      category: 'operations',
    });
    needsActionPlan.push({
      id: 'act_support',
      priority: 'عاجل',
      title: `الرد على ${supportUnread} استفسارات دعم واردة`,
      reason: 'سرعة التواصل مع أولياء الأمور تعزز الثقة والاحترافية.',
      metricBadge: `${supportUnread} بانتظار الرد`,
      targetSection: 'registrations',
    });
  }

  if (tasksPending > 0) {
    needsActionPlan.push({
      id: 'act_tasks',
      priority: 'تحسين',
      title: `إتمام ${tasksPending} مهام تحضير/امتحان مفتوحة`,
      reason: `تم إنجاز ${tasksDone} من ${scopeTasks.length} مهمة؛ إغلاق المتبقي يضمن جاهزية الحصص القادمة.`,
      metricBadge: `${tasksPending} مهمة`,
      targetSection: 'sessions',
    });
  } else if (tasksDone > 0) {
    strengths.push({
      id: 'str_tasks',
      title: 'اكتمال خطة التحضير والمهام',
      detail: `تم إنجاز جميع المهام التحضيرية المسجلة (${tasksDone} مهمة منجزة بالكامل).`,
      metricBadge: '100% مهام',
      category: 'operations',
    });
  }

  // Content richness (summaries, honors, forms, notes)
  if (publishedSummariesCount > 0 || publishedHonorsCount > 0) {
    strengths.push({
      id: 'str_content',
      title: 'إثراء المحتوى التعليمي وتحفيز الأوائل',
      detail: `نُشر ${publishedSummariesCount} ملخص درس (${totalKeyPointsWritten} نقطة تركيز) و${publishedHonorsCount} تكريم في لوحة الشرف${
        scopeForms.length > 0 ? ` مع ${scopeForms.length} استبيان (${scopeResponses.length} رد)` : ''
      }.`,
      metricBadge: `${publishedSummariesCount + publishedHonorsCount} منشور`,
      category: 'content',
    });
  } else if (gradeFilteredStudents.length > 0) {
    weaknesses.push({
      id: 'wk_content',
      title: 'نقص في ملخصات الدروس وتكريم الأوائل المنشورة',
      detail: 'لم يتم نشر ملخصات دروس مكتوبة أو شهادات لوحة شرف في هذا النطاق بعد.',
      metricBadge: 'محتوى 0',
      category: 'content',
    });
    needsActionPlan.push({
      id: 'act_summaries',
      priority: 'تحسين',
      title: 'نشر ملخصات الدروس وإعلان الأوائل في لوحة الشرف',
      reason: 'ملخصات الدروس ترفع تفاعل الطلاب وأولياء الأمور داخل البوابة بشكل ملحوظ.',
      metricBadge: 'محتوى تعليمي',
      targetSection: 'content',
      targetContentTab: 'summaries',
    });
  }

  if (totalWrittenNotes > 0) {
    strengths.push({
      id: 'str_notes',
      title: 'توثيق تفصيلي للملاحظات وأسباب الغياب',
      detail: `تم تدوين ${totalWrittenNotes} ملاحظة مكتوبة وتوثيق سبب غياب عبر الحصص والسجلات.`,
      metricBadge: `${totalWrittenNotes} ملاحظة`,
      category: 'content',
    });
  }

  // Ensure lists are cleanly populated even on fresh accounts
  if (strengths.length === 0) {
    strengths.push({
      id: 'str_ready',
      title: 'جاهزية الهيكل والبيانات الأساسية',
      detail: `الحساب مجهز بعدد ${gradeFilteredStudents.length} طالب و${scopeGroups.length} مجموعة و${activeSchedulesCount} موعد جدول.`,
      metricBadge: 'جاهز للعمل',
      category: 'operations',
    });
  }

  if (weaknesses.length === 0) {
    weaknesses.push({
      id: 'wk_none',
      title: 'لا توجد فجوات حرجة مرصودة حالياً',
      detail: 'كافة المؤشرات التشغيلية والأكاديمية والمالية ضمن النطاق الآمن والمستقر.',
      metricBadge: 'مؤشرات سليمة',
      category: 'operations',
    });
  }

  if (needsActionPlan.length === 0) {
    needsActionPlan.push({
      id: 'act_maintain',
      priority: 'تحسين',
      title: 'الاستمرار في الرصد الدوري وتكريم المتفوقين',
      reason: 'المعدلات الحالية ممتازة؛ يُنصح بتكريم أوائل الشهر ونشر استطلاع رأي لقياس رضا أولياء الأمور.',
      metricBadge: 'استمرارية',
      targetSection: 'content',
      targetContentTab: 'honors',
    });
  }

  // Sort action plan by priority: عاجل -> مهم -> تحسين
  const priorityOrder: Record<ActionNeedItem['priority'], number> = {
    عاجل: 0,
    مهم: 1,
    تحسين: 2,
  };
  needsActionPlan.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

  return {
    scopeName: teacher ? teacher.name : 'سنتر نيو أكاديمي بالكامل',
    scopeSubject: teacher ? teacher.subject : 'جميع المواد الدراسية',
    overallHealthScore,
    healthLabel,
    metrics: {
      totalStudents: gradeFilteredStudents.length,
      totalGroups: scopeGroups.length,
      activeGroups: scopeGroups.filter((g) => g.isActive).length,
      totalSessions: scopeSessions.length,
      attendanceRate,
      presentCount,
      excusedCount,
      absentCount,
      examCount,
      examAvgRate,
      comprehensiveExamCount,
      comprehensiveAvgRate,
      homeworkRate,
      studiedRate,
      recitationRate,
      activityRate,
      totalDue,
      totalPaid,
      totalRemaining,
      collectionRate,
      paidCount,
      partialCount,
      unpaidCount,
    },
    inventory: {
      sessionsByType,
      manualRecordsByType,
      totalManualRecords: scopeRecords.length,
      writtenSessionNotes,
      writtenEntryNotes,
      documentedAbsenceReasons,
      totalWrittenNotes,
      summariesCount: scopeSummaries.length,
      publishedSummariesCount,
      totalKeyPointsWritten,
      honorsCount: scopeHonors.length,
      publishedHonorsCount,
      announcementsCount: scopeAnnouncements.length,
      pinnedAnnouncementsCount,
      accomplishmentsCount: scopeAccomplishments.length,
      schedulesCount: scopeSchedules.length,
      activeSchedulesCount,
      pageTabsCount: scopePageTabs.length,
      completedTopicsCount,
      upcomingTopicsCount,
      tasksTotal: scopeTasks.length,
      tasksDone,
      tasksPending,
      alertsTotal: scopeAlerts.length,
      alertsPending,
      alertsUrgent,
      alertsResolved,
      alertResolutionRate,
      registrationsTotal: scopeRegistrations.length,
      registrationsNew,
      registrationsContacted,
      registrationsEnrolled,
      supportTotal: scopeSupport.length,
      supportUnread,
      supportReplied,
      formsCount: scopeForms.length,
      activeFormsCount,
      formResponsesCount: scopeResponses.length,
      auditLogsCount: scopeAudit.length,
      totalTrackedItemsCount,
    },
    tierCounts,
    gradeInsights,
    strengths,
    weaknesses,
    needsActionPlan,
  };
}
