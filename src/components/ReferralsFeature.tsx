export const PROSPECTS_COLLECTION = 'prospective_parents';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmDelete } from './ConfirmDeleteDialog';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Copy,
  GraduationCap,
  Link2,
  MessageCircle,
  Phone,
  Plus,
  Settings2,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import { DEFAULT_GRADE_OPTIONS } from '../types/center';

/* ===== referrals model, defaults and helpers ===== */
export const REFERRAL_CODES_COLLECTION = 'referral_codes';
export const REFERRAL_SETTINGS_COLLECTION = 'referral_settings';

export const DEFAULT_PROSPECT_STATUSES = ['مهتم', 'اتكلمنا', 'سجّل', 'اعتذر'];

export type ProspectStatus = string;

export interface ProspectiveParent {
  id: string;
  parentName: string;
  parentPhone: string;
  studentName?: string;
  gradeLevel?: string;
  status: ProspectStatus;
  notes?: string;
  source: 'manual' | 'referral';
  referredByParentId?: string;
  referredByName?: string;
  referredByPhone?: string;
  referralCode?: string;
  ownerId: string;
  teacherId?: string;
  linkedStudentId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReferralCodeDoc {
  code: string;
  parentId: string;
  parentName: string;
  active: boolean;
  ownerId: string;
  createdAt?: unknown;
}

export interface ReferralSettings {
  statuses: ProspectStatus[];
  tabLabel: string;
  headline: string;
  subheadline: string;
  whatsappMessageTemplate: string;
  welcomeMessageTemplate: string;
  allowProspectReferrals: boolean;
  maxExtraReferrals: number;
  requireStudentName: boolean;
  requireGrade: boolean;
  defaultFeeAmount: number;
  followUpDays: number;
}

export const DEFAULT_REFERRAL_SETTINGS: ReferralSettings = {
  statuses: [...DEFAULT_PROSPECT_STATUSES],
  tabLabel: 'أولياء الأمور المرشحين',
  headline: 'أولياء الأمور المرشحين والترشيحات',
  subheadline: 'كل ولي أمر كلّمك وسجّل هنا. ابعتله لينك الترشيح، وكل واحد يجيبه يتحسب في عدّاده.',
  whatsappMessageTemplate:
    'أهلاً {اسم}، أنا من سنتر نيو أكاديمي. بنرشح لك فرصة تسجيل ابنك معانا، ولو حابب تعرف التفاصيل أو تحجز مكان، سجّل بياناتك من اللينك ده: {رابط}',
  welcomeMessageTemplate:
    'أهلاً بك في سنتر نيو أكاديمي. تم تسجيل الطالب {اسم_الطالب} بكود {كود_الطالب}، وده شيت المتابعة الخاص بيه، وهنكون معاكم خطوة بخطوة.',
  allowProspectReferrals: true,
  maxExtraReferrals: 5,
  requireStudentName: false,
  requireGrade: false,
  defaultFeeAmount: 200,
  followUpDays: 3,
};

export function buildReferralCode(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

export function buildReferralLink(code: string): string {
  if (typeof window === 'undefined') return `/?ref=${code}`;
  return `${window.location.origin}${window.location.pathname}?ref=${code}`;
}

export function fillMessageTemplate(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (acc, [key, value]) => acc.split(`{${key}}`).join(value || ''),
    template || ''
  );
}

export function normalizeEgyptPhone(raw: string): string {
  const digits = (raw || '').replace(/[^\d+]/g, '');
  const bare = digits.replace(/^\+/, '');
  if (bare.startsWith('20')) return `+${bare}`;
  if (bare.startsWith('0')) return `+20${bare.slice(1)}`;
  return bare ? `+20${bare}` : '';
}

export function buildWhatsAppLink(phone: string, message: string): string {
  const target = normalizeEgyptPhone(phone).replace(/^\+/, '');
  return `https://wa.me/${target}?text=${encodeURIComponent(message)}`;
}


/* ===== admin: prospects and referrals manager ===== */

interface ProspectsReferralsManagerProps {
  ownerId: string;
  teacherId?: string | null;
  isCenterAdmin?: boolean;
  onGoToStudents?: () => void;
}

const emptyForm = {
  parentName: '',
  parentPhone: '',
  studentName: '',
  gradeLevel: DEFAULT_GRADE_OPTIONS[3] as string,
  status: DEFAULT_REFERRAL_SETTINGS.statuses[0],
  referredByName: '',
  notes: '',
};

export const ProspectsReferralsManager: React.FC<ProspectsReferralsManagerProps> = ({
  ownerId,
  teacherId = null,
  isCenterAdmin = false,
  onGoToStudents,
}) => {
  const [prospects, setProspects] = useState<ProspectiveParent[]>([]);
  const [settings, setSettings] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeLink, setActiveLink] = useState<{ prospect: ProspectiveParent; link: string } | null>(
    null
  );

