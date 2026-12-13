import React, { useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { PasswordConfirm } from './PasswordConfirm';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  ArrowDown,
  ArrowUp,
  CalendarPlus,
  Check,
  Clock,
  Edit3,
  GraduationCap,
  History,
  Layers,
  Link2,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  computeGroupTotalFee,
  createDocId,
  DAYS_OF_WEEK,
  DEFAULT_TEACHER_PROFILES,
  FIELD_LIMITS,
  GRADE_LEVELS,
  todayIsoDate,
  type AuditLogEntry,
  type ClassGroup,
  type EnrollmentLinkStatus,
  type GroupFeeItem,
  type GroupScheduleSlot,
  type SessionStudentEntry,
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
  onOpenExtraSession?: (sessionId: string) => void;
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
  onOpenExtraSession,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'groups' | 'links' | 'audit'>('groups');
  const [pendingDeleteGroup, setPendingDeleteGroup] = useState<{ id: string; title: string } | null>(null);
  const [search, setSearch] = useState('');
  const [selectedTeacherFilterId, setSelectedTeacherFilterId] = useState<string>(
    scopedTeacher?.id || teacherProfiles[0]?.id || ''
  );

  // Active teacher profile for grade priorities & default fees
  const activeTeacherId = scopedTeacher?.id || selectedTeacherFilterId || teacherProfiles[0]?.id || '';
  const activeTeacherProfile = useMemo(
    () => teacherProfiles.find((tp) => tp.id === activeTeacherId) || teacherProfiles[0],
    [teacherProfiles, activeTeacherId]
  );

  const teacherPrioritizedGrades = useMemo(() => {
    const saved = activeTeacherProfile?.activeGrades;
    if (saved && saved.length > 0) return saved;
    return GRADE_LEVELS.slice(0, 6);
  }, [activeTeacherProfile?.activeGrades]);

  const teacherGradeFees = useMemo(
    () => activeTeacherProfile?.gradeFees || {},
    [activeTeacherProfile?.gradeFees]
  );

  // Grade priority + fee editor state
  const [showGradesEditor, setShowGradesEditor] = useState(false);
  const [draftGrades, setDraftGrades] = useState<string[]>(teacherPrioritizedGrades);
  const [draftGradeFees, setDraftGradeFees] = useState<Record<string, number>>(teacherGradeFees);
  const [newGradeSelect, setNewGradeSelect] = useState<string>(GRADE_LEVELS[0]);
  const [savingGrades, setSavingGrades] = useState(false);
  const [gradesFeedback, setGradesFeedback] = useState<string | null>(null);

  // Extra session state
  const [creatingExtraForGroupId, setCreatingExtraForGroupId] = useState<string | null>(null);
  const [extraSessionFeedback, setExtraSessionFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Group form state (2-3 days + monthly fee + extra fee items)
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [grpTeacherId, setGrpTeacherId] = useState<string>(activeTeacherId);
  const [grpTitle, setGrpTitle] = useState('');
  const [grpGrade, setGrpGrade] = useState<string>(teacherPrioritizedGrades[0] || GRADE_LEVELS[3]);
  const [grpScheduleDays, setGrpScheduleDays] = useState<GroupScheduleSlot[]>([
    { day: 'السبت', timeSlot: '04:00 م' },
    { day: 'الثلاثاء', timeSlot: '04:00 م' },
  ]);
  const [grpMonthlyFee, setGrpMonthlyFee] = useState<string>('');
  const [grpExtraFeeItems, setGrpExtraFeeItems] = useState<GroupFeeItem[]>([]);
  const [newGrpExtraName, setNewGrpExtraName] = useState('');
  const [newGrpExtraAmount, setNewGrpExtraAmount] = useState('');
  const [grpLocation, setGrpLocation] = useState('قاعة السنتر الرئيسية');
  const [grpNotes, setGrpNotes] = useState('');
  const [grpActive, setGrpActive] = useState(true);
  const [savingGroup, setSavingGroup] = useState(false);

  // Student-Teacher link form state
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [linkStudentId, setLinkStudentId] = useState('');
  const [linkTeacherId, setLinkTeacherId] = useState(activeTeacherId);
  const [linkGroupId, setLinkGroupId] = useState('');
  const [linkStatus, setLinkStatus] = useState<EnrollmentLinkStatus>('نشط');
  const [savingLink, setSavingLink] = useState(false);

  const visibleGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter((g) => {
      if (scopedTeacher && g.teacherId !== scopedTeacher.id) return false;
      if (!scopedTeacher && activeTeacherId && g.teacherId !== activeTeacherId) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.teacherName.toLowerCase().includes(q) ||
        g.subject.toLowerCase().includes(q) ||
        g.gradeLevel.toLowerCase().includes(q)
      );
    });
  }, [groups, scopedTeacher, activeTeacherId, search]);

  const orderedGradesWithGroups = useMemo(() => {
    const gradeOrder = [...teacherPrioritizedGrades];
    visibleGroups.forEach((g) => {
      if (g.gradeLevel && !gradeOrder.includes(g.gradeLevel)) {
        gradeOrder.push(g.gradeLevel);
      }
    });
    return gradeOrder.map((grade) => ({
      grade,
      defaultFee: teacherGradeFees[grade],
      groups: visibleGroups.filter((g) => g.gradeLevel === grade),
    }));
  }, [teacherPrioritizedGrades, teacherGradeFees, visibleGroups]);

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

  const openGradesEditor = () => {
    setDraftGrades([...teacherPrioritizedGrades]);
    setDraftGradeFees({ ...teacherGradeFees });
    const firstUnused = GRADE_LEVELS.find((g) => !teacherPrioritizedGrades.includes(g)) || GRADE_LEVELS[0];
    setNewGradeSelect(firstUnused);
    setGradesFeedback(null);
    setShowGradesEditor((v) => !v);
  };

  const handleMoveGrade = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draftGrades.length) return;
    setDraftGrades((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const handleAddGradePriority = () => {
    if (!newGradeSelect || draftGrades.includes(newGradeSelect) || draftGrades.length >= 15) return;
    setDraftGrades((prev) => [...prev, newGradeSelect]);
  };

  const handleRemoveGradePriority = (grade: string) => {
    if (draftGrades.length <= 1) return;
    setDraftGrades((prev) => prev.filter((g) => g !== grade));
  };

  const handleSaveGradesAndFees = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeacherProfile || draftGrades.length === 0) return;

    setSavingGrades(true);
    setGradesFeedback(null);
    const cleanFees: Record<string, number> = {};
    draftGrades.forEach((g) => {
      const val = Number(draftGradeFees[g]);
      if (Number.isFinite(val) && val >= 0 && val <= 1000000) {
        cleanFees[g] = Math.round(val);
      }
    });

    const ref = doc(db, 'teacher_profiles', activeTeacherProfile.id);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          activeGrades: draftGrades.slice(0, 15),
          gradeFees: cleanFees,
          updatedBy: ownerId,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          name: activeTeacherProfile.name,
          subject: activeTeacherProfile.subject,
          title: activeTeacherProfile.title,
          bio: activeTeacherProfile.bio,
          highlights: activeTeacherProfile.highlights,
          phone: activeTeacherProfile.phone,
          photoUrl: activeTeacherProfile.photoUrl,
          displayOrder: activeTeacherProfile.displayOrder,
          isVisible: activeTeacherProfile.isVisible,
          activeGrades: draftGrades.slice(0, 15),
          gradeFees: cleanFees,
          updatedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await recordAuditLog(auditActor, {
        action: 'group_save',
        targetType: 'teacher_profiles',
        targetId: activeTeacherProfile.id,
        targetName: activeTeacherProfile.name,
        teacherId: activeTeacherProfile.id,
        summary: `تحديث أولويات الصفوف (${draftGrades.length} صف) والمصاريف الافتراضية`,
      });
      setGradesFeedback('تم حفظ أولويات الصفوف والمصاريف الافتراضية بنجاح.');
      setShowGradesEditor(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teacher_profiles/${activeTeacherProfile.id}`);
    } finally {
      setSavingGrades(false);
    }
  };

  const openNewGroup = (presetGrade?: string) => {
    const chosenGrade = presetGrade || teacherPrioritizedGrades[0] || GRADE_LEVELS[3];
    const defaultFee = teacherGradeFees[chosenGrade];
    setEditingGroupId(null);
    setGrpTeacherId(activeTeacherId);
    setGrpTitle('');
    setGrpGrade(chosenGrade);
    setGrpScheduleDays([
      { day: 'السبت', timeSlot: '04:00 م' },
      { day: 'الثلاثاء', timeSlot: '04:00 م' },
    ]);
    setGrpMonthlyFee(
      typeof defaultFee === 'number' && Number.isFinite(defaultFee) ? String(defaultFee) : ''
    );
    setGrpExtraFeeItems([]);
    setNewGrpExtraName('');
    setNewGrpExtraAmount('');
    setGrpLocation('قاعة السنتر الرئيسية');
    setGrpNotes('');
    setGrpActive(true);
    setShowGroupForm(true);
  };

  const openEditGroup = (g: ClassGroup) => {
    setEditingGroupId(g.id);
    setGrpTeacherId(g.teacherId);
    setGrpTitle(g.title);
    setGrpGrade(g.gradeLevel);
    const existingSlots =
      g.scheduleDays && g.scheduleDays.length > 0
        ? g.scheduleDays
        : [{ day: g.dayOfWeek || 'السبت', timeSlot: g.timeSlot || '04:00 م' }];
    setGrpScheduleDays(existingSlots);
    const fallbackFee =
      typeof g.monthlyFee === 'number' ? g.monthlyFee : teacherGradeFees[g.gradeLevel];
    setGrpMonthlyFee(
      typeof fallbackFee === 'number' && Number.isFinite(fallbackFee) ? String(fallbackFee) : ''
    );
    setGrpExtraFeeItems(
      Array.isArray(g.extraFeeItems) ? g.extraFeeItems.map((it) => ({ ...it })) : []
    );
    setNewGrpExtraName('');
    setNewGrpExtraAmount('');
    setGrpLocation(g.location);
    setGrpNotes(g.notes || '');
    setGrpActive(g.isActive);
    setShowGroupForm(true);
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedTeacherId = (scopedTeacher?.id || grpTeacherId).trim();
    const prof = teacherProfiles.find((t) => t.id === resolvedTeacherId);
    const cleanSlots = grpScheduleDays
      .map((s) => ({
        day: (s.day || '').trim().slice(0, FIELD_LIMITS.dayOfWeekMax),
        timeSlot: (s.timeSlot || '').trim().slice(0, FIELD_LIMITS.timeSlotMax),
      }))
      .filter((s) => s.day && s.timeSlot)
      .slice(0, 7);

    if (!resolvedTeacherId || !grpTitle.trim() || cleanSlots.length === 0 || !grpLocation.trim()) {
      return;
    }

    setSavingGroup(true);
    const id = editingGroupId || createDocId('grp');
    const path = `groups_or_classes/${id}`;
    const parsedFee = grpMonthlyFee.trim() === '' ? undefined : Math.min(1000000, Math.max(0, Math.round(Number(grpMonthlyFee) || 0)));
    const cleanExtras: GroupFeeItem[] = grpExtraFeeItems
      .map((item) => ({
        id: (item.id || createDocId('fee')).slice(0, 64),
        name: String(item.name || '').trim().slice(0, 80),
        amount: Math.min(1000000, Math.max(0, Math.round(Number(item.amount) || 0))),
      }))
      .filter((item) => item.name.length > 0)
      .slice(0, 15);

    try {
      const payload: Record<string, unknown> = {
        teacherId: resolvedTeacherId.slice(0, 128),
        teacherName: (prof?.name || scopedTeacher?.name || 'المعلم').slice(0, FIELD_LIMITS.fullNameMax),
        subject: (prof?.subject || scopedTeacher?.subject || 'عام').slice(0, FIELD_LIMITS.subjectMax),
        title: grpTitle.trim().slice(0, FIELD_LIMITS.groupNameMax),
        gradeLevel: grpGrade.slice(0, FIELD_LIMITS.gradeLevelMax),
        dayOfWeek: cleanSlots[0].day.slice(0, FIELD_LIMITS.dayOfWeekMax),
        timeSlot: cleanSlots[0].timeSlot.slice(0, FIELD_LIMITS.timeSlotMax),
        scheduleDays: cleanSlots,
        extraFeeItems: cleanExtras,
        location: grpLocation.trim().slice(0, FIELD_LIMITS.locationMax),
        notes: grpNotes.trim().slice(0, FIELD_LIMITS.notesMax),
        isActive: grpActive,
        updatedAt: serverTimestamp(),
      };
      if (parsedFee !== undefined) {
        payload.monthlyFee = parsedFee;
      }

      const scheduleMirrorId = `sch_grp_${id}`.slice(0, 128);
      const schedulePayload = {
        title: `${payload.subject} — ${payload.title}`.slice(0, FIELD_LIMITS.recordTitleMax),
        gradeLevel: payload.gradeLevel,
        groupName: payload.title,
        dayOfWeek: cleanSlots.map((s) => s.day).join(' / ').slice(0, FIELD_LIMITS.dayOfWeekMax),
        timeSlot: cleanSlots[0].timeSlot,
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
        summary: `${editingGroupId ? 'تحديث' : 'إنشاء'} مجموعة ${grpTitle.trim()} (${grpGrade} · ${cleanSlots.length} أيام)`,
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

  const handleCreateExtraSession = async (g: ClassGroup) => {
    setCreatingExtraForGroupId(g.id);
    setExtraSessionFeedback(null);

    const linkedStudentIds = new Set(
      links
        .filter((l) => l.groupId === g.id && l.status === 'نشط')
        .map((l) => l.studentId)
    );

    let groupStudents = students.filter(
      (s) =>
        s.primaryGroupId === g.id ||
        linkedStudentIds.has(s.id) ||
        (s.groupName && s.groupName.trim() === g.title.trim())
    );

    if (groupStudents.length === 0) {
      groupStudents = students.filter(
        (s) => s.gradeLevel === g.gradeLevel && (!g.teacherId || s.teacherId === g.teacherId)
      );
    }

    if (groupStudents.length === 0) {
      setCreatingExtraForGroupId(null);
      setExtraSessionFeedback({
        type: 'error',
        text: `لا يوجد طلاب في مجموعة «${g.title}» أو صف «${g.gradeLevel}» بعد — أضف طالباً واحداً على الأقل لبدء حصة إضافية.`,
      });
      return;
    }

    const sessId = createDocId('sess');
    const dateStr = todayIsoDate();
    const entries: SessionStudentEntry[] = groupStudents.slice(0, 150).map((s) => ({
      studentId: s.id,
      studentName: s.fullName.slice(0, FIELD_LIMITS.fullNameMax),
      studentCode: s.studentCode.slice(0, FIELD_LIMITS.studentCodeMax),
      attendance: 'غاب',
      homeworkStatus: 'لا يوجد واجب',
      studiedStatus: 'لم يذاكر',
      tuitionPaidAmount: 0,
    }));

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'class_sessions', sessId), {
        title: `حصة إضافية — ${g.title}`.slice(0, FIELD_LIMITS.titleMax),
        gradeLevel: g.gradeLevel.slice(0, FIELD_LIMITS.gradeLevelMax),
        groupName: g.title.slice(0, FIELD_LIMITS.groupNameMax),
        groupId: g.id.slice(0, 128),
        instructorName: g.teacherName.slice(0, FIELD_LIMITS.fullNameMax),
        teacherId: g.teacherId.slice(0, 128),
        sessionDate: dateStr,
        sessionNotes: `حصة إضافية لمجموعة ${g.title} (${g.gradeLevel})`,
        assessmentType: 'حصة',
        enabledCriteria: ['attendance', 'homework', 'studied'],
        sessionStatus: 'جارية',
        isExtra: true,
        entries,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      attachAuditToBatch(batch, auditActor, {
        action: 'session_create',
        targetType: 'class_session',
        targetId: sessId,
        targetName: `حصة إضافية — ${g.title}`,
        teacherId: g.teacherId,
        summary: `إنشاء حصة إضافية لمجموعة ${g.title} (${g.gradeLevel}) بعدد ${entries.length} طالب`,
      });

      await batch.commit();
      setExtraSessionFeedback({
        type: 'success',
        text: `تم إنشاء حصة إضافية لمجموعة «${g.title}» وفتحها في شاشة الحصص.`,
      });
      if (onOpenExtraSession) {
        onOpenExtraSession(sessId);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `class_sessions/${sessId}`);
    } finally {
      setCreatingExtraForGroupId(null);
    }
  };

  const openNewLink = () => {
    const defaultTeacher = scopedTeacher?.id || activeTeacherId || teacherProfiles[0]?.id || '';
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
          const groupFee =
            typeof groupObj.monthlyFee === 'number' || (groupObj.extraFeeItems && groupObj.extraFeeItems.length > 0)
              ? computeGroupTotalFee(groupObj)
              : teacherGradeFees[groupObj.gradeLevel];
          if (typeof groupFee === 'number' && groupFee > 0) {
            studentUpdate.tuitionAmountDue = groupFee;
          }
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
    confirmDelete({
      label: `ربط الطالب بمجموعة المعلم`,
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: async () => {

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
    }      },
    });

  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            {scopedTeacher
              ? `الصفوف ومجموعات ${scopedTeacher.name} والمصاريف`
              : 'الصفوف والمجموعات والمصاريف وسجل الرقابة'}
          </h2>
          <p className="text-sm text-[#4A5568]">
            الخطوة ١: حدد أولوية الصفوف الدراسية ومصروف كل صف ← الخطوة ٢: أضف المجموعات بأيامها داخل كل صف.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!scopedTeacher && teacherProfiles.length > 1 && (
            <select
              value={activeTeacherId}
              onChange={(e) => setSelectedTeacherFilterId(e.target.value)}
              className="px-3 py-2.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-bold text-[#0F1E2E]"
            >
              {teacherProfiles.map((tp) => (
                <option key={tp.id} value={tp.id}>
                  {tp.name} ({tp.subject})
                </option>
              ))}
            </select>
          )}
          {activeSubTab === 'groups' && (
            <>
              <button
                type="button"
                onClick={openGradesEditor}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#FAF5EB] border border-[#9E7221]/45 text-[#8A641E] text-xs font-bold rounded-lg hover:bg-[#F3E9D2] cursor-pointer whitespace-nowrap"
              >
                <GraduationCap className="w-4 h-4" />
                <span>ترتيب الصفوف والمصاريف</span>
              </button>
              <button
                type="button"
                onClick={() => openNewGroup()}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء مجموعة جديدة</span>
              </button>
            </>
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
            <span>الصفوف والمجموعات ({visibleGroups.length})</span>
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
            placeholder="بحث في المجموعات أو الصفوف أو الطلاب..."
            className="w-full pr-10 pl-4 py-2 bg-white border border-[#D8D1C4] rounded-lg text-sm"
          />
        </div>
      </div>

      {gradesFeedback && (
        <div className="p-3 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-bold text-[#065F46] flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <Check className="w-4 h-4 text-[#0D6E52]" />
            {gradesFeedback}
          </span>
          <button type="button" onClick={() => setGradesFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {extraSessionFeedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
            extraSessionFeedback.type === 'error'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
              : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
          }`}
        >
          <span>{extraSessionFeedback.text}</span>
          <button type="button" onClick={() => setExtraSessionFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* STEP 1: Grade Priorities & Default Tuition Fees Panel */}
      {showGradesEditor && activeSubTab === 'groups' && (
        <form
          onSubmit={handleSaveGradesAndFees}
          className="bg-white border-2 border-[#0B3B32]/40 rounded-2xl p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                ١. أولويات الصفوف الدراسية والمصاريف الشهرية — {activeTeacherProfile?.name}
              </h3>
              <p className="text-xs text-[#64748B]">
                رتّب الصفوف حسب أولويتك وحدد المصروف الشهري الافتراضي لكل صف (يُملأ تلقائياً عند إضافة أي طالب أو مجموعة).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowGradesEditor(false)}
              className="p-1 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-2">
            {draftGrades.map((grade, idx) => (
              <div
                key={grade}
                className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5]"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-[#0B3B32] text-white font-mono text-xs font-bold flex items-center justify-center tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="text-sm font-bold text-[#0F1E2E]">{grade}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 bg-white border border-[#D8D1C4] rounded-lg px-2.5 py-1">
                    <Wallet className="w-3.5 h-3.5 text-[#8A641E]" />
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      placeholder="المصروف"
                      value={draftGradeFees[grade] ?? ''}
                      onChange={(e) =>
                        setDraftGradeFees((prev) => ({
                          ...prev,
                          [grade]: e.target.value === '' ? 0 : Number(e.target.value),
                        }))
                      }
                      className="w-24 text-xs font-mono font-bold tabular-nums text-[#0F1E2E] focus:outline-none"
                    />
                    <span className="text-[11px] text-[#64748B]">ج.م</span>
                  </div>

                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveGrade(idx, -1)}
                    className="p-1.5 rounded-lg bg-white border border-[#D8D1C4] text-[#334155] disabled:opacity-40 cursor-pointer"
                    title="رفع للأعلى"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === draftGrades.length - 1}
                    onClick={() => handleMoveGrade(idx, 1)}
                    className="p-1.5 rounded-lg bg-white border border-[#D8D1C4] text-[#334155] disabled:opacity-40 cursor-pointer"
                    title="خفض للأسفل"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  {draftGrades.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveGradePriority(grade)}
                      className="p-1.5 rounded-lg bg-white border border-[#FECACA] text-[#B91C1C] cursor-pointer"
                      title="إزالة الصف من القائمة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E5E0D5]">
            <div className="flex items-center gap-2">
              <select
                value={newGradeSelect}
                onChange={(e) => setNewGradeSelect(e.target.value)}
                className="px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
              >
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g} disabled={draftGrades.includes(g)}>
                    {g} {draftGrades.includes(g) ? '(مضاف)' : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={draftGrades.includes(newGradeSelect)}
                onClick={handleAddGradePriority}
                className="inline-flex items-center gap-1 px-3 py-2 bg-white border border-[#0B3B32] text-[#0B3B32] text-xs font-bold rounded-lg disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة صف</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={savingGrades}
              className="px-5 py-2.5 bg-[#0B3B32] text-white text-xs font-bold rounded-xl hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {savingGrades ? 'جاري الحفظ...' : 'حفظ الصفوف والمصاريف'}
            </button>
          </div>
        </form>
      )}

      {/* Group Create/Edit Form with Multi-Day Schedule (2-3 days) & Monthly Fee */}
      {showGroupForm && activeSubTab === 'groups' && (
        <form
          onSubmit={handleSaveGroup}
          className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              {editingGroupId ? 'تعديل بيانات المجموعة والمواعيد' : 'إضافة مجموعة دراسية داخل الصف'}
            </h3>
            <button
              type="button"
              onClick={() => setShowGroupForm(false)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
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
              <label className="block text-xs font-semibold text-[#334155] mb-1">الصف الدراسي *</label>
              <select
                value={grpGrade}
                onChange={(e) => {
                  const nextG = e.target.value;
                  setGrpGrade(nextG);
                  if (!editingGroupId && typeof teacherGradeFees[nextG] === 'number') {
                    setGrpMonthlyFee(String(teacherGradeFees[nextG]));
                  }
                }}
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-bold"
              >
                {Array.from(new Set([...teacherPrioritizedGrades, ...GRADE_LEVELS])).map((g) => (
                  <option key={g} value={g}>
                    {g}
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
                placeholder="مثال: مجموعة السبت والثلاثاء"
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                المصروف الشهري للمجموعة (ج.م)
              </label>
              <input
                type="number"
                min={0}
                max={1000000}
                value={grpMonthlyFee}
                onChange={(e) => setGrpMonthlyFee(e.target.value)}
                placeholder={
                  typeof teacherGradeFees[grpGrade] === 'number'
                    ? `افتراضي الصف: ${teacherGradeFees[grpGrade]}`
                    : 'مثال: 350'
                }
                className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          {/* 2 or 3 Days + Time Slots Builder */}
          <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#0F1E2E]">
                  أيام ومواعيد المجموعة (٢ أو ٣ أيام أسبوعياً) *
                </p>
                <p className="text-[11px] text-[#64748B]">
                  تُحفظ المواعيد على وثيقة المجموعة وتظهر في جدول السنتر تلقائياً.
                </p>
              </div>
              {grpScheduleDays.length < 5 && (
                <button
                  type="button"
                  onClick={() =>
                    setGrpScheduleDays((prev) => [
                      ...prev,
                      { day: DAYS_OF_WEEK[prev.length % DAYS_OF_WEEK.length], timeSlot: prev[0]?.timeSlot || '04:00 م' },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#0B3B32] text-[#0B3B32] text-xs font-bold rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة يوم</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {grpScheduleDays.map((slot, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 bg-white border border-[#D8D1C4] rounded-xl p-2.5"
                >
                  <select
                    value={slot.day}
                    onChange={(e) =>
                      setGrpScheduleDays((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, day: e.target.value } : item))
                      )
                    }
                    className="px-2 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-bold text-[#0F1E2E]"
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
                    maxLength={FIELD_LIMITS.timeSlotMax}
                    value={slot.timeSlot}
                    onChange={(e) =>
                      setGrpScheduleDays((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, timeSlot: e.target.value } : item))
                      )
                    }
                    placeholder="04:00 م"
                    className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                  />
                  {grpScheduleDays.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setGrpScheduleDays((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                      title="حذف اليوم"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Extra Fee Items Builder */}
          <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-[#0F1E2E]">
                  بنود مصروفات إضافية للمجموعة (اختياري)
                </p>
                <p className="text-[11px] text-[#64748B]">
                  أضف أي بنود إضافية فوق المبلغ الأساسي (مثل: مذكرات، امتحانات، ملازم مراجعة) وتُجمع تلقائياً.
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-[#0D6E52] bg-white border border-[#D8D1C4] px-2.5 py-1 rounded-lg tabular-nums">
                الإجمالي:{' '}
                {computeGroupTotalFee({
                  monthlyFee: Number(grpMonthlyFee) || 0,
                  extraFeeItems: grpExtraFeeItems,
                }).toLocaleString('en-US')}{' '}
                ج.م
              </span>
            </div>

            {grpExtraFeeItems.length > 0 && (
              <div className="space-y-2">
                {grpExtraFeeItems.map((ex, idx) => (
                  <div key={ex.id} className="flex items-center gap-2 bg-white border border-[#D8D1C4] rounded-lg p-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={ex.name}
                      onChange={(e) =>
                        setGrpExtraFeeItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it))
                        )
                      }
                      placeholder="اسم البند"
                      className="flex-1 min-w-0 px-2.5 py-1 bg-[#FAF8F5] border border-[#D8D1C4] rounded text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      value={ex.amount}
                      onChange={(e) =>
                        setGrpExtraFeeItems((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, amount: Number(e.target.value) || 0 } : it))
                        )
                      }
                      className="w-24 px-2.5 py-1 bg-[#FAF8F5] border border-[#D8D1C4] rounded text-xs font-mono tabular-nums"
                    />
                    <span className="text-[11px] text-[#64748B]">ج.م</span>
                    <button
                      type="button"
                      onClick={() => setGrpExtraFeeItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                      title="حذف البند"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {grpExtraFeeItems.length < 15 && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={80}
                  value={newGrpExtraName}
                  onChange={(e) => setNewGrpExtraName(e.target.value)}
                  placeholder="اسم البند الإضافي (مثال: مذكرة الفصل الأول)"
                  className="flex-1 min-w-[180px] px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                />
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  value={newGrpExtraAmount}
                  onChange={(e) => setNewGrpExtraAmount(e.target.value)}
                  placeholder="المبلغ (ج.م)"
                  className="w-28 px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono tabular-nums"
                />
                <button
                  type="button"
                  disabled={!newGrpExtraName.trim()}
                  onClick={() => {
                    const cleanName = newGrpExtraName.trim().slice(0, 80);
                    if (!cleanName) return;
                    setGrpExtraFeeItems((prev) => [
                      ...prev,
                      {
                        id: createDocId('fee'),
                        name: cleanName,
                        amount: Math.min(1000000, Math.max(0, Math.round(Number(newGrpExtraAmount) || 0))),
                      },
                    ]);
                    setNewGrpExtraName('');
                    setNewGrpExtraAmount('');
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#0B3B32] text-[#0B3B32] text-xs font-bold rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة بند</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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

            <div>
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
              <span>مجموعة نشطة متاحة للحصص وإضافة الطلاب</span>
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

      {/* Tab 1: Grades Hierarchy -> Groups inside each Grade */}
      {activeSubTab === 'groups' && (
        <div className="space-y-5">
          {orderedGradesWithGroups.map((bucket, idx) => (
            <section
              key={bucket.grade}
              className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden"
            >
              <div className="px-5 py-3.5 bg-[#FAF8F5] border-b border-[#E5E0D5] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-[#0B3B32] text-white font-mono text-xs font-bold flex items-center justify-center tabular-nums">
                    {idx + 1}
                  </span>
                  <h3 className="font-display text-base font-bold text-[#0F1E2E]">
                    {bucket.grade}
                  </h3>
                  <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                    ({bucket.groups.length} مجموعة)
                  </span>
                  {typeof bucket.defaultFee === 'number' && bucket.defaultFee > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#FAF5EB] border border-[#9E7221]/30 text-[11px] font-mono font-bold text-[#8A641E] tabular-nums">
                      <Wallet className="w-3 h-3" />
                      {bucket.defaultFee} ج.م / شهر
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => openNewGroup(bucket.grade)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#0B3B32] text-[#0B3B32] text-xs font-bold rounded-lg hover:bg-[#ECFDF5] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ إضافة مجموعة في هذا الصف</span>
                </button>
              </div>

              {bucket.groups.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#64748B]">
                  لا توجد مجموعات مضافة بعد في «{bucket.grade}» — اضغط «+ إضافة مجموعة في هذا الصف» للبدء.
                </div>
              ) : (
                <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {bucket.groups.map((g) => {
                    const linkedIds = new Set(
                      links.filter((l) => l.groupId === g.id && l.status === 'نشط').map((l) => l.studentId)
                    );
                    const memberCount = students.filter(
                      (s) =>
                        s.primaryGroupId === g.id ||
                        linkedIds.has(s.id) ||
                        (s.groupName && s.groupName.trim() === g.title.trim())
                    ).length;
                    const slots =
                      g.scheduleDays && g.scheduleDays.length > 0
                        ? g.scheduleDays
                        : [{ day: g.dayOfWeek, timeSlot: g.timeSlot }];
                    const extraCount = Array.isArray(g.extraFeeItems) ? g.extraFeeItems.length : 0;
                    const effectiveFee =
                      typeof g.monthlyFee === 'number' || extraCount > 0
                        ? computeGroupTotalFee({
                            monthlyFee: typeof g.monthlyFee === 'number' ? g.monthlyFee : bucket.defaultFee || 0,
                            extraFeeItems: g.extraFeeItems,
                          })
                        : bucket.defaultFee;

                    return (
                      <div
                        key={g.id}
                        className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 flex flex-col justify-between gap-3.5"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span className="font-bold text-[#8A641E]">{g.subject}</span>
                            {typeof effectiveFee === 'number' && effectiveFee > 0 && (
                              <span
                                className="font-mono font-bold text-[#0B3B32] bg-white border border-[#D8D1C4] px-2 py-0.5 rounded-md tabular-nums"
                                title={
                                  extraCount > 0
                                    ? `أساسي + ${extraCount} بند إضافي`
                                    : 'المصروف الأساسي للمجموعة'
                                }
                              >
                                {effectiveFee} ج.م{extraCount > 0 ? ` (+${extraCount} بند)` : ''}
                              </span>
                            )}
                          </div>
                          <h4 className="font-display text-base font-bold text-[#0F1E2E]">{g.title}</h4>

                          <div className="flex flex-wrap gap-1.5">
                            {slots.map((sl, sIdx) => (
                              <span
                                key={`${sl.day}_${sIdx}`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-[#D8D1C4] text-[11px] font-semibold text-[#334155]"
                              >
                                <Clock className="w-3 h-3 text-[#0D6E52]" />
                                <span>
                                  {sl.day} ({sl.timeSlot})
                                </span>
                              </span>
                            ))}
                          </div>

                          <p className="text-xs text-[#0D6E52] font-medium">
                            {g.location} ·{' '}
                            <span className="font-mono tabular-nums">{memberCount}</span> طالب
                          </p>
                        </div>

                        <div className="pt-3 border-t border-[#E5E0D5] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            disabled={creatingExtraForGroupId === g.id}
                            onClick={() => void handleCreateExtraSession(g)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#0F1E2E] text-white text-[11px] font-bold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
                          >
                            <CalendarPlus className="w-3.5 h-3.5 text-[#F5D08A]" />
                            <span>
                              {creatingExtraForGroupId === g.id ? 'جاري الإنشاء...' : 'حصة إضافية'}
                            </span>
                          </button>

                          <div className="flex items-center gap-1">
                            <span
                              className={`ml-1 text-[11px] font-semibold ${
                                g.isActive ? 'text-[#0D6E52]' : 'text-[#64748B]'
                              }`}
                            >
                              {g.isActive ? 'نشطة' : 'متوقفة'}
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditGroup(g)}
                              className="p-1.5 text-[#4A5568] hover:bg-white rounded cursor-pointer"
                              title="تعديل"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteGroup({ id: g.id, title: g.title || 'هذه المجموعة' })}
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
            </section>
          ))}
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
      <PasswordConfirm
        open={!!pendingDeleteGroup}
        itemLabel={`المجموعة «${pendingDeleteGroup?.title || ''}» وجدولها`}
        onCancel={() => setPendingDeleteGroup(null)}
        onConfirmed={async () => {
          const target = pendingDeleteGroup;
          if (!target) return;
          setPendingDeleteGroup(null);
          const group = groups.find((x) => x.id === target.id);
          if (group) await handleDeleteGroup(group);
        }}
      />

    </div>
  );
};
