import React, { useEffect, useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  Copy,
  Link2,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildWhatsAppUrl,
  type CenterWhatsAppConfig,
  type ClassSession,
  type Student,
} from '../../types';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  ProspectsReferralsManager,
  ensureGuardianReferralLink,
  guardianReferralMessage,
} from '../ReferralsFeature';
import { PasswordConfirm } from './PasswordConfirm';

type ParentsTab = 'active' | 'former' | 'candidate';

interface ParentsDirectoryProps {
  students: Student[];
  sessions: ClassSession[];
  whatsAppConfig?: CenterWhatsAppConfig;
  ownerId: string;
  teacherId?: string | null;
  isCenterAdmin: boolean;
  onGoToStudents: () => void;
}

interface GuardianCard {
  key: string;
  parentName: string;
  parentPhone: string;
  studentLines: string[];
  manualDocId?: string;
  source: 'student' | 'manual';
}

const PREVIOUS_GUARDIANS_COLLECTION = 'previous_guardians';

const normalizePhoneKey = (raw?: string): string => (raw || '').replace(/[^\d]/g, '');

export const ParentsDirectory: React.FC<ParentsDirectoryProps> = ({
  students,
  sessions,
  whatsAppConfig,
  ownerId,
  teacherId,
  isCenterAdmin,
  onGoToStudents,
}) => {
  const [tab, setTab] = useState<ParentsTab>('active');
  const [queryText, setQueryText] = useState('');
  const [manualGuardians, setManualGuardians] = useState<
    { id: string; parentName: string; parentPhone: string; studentName?: string }[]
  >([]);
  const [manualError, setManualError] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newStudentName, setNewStudentName] = useState('');
  const [savingManual, setSavingManual] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<GuardianCard | null>(null);
  const [referralPanel, setReferralPanel] = useState<{ key: string; link: string } | null>(null);
  const [referralBusyKey, setReferralBusyKey] = useState('');
  const [referralCopied, setReferralCopied] = useState<'link' | 'message' | null>(null);

  useEffect(() => {
    if (!ownerId) return;
    const q = query(
      collection(db, PREVIOUS_GUARDIANS_COLLECTION),
      where('ownerId', '==', ownerId)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as {
            parentName?: string;
            parentPhone?: string;
            studentName?: string;
          };
          return {
            id: d.id,
            parentName: (data.parentName || '').trim(),
            parentPhone: (data.parentPhone || '').trim(),
            studentName: (data.studentName || '').trim(),
          };
        });
        setManualGuardians(rows);
      },
      () => setManualGuardians([])
    );
    return () => unsub();
  }, [ownerId]);

  const activeGuardians = useMemo<GuardianCard[]>(() => {
    const groups = new Map<string, GuardianCard>();
    students.forEach((student) => {
      if (student.enrollmentState === 'left') return;
      const phoneKey = normalizePhoneKey(student.parentPhone);
      const nameKey = (student.parentName || '').trim();
      if (!phoneKey && !nameKey) return;
      const key = phoneKey ? `p:${phoneKey}` : `n:${nameKey}`;
      const bucket =
        groups.get(key) ||
        ({
          key,
          parentName: nameKey || 'ولي أمر',
          parentPhone: (student.parentPhone || '').trim(),
          studentLines: [],
          source: 'student',
        } as GuardianCard);
      bucket.studentLines.push(
        `${student.fullName} · #${student.studentCode} · ${student.gradeLevel}`
      );
      if (!bucket.parentPhone && student.parentPhone) bucket.parentPhone = student.parentPhone.trim();
      if ((!bucket.parentName || bucket.parentName === 'ولي أمر') && nameKey) bucket.parentName = nameKey;
      groups.set(key, bucket);
    });
    return Array.from(groups.values()).sort((a, b) =>
      a.parentName.localeCompare(b.parentName, 'ar')
    );
  }, [students]);

  const formerGuardians = useMemo<GuardianCard[]>(() => {
    const groups = new Map<string, GuardianCard>();
    students.forEach((student) => {
      if (student.enrollmentState !== 'left') return;
      const phoneKey = normalizePhoneKey(student.parentPhone);
      const nameKey = (student.parentName || '').trim();
      if (!phoneKey && !nameKey) return;
      const key = phoneKey ? `p:${phoneKey}` : `n:${nameKey}`;
      const bucket =
        groups.get(key) ||
        ({
          key,
          parentName: nameKey || 'ولي أمر',
          parentPhone: (student.parentPhone || '').trim(),
          studentLines: [],
          source: 'student',
        } as GuardianCard);
      bucket.studentLines.push(`${student.fullName} · #${student.studentCode} · منقطع`);
      groups.set(key, bucket);
    });
    manualGuardians.forEach((row) => {
      const key = row.parentPhone ? `p:${normalizePhoneKey(row.parentPhone)}` : `m:${row.id}`;
      const existing = groups.get(key);
      if (existing) {
        if (row.studentName) existing.studentLines.push(`${row.studentName} · مُضاف يدوياً`);
        existing.manualDocId = row.id;
        return;
      }
      groups.set(key, {
        key,
        parentName: row.parentName || 'ولي أمر',
        parentPhone: row.parentPhone,
        studentLines: row.studentName ? [`${row.studentName} · مُضاف يدوياً`] : [],
        manualDocId: row.id,
        source: 'manual',
      });
    });
    return Array.from(groups.values()).sort((a, b) =>
      a.parentName.localeCompare(b.parentName, 'ar')
    );
  }, [students, manualGuardians]);

  const filtered = useMemo(() => {
    const list = tab === 'active' ? activeGuardians : formerGuardians;
    const q = queryText.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (group) =>
        group.parentName.toLowerCase().includes(q) ||
        group.parentPhone.includes(q) ||
        group.studentLines.some((line) => line.toLowerCase().includes(q))
    );
  }, [tab, activeGuardians, formerGuardians, queryText]);

  const openGuardianReferral = async (group: GuardianCard) => {
    if (!ownerId) return;
    setReferralBusyKey(group.key);
    setReferralCopied(null);
    try {
      const link = await ensureGuardianReferralLink(ownerId, {
        guardianKey: group.key,
        parentName: group.parentName,
        parentPhone: group.parentPhone,
      });
      setReferralPanel({ key: group.key, link });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'referral_codes');
    } finally {
      setReferralBusyKey('');
    }
  };

  const copyReferralText = async (text: string, kind: 'link' | 'message') => {
    try {
      await navigator.clipboard.writeText(text);
      setReferralCopied(kind);
    } catch {
      setReferralCopied(null);
    }
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualError('');
    const name = newName.trim();
    const phone = newPhone.trim();
    if (!name || !phone) {
      setManualError('اكتب اسم ولي الأمر ورقم الموبايل.');
      return;
    }
    setSavingManual(true);
    try {
      const id = `pg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      await setDoc(doc(db, PREVIOUS_GUARDIANS_COLLECTION, id), {
        parentName: name.slice(0, 120),
        parentPhone: phone.slice(0, 20),
        studentName: newStudentName.trim().slice(0, 120),
        teacherId: teacherId || '',
        ownerId: ownerId.slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewName('');
      setNewPhone('');
      setNewStudentName('');
      setShowAddForm(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, PREVIOUS_GUARDIANS_COLLECTION);
      setManualError('تعذر حفظ ولي الأمر السابق، حاول مجدداً.');
    } finally {
      setSavingManual(false);
    }
  };

  const handleDeleteManual = (card: GuardianCard) => {
    if (!card.manualDocId) return;
    const docId = card.manualDocId;
    confirmDelete({
      label: `ولي الأمر السابق «${card.parentName}»`,
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: async () => {
        await deleteDoc(doc(db, PREVIOUS_GUARDIANS_COLLECTION, docId));
      },
    });
  };

  const tabs: { id: ParentsTab; label: string; count?: number; icon: React.ReactNode }[] = [
    { id: 'active', label: 'ولي أمر فعلي', count: activeGuardians.length, icon: <UserCheck className="w-4 h-4" /> },
    { id: 'former', label: 'ولي أمر سابق', count: formerGuardians.length, icon: <UserMinus className="w-4 h-4" /> },
    { id: 'candidate', label: 'ولي أمر مرشح', icon: <Sparkles className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white border border-[#E5E0D5] rounded-2xl p-2.5">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`p-3.5 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
              tab === item.id
                ? 'bg-[#0B3B32] border-[#0B3B32] text-white'
                : 'bg-[#FAF8F5] border-[#E5E0D5] text-[#0F1E2E] hover:border-[#9E7221]'
            }`}
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              <span className={tab === item.id ? 'text-[#F5D08A]' : 'text-[#9E7221]'}>{item.icon}</span>
              {item.label}
            </span>
            {item.count !== undefined && (
              <span
                className={`text-xs font-bold tabular-nums px-2 py-0.5 rounded-lg ${
                  tab === item.id ? 'bg-white/15 text-white' : 'bg-white text-[#0F1E2E]'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === 'candidate' ? (
        <ProspectsReferralsManager
          ownerId={ownerId}
          teacherId={teacherId || null}
          isCenterAdmin={isCenterAdmin}
          onGoToStudents={onGoToStudents}
          centerPhone={whatsAppConfig?.centerPhone || ''}
        />
      ) : (
        <div className="space-y-4">
          <div className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[#0F1E2E]">
                <Users className="w-5 h-5 text-[#9E7221]" />
                <h3 className="font-display text-lg font-bold">
                  {tab === 'active' ? 'أولياء أمور الطلاب المسجلين' : 'أولياء أمور سابقون'}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#94A3B8] absolute top-2.5 right-3" />
                  <input
                    type="text"
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                    placeholder="بحث بالاسم أو الموبايل أو الطالب"
                    className="pr-9 pl-3 py-2 w-64 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                  />
                </div>
                {tab === 'former' && (
                  <button
                    type="button"
                    onClick={() => setShowAddForm((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5 text-[#F5D08A]" />}
                    إضافة ولي أمر سابق
                  </button>
                )}
              </div>
            </div>
            <p className="text-[11px] text-[#64748B] leading-relaxed">
              {tab === 'active'
                ? 'كل ولي أمر لطالب مسجل في السنتر. ينزل من هنا إلى «سابق» فقط لما تحدد حالة الطالب «منقطع».'
                : 'ولي أمر طالب منقطع، أو ولي أمر قديم تضيفه بنفسك. أضفه ليصلك عليه رسالة متابعة أو عرض عودة.'}
            </p>

            {tab === 'former' && showAddForm && (
              <form
                onSubmit={handleAddManual}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3"
              >
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">اسم ولي الأمر *</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    maxLength={120}
                    className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">الموبايل *</label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    maxLength={20}
                    placeholder="010xxxxxxxx"
                    className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">اسم الطالب (اختياري)</label>
                  <input
                    type="text"
                    value={newStudentName}
                    onChange={(e) => setNewStudentName(e.target.value)}
                    maxLength={120}
                    className="w-full px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                  />
                </div>
                <div className="sm:col-span-3 flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={savingManual}
                    className="px-4 py-2 bg-[#0B3B32] text-white text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    {savingManual ? 'جارٍ الحفظ...' : 'حفظ ولي الأمر السابق'}
                  </button>
                  {manualError && <span className="text-[11px] text-[#B91C1C]">{manualError}</span>}
                </div>
              </form>
            )}
          </div>

          <div className="rounded-xl border border-[#B9DBD1] bg-[#E8F3F0] px-3 py-2 text-[11px] font-bold text-[#0B3B32] leading-relaxed">
            دوس «لينك الترشيح» جنب أي ولي أمر وابعتهوله على واتساب: هو يبعته لأي ولي أمر تاني، واللي يسجّل اسمه ورقمه
            ينزل في تاب «ولي أمر مرشح» باسمه.
          </div>

          {filtered.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D8D1C4] rounded-2xl p-8 text-center text-sm text-[#64748B]">
              {queryText.trim()
                ? 'لا يوجد ولي أمر مطابق لبحثك.'
                : tab === 'active'
                ? 'لا يوجد أولياء أمور فعليون بعد. يظهرون هنا بمجرد تسجيل طالب.'
                : 'لا يوجد أولياء أمور سابقون بعد. أضف واحداً من الزر أعلى القائمة.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {filtered.map((group) => (
                <div key={group.key} className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-[#0F1E2E]">{group.parentName}</p>
                      <p className="text-xs text-[#64748B] flex items-center gap-1.5 mt-0.5" dir="ltr">
                        <Phone className="w-3.5 h-3.5 text-[#9E7221]" />
                        <span className="tabular-nums">{group.parentPhone || 'بدون رقم'}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap justify-end">
                      <button
                        type="button"
                        onClick={() => void openGuardianReferral(group)}
                        disabled={referralBusyKey === group.key}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0B3B32] text-xs font-bold rounded-lg whitespace-nowrap disabled:opacity-60"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        {referralBusyKey === group.key ? 'جارٍ التجهيز...' : 'لينك الترشيح'}
                      </button>
                      {group.parentPhone && (
                        <a
                          href={buildWhatsAppUrl(
                            group.parentPhone,
                            `أهلاً ${group.parentName}، تواصل من سنتر نيو أكاديمي${
                              group.studentLines.length > 0 ? ` بخصوص ${group.studentLines[0].split('·')[0].trim()}` : ''
                            }.`,
                            whatsAppConfig
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52] text-xs font-bold rounded-lg whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          واتساب
                        </a>
                      )}
                      {group.manualDocId && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(group)}
                          className="p-2 text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg cursor-pointer"
                          title="حذف ولي الأمر السابق (بكلمة المرور)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {group.studentLines.length > 0 && (
                    <div className="space-y-1.5">
                      {group.studentLines.map((line, idx) => (
                        <div
                          key={`${group.key}-${idx}`}
                          className="text-xs bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl px-3 py-2 text-[#0F1E2E]"
                        >
                          {line}
                        </div>
                      ))}
                    </div>
                  )}

                  {referralPanel?.key === group.key && (
                    <div className="rounded-xl border border-[#B9DBD1] bg-[#E8F3F0] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0B3B32]">
                          لينك ترشيح لـ {group.parentName}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setReferralPanel(null);
                            setReferralCopied(null);
                          }}
                          className="p-1 text-[#0B3B32]"
                          title="إغلاق"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="rounded-lg bg-white border border-[#D8D1C4] px-3 py-2 text-[11px] break-all" dir="ltr">
                        {referralPanel.link}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void copyReferralText(referralPanel.link, 'link')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3B32] px-3 py-1.5 text-xs font-bold text-[#0B3B32]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {referralCopied === 'link' ? 'تم النسخ' : 'نسخ الرابط'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void copyReferralText(
                              guardianReferralMessage(group.parentName, referralPanel.link),
                              'message'
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B3B32] px-3 py-1.5 text-xs font-bold text-[#0B3B32]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {referralCopied === 'message' ? 'تم النسخ' : 'نسخ الرسالة'}
                        </button>
                        {group.parentPhone && (
                          <a
                            href={buildWhatsAppUrl(
                              group.parentPhone,
                              guardianReferralMessage(group.parentName, referralPanel.link),
                              whatsAppConfig
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B3B32] px-3 py-1.5 text-xs font-bold text-white"
                          >
                            <MessageCircle className="w-3.5 h-3.5" /> إرسال واتساب
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <PasswordConfirm
        open={Boolean(deleteTarget)}
        itemLabel={`ولي الأمر السابق ${deleteTarget?.parentName || ''}`}
        hint="حذف ولي الأمر السابق نهائي."
        onCancel={() => setDeleteTarget(null)}
        onConfirmed={async () => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) await handleDeleteManual(target);
        }}
      />
    </div>
  );
};
