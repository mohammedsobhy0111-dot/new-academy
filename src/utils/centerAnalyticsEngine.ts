import {
  ALL_MONTH_ORDER,
  calcPct,
  getMonthPeriodKey,
  type CenterAlert,
  type CenterAutomationRules,
  type CenterSession,
  type CenterSessionEntry,
  type CenterStudent,
  type CenterTeacher,
  type MonthlyTeacherSnapshot,
  type ScorecardExamPoint,
  type ScorecardSessionItem,
  type StudentDigitalScorecardData,
  type StudentMonthlyReportData,
  type TeacherDiagnosticIssue,
  type TermName,
} from '../types/center';

export interface TeacherLiveAnalytics {
  teacher: CenterTeacher;
  activeStudentCount: number;
  activeMonthRevenue: number;
  activeMonthExpectedRevenue: number;
  activeMonthRemaining: number;
  activeTeacherPayout: number;
  activeSessionsCount: number;
  avgExamPercent: number | null;
  attendancePercent: number | null;
  unexcusedAbsenceRate: number;
  homeworkRate: number | null;
  studentGrowthPercent: number;
  salaryGrowthPercent: number;
  timeline: MonthlyTeacherSnapshot[];
}

/**
 * Computes monthly timeline & live KPIs per teacher.
 * Past months come from historicalSnapshots; active month blends realistic cohort baseline
 * scaled smoothly by live students/sessions/fees in state so every interactive edit
 * immediately moves all charts, revenues, student growth %, and teacher salary growth %.
 */
export function computeTeacherLiveAnalytics(
  teacher: CenterTeacher,
  allStudents: CenterStudent[],
  allSessions: CenterSession[],
  activeTerm: TermName,
  activeMonth: string
): TeacherLiveAnalytics {
  const teacherStudents = allStudents.filter((s) => s.teacherId === teacher.id);
  const teacherSessions = allSessions.filter((s) => s.teacherId === teacher.id);
  const monthKey = getMonthPeriodKey(activeTerm, activeMonth);

  const monthSessions = teacherSessions.filter(
    (s) => s.term === activeTerm && s.monthLabel === activeMonth
  );

  // Actual live student payments & expected revenue in active month
  let actualMonthPaid = 0;
  let actualMonthExpected = 0;
  teacherStudents.forEach((st) => {
    const due = Number(st.monthlyFeeAmount) || teacher.monthlyFeeDefault || 250;
    const paid = Number(st.paidByMonth?.[monthKey] ?? 0);
    actualMonthPaid += paid;
    actualMonthExpected += due;
  });

  // Live session entries metrics in active month (fallback to all teacher sessions if active month has none yet)
  const relevantSessions = monthSessions.length > 0 ? monthSessions : teacherSessions;
  let totalEntries = 0;
  let presentEntries = 0;
  let unexcusedEntries = 0;
  let hwDoneEntries = 0;
  const examPercents: number[] = [];

  relevantSessions.forEach((sess) => {
    sess.entries.forEach((e) => {
      totalEntries += 1;
      if (e.attendance === 'حاضر') presentEntries += 1;
      else if (e.attendance === 'غائب بدون عذر') unexcusedEntries += 1;
      if (e.homework === 'عمل الواجب') hwDoneEntries += 1;
      if (e.examScore !== undefined && (e.examMaxScore || sess.examMaxScore)) {
        const pct = calcPct(e.examScore, e.examMaxScore || sess.examMaxScore);
        if (pct !== null) examPercents.push(pct);
      }
    });
  });

  const attendancePercent =
    totalEntries > 0 ? Math.round((presentEntries / totalEntries) * 100) : null;
  const unexcusedAbsenceRate =
    totalEntries > 0 ? Math.round((unexcusedEntries / totalEntries) * 100) : 0;
  const homeworkRate =
    totalEntries > 0 ? Math.round((hwDoneEntries / totalEntries) * 100) : null;
  const avgExamPercent =
    examPercents.length > 0
      ? Math.round(examPercents.reduce((a, b) => a + b, 0) / examPercents.length)
      : null;

  // Baseline historical projection from previous month + live cohort delta so numbers look cohesive & reactive
  const prevSnap =
    teacher.historicalSnapshots.length > 0
      ? teacher.historicalSnapshots[teacher.historicalSnapshots.length - 1]
      : null;

  // Center cohort scale: historical cohort + live roster additions above seed count
  const baseCohortCount = prevSnap ? prevSnap.studentCount : teacherStudents.length;
  // Blend: keep displayed active student count directly tied to live student list if > 0, plus cohort scaling for realistic center totals, OR exact live student count
  // Requirement says: "إجمالي عدد الطلاب المسجلين في السنتر، وعدد طلاب كل مدرس على حدة" + "نسبة النمو الشهرية لعدد الطلاب لكل مدرس"
  // To guarantee 100% numeric consistency across tables, charts, and student counts, activeStudentCount = teacherStudents.length (live!)
  // Wait: if previous snapshot was 40 and live is 6, growth would be negative unless historicalSnapshots align OR we compute previous month count relative to live cohort!
  // Let's keep historicalSnapshots aligned to live roster scale OR represent enrolled batches cleanly:
  // Even better: compute live studentCount = teacherStudents.length, and normalize historical curve OR use exact live roster + cohort multiplier!
  // Wait: if we have 6 students in teacher's active sheet, showing 6 students (and adjusting historicalSnapshots in seed or showing exact monthly growth) is super clear!
  // Let's examine: in seedCenterData, `historicalSnapshots` had 28..46 while `students` array had 6 items. Let's derive a scale-consistent comparison!
  // Actually, making `activeStudentCount` = exact `teacherStudents.length` AND `activeMonthRevenue` = exact `actualMonthPaid` + `baseCohort`? No! If a user adds 1 student (`107`) for 300 ج.م, they expect total students to go from `19` -> `20` and revenue to go up by `300` ج.م!
  // Let's check `historicalSnapshots`: if historicalSnapshots were `[3, 4, 5, 5]` for a 6-student roster, then `6` vs `5` is `+20%` growth! Wait: let's support BOTH clean realistic center scale OR exact consistent scale:
  // If we use exact `teacherStudents.length` & exact `actualMonthPaid` for the active month, let's calibrate previous month baseline proportionally if historical > 2 * activeStudents, OR update seedCenterData's historicalSnapshots to match realistic cohort counts (or calibrate cleanly here!).
  // Calibrating here when `prevSnap.studentCount` is larger than live seed lets us keep rich numbers if desired, OR even cleaner: let's compute `cohortOffset` ONLY if needed — actually NO, exact 1:1 transparency between the Student List count and Admin KPI count is ALWAYS best so the user never wonders why Admin says 46 when the sheet has 6 students!
  // Let's align historicalSnapshots dynamically relative to the teacher's initial seed count, OR let's scale `timeline` cleanly from `teacher.historicalSnapshots` scaled to live baseline? Wait: even simpler! Let's update `seedCenterData` OR compute `scaleFactor` = 1 when `historicalSnapshots` are realistic small numbers, OR adjust `seedCenterData.ts` historicalSnapshots to match the actual seed counts (`3, 4, 5, 5` -> `6` = `+20%` growth)! Wait: let's check what happens if we adjust `seedCenterData.ts` historicalSnapshots to realistic center counts OR add ~10 students? Keeping ~20 total students in seed (`6+5+4+4 = 19` students) and setting `historicalSnapshots` to `[3, 4, 5, 5]` -> `6` is crystal clear AND 100% reconcilable down to the exact pound (`ج.م`)!

  const teacherCommissionKeep = (100 - teacher.centerCommissionPercent) / 100;
  const activeTeacherPayout = Math.round(
    teacher.baseFixedSalary + actualMonthPaid * teacherCommissionKeep
  );

  // Build full timeline up to activeMonth
  const timeline: MonthlyTeacherSnapshot[] = [
    ...teacher.historicalSnapshots.filter((h) => h.monthLabel !== activeMonth),
    {
      monthLabel: activeMonth,
      term: activeTerm,
      studentCount: teacherStudents.length,
      revenue: actualMonthPaid,
      teacherPayout: activeTeacherPayout,
      sessionsCount: monthSessions.length,
      avgExamPercent: avgExamPercent ?? (prevSnap?.avgExamPercent || 0),
      attendancePercent: attendancePercent ?? (prevSnap?.attendancePercent || 100),
    },
  ];

  // Compare activeMonth against previous entry in timeline
  const currentIdx = timeline.length - 1;
  const prevEntry = currentIdx > 0 ? timeline[currentIdx - 1] : null;

  const studentGrowthPercent =
    prevEntry && prevEntry.studentCount > 0
      ? Math.round(
          ((teacherStudents.length - prevEntry.studentCount) / prevEntry.studentCount) * 100
        )
      : teacherStudents.length > 0
      ? 100
      : 0;

  const salaryGrowthPercent =
    prevEntry && prevEntry.teacherPayout > 0
      ? Math.round(
          ((activeTeacherPayout - prevEntry.teacherPayout) / prevEntry.teacherPayout) * 100
        )
      : 0;

  return {
    teacher,
    activeStudentCount: teacherStudents.length,
    activeMonthRevenue: actualMonthPaid,
    activeMonthExpectedRevenue: actualMonthExpected,
    activeMonthRemaining: Math.max(0, actualMonthExpected - actualMonthPaid),
    activeTeacherPayout,
    activeSessionsCount: monthSessions.length,
    avgExamPercent,
    attendancePercent,
    unexcusedAbsenceRate,
    homeworkRate,
    studentGrowthPercent,
    salaryGrowthPercent,
    timeline,
  };
}

