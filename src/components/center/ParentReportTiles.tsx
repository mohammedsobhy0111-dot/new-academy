import React, { useState } from 'react';
import {
  Award,
  BookOpenCheck,
  CalendarCheck2,
  ChevronDown,
  ClipboardList,
  Mic2,
  Sparkles,
  Wallet,
} from 'lucide-react';

interface DateItem {
  date: string;
  title?: string;
  reason?: string;
}

interface ExamItem {
  title: string;
  date: string;
  score: number;
  maxScore: number;
  percent: number;
}

interface TileData {
  present: DateItem[];
  excused: DateItem[];
  absent: DateItem[];
  attendedCount: number;
  totalSessions: number;
  exams: ExamItem[];
  examAvgPercent: number | null;
  homeworkPercent: number | null;
  homeworkDone: number;
  homeworkIncomplete: number;
  homeworkMissed: number;
  homeworkEvaluation?: string;
  activityPercent: number | null;
  activityEvaluation?: string;
  recitationPercent: number | null;
  recitationMastered: number;
  recitationMedium: number;
  recitationFailed: number;
  recitationEvaluation?: string;
  fees: {
    status?: string;
    paid?: number;
    due?: number;
  };
}

interface ParentReportTilesProps {
  data: TileData;
}

const fmtDate = (d: string) => {
  if (!d) return '—';
  const parts = d.slice(0, 10).split('-');
  if (parts.length === 3) return `${parts[2]}-${parts[1]}-${parts[0]}`;
  return d;
};

