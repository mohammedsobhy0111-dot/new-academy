import React, { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { auth } from '../../firebase';

interface PasswordConfirmProps {
  open: boolean;
  itemLabel: string;
  hint?: string;
  onCancel: () => void;
  onConfirmed: () => void | Promise<void>;
}

/**
 * One shared password gate for every destructive action in the portal.
 * Posts to /api/teachers/verify-password with the signed-in user's ID token;
 * only calls onConfirmed after the server accepts the password.
 */
export const PasswordConfirm: React.FC<PasswordConfirmProps> = ({
  open,
  itemLabel,
  hint,
  onCancel,
  onConfirmed,
}) => {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const close = () => {
    if (busy) return;
    setPassword('');
    setError(null);
    onCancel();
  };

  const submit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const pwd = password.trim();
    if (!pwd) {
      setError('أدخل كلمة المرور أولاً.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setError('انتهت جلسة الدخول، سجّل الدخول من جديد.');
        return;
      }
      const resp = await fetch('/api/teachers/verify-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ password: pwd }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !payload.ok) {
        setError(payload.error || 'كلمة المرور غير صحيحة.');
        return;
      }
      setPassword('');
      setError(null);
      await onConfirmed();
      onCancel();
    } catch {
      setError('تعذر الاتصال بالخادم للتحقق من كلمة المرور. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/45 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E5E0D5] shadow-xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-[#0F1E2E]">تأكيد الحذف</h3>
            <p className="text-xs text-[#4A5568] mt-1 leading-relaxed">
              سيتم حذف {itemLabel}. أدخل كلمة مرور الأمان للمتابعة.
            </p>
            {hint && <p className="text-[11px] text-[#B91C1C] mt-1 leading-relaxed">{hint}</p>}
          </div>
        </div>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          placeholder="كلمة مرور الأمان"
          className="w-full px-3 py-2.5 rounded-xl border border-[#D8D1C4] text-sm focus:outline-none focus:border-[#0B3B32]"
          autoFocus
        />
        {error && <p className="text-[11px] font-semibold text-[#B91C1C]">{error}</p>}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="flex-1 px-4 py-2.5 bg-[#B91C1C] text-white text-sm font-bold rounded-xl hover:bg-[#991B1B] disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'جارٍ التحقق...' : 'تأكيد الحذف'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={close}
            className="px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-xl hover:border-[#0B3B32] cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
};

export default PasswordConfirm;
import React, { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { auth } from '../../firebase';

interface PasswordConfirmProps {
  open: boolean;
  itemLabel: string;
  hint?: string;
  onCancel: () => void;
  onConfirmed: () => void | Promise<void>;
}

/**
 * One shared password gate for every destructive action in the portal.
 * Posts to /api/teachers/verify-password with the signed-in user's ID token;
 * only calls onConfirmed after the server accepts the password.
 */
export const PasswordConfirm: React.FC<PasswordConfirmProps> = ({
  open,
  itemLabel,
  hint,
  onCancel,
  onConfirmed,
}) => {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const close = () => {
    if (busy) return;
    setPassword('');
    setError(null);
    onCancel();
  };

  const submit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const pwd = password.trim();
    if (!pwd) {
      setError('أدخل كلمة المرور أولاً.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setError('انتهت جلسة الدخول، سجّل الدخول من جديد.');
        return;
      }
      const resp = await fetch('/api/teachers/verify-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ password: pwd }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !payload.ok) {
        setError(payload.error || 'كلمة المرور غير صحيحة.');
        return;
      }
      setPassword('');
      setError(null);
      await onConfirmed();
      onCancel();
    } catch {
      setError('تعذر الاتصال بالخادم للتحقق من كلمة المرور. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/45 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E5E0D5] shadow-xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-[#0F1E2E]">تأكيد الحذف</h3>
            <p className="text-xs text-[#4A5568] mt-1 leading-relaxed">
              سيتم حذف {itemLabel}. أدخل كلمة مرور الأمان للمتابعة.
            </p>
            {hint && <p className="text-[11px] text-[#B91C1C] mt-1 leading-relaxed">{hint}</p>}
          </div>
        </div>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          placeholder="كلمة مرور الأمان"
          className="w-full px-3 py-2.5 rounded-xl border border-[#D8D1C4] text-sm focus:outline-none focus:border-[#0B3B32]"
          autoFocus
        />
        {error && <p className="text-[11px] font-semibold text-[#B91C1C]">{error}</p>}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="flex-1 px-4 py-2.5 bg-[#B91C1C] text-white text-sm font-bold rounded-xl hover:bg-[#991B1B] disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'جارٍ التحقق...' : 'تأكيد الحذف'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={close}
            className="px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-xl hover:border-[#0B3B32] cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
};

export default PasswordConfirm;
import React, { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { auth } from '../../firebase';

interface PasswordConfirmProps {
  open: boolean;
  itemLabel: string;
  hint?: string;
  onCancel: () => void;
  onConfirmed: () => void | Promise<void>;
}

/**
 * One shared password gate for every destructive action in the portal.
 * Posts to /api/teachers/verify-password with the signed-in user's ID token;
 * only calls onConfirmed after the server accepts the password.
 */
export const PasswordConfirm: React.FC<PasswordConfirmProps> = ({
  open,
  itemLabel,
  hint,
  onCancel,
  onConfirmed,
}) => {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const close = () => {
    if (busy) return;
    setPassword('');
    setError(null);
    onCancel();
  };

  const submit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const pwd = password.trim();
    if (!pwd) {
      setError('أدخل كلمة المرور أولاً.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setError('انتهت جلسة الدخول، سجّل الدخول من جديد.');
        return;
      }
      const resp = await fetch('/api/teachers/verify-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ password: pwd }),
      });
      const payload = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !payload.ok) {
        setError(payload.error || 'كلمة المرور غير صحيحة.');
        return;
      }
      setPassword('');
      setError(null);
      await onConfirmed();
      onCancel();
    } catch {
      setError('تعذر الاتصال بالخادم للتحقق من كلمة المرور. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/45 flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-[#E5E0D5] shadow-xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-[#0F1E2E]">تأكيد الحذف</h3>
            <p className="text-xs text-[#4A5568] mt-1 leading-relaxed">
              سيتم حذف {itemLabel}. أدخل كلمة مرور الأمان للمتابعة.
            </p>
            {hint && <p className="text-[11px] text-[#B91C1C] mt-1 leading-relaxed">{hint}</p>}
          </div>
        </div>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          placeholder="كلمة مرور الأمان"
          className="w-full px-3 py-2.5 rounded-xl border border-[#D8D1C4] text-sm focus:outline-none focus:border-[#0B3B32]"
          autoFocus
        />
        {error && <p className="text-[11px] font-semibold text-[#B91C1C]">{error}</p>}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="flex-1 px-4 py-2.5 bg-[#B91C1C] text-white text-sm font-bold rounded-xl hover:bg-[#991B1B] disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'جارٍ التحقق...' : 'تأكيد الحذف'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={close}
            className="px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-sm font-semibold rounded-xl hover:border-[#0B3B32] cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
};

export default PasswordConfirm;
