import type { Timestamp } from 'firebase/firestore';

export const FIELD_LIMITS = {
  fullNameMax: 120,
  studentCodeMax: 32,
  gradeLevelMax: 80,
  groupNameMax: 100,
  parentNameMax: 120,
  parentPhoneMax: 32,
  attendanceNoteMax: 300,
  generalNoteMax: 500,
  titleMax: 160,
  summaryTitleMax: 180,
  recordTitleMax: 150,
  subjectMax: 100,
  dayOfWeekMax: 40,
  timeSlotMax: 60,
  locationMax: 120,
  instructorMax: 100,
  notesMax: 500,
  scheduleNotesMax: 400,
  descriptionMax: 1200,
  announcementBodyMax: 2000,
  summaryTextMax: 5000,
  keyPointsMaxCount: 10,
  keyPointItemMax: 300,
  resourceUrlMax: 500,
  formDescriptionMax: 1000,
  questionLabelMax: 300,
  questionsMaxCount: 20,
  respondentNameMax: 120,
  dateLabelMax: 40,
  statusLabelMax: 80,
  alertMessageMax: 1200,
  emailMax: 80,
  roleTitleMax: 80,
} as const;

export type AcademicStatus = 'ممتاز' | 'جيد جدا' | 'جيد' | 'يحتاج متابعة' | 'متعثر';
export type TuitionStatus = 'مدفوع' | 'جزئي' | 'غير مدفوع';
export type RecordType = 'exam_grade' | 'tuition_payment' | 'attendance' | 'homework' | 'custom';
export type AlertPriority = 'عادي' | 'مهم' | 'عاجل';
export type AlertStatus = 'جديد' | 'تم الإرسال' | 'تمت المتابعة';
export type AnnouncementCategory =
  | 'نصائح وإرشادات'
  | 'فيديو توعوي'
  | 'دورة وحملة توعية'
  | 'معلومة تهمك'
  | 'موعد امتحان'
  | 'تنبيه عام'
  | 'معلومة مهمة'
  | 'تنبيه لأولياء الأمور';
export type QuestionType = 'text' | 'textarea' | 'single_choice' | 'multiple_choice' | 'rating';
export type AccessRole = 'center_admin' | 'teacher';

