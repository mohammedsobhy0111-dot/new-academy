export type CenterRole = 'admin' | 'teacher' | 'student';

export type TermName = 'الترم الأول' | 'الترم الثاني';

export const TERM_OPTIONS: TermName[] = ['الترم الأول', 'الترم الثاني'];

export const TERM_MONTHS: Record<TermName, string[]> = {
  'الترم الأول': ['أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر', 'يناير'],
  'الترم الثاني': ['فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو'],
};

export const ALL_MONTH_ORDER: string[] = [
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
];

export const DEFAULT_GRADE_OPTIONS = [
  'رابعة ابتدائي',
  'خامسة ابتدائي',
  'سادسة ابتدائي',
  'أولى إعدادي',
  'ثانية إعدادي',
  'ثالثة إعدادي',
  'أولى ثانوي',
  'ثانية ثانوي',
  'ثالثة ثانوي',
] as const;

export type CenterAttendanceStatus = 'حاضر' | 'غائب بعذر مسبق' | 'غائب بدون عذر';
export type CenterHomeworkStatus = 'عمل الواجب' | 'غير مكتمل' | 'لم يعمل الواجب';
export type CenterRecitationStatus = 'أتقن التسميع' | 'تسميع متوسط' | 'لم يُسمّع';
export type CenterActivityStatus = 'تفاعل ممتاز' | 'متفاعل' | 'مشاركة محدودة' | 'لم يشارك';

export const CENTER_ATTENDANCE_OPTIONS: CenterAttendanceStatus[] = [
  'حاضر',
  'غائب بعذر مسبق',
  'غائب بدون عذر',
];
export const CENTER_HOMEWORK_OPTIONS: CenterHomeworkStatus[] = [
  'عمل الواجب',
  'غير مكتمل',
  'لم يعمل الواجب',
];
export const CENTER_RECITATION_OPTIONS: CenterRecitationStatus[] = [
  'أتقن التسميع',
  'تسميع متوسط',
  'لم يُسمّع',
];
export const CENTER_ACTIVITY_OPTIONS: CenterActivityStatus[] = [
  'تفاعل ممتاز',
  'متفاعل',
  'مشاركة محدودة',
  'لم يشارك',
];

export interface MonthlyTeacherSnapshot {
  monthLabel: string;
  term: TermName;
  studentCount: number;
  revenue: number;
  teacherPayout: number;
  sessionsCount: number;
  avgExamPercent: number;
  attendancePercent: number;
}

export interface CenterTeacher {
  id: string;
  name: string;
  subject: string;
  phone: string;
  bio: string;
  centerCommissionPercent: number; // % retained by center
  baseFixedSalary: number; // optional base stipend + share of collected fees
  monthlyFeeDefault: number;
  grades: string[];
  groupsByGrade: Record<string, string[]>;
  historicalSnapshots: MonthlyTeacherSnapshot[];
}

export type InitialEngagementLevel = 'تفاعل ممتاز' | 'تفاعل جيد' | 'يحتاج تشجيع';

export const INITIAL_ENGAGEMENT_OPTIONS: InitialEngagementLevel[] = [
  'تفاعل ممتاز',
  'تفاعل جيد',
  'يحتاج تشجيع',
];

export interface FirstSessionDiagnostic {
  enabled: boolean;
  recordedDate: string;
  attendanceStatus: CenterAttendanceStatus;
  initialEngagement: InitialEngagementLevel;
  focusTopic: string;
  welcomeNote?: string;
}

export interface CenterStudent {
  id: string;
  teacherId: string;
  studentCode: string; // Starts from 101 per teacher
  fullName: string;
  parentName: string;
  groupName: string;
  studentPhone: string;
  parentPhone: string;
  fatherJob: string;
  gradeLevel: string;
  term: TermName;
  monthLabel: string;
  monthlyFeeAmount: number;
  paidByMonth: Record<string, number>; // key: `${term}__${monthLabel}`
  notes?: string;
  firstSessionDiagnostic?: FirstSessionDiagnostic;
  createdAt: string;
}