const Tile: React.FC<{
  title: string;
  value: string;
  hint: string;
  icon: React.ReactNode;
  accent: string;
  children: React.ReactNode;
  empty?: boolean;
}> = ({ title, value, hint, icon, accent, children, empty }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="bg-white border border-[#E5E0D5] rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-3 p-4 text-right cursor-pointer hover:bg-[#FAF8F5] transition-colors"
      >
        <span
          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
          style={{ backgroundColor: `${accent}1A`, color: accent }}
        >
          {icon}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-extrabold text-[#0F1E2E]">{title}</span>
          <span className="block text-[11px] text-[#64748B] mt-0.5">{hint}</span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          <span
            className="text-sm font-extrabold tabular-nums"
            style={{ color: empty ? '#94A3B8' : accent }}
          >
            {value}
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[#94A3B8] transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>
      {open && (
        <div className="border-t border-[#E5E0D5] bg-[#FCFBF8] p-4 space-y-2 text-xs text-[#0F1E2E]">
          {children}
        </div>
      )}
    </div>
  );
};

const Empty: React.FC<{ text: string }> = ({ text }) => (
  <p className="text-[11px] font-semibold text-[#94A3B8] py-2">{text}</p>
);

export const ParentReportTiles: React.FC<ParentReportTilesProps> = ({ data }) => {
  const pct = (v: number | null) => (typeof v === 'number' ? `${Math.round(v)}%` : '—');
  const allSessions: { date: string; status: 'present' | 'excused' | 'absent' }[] = [
    ...data.present.map((d) => ({ date: d.date, status: 'present' as const })),
    ...data.excused.map((d) => ({ date: d.date, status: 'excused' as const })),
    ...data.absent.map((d) => ({ date: d.date, status: 'absent' as const })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  return (
    <section className="space-y-2.5">
      <div className="flex items-center gap-2 px-1">
        <Sparkles className="w-4 h-4 text-[#9E7221]" />
        <h3 className="text-sm font-extrabold text-[#0F1E2E]">التفاصيل</h3>
        <span className="text-[11px] text-[#64748B]">اضغط على أي بند لفتح تفاصيله كاملة</span>
      </div>

      <Tile
        title="الحضور"
        value={pct(
          data.totalSessions > 0
            ? (data.attendedCount / Math.max(1, data.totalSessions)) * 100
            : null
        )}
        hint={`حضر ${data.attendedCount} من ${data.totalSessions} حصة`}
        icon={<CalendarCheck2 className="w-5 h-5" />}
        accent="#0D6E52"
        empty={allSessions.length === 0}
      >
        {allSessions.length === 0 ? (
          <Empty text="لم تُسجَّل حصص لهذا الشهر بعد." />
        ) : (
          <ul className="divide-y divide-[#E5E0D5]">
            {allSessions.map((s, i) => (
              <li key={`${s.date}-${i}`} className="flex items-center justify-between py-1.5">
                <span className="font-semibold tabular-nums">{fmtDate(s.date)}</span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                    s.status === 'present'
                      ? 'bg-[#ECFDF5] text-[#065F46]'
                      : s.status === 'excused'
                      ? 'bg-[#FEF3C7] text-[#92400E]'
                      : 'bg-[#FEF2F2] text-[#B91C1C]'
                  }`}
                >
                  {s.status === 'present' ? 'حاضر' : s.status === 'excused' ? 'غائب بعذر' : 'غائب'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Tile>

      <Tile
        title="الامتحانات"
        value={pct(data.examAvgPercent)}
        hint={data.exams.length > 0 ? `${data.exams.length} امتحان مسجّل` : 'لا توجد امتحانات هذا الشهر'}
        icon={<ClipboardList className="w-5 h-5" />}
        accent="#9E7221"
        empty={data.exams.length === 0}
      >
        {data.exams.length === 0 ? (
          <Empty text="لا توجد امتحانات مسجّلة لهذا الشهر بعد." />
        ) : (
          <ul className="divide-y divide-[#E5E0D5]">
            {data.exams.map((ex, i) => (
              <li key={`${ex.title}-${i}`} className="py-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold truncate">{ex.title}</span>
                  <span className="font-extrabold tabular-nums shrink-0">
                    {ex.score} / {ex.maxScore}{' '}
                    <span className="text-[#64748B] font-semibold">({Math.round(ex.percent)}%)</span>
                  </span>
                </div>
                <span className="text-[11px] text-[#64748B] tabular-nums">{fmtDate(ex.date)}</span>
              </li>
            ))}
          </ul>
        )}
      </Tile>

      <Tile
        title="الواجب"
        value={pct(data.homeworkPercent)}
        hint={`أُنجز ${data.homeworkDone} · ناقص ${data.homeworkIncomplete} · لم يُسلَّم ${data.homeworkMissed}`}
        icon={<BookOpenCheck className="w-5 h-5" />}
        accent="#0F1E2E"
        empty={data.homeworkPercent === null}
      >
        {data.homeworkPercent === null ? (
          <Empty text="لا توجد بيانات واجب لهذا الشهر." />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-white border border-[#E5E0D5] rounded-lg p-2 text-center">
                <span className="block text-[11px] text-[#64748B]">أُنجز</span>
                <span className="font-extrabold text-[#0D6E52] tabular-nums">{data.homeworkDone}</span>
              </div>
              <div className="bg-white border border-[#E5E0D5] rounded-lg p-2 text-center">
                <span className="block text-[11px] text-[#64748B]">ناقص</span>
                <span className="font-extrabold text-[#92400E] tabular-nums">{data.homeworkIncomplete}</span>
              </div>
              <div className="bg-white border border-[#E5E0D5] rounded-lg p-2 text-center">
                <span className="block text-[11px] text-[#64748B]">لم يُسلَّم</span>
                <span className="font-extrabold text-[#B91C1C] tabular-nums">{data.homeworkMissed}</span>
              </div>
            </div>
            {data.homeworkEvaluation && (
              <p className="text-[11px] text-[#0F1E2E] font-semibold pt-1">{data.homeworkEvaluation}</p>
            )}
          </>
        )}
      </Tile>

      <Tile
        title="التفاعل"
        value={pct(data.activityPercent)}
        hint="المشاركة داخل الحصة"
        icon={<Award className="w-5 h-5" />}
        accent="#7C5CBF"
        empty={data.activityPercent === null}
      >
        {data.activityPercent === null ? (
          <Empty text="لا توجد بيانات تفاعل لهذا الشهر." />
        ) : (
          <p className="text-[11px] font-semibold">
            {data.activityEvaluation || `نسبة التفاعل ${Math.round(data.activityPercent)}% من الحصص.`}
          </p>
        )}
      </Tile>

      <Tile
        title="التسميع"
        value={pct(data.recitationPercent)}
        hint={`متقن ${data.recitationMastered} · متوسط ${data.recitationMedium} · ضعيف ${data.recitationFailed}`}
        icon={<Mic2 className="w-5 h-5" />}
        accent="#0E7490"
        empty={data.recitationPercent === null}
      >
        {data.recitationPercent === null ? (
          <Empty text="لا توجد بيانات تسميع لهذا الشهر." />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-white border border-[#E5E0D5] rounded-lg p-2 text-center">
                <span className="block text-[11px] text-[#64748B]">متقن</span>
                <span className="font-extrabold text-[#0D6E52] tabular-nums">{data.recitationMastered}</span>
              </div>
              <div className="bg-white border border-[#E5E0D5] rounded-lg p-2 text-center">
                <span className="block text-[11px] text-[#64748B]">متوسط</span>
                <span className="font-extrabold text-[#92400E] tabular-nums">{data.recitationMedium}</span>
              </div>
              <div className="bg-white border border-[#E5E0D5] rounded-lg p-2 text-center">
                <span className="block text-[11px] text-[#64748B]">ضعيف</span>
                <span className="font-extrabold text-[#B91C1C] tabular-nums">{data.recitationFailed}</span>
              </div>
            </div>
            {data.recitationEvaluation && (
              <p className="text-[11px] text-[#0F1E2E] font-semibold pt-1">{data.recitationEvaluation}</p>
            )}
          </>
        )}
      </Tile>

      <Tile
        title="المصروفات"
        value={data.fees.status || '—'}
        hint={
          typeof data.fees.paid === 'number'
            ? `المدفوع ${data.fees.paid} ج.م${typeof data.fees.due === 'number' ? ` من ${data.fees.due} ج.م` : ''}`
            : 'لم تُسجَّل مصروفات لهذا الشهر'
        }
        icon={<Wallet className="w-5 h-5" />}
        accent="#B45309"
        empty={!data.fees.status}
      >
        <p className="text-[11px] font-semibold">
          الحالة: {data.fees.status || 'غير مسجّلة'}
          {typeof data.fees.paid === 'number' ? ` · المدفوع ${data.fees.paid} ج.م` : ''}
          {typeof data.fees.due === 'number' && data.fees.due > 0 ? ` · المستحق ${data.fees.due} ج.م` : ''}
        </p>
      </Tile>
    </section>
  );
};