  useEffect(() => {
    if (!ownerId) return;
    setLoading(true);
    const q = query(collection(db, PROSPECTS_COLLECTION), where('ownerId', '==', ownerId));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: ProspectiveParent[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            parentName: String(data.parentName || ''),
            parentPhone: String(data.parentPhone || ''),
            studentName: (data.studentName as string) || '',
            gradeLevel: (data.gradeLevel as string) || '',
            status: String(data.status || settings.statuses[0]),
            notes: (data.notes as string) || '',
            source: (data.source as 'manual' | 'referral') || 'manual',
            referredByParentId: data.referredByParentId as string | undefined,
            referredByName: data.referredByName as string | undefined,
            referredByPhone: data.referredByPhone as string | undefined,
            referralCode: data.referralCode as string | undefined,
            ownerId: String(data.ownerId || ownerId),
            teacherId: data.teacherId as string | undefined,
            linkedStudentId: data.linkedStudentId as string | undefined,
          };
        });
        rows.sort((a, b) => a.parentName.localeCompare(b.parentName, 'ar'));
        setProspects(rows);
        setLoading(false);
      },
      (err) => {
        console.error('prospects listener', err);
        setError('تعذّر تحميل قائمة أولياء الأمور المرشحين.');
        setLoading(false);
      }
    );
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId]);

  useEffect(() => {
    if (!ownerId) return;
    const ref = doc(db, REFERRAL_SETTINGS_COLLECTION, ownerId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          setSettings(DEFAULT_REFERRAL_SETTINGS);
          return;
        }
        const data = snap.data() as Partial<ReferralSettings>;
        setSettings({
          ...DEFAULT_REFERRAL_SETTINGS,
          ...data,
          statuses:
            Array.isArray(data.statuses) && data.statuses.length > 0
              ? data.statuses
              : DEFAULT_REFERRAL_SETTINGS.statuses,
        });
      },
      () => setSettings(DEFAULT_REFERRAL_SETTINGS)
    );
    return () => unsub();
  }, [ownerId]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    settings.statuses.forEach((s) => {
      map[s] = 0;
    });
    prospects.forEach((p) => {
      map[p.status] = (map[p.status] || 0) + 1;
    });
    return map;
  }, [prospects, settings.statuses]);

  const referrers = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; count: number; brought: string[] }>();
    prospects.forEach((p) => {
      if (!p.referredByParentId) return;
      const key = p.referredByParentId;
      const entry =
        map.get(key) ||
        {
          name: p.referredByName || 'ولي أمر',
          phone: p.referredByPhone || '',
          count: 0,
          brought: [] as string[],
        };
      entry.count += 1;
      entry.brought.push(p.studentName || p.parentName);
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [prospects]);

  const registeredCount = counts['سجّل'] || 0;

  const saveSettings = useCallback(
    async (next: ReferralSettings) => {
      if (!ownerId) return;
      setSettings(next);
      try {
        await setDoc(doc(db, REFERRAL_SETTINGS_COLLECTION, ownerId), next, { merge: true });
        setNotice('تم حفظ الإعدادات.');
      } catch (err) {
        console.error(err);
        setError('تعذّر حفظ الإعدادات.');
      }
    },
    [ownerId]
  );

  const ensureReferralCode = useCallback(
    async (prospect: ProspectiveParent): Promise<string> => {
      if (prospect.referralCode) return prospect.referralCode;
      const code = buildReferralCode();
      await setDoc(doc(db, REFERRAL_CODES_COLLECTION, code), {
        code,
        parentId: prospect.id,
        parentName: prospect.parentName,
        active: true,
        ownerId,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, PROSPECTS_COLLECTION, prospect.id), {
        referralCode: code,
        updatedAt: serverTimestamp(),
      });
      return code;
    },
    [ownerId]
  );

  const openReferralLink = useCallback(
    async (prospect: ProspectiveParent) => {
      setError(null);
      try {
        const code = await ensureReferralCode(prospect);
        setActiveLink({ prospect, link: buildReferralLink(code) });
      } catch (err) {
        console.error(err);
        setError('تعذّر إنشاء رابط الترشيح.');
      }
    },
    [ensureReferralCode]
  );

  const addProspect = useCallback(async () => {
    if (!ownerId) return;
    if (!form.parentName.trim() || !form.parentPhone.trim()) {
      setError('اسم ولي الأمر ورقم التليفون مطلوبين.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const id = `pros_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const code = buildReferralCode();
      const batch = writeBatch(db);
      batch.set(doc(db, PROSPECTS_COLLECTION, id), {
        parentName: form.parentName.trim(),
        parentPhone: form.parentPhone.trim(),
        studentName: form.studentName.trim(),
        gradeLevel: form.gradeLevel,
        status: form.status,
        notes: form.notes.trim(),
        source: 'manual',
        referredByName: form.referredByName.trim(),
        referralCode: code,
        ownerId,
        teacherId: teacherId || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, REFERRAL_CODES_COLLECTION, code), {
        code,
        parentId: id,
        parentName: form.parentName.trim(),
        active: true,
        ownerId,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setForm({ ...emptyForm, status: settings.statuses[0] });
      setShowForm(false);
      setNotice('تمت إضافة ولي الأمر المرشح.');
    } catch (err) {
      console.error(err);
      setError('تعذّرت إضافة ولي الأمر المرشح.');
    } finally {
      setSaving(false);
    }
  }, [form, ownerId, settings.statuses, teacherId]);

  const changeStatus = useCallback(async (prospect: ProspectiveParent, status: string) => {
    try {
      await updateDoc(doc(db, PROSPECTS_COLLECTION, prospect.id), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error(err);
      setError('تعذّر تحديث الحالة.');
    }
  }, []);

  const removeProspect = useCallback(async (prospect: ProspectiveParent) => {
    confirmDelete({
      label: `ولي الأمر المرشح «${prospect.parentName || prospect.parentPhone || ''}»`,
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, PROSPECTS_COLLECTION, prospect.id));
          setNotice('تم حذف ولي الأمر المرشح.');
        } catch (err) {
          console.error(err);
          setError('تعذّر الحذف.');
        }
      },
    });
  }, []);

  const promoteToStudent = useCallback(
    async (prospect: ProspectiveParent) => {
      if (!ownerId) return;
      setError(null);
      try {
        const studentId = `std_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const batch = writeBatch(db);
        batch.set(doc(db, 'students', studentId), {
          fullName: prospect.studentName || prospect.parentName,
          studentCode: '',
          gradeLevel: prospect.gradeLevel || '',
          groupName: '',
          studentPhone: '',
          parentName: prospect.parentName,
          parentPhone: prospect.parentPhone,
          academicStatus: 'لم يُقيَّم بعد',
          tuitionStatus: 'غير مدفوع',
          tuitionAmountDue: Number(settings.defaultFeeAmount) || 0,
          tuitionAmountPaid: 0,
          attendanceNote: '',
          generalNote: prospect.notes || '',
          teacherId: prospect.teacherId || teacherId || '',
          assignedTeacherIds: prospect.teacherId || teacherId ? [prospect.teacherId || teacherId || ''] : [],
          ownerId,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, PROSPECTS_COLLECTION, prospect.id), {
          status: 'سجّل',
          linkedStudentId: studentId,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setNotice('تم نقل ولي الأمر إلى قائمة الطلاب.');
      } catch (err) {
        console.error(err);
        setError('تعذّر نقل ولي الأمر إلى الطلاب.');
      }
    },
    [ownerId, settings.defaultFeeAmount, teacherId]
  );

  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('تم النسخ.');
    } catch {
      setError('تعذّر النسخ من المتصفح.');
    }
  }, []);

  const messageFor = useCallback(
    (prospect: ProspectiveParent, link: string) =>
      fillMessageTemplate(settings.whatsappMessageTemplate, {
        'اسم': prospect.parentName,
        'رابط': link,
      }),
    [settings.whatsappMessageTemplate]
  );

  return (
    <div dir="rtl" className="space-y-4">
      <div className="rounded-2xl bg-[#0B3B32] text-white p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-lg font-bold">{settings.headline}</h2>
            <p className="text-xs text-[#C9E4DC] mt-1 max-w-2xl">{settings.subheadline}</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white text-[#0B3B32] px-3 py-2 text-xs font-bold"
            >
              <Plus className="w-4 h-4" /> إضافة ولي أمر مرشح
            </button>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/40 px-3 py-2 text-xs font-bold"
            >
              <Settings2 className="w-4 h-4" /> الإعدادات
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}><X className="w-4 h-4" /></button>
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#E5E0D5] bg-white p-3">
          <div className="text-[11px] text-[#64748B]">إجمالي المرشحين</div>
          <div className="text-2xl font-bold text-[#0F1E2E] tabular-nums">{prospects.length}</div>
        </div>
        {settings.statuses.slice(0, 3).map((s) => (
          <div key={s} className="rounded-xl border border-[#E5E0D5] bg-white p-3">
            <div className="text-[11px] text-[#64748B]">{s}</div>
            <div className="text-2xl font-bold text-[#0B3B32] tabular-nums">{counts[s] || 0}</div>
          </div>
        ))}
        <div className="rounded-xl border border-[#E5E0D5] bg-white p-3">
          <div className="text-[11px] text-[#64748B]">اتحوّلوا لطلاب</div>
          <div className="text-2xl font-bold text-[#0F1E2E] tabular-nums">{registeredCount}</div>
        </div>
      </div>

      {showSettings && (
        <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F5] p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-[#334155]">
              اسم التاب
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={settings.tabLabel}
                onChange={(e) => setSettings({ ...settings, tabLabel: e.target.value })}
              />
            </label>
            <label className="text-xs font-semibold text-[#334155]">
              الحالات (مفصولة بفاصلة)
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={settings.statuses.join('، ')}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    statuses: e.target.value
                      .split(/[،,]/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
            <label className="text-xs font-semibold text-[#334155]">
              المصروف الشهري الافتراضي (ج.م)
              <input
                type="number"
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm tabular-nums"
                value={settings.defaultFeeAmount}
                onChange={(e) =>
                  setSettings({ ...settings, defaultFeeAmount: Number(e.target.value) || 0 })
                }
              />
            </label>
            <label className="text-xs font-semibold text-[#334155]">
              أقصى عدد ترشيحات لكل ولي أمر
              <input
                type="number"
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm tabular-nums"
                value={settings.maxExtraReferrals}
                onChange={(e) =>
                  setSettings({ ...settings, maxExtraReferrals: Number(e.target.value) || 0 })
                }
              />
            </label>
          </div>
          <label className="block text-xs font-semibold text-[#334155]">
            قالب رسالة الواتساب (استخدم {'{اسم}'} و {'{رابط}'})
            <textarea
              rows={3}
              className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
              value={settings.whatsappMessageTemplate}
              onChange={(e) => setSettings({ ...settings, whatsappMessageTemplate: e.target.value })}
            />
          </label>
          <div className="flex items-center gap-4 flex-wrap text-xs text-[#334155]">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.allowProspectReferrals}
                onChange={(e) => setSettings({ ...settings, allowProspectReferrals: e.target.checked })}
              />
              السماح لولي الأمر المرشح إنه يرشح غيره
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.requireStudentName}
                onChange={(e) => setSettings({ ...settings, requireStudentName: e.target.checked })}
              />
              اسم الطالب مطلوب
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.requireGrade}
                onChange={(e) => setSettings({ ...settings, requireGrade: e.target.checked })}
              />
              الصف مطلوب
            </label>
          </div>
          <button
            type="button"
            onClick={() => void saveSettings(settings)}
            className="rounded-lg bg-[#0B3B32] text-white px-4 py-2 text-xs font-bold"
          >
            حفظ الإعدادات
          </button>
        </div>
      )}

      {showForm && (
        <div className="rounded-xl border border-[#E5E0D5] bg-white p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="text-xs font-semibold text-[#334155]">
              اسم ولي الأمر *
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={form.parentName}
                onChange={(e) => setForm({ ...form, parentName: e.target.value })}
              />
            </label>
            <label className="text-xs font-semibold text-[#334155]">
              رقم التليفون (واتساب) *
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm tabular-nums"
                value={form.parentPhone}
                onChange={(e) => setForm({ ...form, parentPhone: e.target.value })}
                placeholder="01xxxxxxxxx"
              />
            </label>
            <label className="text-xs font-semibold text-[#334155]">
              اسم الطالب
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={form.studentName}
                onChange={(e) => setForm({ ...form, studentName: e.target.value })}
              />
            </label>
            <label className="text-xs font-semibold text-[#334155]">
              الصف
              <select
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={form.gradeLevel}
                onChange={(e) => setForm({ ...form, gradeLevel: e.target.value })}
              >
                {DEFAULT_GRADE_OPTIONS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-[#334155]">
              الحالة
              <select
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {settings.statuses.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-[#334155]">
              مين رشحه
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={form.referredByName}
                onChange={(e) => setForm({ ...form, referredByName: e.target.value })}
                placeholder="اسم ولي الأمر اللي رشحه"
                list="prospect-referrers"
              />
              <datalist id="prospect-referrers">
                {prospects.map((p) => (
                  <option key={p.id} value={p.parentName} />
                ))}
              </datalist>
            </label>
          </div>
          <label className="block text-xs font-semibold text-[#334155]">
            ملاحظات
            <input
              className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void addProspect()}
              className="rounded-lg bg-[#0B3B32] text-white px-4 py-2 text-xs font-bold disabled:opacity-60"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-[#D8D1C4] px-4 py-2 text-xs font-bold text-[#334155]"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {activeLink && (
        <div className="rounded-xl border border-[#B9DBD1] bg-[#E8F3F0] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-[#0B3B32]">
              رابط ترشيح: {activeLink.prospect.parentName}
            </div>
            <button type="button" onClick={() => setActiveLink(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="rounded-lg bg-white border border-[#D8D1C4] px-3 py-2 text-xs break-all">
            {activeLink.link}
          </div>
          <div className="rounded-lg bg-white border border-[#D8D1C4] px-3 py-2 text-xs whitespace-pre-wrap">
            {messageFor(activeLink.prospect, activeLink.link)}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void copy(activeLink.link)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3B32] px-3 py-1.5 text-xs font-bold text-[#0B3B32]"
            >
              <Copy className="w-3.5 h-3.5" /> نسخ الرابط
            </button>
            <button
              type="button"
              onClick={() => void copy(messageFor(activeLink.prospect, activeLink.link))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3B32] px-3 py-1.5 text-xs font-bold text-[#0B3B32]"
            >
              <Copy className="w-3.5 h-3.5" /> نسخ الرسالة
            </button>
            <a
              href={buildWhatsAppLink(
                activeLink.prospect.parentPhone,
                messageFor(activeLink.prospect, activeLink.link)
              )}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3B32] px-3 py-1.5 text-xs font-bold text-white"
            >
              <MessageCircle className="w-3.5 h-3.5" /> إرسال واتساب
            </a>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-[#E5E0D5] bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E5E0D5] text-sm font-bold text-[#0F1E2E] flex items-center gap-2">
          <Users className="w-4 h-4" /> قائمة أولياء الأمور المرشحين
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-[#64748B]">جاري التحميل...</div>
        ) : prospects.length === 0 ? (
          <div className="p-6 text-center text-xs text-[#64748B]">
            مفيش مرشحين لسه. اضغط "إضافة ولي أمر مرشح" وابدأ.
          </div>
        ) : (
          <div className="divide-y divide-[#E5E0D5]">
            {prospects.map((p) => (
              <div key={p.id} className="p-3 flex flex-wrap items-center gap-3 text-xs">
                <div className="min-w-[150px] flex-1">
                  <div className="font-bold text-[#0F1E2E]">{p.parentName}</div>
                  <div className="text-[#64748B] tabular-nums">{p.parentPhone}</div>
                </div>
                <div className="min-w-[130px] flex-1 text-[#334155]">
                  <div>{p.studentName || '—'}</div>
                  <div className="text-[#64748B]">{p.gradeLevel || '—'}</div>
                </div>
                <div className="min-w-[110px] flex-1 text-[#334155]">
                  <div className="text-[11px] text-[#64748B]">مين رشحه</div>
                  <div>{p.referredByName || '—'}</div>
                </div>
                <select
                  value={p.status}
                  onChange={(e) => void changeStatus(p, e.target.value)}
                  className="rounded-lg border border-[#D8D1C4] px-2 py-1.5 text-xs"
                >
                  {settings.statuses.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openReferralLink(p)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#0B3B32] px-2 py-1.5 font-bold text-[#0B3B32]"
                  >
                    <Link2 className="w-3.5 h-3.5" /> رابط الترشيح
                  </button>
                  {p.status === 'سجّل' && !p.linkedStudentId && (
                    <button
                      type="button"
                      onClick={() => void promoteToStudent(p)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0B3B32] px-2 py-1.5 font-bold text-white"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> تحويل إلى طالب
                    </button>
                  )}
                  {p.linkedStudentId && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> طالب
                    </span>
                  )}
                  <a
                    href={`https://wa.me/${p.parentPhone.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D8D1C4] px-2 py-1.5 text-[#334155]"
                  >
                    <Phone className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void removeProspect(p)}
                    className="rounded-lg border border-red-200 px-2 py-1.5 text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[#E5E0D5] bg-white p-4">
        <div className="text-sm font-bold text-[#0F1E2E] mb-2">عدّاد الترشيحات</div>
        {referrers.length === 0 ? (
          <div className="text-xs text-[#64748B]">لسه مفيش ترشيحات مسجّلة.</div>
        ) : (
          <div className="space-y-2">
            {referrers.map((r) => (
              <div key={`${r.name}-${r.count}`} className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#0F1E2E]">{r.name}</span>
                <span className="text-[#0B3B32] font-bold tabular-nums">{r.count} ترشيح</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {isCenterAdmin && onGoToStudents && (
        <button
          type="button"
          onClick={onGoToStudents}
          className="text-xs font-bold text-[#0B3B32] underline"
        >
          الانتقال إلى شيتات الطلاب
        </button>
      )}
    </div>
  );
};



/* ===== public: referral landing page ===== */

interface PublicReferralViewProps {
  code: string;
}

interface ExtraReferral {
  name: string;
  phone: string;
}

export const PublicReferralView: React.FC<PublicReferralViewProps> = ({ code }) => {
  const [loading, setLoading] = useState(true);
  const [referrerName, setReferrerName] = useState<string | null>(null);
  const [referrerId, setReferrerId] = useState<string | null>(null);
  const [ownerId, setOwnerId] = useState<string>('');
  const [settings, setSettings] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [studentName, setStudentName] = useState('');
  const [gradeLevel, setGradeLevel] = useState<string>(DEFAULT_GRADE_OPTIONS[3]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [ownLink, setOwnLink] = useState('');
  const [extras, setExtras] = useState<ExtraReferral[]>([{ name: '', phone: '' }]);
  const [extrasSent, setExtrasSent] = useState(false);
  const [extrasSaving, setExtrasSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const snap = await getDoc(doc(db, REFERRAL_CODES_COLLECTION, code));
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data() as { parentName?: string; parentId?: string; ownerId?: string };
          setReferrerName(data.parentName || null);
          setReferrerId(data.parentId || null);
          setOwnerId(data.ownerId || '');
          if (data.ownerId) {
            try {
              const s = await getDoc(doc(db, REFERRAL_SETTINGS_COLLECTION, data.ownerId));
              if (!cancelled && s.exists()) {
                const parsed = s.data() as Partial<ReferralSettings>;
                setSettings({
                  ...DEFAULT_REFERRAL_SETTINGS,
                  ...parsed,
                  statuses:
                    Array.isArray(parsed.statuses) && parsed.statuses.length > 0
                      ? parsed.statuses
                      : DEFAULT_REFERRAL_SETTINGS.statuses,
                });
              }
            } catch {
              /* settings are optional */
            }
          }
        }
      } catch (err) {
        console.error('referral code lookup', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [code]);

  const canSubmit = useMemo(() => {
    if (!parentName.trim() || !parentPhone.trim()) return false;
    if (settings.requireStudentName && !studentName.trim()) return false;
    if (settings.requireGrade && !gradeLevel) return false;
    return true;
  }, [parentName, parentPhone, studentName, gradeLevel, settings]);

  const submit = async () => {
    if (!canSubmit) {
      setError('اكتب اسمك ورقم تليفونك الأول.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const newCode = buildReferralCode();
      const created = await addDoc(collection(db, PROSPECTS_COLLECTION), {
        parentName: parentName.trim(),
        parentPhone: parentPhone.trim(),
        studentName: studentName.trim(),
        gradeLevel: settings.requireGrade || studentName ? gradeLevel : gradeLevel || '',
        status: settings.statuses[0],
        notes: notes.trim(),
        source: 'referral',
        referredByParentId: referrerId || '',
        referredByName: referrerName || '',
        referralCode: newCode,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      try {
        await setDoc(doc(db, REFERRAL_CODES_COLLECTION, newCode), {
          code: newCode,
          parentId: created.id,
          parentName: parentName.trim(),
          active: true,
          ownerId,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.error('referral code create', err);
      }
      setOwnLink(buildReferralLink(newCode));
      setSubmitted(true);
    } catch (err) {
      console.error('prospect create', err);
      setError('حصلت مشكلة في الإرسال، جرّب تاني.');
    } finally {
      setSaving(false);
    }
  };

  const sendExtras = async () => {
    const rows = extras.filter((r) => r.name.trim() && r.phone.trim());
    if (rows.length === 0) return;
    setExtrasSaving(true);
    try {
      await Promise.all(
        rows.map((row) =>
          addDoc(collection(db, PROSPECTS_COLLECTION), {
            parentName: row.name.trim(),
            parentPhone: row.phone.trim(),
            studentName: '',
            gradeLevel: '',
            status: settings.statuses[0],
            notes: '',
            source: 'referral',
            referredByParentId: referrerId || '',
            referredByName: parentName.trim() || referrerName || '',
            ownerId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
      );
      setExtrasSent(true);
    } catch (err) {
      console.error('extras create', err);
      setError('تعذّر إرسال الترشيحات، جرّب تاني.');
    } finally {
      setExtrasSaving(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#FAF8F5] py-8 px-4">
      <div className="max-w-xl mx-auto space-y-4">
        <div className="rounded-2xl bg-[#0B3B32] text-white p-6 text-center">
          <div className="inline-flex items-center gap-2 text-[#C9E4DC] text-xs">
            <GraduationCap className="w-4 h-4" /> سنتر نيو أكاديمي
          </div>
          <h1 className="text-xl font-bold mt-2">
            {loading
              ? 'جاري التحميل...'
              : referrerName
              ? `تم ترشيحك من ${referrerName}`
              : 'صفحة ترشيح'}
          </h1>
          <p className="text-xs text-[#C9E4DC] mt-1">
            سجّل بياناتك وهنكلمك في أقرب وقت.
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {!submitted ? (
          <div className="rounded-2xl border border-[#E5E0D5] bg-white p-5 space-y-3">
            <label className="block text-xs font-semibold text-[#334155]">
              اسم ولي الأمر *
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={parentName}
                onChange={(e) => setParentName(e.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold text-[#334155]">
              رقم التليفون (واتساب) *
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm tabular-nums"
                value={parentPhone}
                onChange={(e) => setParentPhone(e.target.value)}
                placeholder="01xxxxxxxxx"
              />
            </label>
            <label className="block text-xs font-semibold text-[#334155]">
              اسم الطالب {settings.requireStudentName ? '*' : '(اختياري)'}
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold text-[#334155]">
              الصف {settings.requireGrade ? '*' : '(اختياري)'}
              <select
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
              >
                <option value="">اختر الصف</option>
                {DEFAULT_GRADE_OPTIONS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold text-[#334155]">
              ملاحظات
              <input
                className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            <button
              type="button"
              disabled={saving || !canSubmit}
              onClick={() => void submit()}
              className="w-full rounded-lg bg-[#0B3B32] text-white px-4 py-2.5 text-sm font-bold disabled:opacity-60"
            >
              {saving ? 'جاري الإرسال...' : 'إرسال البيانات'}
            </button>
          </div>
        ) : (
          <div className="rounded-2xl border border-emerald-200 bg-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-emerald-700 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5" /> تم إرسال بياناتك، هنكلمك قريبًا.
            </div>
            <div className="text-xs text-[#64748B]">
              بياناتك وصلت لإدارة السنتر باسم {parentName}.
            </div>
            {ownLink && (
              <div className="rounded-lg bg-[#FAF8F5] border border-[#E5E0D5] px-3 py-2 text-[11px] break-all">
                لينك الترشيح الخاص بيك: {ownLink}
              </div>
            )}
          </div>
        )}

        {submitted && settings.allowProspectReferrals && (
          <div className="rounded-2xl border border-[#E5E0D5] bg-white p-5 space-y-3">
            <div className="text-sm font-bold text-[#0F1E2E] flex items-center gap-2">
              <UserPlus className="w-4 h-4" /> رشّح حد تعرفه
            </div>
            <p className="text-[11px] text-[#64748B]">
              اكتب اسم وتليفون أي حد تعرفه ممكن يستفيد. إدارة السنتر هتكلمهم بنفسها.
            </p>
            {extrasSent ? (
              <div className="text-xs text-emerald-700 font-bold">تم إرسال الترشيحات، شكرًا لك.</div>
            ) : (
              <>
                {extras.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      className="rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm"
                      placeholder="الاسم"
                      value={row.name}
                      onChange={(e) =>
                        setExtras((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                        )
                      }
                    />
                    <input
                      className="rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm tabular-nums"
                      placeholder="التليفون"
                      value={row.phone}
                      onChange={(e) =>
                        setExtras((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, phone: e.target.value } : r))
                        )
                      }
                    />
                  </div>
                ))}
                <div className="flex items-center gap-2">
                  {extras.length < settings.maxExtraReferrals && (
                    <button
                      type="button"
                      onClick={() => setExtras((prev) => [...prev, { name: '', phone: '' }])}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D8D1C4] px-3 py-1.5 text-xs font-bold text-[#334155]"
                    >
                      <Plus className="w-3.5 h-3.5" /> إضافة
                    </button>
                  )}
                  {extras.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setExtras((prev) => prev.slice(0, -1))}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-bold text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> حذف الأخير
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={extrasSaving}
                    onClick={() => void sendExtras()}
                    className="rounded-lg bg-[#0B3B32] text-white px-4 py-1.5 text-xs font-bold disabled:opacity-60"
                  >
                    {extrasSaving ? 'جاري الإرسال...' : 'إرسال الترشيحات'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
