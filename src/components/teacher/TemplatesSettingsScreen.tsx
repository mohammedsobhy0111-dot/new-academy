import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Check, FileText, RotateCcw, Save, Sparkles, UserCheck } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  DEFAULT_TEACHER_PROFILES,
  todayIsoDate,
  type CenterTemplateKey,
  type CenterTemplatesDoc,
  type TeacherProfile,
  type TeacherTemplatesSet,
} from '../../types';
import { recordAuditLog, type AuditActorContext } from '../../utils/auditLog';
import {
  CENTER_TEMPLATE_META,
  CENTER_TEMPLATES_COLLECTION,
  CENTER_TEMPLATES_DOC_ID,
  DEFAULT_TEACHER_TEMPLATES,
  normalizeAttachmentLink,
  renderCenterTemplate,
  resolveTemplatesForTeacher,
  TEMPLATE_VARIABLE_LABELS,
} from '../../utils/templatesConfig';
import type { ScopedTeacherContext } from './TeachersRosterManager';

interface TemplatesSettingsScreenProps {
  templatesDoc: Partial<CenterTemplatesDoc> | null;
  teacherProfiles: TeacherProfile[];
  scopedTeacher?: ScopedTeacherContext | null;
  isCenterAdmin: boolean;
  auditActor?: AuditActorContext;
  ownerId: string;
}

