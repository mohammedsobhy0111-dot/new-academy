import React, { useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc, getDoc, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Edit3, PhoneCall, RefreshCw, Trash2, UserPlus, Users, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  GRADE_LEVELS,
  matchesSubjectFilter,
  matchesTeacherOwnership,
  SUBJECT_OPTIONS,
  type PortalRegistration,
  type RegistrationStatus,
  type Student,
  type StudentTeacherLink,
  type TeacherProfile,
} from '../../types';
import { recordAuditLog, type AuditActorContext } from '../../utils/auditLog';
import { syncRegistrationsToTeacherSheets } from '../../utils/registrationSync';
import type { ScopedTeacherContext } from './TeachersRosterManager';

interface RegistrationsManagerProps {
  registrations: PortalRegistration[];
  students: Student[];
  studentLinks?: StudentTeacherLink[];
  teacherProfiles?: TeacherProfile[];
  scopedTeacher?: ScopedTeacherContext | null;
  isCenterAdmin?: boolean;
  allowConvertToStudent?: boolean;
  auditActor?: AuditActorContext;
  ownerId: string;
}

export const RegistrationsManager: React.FC<RegistrationsManagerProps> = ({
  registrations,
  students,
  studentLinks = [],
  teacherProfiles = [],
  scopedTeacher = null,
  isCenterAdmin = true,
  allowConvertToStudent = true,
  auditActor,
  ownerId,
}) => {
  const [roleFilter, setRoleFilter] = useState<'all' | 'student' | 'parent'>('all');
  const [gradeFilter, setGradeFilter] = useState<string>('الكل');
  const [subjectFilter, setSubjectFilter] = useState<string>('الكل');
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [bulkSyncing, setBulkSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Admin correction modal for parent/student registration (parents cannot self-edit)
  const [editingReg, setEditingReg] = useState<PortalRegistration | null>(null);
  const [editGrade, setEditGrade] = useState<string>(GRADE_LEVELS[0]);
  const [editSubject, setEditSubject] = useState<string>(SUBJECT_OPTIONS[0]);
  const [editTeacherId, setEditTeacherId] = useState<string>('');
  const [editNotes, setEditNotes] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);

  const scopedRegistrations = useMemo(() => {
    if (!scopedTeacher) return registrations;
    return registrations.filter((r) =>
      matchesTeacherOwnership(r.teacherId, scopedTeacher, r.teacherName, r.subjectName)
    );
  }, [registrations, scopedTeacher]);

  const filtered = useMemo(() => {
    return scopedRegistrations.filter((r) => {
      const matchRole = roleFilter === 'all' || r.roleType === roleFilter;
      const matchGrade = gradeFilter === 'الكل' || r.gradeLevel === gradeFilter;
      const matchSubject =
        subjectFilter === 'الكل' || matchesSubjectFilter(r.subjectName, subjectFilter);
      return matchRole && matchGrade && matchSubject;
    });
  }, [scopedRegistrations, roleFilter, gradeFilter, subjectFilter]);

  const syncEnrollmentCard = async (
    cardId: string | undefined,
    fields: Partial<{
      gradeLevel: string;
      subjectName: string;
      teacherId: string;
      teacherName: string;
      status: RegistrationStatus;
    }>
  ) => {
    if (!cardId) return;
    try {
      const cardRef = doc(db, 'enrollment_cards', cardId);
      const snap = await getDoc(cardRef);
      if (snap.exists()) {
        await updateDoc(cardRef, fields);
      }
    } catch {
      // Ignore if enrollment card does not exist or predates enrollment_cards
    }
  };

  const updateStatus = async (reg: PortalRegistration, status: RegistrationStatus) => {
    const path = `portal_registrations/${reg.id}`;
    try {
      await updateDoc(doc(db, 'portal_registrations', reg.id), { status });
      await syncEnrollmentCard(reg.enrollmentCardId, { status });
      await recordAuditLog(auditActor, {
        action: 'registration_update',
        targetType: 'portal_registration',
        targetId: reg.id,
        targetName: reg.fullName,
        teacherId: scopedTeacher?.id || reg.teacherId || '',
        summary: `تغيير حالة تسجيل «${reg.fullName}» إلى «${status}»`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDelete = async (reg: PortalRegistration) => {
    const path = `portal_registrations/${reg.id}`;
    confirmDelete({
      label: `تسجيل «${reg.studentName || reg.fullName || reg.id}»`,
      detail: 'الحذف نهائي، ورابط ولي الأمر المرتبط بيه هيقف.',
      onConfirm: async () => {

    try {
      await deleteDoc(doc(db, 'portal_registrations', reg.id));
      if (reg.enrollmentCardId) {
        await deleteDoc(doc(db, 'enrollment_cards', reg.enrollmentCardId)).catch(() => {});
      }
      await recordAuditLog(auditActor, {
        action: 'registration_update',
        targetType: 'portal_registration',
        targetId: reg.id,
        targetName: reg.fullName,
        teacherId: scopedTeacher?.id || reg.teacherId || '',
        summary: `حذف طلب تسجيل «${reg.fullName}»`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }      },
    });

  };

  const pendingConvertList = useMemo(
    () => scopedRegistrations.filter((r) => r.status !== 'مسجل بالسنتر'),
    [scopedRegistrations]
  );

  const convertToStudent = async (reg: PortalRegistration) => {
    setConvertingId(reg.id);
    setSyncNotice(null);
    const path = `students/std_reg_${reg.id}`;
    try {
      const res = await syncRegistrationsToTeacherSheets({
        registrations: [reg],
        existingStudents: students,
        existingLinks: studentLinks,
        teacherProfiles,
        scopedTeacher,
        isCenterAdmin,
        ownerId,
        auditActor,
      });
      if (res.syncedCount > 0) {
        setSyncNotice(`تم ترحيل الطالب «${reg.studentName || reg.fullName}» إلى شيت ${reg.teacherName || 'المعلم'} بنجاح.`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setConvertingId(null);
    }
  };

  const handleBulkSyncPending = async () => {
    if (pendingConvertList.length === 0) return;
    setBulkSyncing(true);
    setSyncNotice(null);
    try {
      const res = await syncRegistrationsToTeacherSheets({
        registrations: pendingConvertList,
        existingStudents: students,
        existingLinks: studentLinks,
        teacherProfiles,
        scopedTeacher,
        isCenterAdmin,
        ownerId,
        auditActor,
      });
      setSyncNotice(`تم ترحيل ${res.syncedCount} طالب إلى شيتات المعلمين تلقائياً بدون أي تكرار.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'students');
    } finally {
      setBulkSyncing(false);
    }
  };

  const openEditRegistration = (reg: PortalRegistration) => {
    setEditingReg(reg);
    setEditGrade(reg.gradeLevel);
    setEditSubject(reg.subjectName || SUBJECT_OPTIONS[0]);
    setEditTeacherId(reg.teacherId || '');
    setEditNotes(reg.notes || '');
  };

  const handleSaveEditRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReg) return;
    setSavingEdit(true);
    const selectedTeacher = teacherProfiles.find((t) => t.id === editTeacherId);
    const resolvedTeacherName =
      selectedTeacher?.name || editingReg.teacherName || scopedTeacher?.name || 'غير محدد';

    const path = `portal_registrations/${editingReg.id}`;
    try {
      await updateDoc(doc(db, 'portal_registrations', editingReg.id), {
        gradeLevel: editGrade,
        subjectName: editSubject,
        teacherId: editTeacherId || '',
        teacherName: resolvedTeacherName,
        notes: editNotes.trim().slice(0, 300),
      });
      await syncEnrollmentCard(editingReg.enrollmentCardId, {
        gradeLevel: editGrade,
        subjectName: editSubject,
        teacherId: editTeacherId || '',
        teacherName: resolvedTeacherName,
      });
      await recordAuditLog(auditActor, {
        action: 'registration_update',
        targetType: 'portal_registration',
        targetId: editingReg.id,
        targetName: editingReg.fullName,
        teacherId: scopedTeacher?.id || editTeacherId || '',
        summary: `تعديل بيانات تسجيل «${editingReg.fullName}» (${editGrade} · ${editSubject})`,
      });
      setEditingReg(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setSavingEdit(false);
    }
  };

  const editFilteredTeachers = useMemo(() => {
    return teacherProfiles.filter((t) => matchesSubjectFilter(t.subject, editSubject));
  }, [teacherProfiles, editSubject]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            {scopedTeacher
              ? `طلبات التسجيل في مادة ${scopedTeacher.subject} (${scopedTeacher.name})`
              : 'طلبات تسجيل الطلاب وأولياء الأمور'}
          </h2>
          <p className="text-sm text-[#4A5568]">
            أي طالب يسجل مع معلم محدد يتم ترحيله تلقائياً إلى شيت ذلك المعلم — ويمكنك أيضاً مراجعة وتعديل بيانات التسجيل هنا.
          </p>
        </div>

        {allowConvertToStudent && pendingConvertList.length > 0 && (
          <button
            type="button"
            disabled={bulkSyncing}
            onClick={handleBulkSyncPending}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:opacity-95 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${bulkSyncing ? 'animate-spin' : ''}`} />
            <span>
              {bulkSyncing
                ? 'جاري الترحيل...'
                : `ترحيل الكل لشيتات المعلمين (${pendingConvertList.length})`}
            </span>
          </button>
        )}
      </div>

      {!allowConvertToStudent && (
        <div className="p-3.5 rounded-xl bg-[#FAF5EB] border border-[#9E7221]/40 text-xs font-semibold text-[#8A641E]">
          لوحة الإدارة تعرض طلبات التسجيل للمراجعة — إضافة الطالب لشيت أي معلم تتم حصراً من حساب المعلم نفسه.
        </div>
      )}

      {syncNotice && (
        <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#10B981]/30 flex items-center justify-between gap-3 text-xs text-[#065F46]">
          <span className="font-semibold">{syncNotice}</span>
          <button
            type="button"
            onClick={() => setSyncNotice(null)}
            className="text-[#065F46] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white border border-[#E5E0D5] rounded-xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="flex items-center gap-1.5 p-1 bg-[#F3F0EA] rounded-lg w-fit">
          {(
            [
              { id: 'all', label: `الكل (${scopedRegistrations.length})` },
              {
                id: 'student',
                label: `طلاب (${scopedRegistrations.filter((r) => r.roleType === 'student').length})`,
              },
              {
                id: 'parent',
                label: `أولياء أمور (${scopedRegistrations.filter((r) => r.roleType === 'parent').length})`,
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setRoleFilter(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                roleFilter === t.id
                  ? 'bg-white text-[#0F1E2E] shadow-xs'
                  : 'text-[#4A5568] hover:text-[#0F1E2E]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!scopedTeacher && (
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
            >
              <option value="الكل">كل المواد</option>
              {SUBJECT_OPTIONS.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          )}

          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            className="px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
          >
            <option value="الكل">كل الصفوف الدراسية</option>
            {GRADE_LEVELS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Center Edit Modal (when parent requests a correction) */}
      {editingReg && (
        <form
          onSubmit={handleSaveEditRegistration}
          className="bg-white border border-[#9E7221]/60 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              تعديل بيانات تسجيل: {editingReg.fullName}
            </h3>
            <button
              type="button"
              onClick={() => setEditingReg(null)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                الصف الدراسي
              </label>
              <select
                value={editGrade}
                onChange={(e) => setEditGrade(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {GRADE_LEVELS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">المادة</label>
              <select
                value={editSubject}
                onChange={(e) => {
                  const nextSub = e.target.value;
                  setEditSubject(nextSub);
                  const matching = teacherProfiles.filter((t) =>
                    matchesSubjectFilter(t.subject, nextSub)
                  );
                  setEditTeacherId(matching[0]?.id || '');
                }}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {SUBJECT_OPTIONS.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">المعلم</label>
              <select
                value={editTeacherId}
                onChange={(e) => setEditTeacherId(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              >
                {editFilteredTeachers.length === 0 && (
                  <option value="">إدارة السنتر</option>
                )}
                {editFilteredTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                ملاحظات (اختياري)
              </label>
              <input
                type="text"
                maxLength={300}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingReg(null)}
              className="px-4 py-2 border border-[#D8D1C4] text-sm rounded-lg cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-5 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {savingEdit ? 'جاري الحفظ...' : 'اعتماد التعديل'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Users className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              لا توجد تسجيلات مطابقة حالياً
            </h3>
            <p className="mt-1 text-sm text-[#64748B]">
              عندما يختار أي طالب أو ولي أمر المادة والمعلم ويرسل طلب التسجيل سيظهر هنا فوراً.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead>
                <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                  <th className="py-3 px-4">الصفة</th>
                  <th className="py-3 px-4">الاسم</th>
                  <th className="py-3 px-4">الصف الدراسي</th>
                  <th className="py-3 px-4">المادة والمعلم</th>
                  <th className="py-3 px-4">رقم الهاتف</th>
                  <th className="py-3 px-4">الحالة</th>
                  <th className="py-3 px-4">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5] text-sm">
                {filtered.map((reg) => (
                  <tr key={reg.id} className="hover:bg-[#FAF8F5]">
                    <td className="py-3.5 px-4 text-xs font-semibold text-[#8A641E] whitespace-nowrap">
                      {reg.roleType === 'parent' ? 'ولي أمر' : 'طالب'}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-[#0F1E2E]">{reg.fullName}</div>
                      {reg.studentName && (
                        <div className="text-xs text-[#64748B]">الطالب: {reg.studentName}</div>
                      )}
                      {reg.notes && (
                        <div className="text-xs text-[#64748B] mt-0.5">{reg.notes}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[#334155]">{reg.gradeLevel}</td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-semibold text-[#0F1E2E]">
                        {reg.subjectName || 'غير محددة'}
                      </div>
                      <div className="text-[#8A641E]">
                        {reg.teacherName || 'غير محدد'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#0F1E2E] tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <PhoneCall className="w-3.5 h-3.5 text-[#9E7221]" />
                        {reg.phone}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <select
                        value={reg.status}
                        onChange={(e) =>
                          updateStatus(reg, e.target.value as RegistrationStatus)
                        }
                        className="px-2.5 py-1 bg-[#FAF8F5] border border-[#D8D1C4] rounded text-xs font-medium"
                      >
                        <option value="جديد">جديد</option>
                        <option value="تم التواصل">تم التواصل</option>
                        <option value="مسجل بالسنتر">مسجل بالسنتر</option>
                      </select>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {reg.status !== 'مسجل بالسنتر' ? (
                          allowConvertToStudent ? (
                            <button
                              type="button"
                              disabled={convertingId === reg.id}
                              onClick={() => convertToStudent(reg)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>إضافة للطلاب</span>
                            </button>
                          ) : (
                            <span className="text-[11px] font-semibold text-[#64748B]">
                              تُضاف من حساب المعلم
                            </span>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D6E52]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>مضاف</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditRegistration(reg)}
                          className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                          title="تعديل المادة/الصف بطلب ولي الأمر"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(reg)}
                          className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                          title="حذف الطلب"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
