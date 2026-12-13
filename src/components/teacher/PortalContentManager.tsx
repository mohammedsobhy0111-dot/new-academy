import React, { useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Megaphone,
  Plus,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  ACADEMIC_MONTH_OPTIONS,
  ANNOUNCEMENT_CATEGORIES,
  createDocId,
  DAYS_OF_WEEK,
  FIELD_LIMITS,
  GRADE_LEVELS,
  HONOR_TIERS,
  matchesTeacherOwnership,
  SESSION_ASSESSMENT_TYPES,
  todayIsoDate,
  type Accomplishment,
  type Announcement,
  type AnnouncementCategory,
  type Honor,
  type HonorTier,
  type LessonSummary,
  type ScheduleItem,
  type SessionAssessmentType,
} from '../../types';
import { createPrepTask } from '../../utils/teacherAutomation';
import type { ScopedTeacherContext } from './TeachersRosterManager';

export type ContentSubTab =
  | 'schedules'
  | 'accomplishments'
  | 'announcements'
  | 'summaries'
  | 'honors';

interface PortalContentManagerProps {
  activeTab: ContentSubTab;
  onChangeTab: (tab: ContentSubTab) => void;
  lockTabTo?: ContentSubTab;
  hideHonorsTab?: boolean;
  schedules: ScheduleItem[];
  accomplishments: Accomplishment[];
  announcements: Announcement[];
  summaries: LessonSummary[];
  honors: Honor[];
  scopedTeacher?: ScopedTeacherContext | null;
  ownerId: string;
}

