export const PROSPECTS_COLLECTION = 'prospective_parents';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { confirmDelete } from './ConfirmDeleteDialog';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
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
  MessageCircle,
  GraduationCap,
  Phone,
  Settings2,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { auth, db } from '../firebase';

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
  candidateIntroTemplate: string;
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
  candidateIntroTemplate:
    'أهلاً {اسم}، إحنا سنتر نيو أكاديمي.\n{المرشح} رشّحك لنا وحبينا نعرّفك بينا.\nإحنا بنشرح مواد الدراسة بمتابعة أسبوعية لكل طالب، وتقرير بيوصل لولي الأمر أول بأول، والحصة مش بتخلص غير لما الطالب يفهم.\nلو تحب تعرف المواعيد والمواد، كلّمنا على {رقم}.',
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
  centerPhone?: string;
}

export const ProspectsReferralsManager: React.FC<ProspectsReferralsManagerProps> = ({
  ownerId,
  teacherId = null,
  isCenterAdmin = false,
  onGoToStudents,
  centerPhone = '',
}) => {
  const [prospects, setProspects] = useState<ProspectiveParent[]>([]);
  const [settings, setSettings] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [introTarget, setIntroTarget] = useState<ProspectiveParent | null>(null);
  const [introText, setIntroText] = useState('');
  const [introSending, setIntroSending] = useState(false);
  const [introFeedback, setIntroFeedback] = useState<string | null>(null);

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

  const candidateMessage = useCallback(
    (prospect: ProspectiveParent) =>
      fillMessageTemplate(settings.candidateIntroTemplate, {
        'اسم': prospect.parentName || 'ولي الأمر',
        'المرشح': (prospect.referredByName || '').trim() || 'حد من أولياء أمورنا',
        'رقم': (centerPhone || '').trim() || 'رقم السنتر',
      }),
    [settings.candidateIntroTemplate, centerPhone]
  );

  const openIntro = (prospect: ProspectiveParent) => {
    setIntroTarget(prospect);
    setIntroText(candidateMessage(prospect));
    setIntroFeedback(null);
  };

  const sendIntroFromCenter = async () => {
    if (!introTarget) return;
    const phone = normalizeEgyptPhone(introTarget.parentPhone);
    if (!phone) {
      setIntroFeedback('رقم ولي الأمر غير صالح.');
      return;
    }
    setIntroSending(true);
    setIntroFeedback(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      const resp = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ phone, message: introText }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        setIntroFeedback(
          data.error ||
            'مقدرناش نبعت من واتساب السنتر. لو الجلسة مش مربوطة، اربطها من تاب التنبيهات أو انسخ النص وابعته بنفسك.'
        );
        return;
      }
      setIntroFeedback('تم الإرسال من واتساب السنتر.');
    } catch {
      setIntroFeedback('تعذّر الاتصال بواتساب السنتر. انسخ النص وابعته بنفسك لحد ما الجلسة ترجع.');
    } finally {
      setIntroSending(false);
    }
  };

  return (
    <div dir="rtl" className="space-y-4">
      <div className="rounded-2xl bg-[#0B3B32] text-white p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-lg font-bold">{settings.headline}</h2>
            <p className="text-xs text-[#C9E4DC] mt-1 max-w-2xl">{settings.subheadline}</p>
            <p className="text-[11px] text-[#F5D08A] mt-2 max-w-2xl leading-relaxed">
              اللي بيوصل هنا أولياء أمور رشحهم أولياء أمور عندك: تختار ولي أمر من تاب «ولي أمر فعلي» أو «ولي أمر سابق»،
              تبعتله لينك الترشيح، وهو يبعته لأي حد يعرفه، واللي يسجّل بياناته ينزل هنا.
            </p>
          </div>
          <div className="flex gap-2">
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
          <label className="block text-xs font-semibold text-[#334155]">
            رسالة تعريف المرشح (استخدم {'{اسم}'} و {'{المرشح}'} و {'{رقم}'})
            <textarea
              rows={5}
              className="mt-1 w-full rounded-lg border border-[#D8D1C4] px-3 py-2 text-sm leading-relaxed"
              value={settings.candidateIntroTemplate}
              onChange={(e) => setSettings({ ...settings, candidateIntroTemplate: e.target.value })}
            />
          </label>
          <button
            type="button"
            onClick={() => void saveSettings(settings)}
            className="rounded-lg bg-[#0B3B32] text-white px-4 py-2 text-xs font-bold"
          >
            حفظ الإعدادات
          </button>
        </div>
      )}

      {introTarget && (
        <div className="rounded-xl border border-[#B9DBD1] bg-[#E8F3F0] p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-bold text-[#0B3B32]">
              رسالة تعريف لـ {introTarget.parentName}
            </div>
            <button
              type="button"
              onClick={() => {
                setIntroTarget(null);
                setIntroFeedback(null);
              }}
              className="p-1 text-[#0B3B32]"
              title="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <textarea
            rows={6}
            value={introText}
            onChange={(e) => setIntroText(e.target.value)}
            className="w-full rounded-lg border border-[#D8D1C4] bg-white px-3 py-2 text-sm leading-relaxed"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={introSending || !introText.trim()}
              onClick={() => void sendIntroFromCenter()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3B32] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              {introSending ? 'جاري الإرسال...' : 'إرسال من واتساب السنتر'}
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(introText);
                  setIntroFeedback('تم نسخ النص.');
                } catch {
                  setIntroFeedback('تعذّر النسخ من المتصفح.');
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3B32] px-3 py-1.5 text-xs font-bold text-[#0B3B32]"
            >
              <Copy className="w-3.5 h-3.5" /> نسخ النص
            </button>
            <span className="text-[11px] text-[#64748B]">
              الرسالة بتتبعت من رقم السنتر، ومش بتتبعت غير لما تدوس إرسال.
            </span>
          </div>
          {introFeedback && (
            <div className="text-[11px] font-bold text-[#0B3B32]">{introFeedback}</div>
          )}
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
            مفيش مرشحين لسه. ابعت لينك الترشيح لولي أمر من تاب «ولي أمر فعلي» أو «ولي أمر سابق» وهو اللي يبعته لأي حد يعرفه.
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
                  <button
                    type="button"
                    onClick={() => openIntro(p)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0D6E52] px-2 py-1.5 font-bold text-white"
                    title="رسالة تعريف جاهزة تبعتها من واتساب السنتر"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> رسالة جاهزة
                  </button>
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

export interface GuardianReferralTarget {
  guardianKey: string;
  parentName: string;
  parentPhone: string;
}

/** Build (or reuse) a referral link that belongs to a guardian the centre already has. */
export async function ensureGuardianReferralLink(
  ownerId: string,
  target: GuardianReferralTarget
): Promise<string> {
  const existing = await getDocs(
    query(collection(db, REFERRAL_CODES_COLLECTION), where('guardianKey', '==', target.guardianKey))
  );
  const hit = existing.docs.find((d) => {
    const data = d.data() as { ownerId?: string; active?: boolean };
    return data.ownerId === ownerId && data.active !== false;
  });
  if (hit) return buildReferralLink(hit.id);

  const code = buildReferralCode();
  await setDoc(doc(db, REFERRAL_CODES_COLLECTION, code), {
    code,
    parentId: target.guardianKey,
    parentName: target.parentName,
    parentPhone: target.parentPhone,
    guardianKey: target.guardianKey,
    active: true,
    ownerId,
    createdAt: serverTimestamp(),
  });
  return buildReferralLink(code);
}

export function guardianReferralMessage(parentName: string, link: string): string {
  return `أهلاً ${parentName}، لو تعرف ولي أمر ممكن يستفيد من سنتر نيو أكاديمي، ابعتله اللينك ده وهو يسجّل اسمه ورقمه: ${link}`;
}

interface PublicReferralViewProps {
  code: string;
}

export const PublicReferralView: React.FC<PublicReferralViewProps> = ({ code }) => {
  const [loading, setLoading] = useState(true);
  const [referrerName, setReferrerName] = useState<string | null>(null);
  const [referrerId, setReferrerId] = useState<string | null>(null);
  const [ownerId, setOwnerId] = useState<string>('');
  const [settings, setSettings] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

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

  const canSubmit = useMemo(
    () => Boolean(parentName.trim() && parentPhone.trim()),
    [parentName, parentPhone]
  );

  const submit = async () => {
    if (!canSubmit) {
      setError('اكتب اسمك ورقم تليفونك الأول.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await addDoc(collection(db, PROSPECTS_COLLECTION), {
        parentName: parentName.trim(),
        parentPhone: parentPhone.trim(),
        studentName: '',
        gradeLevel: '',
        status: settings.statuses[0],
        notes: '',
        source: 'referral',
        referredByParentId: referrerId || '',
        referredByName: referrerName || '',
        refCode: code,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSubmitted(true);
    } catch (err) {
      console.error('prospect create', err);
      setError('حصلت مشكلة في الإرسال، جرّب تاني.');
    } finally {
      setSaving(false);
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
          <div className="mt-3 space-y-1 text-[11px] leading-relaxed text-[#EAF5F1]">
            <p>أهلاً بيك في سنتر نيو أكاديمي. الصفحة دي عشان ترشّح ولي أمر تعرفه.</p>
            <p>اكتب اسمه ورقم تليفونه بس، وسيتم التواصل معه من إدارة السنتر.</p>
            <p>الهدف إننا نساعد ولي الأمر وابنه بتجربة تعلّم مختلفة.</p>
          </div>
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
          </div>
        )}
      </div>
    </div>
  );
};
