import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  signInWithCustomToken,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Query,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BellRing,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Palette,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  Users,
  X,
  MessageSquare,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  auth,
  db,
  FIREBASE_PROJECT_ID,
  googleProvider,
  handleFirestoreError,
  isBootstrapAdminEmail,
  OperationType,
} from '../firebase';
import {
  DEFAULT_SITE_APPEARANCE,
  DEFAULT_TEACHER_PROFILES,
  DEFAULT_WHATSAPP_CONFIG,
  emailToTeacherDocId,
  matchesTeacherOwnership,
  resolvePortalAppearance,
  studentBelongsToTeacher,
  todayIsoDate,
  type Accomplishment,
  type AnalysisReportRecord,
  type Announcement,
  type AuditLogEntry,
  type AuthorizedTeacher,
  type CenterAssistantConfig,
  type CenterRule,
  type CenterTemplatesDoc,
  type CenterWhatsAppConfig,
  type ClassGroup,
  type ClassSession,
  type EnrollmentCard,
  type FormResponse,
  type Honor,
  type LessonSummary,
  type MonthlyCenterAnalysis,
  type NormalizedAttendance,
  type NormalizedSession,
  type ParentAlert,
  type PortalRegistration,
  type ScheduleItem,
  type SiteAppearance,
  type Student,
  type StudentAnalysisRecord,
  type StudentRecord,
  type StudentTeacherLink,
  type SubjectTab,
  type SupportMessage,
  type SurveyForm,
  type TeacherPageTab,
  type TeacherProfile,
  type TeacherTask,
  type AbsenceAlert,
} from '../types';
import type { AuditActorContext } from '../utils/auditLog';
import { resolveAssistantConfig } from '../utils/assistantConfig';
import {
  CENTER_TEMPLATES_COLLECTION,
  CENTER_TEMPLATES_DOC_ID,
  resolveTemplatesForTeacher,
} from '../utils/templatesConfig';
import {
  evaluateAllCenterRules,
  getCurrentMonthKey,
} from '../utils/centerRulesAndAnalysisEngine';
import { isSystemConfigTab } from '../utils/methodologyConfig';
import { buildPortalUrl } from '../utils/portalUrls';
import { syncRegistrationsToTeacherSheets } from '../utils/registrationSync';
import { AbsenceAlertsScreen } from './teacher/AbsenceAlertsScreen';
import { AppearanceCustomizer } from './teacher/AppearanceCustomizer';
import { AssistantSettingsScreen } from './teacher/AssistantSettingsScreen';
import { TemplatesSettingsScreen } from './teacher/TemplatesSettingsScreen';
import { AuthorizedTeachersManager } from './teacher/AuthorizedTeachersManager';
import { CenterAssistantScreen } from './teacher/CenterAssistantScreen';
import { GroupsAndRosterManager } from './teacher/GroupsAndRosterManager';
import { ManualLedger } from './teacher/ManualLedger';
import { MonthlyAnalysisScreen } from './teacher/MonthlyAnalysisScreen';
import { TeacherIssuesBox } from './teacher/1-TeacherIssuesBox';
import { QuickTeacherStudents } from './teacher/QuickTeacherStudents';
import { ParentAlertsManager } from './teacher/ParentAlertsManager';
import { PortalContentManager, type ContentSubTab } from './teacher/PortalContentManager';
import { ParentsDirectory } from './teacher/ParentsDirectory';
import { RegistrationsManager } from './teacher/RegistrationsManager';
import { RulesManagerScreen } from './teacher/RulesManagerScreen';
import { SessionTrackerManager } from './teacher/SessionTrackerManager';
import { StudentManager } from './teacher/StudentManager';
import { SubjectTabsManager } from './teacher/SubjectTabsManager';
import { SupportInboxManager } from './teacher/SupportInboxManager';
import { ProblemNoticesHost, reportProblem } from './AppProblemNotice';
import { SurveyBuilderManager } from './teacher/SurveyBuilderManager';
import { TeacherOverview } from './teacher/TeacherOverview';
import { TeacherPageTabsManager } from './teacher/TeacherPageTabsManager';
import { TeachersRosterManager, type ScopedTeacherContext } from './teacher/TeachersRosterManager';
import { CenterStudentsDirectory } from './teacher/CenterStudentsDirectory';

type TeacherSection =
  | 'center_students'
  | 'overview'
  | 'center_assistant'
  | 'assistant_settings'
  | 'templates'
  | 'rules'
  | 'monthly_analysis'
  | 'teacher_page_tabs'
  | 'subject_tabs'
  | 'support_inbox'
  | 'groups'
  | 'sessions'
  | 'students'
  | 'registrations'
  | 'prospects'
  | 'manual'
  | 'honors'
  | 'alerts'
  | 'parent_alerts'
  | 'teacher_issues'
  | 'teachers'
  | 'content'
  | 'surveys'
  | 'appearance'
  | 'access';

interface TeacherDashboardProps {
  user: User | null;
  authReady: boolean;
  initialSection?: string | null;
  redirectAuthError?: unknown;
  onClearRedirectError?: () => void;
  onPreviewForm: (formId: string) => void;
}

const PASSWORD_GATE_STORAGE_KEY = 'na_teacher_gate_verified_v1';

// ---------------------------------------------------------------------------
// Section-scoped Firestore loading.
//
// The dashboard used to attach ~30 collection listeners the moment a teacher was
// verified, so a single page load cost thousands of document reads and used up
// the free Firestore daily quota. Each section now declares the collections it
// renders: a collection stays a live listener only inside the section that edits
// it, is read once (and cached briefly) everywhere else, and is skipped in the
// sections that do not show it. Every section change detaches the old listeners.
// ---------------------------------------------------------------------------
type DataKey =
  | 'students'
  | 'student_records'
  | 'parent_alerts'
  | 'schedules'
  | 'accomplishments'
  | 'announcements'
  | 'summaries'
  | 'honors'
  | 'portal_registrations'
  | 'class_sessions'
  | 'sessions'
  | 'attendance'
  | 'alerts'
  | 'groups_or_classes'
  | 'student_teacher'
  | 'teacher_tasks'
  | 'audit_logs'
  | 'enrollment_cards'
  | 'student_analysis'
  | 'subject_tabs'
  | 'teacher_page_tabs'
  | 'teacher_profiles'
  | 'support_messages'
  | 'teacher_issues'
  | 'forms'
  | 'form_responses'
  | 'rules'
  | 'monthly_analyses'
  | 'analysis_reports'
  | 'authorized_teachers'
  | 'teacher_passcodes';

// Needed by every section: the roster, the loading flag and the nav badges.
const ALWAYS_LOADED: DataKey[] = [
  'students',
  'student_teacher',
  'teacher_profiles',
  'teacher_issues',
];

const SECTION_DATA: Record<string, DataKey[]> = {
  center_students: [],
  students: [
    'student_records',
    'class_sessions',
    'groups_or_classes',
    'portal_registrations',
    'parent_alerts',
    'enrollment_cards',
    'student_analysis',
    'teacher_page_tabs',
  ],
  sessions: [
    'class_sessions',
    'student_records',
    'schedules',
    'groups_or_classes',
    'portal_registrations',
    'enrollment_cards',
    'teacher_page_tabs',
    'teacher_tasks',
    'parent_alerts',
    'sessions',
    'attendance',
  ],
  center_assistant: [
    'parent_alerts',
    'class_sessions',
    'student_records',
    'groups_or_classes',
    'enrollment_cards',
    'portal_registrations',
    'analysis_reports',
  ],
  assistant_settings: [
    'sessions',
    'student_records',
    'groups_or_classes',
    'parent_alerts',
    'enrollment_cards',
    'portal_registrations',
  ],
  alerts: ['alerts', 'sessions', 'attendance', 'class_sessions', 'groups_or_classes'],
  parent_alerts: [
    'parent_alerts',
    'class_sessions',
    'student_records',
    'portal_registrations',
    'teacher_page_tabs',
    'groups_or_classes',
    'alerts',
    'sessions',
    'attendance',
  ],
  teacher_issues: [],
  prospects: ['class_sessions'],
  templates: [],
  teacher_students: [],
  'registrations:registrations': ['portal_registrations'],
  'registrations:support': ['support_messages'],
  'content:portal': ['schedules', 'accomplishments', 'announcements', 'summaries', 'honors'],
  'content:page_tabs': ['teacher_page_tabs'],
  'content:subject_tabs': ['subject_tabs', 'summaries'],
  'content:surveys': ['forms', 'form_responses'],
  'teachers:teachers': [],
  'teachers:appearance': [],
  'teachers:access': ['authorized_teachers', 'teacher_passcodes'],
  rules: ['rules', 'student_records', 'sessions', 'attendance', 'class_sessions'],
  monthly_analysis: [
    'monthly_analyses',
    'rules',
    'student_records',
    'sessions',
    'attendance',
    'class_sessions',
  ],
  'overview:summary': [
    'groups_or_classes',
    'student_records',
    'sessions',
    'class_sessions',
    'schedules',
    'parent_alerts',
    'teacher_page_tabs',
    'portal_registrations',
    'honors',
    'summaries',
    'announcements',
    'accomplishments',
    'teacher_tasks',
    'support_messages',
    'forms',
    'form_responses',
    'audit_logs',
  ],
  'overview:groups': ['groups_or_classes', 'audit_logs'],
  'overview:manual': [
    'student_records',
    'groups_or_classes',
    'class_sessions',
    'parent_alerts',
    'portal_registrations',
  ],
};

// A collection is a live listener only in the section that writes to it; in every
// other section it is a one-time read, so an edit made elsewhere cannot go stale.
const LIVE_SECTIONS: Record<DataKey, string[]> = {
  students: ['students', 'overview'],
  student_records: ['students', 'overview'],
  parent_alerts: ['parent_alerts', 'center_assistant'],
  schedules: ['content'],
  accomplishments: ['content'],
  announcements: ['content'],
  summaries: ['content'],
  honors: ['students', 'content'],
  portal_registrations: ['registrations'],
  class_sessions: ['sessions'],
  sessions: ['sessions'],
  attendance: ['sessions'],
  alerts: ['alerts', 'parent_alerts'],
  groups_or_classes: ['overview'],
  student_teacher: ['overview'],
  teacher_tasks: [],
  audit_logs: ['overview'],
  enrollment_cards: ['registrations'],
  student_analysis: [],
  subject_tabs: ['content'],
  teacher_page_tabs: ['content'],
  teacher_profiles: ['teachers', 'overview'],
  support_messages: ['registrations'],
  teacher_issues: ['teacher_issues'],
  forms: ['content'],
  form_responses: ['content'],
  rules: ['rules'],
  monthly_analyses: ['monthly_analysis'],
  analysis_reports: ['center_assistant'],
  authorized_teachers: ['teachers'],
  teacher_passcodes: ['teachers'],
};

// A section that already read a collection keeps it this long, so moving between
// sections does not re-read the same documents.
const READ_CACHE_TTL_MS = 5 * 60 * 1000;

interface SectionScope {
  section: string;
  overviewSubTab: string;
  contentHubTab: string;
  inboxSubTab: string;
  settingsSubTab: string;
}