export const TemplatesSettingsScreen: React.FC<TemplatesSettingsScreenProps> = ({
  templatesDoc,
  teacherProfiles = DEFAULT_TEACHER_PROFILES,
  scopedTeacher = null,
  isCenterAdmin,
  auditActor,
  ownerId,
}) => {
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(
    scopedTeacher?.id || teacherProfiles[0]?.id || 'center_default'
  );

  const effectiveTargetId = scopedTeacher?.id || selectedTeacherId || 'center_default';
  const effectiveTeacher = useMemo(
    () => teacherProfiles.find((tp) => tp.id === effectiveTargetId) || null,
    [teacherProfiles, effectiveTargetId]
  );

  const [draft, setDraft] = useState<TeacherTemplatesSet>(() =>
    resolveTemplatesForTeacher(templatesDoc, effectiveTargetId)
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    setDraft(resolveTemplatesForTeacher(templatesDoc, effectiveTargetId));
  }, [templatesDoc, effectiveTargetId]);

  const handleInsertVariable = (key: CenterTemplateKey, variable: string) => {
    setDraft((prev) => {
      const current = prev[key] || '';
      const spacer = current.endsWith(' ') || current.endsWith('\n') || current === '' ? '' : ' ';
      return {
        ...prev,
        [key]: `${current}${spacer}${variable}`.slice(0, 1200),
      };
    });
  };

  const handleResetSingle = (key: CenterTemplateKey) => {
    setDraft((prev) => ({
      ...prev,
      [key]: DEFAULT_TEACHER_TEMPLATES[key],
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);

    const ref = doc(db, CENTER_TEMPLATES_COLLECTION, CENTER_TEMPLATES_DOC_ID);
    const cleaned: TeacherTemplatesSet = {
      welcomeTemplate: (draft.welcomeTemplate || DEFAULT_TEACHER_TEMPLATES.welcomeTemplate)
        .trim()
        .slice(0, 1200),
      absenceTemplate: (draft.absenceTemplate || DEFAULT_TEACHER_TEMPLATES.absenceTemplate)
        .trim()
        .slice(0, 1200),
      examTemplate: (draft.examTemplate || DEFAULT_TEACHER_TEMPLATES.examTemplate)
        .trim()
        .slice(0, 1200),
      reportTemplate: (draft.reportTemplate || DEFAULT_TEACHER_TEMPLATES.reportTemplate)
        .trim()
        .slice(0, 1200),
      awardTemplate: (draft.awardTemplate || DEFAULT_TEACHER_TEMPLATES.awardTemplate)
        .trim()
        .slice(0, 1200),
      templateAttachments: {
        welcomeTemplate: normalizeAttachmentLink(draft.templateAttachments?.welcomeTemplate),
        absenceTemplate: normalizeAttachmentLink(draft.templateAttachments?.absenceTemplate),
        examTemplate: normalizeAttachmentLink(draft.templateAttachments?.examTemplate),
        reportTemplate: normalizeAttachmentLink(draft.templateAttachments?.reportTemplate),
        awardTemplate: normalizeAttachmentLink(draft.templateAttachments?.awardTemplate),
      },
    };

    try {
      const existingSnap = await getDoc(ref);
      const existingData = (existingSnap.exists() ? existingSnap.data() : {}) as Partial<CenterTemplatesDoc>;
      const existingTeacherTemplates =
        existingData.teacherTemplates && typeof existingData.teacherTemplates === 'object'
          ? { ...existingData.teacherTemplates }
          : {};

      const isRootDefaultTarget = !scopedTeacher && effectiveTargetId === 'center_default';

      if (!isRootDefaultTarget && effectiveTargetId) {
        existingTeacherTemplates[effectiveTargetId] = cleaned;
      }

      const nextDocPayload: Record<string, unknown> = {
        welcomeTemplate: isRootDefaultTarget
          ? cleaned.welcomeTemplate
          : (existingData.welcomeTemplate || DEFAULT_TEACHER_TEMPLATES.welcomeTemplate).slice(
              0,
              1200
            ),
        absenceTemplate: isRootDefaultTarget
          ? cleaned.absenceTemplate
          : (existingData.absenceTemplate || DEFAULT_TEACHER_TEMPLATES.absenceTemplate).slice(
              0,
              1200
            ),
        examTemplate: isRootDefaultTarget
          ? cleaned.examTemplate
          : (existingData.examTemplate || DEFAULT_TEACHER_TEMPLATES.examTemplate).slice(0, 1200),
        reportTemplate: isRootDefaultTarget
          ? cleaned.reportTemplate
          : (existingData.reportTemplate || DEFAULT_TEACHER_TEMPLATES.reportTemplate).slice(
              0,
              1200
            ),
        awardTemplate: isRootDefaultTarget
          ? cleaned.awardTemplate
          : (existingData.awardTemplate || DEFAULT_TEACHER_TEMPLATES.awardTemplate).slice(0, 1200),
        templateAttachments: isRootDefaultTarget
          ? cleaned.templateAttachments
          : (existingData.templateAttachments || {}),
        teacherTemplates: existingTeacherTemplates,
        updatedBy: ownerId.slice(0, 128),
        updatedAt: serverTimestamp(),
      };

      if (existingSnap.exists()) {
        await updateDoc(ref, nextDocPayload);
      } else {
        await setDoc(ref, nextDocPayload);
      }

      await recordAuditLog(auditActor, {
        action: 'assistant_config_update',
        targetType: CENTER_TEMPLATES_COLLECTION,
        targetId: CENTER_TEMPLATES_DOC_ID,
        targetName: effectiveTeacher?.name || 'القوالب الافتراضية للسنتر',
        teacherId: scopedTeacher?.id || (isRootDefaultTarget ? '' : effectiveTargetId),
        summary: `تحديث قوالب الرسائل (${effectiveTeacher?.name || 'القالب العام للسنتر'})`,
      });

      setFeedback({
        type: 'success',
        text: `تم حفظ قوالب الرسائل ${
          effectiveTeacher ? `الخاصة بـ ${effectiveTeacher.name}` : 'الافتراضية للسنتر'
        } في قاعدة البيانات بنجاح.`,
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `${CENTER_TEMPLATES_COLLECTION}/${CENTER_TEMPLATES_DOC_ID}`
      );
      setFeedback({
        type: 'error',
        text: 'تعذر حفظ القوالب. تأكد من صلاحيات الحساب واتصالك بالإنترنت ثم حاول مرة أخرى.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E] flex items-center gap-2">
            <FileText className="w-6 h-6 text-[#9E7221]" />
            <span>قوالب الرسائل والتقارير</span>
          </h2>
          <p className="text-sm text-[#4A5568] mt-1">
            عدّل نصوص الترحيب والغياب والامتحان والتقرير والجائزة بنفسك مع متغيرات تلقائية لاسم الطالب والمجموعة والمعلم والتاريخ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!scopedTeacher && isCenterAdmin && (
            <div className="flex items-center gap-2 bg-white border border-[#D8D1C4] rounded-xl px-3 py-2">
              <UserCheck className="w-4 h-4 text-[#0B3B32]" />
              <select
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="text-xs font-bold text-[#0F1E2E] bg-transparent focus:outline-none"
              >
                <option value="center_default">القوالب الافتراضية للسنتر</option>
                {teacherProfiles.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    قوالب: {tp.name} ({tp.subject})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-xs font-bold rounded-xl hover:bg-[#134E42] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-4 h-4 text-[#F5D08A]" />
            <span>{saving ? 'جاري الحفظ...' : 'حفظ جميع القوالب'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="bg-[#FAF5EB]/70 border border-[#9E7221]/30 rounded-xl p-4 text-xs text-[#334155] flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span className="font-bold text-[#0F1E2E] inline-flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#9E7221]" />
          المتغيرات المتاحة:
        </span>
        {['{studentName}', '{groupName}', '{teacherName}', '{date}'].map((v) => (
          <span key={v} className="font-mono text-[11px] bg-white border border-[#D8D1C4] px-2 py-0.5 rounded">
            {v} = {TEMPLATE_VARIABLE_LABELS[v]}
          </span>
        ))}
        <span className="text-[11px] text-[#64748B]">
          وكل رسالة تُنشأ داخل قسم التنبيهات للمراجعة والإرسال اليدوي من المعلم بدون أي إرسال تلقائي.
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {CENTER_TEMPLATE_META.map((meta) => {
          const val = draft[meta.key] || '';
          const previewText = renderCenterTemplate(val, {
            studentName: 'يوسف أحمد علي',
            groupName: 'مجموعة السبت والثلاثاء',
            teacherName: effectiveTeacher?.name || scopedTeacher?.name || 'أ. محمد صبحي',
            date: todayIsoDate(),
            gradeLevel: 'الصف الأول الإعدادي',
            score: '45 / 50 (90%)',
            awardTitle: 'نجم الأسبوع في الحضور والالتزام',
            count: 2,
            attendancePercent: 94,
            examAvgPercent: 89,
            homeworkPercent: 92,
            feesStatus: 'مدفوع بالكامل',
            portalLink: 'https://newacademy.center/?parent=pt_demo...',
            attachmentLink: draft.templateAttachments?.[meta.key] || '',
          });

          return (
            <div
              key={meta.key}
              className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-3.5 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#0F1E2E]">{meta.label}</h3>
                    <p className="text-xs text-[#64748B] mt-0.5">{meta.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResetSingle(meta.key)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FAF8F5] border border-[#D8D1C4] text-[11px] font-semibold text-[#4A5568] rounded-lg hover:text-[#0F1E2E] cursor-pointer shrink-0"
                    title="استرجاع النص الافتراضي"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>افتراضي</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-[#4A5568]">إدراج متغير:</span>
                  {meta.suggestedVariables.map((variable) => (
                    <button
                      key={variable}
                      type="button"
                      onClick={() => handleInsertVariable(meta.key, variable)}
                      className="px-2 py-0.5 rounded bg-[#FAF5EB] border border-[#9E7221]/30 text-[11px] font-mono text-[#8A641E] hover:bg-[#F3E9D2] cursor-pointer"
                      title={TEMPLATE_VARIABLE_LABELS[variable] || variable}
                    >
                      {variable} ({TEMPLATE_VARIABLE_LABELS[variable] || variable})
                    </button>
                  ))}
                </div>

                <textarea
                  rows={4}
                  maxLength={1200}
                  value={val}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      [meta.key]: e.target.value,
                    }))
                  }
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-xl text-xs leading-relaxed text-[#0F1E2E] focus:outline-none focus:border-[#0B3B32]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  رابط مرفق يُضاف للرسالة (اختياري)
                </label>
                <input
                  type="url"
                  dir="ltr"
                  maxLength={300}
                  placeholder="https://drive.google.com/..."
                  value={draft.templateAttachments?.[meta.key] || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      templateAttachments: {
                        ...(prev.templateAttachments || {}),
                        [meta.key]: e.target.value,
                      },
                    }))
                  }
                  className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                />
                <p className="text-[10px] text-[#64748B] mt-1">
                  يُضاف كسطر «مرفق» في نهاية الرسالة، وولي الأمر يفتحه من الرابط. اتركه فارغاً لإرسال النص فقط.
                </p>
              </div>

              <div className="bg-[#F7F4EE] border border-[#E5E0D5] rounded-xl p-3 space-y-1">
                <p className="text-[10px] font-bold text-[#8A641E]">معاينة فورية للنص:</p>
                <p className="text-xs text-[#334155] whitespace-pre-wrap leading-relaxed">
                  {previewText}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </form>
  );
};
