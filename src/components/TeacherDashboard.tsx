import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BellRing,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  ExternalLink,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  Palette,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ADMIN_EMAIL,
  auth,
  db,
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
  type Announcement,
  type AuditLogEntry,
  type AuthorizedTeacher,
  type CenterWhatsAppConfig,
  type ClassGroup,
  type ClassSession,
  type FormResponse,
  type Honor,
  type LessonSummary,
  type ParentAlert,
  type PortalRegistration,
  type ScheduleItem,
  type SiteAppearance,
  type Student,
  type StudentRecord,
  type StudentTeacherLink,
  type SubjectTab,
  type SupportMessage,
  type SurveyForm,
  type TeacherPageTab,
  type TeacherProfile,
  type TeacherTask,
} from '../types';
import type { AuditActorContext } from '../utils/auditLog';
import { isSystemConfigTab } from '../utils/methodologyConfig';
import { buildPortalUrl } from '../utils/portalUrls';
import { syncRegistrationsToTeacherSheets } from '../utils/registrationSync';
import { AppearanceCustomizer } from './teacher/AppearanceCustomizer';
import { AuthorizedTeachersManager } from './teacher/AuthorizedTeachersManager';
import { GroupsAndRosterManager } from './teacher/GroupsAndRosterManager';
import { ManualLedger } from './teacher/ManualLedger';
import { ParentAlertsManager } from './teacher/ParentAlertsManager';
import { PortalContentManager, type ContentSubTab } from './teacher/PortalContentManager';
import { RegistrationsManager } from './teacher/RegistrationsManager';
import { SessionTrackerManager } from './teacher/SessionTrackerManager';
import { StudentManager } from './teacher/StudentManager';
import { SubjectTabsManager } from './teacher/SubjectTabsManager';
import { SupportInboxManager } from './teacher/SupportInboxManager';
import { SurveyBuilderManager } from './teacher/SurveyBuilderManager';
import { TeacherOverview } from './teacher/TeacherOverview';
import { TeacherPageTabsManager } from './teacher/TeacherPageTabsManager';
import { TeachersRosterManager, type ScopedTeacherContext } from './teacher/TeachersRosterManager';

type TeacherSection =
  | 'overview'
  | 'teacher_page_tabs'
  | 'subject_tabs'
  | 'support_inbox'
  | 'groups'
  | 'sessions'
  | 'students'
  | 'registrations'
  | 'manual'
  | 'honors'
  | 'parent_alerts'
  | 'teachers'
  | 'content'
  | 'surveys'
  | 'appearance'
  | 'access';

interface TeacherDashboardProps {
  user: User | null;
  authReady: boolean;
  initialSection?: string | null;
  onPreviewForm: (formId: string) => void;
}

const UNLOCKED_SESSION_KEY = 'na_unlocked_teacher_session_v1';