const resolveSectionKeys = (scope: SectionScope): Set<DataKey> | 'all' => {
  const { section } = scope;
  let tableKey = section;
  if (section === 'overview') tableKey = `overview:${scope.overviewSubTab}`;
  else if (section === 'content') tableKey = `content:${scope.contentHubTab}`;
  else if (section === 'registrations') tableKey = `registrations:${scope.inboxSubTab}`;
  else if (section === 'teachers') tableKey = `teachers:${scope.settingsSubTab}`;
  else if (section.startsWith('teacher_students:')) tableKey = 'teacher_students';
  const extra = SECTION_DATA[tableKey];
  // An unknown section (an old link, a screen added later) loads everything, as before.
  if (!extra) return 'all';
  return new Set<DataKey>([...ALWAYS_LOADED, ...extra]);
};

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  user,
  authReady,
  initialSection = null,
  redirectAuthError = null,
  onClearRedirectError,
  onPreviewForm,
}) => {
  const [section, setSection] = useState<TeacherSection>('students');
  const [alertsHubTab, setAlertsHubTab] = useState<'absence' | 'parent'>('parent');
  // --- Browser history integration: Back must step one level inside the portal and keep the session ---
  const historySeededRef = useRef(false);
  const historyPopRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const applyFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const sec = params.get('sec');
      historyPopRef.current = true;
      setSection((sec ? (sec as TeacherSection) : 'overview'));
    };

    // Seed the first entry so the first Back press steps one level up, not out of the portal.
    if (!historySeededRef.current) {
      historySeededRef.current = true;
      const url = new URL(window.location.href);
      url.searchParams.set('page', 'teacher_portal');
      url.searchParams.set('sec', section);
      window.history.replaceState({ sec: section }, '', url.toString());
    }

    window.addEventListener('popstate', applyFromUrl);
    return () => window.removeEventListener('popstate', applyFromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (historyPopRef.current) {
      // Section changed because the user pressed Back/Forward; do not push again.
      historyPopRef.current = false;
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('page', 'teacher_portal');
    url.searchParams.set('sec', section);
    if (url.toString() !== window.location.href) {
      window.history.pushState({ sec: section }, '', url.toString());
    }
  }, [section]);

  const [contentTab, setContentTab] = useState<ContentSubTab>('announcements');
  const [overviewSubTab, setOverviewSubTab] = useState<'summary' | 'groups' | 'manual'>('summary');
  const [inboxSubTab, setInboxSubTab] = useState<'registrations' | 'support'>('registrations');
  const [contentHubTab, setContentHubTab] = useState<
    'portal' | 'page_tabs' | 'subject_tabs' | 'surveys'
  >('portal');
  const [settingsSubTab, setSettingsSubTab] = useState<'teachers' | 'appearance' | 'access'>(
    'teachers'
  );
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);
  const [copiedHost, setCopiedHost] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminLoginBusy, setAdminLoginBusy] = useState(false);
  const [adminLoginError, setAdminLoginError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const [primaryStudents, setPrimaryStudents] = useState<Student[]>([]);
  const [linkedStudents, setLinkedStudents] = useState<Student[]>([]);
  const [studentsLoaded, setStudentsLoaded] = useState(false);
  const [records, setRecords] = useState<StudentRecord[]>([]);
  const [parentAlerts, setParentAlerts] = useState<ParentAlert[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [accomplishments, setAccomplishments] = useState<Accomplishment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [summaries, setSummaries] = useState<LessonSummary[]>([]);
  const [forms, setForms] = useState<SurveyForm[]>([]);
  const [responses, setResponses] = useState<FormResponse[]>([]);
  const [honors, setHonors] = useState<Honor[]>([]);
  const [registrations, setRegistrations] = useState<PortalRegistration[]>([]);
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [normalizedSessions, setNormalizedSessions] = useState<NormalizedSession[]>([]);
  const [normalizedAttendance, setNormalizedAttendance] = useState<NormalizedAttendance[]>([]);
  const [absenceAlerts, setAbsenceAlerts] = useState<AbsenceAlert[]>([]);
  const [groups, setGroups] = useState<ClassGroup[]>([]);
  const [studentLinks, setStudentLinks] = useState<StudentTeacherLink[]>([]);
  const [linksLoaded, setLinksLoaded] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [teacherProfiles, setTeacherProfiles] = useState<TeacherProfile[]>([]);
  const [teacherProfilesLoaded, setTeacherProfilesLoaded] = useState(false);

  // Never leave "جارٍ التحميل…" on screen forever: if the listeners have not confirmed a
  // server snapshot within a few seconds, treat the data as loaded and show what we have.
  useEffect(() => {
    if (studentsLoaded && linksLoaded && teacherProfilesLoaded) return;
    const timer = setTimeout(() => {
      setStudentsLoaded(true);
      setLinksLoaded(true);
      setTeacherProfilesLoaded(true);
    }, 4000);
    return () => clearTimeout(timer);
  }, [studentsLoaded, linksLoaded, teacherProfilesLoaded]);

  const [teacherTasks, setTeacherTasks] = useState<TeacherTask[]>([]);
  const [enrollmentCards, setEnrollmentCards] = useState<EnrollmentCard[]>([]);
  const [studentAnalyses, setStudentAnalyses] = useState<StudentAnalysisRecord[]>([]);
  const [subjectTabs, setSubjectTabs] = useState<SubjectTab[]>([]);
  const [teacherPageTabs, setTeacherPageTabs] = useState<TeacherPageTab[]>([]);
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
  const [teacherIssues, setTeacherIssues] = useState<{ id: string; teacherId?: string; status?: string }[]>([]);
  const [centerRules, setCenterRules] = useState<CenterRule[]>([]);
  const [monthlyAnalyses, setMonthlyAnalyses] = useState<MonthlyCenterAnalysis[]>([]);
  const [analysisReports, setAnalysisReports] = useState<AnalysisReportRecord[]>([]);
  const [prefillSchedule, setPrefillSchedule] = useState<ScheduleItem | null>(null);
  const [prefillSheet, setPrefillSheet] = useState<{
    teacherId?: string;
    gradeLevel?: string;
    monthPrefix?: string;
  } | null>(null);
  const [prefillSessionId, setPrefillSessionId] = useState<string | null>(null);
  const [alertsInitialFilter, setAlertsInitialFilter] = useState<
    'all' | 'pending' | 'sent' | 'absence' | 'reports'
  >('all');
  const [prefillStudentId, setPrefillStudentId] = useState<string | null>(null);
  const [selectedSheetTeacherId, setSelectedSheetTeacherId] = useState<string | null>(null);
  const syncedRegIdsRef = useRef<Set<string>>(new Set());
  const [appearance, setAppearance] = useState<SiteAppearance>(DEFAULT_SITE_APPEARANCE);
  const [whatsAppConfig, setWhatsAppConfig] = useState<CenterWhatsAppConfig>(DEFAULT_WHATSAPP_CONFIG);
  const [rawAssistantConfig, setRawAssistantConfig] =
    useState<Partial<CenterAssistantConfig> | null>(null);
  const assistantConfig = useMemo(
    () => resolveAssistantConfig(rawAssistantConfig),
    [rawAssistantConfig]
  );
  const [templatesDoc, setTemplatesDoc] = useState<Partial<CenterTemplatesDoc> | null>(null);
  const [authorizedTeachers, setAuthorizedTeachers] = useState<AuthorizedTeacher[]>([]);
  const [passwordConfiguredIds, setPasswordConfiguredIds] = useState<Set<string>>(new Set());
  const [authRecord, setAuthRecord] = useState<AuthorizedTeacher | null>(null);
  const [isAllowlistedTeacher, setIsAllowlistedTeacher] = useState(false);
  const [isTopOwner, setIsTopOwner] = useState(false);
  const [resolvedTopAdminEmail, setResolvedTopAdminEmail] = useState(ADMIN_EMAIL.toLowerCase());
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [dbSyncError, setDbSyncError] = useState<string | null>(null);
  const [accessCheckNonce, setAccessCheckNonce] = useState(0);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Server-verified extra security password gate (stored strictly in React memory)
  const [passwordGate, setPasswordGate] = useState<
    'idle' | 'checking' | 'required' | 'verified' | 'error'
  >('idle');
  const [verifiedSessionKey, setVerifiedSessionKey] = useState<string | null>(() => {
    // Survives a refresh or a closed tab, but stays tied to the account that verified.
    try {
      return window.localStorage.getItem(PASSWORD_GATE_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [passwordInput, setPasswordInput] = useState('');
  const [showPasswordInput, setShowPasswordInput] = useState(false);
  const [passwordGateError, setPasswordGateError] = useState<string | null>(null);
  const [verifyingPassword, setVerifyingPassword] = useState(false);

  const [activeTeacherId, setActiveTeacherId] = useState<string | null>(null);
  const [showProfilePicker, setShowProfilePicker] = useState(false);

  const isPrimaryOwner = isTopOwner;
  const isAuthorizedTeacher = isPrimaryOwner || isAllowlistedTeacher;

  // Authoritative Center Admin vs Scoped Teacher separation
  const isCenterAdmin = Boolean(
    isPrimaryOwner ||
      (isAllowlistedTeacher &&
        authRecord &&
        (authRecord.accessRole === 'center_admin' ||
          (!authRecord.accessRole && !authRecord.teacherProfileId)))
  );

  const boundProfileId = !isCenterAdmin ? authRecord?.teacherProfileId || null : null;

  const reportListenerError = useCallback(
    (err: unknown, op: OperationType, path: string) => {
      try {
        handleFirestoreError(err, op, path);
      } catch (formatted) {
        const message =
          formatted instanceof Error ? formatted.message : String(err || 'Firestore error');
        setDbSyncError(`تعذر قراءة البيانات (${path}): ${message}`);
        reportProblem({
          id: `read_${path}`,
          screen: 'لوحة المعلم',
          what: `مقدرناش نقرأ بيانات (${path})، فالمكان ده بيظهر فاضي مؤقتًا.`,
          detail: message,
        });
      }
    },
    []
  );

  const navigateToSection = (target: string, tab?: ContentSubTab) => {
    if (tab) setContentTab(tab);
    if (target === 'groups') {
      setOverviewSubTab('groups');
      setSection('overview');
    } else if (target === 'manual') {
      setOverviewSubTab('manual');
      setSection('overview');
    } else if (target === 'overview') {
      setOverviewSubTab('summary');
      setSection('overview');
    } else if (target === 'support_inbox') {
      setInboxSubTab('support');
      setSection('registrations');
    } else if (target === 'registrations') {
      setInboxSubTab('registrations');
      setSection('registrations');
    } else if (target === 'honors') {
      setContentTab('honors');
      setContentHubTab('portal');
      setSection('content');
    } else if (target === 'teacher_page_tabs') {
      setContentHubTab('page_tabs');
      setSection('content');
    } else if (target === 'subject_tabs') {
      setContentHubTab('subject_tabs');
      setSection('content');
    } else if (target === 'surveys') {
      setContentHubTab('surveys');
      setSection('content');
    } else if (target === 'content') {
      setContentHubTab('portal');
      setSection('content');
    } else if (target === 'appearance') {
      setSettingsSubTab('appearance');
      setSection('teachers');
    } else if (target === 'access') {
      setSettingsSubTab('access');
      setSection('teachers');
    } else if (target === 'teachers') {
      setSettingsSubTab('teachers');
      setSection('teachers');
    } else {
      setSection(target as TeacherSection);
    }
  };

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setIsTopOwner(false);
      setResolvedTopAdminEmail(ADMIN_EMAIL.toLowerCase());
      setIsAllowlistedTeacher(false);
      setAuthRecord(null);
      setActiveTeacherId(null);
      setAccessError(null);
      setDbSyncError(null);
      setPasswordGate('idle');
      setPasswordGateError(null);
      setPasswordInput('');
      setCheckingAccess(false);
      return;
    }

    // A session with no email is only valid when it came from the centre's own admin password
    // login, which carries the centerAdmin claim. Everything else keeps the verified-email rule.
    if (!user.email || !user.emailVerified) {
      setCheckingAccess(true);
      void (async () => {
        const tokenResult = await user.getIdTokenResult().catch(() => null);
        if (tokenResult?.claims?.centerAdmin === true) {
          setResolvedTopAdminEmail('admin@center');
          setIsTopOwner(true);
          setIsAllowlistedTeacher(true);
          setAuthRecord(null);
          setActiveTeacherId(null);
          setSelectedSheetTeacherId(null);
          setAccessError(null);
          setDbSyncError(null);
          setPasswordGate('verified');
          if (initialSection) {
            navigateToSection(initialSection);
          } else {
            setSection('overview');
            setOverviewSubTab('summary');
          }
          setCheckingAccess(false);
          return;
        }
        setIsTopOwner(false);
        setIsAllowlistedTeacher(false);
        setAccessError('هذا الحساب غير مصرح له بإدارة البوابة. سجّل الخروج وجرّب حساب تاني.');
        setPasswordGate('idle');
        setCheckingAccess(false);
      })();
      return;
    }

    let cancelled = false;
    setCheckingAccess(true);
    setAccessError(null);
    setDbSyncError(null);
    setPasswordGate('checking');
    setPasswordGateError(null);

    const checkExtraPasswordStatus = async (normalizedEmail: string): Promise<void> => {
      const sessionKey = `${user.uid}:${normalizedEmail}`;
      if (verifiedSessionKey === sessionKey) {
        if (!cancelled) setPasswordGate('verified');
        return;
      }
      try {
        const idToken = await user.getIdToken();
        // Time-boxed: a stalled check here left the dashboard spinning on
        // "جاري التحقق" forever, which is what killed the &sec= deep links.
        const resp = await fetch('/api/teachers/password-status', {
          headers: { Authorization: `Bearer ${idToken}` },
          signal: AbortSignal.timeout(6000),
        });
        if (cancelled) return;
        if (!resp.ok) {
          // The owner's own addresses must never be walled off by this optional extra password.
          if (isBootstrapAdminEmail(normalizedEmail)) {
            setVerifiedSessionKey(sessionKey);
            setPasswordGate('verified');
            return;
          }
          const payload = (await resp.json().catch(() => ({}))) as { error?: string };
          setPasswordGate('error');
          setPasswordGateError(
            payload.error || 'تعذر التحقق من كلمة مرور الأمان الإضافية. يرجى إعادة المحاولة.'
          );
          return;
        }
        const data = (await resp.json()) as { required?: boolean };
        if (data.required) {
          setPasswordGate('required');
        } else {
          setVerifiedSessionKey(sessionKey);
          try {
            window.localStorage.setItem(PASSWORD_GATE_STORAGE_KEY, sessionKey);
          } catch {
            // storage unavailable: fall back to memory-only for this session
          }
          setPasswordGate('verified');
        }
      } catch {
        if (!cancelled) {
          if (isBootstrapAdminEmail(normalizedEmail)) {
            // Server unreachable: the owner still gets in rather than facing a dead screen.
            setVerifiedSessionKey(sessionKey);
            setPasswordGate('verified');
            return;
          }
          setPasswordGate('error');
          setPasswordGateError('تعذر الاتصال بالخادم للتحقق من كلمة مرور الأمان الإضافية.');
        }
      }
    };

    const resolveAccess = async () => {
      const normalizedUserEmail = user.email!.trim().toLowerCase();
      let matchedTop = false;
      let activeTopEmail = ADMIN_EMAIL.toLowerCase();
      let topCheckFailure: string | null = null;

      try {
        const topSnap = await Promise.race([
          getDoc(doc(db, 'center_settings', 'top_admin')),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('top_admin read timeout')), 7000)
          ),
        ]);
        if (topSnap.exists()) {
          const stored = String(topSnap.data().topAdminEmail || '').trim().toLowerCase();
          if (stored) {
            activeTopEmail = stored;
            matchedTop = normalizedUserEmail === stored;
          } else if (isBootstrapAdminEmail(normalizedUserEmail)) {
            activeTopEmail = normalizedUserEmail;
            matchedTop = true;
          }
        } else if (isBootstrapAdminEmail(normalizedUserEmail)) {
          activeTopEmail = normalizedUserEmail;
          matchedTop = true;
          // Lock the single Top Admin email in Firestore on first bootstrap sign-in
          try {
            await setDoc(doc(db, 'center_settings', 'top_admin'), {
              topAdminEmail: normalizedUserEmail,
              updatedBy: user.uid,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking if transient
          }
        }
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        matchedTop = false;
        if (!code && isBootstrapAdminEmail(normalizedUserEmail)) {
          // A slow/unreachable read must not demote the bootstrap owner into the
          // allowlisted-teacher path (that path then demands the extra password,
          // which is what made ?sec= deep links behave differently from a plain load).
          matchedTop = true;
          activeTopEmail = normalizedUserEmail;
          topCheckFailure = null;
        } else if (code && code !== 'permission-denied') {
          topCheckFailure = `تعذر الاتصال بقاعدة البيانات للتحقق من الصلاحيات (${code}).`;
        }
      }

      // The owner's own addresses always count as top admin, even when center_settings/top_admin
      // names a different one of his addresses. Without this he lands on the "not authorized" wall.
      if (!matchedTop && isBootstrapAdminEmail(normalizedUserEmail)) {
        matchedTop = true;
        activeTopEmail = normalizedUserEmail;
      }

      if (cancelled) return;
      if (matchedTop) {
        setResolvedTopAdminEmail(activeTopEmail);
        setIsTopOwner(true);
        setIsAllowlistedTeacher(true);
        setAuthRecord(null);
        setActiveTeacherId(null);
        setSelectedSheetTeacherId(null);
        setAccessError(null);
        if (initialSection) {
          navigateToSection(initialSection);
        } else {
          setSection('overview');
          setOverviewSubTab('summary');
        }
        // The owner's own addresses never run the extra-password check at all: it is the only
        // thing that could wall them off, and it has no purpose for the top admin.
        if (isBootstrapAdminEmail(normalizedUserEmail)) {
          setPasswordGate('verified');
        } else {
          await checkExtraPasswordStatus(normalizedUserEmail);
        }
        if (!cancelled) setCheckingAccess(false);
        return;
      }

      setIsTopOwner(false);
      const teacherDocId = emailToTeacherDocId(normalizedUserEmail);
      try {
        const snap = await Promise.race([
          getDoc(doc(db, 'authorized_teachers', teacherDocId)),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('authorized_teachers read timeout')), 7000)
          ),
        ]);
        if (cancelled) return;
        if (snap.exists()) {
          const data = { id: snap.id, ...(snap.data() as Omit<AuthorizedTeacher, 'id'>) };
          setAuthRecord(data);
          setIsAllowlistedTeacher(Boolean(data.isActive === true));
          const hasAdminRole =
            data.accessRole === 'center_admin' || (!data.accessRole && !data.teacherProfileId);
          if (data.isActive) {
            if (!hasAdminRole && data.teacherProfileId) {
              setActiveTeacherId(data.teacherProfileId);
              setSelectedSheetTeacherId(data.teacherProfileId);
              if (initialSection) {
                navigateToSection(initialSection);
              } else {
                setSection('students');
              }
            } else {
              setActiveTeacherId(null);
              setSelectedSheetTeacherId(null);
              if (initialSection) {
                navigateToSection(initialSection);
              } else {
                setSection('overview');
                setOverviewSubTab('summary');
              }
            }
            await checkExtraPasswordStatus(normalizedUserEmail);
          } else {
            setPasswordGate('idle');
          }
        } else {
          // Fallback verification against backend /api/teachers/me in case client cache/network lagged
          try {
            const idToken = await user.getIdToken();
            // Time-boxed: on a static deploy this endpoint may not exist, and an
            // unbounded fetch left ?sec= deep links stuck on the verification screen.
            const meResp = await fetch('/api/teachers/me', {
              headers: { Authorization: `Bearer ${idToken}` },
              signal: AbortSignal.timeout(4000),
            });
            if (!cancelled && meResp.ok) {
              const meData = (await meResp.json()) as {
                isPrimaryOwner?: boolean;
                isCenterAdmin?: boolean;
                boundTeacherProfileId?: string | null;
              };
              if (meData.isPrimaryOwner) {
                setIsTopOwner(true);
                setIsAllowlistedTeacher(true);
                setAuthRecord(null);
                setSection(initialSection ? (initialSection as TeacherSection) : 'overview');
                await checkExtraPasswordStatus(normalizedUserEmail);
                return;
              }
            }
          } catch {
            // Non-blocking fallback check
          }
          setAuthRecord(null);
          setIsAllowlistedTeacher(false);
          setPasswordGate('idle');
          if (topCheckFailure) setAccessError(topCheckFailure);
        }
      } catch (err) {
        if (!cancelled) {
          const code = (err as { code?: string })?.code || '';
          try {
            handleFirestoreError(err, OperationType.GET, `authorized_teachers/${teacherDocId}`);
          } catch {
            // Structured error logged to console by handleFirestoreError
          }
          setAuthRecord(null);
          setIsAllowlistedTeacher(false);
          setPasswordGate('idle');
          setAccessError(
            topCheckFailure ||
              (code === 'permission-denied'
                ? 'تم رفض قراءة سجل الصلاحيات من قاعدة البيانات (تأكد من تفعيل الحساب في قائمة المعلمين المصرح لهم).'
                : `تعذر التحقق من سجل الصلاحيات في قاعدة البيانات${code ? ` (${code})` : ''}.`)
          );
        }
      } finally {
        if (!cancelled) setCheckingAccess(false);
      }
    };

    // Watchdog: a stalled Firestore read must never leave the dashboard spinning
    // forever (this is what made ?sec= links and some sign-ins hang). After 9s we
    // stop the spinner and offer a retry instead.
    const accessWatchdog = window.setTimeout(() => {
      if (cancelled) return;
      setCheckingAccess((wasChecking) => {
        if (wasChecking) {
          setAccessError((prev) =>
            prev || 'تأخر التحقق من الصلاحيات. اضغط إعادة المحاولة للمحاولة مرة أخرى.'
          );
        }
        return false;
      });
    }, 9000);

    void resolveAccess();

    return () => {
      cancelled = true;
      window.clearTimeout(accessWatchdog);
    };
  }, [authReady, user, accessCheckNonce]);

  // Nav labels and badges only need counts. Counting on the server costs one read
  // per 1,000 matching documents instead of one read per document, so the sidebar
  // no longer needs whole collections in memory.
  const [navCounts, setNavCounts] = useState<Record<string, number>>({});
  const readCacheRef = useRef(new Map<string, { at: number; snapshot: QuerySnapshot }>());

  useEffect(() => {
    if (!authReady || checkingAccess || !isAuthorizedTeacher || passwordGate !== 'verified') return;
    if (!isCenterAdmin && !boundProfileId) return;
    let alive = true;
    const scoped = (colName: string, field = 'teacherId'): Query =>
      isCenterAdmin
        ? collection(db, colName)
        : query(collection(db, colName), where(field, '==', boundProfileId));
    const specs: Array<[string, Query]> = [
      ['students', scoped('students')],
      ['sessions', scoped('sessions', 'teacher_id')],
      ['registrations', scoped('portal_registrations')],
      ['registrationsPending', query(scoped('portal_registrations'), where('status', '==', 'جديد'))],
      ['parentAlertsPending', query(scoped('parent_alerts'), where('status', '==', 'جديد'))],
      ['absencePending', query(scoped('alerts', 'teacher_id'), where('status', '==', 'جديد'))],
      ['supportPending', query(scoped('support_messages'), where('status', '==', 'جديد'))],
      ['groups', scoped('groups_or_classes')],
      ['honors', scoped('honors')],
      ['rules', collection(db, 'rules')],
    ];
    void (async () => {
      const counted = await Promise.all(
        specs.map(async ([key, spec]) => {
          try {
            const snap = await getCountFromServer(spec);
            return [key, snap.data().count] as [string, number];
          } catch {
            // A failed count keeps the previous number on screen instead of a wrong one.
            return null;
          }
        })
      );
      if (!alive) return;
      const next: Record<string, number> = {};
      counted.forEach((entry) => {
        if (entry) next[entry[0]] = entry[1];
      });
      setNavCounts(next);
    })();
    return () => {
      alive = false;
    };
  }, [
    authReady,
    checkingAccess,
    isAuthorizedTeacher,
    passwordGate,
    isCenterAdmin,
    boundProfileId,
    section,
  ]);

  const navCount = (key: string, fallback: number) => navCounts[key] ?? fallback;

  // Scoped Zero-Trust Firestore listeners: ONLY attach after Google Auth + Allowlist + Extra Password Gate pass
  useEffect(() => {
    if (!authReady || checkingAccess || !isAuthorizedTeacher || passwordGate !== 'verified') return;
    if (!isCenterAdmin && !boundProfileId) return;

    const neededKeys = resolveSectionKeys({
      section,
      overviewSubTab,
      contentHubTab,
      inboxSubTab,
      settingsSubTab,
    });
    const cacheScope = `${isCenterAdmin ? 'center' : boundProfileId || 'none'}:${user?.uid || ''}`;
    const readCache = readCacheRef.current;

    // Loads one collection for the section on screen: a live listener where this
    // section is the one that edits it, a cached one-time read everywhere else.
    const watch = (
      key: DataKey,
      source: Query,
      onNext: (snap: QuerySnapshot) => void,
      onError: (err: unknown) => void
    ): Unsubscribe => {
      if (neededKeys !== 'all' && !neededKeys.has(key)) return () => {};
      const cacheKey = `${key}:${cacheScope}`;
      const remember = (snap: QuerySnapshot) => {
        readCache.set(cacheKey, { at: Date.now(), snapshot: snap });
        onNext(snap);
      };
      if (LIVE_SECTIONS[key].includes(section)) return onSnapshot(source, remember, onError);
      const cached = readCache.get(cacheKey);
      if (cached && Date.now() - cached.at < READ_CACHE_TTL_MS) {
        onNext(cached.snapshot);
        return () => {};
      }
      let alive = true;
      getDocs(source)
        .then((snap) => {
          if (!alive) return;
          remember(snap);
        })
        .catch((err) => {
          if (alive) onError(err);
        });
      return () => {
        alive = false;
      };
    };

    const studentsQuery = isCenterAdmin
      ? query(collection(db, 'students'), limit(500))
      : query(
          collection(db, 'students'),
          where('teacherId', '==', boundProfileId),
          limit(500)
        );

    const byTeacherQuery = (colName: string, maxDocs = 300) =>
      isCenterAdmin
        ? query(collection(db, colName), limit(maxDocs))
        : query(collection(db, colName), where('teacherId', '==', boundProfileId), limit(maxDocs));

    const unsubs = [
      watch('students',
        studentsQuery,
        (snap) => {
          setPrimaryStudents(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
          );
          // A cached snapshot means Firestore has not reached the server yet, so the
          // list may be stale or empty: keep showing "جارٍ التحميل…" until it syncs.
          setStudentsLoaded(!snap.metadata.fromCache);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'students')
      ),
      watch('student_records',
        byTeacherQuery('student_records', 500),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StudentRecord, 'id'>),
          }));
          list.sort((a, b) => b.dateLabel.localeCompare(a.dateLabel));
          setRecords(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'student_records')
      ),
      watch('parent_alerts',
        byTeacherQuery('parent_alerts', 500),
        (snap) => {
          setParentAlerts(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ParentAlert, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'parent_alerts')
      ),
      watch('schedules',
        byTeacherQuery('schedules', 200),
        (snap) => {
          setSchedules(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScheduleItem, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'schedules')
      ),
      watch('accomplishments',
        byTeacherQuery('accomplishments', 200),
        (snap) => {
          setAccomplishments(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Accomplishment, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'accomplishments')
      ),
      watch('announcements',
        byTeacherQuery('announcements', 200),
        (snap) => {
          setAnnouncements(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'announcements')
      ),
      watch('summaries',
        byTeacherQuery('summaries', 200),
        (snap) => {
          setSummaries(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LessonSummary, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'summaries')
      ),
      watch('honors',
        byTeacherQuery('honors', 200),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Honor, 'id'>) }));
          list.sort((a, b) => b.dateLabel.localeCompare(a.dateLabel));
          setHonors(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'honors')
      ),
      watch('portal_registrations',
        byTeacherQuery('portal_registrations', 250),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PortalRegistration, 'id'>),
          }));
          list.sort((a, b) => {
            const ta = a.submittedAt?.toMillis ? a.submittedAt.toMillis() : 0;
            const tb = b.submittedAt?.toMillis ? b.submittedAt.toMillis() : 0;
            return tb - ta;
          });
          setRegistrations(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'portal_registrations')
      ),
      watch('class_sessions',
        byTeacherQuery('class_sessions', 400),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ClassSession, 'id'>),
          }));
          list.sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
          setSessions(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'class_sessions')
      ),
      watch('sessions',
        isCenterAdmin
          ? query(collection(db, 'sessions'), limit(500))
          : query(
              collection(db, 'sessions'),
              where('teacher_id', '==', boundProfileId),
              limit(500)
            ),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NormalizedSession, 'id'>),
          }));
          list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
          setNormalizedSessions(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'sessions')
      ),
      watch('attendance',
        isCenterAdmin
          ? query(collection(db, 'attendance'), limit(800))
          : query(
              collection(db, 'attendance'),
              where('teacher_id', '==', boundProfileId),
              limit(800)
            ),
        (snap) => {
          setNormalizedAttendance(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<NormalizedAttendance, 'id'>),
            }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'attendance')
      ),
      watch('alerts',
        isCenterAdmin
          ? query(collection(db, 'alerts'), limit(500))
          : query(
              collection(db, 'alerts'),
              where('teacher_id', '==', boundProfileId),
              limit(500)
            ),
        (snap) => {
          setAbsenceAlerts(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<AbsenceAlert, 'id'>),
            }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'alerts')
      ),
      watch('groups_or_classes',
        byTeacherQuery('groups_or_classes', 150),
        (snap) => {
          setGroups(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassGroup, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'groups_or_classes')
      ),
      watch('student_teacher',
        byTeacherQuery('student_teacher', 500),
        (snap) => {
          setStudentLinks(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<StudentTeacherLink, 'id'>),
            }))
          );
          setLinksLoaded(true);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'student_teacher')
      ),
      watch('teacher_tasks',
        byTeacherQuery('teacher_tasks', 100),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TeacherTask, 'id'>),
          }));
          list.sort((a, b) => Number(a.isDone) - Number(b.isDone));
          setTeacherTasks(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'teacher_tasks')
      ),
      watch('audit_logs',
        byTeacherQuery('audit_logs', 100),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AuditLogEntry, 'id'>),
          }));
          list.sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
          setAuditLogs(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'audit_logs')
      ),
      watch('enrollment_cards',
        isCenterAdmin
          ? query(collection(db, 'enrollment_cards'), limit(500))
          : query(
              collection(db, 'enrollment_cards'),
              where('teacherId', '==', boundProfileId),
              limit(500)
            ),
        (snap) => {
          setEnrollmentCards(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<EnrollmentCard, 'id'>),
            }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'enrollment_cards')
      ),
      watch('student_analysis',
        byTeacherQuery('student_analysis', 150),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StudentAnalysisRecord, 'id'>),
          }));
          list.sort((a, b) => {
            const byDate = (b.date || '').localeCompare(a.date || '');
            if (byDate !== 0) return byDate;
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
          setStudentAnalyses(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'student_analysis')
      ),
      watch('subject_tabs',
        isCenterAdmin
          ? query(collection(db, 'subject_tabs'), limit(50))
          : query(collection(db, 'subject_tabs'), where('teacherId', '==', boundProfileId), limit(50)),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SubjectTab, 'id'>),
          }));
          list.sort((a, b) => (a.displayOrder ?? 1) - (b.displayOrder ?? 1));
          setSubjectTabs(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'subject_tabs')
      ),
      watch('teacher_page_tabs',
        isCenterAdmin
          ? query(collection(db, 'teacher_page_tabs'), limit(200))
          : query(
              collection(db, 'teacher_page_tabs'),
              where('teacherId', '==', boundProfileId),
              limit(120)
            ),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TeacherPageTab, 'id'>),
          }));
          list.sort((a, b) => (a.displayOrder ?? 1) - (b.displayOrder ?? 1));
          setTeacherPageTabs(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'teacher_page_tabs')
      ),
      onSnapshot(
        doc(db, 'site_settings', 'portal_appearance'),
        (snap) => {
          if (snap.exists()) {
            setAppearance(
              resolvePortalAppearance(snap.data() as Partial<SiteAppearance>)
            );
          } else {
            setAppearance(DEFAULT_SITE_APPEARANCE);
          }
        },
        (err) => reportListenerError(err, OperationType.GET, 'site_settings/portal_appearance')
      ),
      onSnapshot(
        doc(db, 'center_settings', 'whatsapp'),
        (snap) => {
          if (snap.exists()) {
            setWhatsAppConfig({
              ...DEFAULT_WHATSAPP_CONFIG,
              ...(snap.data() as Partial<CenterWhatsAppConfig>),
            });
          } else {
            setWhatsAppConfig(DEFAULT_WHATSAPP_CONFIG);
          }
        },
        (err) => reportListenerError(err, OperationType.GET, 'center_settings/whatsapp')
      ),
      onSnapshot(
        doc(db, 'center_settings', 'assistant_config'),
        (snap) => {
          if (snap.exists()) {
            setRawAssistantConfig(snap.data() as Partial<CenterAssistantConfig>);
          } else {
            setRawAssistantConfig(null);
          }
        },
        (err) => reportListenerError(err, OperationType.GET, 'center_settings/assistant_config')
      ),
      onSnapshot(
        doc(db, CENTER_TEMPLATES_COLLECTION, CENTER_TEMPLATES_DOC_ID),
        (snap) => {
          if (snap.exists()) {
            setTemplatesDoc(snap.data() as Partial<CenterTemplatesDoc>);
          } else {
            setTemplatesDoc(null);
          }
        },
        (err) => reportListenerError(err, OperationType.GET, 'center_settings/templates')
      ),
      ...(isCenterAdmin
        ? [
            watch('teacher_profiles',
              query(collection(db, 'teacher_profiles'), limit(100)),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<TeacherProfile, 'id'>),
                }));
                list.sort((a, b) => a.displayOrder - b.displayOrder);
                setTeacherProfiles(list);
                setTeacherProfilesLoaded(true);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'teacher_profiles')
            ),
            watch('support_messages',
              query(collection(db, 'support_messages'), limit(100)),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<SupportMessage, 'id'>),
                }));
                list.sort((a, b) => {
                  const ta = a.submittedAt?.toMillis ? a.submittedAt.toMillis() : 0;
                  const tb = b.submittedAt?.toMillis ? b.submittedAt.toMillis() : 0;
                  return tb - ta;
                });
                setSupportMessages(list);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'support_messages')
            ),
            watch('teacher_issues',
              query(collection(db, 'teacher_issues'), limit(100)),
              (snap) => {
                setTeacherIssues(
                  snap.docs.map((d) => {
                    const data = d.data() as { teacherId?: string; status?: string };
                    return { id: d.id, teacherId: data.teacherId, status: data.status };
                  })
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'teacher_issues')
            ),
            watch('forms',
              query(collection(db, 'forms'), limit(50)),
              (snap) => {
                setForms(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyForm, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'forms')
            ),
            watch('form_responses',
              query(collection(db, 'form_responses'), limit(100)),
              (snap) => {
                setResponses(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FormResponse, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'form_responses')
            ),
            watch('rules',
              query(collection(db, 'rules'), limit(100)),
              (snap) => {
                setCenterRules(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CenterRule, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'rules')
            ),
            watch('monthly_analyses',
              query(collection(db, 'monthly_analyses'), limit(24)),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<MonthlyCenterAnalysis, 'id'>),
                }));
                list.sort((a, b) => {
                  const byDate = (b.analysis_date || '').localeCompare(a.analysis_date || '');
                  if (byDate !== 0) return byDate;
                  const ta = a.created_at?.toMillis ? a.created_at.toMillis() : 0;
                  const tb = b.created_at?.toMillis ? b.created_at.toMillis() : 0;
                  return tb - ta;
                });
                setMonthlyAnalyses(list);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'monthly_analyses')
            ),
            watch('analysis_reports',
              query(collection(db, 'analysis_reports'), limit(24)),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<AnalysisReportRecord, 'id'>),
                }));
                list.sort((a, b) => {
                  const byDate = (b.reportDate || '').localeCompare(a.reportDate || '');
                  if (byDate !== 0) return byDate;
                  const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
                  const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
                  return tb - ta;
                });
                setAnalysisReports(list);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'analysis_reports')
            ),
          ]
        : [
            onSnapshot(
              doc(db, 'teacher_profiles', boundProfileId!),
              (snap) => {
                if (snap.exists()) {
                  setTeacherProfiles([
                    { id: snap.id, ...(snap.data() as Omit<TeacherProfile, 'id'>) },
                  ]);
                } else {
                  setTeacherProfiles([]);
                }
                setTeacherProfilesLoaded(true);
              },
              (err) =>
                reportListenerError(
                  err,
                  OperationType.GET,
                  `teacher_profiles/${boundProfileId}`
                )
            ),
            watch('support_messages',
              query(
                collection(db, 'support_messages'),
                where('teacherId', '==', boundProfileId),
                limit(100)
              ),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<SupportMessage, 'id'>),
                }));
                list.sort((a, b) => {
                  const ta = a.submittedAt?.toMillis ? a.submittedAt.toMillis() : 0;
                  const tb = b.submittedAt?.toMillis ? b.submittedAt.toMillis() : 0;
                  return tb - ta;
                });
                setSupportMessages(list);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'support_messages')
            ),
            watch('teacher_issues',
              query(
                collection(db, 'teacher_issues'),
                where('teacherId', '==', boundProfileId),
                limit(100)
              ),
              (snap) => {
                setTeacherIssues(
                  snap.docs.map((d) => {
                    const data = d.data() as { teacherId?: string; status?: string };
                    return { id: d.id, teacherId: data.teacherId, status: data.status };
                  })
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'teacher_issues')
            ),
            watch('forms',
              query(collection(db, 'forms'), where('teacherId', '==', boundProfileId), limit(50)),
              (snap) => {
                setForms(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyForm, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'forms')
            ),
            watch('form_responses',
              query(
                collection(db, 'form_responses'),
                where('teacherId', '==', boundProfileId),
                limit(200)
              ),
              (snap) => {
                setResponses(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FormResponse, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'form_responses')
            ),
          ]),
    ];

    if (isPrimaryOwner) {
      unsubs.push(
        watch('authorized_teachers',
          query(collection(db, 'authorized_teachers'), limit(100)),
          (snap) => {
            setAuthorizedTeachers(
              snap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<AuthorizedTeacher, 'id'>),
              }))
            );
          },
          (err) => reportListenerError(err, OperationType.LIST, 'authorized_teachers')
        ),
        watch('teacher_passcodes',
          query(collection(db, 'teacher_passcodes'), limit(100)),
          (snap) => {
            const configured = new Set<string>();
            snap.docs.forEach((d) => {
              const data = d.data() as { isEnabled?: boolean };
              if (data.isEnabled !== false) configured.add(d.id);
            });
            setPasswordConfiguredIds(configured);
          },
          (err) => reportListenerError(err, OperationType.LIST, 'teacher_passcodes')
        )
      );
    }

    return () => {
      setStudentsLoaded(false);
      setLinksLoaded(false);
      setTeacherProfilesLoaded(false);
      setLinkedStudents([]);
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, checkingAccess, isAuthorizedTeacher, passwordGate, isPrimaryOwner, isCenterAdmin, boundProfileId, reportListenerError, accessCheckNonce, section, overviewSubTab, contentHubTab, inboxSubTab, settingsSubTab, user?.uid]);

  useEffect(() => {
    if (
      !authReady ||
      checkingAccess ||
      !isAuthorizedTeacher ||
      passwordGate !== 'verified' ||
      isCenterAdmin ||
      !boundProfileId ||
      !linksLoaded
    ) {
      setLinkedStudents([]);
      return;
    }

    const ownedIds = new Set(primaryStudents.map((s) => s.id));
    const missingLinkIds = Array.from(
      new Set(
        studentLinks
          .filter(
            (l) =>
              l.teacherId === boundProfileId &&
              l.status === 'نشط' &&
              l.studentId &&
              !ownedIds.has(l.studentId)
          )
          .map((l) => l.studentId)
      )
    ).slice(0, 100);

    if (missingLinkIds.length === 0) {
      setLinkedStudents([]);
      return;
    }

    let cancelled = false;
    void Promise.all(
      missingLinkIds.map(async (sid) => {
        try {
          const snap = await getDoc(doc(db, 'students', sid));
          if (!snap.exists()) return null;
          return { id: snap.id, ...(snap.data() as Omit<Student, 'id'>) };
        } catch {
          return null;
        }
      })
    ).then((items) => {
      if (!cancelled) {
        setLinkedStudents(items.filter((x): x is Student => Boolean(x)));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    checkingAccess,
    isAuthorizedTeacher,
    passwordGate,
    isCenterAdmin,
    boundProfileId,
    linksLoaded,
    primaryStudents,
    studentLinks,
  ]);

  const students = useMemo(() => {
    if (isCenterAdmin || linkedStudents.length === 0) return primaryStudents;
    const byId = new Map<string, Student>();
    primaryStudents.forEach((s) => byId.set(s.id, s));
    linkedStudents.forEach((s) => {
      if (!byId.has(s.id)) byId.set(s.id, s);
    });
    return Array.from(byId.values());
  }, [isCenterAdmin, primaryStudents, linkedStudents]);

  const applyFormattedAuthError = useCallback((err: unknown) => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      setAuthError(
        'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية. يمكنك المحاولة مجدداً أو استخدام «الدخول عبر إعادة التوجيه» بالأسفل.'
      );
    } else if (code === 'auth/popup-blocked') {
      setAuthError(
        'قام المتصفح بحظر النافذة المنبثقة. اضغط على «الدخول عبر إعادة التوجيه» بالأسفل لإتمام تسجيل الدخول بسلاسة.'
      );
    } else if (code === 'auth/unauthorized-domain') {
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
      setUnauthorizedHost(currentHost || null);
      setAuthError(
        'هذا النطاق غير مضاف في قائمة النطاقات المصرح بها (Authorized Domains) بمشروع المصادقة الحالي. انسخ النطاق وأضفه في إعدادات المصادقة قبل التجربة على هذا الرابط.'
      );
    } else if (code === 'auth/network-request-failed') {
      setAuthError(
        'تعذر الاتصال بخادم التحقق من حساب جوجل. تأكد من الاتصال بالإنترنت وتعطيل مانع الإعلانات أو الإضافات التي تحجب نوافذ جوجل ثم أعد المحاولة.'
      );
    } else if (code === 'auth/operation-not-allowed') {
      setAuthError('تسجيل الدخول بحساب جوجل غير مفعّل في إعدادات المصادقة الحالية.');
    } else if (code === 'auth/user-disabled') {
      setAuthError('تم تعطيل حساب المستخدم هذا في نظام المصادقة.');
    } else if (code === 'auth/too-many-requests') {
      setAuthError('تم إرسال محاولات دخول متكررة خلال وقت قصير. يرجى الانتظار دقيقة والمحاولة مجدداً.');
    } else if (code === 'auth/internal-error' || code === 'auth/web-storage-unsupported') {
      setAuthError(
        'حظر المتصفح التخزين المؤقت أو ملفات الارتباط أثناء التحقق من جوجل. افتح الموقع في متصفح عادي غير متخفٍ، واسمح بملفات الارتباط، أو جرّب «الدخول عبر إعادة التوجيه».'
      );
    } else {
      setAuthError(
        `تعذر إتمام تسجيل الدخول بحساب جوجل${code ? ` (${code})` : ''}. تأكد من إضافة نطاق الموقع في Authorized Domains وجرّب إعادة التوجيه.`
      );
    }
  }, []);

  useEffect(() => {
    if (redirectAuthError) {
      applyFormattedAuthError(redirectAuthError);
      onClearRedirectError?.();
    }
  }, [redirectAuthError, applyFormattedAuthError, onClearRedirectError]);

  const handleLogin = async (method: 'popup' | 'redirect' = 'popup') => {
    setAuthError(null);
    setUnauthorizedHost(null);
    setCopiedHost(false);
    setSigningIn(true);
    try {
      if (method === 'redirect') {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      applyFormattedAuthError(err);
    } finally {
      setSigningIn(false);
    }
  };

  const handleAdminPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPassword.trim() || adminLoginBusy) return;
    setAdminLoginBusy(true);
    setAdminLoginError(null);
    try {
      const resp = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: adminPassword }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; customToken?: string; error?: string };
      if (!resp.ok || !data.ok || !data.customToken) {
        setAdminLoginError(data.error || 'تعذّر الدخول. تأكد من كلمة السر.');
        return;
      }
      await signInWithCustomToken(auth, data.customToken);
      setAdminPassword('');
    } catch {
      setAdminLoginError('تعذّر الاتصال بالخادم. جرّب تاني.');
    } finally {
      setAdminLoginBusy(false);
    }
  };

  const handleVerifySecurityPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email || !passwordInput) return;
    setPasswordGateError(null);
    setVerifyingPassword(true);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/teachers/verify-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ password: passwordInput }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !payload.ok) {
        setPasswordGateError(payload.error || 'كلمة مرور الأمان غير صحيحة.');
        return;
      }
      const normalized = user.email.trim().toLowerCase();
      setVerifiedSessionKey(`${user.uid}:${normalized}`);
      try {
        window.localStorage.setItem(PASSWORD_GATE_STORAGE_KEY, `${user.uid}:${normalized}`);
      } catch {
        // ignore
      }
      setPasswordInput('');
      setPasswordGate('verified');
    } catch {
      setPasswordGateError('تعذر الاتصال بالخادم للتحقق من كلمة المرور. حاول مرة أخرى.');
    } finally {
      setVerifyingPassword(false);
    }
  };

  const handleLogout = async () => {
    setActiveTeacherId(null);
    setAuthError(null);
    setAccessError(null);
    setVerifiedSessionKey(null);
    try {
      window.localStorage.removeItem(PASSWORD_GATE_STORAGE_KEY);
    } catch {
      // ignore
    }
    setPasswordGate('idle');
    setPasswordGateError(null);
    setPasswordInput('');
    await signOut(auth);
  };

  const handleSwitchAccount = async () => {
    await handleLogout();
    await handleLogin('popup');
  };

  const mergedTeacherProfiles = useMemo(() => {
    const byId = new Map<string, TeacherProfile>();
    DEFAULT_TEACHER_PROFILES.forEach((d) => byId.set(d.id, d));
    teacherProfiles.forEach((p) => byId.set(p.id, p));
    return Array.from(byId.values()).sort((a, b) => a.displayOrder - b.displayOrder);
  }, [teacherProfiles]);

  const effectiveTeacherId = !isCenterAdmin ? boundProfileId : activeTeacherId;

  const activeTeacherProfile = useMemo(() => {
    if (!effectiveTeacherId) return null;
    return mergedTeacherProfiles.find((tp) => tp.id === effectiveTeacherId) || null;
  }, [effectiveTeacherId, mergedTeacherProfiles]);

  const scopedTeacher: ScopedTeacherContext | null = useMemo(() => {
    if (!activeTeacherProfile) return null;
    return {
      id: activeTeacherProfile.id,
      name: activeTeacherProfile.name,
      subject: activeTeacherProfile.subject,
    };
  }, [activeTeacherProfile]);

  const auditActor: AuditActorContext = useMemo(
    () => ({
      uid: user?.uid || 'unknown',
      email: user?.email || 'unknown@local',
      name: scopedTeacher?.name || authRecord?.displayName || user?.displayName || user?.email || 'المعلم',
      role: isCenterAdmin ? 'center_admin' : 'teacher',
      teacherId: scopedTeacher?.id || boundProfileId || '',
    }),
    [user?.uid, user?.email, user?.displayName, authRecord?.displayName, scopedTeacher, isCenterAdmin, boundProfileId]
  );

  // Scoped datasets for when Center Admin inspects a specific teacher profile OR a scoped teacher signs in
  const scopedStudents = useMemo(() => {
    if (!scopedTeacher) return students;
    return students.filter((s) => studentBelongsToTeacher(s, scopedTeacher.id, studentLinks));
  }, [students, scopedTeacher, studentLinks]);

  const scopedRecords = useMemo(() => {
    if (!scopedTeacher) return records;
    return records.filter((r) => r.teacherId === scopedTeacher.id);
  }, [records, scopedTeacher]);

  const scopedAlerts = useMemo(() => {
    if (!scopedTeacher) return parentAlerts;
    return parentAlerts.filter((a) => a.teacherId === scopedTeacher.id);
  }, [parentAlerts, scopedTeacher]);

  const scopedAbsenceAlerts = useMemo(() => {
    if (!scopedTeacher) return absenceAlerts;
    return absenceAlerts.filter((a) => a.teacher_id === scopedTeacher.id);
  }, [absenceAlerts, scopedTeacher]);

  const scopedNormalizedSessions = useMemo(() => {
    if (!scopedTeacher) return normalizedSessions;
    return normalizedSessions.filter((s) => s.teacher_id === scopedTeacher.id);
  }, [normalizedSessions, scopedTeacher]);

  const scopedNormalizedAttendance = useMemo(() => {
    if (!scopedTeacher) return normalizedAttendance;
    return normalizedAttendance.filter((a) => a.teacher_id === scopedTeacher.id);
  }, [normalizedAttendance, scopedTeacher]);

  const scopedGroups = useMemo(() => {
    if (!scopedTeacher) return groups;
    return groups.filter((g) => g.teacherId === scopedTeacher.id);
  }, [groups, scopedTeacher]);

  const scopedLinks = useMemo(() => {
    if (!scopedTeacher) return studentLinks;
    return studentLinks.filter((l) => l.teacherId === scopedTeacher.id);
  }, [studentLinks, scopedTeacher]);

  const scopedTasks = useMemo(() => {
    if (!scopedTeacher) return teacherTasks;
    return teacherTasks.filter((t) => t.teacherId === scopedTeacher.id);
  }, [teacherTasks, scopedTeacher]);

  const scopedAuditLogs = useMemo(() => {
    if (!scopedTeacher) return auditLogs;
    return auditLogs.filter((a) => a.teacherId === scopedTeacher.id);
  }, [auditLogs, scopedTeacher]);

  const scopedOverviewSessions = useMemo(() => {
    if (!scopedTeacher) return sessions;
    return sessions.filter((s) =>
      matchesTeacherOwnership(s.teacherId, scopedTeacher, s.instructorName, s.title)
    );
  }, [sessions, scopedTeacher]);

  const scopedOverviewSchedules = useMemo(() => {
    if (!scopedTeacher) return schedules;
    return schedules.filter((s) =>
      matchesTeacherOwnership(s.teacherId, scopedTeacher, s.instructor, s.title)
    );
  }, [schedules, scopedTeacher]);

  const scopedOverviewRegistrations = useMemo(() => {
    if (!scopedTeacher) return registrations;
    return registrations.filter((r) =>
      matchesTeacherOwnership(r.teacherId, scopedTeacher, r.teacherName, r.subjectName)
    );
  }, [registrations, scopedTeacher]);

  const scopedHonors = useMemo(() => {
    if (!scopedTeacher) return honors;
    return honors.filter((h) => h.teacherId === scopedTeacher.id);
  }, [honors, scopedTeacher]);

  const scopedAccomplishments = useMemo(() => {
    if (!scopedTeacher) return accomplishments;
    return accomplishments.filter((a) =>
      matchesTeacherOwnership(a.teacherId, scopedTeacher, a.subjectOrTrack, a.title)
    );
  }, [accomplishments, scopedTeacher]);

  const scopedAnnouncements = useMemo(() => {
    if (!scopedTeacher) return announcements;
    return announcements.filter((a) => a.teacherId === scopedTeacher.id);
  }, [announcements, scopedTeacher]);

  const scopedSummaries = useMemo(() => {
    if (!scopedTeacher) return summaries;
    return summaries.filter((s) =>
      matchesTeacherOwnership(s.teacherId, scopedTeacher, s.subject, s.title)
    );
  }, [summaries, scopedTeacher]);

  const scopedSupportMessages = useMemo(() => {
    if (!scopedTeacher) return supportMessages;
    return supportMessages.filter(
      (m) =>
        m.teacherId === scopedTeacher.id ||
        matchesTeacherOwnership(m.teacherId, scopedTeacher, m.teacherName, m.subjectName)
    );
  }, [supportMessages, scopedTeacher]);

  const sheetForms = useMemo(() => {
    if (!scopedTeacher) return forms;
    return forms.filter((f) => !f.teacherId || f.teacherId === scopedTeacher.id);
  }, [forms, scopedTeacher]);

  const sheetResponses = useMemo(() => {
    if (!scopedTeacher) return responses;
    return responses.filter((r) => !r.teacherId || r.teacherId === scopedTeacher.id);
  }, [responses, scopedTeacher]);

  const centerAnalyticsDataset = useMemo(
    () => ({
      students,
      records,
      classSessions: sessions,
      normalizedSessions,
      normalizedAttendance,
      studentLinks,
      teacherProfiles: mergedTeacherProfiles,
    }),
    [
      students,
      records,
      sessions,
      normalizedSessions,
      normalizedAttendance,
      studentLinks,
      mergedTeacherProfiles,
    ]
  );

  const triggeredRulesCount = useMemo(() => {
    if (!isCenterAdmin) return 0;
    return evaluateAllCenterRules(
      centerRules,
      centerAnalyticsDataset,
      getCurrentMonthKey()
    ).filter((r) => r.triggered).length;
  }, [isCenterAdmin, centerRules, centerAnalyticsDataset]);

  // Automatically route new portal registrations straight into the assigned teacher's sheet (idempotent)
  useEffect(() => {
    if (!user || !authReady || checkingAccess || !isAuthorizedTeacher) return;
    if (!studentsLoaded || !linksLoaded || !teacherProfilesLoaded) return;
    if (!isCenterAdmin && !boundProfileId) return;

    const unsyncedNew = scopedOverviewRegistrations.filter(
      (r) => r.status === 'جديد' && !syncedRegIdsRef.current.has(r.id)
    );
    if (unsyncedNew.length === 0) return;

    unsyncedNew.forEach((r) => syncedRegIdsRef.current.add(r.id));

    void syncRegistrationsToTeacherSheets({
      registrations: unsyncedNew,
      existingStudents: students,
      existingLinks: studentLinks,
      teacherProfiles: mergedTeacherProfiles,
      scopedTeacher,
      isCenterAdmin,
      ownerId: user.uid,
      auditActor,
    }).catch(() => {
      // Allow retry on transient failure
      unsyncedNew.forEach((r) => syncedRegIdsRef.current.delete(r.id));
    });
  }, [
    user,
    authReady,
    checkingAccess,
    isAuthorizedTeacher,
    studentsLoaded,
    linksLoaded,
    teacherProfilesLoaded,
    isCenterAdmin,
    boundProfileId,
    scopedOverviewRegistrations,
    students,
    studentLinks,
    mergedTeacherProfiles,
    scopedTeacher,
    auditActor,
  ]);

  const handleSelectTeacherProfile = (
    profileId: string | null,
    targetSection: TeacherSection = 'students'
  ) => {
    if (!isCenterAdmin) return;
    if (!profileId) {
      setActiveTeacherId(null);
      setShowProfilePicker(false);
      setSection('overview');
      return;
    }

    setActiveTeacherId(profileId);
    setSelectedSheetTeacherId(profileId);
    setShowProfilePicker(false);
    setSection(targetSection);
  };

  const seedInitialData = async () => {
    if (!user || !isCenterAdmin) return;
    setSeeding(true);
    const today = todayIsoDate();
    const defaultTeacherId = 'tch_mohammed_sobhy';
    const defaultTeacherName = 'مستر محمد صبحي';
    try {
      const batch = writeBatch(db);
      const ownerId = user.uid;

      // Schedules
      batch.set(doc(db, 'schedules', 'sch_demo_1'), {
        title: 'العلوم والفيزياء الحديثة — مراجعة وتطبيقات',
        gradeLevel: 'الصف الثالث الثانوي',
        groupName: 'مجموعة النخبة',
        dayOfWeek: 'السبت',
        timeSlot: '04:00 م - 06:00 م',
        location: 'قاعة نيو أكاديمي الرئيسية (1)',
        instructor: defaultTeacherName,
        teacherId: defaultTeacherId,
        notes: 'يرجى إحضار كراسة الملاحظات وملزمة الفصل',
        isActive: true,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'schedules', 'sch_demo_2'), {
        title: 'الرياضيات التطبيقية — حل امتحانات شاملة',
        gradeLevel: 'الصف الثالث الثانوي',
        groupName: 'المجموعة الثانية',
        dayOfWeek: 'الثلاثاء',
        timeSlot: '06:30 م - 08:30 م',
        location: 'قاعة التفوق (2)',
        instructor: 'مستر أحمد كفافي',
        teacherId: 'tch_ahmed_kafafy',
        notes: 'اختبار قصير أول 20 دقيقة من الحصة',
        isActive: true,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Announcements ("حاجات تهمك")
      batch.set(doc(db, 'announcements', 'ann_demo_1'), {
        title: 'خطة المتابعة الشهرية وأهم نصائح التفوق',
        gradeLevel: 'الكل',
        category: 'نصائح وإرشادات',
        body: 'نرحب بأولياء الأمور وطلاب نيو أكاديمي. ننصح بمتابعة التسميع والامتحان الشامل أولاً بأول لضمان تثبيت كل وحدة قبل الانتقال للتالية.',
        isPinned: true,
        isPublished: true,
        dateLabel: today,
        teacherId: defaultTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Lesson Summary
      batch.set(doc(db, 'summaries', 'sum_demo_1'), {
        title: 'ملخص شامل: قوانين التيار الكهربائي والمقاومة النوعية',
        subject: 'العلوم',
        gradeLevel: 'الصف الثالث الثانوي',
        summaryText:
          'يتناول هذا الملخص العلاقة بين شدة التيار الكهربائي وفرق الجهد والمقاومة الكهربائية، مع توضيح العوامل المؤثرة في المقاومة النوعية والتوصيلية الكهربائية للموصلات.',
        keyPoints: [
          'قانون أوم: يتناسب فرق الجهد طردياً مع شدة التيار عند ثبوت درجة الحرارة.',
          'المقاومة النوعية خاصية فيزيائية مميزة للمادة تتوقف على نوع المادة ودرجة الحرارة فقط.',
          'عند سحب سلك بانتظام ليزداد طوله إلى الضعف تزداد مقاومته إلى أربعة أمثالها.',
        ],
        resourceUrl: '',
        dateLabel: today,
        isPublished: true,
        teacherId: defaultTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Sample Honor Roll entries across tiers
      batch.set(doc(db, 'honors', 'hon_demo_1'), {
        honoreeName: 'عمر خالد عبد الرحمن',
        gradeLevel: 'الصف الثالث الثانوي',
        title: 'المركز الأول في امتحان الفصل الأول الشامل (48 / 50)',
        description: 'تفوق مستمر والتزام كامل بالحصص والواجبات في سنتر نيو أكاديمي.',
        tier: 'ماسي',
        scorePercent: 96,
        dateLabel: today,
        isPublished: true,
        teacherId: defaultTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'honors', 'hon_demo_2'), {
        honoreeName: 'سلمى أحمد محمود',
        gradeLevel: 'الصف الثاني الثانوي',
        title: 'تفوق في امتحان الوحدة الثانية والتفاعل الأسبوعي',
        description: 'التزام نموذجي وحضور 100% لجميع الاختبارات الدورية.',
        tier: 'ذهبي',
        scorePercent: 92,
        dateLabel: today,
        isPublished: true,
        teacherId: 'tch_ahmed_kafafy',
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Seed the 3 core teachers
      DEFAULT_TEACHER_PROFILES.forEach((t) => {
        batch.set(doc(db, 'teacher_profiles', t.id), {
          name: t.name,
          subject: t.subject,
          title: t.title || '',
          bio: t.bio || '',
          highlights: t.highlights || '',
          phone: t.phone || '',
          photoUrl: t.photoUrl || '',
          displayOrder: t.displayOrder,
          isVisible: true,
          updatedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      await batch.commit();
    } catch (err) {
      reportListenerError(err, OperationType.WRITE, 'batch_seed');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady || checkingAccess) {
    return (
      <div className="max-w-7xl mx-auto px-6 py-20 text-center">
        <div className="w-10 h-10 border-2 border-[#0B3B32] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="mt-4 text-sm text-[#4A5568]">جاري التحقق من صلاحية حساب المعلم...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-8 sm:p-10 text-center space-y-6 shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center">
            <LogIn className="w-7 h-7" />
          </div>
          <div>
            <p className="text-xs font-medium text-[#8A641E] mb-1">لوحة إدارة سنتر نيو أكاديمي</p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1E2E]">
              تسجيل دخول المعلم والإدارة
            </h1>
            <p className="mt-3 text-sm text-[#4A5568] leading-relaxed">
              سجّل الدخول مباشرة بحساب Google المعتمد للوصول إلى شيتات الطلاب، رصد الحصص والغياب، وإدارة تنبيهات أولياء الأمور.
            </p>
          </div>
          {authError && (
            <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] space-y-3 text-right">
              <p className="leading-relaxed font-semibold">{authError}</p>
              {unauthorizedHost && (
                <div className="space-y-2.5 bg-white border border-[#FECACA] rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2">
                    <code
                      dir="ltr"
                      className="font-mono text-[11px] text-[#0F1E2E] select-all break-all text-left"
                    >
                      {unauthorizedHost}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(unauthorizedHost);
                        setCopiedHost(true);
                        setTimeout(() => setCopiedHost(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0B3B32] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      {copiedHost ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedHost ? 'تم النسخ' : 'نسخ النطاق'}</span>
                    </button>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-[#334155] leading-relaxed">
                    <li>افتح إعدادات Authentication في Firebase ثم اختر Settings ثم Authorized domains.</li>
                    <li>اضغط Add domain والصق النطاق المنسوخ أعلاه (نطاق Vercel أو الدومين الخاص بك).</li>
                    <li>بعد الحفظ اضغط تحديث الصفحة وسجّل الدخول مباشرة.</li>
                  </ol>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {FIREBASE_PROJECT_ID && (
                      <a
                        href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] font-semibold hover:bg-[#F3E9D4]"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>فتح Authorized Domains</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#FECACA] bg-white text-[#991B1B] font-semibold hover:bg-[#FEF2F2] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>تحديث الصفحة</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void handleLogin('popup')}
              disabled={signingIn}
              className="w-full py-3 px-6 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
            >
              {signingIn ? 'جاري فتح نافذة تسجيل الدخول...' : 'تسجيل الدخول عبر Google'}
            </button>
            <button
              type="button"
              onClick={() => void handleLogin('redirect')}
              disabled={signingIn}
              className="w-full py-2.5 px-5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3EFE6] disabled:opacity-50 cursor-pointer"
            >
              الدخول عبر إعادة التوجيه (في حال حظر المتصفح للنوافذ المنبثقة)
            </button>
          </div>

          <form onSubmit={(e) => void handleAdminPasswordLogin(e)} className="mt-4 pt-4 border-t border-[#E5E0D5] space-y-2">
            <p className="text-[11px] font-bold text-[#64748B]">دخول الإدارة بكلمة سر (من غير Google)</p>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="كلمة سر الإدارة"
                autoComplete="current-password"
                className="flex-1 rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={adminLoginBusy || !adminPassword.trim()}
                className="rounded-lg bg-[#0F1E2E] text-white px-4 py-2 text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {adminLoginBusy ? 'جاري الدخول...' : 'دخول'}
              </button>
            </div>
            {adminLoginError && <p className="text-[11px] font-bold text-red-700">{adminLoginError}</p>}
          </form>
        </div>
      </div>
    );
  }

  if (user && !user.emailVerified) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#F59E0B]/40 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF3C7] text-[#B45309] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              يرجى تأكيد البريد الإلكتروني أولاً
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              البريد الإلكتروني{' '}
              <span className="font-mono text-[#0F1E2E]">{user.email}</span> غير مؤكد بعد. يرجى تفعيل البريد أو تسجيل الدخول بحساب Google آخر موثق.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={async () => {
                await user.reload();
                setAccessCheckNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer"
            >
              <span>تحديث الحالة</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>تجربة حساب آخر</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#FECACA] text-[#B91C1C] text-sm font-semibold rounded-lg hover:bg-[#FEF2F2] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthorizedTeacher) {
    const isDeactivated = Boolean(authRecord && authRecord.isActive === false);
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#FECACA] rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              {accessError
                ? 'تعذر التحقق من صلاحيات الحساب'
                : isDeactivated
                ? 'تم إيقاف صلاحية هذا الحساب مؤقتاً'
                : 'الحساب غير مصرح له بالدخول'}
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              أنت مسجل حالياً بالبريد الإلكتروني{' '}
              <span className="font-mono text-[#0F1E2E]">{user.email}</span>.{' '}
              {accessError
                ? accessError
                : isDeactivated
                ? 'قام مسؤول الإدارة العليا بإيقاف هذا الحساب مؤقتاً. لا يمكن فتح لوحة المعلم إلا بعد إعادة التفعيل.'
                : 'بوابة الإدارة والمعلمين مقفلة بالكامل على حساب الإدارة العليا المحدد والمعلمين المضافين في قائمة الصلاحيات فقط.'}
            </p>
            {user.email && !isDeactivated && (
              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(user.email || '');
                    setCopiedEmail(true);
                    setTimeout(() => setCopiedEmail(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold text-[#0F1E2E] cursor-pointer"
                >
                  {copiedEmail ? <Check className="w-3.5 h-3.5 text-[#0D6E52]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedEmail ? 'تم نسخ البريد الإلكتروني' : 'نسخ البريد الإلكتروني لإرساله للإدارة العليا'}</span>
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setAccessCheckNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة التحقق</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>الدخول بحساب Google آخر</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#FECACA] text-[#B91C1C] text-sm font-semibold rounded-lg hover:bg-[#FEF2F2] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Belt and braces: even if some path sets the gate to error/required, the top admin
  // always gets the portal, never this screen.
  const gateForRender = isPrimaryOwner && passwordGate === 'error' ? 'verified' : passwordGate;

  if (gateForRender === 'error') {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#FECACA] rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              تعذر إتمام التحقق الأمني
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              {passwordGateError || 'تعذر التحقق من حالة كلمة مرور الأمان الإضافية.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setAccessCheckNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة المحاولة</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (gateForRender === 'required' || gateForRender !== 'verified') {
    return (
      <div className="max-w-md mx-auto px-6 py-16">
        <form
          onSubmit={handleVerifySecurityPassword}
          className="bg-white border border-[#E5E0D5] rounded-2xl p-8 space-y-5 shadow-sm"
        >
          <div className="text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center">
              <KeyRound className="w-6 h-6" />
            </div>
            <p className="text-xs font-semibold text-[#8A641E]">طبقة حماية إضافية</p>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              أدخل كلمة مرور المعلم
            </h2>
            <p className="text-xs text-[#64748B] leading-relaxed">
              تم التحقق من حساب Google{' '}
              <span dir="ltr" className="font-mono text-[#0F1E2E] font-semibold">
                {user.email}
              </span>
              . أدخل كلمة المرور التي حددتها الإدارة العليا لفتح حسابك.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#334155]">
              كلمة مرور الأمان الإضافية *
            </label>
            <div className="relative">
              <input
                type={showPasswordInput ? 'text' : 'password'}
                required
                autoFocus
                maxLength={128}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="أدخل كلمة المرور..."
                dir="ltr"
                className="w-full pl-10 pr-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono text-left focus:outline-none focus:border-[#0B3B32]"
              />
              <button
                type="button"
                onClick={() => setShowPasswordInput((v) => !v)}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
                aria-label={showPasswordInput ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              >
                {showPasswordInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {passwordGateError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
              {passwordGateError}
            </div>
          )}

          <button
            type="submit"
            disabled={verifyingPassword || !passwordInput}
            className="w-full py-2.5 px-5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
          >
            {verifyingPassword ? 'جاري التحقق...' : 'فتح لوحة المعلم'}
          </button>

          <div className="flex items-center justify-between pt-2 border-t border-[#E5E0D5] text-xs">
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="text-[#0B3B32] font-semibold hover:underline cursor-pointer"
            >
              تغيير حساب Google
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="text-[#B91C1C] font-semibold hover:underline cursor-pointer"
            >
              تسجيل الخروج
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (!isCenterAdmin && !boundProfileId) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#F59E0B]/40 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF3C7] text-[#B45309] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              لم يتم ربط الحساب بملف معلم بعد
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              حسابك مفعل بدور معلم مادة، لكن يرجى من مشرف السنتر ربط البريد بملف المعلم الخاص بك في تبويب صلاحيات المعلمين لعرض طلابك ومجموعاتك المعزولة.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setAccessCheckNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تحديث</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pendingParentAlertsCount = scopedAlerts.filter((a) => a.status === 'جديد').length;
  const newAbsenceAlertsCount = scopedAbsenceAlerts.filter((a) => a.status === 'جديد').length;
  const unreadSupportCount = scopedSupportMessages.filter((m) => m.status === 'جديد').length;
  const openTeacherIssuesCount = teacherIssues.filter((i) => i.status !== 'تم').length;
  const pendingRegistrationsCount = scopedOverviewRegistrations.filter(
    (r) => r.status === 'جديد'
  ).length;


  // True until the scoped Firestore listeners have delivered their first snapshot.
  // Used to show "جارٍ التحميل…" instead of misleading zeros on a slow connection.
  const portalDataLoading = !(studentsLoaded && linksLoaded && teacherProfilesLoaded);

  type NavItem = {
    id: string;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    badgeCount?: number;
  };

  const rawNavGroups: { groupId: string; groupTitle: string; items: NavItem[] }[] = isCenterAdmin
    ? [
        {
          groupId: 'admin_core',
          groupTitle: '01. الإدارة العامة والتقارير الشهرية',
          items: [
            {
              id: 'center_students',
              label: 'طلاب السنتر',
              subtitle: portalDataLoading
                ? 'جارٍ التحميل…'
                : `كل الطلاب · فلتر بالمعلّم (${students.length})`,
              icon: <Users className="w-5 h-5" />,
            },
            ...mergedTeacherProfiles.map((tp) => ({
              id: `teacher_students:${tp.id}`,
              label: `طلاب ${tp.name}`,
              subtitle: portalDataLoading
                ? 'جارٍ التحميل…'
                : `${students.filter((s) => studentBelongsToTeacher(s, tp.id, studentLinks)).length} طالب · بحث بالكود أو الاسم أو الموبايل`,
              icon: <Users className="w-5 h-5" />,
            })),
            {
              id: 'overview',
              label: 'التقارير والرسومات البيانية',
              subtitle: `السنتر بالكامل · تقارير كل معلم · ${groups.length} مجموعة`,
              icon: <LayoutDashboard className="w-5 h-5" />,
            },
            {
              id: 'teachers',
              label: 'إدارة المعلمين والصلاحيات والتصميم',
              subtitle: 'إضافة معلم · صلاحيات البريد · تصميم البوابة',
              icon: <Settings className="w-5 h-5" />,
            },
            {
              id: 'monthly_analysis',
              label: 'التحليل',
              subtitle: 'حلّل الشهر ومقارنة شهر بشهر',
              icon: <Sparkles className="w-5 h-5" />,
            },
            {
              id: 'rules',
              label: 'القواعد',
              subtitle: `قواعد متابعة الأداء (${navCount('rules', centerRules.length)})`,
              icon: <SlidersHorizontal className="w-5 h-5" />,
              badgeCount: triggeredRulesCount,
            },
            {
              id: 'templates',
              label: 'القوالب',
              subtitle: 'الترحيب · الغياب · الامتحان · التقرير · الجائزة',
              icon: <FileText className="w-5 h-5" />,
            },
            {
              id: 'center_assistant',
              label: 'مساعد السنتر',
              subtitle: 'التنبيهات (كل القواعد) ونبض السنتر',
              icon: <Bot className="w-5 h-5" />,
              badgeCount: navCount('parentAlertsPending', pendingParentAlertsCount),
            },
            ...(isPrimaryOwner
              ? [
                  {
                    id: 'assistant_settings' as TeacherSection,
                    label: 'إعدادات مساعد السنتر',
                    subtitle: 'القواعد · الحدود · القوالب · المعاينة',
                    icon: <Sliders className="w-5 h-5" />,
                  },
                ]
              : []),
          ],
        },
        {
          groupId: 'daily',
          groupTitle: '02. الشيتات والحصص والغياب',
          items: [
            {
              id: 'students',
              label: portalDataLoading
                ? 'شيتات المعلمين والطلاب'
                : `شيتات المعلمين والطلاب (${navCount('students', students.length)})`,
              subtitle: 'الشهور والتقارير الشهرية التلقائية',
              icon: <Users className="w-5 h-5" />,
            },
            {
              id: 'sessions',
              label: portalDataLoading
                ? 'الحصص والامتحان الشامل'
                : `الحصص والامتحان الشامل (${navCount('sessions', sessions.length)})`,
              subtitle: 'بدء حصة أو امتحان شامل ورصد الحضور بالكود',
              icon: <ClipboardCheck className="w-5 h-5" />,
            },
            {
              id: 'parent_alerts',
              label: 'تنبيهات ولي الأمر والتقارير الآلية',
              subtitle: 'تنبيهات الغياب · إشعارات ولي الأمر · التقارير الشهرية',
              icon: <BellRing className="w-5 h-5" />,
              badgeCount: navCount('parentAlertsPending', pendingParentAlertsCount),
            },
          ],
        },
        {
          groupId: 'portal',
          groupTitle: '03. البوابة والطلبات والمحتوى',
          items: [
            {
              id: 'registrations',
              label: 'طلبات التسجيل ورسائل الدعم',
              subtitle: `طلبات واردة (${navCount('registrations', registrations.length)}) · الدعم`,
              icon: <UserPlus className="w-5 h-5" />,
              badgeCount:
                navCount('registrationsPending', pendingRegistrationsCount) +
                navCount('supportPending', unreadSupportCount),
            },
            {
              id: 'prospects',
              label: 'أولياء الأمور',
              subtitle: 'فعلي · سابق · مرشح',
              icon: <Users className="w-5 h-5" />,
            },
            {
              id: 'teacher_issues',
              label: 'صندوق المشاكل والطلبات',
              subtitle: 'ما يكتبه المعلمون · تأكيد ورد وإنجاز',
              icon: <MessageSquare className="w-5 h-5" />,
              badgeCount: openTeacherIssuesCount,
            },
            {
              id: 'content',
              label: 'محتوى البوابة والأوائل والفورم',
              subtitle: `المواعيد · حاجات تهمك · الأوائل (${navCount('honors', honors.length)})`,
              icon: <BookOpen className="w-5 h-5" />,
            },
          ],
        },
      ]
    : [
        {
          groupId: 'step_students',
          groupTitle: '01. الطلاب والشيت والشهور',
          items: [
            {
              id: 'students',
              label: `الشهر والصفوف والطلاب (${scopedStudents.length})`,
              subtitle: 'إضافة طالب · الشهور · ملفات الطلاب',
              icon: <Users className="w-5 h-5" />,
            },
          ],
        },
        {
          groupId: 'step_sessions',
          groupTitle: '02. رصد الحصص والغياب والمعايير',
          items: [
            {
              id: 'sessions',
              label: `الحصص والامتحان الشامل (${navCount('sessions', scopedOverviewSessions.length)})`,
              subtitle: 'حصة أو امتحان شامل · رصد بالكود · متابعة البنود',
              icon: <ClipboardCheck className="w-5 h-5" />,
            },
          ],
        },
        {
          groupId: 'step_alerts',
          groupTitle: '03. تنبيهات ولي الأمر الفورية والآلية',
          items: [
            {
              id: 'center_assistant',
              label: 'مساعد السنتر',
              subtitle: 'تنبيهات طلابك وفق كل قواعدك',
              icon: <Bot className="w-5 h-5" />,
              badgeCount: navCount('parentAlertsPending', pendingParentAlertsCount),
            },
            {
              id: 'parent_alerts',
              label: 'التنبيهات',
              subtitle: 'تنبيهات ولي الأمر · تنبيهات الغياب · التقارير الآلية',
              icon: <BellRing className="w-5 h-5" />,
              badgeCount:
                navCount('parentAlertsPending', pendingParentAlertsCount) +
                navCount('absencePending', newAbsenceAlertsCount),
            },
          ],
        },
        {
          groupId: 'step_reports',
          groupTitle: '04. التقارير الشهرية والمالية',
          items: [
            {
              id: 'overview',
              label: 'الرسومات البيانية والتقارير والمالية',
              subtitle: `إحصائياتك البصرية · ${navCount('groups', scopedGroups.length)} مجموعة · المالية`,
              icon: <LayoutDashboard className="w-5 h-5" />,
            },
          ],
        },
        {
          groupId: 'step_portal',
          groupTitle: '05. الطلبات والمحتوى وإعدادات المعلم',
          items: [
            {
              id: 'registrations',
              label: 'الطلبات ورسائل الدعم',
              subtitle: `تسجيل الطلاب الجدد (${navCount('registrations', scopedOverviewRegistrations.length)}) · الدعم`,
              icon: <UserPlus className="w-5 h-5" />,
              badgeCount:
                navCount('registrationsPending', pendingRegistrationsCount) +
                navCount('supportPending', unreadSupportCount),
            },
            {
              id: 'prospects',
              label: 'أولياء الأمور',
              subtitle: 'فعلي · سابق · مرشح',
              icon: <Users className="w-5 h-5" />,
            },
            {
              id: 'teacher_issues',
              label: 'صندوق المشاكل والطلبات',
              subtitle: 'ما يكتبه المعلمون · تأكيد ورد وإنجاز',
              icon: <MessageSquare className="w-5 h-5" />,
              badgeCount: openTeacherIssuesCount,
            },
            {
              id: 'content',
              label: 'محتوى البوابة والأوائل والفورم',
              subtitle: `المواعيد · الأوائل (${navCount('honors', scopedHonors.length)}) · التابات · الفورم`,
              icon: <BookOpen className="w-5 h-5" />,
            },
            {
              id: 'teachers',
              label: 'ملفي الشخصي والنبذة',
              subtitle: 'بيانات المعلم والنبذة والصورة',
              icon: <GraduationCap className="w-5 h-5" />,
            },
            {
              id: 'templates',
              label: 'القوالب',
              subtitle: 'تعديل قوالب الترحيب والغياب والامتحان والتقرير والجائزة',
              icon: <FileText className="w-5 h-5" />,
            },
          ],
        },
      ];

  // His own grouping of the admin sidebar (voice notes, Dec 13): four groups, rules and
  // templates last on their own, and anything that fits nowhere goes into group 3.
  const navGroups = (() => {
    if (!isCenterAdmin) return rawNavGroups;
    const flat = rawNavGroups.flatMap((group) => group.items);
    const used = new Set<string>();
    const take = (predicate: (item: NavItem) => boolean): NavItem[] =>
      flat
        .filter((item) => !used.has(item.id) && predicate(item))
        .map((item) => {
          used.add(item.id);
          return item;
        });

    const groups: { groupId: string; groupTitle: string; items: NavItem[] }[] = [
      {
        groupId: 'admin_assistant',
        groupTitle: '01. مساعد السنتر والحصص',
        items: [
          ...take((item) => item.id === 'center_assistant'),
          ...take((item) => item.id === 'sessions'),
          ...take((item) => item.id === 'teacher_issues'),
          ...take((item) => item.id === 'assistant_settings'),
        ],
      },
      {
        groupId: 'admin_students',
        groupTitle: '02. الطلاب وأولياء الأمور',
        items: [
          ...take((item) => item.id === 'center_students'),
          ...take((item) => item.id.startsWith('teacher_students:')),
          ...take((item) => item.id === 'students'),
          ...take((item) => item.id === 'prospects'),
        ],
      },
      {
        groupId: 'admin_alerts',
        groupTitle: '03. التنبيهات والطلبات والدعم',
        items: [
          ...take((item) => item.id === 'parent_alerts'),
          ...take((item) => item.id === 'registrations'),
        ],
      },
      {
        groupId: 'admin_rules',
        groupTitle: '04. القواعد والقوالب',
        items: [...take((item) => item.id === 'rules'), ...take((item) => item.id === 'templates')],
      },
    ];

    const leftovers = flat.filter((item) => !used.has(item.id));
    if (leftovers.length > 0) {
      groups[2].items.push(...leftovers);
    }

    return groups.filter((group) => group.items.length > 0);
  })();

  const isEmptyCenter =
    isCenterAdmin &&
    teacherProfiles.length === 0 &&
    schedules.length === 0 &&
    announcements.length === 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Profile Picker Modal (Center Admin only) */}
      {isCenterAdmin && showProfilePicker && (
        <div className="fixed inset-0 z-50 bg-[#0F1E2E]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E0D5] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-[#E5E0D5]">
              <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                اختر ملف المعلم للدخول
              </h3>
              <button
                type="button"
                onClick={() => setShowProfilePicker(false)}
                className="text-[#64748B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#4A5568]">
              عند الدخول لملف معلم محدد تُعرض وتُضاف المجموعات والطلاب والدرجات والحصص الخاصة به فقط.
            </p>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              <button
                type="button"
                onClick={() => handleSelectTeacherProfile(null)}
                className={`w-full text-right p-3 rounded-xl border transition-colors cursor-pointer ${
                  !activeTeacherId
                    ? 'bg-[#FAF5EB] border-[#9E7221]'
                    : 'bg-[#FAF8F5] border-[#E5E0D5] hover:border-[#9E7221]'
                }`}
              >
                <p className="font-display text-sm font-bold text-[#0F1E2E]">
                  لوحة الإدارة الكاملة للسنتر
                </p>
                <p className="text-xs text-[#64748B]">جميع المواد، ربط الطلاب، التصميم، الصلاحيات، الواتساب</p>
              </button>

              {mergedTeacherProfiles.map((tp) => {
                const isCurrent = activeTeacherId === tp.id;
                return (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() => handleSelectTeacherProfile(tp.id)}
                    className={`w-full text-right p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#FAF5EB] border-[#9E7221]'
                        : 'bg-[#FAF8F5] border-[#E5E0D5] hover:border-[#9E7221]'
                    }`}
                  >
                    <div>
                      <p className="font-display text-sm font-bold text-[#0F1E2E]">{tp.name}</p>
                      <p className="text-xs font-semibold text-[#8A641E]">مادة: {tp.subject}</p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#4A5568] shrink-0">
                      دخول
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-7 items-start">
        {/* Anti-Distraction Consolidated Category + Big-Tab Sidebar */}
        <aside className="w-full lg:w-80 shrink-0 bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
          <div className="px-2 pb-3 border-b border-[#E5E0D5] space-y-2">
            <div>
              <p className="text-xs text-[#8A641E] font-medium">
                {isCenterAdmin ? 'إدارة المنصة العامة (إحصائيات وتصميم)' : 'حساب المعلم الخاص (معزول)'}
              </p>
              <p className="text-sm font-bold text-[#0F1E2E] truncate mt-0.5">
                {user.displayName || user.email}
              </p>
            </div>

            {scopedTeacher ? (
              <div className="p-3 bg-[#FAF5EB] border border-[#9E7221]/40 rounded-xl space-y-0.5">
                <p className="text-[11px] text-[#8A641E] font-semibold">صفحتي وشيتي</p>
                <p className="text-xs font-bold text-[#0F1E2E]">{scopedTeacher.name}</p>
                <p className="text-[11px] text-[#4A5568]">مادة: {scopedTeacher.subject}</p>
              </div>
            ) : (
              <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-0.5">
                <p className="text-[11px] font-semibold text-[#0B3B32]">صلاحيات الإدارة العليا</p>
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  أقسام رئيسية مرتبة حسب الأولوية لسهولة الوصول بدون تشتيت.
                </p>
              </div>
            )}
          </div>

          <nav className="space-y-3">
            {navGroups.map((group) => {
              const isCollapsed = Boolean(collapsedCategories[group.groupId]);
              return (
                <div
                  key={group.groupId}
                  className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-2 space-y-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedCategories((prev) => ({
                        ...prev,
                        [group.groupId]: !prev[group.groupId],
                      }))
                    }
                    className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-bold text-[#8A641E] tracking-wide cursor-pointer"
                  >
                    <span>{group.groupTitle}</span>
                    {isCollapsed ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {!isCollapsed && (
                    <div className="flex flex-col gap-2">
                      {group.items.map((item) => {
                        const active = section === item.id;
                        const hasBadge = (item.badgeCount ?? 0) > 0;
                        return (
                          <div
                            key={item.id}
                            className={`w-full min-w-0 flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all ${
                              active
                                ? 'bg-[#0B3B32] border-[#0B3B32] text-white shadow-sm'
                                : 'bg-white border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]/60'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (item.id === 'parent_alerts') {
                                  setAlertsInitialFilter('all');
                                }
                                setSection(item.id as TeacherSection);
                              }}
                              className="flex-1 min-w-0 flex items-center gap-3 text-right cursor-pointer"
                            >
                              <div
                                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                  active
                                    ? 'bg-[#F5D08A] text-[#0B3B32]'
                                    : 'bg-[#FAF8F5] border border-[#E5E0D5] text-[#0B3B32]'
                                }`}
                              >
                                {item.icon}
                              </div>
                              <div className="min-w-0 flex-1 overflow-hidden">
                                <p className="text-[13px] font-bold leading-snug truncate">
                                  {item.label}
                                </p>
                                <p
                                  className={`text-[11px] truncate mt-0.5 ${
                                    active ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                                  }`}
                                >
                                  {item.subtitle}
                                </p>
                              </div>
                            </button>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {hasBadge && (
                                <span
                                  className={`inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-lg font-mono text-xs font-bold tabular-nums shrink-0 ${
                                    active
                                      ? 'bg-[#F5D08A] text-[#0B3B32]'
                                      : 'bg-[#B91C1C] text-white'
                                  }`}
                                >
                                  {item.badgeCount}
                                </span>
                              )}
                              <a
                                href={buildPortalUrl({ page: 'teacher_portal', sec: item.id })}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="فتح هذا القسم في صفحة جديدة"
                                aria-label={`فتح ${item.label} في صفحة جديدة`}
                                className={`p-1.5 rounded-lg border transition-colors ${
                                  active
                                    ? 'border-white/25 text-[#F5D08A] hover:bg-white/10'
                                    : 'border-[#E5E0D5] text-[#64748B] hover:text-[#0B3B32] hover:bg-[#FAF8F5]'
                                }`}
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="pt-2 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] rounded-xl transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace Content */}
        <main className="flex-1 min-w-0 w-full space-y-5">
          <ProblemNoticesHost />
          {dbSyncError && (
            <details className="text-[11px] text-[#94A3B8]">
              <summary className="cursor-pointer select-none">تشخيص تقني</summary>
              <p className="mt-1 leading-relaxed break-words">{dbSyncError}</p>
            </details>
          )}
          {isCenterAdmin && (
            <div className="bg-[#0B3B32] text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <ShieldCheck className="w-4 h-4 text-[#F5D08A] shrink-0" />
                <span>
                  <strong className="text-[#F5D08A]">وضع الإدارة العليا:</strong> لإضافة المعلمين والصلاحيات ومتابعة التقارير والرسومات البيانية (إضافة الطلاب تتم من حساب كل معلم)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigateToSection('overview')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    section === 'overview'
                      ? 'bg-[#F5D08A] text-[#0B3B32]'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  التقارير والرسومات البيانية
                </button>
                <button
                  type="button"
                  onClick={() => navigateToSection('teachers')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    section === 'teachers'
                      ? 'bg-[#F5D08A] text-[#0B3B32]'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  إضافة معلم والصلاحيات
                </button>
              </div>
            </div>
          )}

          {!isCenterAdmin && scopedTeacher && (
            <div className="bg-[#0B3B32] text-white rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs">
                <GraduationCap className="w-4 h-4 text-[#F5D08A]" />
                <span>
                  بوابة <strong className="text-[#F5D08A]">{scopedTeacher.name}</strong> · مادة{' '}
                  <strong>{scopedTeacher.subject}</strong> (إدارة كاملة لشيت الطلاب والكود والحصص والاستطلاعات والدعم)
                </span>
              </div>
            </div>
          )}

          {/* CONSOLIDATED TAB 1: MONTH + GRADES + STUDENTS */}
          {section.startsWith('teacher_students:') && isCenterAdmin && (
            <QuickTeacherStudents
              teacherId={section.slice('teacher_students:'.length)}
              teacherName={
                mergedTeacherProfiles.find(
                  (tp) => tp.id === section.slice('teacher_students:'.length)
                )?.name || 'المعلم'
              }
              teacherSubject={
                mergedTeacherProfiles.find(
                  (tp) => tp.id === section.slice('teacher_students:'.length)
                )?.subject
              }
              students={students}
              studentLinks={studentLinks}
              loading={portalDataLoading}
            />
          )}

          {section === 'center_students' && isCenterAdmin && (
            <CenterStudentsDirectory students={students} teacherProfiles={mergedTeacherProfiles} />
          )}

          {section === 'students' && (
            <StudentManager
              students={isCenterAdmin ? students : scopedStudents}
              records={isCenterAdmin ? records : scopedRecords}
              sessions={isCenterAdmin ? sessions : scopedOverviewSessions}
              groups={isCenterAdmin ? groups : scopedGroups}
              studentLinks={isCenterAdmin ? studentLinks : scopedLinks}
              registrations={isCenterAdmin ? registrations : scopedOverviewRegistrations}
              parentAlerts={isCenterAdmin ? parentAlerts : scopedAlerts}
              enrollmentCards={enrollmentCards}
              studentAnalyses={studentAnalyses}
              teacherProfiles={mergedTeacherProfiles}
              teacherPageTabs={teacherPageTabs}
              scopedTeacher={isCenterAdmin ? null : scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              allowAddStudent={!isCenterAdmin}
              selectedSheetTeacherId={selectedSheetTeacherId}
              onSelectSheetTeacherId={(teacherId) => {
                setSelectedSheetTeacherId(teacherId);
              }}
              prefillStudentId={prefillStudentId}
              onClearPrefillStudent={() => setPrefillStudentId(null)}
              onOpenAttendanceSheet={(teacherId, gradeLevel, monthPrefix) => {
                setPrefillSheet({ teacherId, gradeLevel, monthPrefix });
                setSection('sessions');
              }}
              onOpenAbsenceAlerts={() => {
                setAlertsInitialFilter('absence');
                setSection('parent_alerts');
              }}
              onOpenHonorsTab={() => navigateToSection('honors')}
              onOpenVisualAnalytics={() => navigateToSection('overview')}
              assistantConfig={assistantConfig}
              activeTemplates={resolveTemplatesForTeacher(
                templatesDoc,
                selectedSheetTeacherId || effectiveTeacherId || boundProfileId || scopedTeacher?.id
              )}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* CONSOLIDATED TAB 2: SESSIONS + EXAMS + OPEN CRITERIA */}
          {section === 'sessions' && (
            <SessionTrackerManager
              sessions={scopedOverviewSessions}
              students={scopedStudents}
              records={scopedRecords}
              schedules={scopedOverviewSchedules}
              groups={scopedGroups}
              studentLinks={scopedLinks}
              registrations={scopedOverviewRegistrations}
              enrollmentCards={enrollmentCards}
              teacherProfiles={mergedTeacherProfiles}
              teacherPageTabs={teacherPageTabs}
              teacherTasks={scopedTasks}
              parentAlerts={scopedAlerts}
              whatsAppConfig={whatsAppConfig}
              scopedTeacher={scopedTeacher}
              prefillSchedule={prefillSchedule}
              onClearPrefill={() => setPrefillSchedule(null)}
              prefillSheet={prefillSheet}
              onClearPrefillSheet={() => setPrefillSheet(null)}
              prefillSessionId={prefillSessionId}
              onClearPrefillSession={() => setPrefillSessionId(null)}
              onNavigateToAlerts={(filter) => {
                setAlertsInitialFilter(filter || 'absence');
                setSection('parent_alerts');
              }}
              normalizedSessions={scopedNormalizedSessions}
              normalizedAttendance={scopedNormalizedAttendance}
              assistantConfig={assistantConfig}
              activeTemplates={resolveTemplatesForTeacher(
                templatesDoc,
                scopedTeacher?.id || effectiveTeacherId || boundProfileId
              )}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* CENTER ASSISTANT («مساعد السنتر»: التنبيهات + نبض السنتر) */}
          {section === 'center_assistant' && (
            <CenterAssistantScreen
              parentAlerts={scopedAlerts}
              classSessions={scopedOverviewSessions}
              records={scopedRecords}
              students={scopedStudents}
              groups={scopedGroups}
              teacherProfiles={mergedTeacherProfiles}
              enrollmentCards={enrollmentCards}
              registrations={registrations}
              studentLinks={studentLinks}
              analysisReports={analysisReports}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              assistantConfig={assistantConfig}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* PRIMARY OWNER ONLY: ASSISTANT SETTINGS («إعدادات مساعد السنتر») */}
          {section === 'assistant_settings' && isPrimaryOwner && (
            <AssistantSettingsScreen
              rawConfig={rawAssistantConfig}
              activeConfig={assistantConfig}
              isPrimaryOwner={isPrimaryOwner}
              ownerUid={user.uid}
              ownerEmail={user.email || ''}
              auditActor={auditActor}
              students={students}
              classSessions={sessions}
              records={records}
              groups={groups}
              parentAlerts={parentAlerts}
              teacherProfiles={mergedTeacherProfiles}
              enrollmentCards={enrollmentCards}
              registrations={registrations}
            />
          )}

          {/* ABSENCE ALERTS SCREEN («التنبيهات») - legacy id, now the absence sub-tab of the alerts hub */}
          {section === 'alerts' && (
            <AbsenceAlertsScreen
              alerts={scopedAbsenceAlerts}
              normalizedSessions={scopedNormalizedSessions}
              normalizedAttendance={scopedNormalizedAttendance}
              classSessions={scopedOverviewSessions}
              students={scopedStudents}
              groups={scopedGroups}
              teacherProfiles={mergedTeacherProfiles}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              assistantConfig={assistantConfig}
              ownerId={user.uid}
            />
          )}

          {/* ADMIN-ONLY RULES SCREEN («القواعد») */}
          {section === 'rules' && isCenterAdmin && (
            <RulesManagerScreen
              rules={centerRules}
              dataset={centerAnalyticsDataset}
              ownerId={user.uid}
            />
          )}

          {/* ADMIN-ONLY MONTHLY ANALYSIS SCREEN («التحليل») */}
          {section === 'monthly_analysis' && isCenterAdmin && (
            <MonthlyAnalysisScreen
              analyses={monthlyAnalyses}
              rules={centerRules}
              dataset={centerAnalyticsDataset}
              ownerId={user.uid}
            />
          )}

          {/* CONSOLIDATED TAB 3: PARENT ALERTS + ABSENCE ALERTS (one section, two sub-tabs) */}
          {section === 'teacher_issues' && (
            <TeacherIssuesBox
              isCenterAdmin={isCenterAdmin}
              teacherId={scopedTeacher?.id || ''}
              teacherName={scopedTeacher?.name || user?.displayName || user?.email || ''}
            />
          )}

          {section === 'parent_alerts' && (
            <div className="mb-4 flex flex-wrap items-center gap-2 bg-white border border-[#E5E0D5] rounded-xl p-2">
              <button
                type="button"
                onClick={() => setAlertsHubTab('parent')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  alertsHubTab === 'parent'
                    ? 'bg-[#0B3B32] text-white'
                    : 'bg-[#FAF8F5] text-[#0F1E2E] hover:bg-[#F1EDE4]'
                }`}
              >
                تنبيهات ولي الأمر والتقارير الآلية
                {pendingParentAlertsCount > 0 && (
                  <span className="font-mono tabular-nums mx-1.5 text-[#F5D08A]">{pendingParentAlertsCount}</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setAlertsHubTab('absence')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  alertsHubTab === 'absence'
                    ? 'bg-[#0B3B32] text-white'
                    : 'bg-[#FAF8F5] text-[#0F1E2E] hover:bg-[#F1EDE4]'
                }`}
              >
                تنبيهات الغياب
                {newAbsenceAlertsCount > 0 && (
                  <span className="font-mono tabular-nums mx-1.5 text-[#8A5A12]">{newAbsenceAlertsCount}</span>
                )}
              </button>
              {!assistantConfig.enableAttendanceAlerts && (
                <span className="text-[11px] text-[#8A5A12] font-bold">
                  تنبيهات الغياب متوقفة من إعدادات المساعد
                </span>
              )}
            </div>
          )}

          {section === 'parent_alerts' && alertsHubTab === 'absence' && (
            <AbsenceAlertsScreen
              alerts={scopedAbsenceAlerts}
              normalizedSessions={scopedNormalizedSessions}
              normalizedAttendance={scopedNormalizedAttendance}
              classSessions={scopedOverviewSessions}
              students={scopedStudents}
              groups={scopedGroups}
              teacherProfiles={mergedTeacherProfiles}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              assistantConfig={assistantConfig}
              ownerId={user.uid}
            />
          )}

          {section === 'parent_alerts' && alertsHubTab === 'parent' && (
            <ParentAlertsManager
              alerts={scopedAlerts}
              students={scopedStudents}
              sessions={scopedOverviewSessions}
              records={scopedRecords}
              registrations={scopedOverviewRegistrations}
              whatsAppConfig={whatsAppConfig}
              scopedTeacher={scopedTeacher}
              teacherProfiles={mergedTeacherProfiles}
              teacherPageTabs={teacherPageTabs}
              isCenterAdmin={isCenterAdmin}
              initialFilter={alertsInitialFilter}
              onOpenSession={(sessionId) => {
                setPrefillSessionId(sessionId || null);
                setSection('sessions');
              }}
              onOpenStudent={(studentId) => {
                setPrefillStudentId(studentId);
                setSection('students');
              }}
              assistantConfig={assistantConfig}
              groups={isCenterAdmin ? groups : scopedGroups}
              activeTemplates={resolveTemplatesForTeacher(
                templatesDoc,
                scopedTeacher?.id || effectiveTeacherId || boundProfileId
              )}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* CONSOLIDATED TAB 4: OVERVIEW + GROUPS + MANUAL LEDGER */}
          {section === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
                {[
                  {
                    id: 'summary' as const,
                    title: isCenterAdmin ? 'التقارير العامة والبحث بالكود' : 'نظرة عامة والبحث بالكود',
                    subtitle: 'ملخص الأداء والمستوى الشهري',
                  },
                  {
                    id: 'groups' as const,
                    title: `المجموعات والربط (${scopedGroups.length})`,
                    subtitle: 'تنظيم المواعيد والقاعات والطلاب',
                  },
                  {
                    id: 'manual' as const,
                    title: `المصاريف والدرجات اليدوية (${scopedRecords.length})`,
                    subtitle: 'قيود يدوية إضافية للمدفوعات',
                  },
                ].map((sub) => {
                  const active = overviewSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setOverviewSubTab(sub.id)}
                      className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                        active
                          ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                          : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                      }`}
                    >
                      <p className="text-sm font-bold">{sub.title}</p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          active ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                        }`}
                      >
                        {sub.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>

              {overviewSubTab === 'summary' && (
                <TeacherOverview
                  teacherDisplayName={scopedTeacher?.name || user.displayName || user.email || 'المعلم'}
                  scopedTeacher={isCenterAdmin ? null : scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  isPrimaryOwner={isPrimaryOwner}
                  groupsCount={isCenterAdmin ? groups.length : scopedGroups.length}
                  groups={isCenterAdmin ? groups : scopedGroups}
                  studentLinks={isCenterAdmin ? studentLinks : scopedLinks}
                  students={isCenterAdmin ? students : scopedStudents}
                  records={isCenterAdmin ? records : scopedRecords}
                  sessions={isCenterAdmin ? sessions : scopedOverviewSessions}
                  schedules={isCenterAdmin ? schedules : scopedOverviewSchedules}
                  parentAlerts={isCenterAdmin ? parentAlerts : scopedAlerts}
                  teacherProfiles={mergedTeacherProfiles}
                  teacherPageTabs={teacherPageTabs}
                  registrations={isCenterAdmin ? registrations : scopedOverviewRegistrations}
                  honors={isCenterAdmin ? honors : scopedHonors}
                  summaries={isCenterAdmin ? summaries : scopedSummaries}
                  announcements={isCenterAdmin ? announcements : scopedAnnouncements}
                  accomplishments={isCenterAdmin ? accomplishments : scopedAccomplishments}
                  teacherTasks={isCenterAdmin ? teacherTasks : scopedTasks}
                  supportMessages={isCenterAdmin ? supportMessages : scopedSupportMessages}
                  forms={isCenterAdmin ? forms : sheetForms}
                  formResponses={isCenterAdmin ? responses : sheetResponses}
                  auditLogs={isCenterAdmin ? auditLogs : scopedAuditLogs}
                  isEmptyCenter={isEmptyCenter}
                  seeding={seeding}
                  onSeedData={seedInitialData}
                  onNavigate={(target, tab) => navigateToSection(target, tab)}
                  onStartSessionFromSchedule={(sch) => {
                    setPrefillSchedule(sch);
                    setSection('sessions');
                  }}
                  onOpenStudentById={(studentId) => {
                    setPrefillStudentId(studentId);
                    setSection('students');
                  }}
                  onOpenTeacherSheet={(tid) => handleSelectTeacherProfile(tid, 'students')}
                  ownerId={user.uid}
                  auditActor={auditActor}
                />
              )}

              {overviewSubTab === 'groups' && (
                <GroupsAndRosterManager
                  groups={scopedGroups}
                  links={scopedLinks}
                  students={scopedStudents}
                  teacherProfiles={mergedTeacherProfiles}
                  auditLogs={scopedAuditLogs}
                  scopedTeacher={scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  ownerId={user.uid}
                  auditActor={auditActor}
                  onOpenExtraSession={(sessId) => {
                    setPrefillSessionId(sessId);
                    setSection('sessions');
                  }}
                />
              )}

              {overviewSubTab === 'manual' && (
                <ManualLedger
                  students={scopedStudents}
                  records={scopedRecords}
                  groups={scopedGroups}
                  sessions={scopedOverviewSessions}
                  parentAlerts={scopedAlerts}
                  registrations={scopedOverviewRegistrations}
                  teacherProfiles={mergedTeacherProfiles}
                  scopedTeacher={scopedTeacher}
                  auditActor={auditActor}
                  ownerId={user.uid}
                />
              )}
            </div>
          )}

          {/* CONSOLIDATED TAB 5: REGISTRATIONS + SUPPORT INBOX */}
          {section === 'prospects' && (
            <ParentsDirectory
              students={scopedStudents}
              sessions={scopedOverviewSessions}
              whatsAppConfig={whatsAppConfig}
              ownerId={user?.uid || ''}
              teacherId={boundProfileId}
              isCenterAdmin={isCenterAdmin}
              onGoToStudents={() => setSection('students')}
            />
          )}

          {section === 'registrations' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
                <button
                  type="button"
                  onClick={() => setInboxSubTab('registrations')}
                  className={`p-3.5 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                    inboxSubTab === 'registrations'
                      ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                      : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-bold">
                      طلبات تسجيل الطلاب الجدد ({scopedOverviewRegistrations.length})
                    </p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        inboxSubTab === 'registrations' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                      }`}
                    >
                      اعتماد الطلاب القادمين من البوابة وإضافتهم لشيتك
                    </p>
                  </div>
                  {navCount('registrationsPending', pendingRegistrationsCount) > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-[#B91C1C] text-white text-xs font-bold font-mono">
                      {navCount('registrationsPending', pendingRegistrationsCount)} جديد
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setInboxSubTab('support')}
                  className={`p-3.5 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                    inboxSubTab === 'support'
                      ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                      : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-bold">رسائل الدعم والاستفسارات الواردة</p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        inboxSubTab === 'support' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                      }`}
                    >
                      الرد على استفسارات الطلاب وأولياء الأمور
                    </p>
                  </div>
                  {navCount('supportPending', unreadSupportCount) > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-[#B91C1C] text-white text-xs font-bold font-mono">
                      {navCount('supportPending', unreadSupportCount)} جديد
                    </span>
                  )}
                </button>
              </div>

              {inboxSubTab === 'registrations' ? (
                <RegistrationsManager
                  registrations={scopedOverviewRegistrations}
                  students={scopedStudents}
                  studentLinks={scopedLinks}
                  teacherProfiles={mergedTeacherProfiles}
                  scopedTeacher={scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  allowConvertToStudent={!isCenterAdmin}
                  auditActor={auditActor}
                  ownerId={user.uid}
                />
              ) : (
                <SupportInboxManager
                  messages={isCenterAdmin ? supportMessages : scopedSupportMessages}
                  whatsAppConfig={whatsAppConfig}
                />
              )}
            </div>
          )}

          {/* CONSOLIDATED TAB 6: PORTAL CONTENT + HONORS + PAGE TABS + SUBJECT TABS + SURVEYS */}
          {section === 'content' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
                {[
                  {
                    id: 'portal' as const,
                    title: 'المواعيد والملخصات والأوائل',
                    subtitle: `الجداول · الدروس · التكريمات (${scopedHonors.length})`,
                  },
                  {
                    id: 'page_tabs' as const,
                    title: 'تابات وشهور صفحتي',
                    subtitle: 'محتوى كل شهر يظهر لطلابك',
                  },
                  {
                    id: 'subject_tabs' as const,
                    title: 'تبويبات المادة والصور',
                    subtitle: 'بطاقات التعريف والخطط',
                  },
                  {
                    id: 'surveys' as const,
                    title: `الفورم والاستطلاعات (${sheetForms.length})`,
                    subtitle: 'استمارات إلكترونية واختبارات قصيرة',
                  },
                ].map((sub) => {
                  const active = contentHubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setContentHubTab(sub.id)}
                      className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                        active
                          ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                          : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                      }`}
                    >
                      <p className="text-sm font-bold">{sub.title}</p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          active ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                        }`}
                      >
                        {sub.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>

              {contentHubTab === 'portal' && (
                <PortalContentManager
                  activeTab={contentTab}
                  onChangeTab={setContentTab}
                  schedules={scopedOverviewSchedules}
                  accomplishments={scopedAccomplishments}
                  announcements={isCenterAdmin ? announcements : scopedAnnouncements}
                  summaries={scopedSummaries}
                  honors={scopedHonors}
                  scopedTeacher={scopedTeacher}
                  ownerId={user.uid}
                />
              )}

              {contentHubTab === 'page_tabs' && (
                <TeacherPageTabsManager
                  pageTabs={teacherPageTabs.filter((t) => !isSystemConfigTab(t))}
                  teacherProfiles={mergedTeacherProfiles}
                  savedTeacherDocIds={new Set(teacherProfiles.map((p) => p.id))}
                  scopedTeacher={scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  ownerId={user.uid}
                />
              )}

              {contentHubTab === 'subject_tabs' && (
                <SubjectTabsManager
                  tabs={subjectTabs}
                  summaries={scopedSummaries}
                  teacherProfiles={mergedTeacherProfiles}
                  scopedTeacher={scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  ownerId={user.uid}
                  onOpenContentTab={(subTab) => {
                    setContentTab(subTab);
                    setContentHubTab('portal');
                  }}
                />
              )}

              {contentHubTab === 'surveys' && (
                <SurveyBuilderManager
                  forms={sheetForms}
                  responses={sheetResponses}
                  scopedTeacher={scopedTeacher}
                  ownerId={user.uid}
                  onPreviewForm={onPreviewForm}
                />
              )}
            </div>
          )}

          {/* SETTINGS -> TEMPLATES SCREEN («القوالب») */}
          {section === 'templates' && (
            <TemplatesSettingsScreen
              templatesDoc={templatesDoc}
              teacherProfiles={mergedTeacherProfiles}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* CONSOLIDATED TAB 7: TEACHERS + APPEARANCE + ACCESS */}
          {section === 'teachers' && (
            <div className="space-y-5">
              {(isCenterAdmin || isPrimaryOwner) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('teachers')}
                    className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                      settingsSubTab === 'teachers'
                        ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                        : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                    }`}
                  >
                    <p className="text-sm font-bold flex items-center gap-2">
                      <GraduationCap className="w-4 h-4" />
                      <span>المعلمون والملفات التعريفية</span>
                    </p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        settingsSubTab === 'teachers' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                      }`}
                    >
                      تعديل بيانات وصور المعلمين بالسنتر
                    </p>
                  </button>

                  {isCenterAdmin && (
                    <button
                      type="button"
                      onClick={() => setSettingsSubTab('appearance')}
                      className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                        settingsSubTab === 'appearance'
                          ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                          : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                      }`}
                    >
                      <p className="text-sm font-bold flex items-center gap-2">
                        <Palette className="w-4 h-4" />
                        <span>تصميم وإظهار البوابة</span>
                      </p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          settingsSubTab === 'appearance' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                        }`}
                      >
                        الألوان والنصوص وإظهار/إخفاء الأقسام
                      </p>
                    </button>
                  )}

                  {isPrimaryOwner && (
                    <button
                      type="button"
                      onClick={() => setSettingsSubTab('access')}
                      className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                        settingsSubTab === 'access'
                          ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                          : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                      }`}
import {
  signInWithCustomToken,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Query,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BellRing,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Palette,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  Users,
  X,
  MessageSquare,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  auth,
  db,
  FIREBASE_PROJECT_ID,
  googleProvider,
  handleFirestoreError,
  isBootstrapAdminEmail,
  OperationType,
} from '../firebase';
import {
  DEFAULT_SITE_APPEARANCE,
  DEFAULT_TEACHER_PROFILES,
  DEFAULT_WHATSAPP_CONFIG,
  emailToTeacherDocId,
  matchesTeacherOwnership,
  resolvePortalAppearance,
  studentBelongsToTeacher,
  todayIsoDate,
  type Accomplishment,
  type AnalysisReportRecord,
  type Announcement,
  type AuditLogEntry,
  type AuthorizedTeacher,
  type CenterAssistantConfig,
  type CenterRule,
  type CenterTemplatesDoc,
  type CenterWhatsAppConfig,
  type ClassGroup,
  type ClassSession,
  type EnrollmentCard,
  type FormResponse,
  type Honor,
  type LessonSummary,
  type MonthlyCenterAnalysis,
  type NormalizedAttendance,
  type NormalizedSession,
  type ParentAlert,
  type PortalRegistration,
  type ScheduleItem,
  type SiteAppearance,
  type Student,
  type StudentAnalysisRecord,
  type StudentRecord,
  type StudentTeacherLink,
  type SubjectTab,
  type SupportMessage,
  type SurveyForm,
  type TeacherPageTab,
  type TeacherProfile,
  type TeacherTask,
  type AbsenceAlert,
} from '../types';
import type { AuditActorContext } from '../utils/auditLog';
import { resolveAssistantConfig } from '../utils/assistantConfig';
import {
  CENTER_TEMPLATES_COLLECTION,
  CENTER_TEMPLATES_DOC_ID,
  resolveTemplatesForTeacher,
} from '../utils/templatesConfig';
import {
  evaluateAllCenterRules,
  getCurrentMonthKey,
} from '../utils/centerRulesAndAnalysisEngine';
import { isSystemConfigTab } from '../utils/methodologyConfig';
import { buildPortalUrl } from '../utils/portalUrls';
import { syncRegistrationsToTeacherSheets } from '../utils/registrationSync';
import { AbsenceAlertsScreen } from './teacher/AbsenceAlertsScreen';
import { AppearanceCustomizer } from './teacher/AppearanceCustomizer';
import { AssistantSettingsScreen } from './teacher/AssistantSettingsScreen';
import { TemplatesSettingsScreen } from './teacher/TemplatesSettingsScreen';
import { AuthorizedTeachersManager } from './teacher/AuthorizedTeachersManager';
import { CenterAssistantScreen } from './teacher/CenterAssistantScreen';
import { GroupsAndRosterManager } from './teacher/GroupsAndRosterManager';
import { ManualLedger } from './teacher/ManualLedger';
import { MonthlyAnalysisScreen } from './teacher/MonthlyAnalysisScreen';
import { TeacherIssuesBox } from './teacher/1-TeacherIssuesBox';
import { QuickTeacherStudents } from './teacher/QuickTeacherStudents';
import { ParentAlertsManager } from './teacher/ParentAlertsManager';
import { PortalContentManager, type ContentSubTab } from './teacher/PortalContentManager';
import { ParentsDirectory } from './teacher/ParentsDirectory';
import { RegistrationsManager } from './teacher/RegistrationsManager';
import { RulesManagerScreen } from './teacher/RulesManagerScreen';
import { SessionTrackerManager } from './teacher/SessionTrackerManager';
import { StudentManager } from './teacher/StudentManager';
import { SubjectTabsManager } from './teacher/SubjectTabsManager';
import { SupportInboxManager } from './teacher/SupportInboxManager';
import { ProblemNoticesHost, reportProblem } from './AppProblemNotice';
import { SurveyBuilderManager } from './teacher/SurveyBuilderManager';
import { TeacherOverview } from './teacher/TeacherOverview';
import { TeacherPageTabsManager } from './teacher/TeacherPageTabsManager';
import { TeachersRosterManager, type ScopedTeacherContext } from './teacher/TeachersRosterManager';
import { CenterStudentsDirectory } from './teacher/CenterStudentsDirectory';

type TeacherSection =
  | 'center_students'
  | 'overview'
  | 'center_assistant'
  | 'assistant_settings'
  | 'templates'
  | 'rules'
  | 'monthly_analysis'
  | 'teacher_page_tabs'
  | 'subject_tabs'
  | 'support_inbox'
  | 'groups'
  | 'sessions'
  | 'students'
  | 'registrations'
  | 'prospects'
  | 'manual'
  | 'honors'
  | 'alerts'
  | 'parent_alerts'
  | 'teacher_issues'
  | 'teachers'
  | 'content'
  | 'surveys'
  | 'appearance'
  | 'access';

interface TeacherDashboardProps {
  user: User | null;
  authReady: boolean;
  initialSection?: string | null;
  redirectAuthError?: unknown;
  onClearRedirectError?: () => void;
  onPreviewForm: (formId: string) => void;
}

const PASSWORD_GATE_STORAGE_KEY = 'na_teacher_gate_verified_v1';

// ---------------------------------------------------------------------------
// Section-scoped Firestore loading.
//
// The dashboard used to attach ~30 collection listeners the moment a teacher was
// verified, so a single page load cost thousands of document reads and used up
// the free Firestore daily quota. Each section now declares the collections it
// renders: a collection stays a live listener only inside the section that edits
// it, is read once (and cached briefly) everywhere else, and is skipped in the
// sections that do not show it. Every section change detaches the old listeners.
// ---------------------------------------------------------------------------
type DataKey =
  | 'students'
  | 'student_records'
  | 'parent_alerts'
  | 'schedules'
  | 'accomplishments'
  | 'announcements'
  | 'summaries'
  | 'honors'
  | 'portal_registrations'
  | 'class_sessions'
  | 'sessions'
  | 'attendance'
  | 'alerts'
  | 'groups_or_classes'
  | 'student_teacher'
  | 'teacher_tasks'
  | 'audit_logs'
  | 'enrollment_cards'
  | 'student_analysis'
  | 'subject_tabs'
  | 'teacher_page_tabs'
  | 'teacher_profiles'
  | 'support_messages'
  | 'teacher_issues'
  | 'forms'
  | 'form_responses'
  | 'rules'
  | 'monthly_analyses'
  | 'analysis_reports'
  | 'authorized_teachers'
  | 'teacher_passcodes';

// Needed by every section: the roster, the loading flag and the nav badges.
const ALWAYS_LOADED: DataKey[] = [
  'students',
  'student_teacher',
  'teacher_profiles',
  'teacher_issues',
];

const SECTION_DATA: Record<string, DataKey[]> = {
  center_students: [],
  students: [
    'student_records',
    'class_sessions',
    'groups_or_classes',
    'portal_registrations',
    'parent_alerts',
    'enrollment_cards',
    'student_analysis',
    'teacher_page_tabs',
  ],
  sessions: [
    'class_sessions',
    'student_records',
    'schedules',
    'groups_or_classes',
    'portal_registrations',
    'enrollment_cards',
    'teacher_page_tabs',
    'teacher_tasks',
    'parent_alerts',
    'sessions',
    'attendance',
  ],
  center_assistant: [
    'parent_alerts',
    'class_sessions',
    'student_records',
    'groups_or_classes',
    'enrollment_cards',
    'portal_registrations',
    'analysis_reports',
  ],
  assistant_settings: [
    'sessions',
    'student_records',
    'groups_or_classes',
    'parent_alerts',
    'enrollment_cards',
    'portal_registrations',
  ],
  alerts: ['alerts', 'sessions', 'attendance', 'class_sessions', 'groups_or_classes'],
  parent_alerts: [
    'parent_alerts',
    'class_sessions',
    'student_records',
    'portal_registrations',
    'teacher_page_tabs',
    'groups_or_classes',
    'alerts',
    'sessions',
    'attendance',
  ],
  teacher_issues: [],
  prospects: ['class_sessions'],
  templates: [],
  teacher_students: [],
  'registrations:registrations': ['portal_registrations'],
  'registrations:support': ['support_messages'],
  'content:portal': ['schedules', 'accomplishments', 'announcements', 'summaries', 'honors'],
  'content:page_tabs': ['teacher_page_tabs'],
  'content:subject_tabs': ['subject_tabs', 'summaries'],
  'content:surveys': ['forms', 'form_responses'],
  'teachers:teachers': [],
  'teachers:appearance': [],
  'teachers:access': ['authorized_teachers', 'teacher_passcodes'],
  rules: ['rules', 'student_records', 'sessions', 'attendance', 'class_sessions'],
  monthly_analysis: [
    'monthly_analyses',
    'rules',
    'student_records',
    'sessions',
    'attendance',
    'class_sessions',
  ],
  'overview:summary': [
    'groups_or_classes',
    'student_records',
    'sessions',
    'class_sessions',
    'schedules',
    'parent_alerts',
    'teacher_page_tabs',
    'portal_registrations',
    'honors',
    'summaries',
    'announcements',
    'accomplishments',
    'teacher_tasks',
    'support_messages',
    'forms',
    'form_responses',
    'audit_logs',
  ],
  'overview:groups': ['groups_or_classes', 'audit_logs'],
  'overview:manual': [
    'student_records',
    'groups_or_classes',
    'class_sessions',
    'parent_alerts',
    'portal_registrations',
  ],
};

// A collection is a live listener only in the section that writes to it; in every
// other section it is a one-time read, so an edit made elsewhere cannot go stale.
const LIVE_SECTIONS: Record<DataKey, string[]> = {
  students: ['students', 'overview'],
  student_records: ['students', 'overview'],
  parent_alerts: ['parent_alerts', 'center_assistant'],
  schedules: ['content'],
  accomplishments: ['content'],
  announcements: ['content'],
  summaries: ['content'],
  honors: ['students', 'content'],
  portal_registrations: ['registrations'],
  class_sessions: ['sessions'],
  sessions: ['sessions'],
  attendance: ['sessions'],
  alerts: ['alerts', 'parent_alerts'],
  groups_or_classes: ['overview'],
  student_teacher: ['overview'],
  teacher_tasks: [],
  audit_logs: ['overview'],
  enrollment_cards: ['registrations'],
  student_analysis: [],
  subject_tabs: ['content'],
  teacher_page_tabs: ['content'],
  teacher_profiles: ['teachers', 'overview'],
  support_messages: ['registrations'],
  teacher_issues: ['teacher_issues'],
  forms: ['content'],
  form_responses: ['content'],
  rules: ['rules'],
  monthly_analyses: ['monthly_analysis'],
  analysis_reports: ['center_assistant'],
  authorized_teachers: ['teachers'],
  teacher_passcodes: ['teachers'],
};

// A section that already read a collection keeps it this long, so moving between
// sections does not re-read the same documents.
const READ_CACHE_TTL_MS = 5 * 60 * 1000;

interface SectionScope {
  section: string;
  overviewSubTab: string;
  contentHubTab: string;
  inboxSubTab: string;
  settingsSubTab: string;
}

const resolveSectionKeys = (scope: SectionScope): Set<DataKey> | 'all' => {
  const { section } = scope;
  let tableKey = section;
  if (section === 'overview') tableKey = `overview:${scope.overviewSubTab}`;
  else if (section === 'content') tableKey = `content:${scope.contentHubTab}`;
  else if (section === 'registrations') tableKey = `registrations:${scope.inboxSubTab}`;
  else if (section === 'teachers') tableKey = `teachers:${scope.settingsSubTab}`;
  else if (section.startsWith('teacher_students:')) tableKey = 'teacher_students';
  const extra = SECTION_DATA[tableKey];
  // An unknown section (an old link, a screen added later) loads everything, as before.
  if (!extra) return 'all';
  return new Set<DataKey>([...ALWAYS_LOADED, ...extra]);
};

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  user,
  authReady,
  initialSection = null,
  redirectAuthError = null,
  onClearRedirectError,
  onPreviewForm,
}) => {
  const [section, setSection] = useState<TeacherSection>('students');
  const [alertsHubTab, setAlertsHubTab] = useState<'absence' | 'parent'>('parent');
  // --- Browser history integration: Back must step one level inside the portal and keep the session ---
  const historySeededRef = useRef(false);
  const historyPopRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const applyFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const sec = params.get('sec');
      historyPopRef.current = true;
      setSection((sec ? (sec as TeacherSection) : 'overview'));
    };

    // Seed the first entry so the first Back press steps one level up, not out of the portal.
    if (!historySeededRef.current) {
      historySeededRef.current = true;
      const url = new URL(window.location.href);
      url.searchParams.set('page', 'teacher_portal');
      url.searchParams.set('sec', section);
      window.history.replaceState({ sec: section }, '', url.toString());
    }

    window.addEventListener('popstate', applyFromUrl);
    return () => window.removeEventListener('popstate', applyFromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (historyPopRef.current) {
      // Section changed because the user pressed Back/Forward; do not push again.
      historyPopRef.current = false;
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('page', 'teacher_portal');
    url.searchParams.set('sec', section);
    if (url.toString() !== window.location.href) {
      window.history.pushState({ sec: section }, '', url.toString());
    }
  }, [section]);

  const [contentTab, setContentTab] = useState<ContentSubTab>('announcements');
  const [overviewSubTab, setOverviewSubTab] = useState<'summary' | 'groups' | 'manual'>('summary');
  const [inboxSubTab, setInboxSubTab] = useState<'registrations' | 'support'>('registrations');
  const [contentHubTab, setContentHubTab] = useState<
    'portal' | 'page_tabs' | 'subject_tabs' | 'surveys'
  >('portal');
  const [settingsSubTab, setSettingsSubTab] = useState<'teachers' | 'appearance' | 'access'>(
    'teachers'
  );
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);
  const [copiedHost, setCopiedHost] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminLoginBusy, setAdminLoginBusy] = useState(false);
  const [adminLoginError, setAdminLoginError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  const [primaryStudents, setPrimaryStudents] = useState<Student[]>([]);
  const [linkedStudents, setLinkedStudents] = useState<Student[]>([]);
  const [studentsLoaded, setStudentsLoaded] = useState(false);
  const [records, setRecords] = useState<StudentRecord[]>([]);
  const [parentAlerts, setParentAlerts] = useState<ParentAlert[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [accomplishments, setAccomplishments] = useState<Accomplishment[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [summaries, setSummaries] = useState<LessonSummary[]>([]);
  const [forms, setForms] = useState<SurveyForm[]>([]);
  const [responses, setResponses] = useState<FormResponse[]>([]);
  const [honors, setHonors] = useState<Honor[]>([]);
  const [registrations, setRegistrations] = useState<PortalRegistration[]>([]);
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [normalizedSessions, setNormalizedSessions] = useState<NormalizedSession[]>([]);
  const [normalizedAttendance, setNormalizedAttendance] = useState<NormalizedAttendance[]>([]);
  const [absenceAlerts, setAbsenceAlerts] = useState<AbsenceAlert[]>([]);
  const [groups, setGroups] = useState<ClassGroup[]>([]);
  const [studentLinks, setStudentLinks] = useState<StudentTeacherLink[]>([]);
  const [linksLoaded, setLinksLoaded] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [teacherProfiles, setTeacherProfiles] = useState<TeacherProfile[]>([]);
  const [teacherProfilesLoaded, setTeacherProfilesLoaded] = useState(false);

  // Never leave "جارٍ التحميل…" on screen forever: if the listeners have not confirmed a
  // server snapshot within a few seconds, treat the data as loaded and show what we have.
  useEffect(() => {
    if (studentsLoaded && linksLoaded && teacherProfilesLoaded) return;
    const timer = setTimeout(() => {
      setStudentsLoaded(true);
      setLinksLoaded(true);
      setTeacherProfilesLoaded(true);
    }, 4000);
    return () => clearTimeout(timer);
  }, [studentsLoaded, linksLoaded, teacherProfilesLoaded]);

  const [teacherTasks, setTeacherTasks] = useState<TeacherTask[]>([]);
  const [enrollmentCards, setEnrollmentCards] = useState<EnrollmentCard[]>([]);
  const [studentAnalyses, setStudentAnalyses] = useState<StudentAnalysisRecord[]>([]);
  const [subjectTabs, setSubjectTabs] = useState<SubjectTab[]>([]);
  const [teacherPageTabs, setTeacherPageTabs] = useState<TeacherPageTab[]>([]);
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
  const [teacherIssues, setTeacherIssues] = useState<{ id: string; teacherId?: string; status?: string }[]>([]);
  const [centerRules, setCenterRules] = useState<CenterRule[]>([]);
  const [monthlyAnalyses, setMonthlyAnalyses] = useState<MonthlyCenterAnalysis[]>([]);
  const [analysisReports, setAnalysisReports] = useState<AnalysisReportRecord[]>([]);
  const [prefillSchedule, setPrefillSchedule] = useState<ScheduleItem | null>(null);
  const [prefillSheet, setPrefillSheet] = useState<{
    teacherId?: string;
    gradeLevel?: string;
    monthPrefix?: string;
  } | null>(null);
  const [prefillSessionId, setPrefillSessionId] = useState<string | null>(null);
  const [alertsInitialFilter, setAlertsInitialFilter] = useState<
    'all' | 'pending' | 'sent' | 'absence' | 'reports'
  >('all');
  const [prefillStudentId, setPrefillStudentId] = useState<string | null>(null);
  const [selectedSheetTeacherId, setSelectedSheetTeacherId] = useState<string | null>(null);
  const syncedRegIdsRef = useRef<Set<string>>(new Set());
  const [appearance, setAppearance] = useState<SiteAppearance>(DEFAULT_SITE_APPEARANCE);
  const [whatsAppConfig, setWhatsAppConfig] = useState<CenterWhatsAppConfig>(DEFAULT_WHATSAPP_CONFIG);
  const [rawAssistantConfig, setRawAssistantConfig] =
    useState<Partial<CenterAssistantConfig> | null>(null);
  const assistantConfig = useMemo(
    () => resolveAssistantConfig(rawAssistantConfig),
    [rawAssistantConfig]
  );
  const [templatesDoc, setTemplatesDoc] = useState<Partial<CenterTemplatesDoc> | null>(null);
  const [authorizedTeachers, setAuthorizedTeachers] = useState<AuthorizedTeacher[]>([]);
  const [passwordConfiguredIds, setPasswordConfiguredIds] = useState<Set<string>>(new Set());
  const [authRecord, setAuthRecord] = useState<AuthorizedTeacher | null>(null);
  const [isAllowlistedTeacher, setIsAllowlistedTeacher] = useState(false);
  const [isTopOwner, setIsTopOwner] = useState(false);
  const [resolvedTopAdminEmail, setResolvedTopAdminEmail] = useState(ADMIN_EMAIL.toLowerCase());
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [dbSyncError, setDbSyncError] = useState<string | null>(null);
  const [accessCheckNonce, setAccessCheckNonce] = useState(0);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Server-verified extra security password gate (stored strictly in React memory)
  const [passwordGate, setPasswordGate] = useState<
    'idle' | 'checking' | 'required' | 'verified' | 'error'
  >('idle');
  const [verifiedSessionKey, setVerifiedSessionKey] = useState<string | null>(() => {
    // Survives a refresh or a closed tab, but stays tied to the account that verified.
    try {
      return window.localStorage.getItem(PASSWORD_GATE_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [passwordInput, setPasswordInput] = useState('');
  const [showPasswordInput, setShowPasswordInput] = useState(false);
  const [passwordGateError, setPasswordGateError] = useState<string | null>(null);
  const [verifyingPassword, setVerifyingPassword] = useState(false);

  const [activeTeacherId, setActiveTeacherId] = useState<string | null>(null);
  const [showProfilePicker, setShowProfilePicker] = useState(false);

  const isPrimaryOwner = isTopOwner;
  const isAuthorizedTeacher = isPrimaryOwner || isAllowlistedTeacher;

  // Authoritative Center Admin vs Scoped Teacher separation
  const isCenterAdmin = Boolean(
    isPrimaryOwner ||
      (isAllowlistedTeacher &&
        authRecord &&
        (authRecord.accessRole === 'center_admin' ||
          (!authRecord.accessRole && !authRecord.teacherProfileId)))
  );

  const boundProfileId = !isCenterAdmin ? authRecord?.teacherProfileId || null : null;

  const reportListenerError = useCallback(
    (err: unknown, op: OperationType, path: string) => {
      try {
        handleFirestoreError(err, op, path);
      } catch (formatted) {
        const message =
          formatted instanceof Error ? formatted.message : String(err || 'Firestore error');
        setDbSyncError(`تعذر قراءة البيانات (${path}): ${message}`);
        reportProblem({
          id: `read_${path}`,
          screen: 'لوحة المعلم',
          what: `مقدرناش نقرأ بيانات (${path})، فالمكان ده بيظهر فاضي مؤقتًا.`,
          detail: message,
        });
      }
    },
    []
  );

  const navigateToSection = (target: string, tab?: ContentSubTab) => {
    if (tab) setContentTab(tab);
    if (target === 'groups') {
      setOverviewSubTab('groups');
      setSection('overview');
    } else if (target === 'manual') {
      setOverviewSubTab('manual');
      setSection('overview');
    } else if (target === 'overview') {
      setOverviewSubTab('summary');
      setSection('overview');
    } else if (target === 'support_inbox') {
      setInboxSubTab('support');
      setSection('registrations');
    } else if (target === 'registrations') {
      setInboxSubTab('registrations');
      setSection('registrations');
    } else if (target === 'honors') {
      setContentTab('honors');
      setContentHubTab('portal');
      setSection('content');
    } else if (target === 'teacher_page_tabs') {
      setContentHubTab('page_tabs');
      setSection('content');
    } else if (target === 'subject_tabs') {
      setContentHubTab('subject_tabs');
      setSection('content');
    } else if (target === 'surveys') {
      setContentHubTab('surveys');
      setSection('content');
    } else if (target === 'content') {
      setContentHubTab('portal');
      setSection('content');
    } else if (target === 'appearance') {
      setSettingsSubTab('appearance');
      setSection('teachers');
    } else if (target === 'access') {
      setSettingsSubTab('access');
      setSection('teachers');
    } else if (target === 'teachers') {
      setSettingsSubTab('teachers');
      setSection('teachers');
    } else {
      setSection(target as TeacherSection);
    }
  };

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setIsTopOwner(false);
      setResolvedTopAdminEmail(ADMIN_EMAIL.toLowerCase());
      setIsAllowlistedTeacher(false);
      setAuthRecord(null);
      setActiveTeacherId(null);
      setAccessError(null);
      setDbSyncError(null);
      setPasswordGate('idle');
      setPasswordGateError(null);
      setPasswordInput('');
      setCheckingAccess(false);
      return;
    }

    // A session with no email is only valid when it came from the centre's own admin password
    // login, which carries the centerAdmin claim. Everything else keeps the verified-email rule.
    if (!user.email || !user.emailVerified) {
      setCheckingAccess(true);
      void (async () => {
        const tokenResult = await user.getIdTokenResult().catch(() => null);
        if (tokenResult?.claims?.centerAdmin === true) {
          setResolvedTopAdminEmail('admin@center');
          setIsTopOwner(true);
          setIsAllowlistedTeacher(true);
          setAuthRecord(null);
          setActiveTeacherId(null);
          setSelectedSheetTeacherId(null);
          setAccessError(null);
          setDbSyncError(null);
          setPasswordGate('verified');
          if (initialSection) {
            navigateToSection(initialSection);
          } else {
            setSection('overview');
            setOverviewSubTab('summary');
          }
          setCheckingAccess(false);
          return;
        }
        setIsTopOwner(false);
        setIsAllowlistedTeacher(false);
        setAccessError('هذا الحساب غير مصرح له بإدارة البوابة. سجّل الخروج وجرّب حساب تاني.');
        setPasswordGate('idle');
        setCheckingAccess(false);
      })();
      return;
    }

    let cancelled = false;
    setCheckingAccess(true);
    setAccessError(null);
    setDbSyncError(null);
    setPasswordGate('checking');
    setPasswordGateError(null);

    const checkExtraPasswordStatus = async (normalizedEmail: string): Promise<void> => {
      const sessionKey = `${user.uid}:${normalizedEmail}`;
      if (verifiedSessionKey === sessionKey) {
        if (!cancelled) setPasswordGate('verified');
        return;
      }
      try {
        const idToken = await user.getIdToken();
        // Time-boxed: a stalled check here left the dashboard spinning on
        // "جاري التحقق" forever, which is what killed the &sec= deep links.
        const resp = await fetch('/api/teachers/password-status', {
          headers: { Authorization: `Bearer ${idToken}` },
          signal: AbortSignal.timeout(6000),
        });
        if (cancelled) return;
        if (!resp.ok) {
          // The owner's own addresses must never be walled off by this optional extra password.
          if (isBootstrapAdminEmail(normalizedEmail)) {
            setVerifiedSessionKey(sessionKey);
            setPasswordGate('verified');
            return;
          }
          const payload = (await resp.json().catch(() => ({}))) as { error?: string };
          setPasswordGate('error');
          setPasswordGateError(
            payload.error || 'تعذر التحقق من كلمة مرور الأمان الإضافية. يرجى إعادة المحاولة.'
          );
          return;
        }
        const data = (await resp.json()) as { required?: boolean };
        if (data.required) {
          setPasswordGate('required');
        } else {
          setVerifiedSessionKey(sessionKey);
          try {
            window.localStorage.setItem(PASSWORD_GATE_STORAGE_KEY, sessionKey);
          } catch {
            // storage unavailable: fall back to memory-only for this session
          }
          setPasswordGate('verified');
        }
      } catch {
        if (!cancelled) {
          if (isBootstrapAdminEmail(normalizedEmail)) {
            // Server unreachable: the owner still gets in rather than facing a dead screen.
            setVerifiedSessionKey(sessionKey);
            setPasswordGate('verified');
            return;
          }
          setPasswordGate('error');
          setPasswordGateError('تعذر الاتصال بالخادم للتحقق من كلمة مرور الأمان الإضافية.');
        }
      }
    };

    const resolveAccess = async () => {
      const normalizedUserEmail = user.email!.trim().toLowerCase();
      let matchedTop = false;
      let activeTopEmail = ADMIN_EMAIL.toLowerCase();
      let topCheckFailure: string | null = null;

      try {
        const topSnap = await Promise.race([
          getDoc(doc(db, 'center_settings', 'top_admin')),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('top_admin read timeout')), 7000)
          ),
        ]);
        if (topSnap.exists()) {
          const stored = String(topSnap.data().topAdminEmail || '').trim().toLowerCase();
          if (stored) {
            activeTopEmail = stored;
            matchedTop = normalizedUserEmail === stored;
          } else if (isBootstrapAdminEmail(normalizedUserEmail)) {
            activeTopEmail = normalizedUserEmail;
            matchedTop = true;
          }
        } else if (isBootstrapAdminEmail(normalizedUserEmail)) {
          activeTopEmail = normalizedUserEmail;
          matchedTop = true;
          // Lock the single Top Admin email in Firestore on first bootstrap sign-in
          try {
            await setDoc(doc(db, 'center_settings', 'top_admin'), {
              topAdminEmail: normalizedUserEmail,
              updatedBy: user.uid,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking if transient
          }
        }
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        matchedTop = false;
        if (!code && isBootstrapAdminEmail(normalizedUserEmail)) {
          // A slow/unreachable read must not demote the bootstrap owner into the
          // allowlisted-teacher path (that path then demands the extra password,
          // which is what made ?sec= deep links behave differently from a plain load).
          matchedTop = true;
          activeTopEmail = normalizedUserEmail;
          topCheckFailure = null;
        } else if (code && code !== 'permission-denied') {
          topCheckFailure = `تعذر الاتصال بقاعدة البيانات للتحقق من الصلاحيات (${code}).`;
        }
      }

      // The owner's own addresses always count as top admin, even when center_settings/top_admin
      // names a different one of his addresses. Without this he lands on the "not authorized" wall.
      if (!matchedTop && isBootstrapAdminEmail(normalizedUserEmail)) {
        matchedTop = true;
        activeTopEmail = normalizedUserEmail;
      }

      if (cancelled) return;
      if (matchedTop) {
        setResolvedTopAdminEmail(activeTopEmail);
        setIsTopOwner(true);
        setIsAllowlistedTeacher(true);
        setAuthRecord(null);
        setActiveTeacherId(null);
        setSelectedSheetTeacherId(null);
        setAccessError(null);
        if (initialSection) {
          navigateToSection(initialSection);
        } else {
          setSection('overview');
          setOverviewSubTab('summary');
        }
        // The owner's own addresses never run the extra-password check at all: it is the only
        // thing that could wall them off, and it has no purpose for the top admin.
        if (isBootstrapAdminEmail(normalizedUserEmail)) {
          setPasswordGate('verified');
        } else {
          await checkExtraPasswordStatus(normalizedUserEmail);
        }
        if (!cancelled) setCheckingAccess(false);
        return;
      }

      setIsTopOwner(false);
      const teacherDocId = emailToTeacherDocId(normalizedUserEmail);
      try {
        const snap = await Promise.race([
          getDoc(doc(db, 'authorized_teachers', teacherDocId)),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('authorized_teachers read timeout')), 7000)
          ),
        ]);
        if (cancelled) return;
        if (snap.exists()) {
          const data = { id: snap.id, ...(snap.data() as Omit<AuthorizedTeacher, 'id'>) };
          setAuthRecord(data);
          setIsAllowlistedTeacher(Boolean(data.isActive === true));
          const hasAdminRole =
            data.accessRole === 'center_admin' || (!data.accessRole && !data.teacherProfileId);
          if (data.isActive) {
            if (!hasAdminRole && data.teacherProfileId) {
              setActiveTeacherId(data.teacherProfileId);
              setSelectedSheetTeacherId(data.teacherProfileId);
              if (initialSection) {
                navigateToSection(initialSection);
              } else {
                setSection('students');
              }
            } else {
              setActiveTeacherId(null);
              setSelectedSheetTeacherId(null);
              if (initialSection) {
                navigateToSection(initialSection);
              } else {
                setSection('overview');
                setOverviewSubTab('summary');
              }
            }
            await checkExtraPasswordStatus(normalizedUserEmail);
          } else {
            setPasswordGate('idle');
          }
        } else {
          // Fallback verification against backend /api/teachers/me in case client cache/network lagged
          try {
            const idToken = await user.getIdToken();
            // Time-boxed: on a static deploy this endpoint may not exist, and an
            // unbounded fetch left ?sec= deep links stuck on the verification screen.
            const meResp = await fetch('/api/teachers/me', {
              headers: { Authorization: `Bearer ${idToken}` },
              signal: AbortSignal.timeout(4000),
            });
            if (!cancelled && meResp.ok) {
              const meData = (await meResp.json()) as {
                isPrimaryOwner?: boolean;
                isCenterAdmin?: boolean;
                boundTeacherProfileId?: string | null;
              };
              if (meData.isPrimaryOwner) {
                setIsTopOwner(true);
                setIsAllowlistedTeacher(true);
                setAuthRecord(null);
                setSection(initialSection ? (initialSection as TeacherSection) : 'overview');
                await checkExtraPasswordStatus(normalizedUserEmail);
                return;
              }
            }
          } catch {
            // Non-blocking fallback check
          }
          setAuthRecord(null);
          setIsAllowlistedTeacher(false);
          setPasswordGate('idle');
          if (topCheckFailure) setAccessError(topCheckFailure);
        }
      } catch (err) {
        if (!cancelled) {
          const code = (err as { code?: string })?.code || '';
          try {
            handleFirestoreError(err, OperationType.GET, `authorized_teachers/${teacherDocId}`);
          } catch {
            // Structured error logged to console by handleFirestoreError
          }
          setAuthRecord(null);
          setIsAllowlistedTeacher(false);
          setPasswordGate('idle');
          setAccessError(
            topCheckFailure ||
              (code === 'permission-denied'
                ? 'تم رفض قراءة سجل الصلاحيات من قاعدة البيانات (تأكد من تفعيل الحساب في قائمة المعلمين المصرح لهم).'
                : `تعذر التحقق من سجل الصلاحيات في قاعدة البيانات${code ? ` (${code})` : ''}.`)
          );
        }
      } finally {
        if (!cancelled) setCheckingAccess(false);
      }
    };

    // Watchdog: a stalled Firestore read must never leave the dashboard spinning
    // forever (this is what made ?sec= links and some sign-ins hang). After 9s we
    // stop the spinner and offer a retry instead.
    const accessWatchdog = window.setTimeout(() => {
      if (cancelled) return;
      setCheckingAccess((wasChecking) => {
        if (wasChecking) {
          setAccessError((prev) =>
            prev || 'تأخر التحقق من الصلاحيات. اضغط إعادة المحاولة للمحاولة مرة أخرى.'
          );
        }
        return false;
      });
    }, 9000);

    void resolveAccess();

    return () => {
      cancelled = true;
      window.clearTimeout(accessWatchdog);
    };
  }, [authReady, user, accessCheckNonce]);

  // Nav labels and badges only need counts. Counting on the server costs one read
  // per 1,000 matching documents instead of one read per document, so the sidebar
  // no longer needs whole collections in memory.
  const [navCounts, setNavCounts] = useState<Record<string, number>>({});
  const readCacheRef = useRef(new Map<string, { at: number; snapshot: QuerySnapshot }>());

  useEffect(() => {
    if (!authReady || checkingAccess || !isAuthorizedTeacher || passwordGate !== 'verified') return;
    if (!isCenterAdmin && !boundProfileId) return;
    let alive = true;
    const scoped = (colName: string, field = 'teacherId'): Query =>
      isCenterAdmin
        ? collection(db, colName)
        : query(collection(db, colName), where(field, '==', boundProfileId));
    const specs: Array<[string, Query]> = [
      ['students', scoped('students')],
      ['sessions', scoped('sessions', 'teacher_id')],
      ['registrations', scoped('portal_registrations')],
      ['registrationsPending', query(scoped('portal_registrations'), where('status', '==', 'جديد'))],
      ['parentAlertsPending', query(scoped('parent_alerts'), where('status', '==', 'جديد'))],
      ['absencePending', query(scoped('alerts', 'teacher_id'), where('status', '==', 'جديد'))],
      ['supportPending', query(scoped('support_messages'), where('status', '==', 'جديد'))],
      ['groups', scoped('groups_or_classes')],
      ['honors', scoped('honors')],
      ['rules', collection(db, 'rules')],
    ];
    void (async () => {
      const counted = await Promise.all(
        specs.map(async ([key, spec]) => {
          try {
            const snap = await getCountFromServer(spec);
            return [key, snap.data().count] as [string, number];
          } catch {
            // A failed count keeps the previous number on screen instead of a wrong one.
            return null;
          }
        })
      );
      if (!alive) return;
      const next: Record<string, number> = {};
      counted.forEach((entry) => {
        if (entry) next[entry[0]] = entry[1];
      });
      setNavCounts(next);
    })();
    return () => {
      alive = false;
    };
  }, [
    authReady,
    checkingAccess,
    isAuthorizedTeacher,
    passwordGate,
    isCenterAdmin,
    boundProfileId,
    section,
  ]);

  const navCount = (key: string, fallback: number) => navCounts[key] ?? fallback;

  // Scoped Zero-Trust Firestore listeners: ONLY attach after Google Auth + Allowlist + Extra Password Gate pass
  useEffect(() => {
    if (!authReady || checkingAccess || !isAuthorizedTeacher || passwordGate !== 'verified') return;
    if (!isCenterAdmin && !boundProfileId) return;

    const neededKeys = resolveSectionKeys({
      section,
      overviewSubTab,
      contentHubTab,
      inboxSubTab,
      settingsSubTab,
    });
    const cacheScope = `${isCenterAdmin ? 'center' : boundProfileId || 'none'}:${user?.uid || ''}`;
    const readCache = readCacheRef.current;

    // Loads one collection for the section on screen: a live listener where this
    // section is the one that edits it, a cached one-time read everywhere else.
    const watch = (
      key: DataKey,
      source: Query,
      onNext: (snap: QuerySnapshot) => void,
      onError: (err: unknown) => void
    ): Unsubscribe => {
      if (neededKeys !== 'all' && !neededKeys.has(key)) return () => {};
      const cacheKey = `${key}:${cacheScope}`;
      const remember = (snap: QuerySnapshot) => {
        readCache.set(cacheKey, { at: Date.now(), snapshot: snap });
        onNext(snap);
      };
      if (LIVE_SECTIONS[key].includes(section)) return onSnapshot(source, remember, onError);
      const cached = readCache.get(cacheKey);
      if (cached && Date.now() - cached.at < READ_CACHE_TTL_MS) {
        onNext(cached.snapshot);
        return () => {};
      }
      let alive = true;
      getDocs(source)
        .then((snap) => {
          if (!alive) return;
          remember(snap);
        })
        .catch((err) => {
          if (alive) onError(err);
        });
      return () => {
        alive = false;
      };
    };

    const studentsQuery = isCenterAdmin
      ? query(collection(db, 'students'), limit(500))
      : query(
          collection(db, 'students'),
          where('teacherId', '==', boundProfileId),
          limit(500)
        );

    const byTeacherQuery = (colName: string, maxDocs = 300) =>
      isCenterAdmin
        ? query(collection(db, colName), limit(maxDocs))
        : query(collection(db, colName), where('teacherId', '==', boundProfileId), limit(maxDocs));

    const unsubs = [
      watch('students',
        studentsQuery,
        (snap) => {
          setPrimaryStudents(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
          );
          // A cached snapshot means Firestore has not reached the server yet, so the
          // list may be stale or empty: keep showing "جارٍ التحميل…" until it syncs.
          setStudentsLoaded(!snap.metadata.fromCache);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'students')
      ),
      watch('student_records',
        byTeacherQuery('student_records', 500),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StudentRecord, 'id'>),
          }));
          list.sort((a, b) => b.dateLabel.localeCompare(a.dateLabel));
          setRecords(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'student_records')
      ),
      watch('parent_alerts',
        byTeacherQuery('parent_alerts', 500),
        (snap) => {
          setParentAlerts(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ParentAlert, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'parent_alerts')
      ),
      watch('schedules',
        byTeacherQuery('schedules', 200),
        (snap) => {
          setSchedules(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScheduleItem, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'schedules')
      ),
      watch('accomplishments',
        byTeacherQuery('accomplishments', 200),
        (snap) => {
          setAccomplishments(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Accomplishment, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'accomplishments')
      ),
      watch('announcements',
        byTeacherQuery('announcements', 200),
        (snap) => {
          setAnnouncements(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'announcements')
      ),
      watch('summaries',
        byTeacherQuery('summaries', 200),
        (snap) => {
          setSummaries(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LessonSummary, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'summaries')
      ),
      watch('honors',
        byTeacherQuery('honors', 200),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Honor, 'id'>) }));
          list.sort((a, b) => b.dateLabel.localeCompare(a.dateLabel));
          setHonors(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'honors')
      ),
      watch('portal_registrations',
        byTeacherQuery('portal_registrations', 250),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PortalRegistration, 'id'>),
          }));
          list.sort((a, b) => {
            const ta = a.submittedAt?.toMillis ? a.submittedAt.toMillis() : 0;
            const tb = b.submittedAt?.toMillis ? b.submittedAt.toMillis() : 0;
            return tb - ta;
          });
          setRegistrations(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'portal_registrations')
      ),
      watch('class_sessions',
        byTeacherQuery('class_sessions', 400),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ClassSession, 'id'>),
          }));
          list.sort((a, b) => b.sessionDate.localeCompare(a.sessionDate));
          setSessions(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'class_sessions')
      ),
      watch('sessions',
        isCenterAdmin
          ? query(collection(db, 'sessions'), limit(500))
          : query(
              collection(db, 'sessions'),
              where('teacher_id', '==', boundProfileId),
              limit(500)
            ),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<NormalizedSession, 'id'>),
          }));
          list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
          setNormalizedSessions(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'sessions')
      ),
      watch('attendance',
        isCenterAdmin
          ? query(collection(db, 'attendance'), limit(800))
          : query(
              collection(db, 'attendance'),
              where('teacher_id', '==', boundProfileId),
              limit(800)
            ),
        (snap) => {
          setNormalizedAttendance(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<NormalizedAttendance, 'id'>),
            }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'attendance')
      ),
      watch('alerts',
        isCenterAdmin
          ? query(collection(db, 'alerts'), limit(500))
          : query(
              collection(db, 'alerts'),
              where('teacher_id', '==', boundProfileId),
              limit(500)
            ),
        (snap) => {
          setAbsenceAlerts(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<AbsenceAlert, 'id'>),
            }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'alerts')
      ),
      watch('groups_or_classes',
        byTeacherQuery('groups_or_classes', 150),
        (snap) => {
          setGroups(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassGroup, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'groups_or_classes')
      ),
      watch('student_teacher',
        byTeacherQuery('student_teacher', 500),
        (snap) => {
          setStudentLinks(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<StudentTeacherLink, 'id'>),
            }))
          );
          setLinksLoaded(true);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'student_teacher')
      ),
      watch('teacher_tasks',
        byTeacherQuery('teacher_tasks', 100),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TeacherTask, 'id'>),
          }));
          list.sort((a, b) => Number(a.isDone) - Number(b.isDone));
          setTeacherTasks(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'teacher_tasks')
      ),
      watch('audit_logs',
        byTeacherQuery('audit_logs', 100),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AuditLogEntry, 'id'>),
          }));
          list.sort((a, b) => {
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
          setAuditLogs(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'audit_logs')
      ),
      watch('enrollment_cards',
        isCenterAdmin
          ? query(collection(db, 'enrollment_cards'), limit(500))
          : query(
              collection(db, 'enrollment_cards'),
              where('teacherId', '==', boundProfileId),
              limit(500)
            ),
        (snap) => {
          setEnrollmentCards(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<EnrollmentCard, 'id'>),
            }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'enrollment_cards')
      ),
      watch('student_analysis',
        byTeacherQuery('student_analysis', 150),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StudentAnalysisRecord, 'id'>),
          }));
          list.sort((a, b) => {
            const byDate = (b.date || '').localeCompare(a.date || '');
            if (byDate !== 0) return byDate;
            const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
          setStudentAnalyses(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'student_analysis')
      ),
      watch('subject_tabs',
        isCenterAdmin
          ? query(collection(db, 'subject_tabs'), limit(50))
          : query(collection(db, 'subject_tabs'), where('teacherId', '==', boundProfileId), limit(50)),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SubjectTab, 'id'>),
          }));
          list.sort((a, b) => (a.displayOrder ?? 1) - (b.displayOrder ?? 1));
          setSubjectTabs(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'subject_tabs')
      ),
      watch('teacher_page_tabs',
        isCenterAdmin
          ? query(collection(db, 'teacher_page_tabs'), limit(200))
          : query(
              collection(db, 'teacher_page_tabs'),
              where('teacherId', '==', boundProfileId),
              limit(120)
            ),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TeacherPageTab, 'id'>),
          }));
          list.sort((a, b) => (a.displayOrder ?? 1) - (b.displayOrder ?? 1));
          setTeacherPageTabs(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'teacher_page_tabs')
      ),
      onSnapshot(
        doc(db, 'site_settings', 'portal_appearance'),
        (snap) => {
          if (snap.exists()) {
            setAppearance(
              resolvePortalAppearance(snap.data() as Partial<SiteAppearance>)
            );
          } else {
            setAppearance(DEFAULT_SITE_APPEARANCE);
          }
        },
        (err) => reportListenerError(err, OperationType.GET, 'site_settings/portal_appearance')
      ),
      onSnapshot(
        doc(db, 'center_settings', 'whatsapp'),
        (snap) => {
          if (snap.exists()) {
            setWhatsAppConfig({
              ...DEFAULT_WHATSAPP_CONFIG,
              ...(snap.data() as Partial<CenterWhatsAppConfig>),
            });
          } else {
            setWhatsAppConfig(DEFAULT_WHATSAPP_CONFIG);
          }
        },
        (err) => reportListenerError(err, OperationType.GET, 'center_settings/whatsapp')
      ),
      onSnapshot(
        doc(db, 'center_settings', 'assistant_config'),
        (snap) => {
          if (snap.exists()) {
            setRawAssistantConfig(snap.data() as Partial<CenterAssistantConfig>);
          } else {
            setRawAssistantConfig(null);
          }
        },
        (err) => reportListenerError(err, OperationType.GET, 'center_settings/assistant_config')
      ),
      onSnapshot(
        doc(db, CENTER_TEMPLATES_COLLECTION, CENTER_TEMPLATES_DOC_ID),
        (snap) => {
          if (snap.exists()) {
            setTemplatesDoc(snap.data() as Partial<CenterTemplatesDoc>);
          } else {
            setTemplatesDoc(null);
          }
        },
        (err) => reportListenerError(err, OperationType.GET, 'center_settings/templates')
      ),
      ...(isCenterAdmin
        ? [
            watch('teacher_profiles',
              query(collection(db, 'teacher_profiles'), limit(100)),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<TeacherProfile, 'id'>),
                }));
                list.sort((a, b) => a.displayOrder - b.displayOrder);
                setTeacherProfiles(list);
                setTeacherProfilesLoaded(true);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'teacher_profiles')
            ),
            watch('support_messages',
              query(collection(db, 'support_messages'), limit(100)),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<SupportMessage, 'id'>),
                }));
                list.sort((a, b) => {
                  const ta = a.submittedAt?.toMillis ? a.submittedAt.toMillis() : 0;
                  const tb = b.submittedAt?.toMillis ? b.submittedAt.toMillis() : 0;
                  return tb - ta;
                });
                setSupportMessages(list);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'support_messages')
            ),
            watch('teacher_issues',
              query(collection(db, 'teacher_issues'), limit(100)),
              (snap) => {
                setTeacherIssues(
                  snap.docs.map((d) => {
                    const data = d.data() as { teacherId?: string; status?: string };
                    return { id: d.id, teacherId: data.teacherId, status: data.status };
                  })
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'teacher_issues')
            ),
            watch('forms',
              query(collection(db, 'forms'), limit(50)),
              (snap) => {
                setForms(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyForm, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'forms')
            ),
            watch('form_responses',
              query(collection(db, 'form_responses'), limit(100)),
              (snap) => {
                setResponses(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FormResponse, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'form_responses')
            ),
            watch('rules',
              query(collection(db, 'rules'), limit(100)),
              (snap) => {
                setCenterRules(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CenterRule, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'rules')
            ),
            watch('monthly_analyses',
              query(collection(db, 'monthly_analyses'), limit(24)),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<MonthlyCenterAnalysis, 'id'>),
                }));
                list.sort((a, b) => {
                  const byDate = (b.analysis_date || '').localeCompare(a.analysis_date || '');
                  if (byDate !== 0) return byDate;
                  const ta = a.created_at?.toMillis ? a.created_at.toMillis() : 0;
                  const tb = b.created_at?.toMillis ? b.created_at.toMillis() : 0;
                  return tb - ta;
                });
                setMonthlyAnalyses(list);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'monthly_analyses')
            ),
            watch('analysis_reports',
              query(collection(db, 'analysis_reports'), limit(24)),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<AnalysisReportRecord, 'id'>),
                }));
                list.sort((a, b) => {
                  const byDate = (b.reportDate || '').localeCompare(a.reportDate || '');
                  if (byDate !== 0) return byDate;
                  const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
                  const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
                  return tb - ta;
                });
                setAnalysisReports(list);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'analysis_reports')
            ),
          ]
        : [
            onSnapshot(
              doc(db, 'teacher_profiles', boundProfileId!),
              (snap) => {
                if (snap.exists()) {
                  setTeacherProfiles([
                    { id: snap.id, ...(snap.data() as Omit<TeacherProfile, 'id'>) },
                  ]);
                } else {
                  setTeacherProfiles([]);
                }
                setTeacherProfilesLoaded(true);
              },
              (err) =>
                reportListenerError(
                  err,
                  OperationType.GET,
                  `teacher_profiles/${boundProfileId}`
                )
            ),
            watch('support_messages',
              query(
                collection(db, 'support_messages'),
                where('teacherId', '==', boundProfileId),
                limit(100)
              ),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<SupportMessage, 'id'>),
                }));
                list.sort((a, b) => {
                  const ta = a.submittedAt?.toMillis ? a.submittedAt.toMillis() : 0;
                  const tb = b.submittedAt?.toMillis ? b.submittedAt.toMillis() : 0;
                  return tb - ta;
                });
                setSupportMessages(list);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'support_messages')
            ),
            watch('teacher_issues',
              query(
                collection(db, 'teacher_issues'),
                where('teacherId', '==', boundProfileId),
                limit(100)
              ),
              (snap) => {
                setTeacherIssues(
                  snap.docs.map((d) => {
                    const data = d.data() as { teacherId?: string; status?: string };
                    return { id: d.id, teacherId: data.teacherId, status: data.status };
                  })
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'teacher_issues')
            ),
            watch('forms',
              query(collection(db, 'forms'), where('teacherId', '==', boundProfileId), limit(50)),
              (snap) => {
                setForms(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyForm, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'forms')
            ),
            watch('form_responses',
              query(
                collection(db, 'form_responses'),
                where('teacherId', '==', boundProfileId),
                limit(200)
              ),
              (snap) => {
                setResponses(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FormResponse, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'form_responses')
            ),
          ]),
    ];

    if (isPrimaryOwner) {
      unsubs.push(
        watch('authorized_teachers',
          query(collection(db, 'authorized_teachers'), limit(100)),
          (snap) => {
            setAuthorizedTeachers(
              snap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<AuthorizedTeacher, 'id'>),
              }))
            );
          },
          (err) => reportListenerError(err, OperationType.LIST, 'authorized_teachers')
        ),
        watch('teacher_passcodes',
          query(collection(db, 'teacher_passcodes'), limit(100)),
          (snap) => {
            const configured = new Set<string>();
            snap.docs.forEach((d) => {
              const data = d.data() as { isEnabled?: boolean };
              if (data.isEnabled !== false) configured.add(d.id);
            });
            setPasswordConfiguredIds(configured);
          },
          (err) => reportListenerError(err, OperationType.LIST, 'teacher_passcodes')
        )
      );
    }

    return () => {
      setStudentsLoaded(false);
      setLinksLoaded(false);
      setTeacherProfilesLoaded(false);
      setLinkedStudents([]);
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, checkingAccess, isAuthorizedTeacher, passwordGate, isPrimaryOwner, isCenterAdmin, boundProfileId, reportListenerError, accessCheckNonce, section, overviewSubTab, contentHubTab, inboxSubTab, settingsSubTab, user?.uid]);

  useEffect(() => {
    if (
      !authReady ||
      checkingAccess ||
      !isAuthorizedTeacher ||
      passwordGate !== 'verified' ||
      isCenterAdmin ||
      !boundProfileId ||
      !linksLoaded
    ) {
      setLinkedStudents([]);
      return;
    }

    const ownedIds = new Set(primaryStudents.map((s) => s.id));
    const missingLinkIds = Array.from(
      new Set(
        studentLinks
          .filter(
            (l) =>
              l.teacherId === boundProfileId &&
              l.status === 'نشط' &&
              l.studentId &&
              !ownedIds.has(l.studentId)
          )
          .map((l) => l.studentId)
      )
    ).slice(0, 100);

    if (missingLinkIds.length === 0) {
      setLinkedStudents([]);
      return;
    }

    let cancelled = false;
    void Promise.all(
      missingLinkIds.map(async (sid) => {
        try {
          const snap = await getDoc(doc(db, 'students', sid));
          if (!snap.exists()) return null;
          return { id: snap.id, ...(snap.data() as Omit<Student, 'id'>) };
        } catch {
          return null;
        }
      })
    ).then((items) => {
      if (!cancelled) {
        setLinkedStudents(items.filter((x): x is Student => Boolean(x)));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    checkingAccess,
    isAuthorizedTeacher,
    passwordGate,
    isCenterAdmin,
    boundProfileId,
    linksLoaded,
    primaryStudents,
    studentLinks,
  ]);

  const students = useMemo(() => {
    if (isCenterAdmin || linkedStudents.length === 0) return primaryStudents;
    const byId = new Map<string, Student>();
    primaryStudents.forEach((s) => byId.set(s.id, s));
    linkedStudents.forEach((s) => {
      if (!byId.has(s.id)) byId.set(s.id, s);
    });
    return Array.from(byId.values());
  }, [isCenterAdmin, primaryStudents, linkedStudents]);

  const applyFormattedAuthError = useCallback((err: unknown) => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      setAuthError(
        'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية. يمكنك المحاولة مجدداً أو استخدام «الدخول عبر إعادة التوجيه» بالأسفل.'
      );
    } else if (code === 'auth/popup-blocked') {
      setAuthError(
        'قام المتصفح بحظر النافذة المنبثقة. اضغط على «الدخول عبر إعادة التوجيه» بالأسفل لإتمام تسجيل الدخول بسلاسة.'
      );
    } else if (code === 'auth/unauthorized-domain') {
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
      setUnauthorizedHost(currentHost || null);
      setAuthError(
        'هذا النطاق غير مضاف في قائمة النطاقات المصرح بها (Authorized Domains) بمشروع المصادقة الحالي. انسخ النطاق وأضفه في إعدادات المصادقة قبل التجربة على هذا الرابط.'
      );
    } else if (code === 'auth/network-request-failed') {
      setAuthError(
        'تعذر الاتصال بخادم التحقق من حساب جوجل. تأكد من الاتصال بالإنترنت وتعطيل مانع الإعلانات أو الإضافات التي تحجب نوافذ جوجل ثم أعد المحاولة.'
      );
    } else if (code === 'auth/operation-not-allowed') {
      setAuthError('تسجيل الدخول بحساب جوجل غير مفعّل في إعدادات المصادقة الحالية.');
    } else if (code === 'auth/user-disabled') {
      setAuthError('تم تعطيل حساب المستخدم هذا في نظام المصادقة.');
    } else if (code === 'auth/too-many-requests') {
      setAuthError('تم إرسال محاولات دخول متكررة خلال وقت قصير. يرجى الانتظار دقيقة والمحاولة مجدداً.');
    } else if (code === 'auth/internal-error' || code === 'auth/web-storage-unsupported') {
      setAuthError(
        'حظر المتصفح التخزين المؤقت أو ملفات الارتباط أثناء التحقق من جوجل. افتح الموقع في متصفح عادي غير متخفٍ، واسمح بملفات الارتباط، أو جرّب «الدخول عبر إعادة التوجيه».'
      );
    } else {
      setAuthError(
        `تعذر إتمام تسجيل الدخول بحساب جوجل${code ? ` (${code})` : ''}. تأكد من إضافة نطاق الموقع في Authorized Domains وجرّب إعادة التوجيه.`
      );
    }
  }, []);

  useEffect(() => {
    if (redirectAuthError) {
      applyFormattedAuthError(redirectAuthError);
      onClearRedirectError?.();
    }
  }, [redirectAuthError, applyFormattedAuthError, onClearRedirectError]);

  const handleLogin = async (method: 'popup' | 'redirect' = 'popup') => {
    setAuthError(null);
    setUnauthorizedHost(null);
    setCopiedHost(false);
    setSigningIn(true);
    try {
      if (method === 'redirect') {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      applyFormattedAuthError(err);
    } finally {
      setSigningIn(false);
    }
  };

  const handleAdminPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPassword.trim() || adminLoginBusy) return;
    setAdminLoginBusy(true);
    setAdminLoginError(null);
    try {
      const resp = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: adminPassword }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; customToken?: string; error?: string };
      if (!resp.ok || !data.ok || !data.customToken) {
        setAdminLoginError(data.error || 'تعذّر الدخول. تأكد من كلمة السر.');
        return;
      }
      await signInWithCustomToken(auth, data.customToken);
      setAdminPassword('');
    } catch {
      setAdminLoginError('تعذّر الاتصال بالخادم. جرّب تاني.');
    } finally {
      setAdminLoginBusy(false);
    }
  };

  const handleVerifySecurityPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email || !passwordInput) return;
    setPasswordGateError(null);
    setVerifyingPassword(true);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/teachers/verify-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ password: passwordInput }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !payload.ok) {
        setPasswordGateError(payload.error || 'كلمة مرور الأمان غير صحيحة.');
        return;
      }
      const normalized = user.email.trim().toLowerCase();
      setVerifiedSessionKey(`${user.uid}:${normalized}`);
      try {
        window.localStorage.setItem(PASSWORD_GATE_STORAGE_KEY, `${user.uid}:${normalized}`);
      } catch {
        // ignore
      }
      setPasswordInput('');
      setPasswordGate('verified');
    } catch {
      setPasswordGateError('تعذر الاتصال بالخادم للتحقق من كلمة المرور. حاول مرة أخرى.');
    } finally {
      setVerifyingPassword(false);
    }
  };

  const handleLogout = async () => {
    setActiveTeacherId(null);
    setAuthError(null);
    setAccessError(null);
    setVerifiedSessionKey(null);
    try {
      window.localStorage.removeItem(PASSWORD_GATE_STORAGE_KEY);
    } catch {
      // ignore
    }
    setPasswordGate('idle');
    setPasswordGateError(null);
    setPasswordInput('');
    await signOut(auth);
  };

  const handleSwitchAccount = async () => {
    await handleLogout();
    await handleLogin('popup');
  };

  const mergedTeacherProfiles = useMemo(() => {
    const byId = new Map<string, TeacherProfile>();
    DEFAULT_TEACHER_PROFILES.forEach((d) => byId.set(d.id, d));
    teacherProfiles.forEach((p) => byId.set(p.id, p));
    return Array.from(byId.values()).sort((a, b) => a.displayOrder - b.displayOrder);
  }, [teacherProfiles]);

  const effectiveTeacherId = !isCenterAdmin ? boundProfileId : activeTeacherId;

  const activeTeacherProfile = useMemo(() => {
    if (!effectiveTeacherId) return null;
    return mergedTeacherProfiles.find((tp) => tp.id === effectiveTeacherId) || null;
  }, [effectiveTeacherId, mergedTeacherProfiles]);

  const scopedTeacher: ScopedTeacherContext | null = useMemo(() => {
    if (!activeTeacherProfile) return null;
    return {
      id: activeTeacherProfile.id,
      name: activeTeacherProfile.name,
      subject: activeTeacherProfile.subject,
    };
  }, [activeTeacherProfile]);

  const auditActor: AuditActorContext = useMemo(
    () => ({
      uid: user?.uid || 'unknown',
      email: user?.email || 'unknown@local',
      name: scopedTeacher?.name || authRecord?.displayName || user?.displayName || user?.email || 'المعلم',
      role: isCenterAdmin ? 'center_admin' : 'teacher',
      teacherId: scopedTeacher?.id || boundProfileId || '',
    }),
    [user?.uid, user?.email, user?.displayName, authRecord?.displayName, scopedTeacher, isCenterAdmin, boundProfileId]
  );

  // Scoped datasets for when Center Admin inspects a specific teacher profile OR a scoped teacher signs in
  const scopedStudents = useMemo(() => {
    if (!scopedTeacher) return students;
    return students.filter((s) => studentBelongsToTeacher(s, scopedTeacher.id, studentLinks));
  }, [students, scopedTeacher, studentLinks]);

  const scopedRecords = useMemo(() => {
    if (!scopedTeacher) return records;
    return records.filter((r) => r.teacherId === scopedTeacher.id);
  }, [records, scopedTeacher]);

  const scopedAlerts = useMemo(() => {
    if (!scopedTeacher) return parentAlerts;
    return parentAlerts.filter((a) => a.teacherId === scopedTeacher.id);
  }, [parentAlerts, scopedTeacher]);

  const scopedAbsenceAlerts = useMemo(() => {
    if (!scopedTeacher) return absenceAlerts;
    return absenceAlerts.filter((a) => a.teacher_id === scopedTeacher.id);
  }, [absenceAlerts, scopedTeacher]);

  const scopedNormalizedSessions = useMemo(() => {
    if (!scopedTeacher) return normalizedSessions;
    return normalizedSessions.filter((s) => s.teacher_id === scopedTeacher.id);
  }, [normalizedSessions, scopedTeacher]);

  const scopedNormalizedAttendance = useMemo(() => {
    if (!scopedTeacher) return normalizedAttendance;
    return normalizedAttendance.filter((a) => a.teacher_id === scopedTeacher.id);
  }, [normalizedAttendance, scopedTeacher]);

  const scopedGroups = useMemo(() => {
    if (!scopedTeacher) return groups;
    return groups.filter((g) => g.teacherId === scopedTeacher.id);
  }, [groups, scopedTeacher]);

  const scopedLinks = useMemo(() => {
    if (!scopedTeacher) return studentLinks;
    return studentLinks.filter((l) => l.teacherId === scopedTeacher.id);
  }, [studentLinks, scopedTeacher]);

  const scopedTasks = useMemo(() => {
    if (!scopedTeacher) return teacherTasks;
    return teacherTasks.filter((t) => t.teacherId === scopedTeacher.id);
  }, [teacherTasks, scopedTeacher]);

  const scopedAuditLogs = useMemo(() => {
    if (!scopedTeacher) return auditLogs;
    return auditLogs.filter((a) => a.teacherId === scopedTeacher.id);
  }, [auditLogs, scopedTeacher]);

  const scopedOverviewSessions = useMemo(() => {
    if (!scopedTeacher) return sessions;
    return sessions.filter((s) =>
      matchesTeacherOwnership(s.teacherId, scopedTeacher, s.instructorName, s.title)
    );
  }, [sessions, scopedTeacher]);

  const scopedOverviewSchedules = useMemo(() => {
    if (!scopedTeacher) return schedules;
    return schedules.filter((s) =>
      matchesTeacherOwnership(s.teacherId, scopedTeacher, s.instructor, s.title)
    );
  }, [schedules, scopedTeacher]);

  const scopedOverviewRegistrations = useMemo(() => {
    if (!scopedTeacher) return registrations;
    return registrations.filter((r) =>
      matchesTeacherOwnership(r.teacherId, scopedTeacher, r.teacherName, r.subjectName)
    );
  }, [registrations, scopedTeacher]);

  const scopedHonors = useMemo(() => {
    if (!scopedTeacher) return honors;
    return honors.filter((h) => h.teacherId === scopedTeacher.id);
  }, [honors, scopedTeacher]);

  const scopedAccomplishments = useMemo(() => {
    if (!scopedTeacher) return accomplishments;
    return accomplishments.filter((a) =>
      matchesTeacherOwnership(a.teacherId, scopedTeacher, a.subjectOrTrack, a.title)
    );
  }, [accomplishments, scopedTeacher]);

  const scopedAnnouncements = useMemo(() => {
    if (!scopedTeacher) return announcements;
    return announcements.filter((a) => a.teacherId === scopedTeacher.id);
  }, [announcements, scopedTeacher]);

  const scopedSummaries = useMemo(() => {
    if (!scopedTeacher) return summaries;
    return summaries.filter((s) =>
      matchesTeacherOwnership(s.teacherId, scopedTeacher, s.subject, s.title)
    );
  }, [summaries, scopedTeacher]);

  const scopedSupportMessages = useMemo(() => {
    if (!scopedTeacher) return supportMessages;
    return supportMessages.filter(
      (m) =>
        m.teacherId === scopedTeacher.id ||
        matchesTeacherOwnership(m.teacherId, scopedTeacher, m.teacherName, m.subjectName)
    );
  }, [supportMessages, scopedTeacher]);

  const sheetForms = useMemo(() => {
    if (!scopedTeacher) return forms;
    return forms.filter((f) => !f.teacherId || f.teacherId === scopedTeacher.id);
  }, [forms, scopedTeacher]);

  const sheetResponses = useMemo(() => {
    if (!scopedTeacher) return responses;
    return responses.filter((r) => !r.teacherId || r.teacherId === scopedTeacher.id);
  }, [responses, scopedTeacher]);

  const centerAnalyticsDataset = useMemo(
    () => ({
      students,
      records,
      classSessions: sessions,
      normalizedSessions,
      normalizedAttendance,
      studentLinks,
      teacherProfiles: mergedTeacherProfiles,
    }),
    [
      students,
      records,
      sessions,
      normalizedSessions,
      normalizedAttendance,
      studentLinks,
      mergedTeacherProfiles,
    ]
  );

  const triggeredRulesCount = useMemo(() => {
    if (!isCenterAdmin) return 0;
    return evaluateAllCenterRules(
      centerRules,
      centerAnalyticsDataset,
      getCurrentMonthKey()
    ).filter((r) => r.triggered).length;
  }, [isCenterAdmin, centerRules, centerAnalyticsDataset]);

  // Automatically route new portal registrations straight into the assigned teacher's sheet (idempotent)
  useEffect(() => {
    if (!user || !authReady || checkingAccess || !isAuthorizedTeacher) return;
    if (!studentsLoaded || !linksLoaded || !teacherProfilesLoaded) return;
    if (!isCenterAdmin && !boundProfileId) return;

    const unsyncedNew = scopedOverviewRegistrations.filter(
      (r) => r.status === 'جديد' && !syncedRegIdsRef.current.has(r.id)
    );
    if (unsyncedNew.length === 0) return;

    unsyncedNew.forEach((r) => syncedRegIdsRef.current.add(r.id));

    void syncRegistrationsToTeacherSheets({
      registrations: unsyncedNew,
      existingStudents: students,
      existingLinks: studentLinks,
      teacherProfiles: mergedTeacherProfiles,
      scopedTeacher,
      isCenterAdmin,
      ownerId: user.uid,
      auditActor,
    }).catch(() => {
      // Allow retry on transient failure
      unsyncedNew.forEach((r) => syncedRegIdsRef.current.delete(r.id));
    });
  }, [
    user,
    authReady,
    checkingAccess,
    isAuthorizedTeacher,
    studentsLoaded,
    linksLoaded,
    teacherProfilesLoaded,
    isCenterAdmin,
    boundProfileId,
    scopedOverviewRegistrations,
    students,
    studentLinks,
    mergedTeacherProfiles,
    scopedTeacher,
    auditActor,
  ]);

  const handleSelectTeacherProfile = (
    profileId: string | null,
    targetSection: TeacherSection = 'students'
  ) => {
    if (!isCenterAdmin) return;
    if (!profileId) {
      setActiveTeacherId(null);
      setShowProfilePicker(false);
      setSection('overview');
      return;
    }

    setActiveTeacherId(profileId);
    setSelectedSheetTeacherId(profileId);
    setShowProfilePicker(false);
    setSection(targetSection);
  };

  const seedInitialData = async () => {
    if (!user || !isCenterAdmin) return;
    setSeeding(true);
    const today = todayIsoDate();
    const defaultTeacherId = 'tch_mohammed_sobhy';
    const defaultTeacherName = 'مستر محمد صبحي';
    try {
      const batch = writeBatch(db);
      const ownerId = user.uid;

      // Schedules
      batch.set(doc(db, 'schedules', 'sch_demo_1'), {
        title: 'العلوم والفيزياء الحديثة — مراجعة وتطبيقات',
        gradeLevel: 'الصف الثالث الثانوي',
        groupName: 'مجموعة النخبة',
        dayOfWeek: 'السبت',
        timeSlot: '04:00 م - 06:00 م',
        location: 'قاعة نيو أكاديمي الرئيسية (1)',
        instructor: defaultTeacherName,
        teacherId: defaultTeacherId,
        notes: 'يرجى إحضار كراسة الملاحظات وملزمة الفصل',
        isActive: true,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'schedules', 'sch_demo_2'), {
        title: 'الرياضيات التطبيقية — حل امتحانات شاملة',
        gradeLevel: 'الصف الثالث الثانوي',
        groupName: 'المجموعة الثانية',
        dayOfWeek: 'الثلاثاء',
        timeSlot: '06:30 م - 08:30 م',
        location: 'قاعة التفوق (2)',
        instructor: 'مستر أحمد كفافي',
        teacherId: 'tch_ahmed_kafafy',
        notes: 'اختبار قصير أول 20 دقيقة من الحصة',
        isActive: true,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Announcements ("حاجات تهمك")
      batch.set(doc(db, 'announcements', 'ann_demo_1'), {
        title: 'خطة المتابعة الشهرية وأهم نصائح التفوق',
        gradeLevel: 'الكل',
        category: 'نصائح وإرشادات',
        body: 'نرحب بأولياء الأمور وطلاب نيو أكاديمي. ننصح بمتابعة التسميع والامتحان الشامل أولاً بأول لضمان تثبيت كل وحدة قبل الانتقال للتالية.',
        isPinned: true,
        isPublished: true,
        dateLabel: today,
        teacherId: defaultTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Lesson Summary
      batch.set(doc(db, 'summaries', 'sum_demo_1'), {
        title: 'ملخص شامل: قوانين التيار الكهربائي والمقاومة النوعية',
        subject: 'العلوم',
        gradeLevel: 'الصف الثالث الثانوي',
        summaryText:
          'يتناول هذا الملخص العلاقة بين شدة التيار الكهربائي وفرق الجهد والمقاومة الكهربائية، مع توضيح العوامل المؤثرة في المقاومة النوعية والتوصيلية الكهربائية للموصلات.',
        keyPoints: [
          'قانون أوم: يتناسب فرق الجهد طردياً مع شدة التيار عند ثبوت درجة الحرارة.',
          'المقاومة النوعية خاصية فيزيائية مميزة للمادة تتوقف على نوع المادة ودرجة الحرارة فقط.',
          'عند سحب سلك بانتظام ليزداد طوله إلى الضعف تزداد مقاومته إلى أربعة أمثالها.',
        ],
        resourceUrl: '',
        dateLabel: today,
        isPublished: true,
        teacherId: defaultTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Sample Honor Roll entries across tiers
      batch.set(doc(db, 'honors', 'hon_demo_1'), {
        honoreeName: 'عمر خالد عبد الرحمن',
        gradeLevel: 'الصف الثالث الثانوي',
        title: 'المركز الأول في امتحان الفصل الأول الشامل (48 / 50)',
        description: 'تفوق مستمر والتزام كامل بالحصص والواجبات في سنتر نيو أكاديمي.',
        tier: 'ماسي',
        scorePercent: 96,
        dateLabel: today,
        isPublished: true,
        teacherId: defaultTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'honors', 'hon_demo_2'), {
        honoreeName: 'سلمى أحمد محمود',
        gradeLevel: 'الصف الثاني الثانوي',
        title: 'تفوق في امتحان الوحدة الثانية والتفاعل الأسبوعي',
        description: 'التزام نموذجي وحضور 100% لجميع الاختبارات الدورية.',
        tier: 'ذهبي',
        scorePercent: 92,
        dateLabel: today,
        isPublished: true,
        teacherId: 'tch_ahmed_kafafy',
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Seed the 3 core teachers
      DEFAULT_TEACHER_PROFILES.forEach((t) => {
        batch.set(doc(db, 'teacher_profiles', t.id), {
          name: t.name,
          subject: t.subject,
          title: t.title || '',
          bio: t.bio || '',
          highlights: t.highlights || '',
          phone: t.phone || '',
          photoUrl: t.photoUrl || '',
          displayOrder: t.displayOrder,
          isVisible: true,
          updatedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      await batch.commit();
    } catch (err) {
      reportListenerError(err, OperationType.WRITE, 'batch_seed');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady || checkingAccess) {
    return (
      <div className="max-w-7xl mx-auto px-6 py-20 text-center">
        <div className="w-10 h-10 border-2 border-[#0B3B32] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="mt-4 text-sm text-[#4A5568]">جاري التحقق من صلاحية حساب المعلم...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-8 sm:p-10 text-center space-y-6 shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center">
            <LogIn className="w-7 h-7" />
          </div>
          <div>
            <p className="text-xs font-medium text-[#8A641E] mb-1">لوحة إدارة سنتر نيو أكاديمي</p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1E2E]">
              تسجيل دخول المعلم والإدارة
            </h1>
            <p className="mt-3 text-sm text-[#4A5568] leading-relaxed">
              سجّل الدخول مباشرة بحساب Google المعتمد للوصول إلى شيتات الطلاب، رصد الحصص والغياب، وإدارة تنبيهات أولياء الأمور.
            </p>
          </div>
          {authError && (
            <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] space-y-3 text-right">
              <p className="leading-relaxed font-semibold">{authError}</p>
              {unauthorizedHost && (
                <div className="space-y-2.5 bg-white border border-[#FECACA] rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2">
                    <code
                      dir="ltr"
                      className="font-mono text-[11px] text-[#0F1E2E] select-all break-all text-left"
                    >
                      {unauthorizedHost}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(unauthorizedHost);
                        setCopiedHost(true);
                        setTimeout(() => setCopiedHost(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0B3B32] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                    >
                      {copiedHost ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedHost ? 'تم النسخ' : 'نسخ النطاق'}</span>
                    </button>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-[#334155] leading-relaxed">
                    <li>افتح إعدادات Authentication في Firebase ثم اختر Settings ثم Authorized domains.</li>
                    <li>اضغط Add domain والصق النطاق المنسوخ أعلاه (نطاق Vercel أو الدومين الخاص بك).</li>
                    <li>بعد الحفظ اضغط تحديث الصفحة وسجّل الدخول مباشرة.</li>
                  </ol>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {FIREBASE_PROJECT_ID && (
                      <a
                        href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] font-semibold hover:bg-[#F3E9D4]"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>فتح Authorized Domains</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#FECACA] bg-white text-[#991B1B] font-semibold hover:bg-[#FEF2F2] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>تحديث الصفحة</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void handleLogin('popup')}
              disabled={signingIn}
              className="w-full py-3 px-6 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
            >
              {signingIn ? 'جاري فتح نافذة تسجيل الدخول...' : 'تسجيل الدخول عبر Google'}
            </button>
            <button
              type="button"
              onClick={() => void handleLogin('redirect')}
              disabled={signingIn}
              className="w-full py-2.5 px-5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3EFE6] disabled:opacity-50 cursor-pointer"
            >
              الدخول عبر إعادة التوجيه (في حال حظر المتصفح للنوافذ المنبثقة)
            </button>
          </div>

          <form onSubmit={(e) => void handleAdminPasswordLogin(e)} className="mt-4 pt-4 border-t border-[#E5E0D5] space-y-2">
            <p className="text-[11px] font-bold text-[#64748B]">دخول الإدارة بكلمة سر (من غير Google)</p>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="كلمة سر الإدارة"
                autoComplete="current-password"
                className="flex-1 rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={adminLoginBusy || !adminPassword.trim()}
                className="rounded-lg bg-[#0F1E2E] text-white px-4 py-2 text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {adminLoginBusy ? 'جاري الدخول...' : 'دخول'}
              </button>
            </div>
            {adminLoginError && <p className="text-[11px] font-bold text-red-700">{adminLoginError}</p>}
          </form>
        </div>
      </div>
    );
  }

  if (user && !user.emailVerified) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#F59E0B]/40 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF3C7] text-[#B45309] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              يرجى تأكيد البريد الإلكتروني أولاً
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              البريد الإلكتروني{' '}
              <span className="font-mono text-[#0F1E2E]">{user.email}</span> غير مؤكد بعد. يرجى تفعيل البريد أو تسجيل الدخول بحساب Google آخر موثق.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={async () => {
                await user.reload();
                setAccessCheckNonce((n) => n + 1);
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer"
            >
              <span>تحديث الحالة</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>تجربة حساب آخر</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#FECACA] text-[#B91C1C] text-sm font-semibold rounded-lg hover:bg-[#FEF2F2] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthorizedTeacher) {
    const isDeactivated = Boolean(authRecord && authRecord.isActive === false);
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#FECACA] rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              {accessError
                ? 'تعذر التحقق من صلاحيات الحساب'
                : isDeactivated
                ? 'تم إيقاف صلاحية هذا الحساب مؤقتاً'
                : 'الحساب غير مصرح له بالدخول'}
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              أنت مسجل حالياً بالبريد الإلكتروني{' '}
              <span className="font-mono text-[#0F1E2E]">{user.email}</span>.{' '}
              {accessError
                ? accessError
                : isDeactivated
                ? 'قام مسؤول الإدارة العليا بإيقاف هذا الحساب مؤقتاً. لا يمكن فتح لوحة المعلم إلا بعد إعادة التفعيل.'
                : 'بوابة الإدارة والمعلمين مقفلة بالكامل على حساب الإدارة العليا المحدد والمعلمين المضافين في قائمة الصلاحيات فقط.'}
            </p>
            {user.email && !isDeactivated && (
              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(user.email || '');
                    setCopiedEmail(true);
                    setTimeout(() => setCopiedEmail(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold text-[#0F1E2E] cursor-pointer"
                >
                  {copiedEmail ? <Check className="w-3.5 h-3.5 text-[#0D6E52]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedEmail ? 'تم نسخ البريد الإلكتروني' : 'نسخ البريد الإلكتروني لإرساله للإدارة العليا'}</span>
                </button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setAccessCheckNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة التحقق</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>الدخول بحساب Google آخر</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#FECACA] text-[#B91C1C] text-sm font-semibold rounded-lg hover:bg-[#FEF2F2] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Belt and braces: even if some path sets the gate to error/required, the top admin
  // always gets the portal, never this screen.
  const gateForRender = isPrimaryOwner && passwordGate === 'error' ? 'verified' : passwordGate;

  if (gateForRender === 'error') {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#FECACA] rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              تعذر إتمام التحقق الأمني
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              {passwordGateError || 'تعذر التحقق من حالة كلمة مرور الأمان الإضافية.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setAccessCheckNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة المحاولة</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (gateForRender === 'required' || gateForRender !== 'verified') {
    return (
      <div className="max-w-md mx-auto px-6 py-16">
        <form
          onSubmit={handleVerifySecurityPassword}
          className="bg-white border border-[#E5E0D5] rounded-2xl p-8 space-y-5 shadow-sm"
        >
          <div className="text-center space-y-2">
            <div className="w-12 h-12 mx-auto rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center">
              <KeyRound className="w-6 h-6" />
            </div>
            <p className="text-xs font-semibold text-[#8A641E]">طبقة حماية إضافية</p>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              أدخل كلمة مرور المعلم
            </h2>
            <p className="text-xs text-[#64748B] leading-relaxed">
              تم التحقق من حساب Google{' '}
              <span dir="ltr" className="font-mono text-[#0F1E2E] font-semibold">
                {user.email}
              </span>
              . أدخل كلمة المرور التي حددتها الإدارة العليا لفتح حسابك.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#334155]">
              كلمة مرور الأمان الإضافية *
            </label>
            <div className="relative">
              <input
                type={showPasswordInput ? 'text' : 'password'}
                required
                autoFocus
                maxLength={128}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="أدخل كلمة المرور..."
                dir="ltr"
                className="w-full pl-10 pr-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono text-left focus:outline-none focus:border-[#0B3B32]"
              />
              <button
                type="button"
                onClick={() => setShowPasswordInput((v) => !v)}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
                aria-label={showPasswordInput ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              >
                {showPasswordInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {passwordGateError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
              {passwordGateError}
            </div>
          )}

          <button
            type="submit"
            disabled={verifyingPassword || !passwordInput}
            className="w-full py-2.5 px-5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
          >
            {verifyingPassword ? 'جاري التحقق...' : 'فتح لوحة المعلم'}
          </button>

          <div className="flex items-center justify-between pt-2 border-t border-[#E5E0D5] text-xs">
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="text-[#0B3B32] font-semibold hover:underline cursor-pointer"
            >
              تغيير حساب Google
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="text-[#B91C1C] font-semibold hover:underline cursor-pointer"
            >
              تسجيل الخروج
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (!isCenterAdmin && !boundProfileId) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#F59E0B]/40 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF3C7] text-[#B45309] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              لم يتم ربط الحساب بملف معلم بعد
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              حسابك مفعل بدور معلم مادة، لكن يرجى من مشرف السنتر ربط البريد بملف المعلم الخاص بك في تبويب صلاحيات المعلمين لعرض طلابك ومجموعاتك المعزولة.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setAccessCheckNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تحديث</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pendingParentAlertsCount = scopedAlerts.filter((a) => a.status === 'جديد').length;
  const newAbsenceAlertsCount = scopedAbsenceAlerts.filter((a) => a.status === 'جديد').length;
  const unreadSupportCount = scopedSupportMessages.filter((m) => m.status === 'جديد').length;
  const openTeacherIssuesCount = teacherIssues.filter((i) => i.status !== 'تم').length;
  const pendingRegistrationsCount = scopedOverviewRegistrations.filter(
    (r) => r.status === 'جديد'
  ).length;


  // True until the scoped Firestore listeners have delivered their first snapshot.
  // Used to show "جارٍ التحميل…" instead of misleading zeros on a slow connection.
  const portalDataLoading = !(studentsLoaded && linksLoaded && teacherProfilesLoaded);

  type NavItem = {
    id: string;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    badgeCount?: number;
  };

  const rawNavGroups: { groupId: string; groupTitle: string; items: NavItem[] }[] = isCenterAdmin
    ? [
        {
          groupId: 'admin_core',
          groupTitle: '01. الإدارة العامة والتقارير الشهرية',
          items: [
            {
              id: 'center_students',
              label: 'طلاب السنتر',
              subtitle: portalDataLoading
                ? 'جارٍ التحميل…'
                : `كل الطلاب · فلتر بالمعلّم (${students.length})`,
              icon: <Users className="w-5 h-5" />,
            },
            ...mergedTeacherProfiles.map((tp) => ({
              id: `teacher_students:${tp.id}`,
              label: `طلاب ${tp.name}`,
              subtitle: portalDataLoading
                ? 'جارٍ التحميل…'
                : `${students.filter((s) => studentBelongsToTeacher(s, tp.id, studentLinks)).length} طالب · بحث بالكود أو الاسم أو الموبايل`,
              icon: <Users className="w-5 h-5" />,
            })),
            {
              id: 'overview',
              label: 'التقارير والرسومات البيانية',
              subtitle: `السنتر بالكامل · تقارير كل معلم · ${groups.length} مجموعة`,
              icon: <LayoutDashboard className="w-5 h-5" />,
            },
            {
              id: 'teachers',
              label: 'إدارة المعلمين والصلاحيات والتصميم',
              subtitle: 'إضافة معلم · صلاحيات البريد · تصميم البوابة',
              icon: <Settings className="w-5 h-5" />,
            },
            {
              id: 'monthly_analysis',
              label: 'التحليل',
              subtitle: 'حلّل الشهر ومقارنة شهر بشهر',
              icon: <Sparkles className="w-5 h-5" />,
            },
            {
              id: 'rules',
              label: 'القواعد',
              subtitle: `قواعد متابعة الأداء (${navCount('rules', centerRules.length)})`,
              icon: <SlidersHorizontal className="w-5 h-5" />,
              badgeCount: triggeredRulesCount,
            },
            {
              id: 'templates',
              label: 'القوالب',
              subtitle: 'الترحيب · الغياب · الامتحان · التقرير · الجائزة',
              icon: <FileText className="w-5 h-5" />,
            },
            {
              id: 'center_assistant',
              label: 'مساعد السنتر',
              subtitle: 'التنبيهات (كل القواعد) ونبض السنتر',
              icon: <Bot className="w-5 h-5" />,
              badgeCount: navCount('parentAlertsPending', pendingParentAlertsCount),
            },
            ...(isPrimaryOwner
              ? [
                  {
                    id: 'assistant_settings' as TeacherSection,
                    label: 'إعدادات مساعد السنتر',
                    subtitle: 'القواعد · الحدود · القوالب · المعاينة',
                    icon: <Sliders className="w-5 h-5" />,
                  },
                ]
              : []),
          ],
        },
        {
          groupId: 'daily',
          groupTitle: '02. الشيتات والحصص والغياب',
          items: [
            {
              id: 'students',
              label: portalDataLoading
                ? 'شيتات المعلمين والطلاب'
                : `شيتات المعلمين والطلاب (${navCount('students', students.length)})`,
              subtitle: 'الشهور والتقارير الشهرية التلقائية',
              icon: <Users className="w-5 h-5" />,
            },
            {
              id: 'sessions',
              label: portalDataLoading
                ? 'الحصص والامتحان الشامل'
                : `الحصص والامتحان الشامل (${navCount('sessions', sessions.length)})`,
              subtitle: 'بدء حصة أو امتحان شامل ورصد الحضور بالكود',
              icon: <ClipboardCheck className="w-5 h-5" />,
            },
            {
              id: 'parent_alerts',
              label: 'تنبيهات ولي الأمر والتقارير الآلية',
              subtitle: 'تنبيهات الغياب · إشعارات ولي الأمر · التقارير الشهرية',
              icon: <BellRing className="w-5 h-5" />,
              badgeCount: navCount('parentAlertsPending', pendingParentAlertsCount),
            },
          ],
        },
        {
          groupId: 'portal',
          groupTitle: '03. البوابة والطلبات والمحتوى',
          items: [
            {
              id: 'registrations',
              label: 'طلبات التسجيل ورسائل الدعم',
              subtitle: `طلبات واردة (${navCount('registrations', registrations.length)}) · الدعم`,
              icon: <UserPlus className="w-5 h-5" />,
              badgeCount:
                navCount('registrationsPending', pendingRegistrationsCount) +
                navCount('supportPending', unreadSupportCount),
            },
            {
              id: 'prospects',
              label: 'أولياء الأمور',
              subtitle: 'فعلي · سابق · مرشح',
              icon: <Users className="w-5 h-5" />,
            },
            {
              id: 'teacher_issues',
              label: 'صندوق المشاكل والطلبات',
              subtitle: 'ما يكتبه المعلمون · تأكيد ورد وإنجاز',
              icon: <MessageSquare className="w-5 h-5" />,
              badgeCount: openTeacherIssuesCount,
            },
            {
              id: 'content',
              label: 'محتوى البوابة والأوائل والفورم',
              subtitle: `المواعيد · حاجات تهمك · الأوائل (${navCount('honors', honors.length)})`,
              icon: <BookOpen className="w-5 h-5" />,
            },
          ],
        },
      ]
    : [
        {
          groupId: 'step_students',
          groupTitle: '01. الطلاب والشيت والشهور',
          items: [
            {
              id: 'students',
              label: `الشهر والصفوف والطلاب (${scopedStudents.length})`,
              subtitle: 'إضافة طالب · الشهور · ملفات الطلاب',
              icon: <Users className="w-5 h-5" />,
            },
          ],
        },
        {
          groupId: 'step_sessions',
          groupTitle: '02. رصد الحصص والغياب والمعايير',
          items: [
            {
              id: 'sessions',
              label: `الحصص والامتحان الشامل (${navCount('sessions', scopedOverviewSessions.length)})`,
              subtitle: 'حصة أو امتحان شامل · رصد بالكود · متابعة البنود',
              icon: <ClipboardCheck className="w-5 h-5" />,
            },
          ],
        },
        {
          groupId: 'step_alerts',
          groupTitle: '03. تنبيهات ولي الأمر الفورية والآلية',
          items: [
            {
              id: 'center_assistant',
              label: 'مساعد السنتر',
              subtitle: 'تنبيهات طلابك وفق كل قواعدك',
              icon: <Bot className="w-5 h-5" />,
              badgeCount: navCount('parentAlertsPending', pendingParentAlertsCount),
            },
            {
              id: 'parent_alerts',
              label: 'التنبيهات',
              subtitle: 'تنبيهات ولي الأمر · تنبيهات الغياب · التقارير الآلية',
              icon: <BellRing className="w-5 h-5" />,
              badgeCount:
                navCount('parentAlertsPending', pendingParentAlertsCount) +
                navCount('absencePending', newAbsenceAlertsCount),
            },
          ],
        },
        {
          groupId: 'step_reports',
          groupTitle: '04. التقارير الشهرية والمالية',
          items: [
            {
              id: 'overview',
              label: 'الرسومات البيانية والتقارير والمالية',
              subtitle: `إحصائياتك البصرية · ${navCount('groups', scopedGroups.length)} مجموعة · المالية`,
              icon: <LayoutDashboard className="w-5 h-5" />,
            },
          ],
        },
        {
          groupId: 'step_portal',
          groupTitle: '05. الطلبات والمحتوى وإعدادات المعلم',
          items: [
            {
              id: 'registrations',
              label: 'الطلبات ورسائل الدعم',
              subtitle: `تسجيل الطلاب الجدد (${navCount('registrations', scopedOverviewRegistrations.length)}) · الدعم`,
              icon: <UserPlus className="w-5 h-5" />,
              badgeCount:
                navCount('registrationsPending', pendingRegistrationsCount) +
                navCount('supportPending', unreadSupportCount),
            },
            {
              id: 'prospects',
              label: 'أولياء الأمور',
              subtitle: 'فعلي · سابق · مرشح',
              icon: <Users className="w-5 h-5" />,
            },
            {
              id: 'teacher_issues',
              label: 'صندوق المشاكل والطلبات',
              subtitle: 'ما يكتبه المعلمون · تأكيد ورد وإنجاز',
              icon: <MessageSquare className="w-5 h-5" />,
              badgeCount: openTeacherIssuesCount,
            },
            {
              id: 'content',
              label: 'محتوى البوابة والأوائل والفورم',
              subtitle: `المواعيد · الأوائل (${navCount('honors', scopedHonors.length)}) · التابات · الفورم`,
              icon: <BookOpen className="w-5 h-5" />,
            },
            {
              id: 'teachers',
              label: 'ملفي الشخصي والنبذة',
              subtitle: 'بيانات المعلم والنبذة والصورة',
              icon: <GraduationCap className="w-5 h-5" />,
            },
            {
              id: 'templates',
              label: 'القوالب',
              subtitle: 'تعديل قوالب الترحيب والغياب والامتحان والتقرير والجائزة',
              icon: <FileText className="w-5 h-5" />,
            },
          ],
        },
      ];

  // His own grouping of the admin sidebar (voice notes, Dec 13): four groups, rules and
  // templates last on their own, and anything that fits nowhere goes into group 3.
  const navGroups = (() => {
    if (!isCenterAdmin) return rawNavGroups;
    const flat = rawNavGroups.flatMap((group) => group.items);
    const used = new Set<string>();
    const take = (predicate: (item: NavItem) => boolean): NavItem[] =>
      flat
        .filter((item) => !used.has(item.id) && predicate(item))
        .map((item) => {
          used.add(item.id);
          return item;
        });

    const groups: { groupId: string; groupTitle: string; items: NavItem[] }[] = [
      {
        groupId: 'admin_assistant',
        groupTitle: '01. مساعد السنتر والحصص',
        items: [
          ...take((item) => item.id === 'center_assistant'),
          ...take((item) => item.id === 'sessions'),
          ...take((item) => item.id === 'teacher_issues'),
          ...take((item) => item.id === 'assistant_settings'),
        ],
      },
      {
        groupId: 'admin_students',
        groupTitle: '02. الطلاب وأولياء الأمور',
        items: [
          ...take((item) => item.id === 'center_students'),
          ...take((item) => item.id.startsWith('teacher_students:')),
          ...take((item) => item.id === 'students'),
          ...take((item) => item.id === 'prospects'),
        ],
      },
      {
        groupId: 'admin_alerts',
        groupTitle: '03. التنبيهات والطلبات والدعم',
        items: [
          ...take((item) => item.id === 'parent_alerts'),
          ...take((item) => item.id === 'registrations'),
        ],
      },
      {
        groupId: 'admin_rules',
        groupTitle: '04. القواعد والقوالب',
        items: [...take((item) => item.id === 'rules'), ...take((item) => item.id === 'templates')],
      },
    ];

    const leftovers = flat.filter((item) => !used.has(item.id));
    if (leftovers.length > 0) {
      groups[2].items.push(...leftovers);
    }

    return groups.filter((group) => group.items.length > 0);
  })();

  const isEmptyCenter =
    isCenterAdmin &&
    teacherProfiles.length === 0 &&
    schedules.length === 0 &&
    announcements.length === 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Profile Picker Modal (Center Admin only) */}
      {isCenterAdmin && showProfilePicker && (
        <div className="fixed inset-0 z-50 bg-[#0F1E2E]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E5E0D5] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-[#E5E0D5]">
              <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                اختر ملف المعلم للدخول
              </h3>
              <button
                type="button"
                onClick={() => setShowProfilePicker(false)}
                className="text-[#64748B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#4A5568]">
              عند الدخول لملف معلم محدد تُعرض وتُضاف المجموعات والطلاب والدرجات والحصص الخاصة به فقط.
            </p>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              <button
                type="button"
                onClick={() => handleSelectTeacherProfile(null)}
                className={`w-full text-right p-3 rounded-xl border transition-colors cursor-pointer ${
                  !activeTeacherId
                    ? 'bg-[#FAF5EB] border-[#9E7221]'
                    : 'bg-[#FAF8F5] border-[#E5E0D5] hover:border-[#9E7221]'
                }`}
              >
                <p className="font-display text-sm font-bold text-[#0F1E2E]">
                  لوحة الإدارة الكاملة للسنتر
                </p>
                <p className="text-xs text-[#64748B]">جميع المواد، ربط الطلاب، التصميم، الصلاحيات، الواتساب</p>
              </button>

              {mergedTeacherProfiles.map((tp) => {
                const isCurrent = activeTeacherId === tp.id;
                return (
                  <button
                    key={tp.id}
                    type="button"
                    onClick={() => handleSelectTeacherProfile(tp.id)}
                    className={`w-full text-right p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#FAF5EB] border-[#9E7221]'
                        : 'bg-[#FAF8F5] border-[#E5E0D5] hover:border-[#9E7221]'
                    }`}
                  >
                    <div>
                      <p className="font-display text-sm font-bold text-[#0F1E2E]">{tp.name}</p>
                      <p className="text-xs font-semibold text-[#8A641E]">مادة: {tp.subject}</p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#4A5568] shrink-0">
                      دخول
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-7 items-start">
        {/* Anti-Distraction Consolidated Category + Big-Tab Sidebar */}
        <aside className="w-full lg:w-80 shrink-0 bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
          <div className="px-2 pb-3 border-b border-[#E5E0D5] space-y-2">
            <div>
              <p className="text-xs text-[#8A641E] font-medium">
                {isCenterAdmin ? 'إدارة المنصة العامة (إحصائيات وتصميم)' : 'حساب المعلم الخاص (معزول)'}
              </p>
              <p className="text-sm font-bold text-[#0F1E2E] truncate mt-0.5">
                {user.displayName || user.email}
              </p>
            </div>

            {scopedTeacher ? (
              <div className="p-3 bg-[#FAF5EB] border border-[#9E7221]/40 rounded-xl space-y-0.5">
                <p className="text-[11px] text-[#8A641E] font-semibold">صفحتي وشيتي</p>
                <p className="text-xs font-bold text-[#0F1E2E]">{scopedTeacher.name}</p>
                <p className="text-[11px] text-[#4A5568]">مادة: {scopedTeacher.subject}</p>
              </div>
            ) : (
              <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-0.5">
                <p className="text-[11px] font-semibold text-[#0B3B32]">صلاحيات الإدارة العليا</p>
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  أقسام رئيسية مرتبة حسب الأولوية لسهولة الوصول بدون تشتيت.
                </p>
              </div>
            )}
          </div>

          <nav className="space-y-3">
            {navGroups.map((group) => {
              const isCollapsed = Boolean(collapsedCategories[group.groupId]);
              return (
                <div
                  key={group.groupId}
                  className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-2 space-y-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedCategories((prev) => ({
                        ...prev,
                        [group.groupId]: !prev[group.groupId],
                      }))
                    }
                    className="w-full flex items-center justify-between px-2 py-1 text-[11px] font-bold text-[#8A641E] tracking-wide cursor-pointer"
                  >
                    <span>{group.groupTitle}</span>
                    {isCollapsed ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {!isCollapsed && (
                    <div className="flex flex-col gap-2">
                      {group.items.map((item) => {
                        const active = section === item.id;
                        const hasBadge = (item.badgeCount ?? 0) > 0;
                        return (
                          <div
                            key={item.id}
                            className={`w-full min-w-0 flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all ${
                              active
                                ? 'bg-[#0B3B32] border-[#0B3B32] text-white shadow-sm'
                                : 'bg-white border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]/60'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (item.id === 'parent_alerts') {
                                  setAlertsInitialFilter('all');
                                }
                                setSection(item.id as TeacherSection);
                              }}
                              className="flex-1 min-w-0 flex items-center gap-3 text-right cursor-pointer"
                            >
                              <div
                                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                  active
                                    ? 'bg-[#F5D08A] text-[#0B3B32]'
                                    : 'bg-[#FAF8F5] border border-[#E5E0D5] text-[#0B3B32]'
                                }`}
                              >
                                {item.icon}
                              </div>
                              <div className="min-w-0 flex-1 overflow-hidden">
                                <p className="text-[13px] font-bold leading-snug truncate">
                                  {item.label}
                                </p>
                                <p
                                  className={`text-[11px] truncate mt-0.5 ${
                                    active ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                                  }`}
                                >
                                  {item.subtitle}
                                </p>
                              </div>
                            </button>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {hasBadge && (
                                <span
                                  className={`inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-lg font-mono text-xs font-bold tabular-nums shrink-0 ${
                                    active
                                      ? 'bg-[#F5D08A] text-[#0B3B32]'
                                      : 'bg-[#B91C1C] text-white'
                                  }`}
                                >
                                  {item.badgeCount}
                                </span>
                              )}
                              <a
                                href={buildPortalUrl({ page: 'teacher_portal', sec: item.id })}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="فتح هذا القسم في صفحة جديدة"
                                aria-label={`فتح ${item.label} في صفحة جديدة`}
                                className={`p-1.5 rounded-lg border transition-colors ${
                                  active
                                    ? 'border-white/25 text-[#F5D08A] hover:bg-white/10'
                                    : 'border-[#E5E0D5] text-[#64748B] hover:text-[#0B3B32] hover:bg-[#FAF8F5]'
                                }`}
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="pt-2 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] rounded-xl transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace Content */}
        <main className="flex-1 min-w-0 w-full space-y-5">
          <ProblemNoticesHost />
          {dbSyncError && (
            <details className="text-[11px] text-[#94A3B8]">
              <summary className="cursor-pointer select-none">تشخيص تقني</summary>
              <p className="mt-1 leading-relaxed break-words">{dbSyncError}</p>
            </details>
          )}
          {isCenterAdmin && (
            <div className="bg-[#0B3B32] text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <ShieldCheck className="w-4 h-4 text-[#F5D08A] shrink-0" />
                <span>
                  <strong className="text-[#F5D08A]">وضع الإدارة العليا:</strong> لإضافة المعلمين والصلاحيات ومتابعة التقارير والرسومات البيانية (إضافة الطلاب تتم من حساب كل معلم)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigateToSection('overview')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    section === 'overview'
                      ? 'bg-[#F5D08A] text-[#0B3B32]'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  التقارير والرسومات البيانية
                </button>
                <button
                  type="button"
                  onClick={() => navigateToSection('teachers')}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    section === 'teachers'
                      ? 'bg-[#F5D08A] text-[#0B3B32]'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  إضافة معلم والصلاحيات
                </button>
              </div>
            </div>
          )}

          {!isCenterAdmin && scopedTeacher && (
            <div className="bg-[#0B3B32] text-white rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs">
                <GraduationCap className="w-4 h-4 text-[#F5D08A]" />
                <span>
                  بوابة <strong className="text-[#F5D08A]">{scopedTeacher.name}</strong> · مادة{' '}
                  <strong>{scopedTeacher.subject}</strong> (إدارة كاملة لشيت الطلاب والكود والحصص والاستطلاعات والدعم)
                </span>
              </div>
            </div>
          )}

          {/* CONSOLIDATED TAB 1: MONTH + GRADES + STUDENTS */}
          {section.startsWith('teacher_students:') && isCenterAdmin && (
            <QuickTeacherStudents
              teacherId={section.slice('teacher_students:'.length)}
              teacherName={
                mergedTeacherProfiles.find(
                  (tp) => tp.id === section.slice('teacher_students:'.length)
                )?.name || 'المعلم'
              }
              teacherSubject={
                mergedTeacherProfiles.find(
                  (tp) => tp.id === section.slice('teacher_students:'.length)
                )?.subject
              }
              students={students}
              studentLinks={studentLinks}
              loading={portalDataLoading}
            />
          )}

          {section === 'center_students' && isCenterAdmin && (
            <CenterStudentsDirectory students={students} teacherProfiles={mergedTeacherProfiles} />
          )}

          {section === 'students' && (
            <StudentManager
              students={isCenterAdmin ? students : scopedStudents}
              records={isCenterAdmin ? records : scopedRecords}
              sessions={isCenterAdmin ? sessions : scopedOverviewSessions}
              groups={isCenterAdmin ? groups : scopedGroups}
              studentLinks={isCenterAdmin ? studentLinks : scopedLinks}
              registrations={isCenterAdmin ? registrations : scopedOverviewRegistrations}
              parentAlerts={isCenterAdmin ? parentAlerts : scopedAlerts}
              enrollmentCards={enrollmentCards}
              studentAnalyses={studentAnalyses}
              teacherProfiles={mergedTeacherProfiles}
              teacherPageTabs={teacherPageTabs}
              scopedTeacher={isCenterAdmin ? null : scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              allowAddStudent={!isCenterAdmin}
              selectedSheetTeacherId={selectedSheetTeacherId}
              onSelectSheetTeacherId={(teacherId) => {
                setSelectedSheetTeacherId(teacherId);
              }}
              prefillStudentId={prefillStudentId}
              onClearPrefillStudent={() => setPrefillStudentId(null)}
              onOpenAttendanceSheet={(teacherId, gradeLevel, monthPrefix) => {
                setPrefillSheet({ teacherId, gradeLevel, monthPrefix });
                setSection('sessions');
              }}
              onOpenAbsenceAlerts={() => {
                setAlertsInitialFilter('absence');
                setSection('parent_alerts');
              }}
              onOpenHonorsTab={() => navigateToSection('honors')}
              onOpenVisualAnalytics={() => navigateToSection('overview')}
              assistantConfig={assistantConfig}
              activeTemplates={resolveTemplatesForTeacher(
                templatesDoc,
                selectedSheetTeacherId || effectiveTeacherId || boundProfileId || scopedTeacher?.id
              )}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* CONSOLIDATED TAB 2: SESSIONS + EXAMS + OPEN CRITERIA */}
          {section === 'sessions' && (
            <SessionTrackerManager
              sessions={scopedOverviewSessions}
              students={scopedStudents}
              records={scopedRecords}
              schedules={scopedOverviewSchedules}
              groups={scopedGroups}
              studentLinks={scopedLinks}
              registrations={scopedOverviewRegistrations}
              enrollmentCards={enrollmentCards}
              teacherProfiles={mergedTeacherProfiles}
              teacherPageTabs={teacherPageTabs}
              teacherTasks={scopedTasks}
              parentAlerts={scopedAlerts}
              whatsAppConfig={whatsAppConfig}
              scopedTeacher={scopedTeacher}
              prefillSchedule={prefillSchedule}
              onClearPrefill={() => setPrefillSchedule(null)}
              prefillSheet={prefillSheet}
              onClearPrefillSheet={() => setPrefillSheet(null)}
              prefillSessionId={prefillSessionId}
              onClearPrefillSession={() => setPrefillSessionId(null)}
              onNavigateToAlerts={(filter) => {
                setAlertsInitialFilter(filter || 'absence');
                setSection('parent_alerts');
              }}
              normalizedSessions={scopedNormalizedSessions}
              normalizedAttendance={scopedNormalizedAttendance}
              assistantConfig={assistantConfig}
              activeTemplates={resolveTemplatesForTeacher(
                templatesDoc,
                scopedTeacher?.id || effectiveTeacherId || boundProfileId
              )}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* CENTER ASSISTANT («مساعد السنتر»: التنبيهات + نبض السنتر) */}
          {section === 'center_assistant' && (
            <CenterAssistantScreen
              parentAlerts={scopedAlerts}
              classSessions={scopedOverviewSessions}
              records={scopedRecords}
              students={scopedStudents}
              groups={scopedGroups}
              teacherProfiles={mergedTeacherProfiles}
              enrollmentCards={enrollmentCards}
              registrations={registrations}
              studentLinks={studentLinks}
              analysisReports={analysisReports}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              assistantConfig={assistantConfig}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* PRIMARY OWNER ONLY: ASSISTANT SETTINGS («إعدادات مساعد السنتر») */}
          {section === 'assistant_settings' && isPrimaryOwner && (
            <AssistantSettingsScreen
              rawConfig={rawAssistantConfig}
              activeConfig={assistantConfig}
              isPrimaryOwner={isPrimaryOwner}
              ownerUid={user.uid}
              ownerEmail={user.email || ''}
              auditActor={auditActor}
              students={students}
              classSessions={sessions}
              records={records}
              groups={groups}
              parentAlerts={parentAlerts}
              teacherProfiles={mergedTeacherProfiles}
              enrollmentCards={enrollmentCards}
              registrations={registrations}
            />
          )}

          {/* ABSENCE ALERTS SCREEN («التنبيهات») - legacy id, now the absence sub-tab of the alerts hub */}
          {section === 'alerts' && (
            <AbsenceAlertsScreen
              alerts={scopedAbsenceAlerts}
              normalizedSessions={scopedNormalizedSessions}
              normalizedAttendance={scopedNormalizedAttendance}
              classSessions={scopedOverviewSessions}
              students={scopedStudents}
              groups={scopedGroups}
              teacherProfiles={mergedTeacherProfiles}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              assistantConfig={assistantConfig}
              ownerId={user.uid}
            />
          )}

          {/* ADMIN-ONLY RULES SCREEN («القواعد») */}
          {section === 'rules' && isCenterAdmin && (
            <RulesManagerScreen
              rules={centerRules}
              dataset={centerAnalyticsDataset}
              ownerId={user.uid}
            />
          )}

          {/* ADMIN-ONLY MONTHLY ANALYSIS SCREEN («التحليل») */}
          {section === 'monthly_analysis' && isCenterAdmin && (
            <MonthlyAnalysisScreen
              analyses={monthlyAnalyses}
              rules={centerRules}
              dataset={centerAnalyticsDataset}
              ownerId={user.uid}
            />
          )}

          {/* CONSOLIDATED TAB 3: PARENT ALERTS + ABSENCE ALERTS (one section, two sub-tabs) */}
          {section === 'teacher_issues' && (
            <TeacherIssuesBox
              isCenterAdmin={isCenterAdmin}
              teacherId={scopedTeacher?.id || ''}
              teacherName={scopedTeacher?.name || user?.displayName || user?.email || ''}
            />
          )}

          {section === 'parent_alerts' && (
            <div className="mb-4 flex flex-wrap items-center gap-2 bg-white border border-[#E5E0D5] rounded-xl p-2">
              <button
                type="button"
                onClick={() => setAlertsHubTab('parent')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  alertsHubTab === 'parent'
                    ? 'bg-[#0B3B32] text-white'
                    : 'bg-[#FAF8F5] text-[#0F1E2E] hover:bg-[#F1EDE4]'
                }`}
              >
                تنبيهات ولي الأمر والتقارير الآلية
                {pendingParentAlertsCount > 0 && (
                  <span className="font-mono tabular-nums mx-1.5 text-[#F5D08A]">{pendingParentAlertsCount}</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setAlertsHubTab('absence')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  alertsHubTab === 'absence'
                    ? 'bg-[#0B3B32] text-white'
                    : 'bg-[#FAF8F5] text-[#0F1E2E] hover:bg-[#F1EDE4]'
                }`}
              >
                تنبيهات الغياب
                {newAbsenceAlertsCount > 0 && (
                  <span className="font-mono tabular-nums mx-1.5 text-[#8A5A12]">{newAbsenceAlertsCount}</span>
                )}
              </button>
              {!assistantConfig.enableAttendanceAlerts && (
                <span className="text-[11px] text-[#8A5A12] font-bold">
                  تنبيهات الغياب متوقفة من إعدادات المساعد
                </span>
              )}
            </div>
          )}

          {section === 'parent_alerts' && alertsHubTab === 'absence' && (
            <AbsenceAlertsScreen
              alerts={scopedAbsenceAlerts}
              normalizedSessions={scopedNormalizedSessions}
              normalizedAttendance={scopedNormalizedAttendance}
              classSessions={scopedOverviewSessions}
              students={scopedStudents}
              groups={scopedGroups}
              teacherProfiles={mergedTeacherProfiles}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              assistantConfig={assistantConfig}
              ownerId={user.uid}
            />
          )}

          {section === 'parent_alerts' && alertsHubTab === 'parent' && (
            <ParentAlertsManager
              alerts={scopedAlerts}
              students={scopedStudents}
              sessions={scopedOverviewSessions}
              records={scopedRecords}
              registrations={scopedOverviewRegistrations}
              whatsAppConfig={whatsAppConfig}
              scopedTeacher={scopedTeacher}
              teacherProfiles={mergedTeacherProfiles}
              teacherPageTabs={teacherPageTabs}
              isCenterAdmin={isCenterAdmin}
              initialFilter={alertsInitialFilter}
              onOpenSession={(sessionId) => {
                setPrefillSessionId(sessionId || null);
                setSection('sessions');
              }}
              onOpenStudent={(studentId) => {
                setPrefillStudentId(studentId);
                setSection('students');
              }}
              assistantConfig={assistantConfig}
              groups={isCenterAdmin ? groups : scopedGroups}
              activeTemplates={resolveTemplatesForTeacher(
                templatesDoc,
                scopedTeacher?.id || effectiveTeacherId || boundProfileId
              )}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* CONSOLIDATED TAB 4: OVERVIEW + GROUPS + MANUAL LEDGER */}
          {section === 'overview' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
                {[
                  {
                    id: 'summary' as const,
                    title: isCenterAdmin ? 'التقارير العامة والبحث بالكود' : 'نظرة عامة والبحث بالكود',
                    subtitle: 'ملخص الأداء والمستوى الشهري',
                  },
                  {
                    id: 'groups' as const,
                    title: `المجموعات والربط (${scopedGroups.length})`,
                    subtitle: 'تنظيم المواعيد والقاعات والطلاب',
                  },
                  {
                    id: 'manual' as const,
                    title: `المصاريف والدرجات اليدوية (${scopedRecords.length})`,
                    subtitle: 'قيود يدوية إضافية للمدفوعات',
                  },
                ].map((sub) => {
                  const active = overviewSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setOverviewSubTab(sub.id)}
                      className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                        active
                          ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                          : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                      }`}
                    >
                      <p className="text-sm font-bold">{sub.title}</p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          active ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                        }`}
                      >
                        {sub.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>

              {overviewSubTab === 'summary' && (
                <TeacherOverview
                  teacherDisplayName={scopedTeacher?.name || user.displayName || user.email || 'المعلم'}
                  scopedTeacher={isCenterAdmin ? null : scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  isPrimaryOwner={isPrimaryOwner}
                  groupsCount={isCenterAdmin ? groups.length : scopedGroups.length}
                  groups={isCenterAdmin ? groups : scopedGroups}
                  studentLinks={isCenterAdmin ? studentLinks : scopedLinks}
                  students={isCenterAdmin ? students : scopedStudents}
                  records={isCenterAdmin ? records : scopedRecords}
                  sessions={isCenterAdmin ? sessions : scopedOverviewSessions}
                  schedules={isCenterAdmin ? schedules : scopedOverviewSchedules}
                  parentAlerts={isCenterAdmin ? parentAlerts : scopedAlerts}
                  teacherProfiles={mergedTeacherProfiles}
                  teacherPageTabs={teacherPageTabs}
                  registrations={isCenterAdmin ? registrations : scopedOverviewRegistrations}
                  honors={isCenterAdmin ? honors : scopedHonors}
                  summaries={isCenterAdmin ? summaries : scopedSummaries}
                  announcements={isCenterAdmin ? announcements : scopedAnnouncements}
                  accomplishments={isCenterAdmin ? accomplishments : scopedAccomplishments}
                  teacherTasks={isCenterAdmin ? teacherTasks : scopedTasks}
                  supportMessages={isCenterAdmin ? supportMessages : scopedSupportMessages}
                  forms={isCenterAdmin ? forms : sheetForms}
                  formResponses={isCenterAdmin ? responses : sheetResponses}
                  auditLogs={isCenterAdmin ? auditLogs : scopedAuditLogs}
                  isEmptyCenter={isEmptyCenter}
                  seeding={seeding}
                  onSeedData={seedInitialData}
                  onNavigate={(target, tab) => navigateToSection(target, tab)}
                  onStartSessionFromSchedule={(sch) => {
                    setPrefillSchedule(sch);
                    setSection('sessions');
                  }}
                  onOpenStudentById={(studentId) => {
                    setPrefillStudentId(studentId);
                    setSection('students');
                  }}
                  onOpenTeacherSheet={(tid) => handleSelectTeacherProfile(tid, 'students')}
                  ownerId={user.uid}
                  auditActor={auditActor}
                />
              )}

              {overviewSubTab === 'groups' && (
                <GroupsAndRosterManager
                  groups={scopedGroups}
                  links={scopedLinks}
                  students={scopedStudents}
                  teacherProfiles={mergedTeacherProfiles}
                  auditLogs={scopedAuditLogs}
                  scopedTeacher={scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  ownerId={user.uid}
                  auditActor={auditActor}
                  onOpenExtraSession={(sessId) => {
                    setPrefillSessionId(sessId);
                    setSection('sessions');
                  }}
                />
              )}

              {overviewSubTab === 'manual' && (
                <ManualLedger
                  students={scopedStudents}
                  records={scopedRecords}
                  groups={scopedGroups}
                  sessions={scopedOverviewSessions}
                  parentAlerts={scopedAlerts}
                  registrations={scopedOverviewRegistrations}
                  teacherProfiles={mergedTeacherProfiles}
                  scopedTeacher={scopedTeacher}
                  auditActor={auditActor}
                  ownerId={user.uid}
                />
              )}
            </div>
          )}

          {/* CONSOLIDATED TAB 5: REGISTRATIONS + SUPPORT INBOX */}
          {section === 'prospects' && (
            <ParentsDirectory
              students={scopedStudents}
              sessions={scopedOverviewSessions}
              whatsAppConfig={whatsAppConfig}
              ownerId={user?.uid || ''}
              teacherId={boundProfileId}
              isCenterAdmin={isCenterAdmin}
              onGoToStudents={() => setSection('students')}
            />
          )}

          {section === 'registrations' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
                <button
                  type="button"
                  onClick={() => setInboxSubTab('registrations')}
                  className={`p-3.5 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                    inboxSubTab === 'registrations'
                      ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                      : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-bold">
                      طلبات تسجيل الطلاب الجدد ({scopedOverviewRegistrations.length})
                    </p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        inboxSubTab === 'registrations' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                      }`}
                    >
                      اعتماد الطلاب القادمين من البوابة وإضافتهم لشيتك
                    </p>
                  </div>
                  {navCount('registrationsPending', pendingRegistrationsCount) > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-[#B91C1C] text-white text-xs font-bold font-mono">
                      {navCount('registrationsPending', pendingRegistrationsCount)} جديد
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setInboxSubTab('support')}
                  className={`p-3.5 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                    inboxSubTab === 'support'
                      ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                      : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-bold">رسائل الدعم والاستفسارات الواردة</p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        inboxSubTab === 'support' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                      }`}
                    >
                      الرد على استفسارات الطلاب وأولياء الأمور
                    </p>
                  </div>
                  {navCount('supportPending', unreadSupportCount) > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-[#B91C1C] text-white text-xs font-bold font-mono">
                      {navCount('supportPending', unreadSupportCount)} جديد
                    </span>
                  )}
                </button>
              </div>

              {inboxSubTab === 'registrations' ? (
                <RegistrationsManager
                  registrations={scopedOverviewRegistrations}
                  students={scopedStudents}
                  studentLinks={scopedLinks}
                  teacherProfiles={mergedTeacherProfiles}
                  scopedTeacher={scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  allowConvertToStudent={!isCenterAdmin}
                  auditActor={auditActor}
                  ownerId={user.uid}
                />
              ) : (
                <SupportInboxManager
                  messages={isCenterAdmin ? supportMessages : scopedSupportMessages}
                  whatsAppConfig={whatsAppConfig}
                />
              )}
            </div>
          )}

          {/* CONSOLIDATED TAB 6: PORTAL CONTENT + HONORS + PAGE TABS + SUBJECT TABS + SURVEYS */}
          {section === 'content' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
                {[
                  {
                    id: 'portal' as const,
                    title: 'المواعيد والملخصات والأوائل',
                    subtitle: `الجداول · الدروس · التكريمات (${scopedHonors.length})`,
                  },
                  {
                    id: 'page_tabs' as const,
                    title: 'تابات وشهور صفحتي',
                    subtitle: 'محتوى كل شهر يظهر لطلابك',
                  },
                  {
                    id: 'subject_tabs' as const,
                    title: 'تبويبات المادة والصور',
                    subtitle: 'بطاقات التعريف والخطط',
                  },
                  {
                    id: 'surveys' as const,
                    title: `الفورم والاستطلاعات (${sheetForms.length})`,
                    subtitle: 'استمارات إلكترونية واختبارات قصيرة',
                  },
                ].map((sub) => {
                  const active = contentHubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setContentHubTab(sub.id)}
                      className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                        active
                          ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                          : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                      }`}
                    >
                      <p className="text-sm font-bold">{sub.title}</p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          active ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                        }`}
                      >
                        {sub.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>

              {contentHubTab === 'portal' && (
                <PortalContentManager
                  activeTab={contentTab}
                  onChangeTab={setContentTab}
                  schedules={scopedOverviewSchedules}
                  accomplishments={scopedAccomplishments}
                  announcements={isCenterAdmin ? announcements : scopedAnnouncements}
                  summaries={scopedSummaries}
                  honors={scopedHonors}
                  scopedTeacher={scopedTeacher}
                  ownerId={user.uid}
                />
              )}

              {contentHubTab === 'page_tabs' && (
                <TeacherPageTabsManager
                  pageTabs={teacherPageTabs.filter((t) => !isSystemConfigTab(t))}
                  teacherProfiles={mergedTeacherProfiles}
                  savedTeacherDocIds={new Set(teacherProfiles.map((p) => p.id))}
                  scopedTeacher={scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  ownerId={user.uid}
                />
              )}

              {contentHubTab === 'subject_tabs' && (
                <SubjectTabsManager
                  tabs={subjectTabs}
                  summaries={scopedSummaries}
                  teacherProfiles={mergedTeacherProfiles}
                  scopedTeacher={scopedTeacher}
                  isCenterAdmin={isCenterAdmin}
                  ownerId={user.uid}
                  onOpenContentTab={(subTab) => {
                    setContentTab(subTab);
                    setContentHubTab('portal');
                  }}
                />
              )}

              {contentHubTab === 'surveys' && (
                <SurveyBuilderManager
                  forms={sheetForms}
                  responses={sheetResponses}
                  scopedTeacher={scopedTeacher}
                  ownerId={user.uid}
                  onPreviewForm={onPreviewForm}
                />
              )}
            </div>
          )}

          {/* SETTINGS -> TEMPLATES SCREEN («القوالب») */}
          {section === 'templates' && (
            <TemplatesSettingsScreen
              templatesDoc={templatesDoc}
              teacherProfiles={mergedTeacherProfiles}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* CONSOLIDATED TAB 7: TEACHERS + APPEARANCE + ACCESS */}
          {section === 'teachers' && (
            <div className="space-y-5">
              {(isCenterAdmin || isPrimaryOwner) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
                  <button
                    type="button"
                    onClick={() => setSettingsSubTab('teachers')}
                    className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                      settingsSubTab === 'teachers'
                        ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                        : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                    }`}
                  >
                    <p className="text-sm font-bold flex items-center gap-2">
                      <GraduationCap className="w-4 h-4" />
                      <span>المعلمون والملفات التعريفية</span>
                    </p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        settingsSubTab === 'teachers' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                      }`}
                    >
                      تعديل بيانات وصور المعلمين بالسنتر
                    </p>
                  </button>

                  {isCenterAdmin && (
                    <button
                      type="button"
                      onClick={() => setSettingsSubTab('appearance')}
                      className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                        settingsSubTab === 'appearance'
                          ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                          : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                      }`}
                    >
                      <p className="text-sm font-bold flex items-center gap-2">
                        <Palette className="w-4 h-4" />
                        <span>تصميم وإظهار البوابة</span>
                      </p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          settingsSubTab === 'appearance' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                        }`}
                      >
                        الألوان والنصوص وإظهار/إخفاء الأقسام
                      </p>
                    </button>
                  )}

                  {isPrimaryOwner && (
                    <button
                      type="button"
                      onClick={() => setSettingsSubTab('access')}
                      className={`p-3.5 rounded-xl border text-right transition-all cursor-pointer ${
                        settingsSubTab === 'access'
                          ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                          : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
                      }`}
                    >
                      <p className="text-sm font-bold flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4" />
                        <span>الصلاحيات والإدارة العليا</span>
                      </p>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          settingsSubTab === 'access' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                        }`}
                      >
                        إضافة وتقييد حسابات المعلمين بالبريد
                      </p>
                    </button>
                  )}
                </div>
              )}

              {(settingsSubTab === 'teachers' || (!isCenterAdmin && !isPrimaryOwner)) && (
                <TeachersRosterManager
                  profiles={teacherProfiles}
                  ownerId={user.uid}
                  scopedTeacherId={isCenterAdmin ? null : effectiveTeacherId}
                />
              )}

              {settingsSubTab === 'appearance' && isCenterAdmin && (
                <AppearanceCustomizer appearance={appearance} ownerId={user.uid} />
              )}

              {settingsSubTab === 'access' && isPrimaryOwner && (
                <AuthorizedTeachersManager
                  teachers={authorizedTeachers}
                  teacherProfiles={mergedTeacherProfiles}
                  passwordConfiguredIds={passwordConfiguredIds}
                  ownerUid={user.uid}
                  currentTopAdminEmail={resolvedTopAdminEmail}
                  onTopAdminTransferred={(newEmail) => {
                    setResolvedTopAdminEmail(newEmail);
                    const matchesNow =
                      Boolean(user?.email) &&
                      user!.email!.trim().toLowerCase() === newEmail.toLowerCase();
                    setIsTopOwner(matchesNow);
                    if (!matchesNow) {
                      setIsAllowlistedTeacher(false);
                    }
                  }}
                  auditActor={auditActor}
                />
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
