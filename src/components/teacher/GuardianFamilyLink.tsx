import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { Copy, Link2, ShieldCheck, Unlink, Users, X } from 'lucide-react';
import { db } from '../../firebase';
import type { Student } from '../../types';
import { generateParentPortalToken } from '../../utils/parentPortalToken';
import { buildPortalUrl } from '../../utils/portalUrls';

interface GuardianFamilyLinkProps {
  students: Student[];
  ownerId: string;
  canManage: boolean;
  onEnsureToken: (student: Student) => Promise<string | null>;
  onClose: () => void;
}

interface GuardianLinkDoc {
  id: string;
  studentIds: string[];
  studentNames: string[];
  cardTokens: string[];
  parentPhone: string;
  ownerId: string;
}

const normalizePhone = (value?: string) => (value || '').replace(/\D/g, '');

/**
 * Family (sibling) links.
 *
 * A shared guardian phone is only a CANDIDATE for grouping: it decides which students
 * are shown side by side here. What the parent actually receives is a family token whose
 * document stores the exact student IDs and card tokens, so the public page never looks
 * anyone up by phone number. Removing a child from the list takes their report away at once.
 */
export const GuardianFamilyLink: React.FC<GuardianFamilyLinkProps> = ({
  students,
  ownerId,
  canManage,
  onEnsureToken,
  onClose,
}) => {
  const [links, setLinks] = useState<GuardianLinkDoc[]>([]);
  const [linksLoaded, setLinksLoaded] = useState(false);
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [busyPhone, setBusyPhone] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'guardian_links'),
      (snap) => {
        setLinks(
          snap.docs.map((d) => ({
            id: d.id,
            studentIds: (d.data().studentIds as string[]) || [],
            studentNames: (d.data().studentNames as string[]) || [],
            cardTokens: (d.data().cardTokens as string[]) || [],
            parentPhone: (d.data().parentPhone as string) || '',
            ownerId: (d.data().ownerId as string) || '',
          }))
        );
        setLinksLoaded(true);
      },
      () => setLinksLoaded(true)
    );
    return () => unsub();
  }, []);

  const families = useMemo(() => {
    const byPhone = new Map<string, Student[]>();
    students.forEach((s) => {
      const phone = normalizePhone(s.parentPhone);
      if (!phone) return;
      const list = byPhone.get(phone) || [];
      list.push(s);
      byPhone.set(phone, list);
    });
    return Array.from(byPhone.entries())
      .filter(([, list]) => list.length > 1)
      .sort((a, b) => b[1].length - a[1].length);
  }, [students]);

  const linkForPhone = (phone: string) =>
    links.find((l) => normalizePhone(l.parentPhone) === phone) || null;

  const toggleStudent = (phone: string, studentId: string) => {
    setSelected((prev) => {
      const current = prev[phone] || [];
      const next = current.includes(studentId)
        ? current.filter((id) => id !== studentId)
        : [...current, studentId];
      return { ...prev, [phone]: next };
    });
  };

  const createLink = async (phone: string, family: Student[]) => {
    const chosen = (selected[phone] || []).filter((id) => family.some((s) => s.id === id));
    if (chosen.length < 2) {
      setNotice('اختر طالبين على الأقل عشان الرابط يبقى رابط عائلة.');
      return;
    }
    setBusyPhone(phone);
    setNotice(null);
    try {
      const studentIds: string[] = [];
      const studentNames: string[] = [];
      const cardTokens: string[] = [];
      for (const id of chosen) {
        const student = family.find((s) => s.id === id);
        if (!student) continue;
        const token = student.parentPortalToken || (await onEnsureToken(student));
        if (!token) continue;
        studentIds.push(student.id);
        studentNames.push(student.fullName);
        cardTokens.push(token);
      }
      if (studentIds.length < 2) {
        setNotice('مقدرتش أجهّز رابط تقرير لطالب منهم. جرّب توليد اللينك لكل طالب الأول.');
        return;
      }
      const existing = linkForPhone(phone);
      if (existing) {
        await updateDoc(doc(db, 'guardian_links', existing.id), {
          studentIds,
          studentNames,
          cardTokens,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'guardian_links', generateParentPortalToken()), {
          studentIds,
          studentNames,
          cardTokens,
          parentPhone: phone,
          ownerId,
          createdBy: ownerId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setSelected((prev) => ({ ...prev, [phone]: [] }));
      setNotice('تم إنشاء رابط العائلة. ابعته لولي الأمر بدل روابط منفصلة.');
    } catch {
      setNotice('تعذر حفظ الربط. تأكد من الصلاحيات ثم حاول تاني.');
    } finally {
      setBusyPhone(null);
    }
  };

  const unlinkStudent = async (link: GuardianLinkDoc, studentId: string) => {
    setBusyPhone(link.parentPhone);
    setNotice(null);
    try {
      const idx = link.studentIds.indexOf(studentId);
      const studentIds = link.studentIds.filter((id) => id !== studentId);
      const studentNames = (link.studentNames || []).filter((_, i) => i !== idx);
      const cardTokens = link.cardTokens.filter((_, i) => i !== idx);
      if (studentIds.length < 2) {
        await deleteDoc(doc(db, 'guardian_links', link.id));
        setNotice('بقى طالب واحد، فالرابط العائلي اتلغى خلاص وكل طالب رجع لرابطه الخاص.');
      } else {
        await updateDoc(doc(db, 'guardian_links', link.id), {
          studentIds,
          studentNames,
          cardTokens,
          updatedAt: serverTimestamp(),
        });
        setNotice('تم فصل الطالب، وتقريره مش هيظهر على رابط العائلة من دلوقتي.');
      }
    } catch {
      setNotice('تعذر الفصل. حاول تاني.');
    } finally {
      setBusyPhone(null);
    }
  };

  const copyLink = async (linkId: string) => {
    const url = buildPortalUrl({ parent: linkId });
    try {
      await navigator.clipboard.writeText(url);
      setNotice('تم نسخ رابط العائلة.');
    } catch {
      setNotice(url);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] bg-black/45 flex items-center justify-center p-3">
      <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-white rounded-2xl border border-[#E5E0D5] shadow-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] text-[#0D6E52] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#0F1E2E]">ربط الأشقاء</h3>
              <p className="text-xs text-[#4A5568] mt-1 leading-relaxed">
                الطلاب اللي تحت نفس رقم ولي الأمر بيظهروا هنا كمرشحين. الربط نفسه بيتحفظ بأرقام
                الطلاب صراحةً، والرابط اللي بيتبعت لولي الأمر بيفتح التقارير المربوطة بس.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#64748B] hover:bg-[#F3F0EA] rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!canManage && (
          <div className="text-[11px] font-semibold text-[#92400E] bg-[#FEF3C7] border border-[#F59E0B]/40 rounded-xl px-3 py-2">
            الربط والفصل من صلاحيات الإدارة العليا فقط.
          </div>
        )}

        {notice && (
          <div className="text-[11px] font-semibold text-[#0B3B32] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-3 py-2 break-all">
            {notice}
          </div>
        )}

        {!linksLoaded ? (
          <p className="text-sm text-[#64748B] py-6 text-center">جارٍ التحميل…</p>
        ) : families.length === 0 ? (
          <p className="text-sm text-[#64748B] py-6 text-center">
            مفيش طلاب بيتشاركوا في نفس رقم ولي الأمر دلوقتي.
          </p>
        ) : (
          <div className="space-y-3">
            {families.map(([phone, family]) => {
              const link = linkForPhone(phone);
              const chosen = selected[phone] || [];
              return (
                <div key={phone} className="border border-[#E5E0D5] rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs font-bold text-[#0F1E2E]" dir="ltr">
                      {phone}
                    </div>
                    <span className="text-[10px] font-bold text-[#8A641E] bg-[#FAF5EB] border border-[#9E7221]/30 rounded-lg px-2 py-0.5">
                      {family.length} طالب
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    {family.map((s) => {
                      const inLink = link?.studentIds.includes(s.id) || false;
                      return (
                        <label
                          key={s.id}
                          className="flex items-center justify-between gap-2 text-xs bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg px-2.5 py-1.5"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={inLink || chosen.includes(s.id)}
                              disabled={inLink || !canManage}
                              onChange={() => toggleStudent(phone, s.id)}
                            />
                            <span className="truncate font-semibold text-[#0F1E2E]">
                              {s.fullName}
                            </span>
                            <span className="text-[10px] text-[#8A641E]">#{s.studentCode}</span>
                          </span>
                          {inLink && canManage && (
                            <button
                              type="button"
                              disabled={busyPhone === phone}
                              onClick={() => void unlinkStudent(link!, s.id)}
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-[#B91C1C] hover:underline cursor-pointer"
                            >
                              <Unlink className="w-3 h-3" />
                              فصل
                            </button>
                          )}
                        </label>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {link ? (
                      <>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0D6E52] bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg px-2 py-1">
                          <ShieldCheck className="w-3 h-3" />
                          رابط عائلة نشط
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyLink(link.id)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0F1E2E] bg-white border border-[#D8D1C4] rounded-lg px-2 py-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          نسخ رابط العائلة
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            disabled={busyPhone === phone}
                            onClick={() => void createLink(phone, family)}
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-[#0B3B32] bg-[#FAF5EB] border border-[#9E7221]/40 rounded-lg px-2 py-1 cursor-pointer"
                          >
                            <Link2 className="w-3 h-3" />
                            تحديث المربوطين
                          </button>
                        )}
                      </>
                    ) : (
                      canManage && (
                        <button
                          type="button"
                          disabled={busyPhone === phone}
                          onClick={() => void createLink(phone, family)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-white bg-[#0B3B32] rounded-lg px-3 py-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          {busyPhone === phone ? 'جارٍ الربط…' : 'إنشاء رابط عائلة'}
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default GuardianFamilyLink;
