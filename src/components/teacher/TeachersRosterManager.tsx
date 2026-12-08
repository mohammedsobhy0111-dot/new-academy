import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Edit3,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  UserCircle2,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import {
  createDocId,
  DEFAULT_TEACHER_PROFILES,
  FIELD_LIMITS,
  SUBJECT_OPTIONS,
  type TeacherProfile,
} from '../../types';

export interface ScopedTeacherContext {
  id: string;
  name: string;
  subject: string;
}

interface TeachersRosterManagerProps {
  profiles: TeacherProfile[];
  ownerId: string;
  isPrimaryOwner?: boolean;
  scopedTeacherId?: string | null;
  configuredPasscodeIds?: string[];
  onRefreshPasscodes?: () => void;
}

async function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('الملف المختار ليس صورة صالحة.'));
      img.onload = () => {
        const maxWidth = 360;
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
        while (dataUrl.length > 185000 && quality > 0.35) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 185000) {
          reject(new Error('حجم الصورة كبير جداً. يرجى اختيار صورة أصغر.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const TeachersRosterManager: React.FC<TeachersRosterManagerProps> = ({
  profiles,
  ownerId,
  isPrimaryOwner = false,
  scopedTeacherId = null,
  configuredPasscodeIds = [],
  onRefreshPasscodes,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState('');
  const [subject, setSubject] = useState<string>(SUBJECT_OPTIONS[0]);
  const [customSubject, setCustomSubject] = useState('');
  const [title, setTitle] = useState('');
  const [bio, setBio] = useState('');
  const [highlights, setHighlights] = useState('');
  const [phone, setPhone] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [displayOrder, setDisplayOrder] = useState(1);
  const [isVisible, setIsVisible] = useState(true);
  const [saving, setSaving] = useState(false);
  const [seedingDefaults, setSeedingDefaults] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Per-teacher passcode editor state (Primary Owner for all, Scoped teacher for self-service)
  const [passcodeEditorId, setPasscodeEditorId] = useState<string | null>(null);
  const [currentPasscodeInput, setCurrentPasscodeInput] = useState('');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeSaving, setPasscodeSaving] = useState(false);
  const [passcodeFeedback, setPasscodeFeedback] = useState<string | null>(null);

  // Merge Firestore profiles with the 3 core teachers so they always show cleanly
  const mergedTeachers = useMemo(() => {
    const byId = new Map<string, TeacherProfile>();
    DEFAULT_TEACHER_PROFILES.forEach((d) => byId.set(d.id, d));
    profiles.forEach((p) => byId.set(p.id, p));
    const list = Array.from(byId.values()).sort((a, b) => a.displayOrder - b.displayOrder);
    if (scopedTeacherId) {
      return list.filter((t) => t.id === scopedTeacherId);
    }
    return list;
  }, [profiles, scopedTeacherId]);

  const savedIds = useMemo(() => new Set(profiles.map((p) => p.id)), [profiles]);
  const configuredSet = useMemo(() => new Set(configuredPasscodeIds), [configuredPasscodeIds]);

  const applySubjectToForm = (rawSub: string) => {
    const trimmed = rawSub.trim();
    const matched = SUBJECT_OPTIONS.find(
      (opt) => opt === trimmed || trimmed.startsWith(opt)
    );
    if (matched && trimmed === matched) {
      setSubject(matched);
      setCustomSubject('');
    } else if (trimmed) {
      setSubject('__custom__');
      setCustomSubject(trimmed);
    } else {
      setSubject(SUBJECT_OPTIONS[0]);
      setCustomSubject('');
    }
  };

  const openEdit = (t: TeacherProfile) => {
    setErrorMsg(null);
    setEditingId(t.id);
    setName(t.name);
    applySubjectToForm(t.subject);
    setTitle(t.title || '');
    setBio(t.bio || '');
    setHighlights(t.highlights || '');
    setPhone(t.phone || '');
    setPhotoUrl(t.photoUrl || '');
    setDisplayOrder(t.displayOrder);
    setIsVisible(t.isVisible);
    setShowForm(true);
  };

  const openNew = () => {
    setErrorMsg(null);
    setEditingId(null);
    setName('');
    setSubject(SUBJECT_OPTIONS[0]);
    setCustomSubject('');
    setTitle('هيئة التدريس · نيو أكاديمي');
    setBio('');
    setHighlights('');
    setPhone('');
    setPhotoUrl('');
    setDisplayOrder(mergedTeachers.length + 1);
    setIsVisible(true);
    setShowForm(true);
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const compressed = await compressAvatarFile(file);
      setPhotoUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر رفع الصورة.');
    }
  };

  const resolvedSubject =
    subject === '__custom__' ? customSubject.trim() : subject.trim();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !resolvedSubject) return;
    setSaving(true);
    setErrorMsg(null);

    const id = editingId || createDocId('tch');
    const existsInDb = Boolean(editingId && savedIds.has(editingId));
    const path = `teacher_profiles/${id}`;

    try {
      const basePayload = {
        name: name.trim().slice(0, FIELD_LIMITS.fullNameMax),
        subject: resolvedSubject.slice(0, FIELD_LIMITS.fullNameMax),
        title: title.trim().slice(0, FIELD_LIMITS.fullNameMax),
        bio: bio.trim().slice(0, 1500),
        highlights: highlights.trim().slice(0, 600),
        phone: phone.trim().slice(0, FIELD_LIMITS.parentPhoneMax),
        photoUrl: photoUrl.slice(0, 195000),
        displayOrder: Math.max(0, Math.min(100, Number(displayOrder) || 1)),
        isVisible,
        updatedBy: ownerId,
        updatedAt: serverTimestamp(),
      };

      if (existsInDb) {
        await updateDoc(doc(db, 'teacher_profiles', id), basePayload);
      } else {
        await setDoc(doc(db, 'teacher_profiles', id), {
          ...basePayload,
          createdAt: serverTimestamp(),
        });
      }
      setShowForm(false);
    } catch (err) {
      handleFirestoreError(err, existsInDb ? OperationType.UPDATE : OperationType.CREATE, path);
    } finally {
      setSaving(false);
    }
  };

  const handleSeedCoreTeachers = async () => {
    setSeedingDefaults(true);
    try {
      for (const t of DEFAULT_TEACHER_PROFILES) {
        if (!savedIds.has(t.id)) {
          await setDoc(doc(db, 'teacher_profiles', t.id), {
            name: t.name,
            subject: t.subject,
            title: t.title || '',
            bio: t.bio || '',
            highlights: t.highlights || '',
            phone: t.phone || '',
            photoUrl: t.photoUrl || '',
            displayOrder: t.displayOrder,
            isVisible: true,
            updatedBy: ownerId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'teacher_profiles');
    } finally {
      setSeedingDefaults(false);
    }
  };

  const handleToggleVisible = async (t: TeacherProfile) => {
    const path = `teacher_profiles/${t.id}`;
    try {
      if (savedIds.has(t.id)) {
        await updateDoc(doc(db, 'teacher_profiles', t.id), {
          isVisible: !t.isVisible,
          updatedBy: ownerId,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'teacher_profiles', t.id), {
          name: t.name,
          subject: t.subject,
          title: t.title || '',
          bio: t.bio || '',
          highlights: t.highlights || '',
          phone: t.phone || '',
          photoUrl: t.photoUrl || '',
          displayOrder: t.displayOrder,
          isVisible: !t.isVisible,
          updatedBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleDelete = async (t: TeacherProfile) => {
    if (!savedIds.has(t.id)) return;
    const path = `teacher_profiles/${t.id}`;
    try {
      await deleteDoc(doc(db, 'teacher_profiles', t.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  };

  const handleSavePasscode = async (teacherId: string) => {
    if (passcodeInput.trim().length < 4) {
      setPasscodeFeedback('يجب أن تتكون كلمة المرور الجديدة من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    const isSelfUpdate = !isPrimaryOwner && configuredSet.has(teacherId);
    if (isSelfUpdate && !currentPasscodeInput.trim()) {
      setPasscodeFeedback('يرجى إدخال كلمة المرور الحالية أولاً.');
      return;
    }
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setPasscodeSaving(true);
    setPasscodeFeedback(null);
    try {
      const token = await currentUser.getIdToken();
      const resp = await fetch('/api/teachers/set-passcode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          teacherId,
          password: passcodeInput.trim(),
          ...(isSelfUpdate ? { currentPassword: currentPasscodeInput.trim() } : {}),
        }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        setPasscodeFeedback(data.error || 'تعذر حفظ كلمة المرور.');
        return;
      }
      setPasscodeEditorId(null);
      setCurrentPasscodeInput('');
      setPasscodeInput('');
      setPasscodeFeedback('تم حفظ كلمة مرور ملفك بنجاح.');
      onRefreshPasscodes?.();
    } catch {
      setPasscodeFeedback('حدث خطأ في الاتصال بالخادم.');
    } finally {
      setPasscodeSaving(false);
    }
  };

  const handleRemovePasscode = async (teacherId: string) => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setPasscodeSaving(true);
    setPasscodeFeedback(null);
    try {
      const token = await currentUser.getIdToken();
      const resp = await fetch('/api/teachers/remove-passcode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ teacherId }),
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        setPasscodeFeedback(data.error || 'تعذر إزالة كلمة المرور.');
        return;
      }
      setPasscodeEditorId(null);
      setPasscodeInput('');
      onRefreshPasscodes?.();
    } catch {
      setPasscodeFeedback('حدث خطأ في الاتصال بالخادم.');
    } finally {
      setPasscodeSaving(false);
    }
  };

  const missingCoreDefaults =
    !scopedTeacherId && DEFAULT_TEACHER_PROFILES.some((d) => !savedIds.has(d.id));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            {scopedTeacherId ? 'ملفي الشخصي والنبذة التعريفية' : 'فريق معلمي نيو أكاديمي وكلمات مرور الملفات'}
          </h2>
          <p className="text-sm text-[#4A5568]">
            {scopedTeacherId
              ? 'حدّث بياناتك وصورتك ونبذتك التعريفية لتظهر بوضوح في واجهة السنتر الرئيسية.'
              : 'كل معلم يختار مادته ويكتب نبذته التعريفية، ويمكن لمشرف السنتر تعيين كلمة مرور خاصة لملف كل معلم.'}
          </p>
        </div>

        {!scopedTeacherId && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {missingCoreDefaults && (
              <button
                type="button"
                onClick={handleSeedCoreTeachers}
                disabled={seedingDefaults}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] text-xs font-semibold rounded-lg hover:bg-[#F3ECD9] cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4" />
                <span>{seedingDefaults ? 'جاري الحفظ...' : 'اعتماد وحفظ الـ 3 معلمين الآن'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة معلم جديد</span>
            </button>
          </div>
        )}
      </div>

      {passcodeFeedback && (
        <div className="p-3 rounded-lg bg-[#FAF5EB] border border-[#9E7221]/30 text-xs font-semibold text-[#8A641E] flex items-center justify-between">
          <span>{passcodeFeedback}</span>
          <button type="button" onClick={() => setPasscodeFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSave}
          className="bg-white border border-[#9E7221]/50 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E5E0D5]">
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              {editingId ? `تعديل بطاقة: ${name}` : 'إضافة معلم جديد'}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-[#64748B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] text-xs text-[#B91C1C]">{errorMsg}</div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                اسم المعلم *
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثال: مستر محمد صبحي"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                المادة الدراسية *
              </label>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-semibold"
              >
                {SUBJECT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
                <option value="__custom__">مادة أخرى / تخصص مخصص</option>
              </select>
              {subject === '__custom__' && (
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={customSubject}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  placeholder="اكتب اسم المادة..."
                  className="mt-2 w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                الصفة أو اللقب المهني
              </label>
              <input
                type="text"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: كبير معلمي المادة · سنتر نيو أكاديمي"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  رقم التواصل (اختياري)
                </label>
                <input
                  type="tel"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="010xxxxxxxx"
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  ترتيب العرض
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(Number(e.target.value) || 1)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm font-mono"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                نبذة عن المدرس وخبراته وطريقة شرحه *
              </label>
              <textarea
                rows={4}
                maxLength={1500}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="اكتب نبذة تعريفية عن المدرس، سنوات الخبرة، المؤهل العلمي، وما يميز حصصه في نيو أكاديمي..."
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm leading-relaxed"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                أبرز المميزات ونظام المتابعة (افصل بينها بنقطة ·)
              </label>
              <input
                type="text"
                maxLength={600}
                value={highlights}
                onChange={(e) => setHighlights(e.target.value)}
                placeholder="مثال: شرح مبسط · امتحانات أسبوعية · متابعة ولي الأمر"
                className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
              />
            </div>

            {/* Teacher Photo */}
            <div className="md:col-span-2 p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={name}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-xl object-cover border border-[#D8D1C4]"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-[#0F1E2E] text-[#D4A94E] flex items-center justify-center">
                    <UserCircle2 className="w-7 h-7" />
                  </div>
                )}
                <div>
                  <p className="text-xs font-bold text-[#0F1E2E]">صورة المدرس الشخصية</p>
                  <p className="text-[11px] text-[#64748B]">تظهر في بطاقة التعريف داخل الصفحة الرئيسية</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-semibold text-[#0F1E2E] cursor-pointer hover:bg-[#F3F0EA]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>رفع صورة</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                  />
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="px-3 py-2 text-xs text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                  >
                    إزالة الصورة
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#E5E0D5]">
            <label className="inline-flex items-center gap-2 text-xs text-[#0F1E2E] cursor-pointer">
              <input
                type="checkbox"
                checked={isVisible}
                onChange={(e) => setIsVisible(e.target.checked)}
                className="accent-[#9E7221] w-4 h-4"
              />
              <span>إظهار بطاقة المعلم في الصفحة الرئيسية للطلاب</span>
            </label>

            <div className="flex items-center gap-3">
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
                className="px-6 py-2 bg-[#0F1E2E] text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ بيانات المعلم'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Teacher Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {mergedTeachers.map((teacher) => {
          const isSaved = savedIds.has(teacher.id);
          const hasPasscode = configuredSet.has(teacher.id);
          const editingPasscodeHere = passcodeEditorId === teacher.id;

          return (
            <div
              key={teacher.id}
              className={`bg-white border rounded-xl p-6 flex flex-col justify-between gap-4 ${
                teacher.isVisible ? 'border-[#E5E0D5]' : 'border-dashed border-[#CBD5E1] opacity-75'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {teacher.photoUrl ? (
                      <img
                        src={teacher.photoUrl}
                        alt={teacher.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-xl object-cover border border-[#E5E0D5] shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-[#0F1E2E] text-[#D4A94E] flex items-center justify-center shrink-0">
                        <GraduationCap className="w-6 h-6" />
                      </div>
                    )}
                    <div>
                      <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
                        {teacher.name}
                      </h3>
                      <p className="text-xs font-semibold text-[#8A641E]">{teacher.subject}</p>
                    </div>
                  </div>
                </div>

                {teacher.title && (
                  <p className="text-xs text-[#64748B]">{teacher.title}</p>
                )}

                <p className="text-sm text-[#334155] leading-relaxed">
                  {teacher.bio || 'لم تُكتب نبذة بعد — اضغط تعديل لكتابة النبذة.'}
                </p>

                {teacher.highlights && (
                  <p className="text-xs text-[#0D6E52] font-medium pt-1">
                    {teacher.highlights}
                  </p>
                )}

                {(isPrimaryOwner || scopedTeacherId === teacher.id) && (
                  <div className="pt-2 border-t border-[#E5E0D5]/70 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          hasPasscode ? 'text-[#0D6E52]' : 'text-[#64748B]'
                        }`}
                      >
                        {hasPasscode ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {hasPasscode ? 'محمي بكلمة مرور خاصة' : 'بدون كلمة مرور للملف'}
                        </span>
                      </span>

                      <button
                        type="button"
                        onClick={() => {
                          setPasscodeEditorId(editingPasscodeHere ? null : teacher.id);
                          setCurrentPasscodeInput('');
                          setPasscodeInput('');
                        }}
                        className="inline-flex items-center gap-1 text-[#8A641E] font-semibold hover:underline cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>{hasPasscode ? 'تغيير الباسورد' : 'تعيين باسورد'}</span>
                      </button>
                    </div>

                    {editingPasscodeHere && (
                      <div className="p-2.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg space-y-2">
                        {!isPrimaryOwner && hasPasscode && (
                          <input
                            type="password"
                            value={currentPasscodeInput}
                            onChange={(e) => setCurrentPasscodeInput(e.target.value)}
                            placeholder="كلمة المرور الحالية..."
                            className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded text-xs"
                          />
                        )}
                        <input
                          type="password"
                          value={passcodeInput}
                          onChange={(e) => setPasscodeInput(e.target.value)}
                          placeholder="أدخل كلمة مرور جديدة (4 أحرف/أرقام+)..."
                          className="w-full px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded text-xs"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={passcodeSaving}
                            onClick={() => handleSavePasscode(teacher.id)}
                            className="flex-1 py-1.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded cursor-pointer disabled:opacity-50"
                          >
                            {passcodeSaving ? 'حفظ...' : 'حفظ الباسورد'}
                          </button>
                          {isPrimaryOwner && hasPasscode && (
                            <button
                              type="button"
                              disabled={passcodeSaving}
                              onClick={() => handleRemovePasscode(teacher.id)}
                              className="px-2.5 py-1.5 border border-[#FECACA] text-[#B91C1C] text-xs font-semibold rounded cursor-pointer hover:bg-[#FEF2F2]"
                            >
                              إزالة
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-[#E5E0D5] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openEdit(teacher)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>تعديل وكتابة النبذة</span>
                </button>

                {!scopedTeacherId && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleVisible(teacher)}
                      title={teacher.isVisible ? 'إخفاء من البوابة' : 'إظهار في البوابة'}
                      className="p-1.5 text-[#4A5568] hover:bg-[#F3F0EA] rounded cursor-pointer"
                    >
                      {teacher.isVisible ? (
                        <Eye className="w-4 h-4 text-[#0D6E52]" />
                      ) : (
                        <EyeOff className="w-4 h-4 text-[#64748B]" />
                      )}
                    </button>
                    {isSaved && (
                      <button
                        type="button"
                        onClick={() => handleDelete(teacher)}
                        title="حذف"
                        className="p-1.5 text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
