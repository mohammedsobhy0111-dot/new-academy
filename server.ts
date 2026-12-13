import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  checkVerifyRateLimit,
  clearVerifyFailures,
  getTeacherPasscodeViaRest,
  hashPasswordScrypt,
  loadFirebaseConfig,
  recordVerifyFailure,
  verifyPasswordScrypt,
  verifyTeacherBearerToken,
  type ResolvedTeacherIdentity,
} from './server/teacherSecurity.ts';
import { whatsappBridge } from './server/whatsappBridge.ts';
import {
  GeminiAnalysisConfigError,
  generateStudentAnalysisWithGemini,
  validateAnalyzeStudentBody,
} from './server/studentAnalysisAi.ts';
import {
  GeminiAbsenceConfigError,
  generateAbsenceMessageWithGemini,
  validateAbsenceMessageBody,
} from './server/absenceAlertAi.ts';
import {
  GeminiMonthlyAnalysisError,
  generateMonthlyCenterAnalysisWithGemini,
  validateMonthlyAnalysisBody,
} from './server/monthlyAnalysisAi.ts';
import {
  GeminiCenterAssistantError,
  generateCenterAssistantAbsenceMessage,
  generateCenterPulseWithGemini,
  validateCenterAssistantAbsenceBody,
  validateCenterPulseBody,
} from './server/centerAssistantAi.ts';
import {
  GeminiMonthlyNarrativeError,
  generateMonthlyParentNarrativeWithGemini,
  validateMonthlyNarrativeBody,
} from './server/monthlyParentNarrativeAi.ts';

interface AuthenticatedRequest extends Request {
  teacherIdentity?: ResolvedTeacherIdentity;
  bearerToken?: string;
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function requireAuthorizedTeacher(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const result = await verifyTeacherBearerToken(req.headers.authorization || '');
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  req.teacherIdentity = result.identity;
  req.bearerToken = result.bearerToken;
  next();
}

async function requirePrimaryOwner(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireAuthorizedTeacher(req, res, () => {
    if (!req.teacherIdentity?.isPrimaryOwner) {
      res.status(403).json({ error: 'هذا الإجراء متاح فقط لصاحب الإدارة العليا.' });
      return;
    }
    next();
  });
}

async function requireCenterAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireAuthorizedTeacher(req, res, () => {
    if (!req.teacherIdentity?.isCenterAdmin) {
      res.status(403).json({ error: 'هذا الإجراء متاح فقط لمشرف السنتر العام.' });
      return;
    }
    next();
  });
}

