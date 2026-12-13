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
  UserPlus,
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
  hasSocialLinks,
} from '../types';
import { StudentDigitalScorecard } from './center/StudentDigitalScorecard';
import { SocialLinksBar } from './SocialLinksBar';
import { adaptEnrollmentCardToScorecard } from '../utils/firestoreScorecardAdapter';
import { buildPortalUrl, type ParsedPortalUrlParams } from '../utils/portalUrls';
import { renderPortalSubPage } from './portal/PortalSubPageView';
import { getDayOrderIndex, renderHonorTierEmblem } from './portal/portalHelpers';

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
    }, 620);
  };

  useEffect(() => {
    if (!showIntroSplash) return;
    const exitTimer = window.setTimeout(() => {
      dismissIntroSplash();
    }, 2000);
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
                className={`min-w-[265px] w-[275px] md:w-auto shrink-0 snap-start bg-white border border-[#EDE6D8] shadow-[0_14px_34px_rgba(11,59,50,0.13)] ${outerRadiusClass} overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5 hover:border-[#C7BFA9]`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedTeacherModal(teacher)}
                  className="text-right cursor-pointer group focus:outline-none block w-full"
                >
                  <div className="aspect-square w-full bg-white relative overflow-hidden pt-3 text-center">
                    <span
                      className="inline-block rounded-full px-3 py-[2px] text-[11px] font-extrabold tracking-wide"
                      style={{ background: 'linear-gradient(180deg,#C99B4C,#B0863A)', color: primary }}
                    >
                      مستر
                    </span>
                    <h3
                      className="m-0 font-extrabold"
                      style={{
                        fontFamily: '"Baloo Bhaijaan 2", Tajawal, system-ui, sans-serif',
                        fontSize: '30px',
                        lineHeight: 1.18,
                        color: primary,
                      }}
                    >
                      {String(teacher.name || '').replace(/^\s*مستر\s+/, '')}
                    </h3>
                    <p
                      className="m-0 font-bold tracking-wide"
                      style={{ fontFamily: 'Tajawal, system-ui, sans-serif', fontSize: '12px', color: '#9A8A6A' }}
                    >
                      معلم {teacher.subject}
                    </p>
                    {teacher.photoUrl ? (
                      <img
                        src={teacher.photoUrl}
                        alt={teacher.name}
                        referrerPolicy="no-referrer"
                        className="absolute left-1/2 bottom-0 block w-[88%] -translate-x-1/2 transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div
                        className="absolute left-1/2 bottom-0 -translate-x-1/2 w-[74%] aspect-square rounded-full flex items-center justify-center"
                        style={{ background: `linear-gradient(145deg, ${primary} 0%, #093029 65%)` }}
                      >
                        <UserCircle2 className="w-16 h-16" style={{ color: '#F5D08A' }} />
                      </div>
                    )}
                  </div>
                </button>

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
  const portalSubPageCtx = {
    accent,
    accomplishments,
    activeSubjectTabId,
    activeSubjectTeacherId,
    activeTeacherGrade,
    activeTeacherMonth,
    announcements,
    failedTabImageIds,
    honors,
    iconBox,
    openSupportWithContext,
    openTabSummaryId,
    outerRadiusClass,
    portalView,
    primary,
    schedules,
    setActiveTeacherMonth,
    setFailedTabImageIds,
    setOpenTabSummaryId,
    setSelectedTeacherModal,
    setShowAllGradeCards,
    setSummaryMonthFilter,
    setTeacherInnerView,
    showAllGradeCards,
    subjectTabs,
    summaries,
    summaryMonthFilter,
    teacherInnerView,
    teacherPageTabs,
    teachers,
    v,
  };
  const renderSubPageView = () => renderPortalSubPage(portalSubPageCtx);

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
            splashExiting ? 'animate-portal-splash-exit pointer-events-none' : 'animate-portal-backdrop'
          }`}
          style={{
            background: `radial-gradient(circle at 50% 42%, #13594A 0%, ${primary} 55%, #06211C 100%)`,
          }}
        >
          <div className="relative flex flex-col items-center text-center animate-portal-badge animate-portal-headline">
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
                              className={`w-12 h-1
