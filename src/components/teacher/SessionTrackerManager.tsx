import React, { useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  ArrowRight,
  Award,
  PlayCircle,
  Banknote,
  BellRing,
  BookCheck,
  BookOpenCheck,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  Flag,
  Play,
  QrCode,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  ABSENCE_REASON_CHIPS,
  calcExamPercentage,
  createDocId,
  DEFAULT_CRITERIA_BY_TYPE,
  DEFAULT_TEACHER_ALERT_RULES,
  DEFAULT_TEACHER_PROFILES,
  DEFAULT_WHATSAPP_CONFIG,
  FIELD_LIMITS,
  getPercentageTierLabel,
  GRADE_LEVELS,
  LEGACY_SESSION_EQUIVALENT_TYPES,
  matchesSubjectFilter,
  PRIMARY_SESSION_CRITERIA_META,
  resolveTeacherAlertRules,
  SESSION_ACTIVITY_OPTIONS,
  SESSION_ASSESSMENT_TYPES,
  SESSION_ATTENDANCE_OPTIONS,
  SESSION_FEE_STATUS_OPTIONS,
  SESSION_HOMEWORK_OPTIONS,
  SESSION_RECITATION_OPTIONS,
  SESSION_STUDIED_OPTIONS,
  studentBelongsToTeacher,
  todayIsoDate,
  type AlertActivityRule,
  type AlertAttendanceRule,
  type AlertExamRule,
  type AlertFeesRule,
  type AlertHomeworkRule,
  type AlertRecitationRule,
  type CenterWhatsAppConfig,
  type ClassGroup,
  type ClassSession,
  type ClassSessionFlowStatus,
  type EnrollmentCard,
  type ParentAlert,
  type PortalRegistration,
  type ScheduleItem,
  type SessionActivityStatus,
  type SessionAssessmentType,
  type SessionAttendanceStatus,
  type SessionCriteriaKey,
  type SessionFeeStatus,
  type SessionHomeworkStatus,
  type SessionRecitationStatus,
  type SessionStudentEntry,
  type SessionStudiedStatus,
  type Student,
  type StudentRecord,
  type StudentTeacherLink,
  type TeacherAlertRules,
  type TeacherPageTab,
  type TeacherProfile,
  type TeacherTask,
  type TeacherTemplatesSet,
  type TuitionStatus,
  type NormalizedSession,
  type NormalizedAttendance,
} from '../../types';
import { attachAuditToBatch, type AuditActorContext } from '../../utils/auditLog';
import {
  extractCustomRatingsFromNotes,
  extractMethodologyFromPageTabs,
  getCriterionLabel,
  mergeCustomRatingsIntoNotes,
  stripCustomRatingsFromNotes,
  type TeacherMethodologyConfig,
} from '../../utils/methodologyConfig';
import {
  loadExtendedAlertRules,
  saveExtendedAlertRules,
  type CustomCriteriaAlertRule,
  type ExtendedTeacherAlertRules,
} from '../../utils/monthlyReportAutomation';
import { syncStudentsProgressToCards } from '../../utils/studentCardSync';
import {
  buildStudentAnalysisEvaluation,
  generateAndSaveStudentAnalysis,
} from '../../utils/studentAnalysisEngine';
import {
  attachTaskToBatch,
  buildRuleTriggeredAlertFields,
  buildSessionAlertDocId,
  detectRuleCategoriesFromAlert,
  evaluateEntryAlertReasons,
  getSessionPrepConditionInfo,
  hasOpenRuleAlert,
} from '../../utils/teacherAutomation';
import { MethodologySettingsPanel } from './MethodologySettingsPanel';
import type { ScopedTeacherContext } from './TeachersRosterManager';
import { findAnyLockedMonthlyReportForStudent } from '../../utils/monthlyParentReport';
import {
  attachNormalizedSessionToBatch,
  buildNormalizedAttendanceDocId,
  sanitizeFirestoreId,
} from '../../utils/absenceAlertsEngine';
import {
  DEFAULT_WELCOME_ALERT_TEMPLATE,
  renderAssistantTemplate,
  renderWelcomeAlertTemplate,
  resolveAssistantConfig,
} from '../../utils/assistantConfig';
import type { ResolvedCenterAssistantConfig } from '../../types';
import {
  DEFAULT_TEACHER_TEMPLATES,
  renderCenterTemplate,
} from '../../utils/templatesConfig';
import { TableExportActions } from '../center/TableExportActions';

interface GeneratedAlertPreview {
  id: string;
  studentName: string;
  parentPhone: string;
  title: string;
  message: string;
  kind: 'absence' | 'low_score' | 'report' | 'welcome';
  sent?: boolean;
}

interface SessionTrackerManagerProps {
  sessions: ClassSession[];
  students: Student[];
  records?: StudentRecord[];
  schedules: ScheduleItem[];
  groups?: ClassGroup[];
  studentLinks?: StudentTeacherLink[];
  registrations?: PortalRegistration[];
  teacherProfiles?: TeacherProfile[];
  teacherPageTabs?: TeacherPageTab[];
  teacherTasks?: TeacherTask[];
  parentAlerts?: ParentAlert[];
  enrollmentCards?: EnrollmentCard[];
  whatsAppConfig?: CenterWhatsAppConfig;
  scopedTeacher?: ScopedTeacherContext | null;
  prefillSchedule?: ScheduleItem | null;
  onClearPrefill?: () => void;
  prefillSheet?: { teacherId?: string; gradeLevel?: string; monthPrefix?: string } | null;
  onClearPrefillSheet?: () => void;
  prefillSessionId?: string | null;
  onClearPrefillSession?: () => void;
  onNavigateToAlerts?: (filter?: 'all' | 'pending' | 'sent' | 'absence' | 'reports') => void;
  auditActor?: AuditActorContext;
  ownerId: string;
  normalizedSessions?: NormalizedSession[];
  normalizedAttendance?: NormalizedAttendance[];
  assistantConfig?: ResolvedCenterAssistantConfig;
  activeTemplates?: TeacherTemplatesSet;
}

const EXAM_MAX_PRESETS = [10, 20, 30, 50, 100];

const CUSTOM_RATING_SCORE_OPTIONS = [
  { label: 'ممتاز', score: 100 },
  { label: 'جيد', score: 75 },
  { label: 'متوسط', score: 50 },
  { label: 'متابعة', score: 25 },
] as const;

function updateHumanNotesPreservingTags(existingNotes: string | undefined, nextHumanText: string): string {
  const tags = extractCustomRatingsFromNotes(existingNotes);
  return mergeCustomRatingsIntoNotes(nextHumanText, tags);
}

function updateCustomRatingInNotes(
  existingNotes: string | undefined,
  key: string,
  score: number | null
): string {
  const tags = extractCustomRatingsFromNotes(existingNotes);
  if (score === null) {
    delete tags[key];
  } else {
    tags[key] = score;
  }
  return mergeCustomRatingsIntoNotes(stripCustomRatingsFromNotes(existingNotes), tags);
}

