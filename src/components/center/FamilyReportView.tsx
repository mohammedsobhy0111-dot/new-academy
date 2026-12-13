import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { GraduationCap, Users } from 'lucide-react';
import { db } from '../../firebase';
import { ParentLiveReportView } from './ParentLiveReportView';

interface FamilyReportViewProps {
  token: string;
  brandName?: string;
}

interface GuardianFamilyDoc {
  studentIds: string[];
  studentNames: string[];
  cardTokens: string[];
}

/**
 * Parent entry point.
 *
 * A family token opens the reports of the children stored on that document and nothing else.
 * Any other token falls straight through to the single-student report, so existing links keep
 * working exactly as before.
 */
export const FamilyReportView: React.FC<FamilyReportViewProps> = ({ token, brandName }) => {
  const [family, setFamily] = useState<GuardianFamilyDoc | null | undefined>(undefined);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const cleanToken = (token || '').trim();
    if (!cleanToken || cleanToken.length < 16) {
      setFamily(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'guardian_links', cleanToken),
      (snap) => {
        if (!snap.exists()) {
          setFamily(null);
          return;
        }
        const data = snap.data();
        const cardTokens = (data.cardTokens as string[]) || [];
        setFamily({
          studentIds: (data.studentIds as string[]) || [],
          studentNames: (data.studentNames as string[]) || [],
          cardTokens,
        });
      },
      () => setFamily(null)
    );
    return () => unsub();
  }, [token]);

  if (family === undefined) {
    return (
      <div
        dir="rtl"
        className="min-h-screen bg-[#FAF8F5] flex flex-col items-center justify-center p-6 text-center"
      >
        <div className="w-12 h-12 rounded-2xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center mb-4">
          <GraduationCap className="w-6 h-6" />
        </div>
        <p className="font-display text-lg font-bold text-[#0F1E2E]">جاري تحميل التقرير...</p>
        <p className="text-xs text-[#64748B] mt-1">بوابة ولي الأمر الآمنة · {brandName}</p>
      </div>
    );
  }

  if (!family || family.cardTokens.length === 0) {
    return <ParentLiveReportView token={token} brandName={brandName} />;
  }

  const safeIndex = Math.min(activeIndex, family.cardTokens.length - 1);

  return (
    <div dir="rtl">
      <div className="bg-[#0B3B32] text-white px-3 py-2.5 flex items-center gap-2 overflow-x-auto">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#F5D08A] shrink-0">
          <Users className="w-3.5 h-3.5" />
          أبناؤك
        </span>
        {family.cardTokens.map((cardToken, index) => (
          <button
            key={cardToken}
            type="button"
            onClick={() => setActiveIndex(index)}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
              index === safeIndex
                ? 'bg-[#F5D08A] text-[#0B3B32]'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            {family.studentNames[index] || `الطفل ${index + 1}`}
          </button>
        ))}
      </div>
      <ParentLiveReportView token={family.cardTokens[safeIndex]} brandName={brandName} />
    </div>
  );
};

export default FamilyReportView;
