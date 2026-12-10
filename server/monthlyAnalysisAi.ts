import { GoogleGenAI, Type } from '@google/genai';

export interface MonthlyMetricsPayload {
  attendanceRate: number;
  absenceCount: number;
  monthlyRevenue: number;
  newStudentsCount: number;
  droppedStudentsCount: number;
  teacherAvgSessions: number;
  totalSessionsCount: number;
  activeTeachersCount: number;
  attendanceRecordsCount: number;
  revenueRecordsCount: number;
}

export interface TeacherSessionsBreakdownPayload {
  teacherId: string;
  teacherName: string;
  subject: string;
  sessionsCount: number;
}

export interface RuleEvaluationPayload {
  ruleId: string;
  name: string;
  metric: string;
  operator: string;
  threshold: number;
  period: string;
  severity: string;
  currentValue: number;
  previousValue: number;
  triggered: boolean;
}

export interface MonthlyAnalysisRequestPayload {
  monthKey: string;
  prevMonthKey: string;
  currentMetrics: MonthlyMetricsPayload;
  previousMetrics: MonthlyMetricsPayload;
  teacherBreakdown: TeacherSessionsBreakdownPayload[];
  rulesEvaluation: RuleEvaluationPayload[];
}

export interface MonthlyAnalysisRecommendationResult {
  rank: number;
  title: string;
  action: string;
  estimatedCost: string;
  expectedImpact: string;
  supportingMetric: string;
}

export interface MonthlyAnalysisNextMetricResult {
  metricKey: string;
  metricLabel: string;
  targetValue: string;
  rationale: string;
}

export interface MonthlyAnalysisAiResponse {
  changesSummary: string;
  probableCause: string;
  confidenceLevel: 'عالي' | 'متوسط' | 'ضعيف';
  insufficientData: boolean;
  recommendations: MonthlyAnalysisRecommendationResult[];
  nextMonthMetric: MonthlyAnalysisNextMetricResult;
}

export class GeminiMonthlyAnalysisError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.statusCode = statusCode;
  }
}

function clampNonNegNumber(val: unknown, max = 100000000): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(max, Math.round(num * 100) / 100);
}

function parseMetricsObject(raw: unknown): MonthlyMetricsPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  return {
    attendanceRate: Math.min(100, clampNonNegNumber(obj.attendanceRate, 100)),
    absenceCount: Math.round(clampNonNegNumber(obj.absenceCount, 100000)),
    monthlyRevenue: clampNonNegNumber(obj.monthlyRevenue, 100000000),
    newStudentsCount: Math.round(clampNonNegNumber(obj.newStudentsCount, 100000)),
    droppedStudentsCount: Math.round(clampNonNegNumber(obj.droppedStudentsCount, 100000)),
    teacherAvgSessions: clampNonNegNumber(obj.teacherAvgSessions, 10000),
    totalSessionsCount: Math.round(clampNonNegNumber(obj.totalSessionsCount, 100000)),
    activeTeachersCount: Math.round(clampNonNegNumber(obj.activeTeachersCount, 1000)),
    attendanceRecordsCount: Math.round(clampNonNegNumber(obj.attendanceRecordsCount, 500000)),
    revenueRecordsCount: Math.round(clampNonNegNumber(obj.revenueRecordsCount, 500000)),
  };
}

