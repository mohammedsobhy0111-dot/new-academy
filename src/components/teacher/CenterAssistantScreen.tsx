import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  BellRing,
  Bot,
  Check,
  Copy,
  History,
  Minus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  CENTER_ALERT_RULE_LABELS,
  resolveTeacherAlertRules,
  type AlertStatus,
  type AnalysisReportRecord,
  type CenterAlertRuleType,
  type ClassGroup,
  type ClassSession,
  type EnrollmentCard,
  type ParentAlert,
  type PortalRegistration,
  type ResolvedCenterAssistantConfig,
  type Student,
  type StudentRecord,
  type StudentTeacherLink,
  type TeacherProfile,
} from '../../types';
import {
  isRuleEnabledInAssistantConfig,
  renderAssistantTemplate,
  resolveAssistantConfig,
} from '../../utils/assistantConfig';
import type { AuditActorContext } from '../../utils/auditLog';
import {
  computeCenterPulse30DayComparison,
  detectRuleCategoriesFromAlert,
  evaluateAllCenterAssistantRuleAlerts,
  NUMERIC_ONLY_MESSAGE_PREFIX,
  reconcileAllRuleParentAlerts,
  requestCenterAssistantAbsenceMessage,
  resolveAttendanceThresholdFromProfile,
  runAndSaveCenterPulseReport,
} from '../../utils/centerAssistantEngine';
import type { ScopedTeacherContext } from './TeachersRosterManager';

interface CenterAssistantScreenProps {
  parentAlerts: ParentAlert[];
  classSessions: ClassSession[];
  records: StudentRecord[];
  students: Student[];
  groups: ClassGroup[];
  teacherProfiles: TeacherProfile[];
  enrollmentCards: EnrollmentCard[];
  registrations: PortalRegistration[];
  studentLinks: StudentTeacherLink[];
  analysisReports: AnalysisReportRecord[];
  scopedTeacher: ScopedTeacherContext | null;
  isCenterAdmin: boolean;
  assistantConfig?: ResolvedCenterAssistantConfig;
  auditActor: AuditActorContext;
  ownerId: string;
}

const ALERT_STATUS_OPTIONS: AlertStatus[] = ['جديد', 'تم الإرسال', 'تمت المتابعة'];

const RULE_TYPE_OPTIONS: CenterAlertRuleType[] = [
  'attendance',
  'exam',
  'recitation',
  'homework',
  'activity',
  'fees',
];

const ALERT_STATUS_CLASS: Record<AlertStatus, string> = {
  جديد: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  'تم الإرسال': 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  'تمت المتابعة': 'bg-[#ECFDF5] text-[#0D6E52] border-[#A7F3D0]',
};

const CONFIDENCE_CLASS: Record<'عالي' | 'متوسط' | 'ضعيف', string> = {
  عالي: 'bg-[#ECFDF5] text-[#0D6E52] border-[#A7F3D0]',
  متوسط: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  ضعيف: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
};