export const SessionTrackerManager: React.FC<SessionTrackerManagerProps> = ({
  sessions,
  students,
  records = [],
  schedules,
  groups = [],
  studentLinks = [],
  registrations = [],
  teacherProfiles = DEFAULT_TEACHER_PROFILES,
  teacherPageTabs = [],
  teacherTasks = [],
  parentAlerts = [],
  enrollmentCards = [],
  whatsAppConfig: _whatsAppConfig = DEFAULT_WHATSAPP_CONFIG,
  scopedTeacher = null,
  prefillSchedule,
  onClearPrefill,
  prefillSheet,
  onClearPrefillSheet,
  prefillSessionId,
  onClearPrefillSession,
  onNavigateToAlerts,
  auditActor,
  ownerId,
  normalizedSessions = [],
  normalizedAttendance = [],
  assistantConfig,
  activeTemplates,
}) => {
  const cfg = useMemo(
    () => assistantConfig || resolveAssistantConfig(null),
    [assistantConfig]
  );
  const isManagerOnly = cfg.recipientScope === 'manager_only';
  const [showEditor, setShowEditor] = useState(false);
  const [flowStage, setFlowStage] = useState<'setup' | 'live' | 'finish'>('setup');
  const [checkedInIds, setCheckedInIds] = useState<string[]>([]);
  const [activeStudentId, setActiveStudentId] = useState<string | null>(null);
  const [finishFilter, setFinishFilter] = useState<'all' | 'absent' | 'present'>('all');
  const [showExtraCriteria, setShowExtraCriteria] = useState(false);
  const [showAlertRulesSection, setShowAlertRulesSection] = useState(false);
  const [editingSession, setEditingSession] = useState<ClassSession | null>(null);
  const [draftSessionId, setDraftSessionId] = useState<string>(() => createDocId('sess'));
  const [activeSheetTeacherId, setActiveSheetTeacherId] = useState<string>(
    scopedTeacher?.id || 'all'
  );
  const [showMethodologyModal, setShowMethodologyModal] = useState(false);
  const [methodologyOverride, setMethodologyOverride] = useState<TeacherMethodologyConfig | null>(null);

  // Session header & configurable evaluation criteria
  const [assessmentType, setAssessmentType] = useState<SessionAssessmentType>('حصة');
  const [enabledCriteria, setEnabledCriteria] = useState<SessionCriteriaKey[]>(
    DEFAULT_CRITERIA_BY_TYPE['حصة']
  );
  const [examMaxScore, setExamMaxScore] = useState<number>(20);
  const [title, setTitle] = useState('');
  const [gradeLevel, setGradeLevel] = useState<string>(GRADE_LEVELS[3]);
  const [groupId, setGroupId] = useState('');
  const [groupName, setGroupName] = useState('');
  const [editorTeacherId, setEditorTeacherId] = useState<string>(
    scopedTeacher?.id || teacherProfiles[0]?.id || 'all'
  );
  const [instructorName, setInstructorName] = useState<string>(
    scopedTeacher?.name || teacherProfiles[0]?.name || DEFAULT_TEACHER_PROFILES[0].name
  );
  const [sessionDate, setSessionDate] = useState(todayIsoDate());
  const [sessionNotes, setSessionNotes] = useState('');
  const [syncTuitionToStudent, setSyncTuitionToStudent] = useState(true);
  const [prepConfirmed, setPrepConfirmed] = useState(true);

  const initialTeacherRules = useMemo(() => {
    const tId = scopedTeacher?.id || teacherProfiles[0]?.id;
    const tp = teacherProfiles.find((t) => t.id === tId);
    return resolveTeacherAlertRules(tp?.alertRules);
  }, [scopedTeacher?.id, teacherProfiles]);

  const targetMethodTeacherId = useMemo(() => {
    if (scopedTeacher?.id) return scopedTeacher.id;
    if (showEditor && editorTeacherId && editorTeacherId !== 'all') return editorTeacherId;
    if (activeSheetTeacherId && activeSheetTeacherId !== 'all') return activeSheetTeacherId;
    return teacherProfiles[0]?.id || 'default';
  }, [scopedTeacher?.id, showEditor, editorTeacherId, activeSheetTeacherId, teacherProfiles]);

  React.useEffect(() => {
    setMethodologyOverride(null);
  }, [targetMethodTeacherId]);

  const resolvedMethodology = useMemo<TeacherMethodologyConfig>(() => {
    if (methodologyOverride) return methodologyOverride;
    return extractMethodologyFromPageTabs(teacherPageTabs, targetMethodTeacherId);
  }, [methodologyOverride, teacherPageTabs, targetMethodTeacherId]);

  const customCriteria = useMemo(
    () => resolvedMethodology.criteria.filter((c) => c.isCustom && c.enabled),
    [resolvedMethodology]
  );

  const [alertRules, setAlertRules] = useState<TeacherAlertRules>(initialTeacherRules);
  const [extendedAlertRules, setExtendedAlertRules] = useState<ExtendedTeacherAlertRules>(() =>
    loadExtendedAlertRules(targetMethodTeacherId)
  );
  React.useEffect(() => {
    setExtendedAlertRules(loadExtendedAlertRules(targetMethodTeacherId));
  }, [targetMethodTeacherId]);

  const [savingDefaultRules, setSavingDefaultRules] = useState(false);
  const [savedDefaultRulesNotice, setSavedDefaultRulesNotice] = useState(false);
  const [automationBanner, setAutomationBanner] = useState<string | null>(null);
  const [lastSavedSessionSnapshot, setLastSavedSessionSnapshot] = useState<ClassSession | null>(null);
  const [reanalyzingSessionId, setReanalyzingSessionId] = useState<string | null>(null);
  const [reanalysisProgress, setReanalysisProgress] = useState<string | null>(null);
  const [reanalysisError, setReanalysisError] = useState<string | null>(null);
  const [reanalysisDoneMessage, setReanalysisDoneMessage] = useState<string | null>(null);
  const [syncingManualCards, setSyncingManualCards] = useState(false);
  const [manualCardSyncNotice, setManualCardSyncNotice] = useState<string | null>(null);
  const [recentAutoAlerts, setRecentAutoAlerts] = useState<GeneratedAlertPreview[]>([]);

  // Quick Roll-Call by Student Code + sheet controls
  const [quickCodeInput, setQuickCodeInput] = useState('');
  const [quickCodeFeedback, setQuickCodeFeedback] = useState<{
    ok: boolean;
    text: string;
    studentId?: string;
  } | null>(null);
  const [rollViewMode, setRollViewMode] = useState<'sheet' | 'cards'>('cards');
  const [showAllGradesInRoll, setShowAllGradesInRoll] = useState(false);
  const [filterByGroupOnly, setFilterByGroupOnly] = useState(false);
  const [rollSearch, setRollSearch] = useState('');
  const [entriesMap, setEntriesMap] = useState<Record<string, SessionStudentEntry>>({});
  const codeInputRef = React.useRef<HTMLInputElement | null>(null);

  // History list controls
  const [historySearch, setHistorySearch] = useState('');
  const [historyGrade, setHistoryGrade] = useState('الكل');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<string>('الكل');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Auto-save controls (debounced, enabled only during active live/finish stages)
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [autoSavedAtLabel, setAutoSavedAtLabel] = useState('');
  const lastAutoSavedSigRef = React.useRef('');
  const skipNextAutoSaveRef = React.useRef(false);
  const autoSaveTimerRef = React.useRef<number | null>(null);
  const persistSessionRef = React.useRef<
    ((opts: {
      closeAfter: boolean;
      isAuto?: boolean;
      targetStatus?: ClassSessionFlowStatus;
      skipAlerts?: boolean;
      overrideEntriesMap?: Record<string, SessionStudentEntry>;
    }) => Promise<boolean>) | null
  >(null);

  const buildDefaultEntry = (
    s: Student,
    defaultAttendance: SessionAttendanceStatus = 'حضر'
  ): SessionStudentEntry => ({
    studentId: s.id,
    studentName: s.fullName,
    studentCode: s.studentCode,
    attendance: defaultAttendance,
    absenceReason: '',
    homeworkStatus: 'عمل الواجب',
    studiedStatus: 'كان مذاكر',
    tuitionPaidAmount: 0,
    feeStatus: 'لم يدفع',
    recitationStatus: 'أتقن التسميع',
    activityStatus: 'متفاعل',
    notes: '',
  });

  const handleSelectAssessmentType = (nextType: SessionAssessmentType) => {
    setAssessmentType(nextType);
    setEnabledCriteria(DEFAULT_CRITERIA_BY_TYPE[nextType] || DEFAULT_CRITERIA_BY_TYPE['حصة']);
    if (nextType === 'امتحان شامل' && examMaxScore < 50) {
      setExamMaxScore(100);
    } else if (nextType === 'حصة' && examMaxScore > 50) {
      setExamMaxScore(20);
    }
  };

  const toggleCriterion = (key: SessionCriteriaKey) => {
    setEnabledCriteria((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev; // Keep at least 1 active criterion
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const openNewSession = (
    preset?: ScheduleItem | null,
    forcedType?: SessionAssessmentType,
    sheetOverride?: { teacherId?: string; gradeLevel?: string; monthPrefix?: string }
  ) => {
    setFormError(null);
    setEditingSession(null);
    setDraftSessionId(createDocId('sess'));
    const chosenType: SessionAssessmentType = forcedType || 'حصة';
    setAssessmentType(chosenType);
    setEnabledCriteria(DEFAULT_CRITERIA_BY_TYPE[chosenType]);
    setExamMaxScore(chosenType === 'امتحان شامل' ? 100 : 20);

    const targetTeacherId =
      scopedTeacher?.id ||
      sheetOverride?.teacherId ||
      preset?.teacherId ||
      (activeSheetTeacherId !== 'all' ? activeSheetTeacherId : teacherProfiles[0]?.id || 'all');

    const matchedTeacher = teacherProfiles.find((t) => t.id === targetTeacherId);
    if (!scopedTeacher && targetTeacherId && targetTeacherId !== 'all') {
      setActiveSheetTeacherId(targetTeacherId);
    }
    setEditorTeacherId(targetTeacherId || 'all');

    const scopedGroupList = groups.filter((g) =>
      !scopedTeacher
        ? !targetTeacherId || targetTeacherId === 'all' || g.teacherId === targetTeacherId
        : g.teacherId === scopedTeacher.id
    );
    const matchedPresetGroup = preset?.groupId
      ? groups.find((g) => g.id === preset.groupId) || null
      : null;
    const defaultGroup = matchedPresetGroup || (scopedGroupList.length === 1 ? scopedGroupList[0] : null);

    const defaultGrade =
      sheetOverride?.gradeLevel && sheetOverride.gradeLevel !== 'الكل'
        ? sheetOverride.gradeLevel
        : defaultGroup?.gradeLevel ||
          (preset?.gradeLevel && preset.gradeLevel !== 'الكل'
            ? preset.gradeLevel
            : matchedTeacher?.activeGrades?.[0] || GRADE_LEVELS[3]);

    const resolvedName =
      preset?.instructor ||
      defaultGroup?.teacherName ||
      matchedTeacher?.name ||
      scopedTeacher?.name ||
      teacherProfiles[0]?.name ||
      DEFAULT_TEACHER_PROFILES[0].name;
    const resolvedSubject = matchedTeacher?.subject || scopedTeacher?.subject || '';

    setTitle(
      preset?.title ||
        (defaultGroup
          ? `${chosenType} — ${defaultGroup.title}`
          : resolvedSubject
          ? `${chosenType} — ${resolvedSubject} (${defaultGrade})`
          : `${chosenType} — ${defaultGrade}`)
    );
    setGradeLevel(defaultGrade);
    setGroupId(defaultGroup?.id || preset?.groupId || '');
    setGroupName(defaultGroup?.title || preset?.groupName || '');
    setFilterByGroupOnly(Boolean(defaultGroup?.id || preset?.groupId));
    setInstructorName(resolvedName);
    const todayDate = todayIsoDate();
    const initialDate =
      sheetOverride?.monthPrefix && sheetOverride.monthPrefix !== todayDate.slice(0, 7)
        ? `${sheetOverride.monthPrefix}-01`
        : todayDate;
    setSessionDate(initialDate);
    setSessionNotes('');
    setSyncTuitionToStudent(true);
    setPrepConfirmed(true);
    const loadedRules = resolveTeacherAlertRules(matchedTeacher?.alertRules);
    if (chosenType === 'امتحان شامل') {
      setAlertRules({
        ...loadedRules,
        examRule: loadedRules.examRule === 'off' ? 'below_threshold' : loadedRules.examRule,
      });
    } else {
      setAlertRules(loadedRules);
    }
    setSavedDefaultRulesNotice(false);
    setQuickCodeInput('');
    setQuickCodeFeedback(null);
    setCheckedInIds([]);
    setActiveStudentId(null);
    setFinishFilter('all');
    setShowExtraCriteria(false);
    setShowAlertRulesSection(false);
    setShowAllGradesInRoll(preset?.gradeLevel === 'الكل');
    setRollViewMode('cards');
    setRollSearch('');

    const map: Record<string, SessionStudentEntry> = {};
    students.forEach((s) => {
      map[s.id] = buildDefaultEntry(s, 'غاب');
    });
    setEntriesMap(map);
    skipNextAutoSaveRef.current = true;
    setAutoSaveState('idle');
    setAutoSavedAtLabel('');
    setFlowStage('setup');
    setShowEditor(true);
  };

  React.useEffect(() => {
    if (prefillSchedule) {
      openNewSession(prefillSchedule);
      onClearPrefill?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillSchedule]);

  React.useEffect(() => {
    if (prefillSheet) {
      openNewSession(null, 'حصة', prefillSheet);
      onClearPrefillSheet?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillSheet]);

  React.useEffect(() => {
    if (prefillSessionId) {
      const target = sessions.find((s) => s.id === prefillSessionId);
      if (target) {
        openEditSession(target);
        setExpandedSessionId(target.id);
      }
      onClearPrefillSession?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillSessionId, sessions]);

  const openEditSession = (sess: ClassSession) => {
    setFormError(null);
    setEditingSession(sess);
    setAssessmentType(sess.assessmentType || 'حصة');
    const resolvedCriteria =
      sess.enabledCriteria && sess.enabledCriteria.length > 0
        ? sess.enabledCriteria
        : (['attendance', 'recitation', 'homework', 'exam', 'activity'] as SessionCriteriaKey[]);
    setEnabledCriteria(resolvedCriteria);
    setExamMaxScore(sess.examMaxScore && sess.examMaxScore > 0 ? sess.examMaxScore : 20);
    setTitle(sess.title);
    setGradeLevel(sess.gradeLevel);
    setGroupId(sess.groupId || '');
    setGroupName(sess.groupName || '');
    setFilterByGroupOnly(Boolean(sess.groupId));
    const matchedByInstructor = teacherProfiles.find((tp) => tp.name === sess.instructorName);
    setEditorTeacherId(
      scopedTeacher?.id || sess.teacherId || matchedByInstructor?.id || 'all'
    );
    setInstructorName(
      sess.instructorName || teacherProfiles[0]?.name || DEFAULT_TEACHER_PROFILES[0].name
    );
    setSessionDate(sess.sessionDate);
    setSessionNotes(sess.sessionNotes || '');
    const matchedTeacherForSess =
      teacherProfiles.find((tp) => tp.id === (scopedTeacher?.id || sess.teacherId)) ||
      matchedByInstructor;
    setSyncTuitionToStudent(true);
    setPrepConfirmed(true);
    setAlertRules(resolveTeacherAlertRules(matchedTeacherForSess?.alertRules));
    setSavedDefaultRulesNotice(false);
    setQuickCodeInput('');
    setQuickCodeFeedback(null);
    setShowAllGradesInRoll(sess.gradeLevel === 'الكل');
    setRollViewMode('cards');
    setRollSearch('');
    setFinishFilter('all');
    setShowExtraCriteria(
      resolvedCriteria.includes('fees') || resolvedCriteria.includes('studied')
    );
    setShowAlertRulesSection(false);

    const map: Record<string, SessionStudentEntry> = {};
    students.forEach((s) => {
      map[s.id] = buildDefaultEntry(s, sess.sessionStatus === 'جارية' ? 'غاب' : 'حضر');
    });
    const presentIds: string[] = [];
    sess.entries.forEach((e) => {
      const paid = Number(e.tuitionPaidAmount) || 0;
      map[e.studentId] = {
        ...e,
        absenceReason: e.absenceReason || '',
        notes: e.notes || '',
        tuitionPaidAmount: paid,
        feeStatus: e.feeStatus || (paid > 0 ? 'دفع' : 'لم يدفع'),
        recitationStatus: e.recitationStatus || 'أتقن التسميع',
        activityStatus: e.activityStatus || 'متفاعل',
      };
      if (e.attendance === 'حضر') {
        presentIds.push(e.studentId);
      }
    });
    setEntriesMap(map);
    setCheckedInIds(presentIds);
    setActiveStudentId(null);
    skipNextAutoSaveRef.current = true;
    setAutoSaveState('idle');
    setAutoSavedAtLabel('');
    setFlowStage(sess.sessionStatus === 'جارية' ? 'live' : 'finish');
    setShowEditor(true);
  };

  const applySchedulePreset = (schId: string) => {
    const sch = schedules.find((s) => s.id === schId);
    if (!sch) return;
    setTitle(sch.title);
    if (sch.gradeLevel && sch.gradeLevel !== 'الكل') {
      setGradeLevel(sch.gradeLevel);
      setShowAllGradesInRoll(false);
    } else {
      setShowAllGradesInRoll(true);
    }
    if (!scopedTeacher && sch.teacherId) {
      setEditorTeacherId(sch.teacherId);
    }
    setInstructorName(sch.instructor || instructorName);
    setGroupId(sch.groupId || '');
    setGroupName(sch.groupName);
    setFilterByGroupOnly(Boolean(sch.groupId));
  };

  const selectedGroupObj = useMemo(
    () => groups.find((g) => g.id === groupId) || null,
    [groups, groupId]
  );

  // Students belonging to the chosen teacher sheet (before grade/group filter)
  const teacherSheetStudents = useMemo(() => {
    if (scopedTeacher) return students;
    if (!editorTeacherId || editorTeacherId === 'all') return students;
    return students.filter((s) =>
      studentBelongsToTeacher(s, editorTeacherId, studentLinks)
    );
  }, [students, scopedTeacher, editorTeacherId, studentLinks]);

  // Students currently shown in session (scoped by Teacher Sheet + Grade Level + Group)
  const visibleStudents = useMemo(() => {
    const q = rollSearch.trim().toLowerCase();
    return teacherSheetStudents.filter((s) => {
      const matchGrade =
        showAllGradesInRoll || gradeLevel === 'الكل' || s.gradeLevel === gradeLevel;
      const matchGroup =
        !filterByGroupOnly ||
        !groupId ||
        s.primaryGroupId === groupId ||
        (groupName && s.groupName === groupName) ||
        studentLinks.some(
          (l) => l.studentId === s.id && (l.groupId === groupId || (groupName && l.groupName === groupName))
        );
      const matchSearch =
        !q ||
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        s.groupName.toLowerCase().includes(q);
      return matchGrade && matchGroup && matchSearch;
    });
  }, [teacherSheetStudents, showAllGradesInRoll, gradeLevel, filterByGroupOnly, groupId, groupName, studentLinks, rollSearch]);

  const updateStudentEntry = (student: Student, patch: Partial<SessionStudentEntry>) => {
    setEntriesMap((prev) => {
      const current = prev[student.id] || buildDefaultEntry(student);
      return {
        ...prev,
        [student.id]: {
          ...current,
          ...patch,
        },
      };
    });
  };

  const applyBulkToVisible = (
    patch: Partial<SessionStudentEntry>,
    onlyWhenAbsent = false
  ) => {
    setEntriesMap((prev) => {
      const next = { ...prev };
      visibleStudents.forEach((s) => {
        const current = next[s.id] || buildDefaultEntry(s);
        if (onlyWhenAbsent && current.attendance === 'حضر') return;
        next[s.id] = { ...current, ...patch };
      });
      return next;
    });
  };

  const hasCriterion = (key: SessionCriteriaKey) => enabledCriteria.includes(key);
  const examEnabled = hasCriterion('exam');
  const effectiveMaxScore = Math.max(1, Number(examMaxScore) || 20);

  const handleStartSession = async () => {
    setFormError(null);
    const resolvedTitle =
      title.trim() ||
      `${assessmentType} — ${groupName.trim() || gradeLevel} (${sessionDate})`;
    if (!title.trim()) {
      setTitle(resolvedTitle);
    }

    if (visibleStudents.length === 0) {
      setFormError(
        'لا يوجد طلاب في المجموعة أو الصف المختار لبدء الحصة. اختر مجموعة بها طلاب أو أضف طلاباً أولاً.'
      );
      return;
    }

    const defaultAtt: SessionAttendanceStatus = hasCriterion('attendance') ? 'غاب' : 'حضر';
    const nextMap: Record<string, SessionStudentEntry> = { ...entriesMap };
    if (!editingSession) {
      visibleStudents.forEach((s) => {
        nextMap[s.id] = buildDefaultEntry(s, defaultAtt);
      });
      setEntriesMap(nextMap);
      setCheckedInIds([]);
    }
    setActiveStudentId(null);
    setQuickCodeInput('');
    setQuickCodeFeedback(null);

    const ok = await persistSession({
      closeAfter: false,
      isAuto: false,
      targetStatus: 'جارية',
      skipAlerts: true,
      overrideEntriesMap: nextMap,
      overrideTitle: resolvedTitle,
    });
    if (ok) {
      setFlowStage('live');
      window.setTimeout(() => codeInputRef.current?.focus(), 60);
    }
  };

  const handleQuickCodeAttendance = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const raw = quickCodeInput.trim();
    if (!raw) return;
    const norm = raw.toLowerCase();

    const exactMatch =
      visibleStudents.find((s) => s.studentCode.trim().toLowerCase() === norm) ||
      teacherSheetStudents.find((s) => s.studentCode.trim().toLowerCase() === norm);

    if (!exactMatch) {
      setQuickCodeFeedback({
        ok: false,
        text: `لم يتم العثور على طالب بالكود «${raw}» في شيتك.`,
      });
      return;
    }

    if (
      !showAllGradesInRoll &&
      gradeLevel !== 'الكل' &&
      exactMatch.gradeLevel !== gradeLevel
    ) {
      setShowAllGradesInRoll(true);
    }
    if (
      filterByGroupOnly &&
      groupId &&
      exactMatch.primaryGroupId !== groupId &&
      exactMatch.groupName !== groupName &&
      !studentLinks.some((l) => l.studentId === exactMatch.id && l.groupId === groupId)
    ) {
      setFilterByGroupOnly(false);
    }

    const updatedEntry: SessionStudentEntry = {
      ...(entriesMap[exactMatch.id] || buildDefaultEntry(exactMatch, 'غاب')),
      attendance: 'حضر',
      absenceReason: '',
    };
    const nextMap: Record<string, SessionStudentEntry> = {
      ...entriesMap,
      [exactMatch.id]: updatedEntry,
    };
    setEntriesMap(nextMap);
    setCheckedInIds((prev) =>
      prev.includes(exactMatch.id) ? prev : [exactMatch.id, ...prev]
    );
    setActiveStudentId(exactMatch.id);
    setQuickCodeFeedback({
      ok: true,
      text: `✓ تم تحضير الطالب: ${exactMatch.fullName} (كود ${exactMatch.studentCode})`,
      studentId: exactMatch.id,
    });
    setQuickCodeInput('');

    // Save attendance update right away without generating premature absence alerts
    void persistSession({
      closeAfter: false,
      isAuto: true,
      targetStatus: 'جارية',
      skipAlerts: true,
      overrideEntriesMap: nextMap,
    });
  };

  const handleSaveDefaultAlertRules = async () => {
    const targetTeacherId =
      scopedTeacher?.id || (editorTeacherId !== 'all' ? editorTeacherId : '');
    saveExtendedAlertRules(targetTeacherId || targetMethodTeacherId, extendedAlertRules);
    const tp = teacherProfiles.find((t) => t.id === targetTeacherId);
    if (!targetTeacherId || !tp) {
      setSavedDefaultRulesNotice(true);
      window.setTimeout(() => setSavedDefaultRulesNotice(false), 3000);
      return;
    }
    setSavingDefaultRules(true);
    setSavedDefaultRulesNotice(false);
    const ref = doc(db, 'teacher_profiles', targetTeacherId);
    try {
      const cleanRules = resolveTeacherAlertRules(alertRules);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          alertRules: cleanRules,
          updatedBy: ownerId,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          name: tp.name,
          subject: tp.subject,
          title: tp.title,
          bio: tp.bio,
          highlights: tp.highlights,
          phone: tp.phone,
          photoUrl: tp.photoUrl,
          displayOrder: tp.displayOrder,
          isVisible: tp.isVisible,
          alertRules: cleanRules,
          updatedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setSavedDefaultRulesNotice(true);
      window.setTimeout(() => setSavedDefaultRulesNotice(false), 3000);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teacher_profiles/${targetTeacherId}`);
    } finally {
      setSavingDefaultRules(false);
    }
  };

  const editorStats = useMemo(() => {
    let present = 0;
    let excused = 0;
    let absent = 0;
    let hwDone = 0;
    let studied = 0;
    let feePaidCount = 0;
    let tuitionSum = 0;
    let examSumPct = 0;
    let examCount = 0;

    visibleStudents.forEach((s) => {
      const e = entriesMap[s.id] || buildDefaultEntry(s);
      if (e.attendance === 'حضر') present += 1;
      else if (e.attendance === 'اعتذر') excused += 1;
      else absent += 1;

      if (e.homeworkStatus === 'عمل الواجب') hwDone += 1;
      if (e.studiedStatus === 'كان مذاكر') studied += 1;
      if (e.feeStatus === 'دفع' || e.feeStatus === 'دفع جزئي' || (e.tuitionPaidAmount || 0) > 0) {
        feePaidCount += 1;
      }
      tuitionSum += Math.max(0, Number(e.tuitionPaidAmount) || 0);

      if (examEnabled && e.examScore !== undefined && Number.isFinite(e.examScore)) {
        const pct = calcExamPercentage(e.examScore, effectiveMaxScore);
        if (pct !== null) {
          examSumPct += pct;
          examCount += 1;
        }
      }
    });

    const avgExamPercent = examCount > 0 ? Math.round(examSumPct / examCount) : null;
    return {
      present,
      excused,
      absent,
      hwDone,
      studied,
      feePaidCount,
      tuitionSum,
      avgExamPercent,
      examCount,
    };
  }, [visibleStudents, entriesMap, examEnabled, effectiveMaxScore]);

  const prepCondition = useMemo(
    () => getSessionPrepConditionInfo(assessmentType),
    [assessmentType]
  );

  const matchingPendingPrepTasks = useMemo(
    () =>
      teacherTasks.filter(
        (t) => !t.isDone && t.category === prepCondition.requiredCategory
      ),
    [teacherTasks, prepCondition.requiredCategory]
  );

  const draftSignature = useMemo(() => {
    if (!showEditor) return '';
    return JSON.stringify({
      title: title.trim(),
      gradeLevel,
      groupName: groupName.trim(),
      groupId,
      instructorName: instructorName.trim(),
      sessionDate,
      sessionNotes: sessionNotes.trim(),
      assessmentType,
      enabledCriteria,
      effectiveMaxScore,
      entries: visibleStudents.slice(0, 150).map((s) => entriesMap[s.id] || buildDefaultEntry(s)),
    });
  }, [
    showEditor,
    title,
    gradeLevel,
    groupName,
    groupId,
    instructorName,
    sessionDate,
    sessionNotes,
    assessmentType,
    enabledCriteria,
    effectiveMaxScore,
    visibleStudents,
    entriesMap,
  ]);

  const persistSession = async ({
    closeAfter,
    isAuto = false,
    targetStatus,
    skipAlerts = false,
    overrideEntriesMap,
    overrideTitle,
  }: {
    closeAfter: boolean;
    isAuto?: boolean;
    targetStatus?: ClassSessionFlowStatus;
    skipAlerts?: boolean;
    overrideEntriesMap?: Record<string, SessionStudentEntry>;
    overrideTitle?: string;
  }): Promise<boolean> => {
    const resolvedTitle = (overrideTitle ?? title).trim();
    const effectiveEntriesSource = overrideEntriesMap ?? entriesMap;
    const resolvedFlowStatus: ClassSessionFlowStatus =
      targetStatus ?? (flowStage === 'live' ? 'جارية' : 'مكتملة');

    if (!isAuto) {
      setFormError(null);
      setAutomationBanner(null);
    }

    if (!resolvedTitle) {
      if (!isAuto) setFormError('يرجى كتابة اسم أو موضوع الحصة / التقييم.');
      return false;
    }

    if (!editingSession && !prepConfirmed && resolvedFlowStatus === 'مكتملة') {
      if (!isAuto) {
        setFormError(
          `شرط مسبق: ${prepCondition.conditionTitle} — يرجى تأكيد إتمام التحضير/التجهيز قبل اعتماد الرصد.`
        );
      }
      return false;
    }

    if (visibleStudents.length === 0) {
      if (!isAuto) {
        setFormError('لا يوجد طلاب في القائمة لحفظ السجل. أضف طلاباً أولاً أو فعّل عرض جميع الطلاب.');
      }
      return false;
    }

    if (isAuto && saving) return false;

    if (isAuto) {
      setAutoSaveState('saving');
    } else {
      setSaving(true);
    }
    const sessionId = editingSession ? editingSession.id : draftSessionId || createDocId('sess');
    const path = `class_sessions/${sessionId}`;

    try {
      const finalEntries: SessionStudentEntry[] = visibleStudents.slice(0, 150).map((s) => {
        const entry = effectiveEntriesSource[s.id] || buildDefaultEntry(s);
        const cleanEntry: SessionStudentEntry = {
          studentId: s.id,
          studentName: s.fullName.slice(0, FIELD_LIMITS.fullNameMax),
          studentCode: s.studentCode.slice(0, FIELD_LIMITS.studentCodeMax),
          attendance: entry.attendance,
          absenceReason:
            entry.attendance === 'حضر'
              ? ''
              : (entry.absenceReason || '').trim().slice(0, 200),
          homeworkStatus: entry.homeworkStatus,
          studiedStatus: entry.studiedStatus,
          tuitionPaidAmount: Math.max(0, Number(entry.tuitionPaidAmount) || 0),
          notes: (entry.notes || '').trim().slice(0, 300),
        };

        if (hasCriterion('fees') && entry.feeStatus) {
          cleanEntry.feeStatus = entry.feeStatus;
        } else if (cleanEntry.tuitionPaidAmount > 0) {
          cleanEntry.feeStatus = 'دفع';
        }

        if (hasCriterion('recitation') && entry.recitationStatus) {
          cleanEntry.recitationStatus = entry.recitationStatus;
        }

        if (hasCriterion('activity') && entry.activityStatus) {
          cleanEntry.activityStatus = entry.activityStatus;
        }

        if (
          examEnabled &&
          entry.examScore !== undefined &&
          entry.examScore !== null &&
          Number.isFinite(entry.examScore)
        ) {
          const clampedScore = Math.max(0, Math.min(10000, Number(entry.examScore)));
          const pct = calcExamPercentage(clampedScore, effectiveMaxScore) ?? 0;
          cleanEntry.examScore = clampedScore;
          cleanEntry.examMaxScore = effectiveMaxScore;
          cleanEntry.examPercentage = pct;
        }

        return cleanEntry;
      });

      const resolvedTeacherId = (
        editingSession?.teacherId ||
        scopedTeacher?.id ||
        (editorTeacherId !== 'all' ? editorTeacherId : '') ||
        teacherProfiles.find((tp) => tp.name === instructorName)?.id ||
        ''
      ).slice(0, 128);

      const batch = writeBatch(db);
      const sessionPayload: Record<string, unknown> = {
        title: resolvedTitle.slice(0, FIELD_LIMITS.titleMax),
        gradeLevel: (gradeLevel || GRADE_LEVELS[5]).slice(0, FIELD_LIMITS.gradeLevelMax),
        groupName: groupName.trim().slice(0, FIELD_LIMITS.groupNameMax),
        groupId: groupId.slice(0, 128),
        instructorName: instructorName.trim().slice(0, FIELD_LIMITS.fullNameMax),
        sessionDate: (sessionDate || todayIsoDate()).slice(0, FIELD_LIMITS.dateLabelMax),
        sessionNotes: sessionNotes.trim().slice(0, FIELD_LIMITS.notesMax),
        assessmentType,
        enabledCriteria: enabledCriteria.slice(0, 10),
        sessionStatus: resolvedFlowStatus,
        entries: finalEntries,
        updatedAt: serverTimestamp(),
      };

      if (examEnabled) {
        sessionPayload.examMaxScore = effectiveMaxScore;
      }

      if (editingSession) {
        batch.update(doc(db, 'class_sessions', sessionId), sessionPayload);
      } else {
        batch.set(doc(db, 'class_sessions', sessionId), {
          ...sessionPayload,
          teacherId: resolvedTeacherId,
          ownerId,
          createdAt: serverTimestamp(),
        });
      }

      // Sync daily tuition payment delta cleanly when finalized
      if (!skipAlerts && resolvedFlowStatus === 'مكتملة' && syncTuitionToStudent && hasCriterion('fees')) {
        const prevMap = new Map<string, number>();
        if (editingSession) {
          editingSession.entries.forEach((pe) => {
            prevMap.set(pe.studentId, Number(pe.tuitionPaidAmount) || 0);
          });
        }

        finalEntries.forEach((entry) => {
          const targetStudent = students.find((st) => st.id === entry.studentId);
          if (!targetStudent) return;

          const prevPaid = prevMap.get(entry.studentId) || 0;
          const delta = entry.tuitionPaidAmount - prevPaid;

          if (delta !== 0) {
            const nextPaid = Math.max(0, (targetStudent.tuitionAmountPaid || 0) + delta);
            const due = targetStudent.tuitionAmountDue || 0;
            const nextTuitionStatus: TuitionStatus =
              due > 0 && nextPaid >= due ? 'مدفوع' : nextPaid > 0 ? 'جزئي' : 'غير مدفوع';

            batch.update(doc(db, 'students', targetStudent.id), {
              tuitionAmountPaid: nextPaid,
              tuitionStatus: nextTuitionStatus,
              updatedAt: serverTimestamp(),
            });

            if (delta > 0) {
              const recId = createDocId('rec');
              batch.set(doc(db, 'student_records', recId), {
                studentId: targetStudent.id,
                studentName: targetStudent.fullName.slice(0, FIELD_LIMITS.fullNameMax),
                recordType: 'tuition_payment',
                title: `مصاريف حصة: ${String(sessionPayload.title)}`.slice(
                  0,
                  FIELD_LIMITS.recordTitleMax
                ),
                amount: delta,
                statusLabel: `${delta} ج.م`,
                dateLabel: String(sessionPayload.sessionDate),
                notes: entry.notes || 'دفع مسجل أثناء الحصة',
                teacherId: resolvedTeacherId,
                groupId: groupId.slice(0, 128),
                ownerId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          }
        });
      }

      // Create alerts ONLY in parent_alerts (never auto-send) once the session is finalized
      const existingAlertMap = new Map(parentAlerts.map((a) => [a.id, a]));
      const existingTaskMap = new Map(teacherTasks.map((t) => [t.id, t]));
      let autoAbsenceAlertsCreated = 0;
      let autoLowScoreAlertsCreated = 0;
      let autoWelcomeAlertsCreated = 0;
      let autoAlertsUpdated = 0;
      let autoTasksCreated = 0;
      let completedPrepTasks = 0;
      const generatedAlertsPreview: GeneratedAlertPreview[] = [];
      const createdAlertsForSync: ParentAlert[] = [];

      if (!skipAlerts && resolvedFlowStatus === 'مكتملة') {
        if (!editingSession && prepConfirmed && matchingPendingPrepTasks.length > 0) {
          matchingPendingPrepTasks.slice(0, 3).forEach((t) => {
            batch.update(doc(db, 'teacher_tasks', t.id), {
              isDone: true,
              updatedAt: serverTimestamp(),
            });
            completedPrepTasks += 1;
          });
        }

        // First-attendance Welcome Alert (non-duplicating palert_welcome_<studentId>, manual send only)
        const priorPresentStudentIds = new Set<string>();
        sessions.forEach((otherSess) => {
          if (otherSess.id === sessionId) return;
          otherSess.entries.forEach((oe) => {
            if (oe.attendance === 'حضر') {
              priorPresentStudentIds.add(oe.studentId);
            }
          });
        });
        const teacherWelcomeTemplate =
          (activeTemplates?.welcomeTemplate &&
          activeTemplates.welcomeTemplate !== DEFAULT_TEACHER_TEMPLATES.welcomeTemplate
            ? activeTemplates.welcomeTemplate
            : '') ||
          (teacherProfiles.find((tp) => tp.id === resolvedTeacherId)?.welcomeTemplate || '').trim() ||
          activeTemplates?.welcomeTemplate ||
          cfg.welcomeTemplate ||
          DEFAULT_WELCOME_ALERT_TEMPLATE;

        const firstAttendanceCandidates = finalEntries.filter((entry) => {
          if (entry.attendance !== 'حضر') return false;
          if (priorPresentStudentIds.has(entry.studentId)) return false;
          const welcomeAlertId = `palert_welcome_${entry.studentId}`.slice(0, 128);
          return !existingAlertMap.has(welcomeAlertId);
        });

        for (const entry of firstAttendanceCandidates) {
          const welcomeAlertId = `palert_welcome_${entry.studentId}`.slice(0, 128);
          let alreadyInFirestore = false;
          try {
            const snap = await getDoc(doc(db, 'parent_alerts', welcomeAlertId));
            alreadyInFirestore = snap.exists();
          } catch {
            // Permission error on getDoc implies doc belongs to another teacher or already exists; avoid duplicate write
            alreadyInFirestore = true;
          }
          if (alreadyInFirestore) continue;

          const targetStudent = students.find((st) => st.id === entry.studentId);
          const phone = isManagerOnly ? '' : targetStudent?.parentPhone || '';
          const welcomeTitle = `ترحيب بأول حضور: ${entry.studentName}`.slice(0, FIELD_LIMITS.titleMax);
          const welcomeVars = {
            studentName: entry.studentName,
            studentCode: entry.studentCode || targetStudent?.studentCode || '',
            gradeLevel: String(sessionPayload.gradeLevel || targetStudent?.gradeLevel || ''),
            groupName: String(sessionPayload.groupName || targetStudent?.groupName || ''),
            teacherName: String(sessionPayload.instructorName || ''),
            sessionTitle: String(sessionPayload.title || ''),
            sessionDate: String(sessionPayload.sessionDate || todayIsoDate()),
          };
          const renderedWithCenter = renderCenterTemplate(teacherWelcomeTemplate, {
            studentName: welcomeVars.studentName,
            groupName: welcomeVars.groupName,
            teacherName: welcomeVars.teacherName,
            date: welcomeVars.sessionDate,
            gradeLevel: welcomeVars.gradeLevel,
            attachmentLink: activeTemplates?.templateAttachments?.welcomeTemplate || '',
          });
          const welcomeMessage = renderWelcomeAlertTemplate(renderedWithCenter, welcomeVars).slice(
            0,
            1200
          );

          batch.set(doc(db, 'parent_alerts', welcomeAlertId), {
            studentId: entry.studentId.slice(0, 128),
            studentName: entry.studentName.slice(0, FIELD_LIMITS.fullNameMax),
            parentPhone: phone.slice(0, FIELD_LIMITS.parentPhoneMax),
            title: welcomeTitle,
            message: welcomeMessage,
            priority: 'عادي',
            status: 'جديد',
            teacherId: resolvedTeacherId,
            ownerId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          autoWelcomeAlertsCreated += 1;
          createdAlertsForSync.push({
            id: welcomeAlertId,
            studentId: entry.studentId,
            studentName: entry.studentName,
            parentPhone: phone,
            title: welcomeTitle,
            message: welcomeMessage,
            priority: 'عادي',
            status: 'جديد',
            teacherId: resolvedTeacherId,
            ownerId,
          });
          generatedAlertsPreview.push({
            id: welcomeAlertId,
            studentName: entry.studentName,
            parentPhone: phone,
            title: welcomeTitle,
            message: welcomeMessage,
            kind: 'welcome',
            sent: false,
          });
        }

        finalEntries.forEach((entry) => {
          const targetStudent = students.find((st) => st.id === entry.studentId);
          const phone = isManagerOnly ? '' : targetStudent?.parentPhone || '';
          const evaluation = evaluateEntryAlertReasons({
            entry,
            enabledCriteria,
            examMaxScore: effectiveMaxScore,
            rules: alertRules,
            methodology: resolvedMethodology,
            extendedRules: extendedAlertRules,
            assistantConfig: cfg,
          });

          const absAlertId = buildSessionAlertDocId(sessionId, entry.studentId, 'absence');
          const repAlertId = buildSessionAlertDocId(sessionId, entry.studentId, 'report');
          const absTaskId = `tsk_abs_${sessionId}_${entry.studentId}`.slice(0, 128);

          if (!evaluation.shouldNotify) {
            [absAlertId, repAlertId].forEach((staleId) => {
              const stale = existingAlertMap.get(staleId);
              if (stale && stale.status === 'جديد') {
                batch.delete(doc(db, 'parent_alerts', staleId));
              }
            });
            const existingAbsTask = existingTaskMap.get(absTaskId);
            if (existingAbsTask && !existingAbsTask.isDone) {
              batch.update(doc(db, 'teacher_tasks', absTaskId), {
                isDone: true,
                updatedAt: serverTimestamp(),
              });
            }
            return;
          }

          const alertId = evaluation.hasAbsenceIssue ? absAlertId : repAlertId;
          const oppositeId = evaluation.hasAbsenceIssue ? repAlertId : absAlertId;

          const fields = buildRuleTriggeredAlertFields({
            entry,
            parentPhone: phone,
            sessionTitle: String(sessionPayload.title),
            assessmentType,
            gradeLevel: String(sessionPayload.gradeLevel),
            sessionDate: String(sessionPayload.sessionDate),
            enabledCriteria,
            examMaxScore: effectiveMaxScore,
            rules: alertRules,
            evaluation,
            methodology: resolvedMethodology,
            extendedRules: extendedAlertRules,
            teacherId: resolvedTeacherId,
            ownerId,
          });

          if (evaluation.hasAbsenceIssue && activeTemplates?.absenceTemplate) {
            fields.message = renderCenterTemplate(activeTemplates.absenceTemplate, {
              studentName: entry.studentName,
              groupName: String(sessionPayload.groupName || sessionPayload.title || ''),
              teacherName: String(sessionPayload.instructorName || ''),
              date: String(sessionPayload.sessionDate || todayIsoDate()),
              gradeLevel: String(sessionPayload.gradeLevel || ''),
              count: 1,
              attachmentLink: activeTemplates?.templateAttachments?.absenceTemplate || '',
            });
          } else if (evaluation.hasLowScoreIssue && activeTemplates?.examTemplate) {
            const examScoreLabel =
              entry.examScore !== undefined && effectiveMaxScore > 0
                ? `${entry.examScore}/${effectiveMaxScore} (${calcExamPercentage(entry.examScore, effectiveMaxScore) ?? 0}%)`
                : 'أقل من الحد المطلوب';
            fields.message = renderCenterTemplate(activeTemplates.examTemplate, {
              studentName: entry.studentName,
              groupName: String(sessionPayload.groupName || sessionPayload.title || ''),
              teacherName: String(sessionPayload.instructorName || ''),
              date: String(sessionPayload.sessionDate || todayIsoDate()),
              gradeLevel: String(sessionPayload.gradeLevel || ''),
              score: examScoreLabel,
              attachmentLink: activeTemplates?.templateAttachments?.examTemplate || '',
            });
          } else if (cfg.messageMode === 'template' && evaluation.reasons.length > 0) {
            fields.message = renderAssistantTemplate(cfg.messageTemplate, {
              studentName: entry.studentName,
              count: evaluation.reasons.length,
              ruleTitle: evaluation.hasAbsenceIssue ? 'الغياب' : assessmentType,
              groupName: String(sessionPayload.groupName || sessionPayload.title || ''),
              teacherName: String(sessionPayload.instructorName || ''),
              periodDays: cfg.absencePeriodDays,
              dates: String(sessionPayload.sessionDate),
              threshold: evaluation.hasLowScoreIssue
                ? cfg.examThresholdPercent
                : cfg.absenceThreshold,
              gradeLevel: String(sessionPayload.gradeLevel),
            });
          }

          const existingTarget = existingAlertMap.get(alertId);
          const triggeredCats = detectRuleCategoriesFromAlert({
            id: alertId,
            title: fields.title,
            message: fields.message,
          });
          const hasExistingOpenDuplicate =
            !existingTarget &&
            triggeredCats.length > 0 &&
            triggeredCats.every((cat) => hasOpenRuleAlert(parentAlerts, entry.studentId, cat));

          if (!existingTarget && !hasExistingOpenDuplicate) {
            batch.set(doc(db, 'parent_alerts', alertId), {
              ...fields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            if (evaluation.hasAbsenceIssue) {
              autoAbsenceAlertsCreated += 1;
            } else {
              autoLowScoreAlertsCreated += 1;
            }
          } else if (
            existingTarget &&
            existingTarget.status === 'جديد' &&
            (existingTarget.title !== fields.title ||
              existingTarget.message !== fields.message ||
              existingTarget.priority !== fields.priority ||
              (existingTarget.parentPhone || '') !== fields.parentPhone)
          ) {
            batch.update(doc(db, 'parent_alerts', alertId), {
              studentId: fields.studentId,
              studentName: fields.studentName,
              parentPhone: fields.parentPhone,
              title: fields.title,
              message: fields.message,
              priority: fields.priority,
              status: existingTarget.status,
              teacherId: fields.teacherId,
              updatedAt: serverTimestamp(),
            });
            autoAlertsUpdated += 1;
          }

          const existingOpposite = existingAlertMap.get(oppositeId);
          if (existingOpposite && existingOpposite.status === 'جديد') {
            batch.delete(doc(db, 'parent_alerts', oppositeId));
          }

          if (!hasExistingOpenDuplicate) {
            createdAlertsForSync.push({
              id: alertId,
              ...(fields as Omit<ParentAlert, 'id'>),
              status: existingTarget?.status || fields.status,
            });
            generatedAlertsPreview.push({
              id: alertId,
              studentName: entry.studentName,
              parentPhone: phone,
              title: fields.title,
              message: fields.message,
              kind: evaluation.kind,
              sent: existingTarget?.status === 'تم الإرسال',
            });
          }

          if (evaluation.hasAbsenceIssue) {
            const existingAbsTask = existingTaskMap.get(absTaskId);
            if (!existingAbsTask) {
              attachTaskToBatch(batch, {
                taskId: absTaskId,
                title: `متابعة غياب الطالب ${entry.studentName} عن ${String(sessionPayload.title)}`,
                category: 'متابعة طالب',
                dueDate: String(sessionPayload.sessionDate),
                teacherId: resolvedTeacherId,
                ownerId,
              });
              autoTasksCreated += 1;
            } else if (existingAbsTask.isDone) {
              batch.update(doc(db, 'teacher_tasks', absTaskId), {
                isDone: false,
                updatedAt: serverTimestamp(),
              });
            }
          } else if (evaluation.hasLowScoreIssue) {
            const lowTaskId = `tsk_low_${sessionId}_${entry.studentId}`.slice(0, 128);
            if (!existingTaskMap.has(lowTaskId)) {
              attachTaskToBatch(batch, {
                taskId: lowTaskId,
                title: `مراجعة نقاط الضعف مع ${entry.studentName} (${entry.examPercentage ?? 0}%)`,
                category: 'متابعة طالب',
                dueDate: String(sessionPayload.sessionDate),
                teacherId: resolvedTeacherId,
                ownerId,
              });
              autoTasksCreated += 1;
            }
          }
        });
      }

      attachAuditToBatch(batch, auditActor, {
        action: editingSession ? 'session_update' : 'session_create',
        targetType: 'class_session',
        targetId: sessionId,
        targetName: resolvedTitle,
        teacherId: resolvedTeacherId,
        summary: `${
          editingSession
            ? resolvedFlowStatus === 'مكتملة'
              ? 'إنهاء واعتماد'
              : 'تحديث'
            : 'بدء'
        } ${assessmentType} «${resolvedTitle}» (${finalEntries.length} طالب · ${sessionPayload.sessionDate})`,
      });

      await batch.commit();

      if (resolvedFlowStatus === 'مكتملة' && !skipAlerts) {
        try {
          const normBatch = writeBatch(db);
          const existingSessIds = new Set(normalizedSessions.map((s) => s.id));
          const existingAttIds = new Set(normalizedAttendance.map((a) => a.id));
          attachNormalizedSessionToBatch(normBatch, {
            sessionId,
            groupId: String(sessionPayload.groupId || sessionPayload.groupName || ''),
            groupName: String(sessionPayload.groupName || ''),
            gradeLevel: String(sessionPayload.gradeLevel || ''),
            title: String(sessionPayload.title || ''),
            teacherId: resolvedTeacherId,
            date: String(sessionPayload.sessionDate),
            entries: finalEntries,
            existingNormalizedSessionIds: existingSessIds,
            existingNormalizedAttendanceIds: existingAttIds,
            ownerId,
          });
          await normBatch.commit();
        } catch {
          // Non-blocking normalized tables sync
        }
      }

      const savedSessionObj: ClassSession = {
        id: sessionId,
        title: String(sessionPayload.title),
        gradeLevel: String(sessionPayload.gradeLevel),
        groupName: String(sessionPayload.groupName),
        groupId: String(sessionPayload.groupId),
        instructorName: String(sessionPayload.instructorName),
        sessionDate: String(sessionPayload.sessionDate),
        sessionNotes: String(sessionPayload.sessionNotes),
        assessmentType,
        enabledCriteria,
        examMaxScore: examEnabled ? effectiveMaxScore : undefined,
        sessionStatus: resolvedFlowStatus,
        teacherId: resolvedTeacherId,
        entries: finalEntries,
        ownerId,
      };
      if (resolvedFlowStatus === 'مكتملة' && !skipAlerts && cfg.cardUpdateMode === 'auto_after_session') {
        void syncStudentsProgressToCards({
          targetStudentIds: finalEntries.map((x) => x.studentId),
          students,
          sessions: [...sessions.filter((s) => s.id !== sessionId), savedSessionObj],
          records,
          parentAlerts: [
            ...parentAlerts.filter((a) => !createdAlertsForSync.some((c) => c.id === a.id)),
            ...createdAlertsForSync,
          ],
          registrations,
          skipRecentAlertSync: isManagerOnly,
        });
      }

      lastAutoSavedSigRef.current = draftSignature;

      const summaryParts: string[] = [
        resolvedFlowStatus === 'مكتملة'
          ? `تم إنهاء وحفظ ${assessmentType} «${resolvedTitle}» بنجاح.`
          : `تم حفظ ${assessmentType} «${resolvedTitle}» (جارية).`,
      ];
      if (autoWelcomeAlertsCreated > 0) {
        summaryParts.push(`تم تجهيز ${autoWelcomeAlertsCreated} رسالة ترحيب لأول حضور في التنبيهات`);
      }
      if (autoAbsenceAlertsCreated > 0) {
        summaryParts.push(`تمت إضافة ${autoAbsenceAlertsCreated} تنبيه غياب في قسم التنبيهات للمراجعة`);
      }
      if (autoLowScoreAlertsCreated > 0) {
        summaryParts.push(`تمت إضافة ${autoLowScoreAlertsCreated} تنبيه نتيجة اختبار في قسم التنبيهات`);
      }
      if (autoAlertsUpdated > 0) {
        summaryParts.push(`وتحديث ${autoAlertsUpdated} تنبيه`);
      }
      if (autoTasksCreated > 0) {
        summaryParts.push(`وإضافة ${autoTasksCreated} مهمة متابعة`);
      }
      if (completedPrepTasks > 0) {
        summaryParts.push(`وإنهاء ${completedPrepTasks} مهمة تحضير`);
      }

      setEditingSession(savedSessionObj);
      if (isAuto) {
        setLastSavedSessionSnapshot(savedSessionObj);
        setAutoSaveState('saved');
        setAutoSavedAtLabel(
          new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
        );
      } else {
        setLastSavedSessionSnapshot(savedSessionObj);
        if (resolvedFlowStatus === 'مكتملة') {
          setAutomationBanner(summaryParts.join(' · '));
          setRecentAutoAlerts(generatedAlertsPreview);
        }
        if (closeAfter) {
          setShowEditor(false);
          setEditingSession(null);
          setFlowStage('setup');
        } else {
          setAutoSaveState('saved');
          setAutoSavedAtLabel(
            new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
          );
        }
      }
      return true;
    } catch (err) {
      if (isAuto) {
        setAutoSaveState('idle');
      }
      handleFirestoreError(
        err,
        editingSession ? OperationType.UPDATE : OperationType.CREATE,
        path
      );
      return false;
    } finally {
      if (!isAuto) {
        setSaving(false);
      }
    }
  };

  persistSessionRef.current = persistSession;

  React.useEffect(() => {
    if (!showEditor || flowStage === 'setup') {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      return;
    }

    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      lastAutoSavedSigRef.current = draftSignature;
      return;
    }

    if (!autoSaveEnabled || !title.trim() || visibleStudents.length === 0) {
      return;
    }

    if (!draftSignature || draftSignature === lastAutoSavedSigRef.current) {
      return;
    }

    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      void persistSessionRef.current?.({
        closeAfter: false,
        isAuto: true,
        targetStatus: flowStage === 'live' ? 'جارية' : 'مكتملة',
        skipAlerts: true,
      });
    }, 900);

    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    autoSaveEnabled,
    showEditor,
    flowStage,
    draftSignature,
    title,
    visibleStudents.length,
  ]);

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    // Saving the session only records it. Starting it is a separate action the teacher takes later.
    await persistSession({
      closeAfter: true,
      isAuto: false,
      targetStatus: 'لم تبدأ',
      skipAlerts: false,
    });
  };

  const startSavedSession = async (sess: ClassSession) => {
    try {
      await updateDoc(doc(db, 'class_sessions', sess.id), {
        sessionStatus: 'جارية',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `class_sessions/${sess.id}`);
    }
    openEditSession({ ...sess, sessionStatus: 'جارية' });
  };

  const handleReanalyzeSession = async (sess: ClassSession) => {
    if (!ownerId || reanalyzingSessionId) return;
    const targetIds = new Set(sess.entries.map((e) => e.studentId));
    const targetStudents = students.filter((st) => targetIds.has(st.id));

    if (targetStudents.length === 0) {
      setReanalysisError('لا يوجد طلاب مرتبطون بهذه الحصة لإعادة التحليل.');
      return;
    }

    setReanalyzingSessionId(sess.id);
    setReanalysisError(null);
    setReanalysisDoneMessage(null);
    setReanalysisProgress(`جاري تحضير تحليل ${targetStudents.length} طالب...`);

    let completed = 0;
    try {
      const mergedSessions = [...sessions.filter((s) => s.id !== sess.id), sess];
      for (const student of targetStudents) {
        setReanalysisProgress(
          `جاري إعادة تحليل الطالب ${completed + 1} من ${targetStudents.length}: ${student.fullName}...`
        );
        const evaluation = buildStudentAnalysisEvaluation({
          student,
          enrollmentCards,
          registrations,
          sessions: mergedSessions,
          records,
          parentAlerts,
          methodology: resolvedMethodology,
          assistantConfig: cfg,
        });
        await generateAndSaveStudentAnalysis({
          student,
          evaluation,
          teacherId: scopedTeacher?.id || sess.teacherId || student.teacherId || '',
          ownerId,
        });
        completed += 1;
      }
      setReanalysisDoneMessage(
        `تم إعادة تحليل ${completed} طالب في «${sess.title}» وحفظ النتائج في سجل التحليل.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'تعذر إكمال إعادة تحليل طلاب الحصة.';
      setReanalysisError(
        completed > 0
          ? `تم تحليل ${completed} طالب ثم توقفت العملية: ${msg}`
          : msg
      );
    } finally {
      setReanalyzingSessionId(null);
      setReanalysisProgress(null);
    }
  };

  const handleManualSyncSessionCards = async (sess: ClassSession) => {
    if (syncingManualCards) return;
    setSyncingManualCards(true);
    setManualCardSyncNotice(null);
    try {
      const mergedSessions = [...sessions.filter((s) => s.id !== sess.id), sess];
      const updatedCount = await syncStudentsProgressToCards({
        targetStudentIds: sess.entries.map((e) => e.studentId),
        students,
        sessions: mergedSessions,
        records,
        parentAlerts,
        registrations,
        skipRecentAlertSync: isManagerOnly,
      });
      setManualCardSyncNotice(
        updatedCount > 0
          ? `تم تحديث بطاقة ${updatedCount} طالب في «${sess.title}» يدوياً.`
          : `بطاقات طلاب «${sess.title}» محدّثة بالفعل.`
      );
    } catch (err) {
      setReanalysisError(
        err instanceof Error ? err.message : 'تعذر تحديث بطاقات طلاب الحصة يدوياً.'
      );
    } finally {
      setSyncingManualCards(false);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    const path = `class_sessions/${sessionId}`;
    const targetSess = sessions.find((s) => s.id === sessionId);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'class_sessions', sessionId));
      attachAuditToBatch(batch, auditActor, {
        action: 'session_delete',
        targetType: 'class_session',
        targetId: sessionId,
        targetName: targetSess?.title || sessionId,
        teacherId: scopedTeacher?.id || targetSess?.teacherId || '',
        summary: `حذف كشف حصة «${targetSess?.title || sessionId}»`,
      });
      await batch.commit();
      try {
        const cleanSessId = sanitizeFirestoreId(sessionId);
        const hasNormSess = normalizedSessions.some((s) => s.id === cleanSessId);
        const matchingAtts = normalizedAttendance.filter((a) => a.session_id === cleanSessId);
        const entryAttIds = (targetSess?.entries || []).map((e) =>
          buildNormalizedAttendanceDocId(cleanSessId, sanitizeFirestoreId(e.studentId))
        );
        const existingAttIdSet = new Set(normalizedAttendance.map((a) => a.id));
        const attIdsToDelete = Array.from(
          new Set([
            ...matchingAtts.map((a) => a.id),
            ...entryAttIds.filter((id) => existingAttIdSet.has(id)),
          ])
        );
        if (hasNormSess || attIdsToDelete.length > 0) {
          const normDeleteBatch = writeBatch(db);
          if (hasNormSess) {
            normDeleteBatch.delete(doc(db, 'sessions', cleanSessId));
          }
          attIdsToDelete.forEach((aid) => {
            normDeleteBatch.delete(doc(db, 'attendance', aid));
          });
          await normDeleteBatch.commit();
        }
      } catch {
        // Non-blocking normalized cleanup
      }
      if (expandedSessionId === sessionId) setExpandedSessionId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const copySessionSummary = async (sess: ClassSession) => {
    const present = sess.entries.filter((e) => e.attendance === 'حضر').length;
    const excused = sess.entries.filter((e) => e.attendance === 'اعتذر');
    const absent = sess.entries.filter((e) => e.attendance === 'غاب');
    const totalPaid = sess.entries.reduce((sum, e) => sum + (e.tuitionPaidAmount || 0), 0);

    const scoredEntries = sess.entries.filter(
      (e) => e.examScore !== undefined && (e.examMaxScore || sess.examMaxScore)
    );
    const avgPct =
      scoredEntries.length > 0
        ? Math.round(
            scoredEntries.reduce(
              (sum, e) =>
                sum +
                (e.examPercentage ??
                  calcExamPercentage(e.examScore, e.examMaxScore ?? sess.examMaxScore) ??
                  0),
              0
            ) / scoredEntries.length
          )
        : null;

    const lines = [
      `تقرير ${sess.assessmentType || 'حصة'}: ${sess.title}`,
      `الصف: ${sess.gradeLevel}${sess.groupName ? ` - ${sess.groupName}` : ''}`,
      `التاريخ: ${sess.sessionDate}`,
      `الحضور: ${present} | اعتذر: ${excused.length} | لم يحضر: ${absent.length}`,
    ];

    if (avgPct !== null) {
      lines.push(`متوسط نسبة الامتحان: ${avgPct}% (الدرجة من ${sess.examMaxScore || '—'})`);
    }
    if (totalPaid > 0) {
      lines.push(`إجمالي المصاريف المحصلة: ${totalPaid} ج.م`);
    }

    if (scoredEntries.length > 0) {
      lines.push('--- درجات الطلاب والنسب المئوية ---');
      scoredEntries.forEach((e) => {
        const maxS = e.examMaxScore ?? sess.examMaxScore ?? 100;
        const pct = e.examPercentage ?? calcExamPercentage(e.examScore, maxS) ?? 0;
        lines.push(`• ${e.studentName}: ${e.examScore}/${maxS} (${pct}%)`);
      });
    }

    if (absent.length > 0 || excused.length > 0) {
      lines.push('--- الغياب والاعتذارات ---');
      [...excused, ...absent].forEach((e) => {
        lines.push(
          `• ${e.studentName}: ${e.attendance === 'غاب' ? 'لم يحضر' : e.attendance}${
            e.absenceReason ? ` (${e.absenceReason})` : ''
          }`
        );
      });
    }

    await navigator.clipboard.writeText(lines.join('\n'));
    setCopiedId(sess.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const exportSessionCsv = (sess: ClassSession) => {
    const headers = [
      'اسم الطالب',
      'الحضور',
      'سبب الغياب أو الاعتذار',
      'حالة المصاريف',
      'المصاريف المدفوعة اليوم',
      'الواجب',
      'المذاكرة',
      'التسميع',
      'النشاط التفاعلي',
      'درجة الامتحان',
      'النهاية العظمى',
      'النسبة المئوية %',
      'ملاحظات الحصة',
    ];
    const rows = sess.entries.map((e) => {
      const maxS = e.examMaxScore ?? sess.examMaxScore ?? '';
      const pct =
        e.examScore !== undefined && maxS
          ? `${e.examPercentage ?? calcExamPercentage(e.examScore, Number(maxS)) ?? 0}%`
          : '';
      return [
        e.studentName,
        e.attendance === 'غاب' ? 'لم يحضر' : e.attendance,
        e.absenceReason || '',
        e.feeStatus || (e.tuitionPaidAmount > 0 ? 'دفع' : 'لم يدفع'),
        String(e.tuitionPaidAmount || 0),
        e.homeworkStatus,
        e.studiedStatus,
        e.recitationStatus || '',
        e.activityStatus || '',
        e.examScore !== undefined ? String(e.examScore) : '',
        String(maxS),
        pct,
        e.notes || '',
      ]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(',');
    });
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `session_${sess.sessionDate}_${sess.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredSessions = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return sessions.filter((s) => {
      const selectedProfile =
        !scopedTeacher && activeSheetTeacherId !== 'all'
          ? teacherProfiles.find((tp) => tp.id === activeSheetTeacherId) || null
          : null;
      const matchTeacher = scopedTeacher
        ? s.teacherId === scopedTeacher.id ||
          matchesSubjectFilter(s.instructorName, scopedTeacher.name) ||
          matchesSubjectFilter(s.title, scopedTeacher.subject)
        : !selectedProfile ||
          s.teacherId === selectedProfile.id ||
          matchesSubjectFilter(s.instructorName, selectedProfile.name) ||
          matchesSubjectFilter(s.title, selectedProfile.subject);
      const matchGrade = historyGrade === 'الكل' || s.gradeLevel === historyGrade;
      const effectiveType = s.assessmentType || 'حصة';
      const matchType =
        historyTypeFilter === 'الكل' ||
        (historyTypeFilter === 'حصة'
          ? LEGACY_SESSION_EQUIVALENT_TYPES.includes(effectiveType)
          : effectiveType === historyTypeFilter);
      const matchSearch =
        !q ||
        s.title.toLowerCase().includes(q) ||
        (s.groupName || '').toLowerCase().includes(q) ||
        s.sessionDate.includes(q);
      return matchTeacher && matchGrade && matchType && matchSearch;
    });
  }, [sessions, scopedTeacher, activeSheetTeacherId, teacherProfiles, historyGrade, historyTypeFilter, historySearch]);

  const activeStudent = useMemo(
    () =>
      activeStudentId
        ? visibleStudents.find((s) => s.id === activeStudentId) ||
          teacherSheetStudents.find((s) => s.id === activeStudentId) ||
          null
        : null,
    [activeStudentId, visibleStudents, teacherSheetStudents]
  );

  const finishDisplayStudents = useMemo(() => {
    if (finishFilter === 'all') return visibleStudents;
    return visibleStudents.filter((s) => {
      const entry = entriesMap[s.id] || buildDefaultEntry(s);
      if (finishFilter === 'present') return entry.attendance === 'حضر';
      return entry.attendance !== 'حضر';
    });
  }, [visibleStudents, entriesMap, finishFilter]);

  const checkedInStudents = useMemo(
    () =>
      checkedInIds
        .map(
          (id) =>
            visibleStudents.find((s) => s.id === id) ||
            teacherSheetStudents.find((s) => s.id === id) ||
            null
        )
        .filter((x): x is Student => Boolean(x)),
    [checkedInIds, visibleStudents, teacherSheetStudents]
  );

  const renderSingleStudentCard = (
    student: Student,
    options?: { idx?: number; isLiveFocus?: boolean }
  ) => {
    const entry = entriesMap[student.id] || buildDefaultEntry(student);
    const needsReason = hasCriterion('attendance') && entry.attendance !== 'حضر';
    const livePct = calcExamPercentage(entry.examScore, effectiveMaxScore);
    const tier =
      livePct !== null
        ? getPercentageTierLabel(livePct, resolvedMethodology.thresholds)
        : null;

    return (
      <div
        key={student.id}
        className={`p-4 rounded-xl border transition-colors space-y-4 ${
          options?.isLiveFocus
            ? 'bg-white border-[#0D6E52] ring-2 ring-[#0D6E52]/20 shadow-sm'
            : entry.attendance === 'غاب'
            ? 'bg-[#FEF2F2]/40 border-[#FECACA]'
            : entry.attendance === 'اعتذر'
            ? 'bg-[#FFFBEB]/60 border-[#FDE68A]'
            : 'bg-[#FAF8F5] border-[#E5E0D5]'
        }`}
      >
        {/* Student Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#E5E0D5]/80">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {options?.idx !== undefined && (
              <span className="font-mono text-xs text-[#8A641E] font-semibold tabular-nums">
                {String(options.idx + 1).padStart(2, '0')}
              </span>
            )}
            <span className="font-display text-base font-bold text-[#0F1E2E] truncate">
              {student.fullName}
            </span>
            <span className="text-xs font-mono text-[#64748B] tabular-nums">
              #{student.studentCode}
            </span>
            {student.groupName && (
              <span className="text-[11px] text-[#4A5568]">· {student.groupName}</span>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs shrink-0">
            {options?.isLiveFocus && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ECFDF5] text-[#0D6E52] font-bold">
                <UserCheck className="w-3.5 h-3.5" />
                <span>حضر الحصة</span>
              </span>
            )}
            {livePct !== null && tier && (
              <span className={`font-mono font-bold tabular-nums ${tier.colorClass}`}>
                {livePct}% ({tier.label})
              </span>
            )}
          </div>
        </div>

        {/* Dynamic Active Criteria Grid (ONLY enabled criteria) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-start">
          {/* 1. الحضور والغياب */}
          {hasCriterion('attendance') && (
            <div>
              <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                الحضور والغياب
              </label>
              <div className="grid grid-cols-3 gap-2">
                {SESSION_ATTENDANCE_OPTIONS.map((opt: SessionAttendanceStatus) => {
                  const active = entry.attendance === opt;
                  const activeStyle =
                    opt === 'حضر'
                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                      : opt === 'اعتذر'
                      ? 'bg-[#B45309] text-white border-[#B45309]'
                      : 'bg-[#B91C1C] text-white border-[#B91C1C]';
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() =>
                        updateStudentEntry(student, {
                          attendance: opt,
                          absenceReason: opt === 'حضر' ? '' : entry.absenceReason,
                        })
                      }
                      className={`min-h-[44px] py-2 px-2 text-xs font-bold rounded-xl border cursor-pointer transition-colors ${
                        active
                          ? activeStyle
                          : 'bg-white border-[#D8D1C4] text-[#334155] hover:bg-[#F3F0EA]'
                      }`}
                    >
                      {opt === 'غاب' ? 'لم يحضر' : opt}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. تسميع */}
          {hasCriterion('recitation') && (
            <div>
              <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                تسميع
              </label>
              <div className="grid grid-cols-3 gap-2">
                {SESSION_RECITATION_OPTIONS.map((recOpt: SessionRecitationStatus) => {
                  const active = (entry.recitationStatus || 'أتقن التسميع') === recOpt;
                  const activeStyle =
                    recOpt === 'أتقن التسميع'
                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                      : recOpt === 'تسميع متوسط'
                      ? 'bg-[#B45309] text-white border-[#B45309]'
                      : 'bg-[#B91C1C] text-white border-[#B91C1C]';
                  return (
                    <button
                      key={recOpt}
                      type="button"
                      onClick={() =>
                        updateStudentEntry(student, { recitationStatus: recOpt })
                      }
                      className={`min-h-[44px] py-2 px-2 text-[11px] font-bold rounded-xl border cursor-pointer ${
                        active
                          ? activeStyle
                          : 'bg-white border-[#D8D1C4] text-[#334155]'
                      }`}
                    >
                      {recOpt}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. واجب */}
          {hasCriterion('homework') && (
            <div>
              <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                واجب
              </label>
              <div className="grid grid-cols-2 gap-2">
                {SESSION_HOMEWORK_OPTIONS.map((hw: SessionHomeworkStatus) => {
                  const active = entry.homeworkStatus === hw;
                  const activeStyle =
                    hw === 'عمل الواجب'
                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                      : hw === 'لم يعمل الواجب'
                      ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                      : hw === 'غير مكتمل'
                      ? 'bg-[#B45309] text-white border-[#B45309]'
                      : 'bg-[#475569] text-white border-[#475569]';
                  return (
                    <button
                      key={hw}
                      type="button"
                      onClick={() =>
                        updateStudentEntry(student, { homeworkStatus: hw })
                      }
                      className={`min-h-[44px] py-2 px-2 text-[11px] font-bold rounded-xl border cursor-pointer ${
                        active
                          ? activeStyle
                          : 'bg-white border-[#D8D1C4] text-[#334155]'
                      }`}
                    >
                      {hw}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4. امتحان الحصة / الامتحان الشامل */}
          {examEnabled && (
            <div>
              <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                {assessmentType === 'امتحان شامل' ? 'درجة الامتحان الشامل' : 'درجة امتحان الحصة'} (من{' '}
                {effectiveMaxScore})
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={10000}
                  step="0.5"
                  value={entry.examScore !== undefined ? entry.examScore : ''}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === '') {
                      updateStudentEntry(student, {
                        examScore: undefined,
                        examPercentage: undefined,
                      });
                    } else {
                      const val = Math.max(0, Number(raw) || 0);
                      updateStudentEntry(student, {
                        examScore: val,
                        examMaxScore: effectiveMaxScore,
                        examPercentage:
                          calcExamPercentage(val, effectiveMaxScore) ?? 0,
                      });
                    }
                  }}
                  placeholder={`الدرجة / ${effectiveMaxScore}`}
                  className="flex-1 min-h-[44px] px-3 py-2 bg-white border border-[#D8D1C4] rounded-xl text-sm font-mono font-bold tabular-nums"
                />
                <div className="w-24 min-h-[44px] flex items-center justify-center px-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl font-mono text-sm font-bold tabular-nums">
                  {livePct !== null && tier ? (
                    <span className={tier.colorClass}>{livePct}%</span>
                  ) : (
                    <span className="text-[#94A3B8]">— %</span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 5. تقييم */}
          {hasCriterion('activity') && (
            <div>
              <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                تقييم
              </label>
              <div className="grid grid-cols-2 gap-2">
                {SESSION_ACTIVITY_OPTIONS.map((actOpt: SessionActivityStatus) => {
                  const active = (entry.activityStatus || 'متفاعل') === actOpt;
                  const activeStyle =
                    actOpt === 'تفاعل ممتاز'
                      ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                      : actOpt === 'متفاعل'
                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                      : actOpt === 'مشاركة محدودة'
                      ? 'bg-[#B45309] text-white border-[#B45309]'
                      : 'bg-[#B91C1C] text-white border-[#B91C1C]';
                  return (
                    <button
                      key={actOpt}
                      type="button"
                      onClick={() =>
                        updateStudentEntry(student, { activityStatus: actOpt })
                      }
                      className={`min-h-[44px] py-2 px-2 text-[11px] font-bold rounded-xl border cursor-pointer ${
                        active
                          ? activeStyle
                          : 'bg-white border-[#D8D1C4] text-[#334155]'
                      }`}
                    >
                      {actOpt}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Optional Extra Criteria (Fees / Studied / Custom) when enabled */}
          {hasCriterion('fees') && (
            <div>
              <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                المصاريف اليوم
              </label>
              <div className="grid grid-cols-3 gap-2 mb-2">
                {SESSION_FEE_STATUS_OPTIONS.map((opt: SessionFeeStatus) => {
                  const active = (entry.feeStatus || 'لم يدفع') === opt;
                  const activeStyle =
                    opt === 'دفع'
                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                      : opt === 'دفع جزئي'
                      ? 'bg-[#B45309] text-white border-[#B45309]'
                      : 'bg-[#475569] text-white border-[#475569]';
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() =>
                        updateStudentEntry(student, {
                          feeStatus: opt,
                          tuitionPaidAmount:
                            opt === 'لم يدفع' ? 0 : entry.tuitionPaidAmount,
                        })
                      }
                      className={`min-h-[42px] py-1.5 px-1.5 text-[11px] font-bold rounded-xl border cursor-pointer ${
                        active
                          ? activeStyle
                          : 'bg-white border-[#D8D1C4] text-[#334155]'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
              {entry.feeStatus !== 'لم يدفع' && (
                <div className="relative">
                  <Banknote className="w-4 h-4 text-[#8A641E] absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={entry.tuitionPaidAmount || ''}
                    onChange={(e) => {
                      const amt = Math.max(0, Number(e.target.value) || 0);
                      updateStudentEntry(student, {
                        tuitionPaidAmount: amt,
                        feeStatus: amt > 0 ? entry.feeStatus || 'دفع' : 'لم يدفع',
                      });
                    }}
                    placeholder="المبلغ المدفوع (ج.م)"
                    className="w-full min-h-[42px] pr-9 pl-3 py-1.5 bg-white border border-[#D8D1C4] rounded-xl text-xs font-mono"
                  />
                </div>
              )}
            </div>
          )}

          {hasCriterion('studied') && (
            <div>
              <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                المذاكرة والاستعداد
              </label>
              <div className="grid grid-cols-3 gap-2">
                {SESSION_STUDIED_OPTIONS.map((st: SessionStudiedStatus) => {
                  const active = entry.studiedStatus === st;
                  const activeStyle =
                    st === 'كان مذاكر'
                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                      : st === 'نصف مذاكرة'
                      ? 'bg-[#B45309] text-white border-[#B45309]'
                      : 'bg-[#B91C1C] text-white border-[#B91C1C]';
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        updateStudentEntry(student, { studiedStatus: st })
                      }
                      className={`min-h-[42px] py-1.5 px-1.5 text-[11px] font-bold rounded-xl border cursor-pointer ${
                        active
                          ? activeStyle
                          : 'bg-white border-[#D8D1C4] text-[#334155]'
                      }`}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {customCriteria.map((cc) => {
            const ratings = extractCustomRatingsFromNotes(entry.notes);
            const currentVal = ratings[cc.key];
            return (
              <div key={cc.key}>
                <label className="block text-[11px] font-bold text-[#0D6E52] mb-1.5">
                  {cc.label}
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {CUSTOM_RATING_SCORE_OPTIONS.map((opt) => {
                    const active = currentVal === opt.score;
                    const activeStyle =
                      opt.score >= 75
                        ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                        : opt.score >= 50
                        ? 'bg-[#B45309] text-white border-[#B45309]'
                        : 'bg-[#B91C1C] text-white border-[#B91C1C]';
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() =>
                          updateStudentEntry(student, {
                            notes: updateCustomRatingInNotes(
                              entry.notes,
                              cc.key,
                              active ? null : opt.score
                            ),
                          })
                        }
                        className={`min-h-[42px] py-1.5 px-1.5 text-[11px] font-bold rounded-xl border cursor-pointer ${
                          active
                            ? activeStyle
                            : 'bg-white border-[#D8D1C4] text-[#334155]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Absence Reason (shown if absent or excused) */}
        {needsReason && (
          <div className="p-3 bg-white border border-[#F59E0B]/40 rounded-xl space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-[#92400E]">
                سبب {entry.attendance === 'اعتذر' ? 'الاعتذار' : 'الغياب'} (اختياري)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ABSENCE_REASON_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      updateStudentEntry(student, { absenceReason: chip })
                    }
                    className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer ${
                      entry.absenceReason === chip
                        ? 'bg-[#0F1E2E] text-white border-[#0F1E2E]'
                        : 'bg-[#FAF8F5] text-[#4A5568] border-[#D8D1C4]'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="text"
              maxLength={200}
              value={entry.absenceReason || ''}
              onChange={(e) =>
                updateStudentEntry(student, { absenceReason: e.target.value })
              }
              placeholder="اكتب سبب الغياب أو الاعتذار..."
              className="w-full min-h-[40px] px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
            />
          </div>
        )}

        {/* Teacher Note */}
        <div>
          <input
            type="text"
            maxLength={300}
            value={stripCustomRatingsFromNotes(entry.notes)}
            onChange={(e) =>
              updateStudentEntry(student, {
                notes: updateHumanNotesPreservingTags(entry.notes, e.target.value),
              })
            }
            placeholder="ملاحظة سريعة على الطالب في هذه الحصة (اختياري)..."
            className="w-full min-h-[40px] px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-xl text-xs"
          />
        </div>

        {/* Save & Next Code button when opened in Live Code mode */}
        {options?.isLiveFocus && (
          <div className="pt-2 border-t border-[#E5E0D5] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            <span className="text-[11px] text-[#4A5568]">
              يتم الحفظ تلقائياً — اضغط «حفظ والكود التالي» للرجوع لحقل الكود مباشرة.
            </span>
            <button
              type="button"
              onClick={() => {
                void persistSession({
                  closeAfter: false,
                  isAuto: true,
                  targetStatus: 'جارية',
                  skipAlerts: true,
                });
                setActiveStudentId(null);
                window.setTimeout(() => codeInputRef.current?.focus(), 40);
              }}
              className="min-h-[46px] px-5 py-2.5 bg-[#0F1E2E] text-white text-xs font-bold rounded-xl hover:bg-[#1A2F45] cursor-pointer"
            >
              حفظ والكود التالي
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header + Two Session Options ONLY («حصة» & «امتحان شامل») */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0F1E2E]">
            الحصص والامتحان الشامل
          </h2>
          <p className="text-xs sm:text-sm text-[#4A5568]">
            اختر «حصة» أو «امتحان شامل»، حدد بنود التقييم، ثم ابدأ الرصد بالكود في شاشة واحدة متصلة.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => openNewSession(null, 'حصة')}
            className="min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-bold rounded-xl hover:opacity-95 cursor-pointer whitespace-nowrap"
          >
            <BookOpenCheck className="w-4 h-4 text-[#F5D08A]" />
            <span>حصة</span>
          </button>
          <button
            type="button"
            onClick={() => openNewSession(null, 'امتحان شامل')}
            className="min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#9E7221] text-white text-sm font-bold rounded-xl hover:opacity-95 cursor-pointer whitespace-nowrap"
          >
            <Award className="w-4 h-4" />
            <span>امتحان شامل</span>
          </button>
        </div>
      </div>

      {showMethodologyModal && (
        <MethodologySettingsPanel
          teacherId={targetMethodTeacherId}
          teacherName={
            scopedTeacher?.name ||
            teacherProfiles.find((t) => t.id === targetMethodTeacherId)?.name ||
            'المعلم'
          }
          methodology={resolvedMethodology}
          ownerId={ownerId}
          onClose={() => setShowMethodologyModal(false)}
          onSaved={(savedCfg) => setMethodologyOverride(savedCfg)}
        />
      )}

      {!scopedTeacher && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-3.5 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-[#8A641E] inline-flex items-center gap-1.5 ml-1">
            <FileSpreadsheet className="w-4 h-4" />
            <span>الشيت النشط:</span>
          </span>
          <button
            type="button"
            onClick={() => setActiveSheetTeacherId('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
              activeSheetTeacherId === 'all'
                ? 'bg-[#0F1E2E] text-white'
                : 'bg-[#FAF8F5] text-[#4A5568] border border-[#E5E0D5]'
            }`}
          >
            كل المعلمين
          </button>
          {teacherProfiles.map((tp) => {
            const active = activeSheetTeacherId === tp.id;
            return (
              <button
                key={tp.id}
                type="button"
                onClick={() => setActiveSheetTeacherId(tp.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0B3B32] text-white'
                    : 'bg-[#FAF8F5] text-[#0F1E2E] border border-[#D8D1C4] hover:border-[#0B3B32]'
                }`}
              >
                شيت {tp.name} · {tp.subject}
              </button>
            );
          })}
        </div>
      )}

      {automationBanner && (
        <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#10B981]/30 flex flex-wrap items-center justify-between gap-3 text-xs text-[#065F46]">
          <span className="font-semibold">{automationBanner}</span>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {lastSavedSessionSnapshot && cfg.cardUpdateMode === 'manual' && (
              <button
                type="button"
                disabled={syncingManualCards}
                onClick={() => void handleManualSyncSessionCards(lastSavedSessionSnapshot)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B3B32] text-white font-semibold hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingManualCards ? 'animate-spin' : ''}`} />
                <span>
                  {syncingManualCards ? 'جاري تحديث البطاقات...' : 'تحديث بطاقة الطالب'}
                </span>
              </button>
            )}
            {lastSavedSessionSnapshot && (
              <button
                type="button"
                disabled={Boolean(reanalyzingSessionId)}
                onClick={() => void handleReanalyzeSession(lastSavedSessionSnapshot)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F1E2E] text-white font-semibold hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>
                  {reanalyzingSessionId === lastSavedSessionSnapshot.id
                    ? 'جاري التحليل...'
                    : 'إعادة تحليل طلاب الحصة'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAutomationBanner(null)}
              className="text-[#065F46] hover:opacity-75 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {manualCardSyncNotice && (
        <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#10B981]/35 flex items-center justify-between gap-3 text-xs text-[#065F46]">
          <span className="font-semibold">{manualCardSyncNotice}</span>
          <button
            type="button"
            onClick={() => setManualCardSyncNotice(null)}
            className="text-[#065F46] hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {reanalysisProgress && (
        <div className="p-3.5 rounded-xl bg-[#FAF5EB] border border-[#9E7221]/35 flex items-center gap-2.5 text-xs font-semibold text-[#8A641E]">
          <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
          <span>{reanalysisProgress}</span>
        </div>
      )}

      {reanalysisDoneMessage && (
        <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#10B981]/35 flex items-center justify-between gap-3 text-xs text-[#065F46]">
          <span className="font-semibold">{reanalysisDoneMessage}</span>
          <button
            type="button"
            onClick={() => setReanalysisDoneMessage(null)}
            className="text-[#065F46] hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {reanalysisError && (
        <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between gap-3 text-xs text-[#B91C1C]">
          <span className="font-semibold">{reanalysisError}</span>
          <button
            type="button"
            onClick={() => setReanalysisError(null)}
            className="text-[#B91C1C] hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {recentAutoAlerts.length > 0 && (
        <div className="bg-[#FAF5EB] border border-[#9E7221]/50 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <BellRing className="w-5 h-5 text-[#9E7221] shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-[#0F1E2E]">
                  تمت إضافة {recentAutoAlerts.length} تنبيه إلى قسم التنبيهات
                </h3>
                <p className="text-xs text-[#4A5568] mt-0.5">
                  لا يتم إرسال أي رسالة تلقائياً. يمكنك مراجعة الرسائل وإرسالها يدوياً من قسم التنبيهات.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onNavigateToAlerts && (
                <button
                  type="button"
                  onClick={() => onNavigateToAlerts('pending')}
                  className="min-h-[40px] px-4 py-2 bg-[#0F1E2E] text-white text-xs font-bold rounded-xl hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap"
                >
                  مراجعة وإرسال من قسم التنبيهات
                </button>
              )}
              <button
                type="button"
                onClick={() => setRecentAutoAlerts([])}
                className="p-2 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {recentAutoAlerts.map((item) => (
              <span
                key={item.id}
                className="px-2.5 py-1 bg-white border border-[#E5E0D5] rounded-lg text-xs font-semibold text-[#0F1E2E]"
              >
                {item.studentName}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Connected Single-Screen Mobile-First Session Flow */}
      {showEditor && (
        <form
          onSubmit={handleSaveSession}
          className="bg-white border border-[#9E7221]/50 rounded-2xl p-4 sm:p-6 space-y-5"
        >
          {/* Top Flow Header & Progress Bar */}
          <div className="space-y-3 pb-3 border-b border-[#E5E0D5]">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[#8A641E]">
                  {flowStage === 'setup'
                    ? 'الخطوة 1 من 3 · إعداد الحصة وبنود التقييم'
                    : flowStage === 'live'
                    ? 'الخطوة 2 من 3 · الحصة جارية (الرصد بالكود)'
                    : 'الخطوة 3 من 3 · إنهاء الحصة ومراجعة جميع الطلاب'}
                </p>
                <h3 className="font-display text-lg sm:text-xl font-bold text-[#0F1E2E] truncate">
                  {title.trim() || `${assessmentType} · ${groupName || gradeLevel}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="p-2 text-[#64748B] hover:text-[#0F1E2E] rounded-lg cursor-pointer shrink-0"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 3-Step Connected Indicator */}
            <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setFlowStage('setup')}
                className={`py-2 px-2 rounded-xl border transition-colors cursor-pointer ${
                  flowStage === 'setup'
                    ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                    : 'bg-[#FAF8F5] text-[#4A5568] border-[#E5E0D5]'
                }`}
              >
                1. الإعداد والبنود
              </button>
              <button
                type="button"
                disabled={!editingSession && flowStage === 'setup'}
                onClick={() => setFlowStage('live')}
                className={`py-2 px-2 rounded-xl border transition-colors cursor-pointer disabled:opacity-50 ${
                  flowStage === 'live'
                    ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                    : 'bg-[#FAF8F5] text-[#4A5568] border-[#E5E0D5]'
                }`}
              >
                2. الرصد بالكود
              </button>
              <button
                type="button"
                disabled={!editingSession && flowStage === 'setup'}
                onClick={() => {
                  setActiveStudentId(null);
                  setFlowStage('finish');
                }}
                className={`py-2 px-2 rounded-xl border transition-colors cursor-pointer disabled:opacity-50 ${
                  flowStage === 'finish'
                    ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                    : 'bg-[#FAF8F5] text-[#4A5568] border-[#E5E0D5]'
                }`}
              >
                3. إنهاء الحصة
              </button>
            </div>
          </div>

          {/* STAGE 1: SETUP + GROUP + DATE + MULTI-SELECT CRITERIA + START BUTTON */}
          {flowStage === 'setup' && (
            <div className="space-y-5">
              {/* Type Choice: ONLY «حصة» or «امتحان شامل» */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#0F1E2E]">
                  1. نوع التقييم
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {SESSION_ASSESSMENT_TYPES.map((t) => {
                    const active = assessmentType === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => handleSelectAssessmentType(t)}
                        className={`min-h-[48px] py-3 px-4 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                            : 'bg-[#FAF8F5] text-[#334155] border-[#D8D1C4] hover:border-[#0B3B32]'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Group & Date & Basic Metadata (Mobile-First Grid) */}
              <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#0F1E2E] mb-1">
                      المجموعة *
                    </label>
                    <select
                      value={groupId}
                      onChange={(e) => {
                        const gId = e.target.value;
                        setGroupId(gId);
                        const g = groups.find((item) => item.id === gId);
                        if (g) {
                          setGroupName(g.title);
                          setFilterByGroupOnly(true);
                          if (g.gradeLevel) {
                            setGradeLevel(g.gradeLevel);
                            setShowAllGradesInRoll(false);
                          }
                          if (!scopedTeacher && g.teacherId) {
                            setEditorTeacherId(g.teacherId);
                            setInstructorName(g.teacherName || instructorName);
                          }
                          if (!editingSession) {
                            setTitle(`${assessmentType} — ${g.title}`);
                          }
                        } else {
                          setGroupName('');
                          setFilterByGroupOnly(false);
                        }
                      }}
                      className="w-full min-h-[44px] px-3 py-2 bg-white border border-[#D8D1C4] rounded-xl text-sm font-bold text-[#0F1E2E]"
                    >
                      <option value="">— كل مجموعات الصف —</option>
                      {groups
                        .filter((g) =>
                          !scopedTeacher
                            ? editorTeacherId === 'all' || g.teacherId === editorTeacherId
                            : g.teacherId === scopedTeacher.id
                        )
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.title} ({g.gradeLevel}) · {g.dayOfWeek} {g.timeSlot}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#0F1E2E] mb-1">
                      التاريخ *
                    </label>
                    <input
                      type="date"
                      required
                      value={sessionDate}
                      onChange={(e) => setSessionDate(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 bg-white border border-[#D8D1C4] rounded-xl text-sm font-mono"
                    />
                  </div>
                </div>

                {selectedGroupObj && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white border border-[#E5E0D5] px-3 py-2 rounded-xl">
                    <span className="text-[#0F1E2E]">
                      <strong className="text-[#8A641E]">الموعد والمكان:</strong>{' '}
                      {selectedGroupObj.dayOfWeek} ({selectedGroupObj.timeSlot}) ·{' '}
                      {selectedGroupObj.location || 'مقر السنتر'}
                    </span>
                    <label className="inline-flex items-center gap-2 font-semibold text-[#0B3B32] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={filterByGroupOnly}
                        onChange={(e) => setFilterByGroupOnly(e.target.checked)}
                        className="accent-[#0B3B32] w-4 h-4"
                      />
                      <span>طلاب المجموعة فقط</span>
                    </label>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">
                      عنوان الحصة
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.titleMax}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={`${assessmentType} — ${groupName || gradeLevel}`}
                      className="w-full min-h-[44px] px-3 py-2 bg-white border border-[#D8D1C4] rounded-xl text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">
                      الصف الدراسي
                    </label>
                    <select
                      value={gradeLevel}
                      onChange={(e) => {
                        setGradeLevel(e.target.value);
                        if (e.target.value === 'الكل') setShowAllGradesInRoll(true);
                      }}
                      className="w-full min-h-[44px] px-3 py-2 bg-white border border-[#D8D1C4] rounded-xl text-sm"
                    >
                      <option value="الكل">جميع الصفوف</option>
                      {GRADE_LEVELS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!scopedTeacher && (
                  <div>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">
                      المعلم / الشيت
                    </label>
                    <select
                      value={editorTeacherId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setEditorTeacherId(nextId);
                        const found = teacherProfiles.find((tp) => tp.id === nextId);
                        if (found) {
                          setInstructorName(found.name);
                        }
                      }}
                      className="w-full min-h-[44px] px-3 py-2 bg-white border border-[#D8D1C4] rounded-xl text-sm font-semibold"
                    >
                      <option value="all">جميع طلاب السنتر</option>
                      {teacherProfiles.map((tp) => (
                        <option key={tp.id} value={tp.id}>
                          شيت {tp.name} ({tp.subject})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {schedules.length > 0 && !editingSession && (
                  <div>
                    <label className="block text-xs font-semibold text-[#4A5568] mb-1">
                      أو تعبئة من الجدول (اختياري)
                    </label>
                    <select
                      defaultValue=""
                      onChange={(e) => applySchedulePreset(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#D8D1C4] rounded-xl text-xs font-semibold"
                    >
                      <option value="">— اختر حصة من الجدول —</option>
                      {schedules
                        .filter(
                          (sch) =>
                            !scopedTeacher ||
                            matchesSubjectFilter(sch.instructor, scopedTeacher.name) ||
                            matchesSubjectFilter(sch.title, scopedTeacher.subject)
                        )
                        .map((sch) => (
                          <option key={sch.id} value={sch.id}>
                            {sch.title} ({sch.gradeLevel || 'جميع الصفوف'} · {sch.dayOfWeek})
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Multi-Select Evaluation Criteria Checklist */}
              <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#0F1E2E]">
                    2. ماذا تقيّم في هذه الحصة؟ (اختيار متعدد)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowExtraCriteria((v) => !v)}
                    className="text-[11px] font-bold text-[#8A641E] hover:underline cursor-pointer"
                  >
                    {showExtraCriteria ? 'إخفاء البنود الإضافية' : 'بنود إضافية / إعدادات متقدمة'}
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {PRIMARY_SESSION_CRITERIA_META.map((crit) => {
                    const active = hasCriterion(crit.key);
                    const displayLabel =
                      crit.key === 'exam' && assessmentType === 'امتحان شامل'
                        ? 'درجة الامتحان'
                        : getCriterionLabel(resolvedMethodology, crit.key, crit.label);
                    return (
                      <button
                        key={crit.key}
                        type="button"
                        onClick={() => toggleCriterion(crit.key)}
                        className={`min-h-[46px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0F1E2E] text-white border-[#0F1E2E]'
                            : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:border-[#0B3B32]'
                        }`}
                      >
                        <Check
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[#F5D08A]' : 'text-transparent'
                          }`}
                        />
                        <span>{displayLabel}</span>
                      </button>
                    );
                  })}
                </div>

                {showExtraCriteria && (
                  <div className="pt-3 border-t border-[#E5E0D5] space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {(['fees', 'studied'] as SessionCriteriaKey[]).map((extraKey) => {
                        const active = hasCriterion(extraKey);
                        const label = extraKey === 'fees' ? 'دفع المصاريف' : 'المذاكرة والاستعداد';
                        return (
                          <button
                            key={extraKey}
                            type="button"
                            onClick={() => toggleCriterion(extraKey)}
                            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                              active
                                ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                                : 'bg-white text-[#4A5568] border-[#D8D1C4]'
                            }`}
                          >
                            <Check
                              className={`w-3.5 h-3.5 ${
                                active ? 'text-[#F5D08A]' : 'text-transparent'
                              }`}
                            />
                            <span>{label}</span>
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setShowMethodologyModal(true)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D8D1C4] bg-white text-xs font-bold text-[#8A641E] cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>تعديل البنود المفتوحة ({customCriteria.length})</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.notesMax}
                      value={sessionNotes}
                      onChange={(e) => setSessionNotes(e.target.value)}
                      placeholder="ملاحظة عامة عن الحصة (اختياري)..."
                      className="w-full min-h-[42px] px-3 py-2 bg-white border border-[#D8D1C4] rounded-xl text-xs"
                    />
                  </div>
                )}

                {examEnabled && (
                  <div className="p-3.5 bg-white border border-[#9E7221]/40 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="text-xs font-bold text-[#0F1E2E]">
                      الدرجة النهائية للامتحان (من كام؟)
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {EXAM_MAX_PRESETS.map((presetScore) => (
                        <button
                          key={presetScore}
                          type="button"
                          onClick={() => setExamMaxScore(presetScore)}
                          className={`min-h-[38px] px-3 py-1.5 rounded-lg border font-mono text-xs font-bold tabular-nums cursor-pointer ${
                            effectiveMaxScore === presetScore
                              ? 'bg-[#9E7221] text-white border-[#9E7221]'
                              : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#D8D1C4]'
                          }`}
                        >
                          {presetScore}
                        </button>
                      ))}
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={10000}
                        value={examMaxScore}
                        onChange={(e) => setExamMaxScore(Math.max(1, Number(e.target.value) || 1))}
                        className="w-20 min-h-[38px] px-2 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg font-mono text-xs font-bold tabular-nums text-center"
                      />
                    </div>
                  </div>
                )}
              </div>

              {(() => {
                const monthPrefix = (sessionDate || '').slice(0, 7);
                if (!/^\d{4}-\d{2}$/.test(monthPrefix)) return null;
                const lockedNames = visibleStudents
                  .filter((st) => Boolean(findAnyLockedMonthlyReportForStudent(records, st.id, monthPrefix)))
                  .map((st) => st.fullName);
                if (lockedNames.length === 0) return null;
                return (
                  <div className="p-3 rounded-xl bg-[#FEF3C7] border border-[#F59E0B]/50 text-xs text-[#92400E]">
                    <strong>تنبيه قفل التقرير الشهري:</strong> توجد تقارير شهرية مقفلة لشهر{' '}
                    <span className="font-mono font-bold">{monthPrefix}</span> ({lockedNames.slice(0, 4).join('، ')}
                    {lockedNames.length > 4 ? ` و${lockedNames.length - 4} آخرين` : ''}). لن يتغير التقرير الشهري المقفل لهؤلاء الطلاب إلا بعد «إعادة فتح التقرير» من شاشة التقرير الشهري.
                  </div>
                );
              })()}

              {formError && (
                <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#B91C1C]">
                  {formError}
                </div>
              )}

              {/* Bottom Start Action */}
              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#E5E0D5]">
                <div className="flex items-center justify-between sm:justify-start gap-3">
                  <button
                    type="button"
                    onClick={() => setShowEditor(false)}
                    className="min-h-[46px] px-4 py-2 border border-[#D8D1C4] text-sm font-semibold rounded-xl cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <span className="text-xs font-bold text-[#4A5568] tabular-nums">
                    طلاب المجموعة/القائمة: {visibleStudents.length} طالب
                  </span>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleStartSession()}
                  className="min-h-[50px] w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-3 bg-[#0B3B32] text-white text-sm sm:text-base font-bold rounded-xl hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current text-[#F5D08A]" />
                  <span>{saving ? 'جاري بدء الحصة...' : 'بدء الحصة'}</span>
                </button>
              </div>
            </div>
          )}

          {/* STAGE 2: LIVE CODE ROLL-CALL + SINGLE STUDENT EVALUATION CARD */}
          {flowStage === 'live' && (
            <div className="space-y-4">
              {/* Live Session Bar */}
              <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#ECFDF5] text-[#0D6E52] font-bold">
                    <span className="w-2 h-2 rounded-full bg-[#0D6E52] animate-pulse" />
                    <span>حصة جارية</span>
                  </span>
                  {editingSession?.isExtra && (
                    <span className="px-2 py-0.5 rounded-lg bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] font-bold">
                      حصة إضافية
                    </span>
                  )}
                  <span className="font-bold text-[#0F1E2E] tabular-nums">
                    الحضور: {editorStats.present} / {visibleStudents.length}
                  </span>
                  {groupName && <span className="text-[#64748B]">· {groupName}</span>}
                  <span className="font-mono text-[#8A641E] tabular-nums">· {sessionDate}</span>
                  {autoSaveState === 'saving' ? (
                    <span className="text-[#8A641E] text-[11px] font-semibold">· جاري الحفظ...</span>
                  ) : autoSaveState === 'saved' && autoSavedAtLabel ? (
                    <span className="text-[#0D6E52] text-[11px] font-semibold">
                      · تم الحفظ ({autoSavedAtLabel})
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFlowStage('setup')}
                    className="min-h-[42px] px-3 py-2 bg-white border border-[#D8D1C4] text-xs font-semibold text-[#4A5568] rounded-xl cursor-pointer"
                  >
                    الإعدادات
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveStudentId(null);
                      setFlowStage('finish');
                    }}
                    className="min-h-[44px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#9E7221] text-white text-xs sm:text-sm font-bold rounded-xl hover:bg-[#8A641E] cursor-pointer"
                  >
                    <Flag className="w-4 h-4" />
                    <span>إنهاء الحصة</span>
                  </button>
                </div>
              </div>

              {/* Single Student Code Input */}
              <div className="p-4 rounded-xl bg-[#ECFDF5]/60 border border-[#10B981]/40 space-y-2.5">
                <div className="flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-[#0D6E52] shrink-0" />
                  <div>
                    <p className="text-xs sm:text-sm font-bold text-[#0F1E2E]">
                      أدخل كود الطالب واضغط Enter
                    </p>
                    <p className="text-[11px] text-[#4A5568]">
                      يُسجّل الطالب «حضر» وتُفتح بطاقة تقييمه بالبنود المحددة هنا مباشرة.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    ref={codeInputRef}
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    value={quickCodeInput}
                    onChange={(e) => setQuickCodeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickCodeAttendance();
                      }
                    }}
                    placeholder="اكتب كود الطالب (مثال: 101) ثم Enter..."
                    className="flex-1 min-h-[48px] px-4 py-2.5 bg-white border border-[#10B981]/50 rounded-xl text-base font-mono font-bold tabular-nums focus:outline-none focus:border-[#0D6E52]"
                  />
                  <button
                    type="button"
                    onClick={() => handleQuickCodeAttendance()}
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#0D6E52] text-white text-sm font-bold rounded-xl hover:bg-[#0B5942] cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-4 h-4" />
                    <span>تحضير الطالب</span>
                  </button>
                </div>

                {quickCodeFeedback && (
                  <p
                    className={`text-xs font-bold ${
                      quickCodeFeedback.ok ? 'text-[#0D6E52]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {quickCodeFeedback.text}
                  </p>
                )}
              </div>

              {/* ONLY that student's evaluation card opens here */}
              {activeStudent ? (
                renderSingleStudentCard(activeStudent, { isLiveFocus: true })
              ) : (
                <div className="p-6 rounded-xl bg-[#FAF8F5] border border-dashed border-[#D8D1C4] text-center space-y-1.5">
                  <UserCheck className="w-7 h-7 text-[#8A641E] mx-auto" />
                  <p className="text-sm font-bold text-[#0F1E2E]">
                    بانتظار إدخال كود الطالب
                  </p>
                  <p className="text-xs text-[#64748B]">
                    اكتب الكود في الحقل أعلاه لتسجيل الحضور وفتح بطاقة تقييم الطالب فوراً.
                  </p>
                </div>
              )}

              {/* Compact Checked-In Chips (optional quick re-open) */}
              {checkedInStudents.length > 0 && (
                <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] space-y-2">
                  <p className="text-[11px] font-bold text-[#4A5568]">
                    الطلاب المسجل حضورهم في هذه الحصة ({checkedInStudents.length}) — اضغط على طالب لتعديل تقييمه:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {checkedInStudents.map((st) => {
                      const isCurrent = activeStudentId === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setActiveStudentId(st.id)}
                          className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                            isCurrent
                              ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                              : 'bg-white text-[#0F1E2E] border-[#D8D1C4] hover:border-[#0B3B32]'
                          }`}
                        >
                          {st.fullName} ({st.studentCode})
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STAGE 3: FINISH SESSION -> UNIFIED LIST OF ALL STUDENTS */}
          {flowStage === 'finish' && (
            <div className="space-y-4">
              {/* Summary Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#E5E0D5] text-center">
                <div className="p-3">
                  <p className="text-[11px] text-[#64748B]">حضر</p>
                  <p className="font-display text-lg font-bold text-[#0D6E52] tabular-nums">
                    {editorStats.present}
                  </p>
                </div>
                <div className="p-3">
                  <p className="text-[11px] text-[#64748B]">اعتذر / لم يحضر</p>
                  <p className="font-display text-lg font-bold text-[#B45309] tabular-nums">
                    {editorStats.excused} /{' '}
                    <span className="text-[#B91C1C]">{editorStats.absent}</span>
                  </p>
                </div>
                {examEnabled ? (
                  <div className="p-3">
                    <p className="text-[11px] text-[#64748B]">متوسط الامتحان</p>
                    <p className="font-display text-lg font-bold text-[#0B3B32] tabular-nums">
                      {editorStats.avgExamPercent !== null
                        ? `${editorStats.avgExamPercent}%`
                        : '—'}
                    </p>
                  </div>
                ) : (
                  <div className="p-3">
                    <p className="text-[11px] text-[#64748B]">عمل الواجب</p>
                    <p className="font-display text-lg font-bold text-[#0F1E2E] tabular-nums">
                      {editorStats.hwDone}
                    </p>
                  </div>
                )}
                <div className="p-3">
                  <p className="text-[11px] text-[#64748B]">إجمالي الطلاب</p>
                  <p className="font-display text-lg font-bold text-[#0F1E2E] tabular-nums">
                    {visibleStudents.length}
                  </p>
                </div>
              </div>

              {/* Filter + Search + Bulk Actions (ONLY enabled criteria) */}
              <div className="space-y-3 p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFinishFilter('all')}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        finishFilter === 'all'
                          ? 'bg-[#0F1E2E] text-white'
                          : 'bg-white border border-[#D8D1C4] text-[#4A5568]'
                      }`}
                    >
                      الكل ({visibleStudents.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFinishFilter('absent')}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        finishFilter === 'absent'
                          ? 'bg-[#B91C1C] text-white'
                          : 'bg-white border border-[#D8D1C4] text-[#B91C1C]'
                      }`}
                    >
                      لم يحضر / غائب ({editorStats.absent + editorStats.excused})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFinishFilter('present')}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                        finishFilter === 'present'
                          ? 'bg-[#0D6E52] text-white'
                          : 'bg-white border border-[#D8D1C4] text-[#0D6E52]'
                      }`}
                    >
                      حاضر ({editorStats.present})
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 sm:w-56">
                      <Search className="w-4 h-4 text-[#64748B] absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={rollSearch}
                        onChange={(e) => setRollSearch(e.target.value)}
                        placeholder="ابحث بالاسم أو الكود..."
                        className="w-full min-h-[38px] pr-9 pl-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                      />
                    </div>
                    <div className="hidden md:flex items-center bg-white rounded-lg p-0.5 border border-[#D8D1C4]">
                      <button
                        type="button"
                        onClick={() => setRollViewMode('cards')}
                        className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md cursor-pointer ${
                          rollViewMode === 'cards'
                            ? 'bg-[#0F1E2E] text-white'
                            : 'text-[#4A5568]'
                        }`}
                      >
                        بطاقات
                      </button>
                      <button
                        type="button"
                        onClick={() => setRollViewMode('sheet')}
                        className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md cursor-pointer ${
                          rollViewMode === 'sheet'
                            ? 'bg-[#0F1E2E] text-white'
                            : 'text-[#4A5568]'
                        }`}
                      >
                        جدول
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasCriterion('attendance') && (
                    <button
                      type="button"
                      onClick={() => applyBulkToVisible({ attendance: 'حضر', absenceReason: '' })}
                      className="min-h-[36px] px-3 py-1.5 bg-[#ECFDF5] border border-[#0D6E52]/30 text-[#0D6E52] text-xs font-bold rounded-lg cursor-pointer"
                    >
                      ✓ تحضير الكل
                    </button>
                  )}
                  {hasCriterion('homework') && (
                    <button
                      type="button"
                      onClick={() => applyBulkToVisible({ homeworkStatus: 'عمل الواجب' })}
                      className="min-h-[36px] px-3 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      الكل عمل الواجب
                    </button>
                  )}
                  {hasCriterion('recitation') && (
                    <button
                      type="button"
                      onClick={() => applyBulkToVisible({ recitationStatus: 'أتقن التسميع' })}
                      className="min-h-[36px] px-3 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      الكل أتقن التسميع
                    </button>
                  )}
                  {hasCriterion('activity') && (
                    <button
                      type="button"
                      onClick={() => applyBulkToVisible({ activityStatus: 'تفاعل ممتاز' })}
                      className="min-h-[36px] px-3 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      الكل تفاعل ممتاز
                    </button>
                  )}
                </div>
              </div>

              {/* Unified Student List (Mobile-First Cards OR Optional Desktop Table) */}
              {finishDisplayStudents.length === 0 ? (
                <div className="p-8 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl text-center space-y-2">
                  <Users className="w-8 h-8 text-[#9E7221] mx-auto" />
                  <p className="text-sm font-bold text-[#0F1E2E]">
                    لا يوجد طلاب مطابقون للفلتر الحالي
                  </p>
                </div>
              ) : rollViewMode === 'sheet' ? (
                <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto max-h-[600px]">
                    <table className="w-full text-right text-xs border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#F7F4EE] border-b border-[#E5E0D5] text-[#4A5568]">
                        <tr>
                          <th className="py-3 px-3 font-bold w-10">#</th>
                          <th className="py-3 px-3 font-bold min-w-[160px]">الطالب والكود</th>
                          {hasCriterion('attendance') && (
                            <th className="py-3 px-3 font-bold min-w-[200px]">الحضور</th>
                          )}
                          {hasCriterion('recitation') && (
                            <th className="py-3 px-3 font-bold min-w-[130px]">تسميع</th>
                          )}
                          {hasCriterion('homework') && (
                            <th className="py-3 px-3 font-bold min-w-[130px]">واجب</th>
                          )}
                          {examEnabled && (
                            <th className="py-3 px-3 font-bold min-w-[140px]">
                              الدرجة (من {effectiveMaxScore})
                            </th>
                          )}
                          {hasCriterion('activity') && (
                            <th className="py-3 px-3 font-bold min-w-[130px]">تقييم</th>
                          )}
                          {hasCriterion('fees') && (
                            <th className="py-3 px-3 font-bold min-w-[155px]">المصاريف</th>
                          )}
                          {hasCriterion('studied') && (
                            <th className="py-3 px-3 font-bold min-w-[120px]">المذاكرة</th>
                          )}
                          <th className="py-3 px-3 font-bold min-w-[170px]">سبب الغياب / ملاحظة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E0D5]">
                        {finishDisplayStudents.map((student, idx) => {
                          const entry = entriesMap[student.id] || buildDefaultEntry(student);
                          const livePct = calcExamPercentage(entry.examScore, effectiveMaxScore);
                          const tier =
                            livePct !== null
                              ? getPercentageTierLabel(livePct, resolvedMethodology.thresholds)
                              : null;
                          const isAbsent = hasCriterion('attendance') && entry.attendance === 'غاب';
                          const isExcused = hasCriterion('attendance') && entry.attendance === 'اعتذر';

                          return (
                            <tr
                              key={student.id}
                              className={
                                isAbsent
                                  ? 'bg-[#FEF2F2]/60'
                                  : isExcused
                                  ? 'bg-[#FFFBEB]/60'
                                  : 'hover:bg-[#FAF8F5]'
                              }
                            >
                              <td className="py-3 px-3 font-mono text-[#8A641E] font-bold tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-bold text-[#0F1E2E]">{student.fullName}</div>
                                <div className="text-[11px] text-[#64748B] font-mono tabular-nums">
                                  #{student.studentCode}
                                </div>
                              </td>
                              {hasCriterion('attendance') && (
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-1">
                                    {SESSION_ATTENDANCE_OPTIONS.map((opt) => (
                                      <button
                                        key={opt}
                                        type="button"
                                        onClick={() =>
                                          updateStudentEntry(student, {
                                            attendance: opt,
                                            absenceReason: opt === 'حضر' ? '' : entry.absenceReason,
                                          })
                                        }
                                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                          entry.attendance === opt
                                            ? opt === 'حضر'
                                              ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                              : opt === 'اعتذر'
                                              ? 'bg-[#B45309] text-white border-[#B45309]'
                                              : 'bg-[#B91C1C] text-white border-[#B91C1C]'
                                            : 'bg-white text-[#334155] border-[#D8D1C4]'
                                        }`}
                                      >
                                        {opt === 'غاب' ? 'لم يحضر' : opt}
                                      </button>
                                    ))}
                                  </div>
                                </td>
                              )}
                              {hasCriterion('recitation') && (
                                <td className="py-3 px-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    {SESSION_RECITATION_OPTIONS.map((r) => (
                                      <button
                                        key={r}
                                        type="button"
                                        onClick={() =>
                                          updateStudentEntry(student, { recitationStatus: r })
                                        }
                                        className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer ${
                                          (entry.recitationStatus || 'أتقن التسميع') === r
                                            ? r === 'أتقن التسميع'
                                              ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                              : r === 'تسميع متوسط'
                                              ? 'bg-[#B45309] text-white border-[#B45309]'
                                              : 'bg-[#B91C1C] text-white border-[#B91C1C]'
                                            : 'bg-white text-[#4A5568] border-[#D8D1C4]'
                                        }`}
                                      >
                                        {r === 'أتقن التسميع'
                                          ? 'أتقن'
                                          : r === 'تسميع متوسط'
                                          ? 'متوسط'
                                          : 'لم يُسمّع'}
                                      </button>
                                    ))}
                                  </div>
                                </td>
                              )}
                              {hasCriterion('homework') && (
                                <td className="py-3 px-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    {SESSION_HOMEWORK_OPTIONS.map((hw) => (
                                      <button
                                        key={hw}
                                        type="button"
                                        onClick={() =>
                                          updateStudentEntry(student, { homeworkStatus: hw })
                                        }
                                        className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer ${
                                          entry.homeworkStatus === hw
                                            ? hw === 'عمل الواجب'
                                              ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                              : hw === 'غير مكتمل'
                                              ? 'bg-[#B45309] text-white border-[#B45309]'
                                              : 'bg-[#B91C1C] text-white border-[#B91C1C]'
                                            : 'bg-white text-[#4A5568] border-[#D8D1C4]'
                                        }`}
                                      >
                                        {hw === 'عمل الواجب'
                                          ? 'عمله'
                                          : hw === 'غير مكتمل'
                                          ? 'ناقص'
                                          : hw === 'لا يوجد واجب'
                                          ? 'لا يوجد'
                                          : 'لم يعمله'}
                                      </button>
                                    ))}
                                  </div>
                                </td>
                              )}
                              {examEnabled && (
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="number"
                                      min={0}
                                      max={10000}
                                      step="0.5"
                                      value={entry.examScore !== undefined ? entry.examScore : ''}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        if (raw === '') {
                                          updateStudentEntry(student, {
                                            examScore: undefined,
                                            examPercentage: undefined,
                                          });
                                        } else {
                                          const val = Math.max(0, Number(raw) || 0);
                                          updateStudentEntry(student, {
                                            examScore: val,
                                            examMaxScore: effectiveMaxScore,
                                            examPercentage:
                                              calcExamPercentage(val, effectiveMaxScore) ?? 0,
                                          });
                                        }
                                      }}
                                      placeholder={`/${effectiveMaxScore}`}
                                      className="w-16 px-2 py-1.5 bg-white border border-[#D8D1C4] rounded-lg font-mono font-bold text-center"
                                    />
                                    <span
                                      className={`font-mono font-bold tabular-nums ${
                                        tier ? tier.colorClass : 'text-[#94A3B8]'
                                      }`}
                                    >
                                      {livePct !== null ? `${livePct}%` : '—'}
                                    </span>
                                  </div>
                                </td>
                              )}
                              {hasCriterion('activity') && (
                                <td className="py-3 px-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    {SESSION_ACTIVITY_OPTIONS.map((act) => (
                                      <button
                                        key={act}
                                        type="button"
                                        onClick={() =>
                                          updateStudentEntry(student, { activityStatus: act })
                                        }
                                        className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer ${
                                          (entry.activityStatus || 'متفاعل') === act
                                            ? act === 'تفاعل ممتاز' || act === 'متفاعل'
                                              ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                                              : act === 'مشاركة محدودة'
                                              ? 'bg-[#B45309] text-white border-[#B45309]'
                                              : 'bg-[#B91C1C] text-white border-[#B91C1C]'
                                            : 'bg-white text-[#4A5568] border-[#D8D1C4]'
                                        }`}
                                      >
                                        {act}
                                      </button>
                                    ))}
                                  </div>
                                </td>
                              )}
                              {hasCriterion('fees') && (
                                <td className="py-3 px-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    {SESSION_FEE_STATUS_OPTIONS.map((opt) => (
                                      <button
                                        key={opt}
                                        type="button"
                                        onClick={() =>
                                          updateStudentEntry(student, {
                                            feeStatus: opt,
                                            tuitionPaidAmount:
                                              opt === 'لم يدفع' ? 0 : entry.tuitionPaidAmount,
                                          })
                                        }
                                        className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer ${
                                          (entry.feeStatus || 'لم يدفع') === opt
                                            ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                            : 'bg-white text-[#4A5568] border-[#D8D1C4]'
                                        }`}
                                      >
                                        {opt}
                                      </button>
                                    ))}
                                  </div>
                                </td>
                              )}
                              {hasCriterion('studied') && (
                                <td className="py-3 px-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    {SESSION_STUDIED_OPTIONS.map((st) => (
                                      <button
                                        key={st}
                                        type="button"
                                        onClick={() =>
                                          updateStudentEntry(student, { studiedStatus: st })
                                        }
                                        className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer ${
                                          entry.studiedStatus === st
                                            ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                            : 'bg-white text-[#4A5568] border-[#D8D1C4]'
                                        }`}
                                      >
                                        {st}
                                      </button>
                                    ))}
                                  </div>
                                </td>
                              )}
                              <td className="py-3 px-3">
                                {isAbsent || isExcused ? (
                                  <input
                                    type="text"
                                    maxLength={200}
                                    value={entry.absenceReason || ''}
                                    onChange={(e) =>
                                      updateStudentEntry(student, { absenceReason: e.target.value })
                                    }
                                    placeholder="سبب الغياب..."
                                    className="w-full px-2.5 py-1.5 bg-white border border-[#FECACA] rounded-lg text-[11px]"
                                  />
                                ) : (
                                  <input
                                    type="text"
                                    maxLength={300}
                                    value={stripCustomRatingsFromNotes(entry.notes)}
                                    onChange={(e) =>
                                      updateStudentEntry(student, {
                                        notes: updateHumanNotesPreservingTags(
                                          entry.notes,
                                          e.target.value
                                        ),
                                      })
                                    }
                                    placeholder="ملاحظة..."
                                    className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-[11px]"
                                  />
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {finishDisplayStudents.map((student, idx) =>
                    renderSingleStudentCard(student, { idx })
                  )}
                </div>
              )}

              {/* Optional Collapsible Alert Rules Strip (Alerts only created in parent_alerts — no auto-send) */}
              <div className="p-3.5 rounded-xl bg-[#FAF5EB] border border-[#9E7221]/35 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#0F1E2E]">
                    عند حفظ وإنهاء الحصة، تُنشأ التنبيهات في قسم التنبيهات فقط لتراجعها وترسلها بنفسك.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAlertRulesSection((v) => !v)}
                    className="text-xs font-bold text-[#8A641E] hover:underline cursor-pointer"
                  >
                    {showAlertRulesSection ? 'إخفاء قواعد التنبيهات' : 'ضبط قواعد التنبيهات'}
                  </button>
                </div>

                {showAlertRulesSection && (
                  <div className="pt-2.5 border-t border-[#9E7221]/20 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg space-y-1">
                        <label className="block text-[11px] font-bold text-[#334155]">
                          قاعدة الغياب والحضور
                        </label>
                        <select
                          value={alertRules.attendanceRule}
                          onChange={(e) =>
                            setAlertRules({
                              ...alertRules,
                              attendanceRule: e.target.value as AlertAttendanceRule,
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-md text-xs font-semibold"
                        >
                          <option value="absent_only">عند الغياب بدون حضور</option>
                          <option value="absent_or_excused">عند الغياب أو الاعتذار</option>
                          <option value="off">إيقاف تنبيه الغياب</option>
                        </select>
                      </div>

                      <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg space-y-1">
                        <label className="block text-[11px] font-bold text-[#334155]">
                          قاعدة الامتحان (%)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <select
                            value={alertRules.examRule}
                            onChange={(e) =>
                              setAlertRules({
                                ...alertRules,
                                examRule: e.target.value as AlertExamRule,
                              })
                            }
                            className="flex-1 px-2 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-md text-xs font-semibold"
                          >
                            <option value="below_threshold">تنبيه لأقل من %</option>
                            <option value="all_scored">لكل المختبرين</option>
                            <option value="off">إيقاف</option>
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={alertRules.examThresholdPercent}
                            onChange={(e) =>
                              setAlertRules({
                                ...alertRules,
                                examThresholdPercent: Math.min(
                                  100,
                                  Math.max(1, Number(e.target.value) || 60)
                                ),
                              })
                            }
                            className="w-14 px-2 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-md text-xs font-mono font-bold text-center"
                          />
                        </div>
                      </div>

                      <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg space-y-1">
                        <label className="block text-[11px] font-bold text-[#334155]">
                          قاعدة التسميع
                        </label>
                        <select
                          value={alertRules.recitationRule}
                          onChange={(e) =>
                            setAlertRules({
                              ...alertRules,
                              recitationRule: e.target.value as AlertRecitationRule,
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-md text-xs font-semibold"
                        >
                          <option value="failed_only">عند «لم يُسمّع» فقط</option>
                          <option value="medium_or_below">لم يُسمّع أو تسميع متوسط</option>
                          <option value="off">إيقاف</option>
                        </select>
                      </div>

                      <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg space-y-1">
                        <label className="block text-[11px] font-bold text-[#334155]">
                          قاعدة الواجب
                        </label>
                        <select
                          value={alertRules.homeworkRule}
                          onChange={(e) =>
                            setAlertRules({
                              ...alertRules,
                              homeworkRule: e.target.value as AlertHomeworkRule,
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-md text-xs font-semibold"
                        >
                          <option value="not_done_only">عند «لم يعمل الواجب» فقط</option>
                          <option value="incomplete_or_below">لم يعمله أو غير مكتمل</option>
                          <option value="off">إيقاف</option>
                        </select>
                      </div>

                      <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg space-y-1">
                        <label className="block text-[11px] font-bold text-[#334155]">
                          قاعدة التقييم والتفاعل
                        </label>
                        <select
                          value={alertRules.activityRule}
                          onChange={(e) =>
                            setAlertRules({
                              ...alertRules,
                              activityRule: e.target.value as AlertActivityRule,
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-md text-xs font-semibold"
                        >
                          <option value="off">إيقاف</option>
                          <option value="inactive_only">عند «لم يشارك» فقط</option>
                          <option value="limited_or_below">لم يشارك أو مشاركة محدودة</option>
                        </select>
                      </div>

                      <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg space-y-1">
                        <label className="block text-[11px] font-bold text-[#334155]">
                          قاعدة المصاريف
                        </label>
                        <select
                          value={alertRules.feesRule}
                          onChange={(e) =>
                            setAlertRules({
                              ...alertRules,
                              feesRule: e.target.value as AlertFeesRule,
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-md text-xs font-semibold"
                        >
                          <option value="unpaid_only">عند عدم الدفع فقط</option>
                          <option value="unpaid_or_partial">عدم الدفع أو الجزئي</option>
                          <option value="off">إيقاف</option>
                        </select>
                      </div>
                    </div>

                    {(scopedTeacher?.id || (editorTeacherId && editorTeacherId !== 'all')) && (
                      <div className="flex items-center justify-end gap-2">
                        {savedDefaultRulesNotice && (
                          <span className="text-[11px] font-bold text-[#0D6E52]">
                            ✓ تم حفظ القواعد
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={savingDefaultRules}
                          onClick={() => void handleSaveDefaultAlertRules()}
                          className="px-3 py-1.5 bg-white border border-[#D8D1C4] text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          {savingDefaultRules ? 'جاري الحفظ...' : 'حفظ كقواعد افتراضية في ملفي'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {formError && (
                <div className="p-3 rounded-xl bg-[#FEF2F2] text-xs font-semibold text-[#B91C1C]">
                  {formError}
                </div>
              )}

              {/* Final Mobile-First Action Bar */}
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-3 border-t border-[#E5E0D5]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFlowStage('live');
                      window.setTimeout(() => codeInputRef.current?.focus(), 60);
                    }}
                    className="min-h-[46px] flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-bold text-[#0F1E2E] rounded-xl cursor-pointer"
                  >
                    <ArrowRight className="w-4 h-4" />
                    <span>العودة للرصد بالكود</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEditor(false)}
                    className="min-h-[46px] px-4 py-2 border border-[#D8D1C4] text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[48px] px-7 py-2.5 bg-[#0B3B32] text-white text-sm font-bold rounded-xl hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ وإنهاء الحصة'}
                </button>
              </div>
            </div>
          )}
        </form>
      )}

      {/* Past Sessions Filter Bar */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#64748B] absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="ابحث باسم الحصة أو الامتحان أو التاريخ..."
            className="w-full pr-10 pl-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
          />
        </div>
        <select
          value={historyTypeFilter}
          onChange={(e) => setHistoryTypeFilter(e.target.value)}
          className="px-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
        >
          <option value="الكل">الكل (حصة وامتحان شامل)</option>
          {SESSION_ASSESSMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          value={historyGrade}
          onChange={(e) => setHistoryGrade(e.target.value)}
          className="px-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
        >
          <option value="الكل">جميع الصفوف</option>
          {GRADE_LEVELS.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </div>

      {/* Past Sessions Export Strip */}
      {filteredSessions.length > 0 && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#4A5568] tabular-nums">
            الحصص والامتحانات المعروضة: {filteredSessions.length}
          </span>
          <TableExportActions
            filename="class_sessions_summary"
            headers={[
              'التاريخ',
              'نوع التقييم',
              'العنوان',
              'الصف الدراسي',
              'المعلم',
              'المجموعة',
              'حضر',
              'اعتذر',
              'غاب',
              'متوسط الامتحان %',
              'المحصل (ج.م)',
            ]}
            rows={filteredSessions.map((sess) => {
              const present = sess.entries.filter((e) => e.attendance === 'حضر').length;
              const excused = sess.entries.filter((e) => e.attendance === 'اعتذر').length;
              const absent = sess.entries.filter((e) => e.attendance === 'غاب').length;
              const paid = sess.entries.reduce(
                (sum, e) => sum + (Number(e.tuitionPaidAmount) || 0),
                0
              );
              const scored = sess.entries.filter(
                (e) => e.examScore !== undefined && (e.examMaxScore || sess.examMaxScore)
              );
              const avgPct =
                scored.length > 0
                  ? `${Math.round(
                      scored.reduce(
                        (sum, e) =>
                          sum +
                          (e.examPercentage ??
                            calcExamPercentage(e.examScore, e.examMaxScore ?? sess.examMaxScore) ??
                            0),
                        0
                      ) / scored.length
                    )}%`
                  : '—';
              return [
                sess.sessionDate,
                sess.assessmentType || 'حصة',
                sess.title,
                sess.gradeLevel,
                sess.instructorName || '—',
                sess.groupName || '—',
                present,
                excused,
                absent,
                avgPct,
                paid,
              ];
            })}
          />
        </div>
      )}

      {/* Past Sessions List */}
      <div className="space-y-4">
        {filteredSessions.length === 0 ? (
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-12 text-center">
            <ClipboardCheck className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              لم تُسجل حصص أو امتحانات بعد
            </h3>
            <p className="mt-1 text-sm text-[#64748B]">
              اضغط على «حصة» أو «امتحان شامل» بالأعلى لبدء الحصة وتقييم الطلاب بالكود.
            </p>
          </div>
        ) : (
          filteredSessions.map((sess) => {
            const isOpen = expandedSessionId === sess.id;
            const presentCount = sess.entries.filter((e) => e.attendance === 'حضر').length;
            const excusedCount = sess.entries.filter((e) => e.attendance === 'اعتذر').length;
            const absentCount = sess.entries.filter((e) => e.attendance === 'غاب').length;
            const hwCount = sess.entries.filter((e) => e.homeworkStatus === 'عمل الواجب').length;
            const totalPaid = sess.entries.reduce(
              (sum, e) => sum + (Number(e.tuitionPaidAmount) || 0),
              0
            );
            const scoredEntries = sess.entries.filter(
              (e) => e.examScore !== undefined && (e.examMaxScore || sess.examMaxScore)
            );
            const avgExamPct =
              scoredEntries.length > 0
                ? Math.round(
                    scoredEntries.reduce(
                      (sum, e) =>
                        sum +
                        (e.examPercentage ??
                          calcExamPercentage(
                            e.examScore,
                            e.examMaxScore ?? sess.examMaxScore
                          ) ??
                          0),
                      0
                    ) / scoredEntries.length
                  )
                : null;

            return (
              <div
                key={sess.id}
                className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden"
              >
                <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                      <span className="font-bold text-[#0B3B32]">
                        {sess.assessmentType || 'حصة'}
                      </span>
                      {sess.isExtra && (
                        <span className="px-2 py-0.5 rounded-md bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] text-[10px] font-bold">
                          حصة إضافية
                        </span>
                      )}
                      {sess.sessionStatus === 'جارية' && (
                        <span className="px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#0D6E52]/30 text-[#0D6E52] text-[10px] font-bold">
                          حصة جارية
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#8A641E] font-semibold">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{sess.sessionDate}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{sess.gradeLevel}</span>
                      {sess.instructorName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#0F1E2E]">{sess.instructorName}</span>
                        </>
                      )}
                      {sess.groupName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{sess.groupName}</span>
                        </>
                      )}
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#0F1E2E]">{sess.title}</h3>
                    {sess.sessionNotes && (
                      <p className="text-xs text-[#4A5568]">{sess.sessionNotes}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold">
                      <span className="text-[#0D6E52] tabular-nums">حضر: {presentCount}</span>
                      <span className="text-[#B45309] tabular-nums">اعتذر: {excusedCount}</span>
                      <span className="text-[#B91C1C] tabular-nums">غاب: {absentCount}</span>
                      {avgExamPct !== null && (
                        <span className="text-[#0B3B32] font-mono tabular-nums">
                          متوسط الامتحان: {avgExamPct}% (من {sess.examMaxScore || '—'})
                        </span>
                      )}
                      <span className="text-[#0F1E2E] tabular-nums">
                        واجب: {hwCount}/{sess.entries.length}
                      </span>
                      {totalPaid > 0 && (
                        <span className="text-[#8A641E] font-mono tabular-nums">
                          مصاريف: {totalPaid} ج.م
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onNavigateToAlerts && absentCount + excusedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onNavigateToAlerts('absence')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-semibold rounded-lg hover:bg-[#FEE2E2] cursor-pointer"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>تنبيهات غياب الحصة ({absentCount + excusedCount})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={Boolean(reanalyzingSessionId)}
                      onClick={() => void handleReanalyzeSession(sess)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
                      title="إعادة تحليل حالة كل طلاب الحصة وتخزين النتائج في سجل التطور"
                    >
                      <Sparkles
                        className={`w-3.5 h-3.5 text-[#D4AF37] ${
                          reanalyzingSessionId === sess.id ? 'animate-pulse' : ''
                        }`}
                      />
                      <span>
                        {reanalyzingSessionId === sess.id ? 'جاري التحليل...' : 'إعادة تحليل'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedSessionId(isOpen ? null : sess.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
                    >
                      <BookCheck className="w-3.5 h-3.5" />
                      <span>{isOpen ? 'إخفاء التفاصيل' : 'عرض كشف الطلاب'}</span>
                      {isOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => copySessionSummary(sess)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
                    >
                      {copiedId === sess.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ التقرير</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => exportSessionCsv(sess)}
                      className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded-lg cursor-pointer"
                      title="تصدير CSV"
                    >
                      <Download className="w-4 h-4" />
                    </button>

                    {sess.sessionStatus === 'لم تبدأ' && (
                      <button
                        type="button"
                        onClick={() => void startSavedSession(sess)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0D6E52] text-white text-xs font-bold rounded-lg hover:opacity-95 cursor-pointer"
                        title="الحصة محفوظة ولم تبدأ بعد"
                      >
                        <PlayCircle className="w-4 h-4" />
                        <span>بدء الحصة</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditSession(sess)}
                      className={
                        sess.sessionStatus === 'جارية'
                          ? 'inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B3B32] text-white text-xs font-bold rounded-lg hover:bg-[#134E42] cursor-pointer'
                          : 'p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded-lg cursor-pointer'
                      }
                      title={sess.sessionStatus === 'جارية' ? 'متابعة الحصة الجارية' : 'تعديل سجل الحصة'}
                    >
                      <Edit3 className="w-4 h-4" />
                      {sess.sessionStatus === 'جارية' && <span>متابعة الحصة</span>}
                    </button>

                    <button
                      type="button"
                      onClick={() => confirmDelete({ label: `كشف الحصة «${sess.title || 'هذه الحصة'}»`, detail: 'هيتحذف الكشف مع سجلات الحضور المرتبطة بيه، والحذف نهائي.', onConfirm: () => handleDeleteSession(sess.id) })}
                      className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                      title="حذف الحصة"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t border-[#E5E0D5] overflow-x-auto">
                    <div className="px-4 py-2.5 bg-[#FAF8F5] border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#4A5568] tabular-nums">
                        كشف طلاب الحصة ({sess.entries.length} طالب)
                      </span>
                      <TableExportActions
                        filename={`session_${sess.sessionDate}_${sess.id}`}
                        headers={[
                          'اسم الطالب',
                          'الحضور',
                          'سبب الغياب أو الاعتذار',
                          'حالة المصاريف',
                          'المدفوع اليوم (ج.م)',
                          'الواجب',
                          'المذاكرة',
                          'التسميع',
                          'النشاط التفاعلي',
                          'درجة الامتحان',
                          'النسبة %',
                          'ملاحظات',
                        ]}
                        rows={sess.entries.map((entry) => {
                          const maxS = entry.examMaxScore ?? sess.examMaxScore ?? '';
                          const pct =
                            entry.examScore !== undefined && maxS
                              ? `${
                                  entry.examPercentage ??
                                  calcExamPercentage(entry.examScore, Number(maxS)) ??
                                  0
                                }%`
                              : '—';
                          return [
                            entry.studentName,
                            entry.attendance === 'غاب' ? 'لم يحضر' : entry.attendance,
                            entry.absenceReason || '—',
                            entry.feeStatus || (entry.tuitionPaidAmount > 0 ? 'دفع' : 'لم يدفع'),
                            entry.tuitionPaidAmount || 0,
                            entry.homeworkStatus,
                            entry.studiedStatus,
                            entry.recitationStatus || '—',
                            entry.activityStatus || '—',
                            entry.examScore !== undefined ? `${entry.examScore}/${maxS}` : '—',
                            pct,
                            entry.notes || '—',
                          ];
                        })}
                      />
                    </div>
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-[#4A5568]">
                          <th className="py-3 px-4">الطالب</th>
                          <th className="py-3 px-4">الحضور</th>
                          <th className="py-3 px-4">الامتحان والنسبة %</th>
                          <th className="py-3 px-4">التسميع / النشاط</th>
                          <th className="py-3 px-4">الواجب والمذاكرة</th>
                          <th className="py-3 px-4">المصاريف</th>
                          <th className="py-3 px-4">الملاحظات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E0D5]">
                        {sess.entries.map((entry) => {
                          const attColor =
                            entry.attendance === 'حضر'
                              ? 'text-[#0D6E52]'
                              : entry.attendance === 'اعتذر'
                              ? 'text-[#B45309]'
                              : 'text-[#B91C1C]';
                          const maxS = entry.examMaxScore ?? sess.examMaxScore;
                          const pct =
                            entry.examScore !== undefined && maxS
                              ? entry.examPercentage ??
                                calcExamPercentage(entry.examScore, maxS)
                              : null;
                          const tier =
                            pct !== null
                              ? getPercentageTierLabel(pct, resolvedMethodology.thresholds)
                              : null;

                          const entryCustomTags = extractCustomRatingsFromNotes(entry.notes);
                          const cleanHumanNotes = stripCustomRatingsFromNotes(entry.notes);

                          return (
                            <tr key={entry.studentId} className="hover:bg-[#FAF8F5]">
                              <td className="py-3 px-4 font-semibold text-[#0F1E2E] whitespace-nowrap">
                                {entry.studentName}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className={`font-bold ${attColor}`}>
                                  {entry.attendance === 'غاب' ? 'لم يحضر' : entry.attendance}
                                </div>
                                {entry.attendance !== 'حضر' && entry.absenceReason && (
                                  <div className="text-[11px] text-[#64748B]">
                                    {entry.absenceReason}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                                {entry.examScore !== undefined && maxS && pct !== null ? (
                                  <div>
                                    <span className={`font-bold ${tier?.colorClass || ''}`}>
                                      {pct}%
                                    </span>{' '}
                                    <span className="text-[#64748B]">
                                      ({entry.examScore}/{maxS})
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-[#94A3B8]">—</span>
                                )}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap text-[#334155]">
                                {entry.recitationStatus || entry.activityStatus ? (
                                  <div className="space-y-0.5">
                                    {entry.recitationStatus && <div>{entry.recitationStatus}</div>}
                                    {entry.activityStatus && (
                                      <div className="text-[#0B3B32]">{entry.activityStatus}</div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[#94A3B8]">—</span>
                                )}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap text-[#334155]">
                                <div>{entry.homeworkStatus}</div>
                                <div className="text-[11px] text-[#64748B]">
                                  {entry.studiedStatus}
                                </div>
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-[#8A641E] whitespace-nowrap">
                                {entry.tuitionPaidAmount > 0
                                  ? `${entry.tuitionPaidAmount} ج.م`
                                  : entry.feeStatus || 'لم يدفع'}
                              </td>
                              <td className="py-3 px-4 text-[#4A5568]">
                                {Object.keys(entryCustomTags).length > 0 && (
                                  <div className="flex flex-wrap gap-1 mb-1">
                                    {Object.entries(entryCustomTags).map(([k, v]) => (
                                      <span
                                        key={k}
                                        className="px-1.5 py-0.5 rounded bg-[#ECFDF5] text-[#0D6E52] text-[10px] font-bold"
                                      >
                                        {getCriterionLabel(resolvedMethodology, k, k)}: {v}%
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <span>{cleanHumanNotes || (Object.keys(entryCustomTags).length === 0 ? '—' : '')}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

    </div>
  );
};