export interface CenterSessionEntry {
  studentId: string;
  studentName: string;
  studentCode: string;
  attendance: CenterAttendanceStatus;
  absenceReason?: string;
  examScore?: number;
  examMaxScore?: number;
  recitation: CenterRecitationStatus;
  homework: CenterHomeworkStatus;
  activity: CenterActivityStatus;
  feePaidInSession: number;
  notes?: string;
}

export interface CenterSession {
  id: string;
  teacherId: string;
  gradeLevel: string;
  term: TermName;
  monthLabel: string;
  groupName: string;
  title: string;
  sessionDate: string;
  hasExam: boolean;
  examMaxScore: number;
  passThresholdPercent: number;
  entries: CenterSessionEntry[];
}

export interface CenterAutomationRules {
  triggerOnUnexcusedAbsence: boolean;
  triggerOnExcusedAbsence: boolean;
  triggerOnLowExam: boolean;
  examMinPercent: number;
  triggerOnPositiveAchievement: boolean;
  thankYouMinExamPercent: number;
  thankYouRequireAttendance: boolean;
  thankYouRequireHomework: boolean;
  thankYouRequireRecitation: boolean;
  thankYouRequireActivity: boolean;
}

export const DEFAULT_CENTER_AUTOMATION_RULES: CenterAutomationRules = {
  triggerOnUnexcusedAbsence: true,
  triggerOnExcusedAbsence: false,
  triggerOnLowExam: true,
  examMinPercent: 60,
  triggerOnPositiveAchievement: true,
  thankYouMinExamPercent: 85,
  thankYouRequireAttendance: true,
  thankYouRequireHomework: true,
  thankYouRequireRecitation: true,
  thankYouRequireActivity: true,
};

export type CenterAlertType = 'absence' | 'low_exam' | 'thank_you' | 'fees' | 'manual';

export interface CenterAlert {
  id: string;
  teacherId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  parentName: string;
  parentPhone: string;
  gradeLevel: string;
  term: TermName;
  monthLabel: string;
  sessionId?: string;
  alertType: CenterAlertType;
  title: string;
  message: string;
  priority: 'عاجل' | 'مهم' | 'تقدير' | 'عادي';
  status: 'جديد' | 'تم الإرسال';
  createdAt: string;
}

export interface TeacherDiagnosticIssue {
  id: string;
  teacherId: string;
  severity: 'high' | 'medium' | 'positive';
  category: 'absence' | 'grades' | 'sessions' | 'fees' | 'homework' | 'growth';
  title: string;
  metricLabel: string;
  affectedScope: string;
  managerAnalysis: string;
  improvementPlan: string[];
  expectedImpact: string;
}

export interface StudentMonthlyReportData {
  student: CenterStudent;
  teacher: CenterTeacher;
  term: TermName;
  monthLabel: string;
  sessionsCount: number;
  presentCount: number;
  excusedAbsenceCount: number;
  unexcusedAbsenceCount: number;
  attendancePercent: number;
  examCount: number;
  avgExamPercent: number | null;
  homeworkDoneCount: number;
  homeworkPercent: number;
  recitationMasteredCount: number;
  recitationPercent: number;
  activeParticipationCount: number;
  activityPercent: number;
  monthlyDue: number;
  monthlyPaid: number;
  monthlyRemaining: number;
  feeStatusLabel: 'مدفوع بالكامل' | 'مدفوع جزئياً' | 'غير مدفوع';
  evaluationTitle: string;
  summaryText: string;
  formattedReportText: string;
}

export function getMonthPeriodKey(term: TermName, monthLabel: string): string {
  return `${term}__${monthLabel}`;
}

export function getNextTeacherStudentCode(
  students: CenterStudent[],
  teacherId: string
): string {
  const teacherStudents = students.filter((s) => s.teacherId === teacherId);
  let maxCode = 100;
  const used = new Set<string>();
  teacherStudents.forEach((s) => {
    const clean = (s.studentCode || '').trim();
    if (!clean) return;
    used.add(clean);
    const num = Number(clean);
    if (Number.isFinite(num) && num > maxCode) {
      maxCode = Math.floor(num);
    }
  });
  let candidate = maxCode + 1;
  while (used.has(String(candidate))) {
    candidate += 1;
  }
  return String(candidate);
}