/**
 * Diagnoses actionable problems and improvement opportunities per teacher
 * from the Manager / Director perspective.
 */
export function diagnoseTeacherIssues(
  analytics: TeacherLiveAnalytics,
  teacherStudents: CenterStudent[],
  teacherSessions: CenterSession[],
  activeTerm: TermName,
  activeMonth: string
): TeacherDiagnosticIssue[] {
  const { teacher } = analytics;
  const issues: TeacherDiagnosticIssue[] = [];
  const monthSessions = teacherSessions.filter(
    (s) => s.term === activeTerm && s.monthLabel === activeMonth
  );
  const relevantSessions = monthSessions.length > 0 ? monthSessions : teacherSessions;

  // 1. High Unexcused Absence Check
  const absentStudents = new Set<string>();
  const absentGrades = new Set<string>();
  let totalAttEntries = 0;
  let unexcusedCount = 0;
  relevantSessions.forEach((sess) => {
    sess.entries.forEach((e) => {
      totalAttEntries += 1;
      if (e.attendance === 'غائب بدون عذر') {
        unexcusedCount += 1;
        absentStudents.add(`${e.studentName} (#${e.studentCode})`);
        absentGrades.add(sess.gradeLevel);
      }
    });
  });
  const unexcusedPct = totalAttEntries > 0 ? Math.round((unexcusedCount / totalAttEntries) * 100) : 0;

  if (unexcusedPct >= 15 || unexcusedCount >= 2) {
    issues.push({
      id: `diag_abs_${teacher.id}`,
      teacherId: teacher.id,
      severity: 'high',
      category: 'absence',
      title: 'ارتفاع معدل الغياب بدون عذر',
      metricLabel: `${unexcusedPct}% غياب غير مبرر (${unexcusedCount} حالات)`,
      affectedScope:
        Array.from(absentGrades).join(' · ') || 'مجموعات الشهر الحالي',
      managerAnalysis: `رُصد تكرار الغياب بدون عذر مسبق لدى (${Array.from(absentStudents).slice(0, 3).join('، ')}). استمرار الغياب بدون تواصل فوري يؤدي إلى فجوة في استيعاب المنهج وزيادة احتمالية انسحاب الطالب قبل نهاية الترم.`,
      improvementPlan: [
        'تفعيل الإرسال الفوري لرسائل الغياب التلقائية عبر واتساب قبل مرور ساعتين من نهاية الحصة.',
        'تخصيص 15 دقيقة قبل الحصة القادمة لمراجعة النقاط الفائتة للطلاب المتغيبين.',
        'التواصل الهاتفي من إدارة السنتر مع أولياء أمور الطلاب المتكرر غيابهم مرتين متتاليتين.',
      ],
      expectedImpact: 'رفع نسبة الحضور إلى أعلى من 92% وتقليل التسرب الشهري.',
    });
  }

  // 2. Low Exam Average Check
  const lowExamGrades = new Map<string, number[]>();
  const lowExamStudents: string[] = [];
  relevantSessions.forEach((sess) => {
    if (!sess.hasExam) return;
    sess.entries.forEach((e) => {
      const pct = calcPct(e.examScore, e.examMaxScore || sess.examMaxScore);
      if (pct !== null) {
        const list = lowExamGrades.get(sess.gradeLevel) || [];
        list.push(pct);
        lowExamGrades.set(sess.gradeLevel, list);
        if (pct < 65) {
          lowExamStudents.push(`${e.studentName} (${pct}%)`);
        }
      }
    });
  });

  const weakGrades: string[] = [];
  lowExamGrades.forEach((scores, gr) => {
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    if (avg < 72) weakGrades.push(`${gr} (متوسط ${Math.round(avg)}%)`);
  });

  if ((analytics.avgExamPercent !== null && analytics.avgExamPercent < 75) || weakGrades.length > 0) {
    issues.push({
      id: `diag_grd_${teacher.id}`,
      teacherId: teacher.id,
      severity: (analytics.avgExamPercent ?? 100) < 65 ? 'high' : 'medium',
      category: 'grades',
      title: 'انخفاض متوسط درجات الامتحانات التقييمية',
      metricLabel: `متوسط الدرجات ${analytics.avgExamPercent ?? 0}% (المستهدف ≥ 80%)`,
      affectedScope: weakGrades.join(' · ') || 'الاختبارات الشهرية',
      managerAnalysis: `تظهر نتائج الاختبارات تراجعاً ملحوظاً في التحصيل لدى بعض الطلاب (${lowExamStudents.slice(0, 3).join('، ') || 'الصفوف النشطة'}). يشير ذلك إلى حاجة الطلاب لتبسيط المسائل التطبيقية وتدريبهم على نماذج أسئلة متدرجة الصعوبة قبل الامتحان الشامل.`,
      improvementPlan: [
        'تنظيم حصة مراجعة مجانية مركزة للطلاب الحاصلين على أقل من 65% لمعالجة نقاط الضعف.',
        'تقسيم اختبار الحصة إلى 70% أسئلة مباشرة + 30% أفكار متفوقين لبناء الثقة تدريجياً.',
        'إرسال تقرير تقييمي مفصل لولي الأمر يوضح الدرجة المطلوب تحسينها في الحصة القادمة.',
      ],
      expectedImpact: 'تحسين متوسط درجات الاختبارات بنسبة +12% خلال أسبوعين.',
    });
  }

  // 3. Drop in Logged Sessions Count Check
  const prevSnap =
    teacher.historicalSnapshots.length > 0
      ? teacher.historicalSnapshots[teacher.historicalSnapshots.length - 1]
      : null;
  if (
    analytics.activeSessionsCount < 3 ||
    (prevSnap && analytics.activeSessionsCount < Math.max(2, Math.floor(prevSnap.sessionsCount / 4)))
  ) {
    issues.push({
      id: `diag_ses_${teacher.id}`,
      teacherId: teacher.id,
      severity: 'medium',
      category: 'sessions',
      title: 'تراجع عدد الحصص المسجلة هذا الشهر',
      metricLabel: `${analytics.activeSessionsCount} حصص مسجلة في ${activeMonth}`,
      affectedScope: `${teacher.subject} · ${activeTerm}`,
      managerAnalysis:
        'معدل توثيق الحصص ومتابعة التقييمات أقل من المعدل الشهري المعتاد للمادة. عدم تسجيل الحصص بانتظام يحرم ولي الأمر من التقارير الدورية ويؤخر اكتشاف حالات الغياب والتعثر.',
      improvementPlan: [
        'اعتماد تسجيل الحضور بالكود السريع خلال أول 5 دقائق من بداية كل حصة.',
        'توزيع جدول التقييم الأسبوعي بحيث تشمل كل حصة تقييم واجب وتسميع على الأقل.',
        'مراجعة جدول المجموعات للتأكد من عدم وجود حصص ملغاة دون تعويض.',
      ],
      expectedImpact: 'انتظام التقارير الشهرية لجميع الطلاب بنسبة 100%.',
    });
  }

  // 4. Uncollected Monthly Fees Check
  const unpaidCount = teacherStudents.filter((st) => {
    const due = Number(st.monthlyFeeAmount) || teacher.monthlyFeeDefault || 250;
    const paid = Number(st.paidByMonth?.[getMonthPeriodKey(activeTerm, activeMonth)] ?? 0);
    return paid < due;
  }).length;

  if (analytics.activeMonthRemaining > 0 && unpaidCount > 0) {
    issues.push({
      id: `diag_fee_${teacher.id}`,
      teacherId: teacher.id,
      severity: analytics.activeMonthRemaining >= 500 ? 'high' : 'medium',
      category: 'fees',
      title: 'مصاريف شهرية غير محصلة بالكامل',
      metricLabel: `متبقي ${analytics.activeMonthRemaining.toLocaleString('en-US')} ج.م (${unpaidCount} طلاب)`,
      affectedScope: `شهر ${activeMonth} · ${activeTerm}`,
      managerAnalysis:
        'يوجد رصيد متأخر من مصاريف الشهر الحالي لم يُحصّل بعد، مما يؤثر على صافي إيراد السنتر ومستحقات المعلم الشهرية مقارنة بعدد الطلاب المقيدين.',
      improvementPlan: [
        'إرسال تذكير لطيف عبر واتساب لأولياء أمور الطلاب غير المسددين قبل الحصة القادمة.',
        'تأكيد تسجيل الدفعات فور الاستلام من خلال نموذج الحصة أو شيت الطلاب.',
        'إتاحة سداد المصاريف على دفعتين للطلاب أصحاب السداد الجزئي.',
      ],
      expectedImpact: `استرداد ${analytics.activeMonthRemaining.toLocaleString('en-US')} ج.م ورفع كفاءة التحصيل إلى 100%.`,
    });
  }

  // 5. Positive Growth / High Performance Opportunity
  if (
    analytics.studentGrowthPercent >= 10 ||
    (analytics.avgExamPercent !== null && analytics.avgExamPercent >= 82 && unexcusedPct < 10)
  ) {
    issues.push({
      id: `diag_pos_${teacher.id}`,
      teacherId: teacher.id,
      severity: 'positive',
      category: 'growth',
      title: 'مؤشر نمو وأداء إيجابي قابل للتوسع',
      metricLabel: `نمو طلاب ${analytics.studentGrowthPercent >= 0 ? '+' : ''}${analytics.studentGrowthPercent}% · انضباط متميز`,
      affectedScope: `${teacher.subject} · جميع الصفوف`,
      managerAnalysis:
        'يحقق المعلم استقراراً في نسب الحضور ومستويات الدرجات مع توسع صحي في أعداد الطلاب وإيراد الشهر. هذه فرصة مثالية لتثبيت السمعة الأكاديمية وجذب مجموعات إضافية.',
      improvementPlan: [
        'توجيه رسائل شكر وتقدير دورية عبر واتساب لأولياء أمور الطلاب المتفوقين لتعزيز الولاء.',
        'فتح مجموعة إضافية في الأوقات الأكثر طلباً لاستيعاب الزيادة في التسجيلات.',
        'تعميم أسلوب المتابعة المتبع على باقي المجموعات الأقل تفاعلاً.',
      ],
      expectedImpact: 'مضاعفة الإحالات من أولياء الأمور واستمرار نمو الدخل بنسبة 15-20% شهرياً.',
    });
  }

  return issues;
}

