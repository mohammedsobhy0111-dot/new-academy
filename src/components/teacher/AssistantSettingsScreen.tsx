import React, { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  Bell,
  Bot,
  CheckCircle2,
  Eye,
  FileText,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Users,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  CENTER_ALERT_RULE_LABELS,
  type CenterAlertRuleType,
  type CenterAssistantConfig,
  type ClassGroup,
  type ClassSession,
  type EnrollmentCard,
  type ParentAlert,
  type PortalRegistration,
  type ResolvedCenterAssistantConfig,
  type Student,
  type StudentRecord,
  type StudentRiskStatus,
  type TeacherProfile,
} from '../../types';
import {
  ASSISTANT_CONFIG_DEFAULTS,
  ASSISTANT_FIELD_BOUNDS,
  ASSISTANT_TEMPLATE_VARIABLES,
  buildAssistantConfigDiffSummary,
  DEFAULT_ASSISTANT_MESSAGE_TEMPLATE,
  DEFAULT_WELCOME_ALERT_TEMPLATE,
  draftToConfigInput,
  renderAssistantTemplate,
  renderWelcomeAlertTemplate,
  resolveAssistantConfig,
  toAssistantConfigDraft,
  WELCOME_TEMPLATE_VARIABLES,
  type AssistantConfigDraft,
} from '../../utils/assistantConfig';
import {
  computeAssistantConfigImpactPreview,
  type AssistantConfigImpactPreviewResult,
} from '../../utils/assistantImpactPreview';
import { recordAuditLog, type AuditActorContext } from '../../utils/auditLog';

interface AssistantSettingsScreenProps {
  rawConfig: Partial<CenterAssistantConfig> | null;
  activeConfig: ResolvedCenterAssistantConfig;
  isPrimaryOwner: boolean;
  ownerUid: string;
  ownerEmail: string;
  auditActor: AuditActorContext;
  students: Student[];
  classSessions: ClassSession[];
  records: StudentRecord[];
  groups: ClassGroup[];
  parentAlerts: ParentAlert[];
  teacherProfiles: TeacherProfile[];
  enrollmentCards: EnrollmentCard[];
  registrations: PortalRegistration[];
}

const RISK_BADGE_STYLE: Record<StudentRiskStatus, string> = {
  'في خطر': 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  'يحتاج متابعة': 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  مستقر: 'bg-[#ECFDF5] text-[#0D6E52] border-[#A7F3D0]',
};

const RULE_TOGGLE_ITEMS: Array<{
  ruleType: CenterAlertRuleType;
  field: keyof Pick<
    AssistantConfigDraft,
    | 'enableAttendanceAlerts'
    | 'enableExamAlerts'
    | 'enableRecitationAlerts'
    | 'enableHomeworkAlerts'
    | 'enableActivityAlerts'
    | 'enableFeesAlerts'
  >;
  label: string;
  hint: string;
}> = [
  {
    ruleType: 'attendance',
    field: 'enableAttendanceAlerts',
    label: 'تنبيهات الغياب',
    hint: 'رصد عدد الغياب خلال الفترة أو الغياب المتتالي',
  },
  {
    ruleType: 'exam',
    field: 'enableExamAlerts',
    label: 'تنبيهات الامتحان',
    hint: 'مقارنة الدرجة بالنسبة الكاملة أو متوسط الطالب',
  },
  {
    ruleType: 'recitation',
    field: 'enableRecitationAlerts',
    label: 'تنبيهات التسميع',
    hint: 'رصد حالات عدم إتقان التسميع في الحصص',
  },
  {
    ruleType: 'homework',
    field: 'enableHomeworkAlerts',
    label: 'تنبيهات الواجب',
    hint: 'رصد عدم عمل أو عدم اكتمال الواجب المنزلي',
  },
  {
    ruleType: 'activity',
    field: 'enableActivityAlerts',
    label: 'تنبيهات النشاط',
    hint: 'رصد ضعف التفاعل والمشاركة داخل الحصة',
  },
  {
    ruleType: 'fees',
    field: 'enableFeesAlerts',
    label: 'تنبيهات المصاريف',
    hint: 'رصد تأخر سداد المصاريف بعد المدة المحددة',
  },
];

