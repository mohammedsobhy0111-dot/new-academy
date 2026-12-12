import { GoogleGenAI, Type } from '@google/genai';

export interface MonthlyParentNarrativeRequest {
  studentName: string;
  gradeLevel: string;
  monthLabel: string;
  attendancePercent: number | null;
  attendedCount: number;
  unexcusedAbsentCount: number;
  excusedCount: number;
  examAvgPercent: number | null;
  exams: Array<{ title: string; date: string; score: number; maxScore: number; percent: number }>;
  homeworkPercent: number | null;
  homeworkEvaluation: string;
  recitationPercent: number | null;
  recitationEvaluation: string;
  activityPercent: number | null;
  activityEvaluation: string;
  teacherNotes: string[];
}

export interface MonthlyParentNarrativeResult {
  strengths: string[];
  weaknesses: string[];
  recommendation: string;
}

export class GeminiMonthlyNarrativeError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function validateMonthlyNarrativeBody(
  raw: unknown
): MonthlyParentNarrativeRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const studentName =
    typeof obj.studentName === 'string' ? obj.studentName.trim().slice(0, 120) : '';
  const monthLabel =
    typeof obj.monthLabel === 'string' ? obj.monthLabel.trim().slice(0, 60) : '';
  if (!studentName || !monthLabel) return null;

  const toNullableNum = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const toNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0);
  const toStr = (v: unknown, max = 250) =>
    typeof v === 'string' ? v.trim().slice(0, max) : '';

  const exams = Array.isArray(obj.exams)
    ? obj.exams.slice(0, 20).map((item) => {
        const g = (item || {}) as Record<string, unknown>;
        return {
          title: toStr(g.title, 120) || 'امتحان',
          date: toStr(g.date, 40),
          score: toNum(g.score),
          maxScore: Math.max(1, toNum(g.maxScore) || 100),
          percent: toNum(g.percent),
        };
      })
    : [];

  const teacherNotes = Array.isArray(obj.teacherNotes)
    ? obj.teacherNotes
        .slice(0, 15)
        .map((n) => toStr(n, 220))
        .filter(Boolean)
    : [];

  return {
    studentName,
    gradeLevel: toStr(obj.gradeLevel, 80),
    monthLabel,
    attendancePercent: toNullableNum(obj.attendancePercent),
    attendedCount: toNum(obj.attendedCount),
    unexcusedAbsentCount: toNum(obj.unexcusedAbsentCount),
    excusedCount: toNum(obj.excusedCount),
    examAvgPercent: toNullableNum(obj.examAvgPercent),
    exams,
    homeworkPercent: toNullableNum(obj.homeworkPercent),
    homeworkEvaluation: toStr(obj.homeworkEvaluation, 300),
    recitationPercent: toNullableNum(obj.recitationPercent),
    recitationEvaluation: toStr(obj.recitationEvaluation, 300),
    activityPercent: toNullableNum(obj.activityPercent),
    activityEvaluation: toStr(obj.activityEvaluation, 300),
    teacherNotes,
  };
}

export async function generateMonthlyParentNarrativeWithGemini(
  payload: MonthlyParentNarrativeRequest
): Promise<MonthlyParentNarrativeResult> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new GeminiMonthlyNarrativeError(
      'مفتاح خدمة الذكاء الاصطناعي (GEMINI_API_KEY) غير مهيأ على الخادم.',
      503
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const systemInstruction = [
    'أنت مساعد تربوي داخل منصة تعليمية تساعد المعلم في صياغة مسودة التقرير الشهري لولي الأمر.',
    'القاعدة الصارمة: اعتمد حصراً على البيانات المسجلة لهذا الطالب في الحزمة المرفقة فقط.',
    'يُمنع منعاً باتاً اختلاق درجات أو أسباب غياب أو ملاحظات غير مذكورة أو مقارنة الطالب بزملائه.',
    'صغ نقاط القوة ونقاط تحتاج تحسين وتوصية عملية للشهر القادم بلغة عربية واضحة ومهذبة ومباشرة لولي الأمر.',
    'إذا كانت بعض البيانات غير متوفرة أو قليلة، اذكر ذلك بأمانة دون افتراض.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `بيانات الطالب الشهرية المسجلة فقط:\n${JSON.stringify(payload, null, 2)}`,
          },
        ],
      },
    ],
    config: {
      systemInstruction,
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          strengths: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2 إلى 3 نقاط قوة مستندة فقط إلى الأرقام والملاحظات المسجلة',
          },
          weaknesses: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '1 إلى 3 نقاط تحتاج تحسين مستندة فقط إلى الأرقام المسجلة (أو عبارة توضح عدم وجود قصور ملحوظ)',
          },
          recommendation: {
            type: Type.STRING,
            description: 'توصية عملية موجزة ومحددة من المعلم للشهر القادم',
          },
        },
        required: ['strengths', 'weaknesses', 'recommendation'],
      },
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new GeminiMonthlyNarrativeError('لم يُرجع نموذج الذكاء الاصطناعي استجابة.', 502);
  }

  const parsed = JSON.parse(rawText) as {
    strengths?: unknown;
    weaknesses?: unknown;
    recommendation?: unknown;
  };

  const strengths = Array.isArray(parsed.strengths)
    ? parsed.strengths
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
        .slice(0, 4)
    : [];
  const weaknesses = Array.isArray(parsed.weaknesses)
    ? parsed.weaknesses
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
        .slice(0, 4)
    : [];
  const recommendation =
    typeof parsed.recommendation === 'string' ? parsed.recommendation.trim().slice(0, 600) : '';

  if (strengths.length === 0 || !recommendation) {
    throw new GeminiMonthlyNarrativeError(
      'تعذر استخراج مسودة التقرير الشهري بالصيغة المطلوبة.',
      502
    );
  }

  return {
    strengths,
    weaknesses:
      weaknesses.length > 0
        ? weaknesses
        : ['الحفاظ على نسق الحضور والمراجعة الدورية لتثبيت المستوى المسجل.'],
    recommendation,
  };
}
