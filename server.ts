import fs from 'fs';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';
import {
  getConfiguredTeacherPasscodeIds,
  removeTeacherPasscode,
  setTeacherPasscode,
  verifyTeacherPasscode,
} from './server/teacherAuth.ts';
import { whatsappBridge } from './server/whatsappBridge.ts';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

interface AuthorizedTeacherMeta {
  isActive: boolean;
  accessRole: 'center_admin' | 'teacher';
  teacherProfileId: string;
}

interface AuthenticatedRequest extends Request {
  teacherEmail?: string;
  isPrimaryOwner?: boolean;
  isCenterAdmin?: boolean;
  boundTeacherProfileId?: string;
}

const PRIMARY_ADMIN_EMAILS = [
  'mohammedsobhy9999999@gmail.com',
  'mohammedsobhy0111@gmail.com',
  'mohammedsobhy752@gmail.com',
];
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(
  fs.readFileSync(configPath, 'utf8')
) as FirebaseAppletConfig;

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

function emailToTeacherDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, '_at_')
    .replace(/\./g, '_dot_')
    .replace(/\+/g, '_plus_');
}

async function getAuthorizedTeacherMetaViaRest(
  email: string,
  bearerToken: string
): Promise<AuthorizedTeacherMeta | null> {
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
  const docId = encodeURIComponent(emailToTeacherDocId(email));
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${dbId}/documents/authorized_teachers/${docId}`;

  const resp = await fetch(url, {
    headers: {
      Authorization: `Bearer ${bearerToken}`,
    },
  });

  if (!resp.ok) {
    if (resp.status !== 404 && resp.status !== 403) {
      console.warn(`Firestore REST authorized_teachers check returned ${resp.status}`);
    }
    return null;
  }
  const docData = (await resp.json()) as {
    fields?: {
      isActive?: { booleanValue?: boolean };
      accessRole?: { stringValue?: string };
      teacherProfileId?: { stringValue?: string };
    };
  };
  const fields = docData?.fields;
  if (!fields || fields.isActive?.booleanValue !== true) {
    return null;
  }

  const profileId = fields.teacherProfileId?.stringValue || '';
  const rawRole = fields.accessRole?.stringValue;
  const accessRole: 'center_admin' | 'teacher' =
    rawRole === 'center_admin' || (!rawRole && !profileId) ? 'center_admin' : 'teacher';

  return {
    isActive: true,
    accessRole,
    teacherProfileId: profileId,
  };
}

async function isCallerTopAdminViaRest(
  email: string,
  bearerToken: string
): Promise<boolean> {
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${dbId}/documents/center_settings/top_admin`;

  try {
    const resp = await fetch(url, {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    });
    if (resp.ok) {
      const docData = (await resp.json()) as {
        fields?: {
          topAdminEmail?: { stringValue?: string };
        };
      };
      const configured = (docData?.fields?.topAdminEmail?.stringValue || '').trim().toLowerCase();
      if (configured.length > 0) {
        return configured === email;
      }
      return PRIMARY_ADMIN_EMAILS.includes(email);
    }
    if (resp.status === 404) {
      return PRIMARY_ADMIN_EMAILS.includes(email);
    }
    if (resp.status !== 403) {
      console.warn(`Firestore REST top_admin check returned ${resp.status}`);
    }
    return false;
  } catch (err) {
    console.warn('Firestore REST top_admin check network error:', err);
    return PRIMARY_ADMIN_EMAILS.includes(email);
  }
}

async function requireAuthorizedTeacher(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'مطلوب تسجيل دخول المعلم أولاً.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'رمز التحقق غير موجود.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = typeof decoded.email === 'string' ? decoded.email.toLowerCase() : '';
    if (!decoded.email_verified || !email) {
      res.status(403).json({ error: 'يرجى التحقق من البريد الإلكتروني لحساب المعلم.' });
      return;
    }

    const isOwner = await isCallerTopAdminViaRest(email, token);
    if (isOwner) {
      req.teacherEmail = email;
      req.isPrimaryOwner = true;
      req.isCenterAdmin = true;
      req.boundTeacherProfileId = '';
      next();
      return;
    }

    const meta = await getAuthorizedTeacherMetaViaRest(email, token);
    if (!meta) {
      res.status(403).json({ error: 'هذا الحساب غير مصرح له بإدارة بوابة المعلمين.' });
      return;
    }

    req.teacherEmail = email;
    req.isPrimaryOwner = false;
    req.isCenterAdmin = meta.accessRole === 'center_admin';
    req.boundTeacherProfileId = meta.teacherProfileId;
    next();
  } catch {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى إعادة المحاولة.' });
  }
}

async function requireCenterAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireAuthorizedTeacher(req, res, () => {
    if (!req.isCenterAdmin) {
      res.status(403).json({ error: 'هذا الإجراء متاح فقط لمشرف السنتر العام.' });
      return;
    }
    next();
  });
}