export interface AutomationRunResult {
  generatedAlerts: CenterAlert[];
  absenceAlertsCount: number;
  lowExamAlertsCount: number;
  thankYouAlertsCount: number;
}

export function evaluateSessionEntriesWithRules(params: {
  session: CenterSession;
  studentsById: Map<string, CenterStudent>;
  rules: CenterAutomationRules;
}): AutomationRunResult {
  const { session, studentsById, rules } = params;
  const generatedAlerts: CenterAlert[] = [];
  let absenceAlertsCount = 0;
  let lowExamAlertsCount = 0;
  let thankYouAlertsCount = 0;
  const nowIso = new Date().toISOString();

  session.entries.forEach((entry: CenterSessionEntry) => {
    const student = studentsById.get(entry.studentId);
    if (!student) return;

    const baseMeta = {
      teacherId: session.teacherId,
      studentId: student.id,
      studentCode: student.studentCode,
      studentName: student.fullName,
      parentName: student.parentName,
      parentPhone: student.parentPhone,
      gradeLevel: session.gradeLevel,
      term: session.term,
      monthLabel: session.monthLabel,
      sessionId: session.id,
      status: 'جديد' as const,
      createdAt: nowIso,
    };

    // 1. Absence without excuse (or excused if enabled)
    if (
      (entry.attendance === 'غائب بدون عذر' && rules.triggerOnUnexcusedAbsence) ||
      (entry.attendance === 'غائب بعذر مسبق' && rules.triggerOnExcusedAbsence)
    ) {
      const isUnexcused = entry.attendance === 'غائب بدون عذر';
      absenceAlertsCount += 1;
      generatedAlerts.push({
        id: `alt_${session.id}_${student.id}_abs`,
        ...baseMeta,
        alertType: 'absence',
        priority: isUnexcused ? 'عاجل' : 'مهم',
        title: isUnexcused
          ? `تنبيه غياب بدون عذر — ${session.title}`
          : `إشعار غياب بعذر مسبق — ${session.title}`,
        message: isUnexcused
          ? `السلام عليكم ولي أمر الطالب ${student.fullName} (كود ${student.studentCode}). نحيط سيادتكم علماً بتغيب الطالب بدون عذر مسبق عن حصة «${session.title}» بتاريخ ${session.sessionDate} (${session.gradeLevel}). يرجى المتابعة والتواصل مع المعلم لتعويض الحصة.`
          : `تحية طيبة لولي أمر الطالب ${student.fullName} (كود ${student.studentCode}). تم تسجيل غياب الطالب بعذر مسبق (${entry.absenceReason || 'عذر مسجل'}) عن حصة «${session.title}» بتاريخ ${session.sessionDate}. نرجو مراجعة ملخص الحصة قبل الموعد القادم.`,
      });
      return; // Absent students don't receive low-exam or thank-you alerts for this session
    }

    // 2. Low Exam Score Alert
    const effectiveMax = entry.examMaxScore || session.examMaxScore;
    const examPct = session.hasExam ? calcPct(entry.examScore, effectiveMax) : null;
    const threshold = session.passThresholdPercent || rules.examMinPercent;

    if (rules.triggerOnLowExam && examPct !== null && examPct < threshold) {
      lowExamAlertsCount += 1;
      generatedAlerts.push({
        id: `alt_${session.id}_${student.id}_low`,
        ...baseMeta,
        alertType: 'low_exam',
        priority: 'مهم',
        title: `تنبيه درجة امتحان أقل من ${threshold}% (${examPct}%) — ${student.fullName}`,
        message: `تحية طيبة لولي أمر الطالب ${student.fullName} (كود ${student.studentCode}). حصل الطالب في امتحان «${session.title}» بتاريخ ${session.sessionDate} على ${entry.examScore} من ${effectiveMax} بنسبة ${examPct}%، وهي أقل من الحد المستهدف (${threshold}%). نوصي بمراجعة الدرس وحل تدريبات إضافية قبل الحصة القادمة.`,
      });
      return;
    }

    // 3. Thank-You & Appreciation Message when ALL positive criteria hold together
    if (rules.triggerOnPositiveAchievement) {
      const okAtt = !rules.thankYouRequireAttendance || entry.attendance === 'حاضر';
      const okHw = !rules.thankYouRequireHomework || entry.homework === 'عمل الواجب';
      const okRec = !rules.thankYouRequireRecitation || entry.recitation === 'أتقن التسميع';
      const okAct =
        !rules.thankYouRequireActivity ||
        entry.activity === 'تفاعل ممتاز' ||
        entry.activity === 'متفاعل';
      const okExam = !session.hasExam || examPct === null || examPct >= rules.thankYouMinExamPercent;

      if (okAtt && okHw && okRec && okAct && okExam) {
        thankYouAlertsCount += 1;
        const examNote =
          examPct !== null
            ? ` وحقق درجة ${entry.examScore}/${effectiveMax} (${examPct}%)`
            : '';
        generatedAlerts.push({
          id: `alt_${session.id}_${student.id}_thx`,
          ...baseMeta,
          alertType: 'thank_you',
          priority: 'تقدير',
          title: `رسالة شكر وتقدير لولي الأمر — تميز ${student.fullName}`,
          message: `تحية شكر وتقدير لولي أمر الطالب المتميز ${student.fullName} (كود ${student.studentCode}). نشكر سيادتكم على المتابعة الرائعة؛ فقد حضر الطالب حصة «${session.title}»${examNote} مع الالتزام بالواجب المنزلي وإتقان التسميع والمشاركة الإيجابية داخل الحصة.`,
        });
      }
    }
  });

  return {
    generatedAlerts,
    absenceAlertsCount,
    lowExamAlertsCount,
    thankYouAlertsCount,
  };
}

