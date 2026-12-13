import React from 'react';
import { BarChart3, TrendingUp } from 'lucide-react';

interface ExamPoint {
  label: string;
  percent: number;
}

interface AttendanceDay {
  date: string;
  status: 'present' | 'excused' | 'absent';
}

interface ParentReportChartsProps {
  overallPercent: number | null;
  attendancePercent: number | null;
  homeworkPercent: number | null;
  examAvgPercent: number | null;
  activityPercent: number | null;
  recitationPercent: number | null;
  exams: ExamPoint[];
  attendanceDays: AttendanceDay[];
  monthLabel?: string;
}

const clampPct = (v: number | null | undefined): number | null => {
  if (typeof v !== 'number' || Number.isNaN(v)) return null;
  return Math.max(0, Math.min(100, Math.round(v)));
};

const ringColor = (pct: number) => (pct >= 85 ? '#0D6E52' : pct >= 70 ? '#9E7221' : '#B45309');

const LevelRing: React.FC<{ percent: number | null }> = ({ percent }) => {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const value = percent ?? 0;
  const dash = (value / 100) * circumference;

  return (
    <div className="relative w-[148px] h-[148px] shrink-0">
      <svg viewBox="0 0 128 128" className="w-full h-full -rotate-90">
        <circle cx="64" cy="64" r={radius} fill="none" stroke="#EDE7DA" strokeWidth="12" />
        {percent !== null && (
          <circle
            cx="64"
            cy="64"
            r={radius}
            fill="none"
            stroke={ringColor(value)}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference - dash}`}
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-2xl font-extrabold text-[#0F1E2E] tabular-nums">
          {percent !== null ? `${percent}%` : '—'}
        </span>
        <span className="text-[10px] font-bold text-[#64748B] mt-0.5">المستوى العام</span>
      </div>
    </div>
  );
};

const BreakdownBar: React.FC<{ label: string; percent: number | null; tone?: string }> = ({
  label,
  percent,
  tone = '#0D6E52',
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px] font-bold text-[#0F1E2E]">
      <span>{label}</span>
      <span className="tabular-nums text-[#64748B]">{percent !== null ? `${percent}%` : '—'}</span>
    </div>
    <div className="h-2 rounded-full bg-[#EDE7DA] overflow-hidden">
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${percent ?? 0}%`, backgroundColor: percent !== null ? tone : 'transparent' }}
      />
    </div>
  </div>
);

export const ParentReportCharts: React.FC<ParentReportChartsProps> = ({
  overallPercent,
  attendancePercent,
  homeworkPercent,
  examAvgPercent,
  activityPercent,
  recitationPercent,
  exams,
  attendanceDays,
  monthLabel,
}) => {
  const overall = clampPct(overallPercent);
  const attendance = clampPct(attendancePercent);
  const homework = clampPct(homeworkPercent);
  const examAvg = clampPct(examAvgPercent);
  const activity = clampPct(activityPercent);
  const recitation = clampPct(recitationPercent);

  return (
    <section className="bg-white border border-[#E5E0D5] rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D5] pb-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-5 h-5 text-[#0D6E52]" />
          <div>
            <h3 className="text-sm font-extrabold text-[#0F1E2E]">لوحة أداء الطالب</h3>
            <p className="text-[11px] text-[#64748B]">
              {monthLabel ? `قراءة بصرية سريعة لشهر ${monthLabel}` : 'قراءة بصرية سريعة لمستوى الطالب'}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-5">
        <LevelRing percent={overall} />
        <div className="flex-1 min-w-[220px] space-y-2.5">
          <BreakdownBar label="الحضور والانضباط" percent={attendance} />
          <BreakdownBar label="الواجب" percent={homework} tone="#9E7221" />
          <BreakdownBar label="متوسط الامتحانات" percent={examAvg} tone="#0F1E2E" />
          <BreakdownBar label="التفاعل والمشاركة" percent={activity} tone="#7C5CBF" />
          <BreakdownBar label="التسميع" percent={recitation} tone="#0E7490" />
        </div>
      </div>

      <div className="flex items-center gap-2 text-[11px] text-[#64748B] bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl px-3 py-2">
        <TrendingUp className="w-3.5 h-3.5 text-[#0D6E52] shrink-0" />
        <span>
          كل رقم هنا مقروء من حصص وامتحانات الطالب المسجّلة فعلياً، ولا شيء فيه تقديري.
        </span>
      </div>
    </section>
  );
};
