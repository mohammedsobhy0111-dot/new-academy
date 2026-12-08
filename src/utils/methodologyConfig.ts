import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type {
  AcademicStatus,
  Student,
  StudentMonthlyMetrics,
  TeacherPageTab,
  TeacherProfile,
} from '../types';

export const METHODOLOGY_SYSTEM_TITLE = '__METHODOLOGY_CONFIG__';
export const METHODOLOGY_SYSTEM_GRADE = '__SYSTEM__';

export interface MethodologyCriterion {
  key: string;
  label: string;
  shortLabel: string;
  enabled: boolean;
  weight: number;
  includeInReport: boolean;
  isCustom?: boolean;
}

export interface TierThresholdsConfig {
  excellentMin: number;
  veryGoodMin: number;
  goodMin: number;
  followupMin: number;
  examPassPercent: number;
}

export interface ParentReportOptionsConfig {
  includeStudentCode: boolean;
  includeOverallLevel: boolean;
  includeAttendanceSummary: boolean;
  includeExamScores: boolean;
  includeHomework: boolean;
  includeStudied: boolean;
  includeRecitation: boolean;
  includeActivity: boolean;
  includeFees: boolean;
  includeCustomCriteria: boolean;
  includeTeacherNotes: boolean;
  includeScorecardLink: boolean;
  customIntroText: string;
  customFooterText: string;
}

export interface TeacherMethodologyConfig {
  criteria: MethodologyCriterion[];
  thresholds: TierThresholdsConfig;
  reportOptions: ParentReportOptionsConfig;
  updatedAtIso?: string;
}

export const DEFAULT_METHODOLOGY_CRITERIA: MethodologyCriterion[] = [
  {
    key: 'attendance',
    label: 'الحضور والغياب',
    shortLabel: 'الحضور',
    enabled: true,
    weight: 20,
    includeInReport: true,
  },
  {
    key: 'exam',
    label: 'درجة الامتحان والنسبة %',
    shortLabel: 'الامتحان %',
    enabled: true,
    weight: 50,
    includeInReport: true,
  },
  {
    key: 'homework',
    label: 'الواجب المنزلي',
    shortLabel: 'الواجب',
    enabled: true,
    weight: 15,
    includeInReport: true,
  },
  {
    key: 'studied',
    label: 'المذاكرة والاستعداد',
    shortLabel: 'المذاكرة',
    enabled: true,
    weight: 5,
    includeInReport: true,
  },
  {
    key: 'recitation',
    label: 'تقييم التسميع',
    shortLabel: 'التسميع',
    enabled: true,
    weight: 5,
    includeInReport: true,
  },
  {
    key: 'activity',
    label: 'النشاط التفاعلي',
    shortLabel: 'النشاط',
    enabled: true,
    weight: 5,
    includeInReport: true,
  },
  {
    key: 'fees',
    label: 'دفع المصاريف',
    shortLabel: 'المصاريف',
    enabled: true,
    weight: 0,
    includeInReport: true,
  },
];

export const DEFAULT_TIER_THRESHOLDS: TierThresholdsConfig = {
  excellentMin: 85,
  veryGoodMin: 75,
  goodMin: 60,
  followupMin: 45,
  examPassPercent: 60,
};

export const DEFAULT_PARENT_REPORT_OPTIONS: ParentReportOptionsConfig = {
  includeStudentCode: true,
  includeOverallLevel: true,
  includeAttendanceSummary: true,
  includeExamScores: true,
  includeHomework: true,
  includeStudied: true,
  includeRecitation: true,
  includeActivity: true,
  includeFees: true,
  includeCustomCriteria: true,
  includeTeacherNotes: true,
  includeScorecardLink: true,
  customIntroText: '',
  customFooterText: '',
};

export const DEFAULT_TEACHER_METHODOLOGY: TeacherMethodologyConfig = {
  criteria: DEFAULT_METHODOLOGY_CRITERIA,
  thresholds: DEFAULT_TIER_THRESHOLDS,
  reportOptions: DEFAULT_PARENT_REPORT_OPTIONS,
};

export function isSystemConfigTab(tab: Partial<TeacherPageTab>): boolean {
  return (
    tab.title === METHODOLOGY_SYSTEM_TITLE ||
    tab.gradeLevel === METHODOLOGY_SYSTEM_GRADE ||
    (typeof tab.id === 'string' && tab.id.startsWith('methodology_'))
  );
}

