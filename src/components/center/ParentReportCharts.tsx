import React from 'react';
import { Activity, BarChart3, CalendarCheck2, LineChart, TrendingUp } from 'lucide-react';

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

const EmptyState: React.FC<{ text: string }> = ({ text }) => (
  <div className="h-[120px] flex items-center justify-center text-center px-4">
    <p className="text-xs font-semibold text-[#94A3B8] leading-relaxed">{text}</p>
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

  const presentDays = attendanceDays.filter((d) => d.status === 'present').length;
  const absentDays = attendanceDays.filter((d) => d.status !== 'present').length;

  const examPoints = exams
    .map((e) => ({ label: e.label, percent: clampPct(e.percent) }))
    .filter((e): e is { label: string; percent: number } => e.percent !== null);

  const chartW = 300;
  const chartH = 96;
  const padX = 12;
  const padY = 10;
  const stepX = examPoints.length > 1 ? (chartW - padX * 2) / (examPoints.length - 1) : 0;
  const pointXY = (i: number, pct: number) => {
    const x = examPoints.length > 1 ? padX + stepX * i : chartW / 2;
    const y = padY + (1 - pct / 100) * (chartH - padY * 2);
    return { x, y };
  };
  const linePoints = examPoints.map((p, i) => {
    const { x, y } = pointXY(i, p.percent);
    return `${x},${y}`;
  });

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

      <div className="grid gap-4 sm:grid-cols-2">
        {/* Attendance over the month - one bar per recorded session */}
        <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5">
              <CalendarCheck2 className="w-4 h-4 text-[#0D6E52]" />
              <span className="text-xs font-extrabold text-[#0F1E2E]">الحضور خلال الشهر</span>
            </div>
            {attendanceDays.length > 0 && (
              <span className="text-[10px] font-bold text-[#64748B] tabular-nums">
                {presentDays} حضور · {absentDays} غياب
              </span>
            )}
          </div>
          {attendanceDays.length === 0 ? (
            <EmptyState text="لم تُسجَّل حصص لهذا الشهر بعد. ستظهر الأعمدة هنا مع أول حصة." />
          ) : (
            <>
              <div className="flex items-end gap-1.5 h-[96px] overflow-x-auto">
                {attendanceDays.map((d, i) => {
                  const color =
                    d.status === 'present' ? '#0D6E52' : d.status === 'excused' ? '#D9A441' : '#B91C1C';
                  const height = d.status === 'present' ? 100 : 62;
                  return (
                    <div
                      key={`${d.date}-${i}`}
                      title={`${d.date} · ${
                        d.status === 'present' ? 'حضور' : d.status === 'excused' ? 'غياب بعذر' : 'غياب بدون عذر'
                      }`}
                      className="rounded-t shrink-0"
                      style={{ height: `${height}%`, backgroundColor: color, width: attendanceDays.length > 14 ? 8 : 16 }}
                    />
                  );
                })}
              </div>
              <div className="flex items-center gap-3 mt-2 text-[10px] font-semibold text-[#64748B]">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm bg-[#0D6E52]" /> حضور
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm bg-[#D9A441]" /> بعذر
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm bg-[#B91C1C]" /> بدون عذر
                </span>
              </div>
            </>
          )}
        </div>

        {/* Exam scores over the month */}
        <div className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-3.5">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5">
              <LineChart className="w-4 h-4 text-[#9E7221]" />
              <span className="text-xs font-extrabold text-[#0F1E2E]">درجات الامتحانات</span>
            </div>
            {examPoints.length > 0 && (
              <span className="text-[10px] font-bold text-[#64748B] tabular-nums">
                {examPoints.length} امتحان
              </span>
            )}
          </div>
          {examPoints.length === 0 ? (
            <EmptyState text="لا توجد امتحانات مسجّلة لهذا الشهر بعد." />
          ) : (
            <>
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-[96px]" style={{ direction: 'ltr' }}>
                {[0, 25, 50, 75, 100].map((g) => {
                  const y = padY + (1 - g / 100) * (chartH - padY * 2);
                  return (
                    <line
                      key={g}
                      x1={padX}
                      x2={chartW - padX}
                      y1={y}
                      y2={y}
                      stroke="#E5E0D5"
                      strokeWidth="1"
                      strokeDasharray={g === 0 ? '0' : '3 3'}
                    />
                  );
                })}
                {examPoints.length > 1 && (
                  <polyline
                    points={linePoints.join(' ')}
                    fill="none"
                    stroke="#9E7221"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                {examPoints.map((p, i) => {
                  const { x, y } = pointXY(i, p.percent);
                  return (
                    <g key={`${p.label}-${i}`}>
                      <circle cx={x} cy={y} r="4" fill="#fff" stroke="#9E7221" strokeWidth="2.5" />
                      <text
                        x={x}
                        y={y - 8}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="700"
                        fill="#0F1E2E"
                      >
                        {p.percent}%
                      </text>
                    </g>
                  );
                })}
              </svg>
              <div className="flex items-center justify-between gap-1 mt-1">
                {examPoints.map((p, i) => (
                  <span
                    key={`${p.label}-lbl-${i}`}
                    className="flex-1 text-center text-[9px] font-semibold text-[#64748B] truncate"
                    title={p.label}
                  >
                    {p.label}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 text-[11px] text-[#64748B] bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl px-3 py-2">
        <TrendingUp className="w-3.5 h-3.5 text-[#0D6E52] shrink-0" />
        <span>
          كل رقم هنا مقروء من حصص وامتحانات الطالب المسجّلة فعلياً، ولا شيء فيه تقديري.
        </span>
        <Activity className="w-3.5 h-3.5 text-[#9E7221] shrink-0 mr-auto" />
      </div>
    </section>
  );
};
