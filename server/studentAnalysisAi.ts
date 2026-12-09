import { GoogleGenAI, Type } from '@google/genai';

export interface AnalyzeStudentPayload {
  studentName: string;
  status: 'مستقر' | 'يحتاج متابعة' | 'في خطر';
  statusReasons: string[];
  metrics: {
    attendancePercent: number | null;
    attendedCount: number;
    totalSessions: number;
    homeworkPercent: number | null;
    examAvgPercent: number | null;
    consecutiveAbsences: number;
    recentExamsCount: number;
    examTrend: string;
    recitationStatus: string;
    activityStatus: string;
    tuitionStatus: string;
    tuitionAmountDue: number;
    tuitionAmountPaid: number;
    openAlertsCount: number;
    metricsSource: string;
  };
  recentExamGrades: Array<{
    title: string;
    score: number;
    maxScore: number;
    percent: number;
    dateLabel: string;
  }>;
  notesUsed: string[];
}

export interface StudentAnalysisAiResult {
  statusOneLine: string;
  strongestPoint: string;
  weakestPoint: string;
  actionSteps: [string, string, string];
}

export class GeminiAnalysisConfigError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function validateAnalyzeStudentBody(raw: unknown): AnalyzeStudentPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const studentName = typeof obj.studentName === 'string' ? obj.studentName.trim().slice(0, 120) : '';
  const status = obj.status;
  if (
    !studentName ||
    (status !== 'مستقر' && status !== 'يحتاج متابعة' && status !== 'في خطر') ||
    !obj.metrics ||
    typeof obj.metrics !== 'object'
  ) {
    return null;
  }

  const m = obj.metrics as Record<string, unknown>;
  const toNullableNum = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const toNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const toStr = (v: unknown, fallback = 'غير مسجل') =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : fallback;

  const recentExamGrades = Array.isArray(obj.recentExamGrades)
    ? obj.recentExamGrades.slice(0, 3).map((item) => {
        const g = (item || {}) as Record<string, unknown>;
        return {
          title: toStr(g.title, 'امتحان').slice(0, 120),
          score: toNum(g.score),
          maxScore: Math.max(1, toNum(g.maxScore) || 100),
          percent: toNum(g.percent),
          dateLabel: toStr(g.dateLabel, '').slice(0, 40),
        };
      })
    : [];

  const statusReasons = Array.isArray(obj.statusReasons)
    ? obj.statusReasons.slice(0, 6).map((s) => String(s).trim().slice(0, 160))
    : [];

  const notesUsed = Array.isArray(obj.notesUsed)
    ? obj.notesUsed
        .slice(0, 3)
        .map((n) => String(n).trim().slice(0, 400))
        .filter(Boolean)
    : [];

  return {
    studentName,
    status,
    statusReasons,
    metrics: {
      attendancePercent: toNullableNum(m.attendancePercent),
      attendedCount: toNum(m.attendedCount),
      totalSessions: toNum(m.totalSessions),
      homeworkPercent: toNullableNum(m.homeworkPercent),
      examAvgPercent: toNullableNum(m.examAvgPercent),
      consecutiveAbsences: toNum(m.consecutiveAbsences),
      recentExamsCount: toNum(m.recentExamsCount),
      examTrend: toStr(m.examTrend, 'غير كافٍ'),
      recitationStatus: toStr(m.recitationStatus, 'غير مسجل'),
      activityStatus: toStr(m.activityStatus, 'غير مسجل'),
      tuitionStatus: toStr(m.tuitionStatus, 'غير محدد'),
      tuitionAmountDue: toNum(m.tuitionAmountDue),
      tuitionAmountPaid: toNum(m.tuitionAmountPaid),
      openAlertsCount: toNum(m.openAlertsCount),
      metricsSource: toStr(m.metricsSource, 'enrollment_cards'),
    },
    recentExamGrades,
    notesUsed,
  };
}