export function resolveTeacherMethodology(
  raw?: Partial<TeacherMethodologyConfig> | null
): TeacherMethodologyConfig {
  const rawCriteria = Array.isArray(raw?.criteria) ? raw!.criteria : [];
  const rawMap = new Map(rawCriteria.map((c) => [c.key, c]));

  const mergedBuiltIn: MethodologyCriterion[] = DEFAULT_METHODOLOGY_CRITERIA.map((def) => {
    const saved = rawMap.get(def.key);
    if (!saved) return { ...def };
    const weightNum = Number(saved.weight);
    return {
      key: def.key,
      label:
        typeof saved.label === 'string' && saved.label.trim()
          ? saved.label.trim().slice(0, 60)
          : def.label,
      shortLabel:
        typeof saved.shortLabel === 'string' && saved.shortLabel.trim()
          ? saved.shortLabel.trim().slice(0, 30)
          : typeof saved.label === 'string' && saved.label.trim()
          ? saved.label.trim().slice(0, 24)
          : def.shortLabel,
      enabled: typeof saved.enabled === 'boolean' ? saved.enabled : def.enabled,
      weight:
        Number.isFinite(weightNum) && weightNum >= 0 && weightNum <= 100
          ? Math.round(weightNum)
          : def.weight,
      includeInReport:
        typeof saved.includeInReport === 'boolean' ? saved.includeInReport : def.includeInReport,
      isCustom: false,
    };
  });

  const builtInKeys = new Set(DEFAULT_METHODOLOGY_CRITERIA.map((c) => c.key));
  const customItems: MethodologyCriterion[] = rawCriteria
    .filter((c) => c && typeof c.key === 'string' && !builtInKeys.has(c.key) && c.key.trim())
    .slice(0, 8)
    .map((c) => {
      const weightNum = Number(c.weight);
      const lbl =
        typeof c.label === 'string' && c.label.trim() ? c.label.trim().slice(0, 60) : 'بند إضافي';
      return {
        key: c.key.trim().slice(0, 40),
        label: lbl,
        shortLabel:
          typeof c.shortLabel === 'string' && c.shortLabel.trim()
            ? c.shortLabel.trim().slice(0, 30)
            : lbl.slice(0, 24),
        enabled: typeof c.enabled === 'boolean' ? c.enabled : true,
        weight:
          Number.isFinite(weightNum) && weightNum >= 0 && weightNum <= 100
            ? Math.round(weightNum)
            : 10,
        includeInReport: typeof c.includeInReport === 'boolean' ? c.includeInReport : true,
        isCustom: true,
      };
    });

  const rawT = raw?.thresholds || ({} as Partial<TierThresholdsConfig>);
  const clampPct = (v: unknown, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : fallback;
  };
  const excellentMin = clampPct(rawT.excellentMin, DEFAULT_TIER_THRESHOLDS.excellentMin);
  const veryGoodMin = Math.min(
    excellentMin,
    clampPct(rawT.veryGoodMin, DEFAULT_TIER_THRESHOLDS.veryGoodMin)
  );
  const goodMin = Math.min(veryGoodMin, clampPct(rawT.goodMin, DEFAULT_TIER_THRESHOLDS.goodMin));
  const followupMin = Math.min(
    goodMin,
    clampPct(rawT.followupMin, DEFAULT_TIER_THRESHOLDS.followupMin)
  );
  const examPassPercent = clampPct(rawT.examPassPercent, DEFAULT_TIER_THRESHOLDS.examPassPercent);

  const rawR = raw?.reportOptions || ({} as Partial<ParentReportOptionsConfig>);
  const reportOptions: ParentReportOptionsConfig = {
    includeStudentCode:
      typeof rawR.includeStudentCode === 'boolean'
        ? rawR.includeStudentCode
        : DEFAULT_PARENT_REPORT_OPTIONS.includeStudentCode,
    includeOverallLevel:
      typeof rawR.includeOverallLevel === 'boolean'
        ? rawR.includeOverallLevel
        : DEFAULT_PARENT_REPORT_OPTIONS.includeOverallLevel,
    includeAttendanceSummary:
      typeof rawR.includeAttendanceSummary === 'boolean'
        ? rawR.includeAttendanceSummary
        : DEFAULT_PARENT_REPORT_OPTIONS.includeAttendanceSummary,
    includeExamScores:
      typeof rawR.includeExamScores === 'boolean'
        ? rawR.includeExamScores
        : DEFAULT_PARENT_REPORT_OPTIONS.includeExamScores,
    includeHomework:
      typeof rawR.includeHomework === 'boolean'
        ? rawR.includeHomework
        : DEFAULT_PARENT_REPORT_OPTIONS.includeHomework,
    includeStudied:
      typeof rawR.includeStudied === 'boolean'
        ? rawR.includeStudied
        : DEFAULT_PARENT_REPORT_OPTIONS.includeStudied,
    includeRecitation:
      typeof rawR.includeRecitation === 'boolean'
        ? rawR.includeRecitation
        : DEFAULT_PARENT_REPORT_OPTIONS.includeRecitation,
    includeActivity:
      typeof rawR.includeActivity === 'boolean'
        ? rawR.includeActivity
        : DEFAULT_PARENT_REPORT_OPTIONS.includeActivity,
    includeFees:
      typeof rawR.includeFees === 'boolean'
        ? rawR.includeFees
        : DEFAULT_PARENT_REPORT_OPTIONS.includeFees,
    includeCustomCriteria:
      typeof rawR.includeCustomCriteria === 'boolean'
        ? rawR.includeCustomCriteria
        : DEFAULT_PARENT_REPORT_OPTIONS.includeCustomCriteria,
    includeTeacherNotes:
      typeof rawR.includeTeacherNotes === 'boolean'
        ? rawR.includeTeacherNotes
        : DEFAULT_PARENT_REPORT_OPTIONS.includeTeacherNotes,
    includeScorecardLink:
      typeof rawR.includeScorecardLink === 'boolean'
        ? rawR.includeScorecardLink
        : DEFAULT_PARENT_REPORT_OPTIONS.includeScorecardLink,
    customIntroText:
      typeof rawR.customIntroText === 'string' ? rawR.customIntroText.slice(0, 220) : '',
    customFooterText:
      typeof rawR.customFooterText === 'string' ? rawR.customFooterText.slice(0, 220) : '',
  };

  return {
    criteria: [...mergedBuiltIn, ...customItems],
    thresholds: {
      excellentMin,
      veryGoodMin,
      goodMin,
      followupMin,
      examPassPercent,
    },
    reportOptions,
    updatedAtIso: typeof raw?.updatedAtIso === 'string' ? raw.updatedAtIso : undefined,
  };
}