async function bootstrap() {
  const app = express();
  const firebaseConfig = loadFirebaseConfig();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      projectId: firebaseConfig.projectId,
      hasDatabaseId: Boolean(firebaseConfig.firestoreDatabaseId),
    });
  });

  // Centre admin sign-in that does not depend on Google.
  // The password lives only in the server environment (ADMIN_PASSWORD) and is compared in
  // constant time. On success we mint a Firebase custom token carrying the centerAdmin claim,
  // so the browser gets a real Firebase session with the same data access, never a teacher role.
  app.post('/api/admin/login', async (req: Request, res: Response) => {
    const { createHash, timingSafeEqual } = await import('node:crypto');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const expected = (process.env.ADMIN_PASSWORD || '').trim();
    if (!expected) {
      res.status(503).json({ error: 'دخول الإدارة غير مفعّل على هذا الخادم.' });
      return;
    }
    if (!password) {
      res.status(400).json({ error: 'اكتب كلمة السر.' });
      return;
    }
    const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();
    const ok = timingSafeEqual(digest(password), digest(expected));
    if (!ok) {
      res.status(401).json({ error: 'كلمة السر غير صحيحة.' });
      return;
    }
    try {
      const { getApps, initializeApp } = await import('firebase-admin/app');
      const { getAuth } = await import('firebase-admin/auth');
      const adminApp = getApps()[0] || initializeApp({ projectId: firebaseConfig.projectId });
      const customToken = await getAuth(adminApp).createCustomToken('center-admin', {
        centerAdmin: true,
      });
      res.json({ ok: true, customToken });
    } catch {
      res.status(500).json({ error: 'تعذّر إنشاء جلسة الإدارة.' });
    }
  });

  // Authoritative server-resolved teacher identity (never trust client teacherId/role)
  app.get('/api/teachers/me', requireAuthorizedTeacher, (req: AuthenticatedRequest, res) => {
    const id = req.teacherIdentity!;
    res.json({
      email: id.email,
      isPrimaryOwner: id.isPrimaryOwner,
      isCenterAdmin: id.isCenterAdmin,
      boundTeacherProfileId: id.boundTeacherProfileId || null,
    });
  });

  // Check if the authenticated teacher has an extra security password configured
  app.get(
    '/api/teachers/password-status',
    requireAuthorizedTeacher,
    async (req: AuthenticatedRequest, res) => {
      const id = req.teacherIdentity!;
      const token = req.bearerToken!;
      const passcodeRes = await getTeacherPasscodeViaRest(id.email, token, firebaseConfig);
      if (passcodeRes.status === 'error') {
        res.status(503).json({ error: 'تعذر التحقق من حالة كلمة مرور الأمان، أعد المحاولة.' });
        return;
      }
      res.json({
        required: passcodeRes.status === 'ok' && passcodeRes.record.isEnabled,
      });
    }
  );

  // Hash a teacher's extra password on the server (Top Admin only)
  app.post('/api/teachers/hash-password', requirePrimaryOwner, (req, res) => {
    const body = (req.body || {}) as { password?: unknown };
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'يجب أن تتكون كلمة المرور من 6 أحرف أو أرقام على الأقل.' });
      return;
    }
    const { salt, passwordHash } = hashPasswordScrypt(password);
    res.json({ salt, passwordHash });
  });

  // Verify the authenticated teacher's extra security password on the server (rate-limited)
  app.post(
    '/api/teachers/verify-password',
    requireAuthorizedTeacher,
    async (req: AuthenticatedRequest, res) => {
      const id = req.teacherIdentity!;
      const token = req.bearerToken!;
      const rate = checkVerifyRateLimit(id.email);
      if (rate.blocked) {
        res.status(429).json({
          error: `تم تجاوز عدد المحاولات المسموح به. يرجى الانتظار ${rate.remainingSeconds} ثانية ثم المحاولة مجدداً.`,
        });
        return;
      }

      const body = (req.body || {}) as { password?: unknown };
      const password = typeof body.password === 'string' ? body.password : '';
      if (!password || password.length > 128) {
        res.status(400).json({ error: 'يرجى إدخال كلمة مرور الأمان.' });
        return;
      }

      const passcodeRes = await getTeacherPasscodeViaRest(id.email, token, firebaseConfig);
      if (passcodeRes.status === 'error') {
        res.status(503).json({ error: 'تعذر قراءة سجل كلمة المرور، أعد المحاولة.' });
        return;
      }
      if (passcodeRes.status === 'missing') {
        res.json({ ok: true, required: false });
        return;
      }

      const valid = verifyPasswordScrypt(
        password,
        passcodeRes.record.salt,
        passcodeRes.record.passwordHash
      );
      if (!valid) {
        const failInfo = recordVerifyFailure(id.email);
        res.status(403).json({
          error: failInfo.locked
            ? 'تم قفل التحقق مؤقتاً لمدة 5 دقائق بسبب تكرار كلمة المرور الخاطئة.'
            : `كلمة مرور الأمان غير صحيحة (متبقي ${failInfo.attemptsRemaining} محاولات).`,
        });
        return;
      }

      clearVerifyFailures(id.email);
      res.json({ ok: true, required: true });
    }
  );

  // --- WhatsApp Linked-Device Routes (Center Admin only) ---
  app.get('/api/whatsapp/status', requireAuthorizedTeacher, (_req, res) => {
    res.json(whatsappBridge.getSnapshot());
  });

  app.post('/api/whatsapp/connect', requireCenterAdmin, async (req, res) => {
    try {
      const body = (req.body || {}) as { pairingPhone?: unknown };
      const pairingPhone =
        typeof body.pairingPhone === 'string' && body.pairingPhone.trim()
          ? body.pairingPhone.trim()
          : undefined;
      const snapshot = await whatsappBridge.startConnection(pairingPhone);
      res.json(snapshot);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'تعذر بدء جلسة ربط واتساب.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/whatsapp/send', requireAuthorizedTeacher, async (req, res) => {
    try {
      const body = (req.body || {}) as { phone?: unknown; message?: unknown };
      const phone = typeof body.phone === 'string' ? body.phone : '';
      const message = typeof body.message === 'string' ? body.message : '';
      const result = await whatsappBridge.sendMessage(phone, message);
      res.json({ ok: true, jid: result.jid });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'تعذر إرسال الرسالة عبر واتساب.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/whatsapp/disconnect', requireCenterAdmin, async (_req, res) => {
    const snapshot = await whatsappBridge.disconnect();
    res.json(snapshot);
  });

  app.post('/api/assistant/analyze-student', requireAuthorizedTeacher, async (req, res) => {
    const payload = validateAnalyzeStudentBody(req.body);
    if (!payload) {
      res.status(400).json({ error: 'بيانات الطالب المطلوبة للتحليل غير صالحة أو غير مكتملة.' });
      return;
    }

    try {
      const result = await generateStudentAnalysisWithGemini(payload);
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiAnalysisConfigError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء الاتصال بخدمة الذكاء الاصطناعي لتحليل الطالب.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/alerts/absence-message', requireAuthorizedTeacher, async (req, res) => {
    const payload = validateAbsenceMessageBody(req.body);
    if (!payload) {
      res.status(400).json({ error: 'بيانات تنبيه الغياب غير صالحة أو غير مكتملة.' });
      return;
    }

    try {
      const result = await generateAbsenceMessageWithGemini(payload);
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiAbsenceConfigError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'تعذر توليد رسالة الغياب عبر الذكاء الاصطناعي.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/assistant/analyze-month', requireCenterAdmin, async (req, res) => {
    const payload = validateMonthlyAnalysisBody(req.body);
    if (!payload) {
      res.status(400).json({
        error: 'بيانات الشهر المطلوبة للتحليل غير صالحة أو غير مكتملة.',
      });
      return;
    }

    try {
      const result = await generateMonthlyCenterAnalysisWithGemini(payload);
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiMonthlyAnalysisError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء الاتصال بخدمة الذكاء الاصطناعي لتحليل الشهر.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/center-assistant/absence-message', requireAuthorizedTeacher, async (req, res) => {
    const payload = validateCenterAssistantAbsenceBody(req.body);
    if (!payload) {
      res.status(400).json({ error: 'بيانات غياب الطالب غير مكتملة.' });
      return;
    }

    try {
      const result = await generateCenterAssistantAbsenceMessage(payload);
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiCenterAssistantError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'تعذر توليد رسالة ولي الأمر عبر الذكاء الاصطناعي.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/center-assistant/pulse', requireCenterAdmin, async (req, res) => {
    const payload = validateCenterPulseBody(req.body);
    if (!payload) {
      res.status(400).json({ error: 'بيانات نبض السنتر المطلوبة للتحليل غير صالحة أو غير مكتملة.' });
      return;
    }

    try {
      const result = await generateCenterPulseWithGemini(payload);
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiCenterAssistantError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      const msg =
        err instanceof Error ? err.message : 'تعذر تشغيل تحليل نبض السنتر عبر الذكاء الاصطناعي.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/reports/monthly-narrative', requireAuthorizedTeacher, async (req, res) => {
    const payload = validateMonthlyNarrativeBody(req.body);
    if (!payload) {
      res.status(400).json({ error: 'بيانات التقرير الشهري المطلوبة للصياغة غير مكتملة.' });
      return;
    }

    try {
      const result = await generateMonthlyParentNarrativeWithGemini(payload);
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiMonthlyNarrativeError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'تعذر توليد نقاط القوة والتوصيات للتقرير الشهري.';
      res.status(502).json({ error: msg });
    }
  });

  app.use((req, res, next) => {
    if (req.path === '/' || req.path === '/index.html' || req.path.includes('firebase-applet-config.json')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
    next();
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`New Academy server running on http://0.0.0.0:${PORT}`);
  });
}

void bootstrap();
