import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  createDocId,
  DEFAULT_ENGLISH_TAB_IMAGE,
  DEFAULT_MATH_TAB_IMAGE,
  DEFAULT_SCIENCE_TAB_IMAGE,
  DEFAULT_SUBJECT_TABS,
  FIELD_LIMITS,
  GRADE_LEVELS,
  matchesSubjectFilter,
  SUBJECT_OPTIONS,
  todayIsoDate,
  type LessonSummary,
  type SubjectTab,
  type TeacherProfile,
} from '../../types';
import type { ScopedTeacherContext } from './TeachersRosterManager';

interface SubjectTabsManagerProps {
  tabs: SubjectTab[];
  summaries: LessonSummary[];
  teacherProfiles: TeacherProfile[];
  scopedTeacher?: ScopedTeacherContext | null;
  isCenterAdmin: boolean;
  ownerId: string;
  onOpenContentTab?: (subTab: 'schedules' | 'summaries' | 'honors' | 'accomplishments') => void;
}

async function compressTabCoverImage(
  file: File,
  maxWidth = 960,
  maxChars = 280000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('الملف المختار ليس صورة صالحة.'));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / Math.max(1, img.width));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('المتصفح لا يدعم معالجة الصور.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.78;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > maxChars && quality > 0.34) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        if (dataUrl.length > maxChars) {
          reject(new Error('حجم الصورة كبير جداً. يرجى اختيار صورة أصغر حجماً.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const CURATED_TAB_IMAGES = [
  { label: 'غلاف الرياضيات', url: DEFAULT_MATH_TAB_IMAGE },
  { label: 'غلاف العلوم', url: DEFAULT_SCIENCE_TAB_IMAGE },
  { label: 'غلاف اللغات والمراجعة', url: DEFAULT_ENGLISH_TAB_IMAGE },
];

export const SubjectTabsManager: React.FC<SubjectTabsManagerProps> = ({
  tabs,
  summaries,
  teacherProfiles,
  scopedTeacher = null,
  isCenterAdmin,
  ownerId,
  onOpenContentTab,
}) => {
  const mergedTabs = useMemo(() => {
    const byId = new Map<string, SubjectTab>();
    DEFAULT_SUBJECT_TABS.forEach((d) => byId.set(d.id, d));
    tabs.forEach((t) => byId.set(t.id, t));
    const all = Array.from(byId.values()).sort((a, b) => a.displayOrder - b.displayOrder);
    if (!scopedTeacher) return all;
    return all.filter(
      (t) =>
        t.teacherId === scopedTeacher.id ||
        matchesSubjectFilter(t.subjectName, scopedTeacher.subject) ||
        matchesSubjectFilter(t.title, scopedTeacher.subject)
    );
  }, [tabs, scopedTeacher]);

  const savedIds = useMemo(() => new Set(tabs.map((t) => t.id)), [tabs]);

  // Tab Form Modal/Panel State
  const [showTabForm, setShowTabForm] = useState(false);
  const [editTabId, setEditTabId] = useState<string | null>(null);
  const [tabTitle, setTabTitle] = useState('');
  const [tabSubject, setTabSubject] = useState('');
  const [tabSubtitle, setTabSubtitle] = useState('');
  const [tabImageUrl, setTabImageUrl] = useState('');
  const [tabTeacherId, setTabTeacherId] = useState('');
  const [tabTeacherName, setTabTeacherName] = useState('');
  const [tabStudyPlan, setTabStudyPlan] = useState('');
  const [tabExamTitle, setTabExamTitle] = useState('');
  const [tabExamText, setTabExamText] = useState('');
  const [tabShowExam, setTabShowExam] = useState(true);
  const [tabShowInHome, setTabShowInHome] = useState(true);
  const [tabOrder, setTabOrder] = useState(1);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [savingTab, setSavingTab] = useState(false);
  const [confirmDeleteTabId, setConfirmDeleteTabId] = useState<string | null>(null);

  // Quick Manual Summary Form State right inside Subject Tabs
  const [summaryTargetTab, setSummaryTargetTab] = useState<SubjectTab | null>(null);
  const [sumTitle, setSumTitle] = useState('');
  const [sumGrade, setSumGrade] = useState<string>(GRADE_LEVELS[1]);
  const [sumText, setSumText] = useState('');
  const [sumPointsRaw, setSumPointsRaw] = useState('');
  const [sumUrl, setSumUrl] = useState('');
  const [sumDate, setSumDate] = useState(todayIsoDate());
  const [savingSummary, setSavingSummary] = useState(false);
  const [noticeText, setNoticeText] = useState<string | null>(null);

  // Quick Curriculum Unit ("تقسيمة المنهج: خلصنا إيه / فاضل إيه") Form State inside Subject Tabs
  const [curriculumTargetTab, setCurriculumTargetTab] = useState<SubjectTab | null>(null);
  const [curTitle, setCurTitle] = useState('');
  const [curGrade, setCurGrade] = useState<string>(GRADE_LEVELS[1]);
  const [curDesc, setCurDesc] = useState('');
  const [curProgress, setCurProgress] = useState<number>(100);
  const [curDate, setCurDate] = useState(todayIsoDate());
  const [savingCurriculum, setSavingCurriculum] = useState(false);

  const openNewTab = () => {
    setEditTabId(null);
    setTabTitle(scopedTeacher ? scopedTeacher.subject : '');
    setTabSubject(scopedTeacher ? scopedTeacher.subject : SUBJECT_OPTIONS[0]);
    setTabSubtitle('');
    setTabImageUrl(DEFAULT_SCIENCE_TAB_IMAGE);
    setTabTeacherId(scopedTeacher?.id || teacherProfiles[0]?.id || '');
    setTabTeacherName(scopedTeacher?.name || teacherProfiles[0]?.name || '');
    setTabStudyPlan(
      'المرحلة 1: شرح وتأسيس أساسيات الوحدة\nالمرحلة 2: حل تدريبات شاملة وتلخيص أهم الأفكار\nالمرحلة 3: امتحان تقييمي ومراجعة قبل الاختبار الشامل'
    );
    setTabExamTitle('الامتحان الشامل');
    setTabExamText('تفاصيل وموعد الامتحان الشامل على الوحدة المقررة.');
    setTabShowExam(true);
    setTabShowInHome(true);
    setTabOrder(mergedTabs.length + 1);
    setUploadError(null);
    setShowTabForm(true);
  };

  const openEditTab = (tab: SubjectTab) => {
    setEditTabId(tab.id);
    setTabTitle(tab.title);
    setTabSubject(tab.subjectName);
    setTabSubtitle(tab.subtitle || '');
    setTabImageUrl(tab.imageUrl || '');
    setTabTeacherId(tab.teacherId || scopedTeacher?.id || '');
    setTabTeacherName(tab.teacherName || scopedTeacher?.name || '');
    setTabStudyPlan(tab.studyPlanText || '');
    setTabExamTitle(tab.examNoticeTitle || '');
    setTabExamText(tab.examNoticeText || '');
    setTabShowExam(tab.showExamNotice !== false);
    setTabShowInHome(tab.showInHome !== false);
    setTabOrder(tab.displayOrder ?? 1);
    setUploadError(null);
    setShowTabForm(true);
  };

  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    try {
      const dataUrl = await compressTabCoverImage(file);
      setTabImageUrl(dataUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'تعذر تحميل الصورة.');
    }
  };

  const saveTab = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = tabTitle.trim().slice(0, 100);
    const cleanSubject = (tabSubject.trim() || cleanTitle).slice(0, 100);
    if (!cleanTitle) return;

    setSavingTab(true);
    const id = editTabId || createDocId('stab');
    const isExistingInFirestore = savedIds.has(id);
    const path = `subject_tabs/${id}`;

    const matchedProf = teacherProfiles.find((p) => p.id === tabTeacherId);
    const resolvedTeacherId = scopedTeacher
      ? scopedTeacher.id
      : (tabTeacherId || '').trim().slice(0, 128);
    const resolvedTeacherName = scopedTeacher
      ? scopedTeacher.name
      : (tabTeacherName.trim() || matchedProf?.name || '').slice(0, 120);

    try {
      const payload = {
        title: cleanTitle,
        subjectName: cleanSubject,
        subtitle: tabSubtitle.trim().slice(0, 200),
        imageUrl: tabImageUrl.trim().slice(0, 350000),
        teacherId: resolvedTeacherId,
        teacherName: resolvedTeacherName,
        studyPlanText: tabStudyPlan.trim().slice(0, 3000),
        examNoticeTitle: tabExamTitle.trim().slice(0, 180),
        examNoticeText: tabExamText.trim().slice(0, 1500),
        showExamNotice: tabShowExam,
        showInHome: tabShowInHome,
        displayOrder: Math.min(100, Math.max(0, Number(tabOrder) || 1)),
        updatedAt: serverTimestamp(),
      };

      if (isExistingInFirestore) {
        await updateDoc(doc(db, 'subject_tabs', id), payload);
      } else {
        await setDoc(doc(db, 'subject_tabs', id), {
          ...payload,
          ownerId,
          createdAt: serverTimestamp(),
        });
      }
      setShowTabForm(false);
      setNoticeText(`تم حفظ تبويب «${cleanTitle}» ونشر التحديث على البوابة فوراً.`);
    } catch (err) {
      handleFirestoreError(
        err,
        isExistingInFirestore ? OperationType.UPDATE : OperationType.CREATE,
        path
      );
    } finally {
      setSavingTab(false);
    }
  };

  const quickToggleTabField = async (
    tab: SubjectTab,
    field: 'showInHome' | 'showExamNotice'
  ) => {
    const isSaved = savedIds.has(tab.id);
    const nextValue = !tab[field];
    const resolvedTeacherId = tab.teacherId || scopedTeacher?.id || '';
    try {
      if (isSaved) {
        await updateDoc(doc(db, 'subject_tabs', tab.id), {
          [field]: nextValue,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'subject_tabs', tab.id), {
          title: tab.title.slice(0, 100),
          subjectName: tab.subjectName.slice(0, 100),
          subtitle: (tab.subtitle || '').slice(0, 200),
          imageUrl: (tab.imageUrl || '').slice(0, 350000),
          teacherId: resolvedTeacherId.slice(0, 128),
          teacherName: (tab.teacherName || '').slice(0, 120),
          studyPlanText: (tab.studyPlanText || '').slice(0, 3000),
          examNoticeTitle: (tab.examNoticeTitle || '').slice(0, 180),
          examNoticeText: (tab.examNoticeText || '').slice(0, 1500),
          showExamNotice: field === 'showExamNotice' ? nextValue : tab.showExamNotice,
          showInHome: field === 'showInHome' ? nextValue : tab.showInHome,
          displayOrder: tab.displayOrder ?? 1,
          ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setNoticeText(
        field === 'showInHome'
          ? nextValue
            ? `تم إظهار تبويب «${tab.title}» في الشاشة الرئيسية.`
            : `تم إخفاء تبويب «${tab.title}» من الشاشة الرئيسية.`
          : nextValue
          ? `تم إظهار قسم الامتحان الشامل داخل تبويب «${tab.title}».`
          : `تم إخفاء قسم الامتحان الشامل داخل تبويب «${tab.title}».`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `subject_tabs/${tab.id}`);
    }
  };

  const handleDeleteTab = async (tab: SubjectTab) => {
    if (!savedIds.has(tab.id)) {
      await quickToggleTabField(tab, 'showInHome');
      setConfirmDeleteTabId(null);
      return;
    }
    try {
      await deleteDoc(doc(db, 'subject_tabs', tab.id));
      setConfirmDeleteTabId(null);
      setNoticeText(`تم حذف تبويب «${tab.title}».`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `subject_tabs/${tab.id}`);
    }
  };

  const saveQuickSummary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summaryTargetTab) return;
    setSavingSummary(true);
    const id = createDocId('sum');
    const keyPoints = sumPointsRaw
      .split('\n')
      .map((l) => l.trim().slice(0, FIELD_LIMITS.keyPointItemMax))
      .filter(Boolean)
      .slice(0, FIELD_LIMITS.keyPointsMaxCount);
    const targetTeacherId = (summaryTargetTab.teacherId || scopedTeacher?.id || '').slice(0, 128);
    try {
      await setDoc(doc(db, 'summaries', id), {
        title: sumTitle.trim().slice(0, FIELD_LIMITS.summaryTitleMax),
        subject: summaryTargetTab.subjectName.trim().slice(0, FIELD_LIMITS.subjectMax),
        gradeLevel: sumGrade.trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        summaryText: sumText.trim().slice(0, FIELD_LIMITS.summaryTextMax),
        keyPoints,
        resourceUrl: sumUrl.trim().slice(0, FIELD_LIMITS.resourceUrlMax),
        dateLabel: sumDate.trim().slice(0, FIELD_LIMITS.dateLabelMax) || todayIsoDate(),
        isPublished: true,
        teacherId: targetTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNoticeText(`تمت إضافة الملخص يدوياً داخل مادة «${summaryTargetTab.title}» ونشره للطلاب.`);
      setSummaryTargetTab(null);
      setSumTitle('');
      setSumText('');
      setSumPointsRaw('');
      setSumUrl('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `summaries/${id}`);
    } finally {
      setSavingSummary(false);
    }
  };

  const saveQuickCurriculumUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!curriculumTargetTab) return;
    setSavingCurriculum(true);
    const id = createDocId('acc');
    const targetTeacherId = (
      curriculumTargetTab.teacherId ||
      scopedTeacher?.id ||
      ''
    ).slice(0, 128);
    try {
      await setDoc(doc(db, 'accomplishments', id), {
        title: curTitle.trim().slice(0, FIELD_LIMITS.titleMax),
        gradeLevel: curGrade.trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        subjectOrTrack: curriculumTargetTab.subjectName.trim().slice(0, FIELD_LIMITS.subjectMax),
        description: curDesc.trim().slice(0, FIELD_LIMITS.descriptionMax),
        progressPercent: Math.min(100, Math.max(0, Number(curProgress) || 0)),
        dateLabel: curDate.trim().slice(0, FIELD_LIMITS.dateLabelMax) || todayIsoDate(),
        isPublished: true,
        teacherId: targetTeacherId,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNoticeText(
        `تمت إضافة «${curTitle.trim()}» في تقسيمة منهج ${curriculumTargetTab.title} (${curGrade}).`
      );
      setCurriculumTargetTab(null);
      setCurTitle('');
      setCurDesc('');
      setCurProgress(100);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `accomplishments/${id}`);
    } finally {
      setSavingCurriculum(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#8A641E] mb-1">
            التحكم الكامل في الشاشة الرئيسية للطلاب وأولياء الأمور
          </p>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            تبويبات المواد الدراسية، الصور، الخطط، والامتحان الشامل
          </h2>
          <p className="mt-1 text-xs text-[#64748B]">
            أنشئ أي تاب لمادتك (مثل الرياضيات، العلوم، أو أي قسم جديد)، ارفع صورة مخصصة، اكتب خطط الدراسة، وأضف الملخصات يدوياً أو اخفِ أي تاب من الشاشة الرئيسية بضغطة واحدة.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewTab}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B3B32] text-white text-xs font-bold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة تاب مادة جديد</span>
        </button>
      </div>

      {noticeText && (
        <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-between gap-3 text-xs font-semibold text-[#0D6E52]">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{noticeText}</span>
          </span>
          <button
            type="button"
            onClick={() => setNoticeText(null)}
            className="text-[#0B3B32] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Quick Summary Drawer Modal inside Subject Tab Manager */}
      {summaryTargetTab && (
        <form
          onSubmit={saveQuickSummary}
          className="bg-white border-2 border-[#0B3B32] rounded-xl p-5 sm:p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-[#0D6E52]" />
              <div>
                <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                  إضافة ملخص يدوي داخل مادة: {summaryTargetTab.title}
                </h3>
                <p className="text-xs text-[#64748B]">
                  يظهر هذا الملخص فوراً داخل تبويب «{summaryTargetTab.title}» بدون حاجة لتسجيل الطلاب.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSummaryTargetTab(null)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                عنوان الملخص *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.summaryTitleMax}
                value={sumTitle}
                onChange={(e) => setSumTitle(e.target.value)}
                placeholder="مثال: ملخص قوانين الوحدة الأولى"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                الصف الدراسي *
              </label>
              <select
                value={sumGrade}
                onChange={(e) => setSumGrade(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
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

          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              نص الملخص المكتوب يدوياً *
            </label>
            <textarea
              required
              rows={4}
              maxLength={FIELD_LIMITS.summaryTextMax}
              value={sumText}
              onChange={(e) => setSumText(e.target.value)}
              placeholder="اكتب شرحاً مختصراً أو أهم القوانين والملاحظات بيدك للطلاب..."
              className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                أهم النقاط (نقطة في كل سطر — اختياري)
              </label>
              <textarea
                rows={3}
                value={sumPointsRaw}
                onChange={(e) => setSumPointsRaw(e.target.value)}
                placeholder={'القانون الأول...\nتطبيق مهم...\nملحوظة امتحان...'}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
              />
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  رابط مذكرة PDF أو ملف خارجي (اختياري)
                </label>
                <input
                  type="url"
                  maxLength={FIELD_LIMITS.resourceUrlMax}
                  value={sumUrl}
                  onChange={(e) => setSumUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">التاريخ</label>
                <input
                  type="date"
                  value={sumDate}
                  onChange={(e) => setSumDate(e.target.value)}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-mono"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSummaryTargetTab(null)}
              className="px-4 py-2 border border-[#D8D1C4] text-xs font-semibold rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingSummary}
              className="px-5 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
            >
              {savingSummary ? 'جاري النشر...' : 'حفظ ونشر الملخص داخل المادة'}
            </button>
          </div>
        </form>
      )}

      {/* Quick Curriculum Unit Drawer inside Subject Tab Manager (خلصنا إيه / فاضل إيه) */}
      {curriculumTargetTab && (
        <form
          onSubmit={saveQuickCurriculumUnit}
          className="bg-white border-2 border-[#9E7221] rounded-xl p-5 sm:p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-[#9E7221]" />
              <div>
                <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                  إضافة وحدة في تقسيمة المنهج (خلصنا إيه / فاضل إيه) — {curriculumTargetTab.title}
                </h3>
                <p className="text-xs text-[#64748B]">
                  اختر السنة الدراسية وحدد إن كانت الوحدة منتهية (١٠٠٪) أم ما زالت متبقية في المنهج.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCurriculumTargetTab(null)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                اسم الوحدة أو الدرس في تقسيمة المنهج *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.titleMax}
                value={curTitle}
                onChange={(e) => setCurTitle(e.target.value)}
                placeholder="مثال: الوحدة الأولى — المعادلات والمتباينات"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                السنة / الصف الدراسي *
              </label>
              <select
                value={curGrade}
                onChange={(e) => setCurGrade(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                حالة الوحدة (خلصنا / فاضل)
              </label>
              <select
                value={curProgress}
                onChange={(e) => setCurProgress(Number(e.target.value))}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                <option value={100}>تم الانتهاء بالكامل (خلصناها — ١٠٠٪)</option>
                <option value={60}>جاري الشرح والمراجعة (٦٠٪)</option>
                <option value={30}>في بدايتها (٣٠٪)</option>
                <option value={0}>متبقية في المنهج (فاضل لسه — ٠٪)</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                التفاصيل وما يشمله هذا الجزء *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.descriptionMax}
                value={curDesc}
                onChange={(e) => setCurDesc(e.target.value)}
                placeholder="مثال: تم شرح جميع الدروس وحل بنك الأسئلة والتطبيق عليها..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[#64748B]">التاريخ:</span>
              <input
                type="date"
                value={curDate}
                onChange={(e) => setCurDate(e.target.value)}
                className="px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-mono"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurriculumTargetTab(null)}
                className="px-4 py-2 border border-[#D8D1C4] text-xs font-semibold rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingCurriculum}
                className="px-5 py-2 bg-[#9E7221] text-white text-xs font-bold rounded-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {savingCurriculum ? 'جاري الحفظ...' : 'حفظ في تقسيمة المنهج'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Create / Edit Subject Tab Form */}
      {showTabForm && (
        <form
          onSubmit={saveTab}
          className="bg-white border-2 border-[#9E7221]/60 rounded-xl p-5 sm:p-6 space-y-5 shadow-sm"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <div className="flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#9E7221]" />
              <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                {editTabId ? `تعديل تبويب: ${tabTitle}` : 'إنشاء تاب مادة جديد'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowTabForm(false)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                اسم التاب الظاهر على الشاشة *
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={tabTitle}
                onChange={(e) => setTabTitle(e.target.value)}
                placeholder="مثال: الرياضيات، العلوم، مراجعة نهائية..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                المادة المرتبطة (لربط الحصص والملخصات) *
              </label>
              <input
                type="text"
                required
                list="subject-tab-options"
                maxLength={100}
                value={tabSubject}
                onChange={(e) => setTabSubject(e.target.value)}
                placeholder="الرياضيات / العلوم..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
              <datalist id="subject-tab-options">
                {SUBJECT_OPTIONS.map((sub) => (
                  <option key={sub} value={sub} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                الترتيب على الشاشة
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={tabOrder}
                onChange={(e) => setTabOrder(Number(e.target.value) || 1)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                وصف مختصر يظهر أعلى التاب
              </label>
              <input
                type="text"
                maxLength={200}
                value={tabSubtitle}
                onChange={(e) => setTabSubtitle(e.target.value)}
                placeholder="مثال: خطط المنهج، المواعيد، والملخصات الكاملة..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            {isCenterAdmin && !scopedTeacher ? (
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  المعلم المسؤول عن التاب
                </label>
                <select
                  value={tabTeacherId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setTabTeacherId(nextId);
                    const found = teacherProfiles.find((p) => p.id === nextId);
                    if (found) setTabTeacherName(found.name);
                  }}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="">عام / جميع معلمي المادة</option>
                  {teacherProfiles.map((tp) => (
                    <option key={tp.id} value={tp.id}>
                      {tp.name} ({tp.subject})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  المعلم المسؤول
                </label>
                <input
                  type="text"
                  readOnly
                  value={scopedTeacher?.name || tabTeacherName}
                  className="w-full px-3.5 py-2 bg-[#F3F0EA] border border-[#D8D1C4] rounded-lg text-sm text-[#4A5568]"
                />
              </div>
            )}
          </div>

          {/* Custom Image Upload or Preset Selector */}
          <div className="p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0F1E2E] flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-[#9E7221]" />
                <span>صورة التاب المخصصة (اختر من جهازك أو من الصور الجاهزة)</span>
              </span>
              {tabImageUrl && (
                <button
                  type="button"
                  onClick={() => setTabImageUrl('')}
                  className="text-xs text-[#B91C1C] hover:underline cursor-pointer"
                >
                  إزالة الصورة
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {tabImageUrl && (
                <img
                  src={tabImageUrl}
                  alt={tabTitle || 'غلاف المادة'}
                  referrerPolicy="no-referrer"
                  className="w-28 h-16 rounded-lg object-cover border border-[#D8D1C4]"
                />
              )}
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-semibold text-[#0F1E2E] hover:bg-[#F3F0EA] cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>رفع صورة بمزاجك من الجهاز</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleImageFile(e.target.files?.[0])}
                />
              </label>

              {CURATED_TAB_IMAGES.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => setTabImageUrl(preset.url)}
                  className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                    tabImageUrl === preset.url
                      ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                      : 'bg-white text-[#4A5568] border-[#D8D1C4] hover:border-[#0B3B32]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {uploadError && <p className="text-xs text-[#B91C1C]">{uploadError}</p>}
          </div>

          {/* Study Plans & Roadmap */}
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              أوائل الخطط التي سنمشي بها (اكتب خطوات المنهج والجدول الزمني)
            </label>
            <textarea
              rows={4}
              maxLength={3000}
              value={tabStudyPlan}
              onChange={(e) => setTabStudyPlan(e.target.value)}
              placeholder={'المرحلة 1: ...\nالمرحلة 2: ...\nالمرحلة 3: ...'}
              className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
            />
          </div>

          {/* Comprehensive Exam Details inside Tab */}
          <div className="p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0F1E2E] flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4 text-[#0D6E52]" />
                <span>موضوع الامتحان الشامل داخل هذا التاب</span>
              </span>
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={tabShowExam}
                  onChange={(e) => setTabShowExam(e.target.checked)}
                  className="accent-[#0B3B32] w-4 h-4"
                />
                <span>{tabShowExam ? 'ظاهر في البوابة' : 'مخفي'}</span>
              </label>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                maxLength={180}
                value={tabExamTitle}
                onChange={(e) => setTabExamTitle(e.target.value)}
                placeholder="عنوان الامتحان الشامل"
                className="px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
              />
              <input
                type="text"
                maxLength={1500}
                value={tabExamText}
                onChange={(e) => setTabExamText(e.target.value)}
                placeholder="الموعد، الوحدات المشمولة، وتعليمات الامتحان الشامل..."
                className="md:col-span-2 px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E5E0D5]">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0F1E2E] cursor-pointer">
              <input
                type="checkbox"
                checked={tabShowInHome}
                onChange={(e) => setTabShowInHome(e.target.checked)}
                className="accent-[#0B3B32] w-4 h-4"
              />
              <span>إظهار هذا التاب في الشاشة الرئيسية للطلاب وأولياء الأمور</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTabForm(false)}
                className="px-4 py-2 border border-[#D8D1C4] text-xs font-semibold rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingTab}
                className="px-5 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
              >
                {savingTab ? 'جاري الحفظ...' : 'حفظ ونشر التاب'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Existing Subject Tabs Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {mergedTabs.map((tab) => {
          const tabSummaryCount = summaries.filter(
            (s) =>
              (tab.teacherId && s.teacherId === tab.teacherId) ||
              matchesSubjectFilter(s.subject, tab.subjectName)
          ).length;

          return (
            <div
              key={tab.id}
              className={`bg-white border rounded-xl overflow-hidden flex flex-col justify-between transition-colors ${
                tab.showInHome ? 'border-[#E5E0D5]' : 'border-[#CBD5E1] opacity-75'
              }`}
            >
              <div>
                <div className="aspect-[16/9] bg-[#F3F0EA] relative overflow-hidden">
                  {tab.imageUrl ? (
                    <img
                      src={tab.imageUrl}
                      alt={tab.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#0B3B32] to-[#134E42] flex items-center justify-center text-[#F5D08A]">
                      <Sparkles className="w-10 h-10" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent pointer-events-none" />
                  <div className="absolute bottom-3 right-3 left-3 text-white flex items-end justify-between gap-2">
                    <div>
                      <p className="text-[11px] text-[#F5D08A] font-semibold">
                        {tab.teacherName || 'هيئة التدريس'}
                      </p>
                      <h3 className="font-display text-xl font-bold">{tab.title}</h3>
                    </div>
                    <span className="font-mono text-[11px] font-bold bg-black/45 px-2 py-0.5 rounded tabular-nums">
                      #{tab.displayOrder}
                    </span>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs pb-2.5 border-b border-[#E5E0D5]">
                    <span
                      className={`font-bold ${
                        tab.showInHome ? 'text-[#0D6E52]' : 'text-[#64748B]'
                      }`}
                    >
                      {tab.showInHome ? 'ظاهر في الشاشة الرئيسية' : 'مخفي من الشاشة الرئيسية'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void quickToggleTabField(tab, 'showInHome')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FAF8F5] border border-[#D8D1C4] rounded-md text-[11px] font-semibold text-[#0F1E2E] hover:bg-[#F3F0EA] cursor-pointer"
                    >
                      {tab.showInHome ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5 text-[#64748B]" />
                          <span>إخفاء</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5 text-[#0D6E52]" />
                          <span>إظهار</span>
                        </>
                      )}
                    </button>
                  </div>

                  {tab.studyPlanText && (
                    <p className="text-xs text-[#4A5568] line-clamp-2 whitespace-pre-line leading-relaxed">
                      {tab.studyPlanText}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B] pt-1">
                    <span className="tabular-nums">ملخصات المادة: {tabSummaryCount}</span>
                    <button
                      type="button"
                      onClick={() => void quickToggleTabField(tab, 'showExamNotice')}
                      className={`font-semibold cursor-pointer hover:underline ${
                        tab.showExamNotice ? 'text-[#0D6E52]' : 'text-[#94A3B8]'
                      }`}
                    >
                      {tab.showExamNotice ? 'الامتحان الشامل: ظاهر' : 'الامتحان الشامل: مخفي'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-3 bg-[#FAF8F5] border-t border-[#E5E0D5] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditTab(tab)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-[11px] font-semibold text-[#0F1E2E] hover:bg-[#F3F0EA] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#8A641E]" />
                    <span>تعديل وصورة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSummaryTargetTab(tab);
                      setCurriculumTargetTab(null);
                      setSumTitle('');
                      setSumText('');
                      setSumPointsRaw('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0B3B32] text-white rounded-lg text-[11px] font-semibold hover:bg-[#134E42] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة ملخص</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCurriculumTargetTab(tab);
                      setSummaryTargetTab(null);
                      setCurTitle('');
                      setCurDesc('');
                      setCurProgress(100);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#8A641E] rounded-lg text-[11px] font-semibold hover:bg-[#F3F0EA] cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>تقسيمة المنهج</span>
                  </button>
                </div>

                {confirmDeleteTabId === tab.id ? (
                  <div className="flex items-center gap-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => void handleDeleteTab(tab)}
                      className="px-2 py-1 bg-[#B91C1C] text-white font-bold rounded cursor-pointer"
                    >
                      تأكيد
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTabId(null)}
                      className="px-2 py-1 text-[#64748B] cursor-pointer"
                    >
                      لا
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteTabId(tab.id)}
                    title={savedIds.has(tab.id) ? 'حذف التاب' : 'إخفاء التاب'}
                    className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick shortcut footer to schedules & honors */}
      {onOpenContentTab && (
        <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[#4A5568]">
            لإدارة مواعيد الحصص أو تقسيمة المنهج أو الأوائل داخل كل مادة وسنة دراسية:
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenContentTab('accomplishments')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg font-semibold text-[#0F1E2E] cursor-pointer hover:bg-[#F3F0EA]"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#0D6E52]" />
              <span>تقسيمة المنهج (خلصنا / فاضل)</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenContentTab('schedules')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg font-semibold text-[#0F1E2E] cursor-pointer hover:bg-[#F3F0EA]"
            >
              <Calendar className="w-3.5 h-3.5 text-[#0D6E52]" />
              <span>إدارة مواعيد الحصص</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenContentTab('summaries')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg font-semibold text-[#0F1E2E] cursor-pointer hover:bg-[#F3F0EA]"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#8A641E]" />
              <span>سجل الملخصات ({summaries.length})</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenContentTab('honors')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg font-semibold text-[#0F1E2E] cursor-pointer hover:bg-[#F3F0EA]"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#B8860B]" />
              <span>أوائل المادة</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