export function getMethodologyStorageKey(teacherId: string): string {
  return `na_methodology_${teacherId || 'default'}`;
}

export function loadLocalTeacherMethodology(teacherId: string): TeacherMethodologyConfig | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(getMethodologyStorageKey(teacherId));
    if (!raw) return null;
    return resolveTeacherMethodology(JSON.parse(raw) as Partial<TeacherMethodologyConfig>);
  } catch {
    return null;
  }
}

export function extractMethodologyFromPageTabs(
  pageTabs: TeacherPageTab[] | undefined,
  teacherId: string
): TeacherMethodologyConfig {
  const safeTeacherId = teacherId || 'default';
  if (Array.isArray(pageTabs)) {
    const found = pageTabs.find(
      (t) =>
        isSystemConfigTab(t) &&
        (t.teacherId === safeTeacherId || t.id === `methodology_${safeTeacherId}`)
    );
    if (found?.description) {
      try {
        const parsed = JSON.parse(found.description) as Partial<TeacherMethodologyConfig>;
        return resolveTeacherMethodology(parsed);
      } catch {
        // Fallback below
      }
    }
  }
  return loadLocalTeacherMethodology(safeTeacherId) || resolveTeacherMethodology(null);
}

export async function saveTeacherMethodology(params: {
  teacherId: string;
  config: TeacherMethodologyConfig;
  ownerId: string;
}): Promise<TeacherMethodologyConfig> {
  const { teacherId, config, ownerId } = params;
  const safeTeacherId = (teacherId || 'default').slice(0, 128);
  const resolved = resolveTeacherMethodology({
    ...config,
    updatedAtIso: new Date().toISOString(),
  });

  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(getMethodologyStorageKey(safeTeacherId), JSON.stringify(resolved));
    }
  } catch {
    // Ignore storage quota errors
  }

  if (ownerId && safeTeacherId !== 'all') {
    const docId = `methodology_${safeTeacherId}`.slice(0, 128);
    const ref = doc(db, 'teacher_page_tabs', docId);
    const serialized = JSON.stringify(resolved).slice(0, 2950);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        gradeLevel: METHODOLOGY_SYSTEM_GRADE,
        tabKind: 'custom',
        title: METHODOLOGY_SYSTEM_TITLE,
        description: serialized,
        completedTopics: [],
        upcomingTopics: [],
        isVisible: false,
        displayOrder: 99,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        teacherId: safeTeacherId,
        gradeLevel: METHODOLOGY_SYSTEM_GRADE,
        tabKind: 'custom',
        title: METHODOLOGY_SYSTEM_TITLE,
        description: serialized,
        completedTopics: [],
        upcomingTopics: [],
        isVisible: false,
        displayOrder: 99,
        ownerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  return resolved;
}

