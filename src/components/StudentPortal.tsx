import React, { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import {
  ArrowRight,
  Award,
  BarChart3,
  BellRing,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ClipboardCheck,
  ClipboardList,
  Crown,
  ExternalLink,
  GraduationCap,
  Layers,
  Lock,
  Megaphone,
  MessageSquare,
  Percent,
  Phone,
  Pin,
  Plus,
  Search,
  Send,
  Sparkles,
  Star,
  UserCheck,
  UserCircle2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ANNOUNCEMENT_CATEGORIES,
  createDocId,
  DAYS_OF_WEEK,
  DEFAULT_ACCOMPLISH_IMAGE,
  DEFAULT_HERO_IMAGE,
  DEFAULT_SITE_APPEARANCE,
  DEFAULT_SUBJECT_TABS,
  DEFAULT_TEACHER_PROFILES,
  FIELD_LIMITS,
  getAcademicMonthOrderIndex,
  getPercentageTierLabel,
  GRADE_LEVELS,
  matchesGradeFilter,
  matchesSubjectFilter,
  mergeAppearanceSections,
  resolveArabicMonthLabel,
  resolvePortalCopy,
  resolvePortalVisibility,
  SUBJECT_OPTIONS,
  type AcademicStatus,
  type Accomplishment,
  type AlertPriority,
  type Announcement,
  type EnrollmentCard,
  type Honor,
  type LessonSummary,
  type PortalSectionId,
  type RegistrationRole,
  type RegistrationStatus,
  type ScheduleItem,
  type SectionSize,
  type SiteAppearance,
  type SubjectTab,
  type SupportSenderRole,
  type SurveyForm,
  type TeacherBuiltInTabId,
  type TeacherPageTab,
  type TeacherProfile,
  type TuitionStatus,
} from '../types';
import { StudentDigitalScorecard } from './center/StudentDigitalScorecard';
import { adaptEnrollmentCardToScorecard } from '../utils/firestoreScorecardAdapter';
import { buildPortalUrl, type ParsedPortalUrlParams } from '../utils/portalUrls';

interface StudentPortalProps {
  schedules: ScheduleItem[];
  accomplishments: Accomplishment[];
  announcements: Announcement[];
  summaries?: LessonSummary[];
  honors: Honor[];
  teachers?: TeacherProfile[];
  subjectTabs?: SubjectTab[];
  teacherPageTabs?: TeacherPageTab[];
  portalForms?: SurveyForm[];
  onOpenForm?: (formId: string) => void;
  appearance?: SiteAppearance;
  portalHomeSignal?: number;
  initialParams?: ParsedPortalUrlParams;
  loading: boolean;
}

interface SavedEnrollmentReceipt {
  cardId: string;
  roleType: RegistrationRole;
  displayLabel: string;
  studentName?: string;
  parentName?: string;
  phone?: string;
  gradeLevel: string;
  subjectName: string;
  teacherId?: string;
  teacherName: string;
  status: RegistrationStatus;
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
}

function extractStudentName(r: SavedEnrollmentReceipt): string {
  if (r.studentName && r.studentName.trim()) return r.studentName.trim();
  const idx = r.displayLabel.indexOf(' (ولي الأمر:');
  if (idx > 0) return r.displayLabel.slice(0, idx).trim();
  return r.displayLabel.trim() || 'الطالب';
}

function extractParentName(r: SavedEnrollmentReceipt): string {
  if (r.parentName && r.parentName.trim()) return r.parentName.trim();
  const match = r.displayLabel.match(/\(ولي الأمر:\s*([^)]+)\)/);
  return match ? match[1].trim() : '';
}

interface SavedPortalAccount {
  role: RegistrationRole;
  fullName: string;
  phone: string;
  gradeLevel?: string;
}

const STORAGE_GRADE_KEY = 'na_selected_grade_v1';
const STORAGE_ENROLLMENTS_KEY = 'na_enrollment_cards_v2';
const STORAGE_ACCOUNT_KEY = 'na_portal_account_v1';
const INTRO_SPLASH_SESSION_KEY = 'na_intro_seen_v1';

const PREPARATORY_SUBJECTS = [
  'اللغة العربية',
  'الرياضيات',
  'اللغة الإنجليزية',
  'العلوم',
  'الدراسات الاجتماعية',
  'الحاسب الآلي',
];

const SECONDARY_SUBJECTS = [
  'اللغة العربية',
  'الرياضيات',
  'اللغة الإنجليزية',
  'الفيزياء',
  'الكيمياء',
  'الأحياء',
  'الدراسات الاجتماعية',
  'الحاسب الآلي',
];

const ORDINAL_CHILD_LABELS = [
  'الابن الأول',
  'الابن الثاني',
  'الابن الثالث',
  'الابن الرابع',
  'الابن الخامس',
  'الابن السادس',
];

function getChildOrdinalLabel(idx: number): string {
  return ORDINAL_CHILD_LABELS[idx] || `الطالب رقم ${idx + 1}`;
}

function loadSavedGrade(): string | null {
  try {
    return localStorage.getItem(STORAGE_GRADE_KEY);
  } catch {
    return null;
  }
}

function loadSavedEnrollments(): SavedEnrollmentReceipt[] {
  try {
    const raw = localStorage.getItem(STORAGE_ENROLLMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedEnrollmentReceipt[]) : [];
  } catch {
    return [];
  }
}

function saveEnrollmentsToStorage(list: SavedEnrollmentReceipt[]) {
  try {
    localStorage.setItem(STORAGE_ENROLLMENTS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

function loadSavedAccount(existingEnrollments: SavedEnrollmentReceipt[]): SavedPortalAccount | null {
  try {
    const raw = localStorage.getItem(STORAGE_ACCOUNT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedPortalAccount;
      if (parsed && parsed.fullName && parsed.role) {
        return parsed;
      }
    }
  } catch {
    // ignore parse error
  }
  if (existingEnrollments.length > 0) {
    const first = existingEnrollments[0];
    const hasParent = existingEnrollments.some((e) => e.roleType === 'parent');
    return {
      role: hasParent ? 'parent' : first.roleType,
      fullName: hasParent ? extractParentName(first) || extractStudentName(first) : extractStudentName(first),
      phone: first.phone || '',
      gradeLevel: hasParent ? undefined : first.gradeLevel,
    };
  }
  return null;
}

function saveAccountToStorage(account: SavedPortalAccount | null) {
  try {
    if (!account) {
      localStorage.removeItem(STORAGE_ACCOUNT_KEY);
    } else {
      localStorage.setItem(STORAGE_ACCOUNT_KEY, JSON.stringify(account));
    }
  } catch {
    // ignore storage errors
  }
}

function getDayOrderIndex(day: string): number {
  const idx = (DAYS_OF_WEEK as readonly string[]).indexOf(day);
  return idx >= 0 ? idx : 99;
}

function getYouTubeEmbedUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = u.pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (u.pathname === '/watch') {
        videoId = u.searchParams.get('v') || '';
      } else if (u.pathname.startsWith('/shorts/') || u.pathname.startsWith('/embed/')) {
        videoId = u.pathname.split('/')[2] || '';
      }
    }
    if (/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
      return `https://www.youtube.com/embed/${videoId}`;
    }
  } catch {
    return null;
  }
  return null;
}

