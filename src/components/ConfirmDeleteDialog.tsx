import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';
import { PasswordConfirm } from './teacher/PasswordConfirm';

export interface DeleteRequest {
  /** The thing being deleted, named the way the teacher sees it, e.g. "الطالب محمد عمر". */
  label: string;
  /** Extra line under the title, optional. */
  detail?: string;
  /** High-impact records (a teacher, centre settings) also ask for the security password. */
  requirePassword?: boolean;
  onConfirm: () => void | Promise<void>;
}

let pushRequest: ((req: DeleteRequest) => void) | null = null;

/**
 * Ask the teacher to confirm a delete before it happens.
 * Every delete in the portal goes through this, so one tap never deletes anything.
 */
export function confirmDelete(req: DeleteRequest) {
  if (pushRequest) {
    pushRequest(req);
    return;
  }
  // Host not mounted (should never happen): fall back to the browser prompt rather than
  // deleting silently.
  if (typeof window !== 'undefined' && window.confirm(`متأكد إنك عايز تمسح ${req.label}؟`)) {
    void req.onConfirm();
  }
}

export const DeleteGuardHost: React.FC = () => {
  const [req, setReq] = useState<DeleteRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [askPassword, setAskPassword] = useState(false);

  useEffect(() => {
    pushRequest = (next) => {
      setAskPassword(false);
      setBusy(false);
      setReq(next);
    };
    return () => {
      pushRequest = null;
    };
  }, []);

  if (!req) return null;

  const close = () => {
    if (busy) return;
    setReq(null);
    setAskPassword(false);
  };

  const runDelete = async () => {
    setBusy(true);
    try {
      await req.onConfirm();
    } finally {
      setBusy(false);
      setReq(null);
      setAskPassword(false);
    }
  };

  if (askPassword) {
    return (
      <PasswordConfirm
        open
        itemLabel={req.label}
        hint="هذا العنصر من عناصر الإدارة الحساسة، يحتاج كلمة المرور الأمنية."
        onCancel={close}
        onConfirmed={runDelete}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-[130] bg-black/50 flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#E5E0D5] shadow-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-extrabold text-[#0F1E2E]">
              متأكد إنك عايز تمسح {req.label}؟
            </h3>
            <p className="text-xs text-[#64748B] mt-1 leading-relaxed">
              {req.detail || 'الحذف نهائي ومش هينفع ترجعه.'}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="text-[#94A3B8] hover:text-[#0F1E2E] cursor-pointer disabled:opacity-40"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="px-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-[#0F1E2E] text-xs font-bold rounded-xl hover:border-[#0B3B32] cursor-pointer disabled:opacity-50"
          >
            إلغاء
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (req.requirePassword) {
                setAskPassword(true);
                return;
              }
              void runDelete();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#B91C1C] text-white text-xs font-extrabold rounded-xl hover:bg-[#991B1B] disabled:opacity-50 cursor-pointer"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            <span>{busy ? 'جاري الحذف...' : 'تأكيد الحذف'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
