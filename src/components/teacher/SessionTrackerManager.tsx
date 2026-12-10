import React, { useMemo, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  Activity,
  Award,
  Banknote,
  BellRing,
  BookCheck,
  BookOpenCheck,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Percent,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  ABSENCE_REASON_CHIPS,
  buildWhatsAppUrl,
  calcExamPercentage,
  createDocId,
  DEFAULT_CRITERIA_BY_TYPE,
  DEFAULT_TEACHER_ALERT_RULES,
  DEFAULT_TEACHER_PROFILES,
  DEFAULT_WHATSAPP_CONFIG,
  FIELD_LIMITS,
  getPercentageTierLabel,
  GRADE_LEVELS,
  matchesSubjectFilter,
  resolveTeacherAlertRules,
  SESSION_ACTIVITY_OPTIONS,
  SESSION_ASSESSMENT_TYPES,
  SESSION_ATTENDANCE_OPTIONS,
  SESSION_CRITERIA_META,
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
  evaluateStudentLiveInstantAlert,
  getSessionPrepConditionInfo,
  hasOpenRuleAlert,
  type LiveStudentInstantAlert,
} from '../../utils/teacherAutomation';
import { MethodologySettingsPanel } from './MethodologySettingsPanel';
import type { ScopedTeacherContext } from './TeachersRosterManager';
import {
  attachNormalizedSessionToBatch,
  buildNormalizedAttendanceDocId,
  sanitizeFirestoreId,
} from '../../utils/absenceAlertsEngine';
import { TableExportActions } from '../center/TableExportActions';

