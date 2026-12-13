import fs from 'fs';
import path from 'path';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import QRCode from 'qrcode';

export type BridgeStatus = 'disconnected' | 'connecting' | 'qr' | 'connected' | 'error';

export interface WhatsAppBridgeSnapshot {
  status: BridgeStatus;
  qrDataUrl: string | null;
  pairingCode: string | null;
  phoneNumber: string | null;
  displayName: string | null;
  errorMessage: string | null;
  updatedAt: string;
}

const SESSION_DIR = path.resolve(process.cwd(), '.wa_session');
const logger = pino({ level: 'silent' });

class WhatsAppBridgeManager {
  private sock: WASocket | null = null;
  private isStarting = false;
  private restartAttempts = 0;
  private pairingTimer: ReturnType<typeof setTimeout> | null = null;
  private state: WhatsAppBridgeSnapshot = {
    status: 'disconnected',
    qrDataUrl: null,
    pairingCode: null,
    phoneNumber: null,
    displayName: null,
    errorMessage: null,
    updatedAt: new Date().toISOString(),
  };

  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.bootstrapFromStore().catch(() => {
      // Never let session restore take the server down; the card simply shows disconnected.
    });
  }

  /** Restore the centre session from Firestore, then reconnect if we have credentials. */
  private async bootstrapFromStore() {
    const restored = await this.restoreSession();
    if (!restored) return;
    void this.startConnection().catch(() => {
      // Auto-resume can fail (e.g. WhatsApp dropped the device); the card will show the real state.
    });
  }

  private async getSessionRef() {
    const { getApp, getApps, initializeApp } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const { loadFirebaseConfig } = await import('./teacherSecurity.ts');
    const cfg = loadFirebaseConfig();
    const app = getApps().length ? getApp() : initializeApp({ projectId: cfg.projectId });
    const db = cfg.firestoreDatabaseId
      ? getFirestore(app, cfg.firestoreDatabaseId)
      : getFirestore(app);
    return db.collection('wa_sessions').doc('centre');
  }

  /** Keep the linked-device credentials in Firestore so a restart or a publish cannot lose them. */
  private schedulePersist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persistSession();
    }, 1500);
  }

  private async persistSession() {
    try {
      if (!fs.existsSync(SESSION_DIR)) return;
      const files: Record<string, string> = {};
      for (const name of fs.readdirSync(SESSION_DIR)) {
        const full = path.join(SESSION_DIR, name);
        try {
          if (!fs.statSync(full).isFile()) continue;
          files[name] = fs.readFileSync(full, 'utf8');
        } catch {
          // skip unreadable file
        }
      }
      if (!files['creds.json']) return;
      const ref = await this.getSessionRef();
      await ref.set(
        {
          files,
          phoneNumber: this.state.phoneNumber,
          displayName: this.state.displayName,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    } catch {
      // Never let persistence break the connection
    }
  }

  private async restoreSession(): Promise<boolean> {
    try {
      if (fs.existsSync(path.join(SESSION_DIR, 'creds.json'))) return true;
      const ref = await this.getSessionRef();
      const snap = await ref.get();
      if (!snap.exists) return false;
      const data = snap.data() as { files?: Record<string, string> } | undefined;
      const files = data?.files;
      if (!files || !files['creds.json']) return false;
      fs.mkdirSync(SESSION_DIR, { recursive: true });
      for (const [name, content] of Object.entries(files)) {
        fs.writeFileSync(path.join(SESSION_DIR, name), content, 'utf8');
      }
      return true;
    } catch {
      return false;
    }
  }

  private async clearPersistedSession() {
    try {
      const ref = await this.getSessionRef();
      await ref.delete();
    } catch {
      // ignore
    }
  }

  getSnapshot(): WhatsAppBridgeSnapshot {
    return { ...this.state };
  }

  private setState(partial: Partial<WhatsAppBridgeSnapshot>) {
    this.state = {
      ...this.state,
      ...partial,
      updatedAt: new Date().toISOString(),
    };
  }

  private clearPairingTimer() {
    if (this.pairingTimer) {
      clearTimeout(this.pairingTimer);
      this.pairingTimer = null;
    }
  }

  private clearSessionDir() {
    try {
      if (fs.existsSync(SESSION_DIR)) {
        fs.rmSync(SESSION_DIR, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  private cleanupSocket() {
    this.clearPairingTimer();
    if (this.sock) {
      try {
        this.sock.ev.removeAllListeners('connection.update');
        this.sock.ev.removeAllListeners('creds.update');
        this.sock.end(undefined);
      } catch {
        // Ignore socket teardown errors
      }
      this.sock = null;
    }
  }

  async startConnection(pairingPhone?: string): Promise<WhatsAppBridgeSnapshot> {
    if (this.isStarting) {
      return this.getSnapshot();
    }

    const sanitizedPairingPhone = pairingPhone
      ? pairingPhone.replace(/\D/g, '')
      : '';

    if (pairingPhone && (sanitizedPairingPhone.length < 7 || sanitizedPairingPhone.length > 15)) {
      throw new Error('رقم الهاتف غير صالح لطلب كود الإقران.');
    }

    this.isStarting = true;
    try {
      this.cleanupSocket();

      if (sanitizedPairingPhone) {
        this.clearSessionDir();
      }

      if (!fs.existsSync(SESSION_DIR)) {
        fs.mkdirSync(SESSION_DIR, { recursive: true });
      }

      this.setState({
        status: 'connecting',
        qrDataUrl: null,
        pairingCode: null,
        errorMessage: null,
      });

      const { state: authState, saveCreds } = await useMultiFileAuthState(SESSION_DIR);

      let version: [number, number, number] | undefined;
      try {
        const waWeb = await fetchLatestWaWebVersion({});
        version = waWeb.version;
      } catch {
        try {
          const latest = await fetchLatestBaileysVersion();
          version = latest.version;
        } catch {
          version = undefined;
        }
      }

      const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: authState,
        logger,
        browser: Browsers.appropriate('Chrome'),
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
        connectTimeoutMs: 30000,
      });

      this.sock = sock;

      sock.ev.on('creds.update', () => {
        void saveCreds();
        this.schedulePersist();
      });

      sock.ev.on('connection.update', async (update) => {
        if (this.sock !== sock) return;

        const { connection, lastDisconnect, qr } = update;

        if (qr && !sanitizedPairingPhone) {
          try {
            const dataUrl = await QRCode.toDataURL(qr, {
              width: 280,
              margin: 2,
              color: {
                dark: '#0f172a',
                light: '#ffffff',
              },
            });
            this.restartAttempts = 0;
            this.setState({
              status: 'qr',
              qrDataUrl: dataUrl,
              pairingCode: null,
              errorMessage: null,
            });
          } catch {
            this.setState({
              status: 'error',
              errorMessage: 'تعذر توليد صورة QR كود.',
            });
          }
        }

        if (connection === 'open') {
          this.restartAttempts = 0;
          this.clearPairingTimer();
          const rawId = sock.user?.id || '';
          const phoneNumber = rawId.split(':')[0]?.split('@')[0] || null;
          this.setState({
            status: 'connected',
            qrDataUrl: null,
            pairingCode: null,
            phoneNumber,
            displayName: sock.user?.name || null,
            errorMessage: null,
          });
          void this.persistSession();
        }

        if (connection === 'close') {
          const errObj = lastDisconnect?.error as
            | { output?: { statusCode?: number }; message?: string }
            | undefined;
          const statusCode = errObj?.output?.statusCode;

          this.cleanupSocket();

          if (statusCode === DisconnectReason.loggedOut) {
            this.clearSessionDir();
            this.restartAttempts = 0;
            this.setState({
              status: 'disconnected',
              qrDataUrl: null,
              pairingCode: null,
              phoneNumber: null,
              displayName: null,
              errorMessage: 'تم تسجيل الخروج من جلسة واتساب على الهاتف.',
            });
            return;
          }

          if (
            statusCode === DisconnectReason.restartRequired &&
            this.restartAttempts < 2
          ) {
            this.restartAttempts += 1;
            setTimeout(() => {
              void this.startConnection();
            }, 1200);
            return;
          }

          let errorMessage =
            'تعذر إكمال الاتصال بخوادم واتساب من السيرفر حالياً.';
          if (statusCode === 405 || statusCode === DisconnectReason.forbidden) {
            errorMessage =
              'رفض خادم واتساب الاتصال من السيرفر السحابي (رمز 405). يمكنك استخدام الربط عبر «فتح واتساب ويب» أو «QR كود الرسالة» بشكل فوري وآمن.';
          } else if (statusCode === DisconnectReason.timedOut) {
            errorMessage = 'انتهت مهلة انتظار مسح الكود. اضغط توليد QR كود للمحاولة مجدداً.';
          } else if (statusCode === DisconnectReason.connectionReplaced) {
            errorMessage = 'تم استبدال الجلسة باتصال آخر.';
          }

          this.setState({
            status: 'error',
            qrDataUrl: null,
            pairingCode: null,
            errorMessage,
          });
        }
      });

      if (sanitizedPairingPhone && !authState.creds.registered) {
        this.pairingTimer = setTimeout(async () => {
          if (this.sock !== sock) return;
          try {
            const code = await sock.requestPairingCode(sanitizedPairingPhone);
            if (this.sock === sock) {
              this.setState({
                status: 'qr',
                pairingCode: code,
                qrDataUrl: null,
                errorMessage: null,
              });
            }
          } catch {
            if (this.sock === sock) {
              this.setState({
                status: 'error',
                errorMessage:
                  'تعذر استخراج كود الإقران لهذا الرقم. تأكد من كتابة الرقم بكود الدولة (مثل 2010xxxxxxxx).',
              });
            }
          }
        }, 2500);
      }

      return this.getSnapshot();
    } finally {
      this.isStarting = false;
    }
  }

  async sendMessage(rawPhone: string, message: string): Promise<{ jid: string }> {
    if (this.state.status !== 'connected' || !this.sock) {
      throw new Error('جلسة الواتساب داخل المنصة غير متصلة حالياً.');
    }

    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 16) {
      throw new Error('رقم هاتف ولي الأمر غير صالح للإرسال.');
    }

    const cleanMessage = message.trim();
    if (!cleanMessage || cleanMessage.length > 2000) {
      throw new Error('نص الرسالة فارغ أو يتجاوز الحد المسموح.');
    }

    let targetJid = `${digits}@s.whatsapp.net`;
    try {
      const check = await this.sock.onWhatsApp(targetJid);
      if (Array.isArray(check) && check.length > 0) {
        if (!check[0].exists) {
          throw new Error('هذا الرقم غير مسجل على واتساب.');
        }
        if (check[0].jid) {
          targetJid = check[0].jid;
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'هذا الرقم غير مسجل على واتساب.') {
        throw err;
      }
      // If lookup check fails transiently, still attempt sending to targetJid
    }

    await this.sock.sendMessage(targetJid, { text: cleanMessage });
    return { jid: targetJid };
  }

  async disconnect(): Promise<WhatsAppBridgeSnapshot> {
    try {
      if (this.sock) {
        await this.sock.logout().catch(() => undefined);
      }
    } finally {
      this.cleanupSocket();
      this.clearSessionDir();
      await this.clearPersistedSession();
      this.restartAttempts = 0;
      this.setState({
        status: 'disconnected',
        qrDataUrl: null,
        pairingCode: null,
        phoneNumber: null,
        displayName: null,
        errorMessage: null,
      });
    }
    return this.getSnapshot();
  }
}

export const whatsappBridge = new WhatsAppBridgeManager();