// --- Custom Criterion Metadata stored safely inside entry.notes ---
const CUSTOM_NOTE_REGEX = /\[بند:([a-zA-Z0-9_-]+)=(\d{1,3})\]/g;

export function extractCustomRatingsFromNotes(notes?: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (!notes) return out;
  let m: RegExpExecArray | null;
  const re = new RegExp(CUSTOM_NOTE_REGEX.source, 'g');
  while ((m = re.exec(notes)) !== null) {
    const val = Number(m[2]);
    if (Number.isFinite(val)) {
      out[m[1]] = Math.min(100, Math.max(0, Math.round(val)));
    }
  }
  return out;
}

export function stripCustomRatingsFromNotes(notes?: string): string {
  if (!notes) return '';
  return notes.replace(CUSTOM_NOTE_REGEX, '').replace(/\s{2,}/g, ' ').trim();
}

export function mergeCustomRatingsIntoNotes(
  humanNotes: string,
  ratings: Record<string, number>
): string {
  const cleanText = stripCustomRatingsFromNotes(humanNotes);
  const tags = Object.entries(ratings)
    .filter(([, val]) => Number.isFinite(val) && val >= 0)
    .map(([k, val]) => `[بند:${k}=${Math.min(100, Math.max(0, Math.round(val)))}]`);
  return [cleanText, ...tags].filter(Boolean).join(' ').slice(0, 300);
}

export function getMethodologyTierLabel(
  pct: number,
  thresholds?: TierThresholdsConfig
): {
  label: AcademicStatus;
  colorClass: string;
  barClass: string;
} {
  const t = thresholds || DEFAULT_TIER_THRESHOLDS;
  if (pct >= t.excellentMin) {
    return { label: 'ممتاز', colorClass: 'text-[#0D6E52]', barClass: 'bg-[#0D6E52]' };
  }
  if (pct >= t.veryGoodMin) {
    return { label: 'جيد جدا', colorClass: 'text-[#0B3B32]', barClass: 'bg-[#10B981]' };
  }
  if (pct >= t.goodMin) {
    return { label: 'جيد', colorClass: 'text-[#8A641E]', barClass: 'bg-[#D97706]' };
  }
  if (pct >= t.followupMin) {
    return { label: 'يحتاج متابعة', colorClass: 'text-[#B45309]', barClass: 'bg-[#F59E0B]' };
  }
  return { label: 'متعثر', colorClass: 'text-[#B91C1C]', barClass: 'bg-[#DC2626]' };
}

export function getCriterionLabel(
  methodology: TeacherMethodologyConfig,
  key: string,
  fallback: string
): string {
  return methodology.criteria.find((c) => c.key === key)?.label || fallback;
}