function renderHonorTierEmblem(tier?: string) {
  if (tier === 'ماسي') {
    return (
      <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
        <polygon
          points="18,3 31,13 18,33 5,13"
          fill="#0D6E52"
          fillOpacity="0.14"
          stroke="#0D6E52"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M5 13H31M12 13L18 3L24 13M18 33L12 13M18 33L24 13" stroke="#0D6E52" strokeWidth="1.4" />
      </svg>
    );
  }
  if (tier === 'ذهبي') {
    return (
      <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
        <circle cx="18" cy="15" r="10" fill="#B8860B" fillOpacity="0.15" stroke="#B8860B" strokeWidth="2" />
        <path d="M13 24L10 33L18 29L26 33L23 24" fill="none" stroke="#B8860B" strokeWidth="1.8" strokeLinejoin="round" />
        <polygon points="18,9 19.8,13 24,13.5 20.9,16.3 21.7,20.5 18,18.4 14.3,20.5 15.1,16.3 12,13.5 16.2,13" fill="#B8860B" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 36 36" className="w-7 h-7 shrink-0" aria-hidden="true">
      <circle cx="18" cy="18" r="11" fill="#64748B" fillOpacity="0.12" stroke="#64748B" strokeWidth="1.8" />
      <polygon points="18,10 20.2,14.8 25.5,15.5 21.6,19 22.6,24.2 18,21.6 13.4,24.2 14.4,19 10.5,15.5 15.8,14.8" fill="#64748B" />
    </svg>
  );
}

export const StudentPortal: React.FC<StudentPortalProps> = ({
  schedules,
  accomplishments,
  announcements,
  summaries = [],
  honors,
  teachers = DEFAULT_TEACHER_PROFILES,
  subjectTabs = DEFAULT_SUBJECT_TABS,
  teacherPageTabs = [],
  portalForms = [],
  onOpenForm,
  appearance = DEFAULT_SITE_APPEARANCE,
  portalHomeSignal = 0,
  initialParams,
  loading,
}) => {
  const v = useMemo(() => resolvePortalVisibility(appearance), [appearance]);
  const c = useMemo(() => resolvePortalCopy(appearance), [appearance]);

  // Brief ~900ms emerald opening splash on fresh session
  const [showIntroSplash, setShowIntroSplash] = useState<boolean>(() => {
    try {
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) return false;
      return sessionStorage.getItem(INTRO_SPLASH_SESSION_KEY) !== '1';
    } catch {
      return false;
    }
  });
  const [splashExiting, setSplashExiting] = useState(false);

  const [selectedGrade, setSelectedGrade] = useState<string | null>(loadSavedGrade);
  const [enrollments, setEnrollments] = useState<SavedEnrollmentReceipt[]>(loadSavedEnrollments);
  const [accountProfile, setAccountProfile] = useState<SavedPortalAccount | null>(() =>
    loadSavedAccount(loadSavedEnrollments())
  );
  const [activeChildName, setActiveChildName] = useState<string>('');
  const [activeSubjectCardId, setActiveSubjectCardId] = useState<string>('');
  const [showRegisterForm, setShowRegisterForm] = useState(false);
  const [registerIntent, setRegisterIntent] = useState<'subject' | 'child'>('subject');
  const [expandedSummaryId, setExpandedSummaryId] = useState<string | null>(null);
  const [confirmResetAccount, setConfirmResetAccount] = useState(false);

  // Parent Account Creation (Step 1 for Parent before/with adding children)
  const [showParentSetup, setShowParentSetup] = useState(false);
  const [parentSetupName, setParentSetupName] = useState('');
  const [parentSetupPhone, setParentSetupPhone] = useState('');
  const [parentSetupError, setParentSetupError] = useState<string | null>(null);

  // Teacher Profile Modal
  const [selectedTeacherModal, setSelectedTeacherModal] = useState<TeacherProfile | null>(null);

  // Hierarchical 3-Level Selection Tree state (Grade -> Multi-Subject -> Teacher per Subject)
  const [regRole, setRegRole] = useState<RegistrationRole>('student');
  const [regName, setRegName] = useState('');
  const [regGrade, setRegGrade] = useState<string>(GRADE_LEVELS[0]);
  const [regPhone, setRegPhone] = useState('');
  const [regStudentName, setRegStudentName] = useState('');
  const [selectedSubjectTeachers, setSelectedSubjectTeachers] = useState<
    Record<string, { teacherId: string; teacherName: string }>
  >({});
  const [activePickerSubject, setActivePickerSubject] = useState<string>('');
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regSuccessCount, setRegSuccessCount] = useState<number>(0);

  // Section filters
  const [selectedDay, setSelectedDay] = useState<string>('الكل');
  const [scheduleSearch, setScheduleSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('الكل');
  const [honorsScope, setHonorsScope] = useState<'all' | 'grade'>('all');
  const [honorsTeacherFilter, setHonorsTeacherFilter] = useState<string>('الكل');

  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [accomplishImgFailed, setAccomplishImgFailed] = useState(false);

  // Dedicated App-Style Navigation View ('home' | 'subject' | 'teacher')
  const [portalView, setPortalView] = useState<'home' | 'subject' | 'teacher'>(() => {
    if (initialParams?.teacher) return 'teacher';
    if (initialParams?.subject) return 'subject';
    return 'home';
  });
  const [activeSubjectTabId, setActiveSubjectTabId] = useState<string>(
    () => initialParams?.subject || subjectTabs[0]?.id || ''
  );
  const [activeSubjectTeacherId, setActiveSubjectTeacherId] = useState<string>(
    () => initialParams?.teacher || ''
  );
  const [activeTeacherGrade, setActiveTeacherGrade] = useState<string>(
    () => initialParams?.grade || ''
  );
  const [teacherInnerView, setTeacherInnerView] = useState<string>('schedules');
  const [activeTeacherMonth, setActiveTeacherMonth] = useState<string>('');
  const [summaryMonthFilter, setSummaryMonthFilter] = useState<string>('الكل');
  const [showAllGradeCards, setShowAllGradeCards] = useState(false);
  const [openTabSummaryId, setOpenTabSummaryId] = useState<string | null>(null);
  const [failedTabImageIds, setFailedTabImageIds] = useState<Record<string, boolean>>({});

  // Direct Support / Center Message state (open to all visitors without registration)
  const [supName, setSupName] = useState('');
  const [supRole, setSupRole] = useState<SupportSenderRole>('طالب');
  const [supPhone, setSupPhone] = useState('');
  const [supSubjectName, setSupSubjectName] = useState('');
  const [supTeacherId, setSupTeacherId] = useState('');
  const [supTeacherName, setSupTeacherName] = useState('');
  const [supMessage, setSupMessage] = useState('');
  const [supSubmitting, setSupSubmitting] = useState(false);
  const [supError, setSupError] = useState<string | null>(null);
  const [supSuccess, setSupSuccess] = useState(false);
  const [supportQuickModalOpen, setSupportQuickModalOpen] = useState(false);
  const [scorecardModalCard, setScorecardModalCard] = useState<SavedEnrollmentReceipt | null>(null);

  const primary = appearance.primaryColor || DEFAULT_SITE_APPEARANCE.primaryColor;
  const accent = appearance.accentColor || DEFAULT_SITE_APPEARANCE.accentColor;

  useEffect(() => {
    if (portalHomeSignal > 0) {
      setPortalView('home');
    }
  }, [portalHomeSignal]);

  useEffect(() => {
    if (subjectTabs.length === 0) {
      if (activeSubjectTabId && !initialParams?.subject) setActiveSubjectTabId('');
      return;
    }
    if (portalView !== 'teacher' && !subjectTabs.some((t) => t.id === activeSubjectTabId)) {
      setActiveSubjectTabId(subjectTabs[0].id);
    }
  }, [subjectTabs, activeSubjectTabId, portalView, initialParams?.subject]);

  const openSubjectPage = (tabId: string) => {
    setActiveSubjectTabId(tabId);
    setActiveSubjectTeacherId('');
    setActiveTeacherGrade('');
    setTeacherInnerView('schedules');
    setActiveTeacherMonth('');
    setSummaryMonthFilter('الكل');
    setOpenTabSummaryId(null);
    setPortalView('subject');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openTeacherPage = (teacher: TeacherProfile, preferredSubjectTabId?: string) => {
    const matchedTab =
      (preferredSubjectTabId
        ? subjectTabs.find((t) => t.id === preferredSubjectTabId)
        : undefined) ||
      subjectTabs.find((t) => t.teacherId && t.teacherId === teacher.id) ||
      subjectTabs.find((t) => matchesSubjectFilter(teacher.subject, t.subjectName));
    if (matchedTab) {
      setActiveSubjectTabId(matchedTab.id);
    }
    setActiveSubjectTeacherId(teacher.id);
    setActiveTeacherGrade('');
    const hidden = new Set<TeacherBuiltInTabId>(teacher.hiddenBuiltInTabs || []);
    const firstOpen =
      (['schedules', 'months', 'summaries', 'exams_honors'] as TeacherBuiltInTabId[]).find(
        (id) => !hidden.has(id)
      ) || 'schedules';
    setTeacherInnerView(firstOpen);
    setActiveTeacherMonth('');
    setSummaryMonthFilter('الكل');
    setOpenTabSummaryId(null);
    setSelectedTeacherModal(null);
    setPortalView('teacher');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const dismissIntroSplash = () => {
    setSplashExiting(true);
    try {
      sessionStorage.setItem(INTRO_SPLASH_SESSION_KEY, '1');
    } catch {
      // ignore storage failure
    }
    window.setTimeout(() => {
      setShowIntroSplash(false);
    }, 300);
  };

  useEffect(() => {
    if (!showIntroSplash) return;
    const exitTimer = window.setTimeout(() => {
      dismissIntroSplash();
    }, 820);
    return () => window.clearTimeout(exitTimer);
  }, [showIntroSplash]);

  // Live sync immutable enrollment cards from Firestore so admin status/edits reflect cleanly
  const cardIdsKey = useMemo(() => enrollments.map((e) => e.cardId).join(','), [enrollments]);

  useEffect(() => {
    if (!cardIdsKey) return;
    const ids = cardIdsKey.split(',').filter(Boolean);
    const unsubs = ids.map((cardId) =>
      onSnapshot(
        doc(db, 'enrollment_cards', cardId),
        (snap) => {
          if (!snap.exists()) return;
          const live = snap.data() as Omit<EnrollmentCard, 'id'>;
          setEnrollments((prev) => {
            const next = prev.map((item) =>
              item.cardId === cardId
                ? {
                    ...item,
                    gradeLevel: live.gradeLevel,
                    subjectName: live.subjectName,
                    teacherId: live.teacherId,
                    teacherName: live.teacherName,
                    status: live.status,
                    academicStatus: live.academicStatus,
                    overallLevelPercent: live.overallLevelPercent,
                    attendancePercent: live.attendancePercent,
                    attendedCount: live.attendedCount,
                    totalSessions: live.totalSessions,
                    homeworkPercent: live.homeworkPercent,
                    examAvgPercent: live.examAvgPercent,
                    latestExamTitle: live.latestExamTitle,
                    latestExamPercent: live.latestExamPercent,
                    latestExamDate: live.latestExamDate,
                    teacherFeedbackNote: live.teacherFeedbackNote,
                    recentAlertTitle: live.recentAlertTitle,
                    recentAlertMessage: live.recentAlertMessage,
                    recentAlertPriority: live.recentAlertPriority,
                    recentAlertDate: live.recentAlertDate,
                    studentCode: live.studentCode,
                    monthlyDue: live.monthlyDue,
                    monthlyPaid: live.monthlyPaid,
                    tuitionStatus: live.tuitionStatus,
                    dayOneAttendance: live.dayOneAttendance,
                    dayOneEngagement: live.dayOneEngagement,
                    dayOneFocusTopic: live.dayOneFocusTopic,
                    dayOneWelcomeNote: live.dayOneWelcomeNote,
                    dayOneRecordedDate: live.dayOneRecordedDate,
                  }
                : item
            );
            saveEnrollmentsToStorage(next);
            return next;
          });
        },
        () => {
          // Non-fatal if card not yet readable
        }
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [cardIdsKey]);

  // Level 1 -> Level 2: Subjects strictly filtered by chosen Grade Level
  const subjectsForSelectedGrade = useMemo(() => {
    const isSecondary = regGrade.includes('الثانوي');
    const stageSubjects = isSecondary ? SECONDARY_SUBJECTS : PREPARATORY_SUBJECTS;

    // Collect explicit subjects from active schedules or summaries for this specific grade
    const scheduledSubjectsForGrade = new Set<string>();
    schedules.forEach((s) => {
      if (s.gradeLevel && s.gradeLevel !== 'الكل' && matchesGradeFilter(s.gradeLevel, regGrade)) {
        const matchedOpt = SUBJECT_OPTIONS.find((opt) => matchesSubjectFilter(s.title, opt));
        scheduledSubjectsForGrade.add(matchedOpt || s.title.trim());
      }
    });
    summaries.forEach((sum) => {
      if (sum.gradeLevel && sum.gradeLevel !== 'الكل' && matchesGradeFilter(sum.gradeLevel, regGrade)) {
        scheduledSubjectsForGrade.add(sum.subject.trim());
      }
    });

    const ordered = new Set<string>(stageSubjects);
    scheduledSubjectsForGrade.forEach((sub) => {
      if (sub) ordered.add(sub);
    });
    teachers.forEach((t) => {
      const sub = t.subject?.trim();
      if (!sub) return;
      // Keep teacher subjects relevant to stage unless explicitly scheduled for this grade
      const isSecondaryOnly = sub === 'الفيزياء' || sub === 'الكيمياء' || sub === 'الأحياء';
      const isPrepScience = sub === 'العلوم';
      if (isSecondary && isPrepScience && !scheduledSubjectsForGrade.has(sub)) return;
      if (!isSecondary && isSecondaryOnly && !scheduledSubjectsForGrade.has(sub)) return;
      ordered.add(sub);
    });

    return Array.from(ordered).map((subject) => {
      const matchingTeachers = teachers.filter((t) => matchesSubjectFilter(t.subject, subject));
      const matchingSchedules = schedules.filter(
        (s) =>
          matchesGradeFilter(s.gradeLevel, regGrade) &&
          (matchesSubjectFilter(s.title, subject) ||
            matchingTeachers.some((t) => t.id === s.teacherId || s.instructor.includes(t.name)))
      );
      return {
        subject,
        matchingTeachers,
        scheduleCount: matchingSchedules.length,
      };
    });
  }, [regGrade, schedules, summaries, teachers]);

  // Keep activePickerSubject valid whenever grade changes
  useEffect(() => {
    const validSubjects = new Set(subjectsForSelectedGrade.map((s) => s.subject));
    setSelectedSubjectTeachers((prev) => {
      const next: Record<string, { teacherId: string; teacherName: string }> = {};
      Object.entries(prev).forEach(([sub, val]) => {
        if (validSubjects.has(sub)) next[sub] = val;
      });
      return next;
    });
    if (activePickerSubject && !validSubjects.has(activePickerSubject)) {
      setActivePickerSubject(subjectsForSelectedGrade[0]?.subject || '');
    }
  }, [subjectsForSelectedGrade, activePickerSubject]);

  const activeSubjectInfo = useMemo(() => {
    return (
      subjectsForSelectedGrade.find((s) => s.subject === activePickerSubject) ||
      subjectsForSelectedGrade[0] ||
      null
    );
  }, [subjectsForSelectedGrade, activePickerSubject]);

  const cardRadiusClass =
    appearance.cardRadius === 'sharp'
      ? 'rounded-sm'
      : appearance.cardRadius === 'soft'
      ? 'rounded-3xl'
      : 'rounded-xl';

  const outerRadiusClass =
    appearance.cardRadius === 'sharp'
      ? 'rounded-md'
      : appearance.cardRadius === 'soft'
      ? 'rounded-3xl'
      : 'rounded-2xl';

  const sectionGapClass =
    appearance.spacingScale === 'compact'
      ? 'pt-10'
      : appearance.spacingScale === 'relaxed'
      ? 'pt-20'
      : 'pt-14';

  const heroTitleSizeClass =
    appearance.heroTextSize === 'xlarge'
      ? 'text-3xl sm:text-5xl lg:text-[3.25rem]'
      : appearance.heroTextSize === 'medium'
      ? 'text-2xl sm:text-3xl lg:text-4xl'
      : 'text-3xl sm:text-4xl lg:text-5xl';

  const getIconBoxProps = (): { className: string; style: React.CSSProperties } => {
    switch (appearance.iconStyle) {
      case 'circle':
        return {
          className: 'w-10 h-10 rounded-full flex items-center justify-center shrink-0',
          style: { backgroundColor: `${accent}1A`, color: accent },
        };
      case 'outlined':
        return {
          className: 'w-10 h-10 rounded-lg border flex items-center justify-center shrink-0',
          style: { borderColor: accent, color: accent, backgroundColor: 'transparent' },
        };
      case 'minimal':
        return {
          className: 'w-8 h-8 flex items-center justify-center shrink-0',
          style: { color: accent },
        };
      default:
        return {
          className: 'w-10 h-10 rounded-lg flex items-center justify-center shrink-0',
          style: { backgroundColor: `${accent}1A`, color: accent },
        };
    }
  };

  const getSectionSizing = (size: SectionSize) => {
    if (size === 'compact') {
      return {
        headingClass: 'text-xl sm:text-2xl',
        cardPad: 'p-4',
        gridGap: 'gap-4',
      };
    }
    if (size === 'large') {
      return {
        headingClass: 'text-3xl sm:text-4xl',
        cardPad: 'p-7 sm:p-8',
        gridGap: 'gap-6',
      };
    }
    return {
      headingClass: 'text-2xl sm:text-3xl',
      cardPad: 'p-6',
      gridGap: 'gap-5',
    };
  };

  const chooseGrade = (grade: string) => {
    setSelectedGrade(grade);
    setRegGrade(grade === 'الكل' ? GRADE_LEVELS[5] : grade);
    try {
      localStorage.setItem(STORAGE_GRADE_KEY, grade);
    } catch {
      // ignore storage errors
    }
  };

  const isParentAccount = useMemo(
    () => enrollments.some((e) => e.roleType === 'parent'),
    [enrollments]
  );

  const childrenGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        studentName: string;
        gradeLevel: string;
        parentName: string;
        items: SavedEnrollmentReceipt[];
      }
    >();
    enrollments.forEach((item) => {
      const name = extractStudentName(item);
      const existing = map.get(name);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(name, {
          studentName: name,
          gradeLevel: item.gradeLevel,
          parentName: extractParentName(item),
          items: [item],
        });
      }
    });
    return Array.from(map.values());
  }, [enrollments]);

  const activeChildGroup = useMemo(() => {
    if (childrenGroups.length === 0) return null;
    return (
      childrenGroups.find((c) => c.studentName === activeChildName) ||
      childrenGroups[0]
    );
  }, [childrenGroups, activeChildName]);

  const activeChildSubjects = activeChildGroup?.items || [];

  const activeSubjectCard = useMemo(() => {
    if (activeChildSubjects.length === 0) return null;
    return (
      activeChildSubjects.find((s) => s.cardId === activeSubjectCardId) ||
      activeChildSubjects[0]
    );
  }, [activeChildSubjects, activeSubjectCardId]);

  const toggleSubjectSelection = (subjectName: string) => {
    setActivePickerSubject(subjectName);
    setSelectedSubjectTeachers((prev) => {
      if (prev[subjectName]) {
        const copy = { ...prev };
        delete copy[subjectName];
        return copy;
      }
      const matching = teachers.filter((t) => matchesSubjectFilter(t.subject, subjectName));
      const defaultTeacher = matching[0];
      return {
        ...prev,
        [subjectName]: {
          teacherId: defaultTeacher?.id || '',
          teacherName: defaultTeacher?.name || `معلم مادة ${subjectName}`,
        },
      };
    });
  };

  const assignTeacherForSubject = (
    subjectName: string,
    teacherId: string,
    teacherName: string
  ) => {
    setActivePickerSubject(subjectName);
    setSelectedSubjectTeachers((prev) => ({
      ...prev,
      [subjectName]: { teacherId, teacherName },
    }));
  };

  const handleCreateParentAccount = (e: React.FormEvent) => {
    e.preventDefault();
    setParentSetupError(null);
    const trimmedName = parentSetupName.trim().slice(0, FIELD_LIMITS.fullNameMax);
    const trimmedPhone = parentSetupPhone.trim().slice(0, FIELD_LIMITS.parentPhoneMax);
    if (!trimmedName) {
      setParentSetupError('يرجى إدخال اسم ولي الأمر بالكامل.');
      return;
    }
    if (trimmedPhone.length < 6) {
      setParentSetupError('يرجى إدخال رقم هاتف صحيح للتواصل.');
      return;
    }
    const newAccount: SavedPortalAccount = {
      role: 'parent',
      fullName: trimmedName,
      phone: trimmedPhone,
    };
    setAccountProfile(newAccount);
    saveAccountToStorage(newAccount);
    setShowParentSetup(false);
    // Immediately open the hierarchical Add Child form so parent can add Child #1 cleanly
    setRegRole('parent');
    setRegName(trimmedName);
    setRegPhone(trimmedPhone);
    setRegStudentName('');
    setRegGrade(GRADE_LEVELS[0]);
    setSelectedSubjectTeachers({});
    setActivePickerSubject('');
    setRegisterIntent('child');
    setRegError(null);
    setRegSuccessCount(0);
    setShowRegisterForm(true);
    window.setTimeout(() => {
      document.querySelector('#registration-form')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const handleResetLocalAccount = () => {
    setAccountProfile(null);
    setEnrollments([]);
    saveAccountToStorage(null);
    saveEnrollmentsToStorage([]);
    setActiveChildName('');
    setActiveSubjectCardId('');
    setShowRegisterForm(false);
    setShowParentSetup(false);
    setConfirmResetAccount(false);
    setRegSuccessCount(0);
  };

  const openQuickRegistration = (
    intent: 'subject' | 'child' = 'subject',
    presetSubject?: string,
    presetTeacher?: TeacherProfile,
    presetGrade?: string
  ) => {
    setRegError(null);
    setRegSuccessCount(0);
    setShowParentSetup(false);
    setRegisterIntent(intent);

    const activeAccount = accountProfile;
    const isParentMode = activeAccount?.role === 'parent' || isParentAccount || intent === 'child';

    if (intent === 'child') {
      setRegRole('parent');
      setRegName(activeAccount?.fullName || (enrollments[0] ? extractParentName(enrollments[0]) : ''));
      setRegPhone(activeAccount?.phone || enrollments[0]?.phone || '');
      setRegStudentName('');
      setRegGrade(presetGrade && presetGrade !== 'الكل' ? presetGrade : GRADE_LEVELS[0]);
    } else if (activeAccount || enrollments.length > 0) {
      const refReceipt = activeChildGroup?.items[0] || enrollments[0];
      setRegRole(isParentMode ? 'parent' : 'student');
      if (isParentMode) {
        setRegName(activeAccount?.fullName || (refReceipt ? extractParentName(refReceipt) : ''));
        setRegStudentName(
          activeChildGroup?.studentName || (refReceipt ? extractStudentName(refReceipt) : '')
        );
      } else {
        setRegName(
          activeAccount?.fullName || (refReceipt ? extractStudentName(refReceipt) : '')
        );
        setRegStudentName('');
      }
      setRegPhone(activeAccount?.phone || refReceipt?.phone || '');
      setRegGrade(
        presetGrade && presetGrade !== 'الكل'
          ? presetGrade
          : activeChildGroup?.gradeLevel || activeAccount?.gradeLevel || refReceipt?.gradeLevel || GRADE_LEVELS[0]
      );
    } else {
      setRegGrade(presetGrade && presetGrade !== 'الكل' ? presetGrade : GRADE_LEVELS[0]);
    }

    if (presetSubject) {
      const teacherMatch =
        presetTeacher || teachers.find((t) => matchesSubjectFilter(t.subject, presetSubject));
      setSelectedSubjectTeachers({
        [presetSubject]: {
          teacherId: teacherMatch?.id || '',
          teacherName: teacherMatch?.name || `معلم مادة ${presetSubject}`,
        },
      });
      setActivePickerSubject(presetSubject);
    } else {
      setSelectedSubjectTeachers({});
      setActivePickerSubject('');
    }

    setShowRegisterForm(true);
    window.setTimeout(() => {
      const target = document.querySelector('#registration-form') || document.querySelector('#grade-portal');
      if (target) target.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  const openSupportWithContext = (
    subjectName?: string,
    teacher?: TeacherProfile | { id?: string; name?: string },
    openModal = false
  ) => {
    setSelectedTeacherModal(null);
    if (subjectName) setSupSubjectName(subjectName);
    if (teacher?.id) setSupTeacherId(teacher.id);
    if (teacher?.name) setSupTeacherName(teacher.name);
    setSupError(null);
    setSupSuccess(false);
    const target = document.querySelector('#support-contact');
    if (openModal || !target) {
      setSupportQuickModalOpen(true);
      return;
    }
    target.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupError(null);
    setSupSuccess(false);

    const cleanName = supName.trim().slice(0, FIELD_LIMITS.fullNameMax);
    const cleanPhone = supPhone.trim().slice(0, FIELD_LIMITS.parentPhoneMax);
    const cleanMessage = supMessage.trim().slice(0, 1500);
    const cleanSubject = supSubjectName.trim().slice(0, FIELD_LIMITS.titleMax);
    let cleanTeacherId = supTeacherId.trim().slice(0, 128);
    let cleanTeacherName = supTeacherName.trim().slice(0, FIELD_LIMITS.fullNameMax);

    if (!cleanTeacherId && teachers.length > 0) {
      const matched =
        (cleanSubject
          ? teachers.find((t) => matchesSubjectFilter(t.subject, cleanSubject))
          : undefined) || teachers[0];
      if (matched) {
        cleanTeacherId = matched.id.slice(0, 128);
        cleanTeacherName = cleanTeacherName || matched.name.slice(0, FIELD_LIMITS.fullNameMax);
      }
    }

    if (!cleanName) {
      setSupError('يرجى كتابة اسمك للتواصل معك بشكل منظم.');
      return;
    }
    if (cleanPhone.length < 6) {
      setSupError('يرجى إدخال رقم هاتف أو واتساب صحيح (٦ أرقام على الأقل).');
      return;
    }
    if (!cleanMessage) {
      setSupError('يرجى كتابة رسالتك أو استفسارك قبل الإرسال.');
      return;
    }

    setSupSubmitting(true);
    try {
      const msgId = createDocId('sup');
      const payload: Record<string, unknown> = {
        senderName: cleanName,
        senderRole: supRole,
        phone: cleanPhone,
        message: cleanMessage,
        status: 'جديد',
        submittedAt: serverTimestamp(),
      };
      if (cleanSubject) payload.subjectName = cleanSubject;
      if (cleanTeacherId) payload.teacherId = cleanTeacherId;
      if (cleanTeacherName) payload.teacherName = cleanTeacherName;

      await setDoc(doc(db, 'support_messages', msgId), payload);
      setSupMessage('');
      setSupSuccess(true);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'support_messages');
      } catch {
        setSupError('تعذر إرسال الرسالة إلى قاعدة البيانات حالياً. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setSupSubmitting(false);
    }
  };

  const startEnrollmentWithTeacher = (teacher: TeacherProfile, presetGrade?: string) => {
    setSelectedTeacherModal(null);
    if (!v.roleGatewayCards && !accountProfile && enrollments.length === 0) {
      openSupportWithContext(teacher.subject, teacher);
      return;
    }
    if (!accountProfile && enrollments.length === 0) {
      setRegRole('student');
    }
    openQuickRegistration('subject', teacher.subject, teacher, presetGrade);
  };

  const handlePortalRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);

    const trimmedName = regName.trim().slice(0, FIELD_LIMITS.fullNameMax);
    const trimmedPhone = regPhone.trim().slice(0, FIELD_LIMITS.parentPhoneMax);
    const chosenEntries = Object.entries(selectedSubjectTeachers);

    if (!trimmedName) {
      setRegError(regRole === 'parent' ? 'يرجى كتابة اسم ولي الأمر بالكامل.' : 'يرجى كتابة اسم الطالب بالكامل.');
      return;
    }
    if (regRole === 'parent' && !regStudentName.trim()) {
      setRegError('يرجى كتابة اسم الطالب / الابن المراد تسجيله.');
      return;
    }
    if (trimmedPhone.length < 6) {
      setRegError('يرجى إدخال رقم هاتف صحيح للتواصل.');
      return;
    }
    if (chosenEntries.length === 0) {
      setRegError('يرجى اختيار مادة دراسية واحدة على الأقل وتحديد المعلم من شجرة الاختيار.');
      return;
    }

    setRegSubmitting(true);
    let lastPath = 'portal_registrations';

    try {
      const cleanStudentName =
        regRole === 'parent'
          ? regStudentName.trim().slice(0, FIELD_LIMITS.fullNameMax)
          : trimmedName;

      const displayLabel =
        regRole === 'parent'
          ? `${cleanStudentName} (ولي الأمر: ${trimmedName})`
          : trimmedName;

      const batch = writeBatch(db);
      const newReceipts: SavedEnrollmentReceipt[] = [];

      chosenEntries.forEach(([subjectKey, teacherPick]) => {
        const regId = createDocId('reg');
        const cardId = createDocId('ecard');
        lastPath = `portal_registrations/${regId}`;
        const trimmedSubject = subjectKey.trim().slice(0, 120);
        const teacherNameFinal = (teacherPick.teacherName || `معلم مادة ${trimmedSubject}`).slice(0, 120);

        const regPayload: Record<string, unknown> = {
          roleType: regRole,
          fullName: trimmedName,
          gradeLevel: regGrade,
          phone: trimmedPhone,
          subjectName: trimmedSubject,
          teacherId: teacherPick.teacherId || '',
          teacherName: teacherNameFinal,
          enrollmentCardId: cardId,
          status: 'جديد',
          submittedAt: serverTimestamp(),
        };
        if (regRole === 'parent') {
          regPayload.studentName = cleanStudentName;
        }

        batch.set(doc(db, 'portal_registrations', regId), regPayload);
        batch.set(doc(db, 'enrollment_cards', cardId), {
          roleType: regRole,
          displayLabel: displayLabel.slice(0, FIELD_LIMITS.fullNameMax),
          gradeLevel: regGrade,
          subjectName: trimmedSubject,
          teacherId: teacherPick.teacherId || '',
          teacherName: teacherNameFinal,
          status: 'جديد',
          submittedAt: serverTimestamp(),
        });

        newReceipts.push({
          cardId,
          roleType: regRole,
          displayLabel,
          studentName: cleanStudentName,
          parentName: regRole === 'parent' ? trimmedName : '',
          phone: trimmedPhone,
          gradeLevel: regGrade,
          subjectName: trimmedSubject,
          teacherId: teacherPick.teacherId || '',
          teacherName: teacherNameFinal,
          status: 'جديد',
        });
      });

      await batch.commit();

      const updatedAccount: SavedPortalAccount = {
        role: regRole,
        fullName: trimmedName,
        phone: trimmedPhone,
        gradeLevel: regRole === 'student' ? regGrade : undefined,
      };
      setAccountProfile(updatedAccount);
      saveAccountToStorage(updatedAccount);

      const nextList = [...enrollments, ...newReceipts];
      setEnrollments(nextList);
      saveEnrollmentsToStorage(nextList);
      setActiveChildName(cleanStudentName);
      setActiveSubjectCardId(newReceipts[0]?.cardId || '');
      chooseGrade(regGrade);
      setRegSuccessCount(newReceipts.length);
      setShowRegisterForm(false);
      setSelectedSubjectTeachers({});
      setActivePickerSubject('');
      window.setTimeout(() => {
        document.querySelector('#grade-portal')?.scrollIntoView({ behavior: 'smooth' });
      }, 80);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, lastPath);
      } catch {
        setRegError('تعذر حفظ بيانات التسجيل في قاعدة البيانات حالياً. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setRegSubmitting(false);
    }
  };

  // Multi-subject / two-level filter helpers scoped cleanly to selected child & subject tab
  const scopedEnrollments = useMemo(() => {
    if (activeSubjectCard) return [activeSubjectCard];
    if (activeChildSubjects.length > 0) return activeChildSubjects;
    return [];
  }, [activeSubjectCard, activeChildSubjects]);

  const registeredSubjects = useMemo(
    () => Array.from(new Set(scopedEnrollments.map((e) => e.subjectName).filter(Boolean))),
    [scopedEnrollments]
  );

  const registeredGrades = useMemo(
    () => Array.from(new Set(scopedEnrollments.map((e) => e.gradeLevel).filter(Boolean))),
    [scopedEnrollments]
  );

  const filterByMySubjects = scopedEnrollments.length > 0;

  const matchesActiveEnrollments = (
    itemGrade: string | undefined,
    itemSubjectOrInstructor: string | undefined,
    secondaryText?: string
  ) => {
    const targetGrade =
      filterByMySubjects && registeredGrades.length > 0
        ? registeredGrades
        : selectedGrade
        ? [selectedGrade]
        : [];

    const gradeMatch =
      targetGrade.length === 0
        ? true
        : !itemGrade ||
          itemGrade === 'الكل' ||
          targetGrade.some((g) => matchesGradeFilter(itemGrade, g));

    if (!gradeMatch) return false;
    if (!filterByMySubjects || registeredSubjects.length === 0) return true;

    return (
      registeredSubjects.some(
        (sub) =>
          matchesSubjectFilter(itemSubjectOrInstructor, sub) ||
          matchesSubjectFilter(secondaryText, sub)
      ) ||
      scopedEnrollments.some(
        (enr) =>
          enr.teacherName &&
          ((itemSubjectOrInstructor && itemSubjectOrInstructor.includes(enr.teacherName)) ||
            (secondaryText && secondaryText.includes(enr.teacherName)))
      )
    );
  };

  const gradeSchedules = useMemo(
    () =>
      schedules.filter((s) =>
        matchesActiveEnrollments(s.gradeLevel, s.title, s.instructor)
      ),
    [schedules, selectedGrade, filterByMySubjects, scopedEnrollments, registeredSubjects, registeredGrades]
  );

  const gradeAccomplishments = useMemo(
    () =>
      accomplishments.filter((a) =>
        matchesActiveEnrollments(a.gradeLevel, a.subjectOrTrack, a.title)
      ),
    [accomplishments, selectedGrade, filterByMySubjects, scopedEnrollments, registeredSubjects, registeredGrades]
  );

  const gradeAnnouncements = useMemo(
    () =>
      announcements.filter((a) =>
        filterByMySubjects && registeredGrades.length > 0
          ? !a.gradeLevel ||
            a.gradeLevel === 'الكل' ||
            registeredGrades.some((g) => matchesGradeFilter(a.gradeLevel, g))
          : matchesGradeFilter(a.gradeLevel, selectedGrade)
      ),
    [announcements, selectedGrade, filterByMySubjects, registeredGrades]
  );

  const filteredSchedules = useMemo(() => {
    return gradeSchedules.filter((item) => {
      const matchesDay = selectedDay === 'الكل' || item.dayOfWeek === selectedDay;
      const q = scheduleSearch.trim().toLowerCase();
      const matchesQuery =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.groupName.toLowerCase().includes(q) ||
        item.instructor.toLowerCase().includes(q) ||
        (item.gradeLevel || '').toLowerCase().includes(q);
      return matchesDay && matchesQuery;
    });
  }, [gradeSchedules, selectedDay, scheduleSearch]);

  // Organize schedules strictly Grade -> Subject/Teacher -> Sorted Days (السبت -> الجمعة)
  const organizedSchedulesByGrade = useMemo(() => {
    const gradeOrder = new Map<string, number>();
    GRADE_LEVELS.forEach((g, idx) => gradeOrder.set(g, idx));

    const gradeBuckets = new Map<
      string,
      {
        gradeLabel: string;
        groupsBySubjectTeacher: Map<
          string,
          {
            subjectLabel: string;
            instructorLabel: string;
            items: ScheduleItem[];
          }
        >;
      }
    >();

    filteredSchedules.forEach((item) => {
      const gLabel =
        item.gradeLevel && item.gradeLevel.trim() && item.gradeLevel !== 'الكل'
          ? item.gradeLevel.trim()
          : 'جميع الصفوف';
      if (!gradeBuckets.has(gLabel)) {
        gradeBuckets.set(gLabel, {
          gradeLabel: gLabel,
          groupsBySubjectTeacher: new Map(),
        });
      }
      const bucket = gradeBuckets.get(gLabel)!;
      const subjectClean = item.title.trim() || 'حصة دراسية';
      const instructorClean = item.instructor.trim() || 'هيئة التدريس';
      const subKey = `${subjectClean}__${instructorClean}`;
      if (!bucket.groupsBySubjectTeacher.has(subKey)) {
        bucket.groupsBySubjectTeacher.set(subKey, {
          subjectLabel: subjectClean,
          instructorLabel: instructorClean,
          items: [],
        });
      }
      bucket.groupsBySubjectTeacher.get(subKey)!.items.push(item);
    });

    return Array.from(gradeBuckets.values())
      .sort((a, b) => {
        const oa = gradeOrder.has(a.gradeLabel) ? gradeOrder.get(a.gradeLabel)! : 99;
        const ob = gradeOrder.has(b.gradeLabel) ? gradeOrder.get(b.gradeLabel)! : 99;
        return oa - ob;
      })
      .map((bucket) => ({
        gradeLabel: bucket.gradeLabel,
        subjects: Array.from(bucket.groupsBySubjectTeacher.values()).map((sub) => ({
          ...sub,
          items: [...sub.items].sort(
            (x, y) => getDayOrderIndex(x.dayOfWeek) - getDayOrderIndex(y.dayOfWeek)
          ),
        })),
      }));
  }, [filteredSchedules]);

  const sortedAnnouncements = useMemo(() => {
    return [...gradeAnnouncements]
      .filter((a) => selectedCategory === 'الكل' || a.category === selectedCategory)
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
  }, [gradeAnnouncements, selectedCategory]);

  const heroImageSrc = appearance.heroImageUrl || DEFAULT_HERO_IMAGE;
  const accomplishImageSrc = appearance.accomplishImageUrl || DEFAULT_ACCOMPLISH_IMAGE;
  const iconBox = getIconBoxProps();
  const orderedSections = mergeAppearanceSections(appearance.sections);

  const renderSectionById = (secId: PortalSectionId, size: SectionSize, orderIndex: number) => {
    const sz = getSectionSizing(size);
    const numLabel = String(orderIndex + 1).padStart(2, '0');

    // Clean Homepage Subject Cards Grid (clicking opens dedicated Subject Page)
    if (secId === 'subject_tabs') {
      return (
        <section
          key="subject_tabs"
          id="subject-tabs"
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D5]">
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: accent }}>
                {numLabel}. {c.subjectTabsKicker} · {appearance.brandName || 'نيو أكاديمي'}
              </p>
              <h2
                className={`font-display ${sz.headingClass} font-bold`}
                style={{ color: primary }}
              >
                {c.subjectTabsTitle}
              </h2>
            </div>
            <p className="text-xs text-[#64748B] max-w-md">{c.subjectTabsHint}</p>
          </div>

          {subjectTabs.length === 0 ? (
            <div className={`mt-6 bg-white border border-[#E5E0D5] ${cardRadiusClass} p-12 text-center`}>
              <div className={`${iconBox.className} mx-auto mb-3`} style={iconBox.style}>
                <Layers className="w-5 h-5" />
              </div>
              <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                لم تُنشَر مواد دراسية بعد
              </h3>
              <p className="mt-1 text-sm text-[#64748B]">
                يمكن للإدارة أو المعلم إضافة المواد من بوابة المعلم لعرضها منظمة حسب المعلم والسنة الدراسية.
              </p>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {subjectTabs.map((tab) => {
                const imgFailed = Boolean(failedTabImageIds[tab.id]);
                const subjTeachersCount = teachers.filter(
                  (t) =>
                    (tab.teacherId && t.id === tab.teacherId) ||
                    matchesSubjectFilter(t.subject, tab.subjectName)
                ).length;

                return (
                  <a
                    key={tab.id}
                    href={buildPortalUrl({ subject: tab.id })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`group text-right bg-white ${outerRadiusClass} border border-[#E5E0D5] hover:border-[#0B3B32] overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-md cursor-pointer flex flex-col`}
                  >
                    <div className="aspect-[16/9] w-full bg-[#F3F0EA] relative overflow-hidden">
                      {tab.imageUrl && !imgFailed ? (
                        <img
                          src={tab.imageUrl}
                          alt={tab.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedTabImageIds((prev) => ({ ...prev, [tab.id]: true }))
                          }
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div
                          className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-white"
                          style={{
                            background: `linear-gradient(135deg, ${primary} 0%, #093029 65%, ${accent}BB 100%)`,
                          }}
                        >
                          <BookOpen className="w-8 h-8 text-[#F5D08A]" />
                          <span className="font-display text-sm font-bold">{tab.subjectName}</span>
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent pointer-events-none" />
                      <div className="absolute bottom-3 right-4 left-4 text-white">
                        <p className="text-[11px] font-medium text-[#F5D08A] tabular-nums">
                          {tab.subjectName}
                          {subjTeachersCount > 0 ? ` · ${subjTeachersCount} معلم` : ''}
                        </p>
                        <h3 className="font-display text-lg sm:text-xl font-bold leading-snug">
                          {tab.title}
                        </h3>
                      </div>
                    </div>
                    <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#4A5568] line-clamp-1">
                        {tab.subtitle || 'تصفح مدرسي المادة والخطط والمواعيد'}
                      </span>
                      <span
                        className="font-bold whitespace-nowrap shrink-0 flex items-center gap-1"
                        style={{ color: primary }}
                      >
                        <span>دخول المادة</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </a>
                );
              })}
            </div>
          )}
        </section>
      );
    }

    // Comprehensive Exams Section (collected from Subject Tabs + Exam Announcements)
    if (secId === 'comprehensive_exams') {
      const tabExams = subjectTabs.filter(
        (t) => t.showExamNotice && (t.examNoticeTitle || t.examNoticeText)
      );
      const examAnnouncements = gradeAnnouncements.filter((a) => a.category === 'موعد امتحان');

      return (
        <section
          key="comprehensive_exams"
          id="comprehensive-exams"
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D5]">
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: accent }}>
                {numLabel}. {c.examsKicker}
              </p>
              <h2
                className={`font-display ${sz.headingClass} font-bold`}
                style={{ color: primary }}
              >
                {c.examsTitle}
              </h2>
            </div>
            <p className="text-xs text-[#64748B]">{c.examsHint}</p>
          </div>

          <div className={`mt-6 grid grid-cols-1 md:grid-cols-2 ${sz.gridGap}`}>
            {tabExams.length === 0 && examAnnouncements.length === 0 ? (
              <div
                className={`md:col-span-2 bg-white border border-[#E5E0D5] ${cardRadiusClass} p-10 text-center`}
              >
                <div className={`${iconBox.className} mx-auto mb-3`} style={iconBox.style}>
                  <ClipboardCheck className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                  لا توجد امتحانات شاملة معلنة حالياً
                </h3>
                <p className="mt-1 text-sm text-[#64748B]">
                  عند تفعيل إعلان امتحان شامل لأي مادة من بوابة المعلم سيظهر موعده وتفاصيله هنا مباشرة.
                </p>
              </div>
            ) : (
              <>
                {tabExams.map((tab) => (
                  <div
                    key={tab.id}
                    className={`bg-white border border-[#E5C97B] ${cardRadiusClass} ${sz.cardPad} flex flex-col justify-between gap-3`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#8A641E]">
                        <span className="font-semibold">
                          {tab.subjectName}
                          {tab.teacherName ? ` · ${tab.teacherName}` : ''}
                        </span>
                        <span className="font-bold">امتحان شامل</span>
                      </div>
                      <h3 className="font-display text-xl font-bold" style={{ color: primary }}>
                        {tab.examNoticeTitle || `الامتحان الشامل — ${tab.subjectName}`}
                      </h3>
                      {tab.examNoticeText && (
                        <p className="text-sm text-[#4A5568] leading-relaxed whitespace-pre-line">
                          {tab.examNoticeText}
                        </p>
                      )}
                    </div>
                    <div className="pt-2 border-t border-[#E5E0D5] flex items-center justify-between gap-2">
                      <a
                        href={buildPortalUrl({ subject: tab.id })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold hover:underline cursor-pointer inline-flex items-center gap-1"
                        style={{ color: primary }}
                      >
                        <span>افتح صفحة {tab.subjectName} للملخصات والمواعيد</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          openSupportWithContext(tab.subjectName, {
                            id: tab.teacherId,
                            name: tab.teacherName,
                          })
                        }
                        className="text-xs font-semibold hover:underline cursor-pointer"
                        style={{ color: accent }}
                      >
                        استفسر عن الامتحان
                      </button>
                    </div>
                  </div>
                ))}

                {examAnnouncements.map((ann) => (
                  <div
                    key={ann.id}
                    className={`bg-white border border-[#E5E0D5] ${cardRadiusClass} ${sz.cardPad} space-y-2`}
                  >
                    <div className="flex items-center gap-2 text-xs text-[#64748B]">
                      <span className="font-semibold" style={{ color: primary }}>
                        {ann.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{ann.gradeLevel || 'عام للجميع'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{ann.dateLabel}</span>
                    </div>
                    <h3 className="font-display text-xl font-bold" style={{ color: primary }}>
                      {ann.title}
                    </h3>
                    <p className="text-sm text-[#4A5568] leading-relaxed whitespace-pre-line">
                      {ann.body}
                    </p>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>
      );
    }

    // Forms & Surveys Section (shown on Portal when teacher activates showInPortal)
    if (secId === 'surveys') {
      return (
        <section
          key="surveys"
          id="surveys"
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D5]">
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: accent }}>
                {numLabel}. {c.surveysKicker}
              </p>
              <h2
                className={`font-display ${sz.headingClass} font-bold`}
                style={{ color: primary }}
              >
                {c.surveysTitle}
              </h2>
            </div>
            <p className="text-xs text-[#64748B]">{c.surveysHint}</p>
          </div>

          <div className={`mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 ${sz.gridGap}`}>
            {portalForms.length === 0 ? (
              <div
                className={`md:col-span-2 lg:col-span-3 bg-white border border-[#E5E0D5] ${cardRadiusClass} p-10 text-center`}
              >
                <div className={`${iconBox.className} mx-auto mb-3`} style={iconBox.style}>
                  <ClipboardList className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                  لا توجد نماذج أو استبيانات مفتوحة حالياً
                </h3>
                <p className="mt-1 text-sm text-[#64748B]">
                  عند نشر فورم أو استبيان أو اختبار قصير من لوحة المعلم سيظهر هنا للرد الفوري.
                </p>
              </div>
            ) : (
              portalForms.map((form) => (
                <div
                  key={form.id}
                  className={`bg-white border border-[#E5E0D5] ${cardRadiusClass} ${sz.cardPad} flex flex-col justify-between gap-4 hover:border-[#C7BFA9] transition-colors`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
                      <span className="font-semibold" style={{ color: accent }}>
                        {form.teacherName ? `فورم · ${form.teacherName}` : 'فورم مباشر'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {form.questions.length} أسئلة
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                      {form.title}
                    </h3>
                    {form.description && (
                      <p className="text-xs sm:text-sm text-[#4A5568] leading-relaxed line-clamp-3">
                        {form.description}
                      </p>
                    )}
                  </div>

                  <a
                    href={buildPortalUrl({ form: form.id })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-4 text-white text-xs font-bold rounded-lg hover:opacity-90 cursor-pointer flex items-center justify-center gap-1.5"
                    style={{ backgroundColor: primary }}
                  >
                    <ClipboardList className="w-4 h-4" />
                    <span>فتح وملء الفورم في صفحة جديدة</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              ))
            )}
          </div>
        </section>
      );
    }

    // Open Support & Direct Messaging Section ("كلم الدعم / تواصل مع السنتر")
    if (secId === 'support_contact') {
      return (
        <section
          key="support_contact"
          id="support-contact"
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D5]">
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: accent }}>
                {numLabel}. {c.supportKicker}
              </p>
              <h2
                className={`font-display ${sz.headingClass} font-bold`}
                style={{ color: primary }}
              >
                {c.supportTitle}
              </h2>
            </div>
            <p className="text-xs text-[#64748B] max-w-md">{c.supportHint}</p>
          </div>

          <div
            className={`mt-6 bg-white border border-[#E5E0D5] ${outerRadiusClass} overflow-hidden grid grid-cols-1 lg:grid-cols-12`}
          >
            {/* Left Intro Panel */}
            <div
              className="lg:col-span-5 p-6 sm:p-8 text-white flex flex-col justify-between gap-6"
              style={{
                background: `linear-gradient(145deg, ${primary} 0%, #093029 68%, ${accent}BB 100%)`,
              }}
            >
              <div className="space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center">
                  <MessageSquare className="w-6 h-6 text-[#F5D08A]" />
                </div>
                <h3 className="font-display text-2xl font-bold leading-snug">
                  تواصل مباشر دون الحاجة لإنشاء حساب
                </h3>
                <p className="text-sm text-white/85 leading-relaxed">
                  أرسل سؤالك عن مواعيد الحصص، الملخصات، الامتحان الشامل، أو حالة الطالب وسيصل
                  مباشرة إلى صندوق الدعم وإلى معلم المادة المختص.
                </p>
              </div>

              <div className="pt-4 border-t border-white/15 space-y-2 text-xs text-white/80">
                <p className="font-semibold text-[#F5D08A]">اختصار سريع حسب المادة:</p>
                <div className="flex flex-wrap gap-1.5">
                  {subjectTabs.slice(0, 4).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSupSubjectName(t.subjectName);
                        setSupTeacherId(t.teacherId || '');
                        setSupTeacherName(t.teacherName || '');
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                        supSubjectName === t.subjectName
                          ? 'bg-[#F5D08A] text-[#0F1E2E] border-[#F5D08A]'
                          : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
                      }`}
                    >
                      {t.subjectName}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Form Panel */}
            <form onSubmit={handleSupportSubmit} className="lg:col-span-7 p-6 sm:p-8 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    الاسم بالكامل
                  </label>
                  <input
                    type="text"
                    required
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    placeholder="مثال: أحمد محمود / ولي أمر يوسف"
                    className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    رقم الهاتف / الواتساب
                  </label>
                  <input
                    type="tel"
                    required
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="01xxxxxxxxx"
                    className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">الصفة</label>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F3F0EA] rounded-lg">
                    {(['طالب', 'ولي أمر', 'زائر'] as SupportSenderRole[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSupRole(r)}
                        className={`py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                          supRole === r ? 'bg-white shadow-xs' : 'text-[#4A5568]'
                        }`}
                        style={supRole === r ? { color: primary } : undefined}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    المادة / المعلم المقصود (اختياري)
                  </label>
                  <select
                    value={supTeacherId ? `teacher:${supTeacherId}` : supSubjectName}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        setSupSubjectName('');
                        setSupTeacherId('');
                        setSupTeacherName('');
                        return;
                      }
                      if (val.startsWith('teacher:')) {
                        const tId = val.slice(8);
                        const match = teachers.find((t) => t.id === tId);
                        if (match) {
                          setSupTeacherId(match.id);
                          setSupTeacherName(match.name);
                          setSupSubjectName(match.subject);
                          return;
                        }
                      }
                      setSupTeacherId('');
                      setSupTeacherName('');
                      setSupSubjectName(val);
                    }}
                    className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                  >
                    <option value="">إدارة السنتر / دعم عام</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={`teacher:${t.id}`}>
                        {t.subject} — {t.name}
                      </option>
                    ))}
                    {subjectTabs
                      .filter((st) => !st.teacherId)
                      .map((st) => (
                        <option key={st.id} value={st.subjectName}>
                          مادة {st.subjectName}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">رسالتك</label>
                <textarea
                  required
                  rows={4}
                  value={supMessage}
                  onChange={(e) => setSupMessage(e.target.value)}
                  placeholder="اكتب استفسارك أو طلبك وسنتواصل معك على رقمك..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>

              {supError && (
                <div className="p-3 rounded-lg bg-[#FEF2F2] text-xs font-semibold text-[#B91C1C]">
                  {supError}
                </div>
              )}

              {supSuccess && (
                <div className="p-3.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#0D6E52] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    تم استلام رسالتك بنجاح! ستظهر الآن في صندوق الدعم وسيتم الرد عليك عبر الهاتف أو الواتساب.
                  </span>
                </div>
              )}

              <button
                type="submit"
                disabled={supSubmitting}
                className="w-full py-3 px-5 text-white text-sm font-bold rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                style={{ backgroundColor: accent }}
              >
                <Send className="w-4 h-4" />
                <span>{supSubmitting ? 'جاري إرسال الرسالة...' : c.supportBtnLabel}</span>
              </button>
            </form>
          </div>
        </section>
      );
    }

    // Facebook-style large scrollable teacher profile cards
    if (secId === 'teachers') {
      return (
        <section
          key="teachers"
          id="teachers"
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
        >
          {v.teachersHeader && (
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D5]">
              <div>
                <p className="text-xs font-medium mb-1" style={{ color: accent }}>
                  {numLabel}. {c.teachersKicker} · {appearance.brandName || 'نيو أكاديمي'}
                </p>
                <h2
                  className={`font-display ${sz.headingClass} font-bold`}
                  style={{ color: primary }}
                >
                  {c.teachersTitle}
                </h2>
              </div>
              <p className="text-xs text-[#64748B]">{c.teachersHint}</p>
            </div>
          )}

          <div className="mt-6 flex md:grid md:grid-cols-3 gap-5 overflow-x-auto pb-3 md:pb-0 snap-x snap-mandatory">
            {teachers.map((teacher) => (
              <div
                key={teacher.id}
                className={`min-w-[265px] w-[275px] md:w-auto shrink-0 snap-start bg-white border border-[#E5E0D5] ${outerRadiusClass} overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5 hover:border-[#C7BFA9]`}
              >
                <a
                  href={buildPortalUrl({ teacher: teacher.id })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-right cursor-pointer group focus:outline-none block"
                >
                  <div className="aspect-[4/3] w-full bg-[#F3F0EA] relative overflow-hidden">
                    {teacher.photoUrl ? (
                      <img
                        src={teacher.photoUrl}
                        alt={teacher.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div
                        className="w-full h-full flex flex-col items-center justify-center gap-2.5 p-6"
                        style={{
                          background: `linear-gradient(145deg, ${primary} 0%, #093029 65%, ${accent}33 100%)`,
                        }}
                      >
                        <div className="w-20 h-20 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-white">
                          <UserCircle2 className="w-11 h-11" style={{ color: '#F5D08A' }} />
                        </div>
                        <span className="text-xs font-medium text-white/80">
                          {appearance.brandName || 'نيو أكاديمي'}
                        </span>
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/45 to-transparent pointer-events-none" />
                  </div>

                  <div className="p-5 pb-3 space-y-1.5">
                    <h3 className="font-display text-xl font-bold" style={{ color: primary }}>
                      {teacher.name}
                    </h3>
                    <p className="text-sm font-semibold" style={{ color: accent }}>
                      معلم {teacher.subject}
                    </p>
                    {v.teacherCardBio && teacher.bio && (
                      <p className="text-xs text-[#4A5568] leading-relaxed line-clamp-2 pt-1">
                        {teacher.bio}
                      </p>
                    )}
                  </div>
                </a>

                {v.teacherCardButtons && (
                  <div className="px-5 pb-5 pt-3 border-t border-[#E5E0D5]/70 flex items-center gap-2">
                    <a
                      href={buildPortalUrl({ teacher: teacher.id })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 py-2 px-3 text-white text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-1"
                      style={{ backgroundColor: primary }}
                    >
                      <span>{c.teacherViewBtn}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => setSelectedTeacherModal(teacher)}
                      className="py-2 px-3.5 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer whitespace-nowrap"
                      style={{ color: primary }}
                    >
                      {c.teacherEnrollBtn}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      );
    }

    if (secId === 'why_academy') {
      if (!v.whyAcademyCards) return null;
      const featureCards = [
        {
          num: '01',
          title: c.why1Title,
          desc: c.why1Desc,
          colSpan: 'md:col-span-2',
          tone: 'dark-primary' as const,
        },
        {
          num: '02',
          title: c.why2Title,
          desc: c.why2Desc,
          colSpan: 'md:col-span-2',
          tone: 'dark-gradient' as const,
        },
        {
          num: '03',
          title: c.why3Title,
          desc: c.why3Desc,
          colSpan: 'md:col-span-2',
          tone: 'light' as const,
        },
        {
          num: '04',
          title: c.why4Title,
          desc: c.why4Desc,
          colSpan: 'md:col-span-3',
          tone: 'light-checklist' as const,
        },
        {
          num: '05',
          title: c.why5Title,
          desc: c.why5Desc,
          colSpan: 'md:col-span-3',
          tone: 'warm-accent' as const,
        },
      ];

      return (
        <section
          key="why_academy"
          id="why_academy"
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D5]">
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: accent }}>
                {numLabel}. {c.whyKicker}
              </p>
              <h2
                className={`font-display ${sz.headingClass} font-bold`}
                style={{ color: primary }}
              >
                {c.whyTitle}
              </h2>
            </div>
            <p className="text-xs text-[#64748B]">{c.whyHint}</p>
          </div>

          <div className={`mt-6 grid grid-cols-1 md:grid-cols-6 ${sz.gridGap}`}>
            {featureCards.map((card) => {
              const isDark = card.tone === 'dark-primary' || card.tone === 'dark-gradient';
              return (
                <div
                  key={card.num}
                  className={`${card.colSpan} ${outerRadiusClass} ${sz.cardPad} relative overflow-hidden flex flex-col justify-between gap-5 border transition-transform duration-200 hover:-translate-y-0.5`}
                  style={
                    card.tone === 'dark-primary'
                      ? { backgroundColor: primary, borderColor: primary, color: '#FFFFFF' }
                      : card.tone === 'dark-gradient'
                      ? {
                          background: `linear-gradient(140deg, ${primary} 0%, #145343 58%, ${accent}CC 100%)`,
                          borderColor: primary,
                          color: '#FFFFFF',
                        }
                      : card.tone === 'warm-accent'
                      ? {
                          backgroundColor: '#FAF7EF',
                          borderColor: `${accent}55`,
                          color: primary,
                        }
                      : {
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E5E0D5',
                          color: primary,
                        }
                  }
                >
                  <div className="flex items-start justify-between gap-4">
                    <span
                      className="font-mono text-4xl font-bold leading-none tabular-nums opacity-90"
                      style={{ color: isDark ? '#F5D08A' : accent }}
                    >
                      {card.num}
                    </span>

                    {card.tone === 'dark-primary' && (
                      <svg viewBox="0 0 40 40" className="w-9 h-9 shrink-0 opacity-85" aria-hidden="true">
                        <rect x="6" y="8" width="28" height="24" rx="4" fill="none" stroke="#F5D08A" strokeWidth="1.8" />
                        <path d="M12 16H28M12 22H22" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
                      </svg>
                    )}

                    {card.tone === 'dark-gradient' && (
                      <svg viewBox="0 0 44 40" className="w-10 h-9 shrink-0" aria-hidden="true">
                        <path d="M4 32L14 21L22 25L36 10" fill="none" stroke="#F5D08A" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="36" cy="10" r="3" fill="#F5D08A" />
                        <path d="M4 36H40" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                    )}

                    {card.tone === 'light' && (
                      <svg viewBox="0 0 40 40" className="w-9 h-9 shrink-0" aria-hidden="true">
                        <circle cx="20" cy="20" r="14" fill={primary} fillOpacity="0.06" stroke={accent} strokeWidth="1.8" />
                        <path d="M14 20L18.5 24.5L27 15.5" fill="none" stroke={primary} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}

                    {card.tone === 'light-checklist' && (
                      <svg viewBox="0 0 44 40" className="w-10 h-9 shrink-0" aria-hidden="true">
                        <rect x="8" y="4" width="28" height="32" rx="4" fill="#ECFDF5" stroke="#0D6E52" strokeWidth="1.8" />
                        <path d="M14 14L17 17L22 12M14 24L17 27L22 22" fill="none" stroke="#0D6E52" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M25 15H31M25 25H31" stroke="#0D6E52" strokeWidth="1.8" strokeLinecap="round" />
                      </svg>
                    )}

                    {card.tone === 'warm-accent' && (
                      <svg viewBox="0 0 42 40" className="w-10 h-9 shrink-0" aria-hidden="true">
                        <path d="M8 28L6 13L15 19L21 9L27 19L36 13L34 28H8Z" fill={accent} fillOpacity="0.16" stroke={accent} strokeWidth="2" strokeLinejoin="round" />
                        <path d="M9 32H33" stroke={primary} strokeWidth="2" strokeLinecap="round" />
                      </svg>
                    )}
                  </div>

                  <div>
                    <h3
                      className="font-display text-xl font-bold leading-snug"
                      style={{ color: isDark ? '#FFFFFF' : primary }}
                    >
                      {card.title}
                    </h3>
                    <p
                      className={`mt-2 text-sm leading-relaxed ${
                        isDark ? 'text-white/85' : 'text-[#4A5568]'
                      }`}
                    >
                      {card.desc}
                    </p>
                  </div>

                  {card.tone === 'light-checklist' && (
                    <div className="pt-3 border-t border-[#E5E0D5] grid grid-cols-3 gap-2 text-[11px] font-semibold text-[#0D6E52]">
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>الحضور والاعتذار</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>الواجب والمصاريف</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>تنبيه واتساب</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    if (secId === 'honors') {
      const tierPriority: Record<string, number> = { ماسي: 0, ذهبي: 1, فضي: 2 };
      const scopedByGrade =
        honorsScope === 'grade' && selectedGrade && selectedGrade !== 'الكل'
          ? honors.filter((h) => matchesGradeFilter(h.gradeLevel, selectedGrade))
          : honors;
      const scopedHonors =
        honorsTeacherFilter === 'الكل'
          ? scopedByGrade
          : scopedByGrade.filter((h) => h.teacherId === honorsTeacherFilter);

      const teachersWithHonors = teachers.filter((t) =>
        honors.some((h) => h.teacherId === t.id)
      );

      const sortedHonors = [...scopedHonors].sort((a, b) => {
        const pa = a.tier ? tierPriority[a.tier] ?? 3 : 3;
        const pb = b.tier ? tierPriority[b.tier] ?? 3 : 3;
        if (pa !== pb) return pa - pb;
        return (b.scorePercent || 0) - (a.scorePercent || 0);
      });

      const diamondCount = scopedHonors.filter((h) => h.tier === 'ماسي').length;
      const goldCount = scopedHonors.filter((h) => h.tier === 'ذهبي').length;
      const silverCount = scopedHonors.filter((h) => h.tier === 'فضي').length;

      return (
        <section
          key="honors"
          id="honors"
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
        >
          {v.honorsHeader && (
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D5]">
              <div>
                <p className="text-xs font-medium mb-1" style={{ color: accent }}>
                  {numLabel}. {c.honorsKicker}
                </p>
                <h2
                  className={`font-display ${sz.headingClass} font-bold`}
                  style={{ color: primary }}
                >
                  {c.honorsTitle}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {teachersWithHonors.length > 0 && (
                  <select
                    value={honorsTeacherFilter}
                    onChange={(e) => setHonorsTeacherFilter(e.target.value)}
                    aria-label="تصفية التكريمات حسب المعلم"
                    className="px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-xl text-xs font-semibold"
                    style={{ color: primary }}
                  >
                    <option value="الكل">كل المعلمين والمواد</option>
                    {teachersWithHonors.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.subject})
                      </option>
                    ))}
                  </select>
                )}

                {selectedGrade && selectedGrade !== 'الكل' ? (
                  <div className="flex items-center gap-1 p-1 bg-[#F3F0EA] rounded-xl w-fit">
                    <button
                      type="button"
                      onClick={() => setHonorsScope('all')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap transition-colors ${
                        honorsScope === 'all' ? 'bg-white shadow-xs' : 'text-[#4A5568]'
                      }`}
                      style={honorsScope === 'all' ? { color: primary } : undefined}
                    >
                      كل الصفوف
                    </button>
                    <button
                      type="button"
                      onClick={() => setHonorsScope('grade')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap transition-colors ${
                        honorsScope === 'grade' ? 'bg-white shadow-xs' : 'text-[#4A5568]'
                      }`}
                      style={honorsScope === 'grade' ? { color: primary } : undefined}
                    >
                      {selectedGrade} فقط
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B]">{c.honorsSubtitle}</p>
                )}
              </div>
            </div>
          )}

          {v.honorsTierStrip && scopedHonors.length > 0 && (diamondCount > 0 || goldCount > 0 || silverCount > 0) && (
            <div
              className={`mt-5 grid grid-cols-3 bg-white border border-[#E5E0D5] ${cardRadiusClass} divide-x divide-x-reverse divide-[#E5E0D5]`}
            >
              <div className="px-4 py-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B3B32]">
                  <Crown className="w-4 h-4 text-[#0D6E52]" />
                  <span>الفئة الماسية</span>
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-[#0B3B32]">
                  {diamondCount}
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8A641E]">
                  <Award className="w-4 h-4 text-[#B8860B]" />
                  <span>الفئة الذهبية</span>
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-[#8A641E]">
                  {goldCount}
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#475569]">
                  <Star className="w-4 h-4 text-[#64748B]" />
                  <span>الفئة الفضية</span>
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-[#475569]">
                  {silverCount}
                </span>
              </div>
            </div>
          )}

          <div className={`mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 ${sz.gridGap}`}>
            {sortedHonors.length === 0 ? (
              <div
                className={`md:col-span-2 lg:col-span-3 bg-white border border-[#E5E0D5] ${cardRadiusClass} p-10 text-center`}
              >
                <div className={`${iconBox.className} mx-auto mb-3`} style={iconBox.style}>
                  <Award className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                  لوحة الشرف قيد التحديث
                </h3>
                <p className="mt-1 text-sm text-[#64748B]">
                  تظهر هنا أسماء الطلاب المكرمين والمتميزين في الاختبارات والالتزام ليشاهدها الجميع.
                </p>
              </div>
            ) : (
              sortedHonors.map((honor) => {
                const isDiamond = honor.tier === 'ماسي';
                const isGold = honor.tier === 'ذهبي';
                const tierColor = isDiamond
                  ? '#0D6E52'
                  : isGold
                  ? accent
                  : '#475569';
                const honorTeacher = honor.teacherId
                  ? teachers.find((t) => t.id === honor.teacherId)
                  : undefined;
                return (
                  <div
                    key={honor.id}
                    className={`bg-white border ${cardRadiusClass} ${sz.cardPad} flex flex-col justify-between gap-4 transition-colors`}
                    style={{
                      borderColor: isDiamond
                        ? '#0D6E5266'
                        : isGold
                        ? `${accent}66`
                        : '#E5E0D5',
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#64748B] mb-3 pb-2.5 border-b border-[#E5E0D5]/70">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold" style={{ color: tierColor }}>
                          <span>{honor.tier ? `الفئة ال${honor.tier}ة` : 'لوحة التميز'}</span>
                          <span aria-hidden="true" className="text-[#CBD5E1]">
                            ·
                          </span>
                          <span className="text-[#4A5568]">{honor.gradeLevel}</span>
                          {honorTeacher && (
                            <>
                              <span aria-hidden="true" className="text-[#CBD5E1]">
                                ·
                              </span>
                              <span className="text-[#8A641E]">
                                {honorTeacher.name} ({honorTeacher.subject})
                              </span>
                            </>
                          )}
                        </div>
                        <span className="font-mono tabular-nums shrink-0">{honor.dateLabel}</span>
                      </div>

                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5">{renderHonorTierEmblem(honor.tier)}</div>
                          <div>
                            <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                              {honor.honoreeName}
                            </h3>
                            <p className="text-sm font-semibold text-[#0D6E52] mt-0.5">
                              {honor.title}
                            </p>
                          </div>
                        </div>

                        {typeof honor.scorePercent === 'number' && (
                          <div className="text-left shrink-0">
                            <span
                              className="font-mono text-xl font-bold tabular-nums"
                              style={{ color: tierColor }}
                            >
                              {honor.scorePercent}%
                            </span>
                          </div>
                        )}
                      </div>

                      {honor.description && (
                        <p className="mt-3 text-sm text-[#4A5568] leading-relaxed">
                          {honor.description}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      );
    }

    if (secId === 'schedules') {
      return (
        <section
          key="schedules"
          id="schedule"
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D5]">
            <div>
              <p className="text-xs font-medium mb-1" style={{ color: accent }}>
                {numLabel}. جداول منظمة لكل صف دراسي ولكل مادة
                {filterByMySubjects && registeredSubjects.length > 0
                  ? ` · موادي المسجلة (${registeredSubjects.join('، ')})`
                  : selectedGrade && selectedGrade !== 'الكل'
                  ? ` · ${selectedGrade}`
                  : ''}
              </p>
              <h2
                className={`font-display ${sz.headingClass} font-bold`}
                style={{ color: primary }}
              >
                جدول الحصص الدراسية حسب الصف والمادة
              </h2>
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-[#64748B] absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={scheduleSearch}
                onChange={(e) => setScheduleSearch(e.target.value)}
                placeholder="ابحث بالمادة أو المعلم أو الصف..."
                className="w-full pr-10 pl-4 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm focus:outline-none"
                style={{ color: primary }}
              />
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-1.5 p-1.5 bg-[#F3F0EA] rounded-xl w-fit max-w-full overflow-x-auto">
            {['الكل', ...DAYS_OF_WEEK].map((day) => (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(day)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedDay === day ? 'bg-white shadow-xs' : 'text-[#4A5568]'
                }`}
                style={selectedDay === day ? { color: primary } : undefined}
              >
                {day}
              </button>
            ))}
          </div>

          <div className="mt-6 space-y-6">
            {loading ? (
              <div className={`bg-white border border-[#E5E0D5] ${cardRadiusClass} p-8 space-y-4`}>
                <div className="h-10 bg-[#F3F0EA] rounded animate-pulse" />
                <div className="h-10 bg-[#F3F0EA] rounded animate-pulse" />
              </div>
            ) : organizedSchedulesByGrade.length === 0 ? (
              <div
                className={`bg-white border border-[#E5E0D5] ${cardRadiusClass} p-12 text-center`}
              >
                <div className={`${iconBox.className} mx-auto mb-3`} style={iconBox.style}>
                  <Calendar className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                  لا توجد حصص مطابقة حالياً
                </h3>
                <p className="mt-1 text-sm text-[#64748B]">
                  اختر صفاً دراسياً آخر من الأعلى أو بدّل ليوم آخر من الأسبوع.
                </p>
              </div>
            ) : (
              organizedSchedulesByGrade.map((gradeBucket) => {
                const totalSessionsInGrade = gradeBucket.subjects.reduce(
                  (sum, s) => sum + s.items.length,
                  0
                );
                const gradeAnnCount = announcements.filter((a) =>
                  matchesGradeFilter(a.gradeLevel, gradeBucket.gradeLabel)
                ).length;
                const gradeAccCount = accomplishments.filter((a) =>
                  matchesGradeFilter(a.gradeLevel, gradeBucket.gradeLabel)
                ).length;

                return (
                  <div
                    key={gradeBucket.gradeLabel}
                    className={`bg-white border border-[#E5E0D5] ${outerRadiusClass} overflow-hidden`}
                  >
                    {/* Dedicated Grade Header Container */}
                    <div
                      className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E0D5]"
                      style={{ backgroundColor: '#FAF8F5' }}
                    >
                      <div className="flex items-center gap-3">
                        <div className={iconBox.className} style={iconBox.style}>
                          <GraduationCap className="w-5 h-5" />
                        </div>
                        <div>
                          <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                            {gradeBucket.gradeLabel}
                          </h3>
                          <p className="text-xs text-[#64748B]">
                            {gradeBucket.subjects.length} مواد ·{' '}
                            <span className="font-mono tabular-nums">{totalSessionsInGrade}</span>{' '}
                            مجموعات أسبوعية
                            {gradeAccCount > 0 && ` · ${gradeAccCount} إنجازات منهج`}
                            {gradeAnnCount > 0 && ` · ${gradeAnnCount} تنبيهات`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-xs font-semibold">
                        <a
                          href="#announcements"
                          className="hover:underline"
                          style={{ color: primary }}
                        >
                          تنبيهات الصف
                        </a>
                        <span aria-hidden="true" className="text-[#CBD5E1]">
                          ·
                        </span>
                        <a
                          href="#accomplishments"
                          className="hover:underline"
                          style={{ color: accent }}
                        >
                          إنجازات المنهج
                        </a>
                      </div>
                    </div>

                    {/* Sub-grouped strictly by Subject & Teacher */}
                    <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                      {gradeBucket.subjects.map((subGroup) => {
                        const matchedTeacher = teachers.find(
                          (t) =>
                            t.name === subGroup.instructorLabel ||
                            matchesSubjectFilter(subGroup.subjectLabel, t.subject)
                        );
                        return (
                          <div
                            key={`${gradeBucket.gradeLabel}_${subGroup.subjectLabel}_${subGroup.instructorLabel}`}
                            className={`border border-[#E5E0D5] ${cardRadiusClass} p-4 bg-[#FCFBF8] flex flex-col justify-between gap-3`}
                          >
                            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#E5E0D5]">
                              <div>
                                <h4
                                  className="font-display text-base font-bold"
                                  style={{ color: primary }}
                                >
                                  {subGroup.subjectLabel}
                                </h4>
                                <p className="text-xs font-semibold" style={{ color: accent }}>
                                  {subGroup.instructorLabel}
                                </p>
                              </div>
                              {matchedTeacher && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    startEnrollmentWithTeacher(
                                      matchedTeacher,
                                      gradeBucket.gradeLabel
                                    )
                                  }
                                  className="px-3 py-1 bg-white border border-[#D8D1C4] text-[11px] font-semibold rounded-md hover:bg-[#F3F0EA] cursor-pointer whitespace-nowrap"
                                  style={{ color: primary }}
                                >
                                  سجّل بالمادة
                                </button>
                              )}
                            </div>

                            <div className="divide-y divide-[#E5E0D5]/70">
                              {subGroup.items.map((item) => (
                                <div
                                  key={item.id}
                                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs"
                                >
                                  <div>
                                    <p className="font-bold" style={{ color: primary }}>
                                      {item.groupName}
                                    </p>
                                    <p className="text-[#64748B]">
                                      {item.location}
                                      {item.notes ? ` · ${item.notes}` : ''}
                                    </p>
                                  </div>
                                  <div className="text-left font-mono font-semibold tabular-nums shrink-0 text-[#0D6E52]">
                                    <div>{item.dayOfWeek}</div>
                                    <div>{item.timeSlot}</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      );
    }

    if (secId === 'accomplishments') {
      return (
        <section
          key="accomplishments"
          id="accomplishments"
          className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div
              className={`lg:col-span-4 bg-white border border-[#E5E0D5] ${cardRadiusClass} overflow-hidden`}
            >
              {appearance.showAccomplishImage && (
                <div className="aspect-[4/3] bg-[#F3F0EA] relative">
                  {!accomplishImgFailed ? (
                    <img
                      src={accomplishImageSrc}
                      alt="إنجازات المنهج في نيو أكاديمي"
                      referrerPolicy="no-referrer"
                      onError={() => setAccomplishImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <CheckCircle2 className="w-10 h-10" style={{ color: accent }} />
                    </div>
                  )}
                </div>
              )}
              <div className={sz.cardPad}>
                <p className="text-xs font-medium mb-1" style={{ color: accent }}>
                  {numLabel}. سجل التقدم الدراسي
                  {selectedGrade && selectedGrade !== 'الكل' ? ` · ${selectedGrade}` : ''}
                </p>
                <h2
                  className={`font-display ${sz.headingClass} font-bold`}
                  style={{ color: primary }}
                >
                  ما أنجزناه معاً
                </h2>
                <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
                  متابعة دقيقة للوحدات التي تم شرحها ومراجعتها في المنهج الدراسي الخاص بصفك وموادك.
                </p>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              {loading ? (
                <div
                  className={`bg-white border border-[#E5E0D5] ${cardRadiusClass} p-8 space-y-4`}
                >
                  <div className="h-16 bg-[#F3F0EA] rounded animate-pulse" />
                </div>
              ) : gradeAccomplishments.length === 0 ? (
                <div
                  className={`bg-white border border-[#E5E0D5] ${cardRadiusClass} p-12 text-center`}
                >
                  <div className={`${iconBox.className} mx-auto mb-3`} style={iconBox.style}>
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                    لم تُنشر إنجازات مطابقة بعد
                  </h3>
                  <p className="mt-1 text-sm text-[#64748B]">
                    سيتم تحديث هذا القسم أولاً بأول مع كل وحدة ومراجعة ينتهي منها الطلاب.
                  </p>
                </div>
              ) : (
                gradeAccomplishments.map((item) => (
                  <div
                    key={item.id}
                    className={`bg-white border border-[#E5E0D5] ${cardRadiusClass} ${sz.cardPad} transition-colors hover:border-[#C7BFA9]`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] mb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold" style={{ color: accent }}>
                          {item.subjectOrTrack}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.gradeLevel || 'جميع الصفوف'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{item.dateLabel}</span>
                      </div>
                      <span className="font-mono font-semibold text-[#0D6E52] tabular-nums">
                        تم إنجاز {item.progressPercent}%
                      </span>
                    </div>

                    <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                      {item.title}
                    </h3>
                    <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
                      {item.description}
                    </p>

                    <div className="mt-4 h-2 w-full bg-[#F3F0EA] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#0D6E52] rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.max(0, item.progressPercent))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      );
    }

    // "حاجات تهمك" (Educational Tips, Awareness Campaigns, Courses & Videos)
    const primaryHelpfulCategories = [
      'نصائح وإرشادات',
      'فيديو توعوي',
      'دورة وحملة توعية',
      'معلومة تهمك',
    ];
    const usedLegacyCategories = ANNOUNCEMENT_CATEGORIES.filter(
      (cat) =>
        !primaryHelpfulCategories.includes(cat) &&
        gradeAnnouncements.some((a) => a.category === cat)
    );
    const filterCategories = ['الكل', ...primaryHelpfulCategories, ...usedLegacyCategories];

    return (
      <section
        key="announcements"
        id="announcements"
        className={`max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${sectionGapClass}`}
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D5]">
          <div>
            <p className="text-xs font-medium mb-1" style={{ color: accent }}>
              {numLabel}. {c.announcementsKicker}
              {selectedGrade && selectedGrade !== 'الكل' ? ` · ${selectedGrade}` : ''}
            </p>
            <h2
              className={`font-display ${sz.headingClass} font-bold`}
              style={{ color: primary }}
            >
              {c.announcementsTitle}
            </h2>
            <p className="text-xs text-[#64748B] mt-1">{c.announcementsHint}</p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#F3F0EA] rounded-xl">
            {filterCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedCategory === cat ? 'bg-white shadow-xs' : 'text-[#4A5568]'
                }`}
                style={selectedCategory === cat ? { color: primary } : undefined}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className={`mt-6 grid grid-cols-1 md:grid-cols-2 ${sz.gridGap}`}>
          {loading ? (
            <div
              className={`bg-white border border-[#E5E0D5] ${cardRadiusClass} p-8 h-40 animate-pulse`}
            />
          ) : sortedAnnouncements.length === 0 ? (
            <div
              className={`md:col-span-2 bg-white border border-[#E5E0D5] ${cardRadiusClass} p-12 text-center`}
            >
              <div className={`${iconBox.className} mx-auto mb-3`} style={iconBox.style}>
                <Megaphone className="w-5 h-5" />
              </div>
              <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                لا توجد منشورات في «{c.announcementsTitle}» حالياً
              </h3>
              <p className="mt-1 text-sm text-[#64748B]">
                تظهر هنا النصائح التربوية، الفيديوهات المفيدة، والدورات والحملات الدورية للطلاب وأولياء الأمور.
              </p>
            </div>
          ) : (
            sortedAnnouncements.map((ann) => {
              const youtubeEmbed = getYouTubeEmbedUrl(ann.mediaUrl);
              return (
                <article
                  key={ann.id}
                  className={`bg-white border ${cardRadiusClass} ${sz.cardPad} transition-colors flex flex-col justify-between gap-4`}
                  style={{ borderColor: ann.isPinned ? accent : '#E5E0D5' }}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-[#64748B] mb-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold" style={{ color: primary }}>
                          {ann.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{ann.gradeLevel || 'عام للجميع'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{ann.dateLabel}</span>
                      </div>
                      {ann.isPinned && (
                        <span
                          className="inline-flex items-center gap-1 font-semibold"
                          style={{ color: accent }}
                        >
                          <Pin className="w-3.5 h-3.5" />
                          <span>مميز</span>
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-xl font-bold" style={{ color: primary }}>
                      {ann.title}
                    </h3>
                    <p className="mt-3 text-sm text-[#334155] leading-relaxed whitespace-pre-line">
                      {ann.body}
                    </p>
                  </div>

                  {youtubeEmbed ? (
                    <div className="aspect-video w-full rounded-xl overflow-hidden border border-[#E5E0D5] bg-black">
                      <iframe
                        src={youtubeEmbed}
                        title={ann.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        className="w-full h-full border-0"
                      />
                    </div>
                  ) : ann.mediaUrl ? (
                    <div className="pt-3 border-t border-[#E5E0D5]">
                      <a
                        href={ann.mediaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold text-white hover:opacity-90"
                        style={{ backgroundColor: primary }}
                      >
                        <Video className="w-3.5 h-3.5 text-[#F5D08A]" />
                        <span>فتح الفيديو أو الرابط المرفق</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ) : null}
                </article>
              );
            })
          )}
        </div>
      </section>
    );
  };

  // Dedicated Mobile-Friendly Sub-Pages Renderer ('subject' or 'teacher')
  const renderSubPageView = () => {
    const matchedTabFromState = subjectTabs.find((t) => t.id === activeSubjectTabId) || null;
    const directTeacher =
      teachers.find((t) => t.id === activeSubjectTeacherId) || null;

    const effectiveTab: SubjectTab | null =
      matchedTabFromState ||
      (directTeacher
        ? {
            id: `virtual_${directTeacher.id}`,
            subjectName: directTeacher.subject,
            title: directTeacher.subject,
            subtitle: `صفحة المعلم ${directTeacher.name}`,
            teacherId: directTeacher.id,
            teacherName: directTeacher.name,
            showExamNotice: false,
            showInHome: true,
            displayOrder: 1,
            ownerId: '',
          }
        : subjectTabs[0] || null);

    if (!effectiveTab) {
      return (
        <section className="max-w-4xl mx-auto px-4 sm:px-6 py-12 text-center space-y-4">
          <p className="text-sm text-[#64748B]">لم يتم العثور على هذه المادة.</p>
          <a
            href={buildPortalUrl({})}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-2.5 text-white text-xs font-bold rounded-lg cursor-pointer"
            style={{ backgroundColor: primary }}
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للرئيسية</span>
          </a>
        </section>
      );
    }

    const matchedTeachers = teachers.filter(
      (t) =>
        (effectiveTab.teacherId && t.id === effectiveTab.teacherId) ||
        matchesSubjectFilter(t.subject, effectiveTab.subjectName)
    );

    const tabTeachers: TeacherProfile[] =
      matchedTeachers.length > 0
        ? matchedTeachers
        : [
            {
              id: effectiveTab.teacherId || effectiveTab.id,
              name: effectiveTab.teacherName || `معلم مادة ${effectiveTab.subjectName}`,
              subject: effectiveTab.subjectName,
              title: `معلم ${effectiveTab.subjectName}`,
              bio: effectiveTab.subtitle || `متابعة شاملة لمادة ${effectiveTab.subjectName}.`,
              photoUrl: '',
              isVisible: true,
              displayOrder: 1,
            },
          ];

    const selectedTeacher =
      directTeacher ||
      tabTeachers.find((t) => t.id === activeSubjectTeacherId) ||
      tabTeachers[0];

    // 1. DEDICATED SUBJECT PAGE (Lists Subject Teachers)
    if (portalView === 'subject') {
      const imgFailed = Boolean(failedTabImageIds[effectiveTab.id]);
      return (
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-16 space-y-6">
          {/* Top Navigation Bar & Breadcrumb */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E5E0D5] rounded-xl px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <a
                href={buildPortalUrl({})}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-bold hover:underline cursor-pointer"
                style={{ color: primary }}
              >
                <ArrowRight className="w-4 h-4" />
                <span>الرئيسية</span>
              </a>
              <ChevronLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
              <span className="font-bold" style={{ color: accent }}>
                مادة {effectiveTab.title}
              </span>
            </div>
            <button
              type="button"
              onClick={() => openSupportWithContext(effectiveTab.subjectName, undefined, true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold cursor-pointer hover:bg-[#F3F0EA]"
              style={{ color: primary }}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>استفسر عن المادة</span>
            </button>
          </div>

          {/* Subject Header Banner */}
          <div
            className={`${outerRadiusClass} overflow-hidden border border-[#E5E0D5] bg-white grid grid-cols-1 md:grid-cols-12`}
          >
            <div className="md:col-span-5 aspect-[16/10] md:aspect-auto bg-[#F3F0EA] relative min-h-[180px]">
              {effectiveTab.imageUrl && !imgFailed ? (
                <img
                  src={effectiveTab.imageUrl}
                  alt={effectiveTab.title}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedTabImageIds((prev) => ({ ...prev, [effectiveTab.id]: true }))
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className="w-full h-full flex flex-col items-center justify-center gap-2 p-6 text-white"
                  style={{
                    background: `linear-gradient(135deg, ${primary} 0%, #093029 65%, ${accent}BB 100%)`,
                  }}
                >
                  <BookOpen className="w-10 h-10 text-[#F5D08A]" />
                  <span className="font-display text-lg font-bold">{effectiveTab.subjectName}</span>
                </div>
              )}
            </div>
            <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-2.5">
              <p className="text-xs font-bold" style={{ color: accent }}>
                صفحة المادة · {effectiveTab.subjectName}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: primary }}>
                {effectiveTab.title}
              </h1>
              <p className="text-sm text-[#4A5568] leading-relaxed">
                {effectiveTab.subtitle ||
                  `اختر المعلم أدناه للدخول إلى صفحته المستقلة واختيار سنتك الدراسية لعرض المواعيد والخطط والملفات والأوائل.`}
              </p>
            </div>
          </div>

          {/* Teachers Teaching This Subject */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold" style={{ color: primary }}>
                  مدرسو مادة {effectiveTab.subjectName}
                </h2>
                <p className="text-xs text-[#64748B]">
                  اضغط على المعلم للدخول إلى صفحته الخاصة واختيار السنة الدراسية
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-[#64748B] tabular-nums">
                {tabTeachers.length} معلم
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {tabTeachers.map((t) => (
                <a
                  key={t.id}
                  href={buildPortalUrl({ subject: effectiveTab.id, teacher: t.id })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`text-right bg-white p-5 ${outerRadiusClass} border-2 border-[#E5E0D5] hover:border-[#0B3B32] transition-all hover:-translate-y-0.5 hover:shadow-sm cursor-pointer flex items-center gap-4`}
                >
                  {t.photoUrl ? (
                    <img
                      src={t.photoUrl}
                      alt={t.name}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-2xl object-cover shrink-0 border border-[#E5E0D5]"
                    />
                  ) : (
                    <div
                      className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0 text-white"
                      style={{ backgroundColor: primary }}
                    >
                      <UserCircle2 className="w-8 h-8 text-[#F5D08A]" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <h3 className="font-display text-lg font-bold truncate" style={{ color: primary }}>
                      {t.name}
                    </h3>
                    <p className="text-xs font-semibold" style={{ color: accent }}>
                      {t.title || `معلم ${t.subject}`}
                    </p>
                    {t.bio && (
                      <p className="text-xs text-[#64748B] line-clamp-2 mt-1">{t.bio}</p>
                    )}
                    <p className="mt-2 text-xs font-bold inline-flex items-center gap-1" style={{ color: primary }}>
                      <span>دخول صفحة المعلم</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </p>
                  </div>
                </a>
              ))}
            </div>
          </div>
        </section>
      );
    }

    // 2. DEDICATED TEACHER PAGE (Banner -> Mobile-Friendly Academic Years -> Scoped Details)
    const subjectLabel = selectedTeacher.subject || effectiveTab.subjectName;
    const belongsToTeacher = (
      itemTeacherId: string | undefined,
      subjectField: string | undefined,
      secondaryField?: string
    ) => {
      if (itemTeacherId && itemTeacherId.trim()) {
        return itemTeacherId === selectedTeacher.id;
      }
      const subjectMatch =
        matchesSubjectFilter(subjectField, subjectLabel) ||
        matchesSubjectFilter(secondaryField, subjectLabel);
      if (!subjectMatch) return false;
      if (tabTeachers.length <= 1) return true;
      return (
        (subjectField && subjectField.includes(selectedTeacher.name)) ||
        (secondaryField && secondaryField.includes(selectedTeacher.name)) ||
        false
      );
    };

    const teacherAllSchedules = schedules
      .filter((s) => belongsToTeacher(s.teacherId, s.title, s.instructor))
      .sort((a, b) => getDayOrderIndex(a.dayOfWeek) - getDayOrderIndex(b.dayOfWeek));
    const teacherAllSummaries = summaries.filter((sum) =>
      belongsToTeacher(sum.teacherId, sum.subject, sum.title)
    );
    const teacherAllAccomplishments = accomplishments.filter((acc) =>
      belongsToTeacher(acc.teacherId, acc.subjectOrTrack, acc.title)
    );
    const teacherAllHonors = honors.filter((hon) =>
      belongsToTeacher(hon.teacherId, hon.title, hon.description)
    );
    const teacherAllExams = announcements.filter(
      (ann) =>
        ann.category === 'موعد امتحان' &&
        belongsToTeacher(ann.teacherId, ann.title, ann.body)
    );
    const teacherAllCustomTabs = teacherPageTabs.filter(
      (pt) =>
        pt.isVisible &&
        pt.teacherId === selectedTeacher.id &&
        pt.title !== '__METHODOLOGY_CONFIG__' &&
        pt.gradeLevel !== '__SYSTEM__'
    );

    const gradeStats = GRADE_LEVELS.map((grade) => {
      const accCount = teacherAllAccomplishments.filter((a) =>
        matchesGradeFilter(a.gradeLevel, grade)
      ).length;
      const schCount = teacherAllSchedules.filter((s) =>
        matchesGradeFilter(s.gradeLevel, grade)
      ).length;
      const sumCount = teacherAllSummaries.filter((s) =>
        matchesGradeFilter(s.gradeLevel, grade)
      ).length;
      const honCount = teacherAllHonors.filter((h) =>
        matchesGradeFilter(h.gradeLevel, grade)
      ).length;
      const tabCount = teacherAllCustomTabs.filter(
        (pt) => pt.gradeLevel === 'الكل' || matchesGradeFilter(pt.gradeLevel, grade)
      ).length;
      return {
        grade,
        accCount,
        schCount,
        sumCount,
        honCount,
        tabCount,
        total: accCount + schCount + sumCount + honCount + tabCount,
      };
    });

    const activeGrades = gradeStats.filter((g) => g.total > 0);
    const visibleGradeCards = showAllGradeCards
      ? gradeStats
      : activeGrades.length > 0
      ? activeGrades
      : gradeStats;

    const resolvedGrade = activeTeacherGrade;
    const gradeMatch = (itemGrade?: string) =>
      resolvedGrade === 'الكل' || matchesGradeFilter(itemGrade, resolvedGrade);

    const gradeSchedules = resolvedGrade
      ? teacherAllSchedules.filter((s) => gradeMatch(s.gradeLevel))
      : [];
    const gradeSummaries = resolvedGrade
      ? teacherAllSummaries.filter((s) => gradeMatch(s.gradeLevel))
      : [];
    const gradeAccomplishments = resolvedGrade
      ? teacherAllAccomplishments.filter((a) => gradeMatch(a.gradeLevel))
      : [];
    const gradeHonors = resolvedGrade
      ? teacherAllHonors.filter((h) => gradeMatch(h.gradeLevel))
      : [];
    const gradeExams = resolvedGrade
      ? teacherAllExams.filter((e) => gradeMatch(e.gradeLevel))
      : [];
    const gradePageTabs = resolvedGrade
      ? teacherAllCustomTabs.filter((pt) => pt.gradeLevel === 'الكل' || gradeMatch(pt.gradeLevel))
      : [];
    const gradeMonthTabs = gradePageTabs.filter((pt) => pt.tabKind === 'month');
    const gradeCustomOnlyTabs = gradePageTabs.filter((pt) => pt.tabKind === 'custom');

    // Collect and sort unique academic months for the selected grade
    const monthSet = new Set<string>();
    gradeMonthTabs.forEach((mt) => {
      monthSet.add(resolveArabicMonthLabel(mt.monthLabel || mt.title));
    });
    gradeAccomplishments.forEach((a) => {
      monthSet.add(resolveArabicMonthLabel(a.monthLabel, a.dateLabel));
    });
    gradeSummaries.forEach((s) => {
      monthSet.add(resolveArabicMonthLabel(s.monthLabel, s.dateLabel));
    });
    gradeExams.forEach((e) => {
      monthSet.add(resolveArabicMonthLabel(e.monthLabel, e.dateLabel));
    });

    const sortedMonths = Array.from(monthSet).sort(
      (a, b) => getAcademicMonthOrderIndex(a) - getAcademicMonthOrderIndex(b)
    );
    const selectedMonth =
      activeTeacherMonth && sortedMonths.includes(activeTeacherMonth)
        ? activeTeacherMonth
        : sortedMonths[0] || '';

    const hiddenBuiltInSet = new Set<TeacherBuiltInTabId>(
      selectedTeacher.hiddenBuiltInTabs || []
    );

    const visibleTabs: { id: string; label: string; kind: 'builtin' | 'custom'; customTab?: TeacherPageTab }[] = [];
    if (!hiddenBuiltInSet.has('schedules') && v.subjectTabsSchedules) {
      visibleTabs.push({
        id: 'schedules',
        label: `مواعيد الحصص (${gradeSchedules.length})`,
        kind: 'builtin',
      });
    }
    if (!hiddenBuiltInSet.has('months')) {
      visibleTabs.push({
        id: 'months',
        label: sortedMonths.length > 0 ? `الشهور والمحتوى (${sortedMonths.length})` : 'الشهور والمحتوى',
        kind: 'builtin',
      });
    }
    if (!hiddenBuiltInSet.has('summaries') && v.subjectTabsSummaries) {
      visibleTabs.push({
        id: 'summaries',
        label: `كل الملفات والملازم (${gradeSummaries.length})`,
        kind: 'builtin',
      });
    }
    if (!hiddenBuiltInSet.has('exams_honors') && (v.subjectTabsExams || v.subjectTabsHonors)) {
      visibleTabs.push({
        id: 'exams_honors',
        label: `الامتحان الشامل والأوائل (${gradeHonors.length})`,
        kind: 'builtin',
      });
    }
    gradeCustomOnlyTabs.forEach((ct) => {
      visibleTabs.push({
        id: `custom:${ct.id}`,
        label: ct.title,
        kind: 'custom',
        customTab: ct,
      });
    });

    const activeWorkspaceTabId = visibleTabs.some((t) => t.id === teacherInnerView)
      ? teacherInnerView
      : visibleTabs[0]?.id || 'schedules';

    const selectedMonthCustomHubs = selectedMonth
      ? gradeMonthTabs.filter(
          (mt) => resolveArabicMonthLabel(mt.monthLabel || mt.title) === selectedMonth
        )
      : [];
    const selectedMonthAccomplishments = selectedMonth
      ? gradeAccomplishments.filter(
          (a) => resolveArabicMonthLabel(a.monthLabel, a.dateLabel) === selectedMonth
        )
      : [];
    const selectedMonthCompleted = selectedMonthAccomplishments.filter(
      (a) => a.progressPercent >= 100
    );
    const selectedMonthRemaining = selectedMonthAccomplishments.filter(
      (a) => a.progressPercent < 100
    );
    const selectedMonthSummaries = selectedMonth
      ? gradeSummaries.filter(
          (s) => resolveArabicMonthLabel(s.monthLabel, s.dateLabel) === selectedMonth
        )
      : [];
    const selectedMonthExams = selectedMonth
      ? gradeExams.filter(
          (e) => resolveArabicMonthLabel(e.monthLabel, e.dateLabel) === selectedMonth
        )
      : [];

    const filteredLibrarySummaries =
      summaryMonthFilter === 'الكل'
        ? gradeSummaries
        : gradeSummaries.filter(
            (s) => resolveArabicMonthLabel(s.monthLabel, s.dateLabel) === summaryMonthFilter
          );

    const activeCustomTabObj =
      activeWorkspaceTabId.startsWith('custom:')
        ? gradeCustomOnlyTabs.find((ct) => `custom:${ct.id}` === activeWorkspaceTabId) || null
        : null;

    const hasRealSubjectTab = subjectTabs.some((t) => t.id === effectiveTab.id);

    return (
      <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-16 space-y-6">
        {/* Top Mobile-Friendly Back & Breadcrumb Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#E5E0D5] rounded-xl px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <a
              href={buildPortalUrl({})}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold hover:underline cursor-pointer"
              style={{ color: primary }}
            >
              <ArrowRight className="w-4 h-4" />
              <span>الرئيسية</span>
            </a>
            {hasRealSubjectTab && (
              <>
                <ChevronLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
                <a
                  href={buildPortalUrl({ subject: effectiveTab.id })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold hover:underline cursor-pointer"
                  style={{ color: accent }}
                >
                  {effectiveTab.title}
                </a>
              </>
            )}
            <ChevronLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
            <span className="font-bold text-[#0F1E2E]">{selectedTeacher.name}</span>
          </div>

          {resolvedGrade && (
            <a
              href={buildPortalUrl({
                subject: hasRealSubjectTab ? effectiveTab.id : undefined,
                teacher: selectedTeacher.id,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-bold cursor-pointer hover:bg-[#F3F0EA]"
              style={{ color: primary }}
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>تغيير السنة الدراسية</span>
            </a>
          )}
        </div>

        {/* Dedicated Teacher Banner */}
        <div
          className="p-5 sm:p-7 rounded-2xl text-white flex flex-col lg:flex-row lg:items-center justify-between gap-5 shadow-sm"
          style={{
            background: `linear-gradient(135deg, ${primary} 0%, #093029 65%, ${accent}BB 100%)`,
          }}
        >
          <div className="flex items-start sm:items-center gap-4">
            {selectedTeacher.photoUrl ? (
              <img
                src={selectedTeacher.photoUrl}
                alt={selectedTeacher.name}
                referrerPolicy="no-referrer"
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-[#F5D08A]/60 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/10 border border-white/25 flex items-center justify-center shrink-0">
                <UserCircle2 className="w-9 h-9 text-[#F5D08A]" />
              </div>
            )}
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#F5D08A]">
                صفحة المعلم · مادة {subjectLabel}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold">
                {selectedTeacher.name}
              </h1>
              <p className="text-xs sm:text-sm text-white/85 max-w-2xl leading-relaxed">
                {selectedTeacher.bio ||
                  `كل ما يخص مادة ${subjectLabel} من مواعيد، شهور المنهج، ملفات، وأوائل مرتباً حسب السنة الدراسية.`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSelectedTeacherModal(selectedTeacher)}
              className="px-4 py-2.5 bg-white/10 border border-white/25 text-white text-xs font-semibold rounded-lg hover:bg-white/20 cursor-pointer whitespace-nowrap shrink-0"
            >
              نبذة ومواعيد المعلم
            </button>
            <button
              type="button"
              onClick={() => openSupportWithContext(subjectLabel, selectedTeacher, true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[#0F1E2E] text-xs font-bold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              style={{ backgroundColor: '#F5D08A' }}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>راسل {selectedTeacher.name}</span>
            </button>
          </div>
        </div>

        {/* Step A: Pick Academic Year (clean mobile-first card selector when none chosen yet) */}
        {!resolvedGrade ? (
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold" style={{ color: accent }}>
                  اختر السنة الدراسية
                </p>
                <h2 className="font-display text-xl font-bold mt-0.5" style={{ color: primary }}>
                  السنين الدراسية المتاحة عند {selectedTeacher.name}
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  اضغط على صفك الدراسي لفتح التابات المنظمة (المواعيد، الشهور، الملفات، والأوائل)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={buildPortalUrl({
                    subject: hasRealSubjectTab ? effectiveTab.id : undefined,
                    teacher: selectedTeacher.id,
                    grade: 'الكل',
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg border bg-[#FAF8F5] border-[#D8D1C4] hover:border-[#0B3B32] cursor-pointer whitespace-nowrap"
                  style={{ color: primary }}
                >
                  <span>عرض كل السنوات معاً</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setShowAllGradeCards((prev) => !prev)}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#E5E0D5] text-[#4A5568] hover:text-[#0F1E2E] cursor-pointer whitespace-nowrap"
                >
                  {showAllGradeCards ? 'إخفاء الصفوف الفارغة' : 'إظهار كل الصفوف'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {visibleGradeCards.map((gStat) => (
                <a
                  key={gStat.grade}
                  href={buildPortalUrl({
                    subject: hasRealSubjectTab ? effectiveTab.id : undefined,
                    teacher: selectedTeacher.id,
                    grade: gStat.grade,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-4 sm:p-5 rounded-xl border-2 border-[#E5E0D5] hover:border-[#0B3B32] bg-[#FAF8F5] hover:bg-white text-right transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <h3
                      className="font-display text-base font-bold truncate"
                      style={{ color: primary }}
                    >
                      {gStat.grade}
                    </h3>
                    <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                      {gStat.total === 0
                        ? 'لا يوجد محتوى مضاف بعد'
                        : `${gStat.schCount} مواعيد · ${gStat.accCount + gStat.tabCount} خطط وتابات · ${gStat.sumCount} ملفات`}
                    </p>
                  </div>
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${accent}1A`, color: accent }}
                  >
                    <GraduationCap className="w-5 h-5" />
                  </div>
                </a>
              ))}
            </div>
          </div>
        ) : (
          /* Step B: Focused Single-Tab Workspace inside Dedicated Teacher Page (NO scattered dump) */
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-col gap-4 pb-4 border-b border-[#E5E0D5]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold" style={{ color: accent }}>
                    {selectedTeacher.name} · مادة {subjectLabel}
                  </p>
                  <h2 className="font-display text-xl sm:text-2xl font-bold" style={{ color: primary }}>
                    {resolvedGrade === 'الكل' ? 'جميع السنوات الدراسية' : resolvedGrade}
                  </h2>
                </div>
              </div>

              {/* Clean Segmented Tabs Bar (One active view at a time — zero vertical clutter) */}
              {visibleTabs.length > 0 && (
                <div className="flex items-center gap-1.5 p-1.5 bg-[#F3F0EA] rounded-xl overflow-x-auto max-w-full">
                  {visibleTabs.map((tabOpt) => {
                    const isActive = activeWorkspaceTabId === tabOpt.id;
                    return (
                      <button
                        key={tabOpt.id}
                        type="button"
                        onClick={() => {
                          setTeacherInnerView(tabOpt.id);
                          setOpenTabSummaryId(null);
                        }}
                        className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isActive
                            ? 'bg-white shadow-xs'
                            : 'text-[#4A5568] hover:text-[#0F1E2E]'
                        }`}
                        style={isActive ? { color: primary } : undefined}
                      >
                        {tabOpt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {visibleTabs.length === 0 ? (
              <div className="p-8 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl text-center text-xs text-[#64748B]">
                لا توجد تبويبات ظاهرة حالياً لهذا الصف. يمكن للمعلم تفعيل التابات من لوحة التحكم.
              </div>
            ) : null}

            {/* TAB 1: SCHEDULES ONLY */}
            {activeWorkspaceTabId === 'schedules' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className={iconBox.className} style={iconBox.style}>
                      <Calendar className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                        مواعيد الحصص الأسبوعية
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        المواعيد الثابتة للمجموعات في {resolvedGrade === 'الكل' ? subjectLabel : resolvedGrade}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs font-bold text-[#0D6E52] tabular-nums">
                    {gradeSchedules.length} مواعيد
                  </span>
                </div>

                {gradeSchedules.length === 0 ? (
                  <p className="text-xs text-[#64748B] bg-[#FAF8F5] p-6 rounded-xl border border-[#E5E0D5] text-center">
                    لا توجد مواعيد مسجلة لهذه السنة حالياً.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {gradeSchedules.map((sch) => (
                      <div
                        key={sch.id}
                        className="p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl flex items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <p className="font-display text-sm font-bold text-[#0F1E2E] truncate">
                            {sch.groupName || sch.title}
                          </p>
                          <p className="text-xs text-[#64748B]">
                            {sch.gradeLevel || 'جميع الصفوف'}
                            {sch.location ? ` · ${sch.location}` : ''}
                          </p>
                          {sch.notes && (
                            <p className="text-[11px] text-[#8A641E]">{sch.notes}</p>
                          )}
                        </div>
                        <div className="text-left font-mono text-xs font-bold text-[#0D6E52] tabular-nums shrink-0 bg-white border border-[#E5E0D5] px-3 py-2 rounded-lg">
                          <div>{sch.dayOfWeek}</div>
                          <div className="mt-0.5 text-[#0F1E2E]">{sch.timeSlot}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: MONTHS & ORGANIZED CONTENT */}
            {activeWorkspaceTabId === 'months' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className={iconBox.className} style={iconBox.style}>
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                        خطة ومحتوى الشهور
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        اختر الشهر لعرض حصصه وما تم إنجازه وملخصاته وامتحاناته في مكان واحد مرتب
                      </p>
                    </div>
                  </div>
                </div>

                {sortedMonths.length === 0 ? (
                  <div className="p-8 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl text-center space-y-2">
                    <p className="text-sm font-semibold text-[#0F1E2E]">
                      لم يتم تسجيل شهور أو خطط منهج لهذا الصف بعد.
                    </p>
                    <p className="text-xs text-[#64748B]">
                      يمكن للمعلم إضافة شهور المنهج (مثل شهر أكتوبر ونوفمبر) من «تابات وشهور صفحتي» في بوابة المعلم.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Month Selector Bar */}
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {sortedMonths.map((monthName) => {
                        const isSel = selectedMonth === monthName;
                        const labelText = monthName === 'عام' ? 'خطة عامة' : `شهر ${monthName}`;
                        return (
                          <button
                            key={monthName}
                            type="button"
                            onClick={() => {
                              setActiveTeacherMonth(monthName);
                              setOpenTabSummaryId(null);
                            }}
                            className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              isSel
                                ? 'text-white border-transparent'
                                : 'bg-[#FAF8F5] text-[#334155] border-[#D8D1C4] hover:border-[#0B3B32]'
                            }`}
                            style={isSel ? { backgroundColor: primary } : undefined}
                          >
                            {labelText}
                          </button>
                        );
                      })}
                    </div>

                    {/* Active Month Focused Workspace */}
                    <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-2xl p-4 sm:p-5 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E0D5]">
                        <h4 className="font-display text-lg font-bold" style={{ color: primary }}>
                          {selectedMonth === 'عام' ? 'الخطة والمحتوى العام' : `محتوى شهر ${selectedMonth}`}
                        </h4>
                        <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                          {selectedMonthCompleted.length +
                            selectedMonthCustomHubs.reduce((acc, h) => acc + h.completedTopics.length, 0)}{' '}
                          منتهي ·{' '}
                          {selectedMonthSummaries.length} ملخصات
                        </span>
                      </div>

                      {/* A. Custom Month Cards created by Teacher */}
                      {selectedMonthCustomHubs.map((hub) => (
                        <div
                          key={hub.id}
                          className="bg-white border border-[#E5E0D5] rounded-xl p-4 sm:p-5 space-y-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h5 className="font-display text-base font-bold" style={{ color: primary }}>
                                {hub.title}
                              </h5>
                              {hub.description && (
                                <p className="text-xs sm:text-sm text-[#4A5568] mt-1 leading-relaxed whitespace-pre-line">
                                  {hub.description}
                                </p>
                              )}
                            </div>
                            {hub.resourceUrl && (
                              <a
                                href={hub.resourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white rounded-lg shrink-0"
                                style={{ backgroundColor: primary }}
                              >
                                <span>{hub.resourceLabel || 'فتح ملف الشهر'}</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>

                          {(hub.completedTopics.length > 0 || hub.upcomingTopics.length > 0) && (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {hub.completedTopics.length > 0 && (
                                <div className="p-3.5 bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl space-y-2">
                                  <p className="text-xs font-bold text-[#0D6E52]">
                                    ما تم شرحه (خلصنا إيه)
                                  </p>
                                  <ul className="space-y-1.5 text-xs text-[#1E293B]">
                                    {hub.completedTopics.map((topic, idx) => (
                                      <li key={idx} className="flex items-start gap-2">
                                        <CheckCircle2 className="w-3.5 h-3.5 text-[#0D6E52] shrink-0 mt-0.5" />
                                        <span>{topic}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {hub.upcomingTopics.length > 0 && (
                                <div className="p-3.5 bg-[#FDF9EE] border border-[#E5C97B] rounded-xl space-y-2">
                                  <p className="text-xs font-bold text-[#8A641E]">
                                    المتبقي والقادم في الشهر (فاضل إيه)
                                  </p>
                                  <ul className="space-y-1.5 text-xs text-[#1E293B]">
                                    {hub.upcomingTopics.map((topic, idx) => (
                                      <li key={idx} className="flex items-start gap-2">
                                        <span className="font-mono font-bold text-[#8A641E] shrink-0">
                                          {idx + 1}.
                                        </span>
                                        <span>{topic}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}

                      {/* B. Accomplishments mapped to this month */}
                      {selectedMonthAccomplishments.length > 0 && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 space-y-3">
                            <div className="flex items-center justify-between text-xs font-bold text-[#0D6E52] pb-2 border-b border-[#E5E0D5]">
                              <span>ما تم إنجازه (خلصنا إيه)</span>
                              <span className="font-mono tabular-nums">{selectedMonthCompleted.length}</span>
                            </div>
                            {selectedMonthCompleted.length === 0 ? (
                              <p className="text-xs text-[#64748B]">
                                لم تُسجل وحدات مكتملة لهذا الشهر بعد.
                              </p>
                            ) : (
                              <div className="space-y-2.5">
                                {selectedMonthCompleted.map((acc) => (
                                  <div
                                    key={acc.id}
                                    className="p-3 bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-lg space-y-1"
                                  >
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <span className="font-bold text-[#0F1E2E]">{acc.title}</span>
                                      <span className="font-mono font-bold text-[#0D6E52] tabular-nums">
                                        ١٠٠٪
                                      </span>
                                    </div>
                                    {acc.description && (
                                      <p className="text-xs text-[#334155] leading-relaxed">
                                        {acc.description}
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 space-y-3">
                            <div className="flex items-center justify-between text-xs font-bold text-[#8A641E] pb-2 border-b border-[#E5E0D5]">
                              <span>المتبقي والقادم (فاضل إيه)</span>
                              <span className="font-mono tabular-nums">{selectedMonthRemaining.length}</span>
                            </div>
                            {selectedMonthRemaining.length === 0 ? (
                              <p className="text-xs text-[#64748B]">
                                لا توجد وحدات متبقية مسجلة في هذا الشهر.
                              </p>
                            ) : (
                              <div className="space-y-2.5">
                                {selectedMonthRemaining.map((acc) => (
                                  <div
                                    key={acc.id}
                                    className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1.5"
                                  >
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                      <span className="font-bold text-[#0F1E2E]">{acc.title}</span>
                                      <span className="font-mono font-bold text-[#8A641E] tabular-nums">
                                        {acc.progressPercent}%
                                      </span>
                                    </div>
                                    {acc.description && (
                                      <p className="text-xs text-[#4A5568] leading-relaxed">
                                        {acc.description}
                                      </p>
                                    )}
                                    <div className="h-1.5 bg-[#E5E0D5] rounded-full overflow-hidden">
                                      <div
                                        className="h-full rounded-full"
                                        style={{
                                          backgroundColor: accent,
                                          width: `${Math.min(100, Math.max(0, acc.progressPercent))}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* C. Monthly Files & Summaries */}
                      {selectedMonthSummaries.length > 0 && (
                        <div className="space-y-2.5">
                          <h5 className="text-xs font-bold" style={{ color: primary }}>
                            ملفات وملخصات {selectedMonth === 'عام' ? 'عامة' : `شهر ${selectedMonth}`} ({selectedMonthSummaries.length})
                          </h5>
                          {selectedMonthSummaries.map((sum) => {
                            const isOpen = openTabSummaryId === sum.id;
                            return (
                              <div
                                key={sum.id}
                                className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden"
                              >
                                <button
                                  type="button"
                                  onClick={() => setOpenTabSummaryId(isOpen ? null : sum.id)}
                                  className="w-full p-3.5 text-right flex items-center justify-between gap-3 cursor-pointer hover:bg-[#FAF8F5] transition-colors"
                                >
                                  <div>
                                    <p className="text-[11px] font-medium text-[#64748B]">
                                      {sum.gradeLevel || 'جميع الصفوف'}
                                      {sum.dateLabel ? ` · ${sum.dateLabel}` : ''}
                                    </p>
                                    <h6 className="font-display text-sm font-bold mt-0.5" style={{ color: primary }}>
                                      {sum.title}
                                    </h6>
                                  </div>
                                  <span
                                    className="text-xs font-semibold flex items-center gap-1 shrink-0"
                                    style={{ color: accent }}
                                  >
                                    <span>{isOpen ? 'إخفاء' : 'فتح الملخص'}</span>
                                    {isOpen ? (
                                      <ChevronUp className="w-4 h-4" />
                                    ) : (
                                      <ChevronDown className="w-4 h-4" />
                                    )}
                                  </span>
                                </button>
                                {isOpen && (
                                  <div className="px-4 pb-4 pt-2 border-t border-[#E5E0D5] space-y-3">
                                    <p className="text-xs sm:text-sm text-[#1E293B] leading-relaxed whitespace-pre-line">
                                      {sum.summaryText}
                                    </p>
                                    {sum.keyPoints && sum.keyPoints.length > 0 && (
                                      <div className="p-3 rounded-lg bg-[#ECFDF5] text-xs text-[#0D6E52] space-y-1">
                                        <span className="font-bold block">أهم النقاط والقوانين:</span>
                                        <ul className="list-disc list-inside space-y-0.5">
                                          {sum.keyPoints.map((kp, i) => (
                                            <li key={i}>{kp}</li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                    {sum.resourceUrl && (
                                      <a
                                        href={sum.resourceUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 text-xs font-bold underline"
                                        style={{ color: primary }}
                                      >
                                        <span>تحميل / فتح الملف المرفق</span>
                                      </a>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* D. Monthly Exam Alerts */}
                      {selectedMonthExams.length > 0 && (
                        <div className="space-y-2.5">
                          {selectedMonthExams.map((ann) => (
                            <div
                              key={ann.id}
                              className="p-4 rounded-xl bg-[#FDF9EE] border border-[#E5C97B] space-y-1"
                            >
                              <p className="text-xs font-semibold text-[#8A641E]">
                                امتحان شهر {selectedMonth} · {ann.gradeLevel || 'عام'}
                              </p>
                              <h5 className="font-display text-sm font-bold" style={{ color: primary }}>
                                {ann.title}
                              </h5>
                              <p className="text-xs text-[#4A5568] whitespace-pre-line">
                                {ann.body}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {hasRealSubjectTab && effectiveTab.studyPlanText && (
                  <div className="pt-2 space-y-2">
                    <p className="text-xs font-bold" style={{ color: primary }}>
                      الخطوط العريضة للمنهج عند المعلم:
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {effectiveTab.studyPlanText
                        .split('\n')
                        .map((line) => line.trim())
                        .filter(Boolean)
                        .map((line, i) => (
                          <div
                            key={i}
                            className="flex items-start gap-2.5 bg-[#FAF8F5] p-3 rounded-lg border border-[#E5E0D5] text-xs text-[#1E293B]"
                          >
                            <span
                              className="font-mono text-xs font-bold tabular-nums shrink-0"
                              style={{ color: accent }}
                            >
                              {String(i + 1).padStart(2, '0')}
                            </span>
                            <span className="leading-relaxed">{line}</span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: ALL FILES & SUMMARIES LIBRARY */}
            {activeWorkspaceTabId === 'summaries' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className={iconBox.className} style={iconBox.style}>
                      <BookOpen className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                        كل الملفات والملازم والملخصات
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        مكتبة سريعة لكل مذكرات وملخصات {selectedTeacher.name}
                      </p>
                    </div>
                  </div>

                  {sortedMonths.length > 0 && (
                    <select
                      value={summaryMonthFilter}
                      onChange={(e) => setSummaryMonthFilter(e.target.value)}
                      className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
                    >
                      <option value="الكل">جميع الشهور ({gradeSummaries.length})</option>
                      {sortedMonths.map((m) => (
                        <option key={m} value={m}>
                          {m === 'عام' ? 'عام' : `شهر ${m}`}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {filteredLibrarySummaries.length === 0 ? (
                  <p className="text-xs text-[#64748B] bg-[#FAF8F5] p-6 rounded-xl border border-[#E5E0D5] text-center">
                    لم تُضف ملخصات أو ملفات لهذا الاختيار بعد.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {filteredLibrarySummaries.map((sum) => {
                      const isOpen = openTabSummaryId === sum.id;
                      const sumMonthName = resolveArabicMonthLabel(sum.monthLabel, sum.dateLabel);
                      return (
                        <div
                          key={sum.id}
                          className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => setOpenTabSummaryId(isOpen ? null : sum.id)}
                            className="w-full p-4 text-right flex items-center justify-between gap-3 cursor-pointer hover:bg-[#F3F0EA]/70 transition-colors"
                          >
                            <div>
                              <p className="text-[11px] font-medium text-[#64748B]">
                                {sum.gradeLevel || 'جميع الصفوف'}
                                {sumMonthName !== 'عام' ? ` · شهر ${sumMonthName}` : ''}
                                {sum.dateLabel ? ` · ${sum.dateLabel}` : ''}
                              </p>
                              <h4
                                className="font-display text-sm font-bold mt-0.5"
                                style={{ color: primary }}
                              >
                                {sum.title}
                              </h4>
                            </div>
                            <span
                              className="text-xs font-semibold flex items-center gap-1 shrink-0"
                              style={{ color: accent }}
                            >
                              <span>{isOpen ? 'إخفاء' : 'فتح الملخص'}</span>
                              {isOpen ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </span>
                          </button>
                          {isOpen && (
                            <div className="px-4 pb-4 pt-2 border-t border-[#E5E0D5] bg-white space-y-3">
                              <p className="text-xs sm:text-sm text-[#1E293B] leading-relaxed whitespace-pre-line">
                                {sum.summaryText}
                              </p>
                              {sum.keyPoints && sum.keyPoints.length > 0 && (
                                <div className="p-3 rounded-lg bg-[#ECFDF5] text-xs text-[#0D6E52] space-y-1">
                                  <span className="font-bold block">أهم النقاط والقوانين:</span>
                                  <ul className="list-disc list-inside space-y-0.5">
                                    {sum.keyPoints.map((kp, i) => (
                                      <li key={i}>{kp}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {sum.resourceUrl && (
                                <a
                                  href={sum.resourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-xs font-bold underline"
                                  style={{ color: primary }}
                                >
                                  <span>تحميل / فتح الملف المرفق</span>
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: COMPREHENSIVE EXAMS & HONORS */}
            {activeWorkspaceTabId === 'exams_honors' && (
              <div className="space-y-6">
                {/* Comprehensive Exams Section */}
                {v.subjectTabsExams && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-[#8A641E]" />
                      <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                        الامتحانات الشاملة
                      </h3>
                    </div>

                    {hasRealSubjectTab &&
                      effectiveTab.showExamNotice &&
                      (effectiveTab.examNoticeTitle || effectiveTab.examNoticeText) && (
                        <div className="p-4 sm:p-5 rounded-xl bg-[#FDF9EE] border border-[#E5C97B] flex items-start gap-3">
                          <div className="w-10 h-10 rounded-lg bg-[#9E7221]/15 text-[#8A641E] flex items-center justify-center shrink-0">
                            <ClipboardCheck className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-[#8A641E]">
                              الامتحان الشامل · {subjectLabel}
                            </p>
                            <h4
                              className="font-display text-base font-bold mt-0.5"
                              style={{ color: primary }}
                            >
                              {effectiveTab.examNoticeTitle || `امتحان شامل — ${subjectLabel}`}
                            </h4>
                            {effectiveTab.examNoticeText && (
                              <p className="text-xs sm:text-sm text-[#4A5568] mt-1 leading-relaxed whitespace-pre-line">
                                {effectiveTab.examNoticeText}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                    {gradeExams.map((ann) => (
                      <div
                        key={ann.id}
                        className="p-4 rounded-xl bg-[#FDF9EE] border border-[#E5C97B] space-y-1"
                      >
                        <p className="text-xs font-semibold text-[#8A641E]">
                          {ann.gradeLevel || 'عام'} ·{' '}
                          <span className="font-mono tabular-nums">{ann.dateLabel}</span>
                        </p>
                        <h4 className="font-display text-base font-bold" style={{ color: primary }}>
                          {ann.title}
                        </h4>
                        <p className="text-xs sm:text-sm text-[#4A5568] whitespace-pre-line">
                          {ann.body}
                        </p>
                      </div>
                    ))}

                    {!(hasRealSubjectTab && effectiveTab.showExamNotice) &&
                      gradeExams.length === 0 && (
                        <p className="text-xs text-[#64748B] bg-[#FAF8F5] p-4 rounded-xl border border-[#E5E0D5]">
                          لا توجد امتحانات شاملة معلنة لهذه السنة الدراسية حالياً.
                        </p>
                      )}
                  </div>
                )}

                {/* Honors Roll Inside Grade */}
                {v.subjectTabsHonors && (
                  <div className="border-t border-[#E5E0D5] pt-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Crown className="w-4 h-4 text-[#B8860B]" />
                        <h3 className="font-display text-base font-bold" style={{ color: primary }}>
                          أوائل {selectedTeacher.name} في{' '}
                          {resolvedGrade === 'الكل' ? subjectLabel : resolvedGrade}
                        </h3>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#0D6E52] tabular-nums">
                        {gradeHonors.length} متفوق
                      </span>
                    </div>

                    {gradeHonors.length === 0 ? (
                      <p className="text-xs text-[#64748B] bg-[#FAF8F5] p-4 rounded-xl border border-[#E5E0D5]">
                        لم تُضف أسماء أوائل لهذه السنة بعد.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {gradeHonors.map((h) => (
                          <div
                            key={h.id}
                            className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {renderHonorTierEmblem(h.tier)}
                              <div className="min-w-0">
                                <p
                                  className="font-display text-sm font-bold truncate"
                                  style={{ color: primary }}
                                >
                                  {h.honoreeName}
                                </p>
                                <p className="text-[11px] text-[#64748B] truncate">
                                  {h.gradeLevel} · {h.title}
                                </p>
                              </div>
                            </div>
                            {typeof h.scorePercent === 'number' && (
                              <span className="font-mono text-sm font-bold text-[#0D6E52] tabular-nums shrink-0">
                                {h.scorePercent}%
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 5+: CUSTOM TEACHER TABS */}
            {activeCustomTabObj && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold" style={{ color: accent }}>
                      تبويب مخصص · {activeCustomTabObj.gradeLevel}
                      {activeCustomTabObj.monthLabel ? ` · شهر ${activeCustomTabObj.monthLabel}` : ''}
                    </p>
                    <h3 className="font-display text-xl font-bold mt-0.5" style={{ color: primary }}>
                      {activeCustomTabObj.title}
                    </h3>
                  </div>
                  {activeCustomTabObj.resourceUrl && (
                    <a
                      href={activeCustomTabObj.resourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-lg shrink-0"
                      style={{ backgroundColor: primary }}
                    >
                      <span>{activeCustomTabObj.resourceLabel || 'فتح الملف / الرابط'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                {activeCustomTabObj.description && (
                  <p className="text-sm text-[#334155] leading-relaxed whitespace-pre-line bg-[#FAF8F5] p-4 rounded-xl border border-[#E5E0D5]">
                    {activeCustomTabObj.description}
                  </p>
                )}

                {(activeCustomTabObj.completedTopics.length > 0 ||
                  activeCustomTabObj.upcomingTopics.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl space-y-2.5">
                      <p className="text-xs font-bold text-[#0D6E52]">
                        ما تم إنجازه (خلصنا إيه)
                      </p>
                      {activeCustomTabObj.completedTopics.length === 0 ? (
                        <p className="text-xs text-[#64748B]">لم تُضف بنود مكتملة هنا بعد.</p>
                      ) : (
                        <ul className="space-y-2 text-xs text-[#1E293B]">
                          {activeCustomTabObj.completedTopics.map((topic, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#0D6E52] shrink-0 mt-0.5" />
                              <span>{topic}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="p-4 bg-[#FDF9EE] border border-[#E5C97B] rounded-xl space-y-2.5">
                      <p className="text-xs font-bold text-[#8A641E]">
                        القادم والمطلوب (فاضل إيه)
                      </p>
                      {activeCustomTabObj.upcomingTopics.length === 0 ? (
                        <p className="text-xs text-[#64748B]">لا توجد بنود قادمة مسجلة هنا.</p>
                      ) : (
                        <ul className="space-y-2 text-xs text-[#1E293B]">
                          {activeCustomTabObj.upcomingTopics.map((topic, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="font-mono font-bold text-[#8A641E] shrink-0">
                                {idx + 1}.
                              </span>
                              <span>{topic}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {activeCustomTabObj.monthLabel && (
                  <div className="space-y-2.5 pt-2 border-t border-[#E5E0D5]">
                    <h4 className="text-xs font-bold" style={{ color: primary }}>
                      ملخصات مرتبطة بشهر {activeCustomTabObj.monthLabel}
                    </h4>
                    {gradeSummaries.filter(
                      (s) =>
                        resolveArabicMonthLabel(s.monthLabel, s.dateLabel) ===
                        activeCustomTabObj.monthLabel
                    ).length === 0 ? (
                      <p className="text-xs text-[#64748B]">
                        لا توجد ملخصات مضافة لهذا الشهر حتى الآن.
                      </p>
                    ) : (
                      gradeSummaries
                        .filter(
                          (s) =>
                            resolveArabicMonthLabel(s.monthLabel, s.dateLabel) ===
                            activeCustomTabObj.monthLabel
                        )
                        .map((sum) => (
                          <div
                            key={sum.id}
                            className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl flex items-center justify-between gap-3"
                          >
                            <div>
                              <p className="font-display text-sm font-bold text-[#0F1E2E]">
                                {sum.title}
                              </p>
                              <p className="text-xs text-[#64748B] line-clamp-1 mt-0.5">
                                {sum.summaryText}
                              </p>
                            </div>
                            {sum.resourceUrl && (
                              <a
                                href={sum.resourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-bold underline shrink-0"
                                style={{ color: primary }}
                              >
                                فتح الملف
                              </a>
                            )}
                          </div>
                        ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    );
  };

  const teacherModalSchedules = useMemo(() => {
    if (!selectedTeacherModal) return [];
    return schedules.filter(
      (s) =>
        (s.teacherId && s.teacherId === selectedTeacherModal.id) ||
        s.instructor.includes(selectedTeacherModal.name) ||
        matchesSubjectFilter(s.title, selectedTeacherModal.subject)
    );
  }, [selectedTeacherModal, schedules]);

  const isLoggedParentDashboard =
    accountProfile?.role === 'parent' || isParentAccount || childrenGroups.length > 1;
  const hasActiveAccountOrEnrollments = Boolean(accountProfile) || enrollments.length > 0;

  return (
    <div className="pb-20 relative">
      {/* 0. Brief Emerald Opening Splash Reveal (compositor-only, ~900ms, fresh session only) */}
      {showIntroSplash && v.splashIntro && (
        <div
          className={`fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-white ${
            splashExiting ? 'animate-portal-splash-exit pointer-events-none' : ''
          }`}
          style={{
            background: `radial-gradient(circle at 50% 42%, #13594A 0%, ${primary} 55%, #06211C 100%)`,
          }}
        >
          <div className="relative flex flex-col items-center text-center animate-portal-badge">
            <div className="relative w-32 h-32 flex items-center justify-center mb-5">
              <div
                className="absolute inset-0 rounded-full animate-portal-orb"
                style={{
                  background: `radial-gradient(circle, ${accent}55 0%, transparent 72%)`,
                }}
              />
              <svg viewBox="0 0 120 120" className="w-28 h-28 relative z-10" aria-hidden="true">
                <circle
                  cx="60"
                  cy="60"
                  r="52"
                  fill="none"
                  stroke="#F5D08A"
                  strokeOpacity="0.35"
                  strokeWidth="1.5"
                  strokeDasharray="6 6"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="40"
                  fill="#0B3B32"
                  fillOpacity="0.7"
                  stroke="#F5D08A"
                  strokeWidth="2"
                />
                <path
                  d="M36 56L60 44L84 56L60 68L36 56Z"
                  fill="#F5D08A"
                  fillOpacity="0.25"
                  stroke="#F5D08A"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                />
                <path
                  d="M44 61V73C44 77 51 81 60 81C69 81 76 77 76 73V61"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
                <path d="M84 56V71" stroke="#F5D08A" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </div>

            <p className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
              {appearance.brandName || 'نيو أكاديمي'}
            </p>
            <p className="mt-2 text-xs sm:text-sm font-medium text-[#F5D08A]">
              {c.splashTagline}
            </p>
          </div>

          <button
            type="button"
            onClick={dismissIntroSplash}
            className="mt-10 px-4 py-1.5 rounded-lg border border-white/25 text-xs text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            تخطي
          </button>
        </div>
      )}

      {portalView === 'home' ? (
        <>
          {/* 1. Center Intro Hero Section (Emerald/Gold Gradient + Smooth Curved Wave Transition) */}
          <section className="relative overflow-hidden">
            <div
              className="relative"
              style={{
                background: `linear-gradient(135deg, ${primary} 0%, #093029 54%, ${accent}BB 100%)`,
              }}
            >
              <div
                className="absolute -top-24 -left-24 w-96 h-96 rounded-full opacity-25 blur-3xl pointer-events-none"
                style={{ backgroundColor: accent }}
              />
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 sm:pt-14 pb-20 sm:pb-24 relative z-10">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
                  <div
                    className={`${
                      appearance.showHeroImage ? 'lg:col-span-7' : 'lg:col-span-12'
                    } flex flex-col justify-between text-white`}
                  >
                    <div>
                      {v.heroKicker && (
                        <p
                          className="text-xs sm:text-sm font-semibold tracking-wide mb-3"
                          style={{ color: '#F5D08A' }}
                        >
                          {c.heroKicker} · {appearance.brandName || 'نيو أكاديمي'}
                        </p>
                      )}
                      <h1
                        className={`font-display ${heroTitleSizeClass} font-bold leading-[1.2] text-white`}
                      >
                        {appearance.heroTitle || DEFAULT_SITE_APPEARANCE.heroTitle}
                      </h1>
                      {v.heroSubtitle && appearance.heroSubtitle && (
                        <p className="mt-5 text-base sm:text-lg text-white/85 leading-relaxed max-w-2xl">
                          {appearance.heroSubtitle}
                        </p>
                      )}

                      {appearance.showTeacherCard && (
                        <div
                          className={`mt-6 inline-flex items-center gap-3.5 px-4 py-3 bg-white/10 backdrop-blur-sm border border-white/20 ${cardRadiusClass}`}
                        >
                          {appearance.teacherPhotoUrl ? (
                            <img
                              src={appearance.teacherPhotoUrl}
                              alt={appearance.teacherName || 'صورة المعلم'}
                              referrerPolicy="no-referrer"
                              className={`w-12 h-12 object-cover border border-white/30 shrink-0 ${
                                appearance.iconStyle === 'circle' ? 'rounded-full' : 'rounded-lg'
                              }`}
                            />
                          ) : (
                            <div
                              className={`w-12 h-12 flex items-center justify-center text-[#0F1E2E] shrink-0 ${
                                appearance.iconStyle === 'circle' ? 'rounded-full' : 'rounded-lg'
                              }`}
                              style={{ backgroundColor: '#F5D08A' }}
                            >
                              <UserCircle2 className="w-6 h-6" />
                            </div>
                          )}
                          <div>
                            <p className="font-display text-sm font-bold text-white">
                              {appearance.teacherName || 'المعلم المشرف'}
                            </p>
                            {appearance.teacherTitle && (
                              <p className="text-xs text-[#F5D08A]">{appearance.teacherTitle}</p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {(v.heroPrimaryCta || v.heroSecondaryCta) && (
                      <div className="mt-8 flex flex-wrap items-center gap-3.5">
                        {v.heroPrimaryCta && (
                          <button
                            type="button"
                            onClick={() => {
                              const targetEl =
                                document.querySelector('#subject-tabs') ||
                                document.querySelector('#teachers') ||
                                document.querySelector('#grade-portal');
                              if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth' });
                            }}
                            className="px-6 py-3.5 text-[#0F1E2E] text-sm font-bold rounded-lg transition-transform hover:-translate-y-0.5 cursor-pointer whitespace-nowrap shrink-0 shadow-md"
                            style={{ backgroundColor: '#F5D08A' }}
                          >
                            {c.heroPrimaryCta}
                          </button>
                        )}
                        {v.heroSecondaryCta && (
                          <button
                            type="button"
                            onClick={() => openSupportWithContext()}
                            className="inline-flex items-center gap-2 px-6 py-3.5 bg-white/10 border border-white/25 text-white text-sm font-semibold rounded-lg hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <MessageSquare className="w-4 h-4 text-[#F5D08A]" />
                            <span>{c.heroSecondaryCta}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {appearance.showHeroImage && (
                    <div className="lg:col-span-5">
                      <div
                        className={`${outerRadiusClass} overflow-hidden border border-white/20 relative min-h-[260px] lg:min-h-[360px] shadow-2xl`}
                        style={{ backgroundColor: primary }}
                      >
                        {!heroImgFailed ? (
                          <img
                            src={heroImageSrc}
                            alt="قاعة الدراسة في سنتر نيو أكاديمي"
                            referrerPolicy="no-referrer"
                            onError={() => setHeroImgFailed(true)}
                            className="w-full h-full object-cover absolute inset-0"
                          />
                        ) : (
                          <div
                            className="w-full h-full flex items-center justify-center p-10 text-white"
                            style={{ backgroundColor: primary }}
                          >
                            <div className="text-center">
                              <BookOpen className="w-12 h-12 mx-auto mb-3" style={{ color: '#F5D08A' }} />
                              <p className="font-display text-2xl font-bold">
                                {appearance.brandName || 'نيو أكاديمي'}
                              </p>
                            </div>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent pointer-events-none" />
                        {v.heroVisualBadge && (
                          <div className="absolute bottom-5 right-5 left-5 text-white">
                            <p className="text-xs font-medium" style={{ color: '#F5D08A' }}>
                              {c.heroVisualKicker}
                            </p>
                            <p className="font-display text-base font-bold mt-0.5">
                              {c.heroVisualTitle}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Smooth Curved Bottom Wave Divider */}
              <div className="w-full overflow-hidden leading-none pointer-events-none">
                <svg
                  viewBox="0 0 1440 72"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  className="w-full h-10 sm:h-14 block"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M0 72H1440V18C1210 66 960 66 720 34C480 2 230 8 0 46V72Z"
                    fill={appearance.canvasColor || DEFAULT_SITE_APPEARANCE.canvasColor}
                  />
                </svg>
              </div>
            </div>
          </section>

          {/* Sequential Portal Map Strip (01 -> 05) */}
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-3 sm:p-4 grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                { num: '01', label: 'المواد الدراسية', href: '#subject-tabs' },
                { num: '02', label: 'معلمو السنتر', href: '#teachers' },
                { num: '03', label: 'أوائل الطلاب', href: '#honors' },
                { num: '04', label: 'حاجات تهمك', href: '#announcements' },
                { num: '05', label: 'مزايا السنتر', href: '#why-academy' },
              ].map((step) => (
                <a
                  key={step.num}
                  href={step.href}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] hover:border-[#0B3B32] transition-colors"
                >
                  <span
                    className="w-7 h-7 rounded-lg text-white font-mono text-xs font-bold flex items-center justify-center shrink-0 tabular-nums"
                    style={{ backgroundColor: primary }}
                  >
                    {step.num}
                  </span>
                  <span className="text-xs font-bold text-[#0F1E2E] truncate">{step.label}</span>
                </a>
              ))}
            </div>
          </div>

          {/* Open Academic Sections rendered in exact configured order */}
          {orderedSections
            .filter((sec) => sec.visible)
            .map((sec, idx) => renderSectionById(sec.id, sec.size, idx))}
        </>
      ) : (
        renderSubPageView()
      )}

      {/* Optional Student/Parent Role Gateway & Follow-up Workspace (hidden when roleGatewayCards=false unless user already has saved enrollments or opens it) */}
      {(hasActiveAccountOrEnrollments || showParentSetup || showRegisterForm || v.roleGatewayCards) && (
      <section id="grade-portal" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 space-y-6">
        {/* A. Direct Role Question (Before Account Created) */}
        {!hasActiveAccountOrEnrollments && !showParentSetup && !showRegisterForm && v.roleGatewayCards && (
          <div id="role-gateway" className="space-y-5 pt-2">
            <div className="text-center max-w-2xl mx-auto space-y-1.5">
              <p className="text-xs font-semibold" style={{ color: accent }}>
                {c.roleGatewayKicker}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold" style={{ color: primary }}>
                {c.roleGatewayTitle}
              </h2>
              <p className="text-xs sm:text-sm text-[#4A5568]">{c.roleGatewayHint}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 max-w-4xl mx-auto">
              <button
                type="button"
                onClick={() => {
                  setRegRole('student');
                  setRegName('');
                  setRegStudentName('');
                  setRegPhone('');
                  setRegGrade(GRADE_LEVELS[0]);
                  setSelectedSubjectTeachers({});
                  setActivePickerSubject('');
                  setRegError(null);
                  setShowParentSetup(false);
                  setShowRegisterForm(true);
                  window.setTimeout(() => {
                    document.querySelector('#registration-form')?.scrollIntoView({ behavior: 'smooth' });
                  }, 60);
                }}
                className={`group bg-white border-2 border-[#E5E0D5] hover:border-[#0B3B32] ${outerRadiusClass} p-7 sm:p-8 text-right transition-all hover:-translate-y-0.5 cursor-pointer flex flex-col justify-between gap-5`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div
                    className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-105"
                    style={{ backgroundColor: primary, color: '#F5D08A' }}
                  >
                    <GraduationCap className="w-9 h-9" />
                  </div>
                  <span className="text-xs font-bold" style={{ color: primary }}>
                    مسار الطالب
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-2xl font-bold" style={{ color: primary }}>
                    {c.studentRoleTitle}
                  </h3>
                  <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
                    {c.studentRoleDesc}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setParentSetupError(null);
                  setShowRegisterForm(false);
                  setShowParentSetup(true);
                  window.setTimeout(() => {
                    document.querySelector('#parent-account-setup')?.scrollIntoView({ behavior: 'smooth' });
                  }, 60);
                }}
                className={`group bg-white border-2 border-[#E5E0D5] hover:border-[#9E7221] ${outerRadiusClass} p-7 sm:p-8 text-right transition-all hover:-translate-y-0.5 cursor-pointer flex flex-col justify-between gap-5`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div
                    className="w-16 h-16 rounded-2xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-105"
                    style={{ backgroundColor: '#FAF5EB', color: accent, border: `1px solid ${accent}44` }}
                  >
                    <Users className="w-9 h-9" />
                  </div>
                  <span className="text-xs font-bold" style={{ color: accent }}>
                    مسار ولي الأمر
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-2xl font-bold" style={{ color: primary }}>
                    {c.parentRoleTitle}
                  </h3>
                  <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
                    {c.parentRoleDesc}
                  </p>
                </div>
              </button>
            </div>
          </div>
        )}

        {/* B. Parent Account Creation Step (1 Account -> Add Unlimited Children) */}
        {showParentSetup && (
          <div
            id="parent-account-setup"
            className={`bg-white border ${outerRadiusClass} p-6 sm:p-8 max-w-3xl mx-auto`}
            style={{ borderColor: `${accent}66` }}
          >
            <div className="flex items-start justify-between gap-3 mb-5 pb-4 border-b border-[#E5E0D5]">
              <div>
                <p className="text-xs font-semibold mb-1" style={{ color: accent }}>
                  الخطوة الأولى · إنشاء حساب ولي الأمر
                </p>
                <h3 className="font-display text-xl sm:text-2xl font-bold" style={{ color: primary }}>
                  أنشئ حسابك كولي أمر أولاً ثم أضف أبناءك واحداً تلو الآخر
                </h3>
                <p className="mt-1 text-xs text-[#4A5568]">
                  يُحفظ حسابك مرة واحدة، وبعدها تضغط «{c.addChildBtn}» لإضافة أي عدد من الأبناء ولكل ابن ملف مستقل.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowParentSetup(false)}
                className="p-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-[#4A5568] hover:text-[#0F1E2E] cursor-pointer shrink-0"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateParentAccount} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                    اسم ولي الأمر بالكامل *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.fullNameMax}
                    value={parentSetupName}
                    onChange={(e) => setParentSetupName(e.target.value)}
                    placeholder="مثال: أ. خالد محمود"
                    className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                    رقم الهاتف / الواتساب للتواصل *
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={FIELD_LIMITS.parentPhoneMax}
                    value={parentSetupPhone}
                    onChange={(e) => setParentSetupPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                  />
                </div>
              </div>

              {parentSetupError && (
                <div className="p-3 rounded-lg bg-[#FEF2F2] text-xs font-semibold text-[#B91C1C]">
                  {parentSetupError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowParentSetup(false)}
                  className="px-4 py-2.5 border border-[#D8D1C4] text-xs font-semibold rounded-lg text-[#4A5568] cursor-pointer whitespace-nowrap shrink-0"
                >
                  رجوع
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 text-white text-sm font-bold rounded-lg hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
                  style={{ backgroundColor: primary }}
                >
                  إنشاء حساب ولي الأمر وإضافة الابن الأول
                </button>
              </div>
            </form>
          </div>
        )}

        {/* C. Parent Account Empty State (Account Created, Ready to Add Children) */}
        {accountProfile?.role === 'parent' && enrollments.length === 0 && !showRegisterForm && (
          <div
            className={`bg-white border border-[#E5E0D5] ${outerRadiusClass} p-6 sm:p-8 space-y-5`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E5E0D5]">
              <div>
                <div className="flex items-center gap-2 font-display text-lg font-bold" style={{ color: primary }}>
                  <Users className="w-5 h-5" style={{ color: accent }} />
                  <span>{c.workspaceTitleParent}</span>
                </div>
                <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                  ولي الأمر: {accountProfile.fullName} · {accountProfile.phone} · لم تتم إضافة أبناء بعد
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openQuickRegistration('child')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-white text-xs font-bold rounded-lg hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
                  style={{ backgroundColor: primary }}
                >
                  <Plus className="w-4 h-4" />
                  <span>{c.addChildBtn}</span>
                </button>
                {!confirmResetAccount ? (
                  <button
                    type="button"
                    onClick={() => setConfirmResetAccount(true)}
                    className="px-3 py-2 text-xs text-[#64748B] hover:text-[#0F1E2E] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    تبديل الحساب
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleResetLocalAccount}
                    className="px-3 py-2 text-xs font-bold text-[#B91C1C] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    تأكيد الخروج
                  </button>
                )}
              </div>
            </div>

            <div className="p-8 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl text-center space-y-3">
              <GraduationCap className="w-10 h-10 mx-auto" style={{ color: accent }} />
              <h3 className="font-display text-lg font-bold" style={{ color: primary }}>
                حساب ولي الأمر جاهز — أضف أبناءك الآن
              </h3>
              <p className="text-xs text-[#4A5568] max-w-md mx-auto leading-relaxed">
                اضغط على «{c.addChildBtn}» لإدخال اسم الابن واختيار صفه الدراسي ومواده ومعلميه، وسيصبح لكل ابن ملف مستقل هنا.
              </p>
              <button
                type="button"
                onClick={() => openQuickRegistration('child')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-white text-xs font-bold rounded-lg cursor-pointer"
                style={{ backgroundColor: accent }}
              >
                <Plus className="w-4 h-4" />
                <span>{c.addChildBtn}</span>
              </button>
            </div>
          </div>
        )}

        {/* D. Enrolled Post-Login Workspace (Parent Dashboard OR Student Dashboard) */}
        {enrollments.length > 0 && activeChildGroup && activeSubjectCard && (
          <div
            className={`bg-white border border-[#E5E0D5] ${outerRadiusClass} p-5 sm:p-6 space-y-6`}
          >
            {/* Top Bar: Identity Summary + Quiet Action Buttons */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#E5E0D5]">
              <div>
                <div
                  className="flex flex-wrap items-center gap-2 text-lg font-display font-bold"
                  style={{ color: primary }}
                >
                  <UserCheck className="w-5 h-5 text-[#0D6E52] shrink-0" />
                  {isLoggedParentDashboard ? (
                    <span>{c.workspaceTitleParent}</span>
                  ) : (
                    <span>
                      {c.workspaceTitleStudent} · {activeChildGroup.studentName}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                  {isLoggedParentDashboard
                    ? `${accountProfile?.fullName || activeChildGroup.parentName || 'ولي الأمر'} · عدد الأبناء: ${childrenGroups.length} · إجمالي المواد المسجلة: ${enrollments.length}`
                    : `${activeChildGroup.studentName} · ${activeChildGroup.gradeLevel} · ${accountProfile?.phone || enrollments[0]?.phone || ''} · المواد المسجلة: ${activeChildSubjects.length}`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isLoggedParentDashboard && (
                  <button
                    type="button"
                    onClick={() =>
                      showRegisterForm && registerIntent === 'child'
                        ? setShowRegisterForm(false)
                        : openQuickRegistration('child')
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-white text-xs font-bold rounded-lg hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
                    style={{ backgroundColor: primary }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{c.addChildBtn}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    showRegisterForm && registerIntent === 'subject'
                      ? setShowRegisterForm(false)
                      : openQuickRegistration('subject')
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer whitespace-nowrap shrink-0"
                  style={{ color: primary }}
                >
                  <Plus className="w-3.5 h-3.5" style={{ color: accent }} />
                  <span>{c.addSubjectBtn}</span>
                </button>

                {!confirmResetAccount ? (
                  <button
                    type="button"
                    onClick={() => setConfirmResetAccount(true)}
                    className="px-2.5 py-2 text-xs text-[#64748B] hover:text-[#0F1E2E] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    تبديل الحساب
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={handleResetLocalAccount}
                      className="px-2.5 py-1.5 bg-[#FEF2F2] text-[#B91C1C] font-bold rounded-md cursor-pointer whitespace-nowrap shrink-0"
                    >
                      تأكيد الخروج
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetAccount(false)}
                      className="px-2 py-1.5 text-[#64748B] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      إلغاء
                    </button>
                  </div>
                )}
              </div>
            </div>

            {regSuccessCount > 0 && (
              <div className="px-4 py-2.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#0D6E52] tabular-nums">
                تم تسجيل {regSuccessCount} {regSuccessCount === 1 ? 'مادة' : 'مواد'} بنجاح لملف {activeChildGroup.studentName} وإضافتها إلى لوحة المتابعة.
              </div>
            )}

            {/* PARENT DASHBOARD LEVEL 1: Independent Cards for Each Child (الابن الأول، الابن الثاني...) */}
            {isLoggedParentDashboard && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#4A5568]">
                    ملفات الأبناء المستقلة ({childrenGroups.length}) — اضغط على أي ابن لعرض مواده ومعلميه وحالته:
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {childrenGroups.map((child, childIndex) => {
                    const isActive = child.studentName === activeChildGroup.studentName;
                    const levels = child.items
                      .map((i) => i.overallLevelPercent)
                      .filter((n): n is number => typeof n === 'number');
                    const avgChildLevel =
                      levels.length > 0
                        ? Math.round(levels.reduce((s, n) => s + n, 0) / levels.length)
                        : null;
                    const hasAlerts = child.items.some((i) => Boolean(i.recentAlertMessage));

                    return (
                      <button
                        key={child.studentName}
                        type="button"
                        onClick={() => {
                          setActiveChildName(child.studentName);
                          setActiveSubjectCardId(child.items[0]?.cardId || '');
                          chooseGrade(child.gradeLevel);
                        }}
                        className={`p-4 ${cardRadiusClass} border text-right flex flex-col justify-between gap-3 transition-all cursor-pointer ${
                          isActive
                            ? 'bg-[#FAF5EB] border-[#9E7221]'
                            : 'bg-[#FAF8F5] border-[#E5E0D5] hover:border-[#0B3B32]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: isActive ? primary : '#FFFFFF',
                                color: isActive ? '#F5D08A' : primary,
                                border: isActive ? 'none' : '1px solid #D8D1C4',
                              }}
                            >
                              <GraduationCap className="w-6 h-6" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold" style={{ color: accent }}>
                                {getChildOrdinalLabel(childIndex)}
                              </p>
                              <p
                                className="font-display text-base font-bold truncate"
                                style={{ color: primary }}
                              >
                                {child.studentName}
                              </p>
                            </div>
                          </div>

                          {avgChildLevel !== null && (
                            <span className="font-mono text-sm font-bold text-[#0D6E52] tabular-nums shrink-0">
                              {avgChildLevel}%
                            </span>
                          )}
                        </div>

                        <div className="pt-2.5 border-t border-[#E5E0D5]/70 space-y-1 text-[11px] text-[#4A5568]">
                          <p className="truncate tabular-nums">
                            {child.gradeLevel} · {child.items.length}{' '}
                            {child.items.length === 1 ? 'مادة' : 'مواد'}
                          </p>
                          <p className="text-[#64748B] truncate">
                            {child.items.map((i) => `${i.subjectName} (${i.teacherName})`).join(' · ')}
                          </p>
                          {hasAlerts && (
                            <p className="text-[#B45309] font-semibold">
                              توجد متابعة أو تنبيه جديد من المعلم
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ACTIVE PROFILE OVERVIEW: Registered Subjects + Responsible Teacher per Subject + Important Follow-ups */}
            <div className="space-y-3 pt-2 border-t border-[#E5E0D5]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#4A5568]">
                  {isLoggedParentDashboard
                    ? `مواد ومعلمو ${activeChildGroup.studentName} (${activeChildSubjects.length}):`
                    : `موادك المسجلة والمعلم المسؤول عن كل مادة (${activeChildSubjects.length}):`}
                </p>
                <span className="text-[11px] text-[#64748B]">
                  اضغط على أي مادة لفتح جدولها وتقييمها وتنبيهاتها الكاملة
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {activeChildSubjects.map((subj) => {
                  const isActive = subj.cardId === activeSubjectCard.cardId;
                  return (
                    <button
                      key={subj.cardId}
                      type="button"
                      onClick={() => {
                        setActiveSubjectCardId(subj.cardId);
                        chooseGrade(subj.gradeLevel);
                      }}
                      className={`p-4 ${cardRadiusClass} border text-right transition-colors cursor-pointer space-y-2 ${
                        isActive
                          ? 'bg-white border-2'
                          : 'bg-[#FAF8F5] border-[#E5E0D5] hover:border-[#0B3B32]'
                      }`}
                      style={isActive ? { borderColor: primary } : undefined}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-display text-base font-bold" style={{ color: primary }}>
                            {subj.subjectName}
                          </p>
                          <p className="text-xs font-semibold mt-0.5" style={{ color: accent }}>
                            {subj.teacherName}
                          </p>
                        </div>
                        {typeof subj.overallLevelPercent === 'number' ? (
                          <span className="font-mono text-sm font-bold text-[#0D6E52] tabular-nums">
                            {subj.overallLevelPercent}%
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-[#64748B]">
                            {subj.status}
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-[#64748B] pt-1.5 border-t border-[#E5E0D5]/70 flex items-center justify-between gap-2">
                        <span>{subj.academicStatus ? `التقدير: ${subj.academicStatus}` : subj.gradeLevel}</span>
                        {subj.recentAlertTitle && (
                          <span className="font-semibold text-[#B45309] truncate max-w-[140px]">
                            {subj.recentAlertTitle}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* LEVEL 3: Complete Focused Per-Subject Hub (Schedules, Live % Metrics, Alerts & Follow-ups, Summaries) */}
            {(() => {
              const matchCardEntity = (
                itemGrade: string | undefined,
                itemTeacherId: string | undefined,
                primaryText: string | undefined,
                secondaryText?: string
              ) => {
                if (!matchesGradeFilter(itemGrade, activeSubjectCard.gradeLevel)) return false;
                if (
                  activeSubjectCard.teacherId &&
                  itemTeacherId &&
                  itemTeacherId === activeSubjectCard.teacherId
                ) {
                  return true;
                }
                return (
                  matchesSubjectFilter(primaryText, activeSubjectCard.subjectName) ||
                  matchesSubjectFilter(secondaryText, activeSubjectCard.subjectName) ||
                  (Boolean(activeSubjectCard.teacherName) &&
                    ((primaryText && primaryText.includes(activeSubjectCard.teacherName)) ||
                      (secondaryText && secondaryText.includes(activeSubjectCard.teacherName))))
                );
              };

              const subjectSchedules = schedules
                .filter((s) =>
                  matchCardEntity(s.gradeLevel, s.teacherId, s.title, s.instructor)
                )
                .sort((a, b) => getDayOrderIndex(a.dayOfWeek) - getDayOrderIndex(b.dayOfWeek));

              const subjectAnnouncements = announcements
                .filter((a) => {
                  if (!matchesGradeFilter(a.gradeLevel, activeSubjectCard.gradeLevel)) return false;
                  if (
                    activeSubjectCard.teacherId &&
                    a.teacherId &&
                    a.teacherId === activeSubjectCard.teacherId
                  ) {
                    return true;
                  }
                  if (
                    matchesSubjectFilter(a.title, activeSubjectCard.subjectName) ||
                    matchesSubjectFilter(a.body, activeSubjectCard.subjectName)
                  ) {
                    return true;
                  }
                  return a.gradeLevel === 'الكل' || a.category === 'موعد امتحان';
                })
                .sort((a, b) => Number(b.isPinned) - Number(a.isPinned));

              const subjectSummaries = summaries.filter((sum) =>
                matchCardEntity(sum.gradeLevel, sum.teacherId, sum.subject, sum.title)
              );

              const subjectAccomplishments = accomplishments.filter((acc) =>
                matchCardEntity(acc.gradeLevel, acc.teacherId, acc.subjectOrTrack, acc.title)
              );

              const subjectHonors = honors.filter((h) => {
                if (!matchesGradeFilter(h.gradeLevel, activeSubjectCard.gradeLevel)) return false;
                if (activeSubjectCard.teacherId) {
                  return h.teacherId === activeSubjectCard.teacherId;
                }
                return false;
              });

              const matchedTeacher = teachers.find(
                (t) =>
                  (activeSubjectCard.teacherId && t.id === activeSubjectCard.teacherId) ||
                  t.name === activeSubjectCard.teacherName
              );

              const statusTone =
                activeSubjectCard.status === 'مسجل بالسنتر'
                  ? 'text-[#0D6E52]'
                  : activeSubjectCard.status === 'تم التواصل'
                  ? 'text-[#9E7221]'
                  : 'text-[#4A5568]';

              const hasLiveMetrics =
                typeof activeSubjectCard.overallLevelPercent === 'number' ||
                typeof activeSubjectCard.attendancePercent === 'number' ||
                typeof activeSubjectCard.examAvgPercent === 'number';
              const overallPct = activeSubjectCard.overallLevelPercent;
              const overallTier =
                typeof overallPct === 'number' ? getPercentageTierLabel(overallPct) : null;

              return (
                <div
                  className={`p-5 sm:p-6 bg-[#FAF8F5] border border-[#E5E0D5] ${cardRadiusClass} space-y-5`}
                >
                  {/* Subject Header */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] mb-1">
                        <span className="font-semibold text-[#0F1E2E]">
                          {activeChildGroup.studentName}
                        </span>
                        {activeSubjectCard.studentCode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-bold text-[#8A641E] tabular-nums">
                              كود #{activeSubjectCard.studentCode}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{activeSubjectCard.gradeLevel}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-bold ${statusTone}`}>
                          {activeSubjectCard.status}
                        </span>
                      </div>
                      <h3 className="font-display text-xl sm:text-2xl font-bold" style={{ color: primary }}>
                        {activeSubjectCard.subjectName} — {activeSubjectCard.teacherName}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 self-start md:self-center">
                      <a
                        href={buildPortalUrl({
                          scorecard: activeSubjectCard.cardId,
                          source: 'card',
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap"
                      >
                        <BarChart3 className="w-3.5 h-3.5 text-[#F5D08A]" />
                        <span>عرض التقرير الرقمي الشهري</span>
                        <ExternalLink className="w-3.5 h-3.5 text-[#F5D08A]" />
                      </a>
                      {matchedTeacher && (
                        <button
                          type="button"
                          onClick={() => setSelectedTeacherModal(matchedTeacher)}
                          className="px-4 py-2 bg-white border border-[#D8D1C4] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer whitespace-nowrap"
                          style={{ color: primary }}
                        >
                          ملف المعلم ومواعيده
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Day-1 Competitive Edge: First Session Fingerprint Card */}
                  {activeSubjectCard.dayOneFocusTopic && (
                    <div className="p-4 bg-[#ECFDF5]/60 border border-[#0D6E52]/25 rounded-xl space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#0B3B32] inline-flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4 text-[#9E7221]" />
                          <span>بصمة الحصة الأولى والتشخيص الأولي</span>
                        </span>
                        {activeSubjectCard.dayOneRecordedDate && (
                          <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                            {activeSubjectCard.dayOneRecordedDate}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg">
                          <span className="text-[11px] text-[#64748B] block">حضور البداية</span>
                          <span className="font-bold text-[#0D6E52]">
                            {activeSubjectCard.dayOneAttendance || 'حضر'}
                          </span>
                        </div>
                        <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg">
                          <span className="text-[11px] text-[#64748B] block">التفاعل المبدئي</span>
                          <span className="font-bold text-[#8A641E]">
                            {activeSubjectCard.dayOneEngagement || 'تفاعل جيد'}
                          </span>
                        </div>
                        <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg">
                          <span className="text-[11px] text-[#64748B] block">أول نقطة تركيز</span>
                          <span className="font-bold text-[#0F1E2E]">
                            {activeSubjectCard.dayOneFocusTopic}
                          </span>
                        </div>
                      </div>
                      {activeSubjectCard.dayOneWelcomeNote && (
                        <p className="text-xs text-[#334155] bg-white/80 p-2.5 rounded-lg border border-[#E5E0D5]">
                          {activeSubjectCard.dayOneWelcomeNote}
                        </p>
                      )}
                    </div>
                  )}

                  {/* 1. Schedules & Group Timings */}
                  {v.studentWorkspaceSchedules && (
                    <div className="pt-4 border-t border-[#E5E0D5] space-y-2.5">
                      <p className="text-xs font-bold text-[#0F1E2E] flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-[#0D6E52]" />
                        <span>
                          مواعيد حصص ومجموعات {activeSubjectCard.subjectName} ({activeSubjectCard.gradeLevel}):
                        </span>
                      </p>
                      {subjectSchedules.length === 0 ? (
                        <p className="text-xs text-[#64748B] bg-white border border-[#E5E0D5] rounded-lg p-3">
                          سيتم تأكيد مواعيد المجموعة معك عبر الهاتف أو ستظهر هنا فور إضافتها من المعلم.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {subjectSchedules.map((sch) => (
                            <div
                              key={sch.id}
                              className="p-3 bg-white border border-[#E5E0D5] rounded-lg flex items-center justify-between gap-2 text-xs"
                            >
                              <div>
                                <p className="font-bold" style={{ color: primary }}>
                                  {sch.groupName || sch.title}
                                </p>
                                <p className="text-[#64748B]">{sch.location}</p>
                              </div>
                              <div className="text-left font-mono font-semibold tabular-nums text-[#0D6E52]">
                                <div>{sch.dayOfWeek}</div>
                                <div>{sch.timeSlot}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2. Student Evaluation, Overall Level % & Attendance/Homework/Exam Metrics */}
                  {v.studentWorkspaceMetrics && (
                    <div className="pt-4 border-t border-[#E5E0D5] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-[#0F1E2E] flex items-center gap-1.5">
                          <Percent className="w-4 h-4 text-[#8A641E]" />
                          <span>تقييم {activeChildGroup.studentName} ونسبته ومستواه في المادة</span>
                        </p>
                        {activeSubjectCard.academicStatus && (
                          <span className="text-xs font-bold text-[#0D6E52]">
                            التقدير العام: {activeSubjectCard.academicStatus}
                          </span>
                        )}
                      </div>

                      {!hasLiveMetrics ? (
                        <div className="p-4 bg-white border border-[#E5E0D5] rounded-xl text-xs text-[#64748B]">
                          لم يتم رصد حصص أو امتحانات لهذه المادة بعد — ستظهر نسب الحضور والواجبات والامتحانات هنا فور تسجيل المعلم لأول حصة.
                        </div>
                      ) : (
                        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 space-y-3.5">
                          {typeof overallPct === 'number' && overallTier && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-[#0F1E2E]">
                                  المستوى العام للطالب في {activeSubjectCard.subjectName}
                                </span>
                                <span className={`font-mono font-bold text-sm tabular-nums ${overallTier.colorClass}`}>
                                  {overallPct}% · {overallTier.label}
                                </span>
                              </div>
                              <div className="h-2.5 bg-[#F3F0EA] rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${overallTier.barClass}`}
                                  style={{ width: `${Math.min(100, Math.max(0, overallPct))}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                            {typeof activeSubjectCard.attendancePercent === 'number' && (
                              <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                                <p className="text-[11px] text-[#64748B]">نسبة الحضور</p>
                                <p className="font-mono text-base font-bold text-[#0D6E52] tabular-nums mt-0.5">
                                  {activeSubjectCard.attendancePercent}%
                                </p>
                                {typeof activeSubjectCard.attendedCount === 'number' &&
                                  typeof activeSubjectCard.totalSessions === 'number' && (
                                    <p className="text-[10px] text-[#64748B] tabular-nums">
                                      {activeSubjectCard.attendedCount} من {activeSubjectCard.totalSessions} حصص
                                    </p>
                                  )}
                              </div>
                            )}

                            {typeof activeSubjectCard.homeworkPercent === 'number' && (
                              <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                                <p className="text-[11px] text-[#64748B]">الالتزام بالواجب</p>
                                <p className="font-mono text-base font-bold text-[#0F1E2E] tabular-nums mt-0.5">
                                  {activeSubjectCard.homeworkPercent}%
                                </p>
                              </div>
                            )}

                            {typeof activeSubjectCard.examAvgPercent === 'number' && (
                              <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                                <p className="text-[11px] text-[#64748B]">متوسط الامتحانات</p>
                                <p className="font-mono text-base font-bold text-[#8A641E] tabular-nums mt-0.5">
                                  {activeSubjectCard.examAvgPercent}%
                                </p>
                              </div>
                            )}

                            {typeof activeSubjectCard.latestExamPercent === 'number' && (
                              <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                                <p className="text-[11px] text-[#64748B] truncate">
                                  {activeSubjectCard.latestExamTitle || 'آخر اختبار'}
                                </p>
                                <p className="font-mono text-base font-bold text-[#0B3B32] tabular-nums mt-0.5">
                                  {activeSubjectCard.latestExamPercent}%
                                </p>
                                {activeSubjectCard.latestExamDate && (
                                  <p className="text-[10px] font-mono text-[#64748B] tabular-nums">
                                    {activeSubjectCard.latestExamDate}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>

                          {activeSubjectCard.teacherFeedbackNote && (
                            <p className="text-xs text-[#334155] bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg p-3 leading-relaxed">
                              <strong style={{ color: primary }}>ملاحظة المعلم: </strong>
                              {activeSubjectCard.teacherFeedbackNote}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* 3. Exam Dates & Parent/Student Alerts */}
                  {v.studentWorkspaceAlerts && (
                    <div className="pt-4 border-t border-[#E5E0D5] space-y-2.5">
                      <p className="text-xs font-bold text-[#0F1E2E] flex items-center gap-1.5">
                        <BellRing className="w-4 h-4 text-[#B91C1C]" />
                        <span>أهم التنبيهات والمتابعات ومواعيد الامتحانات الخاصة بالمادة</span>
                      </p>

                      {activeSubjectCard.recentAlertMessage && (
                        <div className="p-3.5 bg-[#FFFBEB] border border-[#F59E0B]/40 rounded-xl space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[#92400E]">
                              {activeSubjectCard.recentAlertTitle || 'تنبيه مباشر من المعلم'}
                            </span>
                            {activeSubjectCard.recentAlertDate && (
                              <span className="font-mono text-[11px] text-[#92400E] tabular-nums">
                                {activeSubjectCard.recentAlertDate}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#78350F] leading-relaxed whitespace-pre-line">
                            {activeSubjectCard.recentAlertMessage}
                          </p>
                        </div>
                      )}

                      {subjectAnnouncements.length === 0 && !activeSubjectCard.recentAlertMessage ? (
                        <p className="text-xs text-[#64748B] bg-white border border-[#E5E0D5] rounded-lg p-3">
                          لا توجد مواعيد امتحانات أو تنبيهات جديدة لهذه المادة حالياً.
                        </p>
                      ) : (
                        subjectAnnouncements.length > 0 && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {subjectAnnouncements.slice(0, 4).map((ann) => (
                              <div
                                key={ann.id}
                                className="p-3.5 bg-white border border-[#E5E0D5] rounded-lg space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B]">
                                  <span className="font-semibold" style={{ color: accent }}>
                                    {ann.category}
                                  </span>
                                  <span className="font-mono tabular-nums">{ann.dateLabel}</span>
                                </div>
                                <p className="font-display text-sm font-bold" style={{ color: primary }}>
                                  {ann.title}
                                </p>
                                <p className="text-xs text-[#4A5568] leading-relaxed whitespace-pre-line">
                                  {ann.body}
                                </p>
                              </div>
                            ))}
                          </div>
                        )
                      )}
                    </div>
                  )}

                  {/* 4. Lesson Summaries & Curriculum Progress Inside Subject Tab */}
                  {v.studentWorkspaceSummaries &&
                    (subjectSummaries.length > 0 || subjectAccomplishments.length > 0) && (
                      <div className="pt-4 border-t border-[#E5E0D5] space-y-2.5">
                        <p className="text-xs font-bold text-[#0F1E2E] flex items-center gap-1.5">
                          <BookOpen className="w-4 h-4 text-[#0B3B32]" />
                          <span>ملخصات الدروس وما أنجزناه في {activeSubjectCard.subjectName}</span>
                        </p>

                        <div className="space-y-2.5">
                          {subjectSummaries.map((sum) => {
                            const isExpanded = expandedSummaryId === sum.id;
                            return (
                              <div
                                key={sum.id}
                                className="bg-white border border-[#E5E0D5] rounded-xl p-3.5 space-y-2"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSummaryId(isExpanded ? null : sum.id)
                                  }
                                  className="w-full flex items-center justify-between gap-2 text-right cursor-pointer"
                                >
                                  <div>
                                    <p className="font-display text-sm font-bold" style={{ color: primary }}>
                                      {sum.title}
                                    </p>
                                    <p className="text-[11px] font-mono text-[#64748B] tabular-nums">
                                      {sum.dateLabel}
                                    </p>
                                  </div>
                                  {isExpanded ? (
                                    <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
                                  )}
                                </button>
                                {isExpanded && (
                                  <div className="pt-2 border-t border-[#E5E0D5] space-y-2 text-xs text-[#334155]">
                                    <p className="leading-relaxed">{sum.summaryText}</p>
                                    {sum.keyPoints && sum.keyPoints.length > 0 && (
                                      <ul className="list-disc list-inside space-y-1 text-[#4A5568]">
                                        {sum.keyPoints.map((kp, i) => (
                                          <li key={i}>{kp}</li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          {subjectAccomplishments.map((acc) => (
                            <div
                              key={acc.id}
                              className="bg-white border border-[#E5E0D5] rounded-xl p-3.5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-bold" style={{ color: primary }}>
                                  {acc.title}
                                </span>
                                <span className="font-mono font-bold text-[#0D6E52] tabular-nums">
                                  {acc.progressPercent}%
                                </span>
                              </div>
                              <p className="text-xs text-[#4A5568]">{acc.description}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* 5. Teacher Honors Inside Subject Card */}
                  {subjectHonors.length > 0 && (
                    <div className="pt-4 border-t border-[#E5E0D5] space-y-2.5">
                      <p className="text-xs font-bold text-[#0F1E2E] flex items-center gap-1.5">
                        <Award className="w-4 h-4 text-[#9E7221]" />
                        <span>
                          تكريمات ولوحة شرف {activeSubjectCard.teacherName} ({activeSubjectCard.subjectName})
                        </span>
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {subjectHonors.map((hon) => (
                          <div
                            key={hon.id}
                            className="p-3.5 bg-white border border-[#9E7221]/40 rounded-xl flex items-start justify-between gap-3"
                          >
                            <div className="flex items-start gap-2.5">
                              {renderHonorTierEmblem(hon.tier)}
                              <div>
                                <p className="font-display text-sm font-bold" style={{ color: primary }}>
                                  {hon.honoreeName}
                                </p>
                                <p className="text-xs font-semibold text-[#0D6E52] mt-0.5">
                                  {hon.title}
                                </p>
                                {hon.description && (
                                  <p className="text-[11px] text-[#4A5568] mt-1">{hon.description}</p>
                                )}
                              </div>
                            </div>
                            <div className="text-left shrink-0">
                              {typeof hon.scorePercent === 'number' && (
                                <p className="font-mono text-sm font-bold text-[#8A641E] tabular-nums">
                                  {hon.scorePercent}%
                                </p>
                              )}
                              <p className="font-mono text-[10px] text-[#64748B] tabular-nums">
                                {hon.dateLabel}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Calm Lock Footer */}
                  <div className="pt-3 border-t border-[#E5E0D5] flex items-center gap-1.5 text-[11px] text-[#64748B]">
                    <Lock className="w-3.5 h-3.5 text-[#9E7221] shrink-0" />
                    <span>البيانات المسجلة مقفلة؛ لتعديل أي مادة يرجى التواصل مع إدارة السنتر.</span>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* E. Hierarchical 3-Level Registration Tree (Grade -> Multi-Subject -> Specialized Teacher per Subject) */}
        {showRegisterForm && (
          <div
            id="registration-form"
            className={`bg-white border ${outerRadiusClass} p-5 sm:p-8`}
            style={{ borderColor: `${accent}66` }}
          >
            <div className="space-y-6">
              {/* Wizard Header */}
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E5E0D5]">
                <div>
                  <p className="text-xs font-semibold mb-1" style={{ color: accent }}>
                    {regRole === 'parent'
                      ? registerIntent === 'child'
                        ? 'إضافة طالب / ابن لحساب ولي الأمر'
                        : 'تسجيل مواد إضافية للابن'
                      : enrollments.length > 0
                      ? 'تسجيل مواد جديدة لحساب الطالب'
                      : 'إنشاء حساب الطالب واختيار المواد'}
                  </p>
                  <h3 className="font-display text-xl sm:text-2xl font-bold" style={{ color: primary }}>
                    {regRole === 'parent'
                      ? 'بيانات الطالب وشجرة اختيار الصف والمواد والمعلمين'
                      : 'بياناتك الأساسية ومسار اختيار الصف والمواد والمعلمين'}
                  </h3>
                  <p className="mt-1 text-xs text-[#4A5568]">
                    اتبع المسار الهرمي: 1) اختر الصف الدراسي فتتفلتر المواد تلقائياً · 2) اختر مادة أو أكثر · 3) حدد المعلم المناسب لكل مادة.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowRegisterForm(false)}
                  className="p-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-[#4A5568] hover:text-[#0F1E2E] cursor-pointer shrink-0"
                  aria-label="إغلاق النموذج"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handlePortalRegister} className="space-y-6">
                {/* Role switcher only before any account exists */}
                {!accountProfile && enrollments.length === 0 && (
                  <div className="grid grid-cols-2 gap-2 p-1 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl max-w-md">
                    <button
                      type="button"
                      onClick={() => setRegRole('student')}
                      className={`py-2 px-3 text-xs font-bold rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                        regRole === 'student' ? 'text-white' : 'text-[#4A5568]'
                      }`}
                      style={regRole === 'student' ? { backgroundColor: primary } : undefined}
                    >
                      أنا طالب (أسجل لنفسي)
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegRole('parent')}
                      className={`py-2 px-3 text-xs font-bold rounded-lg cursor-pointer transition-colors whitespace-nowrap ${
                        regRole === 'parent' ? 'text-white' : 'text-[#4A5568]'
                      }`}
                      style={regRole === 'parent' ? { backgroundColor: primary } : undefined}
                    >
                      أنا ولي أمر
                    </button>
                  </div>
                )}

                {/* Basic Identity Inputs (Student details OR New Child name under Parent Account) */}
                <div className="p-4 sm:p-5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-4">
                  <p className="text-xs font-bold text-[#0F1E2E]">
                    {regRole === 'parent'
                      ? 'البيانات الأساسية لولي الأمر والطالب / الابن'
                      : 'البيانات الأساسية للطالب'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#334155] mb-1">
                        {regRole === 'parent' ? 'اسم ولي الأمر *' : 'اسم الطالب بالكامل *'}
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={FIELD_LIMITS.fullNameMax}
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder={regRole === 'parent' ? 'اسم ولي الأمر' : 'الاسم الثلاثي للطالب'}
                        className="w-full px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm"
                      />
                    </div>

                    {regRole === 'parent' && (
                      <div>
                        <label className="block text-xs font-semibold text-[#334155] mb-1">
                          اسم الطالب / الابن *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={FIELD_LIMITS.fullNameMax}
                          value={regStudentName}
                          onChange={(e) => setRegStudentName(e.target.value)}
                          placeholder="أدخل اسم الابن المراد متابعته"
                          className="w-full px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-[#334155] mb-1">
                        رقم للتواصل (واتساب / اتصال) *
                      </label>
                      <input
                        type="tel"
                        required
                        maxLength={FIELD_LIMITS.parentPhoneMax}
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="010xxxxxxxx"
                        className="w-full px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* HIERARCHICAL TREE PATH BREADCRUMB */}
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#4A5568] px-1">
                  <span style={{ color: primary }}>1. {regGrade}</span>
                  <ChevronLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span style={{ color: Object.keys(selectedSubjectTeachers).length > 0 ? primary : '#64748B' }}>
                    2. المواد المختارة ({Object.keys(selectedSubjectTeachers).length})
                  </span>
                  <ChevronLeft className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span style={{ color: activeSubjectInfo ? accent : '#64748B' }}>
                    3. {activeSubjectInfo ? `معلم ${activeSubjectInfo.subject}` : 'اختر المعلم لكل مادة'}
                  </span>
                </div>

                {/* LEVEL 1: Grade / Stage Selection */}
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-bold" style={{ color: accent }}>
                      المستوى الأول · المرحلة الدراسية / الصف
                    </p>
                    <h4 className="font-display text-base font-bold mt-0.5" style={{ color: primary }}>
                      اختر الصف الدراسي أولاً لتصفية المواد المتاحة تلقائياً
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {[
                      { title: 'المرحلة الابتدائية', items: GRADE_LEVELS.slice(0, 3) },
                      { title: 'المرحلة الإعدادية', items: GRADE_LEVELS.slice(3, 6) },
                      { title: 'المرحلة الثانوية', items: GRADE_LEVELS.slice(6, 9) },
                    ].map((stage) => (
                      <div
                        key={stage.title}
                        className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-2"
                      >
                        <p className="text-[11px] font-bold text-[#64748B]">{stage.title}</p>
                        <div className="grid grid-cols-3 gap-2">
                          {stage.items.map((grade) => {
                            const active = regGrade === grade;
                            return (
                              <button
                                key={grade}
                                type="button"
                                onClick={() => setRegGrade(grade)}
                                className={`px-2 py-2 text-[11px] font-bold rounded-lg border transition-colors cursor-pointer text-center ${
                                  active
                                    ? 'text-white'
                                    : 'bg-white border-[#D8D1C4] text-[#334155] hover:border-[#0B3B32]'
                                }`}
                                style={active ? { backgroundColor: primary, borderColor: primary } : undefined}
                              >
                                {grade.replace('الصف ', '')}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* LEVEL 2: Filtered Subjects for Chosen Grade (Multi-Select) */}
                <div className="space-y-3 pt-2 border-t border-[#E5E0D5]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold" style={{ color: accent }}>
                        المستوى الثاني · المواد الدراسية المتاحة لـ {regGrade}
                      </p>
                      <h4 className="font-display text-base font-bold mt-0.5" style={{ color: primary }}>
                        اضغط لاختيار مادة أو أكثر في نفس الوقت — وعند الضغط تظهر قائمة مدرسيها
                      </h4>
                    </div>
                    <span className="text-xs font-mono font-bold text-[#0D6E52] tabular-nums">
                      تم اختيار {Object.keys(selectedSubjectTeachers).length} من {subjectsForSelectedGrade.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                    {subjectsForSelectedGrade.map(({ subject, matchingTeachers, scheduleCount }) => {
                      const assigned = selectedSubjectTeachers[subject];
                      const isPicked = Boolean(assigned);
                      const isFocused = activeSubjectInfo?.subject === subject;

                      return (
                        <div
                          key={subject}
                          className={`rounded-xl border p-3 transition-all flex flex-col justify-between gap-2 ${
                            isPicked
                              ? 'bg-[#ECFDF5]/60 border-2'
                              : isFocused
                              ? 'bg-[#FAF5EB] border-[#9E7221]'
                              : 'bg-[#FAF8F5] border-[#E5E0D5] hover:border-[#0B3B32]'
                          }`}
                          style={isPicked ? { borderColor: primary } : undefined}
                        >
                          <button
                            type="button"
                            onClick={() => toggleSubjectSelection(subject)}
                            className="text-right cursor-pointer w-full space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-display text-sm font-bold" style={{ color: primary }}>
                                {subject}
                              </span>
                              {isPicked && <CheckCircle2 className="w-4 h-4 text-[#0D6E52] shrink-0" />}
                            </div>
                            <p className="text-[11px] text-[#64748B] tabular-nums">
                              {matchingTeachers.length > 0
                                ? `${matchingTeachers.length} معلم متاح`
                                : 'تنسيق بالسنتر'}
                              {scheduleCount > 0 ? ` · ${scheduleCount} مواعيد` : ''}
                            </p>
                          </button>

                          {isPicked && assigned && (
                            <div className="pt-2 border-t border-[#E5E0D5] flex items-center justify-between gap-1 text-[11px]">
                              <button
                                type="button"
                                onClick={() => setActivePickerSubject(subject)}
                                className="font-bold text-right truncate hover:underline cursor-pointer"
                                style={{ color: accent }}
                              >
                                {assigned.teacherName}
                              </button>
                              <button
                                type="button"
                                onClick={() => setActivePickerSubject(subject)}
                                className="text-[10px] font-semibold text-[#0B3B32] shrink-0 cursor-pointer hover:underline"
                              >
                                تغيير
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* LEVEL 3: Specialized Teachers for Focused Subject */}
                {activeSubjectInfo && (
                  <div className="space-y-3 p-4 sm:p-5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold" style={{ color: accent }}>
                          المستوى الثالث · المعلمون المتخصصون في مادة {activeSubjectInfo.subject}
                        </p>
                        <h4 className="font-display text-base font-bold mt-0.5" style={{ color: primary }}>
                          اختر المعلم المناسب لمادة {activeSubjectInfo.subject} ({regGrade})
                        </h4>
                      </div>

                      {!selectedSubjectTeachers[activeSubjectInfo.subject] && (
                        <span className="text-[11px] text-[#64748B]">
                          اضغط على أي معلم لإضافة المادة بالمعلم مباشرة
                        </span>
                      )}
                    </div>

                    {activeSubjectInfo.matchingTeachers.length === 0 ? (
                      <div className="p-4 bg-white border border-dashed border-[#CBD5E1] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                        <span className="text-[#4A5568]">
                          سيتم تنسيق مادة {activeSubjectInfo.subject} لـ {regGrade} من خلال إدارة السنتر فور استلام الطلب.
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            assignTeacherForSubject(
                              activeSubjectInfo.subject,
                              '',
                              `معلم مادة ${activeSubjectInfo.subject}`
                            )
                          }
                          className="px-3.5 py-2 text-white font-bold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                          style={{ backgroundColor: primary }}
                        >
                          اعتماد المادة عبر إدارة السنتر
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {activeSubjectInfo.matchingTeachers.map((teacher) => {
                          const isChosenTeacher =
                            selectedSubjectTeachers[activeSubjectInfo.subject]?.teacherId === teacher.id;
                          const teacherGradeSchedules = schedules.filter(
                            (s) =>
                              matchesGradeFilter(s.gradeLevel, regGrade) &&
                              ((s.teacherId && s.teacherId === teacher.id) ||
                                s.instructor.includes(teacher.name))
                          );

                          return (
                            <button
                              key={teacher.id}
                              type="button"
                              onClick={() =>
                                assignTeacherForSubject(
                                  activeSubjectInfo.subject,
                                  teacher.id,
                                  teacher.name
                                )
                              }
                              className={`p-4 rounded-xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                                isChosenTeacher
                                  ? 'bg-white border-2'
                                  : 'bg-white border-[#E5E0D5] hover:border-[#0B3B32]'
                              }`}
                              style={isChosenTeacher ? { borderColor: primary } : undefined}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  {teacher.photoUrl ? (
                                    <img
                                      src={teacher.photoUrl}
                                      alt={teacher.name}
                                      referrerPolicy="no-referrer"
                                      className="w-11 h-11 rounded-lg object-cover shrink-0 border border-[#E5E0D5]"
                                    />
                                  ) : (
                                    <div
                                      className="w-11 h-11 rounded-lg flex items-center justify-center shrink-0"
                                      style={{
                                        backgroundColor: isChosenTeacher ? primary : '#FAF8F5',
                                        color: isChosenTeacher ? '#F5D08A' : primary,
                                      }}
                                    >
                                      <UserCircle2 className="w-6 h-6" />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="font-display text-sm font-bold truncate" style={{ color: primary }}>
                                      {teacher.name}
                                    </p>
                                    <p className="text-[11px] font-semibold" style={{ color: accent }}>
                                      معلم {teacher.subject}
                                    </p>
                                  </div>
                                </div>
                                {isChosenTeacher && (
                                  <CheckCircle2 className="w-5 h-5 text-[#0D6E52] shrink-0" />
                                )}
                              </div>

                              {teacher.bio && (
                                <p className="text-[11px] text-[#4A5568] line-clamp-2 leading-relaxed">
                                  {teacher.bio}
                                </p>
                              )}

                              <div className="pt-2 border-t border-[#E5E0D5]/70 text-[11px] text-[#64748B] tabular-nums">
                                {teacherGradeSchedules.length > 0
                                  ? teacherGradeSchedules
                                      .slice(0, 2)
                                      .map((s) => `${s.dayOfWeek} ${s.timeSlot}`)
                                      .join(' · ')
                                  : 'يتم تحديد موعد المجموعة عند التأكيد'}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Selected Subjects & Teachers Summary Bar */}
                {Object.keys(selectedSubjectTeachers).length > 0 && (
                  <div className="p-4 bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl space-y-2">
                    <p className="text-xs font-bold text-[#0B3B32] tabular-nums">
                      ملخص المواد المختارة لـ {regGrade} ({Object.keys(selectedSubjectTeachers).length}):
                    </p>
                    <div className="divide-y divide-[#A7F3D0]/60">
                      {Object.entries(selectedSubjectTeachers).map(([sub, info]) => (
                        <div
                          key={sub}
                          className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <span className="font-bold text-[#0F1E2E]">{sub}</span>
                            <span className="text-[#64748B] mx-1.5">·</span>
                            <span className="font-semibold text-[#0D6E52]">{info.teacherName}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setActivePickerSubject(sub)}
                              className="text-[11px] font-semibold text-[#8A641E] hover:underline cursor-pointer"
                            >
                              تغيير المدرس
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSubjectSelection(sub)}
                              className="text-[11px] font-semibold text-[#B91C1C] hover:underline cursor-pointer"
                            >
                              إزالة
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {regError && (
                  <div className="p-3 rounded-lg bg-[#FEF2F2] text-xs font-semibold text-[#B91C1C]">
                    {regError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={regSubmitting}
                  className="w-full py-3 px-5 text-white text-sm font-bold rounded-lg disabled:opacity-50 cursor-pointer"
                  style={{ backgroundColor: accent }}
                >
                  {regSubmitting
                    ? 'جاري حفظ البيانات وإرسال التسجيل...'
                    : Object.keys(selectedSubjectTeachers).length > 1
                    ? `تأكيد تسجيل ${Object.keys(selectedSubjectTeachers).length} مواد والدخول للوحة المتابعة`
                    : 'تأكيد التسجيل والدخول للوحة المتابعة'}
                </button>
              </form>
            </div>
          </div>
        )}
      </section>
      )}

      {/* Teacher General Info & Schedule Profile Modal */}
      {selectedTeacherModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setSelectedTeacherModal(null)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E5E0D5] max-w-xl w-full overflow-hidden max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative h-56 bg-[#F3F0EA]">
              {selectedTeacherModal.photoUrl ? (
                <img
                  src={selectedTeacherModal.photoUrl}
                  alt={selectedTeacherModal.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div
                  className="w-full h-full flex items-center justify-center"
                  style={{
                    background: `linear-gradient(145deg, ${primary} 0%, #093029 65%, ${accent}33 100%)`,
                  }}
                >
                  <UserCircle2 className="w-20 h-20 text-[#F5D08A]" />
                </div>
              )}
              <button
                type="button"
                onClick={() => setSelectedTeacherModal(null)}
                className="absolute top-3 left-3 p-2 bg-white/90 text-[#0F1E2E] rounded-full hover:bg-white cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-black/80 via-black/40 to-transparent text-white">
                <h3 className="font-display text-2xl font-bold">{selectedTeacherModal.name}</h3>
                <p className="text-sm font-medium text-[#F5D08A]">
                  معلم {selectedTeacherModal.subject}
                  {selectedTeacherModal.title ? ` · ${selectedTeacherModal.title}` : ''}
                </p>
              </div>
            </div>

            <div className="p-6 space-y-5">
              <div>
                <h4 className="text-xs font-bold text-[#64748B] mb-1.5">نبذة عامة عن المعلم</h4>
                <p className="text-sm text-[#1E293B] leading-relaxed whitespace-pre-line">
                  {selectedTeacherModal.bio || 'عضو هيئة التدريس بسنتر نيو أكاديمي.'}
                </p>
              </div>

              {selectedTeacherModal.highlights && (
                <div className="flex items-start gap-2 text-xs font-semibold text-[#0D6E52] bg-[#ECFDF5] p-3.5 rounded-xl">
                  <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{selectedTeacherModal.highlights}</span>
                </div>
              )}

              {selectedTeacherModal.phone && (
                <div className="flex items-center gap-2 text-sm text-[#334155]">
                  <Phone className="w-4 h-4 text-[#9E7221]" />
                  <span>التواصل:</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {selectedTeacherModal.phone}
                  </span>
                </div>
              )}

              <div>
                <h4 className="text-xs font-bold text-[#64748B] mb-2">
                  مواعيد الحصص المتاحة في السنتر
                </h4>
                {teacherModalSchedules.length === 0 ? (
                  <p className="text-xs text-[#64748B] bg-[#FAF8F5] p-3 rounded-lg border border-[#E5E0D5]">
                    يتم التنسيق للمواعيد عند إرسال طلب التسجيل مع المعلم.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {teacherModalSchedules.map((sch) => (
                      <div
                        key={sch.id}
                        className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#0F1E2E]">{sch.title}</p>
                          <p className="text-[#64748B]">
                            {sch.gradeLevel || 'جميع الصفوف'} · {sch.groupName}
                          </p>
                        </div>
                        <div className="text-left font-mono text-[#0D6E52] font-semibold">
                          <div>{sch.dayOfWeek}</div>
                          <div>{sch.timeSlot}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-[#E5E0D5] flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedTeacherModal(null)}
                  className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
                >
                  إغلاق
                </button>
                <a
                  href={buildPortalUrl({ teacher: selectedTeacherModal.id })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#FAF8F5] border border-[#0B3B32] text-sm font-semibold rounded-lg cursor-pointer"
                  style={{ color: primary }}
                >
                  <span>دخول صفحة المعلم والسنين</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => startEnrollmentWithTeacher(selectedTeacherModal)}
                  className="px-5 py-2 text-white text-sm font-semibold rounded-lg hover:opacity-90 cursor-pointer"
                  style={{ backgroundColor: primary }}
                >
                  {!v.roleGatewayCards && !hasActiveAccountOrEnrollments
                    ? `مراسلة بخصوص مادة ${selectedTeacherModal.subject}`
                    : `التسجيل في مادة ${selectedTeacherModal.subject}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating Support Message Trigger Button (Zero registration required) */}
      {v.supportFloatingBtn && (
        <button
          type="button"
          onClick={() => {
            setSupError(null);
            setSupSuccess(false);
            setSupportQuickModalOpen(true);
          }}
          className="fixed bottom-5 left-5 z-40 inline-flex items-center gap-2 px-4 py-3 text-white text-xs sm:text-sm font-bold rounded-full shadow-lg hover:opacity-95 transition-transform hover:-translate-y-0.5 cursor-pointer"
          style={{ backgroundColor: primary }}
          aria-label="كلم الدعم أو أرسل رسالة للسنتر"
        >
          <MessageSquare className="w-4 h-4 text-[#F5D08A]" />
          <span>كلم الدعم</span>
        </button>
      )}

      {/* Quick Support Message Modal (accessible from anywhere via message icon) */}
      {supportQuickModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setSupportQuickModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E5E0D5] max-w-lg w-full overflow-hidden max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-6 py-4 text-white flex items-center justify-between gap-3"
              style={{ backgroundColor: primary }}
            >
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-5 h-5 text-[#F5D08A]" />
                <div>
                  <h3 className="font-display text-lg font-bold">{c.supportTitle}</h3>
                  <p className="text-[11px] text-white/80">
                    رسالة سريعة مباشرة لإدارة السنتر أو المعلم
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSupportQuickModalOpen(false)}
                className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                aria-label="إغلاق نافذة الدعم"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSupportSubmit} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">الاسم</label>
                  <input
                    type="text"
                    required
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    placeholder="اكتب اسمك..."
                    className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    رقم الهاتف / واتساب
                  </label>
                  <input
                    type="tel"
                    required
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="01xxxxxxxxx"
                    className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">الصفة</label>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F3F0EA] rounded-lg">
                    {(['طالب', 'ولي أمر', 'زائر'] as SupportSenderRole[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSupRole(r)}
                        className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                          supRole === r ? 'bg-white shadow-xs' : 'text-[#4A5568]'
                        }`}
                        style={supRole === r ? { color: primary } : undefined}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    المعلم / المادة المقصودة
                  </label>
                  <select
                    value={supTeacherId ? `teacher:${supTeacherId}` : supSubjectName}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        setSupSubjectName('');
                        setSupTeacherId('');
                        setSupTeacherName('');
                        return;
                      }
                      if (val.startsWith('teacher:')) {
                        const tId = val.slice(8);
                        const match = teachers.find((t) => t.id === tId);
                        if (match) {
                          setSupTeacherId(match.id);
                          setSupTeacherName(match.name);
                          setSupSubjectName(match.subject);
                          return;
                        }
                      }
                      setSupTeacherId('');
                      setSupTeacherName('');
                      setSupSubjectName(val);
                    }}
                    className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                  >
                    <option value="">اختر المعلم أو المادة...</option>
                    {teachers.map((t) => (
                      <option key={t.id} value={`teacher:${t.id}`}>
                        {t.subject} — {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  رسالتك أو استفسارك
                </label>
                <textarea
                  required
                  rows={3}
                  value={supMessage}
                  onChange={(e) => setSupMessage(e.target.value)}
                  placeholder="اكتب ما تحتاج الاستفسار عنه..."
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>

              {supError && (
                <div className="p-3 rounded-lg bg-[#FEF2F2] text-xs font-semibold text-[#B91C1C]">
                  {supError}
                </div>
              )}

              {supSuccess && (
                <div className="p-3 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#0D6E52]">
                  تم استلام رسالتك بنجاح! سيتواصل معك الفريق في أقرب وقت.
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E5E0D5]">
                <button
                  type="button"
                  onClick={() => setSupportQuickModalOpen(false)}
                  className="px-4 py-2 border border-[#D8D1C4] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  إغلاق
                </button>
                <button
                  type="submit"
                  disabled={supSubmitting}
                  className="px-5 py-2 text-white text-xs font-bold rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                  style={{ backgroundColor: accent }}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{supSubmitting ? 'جاري الإرسال...' : c.supportBtnLabel}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Monthly Digital Performance Scorecard Modal */}
      {scorecardModalCard && (() => {
        const adapted = adaptEnrollmentCardToScorecard(
          {
            cardId: scorecardModalCard.cardId,
            studentName: extractStudentName(scorecardModalCard),
            studentCode: scorecardModalCard.studentCode,
            parentName: extractParentName(scorecardModalCard),
            gradeLevel: scorecardModalCard.gradeLevel,
            subjectName: scorecardModalCard.subjectName,
            teacherId: scorecardModalCard.teacherId,
            teacherName: scorecardModalCard.teacherName,
            academicStatus: scorecardModalCard.academicStatus,
            overallLevelPercent: scorecardModalCard.overallLevelPercent,
            attendancePercent: scorecardModalCard.attendancePercent,
            attendedCount: scorecardModalCard.attendedCount,
            totalSessions: scorecardModalCard.totalSessions,
            homeworkPercent: scorecardModalCard.homeworkPercent,
            examAvgPercent: scorecardModalCard.examAvgPercent,
            latestExamTitle: scorecardModalCard.latestExamTitle,
            latestExamPercent: scorecardModalCard.latestExamPercent,
            latestExamDate: scorecardModalCard.latestExamDate,
            teacherFeedbackNote: scorecardModalCard.teacherFeedbackNote,
            monthlyDue: scorecardModalCard.monthlyDue,
            monthlyPaid: scorecardModalCard.monthlyPaid,
            tuitionStatus: scorecardModalCard.tuitionStatus,
            dayOneAttendance: scorecardModalCard.dayOneAttendance,
            dayOneEngagement: scorecardModalCard.dayOneEngagement,
            dayOneFocusTopic: scorecardModalCard.dayOneFocusTopic,
            dayOneWelcomeNote: scorecardModalCard.dayOneWelcomeNote,
            dayOneRecordedDate: scorecardModalCard.dayOneRecordedDate,
          },
          teachers
        );
        return (
          <StudentDigitalScorecard
            student={adapted.student}
            teacher={adapted.teacher}
            sessions={adapted.sessions}
            term={adapted.term}
            monthLabel={adapted.monthLabel}
            onClose={() => setScorecardModalCard(null)}
          />
        );
      })()}
    </div>
  );
};