export interface Student {
  id: string;
  fullName: string;
  studentCode: string;
  gradeLevel: string;
  groupName: string;
  studentPhone?: string;
  parentName?: string;
  parentPhone?: string;
  academicStatus: AcademicStatus;
  /** Attendance/enrollment state at the centre. 'left' moves his guardian to أولياء الأمور السابقين. */
  enrollmentState?: 'active' | 'left';
  tuitionStatus: TuitionStatus;
  tuitionAmountDue: number;
  tuitionAmountPaid: number;
  attendanceNote?: string;
  generalNote?: string;
  dayOneAttendance?: string;
  dayOneEngagement?: string;
  dayOneFocusTopic?: string;
  dayOneWelcomeNote?: string;
  dayOneRecordedDate?: string;
  teacherId?: string;
  assignedTeacherIds?: string[];
  primaryGroupId?: string;
  parentPortalToken?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StudentRecord {
  id: string;
  studentId: string;
  studentName: string;
  recordType: RecordType;
  title: string;
  score?: number;
  maxScore?: number;
  amount?: number;
  statusLabel?: string;
  dateLabel: string;
  notes?: string;
  reportStateJson?: string;
  isLocked?: boolean;
  teacherId?: string;
  groupId?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ParentAlert {
  id: string;
  studentId?: string;
  studentName: string;
  parentPhone?: string;
  title: string;
  message: string;
  priority: AlertPriority;
  status: AlertStatus;
  teacherId?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ScheduleItem {
  id: string;
  title: string;
  gradeLevel?: string;
  groupName: string;
  dayOfWeek: string;
  timeSlot: string;
  location: string;
  instructor: string;
  notes?: string;
  isActive: boolean;
  teacherId?: string;
  groupId?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Accomplishment {
  id: string;
  title: string;
  gradeLevel?: string;
  monthLabel?: string;
  subjectOrTrack: string;
  description: string;
  progressPercent: number;
  dateLabel: string;
  isPublished: boolean;
  teacherId?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Announcement {
  id: string;
  title: string;
  gradeLevel?: string;
  monthLabel?: string;
  category: AnnouncementCategory;
  body: string;
  mediaUrl?: string;
  isPinned: boolean;
  isPublished: boolean;
  dateLabel: string;
  teacherId?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface LessonSummary {
  id: string;
  title: string;
  subject: string;
  gradeLevel: string;
  monthLabel?: string;
  summaryText: string;
  keyPoints: string[];
  resourceUrl?: string;
  dateLabel: string;
  isPublished: boolean;
  teacherId?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SurveyQuestion {
  id: string;
  label: string;
  type: QuestionType;
  required?: boolean;
  options?: string[];
}

export interface SurveyForm {
  id: string;
  title: string;
  description?: string;
  isActive: boolean;
  showInPortal: boolean;
  askRespondentName: boolean;
  questions: SurveyQuestion[];
  teacherId?: string;
  teacherName?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FormResponse {
  id: string;
  formId: string;
  teacherId?: string;
  respondentName?: string;
  answers: Record<string, string | string[] | number>;
  submittedAt?: Timestamp;
}

export interface AuthorizedTeacher {
  id: string;
  email: string;
  displayName: string;
  roleTitle: string;
  isActive: boolean;
  accessRole?: AccessRole;
  teacherProfileId?: string;
  assignedSubject?: string;
  assignedTeacherName?: string;
  addedBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type HonorTier = 'ماسي' | 'ذهبي' | 'فضي';

export const HONOR_TIERS: HonorTier[] = ['ماسي', 'ذهبي', 'فضي'];

export interface Honor {
  id: string;
  honoreeName: string;
  gradeLevel: string;
  title: string;
  description?: string;
  tier?: HonorTier;
  scorePercent?: number;
  dateLabel: string;
  isPublished: boolean;
  teacherId?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type RegistrationRole = 'student' | 'parent';
export type RegistrationStatus = 'جديد' | 'تم التواصل' | 'مسجل بالسنتر';

export interface PortalRegistration {
  id: string;
  roleType: RegistrationRole;
  fullName: string;
  gradeLevel: string;
  phone: string;
  studentName?: string;
  subjectName?: string;
  teacherId?: string;
  teacherName?: string;
  enrollmentCardId?: string;
  notes?: string;
  status: RegistrationStatus;
  submittedAt?: Timestamp;
}

export interface EnrollmentCard {
  id: string;
  roleType: RegistrationRole;
  displayLabel: string;
  gradeLevel: string;
  subjectName: string;
  teacherId?: string;
  teacherName: string;
  status: RegistrationStatus;
  studentId?: string;
  academicStatus?: AcademicStatus;
  overallLevelPercent?: number;
  attendancePercent?: number;
  attendedCount?: number;
  totalSessions?: number;
  homeworkPercent?: number;
  examAvgPercent?: number;
  latestExamTitle?: string;
  latestExamPercent?: number;
  latestExamDate?: string;
  teacherFeedbackNote?: string;
  recentAlertTitle?: string;
  recentAlertMessage?: string;
  recentAlertPriority?: AlertPriority;
  recentAlertDate?: string;
  studentCode?: string;
  monthlyDue?: number;
  monthlyPaid?: number;
  tuitionStatus?: TuitionStatus;
  dayOneAttendance?: string;
  dayOneEngagement?: string;
  dayOneFocusTopic?: string;
  dayOneWelcomeNote?: string;
  dayOneRecordedDate?: string;
  groupName?: string;
  absentCount?: number;
  recitationPercent?: number;
  activityPercent?: number;
  parentPortalToken?: string;
  voiceNoteBase64?: string;
  voiceNoteMime?: string;
  voiceNoteSeconds?: number;
  voiceNoteTeacherName?: string;
  voiceNoteUpdatedAt?: Timestamp;
  recentExamsSummary?: string;
  feeItemsSummary?: string;
  monthlyReportJson?: string;
  reportMonthLabel?: string;
  isReportLocked?: boolean;
  reportUpdatedAt?: Timestamp;
  submittedAt?: Timestamp;
}

export interface GroupScheduleSlot {
  day: string;
  timeSlot: string;
}

export interface GroupFeeItem {
  id: string;
  name: string;
  amount: number;
}

export interface ClassGroup {
  id: string;
  teacherId: string;
  teacherName: string;
  subject: string;
  title: string;
  gradeLevel: string;
  dayOfWeek: string;
  timeSlot: string;
  scheduleDays?: GroupScheduleSlot[];
  monthlyFee?: number;
  extraFeeItems?: GroupFeeItem[];
  location: string;
  notes?: string;
  isActive: boolean;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export function computeGroupTotalFee(
  group?: Pick<ClassGroup, 'monthlyFee' | 'extraFeeItems'> | null
): number {
  if (!group) return 0;
  const base = Math.max(0, Number(group.monthlyFee) || 0);
  const extras = Array.isArray(group.extraFeeItems)
    ? group.extraFeeItems.reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0)
    : 0;
  return base + extras;
}

export type EnrollmentLinkStatus = 'نشط' | 'مؤجل' | 'منسحب';

export interface StudentTeacherLink {
  id: string;
  studentId: string;
  studentName: string;
  teacherId: string;
  teacherName: string;
  subject: string;
  groupId?: string;
  groupName?: string;
  status: EnrollmentLinkStatus;
  assignedBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AuditActionType =
  | 'student_create'
  | 'student_update'
  | 'student_delete'
  | 'session_create'
  | 'session_update'
  | 'session_save'
  | 'session_delete'
  | 'grade_or_tuition_record'
  | 'alert_create'
  | 'alert_send'
  | 'parent_alert_send'
  | 'group_save'
  | 'enrollment_link'
  | 'registration_convert'
  | 'registration_update'
  | 'permission_update'
  | 'assistant_config_update'
  | 'report_approve'
  | 'report_lock'
  | 'report_reopen';

export interface AuditLogEntry {
  id: string;
  action: AuditActionType;
  targetType: string;
  targetId: string;
  targetName: string;
  teacherId: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  actorRole: AccessRole;
  summary: string;
  createdAt?: Timestamp;
}

export function studentBelongsToTeacher(
  student: Student,
  teacherId: string,
  links: StudentTeacherLink[] = []
): boolean {
  if (!teacherId) return false;
  if (student.teacherId === teacherId) return true;
  if (Array.isArray(student.assignedTeacherIds) && student.assignedTeacherIds.includes(teacherId)) {
    return true;
  }
  return links.some(
    (l) => l.studentId === student.id && l.teacherId === teacherId && l.status === 'نشط'
  );
}

export const SUBJECT_OPTIONS = [
  'العلوم',
  'الرياضيات',
  'اللغة العربية',
  'اللغة الإنجليزية',
  'الفيزياء',
  'الكيمياء',
  'الأحياء',
  'الدراسات الاجتماعية',
  'الحاسب الآلي',
] as const;

export function matchesSubjectFilter(
  itemText: string | undefined,
  targetSubject: string | undefined | null
): boolean {
  if (!targetSubject || targetSubject === 'الكل') return true;
  if (!itemText) return false;
  const normA = itemText.trim().toLowerCase();
  const normB = targetSubject.trim().toLowerCase();
  return normA === normB || normA.includes(normB) || normB.includes(normA);
}

export function matchesTeacherOwnership(
  itemTeacherId: string | undefined,
  teacher: { id: string; name: string; subject: string },
  fallbackTextA?: string,
  fallbackTextB?: string
): boolean {
  if (itemTeacherId && itemTeacherId.trim()) {
    return itemTeacherId.trim() === teacher.id;
  }
  return (
    matchesSubjectFilter(fallbackTextA, teacher.name) ||
    matchesSubjectFilter(fallbackTextB, teacher.subject)
  );
}

export const GRADE_LEVELS = [
  'الصف الرابع الابتدائي',
  'الصف الخامس الابتدائي',
  'الصف السادس الابتدائي',
  'الصف الأول الإعدادي',
  'الصف الثاني الإعدادي',
  'الصف الثالث الإعدادي',
  'الصف الأول الثانوي',
  'الصف الثاني الثانوي',
  'الصف الثالث الثانوي',
] as const;

export function getNextSequentialStudentCode(
  students: Array<{ studentCode?: string }>
): string {
  const used = new Set<string>();
  let maxNumeric = 100;

  students.forEach((s) => {
    const raw = (s.studentCode || '').trim();
    if (!raw) return;
    used.add(raw);
    if (/^\d+$/.test(raw)) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 100 && n > maxNumeric) {
        maxNumeric = n;
      }
    } else {
      const trailing = raw.match(/(\d+)$/);
      if (trailing) {
        const n = Number(trailing[1]);
        if (Number.isFinite(n) && n >= 100 && n > maxNumeric) {
          maxNumeric = n;
        }
      }
    }
  });

  let candidate = maxNumeric + 1;
  while (used.has(String(candidate))) {
    candidate += 1;
  }
  return String(candidate);
}

export const DAYS_OF_WEEK = [
  'السبت',
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
] as const;

export const ACADEMIC_STATUSES: AcademicStatus[] = [
  'ممتاز',
  'جيد جدا',
  'جيد',
  'يحتاج متابعة',
  'متعثر',
];

export const TUITION_STATUSES: TuitionStatus[] = ['مدفوع', 'جزئي', 'غير مدفوع'];

export const ANNOUNCEMENT_CATEGORIES: AnnouncementCategory[] = [
  'نصائح وإرشادات',
  'فيديو توعوي',
  'دورة وحملة توعية',
  'معلومة تهمك',
  'موعد امتحان',
  'تنبيه عام',
  'معلومة مهمة',
  'تنبيه لأولياء الأمور',
];

export const RECORD_TYPE_LABELS: Record<RecordType, string> = {
  exam_grade: 'درجة امتحان',
  tuition_payment: 'دفع مصاريف',
  attendance: 'حضور وغياب',
  homework: 'واجب منزلي',
  custom: 'إضافة يدوية',
};

export function createDocId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  const timePart = Date.now().toString(36);
  return `${prefix}_${timePart}_${randomPart}`;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function emailToTeacherDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, '_at_')
    .replace(/\./g, '_dot_')
    .replace(/\+/g, '_plus_');
}

export function matchesGradeFilter(
  itemGrade: string | undefined,
  selectedGrade: string | null
): boolean {
  if (!selectedGrade || selectedGrade === 'الكل') return true;
  if (!itemGrade || itemGrade === 'الكل' || itemGrade.trim() === '') return true;
  return itemGrade.trim() === selectedGrade.trim();
}

export type PortalSectionId =
  | 'subject_tabs'
  | 'comprehensive_exams'
  | 'surveys'
  | 'why_academy'
  | 'honors'
  | 'teachers'
  | 'support_contact'
  | 'schedules'
  | 'accomplishments'
  | 'announcements';

export type SectionSize = 'compact' | 'normal' | 'large';
export type IconFrameStyle = 'minimal' | 'soft_square' | 'circle' | 'outlined';
export type CardRadiusStyle = 'sharp' | 'rounded' | 'soft';
export type SpacingScale = 'compact' | 'normal' | 'relaxed';
export type HeroTextSize = 'medium' | 'large' | 'xlarge';

export interface PortalSectionConfig {
  id: PortalSectionId;
  label: string;
  visible: boolean;
  size: SectionSize;
}

export type PortalVisibilityKey =
  | 'splashIntro'
  | 'navbarLinks'
  | 'heroKicker'
  | 'heroSubtitle'
  | 'heroPrimaryCta'
  | 'heroSecondaryCta'
  | 'heroVisualBadge'
  | 'teachersHeader'
  | 'teacherCardBio'
  | 'teacherCardButtons'
  | 'roleGatewayCards'
  | 'whyAcademyCards'
  | 'honorsHeader'
  | 'honorsTierStrip'
  | 'subjectTabsTeachers'
  | 'subjectTabsPlans'
  | 'subjectTabsSchedules'
  | 'subjectTabsSummaries'
  | 'subjectTabsHonors'
  | 'subjectTabsExams'
  | 'supportFloatingBtn'
  | 'studentWorkspaceSchedules'
  | 'studentWorkspaceMetrics'
  | 'studentWorkspaceAlerts'
  | 'studentWorkspaceSummaries'
  | 'footerSection';

export type PortalCopyKey =
  | 'splashTagline'
  | 'navSubjects'
  | 'navTeachers'
  | 'navAnnouncements'
  | 'navWhy'
  | 'navHonors'
  | 'navSupport'
  | 'navPortal'
  | 'heroKicker'
  | 'heroPrimaryCta'
  | 'heroSecondaryCta'
  | 'heroVisualKicker'
  | 'heroVisualTitle'
  | 'subjectTabsKicker'
  | 'subjectTabsTitle'
  | 'subjectTabsHint'
  | 'announcementsKicker'
  | 'announcementsTitle'
  | 'announcementsHint'
  | 'examsKicker'
  | 'examsTitle'
  | 'examsHint'
  | 'surveysKicker'
  | 'surveysTitle'
  | 'surveysHint'
  | 'supportKicker'
  | 'supportTitle'
  | 'supportHint'
  | 'supportBtnLabel'
  | 'teachersKicker'
  | 'teachersTitle'
  | 'teachersHint'
  | 'teacherViewBtn'
  | 'teacherEnrollBtn'
  | 'roleGatewayKicker'
  | 'roleGatewayTitle'
  | 'roleGatewayHint'
  | 'studentRoleTitle'
  | 'studentRoleDesc'
  | 'parentRoleTitle'
  | 'parentRoleDesc'
  | 'whyKicker'
  | 'whyTitle'
  | 'whyHint'
  | 'why1Title'
  | 'why1Desc'
  | 'why2Title'
  | 'why2Desc'
  | 'why3Title'
  | 'why3Desc'
  | 'why4Title'
  | 'why4Desc'
  | 'why5Title'
  | 'why5Desc'
  | 'honorsKicker'
  | 'honorsTitle'
  | 'honorsSubtitle'
  | 'workspaceTitleParent'
  | 'workspaceTitleStudent'
  | 'addSubjectBtn'
  | 'addChildBtn'
  | 'footerTitle'
  | 'footerRights';

export const DEFAULT_PORTAL_VISIBILITY: Record<PortalVisibilityKey, boolean> = {
  splashIntro: true,
  navbarLinks: true,
  heroKicker: true,
  heroSubtitle: true,
  heroPrimaryCta: true,
  heroSecondaryCta: false,
  heroVisualBadge: true,
  teachersHeader: true,
  teacherCardBio: true,
  teacherCardButtons: true,
  roleGatewayCards: false,
  whyAcademyCards: true,
  honorsHeader: true,
  honorsTierStrip: true,
  subjectTabsTeachers: true,
  subjectTabsPlans: true,
  subjectTabsSchedules: true,
  subjectTabsSummaries: true,
  subjectTabsHonors: true,
  subjectTabsExams: true,
  supportFloatingBtn: true,
  studentWorkspaceSchedules: true,
  studentWorkspaceMetrics: true,
  studentWorkspaceAlerts: true,
  studentWorkspaceSummaries: true,
  footerSection: true,
};

export const DEFAULT_PORTAL_COPY: Record<PortalCopyKey, string> = {
  splashTagline: 'رحلتك نحو التفوق تبدأ بخطوة واثقة',
  navSubjects: 'المواد الدراسية',
  navTeachers: 'المعلمون',
  navAnnouncements: 'حاجات تهمك',
  navWhy: 'ليه تنضم لينا',
  navHonors: 'الأوائل',
  navSupport: 'كلم الدعم',
  navPortal: 'المواد والملخصات',
  heroKicker: 'البوابة التعليمية المفتوحة',
  heroPrimaryCta: 'تصفح كل المواد',
  heroSecondaryCta: 'كلم الدعم / تواصل مع السنتر',
  heroVisualKicker: 'خطط المنهج · مواعيد الحصص · ملخصات المعلمين',
  heroVisualTitle: 'كل مادة منظمة بملخصاتها وأوائلها وامتحاناتها الشاملة',
  subjectTabsKicker: 'المسار المنظم حسب المادة والمعلم والسنة الدراسية',
  subjectTabsTitle: 'اختر المادة، ثم معلمها، ثم السنة الدراسية',
  subjectTabsHint: 'اضغط على أي مادة لفتح صفحتها الخاصة واختيار المعلم والاطلاع على تقسيمة المنهج والمواعيد والملفات والأوائل',
  announcementsKicker: 'نصائح ودورات وفيديوهات دورية للطلاب وأولياء الأمور',
  announcementsTitle: 'حاجات تهمك',
  announcementsHint: 'مقالات، نصائح تربوية، دورات توعية، وفيديوهات مفيدة يرفعها معلمو السنتر باستمرار',
  examsKicker: 'الاختبارات التقييمية والامتحان الشامل',
  examsTitle: 'الامتحانات الشاملة ومواعيد التقييم',
  examsHint: 'تابع مواعيد وتفاصيل الامتحان الشامل لكل مادة فور إتاحتها من المعلم',
  surveysKicker: 'نماذج واستطلاعات الرأي المفتوحة',
  surveysTitle: 'الاستبيانات والفورم التفاعلي',
  surveysHint: 'شارك برأيك أو احجز موعدك عبر النماذج التالية بدون تسجيل دخول',
  supportKicker: 'خدمة الطلاب وأولياء الأمور',
  supportTitle: 'كلم الدعم / تواصل مع السنتر مباشرة',
  supportHint: 'أرسل استفسارك أو رسالتك لإدارة السنتر أو لمعلم المادة دون الحاجة لتسجيل حساب',
  supportBtnLabel: 'كلم الدعم',
  teachersKicker: 'هيئة التدريس بالسنتر',
  teachersTitle: 'معلمو السنتر',
  teachersHint: 'اضغط على أي معلم لفتح صفحته الخاصة ومتابعة مواده وسنواته الدراسية ومواعيده',
  teacherViewBtn: 'دخول صفحة المعلم',
  teacherEnrollBtn: 'نبذة سريعة',
  roleGatewayKicker: 'تحديد الهوية والدور',
  roleGatewayTitle: 'هل أنت طالب تسجل لنفسك، أم ولي أمر يتابع أبناءه؟',
  roleGatewayHint: 'اختر صفتك للبدء في مسار منظم — ويمكنك قبلها تصفح نبذة السنتر والمعلمين بحرية كاملة',
  studentRoleTitle: 'أنا طالب (أسجل لنفسي)',
  studentRoleDesc: 'أنشئ حسابك ببياناتك الأساسية واختر الصف ثم المواد والمعلمين في خطوات منظمة',
  parentRoleTitle: 'أنا ولي أمر (أتابع أبنائي)',
  parentRoleDesc: 'أنشئ حساباً واحداً لك ثم أضف أي عدد من الأبناء ولكل ابن ملفه المستقل',
  whyKicker: 'مميزات المنظومة التعليمية',
  whyTitle: 'ليه تنضم لينا؟',
  whyHint: 'كل ما يحتاجه الطالب وولي الأمر من شرح ومتابعة دقيقة في مكان واحد',
  why1Title: 'شرح منظم ومبسط للمنهج',
  why1Desc: 'تبسيط كل درس خطوة بخطوة مع أمثلة تطبيقية وتدريب عملي على أهم أفكار الامتحانات.',
  why2Title: 'امتحانات حصة وشاملة بالـ %',
  why2Desc: 'اختبار قصير في كل حصة وامتحان شامل دوري مع قياس فوري للنسبة المئوية لمستوى الطالب.',
  why3Title: 'تسميع وأنشطة تفاعلية مستمرة',
  why3Desc: 'مشاركة فعلية داخل الحصة وتسميع دوري لتثبيت الحفظ والفهم أولاً بأول دون تراكم.',
  why4Title: 'تقارير أداء فورية وواتساب لولي الأمر',
  why4Desc: 'رصد الحضور والواجب والمستوى وإبلاغ ولي الأمر مباشرة بأي ملاحظات أو مواعيد امتحانات.',
  why5Title: 'لوحة شرف وتحفيز أوائل الدفعة',
  why5Desc: 'تكريم المتفوقين دورياً ضمن الفئة الماسية والذهبية والفضية لتشجيع التميز المستمر.',
  honorsKicker: 'أوائل السنتر ولوحة الشرف',
  honorsTitle: 'أوائل الطلاب ولوحة الشرف',
  honorsSubtitle: 'تكريم أوائل الاختبارات والامتحانات الشاملة عبر الفئات الماسية والذهبية والفضية',
  workspaceTitleParent: 'لوحة متابعة ولي الأمر',
  workspaceTitleStudent: 'لوحة متابعة الطالب',
  addSubjectBtn: 'تسجيل مادة جديدة',
  addChildBtn: 'إضافة طالب / ابن',
  footerTitle: 'البوابة التعليمية للسنتر',
  footerRights: 'جميع الحقوق محفوظة.',
};

export interface CenterSocialLinks {
  facebook?: string;
  whatsapp?: string;
  instagram?: string;
  telegram?: string;
}

export const SOCIAL_LINK_PLATFORMS: {
  key: keyof CenterSocialLinks;
  label: string;
  placeholder: string;
}[] = [
  { key: 'facebook', label: 'فيسبوك', placeholder: 'https://facebook.com/...' },
  { key: 'whatsapp', label: 'واتساب', placeholder: 'https://wa.me/2010...' },
  { key: 'instagram', label: 'إنستجرام', placeholder: 'https://instagram.com/...' },
  { key: 'telegram', label: 'تليجرام', placeholder: 'https://t.me/...' },
];

export function normalizeSocialLinks(
  raw?: Partial<CenterSocialLinks> | null
): CenterSocialLinks {
  const out: CenterSocialLinks = {};
  if (!raw) return out;
  SOCIAL_LINK_PLATFORMS.forEach(({ key }) => {
    const value = raw[key];
    if (typeof value === 'string' && value.trim()) {
      out[key] = value.trim().slice(0, 300);
    }
  });
  return out;
}

export function hasSocialLinks(raw?: Partial<CenterSocialLinks> | null): boolean {
  return Object.keys(normalizeSocialLinks(raw)).length > 0;
}

export interface SiteAppearance {
  brandName: string;
  heroTitle: string;
  heroSubtitle?: string;
  primaryColor: string;
  accentColor: string;
  canvasColor: string;
  iconStyle: IconFrameStyle;
  cardRadius: CardRadiusStyle;
  spacingScale: SpacingScale;
  heroTextSize: HeroTextSize;
  showHeroImage: boolean;
  heroImageUrl?: string;
  showSummaryImage: boolean;
  summaryImageUrl?: string;
  showAccomplishImage: boolean;
  accomplishImageUrl?: string;
  showTeacherCard: boolean;
  teacherName?: string;
  teacherTitle?: string;
  teacherPhotoUrl?: string;
  sections: PortalSectionConfig[];
  visibility?: Partial<Record<PortalVisibilityKey, boolean>>;
  copy?: Partial<Record<PortalCopyKey, string>>;
  layoutRevision?: number;
  socialLinks?: CenterSocialLinks;
  updatedBy?: string;
  updatedAt?: Timestamp;
}

export const DEFAULT_HERO_IMAGE = '/src/assets/images/hero_new_academy_1796396307629.jpg';
export const DEFAULT_SUMMARY_IMAGE = '/src/assets/images/lesson_summary_cover_1796396307576.jpg';
export const DEFAULT_ACCOMPLISH_IMAGE = '/src/assets/images/accomplishment_emblem_1796396307600.jpg';

export const PORTAL_LAYOUT_REVISION = 4;

export const DEFAULT_SITE_APPEARANCE: SiteAppearance = {
  brandName: 'نيو أكاديمي',
  heroTitle: 'رحلتك نحو التفوق تبدأ من هنا — متابعة دقيقة لكل حصة ولكل طالب',
  heroSubtitle:
    'منصة تعليمية متكاملة تجمع بين نخبة المعلمين، تقييم المستوى بنسبة مئوية دقيقة، ومتابعة مباشرة مع ولي الأمر.',
  primaryColor: '#0B3B32',
  accentColor: '#B8860B',
  canvasColor: '#F6FAF8',
  iconStyle: 'soft_square',
  cardRadius: 'rounded',
  spacingScale: 'normal',
  heroTextSize: 'large',
  showHeroImage: true,
  heroImageUrl: DEFAULT_HERO_IMAGE,
  showSummaryImage: true,
  summaryImageUrl: DEFAULT_SUMMARY_IMAGE,
  showAccomplishImage: true,
  accomplishImageUrl: DEFAULT_ACCOMPLISH_IMAGE,
  showTeacherCard: false,
  teacherName: 'أ. محمد صبحي',
  teacherTitle: 'المعلم المشرف · سنتر نيو أكاديمي',
  teacherPhotoUrl: '',
  layoutRevision: PORTAL_LAYOUT_REVISION,
  sections: [
    { id: 'teachers', label: 'معلمو السنتر (فتح صفحة كل معلم في صفحة مستقلة)', visible: true, size: 'normal' },
    { id: 'subject_tabs', label: 'المواد الدراسية (تفتح المادة ثم المعلم في صفحة مستقلة)', visible: true, size: 'normal' },
    { id: 'honors', label: 'أوائل الطلاب ولوحة الشرف', visible: true, size: 'normal' },
    { id: 'announcements', label: 'حاجات تهمك (نصايح، دورات، فيديوهات وحملات)', visible: true, size: 'normal' },
    { id: 'why_academy', label: 'ليه تنضم لينا؟ (مزايا المنصة)', visible: true, size: 'normal' },
    { id: 'surveys', label: 'الاستبيان والفورم التفاعلي', visible: false, size: 'normal' },
    { id: 'comprehensive_exams', label: 'قسم الامتحان الشامل العام (خارج صفحة المعلم)', visible: false, size: 'normal' },
    { id: 'support_contact', label: 'قسم الدعم الكبير في الصفحة (الزر الجانبي يظل ظاهراً)', visible: false, size: 'normal' },
    { id: 'schedules', label: 'جدول الحصص العام (مخفي — المواعيد داخل صفحة المعلم)', visible: false, size: 'normal' },
    { id: 'accomplishments', label: 'إنجازات مطابقة عامة (مخفي — التقسيمة داخل صفحة المعلم)', visible: false, size: 'normal' },
  ],
  visibility: { ...DEFAULT_PORTAL_VISIBILITY },
  copy: { ...DEFAULT_PORTAL_COPY },
};

export function resolvePortalAppearance(raw?: Partial<SiteAppearance> | null): SiteAppearance {
  if (!raw) return DEFAULT_SITE_APPEARANCE;
  const isCurrentRev = raw.layoutRevision === PORTAL_LAYOUT_REVISION;
  if (isCurrentRev) {
    return {
      ...DEFAULT_SITE_APPEARANCE,
      ...raw,
      sections: mergeAppearanceSections(raw.sections),
      visibility: resolvePortalVisibility({ ...DEFAULT_SITE_APPEARANCE, ...raw }),
      copy: resolvePortalCopy({ ...DEFAULT_SITE_APPEARANCE, ...raw }),
      socialLinks: normalizeSocialLinks(raw.socialLinks),
    };
  }
  return {
    ...DEFAULT_SITE_APPEARANCE,
    ...raw,
    showTeacherCard: false,
    sections: DEFAULT_SITE_APPEARANCE.sections,
    visibility: {
      ...resolvePortalVisibility({ ...DEFAULT_SITE_APPEARANCE, ...raw }),
      heroSecondaryCta: false,
    },
    copy: resolvePortalCopy({ ...DEFAULT_SITE_APPEARANCE, ...raw }),
    socialLinks: normalizeSocialLinks(raw.socialLinks),
    layoutRevision: PORTAL_LAYOUT_REVISION,
  };
}

export function resolvePortalVisibility(
  appearance?: SiteAppearance
): Record<PortalVisibilityKey, boolean> {
  return {
    ...DEFAULT_PORTAL_VISIBILITY,
    ...(appearance?.visibility || {}),
  };
}

export function resolvePortalCopy(
  appearance?: SiteAppearance
): Record<PortalCopyKey, string> {
  const merged = { ...DEFAULT_PORTAL_COPY };
  if (appearance?.copy) {
    (Object.keys(DEFAULT_PORTAL_COPY) as PortalCopyKey[]).forEach((k) => {
      const val = appearance.copy?.[k];
      if (typeof val === 'string' && val.trim() !== '') {
        merged[k] = val;
      }
    });
  }
  return merged;
}

export function mergeAppearanceSections(saved?: PortalSectionConfig[]): PortalSectionConfig[] {
  const base = DEFAULT_SITE_APPEARANCE.sections;
  const activeMap = new Map(base.map((s) => [s.id, s]));
  if (!saved || saved.length === 0) return base;
  const filteredSaved = saved
    .filter((s) => activeMap.has(s.id))
    .map((s) => ({
      ...s,
      label: activeMap.get(s.id)!.label,
    }));
  const existingIds = new Set(filteredSaved.map((s) => s.id));
  const missing = base.filter((b) => !existingIds.has(b.id));
  return [...filteredSaved, ...missing];
}

export type SessionAttendanceStatus = 'حضر' | 'اعتذر' | 'غاب';
export type SessionHomeworkStatus = 'عمل الواجب' | 'لم يعمل الواجب' | 'غير مكتمل' | 'لا يوجد واجب';
export type SessionStudiedStatus = 'كان مذاكر' | 'نصف مذاكرة' | 'لم يذاكر';
export type SessionFeeStatus = 'دفع' | 'دفع جزئي' | 'لم يدفع';
export type SessionRecitationStatus = 'أتقن التسميع' | 'تسميع متوسط' | 'لم يُسمّع';
export type SessionActivityStatus = 'تفاعل ممتاز' | 'متفاعل' | 'مشاركة محدودة' | 'لم يشارك';

export type SessionAssessmentType =
  | 'حصة'
  | 'امتحان شامل'
  | 'حصة متابعة'
  | 'امتحان حصة'
  | 'تسميع'
  | 'نشاط تفاعلي';

export type AssessmentType = SessionAssessmentType;

export type SessionCriteriaKey =
  | 'attendance'
  | 'fees'
  | 'homework'
  | 'studied'
  | 'recitation'
  | 'activity'
  | 'exam';

export const SESSION_ASSESSMENT_TYPES: SessionAssessmentType[] = [
  'حصة',
  'امتحان شامل',
];

export const LEGACY_SESSION_EQUIVALENT_TYPES: SessionAssessmentType[] = [
  'حصة',
  'حصة متابعة',
  'امتحان حصة',
  'تسميع',
  'نشاط تفاعلي',
];

export const SESSION_CRITERIA_META: {
  key: SessionCriteriaKey;
  label: string;
  shortLabel: string;
}[] = [
  { key: 'attendance', label: 'الحضور والغياب', shortLabel: 'الحضور' },
  { key: 'recitation', label: 'تسميع', shortLabel: 'تسميع' },
  { key: 'homework', label: 'واجب', shortLabel: 'واجب' },
  { key: 'exam', label: 'امتحان الحصة', shortLabel: 'امتحان' },
  { key: 'activity', label: 'تقييم', shortLabel: 'تقييم' },
  { key: 'fees', label: 'دفع المصاريف', shortLabel: 'المصاريف' },
  { key: 'studied', label: 'المذاكرة والاستعداد', shortLabel: 'المذاكرة' },
];

export const PRIMARY_SESSION_CRITERIA_META: {
  key: SessionCriteriaKey;
  label: string;
  shortLabel: string;
}[] = [
  { key: 'attendance', label: 'الحضور والغياب', shortLabel: 'الحضور' },
  { key: 'recitation', label: 'تسميع', shortLabel: 'تسميع' },
  { key: 'homework', label: 'واجب', shortLabel: 'واجب' },
  { key: 'exam', label: 'امتحان الحصة', shortLabel: 'امتحان' },
  { key: 'activity', label: 'تقييم', shortLabel: 'تقييم' },
];

export const DEFAULT_CRITERIA_BY_TYPE: Record<SessionAssessmentType, SessionCriteriaKey[]> = {
  'حصة': ['attendance', 'recitation', 'homework', 'exam', 'activity'],
  'امتحان شامل': ['attendance', 'exam'],
  'حصة متابعة': ['attendance', 'fees', 'homework', 'studied'],
  'امتحان حصة': ['attendance', 'exam', 'homework'],
  'تسميع': ['attendance', 'recitation', 'exam'],
  'نشاط تفاعلي': ['attendance', 'activity', 'studied'],
};

export const SESSION_ATTENDANCE_OPTIONS: SessionAttendanceStatus[] = ['حضر', 'اعتذر', 'غاب'];
export const SESSION_HOMEWORK_OPTIONS: SessionHomeworkStatus[] = [
  'عمل الواجب',
  'لم يعمل الواجب',
  'غير مكتمل',
  'لا يوجد واجب',
];
export const SESSION_STUDIED_OPTIONS: SessionStudiedStatus[] = [
  'كان مذاكر',
  'نصف مذاكرة',
  'لم يذاكر',
];
export const SESSION_FEE_STATUS_OPTIONS: SessionFeeStatus[] = ['دفع', 'دفع جزئي', 'لم يدفع'];
export const SESSION_RECITATION_OPTIONS: SessionRecitationStatus[] = [
  'أتقن التسميع',
  'تسميع متوسط',
  'لم يُسمّع',
];
export const SESSION_ACTIVITY_OPTIONS: SessionActivityStatus[] = [
  'تفاعل ممتاز',
  'متفاعل',
  'مشاركة محدودة',
  'لم يشارك',
];

export const ABSENCE_REASON_CHIPS = [
  'مرض / تعب',
  'ظرف عائلي',
  'امتحان مدرسة',
  'سفر',
  'بدون إذن مسبق',
] as const;

export interface SessionStudentEntry {
  studentId: string;
  studentName: string;
  studentCode?: string;
  attendance: SessionAttendanceStatus;
  absenceReason?: string;
  homeworkStatus: SessionHomeworkStatus;
  studiedStatus: SessionStudiedStatus;
  tuitionPaidAmount: number;
  feeStatus?: SessionFeeStatus;
  recitationStatus?: SessionRecitationStatus;
  activityStatus?: SessionActivityStatus;
  examScore?: number;
  examMaxScore?: number;
  examPercentage?: number;
  notes?: string;
}

export type ClassSessionFlowStatus = 'لم تبدأ' | 'جارية' | 'مكتملة';

export interface ClassSession {
  id: string;
  title: string;
  gradeLevel: string;
  groupName?: string;
  instructorName?: string;
  sessionDate: string;
  sessionNotes?: string;
  assessmentType?: SessionAssessmentType;
  enabledCriteria?: SessionCriteriaKey[];
  examMaxScore?: number;
  sessionStatus?: ClassSessionFlowStatus;
  isExtra?: boolean;
  entries: SessionStudentEntry[];
  teacherId?: string;
  groupId?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export function calcExamPercentage(score?: number, maxScore?: number): number | null {
  if (score === undefined || score === null || !Number.isFinite(score)) return null;
  if (!maxScore || maxScore <= 0 || !Number.isFinite(maxScore)) return null;
  return Math.min(100, Math.max(0, Math.round((score / maxScore) * 100)));
}

export interface MethodologyThresholdsInput {
  excellentMin: number;
  veryGoodMin: number;
  goodMin: number;
  followupMin: number;
}

export interface MethodologyConfigInput {
  criteria: {
    key: string;
    enabled: boolean;
    weight: number;
    isCustom?: boolean;
  }[];
  thresholds?: MethodologyThresholdsInput;
}

export function getPercentageTierLabel(
  pct: number,
  thresholds?: MethodologyThresholdsInput
): {
  label: AcademicStatus;
  colorClass: string;
  barClass: string;
} {
  const ex = thresholds?.excellentMin ?? 85;
  const vg = thresholds?.veryGoodMin ?? 75;
  const gd = thresholds?.goodMin ?? 60;
  const fu = thresholds?.followupMin ?? 45;

  if (pct >= ex) {
    return { label: 'ممتاز', colorClass: 'text-[#0D6E52]', barClass: 'bg-[#0D6E52]' };
  }
  if (pct >= vg) {
    return { label: 'جيد جدا', colorClass: 'text-[#0B3B32]', barClass: 'bg-[#10B981]' };
  }
  if (pct >= gd) {
    return { label: 'جيد', colorClass: 'text-[#8A641E]', barClass: 'bg-[#D97706]' };
  }
  if (pct >= fu) {
    return { label: 'يحتاج متابعة', colorClass: 'text-[#B45309]', barClass: 'bg-[#F59E0B]' };
  }
  return { label: 'متعثر', colorClass: 'text-[#B91C1C]', barClass: 'bg-[#DC2626]' };
}

export interface StudentPerformanceExamItem {
  id: string;
  title: string;
  typeLabel: string;
  dateLabel: string;
  score: number;
  maxScore: number;
  percent: number;
}

export interface StudentPerformanceMetrics {
  totalSessions: number;
  attendedCount: number;
  excusedCount: number;
  absentCount: number;
  attendancePercent: number | null;
  homeworkPercent: number | null;
  engagementPercent: number | null;
  studiedPercent?: number | null;
  recitationPercent?: number | null;
  activityPercent?: number | null;
  customCriteriaPercents?: Record<string, number>;
  examCount: number;
  examAvgPercent: number | null;
  comprehensiveExamCount: number;
  comprehensiveAvgPercent: number | null;
  overallLevelPercent: number | null;
  levelLabel: AcademicStatus | null;
  recentExams: StudentPerformanceExamItem[];
}

function parseCustomRatingsFromNoteText(notes?: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (!notes) return out;
  const re = /\[بند:([a-zA-Z0-9_-]+)=(\d{1,3})\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(notes)) !== null) {
    const val = Number(m[2]);
    if (Number.isFinite(val)) {
      out[m[1]] = Math.min(100, Math.max(0, Math.round(val)));
    }
  }
  return out;
}

export function computeStudentMetrics(
  studentId: string,
  sessions: ClassSession[],
  records: StudentRecord[],
  methodology?: MethodologyConfigInput
): StudentPerformanceMetrics {
  let totalSessions = 0;
  let attendedCount = 0;
  let excusedCount = 0;
  let absentCount = 0;

  let hwEvaluated = 0;
  let hwScoreSum = 0;

  let engEvaluated = 0;
  let engScoreSum = 0;

  let studiedEvaluated = 0;
  let studiedSum = 0;
  let recitationEvaluated = 0;
  let recitationSum = 0;
  let activityEvaluated = 0;
  let activitySum = 0;

  const customSums: Record<string, { sum: number; count: number }> = {};

  const examItems: StudentPerformanceExamItem[] = [];
  const comprehensivePercents: number[] = [];

  sessions.forEach((sess) => {
    const entry = sess.entries.find((e) => e.studentId === studentId);
    if (!entry) return;

    const criteria = sess.enabledCriteria || ['attendance', 'homework', 'studied'];

    if (criteria.includes('attendance') || !sess.enabledCriteria) {
      totalSessions += 1;
      const attStr = String(entry.attendance || '').trim();
      if (attStr === 'حضر' || attStr === 'حاضر') attendedCount += 1;
      else if (attStr === 'اعتذر') excusedCount += 1;
      else absentCount += 1;
    }

    if (criteria.includes('homework') && entry.homeworkStatus !== 'لا يوجد واجب') {
      hwEvaluated += 1;
      if (entry.homeworkStatus === 'عمل الواجب') hwScoreSum += 100;
      else if (entry.homeworkStatus === 'غير مكتمل') hwScoreSum += 50;
    }

    if (criteria.includes('studied')) {
      engEvaluated += 1;
      studiedEvaluated += 1;
      const stVal = entry.studiedStatus === 'كان مذاكر' ? 100 : entry.studiedStatus === 'نصف مذاكرة' ? 50 : 0;
      engScoreSum += stVal;
      studiedSum += stVal;
    }
    if ((criteria.includes('recitation') || entry.recitationStatus) && entry.recitationStatus) {
      if (criteria.includes('recitation')) {
        engEvaluated += 1;
      }
      recitationEvaluated += 1;
      const recVal =
        entry.recitationStatus === 'أتقن التسميع'
          ? 100
          : entry.recitationStatus === 'تسميع متوسط'
          ? 60
          : 0;
      if (criteria.includes('recitation')) {
        engScoreSum += recVal;
      }
      recitationSum += recVal;
    }
    if ((criteria.includes('activity') || entry.activityStatus) && entry.activityStatus) {
      if (criteria.includes('activity')) {
        engEvaluated += 1;
      }
      activityEvaluated += 1;
      const actVal =
        entry.activityStatus === 'تفاعل ممتاز'
          ? 100
          : entry.activityStatus === 'متفاعل'
          ? 80
          : entry.activityStatus === 'مشاركة محدودة'
          ? 45
          : 0;
      if (criteria.includes('activity')) {
        engScoreSum += actVal;
      }
      activitySum += actVal;
    }

    const customRatings = parseCustomRatingsFromNoteText(entry.notes);
    Object.entries(customRatings).forEach(([cKey, cVal]) => {
      if (!customSums[cKey]) customSums[cKey] = { sum: 0, count: 0 };
      customSums[cKey].sum += cVal;
      customSums[cKey].count += 1;
    });

    const maxS = entry.examMaxScore ?? sess.examMaxScore;
    if (entry.examScore !== undefined && maxS && maxS > 0) {
      const pct = entry.examPercentage ?? calcExamPercentage(entry.examScore, maxS) ?? 0;
      const typeLabel = sess.assessmentType || 'امتحان حصة';
      examItems.push({
        id: `sess_${sess.id}`,
        title: sess.title,
        typeLabel,
        dateLabel: sess.sessionDate,
        score: entry.examScore,
        maxScore: maxS,
        percent: pct,
      });
      if (typeLabel === 'امتحان شامل' || sess.title.includes('شامل')) {
        comprehensivePercents.push(pct);
      }
    }
  });

  records.forEach((rec) => {
    if (rec.studentId !== studentId || rec.recordType !== 'exam_grade') return;
    if (rec.score === undefined || !rec.maxScore || rec.maxScore <= 0) return;
    const pct = calcExamPercentage(rec.score, rec.maxScore);
    if (pct === null) return;
    const isComp = rec.title.includes('شامل');
    examItems.push({
      id: `rec_${rec.id}`,
      title: rec.title,
      typeLabel: isComp ? 'امتحان شامل' : 'امتحان مسجل',
      dateLabel: rec.dateLabel,
      score: rec.score,
      maxScore: rec.maxScore,
      percent: pct,
    });
    if (isComp) comprehensivePercents.push(pct);
  });

  examItems.sort((a, b) => b.dateLabel.localeCompare(a.dateLabel));

  const attendancePercent =
    totalSessions > 0 ? Math.round((attendedCount / totalSessions) * 100) : null;
  const homeworkPercent =
    hwEvaluated > 0 ? Math.round(hwScoreSum / hwEvaluated) : null;
  const engagementPercent =
    engEvaluated > 0 ? Math.round(engScoreSum / engEvaluated) : null;
  const studiedPercent =
    studiedEvaluated > 0 ? Math.round(studiedSum / studiedEvaluated) : null;
  const recitationPercent =
    recitationEvaluated > 0 ? Math.round(recitationSum / recitationEvaluated) : null;
  const activityPercent =
    activityEvaluated > 0 ? Math.round(activitySum / activityEvaluated) : null;
  const examAvgPercent =
    examItems.length > 0
      ? Math.round(examItems.reduce((sum, x) => sum + x.percent, 0) / examItems.length)
      : null;
  const comprehensiveAvgPercent =
    comprehensivePercents.length > 0
      ? Math.round(
          comprehensivePercents.reduce((sum, x) => sum + x, 0) / comprehensivePercents.length
        )
      : null;

  const customCriteriaPercents: Record<string, number> = {};
  Object.entries(customSums).forEach(([k, agg]) => {
    if (agg.count > 0) {
      customCriteriaPercents[k] = Math.round(agg.sum / agg.count);
    }
  });

  // Dynamic weighted average across available student signals (respecting open methodology weights!)
  let weightedSum = 0;
  let weightTotal = 0;

  if (methodology && methodology.criteria.length > 0) {
    const getCrit = (key: string) => methodology.criteria.find((c) => c.key === key);
    const addSignal = (key: string, val: number | null | undefined) => {
      if (val === null || val === undefined) return;
      const c = getCrit(key);
      if (c && (!c.enabled || c.weight <= 0)) return;
      const w = c ? c.weight : 0;
      if (w > 0) {
        weightedSum += val * w;
        weightTotal += w;
      }
    };
    addSignal('exam', examAvgPercent);
    addSignal('attendance', attendancePercent);
    addSignal('homework', homeworkPercent);
    addSignal('studied', studiedPercent);
    addSignal('recitation', recitationPercent);
    addSignal('activity', activityPercent);

    methodology.criteria
      .filter((c) => c.isCustom && c.enabled && c.weight > 0)
      .forEach((c) => {
        const val = customCriteriaPercents[c.key];
        if (val !== undefined) {
          weightedSum += val * c.weight;
          weightTotal += c.weight;
        }
      });
  } else {
    if (examAvgPercent !== null) {
      weightedSum += examAvgPercent * 0.5;
      weightTotal += 0.5;
    }
    if (attendancePercent !== null) {
      weightedSum += attendancePercent * 0.2;
      weightTotal += 0.2;
    }
    if (homeworkPercent !== null) {
      weightedSum += homeworkPercent * 0.15;
      weightTotal += 0.15;
    }
    if (engagementPercent !== null) {
      weightedSum += engagementPercent * 0.15;
      weightTotal += 0.15;
    }
  }

  const overallLevelPercent =
    weightTotal > 0 ? Math.round(weightedSum / weightTotal) : null;
  const levelLabel =
    overallLevelPercent !== null
      ? getPercentageTierLabel(overallLevelPercent, methodology?.thresholds).label
      : null;

  return {
    totalSessions,
    attendedCount,
    excusedCount,
    absentCount,
    attendancePercent,
    homeworkPercent,
    engagementPercent,
    studiedPercent,
    recitationPercent,
    activityPercent,
    customCriteriaPercents,
    examCount: examItems.length,
    examAvgPercent,
    comprehensiveExamCount: comprehensivePercents.length,
    comprehensiveAvgPercent,
    overallLevelPercent,
    levelLabel,
    recentExams: examItems,
  };
}

export const CALENDAR_MONTH_NAME_TO_NUMBER: Record<string, number> = {
  يناير: 1,
  فبراير: 2,
  مارس: 3,
  أبريل: 4,
  مايو: 5,
  يونيو: 6,
  يوليو: 7,
  أغسطس: 8,
  سبتمبر: 9,
  أكتوبر: 10,
  نوفمبر: 11,
  ديسمبر: 12,
};

export interface StudentMonthlyMetrics {
  year: number;
  monthNumber: number;
  monthName: string;
  monthPrefix: string;
  totalSessions: number;
  attendedCount: number;
  excusedCount: number;
  absentCount: number;
  attendancePercent: number | null;
  homeworkPercent: number | null;
  recitationPercent: number | null;
  activityPercent: number | null;
  studiedPercent: number | null;
  engagementPercent: number | null;
  customCriteriaPercents?: Record<string, number>;
  examCount: number;
  examAvgPercent: number | null;
  comprehensiveExamCount: number;
  comprehensiveAvgPercent: number | null;
  monthlyPaidAmount: number;
  overallLevelPercent: number | null;
  levelLabel: AcademicStatus | null;
  exams: StudentPerformanceExamItem[];
}

export function getMonthPrefix(year: number, monthNumber: number): string {
  const mm = String(Math.max(1, Math.min(12, Math.trunc(monthNumber)))).padStart(2, '0');
  return `${Math.trunc(year)}-${mm}`;
}

export function computeStudentMonthlyMetrics(
  studentId: string,
  sessions: ClassSession[],
  records: StudentRecord[],
  year: number,
  monthNumber: number,
  methodology?: MethodologyConfigInput
): StudentMonthlyMetrics {
  const monthPrefix = getMonthPrefix(year, monthNumber);
  const monthName = CALENDAR_MONTH_NAMES[monthNumber] || 'غير محدد';

  const monthSessions = sessions.filter((s) => (s.sessionDate || '').startsWith(monthPrefix));
  const monthRecords = records.filter(
    (r) => r.studentId === studentId && (r.dateLabel || '').startsWith(monthPrefix)
  );

  const base = computeStudentMetrics(studentId, monthSessions, monthRecords, methodology);

  let sessionPaidSum = 0;
  monthSessions.forEach((sess) => {
    const entry = sess.entries.find((e) => e.studentId === studentId);
    if (!entry) return;
    if (Number(entry.tuitionPaidAmount) > 0) {
      sessionPaidSum += Number(entry.tuitionPaidAmount) || 0;
    }
  });

  const recordPaidSum = monthRecords
    .filter((r) => r.recordType === 'tuition_payment')
    .reduce((acc, r) => acc + (Number(r.amount) || 0), 0);

  return {
    year,
    monthNumber,
    monthName,
    monthPrefix,
    totalSessions: base.totalSessions,
    attendedCount: base.attendedCount,
    excusedCount: base.excusedCount,
    absentCount: base.absentCount,
    attendancePercent: base.attendancePercent,
    homeworkPercent: base.homeworkPercent,
    recitationPercent: base.recitationPercent ?? null,
    activityPercent: base.activityPercent ?? null,
    studiedPercent: base.studiedPercent ?? null,
    engagementPercent: base.engagementPercent,
    customCriteriaPercents: base.customCriteriaPercents,
    examCount: base.examCount,
    examAvgPercent: base.examAvgPercent,
    comprehensiveExamCount: base.comprehensiveExamCount,
    comprehensiveAvgPercent: base.comprehensiveAvgPercent,
    monthlyPaidAmount: sessionPaidSum + recordPaidSum,
    overallLevelPercent: base.overallLevelPercent,
    levelLabel: base.levelLabel,
    exams: base.recentExams,
  };
}

export type TeacherBuiltInTabId = 'schedules' | 'months' | 'summaries' | 'exams_honors';

export const TEACHER_BUILT_IN_TABS: { id: TeacherBuiltInTabId; label: string; hint: string }[] = [
  { id: 'schedules', label: 'مواعيد الحصص', hint: 'المواعيد الأسبوعية الثابتة لكل مجموعة في هذا الصف' },
  { id: 'months', label: 'الشهور والمحتوى', hint: 'تقسيم خطة المنهج والملخصات والامتحانات شهراً بشهر' },
  { id: 'summaries', label: 'كل الملفات والملازم', hint: 'مكتبة سريعة لكل المذكرات والملفات والملخصات' },
  { id: 'exams_honors', label: 'الامتحان الشامل والأوائل', hint: 'مواعيد الامتحانات الشاملة ولوحة أوائل هذا الصف' },
];

export const ACADEMIC_MONTH_OPTIONS = [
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
] as const;

const CALENDAR_MONTH_NAMES: Record<number, string> = {
  1: 'يناير',
  2: 'فبراير',
  3: 'مارس',
  4: 'أبريل',
  5: 'مايو',
  6: 'يونيو',
  7: 'يوليو',
  8: 'أغسطس',
  9: 'سبتمبر',
  10: 'أكتوبر',
  11: 'نوفمبر',
  12: 'ديسمبر',
};

export function resolveArabicMonthLabel(explicitMonth?: string, dateLabel?: string): string {
  const cleanExplicit = (explicitMonth || '').trim();
  if (cleanExplicit) {
    return cleanExplicit.replace(/^شهر\s+/, '');
  }
  const cleanDate = (dateLabel || '').trim();
  const isoMatch = cleanDate.match(/^(\d{4})-(\d{1,2})/);
  if (isoMatch) {
    const monthNum = Number(isoMatch[2]);
    if (CALENDAR_MONTH_NAMES[monthNum]) return CALENDAR_MONTH_NAMES[monthNum];
  }
  const foundName = ACADEMIC_MONTH_OPTIONS.find((m) => cleanDate.includes(m));
  if (foundName) return foundName;
  return 'عام';
}

export function getAcademicMonthOrderIndex(monthName: string): number {
  const clean = monthName.replace(/^شهر\s+/, '').trim();
  const idx = ACADEMIC_MONTH_OPTIONS.indexOf(clean as (typeof ACADEMIC_MONTH_OPTIONS)[number]);
  return idx >= 0 ? idx : 99;
}

export interface TeacherPageTab {
  id: string;
  teacherId: string;
  gradeLevel: string;
  tabKind: 'month' | 'custom';
  title: string;
  monthLabel?: string;
  description?: string;
  completedTopics: string[];
  upcomingTopics: string[];
  resourceUrl?: string;
  resourceLabel?: string;
  isVisible: boolean;
  displayOrder: number;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AlertAttendanceRule = 'off' | 'absent_only' | 'absent_or_excused';
export type AlertExamRule = 'off' | 'below_threshold' | 'all_scored';
export type AlertRecitationRule = 'off' | 'failed_only' | 'medium_or_below';
export type AlertHomeworkRule = 'off' | 'not_done_only' | 'incomplete_or_below';
export type AlertActivityRule = 'off' | 'inactive_only' | 'limited_or_below';
export type AlertFeesRule = 'off' | 'unpaid_only' | 'unpaid_or_partial';

export interface TeacherAlertRules {
  attendanceRule: AlertAttendanceRule;
  examRule: AlertExamRule;
  examThresholdPercent: number;
  recitationRule: AlertRecitationRule;
  homeworkRule: AlertHomeworkRule;
  activityRule: AlertActivityRule;
  feesRule: AlertFeesRule;
  includeFullDailyReport: boolean;
}

export const DEFAULT_TEACHER_ALERT_RULES: TeacherAlertRules = {
  attendanceRule: 'absent_only',
  examRule: 'below_threshold',
  examThresholdPercent: 60,
  recitationRule: 'failed_only',
  homeworkRule: 'not_done_only',
  activityRule: 'off',
  feesRule: 'unpaid_only',
  includeFullDailyReport: false,
};

export function resolveTeacherAlertRules(
  raw?: Partial<TeacherAlertRules> | null
): TeacherAlertRules {
  const threshold = Number(raw?.examThresholdPercent);
  return {
    attendanceRule: raw?.attendanceRule || DEFAULT_TEACHER_ALERT_RULES.attendanceRule,
    examRule: raw?.examRule || DEFAULT_TEACHER_ALERT_RULES.examRule,
    examThresholdPercent:
      Number.isFinite(threshold) && threshold >= 1 && threshold <= 100
        ? Math.round(threshold)
        : DEFAULT_TEACHER_ALERT_RULES.examThresholdPercent,
    recitationRule: raw?.recitationRule || DEFAULT_TEACHER_ALERT_RULES.recitationRule,
    homeworkRule: raw?.homeworkRule || DEFAULT_TEACHER_ALERT_RULES.homeworkRule,
    activityRule: raw?.activityRule || DEFAULT_TEACHER_ALERT_RULES.activityRule,
    feesRule: raw?.feesRule || DEFAULT_TEACHER_ALERT_RULES.feesRule,
    includeFullDailyReport:
      typeof raw?.includeFullDailyReport === 'boolean'
        ? raw.includeFullDailyReport
        : DEFAULT_TEACHER_ALERT_RULES.includeFullDailyReport,
  };
}

export interface TeacherProfile {
  id: string;
  name: string;
  subject: string;
  title?: string;
  bio?: string;
  highlights?: string;
  phone?: string;
  photoUrl?: string;
  socialLinks?: CenterSocialLinks;
  displayOrder: number;
  isVisible: boolean;
  hiddenBuiltInTabs?: TeacherBuiltInTabId[];
  activeGrades?: string[];
  gradeFees?: Record<string, number>;
  welcomeTemplate?: string;
  alertRules?: TeacherAlertRules;
  updatedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export const DEFAULT_TEACHER_PROFILES: TeacherProfile[] = [
  {
    id: 'tch_mohammed_sobhy',
    name: 'مستر محمد صبحي',
    subject: 'الرياضيات',
    title: 'معلم الرياضيات · سنتر نيو أكاديمي',
    bio: 'شرح مبسط ومنظم للمنهج مع متابعة مستمرة لمستوى كل طالب وحل تدريبات شاملة على كل درس.',
    highlights: 'متابعة دورية · امتحانات تقييمية · ملخصات مركزة',
    phone: '',
    photoUrl: '/3-teacher-card.jpg?v=4',
    displayOrder: 1,
    isVisible: true,
  },
  {
    id: 'tch_ahmed_kafafy',
    name: 'مستر أحمد كفافي',
    subject: 'العلوم',
    title: 'معلم العلوم · سنتر نيو أكاديمي',
    bio: 'تأسيس قوي وتدريب عملي على أفكار الامتحانات المتنوعة لضمان أعلى درجات التفوق والفهم.',
    highlights: 'تأسيس وتطبيق · بنوك أسئلة · مراجعات نهائية',
    phone: '',
    photoUrl: '',
    displayOrder: 2,
    isVisible: true,
  },
  {
    id: 'tch_mohammed_omar',
    name: 'مستر محمد عمر',
    subject: 'اللغة الإنجليزية',
    title: 'معلم اللغة الإنجليزية · سنتر نيو أكاديمي',
    bio: 'أسلوب تفاعلي متميز يركز على الفهم العميق وحل المشكلات وتوجيه الطلاب خطوة بخطوة.',
    highlights: 'شرح تفاعلي · تقييم واجبات · دعم مستمر',
    phone: '',
    photoUrl: '',
    displayOrder: 3,
    isVisible: true,
  },
];

export type TaskCategory = 'تحضير' | 'متابعة طالب' | 'مصاريف' | 'امتحان' | 'عام';

export const TEACHER_TASK_CATEGORIES: TaskCategory[] = [
  'تحضير',
  'متابعة طالب',
  'مصاريف',
  'امتحان',
  'عام',
];

export interface TeacherTask {
  id: string;
  title: string;
  category: TaskCategory;
  dueDate?: string;
  isDone: boolean;
  teacherId?: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type WhatsAppLaunchMode = 'web' | 'app';

export interface CenterWhatsAppConfig {
  centerPhone: string;
  countryCode: string;
  launchMode: WhatsAppLaunchMode;
  signature?: string;
  updatedBy?: string;
  updatedAt?: Timestamp;
}

export const DEFAULT_WHATSAPP_CONFIG: CenterWhatsAppConfig = {
  centerPhone: '',
  countryCode: '20',
  launchMode: 'web',
  signature: 'سنتر نيو أكاديمي',
};

export function normalizePhoneForWhatsApp(
  rawPhone: string,
  defaultCountryCode = '20'
): string {
  const trimmed = rawPhone.trim();
  if (!trimmed) return '';
  let digits = trimmed.replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) {
    digits = digits.slice(1);
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0')) {
    digits = `${defaultCountryCode}${digits.slice(1)}`;
  } else if (digits.length <= 10 && !digits.startsWith(defaultCountryCode)) {
    digits = `${defaultCountryCode}${digits}`;
  }
  return digits.replace(/\D/g, '');
}

export function buildWhatsAppUrl(
  rawPhone: string | undefined,
  messageText: string,
  config: CenterWhatsAppConfig = DEFAULT_WHATSAPP_CONFIG
): string {
  const normalized = rawPhone
    ? normalizePhoneForWhatsApp(rawPhone, config.countryCode || '20')
    : '';
  const encodedText = encodeURIComponent(messageText);
  if (config.launchMode === 'web') {
    return normalized
      ? `https://web.whatsapp.com/send?phone=${normalized}&text=${encodedText}`
      : `https://web.whatsapp.com/send?text=${encodedText}`;
  }
  return normalized
    ? `https://wa.me/${normalized}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

export interface SubjectTab {
  id: string;
  title: string;
  subjectName: string;
  subtitle?: string;
  imageUrl?: string;
  teacherId?: string;
  teacherName?: string;
  studyPlanText?: string;
  examNoticeTitle?: string;
  examNoticeText?: string;
  showExamNotice: boolean;
  showInHome: boolean;
  displayOrder: number;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export const DEFAULT_MATH_TAB_IMAGE = '/src/assets/images/tab_math_cover_1796660014775.jpg';
export const DEFAULT_SCIENCE_TAB_IMAGE = '/src/assets/images/tab_science_cover_1796660017076.jpg';
export const DEFAULT_ENGLISH_TAB_IMAGE = '/src/assets/images/tab_english_cover_1796660017609.jpg';

export const DEFAULT_SUBJECT_TABS: SubjectTab[] = [
  {
    id: 'tab_math',
    title: 'الرياضيات',
    subjectName: 'الرياضيات',
    subtitle: 'تأسيس وتدريب عملي على أفكار الامتحانات المتنوعة',
    imageUrl: DEFAULT_MATH_TAB_IMAGE,
    teacherId: 'tch_mohammed_sobhy',
    teacherName: 'مستر محمد صبحي',
    studyPlanText:
      'المرحلة 1: تأسيس القوانين الأساسية والتدريب على مسائل الفهم\nالمرحلة 2: حل بنوك الأسئلة والتدريبات المتدرجة لكل وحدة\nالمرحلة 3: مراجعات شاملة وحل امتحانات سابقة بالـ %',
    examNoticeTitle: 'الامتحان الشامل الشهري — الرياضيات',
    examNoticeText:
      'يُعقد الامتحان الشامل في نهاية كل وحدة بنظام تقييم النسبة المئوية الدقيقة وإعلان أسماء الأوائل في لوحة الشرف.',
    showExamNotice: true,
    showInHome: true,
    displayOrder: 1,
    ownerId: 'system_default',
  },
  {
    id: 'tab_science',
    title: 'العلوم',
    subjectName: 'العلوم',
    subtitle: 'شرح مبسط وتجارب عملية وملخصات شاملة للمنهج',
    imageUrl: DEFAULT_SCIENCE_TAB_IMAGE,
    teacherId: 'tch_ahmed_kafafy',
    teacherName: 'مستر أحمد كفافي',
    studyPlanText:
      'المرحلة 1: فهم المفاهيم العلمية والقوانين خطوة بخطوة\nالمرحلة 2: تطبيق عملي وحل تدريبات وملخصات مركزة لكل درس\nالمرحلة 3: اختبارات تقييمية دورية وامتحان شامل قبل المراجعات',
    examNoticeTitle: 'الامتحان الشامل — العلوم',
    examNoticeText:
      'امتحان شامل على الوحدات المقررة مع تكريم الأوائل من الفئات الماسية والذهبية والفضية.',
    showExamNotice: true,
    showInHome: true,
    displayOrder: 2,
    ownerId: 'system_default',
  },
  {
    id: 'tab_english',
    title: 'اللغة الإنجليزية',
    subjectName: 'اللغة الإنجليزية',
    subtitle: 'قواعد وتدريبات متكاملة ومهارات الفهم والاستيعاب',
    imageUrl: DEFAULT_ENGLISH_TAB_IMAGE,
    teacherId: 'tch_mohammed_omar',
    teacherName: 'مستر محمد عمر',
    studyPlanText:
      'المرحلة 1: إتقان الكلمات والقواعد الأساسية لكل وحدة\nالمرحلة 2: تدريبات التسميع والقطع والمحادثات التفاعلية\nالمرحلة 3: اختبارات حصة ومراجعة شاملة لنماذج الامتحانات',
    examNoticeTitle: 'الامتحان الشامل — اللغة الإنجليزية',
    examNoticeText:
      'تقييم شامل على المهارات والقواعد مع متابعة نتائج التسميع والدرجات.',
    showExamNotice: true,
    showInHome: true,
    displayOrder: 3,
    ownerId: 'system_default',
  },
];

export type SupportSenderRole = 'طالب' | 'ولي أمر' | 'زائر';
export type SupportMessageStatus = 'جديد' | 'تمت القراءة' | 'تم الرد';

export interface SupportMessage {
  id: string;
  senderName: string;
  senderRole: SupportSenderRole;
  phone: string;
  subjectName?: string;
  teacherId?: string;
  teacherName?: string;
  message: string;
  status: SupportMessageStatus;
  adminReplyNote?: string;
  submittedAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type StudentRiskStatus = 'مستقر' | 'يحتاج متابعة' | 'في خطر';

export const STUDENT_RISK_STATUSES: StudentRiskStatus[] = [
  'مستقر',
  'يحتاج متابعة',
  'في خطر',
];

export type CenterAlertRuleType =
  | 'attendance'
  | 'exam'
  | 'recitation'
  | 'homework'
  | 'activity'
  | 'fees';

export const CENTER_ALERT_RULE_LABELS: Record<CenterAlertRuleType, string> = {
  attendance: 'الغياب',
  exam: 'درجة الامتحان',
  recitation: 'التسميع',
  homework: 'الواجب',
  activity: 'النشاط',
  fees: 'المصاريف',
};

export interface StudentAnalysisExamSnapshot {
  title: string;
  score: number;
  maxScore: number;
  percent: number;
  dateLabel: string;
}

export interface StudentAnalysisMetricsSnapshot {
  attendancePercent: number | null;
  attendedCount: number;
  totalSessions: number;
  homeworkPercent: number | null;
  examAvgPercent: number | null;
  consecutiveAbsences: number;
  recentExamsCount: number;
  examTrend: 'صاعد' | 'هابط' | 'مستقر' | 'غير كافٍ';
  recitationStatus: string;
  activityStatus: string;
  tuitionStatus: TuitionStatus;
  tuitionAmountDue: number;
  tuitionAmountPaid: number;
  openAlertsCount: number;
  metricsSource: 'enrollment_cards' | 'computed_fallback';
}

export interface StudentAnalysisRecord {
  id: string;
  studentId: string;
  studentName: string;
  teacherId?: string;
  date: string;
  status: StudentRiskStatus;
  metrics: StudentAnalysisMetricsSnapshot;
  recentExamGrades: StudentAnalysisExamSnapshot[];
  notesUsed: string[];
  statusOneLine: string;
  strongestPoint: string;
  weakestPoint: string;
  actionSteps: string[];
  analysisText: string;
  ownerId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type NormalizedSessionStatus =
  | 'مفتوحة'
  | 'مكتملة'
  | 'ملغاة'
  | 'scheduled'
  | 'completed'
  | 'cancelled';

export interface NormalizedSession {
  id: string;
  group_id: string;
  teacher_id: string;
  date: string;
  status: NormalizedSessionStatus;
  title?: string;
  group_name?: string;
  grade_level?: string;
  owner_id: string;
  created_at?: Timestamp;
  updated_at?: Timestamp;
}

export type NormalizedAttendanceStatus = 'حاضر' | 'غايب' | 'متأخر';

export interface NormalizedAttendance {
  id: string;
  session_id: string;
  student_id: string;
  status: NormalizedAttendanceStatus;
  teacher_id: string;
  group_id?: string;
  date?: string;
  student_name?: string;
  owner_id: string;
  created_at?: Timestamp;
  updated_at?: Timestamp;
}

export type AbsenceAlertLifecycleStatus = 'جديد' | 'تم التواصل' | 'مقفول';

export const ABSENCE_ALERT_STATUSES: AbsenceAlertLifecycleStatus[] = [
  'جديد',
  'تم التواصل',
  'مقفول',
];

export interface AbsenceAlert {
  id: string;
  student_id: string;
  group_id: string;
  type: 'absence' | 'غياب';
  absence_count: number;
  dates: string[];
  message: string;
  status: AbsenceAlertLifecycleStatus;
  teacher_id: string;
  student_name?: string;
  group_name?: string;
  teacher_name?: string;
  period_start?: string;
  period_end?: string;
  ai_status?: string;
  owner_id: string;
  created_at?: Timestamp;
  updated_at?: Timestamp;
}

export type CenterRuleMetric =
  | 'attendance_rate'
  | 'absence_count'
  | 'monthly_revenue'
  | 'new_students'
  | 'dropped_students'
  | 'teacher_avg_sessions';

export type CenterRuleOperator = 'gt' | 'lt' | 'drop_pct';
export type CenterRulePeriod = 'week' | 'month';
export type CenterRuleSeverity = 'normal' | 'important';

export const CENTER_RULE_METRIC_LABELS: Record<
  CenterRuleMetric,
  { label: string; unit: string; shortUnit: string }
> = {
  attendance_rate: { label: 'نسبة الحضور', unit: '%', shortUnit: '%' },
  absence_count: { label: 'عدد الغياب', unit: 'حالة غياب', shortUnit: 'حالة' },
  monthly_revenue: { label: 'دخل الشهر', unit: 'ج.م', shortUnit: 'ج.م' },
  new_students: { label: 'عدد الطلبة الجدد', unit: 'طالب', shortUnit: 'طالب' },
  dropped_students: { label: 'عدد الطلبة اللي سابوا', unit: 'طالب', shortUnit: 'طالب' },
  teacher_avg_sessions: { label: 'متوسط حصص المدرس', unit: 'حصة', shortUnit: 'حصة' },
};

export const CENTER_RULE_OPERATOR_LABELS: Record<CenterRuleOperator, string> = {
  gt: 'أكبر من',
  lt: 'أقل من',
  drop_pct: 'انخفض بنسبة (%) عن الفترة السابقة',
};

export const CENTER_RULE_PERIOD_LABELS: Record<CenterRulePeriod, string> = {
  week: 'أسبوع',
  month: 'شهر',
};

export const CENTER_RULE_SEVERITY_LABELS: Record<CenterRuleSeverity, string> = {
  normal: 'عادي',
  important: 'مهم',
};

export interface CenterRule {
  id: string;
  name: string;
  metric: CenterRuleMetric;
  operator: CenterRuleOperator;
  threshold: number;
  period: CenterRulePeriod;
  severity: CenterRuleSeverity;
  is_active: boolean;
  owner_id: string;
  created_at?: Timestamp;
  updated_at?: Timestamp;
}

export interface MonthlyMetricsSnapshot {
  attendanceRate: number;
  absenceCount: number;
  monthlyRevenue: number;
  newStudentsCount: number;
  droppedStudentsCount: number;
  teacherAvgSessions: number;
  totalSessionsCount: number;
  activeTeachersCount: number;
  attendanceRecordsCount: number;
  revenueRecordsCount: number;
}

export interface TeacherSessionsBreakdownItem {
  teacherId: string;
  teacherName: string;
  subject: string;
  sessionsCount: number;
}

export interface CenterRuleEvaluationItem {
  ruleId: string;
  name: string;
  metric: CenterRuleMetric;
  operator: CenterRuleOperator;
  threshold: number;
  period: CenterRulePeriod;
  severity: CenterRuleSeverity;
  currentValue: number;
  previousValue: number;
  triggered: boolean;
}

export interface MonthlyAnalysisRecommendation {
  rank: number;
  title: string;
  action: string;
  estimatedCost: string;
  expectedImpact: string;
  supportingMetric: string;
}

export interface MonthlyAnalysisNextMetric {
  metricKey: string;
  metricLabel: string;
  targetValue: string;
  rationale: string;
}

export interface MonthlyCenterAnalysis {
  id: string;
  month_key: string;
  prev_month_key: string;
  analysis_date: string;
  current_metrics: MonthlyMetricsSnapshot;
  previous_metrics: MonthlyMetricsSnapshot;
  teacher_breakdown: TeacherSessionsBreakdownItem[];
  rules_snapshot: CenterRuleEvaluationItem[];
  changes_summary: string;
  probable_cause: string;
  confidence_level: 'عالي' | 'متوسط' | 'ضعيف';
  insufficient_data: boolean;
  recommendations: MonthlyAnalysisRecommendation[];
  next_month_metric: MonthlyAnalysisNextMetric;
  ai_status?: string;
  owner_id: string;
  created_at?: Timestamp;
  updated_at?: Timestamp;
}

export interface CenterPulseMetricsSnapshot {
  attendancePercent: number;
  attendedCount: number;
  totalSessions: number;
  homeworkPercent: number;
  examAvgPercent: number;
  newRegistrationsCount: number;
  droppedLinksCount: number;
  tuitionAmountDue: number;
  tuitionAmountPaid: number;
  collectionPercent: number;
  cardsCount: number;
  sessionsCount: number;
}

export interface CenterPulseTeacherAttendanceItem {
  teacherId: string;
  teacherName: string;
  subject: string;
  attendancePercent: number;
  prevAttendancePercent: number;
  sessionsCount: number;
}

export interface AnalysisReportRecord {
  id: string;
  reportDate: string;
  periodStart: string;
  periodEnd: string;
  prevPeriodStart: string;
  prevPeriodEnd: string;
  currentMetrics: CenterPulseMetricsSnapshot;
  previousMetrics: CenterPulseMetricsSnapshot;
  teacherAttendanceBreakdown: CenterPulseTeacherAttendanceItem[];
  changesSummary: string;
  probableCause: string;
  confidenceLevel: 'عالي' | 'متوسط' | 'ضعيف';
  insufficientData: boolean;
  recommendations: MonthlyAnalysisRecommendation[];
  nextMonthMetric: MonthlyAnalysisNextMetric;
  ownerId: string;
  createdAt?: Timestamp;
}

export type CenterAssistantExamCompareMode = 'full_score' | 'student_average';
export type CenterAssistantMessageMode = 'ai' | 'template';
export type CenterAssistantRecipientScope = 'manager_only' | 'manager_and_parent';
export type CenterAssistantCardUpdateMode = 'auto_after_session' | 'manual';

export interface CenterAssistantConfig {
  // 1. Enable/disable toggles for the 6 alert rule types
  enableAttendanceAlerts: boolean;
  enableExamAlerts: boolean;
  enableRecitationAlerts: boolean;
  enableHomeworkAlerts: boolean;
  enableActivityAlerts: boolean;
  enableFeesAlerts: boolean;

  // 2. Absence thresholds (nullable so blank input falls back to canonical default)
  absenceThreshold?: number | null;
  absencePeriodDays?: number | null;
  consecutiveAbsenceAlertEnabled: boolean;
  consecutiveAbsenceThreshold?: number | null;

  // 3. Exam thresholds & comparison mode
  examThresholdPercent?: number | null;
  examCompareMode: CenterAssistantExamCompareMode;

  // 4. Recitation, Homework, Activity numeric trigger thresholds
  recitationTriggerCount?: number | null;
  homeworkTriggerCount?: number | null;
  activityTriggerCount?: number | null;

  // 5. Fees delay rules
  feesDelayDays?: number | null;
  feesTreatPartialAsDelay: boolean;

  // 6. Student risk status boundaries
  atRiskAttendanceBelow?: number | null;
  atRiskExamAvgBelow?: number | null;
  atRiskConsecutiveAbsences?: number | null;
  followupAttendanceBelow?: number | null;
  followupExamAvgBelow?: number | null;

  // 7. Message generation mode & template
  messageMode: CenterAssistantMessageMode;
  messageTemplate?: string | null;
  welcomeTemplate?: string | null;

  // 8. Recipients & student card sync mode
  recipientScope: CenterAssistantRecipientScope;
  cardUpdateMode: CenterAssistantCardUpdateMode;

  updatedBy?: string;
  updatedByEmail?: string;
  updatedAt?: Timestamp;
}

export interface ResolvedCenterAssistantConfig {
  enableAttendanceAlerts: boolean;
  enableExamAlerts: boolean;
  enableRecitationAlerts: boolean;
  enableHomeworkAlerts: boolean;
  enableActivityAlerts: boolean;
  enableFeesAlerts: boolean;

  absenceThreshold: number;
  absencePeriodDays: number;
  consecutiveAbsenceAlertEnabled: boolean;
  consecutiveAbsenceThreshold: number;

  examThresholdPercent: number;
  examCompareMode: CenterAssistantExamCompareMode;

  recitationTriggerCount: number;
  homeworkTriggerCount: number;
  activityTriggerCount: number;

  feesDelayDays: number;
  feesTreatPartialAsDelay: boolean;

  atRiskAttendanceBelow: number;
  atRiskExamAvgBelow: number;
  atRiskConsecutiveAbsences: number;
  followupAttendanceBelow: number;
  followupExamAvgBelow: number;

  messageMode: CenterAssistantMessageMode;
  messageTemplate: string;
  welcomeTemplate: string;

  recipientScope: CenterAssistantRecipientScope;
  cardUpdateMode: CenterAssistantCardUpdateMode;

  // Tracks which fields fell back to defaults because Firestore field was blank/null/missing
  defaultedFields: Partial<Record<keyof CenterAssistantConfig, boolean>>;
  updatedBy?: string;
  updatedByEmail?: string;
}

export type CenterTemplateKey =
  | 'welcomeTemplate'
  | 'absenceTemplate'
  | 'examTemplate'
  | 'reportTemplate'
  | 'awardTemplate';

export interface TeacherTemplatesSet {
  welcomeTemplate: string;
  absenceTemplate: string;
  examTemplate: string;
  reportTemplate: string;
  awardTemplate: string;
  /** Optional attachment link appended to each template message (no file storage needed). */
  templateAttachments?: Partial<Record<CenterTemplateKey, string>>;
}

export interface CenterTemplatesDoc extends TeacherTemplatesSet {
  teacherTemplates?: Record<string, Partial<TeacherTemplatesSet>>;
  updatedBy?: string;
  updatedByEmail?: string;
  updatedAt?: Timestamp;
}
