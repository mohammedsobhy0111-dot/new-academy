import React, { useEffect, useMemo, useRef, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  ArrowLeft,
  Award,
  BarChart3,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Edit3,
  ExternalLink,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  Layers,
  Link2,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import {
  ACADEMIC_MONTH_OPTIONS,
  ACADEMIC_STATUSES,
  calcExamPercentage,
  CALENDAR_MONTH_NAME_TO_NUMBER,
  computeGroupTotalFee,
  computeStudentMetrics,
  computeStudentMonthlyMetrics,
  createDocId,
  DEFAULT_TEACHER_PROFILES,
  FIELD_LIMITS,
  getMonthPrefix,
  getNextSequentialStudentCode,
  getPercentageTierLabel,
  GRADE_LEVELS,
  HONOR_TIERS,
  matchesSubjectFilter,
  RECORD_TYPE_LABELS,
  studentBelongsToTeacher,
  STUDENT_RISK_STATUSES,
  todayIsoDate,
  TUITION_STATUSES,
  type AcademicStatus,
  type ClassGroup,
  type ClassSession,
  type EnrollmentCard,
  type HonorTier,
  type ParentAlert,
  type PortalRegistration,
  type RecordType,
  type SessionStudentEntry,
  type Student,
  type StudentAnalysisRecord,
  type StudentMonthlyMetrics,
  type StudentPerformanceMetrics,
  type StudentRecord,
  type StudentRiskStatus,
  type StudentTeacherLink,
  type TeacherPageTab,
  type TeacherProfile,
  type TeacherTemplatesSet,
  type TuitionStatus,
} from '../../types';
import { attachAuditToBatch, recordAuditLog, type AuditActorContext } from '../../utils/auditLog';
import {
  buildStudentAnalysisEvaluation,
  generateAndSaveStudentAnalysis,
  getRiskStatusStyle,
  type DeterministicStudentEvaluation,
} from '../../utils/studentAnalysisEngine';
import { syncStudentsProgressToCards } from '../../utils/studentCardSync';
import { resolveAssistantConfig } from '../../utils/assistantConfig';
import type { ResolvedCenterAssistantConfig } from '../../types';
import {
  resolveTeacherForRegistration,
  syncRegistrationsToTeacherSheets,
} from '../../utils/registrationSync';
import type { ScopedTeacherContext } from './TeachersRosterManager';
import { TableExportActions } from '../center/TableExportActions';
import {
  adaptFirestoreStudentToScorecard,
  inferTermForMonthLabel,
} from '../../utils/firestoreScorecardAdapter';
import {
  buildCenterWhatsAppLink,
  buildScorecardShareUrl,
} from '../../types/center';
import {
  buildCustomMonthlyParentReportText,
  extractMethodologyFromPageTabs,
  getCriterionLabel,
  type TeacherMethodologyConfig,
} from '../../utils/methodologyConfig';
import { buildPortalUrl } from '../../utils/portalUrls';
import {
  buildParentPortalUrl,
  ensureStudentParentPortalToken,
  regenerateStudentParentPortalToken,
} from '../../utils/parentPortalToken';
import { GuardianFamilyLink } from './GuardianFamilyLink';
import { StudentQrCard } from './StudentQrCard';
import {
  DEFAULT_TEACHER_TEMPLATES,
  renderCenterTemplate,
} from '../../utils/templatesConfig';
import {
  compileMonthlyReportsForStudents,
  loadAutoMonthlyReportsEnabled,
  queueMonthlyReportsToFirestore,
  saveAutoMonthlyReportsEnabled,
} from '../../utils/monthlyReportAutomation';
import { MethodologySettingsPanel } from './MethodologySettingsPanel';
import { GroupLeaderboardPanel } from './GroupLeaderboardPanel';
import { MonthlyParentReportWorkbench } from './MonthlyParentReportWorkbench';
import { InlineGroupSetupPanel } from './InlineGroupSetupPanel';
import {
  findMonthlyReportStateRecord,
  isMonthlyReportStateRecord,
  parseMonthlyReportTeacherState,
} from '../../utils/monthlyParentReport';

interface StudentManagerProps {
  students: Student[];
  records: StudentRecord[];
  sessions?: ClassSession[];
  groups?: ClassGroup[];
  studentLinks?: StudentTeacherLink[];
  registrations?: PortalRegistration[];
  parentAlerts?: ParentAlert[];
  enrollmentCards?: EnrollmentCard[];
  studentAnalyses?: StudentAnalysisRecord[];
  teacherProfiles?: TeacherProfile[];
  teacherPageTabs?: TeacherPageTab[];
  scopedTeacher?: ScopedTeacherContext | null;
  isCenterAdmin?: boolean;
  selectedSheetTeacherId?: string | null;
  onSelectSheetTeacherId?: (teacherId: string) => void;
  prefillStudentId?: string | null;
  onClearPrefillStudent?: () => void;
  onBackToTeacherSheets?: () => void;
  onOpenAttendanceSheet?: (teacherId: string, gradeLevel: string, monthPrefix?: string) => void;
  onOpenAbsenceAlerts?: () => void;
  onOpenHonorsTab?: () => void;
  onOpenVisualAnalytics?: () => void;
  allowAddStudent?: boolean;
  auditActor?: AuditActorContext;
  ownerId: string;
  assistantConfig?: ResolvedCenterAssistantConfig;
  activeTemplates?: TeacherTemplatesSet;
}

const emptyStudentForm = {
  fullName: '',
  studentCode: '',
  gradeLevel: GRADE_LEVELS[3] as string,
  primaryGroupId: '',
  groupName: '',
  studentPhone: '',
  parentName: '',
  parentPhone: '',
  academicStatus: '' as AcademicStatus,
  enrollmentState: 'active' as 'active' | 'left',
  tuitionStatus: 'غير مدفوع' as TuitionStatus,
  tuitionAmountDue: 0,
  tuitionAmountPaid: 0,
  attendanceNote: '',
  generalNote: '',
  sheetTeacherId: '',
  enableDayOne: false,
  dayOneAttendance: 'حضر' as 'حضر' | 'اعتذر' | 'غاب',
  dayOneEngagement: 'تفاعل ممتاز' as 'تفاعل ممتاز' | 'تفاعل جيد' | 'يحتاج تشجيع',
  dayOneFocusTopic: '',
  dayOneWelcomeNote: '',
  dayOneRecordedDate: todayIsoDate(),
};

export const StudentManager: React.FC<StudentManagerProps> = ({
  students,
  records,
  sessions = [],
  groups = [],
  studentLinks = [],
  registrations = [],
  parentAlerts = [],
  enrollmentCards = [],
  studentAnalyses = [],
  teacherProfiles = DEFAULT_TEACHER_PROFILES,
  teacherPageTabs = [],
  scopedTeacher = null,
  isCenterAdmin = true,
  selectedSheetTeacherId = null,
  onSelectSheetTeacherId,
  prefillStudentId = null,
  onClearPrefillStudent,
  onBackToTeacherSheets,
  onOpenAttendanceSheet,
  onOpenAbsenceAlerts,
  onOpenHonorsTab,
  onOpenVisualAnalytics,
  allowAddStudent = true,
  auditActor,
  ownerId,
  assistantConfig,
  activeTemplates,
}) => {
  const cfg = useMemo(
    () => assistantConfig || resolveAssistantConfig(null),
    [assistantConfig]
  );
  const isManagerOnly = cfg.recipientScope === 'manager_only';
  const [search, setSearch] = useState('');
  const [activeSheetTeacherId, setActiveSheetTeacherId] = useState<string>(
    scopedTeacher?.id || selectedSheetTeacherId || teacherProfiles[0]?.id || 'all'
  );

  useEffect(() => {
    if (!scopedTeacher && selectedSheetTeacherId) {
      setActiveSheetTeacherId(selectedSheetTeacherId);
      setSelectedStudentId(null);
    }
  }, [selectedSheetTeacherId, scopedTeacher]);
  const [gradeFilter, setGradeFilter] = useState<string>('الكل');
  const [statusFilter, setStatusFilter] = useState<string>('الكل');
  const [riskStatusFilter, setRiskStatusFilter] = useState<'الكل' | StudentRiskStatus>('الكل');
  const [tuitionFilter, setTuitionFilter] = useState<string>('الكل');
  const [dossierTab, setDossierTab] = useState<'profile' | 'analysis'>('profile');
  const [analyzingStudentId, setAnalyzingStudentId] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysisSuccessNotice, setAnalysisSuccessNotice] = useState<string | null>(null);
  const [showGradeCustomizer, setShowGradeCustomizer] = useState(false);
  const [showInlineGroupPanel, setShowInlineGroupPanel] = useState(false);
  const [inlineGroupGrade, setInlineGroupGrade] = useState<string>('');
  const [editingInlineGroup, setEditingInlineGroup] = useState<ClassGroup | null>(null);
  const [groupSetupPrompt, setGroupSetupPrompt] = useState<string | null>(null);
  const [pendingResumeAddStudent, setPendingResumeAddStudent] = useState(false);
  const [gradeSetupNotice, setGradeSetupNotice] = useState<string | null>(null);
  const [showMethodologyPanel, setShowMethodologyPanel] = useState(false);
  const [methodologyOverride, setMethodologyOverride] = useState<TeacherMethodologyConfig | null>(
    null
  );
  const [savingGrades, setSavingGrades] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyStudentForm);
  const [saving, setSaving] = useState(false);
  const [syncingSheet, setSyncingSheet] = useState(false);
  const [syncingManualCard, setSyncingManualCard] = useState(false);
  const [manualCardNotice, setManualCardNotice] = useState<string | null>(null);
  const [sheetNotice, setSheetNotice] = useState<string | null>(null);
  const [welcomeCard, setWelcomeCard] = useState<{
    name: string;
    code: string;
    phone: string;
    text: string;
  } | null>(null);
  const [copiedPortalStudentId, setCopiedPortalStudentId] = useState<string | null>(null);
  const [busyPortalStudentId, setBusyPortalStudentId] = useState<string | null>(null);
  const [qrCardData, setQrCardData] = useState<{
    student: Student;
    url: string;
  } | null>(null);
  const [qrBusyStudentId, setQrBusyStudentId] = useState<string | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [yearSectionTab, setYearSectionTab] = useState<'roster' | 'months' | 'leaderboard'>('months');
  const [autoMonthlyEnabled, setAutoMonthlyEnabled] = useState<boolean>(() =>
    loadAutoMonthlyReportsEnabled(scopedTeacher?.id || selectedSheetTeacherId || 'default')
  );
  const [syncingMonthlyReports, setSyncingMonthlyReports] = useState(false);
  const [monthlyReportNotice, setMonthlyReportNotice] = useState<string | null>(null);
  const [reportWorkbenchTarget, setReportWorkbenchTarget] = useState<{
    student: Student;
    monthName?: string;
    year?: number;
  } | null>(null);
  const lastAutoSyncKeyRef = useRef<string>('');

  const nowDate = new Date();
  const currentCalMonth = nowDate.getMonth() + 1;
  const currentCalYear = nowDate.getFullYear();
  const defaultCycleStart = currentCalMonth >= 8 ? currentCalYear : currentCalYear - 1;
  const currentArabicMonthName =
    Object.entries(CALENDAR_MONTH_NAME_TO_NUMBER).find(([, n]) => n === currentCalMonth)?.[0] ||
    'سبتمبر';

  const [academicStartYear, setAcademicStartYear] = useState<number>(defaultCycleStart);
  const [selectedMonthName, setSelectedMonthName] = useState<string>(currentArabicMonthName);
  const [monthSearch, setMonthSearch] = useState('');
  const [payingStudentId, setPayingStudentId] = useState<string | null>(null);
  const [showFamilyLink, setShowFamilyLink] = useState(false);
  const [payingAmount, setPayingAmount] = useState('');
  const [savingMonthlyPay, setSavingMonthlyPay] = useState(false);

  useEffect(() => {
    if (prefillStudentId) {
      setYearSectionTab('roster');
      setGradeFilter('الكل');
      setStatusFilter('الكل');
      setTuitionFilter('الكل');
      setRiskStatusFilter('الكل');
      setDossierTab('profile');
      setSelectedStudentId(prefillStudentId);
      onClearPrefillStudent?.();
    }
  }, [prefillStudentId, onClearPrefillStudent]);

  // Quick manual record inside student dossier
  const [quickRecordType, setQuickRecordType] = useState<RecordType>('exam_grade');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickScore, setQuickScore] = useState('');
  const [quickMaxScore, setQuickMaxScore] = useState('100');
  const [quickAmount, setQuickAmount] = useState('');
  const [quickNotes, setQuickNotes] = useState('');
  const [savingRecord, setSavingRecord] = useState(false);

  // Quick Honor inside student dossier
  const [showHonorQuick, setShowHonorQuick] = useState(false);
  const [honorQuickTitle, setHonorQuickTitle] = useState('');
  const [honorQuickTier, setHonorQuickTier] = useState<HonorTier>('ماسي');
  const [honorQuickScore, setHonorQuickScore] = useState('');
  const [honorQuickDesc, setHonorQuickDesc] = useState('');
  const [savingHonor, setSavingHonor] = useState(false);
  const [honorSavedNotice, setHonorSavedNotice] = useState<string | null>(null);

  const effectiveSheetTeacherId = scopedTeacher?.id || activeSheetTeacherId;

  const activeSheetTeacher = useMemo(() => {
    if (effectiveSheetTeacherId === 'all') return null;
    return teacherProfiles.find((tp) => tp.id === effectiveSheetTeacherId) || null;
  }, [teacherProfiles, effectiveSheetTeacherId]);

  const methodologyTargetTeacherId =
    scopedTeacher?.id ||
    (effectiveSheetTeacherId !== 'all' ? effectiveSheetTeacherId : teacherProfiles[0]?.id || 'default');

  const methodology = useMemo(() => {
    const base = extractMethodologyFromPageTabs(teacherPageTabs, methodologyTargetTeacherId);
    return methodologyOverride || base;
  }, [teacherPageTabs, methodologyTargetTeacherId, methodologyOverride]);

  useEffect(() => {
    setMethodologyOverride(null);
    setAutoMonthlyEnabled(loadAutoMonthlyReportsEnabled(methodologyTargetTeacherId));
  }, [methodologyTargetTeacherId]);

  const sheetStudents = useMemo(() => {
    if (scopedTeacher || effectiveSheetTeacherId === 'all') return students;
    return students.filter((s) =>
      studentBelongsToTeacher(s, effectiveSheetTeacherId, studentLinks)
    );
  }, [students, scopedTeacher, effectiveSheetTeacherId, studentLinks]);

  const sheetCountByTeacherId = useMemo(() => {
    const counts = new Map<string, number>();
    teacherProfiles.forEach((tp) => {
      counts.set(
        tp.id,
        students.filter((s) => studentBelongsToTeacher(s, tp.id, studentLinks)).length
      );
    });
    return counts;
  }, [teacherProfiles, students, studentLinks]);

  const gradeCountInSheet = useMemo(() => {
    const counts = new Map<string, number>();
    GRADE_LEVELS.forEach((g) => counts.set(g, 0));
    sheetStudents.forEach((s) => {
      counts.set(s.gradeLevel, (counts.get(s.gradeLevel) || 0) + 1);
    });
    return counts;
  }, [sheetStudents]);

  const hasConfiguredGrades = Boolean(
    activeSheetTeacher?.activeGrades && activeSheetTeacher.activeGrades.length > 0
  );

  const visibleGradeTabs = useMemo(() => {
    const selectedGrades = activeSheetTeacher?.activeGrades;
    if (!selectedGrades || selectedGrades.length === 0) {
      return [...GRADE_LEVELS];
    }
    return GRADE_LEVELS.filter(
      (g) => selectedGrades.includes(g) || (gradeCountInSheet.get(g) || 0) > 0
    );
  }, [activeSheetTeacher?.activeGrades, gradeCountInSheet]);

  const sheetGroups = useMemo(() => {
    return groups.filter(
      (g) =>
        g.isActive !== false &&
        (!activeSheetTeacher || !g.teacherId || g.teacherId === activeSheetTeacher.id)
    );
  }, [groups, activeSheetTeacher]);

  const targetGradeForSetup = useMemo(() => {
    if (gradeFilter !== 'الكل') return gradeFilter;
    if (activeSheetTeacher?.activeGrades && activeSheetTeacher.activeGrades.length > 0) {
      return activeSheetTeacher.activeGrades[0];
    }
    return visibleGradeTabs[0] || GRADE_LEVELS[3];
  }, [gradeFilter, activeSheetTeacher?.activeGrades, visibleGradeTabs]);

  const groupsInTargetGrade = useMemo(
    () => sheetGroups.filter((g) => g.gradeLevel === targetGradeForSetup),
    [sheetGroups, targetGradeForSetup]
  );

  const missingSetupStep: 'grades' | 'group' | null = useMemo(() => {
    if (!allowAddStudent) return null;
    if (activeSheetTeacher && !hasConfiguredGrades) return 'grades';
    if (sheetGroups.length === 0) return 'group';
    if (gradeFilter !== 'الكل' && groupsInTargetGrade.length === 0) return 'group';
    return null;
  }, [
    allowAddStudent,
    activeSheetTeacher,
    hasConfiguredGrades,
    sheetGroups.length,
    gradeFilter,
    groupsInTargetGrade.length,
  ]);

  const scrollToPanelById = (elId: string) => {
    if (typeof window === 'undefined') return;
    window.setTimeout(() => {
      document.getElementById(elId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const handleToggleTeacherGrade = async (grade: string) => {
    if (!activeSheetTeacher || effectiveSheetTeacherId === 'all') return;
    const current =
      activeSheetTeacher.activeGrades && activeSheetTeacher.activeGrades.length > 0
        ? activeSheetTeacher.activeGrades
        : [];
    const next = current.includes(grade)
      ? current.filter((item) => item !== grade)
      : GRADE_LEVELS.filter((item) => current.includes(item) || item === grade);
    if (current.length > 0 && next.length === 0) return;

    setSavingGrades(true);
    const ref = doc(db, 'teacher_profiles', activeSheetTeacher.id);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          activeGrades: next,
          updatedBy: ownerId,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          name: activeSheetTeacher.name,
          subject: activeSheetTeacher.subject,
          title: activeSheetTeacher.title,
          bio: activeSheetTeacher.bio,
          highlights: activeSheetTeacher.highlights,
          phone: activeSheetTeacher.phone,
          photoUrl: activeSheetTeacher.photoUrl,
          displayOrder: activeSheetTeacher.displayOrder,
          isVisible: activeSheetTeacher.isVisible,
          activeGrades: next,
          updatedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (gradeFilter !== 'الكل' && !next.includes(gradeFilter) && (gradeCountInSheet.get(gradeFilter) || 0) === 0) {
        setGradeFilter('الكل');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teacher_profiles/${activeSheetTeacher.id}`);
    } finally {
      setSavingGrades(false);
    }
  };

  const pendingRegistrationsForSheet = useMemo(() => {
    return registrations.filter((reg) => {
      if (reg.status === 'مسجل بالسنتر') return false;
      if (scopedTeacher) {
        return (
          reg.teacherId === scopedTeacher.id ||
          matchesSubjectFilter(reg.teacherName, scopedTeacher.name) ||
          matchesSubjectFilter(reg.subjectName, scopedTeacher.subject)
        );
      }
      if (effectiveSheetTeacherId === 'all') return true;
      const resolved = resolveTeacherForRegistration(reg, teacherProfiles, null);
      return (resolved?.id || reg.teacherId || '') === effectiveSheetTeacherId;
    });
  }, [registrations, scopedTeacher, effectiveSheetTeacherId, teacherProfiles]);

  const handleSyncSheetRegistrations = async () => {
    if (pendingRegistrationsForSheet.length === 0) return;
    setSyncingSheet(true);
    setSheetNotice(null);
    try {
      const res = await syncRegistrationsToTeacherSheets({
        registrations: pendingRegistrationsForSheet,
        existingStudents: students,
        existingLinks: studentLinks,
        teacherProfiles,
        scopedTeacher,
        isCenterAdmin,
        ownerId,
        auditActor,
      });
      if (res.syncedCount > 0) {
        setSheetNotice(
          `تم ترحيل ${res.syncedCount} طالب من البوابة إلى شيت ${activeSheetTeacher?.name || 'المعلم'} تلقائياً.`
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'students');
    } finally {
      setSyncingSheet(false);
    }
  };

  const analysisEvalByStudentId = useMemo(() => {
    const map = new Map<string, DeterministicStudentEvaluation>();
    students.forEach((s) => {
      map.set(
        s.id,
        buildStudentAnalysisEvaluation({
          student: s,
          enrollmentCards,
          registrations,
          sessions,
          records,
          parentAlerts,
          methodology,
          assistantConfig: cfg,
        })
      );
    });
    return map;
  }, [students, enrollmentCards, registrations, sessions, records, parentAlerts, methodology, cfg]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sheetStudents.filter((s) => {
      const matchGrade = gradeFilter === 'الكل' || s.gradeLevel === gradeFilter;
      const matchQuery =
        !q ||
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        s.groupName.toLowerCase().includes(q) ||
        (s.studentPhone || '').toLowerCase().includes(q) ||
        (s.parentPhone || '').toLowerCase().includes(q);
      const matchAcademic = statusFilter === 'الكل' || s.academicStatus === statusFilter;
      const matchTuition = tuitionFilter === 'الكل' || s.tuitionStatus === tuitionFilter;
      const evalObj = analysisEvalByStudentId.get(s.id);
      const matchRisk = riskStatusFilter === 'الكل' || evalObj?.status === riskStatusFilter;
      return matchGrade && matchQuery && matchAcademic && matchTuition && matchRisk;
    });
  }, [sheetStudents, gradeFilter, search, statusFilter, tuitionFilter, riskStatusFilter, analysisEvalByStudentId]);

  const currentMonthPrefix = new Date().toISOString().slice(0, 7);
  const currentMonthArabic = new Date().toLocaleDateString('ar-EG', {
    month: 'long',
    year: 'numeric',
  });

  const activeGradeStudents = useMemo(() => {
    if (gradeFilter === 'الكل') return sheetStudents;
    return sheetStudents.filter((s) => s.gradeLevel === gradeFilter);
  }, [sheetStudents, gradeFilter]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const selectedStudentEval = useMemo(() => {
    if (!selectedStudentId) return null;
    return analysisEvalByStudentId.get(selectedStudentId) || null;
  }, [selectedStudentId, analysisEvalByStudentId]);

  const selectedStudentAnalyses = useMemo(() => {
    if (!selectedStudentId) return [];
    return studentAnalyses
      .filter((a) => a.studentId === selectedStudentId)
      .sort((a, b) => {
        const byDate = (b.date || '').localeCompare(a.date || '');
        if (byDate !== 0) return byDate;
        const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return tb - ta;
      });
  }, [studentAnalyses, selectedStudentId]);

  const handleRunStudentAnalysis = async (student: Student, openAnalysisTab = true) => {
    const evalObj = analysisEvalByStudentId.get(student.id);
    if (!evalObj || analyzingStudentId) return;
    setAnalyzingStudentId(student.id);
    setAnalysisError(null);
    setAnalysisSuccessNotice(null);
    if (openAnalysisTab) {
      setYearSectionTab('roster');
      setSelectedStudentId(student.id);
      setDossierTab('analysis');
    }
    try {
      const saved = await generateAndSaveStudentAnalysis({
        student,
        evaluation: evalObj,
        teacherId: scopedTeacher?.id || student.teacherId || methodologyTargetTeacherId,
        ownerId,
      });
      await recordAuditLog(auditActor, {
        action: 'student_update',
        targetType: 'student',
        targetId: student.id,
        targetName: student.fullName,
        teacherId: saved.teacherId,
        summary: `توليد تحليل تربوي للطالب «${student.fullName}» (${saved.status})`,
      });
      setAnalysisSuccessNotice(`تم حفظ تحليل جديد للطالب ${student.fullName} (${saved.status}).`);
    } catch (err) {
      setAnalysisError(
        err instanceof Error ? err.message : 'تعذر تشغيل تحليل الطالب، يرجى إعادة المحاولة.'
      );
    } finally {
      setAnalyzingStudentId(null);
    }
  };

  const selectedStudentRecords = useMemo(
    () =>
      records.filter(
        (r) => r.studentId === selectedStudentId && !isMonthlyReportStateRecord(r)
      ),
    [records, selectedStudentId]
  );

  const selectedStudentSessions = useMemo(() => {
    if (!selectedStudentId) return [];
    const list: { session: ClassSession; entry: SessionStudentEntry }[] = [];
    sessions.forEach((sess) => {
      const found = sess.entries.find((e) => e.studentId === selectedStudentId);
      if (found) list.push({ session: sess, entry: found });
    });
    return list;
  }, [sessions, selectedStudentId]);

  const metricsByStudentId = useMemo(() => {
    const map = new Map<string, StudentPerformanceMetrics>();
    students.forEach((s) => {
      map.set(s.id, computeStudentMetrics(s.id, sessions, records, methodology));
    });
    return map;
  }, [students, sessions, records, methodology]);

  const groupComparisonByStudentId = useMemo(() => {
    const buckets = new Map<
      string,
      { attSum: number; attN: number; examSum: number; examN: number; overallSum: number; overallN: number }
    >();
    students.forEach((st) => {
      const key = (st.primaryGroupId || st.groupName || '').trim();
      if (!key) return;
      const m = metricsByStudentId.get(st.id);
      if (!m) return;
      const bucket =
        buckets.get(key) || { attSum: 0, attN: 0, examSum: 0, examN: 0, overallSum: 0, overallN: 0 };
      if (typeof m.attendancePercent === 'number') {
        bucket.attSum += m.attendancePercent;
        bucket.attN += 1;
      }
      if (typeof m.examAvgPercent === 'number') {
        bucket.examSum += m.examAvgPercent;
        bucket.examN += 1;
      }
      if (typeof m.overallLevelPercent === 'number') {
        bucket.overallSum += m.overallLevelPercent;
        bucket.overallN += 1;
      }
      buckets.set(key, bucket);
    });

    const result = new Map<
      string,
      { attendanceAvg: number | null; examAvg: number | null; overallAvg: number | null; peers: number }
    >();
    students.forEach((st) => {
      const key = (st.primaryGroupId || st.groupName || '').trim();
      const bucket = key ? buckets.get(key) : null;
      result.set(st.id, {
        attendanceAvg: bucket && bucket.attN > 1 ? Math.round(bucket.attSum / bucket.attN) : null,
        examAvg: bucket && bucket.examN > 1 ? Math.round(bucket.examSum / bucket.examN) : null,
        overallAvg: bucket && bucket.overallN > 1 ? Math.round(bucket.overallSum / bucket.overallN) : null,
        peers: bucket ? Math.max(bucket.attN, bucket.examN, bucket.overallN) : 0,
      });
    });
    return result;
  }, [students, metricsByStudentId]);

  const predictFinalPercent = (
    m?: {
      examAvgPercent?: number | null;
      homeworkPercent?: number | null;
      attendancePercent?: number | null;
      engagementPercent?: number | null;
      studiedPercent?: number | null;
    } | null
  ): { percent: number; label: string } | null => {
    if (!m) return null;
    const parts: { value: number; weight: number }[] = [];
    if (typeof m.examAvgPercent === 'number') parts.push({ value: m.examAvgPercent, weight: 0.55 });
    if (typeof m.homeworkPercent === 'number') parts.push({ value: m.homeworkPercent, weight: 0.15 });
    if (typeof m.attendancePercent === 'number') parts.push({ value: m.attendancePercent, weight: 0.2 });
    const engagement =
      typeof m.engagementPercent === 'number'
        ? m.engagementPercent
        : typeof m.studiedPercent === 'number'
        ? m.studiedPercent
        : null;
    if (engagement !== null) parts.push({ value: engagement, weight: 0.1 });
    if (parts.length === 0) return null;
    const totalWeight = parts.reduce((acc, part) => acc + part.weight, 0);
    const percent = Math.round(
      parts.reduce((acc, part) => acc + part.value * part.weight, 0) / totalWeight
    );
    const label =
      percent >= 90
        ? 'ممتاز'
        : percent >= 80
        ? 'جيد جداً'
        : percent >= 70
        ? 'جيد'
        : percent >= 60
        ? 'مقبول'
        : 'يحتاج دعم';
    return { percent: Math.max(0, Math.min(100, percent)), label };
  };

  const gradeMonthlyAnalytics = useMemo(() => {
    const ids = new Set(activeGradeStudents.map((s) => s.id));
    const totalPaid = activeGradeStudents.reduce(
      (acc, s) => acc + (Number(s.tuitionAmountPaid) || 0),
      0
    );
    const totalRemaining = activeGradeStudents.reduce(
      (acc, s) =>
        acc + Math.max(0, (Number(s.tuitionAmountDue) || 0) - (Number(s.tuitionAmountPaid) || 0)),
      0
    );
    const monthlyCollected = records
      .filter(
        (r) =>
          r.recordType === 'tuition_payment' &&
          (r.dateLabel || '').startsWith(currentMonthPrefix) &&
          ids.has(r.studentId)
      )
      .reduce((acc, r) => acc + (Number(r.amount) || 0), 0);

    const attList: number[] = [];
    const examList: number[] = [];
    activeGradeStudents.forEach((s) => {
      const m = metricsByStudentId.get(s.id);
      if (m?.attendancePercent !== null && m?.attendancePercent !== undefined) {
        attList.push(m.attendancePercent);
      }
      if (m?.examAvgPercent !== null && m?.examAvgPercent !== undefined) {
        examList.push(m.examAvgPercent);
      }
    });

    const avgAttendance =
      attList.length > 0 ? Math.round(attList.reduce((a, b) => a + b, 0) / attList.length) : null;
    const avgExam =
      examList.length > 0
        ? Math.round(examList.reduce((a, b) => a + b, 0) / examList.length)
        : null;

    return {
      studentCount: activeGradeStudents.length,
      monthlyCollected,
      totalPaid,
      totalRemaining,
      avgAttendance,
      avgExam,
    };
  }, [activeGradeStudents, records, currentMonthPrefix, metricsByStudentId]);

  const selectedMonthNumber = CALENDAR_MONTH_NAME_TO_NUMBER[selectedMonthName] || currentCalMonth;
  const selectedMonthTargetYear =
    selectedMonthNumber >= 8 ? academicStartYear : academicStartYear + 1;
  const selectedMonthPrefix = getMonthPrefix(selectedMonthTargetYear, selectedMonthNumber);

  const activeMonthPrefixesInGrade = useMemo(() => {
    const prefixes = new Set<string>();
    const ids = new Set(activeGradeStudents.map((s) => s.id));
    sessions.forEach((sess) => {
      const matchesGrade = gradeFilter === 'الكل' || sess.gradeLevel === gradeFilter;
      const matchesTeacher =
        !activeSheetTeacher || !sess.teacherId || sess.teacherId === activeSheetTeacher.id;
      if (matchesGrade && matchesTeacher && sess.sessionDate && sess.sessionDate.length >= 7) {
        prefixes.add(sess.sessionDate.slice(0, 7));
      }
    });
    records.forEach((rec) => {
      if (ids.has(rec.studentId) && rec.dateLabel && rec.dateLabel.length >= 7) {
        prefixes.add(rec.dateLabel.slice(0, 7));
      }
    });
    return prefixes;
  }, [activeGradeStudents, sessions, records, gradeFilter, activeSheetTeacher]);

  // Latest recorded session per student, shown on the mobile cards.
  const lastSessionDateByStudentId = useMemo(() => {
    const map = new Map<string, string>();
    sessions.forEach((sess) => {
      const date = sess.sessionDate || '';
      if (!date) return;
      (sess.entries || []).forEach((entry) => {
        if (!entry.studentId) return;
        const prev = map.get(entry.studentId) || '';
        if (date > prev) map.set(entry.studentId, date);
      });
    });
    return map;
  }, [sessions]);

  const monthlyMetricsByStudentId = useMemo(() => {
    const map = new Map<string, StudentMonthlyMetrics>();
    activeGradeStudents.forEach((s) => {
      map.set(
        s.id,
        computeStudentMonthlyMetrics(
          s.id,
          sessions,
          records,
          selectedMonthTargetYear,
          selectedMonthNumber,
          methodology
        )
      );
    });
    return map;
  }, [activeGradeStudents, sessions, records, selectedMonthTargetYear, selectedMonthNumber, methodology]);

  const gradeMonthlyCards = useMemo(() => {
    return visibleGradeTabs.map((grade) => {
      const gradeStudents = sheetStudents.filter((s) => s.gradeLevel === grade);
      const gradeSessionsInMonth = sessions.filter((sess) => {
        if (!(sess.sessionDate || '').startsWith(selectedMonthPrefix)) return false;
        const matchesGrade = sess.gradeLevel === grade;
        const matchesTeacher =
          !activeSheetTeacher || !sess.teacherId || sess.teacherId === activeSheetTeacher.id;
        return matchesGrade && matchesTeacher;
      });
      let presentSum = 0;
      let totalRollSum = 0;
      let absentInMonth = 0;
      gradeSessionsInMonth.forEach((sess) => {
        sess.entries.forEach((entry) => {
          totalRollSum += 1;
          if (entry.attendance === 'حضر') presentSum += 1;
          else if (entry.attendance === 'غاب') absentInMonth += 1;
        });
      });
      const avgAtt =
        totalRollSum > 0 ? Math.round((presentSum / totalRollSum) * 100) : null;
      const gradeGroupsCount = sheetGroups.filter((g) => g.gradeLevel === grade).length;
      return {
        grade,
        studentCount: gradeStudents.length,
        groupsCount: gradeGroupsCount,
        sessionsCount: gradeSessionsInMonth.length,
        avgAttendance: avgAtt,
        absentCount: absentInMonth,
      };
    });
  }, [visibleGradeTabs, sheetStudents, sheetGroups, sessions, selectedMonthPrefix, activeSheetTeacher]);

  const monthTabFilteredStudents = useMemo(() => {
    const q = monthSearch.trim().toLowerCase();
    return activeGradeStudents.filter((s) => {
      const riskEval = analysisEvalByStudentId.get(s.id);
      if (riskStatusFilter !== 'الكل' && riskEval?.status !== riskStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        s.groupName.toLowerCase().includes(q) ||
        (s.studentPhone || '').toLowerCase().includes(q) ||
        (s.parentPhone || '').toLowerCase().includes(q)
      );
    });
  }, [activeGradeStudents, monthSearch, analysisEvalByStudentId, riskStatusFilter]);

  const selectedMonthAggregate = useMemo(() => {
    const enrolledCount = activeGradeStudents.length;
    const sessionsInMonthList = sessions.filter((sess) => {
      if (!(sess.sessionDate || '').startsWith(selectedMonthPrefix)) return false;
      const matchesGrade = gradeFilter === 'الكل' || sess.gradeLevel === gradeFilter;
      const matchesTeacher =
        !activeSheetTeacher || !sess.teacherId || sess.teacherId === activeSheetTeacher.id;
      return matchesGrade && matchesTeacher;
    });
    const sessionsInMonth = sessionsInMonthList.length;

    const attList: number[] = [];
    const examList: number[] = [];
    const hwList: number[] = [];
    let monthlyCollected = 0;
    let totalAbsentCount = 0;

    activeGradeStudents.forEach((s) => {
      const m = monthlyMetricsByStudentId.get(s.id);
      if (!m) return;
      if (m.attendancePercent !== null) attList.push(m.attendancePercent);
      if (m.examAvgPercent !== null) examList.push(m.examAvgPercent);
      if (m.homeworkPercent !== null) hwList.push(m.homeworkPercent);
      monthlyCollected += m.monthlyPaidAmount;
      totalAbsentCount += m.absentCount;
    });

    const avgAttendance =
      attList.length > 0 ? Math.round(attList.reduce((a, b) => a + b, 0) / attList.length) : null;
    const avgExam =
      examList.length > 0 ? Math.round(examList.reduce((a, b) => a + b, 0) / examList.length) : null;
    const avgHomework =
      hwList.length > 0 ? Math.round(hwList.reduce((a, b) => a + b, 0) / hwList.length) : null;

    return {
      enrolledCount,
      sessionsInMonth,
      avgAttendance,
      avgExam,
      avgHomework,
      monthlyCollected,
      totalAbsentCount,
    };
  }, [
    activeGradeStudents,
    sessions,
    selectedMonthPrefix,
    gradeFilter,
    activeSheetTeacher,
    monthlyMetricsByStudentId,
  ]);

  const compiledMonthlyReports = useMemo(() => {
    return compileMonthlyReportsForStudents({
      students: activeGradeStudents,
      sessions,
      records,
      year: selectedMonthTargetYear,
      monthNumber: selectedMonthNumber,
      monthName: selectedMonthName,
      teacher: activeSheetTeacher,
      methodology,
      existingAlerts: parentAlerts,
      teacherId: methodologyTargetTeacherId,
      reportTemplate: activeTemplates?.reportTemplate,
    });
  }, [
    activeGradeStudents,
    sessions,
    records,
    selectedMonthTargetYear,
    selectedMonthNumber,
    selectedMonthName,
    activeSheetTeacher,
    methodology,
    parentAlerts,
    methodologyTargetTeacherId,
    activeTemplates?.reportTemplate,
  ]);

  const activeMonthlyReportItems = useMemo(
    () => compiledMonthlyReports.filter((item) => item.hasMonthActivity),
    [compiledMonthlyReports]
  );

  const queuedMonthlyCount = useMemo(
    () => activeMonthlyReportItems.filter((item) => Boolean(item.existingAlert)).length,
    [activeMonthlyReportItems]
  );

  const pendingQueueMonthlyItems = useMemo(
    () => activeMonthlyReportItems.filter((item) => !item.existingAlert),
    [activeMonthlyReportItems]
  );

  useEffect(() => {
    if (
      yearSectionTab !== 'months' ||
      !autoMonthlyEnabled ||
      !ownerId ||
      pendingQueueMonthlyItems.length === 0
    ) {
      return;
    }

    const sig = `${ownerId}_${methodologyTargetTeacherId}_${selectedMonthPrefix}_${pendingQueueMonthlyItems
      .map((i) => i.alertId)
      .join(',')}`;
    if (lastAutoSyncKeyRef.current === sig) return;
    lastAutoSyncKeyRef.current = sig;

    const lockedIdsForMonth = new Set<string>();
    records.forEach((r) => {
      if (isMonthlyReportStateRecord(r) && (r.dateLabel || '').startsWith(selectedMonthPrefix)) {
        const st = parseMonthlyReportTeacherState(r);
        if (st.isLocked) lockedIdsForMonth.add(r.studentId);
      }
    });

    let cancelled = false;
    setSyncingMonthlyReports(true);
    void queueMonthlyReportsToFirestore({
      items: compiledMonthlyReports,
      teacherId: methodologyTargetTeacherId,
      ownerId,
      onlyWithActivity: true,
      overwriteExisting: false,
      lockedStudentIds: lockedIdsForMonth,
    })
      .then((res) => {
        if (!cancelled && res.queuedCount > 0) {
          setMonthlyReportNotice(
            `تم توليد وإدراج ${res.queuedCount} تقرير شهري تلقائي لشهر ${selectedMonthName} في قائمة تنبيهات أولياء الأمور.`
          );
        }
      })
      .catch(() => {
        // Silent failure on automatic background pass; user can re-trigger manually
      })
      .finally(() => {
        if (!cancelled) setSyncingMonthlyReports(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    yearSectionTab,
    autoMonthlyEnabled,
    ownerId,
    methodologyTargetTeacherId,
    selectedMonthPrefix,
    selectedMonthName,
    pendingQueueMonthlyItems,
    compiledMonthlyReports,
  ]);

  const handleToggleAutoMonthlyReports = (enabled: boolean) => {
    setAutoMonthlyEnabled(enabled);
    saveAutoMonthlyReportsEnabled(methodologyTargetTeacherId, enabled);
    if (!enabled) {
      setMonthlyReportNotice('تم إيقاف الإدراج التلقائي للتقارير الشهرية مؤقتاً.');
    }
  };

  const handleManualSyncMonthlyReports = async () => {
    if (!ownerId || activeMonthlyReportItems.length === 0) return;
    setSyncingMonthlyReports(true);
    setMonthlyReportNotice(null);
    const lockedIdsForMonth = new Set<string>();
    records.forEach((r) => {
      if (isMonthlyReportStateRecord(r) && (r.dateLabel || '').startsWith(selectedMonthPrefix)) {
        const st = parseMonthlyReportTeacherState(r);
        if (st.isLocked) lockedIdsForMonth.add(r.studentId);
      }
    });
    try {
      const res = await queueMonthlyReportsToFirestore({
        items: compiledMonthlyReports,
        teacherId: methodologyTargetTeacherId,
        ownerId,
        onlyWithActivity: true,
        overwriteExisting: true,
        lockedStudentIds: lockedIdsForMonth,
      });
      setMonthlyReportNotice(
        `تم تحديث وإدراج ${res.queuedCount} تقرير شهري لشهر ${selectedMonthName} ${selectedMonthTargetYear} في تنبيهات أولياء الأمور.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'parent_alerts');
    } finally {
      setSyncingMonthlyReports(false);
    }
  };

  const selectedMetrics = useMemo(() => {
    if (!selectedStudentId) return null;
    return metricsByStudentId.get(selectedStudentId) || null;
  }, [selectedStudentId, metricsByStudentId]);

  const quickLivePct = useMemo(() => {
    if (quickRecordType !== 'exam_grade' || quickScore === '') return null;
    return calcExamPercentage(Number(quickScore), Number(quickMaxScore));
  }, [quickRecordType, quickScore, quickMaxScore]);

  const openInlineGroupCreator = (
    presetGrade: string,
    promptMsg?: string | null,
    resumeStudent = false
  ) => {
    setShowForm(false);
    setShowGradeCustomizer(false);
    setEditingInlineGroup(null);
    setInlineGroupGrade(presetGrade);
    setGroupSetupPrompt(promptMsg || null);
    setPendingResumeAddStudent(resumeStudent);
    setShowInlineGroupPanel(true);
    scrollToPanelById('inline-group-panel');
  };

  const openAddForSpecificGroup = (grp: ClassGroup) => {
    if (!allowAddStudent) return;
    setEditingId(null);
    setSaveError(null);
    setShowInlineGroupPanel(false);
    setShowGradeCustomizer(false);
    setPendingResumeAddStudent(false);
    const defaultTeacherId =
      grp.teacherId ||
      scopedTeacher?.id ||
      (effectiveSheetTeacherId !== 'all' ? effectiveSheetTeacherId : teacherProfiles[0]?.id || '');
    const defaultTeacher = teacherProfiles.find((t) => t.id === defaultTeacherId);
    const hasGroupFee =
      typeof grp.monthlyFee === 'number' ||
      (grp.extraFeeItems && grp.extraFeeItems.length > 0);
    const autoFee = hasGroupFee
      ? computeGroupTotalFee(grp)
      : typeof defaultTeacher?.gradeFees?.[grp.gradeLevel] === 'number'
      ? defaultTeacher.gradeFees[grp.gradeLevel]
      : 0;
    setGradeFilter(grp.gradeLevel);
    setForm({
      ...emptyStudentForm,
      studentCode: getNextSequentialStudentCode(students),
      gradeLevel: grp.gradeLevel,
      primaryGroupId: grp.id,
      groupName: grp.title,
      tuitionAmountDue: autoFee,
      sheetTeacherId: defaultTeacherId,
      enableDayOne: false,
    });
    setShowForm(true);
    scrollToPanelById('add-student-form-panel');
  };

  const goToNextRequiredStep = (resumeStudent = true) => {
    if (!allowAddStudent) return;
    if (activeSheetTeacher && !hasConfiguredGrades) {
      setShowForm(false);
      setShowInlineGroupPanel(false);
      setShowGradeCustomizer(true);
      setPendingResumeAddStudent(resumeStudent);
      setGradeSetupNotice(
        'الخطوة ١ المطلوبة: حدّد الصفوف الدراسية التي تدرّسها أولاً، وسننقلك مباشرة لإضافة مجموعاتها.'
      );
      scrollToPanelById('grade-setup-panel');
      return;
    }
    if (sheetGroups.length === 0 || (gradeFilter !== 'الكل' && groupsInTargetGrade.length === 0)) {
      openInlineGroupCreator(
        targetGradeForSetup,
        `الخطوة ٢ المطلوبة: أضف مجموعة لصف «${targetGradeForSetup}» بمصروفاتها وأيام عملها أولاً — وبعد الحفظ سيُفتح تسجيل الطالب بكل البيانات محددة تلقائياً.`,
        resumeStudent
      );
      return;
    }
    openAddForSpecificGroup(groupsInTargetGrade[0] || sheetGroups[0]);
  };

  const openAdd = () => {
    if (!allowAddStudent) return;
    if (missingSetupStep) {
      goToNextRequiredStep(true);
      return;
    }
    setEditingId(null);
    setSaveError(null);
    const defaultTeacherId =
      scopedTeacher?.id ||
      (effectiveSheetTeacherId !== 'all' ? effectiveSheetTeacherId : teacherProfiles[0]?.id || '');
    const defaultTeacher = teacherProfiles.find((t) => t.id === defaultTeacherId);
    const initialGrade =
      gradeFilter !== 'الكل' ? gradeFilter : visibleGradeTabs[0] || GRADE_LEVELS[3];
    const matchingGradeGroups = groups.filter(
      (g) =>
        g.isActive !== false &&
        (!defaultTeacherId || g.teacherId === defaultTeacherId) &&
        g.gradeLevel === initialGrade
    );
    const firstGroup = matchingGradeGroups[0];
    const hasFirstGroupFee =
      typeof firstGroup?.monthlyFee === 'number' ||
      (firstGroup?.extraFeeItems && firstGroup.extraFeeItems.length > 0);
    const autoFee = hasFirstGroupFee
      ? computeGroupTotalFee(firstGroup)
      : typeof defaultTeacher?.gradeFees?.[initialGrade] === 'number'
      ? defaultTeacher.gradeFees[initialGrade]
      : 0;
    setForm({
      ...emptyStudentForm,
      studentCode: getNextSequentialStudentCode(students),
      gradeLevel: initialGrade,
      primaryGroupId: firstGroup?.id || '',
      groupName: firstGroup?.title || (defaultTeacher ? `مادة ${defaultTeacher.subject}` : ''),
      tuitionAmountDue: autoFee,
      sheetTeacherId: defaultTeacherId,
      enableDayOne: false,
    });
    setShowForm(true);
    scrollToPanelById('add-student-form-panel');
  };

  const openEdit = (student: Student) => {
    setEditingId(student.id);
    setSaveError(null);
    setForm({
      fullName: student.fullName,
      studentCode: student.studentCode,
      gradeLevel: student.gradeLevel,
      primaryGroupId: student.primaryGroupId || '',
      groupName: student.groupName,
      studentPhone: student.studentPhone || '',
      parentName: student.parentName || '',
      parentPhone: student.parentPhone || '',
      academicStatus: student.academicStatus,
      enrollmentState: student.enrollmentState === 'left' ? 'left' : 'active',
      tuitionStatus: student.tuitionStatus,
      tuitionAmountDue: student.tuitionAmountDue,
      tuitionAmountPaid: student.tuitionAmountPaid,
      attendanceNote: student.attendanceNote || '',
      generalNote: student.generalNote || '',
      sheetTeacherId: student.teacherId || scopedTeacher?.id || teacherProfiles[0]?.id || '',
      enableDayOne: Boolean(student.dayOneFocusTopic),
      dayOneAttendance:
        student.dayOneAttendance === 'اعتذر' || student.dayOneAttendance === 'غاب'
          ? student.dayOneAttendance
          : 'حضر',
      dayOneEngagement:
        student.dayOneEngagement === 'تفاعل جيد' || student.dayOneEngagement === 'يحتاج تشجيع'
          ? student.dayOneEngagement
          : 'تفاعل ممتاز',
      dayOneFocusTopic: student.dayOneFocusTopic || '',
      dayOneWelcomeNote: student.dayOneWelcomeNote || '',
      dayOneRecordedDate: student.dayOneRecordedDate || todayIsoDate(),
    });
    setShowForm(true);
  };

  const availableGroups = useMemo(() => {
    const tid =
      scopedTeacher?.id ||
      form.sheetTeacherId ||
      (effectiveSheetTeacherId !== 'all' ? effectiveSheetTeacherId : '');
    if (!tid) return groups;
    return groups.filter((g) => g.teacherId === tid);
  }, [groups, scopedTeacher, form.sheetTeacherId, effectiveSheetTeacherId]);

  const groupsForSelectedGrade = useMemo(() => {
    return availableGroups.filter(
      (g) => g.isActive !== false && g.gradeLevel === form.gradeLevel
    );
  }, [availableGroups, form.gradeLevel]);

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    if (!form.fullName.trim() || !form.studentCode.trim() || !form.gradeLevel.trim() || !form.groupName.trim()) {
      setSaveError('يرجى إدخال اسم الطالب والكود والصف الدراسي والمجموعة.');
      return;
    }
    setSaving(true);
    const id = editingId || createDocId('std');
    const path = `students/${id}`;
    const resolvedTeacherId = (
      scopedTeacher?.id ||
      form.sheetTeacherId ||
      (effectiveSheetTeacherId !== 'all' ? effectiveSheetTeacherId : '') ||
      teacherProfiles[0]?.id ||
      ''
    ).slice(0, 128);
    const matchedTeacher = teacherProfiles.find((t) => t.id === resolvedTeacherId);
    // Code uniqueness is scoped per teacher: the same code may exist for different
    // teachers, but never twice under the same one. Reject, never renumber silently.
    const normalizedCode = form.studentCode.trim().toLowerCase();
    const codeOwner = students.find((s) => {
      if (s.id === id) return false;
      if (s.studentCode.trim().toLowerCase() !== normalizedCode) return false;
      if ((s.teacherId || '') === resolvedTeacherId) return true;
      return (s.assignedTeacherIds || []).includes(resolvedTeacherId);
    });
    if (codeOwner) {
      setSaveError(
        `الكود ${form.studentCode.trim()} مستخدم بالفعل للطالب ${codeOwner.fullName} عند نفس المعلم. اختر كوداً مختلفاً.`
      );
      setSaving(false);
      return;
    }


    const matchedGroup =
      (form.primaryGroupId
        ? availableGroups.find((g) => g.id === form.primaryGroupId)
        : undefined) ||
      availableGroups.find(
        (g) => g.gradeLevel === form.gradeLevel && g.title === form.groupName.trim()
      ) ||
      availableGroups.find((g) => g.title === form.groupName.trim());

    try {
      const dayOneActive = form.enableDayOne && form.dayOneFocusTopic.trim().length > 0;
      const dayOneFields = dayOneActive
        ? {
            dayOneAttendance: form.dayOneAttendance,
            dayOneEngagement: form.dayOneEngagement,
            dayOneFocusTopic: form.dayOneFocusTopic.trim().slice(0, 200),
            dayOneWelcomeNote: form.dayOneWelcomeNote.trim().slice(0, 400),
            dayOneRecordedDate: (form.dayOneRecordedDate || todayIsoDate()).slice(0, 40),
          }
        : {
            dayOneAttendance: '',
            dayOneEngagement: '',
            dayOneFocusTopic: '',
            dayOneWelcomeNote: '',
            dayOneRecordedDate: '',
          };

      const payload: Record<string, unknown> = {
        fullName: form.fullName.trim().slice(0, FIELD_LIMITS.fullNameMax),
        studentCode: form.studentCode.trim().slice(0, FIELD_LIMITS.studentCodeMax),
        gradeLevel: form.gradeLevel.trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        groupName: form.groupName.trim().slice(0, Math.min(80, FIELD_LIMITS.groupNameMax)),
        studentPhone: form.studentPhone.trim().slice(0, FIELD_LIMITS.parentPhoneMax),
        parentName: form.parentName.trim().slice(0, FIELD_LIMITS.parentNameMax),
        parentPhone: form.parentPhone.trim().slice(0, FIELD_LIMITS.parentPhoneMax),
        academicStatus: form.academicStatus,
        enrollmentState: form.enrollmentState === 'left' ? 'left' : 'active',
        tuitionStatus: form.tuitionStatus,
        tuitionAmountDue: Math.min(1000000, Math.max(0, Number(form.tuitionAmountDue) || 0)),
        tuitionAmountPaid: Math.min(1000000, Math.max(0, Number(form.tuitionAmountPaid) || 0)),
        attendanceNote: form.attendanceNote.trim().slice(0, FIELD_LIMITS.attendanceNoteMax),
        generalNote: form.generalNote.trim().slice(0, FIELD_LIMITS.generalNoteMax),
        ...dayOneFields,
        ...(matchedGroup ? { primaryGroupId: matchedGroup.id } : {}),
        updatedAt: serverTimestamp(),
      };

      if (editingId) {
        const { ...updateFields } = payload;
        await updateDoc(doc(db, 'students', editingId), updateFields);
        await recordAuditLog(auditActor, {
          action: 'student_update',
          targetType: 'student',
          targetId: editingId,
          targetName: form.fullName.trim(),
          teacherId: resolvedTeacherId,
          summary: `تحديث بيانات الطالب ${form.fullName.trim()}`,
        });
        const existingStudent = students.find((s) => s.id === editingId);
        if (existingStudent) {
          const updatedStudent: Student = {
            ...existingStudent,
            fullName: String(payload.fullName),
            studentCode: String(payload.studentCode),
            gradeLevel: String(payload.gradeLevel),
            groupName: String(payload.groupName),
            academicStatus: form.academicStatus,
            tuitionStatus: form.tuitionStatus,
            tuitionAmountDue: Number(payload.tuitionAmountDue),
            tuitionAmountPaid: Number(payload.tuitionAmountPaid),
            attendanceNote: String(payload.attendanceNote),
            generalNote: String(payload.generalNote),
            dayOneAttendance: dayOneActive ? form.dayOneAttendance : undefined,
            dayOneEngagement: dayOneActive ? form.dayOneEngagement : undefined,
            dayOneFocusTopic: dayOneActive ? dayOneFields.dayOneFocusTopic : undefined,
            dayOneWelcomeNote: dayOneActive ? dayOneFields.dayOneWelcomeNote : undefined,
            dayOneRecordedDate: dayOneActive ? dayOneFields.dayOneRecordedDate : undefined,
          };
          if (cfg.cardUpdateMode === 'auto_after_session') {
            void syncStudentsProgressToCards({
              targetStudentIds: [editingId],
              students: [...students.filter((s) => s.id !== editingId), updatedStudent],
              sessions,
              records,
              parentAlerts,
              registrations,
              groups,
              teacherProfiles,
              skipRecentAlertSync: isManagerOnly,
            });
          }
        }
      } else {
        const batch = writeBatch(db);
        batch.set(doc(db, 'students', id), {
          ...payload,
          teacherId: resolvedTeacherId,
          assignedTeacherIds: resolvedTeacherId ? [resolvedTeacherId] : [],
          ownerId,
          createdAt: serverTimestamp(),
        });
        if (resolvedTeacherId) {
          const linkId = `${id}__${resolvedTeacherId}`.slice(0, 128);
          batch.set(doc(db, 'student_teacher', linkId), {
            studentId: id,
            studentName: form.fullName.trim().slice(0, FIELD_LIMITS.fullNameMax),
            teacherId: resolvedTeacherId,
            teacherName: (matchedTeacher?.name || scopedTeacher?.name || 'معلم السنتر').slice(0, 120),
            subject: (matchedTeacher?.subject || scopedTeacher?.subject || '').slice(0, 100),
            groupId: matchedGroup?.id || '',
            groupName: form.groupName.trim().slice(0, FIELD_LIMITS.groupNameMax),
            status: 'نشط',
            assignedBy: ownerId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        attachAuditToBatch(batch, auditActor, {
          action: 'student_create',
          targetType: 'student',
          targetId: id,
          targetName: form.fullName.trim(),
          teacherId: resolvedTeacherId,
          summary: `إضافة الطالب ${form.fullName.trim()} (${form.gradeLevel.trim()}) إلى شيت ${matchedTeacher?.name || 'المعلم'}`,
        });
        await batch.commit();

        const createdStudentObj: Student = {
          id,
          fullName: String(payload.fullName),
          studentCode: String(payload.studentCode),
          gradeLevel: String(payload.gradeLevel),
          groupName: String(payload.groupName),
          studentPhone: String(payload.studentPhone),
          parentName: String(payload.parentName),
          parentPhone: String(payload.parentPhone),
          academicStatus: form.academicStatus,
          tuitionStatus: form.tuitionStatus,
          tuitionAmountDue: Number(payload.tuitionAmountDue),
          tuitionAmountPaid: Number(payload.tuitionAmountPaid),
          attendanceNote: String(payload.attendanceNote),
          generalNote: String(payload.generalNote),
          dayOneAttendance: dayOneActive ? form.dayOneAttendance : undefined,
          dayOneEngagement: dayOneActive ? form.dayOneEngagement : undefined,
          dayOneFocusTopic: dayOneActive ? dayOneFields.dayOneFocusTopic : undefined,
          dayOneWelcomeNote: dayOneActive ? dayOneFields.dayOneWelcomeNote : undefined,
          dayOneRecordedDate: dayOneActive ? dayOneFields.dayOneRecordedDate : undefined,
          teacherId: resolvedTeacherId,
          assignedTeacherIds: resolvedTeacherId ? [resolvedTeacherId] : [],
          primaryGroupId: matchedGroup?.id,
          ownerId,
        };

        if (cfg.cardUpdateMode === 'auto_after_session') {
          void syncStudentsProgressToCards({
            targetStudentIds: [id],
            students: [createdStudentObj, ...students],
            sessions,
            records,
            parentAlerts,
            registrations,
            groups,
            teacherProfiles,
            skipRecentAlertSync: isManagerOnly,
          });
        }

        setSelectedStudentId(id);
      }
      setShowForm(false);
      setEditingId(null);
      setSaveError(null);
      setSheetNotice(
        editingId
          ? `تم تحديث بيانات الطالب ${form.fullName.trim()} بنجاح.`
          : `تم تسجيل الطالب ${form.fullName.trim()} في ${form.gradeLevel.trim()} (كود #${form.studentCode.trim()}) بنجاح.`
      );
      if (!editingId) {
        const wName = form.fullName.trim();
        const wCode = form.studentCode.trim();
        const wPhone = form.parentPhone.trim().replace(/\D/g, '');
        setWelcomeCard({
          name: wName,
          code: wCode,
          phone: wPhone,
          text: `أهلاً بك في سنتر نيو أكاديمي. تم تسجيل الطالب ${wName} بكود ${wCode}، وده شيت المتابعة الخاص بيه، وهنكون معاكم خطوة بخطوة.`,
        });
      }
    } catch (err) {
      console.error('Failed to save student:', path, err);
      const rawMsg = err instanceof Error ? err.message : String(err);
      setSaveError(
        rawMsg.toLowerCase().includes('permission')
          ? 'تعذر حفظ الطالب بسبب صلاحيات قاعدة البيانات. تأكد من تسجيل الدخول بحساب المعلم المصرح له ثم أعد المحاولة.'
          : 'تعذر حفظ بيانات الطالب. تأكد من صحة الحقول المطلوبة واتصالك بالإنترنت ثم حاول مجدداً.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRecordMonthlyPayment = async (student: Student) => {
    const amt = Math.min(1000000, Math.max(0, Number(payingAmount) || 0));
    if (amt <= 0) return;

    // Monthly total cap: partial payments are fine and can be recorded more than
    // once, but the month's payments may never exceed the amount due.
    const monthPayments = records.filter(
      (r) =>
        r.studentId === student.id &&
        r.recordType === 'tuition_payment' &&
        String(r.dateLabel || '').startsWith(selectedMonthPrefix)
    );
    const alreadyPaid = monthPayments.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const dueAmount = Number(student.tuitionAmountDue) || 0;
    if (dueAmount > 0) {
      // Small tolerance so rounding and a few pounds of change never block a
      // legitimate payment; anything beyond it is a mistake worth stopping.
      const monthTolerance = 30;
      const capAmount = dueAmount + monthTolerance;
      const remaining = Math.max(0, dueAmount - alreadyPaid);
      const summary = `المستحق ${dueAmount} ج.م · المسدد في ${selectedMonthName} ${selectedMonthTargetYear} ${alreadyPaid} ج.م · المتبقي ${remaining} ج.م`;
      if (alreadyPaid >= capAmount) {
        setSheetNotice(
          `الطالب ${student.fullName}: ${summary}. المستحق مكتمل (مع هامش ${monthTolerance} ج.م)، فمينفعش يتسجل سداد جديد.`
        );
        setPayingStudentId(null);
        setPayingAmount('');
        return;
      }
      if (alreadyPaid + amt > capAmount) {
        setSheetNotice(
          `الطالب ${student.fullName}: ${summary}. المبلغ اللي بتحاول تسجله ${amt} ج.م هيخلي الإجمالي ${alreadyPaid + amt} ج.م، وأقصى حد مسموح ${capAmount} ج.م (المستحق + هامش ${monthTolerance}). عدّل المبلغ أو سجّل الباقي بس.`
        );
        return;
      }
    }

    setSavingMonthlyPay(true);
    const recId = createDocId('rec');
    const resolvedTeacherId = (
      scopedTeacher?.id ||
      student.teacherId ||
      (effectiveSheetTeacherId !== 'all' ? effectiveSheetTeacherId : '') ||
      ''
    ).slice(0, 128);
    const dateLabel =
      selectedMonthPrefix === currentMonthPrefix ? todayIsoDate() : `${selectedMonthPrefix}-01`;

    try {
      await setDoc(doc(db, 'student_records', recId), {
        studentId: student.id,
        studentName: student.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        recordType: 'tuition_payment',
        title: `مصاريف شهر ${selectedMonthName} ${selectedMonthTargetYear}`.slice(
          0,
          FIELD_LIMITS.recordTitleMax
        ),
        amount: amt,
        statusLabel: `${amt} ج.م`,
        dateLabel,
        notes: `سداد شهري — ${selectedMonthName} ${selectedMonthTargetYear}`,
        teacherId: resolvedTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const newPaid = Math.min(1000000, (Number(student.tuitionAmountPaid) || 0) + amt);
      const due = Number(student.tuitionAmountDue) || 0;
      const nextStatus: TuitionStatus =
        due > 0 && newPaid >= due ? 'مدفوع' : newPaid > 0 ? 'جزئي' : 'غير مدفوع';

      await updateDoc(doc(db, 'students', student.id), {
        tuitionAmountPaid: newPaid,
        tuitionStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog(auditActor, {
        action: 'grade_or_tuition_record',
        targetType: 'student_record',
        targetId: recId,
        targetName: student.fullName,
        teacherId: resolvedTeacherId,
        summary: `تسجيل مصاريف شهر ${selectedMonthName} (${amt} ج.م) للطالب ${student.fullName}`,
      });

      if (student.parentPortalToken || registrations.length > 0) {
        const updatedStudents = students.map((st) =>
          st.id === student.id ? { ...st, tuitionAmountPaid: newPaid, tuitionStatus: nextStatus } : st
        );
        const newPayRec: StudentRecord = {
          id: recId,
          studentId: student.id,
          studentName: student.fullName,
          recordType: 'tuition_payment',
          title: `مصاريف شهر ${selectedMonthName} ${selectedMonthTargetYear}`,
          amount: amt,
          statusLabel: `${amt} ج.م`,
          dateLabel,
          notes: `سداد شهري — ${selectedMonthName} ${selectedMonthTargetYear}`,
          teacherId: resolvedTeacherId,
          ownerId,
        };
        void syncStudentsProgressToCards({
          targetStudentIds: [student.id],
          students: updatedStudents,
          sessions,
          records: [newPayRec, ...records],
          parentAlerts,
          registrations,
          groups,
          teacherProfiles,
          skipRecentAlertSync: isManagerOnly,
        });
      }

      setPayingStudentId(null);
      setPayingAmount('');
      setSheetNotice(`تم تسجيل سداد ${amt} ج.م للطالب ${student.fullName} لشهر ${selectedMonthName}.`);
    } catch (err) {
      console.error('Failed to record monthly payment:', err);
      setSheetNotice('تعذر تسجيل الدفعة الشهرية، يرجى المحاولة مرة أخرى.');
    } finally {
      setSavingMonthlyPay(false);
    }
  };

  // Password-guarded delete: every hand-created record (student, payment, session,
  // group) must be confirmed with the same extra security password the teacher signs
  // in with, so nothing is removed by accident.
  const [deleteTarget, setDeleteTarget] = useState<
    | null
    | {
        kind: 'student' | 'record';
        id: string;
        label: string;
        studentId?: string;
        amount?: number;
        isPayment?: boolean;
      }
  >(null);
  const [deletePasswordInput, setDeletePasswordInput] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const requestDelete = (target: {
    kind: 'student' | 'record';
    id: string;
    label: string;
    studentId?: string;
    amount?: number;
    isPayment?: boolean;
  }) => {
    setDeleteError(null);
    setDeletePasswordInput('');
    confirmDelete({
      label: target.label,
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: () => runConfirmedDelete(target),
    });
  };

  const runConfirmedDelete = async (target: NonNullable<typeof deleteTarget>) => {
    if (target.kind === 'student') {
      const student = students.find((st) => st.id === target.id);
      if (student) await handleDeleteStudent(student);
      return;
    }
    try {
      await deleteDoc(doc(db, 'student_records', target.id));
      if (target.isPayment && target.studentId) {
        const student = students.find((st) => st.id === target.studentId);
        const paid = Number(student?.tuitionAmountPaid) || 0;
        const nextPaid = Math.max(0, paid - (Number(target.amount) || 0));
        if (student) {
          await updateDoc(doc(db, 'students', student.id), {
            tuitionAmountPaid: nextPaid,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await recordAuditLog(auditActor, {
        action: 'grade_or_tuition_record',
        targetType: 'student_record',
        targetId: target.id,
        targetName: target.label,
        teacherId: scopedTeacher?.id || '',
        summary: `حذف ${target.label}`,
      });
      setSheetNotice(`تم حذف ${target.label}.`);
    } catch (err) {
      console.error('Failed to delete record:', target.id, err);
      setSheetNotice('تعذر حذف السجل، تأكد من الصلاحيات ثم حاول مجدداً.');
    }
  };

  const submitDeleteWithPassword = async () => {
    if (!deleteTarget) return;
    const pwd = deletePasswordInput.trim();
    if (!pwd) {
      setDeleteError('أدخل كلمة المرور أولاً.');
      return;
    }
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setDeleteError('انتهت جلسة الدخول، سجّل الدخول من جديد.');
        return;
      }
      const resp = await fetch('/api/teachers/verify-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ password: pwd }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !payload.ok) {
        setDeleteError(payload.error || 'كلمة المرور غير صحيحة.');
        return;
      }
      const target = deleteTarget;
      setDeleteTarget(null);
      setDeletePasswordInput('');
      await runConfirmedDelete(target);
    } catch {
      setDeleteError('تعذر الاتصال بالخادم للتحقق من كلمة المرور. حاول مرة أخرى.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleDeleteStudent = async (student: Student) => {
    const path = `students/${student.id}`;
    try {
      await deleteDoc(doc(db, 'students', student.id));
      await recordAuditLog(auditActor, {
        action: 'student_delete',
        targetType: 'student',
        targetId: student.id,
        targetName: student.fullName,
        teacherId: scopedTeacher?.id || student.teacherId || '',
        summary: `حذف ملف الطالب ${student.fullName}`,
      });
      if (selectedStudentId === student.id) {
        setSelectedStudentId(null);
      }
    } catch (err) {
      console.error('Failed to delete student:', path, err);
      setSheetNotice('تعذر حذف الطالب، تأكد من الصلاحيات ثم حاول مجدداً.');
    }
  };

  const handleOpenStudentQrCard = async (student: Student) => {
    setQrBusyStudentId(student.id);
    setSheetNotice('');
    try {
      const res = await ensureStudentParentPortalToken({
        student,
        sessions,
        records,
        groups,
        teacherProfiles,
        parentAlerts,
        skipRecentAlertSync: isManagerOnly,
        auditActor,
      });
      setQrCardData({ student, url: res.url });
    } catch (err) {
      console.error('Failed to prepare student QR card:', err);
      setSheetNotice('تعذر تجهيز كارت الطالب، تأكد من الاتصال ثم حاول مجدداً.');
    } finally {
      setQrBusyStudentId(null);
    }
  };

  const handleCopyParentPortalLink = async (student: Student) => {
    setBusyPortalStudentId(student.id);
    try {
      const res = await ensureStudentParentPortalToken({
        student,
        sessions,
        records,
        groups,
        teacherProfiles,
        parentAlerts,
        skipRecentAlertSync: isManagerOnly,
        auditActor,
      });
      await navigator.clipboard.writeText(res.url).catch(() => undefined);
      setCopiedPortalStudentId(student.id);
      setSheetNotice(
        res.createdNew
          ? `تم توليد ونسخ رابط تقرير ولي الأمر المباشر للطالب ${student.fullName}: ${res.url}`
          : `تم نسخ رابط تقرير ولي الأمر المباشر للطالب ${student.fullName}.`
      );
      setManualCardNotice(`تم نسخ رابط بوابة ولي الأمر: ${res.url}`);
      window.setTimeout(() => {
        setCopiedPortalStudentId((curr) => (curr === student.id ? null : curr));
      }, 2600);
    } catch (err) {
      console.error('Failed to copy parent portal link:', err);
      setSheetNotice('تعذر إنشاء أو نسخ رابط ولي الأمر، حاول مرة أخرى.');
    } finally {
      setBusyPortalStudentId(null);
    }
  };

  const handleRegenerateParentPortalLink = async (student: Student) => {
    setBusyPortalStudentId(student.id);
    try {
      const res = await regenerateStudentParentPortalToken({
        student,
        sessions,
        records,
        groups,
        teacherProfiles,
        parentAlerts,
        skipRecentAlertSync: isManagerOnly,
        auditActor,
      });
      await navigator.clipboard.writeText(res.url).catch(() => undefined);
      setCopiedPortalStudentId(student.id);
      setSheetNotice(
        `تم إيقاف الرابط السابق وتوليد ونسخ رابط جديد للطالب ${student.fullName}: ${res.url}`
      );
      setManualCardNotice(`تم تجديد رابط ولي الأمر وإيقاف الرابط السابق: ${res.url}`);
      window.setTimeout(() => {
        setCopiedPortalStudentId((curr) => (curr === student.id ? null : curr));
      }, 2800);
    } catch (err) {
      console.error('Failed to regenerate parent portal link:', err);
      setSheetNotice('تعذر إعادة توليد رابط ولي الأمر، يرجى المحاولة مرة أخرى.');
    } finally {
      setBusyPortalStudentId(null);
    }
  };

  const handleAddQuickRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !quickTitle.trim()) return;
    setSavingRecord(true);
    setRecordError(null);
    const recId = createDocId('rec');
    const path = `student_records/${recId}`;
    const resolvedTeacherId = (
      scopedTeacher?.id ||
      selectedStudent.teacherId ||
      ''
    ).slice(0, 128);
    try {
      const payload: Record<string, unknown> = {
        studentId: selectedStudent.id,
        studentName: selectedStudent.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        recordType: quickRecordType,
        title: quickTitle.trim().slice(0, FIELD_LIMITS.recordTitleMax),
        dateLabel: todayIsoDate(),
        notes: quickNotes.trim().slice(0, FIELD_LIMITS.notesMax),
        teacherId: resolvedTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (quickRecordType === 'exam_grade') {
        payload.score = Math.max(0, Number(quickScore) || 0);
        payload.maxScore = Math.max(1, Number(quickMaxScore) || 100);
        payload.statusLabel = `${payload.score} / ${payload.maxScore}`;
      } else if (quickRecordType === 'tuition_payment') {
        const paidAmt = Math.max(0, Number(quickAmount) || 0);
        payload.amount = paidAmt;
        payload.statusLabel = `${paidAmt} ج.م`;
      }

      await setDoc(doc(db, 'student_records', recId), payload);

      if (quickRecordType === 'tuition_payment') {
        const added = Math.max(0, Number(quickAmount) || 0);
        const newPaid = (selectedStudent.tuitionAmountPaid || 0) + added;
        const due = selectedStudent.tuitionAmountDue || 0;
        const nextStatus: TuitionStatus =
          due > 0 && newPaid >= due ? 'مدفوع' : newPaid > 0 ? 'جزئي' : 'غير مدفوع';
        await updateDoc(doc(db, 'students', selectedStudent.id), {
          tuitionAmountPaid: newPaid,
          tuitionStatus: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }

      await recordAuditLog(auditActor, {
        action: 'grade_or_tuition_record',
        targetType: 'student_record',
        targetId: recId,
        targetName: selectedStudent.fullName,
        teacherId: resolvedTeacherId,
        summary: `${RECORD_TYPE_LABELS[quickRecordType]}: ${quickTitle.trim()} للطالب ${selectedStudent.fullName}`,
      });

      const savedRecObj: StudentRecord = {
        id: recId,
        studentId: selectedStudent.id,
        studentName: selectedStudent.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        recordType: quickRecordType,
        title: quickTitle.trim().slice(0, FIELD_LIMITS.recordTitleMax),
        score: quickRecordType === 'exam_grade' ? Math.max(0, Number(quickScore) || 0) : undefined,
        maxScore: quickRecordType === 'exam_grade' ? Math.max(1, Number(quickMaxScore) || 100) : undefined,
        statusLabel: typeof payload.statusLabel === 'string' ? payload.statusLabel : undefined,
        dateLabel: todayIsoDate(),
        notes: quickNotes.trim().slice(0, FIELD_LIMITS.notesMax),
        teacherId: resolvedTeacherId,
        ownerId,
      };
      if (cfg.cardUpdateMode === 'auto_after_session') {
        void syncStudentsProgressToCards({
          targetStudentIds: [selectedStudent.id],
          students,
          sessions,
          records: [savedRecObj, ...records],
          parentAlerts,
          registrations,
          skipRecentAlertSync: isManagerOnly,
        });
      }

      void isCenterAdmin;

      setQuickTitle('');
      setQuickScore('');
      setQuickAmount('');
      setQuickNotes('');
    } catch (err) {
      console.error('Failed to save student record:', path, err);
      setRecordError('تعذر تسجيل الإضافة، تأكد من الحقول والصلاحيات وحاول مجدداً.');
    } finally {
      setSavingRecord(false);
    }
  };

  const openQuickHonorForm = () => {
    if (!selectedStudent) return;
    setHonorSavedNotice(null);
    setHonorQuickTitle(
      scopedTeacher ? `التميز في ${scopedTeacher.subject}` : 'طالب متميز بلوحة الشرف'
    );
    setHonorQuickTier('ماسي');
    setHonorQuickScore(
      selectedMetrics?.overallLevelPercent !== null &&
        selectedMetrics?.overallLevelPercent !== undefined
        ? String(selectedMetrics.overallLevelPercent)
        : ''
    );
    setHonorQuickDesc('');
    setShowHonorQuick(true);
  };

  const handleCreateQuickHonor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !honorQuickTitle.trim()) return;
    setSavingHonor(true);
    setHonorSavedNotice(null);
    const id = createDocId('hon');
    const path = `honors/${id}`;
    const resolvedTeacherId = (
      scopedTeacher?.id ||
      selectedStudent.teacherId ||
      (effectiveSheetTeacherId !== 'all' ? effectiveSheetTeacherId : '') ||
      ''
    ).slice(0, 128);

    try {
      const payload: Record<string, unknown> = {
        honoreeName: selectedStudent.fullName.trim().slice(0, FIELD_LIMITS.fullNameMax),
        gradeLevel: selectedStudent.gradeLevel.trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        title: honorQuickTitle.trim().slice(0, FIELD_LIMITS.titleMax),
        tier: honorQuickTier,
        description: honorQuickDesc.trim().slice(0, 600),
        dateLabel: todayIsoDate().slice(0, FIELD_LIMITS.dateLabelMax),
        isPublished: true,
        teacherId: resolvedTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (honorQuickScore.trim() !== '') {
        payload.scorePercent = Math.min(100, Math.max(0, Number(honorQuickScore) || 0));
      }

      await setDoc(doc(db, 'honors', id), payload);
      await recordAuditLog(auditActor, {
        action: 'student_update',
        targetType: 'honor',
        targetId: id,
        targetName: selectedStudent.fullName,
        teacherId: resolvedTeacherId,
        summary: `تكريم الطالب ${selectedStudent.fullName} (${honorQuickTitle.trim()})`,
      });
      setShowHonorQuick(false);
      setHonorSavedNotice(`تمت إضافة «${selectedStudent.fullName}» إلى تكريماتك المنشورة.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setSavingHonor(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          {!scopedTeacher && onBackToTeacherSheets && (
            <button
              type="button"
              onClick={onBackToTeacherSheets}
              className="text-xs font-semibold text-[#8A641E] hover:underline mb-1.5 inline-block cursor-pointer"
            >
              ← العودة إلى شيتات المعلمين
            </button>
          )}
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            {scopedTeacher
              ? `شيت طلاب ${scopedTeacher.name} (${scopedTeacher.subject})`
              : activeSheetTeacher
              ? `شيت ${activeSheetTeacher.name} (${activeSheetTeacher.subject})`
              : 'شيتات المعلمين وإدارة الطلاب'}
          </h2>
          <p className="text-sm text-[#4A5568]">
            كل طالب يسجل مع معلم محدد ينزل تلقائياً في شيت المعلم الخاص به، مقسماً حسب الصف الدراسي.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {allowAddStudent && (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0D6E52] text-white text-sm font-bold rounded-xl hover:bg-[#0B5942] transition-colors shadow-xs cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4 text-[#F5D08A]" />
              <span>+ تسجيل طالب جديد</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowFamilyLink(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-bold rounded-xl hover:border-[#0B3B32] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="رابط واحد لولي الأمر يجمع الأشقاء"
          >
            <Link2 className="w-4 h-4 text-[#9E7221]" />
            <span>ربط الأشقاء</span>
          </button>
          {onOpenVisualAnalytics && (
            <button
              type="button"
              onClick={onOpenVisualAnalytics}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] text-xs font-bold rounded-xl hover:bg-[#F3ECD9] transition-colors cursor-pointer whitespace-nowrap"
            >
              <BarChart3 className="w-4 h-4" />
              <span>الرسومات البيانية والتقارير</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowMethodologyPanel((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 border text-xs font-bold rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
              showMethodologyPanel
                ? 'bg-[#9E7221] text-white border-[#9E7221]'
                : 'bg-white border-[#D8D1C4] text-[#0F1E2E] hover:border-[#0B3B32]'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>تخصيص البنود والنسب والتقرير</span>
          </button>
        </div>
      </div>

      {!allowAddStudent && (
        <div className="bg-[#FAF5EB] border border-[#9E7221]/40 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A641E]">
          <span className="font-semibold">
            حساب الإدارة مخصص لإضافة المعلمين والصلاحيات ومتابعة التقارير والرسومات البيانية — تسجيل وإضافة الطلاب يتم حصراً من حساب كل معلم.
          </span>
          {onOpenVisualAnalytics && (
            <button
              type="button"
              onClick={onOpenVisualAnalytics}
              className="font-bold text-[#0B3B32] hover:underline cursor-pointer"
            >
              فتح الرسومات البيانية ←
            </button>
          )}
        </div>
      )}

      {/* Inline Open Methodology Customizer Panel */}
      {showMethodologyPanel && (
        <MethodologySettingsPanel
          teacherId={methodologyTargetTeacherId}
          teacherName={activeSheetTeacher?.name || scopedTeacher?.name}
          methodology={methodology}
          ownerId={ownerId}
          onSaved={(next) => setMethodologyOverride(next)}
          onClose={() => setShowMethodologyPanel(false)}
        />
      )}

      {/* Teacher Sheet Switcher (Admin Only) */}
      {!scopedTeacher && (
        <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#8A641E] inline-flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4" />
              <span>شيت المعلم النشط ({teacherProfiles.length} شيتات)</span>
            </span>
            <span className="text-[11px] text-[#64748B] tabular-nums">
              الإجمالي بالسنتر: {students.length} طالب
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {teacherProfiles.map((tp) => {
              const isSelectedSheet = effectiveSheetTeacherId === tp.id;
              const sheetTotal = sheetCountByTeacherId.get(tp.id) || 0;
              return (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() => {
                    setActiveSheetTeacherId(tp.id);
                    onSelectSheetTeacherId?.(tp.id);
                    setSelectedStudentId(null);
                  }}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isSelectedSheet
                      ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                      : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#D8D1C4] hover:border-[#0B3B32]'
                  }`}
                >
                  <span>شيت {tp.name}</span>
                  <span
                    className={`mr-1.5 font-normal ${
                      isSelectedSheet ? 'text-[#F5D08A]' : 'text-[#8A641E]'
                    }`}
                  >
                    · {tp.subject}
                  </span>
                  <span
                    className={`mr-1.5 font-mono tabular-nums ${
                      isSelectedSheet ? 'text-white/90' : 'text-[#64748B]'
                    }`}
                  >
                    ({sheetTotal})
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setActiveSheetTeacherId('all');
                setSelectedStudentId(null);
              }}
              className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                effectiveSheetTeacherId === 'all'
                  ? 'bg-[#0F1E2E] text-white border-[#0F1E2E]'
                  : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:bg-[#FAF8F5]'
              }`}
            >
              كل الشيتات معاً ({students.length})
            </button>
          </div>
        </div>
      )}

      {/* STEP 1: Month & Academic Cycle First */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-[#0B3B32] text-[#F5D08A] font-mono text-xs font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                أولاً: اختر الشهر ({selectedMonthName} {selectedMonthTargetYear})
              </h3>
              <p className="text-[11px] text-[#64748B]">
                بمجرد اختيار الشهر تظهر لك كل السنين الدراسية بعدد طلابها وحصصها وغيابها بالأسفل.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-[#64748B]">العام الدراسي:</span>
            <select
              value={academicStartYear}
              onChange={(e) => setAcademicStartYear(Number(e.target.value))}
              className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-mono font-bold text-[#0F1E2E]"
            >
              {[defaultCycleStart - 1, defaultCycleStart, defaultCycleStart + 1].map((yr) => (
                <option key={yr} value={yr}>
                  {yr} / {yr + 1}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2">
          {ACADEMIC_MONTH_OPTIONS.map((mName) => {
            const mNum = CALENDAR_MONTH_NAME_TO_NUMBER[mName] || 1;
            const mYear = mNum >= 8 ? academicStartYear : academicStartYear + 1;
            const mPref = getMonthPrefix(mYear, mNum);
            const hasData = activeMonthPrefixesInGrade.has(mPref);
            const active = selectedMonthName === mName;
            return (
              <button
                key={mName}
                type="button"
                onClick={() => setSelectedMonthName(mName)}
                className={`relative px-2 py-2.5 rounded-xl border text-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0B3B32] text-white border-[#0B3B32] shadow-xs'
                    : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#E5E0D5] hover:border-[#9E7221]'
                }`}
              >
                {hasData && (
                  <span
                    className={`absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full ${
                      active ? 'bg-[#F5D08A]' : 'bg-[#0D6E52]'
                    }`}
                    title="توجد حصص أو مدفوعات مسجلة في هذا الشهر"
                  />
                )}
                <div className="text-xs font-bold">{mName}</div>
                <div
                  className={`text-[10px] font-mono tabular-nums ${
                    active ? 'text-[#F5D08A]' : 'text-[#64748B]'
                  }`}
                >
                  {mYear}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* STEP 2: Grades & Groups Setup inside Selected Month */}
      <div id="grade-setup-panel" className="bg-white border border-[#E5E0D5] rounded-2xl p-4 sm:p-5 space-y-4">
        {/* Guided 3-Step Workflow Banner + Direct Auto-Route */}
        {allowAddStudent && (
          <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-[#0F1E2E]">
                خطوات تجهيز شيت المعلم بالترتيب:
              </p>
              {missingSetupStep && (
                <button
                  type="button"
                  onClick={() => goToNextRequiredStep(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0B3B32] text-white text-xs font-bold rounded-xl hover:opacity-95 cursor-pointer"
                >
                  <span>
                    {missingSetupStep === 'grades'
                      ? 'ودّني للخطوة ١: أضف صفوفك الآن'
                      : `ودّني للخطوة ٢: أضف مجموعة لصف «${targetGradeForSetup}»`}
                  </span>
                  <ArrowLeft className="w-3.5 h-3.5 text-[#F5D08A]" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {/* Step 1: Grades */}
              <button
                type="button"
                onClick={() => {
                  setShowGradeCustomizer(true);
                  setShowInlineGroupPanel(false);
                  scrollToPanelById('grade-setup-panel');
                }}
                className={`text-right p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  hasConfiguredGrades
                    ? 'bg-white border-[#A7F3D0]'
                    : 'bg-[#FAF5EB] border-[#9E7221]'
                }`}
              >
                <div>
                  <p className="text-[11px] font-bold text-[#8A641E]">١. الصفوف التي أدرّسها</p>
                  <p className="text-xs font-bold text-[#0F1E2E] mt-0.5">
                    {hasConfiguredGrades
                      ? `${activeSheetTeacher?.activeGrades?.length} صفوف مضافة`
                      : 'اضغط لاختيار صفوفك أولاً'}
                  </p>
                </div>
                {hasConfiguredGrades ? (
                  <CheckCircle2 className="w-5 h-5 text-[#0D6E52] shrink-0" />
                ) : (
                  <Plus className="w-5 h-5 text-[#9E7221] shrink-0" />
                )}
              </button>

              {/* Step 2: Groups inside Grade */}
              <button
                type="button"
                onClick={() => {
                  if (activeSheetTeacher && !hasConfiguredGrades) {
                    goToNextRequiredStep(false);
                  } else {
                    openInlineGroupCreator(
                      targetGradeForSetup,
                      `أنشئ مجموعة داخل «${targetGradeForSetup}» بمصروفاتها وأيام عملها.`,
                      false
                    );
                  }
                }}
                className={`text-right p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  sheetGroups.length > 0 && (gradeFilter === 'الكل' || groupsInTargetGrade.length > 0)
                    ? 'bg-white border-[#A7F3D0]'
                    : 'bg-[#FAF5EB] border-[#9E7221]'
                }`}
              >
                <div>
                  <p className="text-[11px] font-bold text-[#8A641E]">
                    ٢. مجموعات الصف (المصروفات + الأيام)
                  </p>
                  <p className="text-xs font-bold text-[#0F1E2E] mt-0.5">
                    {sheetGroups.length > 0
                      ? `${sheetGroups.length} مجموعة (${groupsInTargetGrade.length} في ${targetGradeForSetup})`
                      : 'أضف أول مجموعة داخل الصف'}
                  </p>
                </div>
                {sheetGroups.length > 0 && (gradeFilter === 'الكل' || groupsInTargetGrade.length > 0) ? (
                  <CheckCircle2 className="w-5 h-5 text-[#0D6E52] shrink-0" />
                ) : (
                  <Plus className="w-5 h-5 text-[#9E7221] shrink-0" />
                )}
              </button>

              {/* Step 3: Add Student */}
              <button
                type="button"
                onClick={openAdd}
                className="text-right p-3 rounded-xl border bg-white border-[#D8D1C4] hover:border-[#0B3B32] transition-colors cursor-pointer flex items-center justify-between gap-2"
              >
                <div>
                  <p className="text-[11px] font-bold text-[#0D6E52]">٣. إضافة الطالب</p>
                  <p className="text-xs font-bold text-[#0F1E2E] mt-0.5">
                    يُحدد له الصف والمجموعة والمصروفات والأيام تلقائياً
                  </p>
                </div>
                <UserPlus className="w-5 h-5 text-[#0B3B32] shrink-0" />
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-lg bg-[#9E7221] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                ثانياً: الصفوف الدراسية والمجموعات في {selectedMonthName}
              </h3>
              <p className="text-[11px] text-[#64748B]">
                اختر صفاً لعرض مجموعاته (بمصروفاتها وأيامها) وإضافة طلابه أو إنشاء مجموعة جديدة بداخله.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGradeFilter('الكل')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap border ${
                gradeFilter === 'الكل'
                  ? 'bg-[#0F1E2E] text-white border-[#0F1E2E]'
                  : 'bg-[#FAF8F5] text-[#334155] border-[#D8D1C4] hover:border-[#0F1E2E]'
              }`}
            >
              عرض كل الصفوف ({sheetStudents.length} طالب)
            </button>
            {activeSheetTeacher && (
              <button
                type="button"
                onClick={() => setShowGradeCustomizer((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] hover:border-[#0B3B32] text-[#0F1E2E] text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#8A641E]" />
                <span>تخصيص صفوفي</span>
              </button>
            )}
            {allowAddStudent && (
              <button
                type="button"
                onClick={() => {
                  if (activeSheetTeacher && !hasConfiguredGrades) {
                    goToNextRequiredStep(false);
                  } else {
                    openInlineGroupCreator(targetGradeForSetup, null, false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-xl hover:opacity-95 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#F5D08A]" />
                <span>+ إضافة مجموعة في {targetGradeForSetup}</span>
              </button>
            )}
          </div>
        </div>

        {(showGradeCustomizer || (allowAddStudent && activeSheetTeacher && !hasConfiguredGrades)) && activeSheetTeacher && (
          <div className="p-4 bg-[#FAF8F5] border-2 border-[#9E7221]/50 rounded-xl space-y-3">
            {gradeSetupNotice && (
              <div className="p-2.5 rounded-lg bg-[#FAF5EB] border border-[#9E7221]/50 text-xs font-bold text-[#8A641E]">
                {gradeSetupNotice}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#0F1E2E]">
                ١) حدّد الصفوف الدراسية التي تدرّسها لتظهر في شيتك:
              </p>
              {savingGrades && <span className="text-[11px] text-[#8A641E]">جاري الحفظ...</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              {GRADE_LEVELS.map((g) => {
                const selectedSet = activeSheetTeacher.activeGrades || [];
                const isChecked = selectedSet.includes(g);
                return (
                  <label
                    key={g}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      isChecked
                        ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                        : 'bg-white border-[#D8D1C4] text-[#4A5568] hover:border-[#0B3B32]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={savingGrades}
                      onChange={() => void handleToggleTeacherGrade(g)}
                      className="accent-[#F5D08A] w-3.5 h-3.5"
                    />
                    <span>{g}</span>
                  </label>
                );
              })}
            </div>
            {hasConfiguredGrades && (
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#E5E0D5]">
                <button
                  type="button"
                  onClick={() => {
                    setShowGradeCustomizer(false);
                    setGradeSetupNotice(null);
                  }}
                  className="px-3 py-1.5 border border-[#D8D1C4] text-xs font-semibold rounded-lg bg-white cursor-pointer"
                >
                  إغلاق
                </button>
                {allowAddStudent && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowGradeCustomizer(false);
                      setGradeSetupNotice(null);
                      const firstGrade = activeSheetTeacher.activeGrades![0];
                      setGradeFilter(firstGrade);
                      const firstGradeGroups = sheetGroups.filter((grp) => grp.gradeLevel === firstGrade);
                      if (firstGradeGroups.length === 0) {
                        openInlineGroupCreator(
                          firstGrade,
                          `ممتاز! الآن أضف أول مجموعة داخل «${firstGrade}» وحدّد مصروفاتها وأيام عملها.`,
                          pendingResumeAddStudent
                        );
                      } else if (pendingResumeAddStudent) {
                        openAddForSpecificGroup(firstGradeGroups[0]);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#0B3B32] text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <span>متابعة لإضافة المجموعات داخل الصفوف</span>
                    <ArrowLeft className="w-3.5 h-3.5 text-[#F5D08A]" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Inline Group Setup Panel inside StudentManager */}
        {showInlineGroupPanel && (
          <InlineGroupSetupPanel
            teacherId={
              scopedTeacher?.id ||
              activeSheetTeacher?.id ||
              teacherProfiles[0]?.id ||
              ''
            }
            teacherProfiles={teacherProfiles}
            availableGrades={visibleGradeTabs}
            initialGrade={inlineGroupGrade || targetGradeForSetup}
            editingGroup={editingInlineGroup}
            ownerId={ownerId}
            auditActor={auditActor}
            promptBanner={groupSetupPrompt}
            onCancel={() => {
              setShowInlineGroupPanel(false);
              setEditingInlineGroup(null);
              setGroupSetupPrompt(null);
              setPendingResumeAddStudent(false);
            }}
            onSaved={(savedGroup) => {
              setShowInlineGroupPanel(false);
              setEditingInlineGroup(null);
              setGroupSetupPrompt(null);
              setGradeFilter(savedGroup.gradeLevel);
              setSheetNotice(
                `تم حفظ مجموعة «${savedGroup.title}» (${savedGroup.gradeLevel} · ${computeGroupTotalFee(savedGroup)} ج.م) ومواعيدها بنجاح.`
              );
              if (pendingResumeAddStudent && allowAddStudent) {
                setPendingResumeAddStudent(false);
                openAddForSpecificGroup(savedGroup);
              }
            }}
          />
        )}

        {/* Large Spacious Grade Cards with Student Count + Groups Count */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {gradeMonthlyCards.map((card) => {
            const active = gradeFilter === card.grade;
            return (
              <button
                key={card.grade}
                type="button"
                onClick={() => setGradeFilter(card.grade)}
                className={`text-right p-4 rounded-2xl border transition-all cursor-pointer space-y-2.5 ${
                  active
                    ? 'bg-[#0B3B32] text-white border-[#0B3B32] shadow-sm'
                    : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#E5E0D5] hover:border-[#9E7221]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p
                      className={`text-xs font-semibold ${
                        active ? 'text-[#F5D08A]' : 'text-[#8A641E]'
                      }`}
                    >
                      السنة / الصف الدراسي
                    </p>
                    <h4 className="font-display text-base font-bold mt-0.5">{card.grade}</h4>
                    <p
                      className={`text-[11px] font-semibold mt-1 inline-flex items-center gap-1 ${
                        active ? 'text-white/85' : 'text-[#4A5568]'
                      }`}
                    >
                      <Layers className="w-3 h-3" />
                      <span>
                        {card.groupsCount > 0
                          ? `${card.groupsCount} مجموعة مضافة`
                          : 'بدون مجموعات بعد'}
                      </span>
                    </p>
                  </div>
                  <div className="text-left">
                    <p
                      className={`font-display text-2xl font-extrabold tabular-nums leading-none ${
                        active ? 'text-white' : 'text-[#0B3B32]'
                      }`}
                    >
                      {card.studentCount}
                    </p>
                    <p
                      className={`text-[10px] font-semibold mt-0.5 ${
                        active ? 'text-white/80' : 'text-[#64748B]'
                      }`}
                    >
                      طالب
                    </p>
                  </div>
                </div>

                <div
                  className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums ${
                    active
                      ? 'border-white/15 text-white/90'
                      : 'border-[#E5E0D5] text-[#4A5568]'
                  }`}
                >
                  <span>حصص {selectedMonthName}: {card.sessionsCount}</span>
                  <span>
                    حضور: {card.avgAttendance !== null ? `${card.avgAttendance}%` : '—'}
                  </span>
                  <span
                    className={
                      card.absentCount > 0
                        ? active
                          ? 'text-[#F5D08A] font-bold'
                          : 'text-[#B91C1C] font-bold'
                        : ''
                    }
                  >
                    غياب: {card.absentCount}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Groups inside Selected Grade (Fees + Days + Quick Add Student) */}
        {(gradeFilter !== 'الكل' || sheetGroups.length > 0) && (
          <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#0B3B32]" />
                <h4 className="text-sm font-bold text-[#0F1E2E]">
                  {gradeFilter === 'الكل'
                    ? `المجموعات المضافة (${sheetGroups.length})`
                    : `مجموعات صف ${gradeFilter} (${groupsInTargetGrade.length})`}
                </h4>
              </div>
              {allowAddStudent && (
                <button
                  type="button"
                  onClick={() => openInlineGroupCreator(targetGradeForSetup, null, false)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#0B3B32] text-[#0B3B32] text-xs font-bold rounded-lg hover:bg-[#0B3B32] hover:text-white transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ إضافة مجموعة في {targetGradeForSetup}</span>
                </button>
              )}
            </div>

            {(gradeFilter === 'الكل' ? sheetGroups : groupsInTargetGrade).length === 0 ? (
              <div className="bg-white border border-dashed border-[#9E7221]/60 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-[#8A641E] font-semibold">
                  لا توجد مجموعات داخل «{targetGradeForSetup}» بعد — أضف المجموعة الآن وحدّد مصروفاتها وأيامها ليتم تعيينها تلقائياً لكل طالب جديد.
                </p>
                {allowAddStudent && (
                  <button
                    type="button"
                    onClick={() =>
                      openInlineGroupCreator(
                        targetGradeForSetup,
                        `أضف مجموعة لصف «${targetGradeForSetup}» وحدّد مصروفاتها وأيام عملها.`,
                        false
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-xl shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#F5D08A]" />
                    <span>إضافة أول مجموعة الآن</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {(gradeFilter === 'الكل' ? sheetGroups : groupsInTargetGrade).map((grp) => {
                  const totalFee = computeGroupTotalFee(grp);
                  const slotsText =
                    grp.scheduleDays && grp.scheduleDays.length > 0
                      ? grp.scheduleDays.map((s) => `${s.day} ${s.timeSlot}`).join(' · ')
                      : `${grp.dayOfWeek} ${grp.timeSlot}`;
                  const grpStudentsCount = sheetStudents.filter(
                    (st) => st.primaryGroupId === grp.id || (st.gradeLevel === grp.gradeLevel && st.groupName === grp.title)
                  ).length;
                  return (
                    <div
                      key={grp.id}
                      className="bg-white border border-[#E5E0D5] rounded-xl p-3.5 space-y-2.5 flex flex-col justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[10px] font-bold text-[#8A641E]">
                              {grp.gradeLevel}
                            </span>
                            <h5 className="text-sm font-bold text-[#0F1E2E]">{grp.title}</h5>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52] font-mono text-xs font-bold tabular-nums shrink-0">
                            {totalFee > 0 ? `${totalFee} ج.م` : 'مجانية'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#4A5568] flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-[#0B3B32] shrink-0" />
                          <span>{slotsText}</span>
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          عدد طلاب المجموعة: <strong className="font-mono text-[#0F1E2E]">{grpStudentsCount}</strong>
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E5E0D5]">
                        {onOpenAttendanceSheet ? (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenAttendanceSheet(
                                scopedTeacher?.id ||
                                  (effectiveSheetTeacherId !== 'all'
                                    ? effectiveSheetTeacherId
                                    : teacherProfiles[0]?.id || ''),
                                grp.gradeLevel,
                                selectedMonthPrefix
                              )
                            }
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#0B3B32] text-white text-[11px] font-bold rounded-lg hover:opacity-95 cursor-pointer"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5 text-[#F5D08A]" />
                            <span>+ حصة / غياب</span>
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>

                      {allowAddStudent && (
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E5E0D5]">
                          <button
                            type="button"
                            onClick={() => openAddForSpecificGroup(grp)}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 bg-[#0D6E52] text-white text-[11px] font-bold rounded-lg hover:bg-[#0B5942] cursor-pointer"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>+ إضافة طالب هنا</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingInlineGroup(grp);
                              setInlineGroupGrade(grp.gradeLevel);
                              setGroupSetupPrompt(null);
                              setPendingResumeAddStudent(false);
                              setShowInlineGroupPanel(true);
                              scrollToPanelById('inline-group-panel');
                            }}
                            className="px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-[11px] font-semibold rounded-lg hover:border-[#0B3B32] cursor-pointer"
                          >
                            تعديل
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Selected Grade + Month Summary KPI Bar */}
        <div className="grid grid-cols-2 lg:grid-cols-5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-[#E5E0D5]">
          <div className="p-3.5">
            <p className="text-[11px] text-[#64748B]">
              عدد طلاب {gradeFilter === 'الكل' ? 'كل الصفوف' : gradeFilter}
            </p>
            <p className="font-display text-xl font-bold text-[#0F1E2E] tabular-nums mt-0.5">
              {selectedMonthAggregate.enrolledCount}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] text-[#64748B]">حصص واختبارات {selectedMonthName}</p>
            <p className="font-mono text-xl font-bold text-[#0B3B32] tabular-nums mt-0.5">
              {selectedMonthAggregate.sessionsInMonth}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] text-[#64748B]">نسبة الحضور بالشهر</p>
            <p className="font-mono text-xl font-bold text-[#0D6E52] tabular-nums mt-0.5">
              {selectedMonthAggregate.avgAttendance !== null
                ? `${selectedMonthAggregate.avgAttendance}%`
                : '—'}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] text-[#64748B]">حالات الغياب ({selectedMonthName})</p>
            <div className="flex items-center justify-between gap-2 mt-0.5">
              <span
                className={`font-mono text-xl font-bold tabular-nums ${
                  selectedMonthAggregate.totalAbsentCount > 0 ? 'text-[#B91C1C]' : 'text-[#0F1E2E]'
                }`}
              >
                {selectedMonthAggregate.totalAbsentCount}
              </span>
              {onOpenAbsenceAlerts && selectedMonthAggregate.totalAbsentCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenAbsenceAlerts}
                  className="inline-flex items-center gap-1 px-2 py-1 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-[10px] font-bold rounded-lg hover:bg-[#FEE2E2] cursor-pointer"
                >
                  <BellRing className="w-3 h-3" />
                  <span>تنبيهات الغياب</span>
                </button>
              )}
            </div>
          </div>
          <div className="p-3.5">
            <p className="text-[11px] text-[#64748B]">مصاريف {selectedMonthName} المحصلة</p>
            <p className="font-mono text-lg font-bold text-[#0D6E52] tabular-nums mt-0.5">
              {selectedMonthAggregate.monthlyCollected.toLocaleString('en-US')} ج.م
            </p>
          </div>
        </div>
      </div>

      {/* Pending Portal Registrations Bar for This Sheet */}
      {pendingRegistrationsForSheet.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[#FAF5EB] border border-[#9E7221]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-[#0F1E2E]">
            <strong className="text-[#8A641E]">
              يوجد {pendingRegistrationsForSheet.length} تسجيل جديد عبر البوابة
            </strong>{' '}
            <span>
              {activeSheetTeacher
                ? `خاص بشيت ${activeSheetTeacher.name} بانتظار الترحيل.`
                : 'بانتظار الترحيل لشيتات المعلمين.'}
            </span>
          </div>
          <button
            type="button"
            disabled={syncingSheet}
            onClick={handleSyncSheetRegistrations}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingSheet ? 'animate-spin' : ''}`} />
            <span>{syncingSheet ? 'جاري الترحيل...' : 'ترحيل إلى الشيت الآن'}</span>
          </button>
        </div>
      )}

      {sheetNotice && (
        <div className="p-3 rounded-xl bg-[#ECFDF5] border border-[#10B981]/30 flex items-center justify-between gap-3 text-xs text-[#065F46]">
          <span className="font-semibold">{sheetNotice}</span>
          <button type="button" onClick={() => setSheetNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {welcomeCard && (
        <div className="p-3 rounded-xl bg-white border border-[#B9DBD1] space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-bold text-[#0B3B32]">
              رسالة ترحيب جاهزة لولي الأمر — {welcomeCard.name} (كود {welcomeCard.code})
            </span>
            <button type="button" onClick={() => setWelcomeCard(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="rounded-lg bg-[#FAF8F5] border border-[#E5E0D5] px-3 py-2 text-[11px] leading-6 whitespace-pre-wrap">
            {welcomeCard.text}
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={`https://wa.me/${welcomeCard.phone ? (welcomeCard.phone.startsWith('20') ? welcomeCard.phone : welcomeCard.phone.replace(/^0/, '20')) : ''}?text=${encodeURIComponent(welcomeCard.text)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3B32] px-3 py-1.5 text-xs font-bold text-white"
            >
              إرسال الترحيب على واتساب
            </a>
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(welcomeCard.text)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3B32] px-3 py-1.5 text-xs font-bold text-[#0B3B32]"
            >
              نسخ الرسالة
            </button>
          </div>
        </div>
      )}

      {/* Add / Edit Student Form Panel */}
      {showForm && (
        <form
          id="add-student-form-panel"
          onSubmit={handleSaveStudent}
          className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-[#E5E0D5] pb-4">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              {editingId ? 'تعديل بيانات الطالب' : 'تسجيل طالب جديد في شيت المعلم'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {!scopedTeacher && !editingId && (
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  شيت المعلم المخصص *
                </label>
                <select
                  value={form.sheetTeacherId}
                  onChange={(e) => {
                    const tid = e.target.value;
                    const t = teacherProfiles.find((tp) => tp.id === tid);
                    const gradeGroups = groups.filter(
                      (g) =>
                        g.isActive !== false &&
                        (!tid || g.teacherId === tid) &&
                        g.gradeLevel === form.gradeLevel
                    );
                    const firstGrp = gradeGroups[0];
                    const hasFirstFee =
                      typeof firstGrp?.monthlyFee === 'number' ||
                      (firstGrp?.extraFeeItems && firstGrp.extraFeeItems.length > 0);
                    const autoFee = hasFirstFee
                      ? computeGroupTotalFee(firstGrp)
                      : typeof t?.gradeFees?.[form.gradeLevel] === 'number'
                      ? t.gradeFees[form.gradeLevel]
                      : 0;
                    setForm({
                      ...form,
                      sheetTeacherId: tid,
                      primaryGroupId: firstGrp?.id || '',
                      groupName: firstGrp?.title || (t ? `مادة ${t.subject}` : ''),
                      tuitionAmountDue: autoFee,
                    });
                  }}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold"
                >
                  {teacherProfiles.map((tp) => (
                    <option key={tp.id} value={tp.id}>
                      {tp.name} ({tp.subject})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                اسم الطالب رباعي *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.fullNameMax}
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="مثال: أحمد محمد محمود"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                كود الطالب الرقمي (&gt; 100) *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.studentCodeMax}
                value={form.studentCode}
                onChange={(e) => setForm({ ...form, studentCode: e.target.value })}
                placeholder="101"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                ١) الصف الدراسي *
              </label>
              <select
                required
                value={form.gradeLevel}
                onChange={(e) => {
                  const nextGrade = e.target.value;
                  const tid =
                    scopedTeacher?.id ||
                    form.sheetTeacherId ||
                    (effectiveSheetTeacherId !== 'all' ? effectiveSheetTeacherId : '');
                  const teacherObj = teacherProfiles.find((tp) => tp.id === tid);
                  const gradeGroups = groups.filter(
                    (g) =>
                      g.isActive !== false &&
                      (!tid || g.teacherId === tid) &&
                      g.gradeLevel === nextGrade
                  );
                  const firstGrp = gradeGroups[0];
                  const hasFirstFee =
                    typeof firstGrp?.monthlyFee === 'number' ||
                    (firstGrp?.extraFeeItems && firstGrp.extraFeeItems.length > 0);
                  const autoFee = hasFirstFee
                    ? computeGroupTotalFee(firstGrp)
                    : typeof teacherObj?.gradeFees?.[nextGrade] === 'number'
                    ? teacherObj.gradeFees[nextGrade]
                    : 0;
                  setForm({
                    ...form,
                    gradeLevel: nextGrade,
                    primaryGroupId: firstGrp?.id || '',
                    groupName: firstGrp?.title || (teacherObj ? `مادة ${teacherObj.subject}` : ''),
                    tuitionAmountDue: autoFee,
                  });
                }}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-bold"
              >
                {!GRADE_LEVELS.includes(form.gradeLevel as (typeof GRADE_LEVELS)[number]) &&
                  form.gradeLevel && (
                    <option value={form.gradeLevel}>{form.gradeLevel}</option>
                  )}
                {Array.from(new Set([...visibleGradeTabs, ...GRADE_LEVELS])).map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                ٢) المجموعة داخل {form.gradeLevel} *
              </label>
              {groupsForSelectedGrade.length > 0 ? (
                <select
                  required
                  value={form.primaryGroupId || ''}
                  onChange={(e) => {
                    const gid = e.target.value;
                    const chosen = groupsForSelectedGrade.find((g) => g.id === gid);
                    const tid =
                      scopedTeacher?.id ||
                      form.sheetTeacherId ||
                      (effectiveSheetTeacherId !== 'all' ? effectiveSheetTeacherId : '');
                    const teacherObj = teacherProfiles.find((tp) => tp.id === tid);
                    const hasChosenFee =
                      typeof chosen?.monthlyFee === 'number' ||
                      (chosen?.extraFeeItems && chosen.extraFeeItems.length > 0);
                    const autoFee = hasChosenFee
                      ? computeGroupTotalFee(chosen)
                      : typeof teacherObj?.gradeFees?.[form.gradeLevel] === 'number'
                      ? teacherObj.gradeFees[form.gradeLevel]
                      : form.tuitionAmountDue;
                    setForm({
                      ...form,
                      primaryGroupId: gid,
                      groupName: chosen?.title || '',
                      tuitionAmountDue: autoFee,
                    });
                  }}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#0B3B32]/40 rounded-lg text-sm font-bold text-[#0F1E2E]"
                >
                  {!form.primaryGroupId && <option value="">اختر المجموعة...</option>}
                  {groupsForSelectedGrade.map((g) => {
                    const slotsTxt =
                      g.scheduleDays && g.scheduleDays.length > 0
                        ? g.scheduleDays.map((s) => `${s.day} ${s.timeSlot}`).join(' + ')
                        : `${g.dayOfWeek} ${g.timeSlot}`;
                    const gTotalFee = computeGroupTotalFee(g);
                    return (
                      <option key={g.id} value={g.id}>
                        {g.title} ({slotsTxt})
                        {gTotalFee > 0 ? ` — ${gTotalFee} ج.م` : ''}
                      </option>
                    );
                  })}
                </select>
              ) : (
                <div className="space-y-2">
                  <div className="p-2.5 rounded-lg bg-[#FAF5EB] border border-[#9E7221]/50 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#8A641E]">
                      لا توجد مجموعات مضافة لصف «{form.gradeLevel}» بعد.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openInlineGroupCreator(
                          form.gradeLevel,
                          `أضف مجموعة لصف «${form.gradeLevel}» بمصروفاتها وأيامها — وسنعيدك فوراً لاستكمال إضافة الطالب.`,
                          !editingId
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0B3B32] text-white text-[11px] font-bold rounded-lg cursor-pointer"
                    >
                      <Plus className="w-3 h-3 text-[#F5D08A]" />
                      <span>أضف مجموعة لهذا الصف الآن</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.groupNameMax}
                    value={form.groupName}
                    onChange={(e) =>
                      setForm({ ...form, primaryGroupId: '', groupName: e.target.value })
                    }
                    placeholder="أو اكتب اسم المجموعة يدوياً..."
                    className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                رقم تليفون الطالب
              </label>
              <input
                type="tel"
                maxLength={FIELD_LIMITS.parentPhoneMax}
                value={form.studentPhone}
                onChange={(e) => setForm({ ...form, studentPhone: e.target.value })}
                placeholder="010xxxxxxxx"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                اسم ولي الأمر
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.parentNameMax}
                value={form.parentName}
                onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                placeholder="اسم ولي الأمر"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                هاتف ولي الأمر (للواتساب)
              </label>
              <input
                type="tel"
                maxLength={FIELD_LIMITS.parentPhoneMax}
                value={form.parentPhone}
                onChange={(e) => setForm({ ...form, parentPhone: e.target.value })}
                placeholder="010xxxxxxxx"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                الحالة الأكاديمية
              </label>
              <select
                value={form.academicStatus}
                onChange={(e) =>
                  setForm({ ...form, academicStatus: e.target.value as AcademicStatus })
                }
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                <option value="">لم يُقيَّم بعد (يُحدَّد لاحقًا)</option>
                {ACADEMIC_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            {/* حالة الانقطاع تخص طالباً مسجلاً بالفعل، فلا تظهر في نموذج التسجيل الجديد */}
            {editingId && (
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  الحالة في السنتر
                </label>
                <select
                  value={form.enrollmentState}
                  onChange={(e) =>
                    setForm({ ...form, enrollmentState: e.target.value as 'active' | 'left' })
                  }
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="active">مستمر في السنتر</option>
                  <option value="left">منقطع (انتقل إلى أولياء الأمور السابقين)</option>
                </select>
              </div>
            )}

            {/* المصاريف تُسجَّل من شيت الطالب/الخزنة، لا من نموذج التسجيل */}
            {editingId && (
            <>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                حالة المصاريف
              </label>
              <select
                value={form.tuitionStatus}
                onChange={(e) =>
                  setForm({ ...form, tuitionStatus: e.target.value as TuitionStatus })
                }
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {TUITION_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  المطلوب (تلقائي حسب الصف/المجموعة)
                </label>
                {editingId ? (
                  <input
                    type="number"
                    min={0}
                    value={form.tuitionAmountDue}
                    onChange={(e) => setForm({ ...form, tuitionAmountDue: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
                  />
                ) : (
                  <div className="w-full px-3 py-2 bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-lg text-sm font-mono font-bold text-[#0B3B32] tabular-nums">
                    {form.tuitionAmountDue > 0 ? `${form.tuitionAmountDue} ج.م` : '0 ج.م (لم يُحدد)'}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  المدفوع (ج.م)
                </label>
                <div className="w-full px-3 py-2 bg-[#F1EFEA] border border-[#D8D1C4] rounded-lg text-[11px] leading-5 text-[#64748B]">
                  لا يتم تحصيل أي مبلغ عند التسجيل. يُسجَّل المستحق فقط، ويُدفع لاحقًا من شيت الطالب.
                </div>
              </div>
            </div>
            </>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {editingId && (
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                ملاحظة الحضور والالتزام
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.attendanceNoteMax}
                value={form.attendanceNote}
                onChange={(e) => setForm({ ...form, attendanceNote: e.target.value })}
                placeholder="مثال: منتظم في الحضور، غاب حصة الثلاثاء"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                ملاحظات المعلم
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.generalNoteMax}
                value={form.generalNote}
                onChange={(e) => setForm({ ...form, generalNote: e.target.value })}
                placeholder="ملاحظات إضافية عن مستوى الطالب..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>
          </div>

          {(() => {
            const chosenGrp = groupsForSelectedGrade.find((g) => g.id === form.primaryGroupId);
            if (!chosenGrp) return null;
            const grpSlots =
              chosenGrp.scheduleDays && chosenGrp.scheduleDays.length > 0
                ? chosenGrp.scheduleDays.map((s) => `${s.day} (${s.timeSlot})`).join(' · ')
                : `${chosenGrp.dayOfWeek} (${chosenGrp.timeSlot})`;
            const baseFee = Number(chosenGrp.monthlyFee) || 0;
            const extras = Array.isArray(chosenGrp.extraFeeItems) ? chosenGrp.extraFeeItems : [];
            const totalFee = computeGroupTotalFee(chosenGrp);
            return (
              <div className="bg-[#FAF8F5] border border-[#0B3B32]/25 rounded-xl p-3.5 space-y-2">
                <p className="text-xs font-extrabold text-[#0B3B32]">
                  ما سيتم تحديده تلقائياً للطالب عند الحفظ:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="bg-white border border-[#E5E0D5] rounded-lg px-3 py-2">
                    <span className="text-[10px] text-[#64748B] block">الصف والمجموعة</span>
                    <strong className="text-[#0F1E2E]">
                      {chosenGrp.gradeLevel} — {chosenGrp.title}
                    </strong>
                  </div>
                  <div className="bg-white border border-[#E5E0D5] rounded-lg px-3 py-2">
                    <span className="text-[10px] text-[#64748B] block">الأيام والمواعيد</span>
                    <strong className="text-[#0F1E2E]">{grpSlots}</strong>
                  </div>
                  <div className="bg-white border border-[#E5E0D5] rounded-lg px-3 py-2">
                    <span className="text-[10px] text-[#64748B] block">المصروفات المحددة</span>
                    <strong className="font-mono text-[#0D6E52] tabular-nums">
                      {totalFee} ج.م
                    </strong>
                    {extras.length > 0 && (
                      <span className="text-[10px] text-[#64748B] block">
                        ({baseFee} أساسي + {extras.map((ex) => `${ex.name} ${ex.amount}`).join(' + ')})
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Welcome Notice: generated automatically on first attendance */}
          <div className="bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl p-3.5 flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-[#0D6E52] shrink-0 mt-0.5" />
            <p className="text-xs text-[#065F46] leading-relaxed">
              تُجهّز رسالة الترحيب لولي الأمر تلقائياً من قالب الترحيب القابل للتعديل داخل شاشة «التنبيهات» فور تسجيل أول حضور فعلي للطالب في أي حصة (بحالة «جديد» دون إرسال تلقائي).
            </p>
          </div>

          {saveError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#B91C1C]">
              {saveError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 border border-[#D8D1C4] text-[#4A5568] text-sm font-medium rounded-lg hover:bg-[#FAF8F5] cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : editingId ? 'حفظ التعديلات' : 'حفظ الطالب'}
            </button>
          </div>
        </form>
      )}

      {/* STEP 3: Selected Month & Grade View Switcher + Actions */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-lg bg-[#0D6E52] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
            3
          </span>
          <div>
            <h3 className="font-display text-base font-bold text-[#0F1E2E]">
              ملف {gradeFilter === 'الكل' ? 'جميع السنوات الدراسية' : gradeFilter} — شهر {selectedMonthName}
            </h3>
            <p className="text-xs text-[#64748B]">
              بدّل بسهولة بين إحصائيات الشهر لكل طالب وقائمة الطلاب الكاملة مع البحث السريع.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setYearSectionTab('months')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              yearSectionTab === 'months'
                ? 'bg-[#0B3B32] text-white'
                : 'bg-[#FAF8F5] text-[#334155] border border-[#D8D1C4] hover:border-[#0B3B32]'
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>إحصائيات شهر {selectedMonthName} ({activeGradeStudents.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setYearSectionTab('leaderboard')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              yearSectionTab === 'leaderboard'
                ? 'bg-[#0F1E2E] text-white'
                : 'bg-[#FAF8F5] text-[#334155] border border-[#D8D1C4] hover:border-[#0F1E2E]'
            }`}
          >
            <Award className="w-4 h-4 text-[#D4AF37]" />
            <span>لوحة الترتيب والجوائز</span>
          </button>
          <button
            type="button"
            onClick={() => setYearSectionTab('roster')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              yearSectionTab === 'roster'
                ? 'bg-[#9E7221] text-white'
                : 'bg-[#FAF8F5] text-[#334155] border border-[#D8D1C4] hover:border-[#9E7221]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>ملف الطلاب والبحث ({activeGradeStudents.length})</span>
          </button>
        </div>
      </div>

      {yearSectionTab === 'leaderboard' ? (
        <GroupLeaderboardPanel
          students={activeGradeStudents}
          groups={groups}
          sessions={sessions}
          records={records}
          enrollmentCards={enrollmentCards}
          registrations={registrations}
          studentLinks={studentLinks}
          scopedTeacher={scopedTeacher}
          activeSheetTeacherId={effectiveSheetTeacherId}
          gradeFilter={gradeFilter}
          methodology={methodology}
          selectedMonthPrefix={selectedMonthPrefix}
          selectedMonthName={selectedMonthName}
          selectedMonthTargetYear={selectedMonthTargetYear}
          auditActor={auditActor}
          ownerId={ownerId}
          awardTemplate={activeTemplates?.awardTemplate}
          teacherName={activeSheetTeacher?.name || scopedTeacher?.name}
          onOpenStudentProfile={(studentId) => {
            setYearSectionTab('roster');
            setDossierTab('profile');
            setSelectedStudentId(studentId);
          }}
        />
      ) : yearSectionTab === 'months' ? (
        <div className="space-y-4">
          {/* Month Filter + Export + Quick Session Launch */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-1 flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#64748B] absolute right-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={monthSearch}
                  onChange={(e) => setMonthSearch(e.target.value)}
                  placeholder={`ابحث عن طالب بالكود أو الاسم داخل شهر ${selectedMonthName}...`}
                  className="w-full pr-10 pl-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>
              <select
                value={riskStatusFilter}
                onChange={(e) => setRiskStatusFilter(e.target.value as 'الكل' | StudentRiskStatus)}
                className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold text-[#0F1E2E]"
              >
                <option value="الكل">كل حالات المتابعة</option>
                {STUDENT_RISK_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    الحالة: {st}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenAttendanceSheet && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenAttendanceSheet(
                      scopedTeacher?.id ||
                        (effectiveSheetTeacherId !== 'all'
                          ? effectiveSheetTeacherId
                          : teacherProfiles[0]?.id || ''),
                      gradeFilter !== 'الكل' ? gradeFilter : visibleGradeTabs[0] || GRADE_LEVELS[3],
                      selectedMonthPrefix
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-[#F5D08A]" />
                  <span>+ إضافة حصة / امتحان في {selectedMonthName}</span>
                </button>
              )}
              <TableExportActions
                filename={`monthly_stats_${selectedMonthPrefix}`}
                headers={[
                  'الكود',
                  'اسم الطالب',
                  'الصف الدراسي',
                  'المجموعة',
                  'الحالة',
                  'الشهر',
                  'عدد الحصص',
                  'حاضر',
                  'معتذر',
                  'غائب',
                  'نسبة الحضور %',
                  'عدد الامتحانات',
                  'متوسط الامتحانات %',
                  'نسبة الواجب %',
                  'نسبة التسميع %',
                  'نسبة النشاط %',
                  'المدفوع بالشهر (ج.م)',
                  'المستوى العام للشهر %',
                ]}
                rows={monthTabFilteredStudents.map((st) => {
                  const mm = monthlyMetricsByStudentId.get(st.id);
                  return [
                    `#${st.studentCode}`,
                    st.fullName,
                    st.gradeLevel,
                    st.groupName,
                    analysisEvalByStudentId.get(st.id)?.status || 'مستقر',
                    `${selectedMonthName} ${selectedMonthTargetYear}`,
                    mm?.totalSessions ?? 0,
                    mm?.attendedCount ?? 0,
                    mm?.excusedCount ?? 0,
                    mm?.absentCount ?? 0,
                    mm?.attendancePercent ?? '—',
                    mm?.examCount ?? 0,
                    mm?.examAvgPercent ?? '—',
                    mm?.homeworkPercent ?? '—',
                    mm?.recitationPercent ?? '—',
                    mm?.activityPercent ?? '—',
                    mm?.monthlyPaidAmount ?? 0,
                    mm?.overallLevelPercent ?? '—',
                  ];
                })}
              />
            </div>
          </div>

          {/* Automatic Monthly Parent Reports Status & Sync Panel */}
          <div className="bg-[#FAF5EB] border border-[#9E7221]/35 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <BellRing className="w-4 h-4 text-[#9E7221]" />
                <h4 className="font-display text-sm font-bold text-[#0F1E2E]">
                  التقارير الشهرية التلقائية لشهر {selectedMonthName} {selectedMonthTargetYear}
                </h4>
              </div>
              <p className="text-xs text-[#4A5568] tabular-nums">
                طلاب لديهم نشاط بالشهر: <strong className="text-[#0F1E2E]">{activeMonthlyReportItems.length}</strong>{' '}
                · مدرجة بالتنبيهات: <strong className="text-[#0D6E52]">{queuedMonthlyCount}</strong>{' '}
                · بانتظار الإدراج: <strong className="text-[#9E7221]">{pendingQueueMonthlyItems.length}</strong>
              </p>
              {monthlyReportNotice && (
                <p className="text-xs font-semibold text-[#0D6E52]">{monthlyReportNotice}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <label className="inline-flex items-center gap-2 px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-semibold text-[#0F1E2E] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={autoMonthlyEnabled}
                  onChange={(e) => handleToggleAutoMonthlyReports(e.target.checked)}
                  className="accent-[#0D6E52] w-4 h-4"
                />
                <span>إدراج شهري تلقائي بالتنبيهات</span>
              </label>

              <button
                type="button"
                disabled={syncingMonthlyReports || activeMonthlyReportItems.length === 0}
                onClick={() => void handleManualSyncMonthlyReports()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingMonthlyReports ? 'animate-spin' : ''}`} />
                <span>
                  {syncingMonthlyReports
                    ? 'جاري تحديث التقارير...'
                    : `تحديث وإدراج تقارير الشهر (${activeMonthlyReportItems.length})`}
                </span>
              </button>
            </div>
          </div>

          {/* Every Student Monthly Statistics Table */}
          {monthTabFilteredStudents.length === 0 ? (
            <div className="bg-white border border-[#E5E0D5] rounded-xl p-12 text-center space-y-3">
              <Users className="w-9 h-9 text-[#9E7221] mx-auto" />
              <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                لا يوجد طلاب مشتركين في هذا الملف بعد
              </h3>
              <p className="text-sm text-[#64748B]">
                {allowAddStudent
                  ? 'سجّل طالباً جديداً ليظهر فوراً في ملف السنة الدراسية وفي كل شهر بإحصائياته الكاملة.'
                  : 'سيظهر طلاب هذا الملف هنا تلقائياً فور قيام المعلم بتسجيل طلابه من حسابه.'}
              </p>
              {allowAddStudent && (
                <button
                  type="button"
                  onClick={openAdd}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0D6E52] text-white text-xs font-bold rounded-lg hover:bg-[#0B5942] cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>تسجيل طالب جديد الآن</span>
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E5E0D5] bg-[#FAF8F5] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0F1E2E]">
                  إحصائيات شهر {selectedMonthName} {selectedMonthTargetYear} ({monthTabFilteredStudents.length} طالب)
                </span>
                <span className="text-[11px] text-[#64748B]">
                  اضغط على «التقرير الرقمي» لمعاينة بطاقة الطالب لشهر {selectedMonthName}
                </span>
              </div>
              {/* Phone view: one card per student. The table below stays for desktop. */}
              <div className="md:hidden divide-y divide-[#E5E0D5]">
                {monthTabFilteredStudents.map((st) => {
                  const mm = monthlyMetricsByStudentId.get(st.id);
                  const monthlyDue = Math.max(0, Number(st.tuitionAmountDue) || 0);
                  const monthlyPaid = mm?.monthlyPaidAmount ?? 0;
                  const remaining = Math.max(0, monthlyDue - monthlyPaid);
                  const attendancePct = mm?.attendancePercent ?? null;
                  const lastSession = lastSessionDateByStudentId.get(st.id) || '';
                  const isPayingThisCard = payingStudentId === st.id;
                  return (
                    <div key={`m-${st.id}`} className="p-3 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-[#0F1E2E] truncate">{st.fullName}</p>
                          <p className="text-[11px] text-[#64748B] mt-0.5">
                            {[st.gradeLevel, st.groupName].filter(Boolean).join(' · ') || 'بدون صف'}
                          </p>
                        </div>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#F3F0EA] text-[#8A641E] shrink-0">
                          #{st.studentCode}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-lg bg-[#FAF8F5] border border-[#E5E0D5] px-2 py-1.5 text-center">
                          <p className="text-[10px] text-[#64748B]">الحضور</p>
                          <p className="font-mono text-xs font-bold text-[#0F1E2E]">
                            {attendancePct !== null ? `${attendancePct}%` : '—'}
                          </p>
                        </div>
                        <div className="rounded-lg bg-[#FAF8F5] border border-[#E5E0D5] px-2 py-1.5 text-center">
                          <p className="text-[10px] text-[#64748B]">المتبقي</p>
                          <p
                            className={`font-mono text-xs font-bold ${
                              remaining > 0 ? 'text-[#B45309]' : 'text-[#0D6E52]'
                            }`}
                          >
                            {remaining > 0 ? `${remaining} ج.م` : 'مسدد'}
                          </p>
                        </div>
                        <div className="rounded-lg bg-[#FAF8F5] border border-[#E5E0D5] px-2 py-1.5 text-center">
                          <p className="text-[10px] text-[#64748B]">آخر حصة</p>
                          <p className="font-mono text-xs font-bold text-[#0F1E2E]">
                            {lastSession ? lastSession.slice(5) : '—'}
                          </p>
                        </div>
                      </div>

                      {isPayingThisCard ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={1}
                            value={payingAmount}
                            onChange={(e) => setPayingAmount(e.target.value)}
                            placeholder="المبلغ"
                            className="flex-1 px-2 py-2 bg-[#FAF8F5] border border-[#0B3B32] rounded-lg text-xs font-mono"
                          />
                          <button
                            type="button"
                            disabled={savingMonthlyPay}
                            onClick={() => void handleRecordMonthlyPayment(st)}
                            className="px-3 py-2 bg-[#0D6E52] text-white rounded-lg text-xs font-bold cursor-pointer"
                          >
                            {savingMonthlyPay ? '...' : 'حفظ'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPayingStudentId(null);
                              setPayingAmount('');
                            }}
                            className="p-2 text-[#64748B] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPayingStudentId(st.id);
                              setPayingAmount(
                                monthlyDue > monthlyPaid ? String(monthlyDue - monthlyPaid) : '250'
                              );
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52] text-xs font-bold rounded-lg cursor-pointer"
                          >
                            <Wallet className="w-3.5 h-3.5" />
                            سداد الشهر
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReportWorkbenchTarget({
                                student: st,
                                monthName: selectedMonthName,
                                year: selectedMonthTargetYear,
                              })
                            }
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-lg cursor-pointer"
                          >
                            <BarChart3 className="w-3.5 h-3.5 text-[#F5D08A]" />
                            تقرير
                          </button>
                          <button
                            type="button"
                            disabled={qrBusyStudentId === st.id}
                            onClick={() => void handleOpenStudentQrCard(st)}
                            className="inline-flex items-center justify-center px-3 py-2 bg-[#FAF5EB] border border-[#9E7221]/45 text-[#8A641E] text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer"
                            title="تحميل كارت الطالب"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="overflow-x-auto hidden md:block">
                <table className="w-full text-right">
                  <thead>
                    <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                      <th className="py-3 px-3">الكود والطالب</th>
                      <th className="py-3 px-3">الحالة</th>
                      <th className="py-3 px-3">
                        {getCriterionLabel(methodology, 'attendance', 'الحضور')}
                      </th>
                      <th className="py-3 px-3">
                        {getCriterionLabel(methodology, 'exam', 'الامتحانات')}
                      </th>
                      <th className="py-3 px-3">
                        {getCriterionLabel(methodology, 'homework', 'الواجب')}
                      </th>
                      <th className="py-3 px-3">التسميع والنشاط</th>
                      <th className="py-3 px-3">
                        {getCriterionLabel(methodology, 'fees', `مصاريف ${selectedMonthName}`)}
                      </th>
                      <th className="py-3 px-3">المستوى العام %</th>
                      <th className="py-3 px-3">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E0D5] text-xs">
                    {monthTabFilteredStudents.map((st) => {
                      const mm = monthlyMetricsByStudentId.get(st.id);
                      const riskEval = analysisEvalByStudentId.get(st.id);
                      const riskStyle = getRiskStatusStyle(riskEval?.status || 'مستقر');
                      const isAnalyzingRow = analyzingStudentId === st.id;
                      const pct = mm?.overallLevelPercent ?? null;
                      const tier =
                        pct !== null ? getPercentageTierLabel(pct, methodology.thresholds) : null;
                      const monthlyDue = Math.max(0, Number(st.tuitionAmountDue) || 0);
                      const monthlyPaid = mm?.monthlyPaidAmount ?? 0;
                      const isPayingThis = payingStudentId === st.id;

                      const teacherObj =
                        teacherProfiles.find((tp) => tp.id === st.teacherId) || activeSheetTeacher;
                      const shareUrl = st.parentPortalToken
                        ? buildParentPortalUrl(st.parentPortalToken)
                        : buildScorecardShareUrl(
                            st.id,
                            inferTermForMonthLabel(selectedMonthName),
                            selectedMonthName
                          );
                      const useCustomReport =
                        Boolean(activeTemplates?.reportTemplate?.trim()) &&
                        activeTemplates?.reportTemplate?.trim() !==
                          DEFAULT_TEACHER_TEMPLATES.reportTemplate;
                      const waText = useCustomReport
                        ? renderCenterTemplate(activeTemplates?.reportTemplate, {
                            studentName: st.fullName,
                            groupName: st.groupName,
                            teacherName: teacherObj?.name || 'المعلم',
                            date: todayIsoDate(),
                            gradeLevel: st.gradeLevel,
                            attendancePercent: mm?.attendancePercent ?? null,
                            examAvgPercent: mm?.examAvgPercent ?? null,
                            homeworkPercent: mm?.homeworkPercent ?? null,
                            feesStatus: st.tuitionStatus,
                            portalLink: shareUrl,
                            attachmentLink: activeTemplates?.templateAttachments?.reportTemplate || '',
                          })
                        : buildCustomMonthlyParentReportText({
                            student: st,
                            teacher: teacherObj,
                            metrics: mm,
                            monthName: selectedMonthName,
                            targetYear: selectedMonthTargetYear,
                            methodology,
                            shareUrl,
                          });
                      const waHref = buildCenterWhatsAppLink(st.parentPhone || '', waText);

                      return (
                        <tr key={st.id} className="hover:bg-[#FAF8F5]">
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] font-bold text-[#8A641E] bg-[#FAF5EB] px-1.5 py-0.5 rounded tabular-nums">
                                #{st.studentCode}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setYearSectionTab('roster');
                                  setSelectedStudentId(st.id);
                                }}
                                className="font-bold text-[#0F1E2E] hover:text-[#0B3B32] hover:underline cursor-pointer text-right"
                              >
                                {st.fullName}
                              </button>
                            </div>
                            <div className="text-[11px] text-[#64748B] mt-0.5">
                              {st.gradeLevel} · {st.groupName}
                            </div>
                            {(() => {
                              const prediction = predictFinalPercent(mm);
                              const groupAvg = groupComparisonByStudentId.get(st.id);
                              if (!prediction && !groupAvg) return null;
                              return (
                                <div className="mt-1 space-y-0.5 text-[10px] text-[#64748B]">
                                  {prediction && (
                                    <div>
                                      التقدير المتوقع:{' '}
                                      <strong className="text-[#0B3B32] tabular-nums">
                                        {prediction.percent}%
                                      </strong>{' '}
                                      · {prediction.label}
                                    </div>
                                  )}
                                  {groupAvg && groupAvg.overallAvg !== null && (
                                    <div className="tabular-nums">
                                      متوسط مجموعته: {groupAvg.overallAvg}%
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-lg border text-[11px] font-bold whitespace-nowrap ${riskStyle.badgeClass}`}
                              title={riskEval?.reasons.join(' · ') || ''}
                            >
                              {riskStyle.label}
                            </span>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            {mm && mm.totalSessions > 0 ? (
                              <div>
                                <span className="font-mono font-bold text-[#0D6E52] tabular-nums">
                                  {mm.attendancePercent}%
                                </span>
                                <span className="block text-[10px] text-[#64748B] tabular-nums">
                                  حاضر {mm.attendedCount} · عذر {mm.excusedCount} · غاب {mm.absentCount}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[#94A3B8]">—</span>
                            )}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            {mm && mm.examAvgPercent !== null ? (
                              <div>
                                <span className="font-mono font-bold text-[#8A641E] tabular-nums">
                                  {mm.examAvgPercent}%
                                </span>
                                <span className="block text-[10px] text-[#64748B] tabular-nums">
                                  {mm.examCount} امتحان
                                </span>
                              </div>
                            ) : (
                              <span className="text-[#94A3B8]">—</span>
                            )}
                          </td>

                          <td className="py-3 px-3 font-mono font-bold text-[#0F1E2E] tabular-nums whitespace-nowrap">
                            {mm && mm.homeworkPercent !== null ? `${mm.homeworkPercent}%` : '—'}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            {mm && (mm.recitationPercent !== null || mm.activityPercent !== null) ? (
                              <div className="space-y-0.5 font-mono tabular-nums">
                                <div>
                                  تسميع:{' '}
                                  <strong className="text-[#0B3B32]">
                                    {mm.recitationPercent !== null ? `${mm.recitationPercent}%` : '—'}
                                  </strong>
                                </div>
                                <div>
                                  نشاط:{' '}
                                  <strong className="text-[#8A641E]">
                                    {mm.activityPercent !== null ? `${mm.activityPercent}%` : '—'}
                                  </strong>
                                </div>
                              </div>
                            ) : (
                              <span className="text-[#94A3B8]">—</span>
                            )}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="space-y-1">
                              {(() => {
                                const paidTotal = Number(st.tuitionAmountPaid) || 0;
                                const chargedTotal = Number(st.tuitionAmountDue) || 0;
                                const balance = paidTotal - chargedTotal;
                                if (paidTotal === 0 && chargedTotal === 0) return null;
                                return (
                                  <div
                                    className={`font-mono text-[10px] tabular-nums font-bold ${
                                      balance > 0
                                        ? 'text-[#0D6E52]'
                                        : balance < 0
                                        ? 'text-[#B45309]'
                                        : 'text-[#64748B]'
                                    }`}
                                    title="الرصيد = المدفوع ناقص المستحق. الرصيد الدائن بيتحول للشهر اللي بعده."
                                  >
                                    {balance > 0
                                      ? `رصيد دائن ${balance} ج.م`
                                      : balance < 0
                                      ? `متأخر ${Math.abs(balance)} ج.م`
                                      : 'الرصيد صفر'}
                                  </div>
                                );
                              })()}
                              <div className="font-mono font-bold tabular-nums text-[#0F1E2E]">
                                {monthlyPaid.toLocaleString('en-US')} ج.م
                                {monthlyDue > 0 && (
                                  <span className="text-[10px] font-normal text-[#64748B]">
                                    {' '}
                                    / {monthlyDue}
                                  </span>
                                )}
                              </div>
                              {isPayingThis ? (
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    min={1}
                                    value={payingAmount}
                                    onChange={(e) => setPayingAmount(e.target.value)}
                                    placeholder="المبلغ"
                                    className="w-20 px-2 py-1 bg-[#FAF8F5] border border-[#0B3B32] rounded text-[11px] font-mono"
                                  />
                                  <button
                                    type="button"
                                    disabled={savingMonthlyPay}
                                    onClick={() => void handleRecordMonthlyPayment(st)}
                                    className="px-2 py-1 bg-[#0D6E52] text-white rounded text-[10px] font-bold cursor-pointer"
                                  >
                                    {savingMonthlyPay ? '...' : 'حفظ'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPayingStudentId(null);
                                      setPayingAmount('');
                                    }}
                                    className="p-1 text-[#64748B] cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPayingStudentId(st.id);
                                    const suggested =
                                      monthlyDue > monthlyPaid
                                        ? String(monthlyDue - monthlyPaid)
                                        : '250';
                                    setPayingAmount(suggested);
                                  }}
                                  className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0D6E52] hover:underline cursor-pointer"
                                >
                                  <Wallet className="w-3 h-3" />
                                  <span>+ سداد الشهر</span>
                                </button>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            {pct !== null && tier ? (
                              <div className="w-24 space-y-1">
                                <div className="flex items-center justify-between font-mono font-bold tabular-nums">
                                  <span className={tier.colorClass}>{pct}%</span>
                                  <span className="text-[10px] text-[#4A5568]">{tier.label}</span>
                                </div>
                                <div className="h-1.5 bg-[#E5E0D5] rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${tier.barClass}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-[#94A3B8]">—</span>
                            )}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={Boolean(analyzingStudentId)}
                                onClick={() => void handleRunStudentAnalysis(st, true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/45 text-[#8A641E] text-[11px] font-bold rounded-lg hover:bg-[#F3ECD9] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                title="تحليل وإعادة تحليل حالة الطالب"
                              >
                                <RefreshCw className={`w-3 h-3 ${isAnalyzingRow ? 'animate-spin' : ''}`} />
                                <span>{isAnalyzingRow ? 'جاري...' : 'إعادة تحليل'}</span>
                              </button>
                              {(() => {
                                const stateRec = findMonthlyReportStateRecord(
                                  records,
                                  st.id,
                                  selectedMonthTargetYear,
                                  selectedMonthNumber
                                );
                                const monthReportState = parseMonthlyReportTeacherState(stateRec);
                                return (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReportWorkbenchTarget({
                                        student: st,
                                        monthName: selectedMonthName,
                                        year: selectedMonthTargetYear,
                                      })
                                    }
                                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border cursor-pointer whitespace-nowrap ${
                                      monthReportState.isLocked
                                        ? 'bg-[#FEF3C7] border-[#F59E0B]/50 text-[#92400E]'
                                        : 'bg-[#FAF5EB] border-[#9E7221]/45 text-[#8A641E] hover:bg-[#F3ECD9]'
                                    }`}
                                    title="مراجعة واعتماد وإقفال التقرير الشهري لولي الأمر"
                                  >
                                    <BarChart3 className="w-3.5 h-3.5" />
                                    <span>
                                      {monthReportState.isLocked ? 'التقرير (مقفل)' : 'التقرير الشهري'}
                                    </span>
                                  </button>
                                );
                              })()}
                              <a
                                href={buildPortalUrl({
                                  scorecard: st.id,
                                  source: 'firestore',
                                  month: selectedMonthName,
                                  teacher:
                                    teacherObj?.id || st.teacherId || methodologyTargetTeacherId,
                                })}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0B3B32] text-white text-[11px] font-semibold rounded-lg hover:bg-[#134E42]"
                                title="فتح التقرير الرقمي في صفحة جديدة"
                              >
                                <BarChart3 className="w-3.5 h-3.5 text-[#F5D08A]" />
                                <span>البطاقة الرقمية</span>
                                <ExternalLink className="w-3 h-3 opacity-80" />
                              </a>
                              <button
                                type="button"
                                disabled={busyPortalStudentId === st.id}
                                onClick={() => void handleCopyParentPortalLink(st)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-[11px] font-bold rounded-lg hover:border-[#0B3B32] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                title="نسخ رابط تقرير ولي الأمر المباشر (بدون تسجيل دخول)"
                              >
                                {copiedPortalStudentId === st.id ? (
                                  <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
                                ) : (
                                  <Link2 className="w-3.5 h-3.5 text-[#9E7221]" />
                                )}
                                <span>{copiedPortalStudentId === st.id ? 'تم النسخ ✓' : 'نسخ اللينك'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={qrBusyStudentId === st.id}
                                onClick={() => void handleOpenStudentQrCard(st)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/45 text-[#8A641E] text-[11px] font-bold rounded-lg hover:bg-[#F3ECD9] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                title="تحميل كارت الطالب (الكود + QR)"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>{qrBusyStudentId === st.id ? 'جاري...' : 'تحميل الكارت'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyPortalStudentId === st.id}
                                onClick={() => void handleRegenerateParentPortalLink(st)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#4A5568] text-[11px] font-semibold rounded-lg hover:text-[#B91C1C] hover:border-[#FECACA] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                title="إعادة توليد اللينك وإيقاف اللينك القديم"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>إعادة توليد اللينك</span>
                              </button>
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => {
                                  if (!st.parentPortalToken) {
                                    void ensureStudentParentPortalToken({
                                      student: st,
                                      sessions,
                                      records,
                                      groups,
                                      teacherProfiles,
                                      parentAlerts,
                                      skipRecentAlertSync: isManagerOnly,
                                      auditActor,
                                    });
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#ECFDF5] border border-[#0D6E52]/30 text-[#0D6E52] text-[11px] font-bold rounded-lg hover:bg-[#D1FAE5]"
                                title="إرسال تقرير الشهر لولي الأمر عبر واتساب"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>واتساب</span>
                              </a>
                              <button
                                type="button"
                                onClick={() => openEdit(st)}
                                className="p-1.5 text-[#4A5568] hover:text-[#0F1E2E] hover:bg-[#F3F0EA] rounded-lg border border-transparent hover:border-[#E5E0D5] cursor-pointer"
                                title="تعديل الطالب"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  requestDelete({
                                    kind: 'student',
                                    id: st.id,
                                    label: `ملف الطالب ${st.fullName}`,
                                  })
                                }
                                className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg border border-transparent hover:border-[#FECACA] cursor-pointer"
                                title="حذف الطالب"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Search (with Instant Student Code Jump on Enter) & Status Filters */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 flex flex-col lg:flex-row gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = search.trim().toLowerCase();
                if (!q) return;
                const exact = sheetStudents.find((s) => s.studentCode.trim().toLowerCase() === q);
                if (exact) {
                  setSelectedStudentId(exact.id);
                  return;
                }
                if (filteredStudents.length === 1) {
                  setSelectedStudentId(filteredStudents[0].id);
                }
              }}
              className="relative flex-1"
            >
              <Search className="w-4 h-4 text-[#64748B] absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالكود (101 + Enter لفتح الملف)، الاسم، رقم الطالب أو ولي الأمر..."
                className="w-full pr-10 pl-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </form>
            <select
              value={riskStatusFilter}
              onChange={(e) => setRiskStatusFilter(e.target.value as 'الكل' | StudentRiskStatus)}
              className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold text-[#0F1E2E]"
            >
              <option value="الكل">كل حالات المتابعة</option>
              {STUDENT_RISK_STATUSES.map((st) => (
                <option key={st} value={st}>
                  الحالة: {st}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
            >
              <option value="الكل">كل الحالات الأكاديمية</option>
              {ACADEMIC_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <select
              value={tuitionFilter}
              onChange={(e) => setTuitionFilter(e.target.value)}
              className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
            >
              <option value="الكل">كل حالات المصاريف</option>
              {TUITION_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          {/* Students Table + Optional Dossier Split */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className={selectedStudent ? 'xl:col-span-7' : 'xl:col-span-12'}>
              {filteredStudents.length === 0 ? (
                <div className="bg-white border border-[#E5E0D5] rounded-xl p-12 text-center space-y-3">
                  <Users className="w-9 h-9 text-[#9E7221] mx-auto" />
                  <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                    لا يوجد طلاب مطابقون
                  </h3>
                  <p className="mt-1 text-sm text-[#64748B]">
                    {allowAddStudent
                      ? 'أضف طلاباً جدداً لبدء متابعة حالاتهم الأكاديمية وسجل المصاريف والشهور.'
                      : 'لا توجد سجلات طلاب مطابقة في شيت هذا المعلم حالياً.'}
                  </p>
                  {allowAddStudent && (
                    <button
                      type="button"
                      onClick={openAdd}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0D6E52] text-white text-xs font-bold rounded-lg hover:bg-[#0B5942] cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4 text-[#F5D08A]" />
                      <span>تسجيل طالب جديد الآن</span>
                    </button>
                  )}
                </div>
              ) : (
            <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-2 bg-[#FAF8F5]">
                <span className="text-xs font-semibold text-[#4A5568] tabular-nums">
                  إجمالي المعروض: {filteredStudents.length} طالب
                </span>
                <TableExportActions
                  filename="firebase_students_roster"
                  headers={[
                    'الكود',
                    'اسم الطالب',
                    'الصف الدراسي',
                    'المجموعة',
                    'ولي الأمر',
                    'هاتف ولي الأمر',
                    'هاتف الطالب',
                    'الحالة',
                    'الحالة الأكاديمية',
                    'حالة المصاريف',
                    'المطلوب (ج.م)',
                    'المدفوع (ج.م)',
                    'المتبقي (ج.م)',
                  ]}
                  rows={filteredStudents.map((st) => [
                    `#${st.studentCode}`,
                    st.fullName,
                    st.gradeLevel,
                    st.groupName,
                    st.parentName || '—',
                    st.parentPhone || '—',
                    st.studentPhone || '—',
                    analysisEvalByStudentId.get(st.id)?.status || 'مستقر',
                    st.academicStatus,
                    st.tuitionStatus,
                    st.tuitionAmountDue || 0,
                    st.tuitionAmountPaid || 0,
                    Math.max(0, (st.tuitionAmountDue || 0) - (st.tuitionAmountPaid || 0)),
                  ])}
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right">
                  <thead>
                    <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                      <th className="py-3 px-4">الكود</th>
                      <th className="py-3 px-4">اسم الطالب</th>
                      <th className="py-3 px-4">المستوى والمجموعة</th>
                      <th className="py-3 px-4">الحالة</th>
                      <th className="py-3 px-4">نسبة المستوى %</th>
                      <th className="py-3 px-4">الحالة الأكاديمية</th>
                      <th className="py-3 px-4">المصاريف</th>
                      <th className="py-3 px-4">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E0D5] text-sm">
                    {filteredStudents.map((s) => {
                      const isSelected = selectedStudentId === s.id;
                      const m = metricsByStudentId.get(s.id);
                      const riskEval = analysisEvalByStudentId.get(s.id);
                      const riskStyle = getRiskStatusStyle(riskEval?.status || 'مستقر');
                      const isAnalyzingRow = analyzingStudentId === s.id;
                      const pct = m?.overallLevelPercent ?? null;
                      const tier =
                        pct !== null ? getPercentageTierLabel(pct, methodology.thresholds) : null;
                      const tuitionColor =
                        s.tuitionStatus === 'مدفوع'
                          ? 'text-[#0D6E52]'
                          : s.tuitionStatus === 'جزئي'
                          ? 'text-[#B45309]'
                          : 'text-[#B91C1C]';
                      const academicColor =
                        s.academicStatus === 'ممتاز' || s.academicStatus === 'جيد جدا'
                          ? 'text-[#0D6E52]'
                          : s.academicStatus === 'متعثر' || s.academicStatus === 'يحتاج متابعة'
                          ? 'text-[#B91C1C]'
                          : 'text-[#0F1E2E]';

                      return (
                        <tr
                          key={s.id}
                          onClick={() => setSelectedStudentId(s.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-[#FAF5EB]' : 'hover:bg-[#FAF8F5]'
                          }`}
                        >
                          <td className="py-3.5 px-4 font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                            {s.studentCode}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-[#0F1E2E]">{s.fullName}</div>
                            {(s.studentPhone || s.parentPhone) && (
                              <div className="text-xs text-[#64748B] font-mono tabular-nums">
                                {s.studentPhone ? `ط: ${s.studentPhone}` : ''}
                                {s.studentPhone && s.parentPhone ? ' · ' : ''}
                                {s.parentPhone ? `و: ${s.parentPhone}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[#334155]">
                            <div>{s.gradeLevel}</div>
                            <div className="text-[#64748B]">{s.groupName}</div>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-bold whitespace-nowrap ${riskStyle.badgeClass}`}
                              title={riskEval?.reasons.join(' · ') || ''}
                            >
                              {riskStyle.label}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {pct !== null && tier ? (
                              <div className="w-24 space-y-1">
                                <div className="flex items-center justify-between text-xs font-mono font-bold tabular-nums">
                                  <span className={tier.colorClass}>{pct}%</span>
                                  {m && m.examAvgPercent !== null && (
                                    <span className="text-[10px] text-[#64748B]">
                                      امتحان {m.examAvgPercent}%
                                    </span>
                                  )}
                                </div>
                                <div className="h-1.5 bg-[#E5E0D5] rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${tier.barClass}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-[#94A3B8]">—</span>
                            )}
                          </td>
                          <td className={`py-3.5 px-4 text-xs font-semibold ${academicColor}`}>
                            <div>{s.academicStatus}</div>
                            {(() => {
                              const prediction = predictFinalPercent(m);
                              const groupAvg = groupComparisonByStudentId.get(s.id);
                              return (
                                <div className="mt-1 space-y-0.5 text-[10px] font-normal text-[#64748B]">
                                  {prediction && (
                                    <div>
                                      التقدير المتوقع:{' '}
                                      <strong className="text-[#0B3B32] tabular-nums">
                                        {prediction.percent}%
                                      </strong>{' '}
                                      · {prediction.label}
                                    </div>
                                  )}
                                  {groupAvg && (groupAvg.attendanceAvg !== null || groupAvg.examAvg !== null) && (
                                    <div>
                                      مقارنة بالمجموعة:{' '}
                                      {groupAvg.attendanceAvg !== null && (
                                        <span className="tabular-nums">
                                          حضور {m?.attendancePercent ?? '—'}% / متوسط {groupAvg.attendanceAvg}%
                                        </span>
                                      )}
                                      {groupAvg.attendanceAvg !== null && groupAvg.examAvg !== null && ' · '}
                                      {groupAvg.examAvg !== null && (
                                        <span className="tabular-nums">
                                          امتحانات {m?.examAvgPercent ?? '—'}% / متوسط {groupAvg.examAvg}%
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-3.5 px-4 text-xs">
                            <div className={`font-semibold ${tuitionColor}`}>{s.tuitionStatus}</div>
                            <div className="font-mono text-[#64748B] tabular-nums">
                              {s.tuitionAmountPaid} / {s.tuitionAmountDue} ج.م
                            </div>
                            {(() => {
                              const paidTotal = Number(s.tuitionAmountPaid) || 0;
                              const chargedTotal = Number(s.tuitionAmountDue) || 0;
                              const balance = paidTotal - chargedTotal;
                              if (paidTotal === 0 && chargedTotal === 0) return null;
                              return (
                                <div
                                  className={`font-mono text-[11px] tabular-nums font-bold ${
                                    balance > 0
                                      ? 'text-[#0D6E52]'
                                      : balance < 0
                                      ? 'text-[#B45309]'
                                      : 'text-[#64748B]'
                                  }`}
                                  title="الرصيد = المدفوع ناقص المستحق. الرصيد الدائن بيتحول للشهر اللي بعده."
                                >
                                  {balance > 0
                                    ? `رصيد دائن ${balance} ج.م`
                                    : balance < 0
                                    ? `متأخر ${Math.abs(balance)} ج.م`
                                    : 'الرصيد صفر'}
                                </div>
                              );
                            })()}
                          </td>
                          <td
                            className="py-3.5 px-4 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={Boolean(analyzingStudentId)}
                                onClick={() => void handleRunStudentAnalysis(s, true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/45 text-[#8A641E] text-[11px] font-bold rounded-lg hover:bg-[#F3ECD9] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                title="تحليل وإعادة تحليل حالة الطالب"
                              >
                                <RefreshCw className={`w-3 h-3 ${isAnalyzingRow ? 'animate-spin' : ''}`} />
                                <span>{isAnalyzingRow ? 'جاري...' : 'إعادة تحليل'}</span>
                              </button>
                                <a
                                  href={buildPortalUrl({
                                    scorecard: s.id,
                                    source: 'firestore',
                                    teacher: s.teacherId || methodologyTargetTeacherId,
                                  })}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0B3B32] text-white text-[11px] font-semibold rounded-lg hover:bg-[#134E42] whitespace-nowrap"
                                  title="فتح التقرير الرقمي في صفحة جديدة"
                                >
                                  <BarChart3 className="w-3.5 h-3.5 text-[#F5D08A]" />
                                  <span>التقرير الرقمي</span>
                                  <ExternalLink className="w-3 h-3 opacity-80" />
                                </a>
                              <button
                                type="button"
                                disabled={busyPortalStudentId === s.id}
                                onClick={() => void handleCopyParentPortalLink(s)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-[11px] font-bold rounded-lg hover:border-[#0B3B32] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                title="نسخ رابط ولي الأمر المباشر"
                              >
                                {copiedPortalStudentId === s.id ? (
                                  <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5 text-[#9E7221]" />
                                )}
                                <span>{copiedPortalStudentId === s.id ? 'تم النسخ' : 'نسخ اللينك'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={qrBusyStudentId === s.id}
                                onClick={() => void handleOpenStudentQrCard(s)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/45 text-[#8A641E] text-[11px] font-bold rounded-lg hover:bg-[#F3ECD9] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                title="تحميل كارت الطالب (الكود + QR)"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>{qrBusyStudentId === s.id ? 'جاري...' : 'تحميل الكارت'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyPortalStudentId === s.id}
                                onClick={() => void handleRegenerateParentPortalLink(s)}
                                className="p-1.5 text-[#4A5568] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                                title="إعادة توليد اللينك وإيقاف القديم"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(s)}
                                className="p-1.5 text-[#4A5568] hover:text-[#0F1E2E] hover:bg-[#F3F0EA] rounded cursor-pointer"
                                title="تعديل الطالب"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  requestDelete({
                                    kind: 'student',
                                    id: s.id,
                                    label: `ملف الطالب ${s.fullName}`,
                                  })
                                }
                                className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                                title="حذف الطالب"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Selected Student Dossier & Inline Manual Record Entry */}
        {selectedStudent && (
          <div className="xl:col-span-5 bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-6">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E5E0D5]">
              <div>
                <p className="text-xs font-mono text-[#8A641E] tabular-nums">
                  {selectedStudent.studentCode} · {selectedStudent.gradeLevel}
                </p>
                <h3 className="font-display text-xl font-bold text-[#0F1E2E] mt-1">
                  {selectedStudent.fullName}
                </h3>
                <p className="text-xs text-[#64748B] mt-1">
                  {selectedStudent.studentPhone && (
                    <>
                      هاتف الطالب: <span className="font-mono">{selectedStudent.studentPhone}</span> ·{' '}
                    </>
                  )}
                  ولي الأمر: {selectedStudent.parentName || 'غير مسجل'} ·{' '}
                  <span className="font-mono">{selectedStudent.parentPhone || '—'}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setReportWorkbenchTarget({
                      student: selectedStudent,
                      monthName: selectedMonthName,
                      year: selectedMonthTargetYear,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/50 text-[#8A641E] text-xs font-bold rounded-lg hover:bg-[#F3ECD9] cursor-pointer whitespace-nowrap"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>إدارة التقرير الشهري وإقفاله</span>
                </button>
                <a
                  href={buildPortalUrl({
                    scorecard: selectedStudent.id,
                    source: 'firestore',
                    teacher: selectedStudent.teacherId || methodologyTargetTeacherId,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] whitespace-nowrap"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-[#F5D08A]" />
                  <span>عرض البطاقة الرقمية</span>
                  <ExternalLink className="w-3 h-3 opacity-80" />
                </a>
                <button
                  type="button"
                  disabled={busyPortalStudentId === selectedStudent.id}
                  onClick={() => void handleCopyParentPortalLink(selectedStudent)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-bold rounded-lg hover:border-[#0B3B32] cursor-pointer whitespace-nowrap"
                >
                  {copiedPortalStudentId === selectedStudent.id ? (
                    <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5 text-[#9E7221]" />
                  )}
                  <span>
                    {copiedPortalStudentId === selectedStudent.id
                      ? 'تم نسخ اللينك ✓'
                      : 'نسخ اللينك'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyPortalStudentId === selectedStudent.id}
                  onClick={() => void handleRegenerateParentPortalLink(selectedStudent)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#4A5568] text-xs font-semibold rounded-lg hover:text-[#B91C1C] hover:border-[#FECACA] cursor-pointer whitespace-nowrap"
                  title="إيقاف الرابط السابق وإنشاء رابط جديد غير قابل للتخمين"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>إعادة توليد اللينك</span>
                </button>
                <button
                  type="button"
                  disabled={syncingManualCard}
                  onClick={async () => {
                    if (syncingManualCard) return;
                    setSyncingManualCard(true);
                    setManualCardNotice(null);
                    try {
                      const updated = await syncStudentsProgressToCards({
                        targetStudentIds: [selectedStudent.id],
                        students,
                        sessions,
                        records,
                        parentAlerts,
                        registrations,
                        groups,
                        teacherProfiles,
                        skipRecentAlertSync: isManagerOnly,
                      });
                      setManualCardNotice(
                        updated > 0
                          ? `تم تحديث بطاقة الطالب «${selectedStudent.fullName}» يدوياً.`
                          : `بطاقة الطالب «${selectedStudent.fullName}» محدّثة بالفعل.`
                      );
                    } finally {
                      setSyncingManualCard(false);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    cfg.cardUpdateMode === 'manual'
                      ? 'bg-[#0F1E2E] text-white border-[#0F1E2E] hover:bg-[#1A2F45]'
                      : 'bg-white text-[#0F1E2E] border-[#D8D1C4] hover:bg-[#FAF8F5]'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingManualCard ? 'animate-spin' : ''}`} />
                  <span>{syncingManualCard ? 'جاري التحديث...' : 'تحديث بطاقة الطالب'}</span>
                </button>
                <button
                  type="button"
                  onClick={openQuickHonorForm}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/50 text-[#8A641E] text-xs font-semibold rounded-lg hover:bg-[#F3E9D2] cursor-pointer whitespace-nowrap"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>تكريم الطالب</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStudentId(null);
                    setShowHonorQuick(false);
                    setHonorSavedNotice(null);
                    setManualCardNotice(null);
                  }}
                  className="p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {manualCardNotice && (
              <div className="p-2.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#0D6E52] flex items-center justify-between gap-2">
                <span>{manualCardNotice}</span>
                <button
                  type="button"
                  onClick={() => setManualCardNotice(null)}
                  className="text-[#0D6E52] hover:opacity-75 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Dossier Sub-Tabs: Profile vs Analysis */}
            <div className="flex items-center gap-2 border-b border-[#E5E0D5] pb-3">
              <button
                type="button"
                onClick={() => setDossierTab('profile')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  dossierTab === 'profile'
                    ? 'bg-[#0F1E2E] text-white'
                    : 'bg-[#FAF8F5] text-[#4A5568] border border-[#E5E0D5]'
                }`}
              >
                ملف الطالب والسجلات
              </button>
              <button
                type="button"
                onClick={() => setDossierTab('analysis')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                  dossierTab === 'analysis'
                    ? 'bg-[#0B3B32] text-white'
                    : 'bg-[#FAF5EB] text-[#8A641E] border border-[#9E7221]/40'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>التحليل ({selectedStudentAnalyses.length})</span>
              </button>
            </div>

            {dossierTab === 'analysis' && selectedStudentEval && (
              <div className="space-y-4">
                {(() => {
                  const stStyle = getRiskStatusStyle(selectedStudentEval.status);
                  const m = selectedStudentEval.metrics;
                  const latestAnalysis = selectedStudentAnalyses[0] || null;
                  const isRunning = analyzingStudentId === selectedStudent.id;

                  return (
                    <>
                      <div className={`p-4 rounded-xl border ${stStyle.badgeClass} space-y-2`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className={`w-2.5 h-2.5 rounded-full ${stStyle.dotClass}`} />
                            <span className="text-sm font-extrabold">
                              الحالة المحسوبة: {stStyle.label}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={Boolean(analyzingStudentId)}
                            onClick={() => void handleRunStudentAnalysis(selectedStudent, false)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0B3B32] text-white text-xs font-bold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
                            <span>{isRunning ? 'جاري التحليل...' : 'إعادة تحليل'}</span>
                          </button>
                        </div>
                        <ul className="text-xs space-y-1 list-disc pr-4">
                          {selectedStudentEval.reasons.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                        <p className="text-[10px] opacity-80">
                          مصدر الحساب: {m.metricsSource === 'enrollment_cards' ? 'بطاقة الاشتراك (enrollment_cards)' : 'سجل الحصص والدرجات'} · غياب متتالي: {m.consecutiveAbsences} · تنبيهات مفتوحة: {m.openAlertsCount}
                        </p>
                      </div>

                      {analysisError && (
                        <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-semibold text-[#B91C1C]">
                          {analysisError}
                        </div>
                      )}
                      {analysisSuccessNotice && (
                        <div className="p-3 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#0D6E52]">
                          {analysisSuccessNotice}
                        </div>
                      )}

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-center">
                        <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                          <p className="text-[11px] text-[#64748B]">الحضور</p>
                          <p className="font-mono text-sm font-bold text-[#0D6E52] tabular-nums">
                            {m.attendancePercent !== null ? `${m.attendancePercent}%` : '—'}
                          </p>
                          <p className="text-[10px] text-[#64748B] tabular-nums">
                            {m.attendedCount}/{m.totalSessions} حصة
                          </p>
                        </div>
                        <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                          <p className="text-[11px] text-[#64748B]">متوسط الامتحانات</p>
                          <p className="font-mono text-sm font-bold text-[#8A641E] tabular-nums">
                            {m.examAvgPercent !== null ? `${m.examAvgPercent}%` : '—'}
                          </p>
                          <p className="text-[10px] text-[#64748B]">الاتجاه: {m.examTrend}</p>
                        </div>
                        <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                          <p className="text-[11px] text-[#64748B]">الواجب</p>
                          <p className="font-mono text-sm font-bold text-[#0F1E2E] tabular-nums">
                            {m.homeworkPercent !== null ? `${m.homeworkPercent}%` : '—'}
                          </p>
                          <p className="text-[10px] text-[#64748B]">تنبيهات مفتوحة: {m.openAlertsCount}</p>
                        </div>
                        <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                          <p className="text-[11px] text-[#64748B]">آخر تسميع</p>
                          <p className="text-xs font-bold text-[#0F1E2E] mt-0.5">{m.recitationStatus}</p>
                        </div>
                        <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                          <p className="text-[11px] text-[#64748B]">آخر نشاط</p>
                          <p className="text-xs font-bold text-[#0F1E2E] mt-0.5">{m.activityStatus}</p>
                        </div>
                        <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg">
                          <p className="text-[11px] text-[#64748B]">المصاريف</p>
                          <p className="text-xs font-bold text-[#0F1E2E] mt-0.5">{m.tuitionStatus}</p>
                          <p className="text-[10px] font-mono text-[#64748B] tabular-nums">
                            {m.tuitionAmountPaid}/{m.tuitionAmountDue} ج.م
                          </p>
                        </div>
                      </div>

                      {selectedStudentEval.recentExamGrades.length > 0 && (
                        <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-1.5">
                          <p className="text-xs font-bold text-[#0F1E2E]">
                            آخر 3 درجات امتحانات ({m.examTrend}):
                          </p>
                          {selectedStudentEval.recentExamGrades.map((ex, idx) => (
                            <div
                              key={idx}
                              className="flex items-center justify-between text-xs bg-white px-2.5 py-1.5 rounded-lg border border-[#E5E0D5]"
                            >
                              <span className="truncate font-semibold text-[#0F1E2E]">
                                {ex.title} <span className="text-[10px] font-mono text-[#64748B]">({ex.dateLabel})</span>
                              </span>
                              <span className="font-mono font-bold text-[#0B3B32] shrink-0">
                                {ex.score}/{ex.maxScore} ({ex.percent}%)
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {selectedStudentEval.notesUsed.length > 0 && (
                        <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-1">
                          <p className="text-xs font-bold text-[#0F1E2E]">آخر 3 ملاحظات مكتوبة:</p>
                          {selectedStudentEval.notesUsed.map((note, idx) => (
                            <p key={idx} className="text-[11px] text-[#4A5568]">
                              • {note}
                            </p>
                          ))}
                        </div>
                      )}

                      {latestAnalysis ? (
                        <div className="p-4 bg-[#FAF5EB] border border-[#9E7221]/45 rounded-xl space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#8A641E]">
                              أحدث تحليل محفوظ ({latestAnalysis.date})
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-bold ${
                                getRiskStatusStyle(latestAnalysis.status).badgeClass
                              }`}
                            >
                              {latestAnalysis.status}
                            </span>
                          </div>
                          <p className="text-xs font-bold text-[#0F1E2E] bg-white p-2.5 rounded-lg border border-[#E5E0D5]">
                            {latestAnalysis.statusOneLine}
                          </p>
                          <div className="grid grid-cols-1 gap-2 text-xs">
                            <div className="p-2.5 bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg">
                              <span className="font-bold text-[#0D6E52] block mb-0.5">أقوى نقطة:</span>
                              <span className="text-[#0F1E2E]">{latestAnalysis.strongestPoint}</span>
                            </div>
                            <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg">
                              <span className="font-bold text-[#B91C1C] block mb-0.5">أضعف نقطة:</span>
                              <span className="text-[#0F1E2E]">{latestAnalysis.weakestPoint}</span>
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <p className="text-xs font-bold text-[#0F1E2E]">3 خطوات محددة للتعامل:</p>
                            {latestAnalysis.actionSteps.map((step, i) => (
                              <div
                                key={i}
                                className="p-2 bg-white border border-[#E5E0D5] rounded-lg text-xs text-[#334155]"
                              >
                                <strong className="text-[#0B3B32] ml-1">{i + 1}.</strong>
                                {step}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl text-center space-y-2">
                          <p className="text-xs text-[#64748B]">
                            لا يوجد تحليل محفوظ لهذا الطالب بعد. اضغط «إعادة تحليل» لتوليد أول تحليل وتخزينه لمتابعة التطور.
                          </p>
                        </div>
                      )}

                      {selectedStudentAnalyses.length > 1 && (
                        <div className="pt-2 border-t border-[#E5E0D5] space-y-2">
                          <p className="text-xs font-bold text-[#4A5568]">
                            سجل تطور التحليلات السابقة ({selectedStudentAnalyses.length})
                          </p>
                          <div className="space-y-2 max-h-56 overflow-y-auto pl-1">
                            {selectedStudentAnalyses.slice(1).map((hist) => {
                              const hs = getRiskStatusStyle(hist.status);
                              return (
                                <div
                                  key={hist.id}
                                  className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono font-bold text-[#64748B]">{hist.date}</span>
                                    <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${hs.badgeClass}`}>
                                      {hist.status}
                                    </span>
                                  </div>
                                  <p className="font-semibold text-[#0F1E2E]">{hist.statusOneLine}</p>
                                  <p className="text-[11px] text-[#4A5568]">
                                    حضور: {hist.metrics?.attendancePercent ?? '—'}% · امتحانات: {hist.metrics?.examAvgPercent ?? '—'}%
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {dossierTab === 'profile' && (
            <>

            {honorSavedNotice && (
              <div className="p-3 rounded-lg bg-[#ECFDF5] border border-[#10B981]/30 flex flex-wrap items-center justify-between gap-2 text-xs text-[#065F46]">
                <span className="font-semibold">{honorSavedNotice}</span>
                {onOpenHonorsTab && (
                  <button
                    type="button"
                    onClick={onOpenHonorsTab}
                    className="font-bold underline cursor-pointer"
                  >
                    عرض في قسم التكريمات
                  </button>
                )}
              </div>
            )}

            {showHonorQuick && (
              <form
                onSubmit={handleCreateQuickHonor}
                className="p-4 bg-[#FAF5EB] border border-[#9E7221]/50 rounded-xl space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0F1E2E] inline-flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-[#9E7221]" />
                    <span>إضافة تكريم خاص لـ {selectedStudent.fullName}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowHonorQuick(false)}
                    className="text-[#64748B] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={honorQuickTitle}
                  onChange={(e) => setHonorQuickTitle(e.target.value)}
                  placeholder="سبب أو لقب التكريم *"
                  className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={honorQuickTier}
                    onChange={(e) => setHonorQuickTier(e.target.value as HonorTier)}
                    className="px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-semibold"
                  >
                    {HONOR_TIERS.map((tier) => (
                      <option key={tier} value={tier}>
                        الفئة {tier === 'ماسي' ? 'الماسية' : tier === 'ذهبي' ? 'الذهبية' : 'الفضية'}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={honorQuickScore}
                    onChange={(e) => setHonorQuickScore(e.target.value)}
                    placeholder="النسبة % (اختياري)"
                    className="px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono tabular-nums"
                  />
                </div>
                <input
                  type="text"
                  value={honorQuickDesc}
                  onChange={(e) => setHonorQuickDesc(e.target.value)}
                  placeholder="رسالة تشجيعية (اختياري)"
                  className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                />
                <div className="flex items-center justify-between gap-2">
                  {onOpenHonorsTab ? (
                    <button
                      type="button"
                      onClick={onOpenHonorsTab}
                      className="text-[11px] font-semibold text-[#8A641E] hover:underline cursor-pointer"
                    >
                      فتح لوحة تكريماتي الكاملة
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={savingHonor}
                    className="px-4 py-1.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
                  >
                    {savingHonor ? 'جاري النشر...' : 'نشر التكريم الآن'}
                  </button>
                </div>
              </form>
            )}

            {/* Percentage Performance Metrics Dashboard */}
            {selectedMetrics && (
              <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold text-[#8A641E]">مقياس مستوى الطالب %</p>
                    <h4 className="font-display text-base font-bold text-[#0F1E2E]">
                      {selectedMetrics.overallLevelPercent !== null
                        ? `المستوى العام: ${selectedMetrics.overallLevelPercent}% (${selectedMetrics.levelLabel})`
                        : 'لم تُسجل تقييمات أو امتحانات بعد'}
                    </h4>
                  </div>
                  {selectedMetrics.overallLevelPercent !== null && (
                      <span
                        className={`font-mono text-xl font-bold tabular-nums ${
                          getPercentageTierLabel(
                            selectedMetrics.overallLevelPercent,
                            methodology.thresholds
                          ).colorClass
                        }`}
                      >
                        {selectedMetrics.overallLevelPercent}%
                      </span>
                    )}
                  </div>

                  {selectedMetrics.overallLevelPercent !== null && (
                    <div className="h-2.5 bg-[#E5E0D5] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          getPercentageTierLabel(
                            selectedMetrics.overallLevelPercent,
                            methodology.thresholds
                          ).barClass
                        }`}
                        style={{ width: `${selectedMetrics.overallLevelPercent}%` }}
                      />
                    </div>
                  )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                  <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg">
                    <p className="text-[11px] text-[#64748B]">الامتحانات</p>
                    <p className="font-mono text-sm font-bold text-[#0B3B32] tabular-nums mt-0.5">
                      {selectedMetrics.examAvgPercent !== null
                        ? `${selectedMetrics.examAvgPercent}%`
                        : '—'}
                    </p>
                    <p className="text-[10px] text-[#64748B] tabular-nums">
                      {selectedMetrics.examCount} امتحان
                    </p>
                  </div>
                  <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg">
                    <p className="text-[11px] text-[#64748B]">الشامل</p>
                    <p className="font-mono text-sm font-bold text-[#9E7221] tabular-nums mt-0.5">
                      {selectedMetrics.comprehensiveAvgPercent !== null
                        ? `${selectedMetrics.comprehensiveAvgPercent}%`
                        : '—'}
                    </p>
                    <p className="text-[10px] text-[#64748B] tabular-nums">
                      {selectedMetrics.comprehensiveExamCount} شامل
                    </p>
                  </div>
                  <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg">
                    <p className="text-[11px] text-[#64748B]">الحضور</p>
                    <p className="font-mono text-sm font-bold text-[#0D6E52] tabular-nums mt-0.5">
                      {selectedMetrics.attendancePercent !== null
                        ? `${selectedMetrics.attendancePercent}%`
                        : '—'}
                    </p>
                    <p className="text-[10px] text-[#64748B] tabular-nums">
                      {selectedMetrics.attendedCount}/{selectedMetrics.totalSessions} حصة
                    </p>
                  </div>
                  <div className="p-2.5 bg-white border border-[#E5E0D5] rounded-lg">
                    <p className="text-[11px] text-[#64748B]">الواجب والتفاعل</p>
                    <p className="font-mono text-sm font-bold text-[#0F1E2E] tabular-nums mt-0.5">
                      {selectedMetrics.homeworkPercent !== null
                        ? `${selectedMetrics.homeworkPercent}%`
                        : selectedMetrics.engagementPercent !== null
                        ? `${selectedMetrics.engagementPercent}%`
                        : '—'}
                    </p>
                    <p className="text-[10px] text-[#64748B]">متابعة دورية</p>
                  </div>
                </div>

                {selectedMetrics.recentExams.length > 0 && (
                  <div className="pt-2 border-t border-[#E5E0D5] space-y-2">
                    <p className="text-[11px] font-bold text-[#4A5568]">
                      تدرج درجات الامتحانات والتقييمات:
                    </p>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pl-1">
                      {selectedMetrics.recentExams.slice(0, 6).map((ex) => {
                        const t = getPercentageTierLabel(ex.percent, methodology.thresholds);
                        return (
                          <div key={ex.id} className="bg-white p-2 rounded-lg border border-[#E5E0D5] text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#0F1E2E] truncate">
                                {ex.title}
                              </span>
                              <span className={`font-mono font-bold tabular-nums shrink-0 ${t.colorClass}`}>
                                {ex.percent}% ({ex.score}/{ex.maxScore})
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 bg-[#E5E0D5] rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${t.barClass}`}
                                style={{ width: `${ex.percent}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {selectedStudent.dayOneFocusTopic && (
              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0F1E2E]">
                    ملاحظة التسجيل المبدئي (سجل سابق)
                  </span>
                  {selectedStudent.dayOneRecordedDate && (
                    <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
                      {selectedStudent.dayOneRecordedDate}
                    </span>
                  )}
                </div>
                <div className="text-xs text-[#334155] space-y-1">
                  <p>
                    <strong className="text-[#065F46]">نقطة التركيز:</strong>{' '}
                    {selectedStudent.dayOneFocusTopic}
                  </p>
                  {selectedStudent.dayOneWelcomeNote && (
                    <p className="text-[#4A5568] bg-white p-2 rounded-lg border border-[#E5E0D5]">
                      {selectedStudent.dayOneWelcomeNote}
                    </p>
                  )}
                </div>
              </div>
            )}

            {(selectedStudent.attendanceNote || selectedStudent.generalNote) && (
              <div className="text-xs text-[#334155] space-y-1.5 bg-[#FAF8F5] p-3.5 rounded-lg border border-[#E5E0D5]">
                {selectedStudent.attendanceNote && (
                  <p>
                    <strong className="text-[#0F1E2E]">الحضور:</strong>{' '}
                    {selectedStudent.attendanceNote}
                  </p>
                )}
                {selectedStudent.generalNote && (
                  <p>
                    <strong className="text-[#0F1E2E]">ملاحظات:</strong>{' '}
                    {selectedStudent.generalNote}
                  </p>
                )}
              </div>
            )}

            {/* Quick Manual Addition Form for this Student */}
            <form onSubmit={handleAddQuickRecord} className="space-y-3 pt-2 border-t border-[#E5E0D5]">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0F1E2E]">
                <FilePlus2 className="w-4 h-4 text-[#9E7221]" />
                <span>إضافة سجل يدوي سريع للطالب</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={quickRecordType}
                  onChange={(e) => setQuickRecordType(e.target.value as RecordType)}
                  className="px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-medium"
                >
                  {Object.entries(RECORD_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  placeholder="العنوان (مثال: امتحان الشهر)"
                  className="px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                />
              </div>

              {quickRecordType === 'exam_grade' && (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      required
                      value={quickScore}
                      onChange={(e) => setQuickScore(e.target.value)}
                      placeholder="الدرجة"
                      className="px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-mono"
                    />
                    <input
                      type="number"
                      min={1}
                      required
                      value={quickMaxScore}
                      onChange={(e) => setQuickMaxScore(e.target.value)}
                      placeholder="من كام؟ (النهاية العظمى)"
                      className="px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-mono"
                    />
                  </div>
                  {quickLivePct !== null && (
                    <p
                      className={`text-xs font-mono font-bold tabular-nums ${
                        getPercentageTierLabel(quickLivePct).colorClass
                      }`}
                    >
                      النسبة المحسوبة: {quickLivePct}% ({getPercentageTierLabel(quickLivePct).label})
                    </p>
                  )}
                </div>
              )}

              {quickRecordType === 'tuition_payment' && (
                <input
                  type="number"
                  min={0}
                  required
                  value={quickAmount}
                  onChange={(e) => setQuickAmount(e.target.value)}
                  placeholder="المبلغ المدفوع (ج.م)"
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-mono"
                />
              )}

              <input
                type="text"
                value={quickNotes}
                onChange={(e) => setQuickNotes(e.target.value)}
                placeholder="ملاحظة إضافية (اختياري)"
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
              />

              {recordError && (
                <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[11px] font-semibold text-[#B91C1C]">
                  {recordError}
                </div>
              )}

              <button
                type="submit"
                disabled={savingRecord}
                className="w-full py-2 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
              >
                {savingRecord ? 'جاري التسجيل...' : 'تسجيل الإضافة في ملف الطالب'}
              </button>
            </form>

            {/* Student Records History */}
            <div className="pt-2 border-t border-[#E5E0D5]">
              <h4 className="text-xs font-bold text-[#4A5568] mb-3">
                السجل الأكاديمي والمالي ({selectedStudentRecords.length})
              </h4>
              {selectedStudentRecords.length === 0 ? (
                <p className="text-xs text-[#64748B]">لم تُسجل درجات أو مدفوعات لهذا الطالب بعد.</p>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pl-1">
                  {selectedStudentRecords.map((rec) => (
                    <div
                      key={rec.id}
                      className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#0F1E2E]">{rec.title}</div>
                        <div className="text-[#64748B] mt-0.5">
                          {RECORD_TYPE_LABELS[rec.recordType]} ·{' '}
                          <span className="font-mono tabular-nums">{rec.dateLabel}</span>
                        </div>
                        {rec.notes && <div className="text-[#4A5568] mt-1">{rec.notes}</div>}
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="font-mono font-semibold text-[#0D6E52] tabular-nums whitespace-nowrap flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{rec.statusLabel || 'مسجل'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            requestDelete({
                              kind: 'record',
                              id: rec.id,
                              label: rec.title || 'السجل',
                              studentId: rec.studentId,
                              amount: Number(rec.amount) || 0,
                              isPayment: rec.recordType === 'tuition_payment',
                            })
                          }
                          className="p-1 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer shrink-0"
                          title={rec.recordType === 'tuition_payment' ? 'حذف الدفعة' : 'حذف السجل'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Student Session Attendance & Homework History */}
            <div className="pt-2 border-t border-[#E5E0D5]">
              <h4 className="text-xs font-bold text-[#4A5568] mb-3">
                متابعة الحصص اليومية ({selectedStudentSessions.length})
              </h4>
              {selectedStudentSessions.length === 0 ? (
                <p className="text-xs text-[#64748B]">
                  لم يُسجل الطالب في كشوف الحصص اليومية بعد.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pl-1">
                  {selectedStudentSessions.map(({ session: sess, entry }) => {
                    const attColor =
                      entry.attendance === 'حضر'
                        ? 'text-[#0D6E52]'
                        : entry.attendance === 'اعتذر'
                        ? 'text-[#B45309]'
                        : 'text-[#B91C1C]';
                    return (
                      <div
                        key={sess.id}
                        className="p-3 bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#0F1E2E]">
                            {sess.title}{' '}
                            {sess.assessmentType && (
                              <span className="text-[11px] font-normal text-[#8A641E]">
                                ({sess.assessmentType})
                              </span>
                            )}
                          </span>
                          <span className={`font-bold ${attColor}`}>
                            {entry.attendance === 'غاب' ? 'لم يحضر' : entry.attendance}
                          </span>
                        </div>
                        <div className="text-[#64748B] flex flex-wrap items-center gap-x-2">
                          <span className="font-mono tabular-nums">{sess.sessionDate}</span>
                          {entry.examScore !== undefined && (entry.examMaxScore || sess.examMaxScore) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-bold text-[#0B3B32] tabular-nums">
                                الدرجة: {entry.examScore}/{entry.examMaxScore || sess.examMaxScore} (
                                {entry.examPercentage ??
                                  calcExamPercentage(
                                    entry.examScore,
                                    entry.examMaxScore ?? sess.examMaxScore
                                  )}
                                %)
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{entry.homeworkStatus}</span>
                          <span aria-hidden="true">·</span>
                          <span>{entry.studiedStatus}</span>
                          {entry.recitationStatus && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{entry.recitationStatus}</span>
                            </>
                          )}
                          {entry.activityStatus && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{entry.activityStatus}</span>
                            </>
                          )}
                          {entry.tuitionPaidAmount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#8A641E] font-mono">
                                دفع {entry.tuitionPaidAmount} ج.م
                              </span>
                            </>
                          )}
                        </div>
                        {entry.absenceReason && (
                          <p className="text-[#92400E]">السبب: {entry.absenceReason}</p>
                        )}
                        {entry.notes && <p className="text-[#4A5568]">ملاحظة: {entry.notes}</p>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            </>
            )}
          </div>
        )}
          </div>
        </>
      )}

      {reportWorkbenchTarget && (
        <MonthlyParentReportWorkbench
          student={reportWorkbenchTarget.student}
          sessions={sessions}
          records={records}
          groups={groups}
          teacherProfiles={teacherProfiles}
          parentAlerts={parentAlerts}
          methodology={methodology}
          teacherId={methodologyTargetTeacherId}
          ownerId={ownerId}
          auditActor={auditActor}
          isManagerOnly={isManagerOnly}
          initialMonthName={reportWorkbenchTarget.monthName || selectedMonthName}
          initialYear={reportWorkbenchTarget.year || selectedMonthTargetYear}
          onClose={() => setReportWorkbenchTarget(null)}
        />
      )}

      {qrCardData && (
        <StudentQrCard
          student={qrCardData.student}
          url={qrCardData.url}
          onClose={() => setQrCardData(null)}
        />
      )}

      {showFamilyLink && (
        <GuardianFamilyLink
          students={students}
          ownerId={ownerId}
          canManage={Boolean(isCenterAdmin)}
          onEnsureToken={async (student) => {
            try {
              const res = await ensureStudentParentPortalToken({
                student,
                sessions,
                records,
                groups,
                teacherProfiles,
                parentAlerts,
                skipRecentAlertSync: isManagerOnly,
                auditActor,
              });
              return res.token || null;
            } catch {
              return null;
            }
          }}
          onClose={() => setShowFamilyLink(false)}
        />
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-[120] bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E5E0D5] shadow-xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-[#0F1E2E]">تأكيد الحذف</h3>
                <p className="text-xs text-[#4A5568] mt-1 leading-relaxed">
                  سيتم حذف {deleteTarget.label}. أدخل كلمة مرور الأمان للمتابعة.
                </p>
              </div>
            </div>
            <input
              type="password"
              value={deletePasswordInput}
              onChange={(e) => setDeletePasswordInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitDeleteWithPassword();
              }}
              placeholder="كلمة مرور الأمان"
              className="w-full px-3 py-2.5 rounded-xl border border-[#D8D1C4] text-sm focus:outline-none focus:border-[#0B3B32]"
              autoFocus
            />
            {deleteError && (
              <p className="text-[11px] font-semibold text-[#B91C1C]">{deleteError}</p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void submitDeleteWithPassword()}
                className="flex-1 px-4 py-2.5 bg-[#B91C1C] text-white text-sm font-bold rounded-xl hover:bg-[#991B1B] disabled:opacity-50 cursor-pointer"
              >
                {deleteBusy ? 'جارٍ التحقق...' : 'تأكيد الحذف'}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeletePasswordInput('');
                  setDeleteError(null);
                }}
                className="px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-xl hover:border-[#0B3B32] cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
