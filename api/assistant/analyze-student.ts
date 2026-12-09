import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(data: unknown): void;
  setHeader(name: string, value: string): void;
}

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

const PRIMARY_ADMIN_EMAILS = ['mohammedsobhy0111@gmail.com'];

function loadConfig(): FirebaseAppletConfig {
  const envProject = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const envDb = (process.env.FIREBASE_DATABASE_ID || '').trim();
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
    return {
      projectId: parsed.projectId || envProject,
      firestoreDatabaseId: parsed.firestoreDatabaseId || envDb || undefined,
    };
  }
  return {
    projectId: envProject,
    firestoreDatabaseId: envDb || undefined,
  };
}

function emailToTeacherDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, '_at_')
    .replace(/\./g, '_dot_')
    .replace(/\+/g, '_plus_');
}

async function isAuthorizedStaffViaRest(
  email: string,
  bearerToken: string,
  cfg: FirebaseAppletConfig
): Promise<boolean> {
  const dbId = encodeURIComponent(cfg.firestoreDatabaseId || '(default)');
  const topUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${dbId}/documents/center_settings/top_admin`;
  try {
    const topResp = await fetch(topUrl, {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (topResp.ok) {
      const data = (await topResp.json()) as {
        fields?: { topAdminEmail?: { stringValue?: string } };
      };
      const configured = (data?.fields?.topAdminEmail?.stringValue || '').trim().toLowerCase();
      if (configured ? configured === email : PRIMARY_ADMIN_EMAILS.includes(email)) {
        return true;
      }
    } else if (topResp.status === 404 && PRIMARY_ADMIN_EMAILS.includes(email)) {
      return true;
    }
  } catch {
    return false;
  }

  const docId = encodeURIComponent(emailToTeacherDocId(email));
  const authUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${dbId}/documents/authorized_teachers/${docId}`;
  try {
    const resp = await fetch(authUrl, {
      headers: { Authorization: `Bearer ${bearerToken}` },
    });
    if (!resp.ok) return false;
    const docData = (await resp.json()) as {
      fields?: { isActive?: { booleanValue?: boolean } };
    };
    return docData?.fields?.isActive?.booleanValue === true;
  } catch {
    return false;
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rawAuth = req.headers.authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] || '' : rawAuth || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'مطلوب تسجيل دخول المعلم أولاً.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'رمز التحقق غير موجود.' });
    return;
  }

  const cfg = loadConfig();
  const adminApp = getApps().length ? getApp() : initializeApp({ projectId: cfg.projectId });
  const adminAuth = getAuth(adminApp);

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (!decoded.email_verified || !email) {
      res.status(403).json({ error: 'يرجى التحقق من البريد الإلكتروني لحساب المعلم.' });
      return;
    }
    const allowed = await isAuthorizedStaffViaRest(email, token, cfg);
    if (!allowed) {
      res.status(403).json({ error: 'هذا الحساب غير مصرح له بتشغيل تحليل الطلاب.' });
      return;
    }
  } catch {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة المحاولة.' });
    return;
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    res.status(503).json({
      error: 'مفتاح خدمة الذكاء الاصطناعي (GEMINI_API_KEY) غير مهيأ على الخادم.',
    });
    return;
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const studentName = typeof body.studentName === 'string' ? body.studentName.trim().slice(0, 120) : '';
  const status = body.status;
  if (
    !studentName ||
    (status !== 'مستقر' && status !== 'يحتاج متابعة' && status !== 'في خطر') ||
    !body.metrics ||
    typeof body.metrics !== 'object'
  ) {
    res.status(400).json({ error: 'بيانات الطالب المطلوبة للتحليل غير مكتملة.' });
    return;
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
    'أنت مساعد تحليل تربوي وإداري داخل سنتر تعليمي.',
    'مهمتك تلخيص بيانات الطالب الرقمية والملاحظات المسجلة فقط وإرجاع JSON منظم بالعربية الفصحى الواضحة.',
    'قواعد صارمة لا يجوز مخالفتها أبداً:',
    '1. اعتمد الحالة الثابتة المرسلة لك (status) كما هي في statusOneLine ولا تخترع حالة أخرى.',
    '2. يجب أن ترتبط كل خطوة من الخطوات الثلاث (actionSteps) برقم حقيقي صريح من أرقام الطالب المرسلة.',
    '3. ممنوع تماماً ذكر اسم أي طالب آخر أو عمل أي مقارنة مع طلاب أو مجموعات أخرى.',
    '4. ممنوع اختراع أو افتراض أي سبب غير مذكور صراحةً في الأرقام أو الملاحظات المرسلة.',
    '5. ممنوع إصدار حكم نهائي أو قاطع على مستوى الطالب أو مستقبله.',
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `حلّل بيانات هذا الطالب فقط التزاماً بالتعليمات الصارمة:\n${JSON.stringify(
        {
          studentName,
          status,
          statusReasons: Array.isArray(body.statusReasons) ? body.statusReasons.slice(0, 6) : [],
          metrics: body.metrics,
          last3ExamGrades: Array.isArray(body.recentExamGrades)
            ? body.recentExamGrades.slice(0, 3)
            : [],
          last3WrittenNotes: Array.isArray(body.notesUsed) ? body.notesUsed.slice(0, 3) : [],
        },
        null,
        2
      )}`,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            statusOneLine: { type: Type.STRING },
            strongestPoint: { type: Type.STRING },
            weakestPoint: { type: Type.STRING },
            actionSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['statusOneLine', 'strongestPoint', 'weakestPoint', 'actionSteps'],
        },
      },
    });

    const parsed = JSON.parse((response.text || '{}').trim()) as {
      statusOneLine?: unknown;
      strongestPoint?: unknown;
      weakestPoint?: unknown;
      actionSteps?: unknown;
    };

    const statusOneLine =
      typeof parsed.statusOneLine === 'string' ? parsed.statusOneLine.trim().slice(0, 400) : '';
    const strongestPoint =
      typeof parsed.strongestPoint === 'string' ? parsed.strongestPoint.trim().slice(0, 500) : '';
    const weakestPoint =
      typeof parsed.weakestPoint === 'string' ? parsed.weakestPoint.trim().slice(0, 500) : '';
    const actionSteps = Array.isArray(parsed.actionSteps)
      ? parsed.actionSteps.map((s) => String(s).trim().slice(0, 500)).filter(Boolean).slice(0, 3)
      : [];

    if (!statusOneLine || !strongestPoint || !weakestPoint || actionSteps.length < 3) {
      res.status(502).json({ error: 'اكتمل رد النموذج بحقول ناقصة، يرجى إعادة المحاولة.' });
      return;
    }

    res.status(200).json({
      statusOneLine,
      strongestPoint,
      weakestPoint,
      actionSteps,
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'حدث خطأ أثناء الاتصال بخدمة الذكاء الاصطناعي لتحليل الطالب.';
    res.status(502).json({ error: msg });
  }
}
