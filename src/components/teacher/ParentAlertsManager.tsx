import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  BookOpen,
  Calendar,
  Check,
  ClipboardCheck,
  Copy,
  Edit3,
  ExternalLink,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  Settings2,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Unplug,
  UserCheck,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import {
  ACADEMIC_MONTH_OPTIONS,
  buildWhatsAppUrl,
  CALENDAR_MONTH_NAME_TO_NUMBER,
  CENTER_ALERT_RULE_LABELS,
  createDocId,
  DEFAULT_TEACHER_PROFILES,
  DEFAULT_WHATSAPP_CONFIG,
  FIELD_LIMITS,
  normalizePhoneForWhatsApp,
  resolveTeacherAlertRules,
  type AlertPriority,
  type AlertStatus,
  type CenterAlertRuleType,
  type CenterWhatsAppConfig,
  type ClassGroup,
  type ClassSession,
  type ParentAlert,
  type PortalRegistration,
  type Student,
  type StudentRecord,
  type TeacherPageTab,
  type TeacherProfile,
  type TeacherTemplatesSet,
  type WhatsAppLaunchMode,
} from '../../types';
import { recordAuditLog, type AuditActorContext } from '../../utils/auditLog';
import {
  extractMethodologyFromPageTabs,
  type TeacherMethodologyConfig,
} from '../../utils/methodologyConfig';
import {
  buildParentPortalUrl,
  ensureStudentParentPortalToken,
  regenerateStudentParentPortalToken,
} from '../../utils/parentPortalToken';
import { buildPortalUrl } from '../../utils/portalUrls';
import {
  buildCenterRuleAlertDocId,
  detectRuleCategoriesFromAlert,
  findOpenRuleAlert,
  hasOpenRuleAlert,
  scanAllRuleAlertTriggers,
  type CenterRuleAlertCandidate,
} from '../../utils/teacherAutomation';
import {
  compileMonthlyReportsForStudents,
  loadAutoMonthlyReportsEnabled,
  queueMonthlyReportsToFirestore,
  resolveMonthNumberFromLabel,
  type CompiledMonthlyReportItem,
} from '../../utils/monthlyReportAutomation';
import { syncStudentsProgressToCards } from '../../utils/studentCardSync';
import {
  DEFAULT_WELCOME_ALERT_TEMPLATE,
  renderWelcomeAlertTemplate,
  resolveAssistantConfig,
  WELCOME_TEMPLATE_VARIABLES,
} from '../../utils/assistantConfig';
import type { ResolvedCenterAssistantConfig } from '../../types';
import { MethodologySettingsPanel } from './MethodologySettingsPanel';
import type { ScopedTeacherContext } from './TeachersRosterManager';
import { MonthlyParentReportWorkbench } from './MonthlyParentReportWorkbench';
import {
  findMonthlyReportStateRecord,
  isMonthlyReportStateRecord,
  parseMonthlyReportTeacherState,
} from '../../utils/monthlyParentReport';

interface ParentAlertsManagerProps {
  alerts: ParentAlert[];
  students: Student[];
  sessions?: ClassSession[];
  records?: StudentRecord[];
  registrations?: PortalRegistration[];
  groups?: ClassGroup[];
  whatsAppConfig?: CenterWhatsAppConfig;
  scopedTeacher?: ScopedTeacherContext | null;
  teacherProfiles?: TeacherProfile[];
  teacherPageTabs?: TeacherPageTab[];
  isCenterAdmin?: boolean;
  initialFilter?: 'all' | 'pending' | 'sent' | 'absence' | 'reports';
  onOpenSession?: (sessionId: string) => void;
  onOpenStudent?: (studentId: string) => void;
  auditActor?: AuditActorContext;
  ownerId: string;
  assistantConfig?: ResolvedCenterAssistantConfig;
  activeTemplates?: TeacherTemplatesSet;
}

type BridgeStatus = 'disconnected' | 'connecting' | 'qr' | 'connected' | 'error';

interface BridgeSnapshot {
  status: BridgeStatus;
  qrDataUrl: string | null;
  pairingCode: string | null;
  phoneNumber: string | null;
  displayName: string | null;
  errorMessage: string | null;
  updatedAt?: string;
}

const DEFAULT_BRIDGE: BridgeSnapshot = {
  status: 'disconnected',
  qrDataUrl: null,
  pairingCode: null,
  phoneNumber: null,
  displayName: null,
  errorMessage: null,
};

const COUNTRY_CODES = [
  { code: '20', label: 'مصر (+20)' },
  { code: '966', label: 'السعودية (+966)' },
  { code: '971', label: 'الإمارات (+971)' },
  { code: '965', label: 'الكويت (+965)' },
  { code: '974', label: 'قطر (+974)' },
  { code: '962', label: 'الأردن (+962)' },
];

