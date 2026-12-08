import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Edit3, Lock, Plus, ShieldCheck, Trash2, UserCheck, UserX, X } from 'lucide-react';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../../firebase';
import {
  emailToTeacherDocId,
  FIELD_LIMITS,
  type AccessRole,
  type AuthorizedTeacher,
  type TeacherProfile,
} from '../../types';
import { recordAuditLog, type AuditActorContext } from '../../utils/auditLog';

interface AuthorizedTeachersManagerProps {
  teachers: AuthorizedTeacher[];
  teacherProfiles: TeacherProfile[];
  ownerUid: string;
  currentTopAdminEmail: string;
  onTopAdminTransferred?: (newEmail: string) => void;
  auditActor?: AuditActorContext;
}

export const AuthorizedTeachersManager: React.FC<AuthorizedTeachersManagerProps> = ({
  teachers,
  teacherProfiles,
  ownerUid,
  currentTopAdminEmail,
  onTopAdminTransferred,
  auditActor,
}) => {
  const [showForm, setShowForm] = useState(false);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [roleTitle, setRoleTitle] = useState('معلم مادة');
  const [accessRole, setAccessRole] = useState<AccessRole>('teacher');
  const [teacherProfileId, setTeacherProfileId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Single Top Admin Email Transfer state
  const [showTopTransfer, setShowTopTransfer] = useState(false);
  const [newTopEmail, setNewTopEmail] = useState('');
  const [confirmTopEmail, setConfirmTopEmail] = useState('');
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferSuccess, setTransferSuccess] = useState<string | null>(null);
  const [transferring, setTransferring] = useState(false);

  const openNew = () => {
    setEditingDocId(null);
    setEmail('');
    setDisplayName('');
    setRoleTitle('معلم مادة');
    setAccessRole('teacher');
    setTeacherProfileId(teacherProfiles[0]?.id || '');
    setIsActive(true);
    setFormError(null);
    setShowForm(true);
  };

  const openEdit = (teacher: AuthorizedTeacher) => {
    const inferredRole: AccessRole =
      teacher.accessRole || (!teacher.teacherProfileId ? 'center_admin' : 'teacher');
    setEditingDocId(teacher.id);
    setEmail(teacher.email);
    setDisplayName(teacher.displayName);
    setRoleTitle(teacher.roleTitle);
    setAccessRole(inferredRole);
    setTeacherProfileId(teacher.teacherProfileId || '');
    setIsActive(teacher.isActive);
    setFormError(null);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setFormError('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }
    if (normalizedEmail.length > FIELD_LIMITS.emailMax) {
      setFormError('البريد الإلكتروني أطول من الحد المسموح.');
      return;
    }
    if (
      normalizedEmail === ADMIN_EMAIL.toLowerCase() &&
      normalizedEmail === currentTopAdminEmail.toLowerCase()
    ) {
      setFormError('هذا هو حساب الإدارة العليا الحالي ومفعل بشكل دائم ولا يحتاج للإضافة.');
      return;
    }
    if (normalizedEmail === currentTopAdminEmail.toLowerCase()) {
      setFormError('هذا هو بريد الإدارة العليا الحالي ولا يحتاج لإضافته في قائمة المعلمين.');
      return;
    }
    if (!displayName.trim()) {
      setFormError('يرجى إدخال اسم المعلم.');
      return;
    }
    if (accessRole === 'teacher' && !teacherProfileId) {
      setFormError('يجب ربط معلم المادة بملف معلم محدد لضمان عزله داخل مادته فقط.');
      return;
    }

    const docId = editingDocId || emailToTeacherDocId(normalizedEmail);
    const selectedProfile =
      accessRole === 'teacher'
        ? teacherProfiles.find((tp) => tp.id === teacherProfileId)
        : undefined;

    setSaving(true);
    const path = `authorized_teachers/${docId}`;
    try {
      const profileBinding = {
        accessRole,
        teacherProfileId: selectedProfile ? selectedProfile.id.slice(0, 128) : '',
        assignedSubject: selectedProfile ? selectedProfile.subject.slice(0, 120) : '',
        assignedTeacherName: selectedProfile ? selectedProfile.name.slice(0, 120) : '',
      };

      if (editingDocId) {
        await updateDoc(doc(db, 'authorized_teachers', editingDocId), {
          displayName: displayName.trim().slice(0, FIELD_LIMITS.fullNameMax),
          roleTitle: roleTitle.trim().slice(0, FIELD_LIMITS.roleTitleMax),
          isActive,
          ...profileBinding,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'authorized_teachers', docId), {
          email: normalizedEmail,
          displayName: displayName.trim().slice(0, FIELD_LIMITS.fullNameMax),
          roleTitle: roleTitle.trim().slice(0, FIELD_LIMITS.roleTitleMax),
          isActive,
          ...profileBinding,
          addedBy: ownerUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await recordAuditLog(auditActor, {
        action: 'permission_update',
        targetType: 'authorized_teacher',
        targetId: docId,
        targetName: displayName.trim(),
        teacherId: selectedProfile?.id || '',
        summary: `${editingDocId ? 'تحديث' : 'منح'} صلاحية ${
          accessRole === 'center_admin'
            ? 'مشرف عام للسنتر'
            : `معلم مادة (${selectedProfile?.subject || ''})`
        } للبريد ${normalizedEmail}`,
      });

      setShowForm(false);
      setEditingDocId(null);
    } catch (err) {
      handleFirestoreError(err, editingDocId ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (teacher: AuthorizedTeacher) => {
    const path = `authorized_teachers/${teacher.id}`;
    try {
      await updateDoc(doc(db, 'authorized_teachers', teacher.id), {
        isActive: !teacher.isActive,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog(auditActor, {
        action: 'permission_update',
        targetType: 'authorized_teacher',
        targetId: teacher.id,
        targetName: teacher.displayName,
        teacherId: teacher.teacherProfileId || '',
        summary: `${teacher.isActive ? 'إيقاف' : 'تفعيل'} دخول المعلم ${teacher.displayName}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDelete = async (teacher: AuthorizedTeacher) => {
    const path = `authorized_teachers/${teacher.id}`;
    try {
      await deleteDoc(doc(db, 'authorized_teachers', teacher.id));
      await recordAuditLog(auditActor, {
        action: 'permission_update',
        targetType: 'authorized_teacher',
        targetId: teacher.id,
        targetName: teacher.displayName,
        teacherId: teacher.teacherProfileId || '',
        summary: `إزالة صلاحية الدخول للبريد ${teacher.email}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleTransferTopAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setTransferError(null);
    setTransferSuccess(null);

    const nextNormalized = newTopEmail.trim().toLowerCase();
    const confirmNormalized = confirmTopEmail.trim().toLowerCase();

    if (!nextNormalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextNormalized)) {
      setTransferError('يرجى إدخال بريد إلكتروني صحيح للإدارة العليا الجديدة.');
      return;
    }
    if (nextNormalized.length > FIELD_LIMITS.emailMax) {
      setTransferError('البريد الإلكتروني أطول من الحد المسموح.');
      return;
    }
    if (nextNormalized !== confirmNormalized) {
      setTransferError('تأكيد البريد الإلكتروني غير متطابق.');
      return;
    }
    if (nextNormalized === currentTopAdminEmail.toLowerCase()) {
      setTransferError('هذا البريد هو حساب الإدارة العليا الحالي بالفعل.');
      return;
    }

    setTransferring(true);
    const path = 'center_settings/top_admin';
    try {
      await setDoc(doc(db, 'center_settings', 'top_admin'), {
        topAdminEmail: nextNormalized,
        previousAdminEmail: currentTopAdminEmail.toLowerCase(),
        updatedBy: ownerUid,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog(auditActor, {
        action: 'permission_update',
        targetType: 'top_admin',
        targetId: 'top_admin',
        targetName: nextNormalized,
        teacherId: '',
        summary: `نقل صلاحية الإدارة العليا الوحيدة من ${currentTopAdminEmail} إلى ${nextNormalized}`,
      });

      setTransferSuccess(
        `تم تبديل حساب الإدارة العليا إلى ${nextNormalized}. يمكنك الآن تسجيل الدخول بالبريد الجديد فوراً.`
      );
      setShowTopTransfer(false);
      setNewTopEmail('');
      setConfirmTopEmail('');
      onTopAdminTransferred?.(nextNormalized);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    } finally {
      setTransferring(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            الإدارة العليا وصلاحيات المعلمين
          </h2>
          <p className="text-sm text-[#4A5568]">
            تقتصر الإدارة العليا على حساب واحد فقط يتحكم بالمنصة وإضافة المعلمين، بينما يدخل كل معلم بمادته فقط عبر Gmail وكلمة مروره.
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] cursor-pointer whitespace-nowrap self-start sm:self-center"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة معلم مادة</span>
        </button>
      </div>

      {/* Single Top Admin Account Card + Email Swap Control */}
      <div className="bg-white border border-[#9E7221]/40 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs text-[#8A641E] font-semibold">
                <span>حساب الإدارة العليا (حساب واحد فقط للسنتر)</span>
              </div>
              <p className="font-mono text-sm font-semibold text-[#0F1E2E] mt-0.5" dir="ltr">
                {currentTopAdminEmail}
              </p>
              <p className="text-xs text-[#64748B] mt-1">
                الحساب الوحيد بصلاحية الإدارة العليا: يطلع على جميع البيانات ويضيف المعلمين ويغيّر بريد الإدارة العليا نفسه.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D6E52]">
              <Lock className="w-3.5 h-3.5" />
              <span>إدارة عليا وحيدة</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setShowTopTransfer((prev) => !prev);
                setTransferError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FAF5EB] border border-[#9E7221]/50 text-xs font-semibold text-[#0F1E2E] rounded-lg hover:bg-[#F3E9D4] cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-[#8A641E]" />
              <span>تبديل جيميل الإدارة العليا</span>
            </button>
          </div>
        </div>

        {transferSuccess && (
          <div className="p-3 rounded-lg bg-[#ECFDF5] border border-[#10B981]/30 text-xs text-[#065F46]">
            {transferSuccess}
          </div>
        )}

        {showTopTransfer && (
          <form
            onSubmit={handleTransferTopAdmin}
            className="pt-4 border-t border-[#E5E0D5] space-y-3"
          >
            <p className="text-xs text-[#8A641E] leading-relaxed">
              ملاحظة: الإدارة العليا هي حساب واحد فقط. بمجرد تعيين البريد الجديد تنتقل إليه كل صلاحيات الإدارة العليا فوراً ويتوقف هذا الحساب عن كونه الإدارة العليا.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  بريد Gmail الجديد للإدارة العليا *
                </label>
                <input
                  type="email"
                  required
                  maxLength={FIELD_LIMITS.emailMax}
                  value={newTopEmail}
                  onChange={(e) => setNewTopEmail(e.target.value)}
                  placeholder="new.admin@gmail.com"
                  dir="ltr"
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono text-left"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  تأكيد بريد Gmail الجديد *
                </label>
                <input
                  type="email"
                  required
                  maxLength={FIELD_LIMITS.emailMax}
                  value={confirmTopEmail}
                  onChange={(e) => setConfirmTopEmail(e.target.value)}
                  placeholder="أعد كتابة البريد الجديد..."
                  dir="ltr"
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono text-left"
                />
              </div>
            </div>
            {transferError && (
              <div className="p-2.5 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">
                {transferError}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTopTransfer(false)}
                className="px-4 py-2 border border-[#D8D1C4] text-xs rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={transferring}
                className="px-5 py-2 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
              >
                {transferring ? 'جاري النقل...' : 'تأكيد وتبديل الإدارة العليا'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              {editingDocId ? 'تعديل صلاحية معلم' : 'السماح لحساب Gmail جديد بدخول بوابة المعلم'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 text-[#64748B] hover:text-[#0F1E2E] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                البريد الإلكتروني (Gmail) *
              </label>
              <input
                type="email"
                required
                disabled={Boolean(editingDocId)}
                maxLength={FIELD_LIMITS.emailMax}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teacher@gmail.com"
                dir="ltr"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono disabled:opacity-60 text-left"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                الاسم / اللقب *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.fullNameMax}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="مثال: مستر أحمد كفافي"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                نوع الصلاحية (الدور) *
              </label>
              <select
                value={accessRole}
                onChange={(e) => {
                  const nextRole = e.target.value as AccessRole;
                  setAccessRole(nextRole);
                  if (nextRole === 'teacher' && !teacherProfileId && teacherProfiles[0]) {
                    setTeacherProfileId(teacherProfiles[0].id);
                  }
                  if (nextRole === 'center_admin') {
                    setRoleTitle('مشرف عام للسنتر');
                  } else if (roleTitle === 'مشرف عام للسنتر') {
                    setRoleTitle('معلم مادة');
                  }
                }}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold"
              >
                <option value="teacher">معلم مادة (مادته فقط + باسورد)</option>
                <option value="center_admin">مشرف عام للسنتر (إدارة كاملة)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                المسمى الوظيفي *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.roleTitleMax}
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="معلم مادة / مشرف"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1.5">
                {accessRole === 'teacher' ? 'ملف المعلم ومادته *' : 'نطاق الإدارة'}
              </label>
              {accessRole === 'teacher' ? (
                <select
                  required
                  value={teacherProfileId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setTeacherProfileId(id);
                    const found = teacherProfiles.find((tp) => tp.id === id);
                    if (found && !displayName.trim()) {
                      setDisplayName(found.name);
                    }
                  }}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                >
                  <option value="">اختر ملف المعلم...</option>
                  {teacherProfiles.map((tp) => (
                    <option key={tp.id} value={tp.id}>
                      {tp.name} — {tp.subject}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="px-3.5 py-2 bg-[#F3F0EA] border border-[#D8D1C4] rounded-lg text-xs text-[#0B3B32] font-semibold">
                  وصول كامل لجميع أقسام السنتر
                </div>
              )}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="accent-[#9E7221] w-4 h-4"
            />
            <span>تفعيل الصلاحية فوراً (يستطيع تسجيل الدخول عبر Gmail ثم كلمة مرور صفحته)</span>
          </label>

          {formError && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">{formError}</div>
          )}

          <div className="flex justify-end gap-3 pt-2 border-t border-[#E5E0D5]">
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
              className="px-6 py-2 bg-[#0B3B32] text-white text-sm font-semibold rounded-lg hover:bg-[#134E42] disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'جاري الحفظ...' : editingDocId ? 'حفظ التعديلات' : 'منح الصلاحية'}
            </button>
          </div>
        </form>
      )}

      {/* Allowlist Table */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl overflow-hidden">
        {teachers.length === 0 ? (
          <div className="p-12 text-center">
            <UserCheck className="w-9 h-9 text-[#9E7221] mx-auto mb-3" />
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              لم تُضف أي حسابات إضافية بعد
            </h3>
            <p className="mt-1 text-sm text-[#64748B]">
              حالياً حسابك الرئيسي فقط هو المسموح له بالدخول. اضغط على "إضافة بريد مصرح له" لإضافة معلم وربطه بمادته.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead>
                <tr className="bg-[#F7F4EE] border-b border-[#E5E0D5] text-xs font-semibold text-[#4A5568]">
                  <th className="py-3 px-4">الاسم</th>
                  <th className="py-3 px-4">البريد الإلكتروني</th>
                  <th className="py-3 px-4">الدور ونطاق العزل</th>
                  <th className="py-3 px-4">حالة الدخول</th>
                  <th className="py-3 px-4">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E0D5] text-sm">
                {teachers.map((t) => {
                  const role: AccessRole =
                    t.accessRole || (!t.teacherProfileId ? 'center_admin' : 'teacher');
                  return (
                    <tr key={t.id} className="hover:bg-[#FAF8F5]">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#0F1E2E]">{t.displayName}</div>
                        <div className="text-xs text-[#64748B]">{t.roleTitle}</div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-[#334155]" dir="ltr">
                        {t.email}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#4A5568]">
                        {role === 'center_admin' ? (
                          <span className="font-semibold text-[#0D6E52]">مشرف عام للسنتر</span>
                        ) : t.assignedTeacherName ? (
                          <span className="font-semibold text-[#8A641E]">
                            معلم معزول: {t.assignedTeacherName} · {t.assignedSubject}
                          </span>
                        ) : (
                          <span className="text-[#B91C1C]">معلم غير مربوط بملف بعد</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold">
                        {t.isActive ? (
                          <span className="text-[#0D6E52]">مفعل · مسموح بالدخول</span>
                        ) : (
                          <span className="text-[#B91C1C]">موقوف · محظور من الدخول</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleActive(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-medium rounded hover:bg-[#F3F0EA] cursor-pointer"
                          >
                            {t.isActive ? (
                              <>
                                <UserX className="w-3.5 h-3.5 text-[#B91C1C]" />
                                <span>إيقاف</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5 text-[#0D6E52]" />
                                <span>تفعيل</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(t)}
                            className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                            title="تعديل"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(t)}
                            className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                            title="إزالة الصلاحية"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