function PulseDelta({
  current,
  previous,
  unit,
  invertGood = false,
}: {
  current: number;
  previous: number;
  unit: string;
  invertGood?: boolean;
}) {
  const diff = Number((current - previous).toFixed(1));
  if (diff === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-[#64748B]">
        <Minus className="w-3 h-3" />
        مقابل {previous.toLocaleString('en-US')} {unit}
      </span>
    );
  }
  const up = diff > 0;
  const good = invertGood ? !up : up;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-mono tabular-nums font-bold ${
        good ? 'text-[#0D6E52]' : 'text-[#B91C1C]'
      }`}
    >
      {up ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
      {up ? '+' : ''}
      {diff.toLocaleString('en-US')} {unit} (السابق: {previous.toLocaleString('en-US')})
    </span>
  );
}

export const CenterAssistantScreen: React.FC<CenterAssistantScreenProps> = ({
  parentAlerts,
  classSessions,
  records,
  students,
  groups,
  teacherProfiles,
  enrollmentCards,
  registrations,
  studentLinks,
  analysisReports,
  scopedTeacher,
  isCenterAdmin,
  assistantConfig,
  auditActor,
  ownerId,
}) => {
  const cfg = useMemo(() => assistantConfig || resolveAssistantConfig(null), [assistantConfig]);
  const canSeePulse = isCenterAdmin && !scopedTeacher;
  const [activeTab, setActiveTab] = useState<'alerts' | 'pulse'>('alerts');

  // --- Alerts tab state ---
  const [ruleFilter, setRuleFilter] = useState<'الكل' | CenterAlertRuleType>('الكل');
  const [statusFilter, setStatusFilter] = useState<'الكل' | AlertStatus>('الكل');
  const [searchQuery, setSearchQuery] = useState('');
  const [scanningAlerts, setScanningAlerts] = useState(false);
  const [scanSummary, setScanSummary] = useState<string | null>(null);
  const [aiWarning, setAiWarning] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [retryingAiId, setRetryingAiId] = useState<string | null>(null);

  const inFlightScanRef = useRef(false);
  const lastSignatureRef = useRef<string>('');
  const latestSignatureRef = useRef<string>('');
  const pendingRescanRef = useRef(false);
  const [rescanTick, setRescanTick] = useState(0);

  // --- Pulse tab state ---
  const [runningPulse, setRunningPulse] = useState(false);
  const [pulseError, setPulseError] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [compareLeftId, setCompareLeftId] = useState<string>('');
  const [compareRightId, setCompareRightId] = useState<string>('');
  const [deletingReportId, setDeletingReportId] = useState<string | null>(null);

  useEffect(() => {
    if (!canSeePulse && activeTab === 'pulse') {
      setActiveTab('alerts');
    }
  }, [canSeePulse, activeTab]);

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const teacherMap = useMemo(
    () => new Map(teacherProfiles.map((tp) => [tp.id, tp])),
    [teacherProfiles]
  );

  // Evaluate ALL 6 rules from center_settings/assistant_config + teacher_profiles.alertRules
  const ruleEvaluation = useMemo(
    () =>
      evaluateAllCenterAssistantRuleAlerts({
        students,
        classSessions,
        records,
        groups,
        parentAlerts,
        teacherProfiles,
        scopedTeacherId: scopedTeacher?.id || null,
        assistantConfig: cfg,
      }),
    [students, classSessions, records, groups, parentAlerts, teacherProfiles, scopedTeacher, cfg]
  );

  const summaryByStudentId = useMemo(
    () => new Map(ruleEvaluation.absences14d.map((r) => [r.studentId, r])),
    [ruleEvaluation.absences14d]
  );

  const activeProfileRulesSummary = useMemo(() => {
    const targetProfile = scopedTeacher
      ? teacherProfiles.find((tp) => tp.id === scopedTeacher.id)
      : teacherProfiles[0];
    const rules = resolveTeacherAlertRules(targetProfile?.alertRules);
    const absenceLimit = resolveAttendanceThresholdFromProfile(
      scopedTeacher?.id,
      teacherProfiles,
      cfg
    );
    return { rules, absenceLimit };
  }, [scopedTeacher, teacherProfiles, cfg]);

  const scanSignature = useMemo(() => {
    const scopeKey = scopedTeacher?.id || 'admin';
    const candSig = ruleEvaluation.candidates
      .map((c) => `${c.candidateKey}:${c.sourceDate}:${c.priority}`)
      .sort()
      .join('|');
    const cfgSig = [
      cfg.enableAttendanceAlerts ? 1 : 0,
      cfg.enableExamAlerts ? 1 : 0,
      cfg.enableRecitationAlerts ? 1 : 0,
      cfg.enableHomeworkAlerts ? 1 : 0,
      cfg.enableActivityAlerts ? 1 : 0,
      cfg.enableFeesAlerts ? 1 : 0,
      cfg.absenceThreshold,
      cfg.absencePeriodDays,
      cfg.consecutiveAbsenceAlertEnabled ? 1 : 0,
      cfg.consecutiveAbsenceThreshold,
      cfg.examThresholdPercent,
      cfg.examCompareMode,
      cfg.recitationTriggerCount,
      cfg.homeworkTriggerCount,
      cfg.activityTriggerCount,
      cfg.feesDelayDays,
      cfg.feesTreatPartialAsDelay ? 1 : 0,
      cfg.messageMode,
      cfg.recipientScope,
    ].join(',');
    return `${scopeKey}::${cfgSig}::${ruleEvaluation.periodStart}..${ruleEvaluation.periodEnd}::${candSig}`;
  }, [scopedTeacher, ruleEvaluation, cfg]);

  latestSignatureRef.current = scanSignature;

  const executeReconcile = useCallback(async () => {
    if (inFlightScanRef.current) return;
    inFlightScanRef.current = true;
    lastSignatureRef.current = latestSignatureRef.current;
    setScanningAlerts(true);
    setAiWarning(null);
    setScanSummary(null);

    try {
      const res = await reconcileAllRuleParentAlerts({
        candidates: ruleEvaluation.candidates,
        absences14d: ruleEvaluation.absences14d,
        existingParentAlerts: parentAlerts,
        ownerId,
        auditActor,
        assistantConfig: cfg,
      });

      if (res.aiFailedCount > 0) {
        setAiWarning(
          `تعذر توليد الرسالة من الخادم لـ (${res.aiFailedCount}) تنبيه غياب، وتم حفظ التنبيه بالأرقام دون توقف.`
        );
      }

      if (res.createdCount > 0) {
        const parts = RULE_TYPE_OPTIONS.filter((r) => res.createdByRule[r] > 0).map(
          (r) => `${CENTER_ALERT_RULE_LABELS[r]} (${res.createdByRule[r]})`
        );
        setScanSummary(
          `تم إنشاء ${res.createdCount} تنبيه جديد في parent_alerts (${parts.join(' · ')}) وتسجيلها في سجل التدقيق.`
        );
      } else if (res.skippedExistingOpenCount > 0) {
        setScanSummary(
          `جميع الحالات المرصودة (${res.skippedExistingOpenCount}) لها تنبيه مفتوح بالفعل لنفس الطالب ونفس النوع.`
        );
      } else {
        setScanSummary('لا توجد حالات جديدة مطابقة لقواعد التنبيه المفعّلة حالياً.');
      }
    } catch (err) {
      setAiWarning(err instanceof Error ? err.message : 'تعذر مزامنة تنبيهات القواعد.');
    } finally {
      inFlightScanRef.current = false;
      setScanningAlerts(false);
      if (pendingRescanRef.current && latestSignatureRef.current !== lastSignatureRef.current) {
        pendingRescanRef.current = false;
        setRescanTick((t) => t + 1);
      } else {
        pendingRescanRef.current = false;
      }
    }
  }, [ruleEvaluation, parentAlerts, ownerId, auditActor, cfg]);

  useEffect(() => {
    if (activeTab !== 'alerts') return;
    if (lastSignatureRef.current === scanSignature) return;
    if (inFlightScanRef.current) {
      pendingRescanRef.current = true;
      return;
    }
    void executeReconcile();
  }, [activeTab, scanSignature, rescanTick, executeReconcile]);

  // Scoped parent_alerts across ALL 6 alertRules types
  const roleScopedRuleAlerts = useMemo(() => {
    const withRule = parentAlerts
      .map((a) => ({
        alert: a,
        categories: detectRuleCategoriesFromAlert(a),
      }))
      .filter((item) => item.categories.length > 0);

    return canSeePulse
      ? withRule
      : withRule.filter((item) => !scopedTeacher || item.alert.teacherId === scopedTeacher.id);
  }, [parentAlerts, canSeePulse, scopedTeacher]);

  const ruleCounts = useMemo(() => {
    const counts: Record<'الكل' | CenterAlertRuleType, number> = {
      الكل: roleScopedRuleAlerts.length,
      attendance: 0,
      exam: 0,
      recitation: 0,
      homework: 0,
      activity: 0,
      fees: 0,
    };
    roleScopedRuleAlerts.forEach(({ categories }) => {
      categories.forEach((cat) => {
        counts[cat] += 1;
      });
    });
    return counts;
  }, [roleScopedRuleAlerts]);

  const visibleRuleAlerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return roleScopedRuleAlerts
      .filter(({ alert: a, categories }) => {
        if (ruleFilter !== 'الكل' && !categories.includes(ruleFilter)) return false;
        if (statusFilter !== 'الكل' && a.status !== statusFilter) return false;
        if (!q) return true;
        const summary = a.studentId ? summaryByStudentId.get(a.studentId) : undefined;
        const tName = a.teacherId ? teacherMap.get(a.teacherId)?.name || '' : '';
        const grp = summary?.groupName || studentMap.get(a.studentId || '')?.groupName || '';
        const ruleNames = categories.map((c) => CENTER_ALERT_RULE_LABELS[c]).join(' ');
        return (
          (a.studentName || '').toLowerCase().includes(q) ||
          grp.toLowerCase().includes(q) ||
          tName.toLowerCase().includes(q) ||
          (a.title || '').toLowerCase().includes(q) ||
          ruleNames.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const order: Record<AlertStatus, number> = {
          جديد: 0,
          'تم الإرسال': 1,
          'تمت المتابعة': 2,
        };
        const diff = (order[a.alert.status] ?? 9) - (order[b.alert.status] ?? 9);
        if (diff !== 0) return diff;
        const ta = a.alert.createdAt?.toMillis ? a.alert.createdAt.toMillis() : 0;
        const tb = b.alert.createdAt?.toMillis ? b.alert.createdAt.toMillis() : 0;
        return tb - ta;
      });
  }, [
    roleScopedRuleAlerts,
    ruleFilter,
    statusFilter,
    searchQuery,
    summaryByStudentId,
    teacherMap,
    studentMap,
  ]);

  const handleCopyMessage = async (alertId: string, text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(alertId);
      setTimeout(() => {
        setCopiedId((prev) => (prev === alertId ? null : prev));
      }, 2200);
    } catch {
      setAiWarning('تعذر النسخ التلقائي إلى الحافظة.');
    }
  };

  const handleChangeAlertStatus = async (alert: ParentAlert, nextStatus: AlertStatus) => {
    setUpdatingId(alert.id);
    try {
      await updateDoc(doc(db, 'parent_alerts', alert.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `parent_alerts/${alert.id}`);
    } finally {
      setUpdatingId(null);
    }
  };

  const handleRetryAlertMessage = async (alert: ParentAlert) => {
    const summary = alert.studentId ? summaryByStudentId.get(alert.studentId) : undefined;
    const tName =
      summary?.teacherName ||
      (alert.teacherId ? teacherMap.get(alert.teacherId)?.name : '') ||
      '';
    const gName =
      summary?.groupName || studentMap.get(alert.studentId || '')?.groupName || '';
    const count = summary?.absenceCount || cfg.absenceThreshold;
    const dates = summary?.dates.length ? summary.dates : [ruleEvaluation.periodEnd];

    setRetryingAiId(alert.id);
    setAiWarning(null);
    try {
      if (cfg.messageMode === 'template') {
        const rendered = renderAssistantTemplate(cfg.messageTemplate, {
          studentName: alert.studentName,
          count,
          ruleTitle: 'الغياب',
          groupName: gName,
          teacherName: tName,
          periodDays: cfg.absencePeriodDays,
          dates,
          threshold: cfg.absenceThreshold,
          gradeLevel: studentMap.get(alert.studentId || '')?.gradeLevel || '',
        });
        await updateDoc(doc(db, 'parent_alerts', alert.id), {
          message: rendered.slice(0, 1200),
          updatedAt: serverTimestamp(),
        });
        return;
      }

      const res = await requestCenterAssistantAbsenceMessage({
        studentName: alert.studentName,
        groupName: gName,
        teacherName: tName,
        absenceCount: count,
        dates,
        absenceReasons: summary?.absenceReasons,
      });

      if (!res.ok) {
        setAiWarning(res.error);
        return;
      }

      await updateDoc(doc(db, 'parent_alerts', alert.id), {
        message: res.message.slice(0, 1200),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      setAiWarning(err instanceof Error ? err.message : 'تعذر إعادة توليد الرسالة.');
    } finally {
      setRetryingAiId(null);
    }
  };

  // --- Center Pulse 30-day Live Calculation ---
  const livePulse = useMemo(
    () =>
      computeCenterPulse30DayComparison({
        enrollmentCards,
        registrations,
        studentLinks,
        students,
        classSessions,
        teacherProfiles,
      }),
    [enrollmentCards, registrations, studentLinks, students, classSessions, teacherProfiles]
  );

  const displayedReport = useMemo(() => {
    if (selectedReportId) {
      const found = analysisReports.find((r) => r.id === selectedReportId);
      if (found) return found;
    }
    return analysisReports[0] || null;
  }, [analysisReports, selectedReportId]);

  useEffect(() => {
    if (analysisReports.length >= 2) {
      if (!compareLeftId || !analysisReports.some((r) => r.id === compareLeftId)) {
        setCompareLeftId(analysisReports[0].id);
      }
      if (!compareRightId || !analysisReports.some((r) => r.id === compareRightId)) {
        setCompareRightId(analysisReports[1].id);
      }
    }
  }, [analysisReports, compareLeftId, compareRightId]);

  const compareLeft = analysisReports.find((r) => r.id === compareLeftId) || null;
  const compareRight = analysisReports.find((r) => r.id === compareRightId) || null;

  const handleRunPulse = async () => {
    setPulseError(null);
    setRunningPulse(true);
    try {
      const saved = await runAndSaveCenterPulseReport({
        pulse: livePulse,
        ownerId,
      });
      setSelectedReportId(saved.id);
    } catch (err) {
      setPulseError(
        err instanceof Error ? err.message : 'تعذر تحليل نبض السنتر الآن، تأكد من اتصال الخادم.'
      );
    } finally {
      setRunningPulse(false);
    }
  };

  const handleDeleteReport = async (rep: AnalysisReportRecord) => {
    setPulseError(null);
    setDeletingReportId(rep.id);
    confirmDelete({
      label: `تقرير التحليل`,
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: async () => {

    try {
      await deleteDoc(doc(db, 'analysis_reports', rep.id));
      if (selectedReportId === rep.id) setSelectedReportId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `analysis_reports/${rep.id}`);
    } finally {
      setDeletingReportId(null);
    }      },
    });

  };

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header + Sub-tabs */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-[#0F1E2E]">مساعد السنتر</h2>
              <p className="text-xs text-[#64748B]">
                {canSeePulse
                  ? 'رصد تلقائي لجميع قواعد teacher_profiles.alertRules إلى parent_alerts + تحليل نبض السنتر آخر 30 يوم.'
                  : 'رصد تلقائي لطلابك وفق جميع قواعد التنبيه (غياب، امتحان، تسميع، واجب، نشاط، مصاريف).'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('alerts')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'alerts'
                  ? 'bg-[#0B3B32] text-white'
                  : 'bg-[#FAF8F5] border border-[#E5E0D5] text-[#0F1E2E] hover:border-[#0B3B32]'
              }`}
            >
              <BellRing className="w-4 h-4" />
              <span>التنبيهات ({roleScopedRuleAlerts.length})</span>
            </button>

            {canSeePulse && (
              <button
                type="button"
                onClick={() => setActiveTab('pulse')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'pulse'
                    ? 'bg-[#0B3B32] text-white'
                    : 'bg-[#FAF8F5] border border-[#E5E0D5] text-[#0F1E2E] hover:border-[#0B3B32]'
                }`}
              >
                <Activity className="w-4 h-4" />
                <span>نبض السنتر</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* TAB 1: ALL 6 RULES ALERTS (teacher_profiles.alertRules -> parent_alerts) */}
      {activeTab === 'alerts' && (
        <div className="space-y-5">
          {/* Controls & Active Rules Strip */}
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-[#0F1E2E]">
                فحص القواعد المفعّلة من إعدادات مساعد السنتر (نافذة الغياب: {ruleEvaluation.periodStart} إلى {ruleEvaluation.periodEnd})
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#4A5568]">
                <span>
                  الغياب:{' '}
                  {!cfg.enableAttendanceAlerts ||
                  activeProfileRulesSummary.rules.attendanceRule === 'off'
                    ? 'متوقف'
                    : `${cfg.absenceThreshold}+ / ${cfg.absencePeriodDays} يوم${
                        cfg.consecutiveAbsenceAlertEnabled
                          ? ` (أو ${cfg.consecutiveAbsenceThreshold} متتالي)`
                          : ''
                      }`}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  الامتحان:{' '}
                  {!cfg.enableExamAlerts || activeProfileRulesSummary.rules.examRule === 'off'
                    ? 'متوقف'
                    : `أقل من ${cfg.examThresholdPercent}% (${
                        cfg.examCompareMode === 'student_average' ? 'من متوسط الطالب' : 'من الكاملة'
                      })`}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  التسميع:{' '}
                  {isRuleEnabledInAssistantConfig('recitation', cfg)
                    ? `مفعّل (${cfg.recitationTriggerCount}+)`
                    : 'متوقف'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  الواجب:{' '}
                  {isRuleEnabledInAssistantConfig('homework', cfg)
                    ? `مفعّل (${cfg.homeworkTriggerCount}+)`
                    : 'متوقف'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  النشاط:{' '}
                  {isRuleEnabledInAssistantConfig('activity', cfg)
                    ? `مفعّل (${cfg.activityTriggerCount}+)`
                    : 'متوقف'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  المصاريف:{' '}
                  {isRuleEnabledInAssistantConfig('fees', cfg)
                    ? `تأخير ${cfg.feesDelayDays}+ يوم${cfg.feesTreatPartialAsDelay ? ' + جزئي' : ''}`
                    : 'متوقف'}
                </span>
              </div>
              <p className="text-[11px] text-[#64748B]">
                أسلوب الرسالة: {cfg.messageMode === 'template' ? 'قالب ثابت (بدون AI)' : 'الذكاء الاصطناعي'} · المستلم:{' '}
                {cfg.recipientScope === 'manager_only' ? 'المدير فقط (متابعة داخلية)' : 'المدير وولي الأمر'} · بدون تكرار تنبيه مفتوح لنفس الطالب والنوع.
              </p>
            </div>

            <button
              type="button"
              disabled={scanningAlerts}
              onClick={() => void executeReconcile()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0B3B32] text-white text-xs font-bold hover:bg-[#092E27] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanningAlerts ? 'animate-spin' : ''}`} />
              <span>{scanningAlerts ? 'جاري فحص القواعد...' : 'فحص وتحديث كل التنبيهات'}</span>
            </button>
          </div>

          {scanSummary && (
            <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-xl px-4 py-3 text-xs font-semibold">
              {scanSummary}
            </div>
          )}

          {aiWarning && (
            <div className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-xl px-4 py-3 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{aiWarning}</span>
            </div>
          )}

          {/* Rule Type & Status Filters */}
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-[#E5E0D5]">
              {(['الكل', ...RULE_TYPE_OPTIONS] as const).map((ruleKey) => {
                const active = ruleFilter === ruleKey;
                const label =
                  ruleKey === 'الكل' ? 'كل الأنواع' : CENTER_ALERT_RULE_LABELS[ruleKey];
                return (
                  <button
                    key={ruleKey}
                    type="button"
                    onClick={() => setRuleFilter(ruleKey)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#0B3B32] text-white'
                        : 'bg-[#FAF8F5] border border-[#E5E0D5] text-[#4A5568] hover:border-[#0B3B32]'
                    }`}
                  >
                    {label} ({ruleCounts[ruleKey]})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(['الكل', ...ALERT_STATUS_OPTIONS] as const).map((st) => {
                  const active = statusFilter === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#0F1E2E] text-white'
                          : 'bg-[#FAF8F5] border border-[#E5E0D5] text-[#4A5568]'
                      }`}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-[#64748B] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالطالب أو الجروب أو نوع التنبيه..."
                  className="w-full pr-9 pl-3 py-2 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] text-xs text-[#0F1E2E] focus:outline-none focus:border-[#0B3B32]"
                />
              </div>
            </div>
          </div>

          {/* Alerts Table */}
          <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
            {visibleRuleAlerts.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-bold text-[#0F1E2E]">
                  لا توجد تنبيهات مطابقة حالياً
                </p>
                <p className="text-xs text-[#64748B]">
                  عند تحقق أي قاعدة مفعّلة في teacher_profiles.alertRules سيُنشأ تنبيه واحد في parent_alerts ويظهر هنا مع نص جاهز للنسخ.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5E0D5] bg-[#FAF8F5] text-[11px] font-bold text-[#64748B]">
                      <th className="py-3 px-4">الطالب</th>
                      <th className="py-3 px-4">نوع القاعدة والتفاصيل</th>
                      <th className="py-3 px-4">الجروب / المدرس</th>
                      <th className="py-3 px-4">الرسالة المقترحة (يدوي)</th>
                      <th className="py-3 px-4">الحالة</th>
                      <th className="py-3 px-4 text-left">نسخ الرسالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E0D5] text-xs">
                    {visibleRuleAlerts.map(({ alert: al, categories }) => {
                      const summary = al.studentId
                        ? summaryByStudentId.get(al.studentId)
                        : undefined;
                      const stObj = al.studentId ? studentMap.get(al.studentId) : undefined;
                      const groupLabel = summary?.groupName || stObj?.groupName || 'غير محدد';
                      const teacherLabel =
                        summary?.teacherName ||
                        (al.teacherId ? teacherMap.get(al.teacherId)?.name : '') ||
                        'غير محدد';
                      const ruleLabel = categories
                        .map((c) => CENTER_ALERT_RULE_LABELS[c])
                        .join(' · ');
                      const isNumericOnly = (al.message || '').startsWith(
                        NUMERIC_ONLY_MESSAGE_PREFIX
                      );
                      const cleanCopyMessage = isNumericOnly ? '' : al.message || '';

                      return (
                        <tr key={al.id} className="align-top hover:bg-[#FAF8F5]/50">
                          <td className="py-3.5 px-4">
                            <p className="font-bold text-[#0F1E2E]">{al.studentName}</p>
                            {cfg.recipientScope === 'manager_only' ? (
                              <p className="text-[11px] text-[#64748B] mt-0.5">متابعة داخلية للمدير</p>
                            ) : (
                              al.parentPhone && (
                                <p className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                                  {al.parentPhone}
                                </p>
                              )
                            )}
                          </td>
                          <td className="py-3.5 px-4 max-w-[230px]">
                            <p className="font-bold text-[#0F1E2E]">{ruleLabel}</p>
                            <p className="text-[11px] text-[#4A5568] mt-0.5">{al.title}</p>
                            <p className="text-[11px] font-bold mt-1">
                              <span
                                className={
                                  al.priority === 'عاجل'
                                    ? 'text-[#B91C1C]'
                                    : al.priority === 'مهم'
                                    ? 'text-[#B45309]'
                                    : 'text-[#64748B]'
                                }
                              >
                                أولوية: {al.priority}
                              </span>
                            </p>
                            {categories.includes('attendance') &&
                              summary &&
                              summary.absenceReasons.length > 0 && (
                                <p className="text-[11px] text-[#64748B] mt-0.5">
                                  السبب: {summary.absenceReasons.join(' · ')}
                                </p>
                              )}
                          </td>
                          <td className="py-3.5 px-4">
                            <p className="text-[#0F1E2E] font-medium">{groupLabel}</p>
                            <p className="text-[11px] text-[#64748B] mt-0.5">{teacherLabel}</p>
                          </td>
                          <td className="py-3.5 px-4 max-w-xs">
                            {isNumericOnly ? (
                              <div className="space-y-1.5">
                                <p className="text-[11px] text-[#B45309] font-semibold">
                                  معروض بالأرقام فقط (تعذر توليد الرسالة من الخادم)
                                </p>
                                <p className="text-[11px] text-[#4A5568] leading-relaxed">
                                  {al.message.replace(NUMERIC_ONLY_MESSAGE_PREFIX, '')}
                                </p>
                                <button
                                  type="button"
                                  disabled={retryingAiId === al.id}
                                  onClick={() => void handleRetryAlertMessage(al)}
                                  className="text-[11px] font-bold text-[#0B3B32] underline cursor-pointer"
                                >
                                  {retryingAiId === al.id ? 'جاري المحاولة...' : 'إعادة توليد الرسالة'}
                                </button>
                              </div>
                            ) : (
                              <p className="text-xs text-[#0F1E2E] leading-relaxed whitespace-pre-line">
                                {al.message}
                              </p>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <select
                              disabled={updatingId === al.id}
                              value={al.status}
                              onChange={(e) =>
                                void handleChangeAlertStatus(al, e.target.value as AlertStatus)
                              }
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                ALERT_STATUS_CLASS[al.status]
                              }`}
                            >
                              {ALERT_STATUS_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3.5 px-4 text-left">
                            <button
                              type="button"
                              disabled={!cleanCopyMessage}
                              onClick={() => void handleCopyMessage(al.id, cleanCopyMessage)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E0D5] bg-white text-xs font-bold text-[#0B3B32] hover:border-[#0B3B32] disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              {copiedId === al.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
                                  <span>تم النسخ</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>نسخ الرسالة</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CENTER PULSE («نبض السنتر» — Admin Only, analysis_reports) */}
      {activeTab === 'pulse' && canSeePulse && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                مقارنة آخر 30 يوم ({livePulse.periodStart} ← {livePulse.periodEnd}) بآخر 30 يوم قبلهم (
                {livePulse.prevPeriodStart} ← {livePulse.prevPeriodEnd})
              </h3>
              <p className="text-xs text-[#64748B]">
                مصادر البيانات: enrollment_cards · portal_registrations · student_teacher · students · class_sessions
              </p>
            </div>

            <button
              type="button"
              disabled={runningPulse}
              onClick={() => void handleRunPulse()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B3B32] text-white text-sm font-bold hover:bg-[#092E27] disabled:opacity-60 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#F5D08A]" />
              <span>{runningPulse ? 'جاري تحليل نبض السنتر...' : 'تحليل وحفظ نبض السنتر'}</span>
            </button>
          </div>

          {pulseError && (
            <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl px-4 py-3 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{pulseError}</span>
            </div>
          )}

          {/* Live 30d vs Prev 30d KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-1">
              <p className="text-xs font-medium text-[#64748B]">الحضور (enrollment_cards)</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#0F1E2E]">
                {livePulse.currentMetrics.attendancePercent}%
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#4A5568]">
                حضور {livePulse.currentMetrics.attendedCount} من أصل{' '}
                {livePulse.currentMetrics.totalSessions} حصة
              </p>
              <PulseDelta
                current={livePulse.currentMetrics.attendancePercent}
                previous={livePulse.previousMetrics.attendancePercent}
                unit="%"
              />
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-1">
              <p className="text-xs font-medium text-[#64748B]">
                الواجب ومتوسط الامتحانات (enrollment_cards)
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#0F1E2E]">
                {livePulse.currentMetrics.homeworkPercent}% · {livePulse.currentMetrics.examAvgPercent}%
              </p>
              <p className="text-[11px] text-[#64748B]">الواجب % · متوسط الامتحانات %</p>
              <PulseDelta
                current={livePulse.currentMetrics.examAvgPercent}
                previous={livePulse.previousMetrics.examAvgPercent}
                unit="% امتحان"
              />
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-1">
              <p className="text-xs font-medium text-[#64748B]">
                التحصيل المالي (students.tuitionAmountPaid / Due)
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#0F1E2E]">
                {livePulse.currentMetrics.collectionPercent}%
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#4A5568]">
                {livePulse.currentMetrics.tuitionAmountPaid.toLocaleString('en-US')} /{' '}
                {livePulse.currentMetrics.tuitionAmountDue.toLocaleString('en-US')} ج.م
              </p>
              <PulseDelta
                current={livePulse.currentMetrics.tuitionAmountPaid}
                previous={livePulse.previousMetrics.tuitionAmountPaid}
                unit="ج.م"
              />
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-1">
              <p className="text-xs font-medium text-[#64748B]">الطلبة الجدد (portal_registrations)</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#0F1E2E]">
                {livePulse.currentMetrics.newRegistrationsCount}
              </p>
              <PulseDelta
                current={livePulse.currentMetrics.newRegistrationsCount}
                previous={livePulse.previousMetrics.newRegistrationsCount}
                unit="طالب"
              />
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-1">
              <p className="text-xs font-medium text-[#64748B]">
                المنسحبون (student_teacher = منسحب)
              </p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#0F1E2E]">
                {livePulse.currentMetrics.droppedLinksCount}
              </p>
              <PulseDelta
                current={livePulse.currentMetrics.droppedLinksCount}
                previous={livePulse.previousMetrics.droppedLinksCount}
                unit="طالب"
                invertGood
              />
            </div>

            <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-1">
              <p className="text-xs font-medium text-[#64748B]">الحصص والبطاقات المرصودة</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#0F1E2E]">
                {livePulse.currentMetrics.sessionsCount} حصة
              </p>
              <p className="text-[11px] font-mono tabular-nums text-[#64748B]">
                بطاقات: {livePulse.currentMetrics.cardsCount} (السابق: {livePulse.previousMetrics.cardsCount})
              </p>
            </div>
          </div>

          {/* Per-teacher attendance from class_sessions */}
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3">
            <h4 className="text-xs font-bold text-[#0F1E2E]">
              متوسط حضور كل مدرس من سجل الحصص (آخر 30 يوم مقابل الـ 30 يوم قبلهم)
            </h4>
            {livePulse.teacherAttendanceBreakdown.length === 0 ? (
              <p className="text-xs text-[#64748B]">لا توجد حصص مسجلة للمدرسين في الفترة.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5E0D5] text-[#64748B]">
                      <th className="py-2 px-3">المدرس</th>
                      <th className="py-2 px-3">المادة</th>
                      <th className="py-2 px-3">عدد الحصص</th>
                      <th className="py-2 px-3">متوسط الحضور (30 يوم)</th>
                      <th className="py-2 px-3">الـ 30 يوم السابقين</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E0D5]">
                    {livePulse.teacherAttendanceBreakdown.map((t) => (
                      <tr key={t.teacherId}>
                        <td className="py-2.5 px-3 font-bold text-[#0F1E2E]">{t.teacherName}</td>
                        <td className="py-2.5 px-3 text-[#4A5568]">{t.subject}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">{t.sessionsCount}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-[#0B3B32]">
                          {t.attendancePercent}%
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#64748B]">
                          {t.prevAttendancePercent}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Saved 4-Part AI Pulse Report */}
          {displayedReport ? (
            <div className="bg-white border border-[#0B3B32]/30 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E0D5]">
                <div>
                  <p className="text-xs font-bold text-[#8A641E]">
                    تقرير نبض السنتر ({displayedReport.periodStart} ← {displayedReport.periodEnd})
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-[#64748B]">
                    محفوظ في analysis_reports بتاريخ: {displayedReport.reportDate}
                  </p>
                </div>
                <span
                  className={`px-3 py-1 rounded-lg border text-xs font-bold ${
                    CONFIDENCE_CLASS[displayedReport.confidenceLevel]
                  }`}
                >
                  درجة الثقة: {displayedReport.confidenceLevel}
                </span>
              </div>

              {displayedReport.insufficientData && (
                <div className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] rounded-xl px-4 py-3 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    البيانات المتاحة للمقارنة في إحدى الفترتين غير كافية للجزم الكامل بالأسباب.
                  </span>
                </div>
              )}

              <div className="space-y-2">
                <h4 className="text-sm font-bold text-[#0B3B32]">١. اللي اتغير بالأرقام</h4>
                <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 text-sm text-[#0F1E2E] leading-relaxed whitespace-pre-line">
                  {displayedReport.changesSummary}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-sm font-bold text-[#0B3B32]">
                  ٢. السبب المحتمل (الثقة: {displayedReport.confidenceLevel})
                </h4>
                <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 text-sm text-[#0F1E2E] leading-relaxed whitespace-pre-line">
                  {displayedReport.probableCause}
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-bold text-[#0B3B32]">
                  ٣. ثلاث اقتراحات مرتبة بالتكلفة والأثر
                </h4>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  {displayedReport.recommendations.map((rec, i) => (
                    <div
                      key={`${displayedReport.id}_r_${i}`}
                      className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-lg bg-[#0B3B32] text-[#F5D08A] text-xs font-bold font-mono flex items-center justify-center shrink-0">
                            {rec.rank || i + 1}
                          </span>
                          <h5 className="text-sm font-bold text-[#0F1E2E]">{rec.title}</h5>
                        </div>
                        <p className="text-xs text-[#4A5568] leading-relaxed">{rec.action}</p>
                      </div>

                      <div className="space-y-1 pt-2.5 border-t border-[#E5E0D5] text-[11px]">
                        <p>
                          <span className="font-bold text-[#8A641E]">الرقم الداعم:</span>{' '}
                          {rec.supportingMetric}
                        </p>
                        <p>
                          <span className="font-bold text-[#64748B]">التكلفة:</span>{' '}
                          {rec.estimatedCost}
                        </p>
                        <p className="text-[#0D6E52] font-semibold">
                          <span className="font-bold">الأثر المتوقع:</span> {rec.expectedImpact}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-sm font-bold text-[#0B3B32]">٤. رقم واحد تتابعه الشهر الجاي</h4>
                <div className="bg-[#0B3B32] text-white rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[#F5D08A] text-sm font-bold">
                      <Target className="w-4 h-4" />
                      <span>{displayedReport.nextMonthMetric.metricLabel}</span>
                    </div>
                    <p className="text-xs text-[#E2E8F0]">
                      {displayedReport.nextMonthMetric.rationale}
                    </p>
                  </div>
                  <div className="bg-white/10 border border-white/15 rounded-xl px-4 py-2 text-center">
                    <p className="text-[11px] text-[#E2E8F0]">المستهدف</p>
                    <p className="text-lg font-bold font-mono tabular-nums text-[#F5D08A]">
                      {displayedReport.nextMonthMetric.targetValue}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-dashed border-[#CBD5E1] rounded-2xl p-8 text-center space-y-2">
              <Sparkles className="w-7 h-7 text-[#0B3B32] mx-auto" />
              <p className="text-sm font-bold text-[#0F1E2E]">لا توجد تقارير نبض محفوظة بعد</p>
              <p className="text-xs text-[#64748B]">
                اضغط على «تحليل وحفظ نبض السنتر» بالأعلى لتوليد التحليل وحفظه في analysis_reports.
              </p>
            </div>
          )}

          {/* Saved Reports History & Comparison */}
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-[#E5E0D5]">
              <History className="w-4 h-4 text-[#0B3B32]" />
              <h4 className="text-sm font-bold text-[#0F1E2E]">
                تقارير نبض السنتر المحفوظة في analysis_reports ({analysisReports.length})
              </h4>
            </div>

            {analysisReports.length >= 2 && compareLeft && compareRight && (
              <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                  <span className="inline-flex items-center gap-1.5 text-[#0F1E2E]">
                    <ArrowLeftRight className="w-4 h-4 text-[#0B3B32]" />
                    مقارنة تقريرين:
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={compareLeftId}
                      onChange={(e) => setCompareLeftId(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E5E0D5] bg-white text-xs"
                    >
                      {analysisReports.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.reportDate} ({r.periodStart}..{r.periodEnd})
                        </option>
                      ))}
                    </select>
                    <span>مقابل</span>
                    <select
                      value={compareRightId}
                      onChange={(e) => setCompareRightId(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E5E0D5] bg-white text-xs"
                    >
                      {analysisReports.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.reportDate} ({r.periodStart}..{r.periodEnd})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#E5E0D5] text-[#64748B]">
                        <th className="py-2 px-3">المؤشر</th>
                        <th className="py-2 px-3">{compareLeft.reportDate}</th>
                        <th className="py-2 px-3">{compareRight.reportDate}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E0D5] font-mono tabular-nums">
                      <tr>
                        <td className="py-2 px-3 font-sans font-bold">نسبة الحضور</td>
                        <td className="py-2 px-3">{compareLeft.currentMetrics.attendancePercent}%</td>
                        <td className="py-2 px-3">{compareRight.currentMetrics.attendancePercent}%</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans font-bold">التحصيل %</td>
                        <td className="py-2 px-3">{compareLeft.currentMetrics.collectionPercent}%</td>
                        <td className="py-2 px-3">{compareRight.currentMetrics.collectionPercent}%</td>
                      </tr>
                      <tr>
                        <td className="py-2 px-3 font-sans font-bold">الطلبة الجدد / المنسحبين</td>
                        <td className="py-2 px-3">
                          {compareLeft.currentMetrics.newRegistrationsCount} /{' '}
                          {compareLeft.currentMetrics.droppedLinksCount}
                        </td>
                        <td className="py-2 px-3">
                          {compareRight.currentMetrics.newRegistrationsCount} /{' '}
                          {compareRight.currentMetrics.droppedLinksCount}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {analysisReports.length === 0 ? (
              <p className="text-xs text-[#64748B]">لا توجد تقارير محفوظة بعد.</p>
            ) : (
              <div className="divide-y divide-[#E5E0D5]">
                {analysisReports.map((rep) => (
                  <div
                    key={rep.id}
                    className={`py-3 px-3 rounded-xl flex items-center justify-between gap-3 ${
                      displayedReport?.id === rep.id ? 'bg-[#FAF5EB]' : 'hover:bg-[#FAF8F5]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedReportId(rep.id)}
                      className="flex-1 text-right space-y-0.5 cursor-pointer"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-[#0F1E2E] font-mono tabular-nums">
                          {rep.reportDate}
                        </span>
                        <span className="text-[#64748B] font-mono tabular-nums">
                          ({rep.periodStart} ← {rep.periodEnd})
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-bold ${
                            CONFIDENCE_CLASS[rep.confidenceLevel]
                          }`}
                        >
                          {rep.confidenceLevel}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#4A5568] font-mono tabular-nums">
                        حضور {rep.currentMetrics.attendancePercent}% · تحصيل{' '}
                        {rep.currentMetrics.collectionPercent}% · متابعة:{' '}
                        {rep.nextMonthMetric.metricLabel}
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={deletingReportId === rep.id}
                      onClick={() => void handleDeleteReport(rep)}
                      className="p-1.5 rounded-lg border border-[#E5E0D5] bg-white text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
