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
  Award,
  BellRing,
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  FilePlus2,
  GraduationCap,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  MessageSquare,
  Palette,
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
  onPreviewForm: (formId: string) => void;
}

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  user,
  authReady,
  onPreviewForm,
}) => {
  const [section, setSection] = useState<TeacherSection>('students');
  const [contentTab, setContentTab] = useState<ContentSubTab>('announcements');
  const [authError, setAuthError] = useState<string | null>(null);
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
  } | null>(null);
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

  // Per-teacher profile selection + memory-only passcode unlock
  const [configuredPasscodeIds, setConfiguredPasscodeIds] = useState<string[]>([]);
  const [passcodeStatusLoaded, setPasscodeStatusLoaded] = useState(false);
  const [activeTeacherId, setActiveTeacherId] = useState<string | null>(null);
  const [unlockedTeacherIds, setUnlockedTeacherIds] = useState<Record<string, string>>({});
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

  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified || !user.email) {
      setIsTopOwner(false);
      setResolvedTopAdminEmail(ADMIN_EMAIL.toLowerCase());
      setIsAllowlistedTeacher(false);
      setAuthRecord(null);
      setActiveTeacherId(null);
      setUnlockedTeacherIds({});
      setConfiguredPasscodeIds([]);
      setPasscodeStatusLoaded(false);
      setCheckingAccess(false);
      return;
    }

    let cancelled = false;
    setCheckingAccess(true);
    setPasscodeStatusLoaded(false);

    const resolveAccess = async () => {
      const normalizedUserEmail = user.email!.trim().toLowerCase();
      let matchedTop = false;
      let activeTopEmail = ADMIN_EMAIL.toLowerCase();

      try {
        const topSnap = await getDoc(doc(db, 'center_settings', 'top_admin'));
        if (topSnap.exists()) {
          const stored = String(topSnap.data().topAdminEmail || '').trim().toLowerCase();
          if (stored) {
            activeTopEmail = stored;
            matchedTop = normalizedUserEmail === stored;
          } else {
            matchedTop = isBootstrapAdminEmail(normalizedUserEmail);
          }
        } else {
          matchedTop = isBootstrapAdminEmail(normalizedUserEmail);
        }
      } catch {
        // Permission denied means user is not the designated Top Admin
        matchedTop = false;
      }

      if (cancelled) return;
      if (matchedTop) {
        const defaultSheetId = DEFAULT_TEACHER_PROFILES[0]?.id || 'tch_mohammed_sobhy';
        setResolvedTopAdminEmail(activeTopEmail);
        setIsTopOwner(true);
        setIsAllowlistedTeacher(true);
        setAuthRecord(null);
        setActiveTeacherId((prev) => prev || defaultSheetId);
        setSelectedSheetTeacherId((prev) => prev || defaultSheetId);
        setSection('students');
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
            setSection('students');
          } else {
            const defaultSheetId = DEFAULT_TEACHER_PROFILES[0]?.id || 'tch_mohammed_sobhy';
            setActiveTeacherId((prev) => prev || defaultSheetId);
            setSelectedSheetTeacherId((prev) => prev || defaultSheetId);
            setSection('students');
          }
        } else {
          setAuthRecord(null);
          setIsAllowlistedTeacher(false);
        }
      } catch {
        if (!cancelled) {
          setAuthRecord(null);
          setIsAllowlistedTeacher(false);
        }
      } finally {
        if (!cancelled) setCheckingAccess(false);
      }
    };

    void resolveAccess();

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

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
        (err) => handleFirestoreError(err, OperationType.LIST, 'students')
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
        (err) => handleFirestoreError(err, OperationType.LIST, 'student_records')
      ),
      onSnapshot(
        byTeacherQuery('parent_alerts'),
        (snap) => {
          setParentAlerts(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ParentAlert, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'parent_alerts')
      ),
      onSnapshot(
        byTeacherQuery('schedules'),
        (snap) => {
          setSchedules(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScheduleItem, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'schedules')
      ),
      onSnapshot(
        byTeacherQuery('accomplishments'),
        (snap) => {
          setAccomplishments(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Accomplishment, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'accomplishments')
      ),
      onSnapshot(
        byTeacherQuery('announcements'),
        (snap) => {
          setAnnouncements(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Announcement, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'announcements')
      ),
      onSnapshot(
        byTeacherQuery('summaries'),
        (snap) => {
          setSummaries(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LessonSummary, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'summaries')
      ),
      onSnapshot(
        byTeacherQuery('honors'),
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Honor, 'id'>) }));
          list.sort((a, b) => b.dateLabel.localeCompare(a.dateLabel));
          setHonors(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'honors')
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
        (err) => handleFirestoreError(err, OperationType.LIST, 'portal_registrations')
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
        (err) => handleFirestoreError(err, OperationType.LIST, 'class_sessions')
      ),
      onSnapshot(
        byTeacherQuery('groups_or_classes'),
        (snap) => {
          setGroups(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassGroup, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'groups_or_classes')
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
        (err) => handleFirestoreError(err, OperationType.LIST, 'student_teacher')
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
        (err) => handleFirestoreError(err, OperationType.LIST, 'teacher_tasks')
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
        (err) => handleFirestoreError(err, OperationType.LIST, 'audit_logs')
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
        (err) => handleFirestoreError(err, OperationType.LIST, 'subject_tabs')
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
        (err) => handleFirestoreError(err, OperationType.LIST, 'teacher_page_tabs')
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
        (err) => handleFirestoreError(err, OperationType.GET, 'site_settings/portal_appearance')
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
        (err) => handleFirestoreError(err, OperationType.GET, 'center_settings/whatsapp')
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
              (err) => handleFirestoreError(err, OperationType.LIST, 'teacher_profiles')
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
              (err) => handleFirestoreError(err, OperationType.LIST, 'support_messages')
            ),
            onSnapshot(
              query(collection(db, 'forms'), limit(100)),
              (snap) => {
                setForms(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyForm, 'id'>) }))
                );
              },
              (err) => handleFirestoreError(err, OperationType.LIST, 'forms')
            ),
            onSnapshot(
              query(collection(db, 'form_responses'), limit(200)),
              (snap) => {
                setResponses(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FormResponse, 'id'>) }))
                );
              },
              (err) => handleFirestoreError(err, OperationType.LIST, 'form_responses')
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
                handleFirestoreError(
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
              (err) => handleFirestoreError(err, OperationType.LIST, 'support_messages')
            ),
            onSnapshot(
              query(collection(db, 'forms'), where('teacherId', '==', boundProfileId)),
              (snap) => {
                setForms(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SurveyForm, 'id'>) }))
                );
              },
              (err) => handleFirestoreError(err, OperationType.LIST, 'forms')
            ),
            onSnapshot(
              query(collection(db, 'form_responses'), where('teacherId', '==', boundProfileId)),
              (snap) => {
                setResponses(
                  snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FormResponse, 'id'>) }))
                );
              },
              (err) => handleFirestoreError(err, OperationType.LIST, 'form_responses')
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
          (err) => handleFirestoreError(err, OperationType.LIST, 'authorized_teachers')
        )
      );
    }

    return () => {
      setStudentsLoaded(false);
      setLinksLoaded(false);
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, checkingAccess, isAuthorizedTeacher, isPrimaryOwner, isCenterAdmin, boundProfileId]);

  const handleLogin = async () => {
    setAuthError(null);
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
        setAuthError(
          `هذا النطاق (${typeof window !== 'undefined' ? window.location.hostname : ''}) غير مضاف في قائمة النطاقات المصرح بها داخل إعدادات Firebase Authentication.`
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

  const effectiveTeacherId = !isCenterAdmin
    ? boundProfileId
    : activeTeacherId || selectedSheetTeacherId || mergedTeacherProfiles[0]?.id || null;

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
      setUnlockedTeacherIds((prev) => ({ ...prev, [targetId]: data.token! }));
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
      setUnlockedTeacherIds((prev) => ({ ...prev, [targetId]: data.token! }));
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
      handleFirestoreError(err, OperationType.WRITE, 'batch_seed');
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
            <div className="p-3 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">{authError}</div>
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

  if (!isAuthorizedTeacher) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#FECACA] rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
              الحساب غير مصرح له بإدارة السنتر
            </h2>
            <p className="mt-2 text-sm text-[#4A5568] leading-relaxed">
              أنت مسجل حالياً بالبريد الإلكتروني{' '}
              <span className="font-mono text-[#0F1E2E]">{user.email}</span>. إدارة نيو أكاديمي مقصورة على الحسابات المعتمدة لحماية بيانات الطلاب وأولياء الأمور.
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

  const navItems: {
    id: TeacherSection;
    label: string;
    icon: React.ReactNode;
    badgeCount?: number;
  }[] = [
    {
      id: 'students',
      label: `شيت الطلاب والسنوات والشهور (${scopedStudents.length})`,
      icon: <Users className="w-4 h-4" />,
    },
    {
      id: 'sessions',
      label: `الحصص والامتحان والغياب (${scopedOverviewSessions.length})`,
      icon: <ClipboardCheck className="w-4 h-4" />,
    },
    {
      id: 'parent_alerts',
      label: 'التقارير وتنبيهات الواتساب',
      icon: <BellRing className="w-4 h-4" />,
      badgeCount: pendingParentAlertsCount,
    },
    {
      id: 'manual',
      label: `المصاريف والدرجات (${scopedRecords.length})`,
      icon: <FilePlus2 className="w-4 h-4" />,
    },
    {
      id: 'groups',
      label: `المجموعات والربط (${scopedGroups.length})`,
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'overview',
      label: isCenterAdmin ? 'إدارة السنتر والتقارير العامة' : 'مسار العمل والبحث بالكود',
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      id: 'surveys',
      label: `الفورم والاستطلاعات (${sheetForms.length})`,
      icon: <ClipboardList className="w-4 h-4" />,
    },
    {
      id: 'teacher_page_tabs',
      label: 'تابات وشهور صفحتي',
      icon: <Layers className="w-4 h-4" />,
    },
    {
      id: 'subject_tabs',
      label: 'تبويبات المادة والخطط والصور',
      icon: <BookOpen className="w-4 h-4" />,
    },
    {
      id: 'content',
      label: isCenterAdmin ? 'المواعيد والملخصات وحاجات تهمك' : 'المواعيد والملخصات والإنجازات',
      icon: <BookOpen className="w-4 h-4" />,
    },
    {
      id: 'honors',
      label: `أوائل الطلاب والتكريمات (${scopedHonors.length})`,
      icon: <Award className="w-4 h-4" />,
    },
    {
      id: 'support_inbox',
      label: 'رسائل الدعم الواردة',
      icon: <MessageSquare className="w-4 h-4" />,
      badgeCount: unreadSupportCount,
    },
    {
      id: 'registrations',
      label: `طلبات التسجيل (${scopedOverviewRegistrations.length})`,
      icon: <UserPlus className="w-4 h-4" />,
    },
    {
      id: 'teachers',
      label: isCenterAdmin ? 'إدارة المعلمين وكلمات المرور' : 'ملفي وكلمة المرور',
      icon: <GraduationCap className="w-4 h-4" />,
    },
    ...(isCenterAdmin
      ? [
          {
            id: 'appearance' as TeacherSection,
            label: 'تصميم وإظهار/إخفاء الأقسام',
            icon: <Palette className="w-4 h-4" />,
          },
        ]
      : []),
    ...(isPrimaryOwner
      ? [
          {
            id: 'access' as TeacherSection,
            label: 'صلاحيات المعلمين والإدارة العليا',
            icon: <ShieldCheck className="w-4 h-4" />,
          },
        ]
      : []),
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

      <div className="flex flex-col lg:flex-row gap-8 items-start">
        {/* Sidebar Navigation */}
        <aside className="w-full lg:w-64 shrink-0 bg-white border border-[#E5E0D5] rounded-xl p-4 space-y-2">
          <div className="px-3 pb-3 mb-2 border-b border-[#E5E0D5] space-y-2">
            <div>
              <p className="text-xs text-[#8A641E] font-medium">
                {isCenterAdmin ? 'إدارة المنصة العامة (إحصائيات وتصميم)' : 'حساب المعلم الخاص (معزول)'}
              </p>
              <p className="text-sm font-bold text-[#0F1E2E] truncate mt-0.5">
                {user.displayName || user.email}
              </p>
            </div>

            {scopedTeacher ? (
              <div className="p-2.5 bg-[#FAF5EB] border border-[#9E7221]/40 rounded-lg space-y-1">
                <p className="text-[11px] text-[#8A641E] font-semibold">صفحتي وشيتي</p>
                <p className="text-xs font-bold text-[#0F1E2E]">{scopedTeacher.name}</p>
                <p className="text-[11px] text-[#4A5568]">مادة: {scopedTeacher.subject}</p>
              </div>
            ) : (
              <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
                <p className="text-[11px] font-semibold text-[#0B3B32]">صلاحيات الإدارة العليا</p>
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  الإجماليات والتصميم وحاجات تهمك وصلاحيات المعلمين (بيانات الطلاب والدعم خاصة بكل معلم).
                </p>
              </div>
            )}
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {navItems.map((item) => {
              const active = section === item.id;
              const hasBadge = (item.badgeCount ?? 0) > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#0B3B32] text-white'
                      : 'text-[#334155] hover:bg-[#FAF8F5] hover:text-[#0F1E2E]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {hasBadge && (
                    <span
                      className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full font-mono text-[11px] font-bold tabular-nums ${
                        active
                          ? 'bg-[#F5D08A] text-[#0B3B32]'
                          : 'bg-[#B91C1C] text-white'
                      }`}
                      title={`${item.badgeCount} تنبيه بانتظار الإرسال`}
                    >
                      {item.badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="pt-3 mt-2 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace Content */}
        <main className="flex-1 min-w-0 w-full space-y-4">
          {isCenterAdmin && mergedTeacherProfiles.length > 0 && (
            <div className="bg-[#0B3B32] text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <GraduationCap className="w-4 h-4 text-[#F5D08A] shrink-0" />
                <span>
                  الشيت النشط:{' '}
                  <strong className="text-[#F5D08A]">
                    {scopedTeacher ? `${scopedTeacher.name} (${scopedTeacher.subject})` : 'الإدارة العامة'}
                  </strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {mergedTeacherProfiles.map((tp) => {
                  const activeSheet = effectiveTeacherId === tp.id;
                  return (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() => {
                        setActiveTeacherId(tp.id);
                        setSelectedSheetTeacherId(tp.id);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        activeSheet
                          ? 'bg-[#F5D08A] text-[#0B3B32]'
                          : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                    >
                      {tp.name}
                    </button>
                  );
                })}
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

          {section === 'overview' && (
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
              isEmptyCenter={isEmptyCenter}
              seeding={seeding}
              onSeedData={seedInitialData}
              onNavigate={(target, tab) => {
                if (tab) setContentTab(tab);
                setSection(target);
              }}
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

          {section === 'groups' && (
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
              teacherTasks={scopedTasks}
              parentAlerts={scopedAlerts}
              whatsAppConfig={whatsAppConfig}
              scopedTeacher={scopedTeacher}
              prefillSchedule={prefillSchedule}
              onClearPrefill={() => setPrefillSchedule(null)}
              prefillSheet={prefillSheet}
              onClearPrefillSheet={() => setPrefillSheet(null)}
              onNavigateToAlerts={() => setSection('parent_alerts')}
              auditActor={auditActor}
              ownerId={user.uid}
            />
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
              teacherProfiles={mergedTeacherProfiles}
              scopedTeacher={isCenterAdmin ? null : scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              selectedSheetTeacherId={selectedSheetTeacherId || effectiveTeacherId}
              onSelectSheetTeacherId={(teacherId) => {
                setSelectedSheetTeacherId(teacherId);
                if (teacherId && teacherId !== 'all') {
                  setActiveTeacherId(teacherId);
                }
              }}
              prefillStudentId={prefillStudentId}
              onClearPrefillStudent={() => setPrefillStudentId(null)}
              onOpenAttendanceSheet={(teacherId, gradeLevel) => {
                setPrefillSheet({ teacherId, gradeLevel });
                setSection('sessions');
              }}
              onOpenHonorsTab={() => setSection('honors')}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {section === 'registrations' && (
            <RegistrationsManager
              registrations={scopedOverviewRegistrations}
              students={scopedStudents}
              studentLinks={scopedLinks}
              teacherProfiles={mergedTeacherProfiles}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {section === 'manual' && (
            <ManualLedger
              students={scopedStudents}
              records={scopedRecords}
              scopedTeacher={scopedTeacher}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {section === 'honors' && (
            <PortalContentManager
              activeTab="honors"
              onChangeTab={setContentTab}
              lockTabTo="honors"
              schedules={scopedOverviewSchedules}
              accomplishments={scopedAccomplishments}
              announcements={scopedAnnouncements}
              summaries={scopedSummaries}
              honors={scopedHonors}
              scopedTeacher={scopedTeacher}
              ownerId={user.uid}
            />
          )}

          {section === 'parent_alerts' && (
            <ParentAlertsManager
              alerts={scopedAlerts}
              students={scopedStudents}
              sessions={scopedOverviewSessions}
              records={scopedRecords}
              registrations={scopedOverviewRegistrations}
              whatsAppConfig={whatsAppConfig}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              auditActor={auditActor}
              ownerId={user.uid}
            />
          )}

          {section === 'teachers' && (
            <TeachersRosterManager
              profiles={teacherProfiles}
              ownerId={user.uid}
              isPrimaryOwner={isCenterAdmin}
              scopedTeacherId={isCenterAdmin ? null : effectiveTeacherId}
              configuredPasscodeIds={configuredPasscodeIds}
              onRefreshPasscodes={() => void refreshPasscodeStatus()}
            />
          )}

          {section === 'content' && (
            <PortalContentManager
              activeTab={
                contentTab === 'honors'
                  ? isCenterAdmin
                    ? 'announcements'
                    : 'schedules'
                  : contentTab
              }
              onChangeTab={setContentTab}
              hideHonorsTab
              schedules={scopedOverviewSchedules}
              accomplishments={scopedAccomplishments}
              announcements={isCenterAdmin ? announcements : scopedAnnouncements}
              summaries={scopedSummaries}
              honors={scopedHonors}
              scopedTeacher={scopedTeacher}
              ownerId={user.uid}
            />
          )}

          {section === 'teacher_page_tabs' && (
            <TeacherPageTabsManager
              pageTabs={teacherPageTabs}
              teacherProfiles={mergedTeacherProfiles}
              savedTeacherDocIds={new Set(teacherProfiles.map((p) => p.id))}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              ownerId={user.uid}
            />
          )}

          {section === 'subject_tabs' && (
            <SubjectTabsManager
              tabs={subjectTabs}
              summaries={scopedSummaries}
              teacherProfiles={mergedTeacherProfiles}
              scopedTeacher={scopedTeacher}
              isCenterAdmin={isCenterAdmin}
              ownerId={user.uid}
              onOpenContentTab={(subTab) => {
                setContentTab(subTab);
                setSection(subTab === 'honors' ? 'honors' : 'content');
              }}
            />
          )}

          {section === 'support_inbox' && (
            <SupportInboxManager
              messages={isCenterAdmin ? supportMessages : scopedSupportMessages}
              whatsAppConfig={whatsAppConfig}
            />
          )}

          {section === 'surveys' && (
            <SurveyBuilderManager
              forms={sheetForms}
              responses={sheetResponses}
              scopedTeacher={scopedTeacher}
              ownerId={user.uid}
              onPreviewForm={onPreviewForm}
            />
          )}

          {section === 'appearance' && isCenterAdmin && (
            <AppearanceCustomizer appearance={appearance} ownerId={user.uid} />
          )}

          {section === 'access' && isPrimaryOwner && (
            <AuthorizedTeachersManager
              teachers={authorizedTeachers}
              teacherProfiles={mergedTeacherProfiles}
              ownerUid={user.uid}
              currentTopAdminEmail={resolvedTopAdminEmail}
              onTopAdminTransferred={(newEmail) => {
                setResolvedTopAdminEmail(newEmail);
                const matchesNow =
                  Boolean(user?.email) && user!.email!.trim().toLowerCase() === newEmail.toLowerCase();
                setIsTopOwner(matchesNow);
                if (!matchesNow) {
                  setIsAllowlistedTeacher(false);
                }
              }}
              auditActor={auditActor}
            />
          )}
        </main>
      </div>
    </div>
  );
};
