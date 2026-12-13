import React, { useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FolderPlus,
  Layers,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  ACADEMIC_MONTH_OPTIONS,
  createDocId,
  FIELD_LIMITS,
  GRADE_LEVELS,
  TEACHER_BUILT_IN_TABS,
  type TeacherBuiltInTabId,
  type TeacherPageTab,
  type TeacherProfile,
} from '../../types';
import type { ScopedTeacherContext } from './TeachersRosterManager';
import { isSystemConfigTab } from '../../utils/methodologyConfig';

interface TeacherPageTabsManagerProps {
  pageTabs: TeacherPageTab[];
  teacherProfiles: TeacherProfile[];
  savedTeacherDocIds: Set<string>;
  scopedTeacher?: ScopedTeacherContext | null;
  isCenterAdmin: boolean;
  ownerId: string;
}

export const TeacherPageTabsManager: React.FC<TeacherPageTabsManagerProps> = ({
  pageTabs,
  teacherProfiles,
  savedTeacherDocIds,
  scopedTeacher = null,
  isCenterAdmin,
  ownerId,
}) => {
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(
    scopedTeacher?.id || teacherProfiles[0]?.id || ''
  );

  const activeTeacherId = scopedTeacher?.id || selectedTeacherId || teacherProfiles[0]?.id || '';
  const activeTeacher = useMemo(
    () => teacherProfiles.find((t) => t.id === activeTeacherId) || null,
    [teacherProfiles, activeTeacherId]
  );

  const hiddenBuiltInSet = useMemo(
    () => new Set<TeacherBuiltInTabId>(activeTeacher?.hiddenBuiltInTabs || []),
    [activeTeacher]
  );

  const teacherCustomTabs = useMemo(
    () =>
      pageTabs
        .filter((t) => t.teacherId === activeTeacherId && !isSystemConfigTab(t))
        .sort((a, b) => (a.displayOrder ?? 1) - (b.displayOrder ?? 1)),
    [pageTabs, activeTeacherId]
  );

  const [gradeFilter, setGradeFilter] = useState<string>('الكل');
  const filteredTabs = useMemo(() => {
    if (gradeFilter === 'الكل') return teacherCustomTabs;
    return teacherCustomTabs.filter(
      (t) => t.gradeLevel === 'الكل' || t.gradeLevel === gradeFilter
    );
  }, [teacherCustomTabs, gradeFilter]);

  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [tabKind, setTabKind] = useState<'month' | 'custom'>('month');
  const [title, setTitle] = useState('');
  const [monthLabel, setMonthLabel] = useState<string>('أكتوبر');
  const [gradeLevel, setGradeLevel] = useState<string>(GRADE_LEVELS[2]);
  const [description, setDescription] = useState('');
  const [completedRaw, setCompletedRaw] = useState('');
  const [upcomingRaw, setUpcomingRaw] = useState('');
  const [resourceUrl, setResourceUrl] = useState('');
  const [resourceLabel, setResourceLabel] = useState('');
  const [displayOrder, setDisplayOrder] = useState(1);
  const [isVisible, setIsVisible] = useState(true);
  const [saving, setSaving] = useState(false);
  const [togglingBuiltIn, setTogglingBuiltIn] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openNewTab = (kind: 'month' | 'custom') => {
    setEditId(null);
    setTabKind(kind);
    setMonthLabel('أكتوبر');
    setTitle(kind === 'month' ? 'شهر أكتوبر' : '');
    setGradeLevel(gradeFilter !== 'الكل' ? gradeFilter : GRADE_LEVELS[2]);
    setDescription('');
    setCompletedRaw('');
    setUpcomingRaw('');
    setResourceUrl('');
    setResourceLabel('');
    setDisplayOrder(teacherCustomTabs.length + 1);
    setIsVisible(true);
    setShowForm(true);
  };

  const openEditTab = (tab: TeacherPageTab) => {
    setEditId(tab.id);
    setTabKind(tab.tabKind);
    setTitle(tab.title);
    setMonthLabel(tab.monthLabel || '');
    setGradeLevel(tab.gradeLevel || 'الكل');
    setDescription(tab.description || '');
    setCompletedRaw((tab.completedTopics || []).join('\n'));
    setUpcomingRaw((tab.upcomingTopics || []).join('\n'));
    setResourceUrl(tab.resourceUrl || '');
    setResourceLabel(tab.resourceLabel || '');
    setDisplayOrder(tab.displayOrder ?? 1);
    setIsVisible(tab.isVisible);
    setShowForm(true);
  };

  const handleKindSwitch = (kind: 'month' | 'custom') => {
    setTabKind(kind);
    if (kind === 'month') {
      const m = monthLabel || 'أكتوبر';
      setMonthLabel(m);
      if (!title.trim() || title.startsWith('شهر ')) {
        setTitle(`شهر ${m}`);
      }
    } else if (title.startsWith('شهر ')) {
      setTitle('');
    }
  };

  const saveTab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeacherId || !title.trim()) return;
    setSaving(true);
    setNotice(null);
    const id = editId || createDocId('tptab');
    const path = `teacher_page_tabs/${id}`;

    const completedTopics = completedRaw
      .split('\n')
      .map((s) => s.trim().slice(0, 250))
      .filter(Boolean)
      .slice(0, 25);

    const upcomingTopics = upcomingRaw
      .split('\n')
      .map((s) => s.trim().slice(0, 250))
      .filter(Boolean)
      .slice(0, 25);

    const resolvedMonth =
      tabKind === 'month'
        ? (monthLabel || 'أكتوبر').trim().slice(0, 40)
        : monthLabel.trim().slice(0, 40);

    try {
      const basePayload = {
        gradeLevel: (gradeLevel || 'الكل').trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        tabKind,
        title: title.trim().slice(0, 120),
        monthLabel: resolvedMonth,
        description: description.trim().slice(0, 3000),
        completedTopics,
        upcomingTopics,
        resourceUrl: resourceUrl.trim().slice(0, FIELD_LIMITS.resourceUrlMax),
        resourceLabel: resourceLabel.trim().slice(0, 120),
        isVisible,
        displayOrder: Math.min(100, Math.max(0, Number(displayOrder) || 1)),
        updatedAt: serverTimestamp(),
      };

      if (editId) {
        await updateDoc(doc(db, 'teacher_page_tabs', editId), basePayload);
        setNotice('تم تحديث التبويب بنجاح.');
      } else {
        await setDoc(doc(db, 'teacher_page_tabs', id), {
          ...basePayload,
          teacherId: activeTeacherId.slice(0, 128),
          ownerId,
          createdAt: serverTimestamp(),
        });
        setNotice('تمت إضافة التبويب بنجاح في صفحة المعلم.');
      }
      setShowForm(false);
    } catch (err) {
      handleFirestoreError(err, editId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  const toggleTabVisibility = async (tab: TeacherPageTab) => {
    try {
      await updateDoc(doc(db, 'teacher_page_tabs', tab.id), {
        isVisible: !tab.isVisible,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teacher_page_tabs/${tab.id}`);
    }
  };

  const deleteTab = async (tabId: string) => {
    try {
      confirmDelete({
        label: `تبويب صفحة المعلم`,
        detail: 'ده من إعدادات السنتر، محتاج كلمة المرور الأمنية، والحذف نهائي.',
        requirePassword: true,
        onConfirm: async () => { await doc(db, 'teacher_page_tabs', tabId); },
      });
      setNotice('تم حذف التبويب.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `teacher_page_tabs/${tabId}`);
    }
  };

  const toggleBuiltInTab = async (builtInId: TeacherBuiltInTabId) => {
    if (!activeTeacher) return;
    setTogglingBuiltIn(builtInId);
    setNotice(null);
    const nextHidden = new Set<TeacherBuiltInTabId>(activeTeacher.hiddenBuiltInTabs || []);
    if (nextHidden.has(builtInId)) {
      nextHidden.delete(builtInId);
    } else {
      nextHidden.add(builtInId);
    }
    const hiddenArray = Array.from(nextHidden);
    const path = `teacher_profiles/${activeTeacher.id}`;
    try {
      if (savedTeacherDocIds.has(activeTeacher.id)) {
        await updateDoc(doc(db, 'teacher_profiles', activeTeacher.id), {
          hiddenBuiltInTabs: hiddenArray,
          updatedBy: ownerId,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'teacher_profiles', activeTeacher.id), {
          name: activeTeacher.name,
          subject: activeTeacher.subject,
          title: activeTeacher.title || '',
          bio: activeTeacher.bio || '',
          highlights: activeTeacher.highlights || '',
          phone: activeTeacher.phone || '',
          photoUrl: activeTeacher.photoUrl || '',
          displayOrder: activeTeacher.displayOrder ?? 1,
          isVisible: activeTeacher.isVisible ?? true,
          hiddenBuiltInTabs: hiddenArray,
          updatedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setNotice('تم تحديث التابات الظاهرة داخل صفحة المعلم.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setTogglingBuiltIn(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            تابات وشهور صفحة المعلم
          </h2>
          <p className="text-sm text-[#4A5568]">
            رتّب محتوى كل صف في تابات منظمة (مواعيد الحصص، الشهور، الملفات، الامتحان الشامل والأوائل) وأضف شهور أو تابات جديدة باسمك.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openNewTab('month')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0B3B32] text-white text-xs sm:text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap"
          >
            <Calendar className="w-4 h-4 text-[#F5D08A]" />
            <span>إضافة شهر منظم</span>
          </button>
          <button
            type="button"
            onClick={() => openNewTab('custom')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#0F1E2E] text-white text-xs sm:text-sm font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4 text-[#F5D08A]" />
            <span>إضافة تاب مخصص</span>
          </button>
        </div>
      </div>

      {/* Teacher selector when Center Admin is viewing all teachers */}
      {isCenterAdmin && !scopedTeacher && teacherProfiles.length > 0 && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold text-[#0F1E2E]">
            تخصيص التابات والشهور للمعلم:
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {teacherProfiles.map((tp) => {
              const active = tp.id === activeTeacherId;
              return (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() => setSelectedTeacherId(tp.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                      : 'bg-[#FAF8F5] text-[#334155] border-[#D8D1C4] hover:border-[#0B3B32]'
                  }`}
                >
                  {tp.name} ({tp.subject})
                </button>
              );
            })}
          </div>
        </div>
      )}

      {notice && (
        <div className="p-3 rounded-xl bg-[#ECFDF5] border border-[#10B981]/30 flex items-center justify-between gap-2 text-xs text-[#065F46]">
          <span className="font-semibold">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Built-in 4 Core Tabs Visibility Control */}
      {activeTeacher && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E0D5]">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                التابات الأساسية داخل كل صف عند {activeTeacher.name}
              </h3>
              <p className="text-xs text-[#64748B]">
                أخفِ أو أظهر أي تاب من التابات الأساسية الأربعة لتجنب التشتت أمام الطالب وولي الأمر.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#8A641E]">
              {TEACHER_BUILT_IN_TABS.length - hiddenBuiltInSet.size} من {TEACHER_BUILT_IN_TABS.length} ظاهرة
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {TEACHER_BUILT_IN_TABS.map((item) => {
              const isHidden = hiddenBuiltInSet.has(item.id);
              const busy = togglingBuiltIn === item.id;
              return (
                <div
                  key={item.id}
                  className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 ${
                    isHidden ? 'bg-[#FAF8F5] border-[#E5E0D5] opacity-75' : 'bg-white border-[#D8D1C4]'
                  }`}
                >
                  <div>
                    <p className="font-display text-sm font-bold text-[#0F1E2E]">{item.label}</p>
                    <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">{item.hint}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void toggleBuiltInTab(item.id)}
                    className={`w-full py-1.5 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      isHidden
                        ? 'bg-[#F3F0EA] text-[#4A5568] hover:bg-[#E5E0D5]'
                        : 'bg-[#ECFDF5] text-[#0D6E52] border border-[#A7F3D0] hover:bg-[#D1FAE5]'
                    }`}
                  >
                    {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{busy ? 'جاري التحديث...' : isHidden ? 'مخفي — اضغط للإظهار' : 'ظاهر في صفحة المعلم'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Form for adding/editing Custom Tab or Organized Month */}
      {showForm && (
        <form
          onSubmit={saveTab}
          className="bg-white border border-[#9E7221]/60 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              {editId ? 'تعديل التاب / الشهر' : 'إضافة تاب أو شهر جديد في صفحة المعلم'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 p-1 bg-[#F3F0EA] rounded-xl w-fit">
            <button
              type="button"
              onClick={() => handleKindSwitch('month')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                tabKind === 'month' ? 'bg-white text-[#0B3B32] shadow-xs' : 'text-[#4A5568]'
              }`}
            >
              تبويب شهر منظم (مثال: شهر أكتوبر)
            </button>
            <button
              type="button"
              onClick={() => handleKindSwitch('custom')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                tabKind === 'custom' ? 'bg-white text-[#0B3B32] shadow-xs' : 'text-[#4A5568]'
              }`}
            >
              تبويب حر مخصص (مثال: مراجعة نهائية / بنك أسئلة)
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">اسم التاب الظاهر للطالب *</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={tabKind === 'month' ? 'مثال: شهر أكتوبر' : 'مثال: المراجعة النهائية'}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">الصف الدراسي *</label>
              <select
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                <option value="الكل">جميع الصفوف عند المعلم</option>
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                {tabKind === 'month' ? 'ربط بشهر (لجلب ملخصاته وخطة الشهر) *' : 'ربط بشهر (اختياري)'}
              </label>
              <select
                value={monthLabel}
                onChange={(e) => {
                  const val = e.target.value;
                  setMonthLabel(val);
                  if (tabKind === 'month' && val) {
                    setTitle(`شهر ${val}`);
                  }
                }}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {tabKind === 'custom' && <option value="">بدون ربط بشهر</option>}
                {ACADEMIC_MONTH_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    شهر {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">ترتيب الظهور</label>
              <input
                type="number"
                min={1}
                max={100}
                value={displayOrder}
                onChange={(e) => setDisplayOrder(Number(e.target.value) || 1)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              وصف ومحتوى التاب أو خطة الشهر
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="اكتب نبذة عن حصص هذا الشهر أو محتوى التاب والمطلوب من الطلاب..."
              className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#0D6E52] mb-1">
                الحصص والدروس المنتهية — خلصنا إيه (كل بند في سطر)
              </label>
              <textarea
                rows={4}
                value={completedRaw}
                onChange={(e) => setCompletedRaw(e.target.value)}
                placeholder={'الحصة 1: شرح الدرس الأول بالكامل\nالحصة 2: حل تدريبات كتاب الامتحان'}
                className="w-full px-3.5 py-2.5 bg-[#ECFDF5]/40 border border-[#A7F3D0] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#8A641E] mb-1">
                الحصص والدروس القادمة — فاضل إيه (كل بند في سطر)
              </label>
              <textarea
                rows={4}
                value={upcomingRaw}
                onChange={(e) => setUpcomingRaw(e.target.value)}
                placeholder={'الحصة 3: مراجعة الوحدة الأولى\nالحصة 4: امتحان الشهر الشامل'}
                className="w-full px-3.5 py-2.5 bg-[#FDF9EE]/60 border border-[#E5C97B] rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                رابط ملزمة PDF أو فيديو خاص بالتاب (اختياري)
              </label>
              <input
                type="url"
                value={resourceUrl}
                onChange={(e) => setResourceUrl(e.target.value)}
                placeholder="https://..."
                dir="ltr"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                اسم زر الرابط (اختياري)
              </label>
              <input
                type="text"
                value={resourceLabel}
                onChange={(e) => setResourceLabel(e.target.value)}
                placeholder="مثال: تحميل ملزمة شهر أكتوبر"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
            <input
              type="checkbox"
              checked={isVisible}
              onChange={(e) => setIsVisible(e.target.checked)}
              className="accent-[#0B3B32] w-4 h-4"
            />
            <span>ظاهر للطلاب وأولياء الأمور داخل صفحة المعلم</span>
          </label>

          <div className="flex justify-end gap-3 pt-2">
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
              className="px-6 py-2 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : editId ? 'حفظ التعديلات' : 'إضافة التاب'}
            </button>
          </div>
        </form>
      )}

      {/* 3. List of Teacher's Custom Tabs & Months */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E0D5]">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#0B3B32]" />
            <h3 className="font-display text-base font-bold text-[#0F1E2E]">
              الشهور والتابات المضافة ({filteredTabs.length})
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[#64748B]">تصفية بالصف:</span>
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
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

        {filteredTabs.length === 0 ? (
          <div className="p-10 text-center bg-[#FAF8F5] rounded-xl border border-[#E5E0D5] space-y-3">
            <Calendar className="w-9 h-9 text-[#9E7221] mx-auto" />
            <p className="text-sm font-semibold text-[#0F1E2E]">
              لم تُضف شهوراً أو تابات مخصصة لهذا المعلم بعد.
            </p>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              أضف شهراً مثل «شهر أكتوبر» أو تاباً مخصصاً مثل «المراجعة النهائية» ليظهر كتـاب مستقل ومرتب داخل صفحة المعلم.
            </p>
            <div className="flex justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => openNewTab('month')}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة أول شهر</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredTabs.map((tab) => (
              <div
                key={tab.id}
                className={`border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                  tab.isVisible ? 'bg-[#FAF8F5] border-[#E5E0D5]' : 'bg-[#F8FAFC] border-[#CBD5E1] opacity-75'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
                    <span>
                      {tab.tabKind === 'month' ? 'شهر منظم' : 'تاب مخصص'} · {tab.gradeLevel}
                      {tab.monthLabel ? ` · شهر ${tab.monthLabel}` : ''}
                    </span>
                    <span className="font-mono font-bold text-[#8A641E] tabular-nums">
                      ترتيب {tab.displayOrder}
                    </span>
                  </div>
                  <h4 className="font-display text-base font-bold text-[#0F1E2E]">{tab.title}</h4>
                  {tab.description && (
                    <p className="text-xs text-[#4A5568] line-clamp-2 leading-relaxed">
                      {tab.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold pt-1">
                    <span className="text-[#0D6E52] inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{tab.completedTopics.length} تم شرحه</span>
                    </span>
                    <span className="text-[#8A641E]">
                      {tab.upcomingTopics.length} قادم
                    </span>
                    {tab.resourceUrl && (
                      <a
                        href={tab.resourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#0B3B32] hover:underline"
                      >
                        <span>{tab.resourceLabel || 'ملف مرفق'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E5E0D5]">
                  <button
                    type="button"
                    onClick={() => void toggleTabVisibility(tab)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      tab.isVisible
                        ? 'bg-[#ECFDF5] text-[#0D6E52]'
                        : 'bg-[#E2E8F0] text-[#475569]'
                    }`}
                  >
                    {tab.isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{tab.isVisible ? 'ظاهر' : 'مخفي'}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditTab(tab)}
                      className="p-1.5 text-[#4A5568] hover:bg-white rounded cursor-pointer"
                      title="تعديل"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteTab(tab.id)}
                      className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                      title="حذف"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