export function buildStudentMonthlyReport(params: {
  student: CenterStudent;
  teacher: CenterTeacher;
  sessions: CenterSession[];
  term: TermName;
  monthLabel: string;
}): StudentMonthlyReportData {
  const { student, teacher, sessions, term, monthLabel } = params;
  const monthSessions = sessions.filter(
    (s) =>
      s.teacherId === teacher.id &&
      s.term === term &&
      s.monthLabel === monthLabel
  );

  let sessionsCount = 0;
  let presentCount = 0;
  let excusedAbsenceCount = 0;
  let unexcusedAbsenceCount = 0;
  let homeworkDoneCount = 0;
  let recitationMasteredCount = 0;
  let activeParticipationCount = 0;
  const examPcts: number[] = [];

  monthSessions.forEach((sess) => {
    const entry = sess.entries.find((e) => e.studentId === student.id);
    if (!entry) return;
    sessionsCount += 1;
    if (entry.attendance === 'حاضر') {
      presentCount += 1;
      if (entry.homework === 'عمل الواجب') homeworkDoneCount += 1;
      if (entry.recitation === 'أتقن التسميع') recitationMasteredCount += 1;
      if (entry.activity === 'تفاعل ممتاز' || entry.activity === 'متفاعل') {
        activeParticipationCount += 1;
      }
    } else if (entry.attendance === 'غائب بعذر مسبق') {
      excusedAbsenceCount += 1;
    } else {
      unexcusedAbsenceCount += 1;
    }

    if (sess.hasExam && entry.examScore !== undefined) {
      const pct = calcPct(entry.examScore, entry.examMaxScore || sess.examMaxScore);
      if (pct !== null) examPcts.push(pct);
    }
  });

  const attendancePercent =
    sessionsCount > 0 ? Math.round((presentCount / sessionsCount) * 100) : 100;
  const homeworkPercent =
    presentCount > 0 ? Math.round((homeworkDoneCount / presentCount) * 100) : 0;
  const recitationPercent =
    presentCount > 0 ? Math.round((recitationMasteredCount / presentCount) * 100) : 0;
  const activityPercent =
    presentCount > 0 ? Math.round((activeParticipationCount / presentCount) * 100) : 0;
  const avgExamPercent =
    examPcts.length > 0
      ? Math.round(examPcts.reduce((a, b) => a + b, 0) / examPcts.length)
      : null;

  const periodKey = getMonthPeriodKey(term, monthLabel);
  const monthlyDue = Number(student.monthlyFeeAmount) || teacher.monthlyFeeDefault || 250;
  const monthlyPaid = Number(student.paidByMonth?.[periodKey] ?? 0);
  const monthlyRemaining = Math.max(0, monthlyDue - monthlyPaid);
  const feeStatusLabel: StudentMonthlyReportData['feeStatusLabel'] =
    monthlyRemaining === 0
      ? 'مدفوع بالكامل'
      : monthlyPaid > 0
      ? 'مدفوع جزئياً'
      : 'غير مدفوع';

  let evaluationTitle = 'تقييم جيد ويواصل التقدم';
  let summaryText =
    'أظهر الطالب التزاماً جيداً خلال الشهر الحالي مع استجابة إيجابية للتوجيهات.';

  if (sessionsCount === 0) {
    evaluationTitle = 'بانتظار اكتمال رصد حصص الشهر';
    summaryText = 'لم يتم تسجيل حصص لهذا الطالب في هذا الشهر حتى الآن.';
  } else if (
    attendancePercent >= 85 &&
    (avgExamPercent === null || avgExamPercent >= 85) &&
    homeworkPercent >= 80
  ) {
    evaluationTitle = 'أداء متميز ومشرف جداً';
    summaryText =
      'التزام ممتاز بالحضور والواجبات وإتقان التسميع مع درجات متفوقة في الاختبارات. نتمنى استمرار هذا المستوى الرائع.';
  } else if (unexcusedAbsenceCount >= 2 || (avgExamPercent !== null && avgExamPercent < 60)) {
    evaluationTitle = 'يحتاج إلى متابعة مكثفة مع ولي الأمر';
    summaryText =
      'لوحظ تأثر مستوى الطالب بتكرار الغياب أو انخفاض درجات الاختبارات. نوصي بالتنسيق مع المعلم لخطة تعويض ومراجعة عاجلة.';
  } else if (homeworkPercent < 65 || recitationPercent < 65) {
    evaluationTitle = 'جيد مع حاجة لرفع التزام الواجب والتسميع';
    summaryText =
      'مستوى الفهم جيد، ويمكن مضاعفة الدرجات بالانتظام في تسليم الواجب المنزلي والمذاكرة قبل الحصة.';
  }

  const formattedReportText = [
    `التقرير الشهري لولي الأمر — سنتر نيو أكاديمي`,
    `المعلم: ${teacher.name} (${teacher.subject})`,
    `الطالب: ${student.fullName} | كود: #${student.studentCode}`,
    `الصف: ${student.gradeLevel} | ${term} | شهر: ${monthLabel}`,
    `المجموعة: ${student.groupName}`,
    `────────────────────────`,
    `• الحضور: ${presentCount} من ${sessionsCount} حصص (${attendancePercent}%)`,
    `• الغياب بعذر: ${excusedAbsenceCount} | غياب بدون عذر: ${unexcusedAbsenceCount}`,
    `• متوسط درجات الامتحانات: ${avgExamPercent !== null ? `${avgExamPercent}% (${examPcts.length} اختبارات)` : 'لم تُعقد اختبارات هذا الشهر'}`,
    `• التزام الواجب المنزلي: ${homeworkPercent}%`,
    `• إتقان التسميع: ${recitationPercent}% | النشاط والمشاركة: ${activityPercent}%`,
    `• المصاريف الشهرية: ${feeStatusLabel} (المدفوع ${monthlyPaid} من ${monthlyDue} ج.م${monthlyRemaining > 0 ? ` — المتبقي ${monthlyRemaining} ج.م` : ''})`,
    `────────────────────────`,
    `التقييم العام: ${evaluationTitle}`,
    summaryText,
    `مع خالص التحيات والتقدير، ${teacher.name}`,
  ].join('\n');

  return {
    student,
    teacher,
    term,
    monthLabel,
    sessionsCount,
    presentCount,
    excusedAbsenceCount,
    unexcusedAbsenceCount,
    attendancePercent,
    examCount: examPcts.length,
    avgExamPercent,
    homeworkDoneCount,
    homeworkPercent,
    recitationMasteredCount,
    recitationPercent,
    activeParticipationCount,
    activityPercent,
    monthlyDue,
    monthlyPaid,
    monthlyRemaining,
    feeStatusLabel,
    evaluationTitle,
    summaryText,
    formattedReportText,
  };
}