async function requirePrimaryOwner(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireAuthorizedTeacher(req, res, () => {
    if (!req.isPrimaryOwner) {
      res.status(403).json({ error: 'هذا الإجراء متاح فقط لمالك السنتر الأساسي.' });
      return;
    }
    next();
  });
}

async function bootstrap() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Authoritative server-resolved teacher identity (never trust client teacherId/role)
  app.get('/api/teachers/me', requireAuthorizedTeacher, (req: AuthenticatedRequest, res) => {
    res.json({
      email: req.teacherEmail,
      isPrimaryOwner: Boolean(req.isPrimaryOwner),
      isCenterAdmin: Boolean(req.isCenterAdmin),
      boundTeacherProfileId: req.boundTeacherProfileId || null,
    });
  });

  // --- Teacher Profile Passcode Management Routes ---
  app.get('/api/teachers/passcode-status', requireAuthorizedTeacher, (req: AuthenticatedRequest, res) => {
    const allIds = getConfiguredTeacherPasscodeIds();
    if (req.isCenterAdmin) {
      res.json({ configuredIds: allIds });
      return;
    }
    const ownId = req.boundTeacherProfileId || '';
    res.json({
      configuredIds: ownId && allIds.includes(ownId) ? [ownId] : [],
    });
  });

  // Primary owner/Center admin can set for any teacher; scoped teacher can set their own initial passcode (or update with currentPassword)
  app.post('/api/teachers/set-passcode', requireAuthorizedTeacher, (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as {
        teacherId?: unknown;
        password?: unknown;
        currentPassword?: unknown;
      };
      const requestedTeacherId = typeof body.teacherId === 'string' ? body.teacherId.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      const currentPassword =
        typeof body.currentPassword === 'string' ? body.currentPassword : '';

      const targetTeacherId = req.isCenterAdmin
        ? requestedTeacherId
        : req.boundTeacherProfileId || '';

      if (!targetTeacherId) {
        res.status(403).json({ error: 'حسابك غير مرتبط بملف معلم بعد.' });
        return;
      }

      if (!req.isCenterAdmin && requestedTeacherId && requestedTeacherId !== targetTeacherId) {
        res.status(403).json({ error: 'غير مصرح لك بتعديل كلمة مرور معلم آخر.' });
        return;
      }

      const alreadyConfigured = getConfiguredTeacherPasscodeIds().includes(targetTeacherId);
      if (!req.isCenterAdmin && alreadyConfigured) {
        const check = verifyTeacherPasscode(targetTeacherId, currentPassword);
        if (!check.valid) {
          res.status(403).json({
            error: 'يرجى إدخال كلمة المرور الحالية بشكل صحيح قبل تعيين كلمة مرور جديدة.',
          });
          return;
        }
      }

      setTeacherPasscode(targetTeacherId, password);

      // Automatically issue an unlock token for self-service creation/update
      const verified = verifyTeacherPasscode(targetTeacherId, password);
      res.json({
        ok: true,
        teacherId: targetTeacherId,
        token: verified.token,
        configuredIds: req.isCenterAdmin
          ? getConfiguredTeacherPasscodeIds()
          : [targetTeacherId],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر حفظ كلمة مرور المعلم.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/teachers/remove-passcode', requirePrimaryOwner, (req, res) => {
    try {
      const body = (req.body || {}) as { teacherId?: unknown };
      const teacherId = typeof body.teacherId === 'string' ? body.teacherId.trim() : '';
      removeTeacherPasscode(teacherId);
      res.json({ ok: true, configuredIds: getConfiguredTeacherPasscodeIds() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إزالة كلمة المرور.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/teachers/verify-passcode', requireAuthorizedTeacher, (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as { teacherId?: unknown; password?: unknown };
    const requestedId = typeof body.teacherId === 'string' ? body.teacherId.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const teacherId = req.isCenterAdmin
      ? requestedId
      : req.boundTeacherProfileId || '';

    if (!teacherId) {
      res.status(403).json({ error: 'حسابك غير مرتبط بملف معلم بعد.' });
      return;
    }

    if (!req.isCenterAdmin && requestedId && requestedId !== teacherId) {
      res.status(403).json({ error: 'غير مصرح لك بالوصول إلى ملف معلم آخر.' });
      return;
    }

    const result = verifyTeacherPasscode(teacherId, password);
    if (!result.valid) {
      res.status(403).json({ error: result.error || 'كلمة المرور غير صحيحة.' });
      return;
    }
    res.json({
      ok: true,
      teacherId,
      token: result.token,
      expiresAt: result.expiresAt,
    });
  });

  // --- WhatsApp Linked-Device Routes (Center Admin only) ---
  app.get('/api/whatsapp/status', requireCenterAdmin, (_req, res) => {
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

  app.post('/api/whatsapp/send', requireCenterAdmin, async (req, res) => {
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
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`New Academy server running on http://0.0.0.0:${PORT}`);
  });
}

void bootstrap();