export async function generateStudentAnalysisWithGemini(
  payload: AnalyzeStudentPayload
): Promise<StudentAnalysisAiResult> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new GeminiAnalysisConfigError(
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

  const dataSummary = {
    studentFirstNameOrLabel: payload.studentName,
    fixedStatusFromRules: payload.status,
    fixedStatusReasons: payload.statusReasons,
    metrics: payload.metrics,
    last3ExamGrades: payload.recentExamGrades,
    last3WrittenNotes: payload.notesUsed,
  };

  const systemInstruction = [
    'أنت مساعد تحليل تربوي وإداري داخل سنتر تعليمي.',
    'مهمتك تلخيص بيانات الطالب الرقمية والملاحظات المسجلة فقط وإرجاع JSON منظم بالعربية الفصحى الواضحة.',
    'قواعد صارمة لا يجوز مخالفتها أبداً:',
    '1. اعتمد الحالة الثابتة المرسلة لك (fixedStatusFromRules) كما هي في statusOneLine ولا تخترع حالة أخرى.',
    '2. يجب أن ترتبط كل خطوة من الخطوات الثلاث (actionSteps) برقم حقيقي صريح من أرقام الطالب المرسلة (مثل نسبة الحضور %، عدد الحصص، متوسط الامتحانات %، درجة آخر امتحان، نسبة الواجب %، عدد الغيابات المتتالية، المبلغ المدفوع/المستحق، أو عدد التنبيهات المفتوحة).',
    '3. ممنوع تماماً ذكر اسم أي طالب آخر أو عمل أي مقارنة مع طلاب أو مجموعات أخرى.',
    '4. ممنوع اختراع أو افتراض أي سبب غير مذكور صراحةً في الأرقام أو الملاحظات المرسلة (لا تفترض ظروفاً أسرية أو نفسية أو صحية لم تُكتب).',
    '5. ممنوع إصدار حكم نهائي أو قاطع على مستوى الطالب أو مستقبله (استخدم لغة متابعة عملية مبنية على الأرقام الحالية فقط).',
    '6. اجعل statusOneLine سطراً واحداً واضحاً، وstrongestPoint محددة بالأرقام، وweakestPoint محددة بالأرقام/الملاحظات، وactionSteps مصفوفة من 3 خطوات محددة وقابلة للتنفيذ.',
  ].join('\n');

  const promptText = `حلّل بيانات هذا الطالب فقط التزاماً بالتعليمات الصارمة:\n${JSON.stringify(
    dataSummary,
    null,
    2
  )}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: promptText,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          statusOneLine: {
            type: Type.STRING,
            description: 'وصف الحالة الثابتة للطالب في سطر واحد مرتبط بأرقامه.',
          },
          strongestPoint: {
            type: Type.STRING,
            description: 'أقوى نقطة لدى الطالب استناداً إلى أرقامه وملاحظاته فقط.',
          },
          weakestPoint: {
            type: Type.STRING,
            description: 'أضعف نقطة تحتاج إلى دعم استناداً إلى الأرقام أو الملاحظات المسجلة فقط.',
          },
          actionSteps: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description:
              'بالضبط 3 خطوات عملية محددة للتعامل مع الطالب، كل خطوة تذكر رقماً من أرقامه.',
          },
        },
        required: ['statusOneLine', 'strongestPoint', 'weakestPoint', 'actionSteps'],
      },
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new GeminiAnalysisConfigError('لم يرجع نموذج الذكاء الاصطناعي استجابة صالحة.', 502);
  }

  let parsed: Partial<StudentAnalysisAiResult>;
  try {
    parsed = JSON.parse(rawText) as Partial<StudentAnalysisAiResult>;
  } catch {
    throw new GeminiAnalysisConfigError('استجابة نموذج التحليل ليست بصيغة JSON صالحة.', 502);
  }

  const statusOneLine =
    typeof parsed.statusOneLine === 'string' ? parsed.statusOneLine.trim().slice(0, 400) : '';
  const strongestPoint =
    typeof parsed.strongestPoint === 'string' ? parsed.strongestPoint.trim().slice(0, 500) : '';
  const weakestPoint =
    typeof parsed.weakestPoint === 'string' ? parsed.weakestPoint.trim().slice(0, 500) : '';
  const steps = Array.isArray(parsed.actionSteps)
    ? parsed.actionSteps
        .map((s) => String(s).trim().slice(0, 500))
        .filter(Boolean)
        .slice(0, 3)
    : [];

  if (!statusOneLine || !strongestPoint || !weakestPoint || steps.length < 3) {
    throw new GeminiAnalysisConfigError('اكتمل رد النموذج بحقول ناقصة، يرجى إعادة المحاولة.', 502);
  }

  return {
    statusOneLine,
    strongestPoint,
    weakestPoint,
    actionSteps: [steps[0], steps[1], steps[2]],
  };
}
