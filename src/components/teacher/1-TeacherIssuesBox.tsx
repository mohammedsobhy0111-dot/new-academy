import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { Check, CheckCheck, MessageSquare, Pencil, Send, X } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../../firebase';
import { reportProblem } from '../AppProblemNotice';

type IssueStatus = 'جديد' | 'مؤكد' | 'تم';

interface TeacherIssue {
  id: string;
  teacherId: string;
  teacherName: string;
  text: string;
  status: IssueStatus;
  adminReply?: string;
  adminNote?: string;
  ownerId?: string;
  createdAt?: { seconds?: number; toMillis?: () => number } | null;
}

interface Props {
  isCenterAdmin: boolean;
  teacherId: string;
  teacherName: string;
}

const STATUS_STYLE: Record<IssueStatus, string> = {
  جديد: 'bg-[#FEF3C7] border-[#F59E0B]/50 text-[#92400E]',
  مؤكد: 'bg-[#E0F2FE] border-[#38BDF8]/50 text-[#075985]',
  تم: 'bg-[#ECFDF5] border-[#A7F3D0] text-[#0D6E52]',
};

const formatWhen = (issue: TeacherIssue) => {
  try {
    const ms = issue.createdAt?.toMillis ? issue.createdAt.toMillis() : (issue.createdAt?.seconds || 0) * 1000;
    if (!ms) return '';
    return new Date(ms).toLocaleString('ar-EG', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
};

export const TeacherIssuesBox: React.FC<Props> = ({ isCenterAdmin, teacherId, teacherName }) => {
  const [issues, setIssues] = useState<TeacherIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [newText, setNewText] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [replyForId, setReplyForId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [noteForId, setNoteForId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'teacher_issues'), orderBy('createdAt', 'desc'), limit(200));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherIssue, 'id'>) }));
        setIssues(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        setIssues([]);
        reportProblem({
          id: 'teacher_issues_list',
          screen: 'صندوق المشاكل والطلبات',
          what: 'مقدرناش نقرأ الطلبات دلوقتي، فالقائمة فاضية مؤقتًا. جرّب تحديث الصفحة بعد شوية.',
          detail: String(err),
        });
      }
    );
    return () => unsub();
  }, []);

  const visibleIssues = useMemo(() => {
    if (isCenterAdmin) return issues;
    return issues.filter((it) => it.teacherId === teacherId);
  }, [issues, isCenterAdmin, teacherId]);

  const counts = useMemo(() => {
    const c: Record<IssueStatus, number> = { جديد: 0, مؤكد: 0, تم: 0 };
    visibleIssues.forEach((it) => {
      if (it.status in c) c[it.status] += 1;
    });
    return c;
  }, [visibleIssues]);

  const submitIssue = async () => {
    const text = newText.trim();
    if (!text) {
      setError('اكتب المشكلة أو الطلب أولاً.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await addDoc(collection(db, 'teacher_issues'), {
        teacherId,
        teacherName,
        text: text.slice(0, 2000),
        status: 'جديد',
        adminReply: '',
        adminNote: '',
        ownerId: auth.currentUser?.uid || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewText('');
      setNotice('تم إرسال الطلب للإدارة.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'teacher_issues');
      setError('تعذر إرسال الطلب، حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  const patchIssue = async (issue: TeacherIssue, patch: Record<string, unknown>, successMsg: string) => {
    setBusyId(issue.id);
    setError(null);
    try {
      await updateDoc(doc(db, 'teacher_issues', issue.id), { ...patch, updatedAt: serverTimestamp() });
      setNotice(successMsg);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teacher_issues/${issue.id}`);
      setError('تعذر تنفيذ العملية، حاول مرة أخرى.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E5E0D5] rounded-2xl p-5">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#0B3B32] text-[#F5D08A] flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0F1E2E]">صندوق المشاكل والطلبات</h1>
            <p className="text-xs text-[#64748B] mt-1">
              {isCenterAdmin
                ? 'كل ما يكتبه المعلمون في مكان واحد، الأحدث أولاً. راجع، عدّل، رد، وحدد تم.'
                : 'اكتب المشكلة أو الطلب اللي محتاجه، والإدارة هتشوفه وترد عليه.'}
            </p>
          </div>
        </div>

        {!isCenterAdmin && (
          <div className="mt-4 space-y-2">
            <textarea
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              rows={3}
              placeholder="اكتب مشكلتك أو طلبك هنا..."
              className="w-full px-3 py-2.5 rounded-xl border border-[#D8D1C4] text-sm focus:outline-none focus:border-[#0B3B32]"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void submitIssue()}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B3B32] text-white text-sm font-bold rounded-xl hover:bg-[#134E42] disabled:opacity-60 cursor-pointer"
              >
                <Send className="w-4 h-4 text-[#F5D08A]" />
                <span>{saving ? 'جارٍ الإرسال...' : 'إرسال الطلب'}</span>
              </button>
              <span className="text-[11px] text-[#64748B]">
                تظهر لك طلباتك فقط، ولا يراها معلم آخر.
              </span>
            </div>
          </div>
        )}

        {notice && (
          <div className="mt-3 bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52] rounded-xl px-3 py-2 text-xs font-semibold flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {error && (
          <div className="mt-3 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] rounded-xl px-3 py-2 text-xs font-semibold">
            {error}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(['جديد', 'مؤكد', 'تم'] as IssueStatus[]).map((st) => (
          <span
            key={st}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold ${STATUS_STYLE[st]}`}
          >
            <span>{st}</span>
            <span className="font-mono tabular-nums">{counts[st]}</span>
          </span>
        ))}
      </div>

      {loading ? (
        <div className="bg-white border border-[#E5E0D5] rounded-2xl py-12 text-center text-xs text-[#64748B]">
          جارٍ التحميل...
        </div>
      ) : visibleIssues.length === 0 ? (
        <div className="bg-white border border-[#E5E0D5] rounded-2xl py-14 px-6 text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] text-[#64748B] flex items-center justify-center">
            <MessageSquare className="w-5 h-5" />
          </div>
          <p className="font-display text-lg font-bold text-[#0F1E2E]">لا توجد طلبات بعد</p>
          <p className="text-xs text-[#64748B]">
            {isCenterAdmin ? 'أول ما يكتب معلم طلباً سيظهر هنا.' : 'اكتب أول طلب من الأعلى.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleIssues.map((issue) => (
            <div key={issue.id} className="bg-white border border-[#E5E0D5] rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-[#0F1E2E]">{issue.teacherName || 'معلم'}</span>
                  <span className="text-[11px] text-[#64748B] font-mono tabular-nums">{formatWhen(issue)}</span>
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[11px] font-bold ${STATUS_STYLE[issue.status]}`}
                >
                  {issue.status}
                </span>
              </div>

              {editingId === issue.id ? (
                <div className="space-y-2">
                  <textarea
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    rows={3}
                    className="w-full px-3 py-2 rounded-xl border border-[#D8D1C4] text-sm focus:outline-none focus:border-[#0B3B32]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === issue.id}
                      onClick={async () => {
                        await patchIssue(issue, { text: editingText.trim().slice(0, 2000) }, 'تم تعديل نص الطلب.');
                        setEditingId(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B3B32] text-white text-xs font-bold rounded-lg cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>حفظ التعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-[#0F1E2E] leading-relaxed whitespace-pre-wrap">{issue.text}</p>
              )}

              {issue.adminReply ? (
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2 text-xs text-[#0F1E2E]">
                  <span className="font-bold text-[#0B3B32]">رد الإدارة: </span>
                  <span className="whitespace-pre-wrap">{issue.adminReply}</span>
                </div>
              ) : null}
              {issue.adminNote ? (
                <div className="bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-3 py-2 text-xs text-[#0D6E52]">
                  <span className="font-bold">ملاحظة الإنجاز: </span>
                  <span className="whitespace-pre-wrap">{issue.adminNote}</span>
                </div>
              ) : null}

              {replyForId === issue.id && (
                <div className="space-y-2">
                  <textarea
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    rows={2}
                    placeholder="اكتب ردك للمعلم..."
                    className="w-full px-3 py-2 rounded-xl border border-[#D8D1C4] text-sm focus:outline-none focus:border-[#0B3B32]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await patchIssue(issue, { adminReply: replyText.trim().slice(0, 2000) }, 'تم إرسال الرد.');
                        setReplyForId(null);
                        setReplyText('');
                      }}
                      className="px-3 py-1.5 bg-[#0B3B32] text-white text-xs font-bold rounded-lg cursor-pointer"
                    >
                      حفظ الرد
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplyForId(null)}
                      className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {noteForId === issue.id && (
                <div className="space-y-2">
                  <textarea
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    rows={2}
                    placeholder="ملاحظة الإنجاز (اختياري)..."
                    className="w-full px-3 py-2 rounded-xl border border-[#D8D1C4] text-sm focus:outline-none focus:border-[#0B3B32]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await patchIssue(
                          issue,
                          { status: 'تم', adminNote: noteText.trim().slice(0, 2000) },
                          'تم إغلاق الطلب كمنجز.'
                        );
                        setNoteForId(null);
                        setNoteText('');
                      }}
                      className="px-3 py-1.5 bg-[#0D6E52] text-white text-xs font-bold rounded-lg cursor-pointer"
                    >
                      تم + حفظ الملاحظة
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteForId(null)}
                      className="px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {isCenterAdmin && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E0D5]">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(issue.id);
                      setEditingText(issue.text);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold rounded-lg hover:border-[#0B3B32] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>تعديل النص</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === issue.id || issue.status === 'مؤكد'}
                    onClick={() => void patchIssue(issue, { status: 'مؤكد' }, 'تم تأكيد الطلب.')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#E0F2FE] border border-[#38BDF8]/50 text-[#075985] text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>تأكيد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyForId(issue.id);
                      setReplyText(issue.adminReply || '');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF5EB] border border-[#9E7221]/40 text-[#8A641E] text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>رد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNoteForId(issue.id);
                      setNoteText(issue.adminNote || '');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#ECFDF5] border border-[#A7F3D0] text-[#0D6E52] text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>تم</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default TeacherIssuesBox;