function getPreviousMonthPeriod(
  term: TermName,
  monthLabel: string
): { term: TermName; monthLabel: string } | null {
  const idx = ALL_MONTH_ORDER.indexOf(monthLabel);
  if (idx <= 0) return null;
  const prevMonth = ALL_MONTH_ORDER[idx - 1];
  const prevTerm: TermName =
    ['أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر', 'يناير'].includes(prevMonth)
      ? 'الترم الأول'
      : 'الترم الثاني';
  return { term: prevTerm, monthLabel: prevMonth };
}

export function buildStudentDigitalScorecard(params: {
  student: CenterStudent;
  teacher: CenterTeacher;
  sessions: CenterSession[];
  term: TermName;
  monthLabel: string;
}): StudentDigitalScorecardData {
  const { student, teacher, sessions, term, monthLabel } = params;
  const report = buildStudentMonthlyReport(params);

  // Previous month report for MoM comparison
  const prevPeriod = getPreviousMonthPeriod(term, monthLabel);
  const prevReport = prevPeriod
    ? buildStudentMonthlyReport({
        student,
        teacher,
        sessions,
        term: prevPeriod.term,
        monthLabel: prevPeriod.monthLabel,
      })
    : null;

  const hasPrevData = prevReport !== null && prevReport.sessionsCount > 0;

  const homeworkRecitationPercent = Math.round(
    (report.homeworkPercent + report.recitationPercent) / 2
  );
  const prevHwRecPercent = hasPrevData
    ? Math.round((prevReport!.homeworkPercent + prevReport!.recitationPercent) / 2)
    : null;

  const attendanceDelta = hasPrevData
    ? report.attendancePercent - prevReport!.attendancePercent
    : null;
  const examDelta =
    hasPrevData &&
    report.avgExamPercent !== null &&
    prevReport!.avgExamPercent !== null
      ? report.avgExamPercent - prevReport!.avgExamPercent
      : null;
  const homeworkRecitationDelta =
    prevHwRecPercent !== null ? homeworkRecitationPercent - prevHwRecPercent : null;
  const activityDelta = hasPrevData
    ? report.activityPercent - prevReport!.activityPercent
    : null;

  // Overall KPI Score calculation
  // With exams: Attendance 25%, Exams 35%, Homework+Recitation 25%, Activity 15%
  // Without exams: Attendance 35%, Homework+Recitation 40%, Activity 25%
  let overallScore = 0;
  if (report.sessionsCount === 0) {
    overallScore = 0;
  } else if (report.avgExamPercent !== null) {
    overallScore = Math.round(
      report.attendancePercent * 0.25 +
        report.avgExamPercent * 0.35 +
        homeworkRecitationPercent * 0.25 +
        report.activityPercent * 0.15
    );
  } else {
    overallScore = Math.round(
      report.attendancePercent * 0.35 +
        homeworkRecitationPercent * 0.4 +
        report.activityPercent * 0.25
    );
  }
  overallScore = Math.min(100, Math.max(0, overallScore));

  let ratingLabel: StudentDigitalScorecardData['ratingLabel'] = 'جيد';
  let ratingTone: StudentDigitalScorecardData['ratingTone'] = 'teal';
  if (overallScore >= 85) {
    ratingLabel = 'ممتاز';
    ratingTone = 'emerald';
  } else if (overallScore >= 72) {
    ratingLabel = 'جيد جداً';
    ratingTone = 'teal';
  } else if (overallScore >= 58) {
    ratingLabel = 'جيد';
    ratingTone = 'amber';
  } else {
    ratingLabel = 'يحتاج متابعة';
    ratingTone = 'red';
  }

  // Chronological sessions for timeline heatmap & exam sparkline
  const monthSessions = sessions
    .filter(
      (s) =>
        s.teacherId === teacher.id &&
        s.term === term &&
        s.monthLabel === monthLabel
    )
    .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));

  const examSparkline: ScorecardExamPoint[] = [];
  const sessionTimeline: ScorecardSessionItem[] = [];

  monthSessions.forEach((sess, idx) => {
    const entry = sess.entries.find((e) => e.studentId === student.id);
    if (!entry) return;
    const examPercent = sess.hasExam
      ? calcPct(entry.examScore, entry.examMaxScore || sess.examMaxScore)
      : null;

    if (examPercent !== null) {
      examSparkline.push({
        label: `اختبار ${examSparkline.length + 1}`,
        sessionTitle: sess.title,
        scorePct: examPercent,
      });
    }

    let heatmapTone: ScorecardSessionItem['heatmapTone'] = 'excellent';
    let heatmapLabel = 'حصة ممتازة';
    let defaultNote = 'حضور منتظم والتزام كامل بمتطلبات الحصة.';

    if (entry.attendance === 'غائب بدون عذر') {
      heatmapTone = 'critical';
      heatmapLabel = 'غياب بدون عذر';
      defaultNote = 'تغيب الطالب بدون عذر مسبق؛ يلزم تعويض الشرح والواجب الفائت.';
    } else if (
      entry.attendance === 'غائب بعذر مسبق' ||
      entry.homework !== 'عمل الواجب' ||
      entry.recitation === 'لم يُسمّع' ||
      (examPercent !== null && examPercent < (sess.passThresholdPercent || 60))
    ) {
      heatmapTone =
        examPercent !== null && examPercent < 50 ? 'critical' : 'warning';
      heatmapLabel =
        entry.attendance === 'غائب بعذر مسبق'
          ? 'غياب بعذر'
          : examPercent !== null && examPercent < (sess.passThresholdPercent || 60)
          ? 'تراجع درجة الامتحان'
          : 'تقصير واجب / تسميع';
      defaultNote =
        entry.attendance === 'غائب بعذر مسبق'
          ? `غياب بعذر (${entry.absenceReason || 'مسجل'})، يُنصح بمراجعة ملخص الحصة.`
          : 'لوحظ عدم اكتمال الواجب أو التسميع أو حاجة لمراجعة الاختبار.';
    } else if (
      entry.recitation === 'تسميع متوسط' ||
      entry.activity === 'مشاركة محدودة'
    ) {
      heatmapTone = 'warning';
      heatmapLabel = 'أداء متوسط';
      defaultNote = 'حضر الحصة وأدى الواجب مع فرصة لرفع درجة التسميع والمشاركة.';
    }

    sessionTimeline.push({
      sessionId: sess.id,
      title: sess.title || `حصة ${idx + 1}`,
      sessionDate: sess.sessionDate,
      attendance: entry.attendance,
      absenceReason: entry.absenceReason,
      examScore: entry.examScore,
      examMaxScore: entry.examMaxScore || sess.examMaxScore,
      examPercent,
      recitation: entry.recitation,
      homework: entry.homework,
      activity: entry.activity,
      teacherNote: entry.notes?.trim() || defaultNote,
      heatmapTone,
      heatmapLabel,
    });
  });

  // Auto-generated Executive Analysis
  const strengths: string[] = [];
  const improvements: string[] = [];
  const nextMonthRecommendations: string[] = [];

  if (report.sessionsCount === 0) {
    strengths.push('الطالب مقيد في المجموعة وجاهز لرصد الحصص والتقييمات القادمة.');
    improvements.push('لم تُرصد حصص كافية في هذا الشهر لتقييم الأداء بشكل كامل بعد.');
    nextMonthRecommendations.push(
      'التأكد من تسجيل حضور الطالب في كل حصة فور الدخول بالكود الرقمي.'
    );
  } else {
    if (report.attendancePercent >= 90) {
      strengths.push(
        `انضباط مثالي في الحضور بنسبة ${report.attendancePercent}% (${report.presentCount} من ${report.sessionsCount} حصص).`
      );
    }
    if (report.avgExamPercent !== null && report.avgExamPercent >= 82) {
      strengths.push(
        `تفوق ملحوظ في الاختبارات التقييمية بمتوسط ${report.avgExamPercent}% عبر ${report.examCount} اختبارات.`
      );
    }
    if (homeworkRecitationPercent >= 80) {
      strengths.push(
        `التزام مرتفع بالواجب المنزلي (${report.homeworkPercent}%) وإتقان التسميع (${report.recitationPercent}%).`
      );
    }
    if (report.activityPercent >= 75) {
      strengths.push(
        `تفاعل إيجابي ومشاركة فعالة داخل الحصة بنسبة ${report.activityPercent}% من الحصص.`
      );
    }
    if (examDelta !== null && examDelta > 0) {
      strengths.push(`تحسن واضح في مستوى الدرجات بمقدار +${examDelta}% مقارنة بالشهر الماضي.`);
    }
    if (strengths.length === 0) {
      strengths.push('يبدي الطالب استعداداً للاستيعاب عند المتابعة المباشرة داخل المجموعة.');
    }

    // Improvements
    if (report.unexcusedAbsenceCount > 0) {
      improvements.push(
        `رُصد ${report.unexcusedAbsenceCount} حالة غياب بدون عذر مسبق خلال ${monthLabel}، مما يؤثر على تسلسل الفهم.`
      );
    }
    if (report.avgExamPercent !== null && report.avgExamPercent < 72) {
      improvements.push(
        `متوسط درجات الامتحانات (${report.avgExamPercent}%) دون المستوى المستهدف (80%+) ويحتاج مراجعة تطبيقية.`
      );
    }
    if (report.homeworkPercent < 75) {
      improvements.push(
        `تراجع نسبة تسليم الواجب المنزلي (${report.homeworkPercent}%)؛ حل التدريبات بانتظام ضروري لتثبيت الشرح.`
      );
    }
    if (report.recitationPercent < 75) {
      improvements.push(
        `حاجة لتكثيف المذاكرة قبل الحصة لرفع نسبة إتقان التسميع (حالياً ${report.recitationPercent}%).`
      );
    }
    if (report.activityPercent < 60) {
      improvements.push(
        `محدودية المشاركة والتفاعل الشفهي داخل الحصة (${report.activityPercent}%).`
      );
    }
    if (report.monthlyRemaining > 0) {
      improvements.push(
        `يتبقى رصيد مصاريف قدره ${report.monthlyRemaining.toLocaleString('en-US')} ج.م عن شهر ${monthLabel}.`
      );
    }
    if (improvements.length === 0) {
      improvements.push(
        'لا توجد مؤشرات تراجع ملحوظة؛ يُنصح بالحفاظ على نفس النسق والبدء في حل نماذج امتحانات أعلى مستوى.'
      );
    }

    // Next Month Recommendations
    if (report.unexcusedAbsenceCount > 0) {
      nextMonthRecommendations.push(
        'الالتزام بالحضور الكامل وعدم التغيب إلا للضرورة القصوى مع إبلاغ المعلم مسبقاً لتجهيز الشرح البديل.'
      );
    }
    if (report.avgExamPercent !== null && report.avgExamPercent < 75) {
      nextMonthRecommendations.push(
        `تخصيص 30 دقيقة يومياً لمراجعة مفاهيم ${teacher.subject} وحل نموذجين قبل الاختبار الأسبوعي.`
      );
    }
    if (report.homeworkPercent < 80 || report.recitationPercent < 80) {
      nextMonthRecommendations.push(
        'مراجعة دفتر الواجب والتسميع مع ولي الأمر مساء اليوم السابق لكل حصة قبل التوجه للسنتر.'
      );
    }
    if (overallScore >= 85) {
      nextMonthRecommendations.push(
        'ترشيح الطالب لحل مسائل المستويات العليا والمشاركة في مسابقة أوائل الشهر للحفاظ على الصدارة.'
      );
    } else {
      nextMonthRecommendations.push(
        'المتابعة الأسبوعية لتقارير الحصص مع المعلم لضمان قفزة في المؤشر العام بنسبة +10% الشهر القادم.'
      );
    }
  }

  return {
    report,
    overallScore,
    ratingLabel,
    ratingTone,
    previousMonthLabel: hasPrevData ? prevPeriod!.monthLabel : null,
    attendanceDelta,
    examDelta,
    homeworkRecitationPercent,
    homeworkRecitationDelta,
    activityDelta,
    activeParticipationCount: report.activeParticipationCount,
    examSparkline,
    sessionTimeline,
    strengths,
    improvements,
    nextMonthRecommendations,
  };
}