export const ParentAlertsManager: React.FC<ParentAlertsManagerProps> = ({
  alerts,
  students,
  sessions = [],
  records = [],
  registrations = [],
  groups = [],
  whatsAppConfig = DEFAULT_WHATSAPP_CONFIG,
  scopedTeacher = null,
  teacherProfiles = DEFAULT_TEACHER_PROFILES,
  teacherPageTabs = [],
  isCenterAdmin = true,
  initialFilter = 'all',
  onOpenSession,
  onOpenStudent,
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
  // WhatsApp linking config state (Center Admin only)
  const [showWaSetup, setShowWaSetup] = useState(
    Boolean(isCenterAdmin && !whatsAppConfig.centerPhone)
  );
  const [centerPhone, setCenterPhone] = useState(whatsAppConfig.centerPhone || '');
  const [countryCode, setCountryCode] = useState(whatsAppConfig.countryCode || '20');
  const [launchMode, setLaunchMode] = useState<WhatsAppLaunchMode>(
    whatsAppConfig.launchMode || 'web'
  );
  const [signature, setSignature] = useState(
    whatsAppConfig.signature ?? 'سنتر نيو أكاديمي'
  );
  const [savingWaConfig, setSavingWaConfig] = useState(false);
  const [waConfigSaved, setWaConfigSaved] = useState(false);

  // In-platform Baileys QR Linked-Device bridge state
  const [bridge, setBridge] = useState<BridgeSnapshot>(DEFAULT_BRIDGE);
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const [bridgeFeedback, setBridgeFeedback] = useState<string | null>(null);
  const [pairingInput, setPairingInput] = useState('');
  const [showPairingInput, setShowPairingInput] = useState(false);
  const [sendingDirectId, setSendingDirectId] = useState<string | null>(null);
  const [directSentId, setDirectSentId] = useState<string | null>(null);
  const [directSendError, setDirectSendError] = useState<string | null>(null);

  // Per-message camera QR modal (works safely with WhatsApp Business app on phone)
  const [messageQrModal, setMessageQrModal] = useState<{
    title: string;
    studentName: string;
    phoneLabel: string;
    qrDataUrl: string;
    waLink: string;
  } | null>(null);

  // Alert form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [studentId, setStudentId] = useState<string>('');
  const [studentName, setStudentName] = useState<string>('جميع أولياء الأمور');
  const [parentPhone, setParentPhone] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [priority, setPriority] = useState<AlertPriority>('مهم');
  const [status, setStatus] = useState<AlertStatus>('جديد');
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [alertFilter, setAlertFilter] = useState<
    'all' | 'pending' | 'sent' | 'absence' | 'reports' | CenterAlertRuleType
  >(initialFilter);
  const [ruleScannerFilter, setRuleScannerFilter] = useState<'all' | CenterAlertRuleType>('all');
  const [showReportGuide, setShowReportGuide] = useState(false);
  const [showMethodologySettings, setShowMethodologySettings] = useState(false);
  const [showWelcomeTemplatePanel, setShowWelcomeTemplatePanel] = useState(false);
  const [methodologyOverride, setMethodologyOverride] = useState<TeacherMethodologyConfig | null>(null);
  const [showAbsenceLinkPanel, setShowAbsenceLinkPanel] = useState(true);
  const [creatingAbsenceKey, setCreatingAbsenceKey] = useState<string | null>(null);
  const [batchUpdating, setBatchUpdating] = useState(false);

  const initialArabicMonth = useMemo(() => {
    const mNum = new Date().getMonth() + 1;
    return (
      Object.entries(CALENDAR_MONTH_NAME_TO_NUMBER).find(([, n]) => n === mNum)?.[0] || 'سبتمبر'
    );
  }, []);
  const [reportMonthName, setReportMonthName] = useState<string>(initialArabicMonth);
  const [reportTargetYear, setReportTargetYear] = useState<number>(() => new Date().getFullYear());
  const [showMonthlyReportsPanel, setShowMonthlyReportsPanel] = useState<boolean>(true);
  const [syncingMonthlyBatch, setSyncingMonthlyBatch] = useState<boolean>(false);
  const [monthlyQueueFeedback, setMonthlyQueueFeedback] = useState<string | null>(null);
  const [copiedPortalKey, setCopiedPortalKey] = useState<string | null>(null);
  const [busyPortalKey, setBusyPortalKey] = useState<string | null>(null);
  const [portalLinkNotice, setPortalLinkNotice] = useState<string | null>(null);
  const [reportWorkbenchStudent, setReportWorkbenchStudent] = useState<Student | null>(null);
  const autoSyncedMonthlyRef = useRef<string>('');

  useEffect(() => {
    setAlertFilter(initialFilter);
  }, [initialFilter]);

  const targetMethodTeacherId = scopedTeacher?.id || teacherProfiles[0]?.id || 'default';
  const targetTeacherProfile = useMemo(
    () => teacherProfiles.find((t) => t.id === targetMethodTeacherId) || teacherProfiles[0],
    [teacherProfiles, targetMethodTeacherId]
  );

  const effectiveWelcomeTemplate = useMemo(
    () =>
      (targetTeacherProfile?.welcomeTemplate || '').trim() ||
      cfg.welcomeTemplate ||
      DEFAULT_WELCOME_ALERT_TEMPLATE,
    [targetTeacherProfile?.welcomeTemplate, cfg.welcomeTemplate]
  );

  const [welcomeTemplateDraft, setWelcomeTemplateDraft] = useState<string>(effectiveWelcomeTemplate);
  const [savingWelcomeTemplate, setSavingWelcomeTemplate] = useState(false);
  const [welcomeTemplateFeedback, setWelcomeTemplateFeedback] = useState<string | null>(null);

  useEffect(() => {
    setWelcomeTemplateDraft(effectiveWelcomeTemplate);
  }, [effectiveWelcomeTemplate]);

  const liveWelcomePreview = useMemo(
    () =>
      renderWelcomeAlertTemplate(welcomeTemplateDraft, {
        studentName: 'أحمد محمد',
        studentCode: '101',
        gradeLevel: 'الصف الأول الإعدادي',
        groupName: 'مجموعة السبت والثلاثاء',
        teacherName: targetTeacherProfile?.name || scopedTeacher?.name || 'المعلم',
        sessionTitle: 'الحصة الأولى',
        sessionDate: new Date().toISOString().slice(0, 10),
      }),
    [welcomeTemplateDraft, targetTeacherProfile?.name, scopedTeacher?.name]
  );

  const resolvedMethodology = useMemo<TeacherMethodologyConfig>(() => {
    if (methodologyOverride) return methodologyOverride;
    return extractMethodologyFromPageTabs(teacherPageTabs, targetMethodTeacherId);
  }, [methodologyOverride, teacherPageTabs, targetMethodTeacherId]);

  useEffect(() => {
    setCenterPhone(whatsAppConfig.centerPhone || '');
    setCountryCode(whatsAppConfig.countryCode || '20');
    setLaunchMode(whatsAppConfig.launchMode || 'web');
    setSignature(whatsAppConfig.signature ?? 'سنتر نيو أكاديمي');
  }, [whatsAppConfig]);

  const authHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const token = await auth.currentUser?.getIdToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }, []);

  const fetchBridgeStatus = useCallback(async () => {
    if (!auth.currentUser || !isCenterAdmin) return;
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/whatsapp/status', { headers });
      if (!resp.ok) return;
      const data = (await resp.json()) as BridgeSnapshot;
      setBridge(data);
    } catch {
      // Backend API unavailable in static-only builds; silently keep disconnected
    }
  }, [authHeaders, isCenterAdmin]);

  useEffect(() => {
    if (isCenterAdmin) {
      void fetchBridgeStatus();
    }
  }, [fetchBridgeStatus, isCenterAdmin]);

  useEffect(() => {
    if (!isCenterAdmin) return;
    if (bridge.status !== 'connecting' && bridge.status !== 'qr') return;
    const timer = setInterval(() => {
      void fetchBridgeStatus();
    }, 2000);
    return () => clearInterval(timer);
  }, [bridge.status, fetchBridgeStatus, isCenterAdmin]);

  const handleConnectBridge = async (usePairing = false) => {
    setBridgeBusy(true);
    setBridgeFeedback(null);
    try {
      const headers = await authHeaders();
      const normalizedPairing = usePairing
        ? normalizePhoneForWhatsApp(pairingInput || centerPhone, countryCode)
        : '';
      const resp = await fetch('/api/whatsapp/connect', {
        method: 'POST',
        headers,
        body: JSON.stringify(
          normalizedPairing ? { pairingPhone: normalizedPairing } : {}
        ),
      });
      const data = (await resp.json()) as BridgeSnapshot & { error?: string };
      if (!resp.ok) {
        setBridgeFeedback(data.error || 'تعذر بدء ربط الواتساب.');
      } else {
        setBridge(data);
      }
    } catch {
      setBridgeFeedback('تعذر الاتصال بخادم المنصة لتوليد QR كود.');
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleDisconnectBridge = async () => {
    setBridgeBusy(true);
    setBridgeFeedback(null);
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/whatsapp/disconnect', {
        method: 'POST',
        headers,
      });
      if (resp.ok) {
        const data = (await resp.json()) as BridgeSnapshot;
        setBridge(data);
        setBridgeFeedback('تم قطع ربط الجهاز داخل المنصة بنجاح.');
      }
    } catch {
      setBridgeFeedback('تعذر قطع الاتصال حالياً.');
    } finally {
      setBridgeBusy(false);
    }
  };

  const activeConfig: CenterWhatsAppConfig = {
    centerPhone,
    countryCode,
    launchMode,
    signature,
  };

  const formatAlertMessage = (
    targetStudentName: string,
    alertTitle: string,
    alertBody: string
  ) => {
    const signLine = signature.trim() ? `\n\nمع تحيات:\n${signature.trim()}` : '';
    return `السلام عليكم ورحمة الله وبركاته\nتنبيه لولي أمر الطالب: ${targetStudentName}\nالموضوع: ${alertTitle}\n\n${alertBody}${signLine}`;
  };

  const handleSaveWaConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWaConfig(true);
    setWaConfigSaved(false);
    const path = 'center_settings/whatsapp';
    try {
      await setDoc(doc(db, 'center_settings', 'whatsapp'), {
        centerPhone: centerPhone.trim().slice(0, 32),
        countryCode: (countryCode || '20').slice(0, 8),
        launchMode,
        signature: signature.trim().slice(0, 160),
        updatedBy: ownerId,
        updatedAt: serverTimestamp(),
      });
      setWaConfigSaved(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    } finally {
      setSavingWaConfig(false);
    }
  };

  const openNew = () => {
    setEditingId(null);
    setStudentId('');
    setStudentName('جميع أولياء الأمور');
    setParentPhone('');
    setTitle('');
    setMessage('');
    setPriority('مهم');
    setStatus('جديد');
    setDirectSendError(null);
    setShowForm(true);
  };

  const openEdit = (alert: ParentAlert) => {
    setEditingId(alert.id);
    setStudentId(alert.studentId || '');
    setStudentName(alert.studentName);
    setParentPhone(alert.parentPhone || '');
    setTitle(alert.title);
    setMessage(alert.message);
    setPriority(alert.priority);
    setStatus(alert.status);
    setDirectSendError(null);
    setShowForm(true);
  };

  const handleStudentSelect = (selectedId: string) => {
    setStudentId(selectedId);
    if (!selectedId) {
      setStudentName('جميع أولياء الأمور');
      setParentPhone('');
      return;
    }
    const found = students.find((s) => s.id === selectedId);
    if (found) {
      setStudentName(found.fullName);
      setParentPhone(found.parentPhone || '');
    }
  };

  const applyAlertTemplate = (tpl: 'absence' | 'tuition' | 'exam' | 'thanks') => {
    const target = studentName || 'الطالب';
    if (tpl === 'absence') {
      setTitle('متابعة غياب حصة اليوم');
      setMessage(
        `نحيط سيادتكم علماً بتغيب الطالب ${target} عن حصة اليوم في السنتر. نرجو التكرم بإبلاغنا سبب الغياب والتأكد من مراجعة ما فاته.`
      );
      setPriority('مهم');
    } else if (tpl === 'tuition') {
      setTitle('تذكير بسداد مصاريف الشهر');
      setMessage(
        `نذكّر سيادتكم بلطف بموعد استحقاق المصاريف الدراسية للطالب ${target}. يمكن السداد في السنتر في موعد الحصة القادمة.`
      );
      setPriority('عادي');
    } else if (tpl === 'exam') {
      setTitle('إشعار نتيجة الامتحان التقييمي');
      setMessage(
        `نحيطكم علماً بأداء الطالب ${target} في الاختبار الأخير. نرجو تشجيعه ومراجعة نقاط التحسين المطلوبة قبل الحصة القادمة.`
      );
      setPriority('مهم');
    } else {
      setTitle('إشادة وتقدير بتفوق الطالب');
      setMessage(
        `نتقدم بالشكر والتقدير لولي أمر الطالب ${target} على التزامه المتميز وتفوقه في الحصص والواجبات هذا الأسبوع.`
      );
      setPriority('عادي');
    }
  };

  const persistAlert = async (overrideStatus?: AlertStatus): Promise<string | null> => {
    if (!title.trim() || !message.trim() || !studentName.trim()) return null;

    setSaving(true);
    const id = editingId || createDocId('palert');
    const path = `parent_alerts/${id}`;
    try {
      const resolvedTeacherId = (scopedTeacher?.id || '').slice(0, 128);
      const payload = {
        studentId: studentId.trim().slice(0, 128),
        studentName: studentName.trim().slice(0, FIELD_LIMITS.fullNameMax),
        parentPhone: isManagerOnly
          ? ''
          : parentPhone.trim().slice(0, FIELD_LIMITS.parentPhoneMax),
        title: title.trim().slice(0, FIELD_LIMITS.titleMax),
        message: message.trim().slice(0, FIELD_LIMITS.alertMessageMax),
        priority,
        status: overrideStatus || status,
        updatedAt: serverTimestamp(),
      };

      if (editingId) {
        await updateDoc(doc(db, 'parent_alerts', editingId), payload);
      } else {
        await setDoc(doc(db, 'parent_alerts', id), {
          ...payload,
          teacherId: resolvedTeacherId,
          ownerId,
          createdAt: serverTimestamp(),
        });
      }

      await recordAuditLog(auditActor, {
        action: 'alert_create',
        targetType: 'parent_alert',
        targetId: id,
        targetName: studentName.trim(),
        teacherId: resolvedTeacherId,
        summary: `${editingId ? 'تعديل' : 'إنشاء'} تنبيه لولي أمر «${studentName.trim()}»: ${title.trim()}`,
      });

      const savedAlertObj: ParentAlert = {
        id,
        studentId: payload.studentId,
        studentName: payload.studentName,
        parentPhone: payload.parentPhone,
        title: payload.title,
        message: payload.message,
        priority: payload.priority,
        status: payload.status,
        teacherId: resolvedTeacherId,
        ownerId,
      };
      if (cfg.cardUpdateMode === 'auto_after_session') {
        void syncStudentsProgressToCards({
          targetStudentIds: studentId.trim() ? [studentId.trim()] : undefined,
          students,
          sessions,
          records,
          parentAlerts: [...alerts.filter((a) => a.id !== id), savedAlertObj],
          registrations,
          skipRecentAlertSync: isManagerOnly,
        });
      }

      setShowForm(false);
      setEditingId(null);
      return id;
    } catch (err) {
      handleFirestoreError(err, editingId ? OperationType.UPDATE : OperationType.CREATE, path);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistAlert();
  };

  const handleDelete = (alert: ParentAlert) => {
    const path = `parent_alerts/${alert.id}`;
    confirmDelete({
      label: `تنبيه «${alert.title || alert.studentName}»`,
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'parent_alerts', alert.id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      },
    });
  };

  const handleQuickStatus = async (alert: ParentAlert, nextStatus: AlertStatus) => {
    const path = `parent_alerts/${alert.id}`;
    try {
      await updateDoc(doc(db, 'parent_alerts', alert.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDirectSendFromPlatform = async (
    rawPhone: string,
    formattedText: string,
    targetAlert?: ParentAlert
  ) => {
    const normalized = normalizePhoneForWhatsApp(rawPhone, countryCode);
    if (!normalized) {
      setDirectSendError('يرجى إدخال رقم ولي أمر صحيح أولاً للإرسال المباشر من المنصة.');
      return;
    }

    const busyKey = targetAlert ? targetAlert.id : 'composer';
    setSendingDirectId(busyKey);
    setDirectSendError(null);
    setDirectSentId(null);

    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          phone: normalized,
          message: formattedText,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        setDirectSendError(data.error || 'تعذر الإرسال المباشر عبر جلسة الواتساب.');
        return;
      }

      if (targetAlert) {
        if (targetAlert.status !== 'تم الإرسال') {
          await handleQuickStatus(targetAlert, 'تم الإرسال');
        }
        await recordAuditLog(auditActor, {
          action: 'alert_send',
          targetType: 'parent_alert',
          targetId: targetAlert.id,
          targetName: targetAlert.studentName,
          teacherId: scopedTeacher?.id || targetAlert.teacherId || '',
          summary: `إرسال تنبيه واتساب مباشر إلى ولي أمر «${targetAlert.studentName}»`,
        });
        setDirectSentId(targetAlert.id);
      } else {
        await persistAlert('تم الإرسال');
        setDirectSentId('composer');
      }
      setTimeout(() => setDirectSentId(null), 3500);
    } catch {
      setDirectSendError('حدث خطأ أثناء الإرسال من المنصة. تأكد من استمرار ربط الجهاز.');
    } finally {
      setSendingDirectId(null);
    }
  };

  const handleOpenMessageQr = async (
    targetTitle: string,
    targetStudent: string,
    rawPhone: string | undefined,
    formattedText: string
  ) => {
    const waLink = buildWhatsAppUrl(rawPhone, formattedText, {
      ...activeConfig,
      launchMode: 'app',
    });
    try {
      const qrDataUrl = await QRCode.toDataURL(waLink, {
        width: 260,
        margin: 2,
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });
      setMessageQrModal({
        title: targetTitle,
        studentName: targetStudent,
        phoneLabel: rawPhone ? normalizePhoneForWhatsApp(rawPhone, countryCode) : 'اختيار من واتساب',
        qrDataUrl,
        waLink,
      });
    } catch {
      setDirectSendError('تعذر توليد QR كود لهذه الرسالة.');
    }
  };

  const handleCopyAlert = async (alert: ParentAlert) => {
    const text = formatAlertMessage(alert.studentName, alert.title, alert.message);
    await navigator.clipboard.writeText(text);
    setCopiedId(alert.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const canSendFormWhatsApp = Boolean(title.trim() && message.trim() && studentName.trim());
  const draftWhatsAppText = formatAlertMessage(
    studentName || 'ولي الأمر',
    title || 'تنبيه',
    message || ''
  );
  const draftWhatsAppUrl = buildWhatsAppUrl(parentPhone, draftWhatsAppText, activeConfig);
  const normalizedCenter = normalizePhoneForWhatsApp(centerPhone, countryCode);
  const isBridgeConnected = bridge.status === 'connected';

  const pendingAlerts = alerts.filter((a) => a.status === 'جديد');
  const sentAlerts = alerts.filter((a) => a.status !== 'جديد');
  const absenceAlerts = alerts.filter((a) =>
    detectRuleCategoriesFromAlert(a).includes('attendance')
  );
  const reportAlerts = alerts.filter(
    (a) => a.title.includes('نتيجة') || a.title.includes('تقرير') || a.message.includes('درجة الامتحان')
  );

  const visibleAlerts =
    alertFilter === 'pending'
      ? pendingAlerts
      : alertFilter === 'sent'
      ? sentAlerts
      : alertFilter === 'absence'
      ? absenceAlerts
      : alertFilter === 'reports'
      ? reportAlerts
      : alertFilter === 'attendance' ||
        alertFilter === 'exam' ||
        alertFilter === 'recitation' ||
        alertFilter === 'homework' ||
        alertFilter === 'activity' ||
        alertFilter === 'fees'
      ? alerts.filter((a) => detectRuleCategoriesFromAlert(a).includes(alertFilter))
      : alerts;

  const activeScannerTeacher = useMemo(
    () =>
      teacherProfiles.find((tp) => tp.id === targetMethodTeacherId) ||
      (scopedTeacher ? teacherProfiles.find((tp) => tp.id === scopedTeacher.id) : undefined) ||
      null,
    [teacherProfiles, targetMethodTeacherId, scopedTeacher]
  );

  const resolvedActiveRules = useMemo(
    () => resolveTeacherAlertRules(activeScannerTeacher?.alertRules),
    [activeScannerTeacher]
  );

  const ruleAlertCandidates = useMemo(
    () =>
      scanAllRuleAlertTriggers({
        students,
        sessions,
        records,
        alerts,
        teacherProfiles,
        scopedTeacherId: scopedTeacher?.id,
        assistantConfig: cfg,
      }),
    [students, sessions, records, alerts, teacherProfiles, scopedTeacher?.id, cfg]
  );

  const filteredRuleCandidates = useMemo(
    () =>
      ruleScannerFilter === 'all'
        ? ruleAlertCandidates
        : ruleAlertCandidates.filter((c) => c.ruleType === ruleScannerFilter),
    [ruleAlertCandidates, ruleScannerFilter]
  );

  const missingRuleCandidates = useMemo(
    () => filteredRuleCandidates.filter((item) => !item.existingOpenAlert),
    [filteredRuleCandidates]
  );

  const ensureRuleCandidateAlertCreated = async (
    item: CenterRuleAlertCandidate,
    initialStatus: AlertStatus
  ) => {
    const existingOpen =
      item.existingOpenAlert || findOpenRuleAlert(alerts, item.studentId, item.ruleType);

    if (existingOpen) {
      if (initialStatus !== existingOpen.status) {
        await handleQuickStatus(existingOpen, initialStatus);
      }
      return;
    }

    if (hasOpenRuleAlert(alerts, item.studentId, item.ruleType)) {
      return;
    }

    setCreatingAbsenceKey(item.candidateKey);
    const alertId = buildCenterRuleAlertDocId(item.ruleType, item.studentId, item.sourceDate);
    try {
      await setDoc(doc(db, 'parent_alerts', alertId), {
        studentId: item.studentId.slice(0, 128),
        studentName: item.studentName.slice(0, FIELD_LIMITS.fullNameMax),
        parentPhone: isManagerOnly
          ? ''
          : (item.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax),
        title: item.title.slice(0, FIELD_LIMITS.titleMax),
        message: item.message.slice(0, FIELD_LIMITS.alertMessageMax),
        priority: item.priority,
        status: initialStatus,
        teacherId: (item.teacherId || scopedTeacher?.id || '').slice(0, 128),
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog(auditActor, {
        action: initialStatus === 'تم الإرسال' ? 'alert_send' : 'alert_create',
        targetType: 'parent_alert',
        targetId: alertId,
        targetName: item.studentName,
        teacherId: item.teacherId || scopedTeacher?.id || '',
        summary: `إنشاء تنبيه قاعدة (${CENTER_ALERT_RULE_LABELS[item.ruleType]}) للطالب «${item.studentName}»`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `parent_alerts/${alertId}`);
    } finally {
      setCreatingAbsenceKey(null);
    }
  };

  const handleBatchCreateMissingRuleAlerts = async () => {
    if (missingRuleCandidates.length === 0) return;
    setBatchUpdating(true);
    try {
      const batch = writeBatch(db);
      const seenPairs = new Set<string>();
      let count = 0;

      for (const item of missingRuleCandidates) {
        if (count >= 35) break;
        const pairKey = `${item.studentId}__${item.ruleType}`;
        if (seenPairs.has(pairKey)) continue;
        if (hasOpenRuleAlert(alerts, item.studentId, item.ruleType)) continue;
        seenPairs.add(pairKey);

        const alertId = buildCenterRuleAlertDocId(item.ruleType, item.studentId, item.sourceDate);
        batch.set(doc(db, 'parent_alerts', alertId), {
          studentId: item.studentId.slice(0, 128),
          studentName: item.studentName.slice(0, FIELD_LIMITS.fullNameMax),
          parentPhone: isManagerOnly
            ? ''
            : (item.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax),
          title: item.title.slice(0, FIELD_LIMITS.titleMax),
          message: item.message.slice(0, FIELD_LIMITS.alertMessageMax),
          priority: item.priority,
          status: 'جديد',
          teacherId: (item.teacherId || scopedTeacher?.id || '').slice(0, 128),
          ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count += 1;
      }

      if (count > 0) {
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'parent_alerts');
    } finally {
      setBatchUpdating(false);
    }
  };

  const handleMarkAllPendingSent = async () => {
    if (pendingAlerts.length === 0) return;
    setBatchUpdating(true);
    try {
      await Promise.all(
        pendingAlerts.slice(0, 30).map((a) =>
          updateDoc(doc(db, 'parent_alerts', a.id), {
            status: 'تم الإرسال',
            updatedAt: serverTimestamp(),
          })
        )
      );
    } finally {
      setBatchUpdating(false);
    }
  };

  const handleBatchDirectSendPending = async () => {
    if (!isBridgeConnected || pendingAlerts.length === 0) return;
    setBatchUpdating(true);
    setDirectSendError(null);
    try {
      const headers = await authHeaders();
      for (const a of pendingAlerts.slice(0, 20)) {
        const normalized = normalizePhoneForWhatsApp(a.parentPhone || '', countryCode);
        if (!normalized) continue;
        const waText = formatAlertMessage(a.studentName, a.title, a.message);
        const resp = await fetch('/api/whatsapp/send', {
          method: 'POST',
          headers,
          body: JSON.stringify({ phone: normalized, message: waText }),
        });
        if (resp.ok) {
          await handleQuickStatus(a, 'تم الإرسال');
        }
      }
    } catch {
      setDirectSendError('تعذر إكمال الإرسال الجماعي. تأكد من اتصال الواتساب بالمنصة.');
    } finally {
      setBatchUpdating(false);
    }
  };

  const resolvedReportMonthNumber = resolveMonthNumberFromLabel(reportMonthName);
  const activeReportTeacher = useMemo(
    () =>
      teacherProfiles.find((tp) => tp.id === targetMethodTeacherId) ||
      (scopedTeacher
        ? {
            id: scopedTeacher.id,
            name: scopedTeacher.name,
            subject: scopedTeacher.subject,
            displayOrder: 1,
            isVisible: true,
          }
        : null),
    [teacherProfiles, targetMethodTeacherId, scopedTeacher]
  );

  const compiledMonthlyReports = useMemo(() => {
    return compileMonthlyReportsForStudents({
      students,
      sessions,
      records,
      year: reportTargetYear,
      monthNumber: resolvedReportMonthNumber,
      monthName: reportMonthName,
      teacher: activeReportTeacher,
      methodology: resolvedMethodology,
      existingAlerts: alerts,
      teacherId: targetMethodTeacherId,
      reportTemplate: activeTemplates?.reportTemplate,
      reportAttachmentLink: activeTemplates?.templateAttachments?.reportTemplate || '',
    });
  }, [
    students,
    sessions,
    records,
    reportTargetYear,
    resolvedReportMonthNumber,
    reportMonthName,
    activeReportTeacher,
    resolvedMethodology,
    alerts,
    targetMethodTeacherId,
    activeTemplates?.reportTemplate,
  ]);

  const activeMonthlyReports = useMemo(
    () => compiledMonthlyReports.filter((item) => item.hasMonthActivity),
    [compiledMonthlyReports]
  );

  const missingMonthlyReports = useMemo(
    () => activeMonthlyReports.filter((item) => !item.existingAlert),
    [activeMonthlyReports]
  );

  useEffect(() => {
    const enabled = loadAutoMonthlyReportsEnabled(targetMethodTeacherId);
    if (!enabled || !ownerId || missingMonthlyReports.length === 0) return;

    const sig = `${ownerId}_${targetMethodTeacherId}_${reportTargetYear}_${resolvedReportMonthNumber}_${missingMonthlyReports
      .map((m) => m.alertId)
      .join(',')}`;
    if (autoSyncedMonthlyRef.current === sig) return;
    autoSyncedMonthlyRef.current = sig;

    const mm = String(resolvedReportMonthNumber).padStart(2, '0');
    const monthPrefix = `${reportTargetYear}-${mm}`;
    const lockedIds = new Set<string>();
    records.forEach((r) => {
      if (isMonthlyReportStateRecord(r) && (r.dateLabel || '').startsWith(monthPrefix)) {
        const st = parseMonthlyReportTeacherState(r);
        if (st.isLocked) lockedIds.add(r.studentId);
      }
    });

    let cancelled = false;
    void queueMonthlyReportsToFirestore({
      items: compiledMonthlyReports,
      teacherId: targetMethodTeacherId,
      ownerId,
      onlyWithActivity: true,
      overwriteExisting: false,
      lockedStudentIds: lockedIds,
    })
      .then((res) => {
        if (!cancelled && res.queuedCount > 0) {
          setMonthlyQueueFeedback(
            `تم إدراج ${res.queuedCount} تقرير شهري تلقائي لشهر ${reportMonthName} في القائمة الجاهزة للإرسال.`
          );
        }
      })
      .catch(() => {
        // Safe background ignore
      });

    return () => {
      cancelled = true;
    };
  }, [
    targetMethodTeacherId,
    ownerId,
    reportTargetYear,
    resolvedReportMonthNumber,
    reportMonthName,
    missingMonthlyReports,
    compiledMonthlyReports,
  ]);

  const handleCopyStudentPortalLink = async (student: Student, keyId: string) => {
    setBusyPortalKey(keyId);
    setPortalLinkNotice(null);
    try {
      const res = await ensureStudentParentPortalToken({
        student,
        sessions,
        records,
        groups,
        teacherProfiles,
        parentAlerts: alerts,
        skipRecentAlertSync: isManagerOnly,
        auditActor,
      });
      await navigator.clipboard.writeText(res.url).catch(() => undefined);
      setCopiedPortalKey(keyId);
      setPortalLinkNotice(
        res.createdNew
          ? `تم توليد ونسخ رابط تقرير ولي الأمر للطالب ${student.fullName}: ${res.url}`
          : `تم نسخ رابط تقرير ولي الأمر المباشر للطالب ${student.fullName}: ${res.url}`
      );
      window.setTimeout(() => {
        setCopiedPortalKey((curr) => (curr === keyId ? null : curr));
      }, 2600);
    } catch (err) {
      console.error('Failed to copy parent portal link:', err);
      setPortalLinkNotice('تعذر إنشاء أو نسخ رابط ولي الأمر.');
    } finally {
      setBusyPortalKey(null);
    }
  };

  const handleRegenerateStudentPortalLink = async (student: Student, keyId: string) => {
    setBusyPortalKey(keyId);
    setPortalLinkNotice(null);
    try {
      const res = await regenerateStudentParentPortalToken({
        student,
        sessions,
        records,
        groups,
        teacherProfiles,
        parentAlerts: alerts,
        skipRecentAlertSync: isManagerOnly,
        auditActor,
      });
      await navigator.clipboard.writeText(res.url).catch(() => undefined);
      setCopiedPortalKey(keyId);
      setPortalLinkNotice(
        `تم إيقاف الرابط السابق وتوليد ونسخ رابط جديد للطالب ${student.fullName}: ${res.url}`
      );
      window.setTimeout(() => {
        setCopiedPortalKey((curr) => (curr === keyId ? null : curr));
      }, 2800);
    } catch (err) {
      console.error('Failed to regenerate parent portal link:', err);
      setPortalLinkNotice('تعذر إعادة توليد رابط ولي الأمر، يرجى المحاولة مرة أخرى.');
    } finally {
      setBusyPortalKey(null);
    }
  };

  const handleQueueAllMonthlyReports = async () => {
    if (!ownerId || activeMonthlyReports.length === 0) return;
    setSyncingMonthlyBatch(true);
    setMonthlyQueueFeedback(null);
    try {
      const updatedStudentsMap = new Map<string, Student>();
      for (const item of activeMonthlyReports) {
        if (!item.student.parentPortalToken) {
          const res = await ensureStudentParentPortalToken({
            student: item.student,
            sessions,
            records,
            groups,
            teacherProfiles,
            parentAlerts: alerts,
            skipRecentAlertSync: isManagerOnly,
            auditActor,
          }).catch(() => null);
          if (res?.token) {
            updatedStudentsMap.set(item.student.id, {
              ...item.student,
              parentPortalToken: res.token,
            });
          }
        }
      }

      const itemsToQueue =
        updatedStudentsMap.size > 0
          ? compileMonthlyReportsForStudents({
              students: students.map((s) => updatedStudentsMap.get(s.id) || s),
              sessions,
              records,
              year: reportTargetYear,
              monthNumber: resolvedReportMonthNumber,
              monthName: reportMonthName,
              teacher: activeReportTeacher,
              methodology: resolvedMethodology,
              existingAlerts: alerts,
              teacherId: targetMethodTeacherId,
              reportTemplate: activeTemplates?.reportTemplate,
              reportAttachmentLink: activeTemplates?.templateAttachments?.reportTemplate || '',
            })
          : compiledMonthlyReports;

      const mm = String(resolvedReportMonthNumber).padStart(2, '0');
      const monthPrefix = `${reportTargetYear}-${mm}`;
      const lockedIds = new Set<string>();
      records.forEach((r) => {
        if (isMonthlyReportStateRecord(r) && (r.dateLabel || '').startsWith(monthPrefix)) {
          const st = parseMonthlyReportTeacherState(r);
          if (st.isLocked) lockedIds.add(r.studentId);
        }
      });

      const res = await queueMonthlyReportsToFirestore({
        items: itemsToQueue,
        teacherId: targetMethodTeacherId,
        ownerId,
        onlyWithActivity: true,
        overwriteExisting: true,
        lockedStudentIds: lockedIds,
      });
      setMonthlyQueueFeedback(
        `تم تحديث وإدراج ${res.queuedCount} تقرير شهري لشهر ${reportMonthName} ${reportTargetYear} بنجاح مع روابط أولياء الأمور المباشرة.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'parent_alerts');
    } finally {
      setSyncingMonthlyBatch(false);
    }
  };

  const ensureMonthlyReportAlertAndMarkSent = async (item: CompiledMonthlyReportItem) => {
    try {
      let effectiveItem = item;
      if (!item.student.parentPortalToken) {
        const tokenRes = await ensureStudentParentPortalToken({
          student: item.student,
          sessions,
          records,
          groups,
          teacherProfiles,
          parentAlerts: alerts,
          skipRecentAlertSync: isManagerOnly,
          auditActor,
        }).catch(() => null);
        if (tokenRes?.token) {
          const updatedStudent = { ...item.student, parentPortalToken: tokenRes.token };
          const [recompiled] = compileMonthlyReportsForStudents({
            students: [updatedStudent],
            sessions,
            records,
            year: reportTargetYear,
            monthNumber: resolvedReportMonthNumber,
            monthName: reportMonthName,
            teacher: activeReportTeacher,
            methodology: resolvedMethodology,
            existingAlerts: alerts,
            teacherId: targetMethodTeacherId,
            reportTemplate: activeTemplates?.reportTemplate,
            reportAttachmentLink: activeTemplates?.templateAttachments?.reportTemplate || '',
          });
          if (recompiled) {
            effectiveItem = recompiled;
          }
          setPortalLinkNotice(
            `تم توليد رابط التقرير الخاص بالطالب ${item.student.fullName}: ${tokenRes.url}`
          );
        }
      }

      await setDoc(doc(db, 'parent_alerts', effectiveItem.alertId), {
        studentId: effectiveItem.student.id.slice(0, 128),
        studentName: effectiveItem.student.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        parentPhone: (effectiveItem.student.parentPhone || '').slice(0, FIELD_LIMITS.parentPhoneMax),
        title: effectiveItem.title,
        message: effectiveItem.message,
        priority: effectiveItem.priority,
        status: 'تم الإرسال' as const,
        teacherId: (effectiveItem.student.teacherId || targetMethodTeacherId || '').slice(0, 128),
        ownerId,
        createdAt: effectiveItem.existingAlert?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `parent_alerts/${item.alertId}`);
    }
  };

  const handleSaveWelcomeTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = welcomeTemplateDraft.trim().slice(0, 1200) || DEFAULT_WELCOME_ALERT_TEMPLATE;
    setSavingWelcomeTemplate(true);
    setWelcomeTemplateFeedback(null);
    try {
      const teacherRef = doc(db, 'teacher_profiles', targetMethodTeacherId);
      const snap = await getDoc(teacherRef);
      if (snap.exists()) {
        await updateDoc(teacherRef, {
          welcomeTemplate: cleaned,
          updatedBy: ownerId,
          updatedAt: serverTimestamp(),
        });
      } else {
        const base = targetTeacherProfile || DEFAULT_TEACHER_PROFILES[0];
        await setDoc(teacherRef, {
          name: base.name,
          subject: base.subject,
          title: base.title,
          bio: base.bio,
          highlights: base.highlights,
          phone: base.phone,
          photoUrl: base.photoUrl,
          displayOrder: base.displayOrder,
          isVisible: base.isVisible,
          welcomeTemplate: cleaned,
          updatedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (auditActor) {
        await recordAuditLog(auditActor, {
          action: 'assistant_config_update',
          targetType: 'teacher_profiles',
          targetId: targetMethodTeacherId,
          targetName: targetTeacherProfile?.name || targetMethodTeacherId,
          teacherId: targetMethodTeacherId,
          summary: 'تحديث قالب رسالة الترحيب عند أول حضور للطلاب',
        });
      }
      setWelcomeTemplateFeedback('تم حفظ قالب الترحيب بنجاح — سيُستخدم تلقائياً عند تسجيل أول حضور لأي طالب.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `teacher_profiles/${targetMethodTeacherId}`);
    } finally {
      setSavingWelcomeTemplate(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            تنبيهات أولياء الأمور وربط الغياب
          </h2>
          <p className="text-sm text-[#4A5568]">
            ربط مباشر بين سجل غياب الحصص وتنبيهات الواتساب، مع تحكم مفتوح في بنود تقرير ولي الأمر.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowWelcomeTemplatePanel((v) => !v);
              setWelcomeTemplateFeedback(null);
            }}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border cursor-pointer ${
              showWelcomeTemplatePanel
                ? 'bg-[#ECFDF5] border-[#0D6E52] text-[#0B3B32]'
                : 'bg-white border-[#D8D1C4] text-[#0F1E2E] hover:bg-[#FAF8F5]'
            }`}
          >
            <BellRing className="w-4 h-4 text-[#0D6E52]" />
            <span>قالب الترحيب</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMethodologySettings((v) => !v)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border cursor-pointer ${
              showMethodologySettings
                ? 'bg-[#FAF5EB] border-[#9E7221] text-[#8A641E]'
                : 'bg-white border-[#D8D1C4] text-[#0F1E2E] hover:bg-[#FAF8F5]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 text-[#9E7221]" />
            <span>تخصيص بنود التقرير</span>
          </button>

          {isCenterAdmin && (
            <button
              type="button"
              onClick={() => setShowWaSetup((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isBridgeConnected ? 'bg-[#0D6E52]' : 'bg-[#9E7221]'
                }`}
              />
              <Settings2 className="w-4 h-4 text-[#0D6E52]" />
              <span>
                {isBridgeConnected && bridge.phoneNumber
                  ? `متصل بالمنصة: +${bridge.phoneNumber}`
                  : centerPhone
                  ? `واتساب السنتر: ${centerPhone}`
                  : 'ربط واتساب بالـ QR كود'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>كتابة تنبيه وإرساله</span>
          </button>
        </div>
      </div>

      {showWelcomeTemplatePanel && (
        <form
          onSubmit={handleSaveWelcomeTemplate}
          className="bg-white border border-[#0D6E52]/35 rounded-2xl p-5 space-y-3.5 shadow-sm"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5E0D5]">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                قالب رسالة الترحيب عند أول حضور للطالب
              </h3>
              <p className="text-xs text-[#64748B]">
                أول مرة يُسجَّل فيها حضور أي طالب في حصة، يُنشأ تنبيه في هذه الشاشة بحالة «جديد» دون تكرار ودون إرسال تلقائي.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowWelcomeTemplatePanel(false)}
              className="self-end sm:self-auto p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {WELCOME_TEMPLATE_VARIABLES.map((v) => (
              <button
                key={v.token}
                type="button"
                onClick={() => {
                  const base = welcomeTemplateDraft || '';
                  const spacer = base.endsWith(' ') || base.length === 0 ? '' : ' ';
                  setWelcomeTemplateDraft(`${base}${spacer}${v.token}`);
                  setWelcomeTemplateFeedback(null);
                }}
                className="px-2 py-1 rounded-md bg-[#FAF8F5] hover:bg-[#EFECE4] border border-[#D7D0C3] text-[11px] font-mono text-[#0B3B32] font-bold cursor-pointer"
              >
                {v.token} · {v.label}
              </button>
            ))}
          </div>

          <textarea
            rows={3}
            maxLength={1200}
            value={welcomeTemplateDraft}
            onChange={(e) => {
              setWelcomeTemplateDraft(e.target.value);
              setWelcomeTemplateFeedback(null);
            }}
            placeholder={DEFAULT_WELCOME_ALERT_TEMPLATE}
            className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-sm text-[#0F1E2E] focus:outline-none focus:ring-2 focus:ring-[#0B3B32]/25 focus:border-[#0B3B32]"
          />

          <div className="bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl p-3">
            <div className="text-[11px] font-bold text-[#065F46] mb-1">معاينة رسالة الترحيب:</div>
            <p className="text-xs text-[#0F1E2E] leading-relaxed">{liveWelcomePreview}</p>
          </div>

          {welcomeTemplateFeedback && (
            <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52] px-3.5 py-2 rounded-lg text-xs font-bold">
              {welcomeTemplateFeedback}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setWelcomeTemplateDraft(DEFAULT_WELCOME_ALERT_TEMPLATE);
                setWelcomeTemplateFeedback(null);
              }}
              className="px-3 py-2 text-xs font-semibold text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
            >
              استعادة النص الافتراضي
            </button>
            <button
              type="submit"
              disabled={savingWelcomeTemplate}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{savingWelcomeTemplate ? 'جاري الحفظ...' : 'حفظ قالب الترحيب'}</span>
            </button>
          </div>
        </form>
      )}

      {showMethodologySettings && (
        <MethodologySettingsPanel
          teacherId={targetMethodTeacherId}
          teacherName={
            scopedTeacher?.name ||
            teacherProfiles.find((t) => t.id === targetMethodTeacherId)?.name ||
            'المعلم'
          }
          methodology={resolvedMethodology}
          ownerId={ownerId}
          onClose={() => setShowMethodologySettings(false)}
          onSaved={(savedCfg) => setMethodologyOverride(savedCfg)}
        />
      )}

      {directSendError && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] px-4 py-3 rounded-xl text-sm flex items-center justify-between gap-3">
          <span>{directSendError}</span>
          <button
            type="button"
            onClick={() => setDirectSendError(null)}
            className="p-1 hover:bg-white/60 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {directSentId === 'composer' && (
        <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52] px-4 py-3 rounded-xl text-sm flex items-center gap-2 font-semibold">
          <Check className="w-4 h-4" />
          <span>تم إرسال التنبيه عبر واتساب مباشرة من المنصة وحفظه في السجل.</span>
        </div>
      )}

      {isManagerOnly && (
        <div className="bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] px-4 py-3 rounded-xl text-xs font-semibold">
          نطاق الاستلام مضبوط حالياً على «المدير فقط» من إعدادات مساعد السنتر؛ أزرار إرسال رسائل أولياء الأمور عبر واتساب معطّلة والاكتفاء بالمتابعة الداخلية.
        </div>
      )}

      {/* Pending Queue Indicator Banner & Filter Bar */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-full font-mono text-xs font-bold tabular-nums ${
                pendingAlerts.length > 0
                  ? 'bg-[#B91C1C] text-white'
                  : 'bg-[#ECFDF5] text-[#0D6E52]'
              }`}
            >
              {pendingAlerts.length}
            </span>
            <div>
              <p className="text-sm font-bold text-[#0F1E2E]">
                {pendingAlerts.length > 0
                  ? isManagerOnly
                    ? `يوجد ${pendingAlerts.length} تنبيهات بانتظار متابعة المدير`
                    : `يوجد ${pendingAlerts.length} تنبيهات بانتظار الإرسال لولي الأمر`
                  : 'جميع التنبيهات مكتملة ومراجَعة'}
              </p>
              <p className="text-xs text-[#64748B]">
                أي غياب أو مخالفة قاعدة تُرصد تلقائياً تصل هنا بعلامة «جديد».
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isManagerOnly && pendingAlerts.length > 0 && isBridgeConnected && (
              <button
                type="button"
                disabled={batchUpdating}
                onClick={() => void handleBatchDirectSendPending()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0D6E52] text-white text-xs font-semibold rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {batchUpdating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>إرسال كل المعلّق الآن ({pendingAlerts.filter((p) => p.parentPhone).length})</span>
              </button>
            )}
            {pendingAlerts.length > 0 && (
              <button
                type="button"
                disabled={batchUpdating}
                onClick={() => void handleMarkAllPendingSent()}
                className="px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
              >
                تحديد الكل كـ تم الإرسال
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowReportGuide((v) => !v)}
              className="px-3 py-2 text-xs font-semibold text-[#8A641E] hover:underline cursor-pointer"
            >
              {showReportGuide ? 'إخفاء دليل بنود التقرير' : 'ما هي بنود تقرير ولي الأمر؟'}
            </button>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E5E0D5]">
          {[
            { id: 'all' as const, label: `الكل (${alerts.length})` },
            { id: 'pending' as const, label: `بانتظار الإرسال (${pendingAlerts.length})` },
            { id: 'sent' as const, label: `تم الإرسال (${sentAlerts.length})` },
            { id: 'absence' as const, label: `الغياب (${absenceAlerts.length})` },
            { id: 'reports' as const, label: `الدرجات والتقارير (${reportAlerts.length})` },
            ...(
              ['exam', 'recitation', 'homework', 'activity', 'fees'] as CenterAlertRuleType[]
            ).map((rt) => ({
              id: rt,
              label: `${CENTER_ALERT_RULE_LABELS[rt]} (${
                alerts.filter((a) => detectRuleCategoriesFromAlert(a).includes(rt)).length
              })`,
            })),
          ].map((tab) => {
            const active = alertFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAlertFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0B3B32] text-white'
                    : 'bg-[#FAF8F5] text-[#4A5568] border border-[#E5E0D5] hover:border-[#0B3B32]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Multi-Rule Alerts Engine Panel (all 6 rules from teacher_profiles.alertRules, zero open duplicates) */}
      <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
        <div className="p-4 bg-[#FAF8F5] border-b border-[#E5E0D5] flex flex-col gap-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] flex items-center justify-center shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                  محرك التنبيهات التلقائي لكل القواعد ({ruleAlertCandidates.length} حالة مستحقة ·{' '}
                  {missingRuleCandidates.length} بدون تنبيه مفتوح)
                </h3>
                <p className="text-xs text-[#64748B]">
                  يفحص جميع القواعد المفعّلة في ملف المعلم: الغياب، الامتحان (&lt;{resolvedActiveRules.examThresholdPercent}%)، التسميع، الواجب، النشاط، والمصاريف — ويمنع تكرار أي تنبيه مفتوح لنفس الطالب ونفس النوع.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {missingRuleCandidates.length > 0 && (
                <button
                  type="button"
                  disabled={batchUpdating}
                  onClick={() => void handleBatchCreateMissingRuleAlerts()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#B91C1C] text-white text-xs font-semibold rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>إنشاء تنبيهات غير المكررة ({missingRuleCandidates.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAbsenceLinkPanel((v) => !v)}
                className="px-3 py-2 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
              >
                {showAbsenceLinkPanel ? 'طي جدول القواعد' : 'عرض جدول القواعد'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={() => setRuleScannerFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                ruleScannerFilter === 'all'
                  ? 'bg-[#0F1E2E] text-white'
                  : 'bg-white border border-[#D8D1C4] text-[#4A5568]'
              }`}
            >
              كل القواعد ({ruleAlertCandidates.length})
            </button>
            {(
              ['attendance', 'exam', 'recitation', 'homework', 'activity', 'fees'] as CenterAlertRuleType[]
            ).map((rt) => {
              const cnt = ruleAlertCandidates.filter((c) => c.ruleType === rt).length;
              const isOff =
                (rt === 'attendance' && resolvedActiveRules.attendanceRule === 'off') ||
                (rt === 'exam' && resolvedActiveRules.examRule === 'off') ||
                (rt === 'recitation' && resolvedActiveRules.recitationRule === 'off') ||
                (rt === 'homework' && resolvedActiveRules.homeworkRule === 'off') ||
                (rt === 'activity' && resolvedActiveRules.activityRule === 'off') ||
                (rt === 'fees' && resolvedActiveRules.feesRule === 'off');

              return (
                <button
                  key={rt}
                  type="button"
                  onClick={() => setRuleScannerFilter(rt)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1 ${
                    ruleScannerFilter === rt
                      ? 'bg-[#0B3B32] text-white'
                      : isOff
                      ? 'bg-[#F1F5F9] text-[#94A3B8] border border-[#E2E8F0]'
                      : 'bg-white border border-[#D8D1C4] text-[#0F1E2E]'
                  }`}
                >
                  <span>{CENTER_ALERT_RULE_LABELS[rt]}</span>
                  <span>({isOff ? 'متوقف' : cnt})</span>
                </button>
              );
            })}
          </div>
        </div>

        {showAbsenceLinkPanel && (
          <div className="p-4">
            {filteredRuleCandidates.length === 0 ? (
              <p className="text-xs text-[#64748B] text-center py-4">
                لا توجد حالات مستحقة للتنبيه وفق القواعد المفعّلة حالياً.
              </p>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto pl-1">
                {filteredRuleCandidates.slice(0, 60).map((item) => {
                  const openAlert = item.existingOpenAlert;
                  const statusLabel = !openAlert
                    ? 'جاهز للإنشاء'
                    : openAlert.status === 'جديد'
                    ? 'لديه تنبيه مفتوح (جديد)'
                    : 'لديه تنبيه مفتوح (تم الإرسال)';
                  const statusCls = !openAlert
                    ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                    : openAlert.status === 'جديد'
                    ? 'bg-[#FEF3C7] text-[#9E7221] border-[#FDE68A]'
                    : 'bg-[#ECFDF5] text-[#0D6E52] border-[#A7F3D0]';
                  const waHref = buildWhatsAppUrl(
                    item.parentPhone,
                    formatAlertMessage(
                      item.studentName,
                      openAlert?.title || item.title,
                      openAlert?.message || item.message
                    ),
                    activeConfig
                  );

                  return (
                    <div
                      key={item.candidateKey}
                      className="p-3 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="px-2 py-0.5 rounded-md bg-[#0F1E2E] text-white text-[11px] font-bold">
                            {CENTER_ALERT_RULE_LABELS[item.ruleType]}
                          </span>
                          <span className="font-bold text-[#0F1E2E]">{item.studentName}</span>
                          <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusCls}`}>
                            {statusLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#4A5568]">
                          السبب: <strong className="text-[#0F1E2E]">{item.reasonSummary}</strong> ·{' '}
                          <span>{item.gradeLevel}</span> ·{' '}
                          <span className="font-mono">{item.sourceDate}</span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!openAlert ? (
                          <button
                            type="button"
                            disabled={creatingAbsenceKey === item.candidateKey}
                            onClick={() => void ensureRuleCandidateAlertCreated(item, 'جديد')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-[11px] font-semibold rounded-lg hover:border-[#0B3B32] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>إضافة تنبيه</span>
                          </button>
                        ) : (
                          <span className="px-2 py-1 text-[11px] font-semibold text-[#64748B] bg-white border border-[#E5E0D5] rounded-lg">
                            ممنوع التكرار (مفتوح)
                          </span>
                        )}
                        {!isManagerOnly && (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void ensureRuleCandidateAlertCreated(item, 'تم الإرسال')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0D6E52] text-white text-[11px] font-semibold rounded-lg hover:opacity-90 cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>{openAlert ? 'إرسال واتساب' : 'إنشاء وإرسال واتساب'}</span>
                          </a>
                        )}
                        {onOpenStudent && (
                          <button
                            type="button"
                            onClick={() => onOpenStudent(item.studentId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#D8D1C4] text-[#8A641E] text-[11px] font-semibold rounded-lg hover:bg-[#FAF5EB] cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3" />
                            <span>ملف الطالب</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Automatic Monthly Parent Reports Queue & 1-Click Send */}
      <div className="bg-white border border-[#9E7221]/40 rounded-2xl overflow-hidden">
        <div className="p-4 bg-[#FAF5EB] border-b border-[#E5E0D5] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white border border-[#9E7221]/40 text-[#8A641E] flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                التقارير الشهرية التلقائية الجاهزة للإرسال ({activeMonthlyReports.length} طالب نشط)
              </h3>
              <p className="text-xs text-[#4A5568]">
                يُعدّ النظام تقرير كل طالب شهرياً تلقائياً مع نسبة الحضور والامتحانات والمستوى العام ورابط التقرير الرقمي.
              </p>
              {monthlyQueueFeedback && (
                <p className="text-xs font-semibold text-[#0D6E52] mt-1">{monthlyQueueFeedback}</p>
              )}
              {portalLinkNotice && (
                <p className="text-xs font-semibold text-[#0F1E2E] bg-white border border-[#9E7221]/40 rounded-lg px-2.5 py-1 mt-1 select-all">
                  {portalLinkNotice}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={reportMonthName}
              onChange={(e) => setReportMonthName(e.target.value)}
              className="px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-bold text-[#0F1E2E]"
            >
              {ACADEMIC_MONTH_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={reportTargetYear}
              onChange={(e) => setReportTargetYear(Number(e.target.value))}
              className="px-2.5 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono font-bold text-[#0F1E2E]"
            >
              {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(
                (yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                )
              )}
            </select>
            <button
              type="button"
              disabled={syncingMonthlyBatch || activeMonthlyReports.length === 0}
              onClick={() => void handleQueueAllMonthlyReports()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingMonthlyBatch ? 'animate-spin' : ''}`} />
              <span>تحديث وإدراج ({activeMonthlyReports.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setShowMonthlyReportsPanel((v) => !v)}
              className="px-3 py-2 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
            >
              {showMonthlyReportsPanel ? 'طي التقارير الشهرية' : 'عرض التقارير الشهرية'}
            </button>
          </div>
        </div>

        {showMonthlyReportsPanel && (
          <div className="p-4">
            {activeMonthlyReports.length === 0 ? (
              <p className="text-xs text-[#64748B] text-center py-4">
                لا توجد حصص أو درجات مسجلة للطلاب خلال شهر {reportMonthName} {reportTargetYear} حتى الآن.
              </p>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pl-1">
                {activeMonthlyReports.map((item) => {
                  const waHref = buildWhatsAppUrl(
                    item.student.parentPhone,
                    item.message,
                    activeConfig
                  );
                  const scorecardLink = item.student.parentPortalToken
                    ? buildParentPortalUrl(item.student.parentPortalToken)
                    : buildPortalUrl({
                        scorecard: item.student.id,
                        source: 'firestore',
                        month: reportMonthName,
                        teacher: item.student.teacherId || targetMethodTeacherId,
                      });
                  const portalBtnKey = `mrep_${item.alertId}`;
                  const statusText = !item.existingAlert
                    ? 'غير مدرج بعد'
                    : item.existingAlert.status === 'جديد'
                    ? 'جاهز للإرسال'
                    : item.existingAlert.status;
                  const statusCls = !item.existingAlert
                    ? 'bg-[#FAF8F5] text-[#64748B] border-[#D8D1C4]'
                    : item.existingAlert.status === 'جديد'
                    ? 'bg-[#FEF3C7] text-[#9E7221] border-[#FDE68A]'
                    : 'bg-[#ECFDF5] text-[#0D6E52] border-[#A7F3D0]';

                  return (
                    <div
                      key={item.alertId}
                      className="p-3 rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-[#8A641E] bg-white border border-[#E5E0D5] px-1.5 py-0.5 rounded tabular-nums">
                            #{item.student.studentCode}
                          </span>
                          <span className="font-bold text-[#0F1E2E]">{item.student.fullName}</span>
                          <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusCls}`}>
                            {statusText}
                          </span>
                          {item.student.parentPortalToken && (
                            <span className="px-2 py-0.5 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] text-[#0D6E52] text-[10px] font-semibold">
                              رابط مباشر مفعّل
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#4A5568] tabular-nums">
                          الحضور: <strong className="text-[#0D6E52]">{item.metrics.attendancePercent ?? '—'}%</strong> ·{' '}
                          الامتحانات: <strong className="text-[#8A641E]">{item.metrics.examAvgPercent ?? '—'}%</strong> ·{' '}
                          المستوى العام: <strong className="text-[#0F1E2E]">{item.metrics.overallLevelPercent ?? '—'}%</strong>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {(() => {
                          const stateRec = findMonthlyReportStateRecord(
                            records,
                            item.student.id,
                            reportTargetYear,
                            resolvedReportMonthNumber
                          );
                          const st = parseMonthlyReportTeacherState(stateRec);
                          return (
                            <button
                              type="button"
                              onClick={() => setReportWorkbenchStudent(item.student)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border cursor-pointer ${
                                st.isLocked
                                  ? 'bg-[#FEF3C7] border-[#F59E0B]/50 text-[#92400E]'
                                  : 'bg-[#FAF5EB] border-[#9E7221]/45 text-[#8A641E] hover:bg-[#F3ECD9]'
                              }`}
                            >
                              <BarChart3 className="w-3.5 h-3.5" />
                              <span>{st.isLocked ? 'التقرير مقفل (إدارة/فتح)' : 'مراجعة واعتماد وإقفال'}</span>
                            </button>
                          );
                        })()}
                        <a
                          href={scorecardLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-[11px] font-semibold rounded-lg hover:border-[#0B3B32]"
                        >
                          <BarChart3 className="w-3.5 h-3.5 text-[#8A641E]" />
                          <span>معاينة التقرير</span>
                          <ExternalLink className="w-3 h-3 opacity-70" />
                        </a>
                        <button
                          type="button"
                          disabled={busyPortalKey === portalBtnKey}
                          onClick={() => void handleCopyStudentPortalLink(item.student, portalBtnKey)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-[11px] font-bold rounded-lg hover:border-[#0B3B32] disabled:opacity-50 cursor-pointer"
                          title="نسخ رابط تقرير ولي الأمر المباشر (بدون تسجيل دخول)"
                        >
                          {copiedPortalKey === portalBtnKey ? (
                            <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5 text-[#9E7221]" />
                          )}
                          <span>{copiedPortalKey === portalBtnKey ? 'تم النسخ ✓' : 'نسخ اللينك'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyPortalKey === portalBtnKey}
                          onClick={() => void handleRegenerateStudentPortalLink(item.student, portalBtnKey)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 bg-white border border-[#D8D1C4] text-[#4A5568] text-[11px] font-semibold rounded-lg hover:text-[#B91C1C] hover:border-[#FECACA] disabled:opacity-50 cursor-pointer"
                          title="إيقاف الرابط السابق وإنشاء رابط جديد"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>إعادة توليد اللينك</span>
                        </button>
                        {!isManagerOnly && (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void ensureMonthlyReportAlertAndMarkSent(item)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0D6E52] text-white text-[11px] font-semibold rounded-lg hover:opacity-90"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>إرسال تقرير الشهر واتساب</span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Recommended WhatsApp Parent Report Blueprint Box */}
      {showReportGuide && (
        <div className="bg-[#FAF5EB] border border-[#9E7221]/35 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-[#0F1E2E]">
              بنود تقرير ولي الأمر المفعّلة حالياً (قابلة للتعديل الكامل)
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowMethodologySettings(true)}
                className="text-xs font-bold text-[#0B3B32] hover:underline cursor-pointer"
              >
                تعديل البنود الآن
              </button>
              <button
                type="button"
                onClick={() => setShowReportGuide(false)}
                className="text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {resolvedMethodology.criteria
              .filter((c) => c.enabled)
              .map((c) => (
                <span
                  key={c.key}
                  className={`px-3 py-1.5 rounded-lg border font-semibold ${
                    c.includeInReport
                      ? 'bg-white border-[#0D6E52]/40 text-[#0B3B32]'
                      : 'bg-[#F3F0EA] border-[#D8D1C4] text-[#64748B]'
                  }`}
                >
                  {c.label} ({c.weight}%) {c.includeInReport ? '✓ يظهر بالتقرير' : '— مخفي بالتقرير'}
                </span>
              ))}
          </div>
        </div>
      )}

      {/* Read-only copy of the centre WhatsApp QR for teachers (no controls) */}
      {!isCenterAdmin && !!scopedTeacher && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 flex flex-col sm:flex-row items-center gap-4">
          {bridge.status === 'qr' && bridge.qrDataUrl ? (
            <img
              src={bridge.qrDataUrl}
              alt="QR كود ربط واتساب السنتر"
              className="w-32 h-32 rounded-lg border border-[#E5E0D5] bg-white p-1 shrink-0"
            />
          ) : (
            <div className="w-32 h-32 rounded-lg border border-dashed border-[#D8D1C4] bg-[#FAF8F5] flex flex-col items-center justify-center gap-1 shrink-0 text-center px-2">
              <QrCode className="w-7 h-7 text-[#8A641E]" />
              <span className="text-[11px] font-bold text-[#8A641E] leading-tight">
                {bridge.status === 'connected' ? 'مربوط بالفعل' : 'غير مربوط'}
              </span>
            </div>
          )}
          <div className="space-y-1 text-center sm:text-right">
            <h3 className="font-display text-sm font-bold text-[#0F1E2E]">QR واتساب السنتر</h3>
            {bridge.status === 'qr' && bridge.qrDataUrl ? (
              <p className="text-xs text-[#64748B] leading-relaxed">
                نفس الكود الموجود في لوحة الإدارة. صوّره بكاميرا واتساب بيزنس (الأجهزة المرتبطة ← ربط جهاز)
                لتبعت تقرير الطالب لولي الأمر من هنا مباشرة.
              </p>
            ) : bridge.status === 'connected' ? (
              <p className="text-xs text-[#0D6E52] font-bold leading-relaxed">
                واتساب السنتر متصل الآن، مش محتاج كود. تقدر تبعت تقرير الطالب لولي الأمر من هنا مباشرة.
              </p>
            ) : (
              <p className="text-xs text-[#64748B] leading-relaxed">
                واتساب السنتر مش مربوط دلوقتي، فمفيش كود يتعرض. الإدارة العليا هي اللي تربطه من إعداداتها،
                وبعد الربط هيظهر الكود هنا لوحده. لحد ساعتها تقدر تنسخ نص التقرير وتبعته بنفسك.
              </p>
            )}
          </div>
        </div>
      )}

      {!isCenterAdmin && !!scopedTeacher && bridge.status === 'connected' && (
        <div className="bg-[#ECFDF5] border border-[#0D6E52]/20 rounded-xl px-4 py-3 text-xs font-bold text-[#0D6E52]">
          واتساب السنتر متصل الآن · يمكنك إرسال تقرير الطالب لولي الأمر من هنا مباشرة.
        </div>
      )}

      {/* Linked Center WhatsApp Configuration & Live QR Bridge (Center Admin only) */}
      {isCenterAdmin && showWaSetup && (
        <div className="space-y-4">
          {/* Direct In-Platform QR Code Linked Device Card */}
          <div className="bg-white border border-[#0F1E2E]/20 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E5E0D5]">
              <div className="flex items-start gap-2.5">
                <QrCode className="w-5 h-5 text-[#0F1E2E] mt-0.5 shrink-0" />
                <div>
                  <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                    ربط الواتساب كجهاز ثانٍ بالـ QR كود داخل المنصة
                  </h3>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    ولّد QR كود هنا وصوّره بكاميرا تطبيق واتساب بيزنس (الأجهزة المرتبطة ← ربط جهاز) ليتم الإرسال المباشر من داخل المنصة.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`text-xs font-bold px-2.5 py-1 rounded ${
                    bridge.status === 'connected'
                      ? 'bg-[#ECFDF5] text-[#0D6E52]'
                      : bridge.status === 'qr' || bridge.status === 'connecting'
                      ? 'bg-[#FEF3C7] text-[#9E7221]'
                      : bridge.status === 'error'
                      ? 'bg-[#FEF2F2] text-[#B91C1C]'
                      : 'bg-[#F3F0EA] text-[#4A5568]'
                  }`}
                >
                  {bridge.status === 'connected'
                    ? 'متصل الآن'
                    : bridge.status === 'qr'
                    ? 'في انتظار التصوير بالهاتف'
                    : bridge.status === 'connecting'
                    ? 'جاري الاتصال...'
                    : bridge.status === 'error'
                    ? 'متوقف'
                    : 'غير متصل'}
                </span>
              </div>
            </div>

            <div className="bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] px-3.5 py-2.5 rounded-lg text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
              <span>
                تنبيه مهم: هذا الربط المباشر عبر خادم المنصة غير رسمي وقد ينقطع عند إعادة تشغيل الخادم أو يفرض قيوداً من واتساب؛ يُنصح بالتجربة على رقم ثانوي أولاً أو استخدام أزرار «فتح واتساب ويب» و«QR كود الرسالة» الآمنة بالأسفل للحفاظ على رقم السنتر الأساسي.
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              <div className="lg:col-span-7 space-y-3">
                {bridge.status === 'connected' ? (
                  <div className="p-4 bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl space-y-2">
                    <p className="text-sm font-bold text-[#0D6E52]">
                      الجهاز مرتبط بنجاح داخل المنصة
                    </p>
                    <p className="text-xs text-[#065F46]">
                      الحساب النشط: {bridge.displayName || 'واتساب السنتر'}{' '}
                      {bridge.phoneNumber ? (
                        <span className="font-mono font-bold" dir="ltr">
                          (+{bridge.phoneNumber})
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-[#065F46]">
                      يمكنك الآن استخدام زر «إرسال مباشر الآن» داخل التنبيهات للإرسال فوراً بدون مغادرة الصفحة.
                    </p>
                  </div>
                ) : (
                  <ol className="text-xs text-[#334155] space-y-1.5 list-decimal list-inside leading-relaxed">
                    <li>اضغط على زر «توليد QR كود للربط» ليظهر الرمز أمامك.</li>
                    <li>افتح تطبيق واتساب بيزنس أو واتساب على هاتفك.</li>
                    <li>
                      اختر القائمة (⋮) أو الإعدادات ← <strong>الأجهزة المرتبطة</strong> ←{' '}
                      <strong>ربط جهاز</strong>.
                    </li>
                    <li>وجّه كاميرا الهاتف نحو الرمز الظاهر على الشاشة ليرتبط فوراً.</li>
                  </ol>
                )}

                {bridge.errorMessage && (
                  <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 rounded-lg">
                    {bridge.errorMessage}
                  </p>
                )}

                {bridgeFeedback && (
                  <p className="text-xs text-[#0F1E2E] bg-[#F3F0EA] px-3 py-2 rounded-lg">
                    {bridgeFeedback}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {bridge.status !== 'connected' ? (
                    <>
                      <button
                        type="button"
                        disabled={bridgeBusy}
                        onClick={() => void handleConnectBridge(false)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
                      >
                        {bridgeBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <QrCode className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {bridge.status === 'qr'
                            ? 'تحديث الـ QR كود'
                            : 'توليد QR كود للربط'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowPairingInput((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-medium rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>ربط بكود رقم الهاتف</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void fetchBridgeStatus()}
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs text-[#4A5568] hover:text-[#0F1E2E] cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>تحديث الحالة</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={bridgeBusy}
                      onClick={() => void handleDisconnectBridge()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-semibold rounded-lg hover:bg-[#FEE2E2] cursor-pointer"
                    >
                      <Unplug className="w-3.5 h-3.5" />
                      <span>قطع ربط الجهاز</span>
                    </button>
                  )}
                </div>

                {showPairingInput && bridge.status !== 'connected' && (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <input
                      type="tel"
                      value={pairingInput}
                      onChange={(e) => setPairingInput(e.target.value)}
                      placeholder={centerPhone || 'أدخل رقم الهاتف مثل 010xxxxxxxx'}
                      className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-mono w-56"
                    />
                    <button
                      type="button"
                      disabled={bridgeBusy}
                      onClick={() => void handleConnectBridge(true)}
                      className="px-3.5 py-1.5 bg-[#0D6E52] text-white text-xs font-semibold rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      استخراج كود الإقران
                    </button>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 flex flex-col items-center justify-center p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl min-h-[220px]">
                {bridge.status === 'qr' && bridge.qrDataUrl ? (
                  <div className="text-center space-y-2">
                    <img
                      src={bridge.qrDataUrl}
                      alt="QR كود ربط واتساب بالمنصة"
                      className="w-48 h-48 mx-auto rounded-lg border border-[#D8D1C4] bg-white p-1.5"
                    />
                    <p className="text-xs font-semibold text-[#0F1E2E]">
                      صوّر هذا الكود الآن من واتساب هاتفك
                    </p>
                  </div>
                ) : bridge.status === 'qr' && bridge.pairingCode ? (
                  <div className="text-center space-y-2">
                    <p className="text-xs text-[#4A5568]">
                      أدخل هذا الكود في هاتفك داخل «الربط برقم الهاتف»:
                    </p>
                    <p className="font-mono text-2xl font-bold tracking-widest text-[#0F1E2E] bg-white px-4 py-2 rounded-lg border border-[#D8D1C4]">
                      {bridge.pairingCode}
                    </p>
                  </div>
                ) : bridge.status === 'connecting' ? (
                  <div className="text-center space-y-2 text-[#4A5568]">
                    <Loader2 className="w-8 h-8 animate-spin mx-auto text-[#0D6E52]" />
                    <p className="text-xs font-medium">جاري تجهيز QR كود الربط...</p>
                  </div>
                ) : bridge.status === 'connected' ? (
                  <div className="text-center space-y-2">
                    <div className="w-12 h-12 rounded-full bg-[#ECFDF5] text-[#0D6E52] flex items-center justify-center mx-auto">
                      <Check className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold text-[#0D6E52]">جاهز للإرسال المباشر</p>
                    <p className="text-xs text-[#64748B] font-mono">
                      +{bridge.phoneNumber}
                    </p>
                  </div>
                ) : (
                  <div className="text-center space-y-2 text-[#64748B]">
                    <QrCode className="w-10 h-10 mx-auto opacity-45" />
                    <p className="text-xs">
                      اضغط «توليد QR كود للربط» ليظهر الكود هنا
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Center Official WhatsApp Business / Web Settings */}
          <form
            onSubmit={handleSaveWaConfig}
            className="bg-white border border-[#0D6E52]/35 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5E0D5]">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-5 h-5 text-[#0D6E52]" />
                <div>
                  <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                    الطريقة الآمنة والمجانية (واتساب بيزنس / واتساب ويب)
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    افتح واتساب ويب الرسمي أو استخدم «QR كود الرسالة» لفتح المحادثة على تطبيق واتساب بيزنس بهاتفك دون أي قيود.
                  </p>
                </div>
              </div>
              <a
                href="https://web.whatsapp.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#ECFDF5] text-[#0D6E52] text-xs font-semibold rounded-lg hover:opacity-90 whitespace-nowrap self-start"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>فتح واتساب ويب الرسمي</span>
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  رقم واتساب بيزنس للسنتر
                </label>
                <input
                  type="tel"
                  maxLength={32}
                  value={centerPhone}
                  onChange={(e) => {
                    setWaConfigSaved(false);
                    setCenterPhone(e.target.value);
                  }}
                  placeholder="مثال: 010xxxxxxxx"
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  كود الدولة الافتراضي للأرقام
                </label>
                <select
                  value={countryCode}
                  onChange={(e) => {
                    setWaConfigSaved(false);
                    setCountryCode(e.target.value);
                  }}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  طريقة فتح الواتساب الخارجية
                </label>
                <select
                  value={launchMode}
                  onChange={(e) => {
                    setWaConfigSaved(false);
                    setLaunchMode(e.target.value as WhatsAppLaunchMode);
                  }}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="web">واتساب ويب (جهاز المتصفح المربوط)</option>
                  <option value="app">تطبيق واتساب بيزنس / wa.me</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  توقيع نهاية الرسالة
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={signature}
                  onChange={(e) => {
                    setWaConfigSaved(false);
                    setSignature(e.target.value);
                  }}
                  placeholder="سنتر نيو أكاديمي"
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="text-xs text-[#64748B]">
                {normalizedCenter ? (
                  <span className="text-[#0D6E52] font-semibold">
                    رقم السنتر المحفوظ: <span className="font-mono">+{normalizedCenter}</span>
                  </span>
                ) : (
                  <span>احفظ رقم واتساب بيزنس الخاص بالسنتر وتوقيع الرسائل.</span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowWaSetup(false)}
                  className="px-3.5 py-2 text-xs text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
                >
                  إخفاء الإعدادات
                </button>
                <button
                  type="submit"
                  disabled={savingWaConfig}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0D6E52] text-white text-xs font-semibold rounded-lg hover:opacity-90 cursor-pointer"
                >
                  {waConfigSaved && <Check className="w-3.5 h-3.5" />}
                  <span>
                    {savingWaConfig
                      ? 'جاري الحفظ...'
                      : waConfigSaved
                      ? 'تم حفظ الإعدادات'
                      : 'حفظ الإعدادات'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Alert Composer Form */}
      {showForm && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              {editingId ? 'تعديل التنبيه' : 'كتابة تنبيه لولي الأمر وإرساله واتساب'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                اختيار الطالب (لجلب رقم ولي الأمر تلقائياً)
              </label>
              <select
                value={studentId}
                onChange={(e) => handleStudentSelect(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                <option value="">إدخال يدوي / مجموعة أو جروب واتساب</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.studentCode}) {s.parentPhone ? `— ${s.parentPhone}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                اسم الطالب / المستهدف *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.fullNameMax}
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                رقم واتساب ولي الأمر (المستلم)
              </label>
              <input
                type="tel"
                maxLength={FIELD_LIMITS.parentPhoneMax}
                value={parentPhone}
                onChange={(e) => setParentPhone(e.target.value)}
                placeholder="010xxxxxxxx (اتركه فارغاً لاختيار جروب في واتساب)"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                عنوان التنبيه *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.titleMax}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: تنبيه بخصوص غياب حصة اليوم أو نتيجة الاختبار"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">الأهمية</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as AlertPriority)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="عادي">عادي</option>
                  <option value="مهم">مهم</option>
                  <option value="عاجل">عاجل</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">الحالة</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AlertStatus)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="جديد">جديد</option>
                  <option value="تم الإرسال">تم الإرسال</option>
                  <option value="تمت المتابعة">تمت المتابعة</option>
                </select>
              </div>
            </div>
          </div>

          {/* Quick Alert Message Presets */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs font-semibold text-[#64748B]">صيغ جاهزة سريعة:</span>
            <button
              type="button"
              onClick={() => applyAlertTemplate('absence')}
              className="px-3 py-1 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-medium rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
            >
              رسالة غياب حصة
            </button>
            <button
              type="button"
              onClick={() => applyAlertTemplate('tuition')}
              className="px-3 py-1 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-medium rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
            >
              رسالة مصاريف
            </button>
            <button
              type="button"
              onClick={() => applyAlertTemplate('exam')}
              className="px-3 py-1 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-medium rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
            >
              رسالة نتيجة امتحان
            </button>
            <button
              type="button"
              onClick={() => applyAlertTemplate('thanks')}
              className="px-3 py-1 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-medium rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
            >
              شكر وتقدير
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1.5">
              نص الرسالة الموجهة لولي الأمر *
            </label>
            <textarea
              rows={3}
              required
              maxLength={FIELD_LIMITS.alertMessageMax}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="اكتب نص التنبيه ليُرسل فوراً عبر الواتساب..."
              className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#E5E0D5]">
            <p className="text-xs text-[#64748B]">
              {isManagerOnly
                ? 'نطاق الاستلام: المدير فقط (متابعة داخلية دون إرسال لولي الأمر)'
                : parentPhone.trim()
                ? `المستلم: ${normalizePhoneForWhatsApp(parentPhone, countryCode)}`
                : 'بدون رقم محدد، يمكنك فتح واتساب لاختيار الجروب أو المحادثة يدوياً'}
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#F3F0EA] disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ فقط'}
              </button>

              {!isManagerOnly && canSendFormWhatsApp && (
                <button
                  type="button"
                  onClick={() =>
                    void handleOpenMessageQr(
                      title.trim(),
                      studentName.trim(),
                      parentPhone,
                      draftWhatsAppText
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
                >
                  <QrCode className="w-4 h-4 text-[#9E7221]" />
                  <span>QR كود للرسالة</span>
                </button>
              )}

              {!isManagerOnly && isBridgeConnected && canSendFormWhatsApp && parentPhone.trim() && (
                <button
                  type="button"
                  disabled={sendingDirectId === 'composer'}
                  onClick={() =>
                    void handleDirectSendFromPlatform(parentPhone, draftWhatsAppText)
                  }
                  className="inline-flex items-center gap-2 px-5 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
                >
                  {sendingDirectId === 'composer' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>إرسال مباشر من المنصة</span>
                </button>
              )}

              {!isManagerOnly &&
                (canSendFormWhatsApp ? (
                  <a
                    href={draftWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      void persistAlert('تم الإرسال');
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2 bg-[#0D6E52] text-white text-sm font-semibold rounded-lg hover:opacity-90 cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>حفظ وفتح واتساب الآن</span>
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-2 px-5 py-2 bg-[#0D6E52]/40 text-white text-sm font-semibold rounded-lg cursor-not-allowed">
                    <Send className="w-4 h-4" />
                    <span>حفظ وفتح واتساب الآن</span>
                  </span>
                ))}
            </div>
          </div>
        </form>
      )}

      {/* Alerts Grid */}
      {visibleAlerts.length === 0 ? (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-12 text-center">
          <BellRing className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
          <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
            {alerts.length === 0
              ? 'لا توجد تنبيهات لأولياء الأمور'
              : 'لا توجد تنبيهات مطابقة للتصنيف المختار'}
          </h3>
          <p className="mt-1 text-sm text-[#64748B]">
            اكتب تنبيهاً لأي طالب أو فعّل التنبيه التلقائي داخل الحصة ليظهر هنا فوراً.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleAlerts.map((alert) => {
            const priorityColor =
              alert.priority === 'عاجل'
                ? 'text-[#B91C1C]'
                : alert.priority === 'مهم'
                ? 'text-[#9E7221]'
                : 'text-[#4A5568]';

            const waText = formatAlertMessage(alert.studentName, alert.title, alert.message);
            const waHref = buildWhatsAppUrl(alert.parentPhone, waText, activeConfig);
            const linkedSession = sessions.find((s) => alert.id.includes(s.id));
            const linkedStudent = alert.studentId
              ? students.find((s) => s.id === alert.studentId)
              : undefined;
            const alertPortalKey = `alert_${alert.id}`;

            return (
              <div
                key={alert.id}
                className="bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs mb-2">
                    <span className={`font-bold ${priorityColor}`}>
                      أولوية: {alert.priority} · {alert.studentName}
                    </span>
                    {isManagerOnly ? (
                      <span className="text-[11px] font-semibold text-[#64748B]">للمدير فقط</span>
                    ) : (
                      alert.parentPhone && (
                        <span className="font-mono text-[#64748B] tabular-nums">
                          {alert.parentPhone}
                        </span>
                      )
                    )}
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#0F1E2E]">{alert.title}</h3>
                  <p className="mt-2 text-sm text-[#334155] leading-relaxed whitespace-pre-line">
                    {alert.message}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#E5E0D5] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <select
                      value={alert.status}
                      onChange={(e) => handleQuickStatus(alert, e.target.value as AlertStatus)}
                      className="px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded text-xs font-medium"
                    >
                      <option value="جديد">جديد</option>
                      <option value="تم الإرسال">تم الإرسال</option>
                      <option value="تمت المتابعة">تمت المتابعة</option>
                    </select>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {linkedSession && onOpenSession && (
                        <button
                          type="button"
                          onClick={() => onOpenSession(linkedSession.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0B3B32] text-[11px] font-semibold rounded hover:bg-[#ECFDF5] cursor-pointer"
                          title="فتح سجل الحصة المرتبطة"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>فتح الحصة</span>
                        </button>
                      )}
                      {alert.studentId && onOpenStudent && (
                        <button
                          type="button"
                          onClick={() => onOpenStudent(alert.studentId || '')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#8A641E] text-[11px] font-semibold rounded hover:bg-[#FAF5EB] cursor-pointer"
                          title="فتح ملف الطالب"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>ملف الطالب</span>
                        </button>
                      )}
                      {linkedStudent && (
                        <>
                          <button
                            type="button"
                            disabled={busyPortalKey === alertPortalKey}
                            onClick={() =>
                              void handleCopyStudentPortalLink(linkedStudent, alertPortalKey)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-[11px] font-bold rounded hover:border-[#0B3B32] disabled:opacity-50 cursor-pointer"
                            title="نسخ رابط تقرير ولي الأمر المباشر"
                          >
                            {copiedPortalKey === alertPortalKey ? (
                              <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
                            ) : (
                              <Link2 className="w-3.5 h-3.5 text-[#9E7221]" />
                            )}
                            <span>
                              {copiedPortalKey === alertPortalKey ? 'تم النسخ' : 'نسخ اللينك'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={busyPortalKey === alertPortalKey}
                            onClick={() =>
                              void handleRegenerateStudentPortalLink(linkedStudent, alertPortalKey)
                            }
                            className="inline-flex items-center gap-1 px-2 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#4A5568] text-[11px] font-semibold rounded hover:text-[#B91C1C] hover:border-[#FECACA] disabled:opacity-50 cursor-pointer"
                            title="إعادة توليد اللينك وإيقاف القديم"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>تجديد اللينك</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {!isManagerOnly && isBridgeConnected && alert.parentPhone && (
                      <button
                        type="button"
                        disabled={sendingDirectId === alert.id}
                        onClick={() =>
                          void handleDirectSendFromPlatform(alert.parentPhone || '', waText, alert)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
                      >
                        {sendingDirectId === alert.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : directSentId === alert.id ? (
                          <Check className="w-3.5 h-3.5 text-[#34D399]" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>{directSentId === alert.id ? 'تم الإرسال!' : 'إرسال مباشر'}</span>
                      </button>
                    )}

                    {!isManagerOnly && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (alert.status === 'جديد') {
                            void handleQuickStatus(alert, 'تم الإرسال');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0D6E52] text-white text-xs font-semibold rounded hover:opacity-90 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>فتح واتساب</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        void handleOpenMessageQr(
                          alert.title,
                          alert.studentName,
                          alert.parentPhone || '',
                          waText
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-medium rounded hover:bg-[#F3F0EA] cursor-pointer"
                      title="عرض QR كود للتصوير بهاتفك"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#9E7221]" />
                      <span>QR</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyAlert(alert)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-medium rounded hover:bg-[#F3F0EA] cursor-pointer"
                    >
                      {copiedId === alert.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#0D6E52]" />
                          <span>تم النسخ</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEdit(alert)}
                      className="p-1.5 text-[#4A5568] hover:text-[#0F1E2E] hover:bg-[#F3F0EA] rounded cursor-pointer"
                      title="تعديل"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(alert)}
                      className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                      title="حذف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Per-Message Phone Camera QR Modal */}
      {messageQrModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setMessageQrModal(null)}
        >
          <div
            className="bg-white rounded-2xl border border-[#E5E0D5] max-w-sm w-full p-6 space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#E5E0D5]">
              <h4 className="font-display font-bold text-base text-[#0F1E2E]">
                صوّر الكود بكاميرا هاتفك
              </h4>
              <button
                type="button"
                onClick={() => setMessageQrModal(null)}
                className="p-1 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-[#4A5568] space-y-0.5">
              <p className="font-bold text-[#0F1E2E]">{messageQrModal.title}</p>
              <p>
                {messageQrModal.studentName} ·{' '}
                <span className="font-mono">{messageQrModal.phoneLabel}</span>
              </p>
            </div>

            <img
              src={messageQrModal.qrDataUrl}
              alt="QR كود لإرسال الرسالة عبر واتساب"
              className="w-56 h-56 mx-auto rounded-xl border border-[#D8D1C4] p-2 bg-white"
            />

            <p className="text-xs text-[#64748B] leading-relaxed">
              وجّه كاميرا هاتفك نحو الرمز ليفتح تطبيق واتساب بيزنس مباشرةً والرسالة مكتوبة وجاهزة للإرسال.
            </p>

            <a
              href={messageQrModal.waLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 w-full py-2.5 bg-[#0D6E52] text-white text-xs font-semibold rounded-lg hover:opacity-90"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>أو افتح الرابط من هذا الجهاز</span>
            </a>
          </div>
        </div>
      )}
      {reportWorkbenchStudent && (
        <MonthlyParentReportWorkbench
          student={reportWorkbenchStudent}
          sessions={sessions}
          records={records}
          groups={groups}
          teacherProfiles={teacherProfiles}
          parentAlerts={alerts}
          methodology={resolvedMethodology}
          teacherId={targetMethodTeacherId}
          ownerId={ownerId}
          auditActor={auditActor}
          isManagerOnly={isManagerOnly}
          initialMonthName={reportMonthName}
          initialYear={reportTargetYear}
          onClose={() => setReportWorkbenchStudent(null)}
        />
      )}
    </div>
  );
};