function NumericSettingInput({
  label,
  value,
  onChange,
  defaultValue,
  boundsKey,
  helper,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  defaultValue: number;
  boundsKey: keyof typeof ASSISTANT_FIELD_BOUNDS;
  helper?: string;
}) {
  const bounds = ASSISTANT_FIELD_BOUNDS[boundsKey];
  const isBlank = value.trim() === '';
  return (
    <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3.5">
      <label className="block text-xs font-extrabold text-[#0F1E2E] mb-1.5">{label}</label>
      <div className="flex items-center gap-2">
        <input
          type="number"
          inputMode="numeric"
          min={bounds.min}
          max={bounds.max}
          value={value}
          placeholder={`الافتراضي: ${defaultValue}`}
          onChange={(e) => onChange(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-[#D7D0C3] bg-white text-sm font-mono tabular-nums text-[#0F1E2E] focus:outline-none focus:ring-2 focus:ring-[#0B3B32]/25 focus:border-[#0B3B32]"
        />
        <span className="text-xs font-bold text-[#64748B] shrink-0">{bounds.unit}</span>
      </div>
      <p className="mt-1.5 text-[11px] text-[#64748B]">
        {isBlank ? (
          <span className="text-[#B45309] font-semibold">
            الحقل فارغ — يُطبّق الافتراضي: {defaultValue} {bounds.unit}
          </span>
        ) : (
          <span>
            المدى المسموح: {bounds.min} إلى {bounds.max} {bounds.unit}
            {helper ? ` · ${helper}` : ''}
          </span>
        )}
      </p>
    </div>
  );
}

export const AssistantSettingsScreen: React.FC<AssistantSettingsScreenProps> = ({
  rawConfig,
  activeConfig,
  isPrimaryOwner,
  ownerUid,
  ownerEmail,
  auditActor,
  students,
  classSessions,
  records,
  groups,
  parentAlerts,
  teacherProfiles,
  enrollmentCards,
  registrations,
}) => {
  const [draft, setDraft] = useState<AssistantConfigDraft>(() =>
    toAssistantConfigDraft(rawConfig)
  );
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [impactPreview, setImpactPreview] = useState<AssistantConfigImpactPreviewResult | null>(
    null
  );

  useEffect(() => {
    setDraft(toAssistantConfigDraft(rawConfig));
  }, [rawConfig]);

  const draftResolved = useMemo(
    () => resolveAssistantConfig(draftToConfigInput(draft)),
    [draft]
  );

  const liveTemplatePreview = useMemo(
    () =>
      renderAssistantTemplate(draft.messageTemplate, {
        studentName: 'أحمد محمد',
        count: draftResolved.absenceThreshold,
        ruleTitle: 'الغياب',
        groupName: 'مجموعة النخبة',
        teacherName: teacherProfiles[0]?.name || 'المعلم',
        periodDays: draftResolved.absencePeriodDays,
        dates: ['2026-12-01', '2026-12-05', '2026-12-09'],
        threshold: draftResolved.absenceThreshold,
        gradeLevel: 'الصف الثالث الثانوي',
      }),
    [draft.messageTemplate, draftResolved, teacherProfiles]
  );

  const liveWelcomeTemplatePreview = useMemo(
    () =>
      renderWelcomeAlertTemplate(draft.welcomeTemplate, {
        studentName: 'أحمد محمد',
        studentCode: '101',
        gradeLevel: 'الصف الأول الإعدادي',
        groupName: 'مجموعة السبت والثلاثاء',
        teacherName: teacherProfiles[0]?.name || 'المعلم',
        sessionTitle: 'الحصة الأولى — جبر',
        sessionDate: '2026-12-11',
      }),
    [draft.welcomeTemplate, teacherProfiles]
  );

  const updateField = <K extends keyof AssistantConfigDraft>(
    key: K,
    val: AssistantConfigDraft[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
    setImpactPreview(null);
    setSaveMessage(null);
    setErrorMessage(null);
  };

  const handleInsertVariable = (token: string) => {
    const base = draft.messageTemplate || DEFAULT_ASSISTANT_MESSAGE_TEMPLATE;
    const spacer = base.endsWith(' ') || base.length === 0 ? '' : ' ';
    updateField('messageTemplate', `${base}${spacer}${token}`);
  };

  const handleInsertWelcomeVariable = (token: string) => {
    const base = draft.welcomeTemplate || DEFAULT_WELCOME_ALERT_TEMPLATE;
    const spacer = base.endsWith(' ') || base.length === 0 ? '' : ' ';
    updateField('welcomeTemplate', `${base}${spacer}${token}`);
  };

  const handlePreviewImpact = () => {
    setErrorMessage(null);
    const preview = computeAssistantConfigImpactPreview({
      currentConfig: activeConfig,
      draftConfig: draftResolved,
      students,
      classSessions,
      records,
      groups,
      parentAlerts,
      teacherProfiles,
      enrollmentCards,
      registrations,
      scopedTeacherId: null,
    });
    setImpactPreview(preview);
  };

  const handleResetDefaults = () => {
    setDraft(toAssistantConfigDraft({ ...ASSISTANT_CONFIG_DEFAULTS }));
    setImpactPreview(null);
    setSaveMessage('تم استعادة القيم الافتراضية في المسودة — اضغط «حفظ الإعدادات» لتطبيقها.');
    setErrorMessage(null);
  };

  const handleSave = async () => {
    if (!isPrimaryOwner || !ownerUid) {
      setErrorMessage('التعديل متاح للمدير الأعلى للسنتر فقط.');
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setSaveMessage(null);

    try {
      const inputPayload = draftToConfigInput(draft);
      const nextResolved = resolveAssistantConfig(inputPayload);

      await setDoc(doc(db, 'center_settings', 'assistant_config'), {
        ...inputPayload,
        updatedBy: ownerUid.slice(0, 128),
        updatedByEmail: (ownerEmail || '').slice(0, 120),
        updatedAt: serverTimestamp(),
      });

      const summary = buildAssistantConfigDiffSummary(activeConfig, nextResolved);
      await recordAuditLog(auditActor, {
        action: 'assistant_config_update',
        targetType: 'center_settings',
        targetId: 'assistant_config',
        targetName: 'إعدادات مساعد السنتر',
        teacherId: '',
        summary,
      });

      setSaveMessage('تم حفظ إعدادات مساعد السنتر وتحديث سجل التدقيق بنجاح.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'تعذر حفظ الإعدادات. يرجى المحاولة مرة أخرى.'
      );
      handleFirestoreError(err, OperationType.WRITE, 'center_settings/assistant_config');
    } finally {
      setSaving(false);
    }
  };

  if (!isPrimaryOwner) {
    return (
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-8 text-center">
        <Lock className="w-10 h-10 text-[#B91C1C] mx-auto mb-3" />
        <h2 className="text-lg font-extrabold text-[#0F1E2E] mb-1">صلاحية مقصورة على المدير الأعلى</h2>
        <p className="text-sm text-[#64748B]">
          هذه الشاشة مخصصة لصاحب السنتر الأساسي لضبط قواعد التنبيه وحدود التحليل.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header Banner */}
      <div className="bg-[#0B3B32] text-white rounded-2xl p-6 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[#A7F3D0] text-xs font-bold mb-1">
            <ShieldCheck className="w-4 h-4" />
            <span>حوكمة مركزية · المدير الأعلى</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight flex items-center gap-2.5">
            <Sliders className="w-6 h-6 text-[#D4AF37]" />
            إعدادات مساعد السنتر
          </h1>
          <p className="text-sm text-[#D1FAE5] mt-1 max-w-2xl">
            جميع قواعد التنبيهات، حدود تصنيف الطلاب، أسلوب صياغة الرسائل، وجهات الاستلام تُقرأ
            مباشرة من هذه الإعدادات دون أي حدود ثابتة داخل الكود. أي حقل يُترك فارغاً يستخدم القيمة
            الافتراضية تلقائياً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handlePreviewImpact}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-bold border border-white/20 transition cursor-pointer"
          >
            <Eye className="w-4 h-4" />
            معاينة الأثر
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#E2E8F0] text-xs font-bold border border-white/15 transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            الافتراضي
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#C49D27] text-[#0F1E2E] text-sm font-black shadow-sm transition disabled:opacity-50 cursor-pointer"
          >
            {saving ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            {saving ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
          </button>
        </div>
      </div>

      {saveMessage && (
        <div className="bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] rounded-xl px-4 py-3 text-sm font-bold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0 text-[#0D6E52]" />
          <span>{saveMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl px-4 py-3 text-sm font-bold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Impact Preview Panel */}
      {impactPreview && (
        <div className="bg-white border-2 border-[#0B3B32] rounded-2xl p-5 shadow-md space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E5E0D5] pb-3.5">
            <div>
              <h2 className="text-base font-black text-[#0F1E2E] flex items-center gap-2">
                <Eye className="w-5 h-5 text-[#0B3B32]" />
                نتيجة «معاينة الأثر» قبل الحفظ
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                مقارنة وضع الطلاب الحالي مع النتيجة المتوقعة عند تطبيق المسودة الحالية.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="px-3 py-1.5 rounded-lg bg-[#0B3B32] text-white">
                سيؤثر على: {impactPreview.affectedStudentsCount} طالب
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-[#FAF8F5] border border-[#E5E0D5] text-[#0F1E2E]">
                تغيّر الحالة: {impactPreview.statusChangesCount}
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52]">
                تنبيهات جديدة: +{impactPreview.addedAlertsCount}
              </span>
              <span className="px-3 py-1.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C]">
                تنبيهات متوقفة: -{impactPreview.removedAlertsCount}
              </span>
            </div>
          </div>

          {impactPreview.affectedStudentsCount === 0 ? (
            <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 text-sm text-[#475569] font-semibold">
              التغييرات الحالية في المسودة لن تغيّر حالة أي طالب أو تنبيهاته النشطة مقارنة
              بالإعدادات المطبّقة حالياً ({students.length} طالب).
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto border border-[#E5E0D5] rounded-xl divide-y divide-[#EFECE4]">
              {impactPreview.affectedStudents.map((row) => (
                <div
                  key={row.studentId}
                  className="p-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-2 hover:bg-[#FAF8F5]"
                >
                  <div>
                    <div className="text-sm font-extrabold text-[#0F1E2E]">{row.studentName}</div>
                    <div className="text-xs text-[#64748B]">
                      {row.gradeLevel} · {row.groupName}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {row.statusChanged && (
                      <div className="flex items-center gap-1.5 bg-[#FAF8F5] px-2.5 py-1 rounded-lg border border-[#E5E0D5]">
                        <span
                          className={`px-2 py-0.5 rounded border font-bold ${RISK_BADGE_STYLE[row.prevStatus]}`}
                        >
                          {row.prevStatus}
                        </span>
                        <span className="text-[#64748B] font-bold">←</span>
                        <span
                          className={`px-2 py-0.5 rounded border font-bold ${RISK_BADGE_STYLE[row.nextStatus]}`}
                        >
                          {row.nextStatus}
                        </span>
                      </div>
                    )}
                    {row.addedRules.map((r) => (
                      <span
                        key={`add_${r}`}
                        className="px-2.5 py-1 rounded-lg bg-[#ECFDF5] text-[#0D6E52] border border-[#A7F3D0] font-bold"
                      >
                        + تنبيه {CENTER_ALERT_RULE_LABELS[r]}
                      </span>
                    ))}
                    {row.removedRules.map((r) => (
                      <span
                        key={`rem_${r}`}
                        className="px-2.5 py-1 rounded-lg bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] font-bold"
                      >
                        - إيقاف {CENTER_ALERT_RULE_LABELS[r]}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 1. Rule Toggles */}
      <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-black text-[#0F1E2E] flex items-center gap-2">
              <Bell className="w-5 h-5 text-[#0B3B32]" />
              ١) تفعيل وإيقاف أنواع التنبيهات
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              أي نوع متوقف هنا ممنوع يطلّع تنبيه في الفحص الدوري أو المباشر أو شاشات التنبيهات.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {RULE_TOGGLE_ITEMS.map((item) => {
            const checked = Boolean(draft[item.field]);
            return (
              <label
                key={item.field}
                className={`flex items-start justify-between gap-3 p-3.5 rounded-xl border transition cursor-pointer ${
                  checked
                    ? 'bg-[#F3FAF7] border-[#A7F3D0]'
                    : 'bg-[#FAF8F5] border-[#E5E0D5] opacity-80'
                }`}
              >
                <div>
                  <div className="text-sm font-extrabold text-[#0F1E2E]">{item.label}</div>
                  <div className="text-[11px] text-[#64748B] mt-0.5">{item.hint}</div>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => updateField(item.field, e.target.checked)}
                  className="mt-1 w-5 h-5 accent-[#0B3B32] rounded cursor-pointer shrink-0"
                />
              </label>
            );
          })}
        </div>
      </section>

      {/* 2. Absence Rules + 3. Exam Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 shadow-sm space-y-4">
          <div>
            <h2 className="text-base font-black text-[#0F1E2E]">٢) قواعد الغياب</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              التحكم في عدد مرات الغياب، نافذة الحساب بالأيام، والغياب المتتالي.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <NumericSettingInput
              label="عدد مرات الغياب المسبّب للتنبيه"
              value={draft.absenceThreshold}
              onChange={(v) => updateField('absenceThreshold', v)}
              defaultValue={ASSISTANT_CONFIG_DEFAULTS.absenceThreshold}
              boundsKey="absenceThreshold"
            />
            <NumericSettingInput
              label="فترة حساب الغياب بالأيام"
              value={draft.absencePeriodDays}
              onChange={(v) => updateField('absencePeriodDays', v)}
              defaultValue={ASSISTANT_CONFIG_DEFAULTS.absencePeriodDays}
              boundsKey="absencePeriodDays"
            />
          </div>

          <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3.5 space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-sm font-extrabold text-[#0F1E2E]">
                  إطلاق تنبيه للغياب المتتالي لوحده
                </div>
                <div className="text-[11px] text-[#64748B]">
                  لو الطالب غاب حصصاً متتالية يصدر تنبيه حتى لو إجمالي الفترة أقل من الحد العام.
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.consecutiveAbsenceAlertEnabled}
                onChange={(e) =>
                  updateField('consecutiveAbsenceAlertEnabled', e.target.checked)
                }
                className="w-5 h-5 accent-[#0B3B32] cursor-pointer shrink-0"
              />
            </label>

            {draft.consecutiveAbsenceAlertEnabled && (
              <NumericSettingInput
                label="عدد الحصص المتتالية لإطلاق التنبيه"
                value={draft.consecutiveAbsenceThreshold}
                onChange={(v) => updateField('consecutiveAbsenceThreshold', v)}
                defaultValue={ASSISTANT_CONFIG_DEFAULTS.consecutiveAbsenceThreshold}
                boundsKey="consecutiveAbsenceThreshold"
              />
            )}
          </div>
        </section>

        <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 shadow-sm space-y-4">
          <div>
            <h2 className="text-base font-black text-[#0F1E2E]">٣) قواعد الامتحان</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              تحديد النسبة الدنيا وطريقة المقارنة لكل نتيجة امتحان مرصودة.
            </p>
          </div>

          <NumericSettingInput
            label="النسبة التي تحتها يطلع تنبيه"
            value={draft.examThresholdPercent}
            onChange={(v) => updateField('examThresholdPercent', v)}
            defaultValue={ASSISTANT_CONFIG_DEFAULTS.examThresholdPercent}
            boundsKey="examThresholdPercent"
          />

          <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3.5 space-y-2.5">
            <div className="text-xs font-extrabold text-[#0F1E2E]">طريقة مقارنة نسبة الامتحان</div>
            <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-white border border-[#E5E0D5] cursor-pointer">
              <input
                type="radio"
                name="examCompareMode"
                checked={draft.examCompareMode === 'full_score'}
                onChange={() => updateField('examCompareMode', 'full_score')}
                className="mt-0.5 accent-[#0B3B32]"
              />
              <div>
                <div className="text-xs font-extrabold text-[#0F1E2E]">من الدرجة الكاملة للامتحان</div>
                <div className="text-[11px] text-[#64748B]">
                  يُقارن نسبة الطالب في الامتحان مباشرة مع الحد ({draftResolved.examThresholdPercent}%).
                </div>
              </div>
            </label>
            <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-white border border-[#E5E0D5] cursor-pointer">
              <input
                type="radio"
                name="examCompareMode"
                checked={draft.examCompareMode === 'student_average'}
                onChange={() => updateField('examCompareMode', 'student_average')}
                className="mt-0.5 accent-[#0B3B32]"
              />
              <div>
                <div className="text-xs font-extrabold text-[#0F1E2E]">من متوسط الطالب السابق</div>
                <div className="text-[11px] text-[#64748B]">
                  عند اختيار متوسط الطالب: يُقارن أحدث امتحان بنسبة ({draftResolved.examThresholdPercent}%
                  {' × '}متوسط درجات الطالب السابقة)، وإذا لم تتوفر درجات سابقة يُطبّق من الدرجة الكاملة.
                </div>
              </div>
            </label>
          </div>
        </section>
      </div>

      {/* 4. Recitation, Homework, Activity + 5. Fees */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 shadow-sm space-y-4">
          <div>
            <h2 className="text-base font-black text-[#0F1E2E]">
              ٤) التسميع والواجب والنشاط
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              عدد مرات التقصير خلال فترة المتابعة ({draftResolved.absencePeriodDays} يوم) لإطلاق التنبيه.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div className="space-y-2">
              <label className="flex items-center justify-between text-xs font-bold text-[#0F1E2E] cursor-pointer">
                <span>تفعيل تنبيه التسميع</span>
                <input
                  type="checkbox"
                  checked={draft.enableRecitationAlerts}
                  onChange={(e) => updateField('enableRecitationAlerts', e.target.checked)}
                  className="w-4 h-4 accent-[#0B3B32]"
                />
              </label>
              <NumericSettingInput
                label="حد مرات عدم إتقان التسميع"
                value={draft.recitationTriggerCount}
                onChange={(v) => updateField('recitationTriggerCount', v)}
                defaultValue={ASSISTANT_CONFIG_DEFAULTS.recitationTriggerCount}
                boundsKey="recitationTriggerCount"
              />
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between text-xs font-bold text-[#0F1E2E] cursor-pointer">
                <span>تفعيل تنبيه الواجب</span>
                <input
                  type="checkbox"
                  checked={draft.enableHomeworkAlerts}
                  onChange={(e) => updateField('enableHomeworkAlerts', e.target.checked)}
                  className="w-4 h-4 accent-[#0B3B32]"
                />
              </label>
              <NumericSettingInput
                label="حد مرات التقصير في الواجب"
                value={draft.homeworkTriggerCount}
                onChange={(v) => updateField('homeworkTriggerCount', v)}
                defaultValue={ASSISTANT_CONFIG_DEFAULTS.homeworkTriggerCount}
                boundsKey="homeworkTriggerCount"
              />
            </div>

            <div className="space-y-2">
              <label className="flex items-center justify-between text-xs font-bold text-[#0F1E2E] cursor-pointer">
                <span>تفعيل تنبيه النشاط والتفاعل</span>
                <input
                  type="checkbox"
                  checked={draft.enableActivityAlerts}
                  onChange={(e) => updateField('enableActivityAlerts', e.target.checked)}
                  className="w-4 h-4 accent-[#0B3B32]"
                />
              </label>
              <NumericSettingInput
                label="حد مرات ضعف النشاط"
                value={draft.activityTriggerCount}
                onChange={(v) => updateField('activityTriggerCount', v)}
                defaultValue={ASSISTANT_CONFIG_DEFAULTS.activityTriggerCount}
                boundsKey="activityTriggerCount"
              />
            </div>
          </div>
        </section>

        <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 shadow-sm space-y-4">
          <div>
            <h2 className="text-base font-black text-[#0F1E2E]">٥) قواعد المصاريف</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              متى يظهر تنبيه تأخر السداد وهل الدفع الجزئي يدخل ضمن التأخير وحالة الطالب.
            </p>
          </div>

          <NumericSettingInput
            label="بعد كام يوم تأخير يطلع تنبيه المصاريف"
            value={draft.feesDelayDays}
            onChange={(v) => updateField('feesDelayDays', v)}
            defaultValue={ASSISTANT_CONFIG_DEFAULTS.feesDelayDays}
            boundsKey="feesDelayDays"
            helper="0 = فوري"
          />

          <label className="flex items-start justify-between gap-3 p-4 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] cursor-pointer">
            <div>
              <div className="text-sm font-extrabold text-[#0F1E2E]">
                اعتبار السداد «الجزئي» تأخيراً
              </div>
              <div className="text-xs text-[#64748B] mt-1">
                عند التفعيل: الطالب المسجل بحالة «جزئي» يصدر له تنبيه مصاريف بعد مدة التأخير
                ويُصنف على الأقل كـ«يحتاج متابعة».
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.feesTreatPartialAsDelay}
              onChange={(e) => updateField('feesTreatPartialAsDelay', e.target.checked)}
              className="mt-1 w-5 h-5 accent-[#0B3B32] cursor-pointer shrink-0"
            />
          </label>
        </section>
      </div>

      {/* 6. Deterministic Student Status Thresholds */}
      <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 shadow-sm space-y-4">
        <div>
          <h2 className="text-base font-black text-[#0F1E2E]">
            ٦) حدود تصنيف حالة الطالب (في خطر / يحتاج متابعة)
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            الحالة تُحسب بقواعد ثابتة من هذه الأرقام قبل إرسال البيانات للذكاء الاصطناعي.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-[#FEF2F2]/60 border border-[#FECACA] rounded-xl p-4 space-y-3">
            <div className="text-sm font-black text-[#B91C1C]">حدود تصنيف «في خطر»</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <NumericSettingInput
                label="حضور أقل من"
                value={draft.atRiskAttendanceBelow}
                onChange={(v) => updateField('atRiskAttendanceBelow', v)}
                defaultValue={ASSISTANT_CONFIG_DEFAULTS.atRiskAttendanceBelow}
                boundsKey="atRiskAttendanceBelow"
              />
              <NumericSettingInput
                label="متوسط امتحان أقل من"
                value={draft.atRiskExamAvgBelow}
                onChange={(v) => updateField('atRiskExamAvgBelow', v)}
                defaultValue={ASSISTANT_CONFIG_DEFAULTS.atRiskExamAvgBelow}
                boundsKey="atRiskExamAvgBelow"
              />
              <NumericSettingInput
                label="غياب متتالي"
                value={draft.atRiskConsecutiveAbsences}
                onChange={(v) => updateField('atRiskConsecutiveAbsences', v)}
                defaultValue={ASSISTANT_CONFIG_DEFAULTS.atRiskConsecutiveAbsences}
                boundsKey="atRiskConsecutiveAbsences"
              />
            </div>
          </div>

          <div className="bg-[#FFFBEB]/70 border border-[#FDE68A] rounded-xl p-4 space-y-3">
            <div className="text-sm font-black text-[#B45309]">حدود تصنيف «يحتاج متابعة»</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <NumericSettingInput
                label="حضور أقل من"
                value={draft.followupAttendanceBelow}
                onChange={(v) => updateField('followupAttendanceBelow', v)}
                defaultValue={ASSISTANT_CONFIG_DEFAULTS.followupAttendanceBelow}
                boundsKey="followupAttendanceBelow"
              />
              <NumericSettingInput
                label="متوسط امتحان أقل من"
                value={draft.followupExamAvgBelow}
                onChange={(v) => updateField('followupExamAvgBelow', v)}
                defaultValue={ASSISTANT_CONFIG_DEFAULTS.followupExamAvgBelow}
                boundsKey="followupExamAvgBelow"
              />
            </div>
            <p className="text-[11px] text-[#92400E] font-semibold">
              ملاحظة: حالة المصاريف «غير مدفوع» (أو «جزئي» عند تفعيل احتساب الجزئي كتأخير) تضيف
              التصنيف إلى «يحتاج متابعة» تلقائياً.
            </p>
          </div>
        </div>
      </section>

      {/* 7. Message Mode + 8. Recipients & Card Update */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 shadow-sm space-y-4">
          <div>
            <h2 className="text-base font-black text-[#0F1E2E] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#0B3B32]" />
              ٧) شكل رسالة التنبيه
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              عند اختيار «قالب ثابت» لا يتم استدعاء Gemini نهائياً وتُصاغ كل الرسائل من القالب فقط.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label
              className={`p-3.5 rounded-xl border cursor-pointer flex items-start gap-2.5 ${
                draft.messageMode === 'ai'
                  ? 'bg-[#F3FAF7] border-[#0B3B32]'
                  : 'bg-[#FAF8F5] border-[#E5E0D5]'
              }`}
            >
              <input
                type="radio"
                name="messageMode"
                checked={draft.messageMode === 'ai'}
                onChange={() => updateField('messageMode', 'ai')}
                className="mt-1 accent-[#0B3B32]"
              />
              <div>
                <div className="text-sm font-extrabold text-[#0F1E2E] flex items-center gap-1.5">
                  <Bot className="w-4 h-4 text-[#0B3B32]" />
                  الذكاء الاصطناعي (AI)
                </div>
                <div className="text-[11px] text-[#64748B] mt-0.5">
                  يكتب Gemini رسالة عربية محترمة لولي الأمر حسب تفاصيل الطالب.
                </div>
              </div>
            </label>

            <label
              className={`p-3.5 rounded-xl border cursor-pointer flex items-start gap-2.5 ${
                draft.messageMode === 'template'
                  ? 'bg-[#F3FAF7] border-[#0B3B32]'
                  : 'bg-[#FAF8F5] border-[#E5E0D5]'
              }`}
            >
              <input
                type="radio"
                name="messageMode"
                checked={draft.messageMode === 'template'}
                onChange={() => updateField('messageMode', 'template')}
                className="mt-1 accent-[#0B3B32]"
              />
              <div>
                <div className="text-sm font-extrabold text-[#0F1E2E] flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-[#0B3B32]" />
                  قالب ثابت
                </div>
                <div className="text-[11px] text-[#64748B] mt-0.5">
                  نص ثابت بمتغيرات مثل {'{studentName}'} و {'{count}'} — بدون أي نداء لـ Gemini.
                </div>
              </div>
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold text-[#0F1E2E]">نص القالب الثابت</label>
              <span className="text-[11px] text-[#64748B]">اضغط على المتغير لإدراجه:</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ASSISTANT_TEMPLATE_VARIABLES.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  onClick={() => handleInsertVariable(v.token)}
                  className="px-2 py-1 rounded-md bg-[#FAF8F5] hover:bg-[#EFECE4] border border-[#D7D0C3] text-[11px] font-mono text-[#0B3B32] font-bold transition cursor-pointer"
                  title={`${v.label} (مثال: ${v.example})`}
                >
                  {v.token} · {v.label}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={draft.messageTemplate}
              placeholder={DEFAULT_ASSISTANT_MESSAGE_TEMPLATE}
              onChange={(e) => updateField('messageTemplate', e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#D7D0C3] bg-white text-sm text-[#0F1E2E] focus:outline-none focus:ring-2 focus:ring-[#0B3B32]/25 focus:border-[#0B3B32]"
            />
            {draft.messageTemplate.trim() === '' && (
              <p className="text-[11px] text-[#B45309] font-semibold">
                القالب فارغ — سيستخدم القالب الافتراضي تلقائياً.
              </p>
            )}
            <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3">
              <div className="text-[11px] font-bold text-[#64748B] mb-1">معاينة القالب الثابت:</div>
              <div className="text-xs text-[#0F1E2E] leading-relaxed">{liveTemplatePreview}</div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E5E0D5] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-[#0F1E2E]">
                قالب رسالة الترحيب عند أول حضور
              </label>
              <span className="text-[11px] text-[#0D6E52] font-semibold">
                يُنشر في التنبيهات بحالة «جديد» عند أول حضور دون إرسال تلقائي
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {WELCOME_TEMPLATE_VARIABLES.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  onClick={() => handleInsertWelcomeVariable(v.token)}
                  className="px-2 py-1 rounded-md bg-[#FAF8F5] hover:bg-[#EFECE4] border border-[#D7D0C3] text-[11px] font-mono text-[#0B3B32] font-bold transition cursor-pointer"
                  title={`${v.label} (مثال: ${v.example})`}
                >
                  {v.token} · {v.label}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={draft.welcomeTemplate}
              placeholder={DEFAULT_WELCOME_ALERT_TEMPLATE}
              onChange={(e) => updateField('welcomeTemplate', e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#D7D0C3] bg-white text-sm text-[#0F1E2E] focus:outline-none focus:ring-2 focus:ring-[#0B3B32]/25 focus:border-[#0B3B32]"
            />
            {draft.welcomeTemplate.trim() === '' && (
              <p className="text-[11px] text-[#B45309] font-semibold">
                قالب الترحيب فارغ — سيستخدم القالب الافتراضي للترحيب تلقائياً.
              </p>
            )}
            <div className="bg-[#ECFDF5]/60 border border-[#A7F3D0] rounded-xl p-3">
              <div className="text-[11px] font-bold text-[#065F46] mb-1">
                معاينة رسالة الترحيب عند أول حضور:
              </div>
              <div className="text-xs text-[#0F1E2E] leading-relaxed">
                {liveWelcomeTemplatePreview}
              </div>
            </div>
          </div>
        </section>

        <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 shadow-sm space-y-5">
          <div>
            <h2 className="text-base font-black text-[#0F1E2E] flex items-center gap-2">
              <Users className="w-5 h-5 text-[#0B3B32]" />
              ٨) جهة استلام التنبيهات وتحديث بطاقة الطالب
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              تحديد نطاق الإرسال لولي الأمر، وآلية مزامنة بطاقة الطالب بعد الحصص.
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-extrabold text-[#0F1E2E]">مين يستلم التنبيهات؟</div>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] cursor-pointer">
              <input
                type="radio"
                name="recipientScope"
                checked={draft.recipientScope === 'manager_and_parent'}
                onChange={() => updateField('recipientScope', 'manager_and_parent')}
                className="mt-1 accent-[#0B3B32]"
              />
              <div>
                <div className="text-sm font-extrabold text-[#0F1E2E]">المدير وولي الأمر معاً</div>
                <div className="text-[11px] text-[#64748B]">
                  يظهر التنبيه في اللوحة مع إمكانية الإرسال لولي الأمر وعرضه على بطاقة الطالب.
                </div>
              </div>
            </label>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] cursor-pointer">
              <input
                type="radio"
                name="recipientScope"
                checked={draft.recipientScope === 'manager_only'}
                onChange={() => updateField('recipientScope', 'manager_only')}
                className="mt-1 accent-[#0B3B32]"
              />
              <div>
                <div className="text-sm font-extrabold text-[#0F1E2E]">المدير فقط (متابعة داخلية)</div>
                <div className="text-[11px] text-[#64748B]">
                  تُسجّل التنبيهات للمدير والمعلم داخل النظام فقط دون رقم ولي الأمر أو أزرار
                  الإرسال للخارج ودون مزامنة التنبيهات لبطاقة ولي الأمر.
                </div>
              </div>
            </label>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-[#E5E0D5]">
            <div className="text-xs font-extrabold text-[#0F1E2E]">تحديث بطاقة الطالب</div>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] cursor-pointer">
              <input
                type="radio"
                name="cardUpdateMode"
                checked={draft.cardUpdateMode === 'auto_after_session'}
                onChange={() => updateField('cardUpdateMode', 'auto_after_session')}
                className="mt-1 accent-[#0B3B32]"
              />
              <div>
                <div className="text-sm font-extrabold text-[#0F1E2E]">تلقائي بعد كل حصة</div>
                <div className="text-[11px] text-[#64748B]">
                  تُحدّث بيانات الحضور والواجبات والدرجات على بطاقة الطالب مباشرة فور حفظ الحصة.
                </div>
              </div>
            </label>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] cursor-pointer">
              <input
                type="radio"
                name="cardUpdateMode"
                checked={draft.cardUpdateMode === 'manual'}
                onChange={() => updateField('cardUpdateMode', 'manual')}
                className="mt-1 accent-[#0B3B32]"
              />
              <div>
                <div className="text-sm font-extrabold text-[#0F1E2E]">يدوي بزر التحديث</div>
                <div className="text-[11px] text-[#64748B]">
                  لا تتحدث البطاقة تلقائياً بعد الحصة، ويظهر زر «تحديث بطاقة الطالب» عند المراجعة.
                </div>
              </div>
            </label>
          </div>
        </section>
      </div>
    </div>
  );
};
