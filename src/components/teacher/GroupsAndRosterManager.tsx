import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, getDoc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import {
  Edit3,
  History,
  Layers,
  Link2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  createDocId,
  DAYS_OF_WEEK,
  DEFAULT_TEACHER_PROFILES,
  FIELD_LIMITS,
  GRADE_LEVELS,
  type AuditLogEntry,
  type ClassGroup,
  type EnrollmentLinkStatus,
  type Student,
  type StudentTeacherLink,
  type TeacherProfile,
} from '../../types';
import { attachAuditToBatch, recordAuditLog, type AuditActorContext } from '../../utils/auditLog';
import type { ScopedTeacherContext } from './TeachersRosterManager';

interface GroupsAndRosterManagerProps {
  groups: ClassGroup[];
  links: StudentTeacherLink[];
  students: Student[];
  teacherProfiles: TeacherProfile[];
  scopedTeacher?: ScopedTeacherContext | null;
  isCenterAdmin: boolean;
  auditLogs: AuditLogEntry[];
  auditActor?: AuditActorContext;
  ownerId: string;
}

const LINK_STATUSES: EnrollmentLinkStatus[] = ['نشط', 'مؤجل', 'منسحب'];

export const GroupsAndRosterManager: React.FC<GroupsAndRosterManagerProps> = ({
  groups,
  links,
  students,
  teacherProfiles = DEFAULT_TEACHER_PROFILES,
  scopedTeacher = null,
  isCenterAdmin,
  auditLogs,
  auditActor,
  ownerId,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'groups' | 'links' | 'audit'>('groups');
  const [search, setSearch] = useState('');

  // Group form state
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [grpTeacherId, setGrpTeacherId] = useState<string>(
    scopedTeacher?.id || teacherProfiles[0]?.id || ''
  );
  const [grpTitle, setGrpTitle] = useState('');
  const [grpGrade, setGrpGrade] = useState<string>(GRADE_LEVELS[5]);
  const [grpDay, setGrpDay] = useState<string>('السبت');
  const [grpTime, setGrpTime] = useState('');
  const [grpLocation, setGrpLocation] = useState('');
  const [grpNotes, setGrpNotes] = useState('');
  const [grpActive, setGrpActive] = useState(true);
  const [savingGroup, setSavingGroup] = useState(false);

  // Student-Teacher link form state
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [linkStudentId, setLinkStudentId] = useState('');
  const [linkTeacherId, setLinkTeacherId] = useState(
    scopedTeacher?.id || teacherProfiles[0]?.id || ''
  );
  const [linkGroupId, setLinkGroupId] = useState('');
  const [linkStatus, setLinkStatus] = useState<EnrollmentLinkStatus>('نشط');
  const [savingLink, setSavingLink] = useState(false);

  const visibleGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter((g) => {
      if (scopedTeacher && g.teacherId !== scopedTeacher.id) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.teacherName.toLowerCase().includes(q) ||
        g.subject.toLowerCase().includes(q) ||
        g.gradeLevel.toLowerCase().includes(q)
      );
    });
  }, [groups, scopedTeacher, search]);

  const visibleLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return links.filter((l) => {
      if (scopedTeacher && l.teacherId !== scopedTeacher.id) return false;
      if (!q) return true;
      return (
        l.studentName.toLowerCase().includes(q) ||
        l.teacherName.toLowerCase().includes(q) ||
        l.subject.toLowerCase().includes(q) ||
        (l.groupName || '').toLowerCase().includes(q)
      );
    });
  }, [links, scopedTeacher, search]);

  const openNewGroup = () => {
    setEditingGroupId(null);
    setGrpTeacherId(scopedTeacher?.id || teacherProfiles[0]?.id || '');
    setGrpTitle('');
    setGrpGrade(GRADE_LEVELS[5]);
    setGrpDay('السبت');
    setGrpTime('');
    setGrpLocation('');
    setGrpNotes('');
    setGrpActive(true);
    setShowGroupForm(true);
  };

  const openEditGroup = (g: ClassGroup) => {
    setEditingGroupId(g.id);
    setGrpTeacherId(g.teacherId);
    setGrpTitle(g.title);
    setGrpGrade(g.gradeLevel);
    setGrpDay(g.dayOfWeek);
    setGrpTime(g.timeSlot);
    setGrpLocation(g.location);
    setGrpNotes(g.notes || '');
    setGrpActive(g.isActive);
    setShowGroupForm(true);
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedTeacherId = (scopedTeacher?.id || grpTeacherId).trim();
    const prof = teacherProfiles.find((t) => t.id === resolvedTeacherId);
    if (!resolvedTeacherId || !grpTitle.trim() || !grpTime.trim() || !grpLocation.trim()) return;

    setSavingGroup(true);
    const id = editingGroupId || createDocId('grp');
    const path = `groups_or_classes/${id}`;

    try {
      const payload = {
        teacherId: resolvedTeacherId.slice(0, 128),
        teacherName: (prof?.name || scopedTeacher?.name || 'المعلم').slice(0, FIELD_LIMITS.fullNameMax),
        subject: (prof?.subject || scopedTeacher?.subject || 'عام').slice(0, FIELD_LIMITS.subjectMax),
        title: grpTitle.trim().slice(0, FIELD_LIMITS.groupNameMax),
        gradeLevel: grpGrade.slice(0, FIELD_LIMITS.gradeLevelMax),
        dayOfWeek: grpDay.slice(0, FIELD_LIMITS.dayOfWeekMax),
        timeSlot: grpTime.trim().slice(0, FIELD_LIMITS.timeSlotMax),
        location: grpLocation.trim().slice(0, FIELD_LIMITS.locationMax),
        notes: grpNotes.trim().slice(0, FIELD_LIMITS.notesMax),
        isActive: grpActive,
        updatedAt: serverTimestamp(),
      };

      const scheduleMirrorId = `sch_grp_${id}`.slice(0, 128);
      const schedulePayload = {
        title: `${payload.subject} — ${payload.title}`.slice(0, FIELD_LIMITS.recordTitleMax),
        gradeLevel: payload.gradeLevel,
        groupName: payload.title,
        dayOfWeek: payload.dayOfWeek,
        timeSlot: payload.timeSlot,
        location: payload.location,
        instructor: payload.teacherName,
        notes: payload.notes,
        isActive: payload.isActive,
        groupId: id,
        updatedAt: serverTimestamp(),
      };

      const batch = writeBatch(db);
      if (editingGroupId) {
        batch.update(doc(db, 'groups_or_classes', id), payload);
        const mirrorRef = doc(db, 'schedules', scheduleMirrorId);
        const mirrorSnap = await getDoc(mirrorRef);
        if (mirrorSnap.exists()) {
          batch.update(mirrorRef, schedulePayload);
        } else {
          batch.set(mirrorRef, {
            ...schedulePayload,
            teacherId: payload.teacherId,
            ownerId,
            createdAt: serverTimestamp(),
          });
        }
      } else {
        batch.set(doc(db, 'groups_or_classes', id), {
          ...payload,
          ownerId,
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'schedules', scheduleMirrorId), {
          ...schedulePayload,
          teacherId: payload.teacherId,
          ownerId,
          createdAt: serverTimestamp(),
        });
      }

      attachAuditToBatch(batch, auditActor, {
        action: 'group_save',
        targetType: 'class_group',
        targetId: id,
        targetName: grpTitle.trim(),
        teacherId: resolvedTeacherId,
        summary: `${editingGroupId ? 'تحديث' : 'إنشاء'} مجموعة ${grpTitle.trim()} (${grpGrade})`,
      });

      await batch.commit();
      setShowGroupForm(false);
    } catch (err) {
      handleFirestoreError(err, editingGroupId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSavingGroup(false);
    }
  };

  const handleDeleteGroup = async (g: ClassGroup) => {
    const path = `groups_or_classes/${g.id}`;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'groups_or_classes', g.id));
      batch.delete(doc(db, 'schedules', `sch_grp_${g.id}`.slice(0, 128)));
      attachAuditToBatch(batch, auditActor, {
        action: 'group_save',
        targetType: 'class_group',
        targetId: g.id,
        targetName: g.title,
        teacherId: g.teacherId,
        summary: `حذف المجموعة ${g.title}`,
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const openNewLink = () => {
    const defaultTeacher = scopedTeacher?.id || teacherProfiles[0]?.id || '';
    setLinkStudentId(students[0]?.id || '');
    setLinkTeacherId(defaultTeacher);
    setLinkGroupId('');
    setLinkStatus('نشط');
    setShowLinkForm(true);
  };

  const availableGroupsForLinkTeacher = useMemo(() => {
    const tId = scopedTeacher?.id || linkTeacherId;
    return groups.filter((g) => g.teacherId === tId && g.isActive);
  }, [groups, linkTeacherId, scopedTeacher]);

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const student = students.find((s) => s.id === linkStudentId);
    const resolvedTeacherId = (scopedTeacher?.id || linkTeacherId).trim();
    const prof = teacherProfiles.find((t) => t.id === resolvedTeacherId);
    const groupObj = groups.find((g) => g.id === linkGroupId);
    if (!student || !resolvedTeacherId) return;

    setSavingLink(true);
    const id = createDocId('stl');
    const path = `student_teacher/${id}`;

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'student_teacher', id), {
        studentId: student.id,
        studentName: student.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        teacherId: resolvedTeacherId.slice(0, 128),
        teacherName: (prof?.name || scopedTeacher?.name || 'المعلم').slice(0, FIELD_LIMITS.fullNameMax),
        subject: (prof?.subject || scopedTeacher?.subject || 'مادة').slice(0, FIELD_LIMITS.subjectMax),
        groupId: groupObj ? groupObj.id : '',
        groupName: groupObj ? groupObj.title.slice(0, FIELD_LIMITS.groupNameMax) : student.groupName,
        status: linkStatus,
        assignedBy: ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const currentAssigned = Array.isArray(student.assignedTeacherIds)
        ? student.assignedTeacherIds
        : student.teacherId
        ? [student.teacherId]
        : [];
      const nextAssigned = Array.from(new Set([...currentAssigned, resolvedTeacherId])).slice(0, 20);

      if (linkStatus === 'نشط') {
        const studentUpdate: Record<string, unknown> = {
          assignedTeacherIds: nextAssigned,
          updatedAt: serverTimestamp(),
        };
        if (!student.teacherId) {
          studentUpdate.teacherId = resolvedTeacherId;
        }
        if (groupObj) {
          studentUpdate.primaryGroupId = groupObj.id;
          studentUpdate.groupName = groupObj.title.slice(0, FIELD_LIMITS.groupNameMax);
        }
        batch.update(doc(db, 'students', student.id), studentUpdate);
      }

      attachAuditToBatch(batch, auditActor, {
        action: 'enrollment_link',
        targetType: 'student_teacher',
        targetId: id,
        targetName: student.fullName,
        teacherId: resolvedTeacherId,
        summary: `ربط الطالب ${student.fullName} بملف ${prof?.name || scopedTeacher?.name || resolvedTeacherId}${
          groupObj ? ` (${groupObj.title})` : ''
        }`,
      });

      await batch.commit();
      setShowLinkForm(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setSavingLink(false);
    }
  };

  const handleUpdateLinkStatus = async (link: StudentTeacherLink, nextStatus: EnrollmentLinkStatus) => {
    const path = `student_teacher/${link.id}`;
    try {
      await updateDoc(doc(db, 'student_teacher', link.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog(auditActor, {
        action: 'enrollment_link',
        targetType: 'student_teacher',
        targetId: link.id,
        targetName: link.studentName,
        teacherId: link.teacherId,
        summary: `تغيير حالة ارتباط ${link.studentName} إلى ${nextStatus}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDeleteLink = async (link: StudentTeacherLink) => {
    const path = `student_teacher/${link.id}`;
    try {
      await deleteDoc(doc(db, 'student_teacher', link.id));
      await recordAuditLog(auditActor, {
        action: 'enrollment_link',
        targetType: 'student_teacher',
        targetId: link.id,
        targetName: link.studentName,
        teacherId: link.teacherId,
        summary: `إزالة ربط الطالب ${link.studentName} من ${link.teacherName}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            {scopedTeacher
              ? `مجموعات ${scopedTeacher.name} وسجل الرقابة`
              : 'المجموعات والربط بالمعلمين وسجل الرقابة'}
          </h2>
          <p className="text-sm text-[#4A5568]">
            {scopedTeacher
              ? 'إدارة مجموعاتك الدراسية وطلابك المرتبطين بمادتك فقط مع توثيق كل تعديل.'
              : 'تنظيم المجموعات الدراسية لكل معلم وربط الطالب بأكثر من معلم داخل السنتر بأمان كامل.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSubTab === 'groups' && (
            <button
              type="button"
              onClick={openNewGroup}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إنشاء مجموعة جديدة</span>
            </button>
          )}
          {activeSubTab === 'links' && isCenterAdmin && (
            <button
              type="button"
              onClick={openNewLink}
              disabled={students.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Link2 className="w-4 h-4" />
              <span>ربط طالب بمعلم / مجموعة</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation & search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#F3F0EA] rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setActiveSubTab('groups')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
              activeSubTab === 'groups' ? 'bg-white text-[#0B3B32] shadow-xs' : 'text-[#4A5568]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>المجموعات ({visibleGroups.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('links')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
              activeSubTab === 'links' ? 'bg-white text-[#0B3B32] shadow-xs' : 'text-[#4A5568]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>ربط الطلاب بالمعلمين ({visibleLinks.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('audit')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
              activeSubTab === 'audit' ? 'bg-white text-[#0B3B32] shadow-xs' : 'text-[#4A5568]'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>سجل الرقابة ({auditLogs.length})</span>
          </button>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#64748B] absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث في المجموعات أو الطلاب..."
            className="w-full pr-10 pl-4 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm"
          />
        </div>
      </div>

      {/* Group Create/Edit Form */}
      {showGroupForm && activeSubTab === 'groups' && (
        <form
          onSubmit={handleSaveGroup}
          className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              {editingGroupId ? 'تعديل بيانات المجموعة' : 'إضافة مجموعة دراسية جديدة'}
            </h3>
            <button
              type="button"
              onClick={() => setShowGroupForm(false)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">المعلم *</label>
              <select
                value={scopedTeacher?.id || grpTeacherId}
                disabled={Boolean(scopedTeacher)}
                onChange={(e) => setGrpTeacherId(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold disabled:opacity-75"
              >
                {teacherProfiles.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.name} — {tp.subject}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">اسم المجموعة *</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.groupNameMax}
                value={grpTitle}
                onChange={(e) => setGrpTitle(e.target.value)}
                placeholder="مثال: مجموعة النخبة - السبت"
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">الصف الدراسي *</label>
              <select
                value={grpGrade}
                onChange={(e) => setGrpGrade(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">اليوم الأساسي *</label>
              <select
                value={grpDay}
                onChange={(e) => setGrpDay(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {DAYS_OF_WEEK.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">التوقيت *</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.timeSlotMax}
                value={grpTime}
                onChange={(e) => setGrpTime(e.target.value)}
                placeholder="04:00 م - 06:00 م"
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">القاعة / المكان *</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.locationMax}
                value={grpLocation}
                onChange={(e) => setGrpLocation(e.target.value)}
                placeholder="قاعة نيو أكاديمي (1)"
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-[#334155] mb-1">ملاحظات</label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.notesMax}
                value={grpNotes}
                onChange={(e) => setGrpNotes(e.target.value)}
                placeholder="اختياري..."
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E5E0D5]">
            <label className="inline-flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
              <input
                type="checkbox"
                checked={grpActive}
                onChange={(e) => setGrpActive(e.target.checked)}
                className="accent-[#0D6E52] w-4 h-4"
              />
              <span>مجموعة نشطة متاحة للحصص</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowGroupForm(false)}
                className="px-4 py-2 border border-[#D8D1C4] text-xs rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingGroup}
                className="px-5 py-2 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                {savingGroup ? 'جاري الحفظ...' : 'حفظ المجموعة'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Student-Teacher Link Form (Center Admin) */}
      {showLinkForm && activeSubTab === 'links' && isCenterAdmin && (
        <form
          onSubmit={handleSaveLink}
          className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              ربط طالب بمعلم ومجموعة دراسية
            </h3>
            <button
              type="button"
              onClick={() => setShowLinkForm(false)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">الطالب *</label>
              <select
                required
                value={linkStudentId}
                onChange={(e) => setLinkStudentId(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.gradeLevel})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">المعلم والمادة *</label>
              <select
                required
                value={scopedTeacher?.id || linkTeacherId}
                disabled={Boolean(scopedTeacher)}
                onChange={(e) => {
                  setLinkTeacherId(e.target.value);
                  setLinkGroupId('');
                }}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold"
              >
                {teacherProfiles.map((tp) => (
                  <option key={tp.id} value={tp.id}>
                    {tp.name} — {tp.subject}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">المجموعة (اختياري)</label>
              <select
                value={linkGroupId}
                onChange={(e) => setLinkGroupId(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                <option value="">حسب المجموعة الحالية للطالب</option>
                {availableGroupsForLinkTeacher.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title} ({g.gradeLevel})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">حالة الارتباط *</label>
              <select
                value={linkStatus}
                onChange={(e) => setLinkStatus(e.target.value as EnrollmentLinkStatus)}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {LINK_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E0D5]">
            <button
              type="button"
              onClick={() => setShowLinkForm(false)}
              className="px-4 py-2 border border-[#D8D1C4] text-xs rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingLink}
              className="px-5 py-2 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              {savingLink ? 'جاري الربط...' : 'اعتماد الربط'}
            </button>
          </div>
        </form>
      )}

      {/* Tab 1: Groups List */}
      {activeSubTab === 'groups' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleGroups.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 bg-white border border-[#E5E0D5] rounded-xl p-10 text-center">
              <Layers className="w-8 h-8 text-[#9E7221] mx-auto mb-2" />
              <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                لا توجد مجموعات مسجلة بعد
              </h3>
              <p className="text-xs text-[#64748B] mt-1">
                أنشئ المجموعات الدراسية لكل معلم لتظهر تلقائياً عند تسجيل الحصص وربط الطلاب.
              </p>
            </div>
          ) : (
            visibleGroups.map((g) => {
              const memberCount = links.filter(
                (l) => l.groupId === g.id && l.status === 'نشط'
              ).length;
              return (
                <div
                  key={g.id}
                  className="bg-white border border-[#E5E0D5] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#64748B]">
                      <span className="font-semibold text-[#8A641E]">{g.subject}</span>
                      <span className="font-mono tabular-nums">{g.gradeLevel}</span>
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#0F1E2E]">{g.title}</h3>
                    <p className="text-xs text-[#4A5568]">
                      {g.teacherName} · {g.dayOfWeek} ({g.timeSlot})
                    </p>
                    <p className="text-xs text-[#0D6E52] font-medium">
                      {g.location} ·{' '}
                      <span className="font-mono tabular-nums">{memberCount}</span> طالب مربوط
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#E5E0D5] flex items-center justify-between text-xs">
                    <span className={g.isActive ? 'text-[#0D6E52] font-semibold' : 'text-[#64748B]'}>
                      {g.isActive ? 'نشطة' : 'متوقفة'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditGroup(g)}
                        className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                        title="تعديل"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGroup(g)}
                        className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                        title="حذف"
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
      )}

      {/* Tab 2: Student-Teacher Links */}
      {activeSubTab === 'links' && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
          {visibleLinks.length === 0 ? (
            <div className="p-10 text-center">
              <Users className="w-8 h-8 text-[#9E7221] mx-auto mb-2" />
              <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                لا توجد ارتباطات مسجلة في هذا النطاق
              </h3>
              <p className="text-xs text-[#64748B] mt-1">
                يمكن لمشرف السنتر ربط كل طالب بالمعلمين والمجموعات التي يدرس بها هنا أو عند تسجيله.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead>
                  <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                    <th className="py-3 px-4">الطالب</th>
                    <th className="py-3 px-4">المعلم</th>
                    <th className="py-3 px-4">المادة</th>
                    <th className="py-3 px-4">المجموعة</th>
                    <th className="py-3 px-4">الحالة</th>
                    {isCenterAdmin && <th className="py-3 px-4">إجراءات</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E0D5]">
                  {visibleLinks.map((lnk) => (
                    <tr key={lnk.id} className="hover:bg-[#FAF8F5]">
                      <td className="py-3 px-4 font-semibold text-[#0F1E2E]">{lnk.studentName}</td>
                      <td className="py-3 px-4 text-[#334155]">{lnk.teacherName}</td>
                      <td className="py-3 px-4 text-[#8A641E] font-medium">{lnk.subject}</td>
                      <td className="py-3 px-4 text-xs text-[#64748B]">{lnk.groupName || '—'}</td>
                      <td className="py-3 px-4">
                        {isCenterAdmin ? (
                          <select
                            value={lnk.status}
                            onChange={(e) =>
                              handleUpdateLinkStatus(lnk, e.target.value as EnrollmentLinkStatus)
                            }
                            className="px-2.5 py-1 bg-[#FAF8F5] border border-[#D8D1C4] rounded text-xs font-semibold"
                          >
                            {LINK_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs font-semibold text-[#0D6E52]">{lnk.status}</span>
                        )}
                      </td>
                      {isCenterAdmin && (
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => handleDeleteLink(lnk)}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                            title="إزالة الارتباط"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Immutable Audit Logs */}
      {activeSubTab === 'audit' && (
        <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="p-10 text-center">
              <ShieldCheck className="w-8 h-8 text-[#0D6E52] mx-auto mb-2" />
              <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                سجل الرقابة فارغ حالياً
              </h3>
              <p className="text-xs text-[#64748B] mt-1">
                تُسجّل هنا تلقائياً جميع العمليات الهامة (إضافة طلاب، رصد حصص، درجات، صلاحيات) بشكل غير قابل للتعديل.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E5E0D5]">
              {auditLogs.slice(0, 60).map((log) => (
                <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-[#0F1E2E]">{log.summary}</p>
                    <p className="text-[#64748B] mt-0.5">
                      بواسطة: {log.actorName} ({log.actorRole === 'center_admin' ? 'مشرف عام' : 'معلم'})
                      {log.targetName ? ` · العنصر: ${log.targetName}` : ''}
                    </p>
                  </div>
                  <span className="font-mono text-[#64748B] shrink-0">{log.action}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
