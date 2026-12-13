import React, { useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  BarChart3,
  Check,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  createDocId,
  FIELD_LIMITS,
  type FormResponse,
  type QuestionType,
  type SurveyForm,
  type SurveyQuestion,
} from '../../types';
import { buildPortalUrl } from '../../utils/portalUrls';
import type { ScopedTeacherContext } from './TeachersRosterManager';

interface SurveyBuilderManagerProps {
  forms: SurveyForm[];
  responses: FormResponse[];
  scopedTeacher?: ScopedTeacherContext | null;
  ownerId: string;
  onPreviewForm: (formId: string) => void;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single_choice: 'اختيار واحد',
  multiple_choice: 'اختيارات متعددة',
  rating: 'تقييم من 1 إلى 5',
  text: 'إجابة نصية قصيرة',
  textarea: 'فقرة / رأي مفصل',
};

interface SurveyTemplate {
  id: string;
  name: string;
  badge: string;
  title: string;
  description: string;
  askRespondentName: boolean;
  questions: SurveyQuestion[];
}

const FORM_TEMPLATES: SurveyTemplate[] = [
  {
    id: 'tpl_general_feedback',
    name: 'استطلاع رأي عام للطلاب',
    badge: 'قالب جاهز',
    title: 'استطلاع رأي حول مستوى الشرح والخدمة في نيو أكاديمي',
    description: 'نرجو مشاركة رأيكم بكل صراحة لمساعدتنا على تحسين جودة الشرح والمتابعة.',
    askRespondentName: false,
    questions: [
      {
        id: 'q_explain',
        label: 'ما تقييمك لوضوح الشرح داخل الحصة؟',
        type: 'rating',
        required: true,
      },
      {
        id: 'q_notes_booklet',
        label: 'هل المذكرات والملخصات كافية للمذاكرة والمراجعة؟',
        type: 'single_choice',
        required: true,
        options: ['نعم ممتازة', 'جيدة وتحتاج أمثلة إضافية', 'تحتاج تبسيط أكثر'],
      },
      {
        id: 'q_suggest',
        label: 'ما مقترحك لتطوير الحصص القادمة؟',
        type: 'textarea',
        required: false,
      },
    ],
  },
  {
    id: 'tpl_schedule_poll',
    name: 'اختيار موعد حصة أو مراجعة',
    badge: 'تصويت مواعيد',
    title: 'استبيان اختيار أنسب موعد لحصة المراجعة الإضافية',
    description: 'اختر المواعيد المناسبة لك ليتم اعتماد الموعد الأعلى تصويتاً.',
    askRespondentName: true,
    questions: [
      {
        id: 'q_grade',
        label: 'ما هو صفك الدراسي؟',
        type: 'single_choice',
        required: true,
        options: ['الصف الأول الثانوي', 'الصف الثاني الثانوي', 'الصف الثالث الثانوي', 'المرحلة الإعدادية'],
      },
      {
        id: 'q_days',
        label: 'الأيام المناسبة لك (يمكنك اختيار أكثر من يوم)',
        type: 'multiple_choice',
        required: true,
        options: ['الخميس عصراً', 'الجمعة صباحاً', 'الجمعة مساءً', 'السبت صباحاً'],
      },
      {
        id: 'q_note',
        label: 'ملاحظات إضافية حول المواعيد',
        type: 'text',
        required: false,
      },
    ],
  },
  {
    id: 'tpl_exam_review',
    name: 'تقييم امتحان أو مذكرة',
    badge: 'متابعة أكاديمية',
    title: 'استطلاع رأي بعد الامتحان الشامل',
    description: 'يساعدنا هذا التقييم في تحديد الأجزاء التي تحتاج إعادة شرح قبل الوحدة الجديدة.',
    askRespondentName: false,
    questions: [
      {
        id: 'q_diff',
        label: 'كيف وجدت مستوى أسئلة الامتحان الأخير؟',
        type: 'single_choice',
        required: true,
        options: ['سهل ومباشر', 'متوسط ومناسب', 'يحتاج تفكير ووقت أطول', 'صعب'],
      },
      {
        id: 'q_time_enough',
        label: 'هل كان وقت الامتحان كافياً؟',
        type: 'single_choice',
        required: true,
        options: ['نعم كافٍ تماماً', 'كافٍ بصعوبة', 'غير كافٍ'],
      },
      {
        id: 'q_reexplain',
        label: 'اذكر أي جزئية أو مسألة تريد مراجعتها في الحصة القادمة',
        type: 'textarea',
        required: false,
      },
    ],
  },
  {
    id: 'tpl_parent_booking',
    name: 'استمارة حجز ومتابعة ولي أمر',
    badge: 'أولياء الأمور',
    title: 'استمارة حجز ومتابعة طالب في سنتر نيو أكاديمي',
    description: 'املأ البيانات التالية للتسجيل السريع أو إرسال استفسار لإدارة السنتر.',
    askRespondentName: true,
    questions: [
      {
        id: 'q_phone',
        label: 'رقم الهاتف / الواتساب للتواصل',
        type: 'text',
        required: true,
      },
      {
        id: 'q_stage',
        label: 'الصف الدراسي للطالب',
        type: 'single_choice',
        required: true,
        options: [
          'الرابع الابتدائي',
          'الخامس الابتدائي',
          'السادس الابتدائي',
          'الأول الإعدادي',
          'الثاني الإعدادي',
          'الثالث الإعدادي',
          'الأول الثانوي',
          'الثاني الثانوي',
          'الثالث الثانوي',
        ],
      },
      {
        id: 'q_inquiry',
        label: 'استفسارك أو طلبك لإدارة السنتر',
        type: 'textarea',
        required: false,
      },
    ],
  },
];