export function buildCustomMonthlyParentReportText(params: {
  student: Student;
  teacher?: TeacherProfile | null;
  metrics: StudentMonthlyMetrics | undefined;
  monthName: string;
  targetYear: number;
  methodology: TeacherMethodologyConfig;
  shareUrl?: string;
}): string {
  const { student, teacher, metrics, monthName, targetYear, methodology, shareUrl } = params;
  const opts = methodology.reportOptions;
  const critMap = new Map(methodology.criteria.map((c) => [c.key, c]));
  const canShowCrit = (key: string, reportOpt: boolean) => {
    const crit = critMap.get(key);
    return reportOpt && (!crit || (crit.enabled && crit.includeInReport));
  };

  const lines: string[] = [];
  if (opts.customIntroText.trim()) {
    lines.push(opts.customIntroText.trim());
  }

  const codeSegment = opts.includeStudentCode ? ` (كود #${student.studentCode})` : '';
  lines.push(
    `تقرير شهر ${monthName} ${targetYear} للطالب ${student.fullName}${codeSegment}`
  );
  lines.push(
    teacher ? `مع ${teacher.name} (${teacher.subject}) · ${student.gradeLevel}` : student.gradeLevel
  );

  if (canShowCrit('attendance', opts.includeAttendanceSummary)) {
    const lbl = getCriterionLabel(methodology, 'attendance', 'الحضور والالتزام');
    lines.push(
      `• ${lbl}: ${
        metrics?.attendancePercent !== null && metrics?.attendancePercent !== undefined
          ? `${metrics.attendancePercent}% (حضر ${metrics.attendedCount} / غاب ${metrics.absentCount} من ${metrics.totalSessions} حصة)`
          : 'لم يُرصد بعد'
      }`
    );
  }

  if (canShowCrit('exam', opts.includeExamScores)) {
    const lbl = getCriterionLabel(methodology, 'exam', 'الامتحانات');
    lines.push(
      `• ${lbl}: ${
        metrics?.examAvgPercent !== null && metrics?.examAvgPercent !== undefined
          ? `${metrics.examAvgPercent}% (${metrics.examCount} اختبار)`
          : 'لا يوجد'
      }`
    );
  }

  const followParts: string[] = [];
  if (canShowCrit('homework', opts.includeHomework)) {
    const lbl = critMap.get('homework')?.shortLabel || 'الواجب';
    followParts.push(
      `${lbl}: ${
        metrics?.homeworkPercent !== null && metrics?.homeworkPercent !== undefined
          ? `${metrics.homeworkPercent}%`
          : '—'
      }`
    );
  }
  if (canShowCrit('studied', opts.includeStudied)) {
    const lbl = critMap.get('studied')?.shortLabel || 'المذاكرة';
    followParts.push(
      `${lbl}: ${
        metrics?.studiedPercent !== null && metrics?.studiedPercent !== undefined
          ? `${metrics.studiedPercent}%`
          : '—'
      }`
    );
  }
  if (canShowCrit('recitation', opts.includeRecitation)) {
    const lbl = critMap.get('recitation')?.shortLabel || 'التسميع';
    followParts.push(
      `${lbl}: ${
        metrics?.recitationPercent !== null && metrics?.recitationPercent !== undefined
          ? `${metrics.recitationPercent}%`
          : '—'
      }`
    );
  }
  if (canShowCrit('activity', opts.includeActivity)) {
    const lbl = critMap.get('activity')?.shortLabel || 'النشاط';
    followParts.push(
      `${lbl}: ${
        metrics?.activityPercent !== null && metrics?.activityPercent !== undefined
          ? `${metrics.activityPercent}%`
          : '—'
      }`
    );
  }
  if (followParts.length > 0) {
    lines.push(`• ${followParts.join(' · ')}`);
  }

  if (opts.includeCustomCriteria && metrics?.customCriteriaPercents) {
    methodology.criteria
      .filter((c) => c.isCustom && c.enabled && c.includeInReport)
      .forEach((c) => {
        const val = metrics.customCriteriaPercents?.[c.key];
        if (val !== undefined && val !== null) {
          lines.push(`• ${c.label}: ${val}%`);
        }
      });
  }

  if (canShowCrit('fees', opts.includeFees)) {
    const lbl = getCriterionLabel(methodology, 'fees', `المدفوع في ${monthName}`);
    const monthlyPaid = metrics?.monthlyPaidAmount ?? 0;
    const monthlyDue = Math.max(0, Number(student.tuitionAmountDue) || 0);
    lines.push(
      `• ${lbl}: ${monthlyPaid} ج.م${monthlyDue > 0 ? ` (المقرر: ${monthlyDue} ج.م)` : ''}`
    );
  }

  if (opts.includeOverallLevel && metrics?.overallLevelPercent !== null && metrics?.overallLevelPercent !== undefined) {
    const tier = getMethodologyTierLabel(metrics.overallLevelPercent, methodology.thresholds);
    lines.push(`• التقييم العام للشهر: ${metrics.overallLevelPercent}% (${tier.label})`);
  }

  if (opts.includeTeacherNotes && student.generalNote?.trim()) {
    lines.push(`• ملاحظة المعلم: ${student.generalNote.trim()}`);
  }

  if (opts.includeScorecardLink && shareUrl) {
    lines.push(`بطاقة الطالب الرقمية: ${shareUrl}`);
  }

  if (opts.customFooterText.trim()) {
    lines.push(opts.customFooterText.trim());
  }

  return lines.filter(Boolean).join('\n');
}