interface GeneratedAlertPreview {
  id: string;
  studentName: string;
  parentPhone: string;
  title: string;
  message: string;
  kind: 'absence' | 'low_score' | 'report';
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
  whatsAppConfig = DEFAULT_WHATSAPP_CONFIG,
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
}) => {
  const [showEditor, setShowEditor] = useState(false);
  const [editingSession, setEditingSession] = useState<ClassSession | null>(null);
  const [draftSessionId, setDraftSessionId] = useState<string>(() => createDocId('sess'));
  const [activeSheetTeacherId, setActiveSheetTeacherId] = useState<string>(
    scopedTeacher?.id || 'all'
  );
  const [showMethodologyModal, setShowMethodologyModal] = useState(false);
  const [methodologyOverride, setMethodologyOverride] = useState<TeacherMethodologyConfig | null>(null);

  // Session header & configurable evaluation criteria
  const [assessmentType, setAssessmentType] = useState<SessionAssessmentType>('حصة متابعة');
  const [enabledCriteria, setEnabledCriteria] = useState<SessionCriteriaKey[]>(
    DEFAULT_CRITERIA_BY_TYPE['حصة متابعة']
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

  const [showQuickRulesPanel, setShowQuickRulesPanel] = useState(false);
  const [quickPersistedAlerts, setQuickPersistedAlerts] = useState<
    Record<string, 'جديد' | 'تم الإرسال'>
  >({});
  const [savingDefaultRules, setSavingDefaultRules] = useState(false);
  const [savedDefaultRulesNotice, setSavedDefaultRulesNotice] = useState(false);
  const [automationBanner, setAutomationBanner] = useState<string | null>(null);
  const [lastSavedSessionSnapshot, setLastSavedSessionSnapshot] = useState<ClassSession | null>(null);
  const [reanalyzingSessionId, setReanalyzingSessionId] = useState<string | null>(null);
  const [reanalysisProgress, setReanalysisProgress] = useState<string | null>(null);
  const [reanalysisError, setReanalysisError] = useState<string | null>(null);
  const [reanalysisDoneMessage, setReanalysisDoneMessage] = useState<string | null>(null);
  const [recentAutoAlerts, setRecentAutoAlerts] = useState<GeneratedAlertPreview[]>([]);

  // Quick Roll-Call by Student Code + sheet controls
  const [quickCodeInput, setQuickCodeInput] = useState('');
  const [quickCodeFeedback, setQuickCodeFeedback] = useState<{
    ok: boolean;
    text: string;
    studentId?: string;
  } | null>(null);
  const [highlightedStudentId, setHighlightedStudentId] = useState<string | null>(null);
  const [rollViewMode, setRollViewMode] = useState<'sheet' | 'cards'>('sheet');
  const [showAllGradesInRoll, setShowAllGradesInRoll] = useState(false);
  const [filterByGroupOnly, setFilterByGroupOnly] = useState(false);
  const [rollSearch, setRollSearch] = useState('');
  const [entriesMap, setEntriesMap] = useState<Record<string, SessionStudentEntry>>({});

  // History list controls
  const [historySearch, setHistorySearch] = useState('');
  const [historyGrade, setHistoryGrade] = useState('الكل');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<string>('الكل');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAlertId, setCopiedAlertId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Auto-save controls (debounced, enabled by default for zero-delay tracking)
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [autoSavedAtLabel, setAutoSavedAtLabel] = useState('');
  const lastAutoSavedSigRef = React.useRef('');
  const skipNextAutoSaveRef = React.useRef(false);
  const autoSaveTimerRef = React.useRef<number | null>(null);
  const persistSessionRef = React.useRef<((opts: { closeAfter: boolean; isAuto?: boolean }) => Promise<void>) | null>(null);

  const buildDefaultEntry = (s: Student): SessionStudentEntry => ({
    studentId: s.id,
    studentName: s.fullName,
    studentCode: s.studentCode,
    attendance: 'حضر',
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
    setEnabledCriteria(DEFAULT_CRITERIA_BY_TYPE[nextType]);
    if (nextType === 'امتحان شامل' && examMaxScore < 50) {
      setExamMaxScore(100);
    } else if ((nextType === 'امتحان حصة' || nextType === 'تسميع') && examMaxScore > 50) {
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
    const chosenType = forcedType || 'حصة متابعة';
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

    const defaultGrade =
      sheetOverride?.gradeLevel && sheetOverride.gradeLevel !== 'الكل'
        ? sheetOverride.gradeLevel
        : preset?.gradeLevel && preset.gradeLevel !== 'الكل'
        ? preset.gradeLevel
        : matchedTeacher?.activeGrades?.[0] || GRADE_LEVELS[3];

    const resolvedName =
      preset?.instructor ||
      matchedTeacher?.name ||
      scopedTeacher?.name ||
      teacherProfiles[0]?.name ||
      DEFAULT_TEACHER_PROFILES[0].name;
    const resolvedSubject = matchedTeacher?.subject || scopedTeacher?.subject || '';

    setTitle(
      preset?.title ||
        (resolvedSubject
          ? `${chosenType} — ${resolvedSubject} (${defaultGrade})`
          : `${chosenType} — ${defaultGrade}`)
    );
    setGradeLevel(defaultGrade);
    setGroupId(preset?.groupId || '');
    setGroupName(preset?.groupName || '');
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
    setQuickPersistedAlerts({});
    const loadedRules = resolveTeacherAlertRules(matchedTeacher?.alertRules);
    if (chosenType === 'امتحان شامل' || chosenType === 'امتحان حصة') {
      setAlertRules({ ...loadedRules, examRule: loadedRules.examRule === 'off' ? 'below_threshold' : loadedRules.examRule });
    } else {
      setAlertRules(loadedRules);
    }
    setSavedDefaultRulesNotice(false);
    setQuickCodeInput('');
    setQuickCodeFeedback(null);
    setHighlightedStudentId(null);
    setShowAllGradesInRoll(preset?.gradeLevel === 'الكل');
    setRollViewMode('sheet');
    setRollSearch('');

    const map: Record<string, SessionStudentEntry> = {};
    students.forEach((s) => {
      map[s.id] = buildDefaultEntry(s);
    });
    setEntriesMap(map);
    skipNextAutoSaveRef.current = true;
    setAutoSaveState('idle');
    setAutoSavedAtLabel('');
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
      openNewSession(null, 'حصة متابعة', prefillSheet);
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
    setAssessmentType(sess.assessmentType || 'حصة متابعة');
    setEnabledCriteria(
      sess.enabledCriteria && sess.enabledCriteria.length > 0
        ? sess.enabledCriteria
        : ['attendance', 'fees', 'homework', 'studied']
    );
    setExamMaxScore(sess.examMaxScore && sess.examMaxScore > 0 ? sess.examMaxScore : 20);
    setTitle(sess.title);
    setGradeLevel(sess.gradeLevel);
    setGroupId(sess.groupId || '');
    setGroupName(sess.groupName || '');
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
    setHighlightedStudentId(null);
    setShowAllGradesInRoll(sess.gradeLevel === 'الكل');
    setRollSearch('');

    const map: Record<string, SessionStudentEntry> = {};
    students.forEach((s) => {
      map[s.id] = buildDefaultEntry(s);
    });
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
    });
    setEntriesMap(map);
    skipNextAutoSaveRef.current = true;
    setAutoSaveState('idle');
    setAutoSavedAtLabel('');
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

  // Students currently shown in roll-call editor (scoped by Teacher Sheet + Grade Level + optional Group)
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

  const applyBulkToVisible = (patch: Partial<SessionStudentEntry>) => {
    setEntriesMap((prev) => {
      const next = { ...prev };
      visibleStudents.forEach((s) => {
        const current = next[s.id] || buildDefaultEntry(s);
        next[s.id] = { ...current, ...patch };
      });
      return next;
    });
  };

  const hasCriterion = (key: SessionCriteriaKey) => enabledCriteria.includes(key);
  const examEnabled = hasCriterion('exam');
  const effectiveMaxScore = Math.max(1, Number(examMaxScore) || 20);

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

    updateStudentEntry(exactMatch, {
      attendance: 'حضر',
      absenceReason: '',
    });
    setHighlightedStudentId(exactMatch.id);
    setQuickCodeFeedback({
      ok: true,
      text: `تم تحضير الطالب: ${exactMatch.fullName} (كود ${exactMatch.studentCode})`,
      studentId: exactMatch.id,
    });
    setQuickCodeInput('');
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

  const handleQuickPersistSingleAlert = async (
    liveAlert: LiveStudentInstantAlert,
    status: 'جديد' | 'تم الإرسال'
  ) => {
    if (!ownerId) return;
    setQuickPersistedAlerts((prev) => ({
      ...prev,
      [liveAlert.payload.studentId]: status,
    }));
    const path = `parent_alerts/${liveAlert.alertId}`;
    const alertRef = doc(db, 'parent_alerts', liveAlert.alertId);
    try {
      const existingInState = parentAlerts.find((a) => a.id === liveAlert.alertId);
      const snap = existingInState ? null : await getDoc(alertRef);
      if (existingInState || snap?.exists()) {
        await updateDoc(alertRef, {
          studentId: liveAlert.payload.studentId,
          studentName: liveAlert.payload.studentName,
          parentPhone: liveAlert.payload.parentPhone,
          title: liveAlert.payload.title,
          message: liveAlert.payload.message,
          priority: liveAlert.payload.priority,
          status,
          teacherId: liveAlert.payload.teacherId,
          updatedAt: serverTimestamp(),
        });
      } else {
        const detectedCats = detectRuleCategoriesFromAlert({
          id: liveAlert.alertId,
          title: liveAlert.payload.title,
          message: liveAlert.payload.message,
        });
        const duplicateOpen =
          detectedCats.length > 0 &&
          detectedCats.every((cat) =>
            hasOpenRuleAlert(parentAlerts, liveAlert.payload.studentId, cat)
          );
        if (!duplicateOpen) {
          await setDoc(alertRef, {
            ...liveAlert.payload,
            status,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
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
  }: {
    closeAfter: boolean;
    isAuto?: boolean;
  }) => {
    if (!isAuto) {
      setFormError(null);
      setAutomationBanner(null);
    }

    if (!title.trim()) {
      if (!isAuto) setFormError('يرجى كتابة اسم أو موضوع الحصة / التقييم.');
      return;
    }

    if (!editingSession && !prepConfirmed) {
      if (!isAuto) {
        setFormError(
          `شرط مسبق: ${prepCondition.conditionTitle} — يرجى تأكيد إتمام التحضير/التجهيز في خانة الشرط المسبق أسفل القائمة قبل اعتماد الرصد.`
        );
      }
      return;
    }

    if (visibleStudents.length === 0) {
      if (!isAuto) {
        setFormError('لا يوجد طلاب في القائمة لحفظ السجل. أضف طلاباً أولاً أو فعّل عرض جميع الطلاب.');
      }
      return;
    }

    if (isAuto && saving) return;

    if (isAuto) {
      setAutoSaveState('saving');
    } else {
      setSaving(true);
    }
    const sessionId = editingSession ? editingSession.id : draftSessionId || createDocId('sess');
    const path = `class_sessions/${sessionId}`;

    try {
      const finalEntries: SessionStudentEntry[] = visibleStudents.slice(0, 150).map((s) => {
        const entry = entriesMap[s.id] || buildDefaultEntry(s);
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
        title: title.trim().slice(0, FIELD_LIMITS.titleMax),
        gradeLevel: (gradeLevel || GRADE_LEVELS[5]).slice(0, FIELD_LIMITS.gradeLevelMax),
        groupName: groupName.trim().slice(0, FIELD_LIMITS.groupNameMax),
        groupId: groupId.slice(0, 128),
        instructorName: instructorName.trim().slice(0, FIELD_LIMITS.fullNameMax),
        sessionDate: (sessionDate || todayIsoDate()).slice(0, FIELD_LIMITS.dateLabelMax),
        sessionNotes: sessionNotes.trim().slice(0, FIELD_LIMITS.notesMax),
        assessmentType,
        enabledCriteria: enabledCriteria.slice(0, 10),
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

      // Sync daily tuition payment delta & exam grades cleanly
      if (syncTuitionToStudent && hasCriterion('fees')) {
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

      // Automatic Parent Alerts & Follow-up Tasks on Absence / Low Exam Score (create, update, or clean up)
      const existingAlertMap = new Map(parentAlerts.map((a) => [a.id, a]));
      const existingTaskMap = new Map(teacherTasks.map((t) => [t.id, t]));
      let autoAbsenceAlertsCreated = 0;
      let autoLowScoreAlertsCreated = 0;
      let autoAlertsUpdated = 0;
      let autoTasksCreated = 0;
      let completedPrepTasks = 0;
      const generatedAlertsPreview: GeneratedAlertPreview[] = [];

      if (!editingSession && prepConfirmed && matchingPendingPrepTasks.length > 0) {
        matchingPendingPrepTasks.slice(0, 3).forEach((t) => {
          batch.update(doc(db, 'teacher_tasks', t.id), {
            isDone: true,
            updatedAt: serverTimestamp(),
          });
          completedPrepTasks += 1;
        });
      }

      const createdAlertsForSync: ParentAlert[] = [];

      finalEntries.forEach((entry) => {
        const targetStudent = students.find((st) => st.id === entry.studentId);
        const phone = targetStudent?.parentPhone || '';
        const evaluation = evaluateEntryAlertReasons({
          entry,
          enabledCriteria,
          examMaxScore: effectiveMaxScore,
          rules: alertRules,
          methodology: resolvedMethodology,
          extendedRules: extendedAlertRules,
        });

        const absAlertId = buildSessionAlertDocId(sessionId, entry.studentId, 'absence');
        const repAlertId = buildSessionAlertDocId(sessionId, entry.studentId, 'report');
        const absTaskId = `tsk_abs_${sessionId}_${entry.studentId}`.slice(0, 128);

        if (!evaluation.shouldNotify) {
          // Clean up any unsent auto alerts and close auto-absence task if attendance reverted to حضر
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

      attachAuditToBatch(batch, auditActor, {
        action: editingSession ? 'session_update' : 'session_create',
        targetType: 'class_session',
        targetId: sessionId,
        targetName: title.trim(),
        teacherId: resolvedTeacherId,
        summary: `${editingSession ? 'تعديل' : 'تسجيل'} ${assessmentType} «${title.trim()}» (${finalEntries.length} طالب · ${sessionPayload.sessionDate})`,
      });

      await batch.commit();

      // Keep normalized sessions & attendance collections in sync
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
        teacherId: resolvedTeacherId,
        entries: finalEntries,
        ownerId,
      };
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
      });

      lastAutoSavedSigRef.current = draftSignature;

      const summaryParts: string[] = [`تم حفظ ${assessmentType} «${title.trim()}» بنجاح.`];
      if (autoAbsenceAlertsCreated > 0) {
        summaryParts.push(`تم إدراج ${autoAbsenceAlertsCreated} تنبيه غياب تلقائي لأولياء الأمور`);
      }
      if (autoLowScoreAlertsCreated > 0) {
        summaryParts.push(`تم إنشاء ${autoLowScoreAlertsCreated} تنبيه نتيجة اختبار تلقائي`);
      }
      if (autoAlertsUpdated > 0) {
        summaryParts.push(`وتحديث ${autoAlertsUpdated} تنبيه تلقائي`);
      }
      if (autoTasksCreated > 0) {
        summaryParts.push(`وإضافة ${autoTasksCreated} مهمة متابعة`);
      }
      if (completedPrepTasks > 0) {
        summaryParts.push(`وإنهاء ${completedPrepTasks} مهمة تحضير مسبقة`);
      }

      if (isAuto) {
        setEditingSession(savedSessionObj);
        setLastSavedSessionSnapshot(savedSessionObj);
        setAutoSaveState('saved');
        setAutoSavedAtLabel(
          new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
        );
        if (autoAbsenceAlertsCreated > 0 || autoLowScoreAlertsCreated > 0 || autoAlertsUpdated > 0) {
          setAutomationBanner(summaryParts.join(' · '));
        }
        setRecentAutoAlerts(generatedAlertsPreview);
      } else {
        setLastSavedSessionSnapshot(savedSessionObj);
        setAutomationBanner(summaryParts.join(' · '));
        setRecentAutoAlerts(generatedAlertsPreview);
        if (closeAfter) {
          setShowEditor(false);
          setEditingSession(null);
        } else {
          setEditingSession(savedSessionObj);
          setAutoSaveState('saved');
          setAutoSavedAtLabel(
            new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
          );
        }
      }
    } catch (err) {
      if (isAuto) {
        setAutoSaveState('idle');
      }
      handleFirestoreError(
        err,
        editingSession ? OperationType.UPDATE : OperationType.CREATE,
        path
      );
    } finally {
      if (!isAuto) {
        setSaving(false);
      }
    }
  };

  persistSessionRef.current = persistSession;

  React.useEffect(() => {
    if (!showEditor) {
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

    if (
      !autoSaveEnabled ||
      !title.trim() ||
      visibleStudents.length === 0 ||
      (!editingSession && !prepConfirmed)
    ) {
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
      void persistSessionRef.current?.({ closeAfter: false, isAuto: true });
    }, 1000);

    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    autoSaveEnabled,
    showEditor,
    draftSignature,
    title,
    visibleStudents.length,
    editingSession,
    prepConfirmed,
  ]);

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistSession({ closeAfter: true, isAuto: false });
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

  const markAlertAsSent = async (alertId: string) => {
    setRecentAutoAlerts((prev) =>
      prev.map((a) => (a.id === alertId ? { ...a, sent: true } : a))
    );
    try {
      await updateDoc(doc(db, 'parent_alerts', alertId), {
        status: 'تم الإرسال',
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking status sync
    }
  };

  const copyAlertMessage = async (alertId: string, msg: string) => {
    await navigator.clipboard.writeText(msg);
    setCopiedAlertId(alertId);
    setTimeout(() => setCopiedAlertId(null), 1800);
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
      const matchType =
        historyTypeFilter === 'الكل' ||
        (s.assessmentType || 'حصة متابعة') === historyTypeFilter;
      const matchSearch =
        !q ||
        s.title.toLowerCase().includes(q) ||
        (s.groupName || '').toLowerCase().includes(q) ||
        s.sessionDate.includes(q);
      return matchTeacher && matchGrade && matchType && matchSearch;
    });
  }, [sessions, scopedTeacher, activeSheetTeacherId, teacherProfiles, historyGrade, historyTypeFilter, historySearch]);

  return (
    <div className="space-y-6">
      {/* Header + Quick Assessment Launchers */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            سجل الحصص والتقييمات الدورية والنسب المئوية
          </h2>
          <p className="text-sm text-[#4A5568]">
            اختر نوع التقييم اليوم (امتحان حصة، تسميع، امتحان شامل، نشاط تفاعلي، أو حصة متابعة) وحدد البنود التي ستُقيّم عليها الطلاب مع حساب النسبة المئوية تلقائياً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openNewSession(null, 'امتحان حصة')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <Percent className="w-4 h-4 text-[#F5D08A]" />
            <span>امتحان حصة</span>
          </button>
          <button
            type="button"
            onClick={() => openNewSession(null, 'امتحان شامل')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-[#9E7221] text-white text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <Award className="w-4 h-4" />
            <span>امتحان شامل</span>
          </button>
          <button
            type="button"
            onClick={() => openNewSession(null, 'تسميع')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer whitespace-nowrap"
          >
            <BookOpenCheck className="w-4 h-4 text-[#0D6E52]" />
            <span>تسميع</span>
          </button>
          <button
            type="button"
            onClick={() => openNewSession(null, 'نشاط تفاعلي')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer whitespace-nowrap"
          >
            <Activity className="w-4 h-4 text-[#9E7221]" />
            <span>نشاط تفاعلي</span>
          </button>
          <button
            type="button"
            onClick={() => openNewSession(null, 'حصة متابعة')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>حصة متابعة جديدة</span>
          </button>
          <button
            type="button"
            onClick={() => setShowMethodologyModal((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
              showMethodologyModal
                ? 'bg-[#FAF5EB] border-[#9E7221] text-[#8A641E]'
                : 'bg-white border-[#D8D1C4] text-[#0F1E2E] hover:bg-[#FAF8F5]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 text-[#9E7221]" />
            <span>البنود والنسب المفتوحة</span>
          </button>
          {onNavigateToAlerts && (
            <button
              type="button"
              onClick={() => onNavigateToAlerts('absence')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-semibold rounded-lg hover:bg-[#FEE2E2] cursor-pointer whitespace-nowrap"
            >
              <BellRing className="w-4 h-4" />
              <span>تنبيهات الغياب</span>
            </button>
          )}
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
          <div className="flex items-center gap-2 shrink-0">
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
        <div className="bg-[#FAF5EB] border border-[#9E7221]/50 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#9E7221]/25">
            <div className="flex items-center gap-2">
              <BellRing className="w-5 h-5 text-[#B91C1C]" />
              <div>
                <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                  تنبيهات وتقارير أولياء الأمور الجاهزة للإرسال ({recentAutoAlerts.length})
                </h3>
                <p className="text-xs text-[#4A5568]">
                  تم ترحيل التنبيهات تلقائياً إلى قسم تنبيهات أولياء الأمور لإرسالها عبر واتساب بدون نسيان أي طالب.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onNavigateToAlerts && (
                <button
                  type="button"
                  onClick={() => onNavigateToAlerts('absence')}
                  className="px-3.5 py-2 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap"
                >
                  عرض قسم تنبيهات الغياب وأولياء الأمور
                </button>
              )}
              <button
                type="button"
                onClick={() => setRecentAutoAlerts([])}
                className="p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {recentAutoAlerts.map((item) => {
              const waHref = buildWhatsAppUrl(item.parentPhone, item.message, whatsAppConfig);
              return (
                <div
                  key={item.id}
                  className="bg-white border border-[#E5E0D5] rounded-xl p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-[#0F1E2E]">
                      {item.studentName}
                    </span>
                    <span className="font-mono text-xs text-[#64748B] tabular-nums">
                      {item.parentPhone || 'بدون رقم'}
                    </span>
                  </div>
                  <p className="text-xs text-[#334155] leading-relaxed bg-[#FAF8F5] p-2.5 rounded-lg border border-[#E5E0D5]">
                    {item.message}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void markAlertAsSent(item.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0D6E52] text-white text-xs font-semibold rounded-lg hover:opacity-95"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>
                        {item.sent ? 'تم فتح واتساب ✓' : 'إرسال عبر واتساب لولي الأمر'}
                      </span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void copyAlertMessage(item.id, item.message)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold text-[#0F1E2E] rounded-lg cursor-pointer"
                    >
                      {copiedAlertId === item.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ النص</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Interactive Configurable Session & Percentage Evaluator */}
      {showEditor && (
        <form
          onSubmit={handleSaveSession}
          className="bg-white border border-[#9E7221]/50 rounded-2xl p-6 space-y-6"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <div>
              <p className="text-xs font-medium text-[#8A641E]">
                {editingSession
                  ? 'تعديل سجل حصة / تقييم سابق'
                  : 'إعداد تقييم الحصة — اختر نوع التقييم وبنود اليوم'}
              </p>
              <h3 className="font-display text-xl font-bold text-[#0F1E2E]">
                {editingSession ? editingSession.title : `${assessmentType} · متابعة وتقييم الطلاب`}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowEditor(false)}
              className="text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Step 1: Choose Evaluation Mode + Criteria Builder + Exam Max Score */}
          <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-5 space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#0F1E2E] mb-2">
                1. نوع الحصة أو التقييم الدوري اليوم
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {SESSION_ASSESSMENT_TYPES.map((t) => {
                  const active = assessmentType === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleSelectAssessmentType(t)}
                      className={`py-2.5 px-3 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                          : 'bg-white text-[#334155] border-[#D8D1C4] hover:border-[#0B3B32]'
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <label className="block text-xs font-bold text-[#0F1E2E]">
                  2. حدد البنود التي ستقيّم عليها الطلاب في هذا اليوم (قابلة للتعديل وإضافة بنود جديدة)
                </label>
                <button
                  type="button"
                  onClick={() => setShowMethodologyModal(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8A641E] hover:underline cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>تعديل أسماء البنود / إضافة بند جديد ({customCriteria.length} مخصص)</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {SESSION_CRITERIA_META.map((crit) => {
                  const active = hasCriterion(crit.key);
                  const customLabel = getCriterionLabel(resolvedMethodology, crit.key, crit.label);
                  return (
                    <button
                      key={crit.key}
                      type="button"
                      onClick={() => toggleCriterion(crit.key)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#0F1E2E] text-white border-[#0F1E2E]'
                          : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:bg-[#F3F0EA]'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          active ? 'bg-[#F5D08A]' : 'bg-[#CBD5E1]'
                        }`}
                      />
                      <span>{customLabel}</span>
                    </button>
                  );
                })}
                {customCriteria.map((cc) => (
                  <span
                    key={cc.key}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#0D6E52]/40 bg-[#ECFDF5] text-[#0D6E52] text-xs font-bold"
                  >
                    <span>+ {cc.label}</span>
                    <span className="font-mono text-[10px] opacity-80">({cc.weight}%)</span>
                  </span>
                ))}
              </div>
            </div>

            {examEnabled && (
              <div className="p-4 bg-white border border-[#9E7221]/40 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold text-[#0F1E2E] flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#9E7221]" />
                    <span>مقياس درجة الامتحان اليوم (الدرجة من كام؟)</span>
                  </p>
                  <p className="text-[11px] text-[#64748B] mt-0.5">
                    اكتب النهاية العظمى للامتحان، وبمجرد إدخال درجة كل طالب سيتم حساب نسبته المئوية (%) ومستواه تلقائياً.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {EXAM_MAX_PRESETS.map((presetScore) => (
                    <button
                      key={presetScore}
                      type="button"
                      onClick={() => setExamMaxScore(presetScore)}
                      className={`px-3 py-1.5 rounded-lg border font-mono text-xs font-bold tabular-nums cursor-pointer ${
                        effectiveMaxScore === presetScore
                          ? 'bg-[#9E7221] text-white border-[#9E7221]'
                          : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#D8D1C4]'
                      }`}
                    >
                      من {presetScore}
                    </button>
                  ))}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-[#4A5568]">أو:</span>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={examMaxScore}
                      onChange={(e) => setExamMaxScore(Math.max(1, Number(e.target.value) || 1))}
                      className="w-20 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg font-mono text-xs font-bold tabular-nums text-center"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Step 0 & Metadata: Pick Group First (with location/day/time) + Schedule Preset */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {groups.length > 0 && (
              <div className="lg:col-span-4 bg-[#FAF5EB] border border-[#9E7221]/35 rounded-xl p-4 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label className="block text-xs font-bold text-[#0F1E2E]">
                      اختر المجموعة من مجموعاتك المسجلة *
                    </label>
                    <p className="text-[11px] text-[#4A5568]">
                      عند اختيار المجموعة يتم تعبئة الصف ومكان الحصة واليوم تلقائياً وإظهار تفاصيلها.
                    </p>
                  </div>
                  {selectedGroupObj && (
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B3B32] cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={filterByGroupOnly}
                        onChange={(e) => setFilterByGroupOnly(e.target.checked)}
                        className="accent-[#0B3B32] w-4 h-4"
                      />
                      <span>عرض طلاب هذه المجموعة فقط</span>
                    </label>
                  )}
                </div>

                <div className="flex flex-col md:flex-row md:items-center gap-3">
                  <select
                    value={groupId}
                    onChange={(e) => {
                      const gId = e.target.value;
                      setGroupId(gId);
                      const g = groups.find((item) => item.id === gId);
                      if (g) {
                        setGroupName(g.title);
                        if (g.gradeLevel) {
                          setGradeLevel(g.gradeLevel);
                          setShowAllGradesInRoll(false);
                        }
                        if (!scopedTeacher && g.teacherId) {
                          setEditorTeacherId(g.teacherId);
                          setInstructorName(g.teacherName || instructorName);
                        }
                      } else {
                        setGroupName('');
                        setFilterByGroupOnly(false);
                      }
                    }}
                    className="w-full md:w-96 px-3.5 py-2.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-bold text-[#0F1E2E]"
                  >
                    <option value="">— كل مجموعات الصف / اختيار يدوي —</option>
                    {groups
                      .filter(
                        (g) =>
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

                  {selectedGroupObj && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#0F1E2E] bg-white border border-[#E5E0D5] px-3.5 py-2 rounded-lg">
                      <span>
                        <strong className="text-[#8A641E]">مكان الحصة:</strong>{' '}
                        {selectedGroupObj.location || 'مقر السنتر'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="text-[#0B3B32]">اليوم والموعد:</strong>{' '}
                        {selectedGroupObj.dayOfWeek} ({selectedGroupObj.timeSlot})
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {schedules.length > 0 && !editingSession && (
              <div className="lg:col-span-4">
                <label className="block text-xs font-semibold text-[#4A5568] mb-1">
                  أو استيراد سريع من جدول الحصص (اختياري)
                </label>
                <select
                  defaultValue=""
                  onChange={(e) => applySchedulePreset(e.target.value)}
                  className="w-full md:w-96 px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
                >
                  <option value="">— اختر حصة من الجدول لملء البيانات تلقائياً —</option>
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

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                عنوان الحصة / الامتحان *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.titleMax}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: امتحان الحصة على الفصل الأول"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                الصف الدراسي *
              </label>
              <select
                value={gradeLevel}
                onChange={(e) => {
                  setGradeLevel(e.target.value);
                  if (e.target.value === 'الكل') setShowAllGradesInRoll(true);
                }}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                <option value="الكل">جميع الصفوف</option>
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                التاريخ *
              </label>
              <input
                type="date"
                required
                value={sessionDate}
                onChange={(e) => setSessionDate(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                الشيت / المعلم
              </label>
              <select
                disabled={Boolean(scopedTeacher)}
                value={editorTeacherId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setEditorTeacherId(nextId);
                  const found = teacherProfiles.find((tp) => tp.id === nextId);
                  if (found) {
                    setInstructorName(found.name);
                  }
                }}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold disabled:opacity-70"
              >
                {!scopedTeacher && <option value="all">جميع طلاب السنتر</option>}
                {teacherProfiles.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    شيت {tp.name} ({tp.subject})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                اسم المجموعة / القاعة
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.groupNameMax}
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="مثال: مجموعة النخبة"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                ملاحظة عامة عن الحصة (اختياري)
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.notesMax}
                value={sessionNotes}
                onChange={(e) => setSessionNotes(e.target.value)}
                placeholder="مثال: حل 30 سؤال تطبيق + مراجعة سريعة..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>
          </div>

          {/* Live Roll-Call & Percentage Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-[#E5E0D5] text-center">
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
                <p className="text-[11px] text-[#64748B]">متوسط نسبة الامتحان</p>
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
              <p className="text-[11px] text-[#64748B]">كان مذاكر</p>
              <p className="font-display text-lg font-bold text-[#0F1E2E] tabular-nums">
                {editorStats.studied}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[11px] text-[#64748B]">دفعوا المصاريف اليوم</p>
              <p className="font-display text-lg font-bold text-[#0D6E52] tabular-nums">
                {editorStats.feePaidCount}
              </p>
            </div>
            <div className="p-3">
              <p className="text-[11px] text-[#64748B]">إجمالي المحصّل</p>
              <p className="font-display text-lg font-bold text-[#8A641E] tabular-nums">
                {editorStats.tuitionSum} ج.م
              </p>
            </div>
          </div>

          {/* Quick Student Code Roll-Call Bar */}
          {hasCriterion('attendance') && (
            <div className="p-4 rounded-xl bg-[#ECFDF5]/60 border border-[#10B981]/35 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-[#0D6E52]" />
                  <div>
                    <p className="text-xs font-bold text-[#0F1E2E]">
                      تحضير سريع بكود الطالب (أو قارئ الباركود)
                    </p>
                    <p className="text-[11px] text-[#4A5568]">
                      اكتب كود الطالب (مثال: 101) واضغط Enter لتسجيله «حاضر» فوراً داخل الحصة.
                    </p>
                  </div>
                </div>
                {quickCodeFeedback && (
                  <span
                    className={`text-xs font-bold ${
                      quickCodeFeedback.ok ? 'text-[#0D6E52]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {quickCodeFeedback.text}
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={quickCodeInput}
                  onChange={(e) => setQuickCodeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleQuickCodeAttendance();
                    }
                  }}
                  placeholder="أدخل كود الطالب (مثال: 101) ثم اضغط Enter..."
                  className="flex-1 px-3.5 py-2 bg-white border border-[#10B981]/40 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:border-[#0D6E52]"
                />
                <button
                  type="button"
                  onClick={() => handleQuickCodeAttendance()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0D6E52] text-white text-xs font-semibold rounded-lg hover:bg-[#0B5942] cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  <span>تحضير بالكود</span>
                </button>
              </div>
            </div>
          )}

          {/* Search + Quick Bulk Choice Actions */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-[#E5E0D5]">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-64">
                <Search className="w-4 h-4 text-[#64748B] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={rollSearch}
                  onChange={(e) => setRollSearch(e.target.value)}
                  placeholder="ابحث بالاسم أو الكود..."
                  className="w-full pr-9 pl-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showAllGradesInRoll}
                  onChange={(e) => setShowAllGradesInRoll(e.target.checked)}
                  className="accent-[#9E7221]"
                />
                <span>عرض طلاب كل الصفوف</span>
              </label>

              {hasCriterion('fees') && (
                <label className="inline-flex items-center gap-2 text-xs text-[#0D6E52] font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncTuitionToStudent}
                    onChange={(e) => setSyncTuitionToStudent(e.target.checked)}
                    className="accent-[#0D6E52]"
                  />
                  <span>ترحيل المصاريف لرصيد الطالب تلقائياً</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-[#F3F0EA] rounded-lg p-0.5 border border-[#E5E0D5]">
                <button
                  type="button"
                  onClick={() => setRollViewMode('sheet')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                    rollViewMode === 'sheet'
                      ? 'bg-[#0F1E2E] text-white'
                      : 'text-[#4A5568]'
                  }`}
                >
                  جدول الشيت (✓ / ✕)
                </button>
                <button
                  type="button"
                  onClick={() => setRollViewMode('cards')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                    rollViewMode === 'cards'
                      ? 'bg-[#0F1E2E] text-white'
                      : 'text-[#4A5568]'
                  }`}
                >
                  بطاقات مفصلة
                </button>
              </div>

              {hasCriterion('attendance') && (
                <button
                  type="button"
                  onClick={() => applyBulkToVisible({ attendance: 'حضر', absenceReason: '' })}
                  className="px-3 py-1.5 bg-[#ECFDF5] text-[#0D6E52] text-xs font-semibold rounded-lg cursor-pointer hover:opacity-90"
                >
                  ✓ تحضير الكل
                </button>
              )}
              {hasCriterion('homework') && (
                <button
                  type="button"
                  onClick={() => applyBulkToVisible({ homeworkStatus: 'عمل الواجب' })}
                  className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg cursor-pointer hover:bg-[#F3F0EA]"
                >
                  الكل عمل الواجب
                </button>
              )}
              {hasCriterion('studied') && (
                <button
                  type="button"
                  onClick={() => applyBulkToVisible({ studiedStatus: 'كان مذاكر' })}
                  className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg cursor-pointer hover:bg-[#F3F0EA]"
                >
                  الكل كان مذاكر
                </button>
              )}
              {hasCriterion('recitation') && (
                <button
                  type="button"
                  onClick={() => applyBulkToVisible({ recitationStatus: 'أتقن التسميع' })}
                  className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg cursor-pointer hover:bg-[#F3F0EA]"
                >
                  الكل أتقن التسميع
                </button>
              )}
              {hasCriterion('activity') && (
                <button
                  type="button"
                  onClick={() => applyBulkToVisible({ activityStatus: 'تفاعل ممتاز' })}
                  className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg cursor-pointer hover:bg-[#F3F0EA]"
                >
                  الكل تفاعل ممتاز
                </button>
              )}
            </div>
          </div>

          {/* Zero-Paperwork Auto-Save Bar + Live Sheet Table Export */}
          <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F1E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSaveEnabled}
                  onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                  className="accent-[#0D6E52] w-4 h-4"
                />
                <span>حفظ تلقائي فوري أثناء الرصد</span>
              </label>

              {autoSaveEnabled && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                  {autoSaveState === 'saving' ? (
                    <span className="text-[#8A641E] inline-flex items-center gap-1">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>جاري الحفظ التلقائي...</span>
                    </span>
                  ) : autoSaveState === 'saved' && autoSavedAtLabel ? (
                    <span className="text-[#0D6E52] inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>تم الحفظ تلقائياً ({autoSavedAtLabel})</span>
                    </span>
                  ) : !editingSession && !prepConfirmed ? (
                    <span className="text-[#64748B]">
                      أكّد شرط التحضير أسفل القائمة لتفعيل الحفظ التلقائي للجلسة
                    </span>
                  ) : (
                    <span className="text-[#64748B]">جاهز — يحفظ كل تغيير فوراً</span>
                  )}
                </span>
              )}
            </div>

            {visibleStudents.length > 0 && (
              <TableExportActions
                filename={`session_roll_${sessionDate}`}
                headers={[
                  'الكود',
                  'اسم الطالب',
                  'الحضور',
                  'الدرجة',
                  'النسبة %',
                  'الواجب',
                  'المذاكرة',
                  'التسميع',
                  'النشاط',
                  'حالة المصاريف',
                  'المدفوع اليوم (ج.م)',
                  'ملاحظات / سبب الغياب',
                ]}
                rows={visibleStudents.map((st) => {
                  const en = entriesMap[st.id] || buildDefaultEntry(st);
                  const pct = calcExamPercentage(en.examScore, effectiveMaxScore);
                  return [
                    `#${st.studentCode}`,
                    st.fullName,
                    en.attendance === 'غاب' ? 'لم يحضر' : en.attendance,
                    en.examScore !== undefined ? `${en.examScore}/${effectiveMaxScore}` : '—',
                    pct !== null ? `${pct}%` : '—',
                    en.homeworkStatus,
                    en.studiedStatus,
                    en.recitationStatus || '—',
                    en.activityStatus || '—',
                    en.feeStatus || (en.tuitionPaidAmount > 0 ? 'دفع' : 'لم يدفع'),
                    en.tuitionPaidAmount || 0,
                    en.attendance !== 'حضر' ? en.absenceReason || '—' : en.notes || '—',
                  ];
                })}
              />
            )}
          </div>

          {/* Instant Absence & Teacher-Defined Alert Criteria Quick Strip */}
          {(() => {
            const resolvedTeacherIdForLive = (
              editingSession?.teacherId ||
              scopedTeacher?.id ||
              (editorTeacherId !== 'all' ? editorTeacherId : '') ||
              teacherProfiles.find((tp) => tp.name === instructorName)?.id ||
              ''
            ).slice(0, 128);

            const flaggedCount = visibleStudents.reduce((acc, st) => {
              const en = entriesMap[st.id] || buildDefaultEntry(st);
              const ev = evaluateEntryAlertReasons({
                entry: en,
                enabledCriteria,
                examMaxScore: effectiveMaxScore,
                rules: alertRules,
                methodology: resolvedMethodology,
                extendedRules: extendedAlertRules,
              });
              return acc + (ev.shouldNotify ? 1 : 0);
            }, 0);

            return (
              <div className="bg-white border border-[#9E7221]/40 rounded-xl p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <BellRing className="w-4 h-4 text-[#B91C1C] shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-[#0F1E2E]">
                        تنبيهات ولي الأمر الفورية أثناء الحصة (الغياب + معاييرك المخصصة)
                      </p>
                      <p className="text-[11px] text-[#4A5568]">
                        بمجرد تسجيل غياب طالب أو مخالفة معيار، يظهر زر «إرسال واتساب الآن» جاهزاً في نفس السطر للإرسال الفوري.{' '}
                        <strong className="text-[#B91C1C] tabular-nums">
                          ({flaggedCount} طالب ينطبق عليه التنبيه حالياً)
                        </strong>
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowQuickRulesPanel((prev) => !prev)}
                      className="px-3 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/50 text-[#8A641E] text-[11px] font-bold rounded-lg hover:bg-[#F3E9D2] cursor-pointer whitespace-nowrap"
                    >
                      {showQuickRulesPanel ? 'إخفاء معايير التنبيه' : 'تخصيص معايير التنبيه الآن'}
                    </button>
                    {resolvedTeacherIdForLive && savedDefaultRulesNotice && (
                      <span className="text-[11px] font-bold text-[#0D6E52]">✓ تم الحفظ</span>
                    )}
                  </div>
                </div>

                {showQuickRulesPanel && (
                  <div className="pt-3 border-t border-[#E5E0D5] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div className="p-2 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
                      <label className="block text-[10px] font-bold text-[#334155]">
                        تنبيه الغياب الفوري
                      </label>
                      <select
                        value={alertRules.attendanceRule}
                        onChange={(e) =>
                          setAlertRules({
                            ...alertRules,
                            attendanceRule: e.target.value as AlertAttendanceRule,
                          })
                        }
                        className="w-full px-2 py-1 bg-white border border-[#D8D1C4] rounded text-[11px] font-semibold"
                      >
                        <option value="absent_only">عند الغياب (لم يحضر)</option>
                        <option value="absent_or_excused">الغياب أو الاعتذار</option>
                        <option value="off">إيقاف</option>
                      </select>
                    </div>

                    <div className="p-2 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
                      <label className="block text-[10px] font-bold text-[#334155]">
                        حد درجة الامتحان (%)
                      </label>
                      <div className="flex items-center gap-1">
                        <select
                          value={alertRules.examRule}
                          onChange={(e) =>
                            setAlertRules({
                              ...alertRules,
                              examRule: e.target.value as AlertExamRule,
                            })
                          }
                          className="flex-1 px-2 py-1 bg-white border border-[#D8D1C4] rounded text-[11px] font-semibold"
                        >
                          <option value="below_threshold">أقل من %</option>
                          <option value="all_scored">كل الدرجات</option>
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
                          className="w-12 px-1 py-1 bg-white border border-[#D8D1C4] rounded text-[11px] font-mono font-bold text-center"
                        />
                      </div>
                    </div>

                    <div className="p-2 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
                      <label className="block text-[10px] font-bold text-[#334155]">
                        تنبيه الواجب / التسميع
                      </label>
                      <div className="grid grid-cols-2 gap-1">
                        <select
                          value={alertRules.homeworkRule}
                          onChange={(e) =>
                            setAlertRules({
                              ...alertRules,
                              homeworkRule: e.target.value as AlertHomeworkRule,
                            })
                          }
                          className="px-1.5 py-1 bg-white border border-[#D8D1C4] rounded text-[10px] font-semibold"
                        >
                          <option value="not_done_only">الواجب: لم يُعمل</option>
                          <option value="incomplete_or_below">الواجب: غير مكتمل</option>
                          <option value="off">الواجب: إيقاف</option>
                        </select>
                        <select
                          value={alertRules.recitationRule}
                          onChange={(e) =>
                            setAlertRules({
                              ...alertRules,
                              recitationRule: e.target.value as AlertRecitationRule,
                            })
                          }
                          className="px-1.5 py-1 bg-white border border-[#D8D1C4] rounded text-[10px] font-semibold"
                        >
                          <option value="failed_only">تسميع: لم يُسمّع</option>
                          <option value="medium_or_below">تسميع: متوسط أو أقل</option>
                          <option value="off">تسميع: إيقاف</option>
                        </select>
                      </div>
                    </div>

                    <div className="p-2 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
                      <label className="block text-[10px] font-bold text-[#0D6E52]">
                        معاييرك المخصصة (أقل من %)
                      </label>
                      <div className="flex items-center gap-1">
                        <select
                          value={extendedAlertRules.customCriteriaRule}
                          onChange={(e) =>
                            setExtendedAlertRules({
                              ...extendedAlertRules,
                              customCriteriaRule: e.target.value as CustomCriteriaAlertRule,
                            })
                          }
                          className="flex-1 px-2 py-1 bg-white border border-[#D8D1C4] rounded text-[11px] font-semibold"
                        >
                          <option value="below_threshold">تنبيه لأقل من %</option>
                          <option value="off">إيقاف</option>
                        </select>
                        <input
                          type="number"
                          min={10}
                          max={100}
                          value={extendedAlertRules.customCriteriaThreshold}
                          onChange={(e) =>
                            setExtendedAlertRules({
                              ...extendedAlertRules,
                              customCriteriaThreshold: Math.min(
                                100,
                                Math.max(10, Number(e.target.value) || 70)
                              ),
                            })
                          }
                          className="w-12 px-1 py-1 bg-white border border-[#D8D1C4] rounded text-[11px] font-mono font-bold text-center"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2 lg:col-span-3">
                      <input
                        type="text"
                        maxLength={140}
                        value={extendedAlertRules.customAlertPrefix}
                        onChange={(e) =>
                          setExtendedAlertRules({
                            ...extendedAlertRules,
                            customAlertPrefix: e.target.value,
                          })
                        }
                        placeholder="مقدمة ثابتة مخصصة لرسائل التنبيه الفوري (اختياري — مثال: تنبيه هام من مستر ...)..."
                        className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                      />
                    </div>
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        disabled={savingDefaultRules}
                        onClick={() => void handleSaveDefaultAlertRules()}
                        className="w-full py-1.5 px-3 bg-[#0B3B32] text-white text-xs font-bold rounded-lg hover:bg-[#134E42] cursor-pointer"
                      >
                        {savingDefaultRules ? 'جاري الحفظ...' : 'حفظ المعايير في ملفي'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Per-Student Organized Sheet Table OR Detailed Cards */}
          {visibleStudents.length === 0 ? (
            <div className="p-8 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl text-center space-y-2">
              <Users className="w-8 h-8 text-[#9E7221] mx-auto" />
              <p className="text-sm font-bold text-[#0F1E2E]">
                لا يوجد طلاب في {gradeLevel === 'الكل' ? 'هذا الشيت' : gradeLevel} حالياً
              </p>
              <p className="text-xs text-[#64748B]">
                تأكد من اختيار شيت المعلم والصف الدراسي الصحيحين، أو أضف طلاباً في تبويب "شيتات المعلمين والطلاب".
              </p>
            </div>
          ) : rollViewMode === 'sheet' ? (
            <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
              <div className="overflow-x-auto max-h-[620px]">
                <table className="w-full text-right text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-[#F7F4EE] border-b border-[#E5E0D5] text-[#4A5568]">
                    <tr>
                      <th className="py-3 px-3 font-bold w-10">#</th>
                      <th className="py-3 px-3 font-bold min-w-[170px]">الطالب والكود</th>
                      {hasCriterion('attendance') && (
                        <th className="py-3 px-3 font-bold min-w-[210px]">
                          الحضور (✓ حضر / ✕ لم يحضر)
                        </th>
                      )}
                      {examEnabled && (
                        <th className="py-3 px-3 font-bold min-w-[155px]">
                          الدرجة (من {effectiveMaxScore}) والنسبة %
                        </th>
                      )}
                      {hasCriterion('homework') && (
                        <th className="py-3 px-3 font-bold min-w-[130px]">الواجب</th>
                      )}
                      {hasCriterion('studied') && (
                        <th className="py-3 px-3 font-bold min-w-[120px]">المذاكرة</th>
                      )}
                      {hasCriterion('recitation') && (
                        <th className="py-3 px-3 font-bold min-w-[125px]">التسميع</th>
                      )}
                      {hasCriterion('activity') && (
                        <th className="py-3 px-3 font-bold min-w-[125px]">النشاط</th>
                      )}
                      {hasCriterion('fees') && (
                        <th className="py-3 px-3 font-bold min-w-[165px]">
                          {getCriterionLabel(resolvedMethodology, 'fees', 'المصاريف')}
                        </th>
                      )}
                      {customCriteria.map((cc) => (
                        <th key={cc.key} className="py-3 px-3 font-bold min-w-[155px] text-[#0D6E52]">
                          {cc.label}
                        </th>
                      ))}
                      <th className="py-3 px-3 font-bold min-w-[180px]">
                        سبب الغياب / ملاحظة
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E0D5]">
                    {visibleStudents.map((student, idx) => {
                      const entry = entriesMap[student.id] || buildDefaultEntry(student);
                      const livePct = calcExamPercentage(entry.examScore, effectiveMaxScore);
                      const tier =
                        livePct !== null
                          ? getPercentageTierLabel(livePct, resolvedMethodology.thresholds)
                          : null;
                      const isAbsent = hasCriterion('attendance') && entry.attendance === 'غاب';
                      const isExcused = hasCriterion('attendance') && entry.attendance === 'اعتذر';
                      const resolvedRowTeacherId = (
                        editingSession?.teacherId ||
                        scopedTeacher?.id ||
                        (editorTeacherId !== 'all' ? editorTeacherId : '') ||
                        teacherProfiles.find((tp) => tp.name === instructorName)?.id ||
                        ''
                      ).slice(0, 128);
                      const liveAlert = evaluateStudentLiveInstantAlert({
                        sessionId: editingSession?.id || draftSessionId,
                        entry,
                        parentPhone: student.parentPhone,
                        sessionTitle: title.trim() || assessmentType,
                        assessmentType,
                        gradeLevel,
                        sessionDate,
                        enabledCriteria,
                        examMaxScore: effectiveMaxScore,
                        rules: alertRules,
                        methodology: resolvedMethodology,
                        extendedRules: extendedAlertRules,
                        whatsAppConfig,
                        teacherId: resolvedRowTeacherId,
                        ownerId,
                      });
                      const persistedStatus = quickPersistedAlerts[student.id];

                      return (
                        <tr
                          key={student.id}
                          className={
                            highlightedStudentId === student.id
                              ? 'bg-[#ECFDF5]/80 ring-1 ring-inset ring-[#10B981]/50'
                              : isAbsent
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
                              {student.studentCode} · {student.gradeLevel}
                            </div>
                            {liveAlert.evaluation.shouldNotify && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <a
                                  href={liveAlert.waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() =>
                                    void handleQuickPersistSingleAlert(liveAlert, 'تم الإرسال')
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 bg-[#16A34A] text-white text-[10px] font-bold rounded hover:bg-[#15803D] whitespace-nowrap"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>
                                    {persistedStatus === 'تم الإرسال'
                                      ? 'أُرسل (إعادة إرسال)'
                                      : 'إرسال واتساب الآن'}
                                  </span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleQuickPersistSingleAlert(liveAlert, 'جديد')
                                  }
                                  className="px-2 py-1 bg-white border border-[#9E7221]/50 text-[#8A641E] text-[10px] font-semibold rounded hover:bg-[#FAF5EB] cursor-pointer whitespace-nowrap"
                                >
                                  {persistedStatus ? `✓ ${persistedStatus}` : 'حفظ بالقائمة'}
                                </button>
                              </div>
                            )}
                          </td>

                          {hasCriterion('attendance') && (
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateStudentEntry(student, {
                                      attendance: 'حضر',
                                      absenceReason: '',
                                    })
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-bold cursor-pointer whitespace-nowrap ${
                                    entry.attendance === 'حضر'
                                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                      : 'bg-white text-[#334155] border-[#D8D1C4] hover:border-[#0D6E52]'
                                  }`}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>حضر</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateStudentEntry(student, { attendance: 'غاب' })
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-bold cursor-pointer whitespace-nowrap ${
                                    entry.attendance === 'غاب'
                                      ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                                      : 'bg-white text-[#334155] border-[#D8D1C4] hover:border-[#B91C1C]'
                                  }`}
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>لم يحضر</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateStudentEntry(student, { attendance: 'اعتذر' })
                                  }
                                  className={`px-2 py-1.5 rounded-lg border font-semibold cursor-pointer whitespace-nowrap ${
                                    entry.attendance === 'اعتذر'
                                      ? 'bg-[#B45309] text-white border-[#B45309]'
                                      : 'bg-white text-[#64748B] border-[#D8D1C4]'
                                  }`}
                                >
                                  اعتذر
                                </button>
                              </div>
                              {(isAbsent || isExcused) && (
                                <div className="mt-2 space-y-1.5">
                                  <input
                                    type="text"
                                    maxLength={200}
                                    value={entry.absenceReason || ''}
                                    onChange={(e) =>
                                      updateStudentEntry(student, { absenceReason: e.target.value })
                                    }
                                    placeholder="العذر (اختياري)..."
                                    className="w-full px-2.5 py-1 bg-white border border-[#FECACA] rounded text-[11px] text-[#0F1E2E]"
                                  />
                                  <div className="flex flex-wrap gap-1">
                                    {ABSENCE_REASON_CHIPS.slice(0, 3).map((chip) => (
                                      <button
                                        key={chip}
                                        type="button"
                                        onClick={() =>
                                          updateStudentEntry(student, { absenceReason: chip })
                                        }
                                        className={`px-1.5 py-0.5 text-[10px] rounded border cursor-pointer ${
                                          entry.absenceReason === chip
                                            ? 'bg-[#0F1E2E] text-white border-[#0F1E2E]'
                                            : 'bg-white text-[#4A5568] border-[#D8D1C4]'
                                        }`}
                                      >
                                        {chip}
                                      </button>
                                    ))}
                                  </div>
                                  {liveAlert.evaluation.reasons.length > 0 && (
                                    <p className="text-[10px] font-bold text-[#B91C1C]">
                                      {liveAlert.evaluation.reasons.join(' · ')}
                                    </p>
                                  )}
                                </div>
                              )}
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
                                  className="w-16 px-2 py-1.5 bg-white border border-[#D8D1C4] rounded-lg font-mono font-bold tabular-nums text-center"
                                />
                                <span
                                  className={`font-mono font-bold tabular-nums whitespace-nowrap ${
                                    tier ? tier.colorClass : 'text-[#94A3B8]'
                                  }`}
                                >
                                  {livePct !== null ? `${livePct}%` : '—'}
                                </span>
                              </div>
                            </td>
                          )}

                          {hasCriterion('homework') && (
                            <td className="py-3 px-2.5">
                              <div className="flex flex-wrap items-center gap-1 min-w-[160px]">
                                {SESSION_HOMEWORK_OPTIONS.map((hw) => {
                                  const active = entry.homeworkStatus === hw;
                                  const shortLabel =
                                    hw === 'عمل الواجب'
                                      ? 'عمله'
                                      : hw === 'غير مكتمل'
                                      ? 'ناقص'
                                      : 'لم يعمله';
                                  const activeCls =
                                    hw === 'عمل الواجب'
                                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                      : hw === 'غير مكتمل'
                                      ? 'bg-[#B45309] text-white border-[#B45309]'
                                      : 'bg-[#B91C1C] text-white border-[#B91C1C]';
                                  return (
                                    <button
                                      key={hw}
                                      type="button"
                                      onClick={() =>
                                        updateStudentEntry(student, {
                                          homeworkStatus: hw as SessionHomeworkStatus,
                                        })
                                      }
                                      className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                                        active
                                          ? activeCls
                                          : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:border-[#0B3B32]'
                                      }`}
                                    >
                                      {shortLabel}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                          )}

                          {hasCriterion('studied') && (
                            <td className="py-3 px-2.5">
                              <div className="flex items-center gap-1 min-w-[115px]">
                                {SESSION_STUDIED_OPTIONS.map((st) => {
                                  const active = entry.studiedStatus === st;
                                  const shortLabel = st === 'كان مذاكر' ? 'مذاكر' : 'لم يذاكر';
                                  const activeCls =
                                    st === 'كان مذاكر'
                                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                      : 'bg-[#B91C1C] text-white border-[#B91C1C]';
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() =>
                                        updateStudentEntry(student, {
                                          studiedStatus: st as SessionStudiedStatus,
                                        })
                                      }
                                      className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                                        active
                                          ? activeCls
                                          : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:border-[#0B3B32]'
                                      }`}
                                    >
                                      {shortLabel}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                          )}

                          {hasCriterion('recitation') && (
                            <td className="py-3 px-2.5">
                              <div className="flex flex-wrap items-center gap-1 min-w-[150px]">
                                {SESSION_RECITATION_OPTIONS.map((r) => {
                                  const active =
                                    (entry.recitationStatus || 'أتقن التسميع') === r;
                                  const shortLabel =
                                    r === 'أتقن التسميع'
                                      ? 'أتقن'
                                      : r === 'تسميع متوسط'
                                      ? 'متوسط'
                                      : 'لم يُسمّع';
                                  const activeCls =
                                    r === 'أتقن التسميع'
                                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                      : r === 'تسميع متوسط'
                                      ? 'bg-[#B45309] text-white border-[#B45309]'
                                      : 'bg-[#B91C1C] text-white border-[#B91C1C]';
                                  return (
                                    <button
                                      key={r}
                                      type="button"
                                      onClick={() =>
                                        updateStudentEntry(student, {
                                          recitationStatus: r as SessionRecitationStatus,
                                        })
                                      }
                                      className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                                        active
                                          ? activeCls
                                          : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:border-[#0B3B32]'
                                      }`}
                                    >
                                      {shortLabel}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                          )}

                          {hasCriterion('activity') && (
                            <td className="py-3 px-2.5">
                              <div className="flex flex-wrap items-center gap-1 min-w-[185px]">
                                {SESSION_ACTIVITY_OPTIONS.map((act) => {
                                  const active = (entry.activityStatus || 'متفاعل') === act;
                                  const shortLabel =
                                    act === 'تفاعل ممتاز'
                                      ? 'ممتاز'
                                      : act === 'متفاعل'
                                      ? 'متفاعل'
                                      : act === 'مشاركة محدودة'
                                      ? 'محدود'
                                      : 'لم يشارك';
                                  const activeCls =
                                    act === 'تفاعل ممتاز' || act === 'متفاعل'
                                      ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                                      : act === 'مشاركة محدودة'
                                      ? 'bg-[#B45309] text-white border-[#B45309]'
                                      : 'bg-[#B91C1C] text-white border-[#B91C1C]';
                                  return (
                                    <button
                                      key={act}
                                      type="button"
                                      onClick={() =>
                                        updateStudentEntry(student, {
                                          activityStatus: act as SessionActivityStatus,
                                        })
                                      }
                                      className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                                        active
                                          ? activeCls
                                          : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:border-[#0B3B32]'
                                      }`}
                                    >
                                      {shortLabel}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                          )}

                          {hasCriterion('fees') && (
                            <td className="py-3 px-2.5">
                              <div className="flex flex-wrap items-center gap-1 min-w-[195px]">
                                {SESSION_FEE_STATUS_OPTIONS.map((opt) => {
                                  const active = (entry.feeStatus || 'لم يدفع') === opt;
                                  const shortLabel =
                                    opt === 'دفع'
                                      ? 'دفع'
                                      : opt === 'دفع جزئي'
                                      ? 'جزئي'
                                      : 'لم يدفع';
                                  const activeCls =
                                    opt === 'دفع'
                                      ? 'bg-[#0D6E52] text-white border-[#0D6E52]'
                                      : opt === 'دفع جزئي'
                                      ? 'bg-[#B45309] text-white border-[#B45309]'
                                      : 'bg-[#64748B] text-white border-[#64748B]';
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() =>
                                        updateStudentEntry(student, {
                                          feeStatus: opt as SessionFeeStatus,
                                          tuitionPaidAmount:
                                            opt === 'لم يدفع' ? 0 : entry.tuitionPaidAmount,
                                        })
                                      }
                                      className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                                        active
                                          ? activeCls
                                          : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:border-[#0B3B32]'
                                      }`}
                                    >
                                      {shortLabel}
                                    </button>
                                  );
                                })}
                                {entry.feeStatus !== 'لم يدفع' && (
                                  <input
                                    type="number"
                                    min={0}
                                    value={entry.tuitionPaidAmount || ''}
                                    onChange={(e) => {
                                      const amt = Math.max(0, Number(e.target.value) || 0);
                                      updateStudentEntry(student, {
                                        tuitionPaidAmount: amt,
                                        feeStatus: amt > 0 ? entry.feeStatus || 'دفع' : 'لم يدفع',
                                      });
                                    }}
                                    placeholder="ج.م"
                                    className="w-16 px-2 py-1 bg-white border border-[#D8D1C4] rounded-md font-mono text-[11px] tabular-nums"
                                  />
                                )}
                              </div>
                            </td>
                          )}

                          {customCriteria.map((cc) => {
                            const ratings = extractCustomRatingsFromNotes(entry.notes);
                            const currentVal = ratings[cc.key];
                            return (
                              <td key={cc.key} className="py-3 px-2.5">
                                <div className="flex flex-wrap items-center gap-1 min-w-[150px]">
                                  {CUSTOM_RATING_SCORE_OPTIONS.map((opt) => {
                                    const active = currentVal === opt.score;
                                    const activeCls =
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
                                        className={`px-2 py-1 rounded-md border text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                                          active
                                            ? activeCls
                                            : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:border-[#0B3B32]'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </td>
                            );
                          })}

                          <td className="py-3 px-3">
                            {(isAbsent || isExcused) ? (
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
                                    notes: updateHumanNotesPreservingTags(entry.notes, e.target.value),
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
            <div className="space-y-3 max-h-[680px] overflow-y-auto pl-1">
              {visibleStudents.map((student, idx) => {
                const entry = entriesMap[student.id] || buildDefaultEntry(student);
                const needsReason = hasCriterion('attendance') && entry.attendance !== 'حضر';
                const livePct = calcExamPercentage(entry.examScore, effectiveMaxScore);
                const tier =
                  livePct !== null
                    ? getPercentageTierLabel(livePct, resolvedMethodology.thresholds)
                    : null;
                const resolvedCardTeacherId = (
                  editingSession?.teacherId ||
                  scopedTeacher?.id ||
                  (editorTeacherId !== 'all' ? editorTeacherId : '') ||
                  teacherProfiles.find((tp) => tp.name === instructorName)?.id ||
                  ''
                ).slice(0, 128);
                const liveAlert = evaluateStudentLiveInstantAlert({
                  sessionId: editingSession?.id || draftSessionId,
                  entry,
                  parentPhone: student.parentPhone,
                  sessionTitle: title.trim() || assessmentType,
                  assessmentType,
                  gradeLevel,
                  sessionDate,
                  enabledCriteria,
                  examMaxScore: effectiveMaxScore,
                  rules: alertRules,
                  methodology: resolvedMethodology,
                  extendedRules: extendedAlertRules,
                  whatsAppConfig,
                  teacherId: resolvedCardTeacherId,
                  ownerId,
                });
                const persistedStatus = quickPersistedAlerts[student.id];

                return (
                  <div
                    key={student.id}
                    className={`p-4 rounded-xl border transition-colors space-y-4 ${
                      entry.attendance === 'غاب'
                        ? 'bg-[#FEF2F2]/40 border-[#FECACA]'
                        : entry.attendance === 'اعتذر'
                        ? 'bg-[#FFFBEB]/60 border-[#FDE68A]'
                        : 'bg-[#FAF8F5] border-[#E5E0D5]'
                    }`}
                  >
                    {/* Student Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-[#E5E0D5]/80">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-[#8A641E] font-semibold tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="font-display text-base font-bold text-[#0F1E2E]">
                          {student.fullName}
                        </span>
                        <span className="text-xs text-[#64748B]">
                          · {student.studentCode} · {student.groupName}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 text-xs">
                        {livePct !== null && tier && (
                          <span className={`font-mono font-bold tabular-nums ${tier.colorClass}`}>
                            نتيجة اليوم: {livePct}% ({tier.label})
                          </span>
                        )}
                        <span className="text-[#64748B] font-mono tabular-nums">
                          رصيد: {student.tuitionAmountPaid}/{student.tuitionAmountDue} ج.م
                        </span>
                      </div>
                    </div>

                    {/* Dynamic Active Criteria Choice Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
                      {/* 1. Attendance (Choice Buttons) */}
                      {hasCriterion('attendance') && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                            الحضور والغياب
                          </label>
                          <div className="grid grid-cols-3 gap-1.5">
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
                                  className={`py-2 px-2 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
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

                      {/* 2. Exam Score + Automatic % */}
                      {examEnabled && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                            درجة الامتحان (من {effectiveMaxScore}) والنسبة %
                          </label>
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                              <input
                                type="number"
                                min={0}
                                max={10000}
                                step="0.5"
                                value={
                                  entry.examScore !== undefined ? entry.examScore : ''
                                }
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
                                className="w-full px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono font-bold tabular-nums"
                              />
                            </div>
                            <div className="w-24 text-center py-1.5 px-2 bg-white border border-[#D8D1C4] rounded-lg font-mono text-xs font-bold tabular-nums">
                              {livePct !== null && tier ? (
                                <span className={tier.colorClass}>{livePct}%</span>
                              ) : (
                                <span className="text-[#94A3B8]">— %</span>
                              )}
                            </div>
                          </div>
                          {livePct !== null && tier && (
                            <div className="mt-1.5 flex items-center gap-2">
                              <div className="flex-1 h-1.5 bg-[#E5E0D5] rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${tier.barClass}`}
                                  style={{ width: `${livePct}%` }}
                                />
                              </div>
                              <span className={`text-[11px] font-bold ${tier.colorClass}`}>
                                {tier.label}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 3. Fees Choice + Amount */}
                      {hasCriterion('fees') && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                            المصاريف اليوم
                          </label>
                          <div className="grid grid-cols-3 gap-1.5 mb-1.5">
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
                                  className={`py-1.5 px-1.5 text-[11px] font-semibold rounded-lg border cursor-pointer ${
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
                              <Banknote className="w-3.5 h-3.5 text-[#8A641E] absolute right-2.5 top-1/2 -translate-y-1/2" />
                              <input
                                type="number"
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
                                className="w-full pr-8 pl-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* 4. Homework Choice Buttons */}
                      {hasCriterion('homework') && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                            حالة الواجب المنزلي
                          </label>
                          <div className="grid grid-cols-2 gap-1.5">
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
                                  className={`py-1.5 px-2 text-[11px] font-semibold rounded-lg border cursor-pointer ${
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

                      {/* 5. Studied Choice Buttons */}
                      {hasCriterion('studied') && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                            المذاكرة والاستعداد
                          </label>
                          <div className="grid grid-cols-3 gap-1.5">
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
                                  className={`py-1.5 px-1.5 text-[11px] font-semibold rounded-lg border cursor-pointer ${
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

                      {/* 6. Recitation Choice Buttons */}
                      {hasCriterion('recitation') && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                            تقييم التسميع
                          </label>
                          <div className="grid grid-cols-3 gap-1.5">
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
                                  className={`py-1.5 px-1.5 text-[11px] font-semibold rounded-lg border cursor-pointer ${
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

                      {/* 7. Interactive Activity Choice Buttons */}
                      {hasCriterion('activity') && (
                        <div>
                          <label className="block text-[11px] font-bold text-[#334155] mb-1.5">
                            النشاط التفاعلي داخل الحصة
                          </label>
                          <div className="grid grid-cols-2 gap-1.5">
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
                                  className={`py-1.5 px-2 text-[11px] font-semibold rounded-lg border cursor-pointer ${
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
                      {/* 8. Teacher Custom Open Criteria */}
                      {customCriteria.map((cc) => {
                        const ratings = extractCustomRatingsFromNotes(entry.notes);
                        const currentVal = ratings[cc.key];
                        return (
                          <div key={cc.key}>
                            <label className="block text-[11px] font-bold text-[#0D6E52] mb-1.5">
                              {cc.label} (بند مفتوح)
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
                                    className={`py-1.5 px-1.5 text-[11px] font-semibold rounded-lg border cursor-pointer ${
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

                    {/* Absence/Excuse Reason */}
                    {needsReason && (
                      <div className="p-3 bg-white border border-[#F59E0B]/40 rounded-lg space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-bold text-[#92400E]">
                            لماذا {entry.attendance === 'اعتذر' ? 'اعتذر' : 'لم يحضر'} الطالب؟ *
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {ABSENCE_REASON_CHIPS.map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                onClick={() =>
                                  updateStudentEntry(student, { absenceReason: chip })
                                }
                                className={`px-2 py-0.5 text-[11px] rounded border cursor-pointer ${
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
                          placeholder="اكتب سبب الغياب أو الاعتذار بالتفصيل..."
                          className="w-full px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                        />
                      </div>
                    )}

                    {/* Teacher Notes for Student */}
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
                        placeholder="ملاحظات المعلم على الطالب اليوم (نقاط قوة، توصية لولي الأمر...)"
                        className="w-full px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                      />
                    </div>

                    {/* Instant Parent Alert Bar directly inside Card */}
                    {liveAlert.evaluation.shouldNotify && (
                      <div className="p-3 bg-white border border-[#9E7221]/50 rounded-lg flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] text-[#0F1E2E] min-w-0 flex-1">
                          <span className="font-bold text-[#B91C1C]">سبب التنبيه الجاهز: </span>
                          <span>
                            {liveAlert.evaluation.reasons.length > 0
                              ? liveAlert.evaluation.reasons.join(' · ')
                              : 'تقرير الحصة اليومي الشامل'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <a
                            href={liveAlert.waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              void handleQuickPersistSingleAlert(liveAlert, 'تم الإرسال')
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#16A34A] text-white text-xs font-bold rounded-lg hover:bg-[#15803D] whitespace-nowrap"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>
                              {persistedStatus === 'تم الإرسال'
                                ? 'أُرسل (إعادة إرسال)'
                                : 'إرسال تنبيه واتساب الآن'}
                            </span>
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              void handleQuickPersistSingleAlert(liveAlert, 'جديد')
                            }
                            className="px-3 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/50 text-[#8A641E] text-xs font-semibold rounded-lg hover:bg-[#F3E9D2] cursor-pointer whitespace-nowrap"
                          >
                            {persistedStatus ? `✓ ${persistedStatus}` : 'حفظ بالقائمة'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Conditional Pre-Session Readiness + Automatic Alerts Gate */}
          <div className="p-4 rounded-xl bg-[#FAF5EB] border border-[#9E7221]/40 space-y-3">
            <div>
              <p className="text-xs font-bold text-[#0F1E2E]">{prepCondition.conditionTitle}</p>
              <p className="text-[11px] text-[#4A5568] mt-0.5">{prepCondition.conditionPrompt}</p>
            </div>

            {matchingPendingPrepTasks.length > 0 && !editingSession && (
              <div className="p-2.5 rounded-lg bg-white border border-[#E5E0D5] text-[11px] text-[#334155]">
                <span className="font-semibold text-[#8A641E]">
                  مهام تحضير مفتوحة مرتبطة ({matchingPendingPrepTasks.length}):{' '}
                </span>
                <span>{matchingPendingPrepTasks.map((t) => t.title).slice(0, 2).join(' · ')}</span>
              </div>
            )}

            <div className="space-y-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0B3B32] cursor-pointer">
                <input
                  type="checkbox"
                  checked={prepConfirmed}
                  onChange={(e) => setPrepConfirmed(e.target.checked)}
                  className="accent-[#0B3B32] w-4 h-4"
                />
                <span>
                  أؤكد إتمام التحضير/التجهيز المسبق لهذا اليوم
                  {matchingPendingPrepTasks.length > 0 && !editingSession
                    ? ' (وسيتم إغلاق مهمة التحضير تلقائياً)'
                    : ''}
                </span>
              </label>

              <div className="p-4 rounded-xl bg-white border border-[#E5E0D5] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#0F1E2E]">
                      قواعد التنبيه التلقائي وإرسال تقارير الواتساب لأولياء الأمور:
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      اختر متى ينشئ النظام رسالة واتساب تلقائية لولي الأمر (يمكنك تخصيص درجة النجاح والتسميع والواجب والمصاريف).
                    </p>
                  </div>

                  {(scopedTeacher?.id || (editorTeacherId && editorTeacherId !== 'all')) && (
                    <div className="flex items-center gap-2">
                      {savedDefaultRulesNotice && (
                        <span className="text-[11px] font-bold text-[#0D6E52]">
                          ✓ تم حفظ القواعد في ملفك
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={savingDefaultRules}
                        onClick={() => void handleSaveDefaultAlertRules()}
                        className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] hover:border-[#0B3B32] text-[#0F1E2E] text-[11px] font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        {savingDefaultRules ? 'جاري الحفظ...' : 'حفظ كقواعد افتراضية في ملفي'}
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {/* Attendance Rule */}
                  <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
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
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs font-semibold"
                    >
                      <option value="absent_only">عند الغياب بدون حضور</option>
                      <option value="absent_or_excused">عند الغياب أو الاعتذار</option>
                      <option value="off">إيقاف تنبيه الغياب</option>
                    </select>
                  </div>

                  {/* Exam Threshold Rule */}
                  <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
                    <label className="block text-[11px] font-bold text-[#334155]">
                      قاعدة الامتحان والحد الأدنى (%)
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
                        className="flex-1 px-2 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs font-semibold"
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
                        className="w-14 px-2 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs font-mono font-bold tabular-nums text-center"
                        title="الحد الأدنى للنسبة المئوية"
                      />
                    </div>
                  </div>

                  {/* Fees Rule */}
                  <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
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
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs font-semibold"
                    >
                      <option value="unpaid_only">عند عدم الدفع فقط</option>
                      <option value="unpaid_or_partial">عدم الدفع أو الدفع الجزئي</option>
                      <option value="off">إيقاف تنبيه المصاريف</option>
                    </select>
                  </div>

                  {/* Recitation Rule */}
                  <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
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
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs font-semibold"
                    >
                      <option value="failed_only">عند «لم يُسمّع» فقط</option>
                      <option value="medium_or_below">لم يُسمّع أو تسميع متوسط</option>
                      <option value="off">إيقاف تنبيه التسميع</option>
                    </select>
                  </div>

                  {/* Homework Rule */}
                  <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
                    <label className="block text-[11px] font-bold text-[#334155]">
                      قاعدة الواجب المنزلي
                    </label>
                    <select
                      value={alertRules.homeworkRule}
                      onChange={(e) =>
                        setAlertRules({
                          ...alertRules,
                          homeworkRule: e.target.value as AlertHomeworkRule,
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs font-semibold"
                    >
                      <option value="not_done_only">عند «لم يعمل الواجب» فقط</option>
                      <option value="incomplete_or_below">لم يعمله أو غير مكتمل</option>
                      <option value="off">إيقاف تنبيه الواجب</option>
                    </select>
                  </div>

                  {/* Activity Rule */}
                  <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
                    <label className="block text-[11px] font-bold text-[#334155]">
                      قاعدة التفاعل والنشاط
                    </label>
                    <select
                      value={alertRules.activityRule}
                      onChange={(e) =>
                        setAlertRules({
                          ...alertRules,
                          activityRule: e.target.value as AlertActivityRule,
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs font-semibold"
                    >
                      <option value="off">إيقاف تنبيه التفاعل</option>
                      <option value="inactive_only">عند «لم يشارك» فقط</option>
                      <option value="limited_or_below">لم يشارك أو مشاركة محدودة</option>
                    </select>
                  </div>

                  {/* Teacher Custom Criteria Rule */}
                  <div className="p-2.5 bg-[#ECFDF5]/60 border border-[#0D6E52]/30 rounded-lg space-y-1">
                    <label className="block text-[11px] font-bold text-[#0D6E52]">
                      معايير المعلم المخصصة (أقل من %)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={extendedAlertRules.customCriteriaRule}
                        onChange={(e) =>
                          setExtendedAlertRules({
                            ...extendedAlertRules,
                            customCriteriaRule: e.target.value as CustomCriteriaAlertRule,
                          })
                        }
                        className="flex-1 px-2 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs font-semibold"
                      >
                        <option value="below_threshold">تنبيه لأقل من %</option>
                        <option value="off">إيقاف</option>
                      </select>
                      <input
                        type="number"
                        min={10}
                        max={100}
                        value={extendedAlertRules.customCriteriaThreshold}
                        onChange={(e) =>
                          setExtendedAlertRules({
                            ...extendedAlertRules,
                            customCriteriaThreshold: Math.min(
                              100,
                              Math.max(10, Number(e.target.value) || 70)
                            ),
                          })
                        }
                        className="w-14 px-2 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs font-mono font-bold tabular-nums text-center"
                      />
                    </div>
                  </div>

                  {/* Custom Prefix for Alerts */}
                  <div className="md:col-span-2 p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1">
                    <label className="block text-[11px] font-bold text-[#334155]">
                      مقدمة مخصصة لرسائل التنبيه الفوري لولي الأمر (اختياري)
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={extendedAlertRules.customAlertPrefix}
                      onChange={(e) =>
                        setExtendedAlertRules({
                          ...extendedAlertRules,
                          customAlertPrefix: e.target.value,
                        })
                      }
                      placeholder="مثال: تنبيه متابعة عاجل من مستر..."
                      className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-md text-xs"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0D6E52] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={alertRules.includeFullDailyReport}
                    onChange={(e) =>
                      setAlertRules({
                        ...alertRules,
                        includeFullDailyReport: e.target.checked,
                      })
                    }
                    className="accent-[#0D6E52] w-4 h-4"
                  />
                  <span>
                    إرسال تقرير الحصة الشامل لكل الحاضرين (الحضور + الدرجة + الواجب + المذاكرة + التسميع + التفاعل + المصاريف)
                  </span>
                </label>
              </div>
            </div>
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-3 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={() => setShowEditor(false)}
              className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
            >
              {saving
                ? 'جاري الحفظ...'
                : editingSession
                ? 'حفظ تعديلات التقييم'
                : 'اعتماد وحفظ التقييم والحصة'}
            </button>
          </div>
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
          <option value="الكل">كل أنواع التقييمات</option>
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
            سجل الحصص والتقييمات المعروض: {filteredSessions.length} حصة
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
                sess.assessmentType || 'حصة متابعة',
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
              لم تُسجل حصص أو تقييمات بعد
            </h3>
            <p className="mt-1 text-sm text-[#64748B]">
              اضغط على "امتحان حصة" أو "امتحان شامل" أو "حصة متابعة جديدة" لتسجيل تقييم اليوم وحساب النسب المئوية.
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
                        {sess.assessmentType || 'حصة متابعة'}
                      </span>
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

                    <button
                      type="button"
                      onClick={() => openEditSession(sess)}
                      className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded-lg cursor-pointer"
                      title="تعديل سجل الحصة"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteSession(sess.id)}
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