export function validateMonthlyAnalysisBody(
  raw: unknown
): MonthlyAnalysisRequestPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const monthKey =
    typeof obj.monthKey === 'string' ? obj.monthKey.trim().slice(0, 20) : '';
  const prevMonthKey =
    typeof obj.prevMonthKey === 'string' ? obj.prevMonthKey.trim().slice(0, 20) : '';

  if (!/^\d{4}-\d{2}$/.test(monthKey) || !/^\d{4}-\d{2}$/.test(prevMonthKey)) {
    return null;
  }

  const currentMetrics = parseMetricsObject(obj.currentMetrics);
  const previousMetrics = parseMetricsObject(obj.previousMetrics);
  if (!currentMetrics || !previousMetrics) {
    return null;
  }

  const teacherBreakdown: TeacherSessionsBreakdownPayload[] = Array.isArray(
    obj.teacherBreakdown
  )
    ? obj.teacherBreakdown
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 40)
        .map((item) => ({
          teacherId: String(item.teacherId || '').trim().slice(0, 128),
          teacherName: String(item.teacherName || 'معلم').trim().slice(0, 120),
          subject: String(item.subject || '').trim().slice(0, 100),
          sessionsCount: Math.round(clampNonNegNumber(item.sessionsCount, 10000)),
        }))
        .filter((item) => item.teacherId.length > 0 && item.teacherName.length > 0)
    : [];

  const rulesEvaluation: RuleEvaluationPayload[] = Array.isArray(obj.rulesEvaluation)
    ? obj.rulesEvaluation
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 50)
        .map((item) => ({
          ruleId: String(item.ruleId || '').trim().slice(0, 128),
          name: String(item.name || 'قاعدة').trim().slice(0, 140),
          metric: String(item.metric || '').trim().slice(0, 60),
          operator: String(item.operator || '').trim().slice(0, 40),
          threshold: Number.isFinite(Number(item.threshold)) ? Number(item.threshold) : 0,
          period: String(item.period || 'month').trim().slice(0, 20),
          severity: String(item.severity || 'normal').trim().slice(0, 20),
          currentValue: Number.isFinite(Number(item.currentValue))
            ? Number(item.currentValue)
            : 0,
          previousValue: Number.isFinite(Number(item.previousValue))
            ? Number(item.previousValue)
            : 0,
          triggered: Boolean(item.triggered),
        }))
        .filter((item) => item.ruleId.length > 0 && item.name.length > 0)
    : [];

  return {
    monthKey,
    prevMonthKey,
    currentMetrics,
    previousMetrics,
    teacherBreakdown,
    rulesEvaluation,
  };
}