export function calcPct(score?: number, maxScore?: number): number | null {
  if (score === undefined || score === null || !Number.isFinite(score)) return null;
  if (!maxScore || maxScore <= 0 || !Number.isFinite(maxScore)) return null;
  return Math.min(100, Math.max(0, Math.round((score / maxScore) * 100)));
}

export interface ScorecardSessionItem {
  sessionId: string;
  title: string;
  sessionDate: string;
  attendance: CenterAttendanceStatus;
  absenceReason?: string;
  examScore?: number;
  examMaxScore?: number;
  examPercent: number | null;
  recitation: CenterRecitationStatus;
  homework: CenterHomeworkStatus;
  activity: CenterActivityStatus;
  teacherNote: string;
  heatmapTone: 'excellent' | 'warning' | 'critical';
  heatmapLabel: string;
}

export interface ScorecardExamPoint {
  label: string;
  sessionTitle: string;
  scorePct: number;
}

export interface StudentDigitalScorecardData {
  report: StudentMonthlyReportData;
  overallScore: number;
  ratingLabel: 'ممتاز' | 'جيد جداً' | 'جيد' | 'يحتاج متابعة';
  ratingTone: 'emerald' | 'teal' | 'amber' | 'red';
  previousMonthLabel: string | null;
  attendanceDelta: number | null;
  examDelta: number | null;
  homeworkRecitationPercent: number;
  homeworkRecitationDelta: number | null;
  activityDelta: number | null;
  activeParticipationCount: number;
  examSparkline: ScorecardExamPoint[];
  sessionTimeline: ScorecardSessionItem[];
  strengths: string[];
  improvements: string[];
  nextMonthRecommendations: string[];
}

export function buildScorecardShareUrl(
  studentId: string,
  term: TermName,
  monthLabel: string
): string {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('scorecard', studentId);
  url.searchParams.set('term', term);
  url.searchParams.set('month', monthLabel);
  return url.toString();
}

export function buildDayOneWelcomeWhatsAppText(
  student: CenterStudent,
  teacher: CenterTeacher,
  shareUrl?: string
): string {
  const diag = student.firstSessionDiagnostic;
  const focus = diag?.focusTopic?.trim() || 'التأسيس العام ومهارات الحل السريع';
  const engagement = diag?.initialEngagement || 'تفاعل جيد';
  const attendance = diag?.attendanceStatus || 'حاضر';
  const extraNote = diag?.welcomeNote?.trim();

  const lines = [
    `أهلاً ومرحباً بولي أمر الطالب ${student.fullName} في سنتر نيو أكاديمي`,
    `تم تسجيل الطالب بنجاح مع ${teacher.name} (${teacher.subject}):`,
    `• كود الطالب الدائم: #${student.studentCode}`,
    `• السنة والمجموعة: ${student.gradeLevel} — ${student.groupName}`,
    `• بصمة الحصة الأولى (${diag?.recordedDate || student.createdAt}): ${attendance} · التفاعل المبدئي: ${engagement}`,
    `• أول نقطة تركيز وتحسين: ${focus}`,
  ];
  if (extraNote) {
    lines.push(`• ملاحظة المعلم الأولى: ${extraNote}`);
  }
  if (shareUrl) {
    lines.push(`يمكنكم متابعة بطاقة الأداء الرقمية أولاً بأول عبر الرابط: ${shareUrl}`);
  }
  lines.push(`سعداء بانضمامكم ونتمنى لكم عاماً دراسياً متفوقاً!`);
  return lines.join('\n');
}

export function buildCenterWhatsAppLink(phone: string, text: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  let normalized = cleaned;
  if (normalized.startsWith('+')) normalized = normalized.slice(1);
  else if (normalized.startsWith('00')) normalized = normalized.slice(2);
  else if (normalized.startsWith('0')) normalized = `20${normalized.slice(1)}`;
  else if (normalized.length > 0 && normalized.length <= 10 && !normalized.startsWith('20')) {
    normalized = `20${normalized}`;
  }
  const encoded = encodeURIComponent(text);
  return normalized
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}