export const PortalContentManager: React.FC<PortalContentManagerProps> = ({
  activeTab,
  onChangeTab,
  lockTabTo,
  hideHonorsTab = false,
  schedules,
  accomplishments,
  announcements,
  summaries,
  honors,
  scopedTeacher = null,
  ownerId,
}) => {
  const currentTab: ContentSubTab = lockTabTo || activeTab;

  const visibleSchedules = useMemo(() => {
    if (!scopedTeacher) return schedules;
    return schedules.filter((s) =>
      matchesTeacherOwnership(s.teacherId, scopedTeacher, s.instructor, s.title)
    );
  }, [schedules, scopedTeacher]);

  const visibleAccomplishments = useMemo(() => {
    if (!scopedTeacher) return accomplishments;
    return accomplishments.filter((a) =>
      matchesTeacherOwnership(a.teacherId, scopedTeacher, undefined, a.subjectOrTrack)
    );
  }, [accomplishments, scopedTeacher]);

  const visibleAnnouncements = useMemo(() => {
    if (!scopedTeacher) return announcements;
    return announcements.filter((a) => a.teacherId === scopedTeacher.id);
  }, [announcements, scopedTeacher]);

  const visibleSummaries = useMemo(() => {
    if (!scopedTeacher) return summaries;
    return summaries.filter((s) =>
      matchesTeacherOwnership(s.teacherId, scopedTeacher, undefined, s.subject)
    );
  }, [summaries, scopedTeacher]);

  const visibleHonors = useMemo(() => {
    if (!scopedTeacher) return honors;
    return honors.filter((h) => h.teacherId === scopedTeacher.id);
  }, [honors, scopedTeacher]);
  // Schedule form state
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [editScheduleId, setEditScheduleId] = useState<string | null>(null);
  const [schTitle, setSchTitle] = useState('');
  const [schGrade, setSchGrade] = useState<string>(GRADE_LEVELS[5]);
  const [schGroup, setSchGroup] = useState('');
  const [schDay, setSchDay] = useState<string>('السبت');
  const [schTime, setSchTime] = useState('');
  const [schLocation, setSchLocation] = useState('');
  const [schInstructor, setSchInstructor] = useState('');
  const [schNotes, setSchNotes] = useState('');
  const [schActive, setSchActive] = useState(true);
  const [schSessionKind, setSchSessionKind] = useState<SessionAssessmentType>('حصة');
  const [schAutoPrep, setSchAutoPrep] = useState(true);
  const [prepNotice, setPrepNotice] = useState<string | null>(null);

  // Accomplishment form state
  const [showAccForm, setShowAccForm] = useState(false);
  const [editAccId, setEditAccId] = useState<string | null>(null);
  const [accTitle, setAccTitle] = useState('');
  const [accGrade, setAccGrade] = useState<string>(GRADE_LEVELS[5]);
  const [accMonth, setAccMonth] = useState<string>('');
  const [accTrack, setAccTrack] = useState('');
  const [accDesc, setAccDesc] = useState('');
  const [accProgress, setAccProgress] = useState(100);
  const [accDate, setAccDate] = useState(todayIsoDate());
  const [accPublished, setAccPublished] = useState(true);

  // Announcement ("حاجات تهمك") form state
  const [showAnnForm, setShowAnnForm] = useState(false);
  const [editAnnId, setEditAnnId] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState('');
  const [annGrade, setAnnGrade] = useState<string>('الكل');
  const [annMonth, setAnnMonth] = useState<string>('');
  const [annCategory, setAnnCategory] = useState<AnnouncementCategory>('نصائح وإرشادات');
  const [annBody, setAnnBody] = useState('');
  const [annMediaUrl, setAnnMediaUrl] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const [annPublished, setAnnPublished] = useState(true);
  const [annDate, setAnnDate] = useState(todayIsoDate());

  // Summary form state
  const [showSumForm, setShowSumForm] = useState(false);
  const [editSumId, setEditSumId] = useState<string | null>(null);
  const [sumTitle, setSumTitle] = useState('');
  const [sumSubject, setSumSubject] = useState('');
  const [sumGrade, setSumGrade] = useState<string>(GRADE_LEVELS[5]);
  const [sumMonth, setSumMonth] = useState<string>('');
  const [sumText, setSumText] = useState('');
  const [sumPointsRaw, setSumPointsRaw] = useState('');
  const [sumUrl, setSumUrl] = useState('');
  const [sumDate, setSumDate] = useState(todayIsoDate());
  const [sumPublished, setSumPublished] = useState(true);

  // Honor form state
  const [showHonorForm, setShowHonorForm] = useState(false);
  const [editHonorId, setEditHonorId] = useState<string | null>(null);
  const [honName, setHonName] = useState('');
  const [honGrade, setHonGrade] = useState<string>(GRADE_LEVELS[5]);
  const [honTitle, setHonTitle] = useState('');
  const [honTier, setHonTier] = useState<HonorTier>('ماسي');
  const [honScorePercent, setHonScorePercent] = useState('');
  const [honDesc, setHonDesc] = useState('');
  const [honDate, setHonDate] = useState(todayIsoDate());
  const [honPublished, setHonPublished] = useState(true);

  const [saving, setSaving] = useState(false);

  // --- Schedule handlers ---
  const openNewSchedule = () => {
    setEditScheduleId(null);
    setSchTitle(scopedTeacher ? `${scopedTeacher.subject} — ` : '');
    setSchGrade(GRADE_LEVELS[5]);
    setSchGroup('');
    setSchDay('السبت');
    setSchTime('');
    setSchLocation('');
    setSchInstructor(scopedTeacher?.name || '');
    setSchNotes('');
    setSchActive(true);
    setSchSessionKind('حصة متابعة');
    setSchAutoPrep(true);
    setShowScheduleForm(true);
  };

  const openEditSchedule = (item: ScheduleItem) => {
    setEditScheduleId(item.id);
    setSchTitle(item.title);
    setSchGrade(item.gradeLevel || 'الكل');
    setSchGroup(item.groupName);
    setSchDay(item.dayOfWeek);
    setSchTime(item.timeSlot);
    setSchLocation(item.location);
    setSchInstructor(item.instructor);
    setSchNotes(item.notes || '');
    setSchActive(item.isActive);
    setShowScheduleForm(true);
  };

  const saveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const id = editScheduleId || createDocId('sch');
    const path = `schedules/${id}`;
    try {
      const payload = {
        title: schTitle.trim().slice(0, FIELD_LIMITS.recordTitleMax),
        gradeLevel: schGrade.trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        groupName: schGroup.trim().slice(0, FIELD_LIMITS.groupNameMax),
        dayOfWeek: schDay.trim().slice(0, FIELD_LIMITS.dayOfWeekMax),
        timeSlot: schTime.trim().slice(0, FIELD_LIMITS.timeSlotMax),
        location: schLocation.trim().slice(0, FIELD_LIMITS.locationMax),
        instructor: schInstructor.trim().slice(0, FIELD_LIMITS.instructorMax),
        notes: schNotes.trim().slice(0, FIELD_LIMITS.scheduleNotesMax),
        isActive: schActive,
        updatedAt: serverTimestamp(),
      };
      if (editScheduleId) {
        await updateDoc(doc(db, 'schedules', editScheduleId), payload);
      } else {
        await setDoc(doc(db, 'schedules', id), {
          ...payload,
          teacherId: (scopedTeacher?.id || '').slice(0, 128),
          ownerId,
          createdAt: serverTimestamp(),
        });
        if (schAutoPrep) {
          await createPrepTask({
            assessmentType: schSessionKind,
            sessionTitle: payload.title,
            gradeLevel: payload.gradeLevel,
            dueDate: todayIsoDate(),
            teacherId: scopedTeacher?.id || '',
            ownerId,
          }).catch(() => {});
          setPrepNotice(
            `تمت إضافة الحصة وتوليد مهمة تحضير شرطية تلقائياً في لوحة مهامك (${schSessionKind}).`
          );
        }
      }
      setShowScheduleForm(false);
    } catch (err) {
      handleFirestoreError(err, editScheduleId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  // --- Accomplishment handlers ---
  const openNewAcc = () => {
    setEditAccId(null);
    setAccTitle('');
    setAccGrade(GRADE_LEVELS[5]);
    setAccMonth('');
    setAccTrack(scopedTeacher?.subject || '');
    setAccDesc('');
    setAccProgress(100);
    setAccDate(todayIsoDate());
    setAccPublished(true);
    setShowAccForm(true);
  };

  const openEditAcc = (item: Accomplishment) => {
    setEditAccId(item.id);
    setAccTitle(item.title);
    setAccGrade(item.gradeLevel || 'الكل');
    setAccMonth(item.monthLabel || '');
    setAccTrack(item.subjectOrTrack);
    setAccDesc(item.description);
    setAccProgress(item.progressPercent);
    setAccDate(item.dateLabel);
    setAccPublished(item.isPublished);
    setShowAccForm(true);
  };

  const saveAcc = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const id = editAccId || createDocId('acc');
    const path = `accomplishments/${id}`;
    try {
      const payload = {
        title: accTitle.trim().slice(0, FIELD_LIMITS.titleMax),
        gradeLevel: accGrade.trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        monthLabel: accMonth.trim().slice(0, 40),
        subjectOrTrack: accTrack.trim().slice(0, FIELD_LIMITS.subjectMax),
        description: accDesc.trim().slice(0, FIELD_LIMITS.descriptionMax),
        progressPercent: Math.min(100, Math.max(0, Number(accProgress) || 0)),
        dateLabel: (accDate || todayIsoDate()).slice(0, FIELD_LIMITS.dateLabelMax),
        isPublished: accPublished,
        updatedAt: serverTimestamp(),
      };
      if (editAccId) {
        await updateDoc(doc(db, 'accomplishments', editAccId), payload);
      } else {
        await setDoc(doc(db, 'accomplishments', id), {
          ...payload,
          teacherId: (scopedTeacher?.id || '').slice(0, 128),
          ownerId,
          createdAt: serverTimestamp(),
        });
      }
      setShowAccForm(false);
    } catch (err) {
      handleFirestoreError(err, editAccId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  // --- Announcement ("حاجات تهمك") handlers ---
  const openNewAnn = () => {
    setEditAnnId(null);
    setAnnTitle('');
    setAnnGrade('الكل');
    setAnnMonth('');
    setAnnCategory('نصائح وإرشادات');
    setAnnBody('');
    setAnnMediaUrl('');
    setAnnPinned(false);
    setAnnPublished(true);
    setAnnDate(todayIsoDate());
    setShowAnnForm(true);
  };

  const openEditAnn = (item: Announcement) => {
    setEditAnnId(item.id);
    setAnnTitle(item.title);
    setAnnGrade(item.gradeLevel || 'الكل');
    setAnnMonth(item.monthLabel || '');
    setAnnCategory(item.category);
    setAnnBody(item.body);
    setAnnMediaUrl(item.mediaUrl || '');
    setAnnPinned(item.isPinned);
    setAnnPublished(item.isPublished);
    setAnnDate(item.dateLabel);
    setShowAnnForm(true);
  };

  const saveAnn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const id = editAnnId || createDocId('ann');
    const path = `announcements/${id}`;
    try {
      const payload = {
        title: annTitle.trim().slice(0, FIELD_LIMITS.titleMax),
        gradeLevel: annGrade.trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        monthLabel: annMonth.trim().slice(0, 40),
        category: annCategory,
        body: annBody.trim().slice(0, FIELD_LIMITS.announcementBodyMax),
        mediaUrl: annMediaUrl.trim().slice(0, FIELD_LIMITS.resourceUrlMax),
        isPinned: annPinned,
        isPublished: annPublished,
        dateLabel: (annDate || todayIsoDate()).slice(0, FIELD_LIMITS.dateLabelMax),
        updatedAt: serverTimestamp(),
      };
      if (editAnnId) {
        await updateDoc(doc(db, 'announcements', editAnnId), payload);
      } else {
        await setDoc(doc(db, 'announcements', id), {
          ...payload,
          teacherId: (scopedTeacher?.id || '').slice(0, 128),
          ownerId,
          createdAt: serverTimestamp(),
        });
      }
      setShowAnnForm(false);
    } catch (err) {
      handleFirestoreError(err, editAnnId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  // --- Summary handlers ---
  const openNewSum = () => {
    setEditSumId(null);
    setSumTitle('');
    setSumSubject(scopedTeacher?.subject || '');
    setSumGrade(GRADE_LEVELS[5]);
    setSumMonth('');
    setSumText('');
    setSumPointsRaw('');
    setSumUrl('');
    setSumDate(todayIsoDate());
    setSumPublished(true);
    setShowSumForm(true);
  };

  const openEditSum = (item: LessonSummary) => {
    setEditSumId(item.id);
    setSumTitle(item.title);
    setSumSubject(item.subject);
    setSumGrade(item.gradeLevel);
    setSumMonth(item.monthLabel || '');
    setSumText(item.summaryText);
    setSumPointsRaw((item.keyPoints || []).join('\n'));
    setSumUrl(item.resourceUrl || '');
    setSumDate(item.dateLabel);
    setSumPublished(item.isPublished);
    setShowSumForm(true);
  };

  const saveSum = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const id = editSumId || createDocId('sum');
    const path = `summaries/${id}`;
    const points = sumPointsRaw
      .split('\n')
      .map((line) => line.trim().slice(0, FIELD_LIMITS.keyPointItemMax))
      .filter(Boolean)
      .slice(0, FIELD_LIMITS.keyPointsMaxCount);

    try {
      const payload = {
        title: sumTitle.trim().slice(0, FIELD_LIMITS.summaryTitleMax),
        subject: sumSubject.trim().slice(0, FIELD_LIMITS.subjectMax),
        gradeLevel: sumGrade.trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        monthLabel: sumMonth.trim().slice(0, 40),
        summaryText: sumText.trim().slice(0, FIELD_LIMITS.summaryTextMax),
        keyPoints: points,
        resourceUrl: sumUrl.trim().slice(0, FIELD_LIMITS.resourceUrlMax),
        dateLabel: (sumDate || todayIsoDate()).slice(0, FIELD_LIMITS.dateLabelMax),
        isPublished: sumPublished,
        updatedAt: serverTimestamp(),
      };
      if (editSumId) {
        await updateDoc(doc(db, 'summaries', editSumId), payload);
      } else {
        await setDoc(doc(db, 'summaries', id), {
          ...payload,
          teacherId: (scopedTeacher?.id || '').slice(0, 128),
          ownerId,
          createdAt: serverTimestamp(),
        });
      }
      setShowSumForm(false);
    } catch (err) {
      handleFirestoreError(err, editSumId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  // --- Honor handlers ---
  const openNewHonor = () => {
    setEditHonorId(null);
    setHonName('');
    setHonGrade(GRADE_LEVELS[5]);
    setHonTitle('');
    setHonTier('ماسي');
    setHonScorePercent('');
    setHonDesc('');
    setHonDate(todayIsoDate());
    setHonPublished(true);
    setShowHonorForm(true);
  };

  const openEditHonor = (item: Honor) => {
    setEditHonorId(item.id);
    setHonName(item.honoreeName);
    setHonGrade(item.gradeLevel);
    setHonTitle(item.title);
    setHonTier(item.tier || 'ماسي');
    setHonScorePercent(item.scorePercent !== undefined ? String(item.scorePercent) : '');
    setHonDesc(item.description || '');
    setHonDate(item.dateLabel);
    setHonPublished(item.isPublished);
    setShowHonorForm(true);
  };

  const saveHonor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!honName.trim() || !honTitle.trim()) return;
    setSaving(true);
    const id = editHonorId || createDocId('hon');
    const path = `honors/${id}`;
    try {
      const payload: Record<string, unknown> = {
        honoreeName: honName.trim().slice(0, FIELD_LIMITS.fullNameMax),
        gradeLevel: honGrade.trim().slice(0, FIELD_LIMITS.gradeLevelMax),
        title: honTitle.trim().slice(0, FIELD_LIMITS.titleMax),
        tier: honTier,
        description: honDesc.trim().slice(0, 600),
        dateLabel: (honDate || todayIsoDate()).slice(0, FIELD_LIMITS.dateLabelMax),
        isPublished: honPublished,
        updatedAt: serverTimestamp(),
      };
      if (honScorePercent.trim() !== '') {
        payload.scorePercent = Math.min(100, Math.max(0, Number(honScorePercent) || 0));
      }
      if (editHonorId) {
        await updateDoc(doc(db, 'honors', editHonorId), payload);
      } else {
        await setDoc(doc(db, 'honors', id), {
          ...payload,
          teacherId: (scopedTeacher?.id || '').slice(0, 128),
          ownerId,
          createdAt: serverTimestamp(),
        });
      }
      setShowHonorForm(false);
    } catch (err) {
      handleFirestoreError(err, editHonorId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  const deleteItem = async (colName: string, id: string) => {
    const path = `${colName}/${id}`;
    try {
      confirmDelete({
        label: `محتوى البوابة`,
        detail: 'ده من إعدادات السنتر، محتاج كلمة المرور الأمنية، والحذف نهائي.',
        requirePassword: true,
        onConfirm: async () => { await doc(db, colName, id); },
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      {scopedTeacher && (
        <div className="px-4 py-2.5 bg-[#FAF5EB] border border-[#9E7221]/40 rounded-xl text-xs font-semibold text-[#8A641E]">
          ملف المعلم النشط: {scopedTeacher.name} · المادة: {scopedTeacher.subject} (يتم عرض وإضافة المحتوى الخاص بمادتك فقط)
        </div>
      )}
      {!lockTabTo && (
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#F3F0EA] rounded-xl w-fit">
          {(
            [
              { id: 'announcements', label: 'حاجات تهمك (نصائح، دورات، فيديوهات)', count: visibleAnnouncements.length },
              { id: 'schedules', label: 'جدول الحصص', count: visibleSchedules.length },
              { id: 'accomplishments', label: 'ما أنجزناه', count: visibleAccomplishments.length },
              { id: 'summaries', label: 'ملخصات الدروس', count: visibleSummaries.length },
              ...(hideHonorsTab
                ? []
                : [{ id: 'honors' as const, label: 'التكريمات', count: visibleHonors.length }]),
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                currentTab === tab.id
                  ? 'bg-white text-[#0F1E2E] shadow-xs'
                  : 'text-[#4A5568] hover:text-[#0F1E2E]'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>
      )}

      {/* TAB 1: SCHEDULES */}
      {currentTab === 'schedules' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
                إضافة وتعديل الحصص
              </h2>
              <p className="text-sm text-[#4A5568]">
                حدد الصف الدراسي لكل حصة لتظهر للطالب بمجرد اختيار صفه على البوابة.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewSchedule}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة حصة</span>
            </button>
          </div>

          {prepNotice && (
            <div className="p-3 rounded-xl bg-[#ECFDF5] border border-[#10B981]/30 flex items-center justify-between gap-2 text-xs text-[#065F46]">
              <span className="font-semibold">{prepNotice}</span>
              <button
                type="button"
                onClick={() => setPrepNotice(null)}
                className="cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {showScheduleForm && (
            <form
              onSubmit={saveSchedule}
              className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[#E5E0D5]">
                <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                  {editScheduleId ? 'تعديل الحصة' : 'إضافة حصة جديدة'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowScheduleForm(false)}
                  className="text-[#64748B] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  value={schTitle}
                  onChange={(e) => setSchTitle(e.target.value)}
                  placeholder="اسم المادة / عنوان الحصة *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <select
                  value={schGrade}
                  onChange={(e) => setSchGrade(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="الكل">جميع الصفوف</option>
                  {GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={schGroup}
                  onChange={(e) => setSchGroup(e.target.value)}
                  placeholder="المجموعة *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <select
                  value={schDay}
                  onChange={(e) => setSchDay(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  {DAYS_OF_WEEK.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={schTime}
                  onChange={(e) => setSchTime(e.target.value)}
                  placeholder="التوقيت (مثال: 04:00 م - 06:00 م) *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <input
                  type="text"
                  required
                  value={schLocation}
                  onChange={(e) => setSchLocation(e.target.value)}
                  placeholder="القاعة أو رابط الأونلاين *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <input
                  type="text"
                  required
                  value={schInstructor}
                  onChange={(e) => setSchInstructor(e.target.value)}
                  readOnly={Boolean(scopedTeacher)}
                  disabled={Boolean(scopedTeacher)}
                  placeholder="اسم المعلم *"
                  className={`px-3.5 py-2 border border-[#D8D1C4] rounded-lg text-sm ${
                    scopedTeacher ? 'bg-[#F3F0EA] text-[#64748B] cursor-not-allowed' : 'bg-[#FAF8F5]'
                  }`}
                />
                <input
                  type="text"
                  value={schNotes}
                  onChange={(e) => setSchNotes(e.target.value)}
                  placeholder="ملاحظات للطلاب (اختياري)"
                  className="md:col-span-2 px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={schActive}
                    onChange={(e) => setSchActive(e.target.checked)}
                    className="accent-[#9E7221] w-4 h-4"
                  />
                  <span>حصة نشطة (تظهر في جدول الطلاب)</span>
                </label>

                {!editScheduleId && (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#0B3B32] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={schAutoPrep}
                        onChange={(e) => setSchAutoPrep(e.target.checked)}
                        className="accent-[#0B3B32] w-4 h-4"
                      />
                      <span>إنشاء مهمة تحضير/تجهيز تلقائياً:</span>
                    </label>
                    {schAutoPrep && (
                      <select
                        value={schSessionKind}
                        onChange={(e) =>
                          setSchSessionKind(e.target.value as SessionAssessmentType)
                        }
                        className="px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
                      >
                        {SESSION_ASSESSMENT_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowScheduleForm(false)}
                  className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ الحصة'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
            {visibleSchedules.length === 0 ? (
              <div className="p-12 text-center">
                <Calendar className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
                <p className="text-sm text-[#64748B]">لم تتم إضافة أي حصص بعد.</p>
              </div>
            ) : (
              <table className="w-full text-right">
                <thead>
                  <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                    <th className="py-3 px-4">اليوم والتوقيت</th>
                    <th className="py-3 px-4">الحصة والصف</th>
                    <th className="py-3 px-4">المعلم والمكان</th>
                    <th className="py-3 px-4">الحالة</th>
                    <th className="py-3 px-4">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E0D5] text-sm">
                  {visibleSchedules.map((s) => (
                    <tr key={s.id} className="hover:bg-[#FAF8F5]">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#0F1E2E]">{s.dayOfWeek}</div>
                        <div className="text-xs font-mono text-[#64748B] tabular-nums">
                          {s.timeSlot}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#0F1E2E]">{s.title}</div>
                        <div className="text-xs text-[#64748B]">
                          {s.gradeLevel || 'جميع الصفوف'} · {s.groupName}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#334155]">
                        <div>{s.instructor}</div>
                        <div className="text-[#8A641E]">{s.location}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold">
                        {s.isActive ? (
                          <span className="text-[#0D6E52]">نشطة</span>
                        ) : (
                          <span className="text-[#64748B]">مخفية</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditSchedule(s)}
                            className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteItem('schedules', s.id)}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ACCOMPLISHMENTS */}
      {currentTab === 'accomplishments' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">ما أنجزناه</h2>
              <p className="text-sm text-[#4A5568]">
                سجل الإنجازات والوحدات المكتملة لكل صف دراسي.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewAcc}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة إنجاز جديد</span>
            </button>
          </div>

          {showAccForm && (
            <form
              onSubmit={saveAcc}
              className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[#E5E0D5]">
                <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                  {editAccId ? 'تعديل الإنجاز' : 'إضافة إنجاز جديد'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAccForm(false)}
                  className="text-[#64748B] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                <input
                  type="text"
                  required
                  value={accTitle}
                  onChange={(e) => setAccTitle(e.target.value)}
                  placeholder="عنوان الإنجاز *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <select
                  value={accGrade}
                  onChange={(e) => setAccGrade(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="الكل">جميع الصفوف</option>
                  {GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <select
                  value={accMonth}
                  onChange={(e) => setAccMonth(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="">الشهر (تلقائي من التاريخ)</option>
                  {ACADEMIC_MONTH_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      شهر {m}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={accTrack}
                  onChange={(e) => setAccTrack(e.target.value)}
                  placeholder="المادة / المسار *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <input
                  type="date"
                  required
                  value={accDate}
                  onChange={(e) => setAccDate(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  نسبة الإتمام: <span className="font-mono tabular-nums">{accProgress}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={accProgress}
                  onChange={(e) => setAccProgress(Number(e.target.value))}
                  className="w-full accent-[#0D6E52]"
                />
              </div>
              <textarea
                rows={3}
                required
                value={accDesc}
                onChange={(e) => setAccDesc(e.target.value)}
                placeholder="تفاصيل ما تم شرحه وحله مع الطلاب..."
                className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
              <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={accPublished}
                  onChange={(e) => setAccPublished(e.target.checked)}
                  className="accent-[#9E7221] w-4 h-4"
                />
                <span>منشور في بوابة الطالب</span>
              </label>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAccForm(false)}
                  className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ الإنجاز'}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleAccomplishments.length === 0 ? (
              <div className="md:col-span-2 bg-white border border-[#E5E0D5] rounded-xl p-12 text-center">
                <CheckCircle2 className="w-9 h-9 text-[#0D6E52] mx-auto mb-3" />
                <p className="text-sm text-[#64748B]">لم تُضف إنجازات بعد.</p>
              </div>
            ) : (
              visibleAccomplishments.map((item) => (
                <div
                  key={item.id}
                  className="bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex justify-between text-xs text-[#64748B] mb-2">
                      <span>
                        {item.subjectOrTrack} · {item.gradeLevel || 'جميع الصفوف'} ·{' '}
                        <span className="font-mono">{item.dateLabel}</span>
                      </span>
                      <span className="font-mono font-bold text-[#0D6E52] tabular-nums">
                        {item.progressPercent}%
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#0F1E2E]">{item.title}</h3>
                    <p className="mt-1.5 text-sm text-[#4A5568]">{item.description}</p>
                  </div>
                  <div className="flex justify-between items-center pt-3 border-t border-[#E5E0D5]">
                    <span className="text-xs font-semibold text-[#4A5568]">
                      {item.isPublished ? 'منشور للطلاب' : 'مسودة مخفية'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditAcc(item)}
                        className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteItem('accomplishments', item.id)}
                        className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ANNOUNCEMENTS ("حاجات تهمك") */}
      {currentTab === 'announcements' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
                حاجات تهمك (نصائح، دورات، فيديوهات وحملات توعية)
              </h2>
              <p className="text-sm text-[#4A5568]">
                انشر نصائح مذاكرة، فيديوهات توعوية، أو دورات وحملات مفيدة للطلاب وأولياء الأمور مباشرة على الشاشة الرئيسية.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewAnn}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              <Plus className="w-4 h-4" />
              <span>نشر في «حاجات تهمك»</span>
            </button>
          </div>

          {showAnnForm && (
            <form
              onSubmit={saveAnn}
              className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[#E5E0D5]">
                <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                  {editAnnId ? 'تعديل المنشور' : 'إضافة نصيحة أو دورة أو فيديو توعوي'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAnnForm(false)}
                  className="text-[#64748B] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                <input
                  type="text"
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="العنوان *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <select
                  value={annGrade}
                  onChange={(e) => setAnnGrade(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="الكل">عام لجميع الصفوف</option>
                  {GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <select
                  value={annCategory}
                  onChange={(e) => setAnnCategory(e.target.value as AnnouncementCategory)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  {ANNOUNCEMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={annMonth}
                  onChange={(e) => setAnnMonth(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="">الشهر (تلقائي من التاريخ)</option>
                  {ACADEMIC_MONTH_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      شهر {m}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  required
                  value={annDate}
                  onChange={(e) => setAnnDate(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                />
              </div>
              <textarea
                rows={4}
                required
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="النصيحة أو تفاصيل الدورة أو الحملة التوعوية..."
                className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  رابط فيديو يوتيوب أو رابط مفيد (اختياري — لو رابط يوتيوب سيظهر مشغل فيديو مباشرة)
                </label>
                <input
                  type="url"
                  maxLength={500}
                  value={annMediaUrl}
                  onChange={(e) => setAnnMediaUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  dir="ltr"
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                />
              </div>
              <div className="flex flex-wrap gap-6">
                <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={annPinned}
                    onChange={(e) => setAnnPinned(e.target.checked)}
                    className="accent-[#9E7221] w-4 h-4"
                  />
                  <span>تثبيت في أعلى القائمة</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={annPublished}
                    onChange={(e) => setAnnPublished(e.target.checked)}
                    className="accent-[#9E7221] w-4 h-4"
                  />
                  <span>منشور للجمهور</span>
                </label>
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAnnForm(false)}
                  className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {saving ? 'جاري النشر...' : 'حفظ ونشر'}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleAnnouncements.length === 0 ? (
              <div className="md:col-span-2 bg-white border border-[#E5E0D5] rounded-xl p-12 text-center">
                <Megaphone className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
                <p className="text-sm text-[#64748B]">
                  لم تُنشر أي نصائح أو فيديوهات أو حملات في «حاجات تهمك» بعد.
                </p>
              </div>
            ) : (
              visibleAnnouncements.map((a) => (
                <div
                  key={a.id}
                  className="bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex justify-between text-xs text-[#64748B] mb-2">
                      <span>
                        {a.category} · {a.gradeLevel || 'عام'} ·{' '}
                        <span className="font-mono">{a.dateLabel}</span>
                      </span>
                      {a.isPinned && <span className="text-[#8A641E] font-semibold">مثبت</span>}
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#0F1E2E]">{a.title}</h3>
                    <p className="mt-1.5 text-sm text-[#4A5568] whitespace-pre-line">{a.body}</p>
                    {a.mediaUrl && (
                      <a
                        href={a.mediaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B3B32] hover:underline"
                      >
                        <Video className="w-3.5 h-3.5 text-[#9E7221]" />
                        <span>رابط فيديو / محتوى مرفق</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <div className="flex justify-between items-center pt-3 border-t border-[#E5E0D5]">
                    <span className="text-xs font-semibold text-[#4A5568]">
                      {a.isPublished ? 'منشور' : 'مسودة'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditAnn(a)}
                        className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteItem('announcements', a.id)}
                        className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: LESSON SUMMARIES */}
      {currentTab === 'summaries' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">ملخصات الدروس</h2>
              <p className="text-sm text-[#4A5568]">
                ارفع ملخص الدرس وأهم النقاط المركزة حسب الصف الدراسي.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewSum}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              <Plus className="w-4 h-4" />
              <span>رفع ملخص درس</span>
            </button>
          </div>

          {showSumForm && (
            <form
              onSubmit={saveSum}
              className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[#E5E0D5]">
                <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                  {editSumId ? 'تعديل ملخص الدرس' : 'رفع ملخص درس جديد'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowSumForm(false)}
                  className="text-[#64748B] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                <input
                  type="text"
                  required
                  value={sumTitle}
                  onChange={(e) => setSumTitle(e.target.value)}
                  placeholder="عنوان الدرس *"
                  className="lg:col-span-2 px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <input
                  type="text"
                  required
                  value={sumSubject}
                  onChange={(e) => setSumSubject(e.target.value)}
                  placeholder="المادة *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <select
                  value={sumGrade}
                  onChange={(e) => setSumGrade(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  {GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                  <option value="الكل">جميع الصفوف</option>
                </select>
                <select
                  value={sumMonth}
                  onChange={(e) => setSumMonth(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="">الشهر (تلقائي من التاريخ)</option>
                  {ACADEMIC_MONTH_OPTIONS.map((m) => (
                    <option key={m} value={m}>
                      شهر {m}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={5}
                required
                value={sumText}
                onChange={(e) => setSumText(e.target.value)}
                placeholder="اكتب ملخص الدرس والشرح المبسط..."
                className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                  أهم النقاط المركزة (كل نقطة في سطر منفصل - بحد أقصى 10 نقاط)
                </label>
                <textarea
                  rows={3}
                  value={sumPointsRaw}
                  onChange={(e) => setSumPointsRaw(e.target.value)}
                  placeholder={'القانون الأول...\nتطبيق عملي...\nملاحظة امتحانية...'}
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <input
                  type="url"
                  value={sumUrl}
                  onChange={(e) => setSumUrl(e.target.value)}
                  placeholder="رابط ملف PDF أو مذكرة إضافية (اختياري)"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <input
                  type="date"
                  required
                  value={sumDate}
                  onChange={(e) => setSumDate(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={sumPublished}
                  onChange={(e) => setSumPublished(e.target.checked)}
                  className="accent-[#9E7221] w-4 h-4"
                />
                <span>منشور للطلاب</span>
              </label>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSumForm(false)}
                  className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ الملخص'}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {visibleSummaries.length === 0 ? (
              <div className="bg-white border border-[#E5E0D5] rounded-xl p-12 text-center">
                <BookOpen className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
                <p className="text-sm text-[#64748B]">لم تُرفع ملخصات دروس بعد.</p>
              </div>
            ) : (
              visibleSummaries.map((s) => (
                <div
                  key={s.id}
                  className="bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-xs text-[#64748B] mb-1">
                      {s.subject} · {s.gradeLevel} ·{' '}
                      <span className="font-mono">{s.dateLabel}</span> ·{' '}
                      <span className="font-semibold text-[#0D6E52]">
                        {s.isPublished ? 'منشور' : 'مسودة'}
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#0F1E2E]">{s.title}</h3>
                    <p className="text-xs text-[#4A5568] mt-1 line-clamp-2">{s.summaryText}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditSum(s)}
                      className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteItem('summaries', s.id)}
                      className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 5: HONORS (التكريمات الخاصة بكل معلم) */}
      {currentTab === 'honors' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
                {scopedTeacher
                  ? `تكريمات ولوحة شرف طلاب ${scopedTeacher.name}`
                  : 'التكريمات ولوحة الشرف العامة'}
              </h2>
              <p className="text-sm text-[#4A5568]">
                {scopedTeacher
                  ? `كرم المتفوقين من طلاب مادة ${scopedTeacher.subject}؛ تظهر التكريمات الخاصة بك باسمك في لوحة الشرف وبطاقة المادة.`
                  : 'تظهر هذه التكريمات للجميع في بوابة نيو أكاديمي بصرف النظر عن الصف المختار.'}
              </p>
            </div>
            <button
              type="button"
              onClick={openNewHonor}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة تكريم جديد</span>
            </button>
          </div>

          {showHonorForm && (
            <form
              onSubmit={saveHonor}
              className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[#E5E0D5]">
                <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                  {editHonorId ? 'تعديل التكريم' : 'إضافة طالب للوحة الشرف والتكريمات'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowHonorForm(false)}
                  className="text-[#64748B] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  value={honName}
                  onChange={(e) => setHonName(e.target.value)}
                  placeholder="اسم الطالب المكرم *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <select
                  value={honGrade}
                  onChange={(e) => setHonGrade(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  {GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={honTitle}
                  onChange={(e) => setHonTitle(e.target.value)}
                  placeholder="سبب التكريم (مثال: المركز الأول - امتحان الشامل) *"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
                <select
                  value={honTier}
                  onChange={(e) => setHonTier(e.target.value as HonorTier)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold"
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
                  value={honScorePercent}
                  onChange={(e) => setHonScorePercent(e.target.value)}
                  placeholder="النسبة المئوية % (اختياري، مثال: 98)"
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
                />
                <input
                  type="date"
                  required
                  value={honDate}
                  onChange={(e) => setHonDate(e.target.value)}
                  className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                />
              </div>
              <textarea
                rows={2}
                value={honDesc}
                onChange={(e) => setHonDesc(e.target.value)}
                placeholder="كلمة تشجيعية أو تفاصيل التكريم (اختياري)..."
                className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
              <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={honPublished}
                  onChange={(e) => setHonPublished(e.target.checked)}
                  className="accent-[#9E7221] w-4 h-4"
                />
                <span>منشور في لوحة الشرف للجميع</span>
              </label>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowHonorForm(false)}
                  className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ التكريم'}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleHonors.length === 0 ? (
              <div className="md:col-span-2 bg-white border border-[#E5E0D5] rounded-xl p-12 text-center">
                <Award className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
                <p className="text-sm text-[#64748B]">لم تُضف تكريمات بعد.</p>
              </div>
            ) : (
              visibleHonors.map((h) => (
                <div
                  key={h.id}
                  className="bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex justify-between text-xs text-[#64748B] mb-2">
                      <span>
                        {h.gradeLevel} · <span className="font-mono">{h.dateLabel}</span>
                        {h.tier && (
                          <>
                            {' · '}
                            <span className="font-bold text-[#8A641E]">
                              الفئة {h.tier === 'ماسي' ? 'الماسية' : h.tier === 'ذهبي' ? 'الذهبية' : 'الفضية'}
                            </span>
                          </>
                        )}
                      </span>
                      <span className="font-semibold text-[#0D6E52] tabular-nums">
                        {h.scorePercent !== undefined ? `${h.scorePercent}% · ` : ''}
                        {h.isPublished ? 'منشور للجميع' : 'مسودة'}
                      </span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                      {h.honoreeName}
                    </h3>
                    <p className="text-sm font-semibold text-[#8A641E] mt-0.5">{h.title}</p>
                    {h.description && <p className="mt-1.5 text-sm text-[#4A5568]">{h.description}</p>}
                  </div>
                  <div className="flex justify-end items-center gap-1.5 pt-3 border-t border-[#E5E0D5]">
                    <button
                      type="button"
                      onClick={() => openEditHonor(h)}
                      className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteItem('honors', h.id)}
                      className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