function readStoredUnlockedTeachers(uid?: string): Record<string, string> {
  if (!uid || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(UNLOCKED_SESSION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { uid?: string; unlocked?: Record<string, string> };
    if (parsed?.uid === uid && parsed?.unlocked && typeof parsed.unlocked === 'object') {
      return parsed.unlocked;
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}

function writeStoredUnlockedTeachers(uid: string | undefined, unlocked: Record<string, string>) {
  if (typeof window === 'undefined') return;
  try {
    if (!uid || Object.keys(unlocked).length === 0) {
      window.localStorage.removeItem(UNLOCKED_SESSION_KEY);
    } else {
      window.localStorage.setItem(UNLOCKED_SESSION_KEY, JSON.stringify({ uid, unlocked }));
    }
  } catch {
    // Ignore storage errors
  }
}

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  user,
  authReady,
  initialSection = null,
  onPreviewForm,
}) => {
  const [section, setSection] = useState<TeacherSection>('students');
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
  const [seeding, setSeeding] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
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
  const [groups, setGroups] = useState<ClassGroup[]>([]);
  const [studentLinks, setStudentLinks] = useState<StudentTeacherLink[]>([]);
  const [linksLoaded, setLinksLoaded] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [teacherProfiles, setTeacherProfiles] = useState<TeacherProfile[]>([]);
  const [teacherTasks, setTeacherTasks] = useState<TeacherTask[]>([]);
  const [subjectTabs, setSubjectTabs] = useState<SubjectTab[]>([]);
  const [teacherPageTabs, setTeacherPageTabs] = useState<TeacherPageTab[]>([]);
  const [supportMessages, setSupportMessages] = useState<SupportMessage[]>([]);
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
  const [authorizedTeachers, setAuthorizedTeachers] = useState<AuthorizedTeacher[]>([]);
  const [authRecord, setAuthRecord] = useState<AuthorizedTeacher | null>(null);
  const [isAllowlistedTeacher, setIsAllowlistedTeacher] = useState(false);
  const [isTopOwner, setIsTopOwner] = useState(false);
  const [resolvedTopAdminEmail, setResolvedTopAdminEmail] = useState(ADMIN_EMAIL.toLowerCase());
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [dbSyncError, setDbSyncError] = useState<string | null>(null);
  const [accessCheckNonce, setAccessCheckNonce] = useState(0);

  // Per-teacher profile selection + cross-tab passcode unlock synced per signed-in uid
  const [configuredPasscodeIds, setConfiguredPasscodeIds] = useState<string[]>([]);
  const [passcodeStatusLoaded, setPasscodeStatusLoaded] = useState(false);
  const [activeTeacherId, setActiveTeacherId] = useState<string | null>(null);
  const [unlockedTeacherIds, setUnlockedTeacherIds] = useState<Record<string, string>>(() =>
    readStoredUnlockedTeachers(user?.uid)
  );
  const [showProfilePicker, setShowProfilePicker] = useState(false);
  const [promptTeacherId, setPromptTeacherId] = useState<string | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [verifyingPasscode, setVerifyingPasscode] = useState(false);
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [creatingPasscode, setCreatingPasscode] = useState(false);
  const [createPasscodeError, setCreatePasscodeError] = useState<string | null>(null);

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

  const refreshPasscodeStatus = useCallback(async () => {
    const current = auth.currentUser;
    if (!current || !isAuthorizedTeacher) return;
    try {
      const token = await current.getIdToken();
      const resp = await fetch('/api/teachers/passcode-status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const data = (await resp.json()) as { configuredIds?: string[] };
        setConfiguredPasscodeIds(Array.isArray(data.configuredIds) ? data.configuredIds : []);
      }
    } catch {
      // Ignore transient network hiccup when checking passcode status
    } finally {
      setPasscodeStatusLoaded(true);
    }
  }, [isAuthorizedTeacher]);

  const reportListenerError = useCallback(
    (err: unknown, op: OperationType, path: string) => {
      try {
        handleFirestoreError(err, op, path);
      } catch (formatted) {
        const message =
          formatted instanceof Error ? formatted.message : String(err || 'Firestore error');
        setDbSyncError(
          `تعذر مزامنة البيانات (${path}). تأكد من نشر قواعد Firestore وصلاحيات الحساب. التفاصيل: ${message}`
        );
      }
    },
    []
  );

  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified || !user.email) {
      setIsTopOwner(false);
      setResolvedTopAdminEmail(ADMIN_EMAIL.toLowerCase());
      setIsAllowlistedTeacher(false);
      setAuthRecord(null);
      setActiveTeacherId(null);
      setUnlockedTeacherIds({});
      writeStoredUnlockedTeachers(undefined, {});
      setConfiguredPasscodeIds([]);
      setPasscodeStatusLoaded(false);
      setAccessError(null);
      setDbSyncError(null);
      setCheckingAccess(false);
      return;
    }

    const cachedUnlock = readStoredUnlockedTeachers(user.uid);
    if (Object.keys(cachedUnlock).length > 0) {
      setUnlockedTeacherIds(cachedUnlock);
    }

    let cancelled = false;
    setCheckingAccess(true);
    setPasscodeStatusLoaded(false);
    setAccessError(null);
    setDbSyncError(null);

    const resolveAccess = async () => {
      const normalizedUserEmail = user.email!.trim().toLowerCase();
      let matchedTop = false;
      let activeTopEmail = ADMIN_EMAIL.toLowerCase();
      let topCheckFailure: string | null = null;

      try {
        const topSnap = await getDoc(doc(db, 'center_settings', 'top_admin'));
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
        }
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        // Permission denied is expected when a non-top-admin checks center_settings/top_admin
        matchedTop = false;
        if (code && code !== 'permission-denied') {
          topCheckFailure = `تعذر الاتصال بقاعدة البيانات للتحقق من الصلاحيات (${code}).`;
        }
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
        setCheckingAccess(false);
        return;
      }

      setIsTopOwner(false);
      const teacherDocId = emailToTeacherDocId(normalizedUserEmail);
      try {
        const snap = await getDoc(doc(db, 'authorized_teachers', teacherDocId));
        if (cancelled) return;
        if (snap.exists()) {
          const data = { id: snap.id, ...(snap.data() as Omit<AuthorizedTeacher, 'id'>) };
          setAuthRecord(data);
          setIsAllowlistedTeacher(Boolean(data.isActive === true));
          const hasAdminRole =
            data.accessRole === 'center_admin' || (!data.accessRole && !data.teacherProfileId);
          if (data.isActive && !hasAdminRole && data.teacherProfileId) {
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
        } else {
          setAuthRecord(null);
          setIsAllowlistedTeacher(false);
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
          setAccessError(
            topCheckFailure ||
              (code === 'permission-denied'
                ? 'تم رفض قراءة سجل الصلاحيات من قاعدة البيانات (تأكد من نشر قواعد Firestore وصلاحية الحساب).'
                : `تعذر التحقق من سجل الصلاحيات في قاعدة البيانات${code ? ` (${code})` : ''}.`)
          );
        }
      } finally {
        if (!cancelled) setCheckingAccess(false);
      }
    };

    void resolveAccess();

    return () => {
      cancelled = true;
    };
  }, [authReady, user, accessCheckNonce]);

  useEffect(() => {
    if (authReady && !checkingAccess && isAuthorizedTeacher) {
      void refreshPasscodeStatus();
    }
  }, [authReady, checkingAccess, isAuthorizedTeacher, refreshPasscodeStatus]);

  // Scoped Zero-Trust Firestore listeners: Center Admin reads center-wide; scoped teacher queries strictly by caller teacherId
  useEffect(() => {
    if (!authReady || checkingAccess || !isAuthorizedTeacher) return;
    if (!isCenterAdmin && !boundProfileId) return;

    const studentsQuery = isCenterAdmin
      ? collection(db, 'students')
      : query(collection(db, 'students'), where('assignedTeacherIds', 'array-contains', boundProfileId));

    const byTeacherQuery = (colName: string) =>
      isCenterAdmin
        ? collection(db, colName)
        : query(collection(db, colName), where('teacherId', '==', boundProfileId));

    const unsubs = [
      onSnapshot(
        studentsQuery,
        (snap) => {
          setStudents(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Student, 'id'>) }))
          );
          setStudentsLoaded(true);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'students')
      ),
      onSnapshot(
        byTeacherQuery('student_records'),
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
      onSnapshot(
        byTeacherQuery('parent_alerts'),
        (snap) => {
          setParentAlerts(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ParentAlert, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'parent_alerts')
      ),
      onSnapshot(
        byTeacherQuery('schedules'),
        (snap) => {
          setSchedules(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScheduleItem, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'schedules')
      ),
      onSnapshot(
        byTeacherQuery('accomplishments'),
        (snap) => {
          setAccomplishments(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Accomplishment, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'accomplishments')
      ),
      onSnapshot(
        byTeacherQuery('announcements'),
        (snap) => {
          setAnnouncements(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'announcements')
      ),
      onSnapshot(
        byTeacherQuery('summaries'),
        (snap) => {
          setSummaries(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LessonSummary, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'summaries')
      ),
      onSnapshot(
        byTeacherQuery('honors'),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Honor, 'id'>) }));
          list.sort((a, b) => b.dateLabel.localeCompare(a.dateLabel));
          setHonors(list);
        },
        (err) => reportListenerError(err, OperationType.LIST, 'honors')
      ),
      onSnapshot(
        byTeacherQuery('portal_registrations'),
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
      onSnapshot(
        byTeacherQuery('class_sessions'),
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
      onSnapshot(
        byTeacherQuery('groups_or_classes'),
        (snap) => {
          setGroups(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassGroup, 'id'>) }))
          );
        },
        (err) => reportListenerError(err, OperationType.LIST, 'groups_or_classes')
      ),
      onSnapshot(
        byTeacherQuery('student_teacher'),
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
      onSnapshot(
        byTeacherQuery('teacher_tasks'),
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
      onSnapshot(
        byTeacherQuery('audit_logs'),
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
      onSnapshot(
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
      onSnapshot(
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
      ...(isCenterAdmin
        ? [
            onSnapshot(
              collection(db, 'teacher_profiles'),
              (snap) => {
                const list = snap.docs.map((d) => ({
                  id: d.id,
                  ...(d.data() as Omit<TeacherProfile, 'id'>),
                }));
                list.sort((a, b) => a.displayOrder - b.displayOrder);
                setTeacherProfiles(list);
              },
              (err) => reportListenerError(err, OperationType.LIST, 'teacher_profiles')
            ),
            onSnapshot(
              query(collection(db, 'support_messages'), limit(200)),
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
            onSnapshot(
              query(collection(db, 'forms'), limit(100)),
              (snap) => {
                setForms(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyForm, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'forms')
            ),
            onSnapshot(
              query(collection(db, 'form_responses'), limit(200)),
              (snap) => {
                setResponses(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FormResponse, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'form_responses')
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
              },
              (err) =>
                reportListenerError(
                  err,
                  OperationType.GET,
                  `teacher_profiles/${boundProfileId}`
                )
            ),
            onSnapshot(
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
            onSnapshot(
              query(collection(db, 'forms'), where('teacherId', '==', boundProfileId)),
              (snap) => {
                setForms(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyForm, 'id'>) }))
                );
              },
              (err) => reportListenerError(err, OperationType.LIST, 'forms')
            ),
            onSnapshot(
              query(collection(db, 'form_responses'), where('teacherId', '==', boundProfileId)),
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
        onSnapshot(
          collection(db, 'authorized_teachers'),
          (snap) => {
            setAuthorizedTeachers(
              snap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<AuthorizedTeacher, 'id'>),
              }))
            );
          },
          (err) => reportListenerError(err, OperationType.LIST, 'authorized_teachers')
        )
      );
    }

    return () => {
      setStudentsLoaded(false);
      setLinksLoaded(false);
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, checkingAccess, isAuthorizedTeacher, isPrimaryOwner, isCenterAdmin, boundProfileId, reportListenerError, accessCheckNonce]);

  const handleLogin = async () => {
    setAuthError(null);
    setUnauthorizedHost(null);
    setCopiedHost(false);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(
          'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية. يرجى الضغط مجدداً والسماح بفتح النوافذ المنبثقة (Popups) في المتصفح.'
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'قام المتصفح بحظر نافذة تسجيل الدخول المنبثقة. يرجى السماح بالنوافذ المنبثقة لهذا الموقع ثم المحاولة مرة أخرى.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
        setUnauthorizedHost(currentHost || null);
        setAuthError(
          'هذا النطاق غير مضاف (أو مضاف بحرف مختلف) في قائمة النطاقات المصرح بها داخل إعدادات Firebase Authentication للمشروع الحالي.'
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError(
          'تعذر الوصول إلى خادم التحقق من حساب جوجل (Firebase Auth). إذا كان المتصفح يحجب النوافذ المنبثقة أو الإضافات تمنع الاتصال بجوجل، يرجى تعطيل مانع الإعلانات والمحاولة مرة أخرى.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'تسجيل الدخول بحساب جوجل غير مفعّل في مشروع Firebase الحالي.'
        );
      } else {
        setAuthError(
          `تعذر إتمام تسجيل الدخول بحساب جوجل${code ? ` (${code})` : ''}. يرجى المحاولة مرة أخرى.`
        );
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleLogout = async () => {
    setActiveTeacherId(null);
    setUnlockedTeacherIds({});
    writeStoredUnlockedTeachers(undefined, {});
    setConfiguredPasscodeIds([]);
    setPasscodeStatusLoaded(false);
    setPromptTeacherId(null);
    setPasscodeInput('');
    setNewPasscode('');
    setConfirmPasscode('');
    setPasscodeError(null);
    setCreatePasscodeError(null);
    await signOut(auth);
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

  // Automatically route new portal registrations straight into the logged-in teacher's dedicated sheet (idempotent)
  useEffect(() => {
    if (!user || !authReady || checkingAccess || !isAuthorizedTeacher) return;
    if (isCenterAdmin) return;
    if (!studentsLoaded || !linksLoaded) return;
    if (!boundProfileId || !unlockedTeacherIds[boundProfileId]) return;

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
    isCenterAdmin,
    boundProfileId,
    unlockedTeacherIds,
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
    setPasscodeError(null);
    if (!profileId) {
      setActiveTeacherId(null);
      setPromptTeacherId(null);
      setShowProfilePicker(false);
      setSection('overview');
      return;
    }

    setActiveTeacherId(profileId);
    setSelectedSheetTeacherId(profileId);
    setShowProfilePicker(false);
    setPromptTeacherId(null);
    setSection(targetSection);
  };

  const handleVerifyProfilePasscode = async (e: React.FormEvent, targetId: string) => {
    e.preventDefault();
    if (!user || !passcodeInput.trim()) return;
    setVerifyingPasscode(true);
    setPasscodeError(null);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/teachers/verify-passcode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          teacherId: targetId,
          password: passcodeInput.trim(),
        }),
      });
      const data = (await resp.json()) as { token?: string; error?: string };
      if (!resp.ok || !data.token) {
        setPasscodeError(data.error || 'كلمة المرور غير صحيحة.');
        return;
      }
      setUnlockedTeacherIds((prev) => {
        const next = { ...prev, [targetId]: data.token! };
        writeStoredUnlockedTeachers(user?.uid, next);
        return next;
      });
      setActiveTeacherId(targetId);
      setPromptTeacherId(null);
      setPasscodeInput('');
      if (section === 'access' || section === 'appearance' || section === 'surveys') {
        setSection('overview');
      }
    } catch {
      setPasscodeError('تعذر التحقق من كلمة المرور حالياً.');
    } finally {
      setVerifyingPasscode(false);
    }
  };

  const handleCreateInitialPasscode = async (e: React.FormEvent, targetId: string) => {
    e.preventDefault();
    if (!user) return;
    const trimmed = newPasscode.trim();
    if (trimmed.length < 4) {
      setCreatePasscodeError('يجب أن تتكون كلمة المرور من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    if (trimmed !== confirmPasscode.trim()) {
      setCreatePasscodeError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setCreatingPasscode(true);
    setCreatePasscodeError(null);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/teachers/set-passcode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          teacherId: targetId,
          password: trimmed,
        }),
      });
      const data = (await resp.json()) as {
        token?: string;
        configuredIds?: string[];
        error?: string;
      };
      if (!resp.ok || !data.token) {
        setCreatePasscodeError(data.error || 'تعذر حفظ كلمة المرور.');
        return;
      }
      if (Array.isArray(data.configuredIds)) {
        setConfiguredPasscodeIds(data.configuredIds);
      } else {
        setConfiguredPasscodeIds((prev) => Array.from(new Set([...prev, targetId])));
      }
      setUnlockedTeacherIds((prev) => {
        const next = { ...prev, [targetId]: data.token! };
        writeStoredUnlockedTeachers(user?.uid, next);
        return next;
      });
      setActiveTeacherId(targetId);
      setNewPasscode('');
      setConfirmPasscode('');
    } catch {
      setCreatePasscodeError('تعذر الاتصال بالخادم لحفظ كلمة المرور.');
    } finally {
      setCreatingPasscode(false);
    }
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

  if (
    !authReady ||
    checkingAccess ||
    (isAuthorizedTeacher && !isCenterAdmin && boundProfileId && !passcodeStatusLoaded)
  ) {
    return (
      <div className="max-w-7xl mx-auto px-6 py-20 text-center">
        <div className="w-10 h-10 border-2 border-[#0B3B32] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="mt-4 text-sm text-[#4A5568]">جاري التحقق من صلاحية المعلم وكلمة المرور...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-8 sm:p-10 text-center space-y-6">
          <div className="w-14 h-14 mx-auto rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center">
            <LogIn className="w-7 h-7" />
          </div>
          <div>
            <p className="text-xs font-medium text-[#8A641E] mb-1">لوحة إدارة سنتر نيو أكاديمي</p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1E2E]">
              تسجيل دخول المعلم
            </h1>
            <p className="mt-3 text-sm text-[#4A5568] leading-relaxed">
              لإضافة وتعديل الطلاب والدرجات والمصاريف وجدول الحصص ومتابعة مجموعاتك، يرجى تسجيل الدخول بحساب المعلم المعتمد.
            </p>
          </div>
          {authError && (
            <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] space-y-2.5 text-right">
              <p className="leading-relaxed">{authError}</p>
              {unauthorizedHost && (
                <div className="space-y-2">
                  <div className="bg-white border border-[#FECACA] rounded-lg p-2.5 flex items-center justify-between gap-2">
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
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7F1D1D]">
                    <span>
                      المشروع النشط:{' '}
                      <code dir="ltr" className="font-mono font-semibold">
                        {auth.app.options.projectId || 'unknown'}
                      </code>
                    </span>
                    <div className="flex items-center gap-2">
                      {auth.app.options.projectId && (
                        <a
                          href={`https://console.firebase.google.com/project/${auth.app.options.projectId}/authentication/settings`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded bg-[#0B3B32] text-white font-semibold hover:bg-[#134E42]"
                        >
                          فتح إعدادات النطاقات
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="px-2.5 py-1 rounded border border-[#FECACA] bg-white text-[#991B1B] font-semibold hover:bg-[#FEF2F2] cursor-pointer"
                      >
                        تحديث الصفحة
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={handleLogin}
            disabled={signingIn}
            className="w-full py-3 px-6 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
          >
            {signingIn ? 'جاري فتح نافذة تسجيل الدخول...' : 'تسجيل الدخول عبر Google'}
          </button>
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
              <span className="font-mono text-[#0F1E2E]">{user.email}</span> غير مؤكد بعد في Firebase Authentication. يرجى تفعيل البريد أو تسجيل الدخول بحساب Google موثق.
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

  if (!isAuthorizedTeacher) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#FECACA] rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              {accessError ? 'تعذر التحقق من صلاحيات الحساب' : 'الحساب غير مصرح له بإدارة السنتر'}
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              أنت مسجل حالياً بالبريد الإلكتروني{' '}
              <span className="font-mono text-[#0F1E2E]">{user.email}</span>.{' '}
              {accessError
                ? accessError
                : 'إدارة نيو أكاديمي مقصورة على الحسابات المعتمدة لحماية بيانات الطلاب وأولياء الأمور.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setAccessCheckNonce((n) => n + 1)}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              <span>إعادة التحقق</span>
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
    );
  }

  // Mandatory Step-2 Gate: Scoped subject teachers must set (first login) or verify their personal profile passcode after Gmail auth
  if (!isCenterAdmin && boundProfileId && !unlockedTeacherIds[boundProfileId]) {
    const boundProfile = mergedTeacherProfiles.find((p) => p.id === boundProfileId);
    const hasConfiguredPasscode = configuredPasscodeIds.includes(boundProfileId);
    const displayTeacherName =
      boundProfile?.name || authRecord?.assignedTeacherName || authRecord?.displayName || 'المعلم';
    const displaySubject = boundProfile?.subject || authRecord?.assignedSubject || 'مادتك الدراسية';

    return (
      <div className="max-w-md mx-auto px-6 py-16">
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-8 space-y-6 shadow-sm">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center">
              <KeyRound className="w-7 h-7" />
            </div>
            <p className="text-xs font-semibold text-[#8A641E]">
              {hasConfiguredPasscode
                ? 'الخطوة 2 · التحقق من كلمة مرور الصفحة'
                : 'الخطوة 2 · إعداد كلمة مرور خاصة لأول دخول'}
            </p>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              {displayTeacherName}
            </h2>
            <p className="text-xs text-[#4A5568]">
              مادة: <strong className="text-[#0B3B32]">{displaySubject}</strong> · مسجل عبر{' '}
              <span className="font-mono text-[#0F1E2E]">{user.email}</span>
            </p>
          </div>

          {!hasConfiguredPasscode ? (
            <form
              onSubmit={(e) => handleCreateInitialPasscode(e, boundProfileId)}
              className="space-y-4"
            >
              <div className="p-3 rounded-lg bg-[#FAF5EB] border border-[#9E7221]/30 text-xs text-[#4A5568] leading-relaxed">
                أنشئ كلمة مرور شخصية (4 أحرف أو أرقام على الأقل) لحماية صفحتك وطلابك. ستستخدمها في كل مرة بعد دخولك بالبريد الإلكتروني.
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  كلمة المرور الجديدة *
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  autoFocus
                  value={newPasscode}
                  onChange={(e) => setNewPasscode(e.target.value)}
                  placeholder="أدخل كلمة مرور من 4 خانات فأكثر..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  تأكيد كلمة المرور *
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="أعد كتابة كلمة المرور..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>
              {createPasscodeError && (
                <div className="p-2.5 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">
                  {createPasscodeError}
                </div>
              )}
              <button
                type="submit"
                disabled={creatingPasscode}
                className="w-full py-2.5 px-5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
              >
                {creatingPasscode ? 'جاري حفظ كلمة المرور...' : 'حفظ كلمة المرور ودخول صفحتي'}
              </button>
            </form>
          ) : (
            <form
              onSubmit={(e) => handleVerifyProfilePasscode(e, boundProfileId)}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  أدخل كلمة مرور صفحتك *
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="كلمة مرور ملف المعلم..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>
              {passcodeError && (
                <div className="p-2.5 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">
                  {passcodeError}
                </div>
              )}
              <button
                type="submit"
                disabled={verifyingPasscode}
                className="w-full py-2.5 px-5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
              >
                {verifyingPasscode ? 'جاري التحقق...' : 'فتح صفحتي ومادتي'}
              </button>
            </form>
          )}

          <div className="pt-3 border-t border-[#E5E0D5] flex items-center justify-between text-xs text-[#64748B]">
            <span>تفتح هذه الخطوة مادتك ومجموعاتك فقط</span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 text-[#B91C1C] font-semibold hover:underline cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Passcode prompt target when a Center Admin switches into a passcode-protected preview profile
  const promptTargetProfile = promptTeacherId
    ? mergedTeacherProfiles.find((p) => p.id === promptTeacherId) || null
    : null;

  const pendingParentAlertsCount = scopedAlerts.filter((a) => a.status === 'جديد').length;
  const unreadSupportCount = scopedSupportMessages.filter((m) => m.status === 'جديد').length;
  const pendingRegistrationsCount = scopedOverviewRegistrations.filter(
    (r) => r.status === 'جديد'
  ).length;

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

  type NavItem = {
    id: TeacherSection;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
    badgeCount?: number;
  };

  const navGroups: { groupId: string; groupTitle: string; items: NavItem[] }[] = isCenterAdmin
    ? [
        {
          groupId: 'admin_core',
          groupTitle: '01. الإدارة العامة والتقارير الشهرية',
          items: [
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
          ],
        },
        {
          groupId: 'daily',
          groupTitle: '02. الشيتات والحصص والغياب',
          items: [
            {
              id: 'students',
              label: `شيتات المعلمين والطلاب (${students.length})`,
              subtitle: 'الشهور والتقارير الشهرية التلقائية',
              icon: <Users className="w-5 h-5" />,
            },
            {
              id: 'sessions',
              label: `سجل الحصص والغياب والمعايير (${sessions.length})`,
              subtitle: 'متابعة الحضور والدرجات والتنبيهات الفورية',
              icon: <ClipboardCheck className="w-5 h-5" />,
            },
            {
              id: 'parent_alerts',
              label: 'تنبيهات ولي الأمر والتقارير الآلية',
              subtitle: 'إشعارات الغياب والمعايير والتقارير الشهرية',
              icon: <BellRing className="w-5 h-5" />,
              badgeCount: pendingParentAlertsCount,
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
              subtitle: `طلبات واردة (${registrations.length}) · الدعم`,
              icon: <UserPlus className="w-5 h-5" />,
              badgeCount: pendingRegistrationsCount + unreadSupportCount,
            },
            {
              id: 'content',
              label: 'محتوى البوابة والأوائل والفورم',
              subtitle: `المواعيد · حاجات تهمك · الأوائل (${honors.length})`,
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
              label: `الحصص والغياب والامتحانات (${scopedOverviewSessions.length})`,
              subtitle: 'رصد الغياب · معايير التنبيه الفوري · الدرجات',
              icon: <ClipboardCheck className="w-5 h-5" />,
            },
          ],
        },
        {
          groupId: 'step_alerts',
          groupTitle: '03. تنبيهات ولي الأمر الفورية والآلية',
          items: [
            {
              id: 'parent_alerts',
              label: 'تنبيهات ولي الأمر والغياب',
              subtitle: 'إرسال فوري بالواتساب · تقارير الشهر التلقائية',
              icon: <BellRing className="w-5 h-5" />,
              badgeCount: pendingParentAlertsCount,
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
              subtitle: `إحصائياتك البصرية · ${scopedGroups.length} مجموعة · المالية`,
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
              subtitle: `تسجيل الطلاب الجدد (${scopedOverviewRegistrations.length}) · الدعم`,
              icon: <UserPlus className="w-5 h-5" />,
              badgeCount: pendingRegistrationsCount + unreadSupportCount,
            },
            {
              id: 'content',
              label: 'محتوى البوابة والأوائل والفورم',
              subtitle: `المواعيد · الأوائل (${scopedHonors.length}) · التابات · الفورم`,
              icon: <BookOpen className="w-5 h-5" />,
            },
            {
              id: 'teachers',
              label: 'ملفي وكلمة المرور',
              subtitle: 'بيانات المعلم وكلمة مرور الصفحة',
              icon: <GraduationCap className="w-5 h-5" />,
            },
          ],
        },
      ];

  const isEmptyCenter =
    isCenterAdmin &&
    teacherProfiles.length === 0 &&
    schedules.length === 0 &&
    announcements.length === 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Passcode Prompt Modal for switching into a password-protected Teacher Profile */}
      {isCenterAdmin && promptTargetProfile && (
        <div className="fixed inset-0 z-50 bg-[#0F1E2E]/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => handleVerifyProfilePasscode(e, promptTargetProfile.id)}
            className="bg-white border border-[#E5E0D5] rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#E5E0D5]">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#8A641E]" />
                <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                  دخول ملف المعلم
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPromptTeacherId(null);
                  setPasscodeError(null);
                }}
                className="text-[#64748B] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-[#4A5568]">
              أدخل كلمة المرور الخاصة بـ{' '}
              <span className="font-bold text-[#0F1E2E]">{promptTargetProfile.name}</span> (مادة:{' '}
              {promptTargetProfile.subject})
            </p>
            <input
              type="password"
              required
              autoFocus
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder="كلمة مرور ملف المعلم..."
              className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
            />
            {passcodeError && (
              <div className="p-2.5 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">
                {passcodeError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPromptTeacherId(null)}
                className="px-4 py-2 border border-[#D8D1C4] text-xs rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={verifyingPasscode}
                className="px-5 py-2 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {verifyingPasscode ? 'تحقق...' : 'فتح الملف'}
              </button>
            </div>
          </form>
        </div>
      )}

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
                const hasPass = configuredPasscodeIds.includes(tp.id);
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
                    <span className="text-[11px] font-semibold text-[#4A5568] inline-flex items-center gap-1 shrink-0">
                      {hasPass ? <Lock className="w-3.5 h-3.5 text-[#0D6E52]" /> : null}
                      <span>{hasPass ? 'باسورد' : 'دخول'}</span>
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
                    <div className="flex lg:flex-col gap-2 overflow-x-auto pb-1 lg:pb-0">
                      {group.items.map((item) => {
                        const active = section === item.id;
                        const hasBadge = (item.badgeCount ?? 0) > 0;
                        return (
                          <div
                            key={item.id}
                            className={`w-full min-w-[245px] lg:min-w-0 flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-all shrink-0 ${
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
                                setSection(item.id);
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
                              <div className="min-w-0">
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
          {dbSyncError && (
            <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <ShieldAlert className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                <p className="leading-relaxed break-words">{dbSyncError}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setDbSyncError(null);
                    setAccessCheckNonce((n) => n + 1);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#B91C1C] text-white font-semibold cursor-pointer"
                >
                  إعادة المزامنة
                </button>
                <button
                  type="button"
                  onClick={() => setDbSyncError(null)}
                  className="p-1 text-[#991B1B] hover:bg-[#FEE2E2] rounded-lg cursor-pointer"
                  aria-label="إغلاق التنبيه"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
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
          {section === 'students' && (
            <StudentManager
              students={isCenterAdmin ? students : scopedStudents}
              records={isCenterAdmin ? records : scopedRecords}
              sessions={isCenterAdmin ? sessions : scopedOverviewSessions}
              groups={isCenterAdmin ? groups : scopedGroups}
              studentLinks={isCenterAdmin ? studentLinks : scopedLinks}
              registrations={isCenterAdmin ? registrations : scopedOverviewRegistrations}
              parentAlerts={isCenterAdmin ? parentAlerts : scopedAlerts}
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
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {/* CONSOLIDATED TAB 3: PARENT ALERTS <-> LIVE ABSENCE LINK */}
          {section === 'parent_alerts' && (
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
                />
              )}

              {overviewSubTab === 'manual' && (
                <ManualLedger
                  students={scopedStudents}
                  records={scopedRecords}
                  scopedTeacher={scopedTeacher}
                  auditActor={auditActor}
                  ownerId={user.uid}
                />
              )}
            </div>
          )}

          {/* CONSOLIDATED TAB 5: REGISTRATIONS + SUPPORT INBOX */}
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
                  {pendingRegistrationsCount > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-[#B91C1C] text-white text-xs font-bold font-mono">
                      {pendingRegistrationsCount} جديد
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
                  {unreadSupportCount > 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-[#B91C1C] text-white text-xs font-bold font-mono">
                      {unreadSupportCount} جديد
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
                      <span>المعلمون وكلمات المرور</span>
                    </p>
                    <p
                      className={`text-[11px] mt-0.5 ${
                        settingsSubTab === 'teachers' ? 'text-[#E2E8F0]' : 'text-[#64748B]'
                      }`}
                    >
                      تعديل بيانات المعلمين وأكواد الدخول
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
                  isPrimaryOwner={isCenterAdmin}
                  scopedTeacherId={isCenterAdmin ? null : effectiveTeacherId}
                  configuredPasscodeIds={configuredPasscodeIds}
                  onRefreshPasscodes={() => void refreshPasscodeStatus()}
                />
              )}

              {settingsSubTab === 'appearance' && isCenterAdmin && (
                <AppearanceCustomizer appearance={appearance} ownerId={user.uid} />
              )}

              {settingsSubTab === 'access' && isPrimaryOwner && (
                <AuthorizedTeachersManager
                  teachers={authorizedTeachers}
                  teacherProfiles={mergedTeacherProfiles}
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