export async function generateMonthlyCenterAnalysisWithGemini(
  payload: MonthlyAnalysisRequestPayload
): Promise<MonthlyAnalysisAiResponse> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new GeminiMonthlyAnalysisError(
      'مفتاح GEMINI_API_KEY غير متاح على الخادم.',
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

  const strictDataPayload = {
    currentMonth: payload.monthKey,
    previousMonth: payload.prevMonthKey,
    currentMetrics: payload.currentMetrics,
    previousMetrics: payload.previousMetrics,
    teacherSessionsSummary: payload.teacherBreakdown.map((t) => ({
      teacherName: t.teacherName,
      subject: t.subject,
      sessionsCountInCurrentMonth: t.sessionsCount,
    })),
    adminRulesTargetsAndStatus: payload.rulesEvaluation.map((r) => ({
      ruleName: r.name,
      metric: r.metric,
      operator: r.operator,
      targetThreshold: r.threshold,
      period: r.period,
      severity: r.severity,
      currentValue: r.currentValue,
      previousValue: r.previousValue,
      triggered: r.triggered,
    })),
  };

  const systemInstruction = [
    'أنت مستشار تشغيلي ومالي لمدير مركز تعليمي (سنتر). تحلل فقط مؤشرات الأداء الكلية للشهر مقارنة بالشهر السابق والأهداف المسجلة في القواعد.',
    'القواعد الصارمة غير القابلة للتجاوز:',
    '1. ممنوع منعاً باتاً اختراع أي رقم أو نسبة أو تاريخ أو حقيقة غير موجودة في JSON المرسل. اعتمد حصراً على الأرقام الموجودة في المدخلات.',
    '2. ممنوع منعاً باتاً تقديم أي نصيحة أو اقتراح دون إسنادها برقم محدد مأخوذ من البيانات المرسلة (اذكره في حقل supportingMetric وداخل النص).',
    '3. ممنوع منعاً باتاً ادّعاء سبب غير ظاهر في البيانات المرسلة (مثل افتراض مشاكل خارجية أو طقس أو امتحانات مدرسية لم تُذكر).',
    '4. إذا كانت بيانات الشهر الحالي أو الشهر السابق قليلة جداً أو صفرية في السجلات (مثلاً attendanceRecordsCount == 0 أو totalSessionsCount == 0 في الشهر السابق أو الحالي)، اجعل insufficientData = true ودرجة الثقة confidenceLevel = "ضعيف" وصرّح بذلك بوضوح في probableCause.',
    '5. ممنوع منعاً باتاً الحديث عن درجات الطلاب أو أسمائهم أو أي بيانات شخصية لطلبة.',
    'أرجع النتيجة باللغة العربية الواضحة مرتبة في 4 أجزاء محددة:',
    '- الجزء 1 (changesSummary): ما الذي تغير هذا الشهر بالأرقام مقارنة بالشهر الماضي (نسبة الحضور، الغياب، الدخل، الطلبة الجدد، اللي سابوا، متوسط حصص كل مدرس، وحالة القواعد).',
    '- الجزء 2 (probableCause + confidenceLevel + insufficientData): السبب المحتمل الظاهر من البيانات فقط ودرجة الثقة ("عالي" أو "متوسط" أو "ضعيف").',
    '- الجزء 3 (recommendations): 3 اقتراحات مرتبة (rank 1 و 2 و 3)، كل واحد يشمل العنوان، الإجراء العملي، التكلفة المتوقعة (بوضوح وبدون اختراع أرقام مالية غير مبررة؛ يمكن ذكر "تكلفة إدارية/وقت متابعة فقط" أو تقدير نسبي مربوط برقم من الدخل الحالي)، الأثر المتوقع، والرقم الداعم من البيانات.',
    '- الجزء 4 (nextMonthMetric): مؤشر واحد فقط يتابعه المدير الشهر القادم مع القيمة المستهدفة وسبب اختياره.',
  ].join('\n');

  const promptText = `حلل أداء الشهر بناءً على البيانات الإجمالية التالية فقط دون أي افتراضات خارجية:\n${JSON.stringify(
    strictDataPayload,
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
          changesSummary: {
            type: Type.STRING,
            description:
              '1. ملخص ما تغير بالأرقام الدقيقة مقارنة بالشهر السابق لجميع المؤشرات والقواعد.',
          },
          probableCause: {
            type: Type.STRING,
            description:
              '2. السبب المحتمل الظاهر في البيانات فقط، أو التصريح الصريح بأن البيانات غير كافية.',
          },
          confidenceLevel: {
            type: Type.STRING,
            enum: ['عالي', 'متوسط', 'ضعيف'],
            description: 'درجة الثقة في السبب المحتمل: عالي أو متوسط أو ضعيف.',
          },
          insufficientData: {
            type: Type.BOOLEAN,
            description: 'true إذا كانت البيانات أو سجلات المقارنة غير كافية.',
          },
          recommendations: {
            type: Type.ARRAY,
            description: '3. ثلاث اقتراحات مرتبة بأرقام مساندة وتكلفة وأثر متوقعين.',
            items: {
              type: Type.OBJECT,
              properties: {
                rank: { type: Type.NUMBER },
                title: { type: Type.STRING },
                action: { type: Type.STRING },
                estimatedCost: { type: Type.STRING },
                expectedImpact: { type: Type.STRING },
                supportingMetric: { type: Type.STRING },
              },
              required: [
                'rank',
                'title',
                'action',
                'estimatedCost',
                'expectedImpact',
                'supportingMetric',
              ],
            },
          },
          nextMonthMetric: {
            type: Type.OBJECT,
            description: '4. رقم واحد فقط يتابعه المدير الشهر القادم.',
            properties: {
              metricKey: { type: Type.STRING },
              metricLabel: { type: Type.STRING },
              targetValue: { type: Type.STRING },
              rationale: { type: Type.STRING },
            },
            required: ['metricKey', 'metricLabel', 'targetValue', 'rationale'],
          },
        },
        required: [
          'changesSummary',
          'probableCause',
          'confidenceLevel',
          'insufficientData',
          'recommendations',
          'nextMonthMetric',
        ],
      },
    },
  });

  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new GeminiMonthlyAnalysisError('لم يرجع نموذج الذكاء الاصطناعي نتيجة تحليل.', 502);
  }

  let parsed: Partial<MonthlyAnalysisAiResponse>;
  try {
    parsed = JSON.parse(rawText) as Partial<MonthlyAnalysisAiResponse>;
  } catch {
    throw new GeminiMonthlyAnalysisError('استجابة نموذج الذكاء الاصطناعي غير صالحة.', 502);
  }

  const changesSummary =
    typeof parsed.changesSummary === 'string' && parsed.changesSummary.trim()
      ? parsed.changesSummary.trim().slice(0, 2400)
      : 'لا تتوفر بيانات كافية لتلخيص التغييرات.';

  const probableCause =
    typeof parsed.probableCause === 'string' && parsed.probableCause.trim()
      ? parsed.probableCause.trim().slice(0, 1900)
      : 'البيانات المتاحة حالياً غير كافية لتحديد سبب مؤكد.';

  const confidenceLevel: 'عالي' | 'متوسط' | 'ضعيف' =
    parsed.confidenceLevel === 'عالي' ||
    parsed.confidenceLevel === 'متوسط' ||
    parsed.confidenceLevel === 'ضعيف'
      ? parsed.confidenceLevel
      : 'ضعيف';

  const insufficientData = Boolean(parsed.insufficientData);

  const rawRecs = Array.isArray(parsed.recommendations) ? parsed.recommendations : [];
  const normalizedRecs: MonthlyAnalysisRecommendationResult[] = rawRecs
    .slice(0, 3)
    .map((item, idx) => ({
      rank: idx + 1,
      title: String(item?.title || `اقتراح رقم ${idx + 1}`).trim().slice(0, 190) || `اقتراح ${idx + 1}`,
      action:
        String(item?.action || 'مراجعة السجلات التشغيلية للشهر الحالي وفق الأرقام المتاحة.')
          .trim()
          .slice(0, 580) || 'متابعة مؤشرات الأداء المسجلة.',
      estimatedCost:
        String(item?.estimatedCost || 'تكلفة تشغيلية داخلية فقط')
          .trim()
          .slice(0, 220) || 'تكلفة إدارية منخفضة',
      expectedImpact:
        String(item?.expectedImpact || 'تحسين استقرار المؤشر المسجل في الشهر القادم')
          .trim()
          .slice(0, 280) || 'تحسن تدريجي في الأداء',
      supportingMetric:
        String(
          item?.supportingMetric ||
            `نسبة الحضور ${payload.currentMetrics.attendanceRate}% · الغياب ${payload.currentMetrics.absenceCount}`
        )
          .trim()
          .slice(0, 220) || `عدد الحصص ${payload.currentMetrics.totalSessionsCount}`,
    }));

  while (normalizedRecs.length < 3) {
    const idx = normalizedRecs.length;
    normalizedRecs.push({
      rank: idx + 1,
      title: `استكمال رصد بيانات الشهر (${payload.monthKey})`,
      action: 'توثيق الحصص والغياب والمدفوعات بانتظام لتحسين دقة المقارنة الشهرية.',
      estimatedCost: 'تكلفة إدارية فقط (وقت المتابعة)',
      expectedImpact: 'رفع دقة المقارنة وتقليل فجوة البيانات إلى 0%',
      supportingMetric: `سجلات الحضور الحالية: ${payload.currentMetrics.attendanceRecordsCount}`,
    });
  }

  const nm = parsed.nextMonthMetric;
  const nextMonthMetric: MonthlyAnalysisNextMetricResult = {
    metricKey: String(nm?.metricKey || 'attendance_rate').trim().slice(0, 55) || 'attendance_rate',
    metricLabel:
      String(nm?.metricLabel || 'نسبة الحضور الشهرية').trim().slice(0, 130) ||
      'نسبة الحضور الشهرية',
    targetValue:
      String(nm?.targetValue || `${payload.currentMetrics.attendanceRate}%`).trim().slice(0, 130) ||
      `${payload.currentMetrics.attendanceRate}%`,
    rationale:
      String(
        nm?.rationale ||
          `بناءً على بيانات ${payload.monthKey} (${payload.currentMetrics.attendanceRate}% حضور و ${payload.currentMetrics.absenceCount} غياب).`
      )
        .trim()
        .slice(0, 480) || 'متابعة المؤشر الأساسي للشهر القادم.',
  };

  return {
    changesSummary,
    probableCause,
    confidenceLevel,
    insufficientData,
    recommendations: normalizedRecs,
    nextMonthMetric,
  };
}