export const SurveyBuilderManager: React.FC<SurveyBuilderManagerProps> = ({
  forms,
  responses,
  scopedTeacher = null,
  ownerId,
  onPreviewForm,
}) => {
  const [showBuilder, setShowBuilder] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [showInPortal, setShowInPortal] = useState(true);
  const [askRespondentName, setAskRespondentName] = useState(true);
  const [questions, setQuestions] = useState<SurveyQuestion[]>([
    {
      id: 'q_1',
      label: 'ما مدى رضاك عن مستوى الشرح والمتابعة في سنتر نيو أكاديمي؟',
      type: 'rating',
      required: true,
    },
  ]);
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [inspectFormId, setInspectFormId] = useState<string | null>(null);

  const openNew = () => {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setIsActive(true);
    setShowInPortal(true);
    setAskRespondentName(true);
    setQuestions([
      {
        id: 'q_1',
        label: 'ما تقييمك العام للحصص والمحتوى؟',
        type: 'rating',
        required: true,
      },
    ]);
    setShowBuilder(true);
  };

  const applyTemplate = (tpl: SurveyTemplate) => {
    setEditingId(null);
    setTitle(tpl.title);
    setDescription(tpl.description);
    setIsActive(true);
    setShowInPortal(true);
    setAskRespondentName(tpl.askRespondentName);
    setQuestions(
      tpl.questions.map((q) => ({
        ...q,
        options: q.options ? [...q.options] : undefined,
      }))
    );
    setShowBuilder(true);
  };

  const openEdit = (form: SurveyForm) => {
    setEditingId(form.id);
    setTitle(form.title);
    setDescription(form.description || '');
    setIsActive(form.isActive);
    setShowInPortal(form.showInPortal);
    setAskRespondentName(form.askRespondentName);
    setQuestions(form.questions);
    setShowBuilder(true);
  };

  const addQuestion = () => {
    if (questions.length >= FIELD_LIMITS.questionsMaxCount) return;
    setQuestions((prev) => [
      ...prev,
      {
        id: `q_${Date.now().toString(36)}`,
        label: '',
        type: 'single_choice',
        required: false,
        options: ['ممتاز', 'جيد جداً', 'مقبول'],
      },
    ]);
  };

  const updateQuestion = (index: number, patch: Partial<SurveyQuestion>) => {
    setQuestions((prev) => prev.map((q, idx) => (idx === index ? { ...q, ...patch } : q)));
  };

  const removeQuestion = (index: number) => {
    if (questions.length <= 1) return;
    setQuestions((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedQuestions = questions
      .map((q) => ({
        id: q.id.slice(0, 64),
        label: q.label.trim().slice(0, FIELD_LIMITS.questionLabelMax),
        type: q.type,
        required: Boolean(q.required),
        ...(q.type === 'single_choice' || q.type === 'multiple_choice'
          ? {
              options: (q.options || [])
                .map((o) => o.trim())
                .filter(Boolean)
                .slice(0, 12),
            }
          : {}),
      }))
      .filter((q) => q.label.length > 0);

    if (!title.trim() || cleanedQuestions.length === 0) return;

    setSaving(true);
    const id = editingId || createDocId('form');
    const path = `forms/${id}`;
    try {
      const payload: Record<string, unknown> = {
        title: title.trim().slice(0, FIELD_LIMITS.summaryTitleMax),
        description: description.trim().slice(0, FIELD_LIMITS.formDescriptionMax),
        isActive,
        showInPortal,
        askRespondentName,
        questions: cleanedQuestions,
        ...(scopedTeacher?.name ? { teacherName: scopedTeacher.name.slice(0, FIELD_LIMITS.fullNameMax) } : {}),
        updatedAt: serverTimestamp(),
      };
      if (editingId) {
        await updateDoc(doc(db, 'forms', editingId), payload);
      } else {
        await setDoc(doc(db, 'forms', id), {
          ...payload,
          teacherId: (scopedTeacher?.id || '').slice(0, 128),
          ownerId,
          createdAt: serverTimestamp(),
        });
      }
      setShowBuilder(false);
    } catch (err) {
      handleFirestoreError(err, editingId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (formId: string) => {
    const path = `forms/${formId}`;
    confirmDelete({
      label: `الاستبيان`,
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: async () => {

    try {
      await deleteDoc(doc(db, 'forms', formId));
      if (inspectFormId === formId) setInspectFormId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }      },
    });

  };

  const toggleShowInPortal = async (form: SurveyForm) => {
    const path = `forms/${form.id}`;
    try {
      await updateDoc(doc(db, 'forms', form.id), {
        showInPortal: !form.showInPortal,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const getShareUrl = (formId: string) => {
    return buildPortalUrl({ form: formId });
  };

  const copyShareUrl = async (formId: string) => {
    await navigator.clipboard.writeText(getShareUrl(formId));
    setCopiedId(formId);
    setTimeout(() => setCopiedId(null), 2200);
  };

  const inspectedForm = useMemo(
    () => forms.find((f) => f.id === inspectFormId) || null,
    [forms, inspectFormId]
  );

  const inspectedResponses = useMemo(
    () => responses.filter((r) => r.formId === inspectFormId),
    [responses, inspectFormId]
  );

  const exportCsv = () => {
    if (!inspectedForm) return;
    const headers = ['الوقت', 'الاسم', ...inspectedForm.questions.map((q) => q.label)];
    const rows = inspectedResponses.map((r) => {
      const timeStr = r.submittedAt?.toDate ? r.submittedAt.toDate().toISOString() : '';
      const nameStr = r.respondentName || 'مشارك مجهول';
      const cells = inspectedForm.questions.map((q) => {
        const val = r.answers?.[q.id];
        if (Array.isArray(val)) return val.join(' / ');
        return val !== undefined ? String(val) : '';
      });
      return [timeStr, nameStr, ...cells]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(',');
    });
    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `survey_${inspectedForm.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            إنشاء الاستطلاعات والنماذج (بدون تسجيل للناس)
          </h2>
          <p className="text-sm text-[#4A5568]">
            أنشئ أي فورم أو استطلاع رأي وانسخ رابطه المباشر لإرساله للطلاب وأولياء الأمور لتعبئته بدون تسجيل حساب.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap self-start sm:self-center"
        >
          <Plus className="w-4 h-4" />
          <span>إنشاء استطلاع جديد</span>
        </button>
      </div>

      {/* Ready-to-Use Templates Strip */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[#0F1E2E]">
              قوالب استطلاعات ونماذج جاهزة للتعديل السريع
            </h3>
            <p className="text-xs text-[#64748B]">
              اختر قالباً جاهزاً لتعبئته وتعديله بضغطة واحدة ثم انسخ رابط المشاركة لإرساله للناس فوراً.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {FORM_TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl flex flex-col justify-between gap-3"
            >
              <div>
                <p className="text-[11px] font-semibold text-[#8A641E]">{tpl.badge}</p>
                <p className="font-display text-sm font-bold text-[#0F1E2E] mt-0.5">{tpl.name}</p>
                <p className="text-[11px] text-[#64748B] mt-1">
                  {tpl.questions.length} أسئلة جاهزة للتعديل
                </p>
              </div>
              <button
                type="button"
                onClick={() => applyTemplate(tpl)}
                className="w-full py-1.5 px-3 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
              >
                استخدام وتعديل القالب
              </button>
            </div>
          ))}
        </div>
      </div>

      {showBuilder && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              {editingId ? 'تعديل الاستطلاع' : 'بناء نموذج / استطلاع جديد'}
            </h3>
            <button
              type="button"
              onClick={() => setShowBuilder(false)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-4">
            <input
              type="text"
              required
              maxLength={FIELD_LIMITS.summaryTitleMax}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="عنوان الاستطلاع (مثال: استطلاع رأي حول مواعيد المراجعة النهائية) *"
              className="w-full px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold"
            />
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.formDescriptionMax}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="وصف مختصر يظهر أعلى النموذج (اختياري)..."
              className="w-full px-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
            />

            <div className="flex flex-wrap gap-6 pt-1">
              <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="accent-[#9E7221] w-4 h-4"
                />
                <span>الاستطلاع نشط ويستقبل ردوداً</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInPortal}
                  onChange={(e) => setShowInPortal(e.target.checked)}
                  className="accent-[#9E7221] w-4 h-4"
                />
                <span>عرض الاستطلاع أيضاً في بوابة الطالب</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={askRespondentName}
                  onChange={(e) => setAskRespondentName(e.target.checked)}
                  className="accent-[#9E7221] w-4 h-4"
                />
                <span>طلب اسم المشارك (اختياري للمشارك)</span>
              </label>
            </div>
          </div>

          {/* Dynamic Questions */}
          <div className="space-y-4 pt-3 border-t border-[#E5E0D5]">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#0F1E2E]">أسئلة الاستطلاع</h4>
              <button
                type="button"
                onClick={addQuestion}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة سؤال</span>
              </button>
            </div>

            {questions.map((q, idx) => (
              <div
                key={q.id}
                className="p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-3"
              >
                <div className="flex flex-col md:flex-row gap-3">
                  <input
                    type="text"
                    required
                    value={q.label}
                    onChange={(e) => updateQuestion(idx, { label: e.target.value })}
                    placeholder={`نص السؤال رقم ${idx + 1} *`}
                    className="flex-1 px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm"
                  />
                  <select
                    value={q.type}
                    onChange={(e) => {
                      const nextType = e.target.value as QuestionType;
                      updateQuestion(idx, {
                        type: nextType,
                        options:
                          nextType === 'single_choice' || nextType === 'multiple_choice'
                            ? q.options && q.options.length > 0
                              ? q.options
                              : ['خيار 1', 'خيار 2']
                            : undefined,
                      });
                    }}
                    className="px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm"
                  >
                    {Object.entries(QUESTION_TYPE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => removeQuestion(idx)}
                    disabled={questions.length <= 1}
                    className="p-2 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg disabled:opacity-40 cursor-pointer self-start"
                    title="حذف السؤال"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {(q.type === 'single_choice' || q.type === 'multiple_choice') && (
                  <div>
                    <label className="block text-xs text-[#4A5568] mb-1">
                      الخيارات (افصل بين كل خيار وآخر بفاصلة أو سطر جديد)
                    </label>
                    <textarea
                      rows={2}
                      value={(q.options || []).join('\n')}
                      onChange={(e) =>
                        updateQuestion(idx, {
                          options: e.target.value.split('\n'),
                        })
                      }
                      className="w-full px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                    />
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs text-[#4A5568] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(q.required)}
                    onChange={(e) => updateQuestion(idx, { required: e.target.checked })}
                    className="accent-[#9E7221]"
                  />
                  <span>سؤال إجباري</span>
                </label>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={() => setShowBuilder(false)}
              className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : editingId ? 'حفظ التعديلات' : 'إنشاء الاستطلاع'}
            </button>
          </div>
        </form>
      )}

      {/* Forms List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {forms.length === 0 ? (
          <div className="lg:col-span-2 bg-white border border-[#E5E0D5] rounded-xl p-12 text-center">
            <ClipboardList className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              لم تنشئ استطلاعات بعد
            </h3>
            <p className="mt-1 text-sm text-[#64748B]">
              اضغط على "إنشاء استطلاع جديد" لعمل فورم وإرسال رابطه للناس لملئه بدون تسجيل.
            </p>
          </div>
        ) : (
          forms.map((form) => {
            const count = responses.filter((r) => r.formId === form.id).length;
            return (
              <div
                key={form.id}
                className="bg-white border border-[#E5E0D5] rounded-xl p-6 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-[#64748B] mb-2">
                    <span>
                      <strong className={form.isActive ? 'text-[#0D6E52]' : 'text-[#B91C1C]'}>
                        {form.isActive ? 'نشط' : 'مغلق'}
                      </strong>{' '}
                      ·{' '}
                      <span className={form.showInPortal ? 'text-[#0B3B32] font-semibold' : 'text-[#94A3B8]'}>
                        {form.showInPortal ? 'ظاهر بالبوابة' : 'مخفي من البوابة'}
                      </span>{' '}
                      · <span className="font-mono tabular-nums">{form.questions.length}</span> أسئلة
                    </span>
                    <span className="font-mono font-semibold text-[#0F1E2E] tabular-nums">
                      {count} رد مسجل
                    </span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-[#0F1E2E]">{form.title}</h3>
                  {form.description && (
                    <p className="mt-1.5 text-sm text-[#4A5568]">{form.description}</p>
                  )}
                </div>

                <div className="pt-4 border-t border-[#E5E0D5] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyShareUrl(form.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer"
                    >
                      {copiedId === form.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#D4A94E]" />
                          <span>تم نسخ الرابط</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>نسخ رابط المشاركة</span>
                        </>
                      )}
                    </button>

                    <a
                      href={getShareUrl(form.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-medium rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>معاينة في صفحة جديدة</span>
                    </a>

                    <button
                      type="button"
                      onClick={() =>
                        setInspectFormId(inspectFormId === form.id ? null : form.id)
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>الردود ({count})</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleShowInPortal(form)}
                      title={form.showInPortal ? 'إخفاء من الشاشة الرئيسية' : 'إظهار في الشاشة الرئيسية'}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                        form.showInPortal
                          ? 'bg-[#F0FDF4] border-[#86EFAC] text-[#0D6E52]'
                          : 'bg-[#FAF8F5] border-[#D8D1C4] text-[#64748B]'
                      }`}
                    >
                      {form.showInPortal ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                      <span>{form.showInPortal ? 'ظاهر' : 'مخفي'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(form)}
                      title="تعديل الاستطلاع"
                      className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(form.id)}
                      title="حذف الاستطلاع نهائياً"
                      className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Responses Analytics Inspector */}
      {inspectedForm && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#E5E0D5]">
            <div>
              <p className="text-xs text-[#8A641E] font-medium">تحليل ردود الاستطلاع</p>
              <h3 className="font-display text-xl font-bold text-[#0F1E2E]">
                {inspectedForm.title} ({inspectedResponses.length} مشاركة)
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {inspectedResponses.length > 0 && (
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تصدير CSV</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setInspectFormId(null)}
                className="p-2 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {inspectedResponses.length === 0 ? (
            <p className="text-sm text-[#64748B] py-6 text-center">
              لم يرسل أحد ردوداً على هذا الاستطلاع حتى الآن. شارك الرابط المباشر ليبدأ الناس بالتعبئة فوراً.
            </p>
          ) : (
            <div className="space-y-6">
              {/* Summary breakdown for choice & rating questions */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {inspectedForm.questions
                  .filter(
                    (q) =>
                      q.type === 'single_choice' ||
                      q.type === 'multiple_choice' ||
                      q.type === 'rating'
                  )
                  .map((q) => {
                    const counts: Record<string, number> = {};
                    if (q.type === 'rating') {
                      [1, 2, 3, 4, 5].forEach((n) => (counts[String(n)] = 0));
                    } else {
                      (q.options || []).forEach((opt) => (counts[opt] = 0));
                    }
                    inspectedResponses.forEach((resp) => {
                      const val = resp.answers?.[q.id];
                      if (Array.isArray(val)) {
                        val.forEach((v) => {
                          counts[v] = (counts[v] || 0) + 1;
                        });
                      } else if (val !== undefined) {
                        const key = String(val);
                        counts[key] = (counts[key] || 0) + 1;
                      }
                    });
                    const total = inspectedResponses.length || 1;
                    return (
                      <div
                        key={q.id}
                        className="p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-2.5"
                      >
                        <h4 className="text-sm font-bold text-[#0F1E2E]">{q.label}</h4>
                        {Object.entries(counts).map(([opt, cnt]) => {
                          const pct = Math.round((cnt / total) * 100);
                          return (
                            <div key={opt} className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="text-[#334155]">
                                  {q.type === 'rating' ? `${opt} نجوم` : opt}
                                </span>
                                <span className="font-mono text-[#0F1E2E] tabular-nums">
                                  {cnt} ({pct}%)
                                </span>
                              </div>
                              <div className="h-1.5 bg-[#E5E0D5] rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#9E7221] rounded-full"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
              </div>

              {/* Individual Responses Table */}
              <div className="overflow-x-auto border border-[#E5E0D5] rounded-xl">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-[#4A5568]">
                      <th className="py-3 px-4">المشارك</th>
                      {inspectedForm.questions.map((q) => (
                        <th key={q.id} className="py-3 px-4">
                          {q.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E0D5]">
                    {inspectedResponses.map((r) => (
                      <tr key={r.id} className="hover:bg-[#FAF8F5]">
                        <td className="py-3 px-4 font-semibold text-[#0F1E2E] whitespace-nowrap">
                          {r.respondentName || 'زائر بدون اسم'}
                        </td>
                        {inspectedForm.questions.map((q) => {
                          const val = r.answers?.[q.id];
                          const display = Array.isArray(val)
                            ? val.join('، ')
                            : val !== undefined
                            ? String(val)
                            : '—';
                          return (
                            <td key={q.id} className="py-3 px-4 text-[#334155]">
                              {display}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
