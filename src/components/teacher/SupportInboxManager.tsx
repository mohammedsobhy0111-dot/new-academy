import React, { useMemo, useState } from 'react';
import { confirmDelete } from '../ConfirmDeleteDialog';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  ExternalLink,
  MailOpen,
  MessageSquare,
  Phone,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  buildWhatsAppUrl,
  type CenterWhatsAppConfig,
  type SupportMessage,
  type SupportMessageStatus,
} from '../../types';

interface SupportInboxManagerProps {
  messages: SupportMessage[];
  whatsAppConfig: CenterWhatsAppConfig;
}

export const SupportInboxManager: React.FC<SupportInboxManagerProps> = ({
  messages,
  whatsAppConfig,
}) => {
  const [statusFilter, setStatusFilter] = useState<'الكل' | SupportMessageStatus>('الكل');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredMessages = useMemo(() => {
    if (statusFilter === 'الكل') return messages;
    return messages.filter((m) => m.status === statusFilter);
  }, [messages, statusFilter]);

  const unreadCount = useMemo(
    () => messages.filter((m) => m.status === 'جديد').length,
    [messages]
  );

  const updateMessageStatus = async (
    msg: SupportMessage,
    nextStatus: SupportMessageStatus,
    noteOverride?: string
  ) => {
    setSavingId(msg.id);
    try {
      const note = (noteOverride ?? replyDrafts[msg.id] ?? msg.adminReplyNote ?? '').trim().slice(0, 500);
      await updateDoc(doc(db, 'support_messages', msg.id), {
        status: nextStatus,
        adminReplyNote: note,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `support_messages/${msg.id}`);
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (msgId: string) => {
    confirmDelete({
      label: `رسالة الدعم`,
      detail: 'الحذف نهائي ومش هينفع ترجعه.',
      onConfirm: async () => {

    try {
      await deleteDoc(doc(db, 'support_messages', msgId));
      setConfirmDeleteId(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `support_messages/${msgId}`);
    }      },
    });

  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#8A641E] mb-1">
            رسائل الطلاب وأولياء الأمور الواردة بدون تسجيل دخول
          </p>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            صندوق رسائل الدعم والتواصل ({messages.length})
          </h2>
          <p className="mt-1 text-xs text-[#64748B]">
            كل رسالة يرسلها الطالب أو ولي الأمر من زر «كلم الدعم» تظهر هنا للرد المباشر أو عبر واتساب.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl">
          {(['الكل', 'جديد', 'تمت القراءة', 'تم الرد'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                statusFilter === tab ? 'bg-[#0B3B32] text-white' : 'text-[#4A5568]'
              }`}
            >
              {tab}
              {tab === 'جديد' && unreadCount > 0 ? ` (${unreadCount})` : ''}
            </button>
          ))}
        </div>
      </div>

      {filteredMessages.length === 0 ? (
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-12 text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-[#FAF8F5] border border-[#E5E0D5] flex items-center justify-center mx-auto text-[#8A641E]">
            <MessageSquare className="w-6 h-6" />
          </div>
          <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
            لا توجد رسائل دعم في هذا التصنيف حالياً
          </h3>
          <p className="text-xs text-[#64748B]">
            ستظهر هنا جميع الرسائل والاستفسارات المرسلة من نموذج «كلم الدعم» على بوابة السنتر.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredMessages.map((msg) => {
            const draftNote = replyDrafts[msg.id] ?? msg.adminReplyNote ?? '';
            const waText = `أهلاً بك ${msg.senderName} بخصوص رسالتك لسنتر نيو أكاديمي${
              msg.subjectName ? ` (${msg.subjectName})` : ''
            }: ${draftNote || 'تم استلام استفسارك وبنساعدك حالاً.'}`;
            const waUrl = buildWhatsAppUrl(msg.phone, waText, whatsAppConfig);

            return (
              <div
                key={msg.id}
                className={`bg-white border rounded-xl p-5 space-y-3.5 ${
                  msg.status === 'جديد' ? 'border-[#9E7221]' : 'border-[#E5E0D5]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#E5E0D5]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-display text-base font-bold text-[#0F1E2E]">
                        {msg.senderName}
                      </span>
                      <span className="text-[#CBD5E1]" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-semibold text-[#8A641E]">{msg.senderRole}</span>
                      {msg.subjectName && (
                        <>
                          <span className="text-[#CBD5E1]" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-semibold text-[#0B3B32]">{msg.subjectName}</span>
                        </>
                      )}
                      {msg.teacherName && (
                        <>
                          <span className="text-[#CBD5E1]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-[#4A5568]">{msg.teacherName}</span>
                        </>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-[#64748B]">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#0F1E2E]">
                        <Phone className="w-3.5 h-3.5 text-[#0D6E52]" />
                        <span>{msg.phone}</span>
                      </span>
                      {msg.submittedAt?.toDate && (
                        <span className="font-mono tabular-nums">
                          {msg.submittedAt.toDate().toLocaleString('ar-EG', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  <span
                    className={`text-xs font-bold ${
                      msg.status === 'جديد'
                        ? 'text-[#B45309]'
                        : msg.status === 'تم الرد'
                        ? 'text-[#0D6E52]'
                        : 'text-[#475569]'
                    }`}
                  >
                    الحالة: {msg.status}
                  </span>
                </div>

                <p className="text-sm text-[#1E293B] bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg p-3.5 leading-relaxed whitespace-pre-line">
                  {msg.message}
                </p>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <input
                    type="text"
                    maxLength={500}
                    value={draftNote}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [msg.id]: e.target.value }))
                    }
                    placeholder="اكتب ملاحظة متابعة أو نص الرد المختصر (اختياري)..."
                    className="flex-1 px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void updateMessageStatus(msg, 'تم الرد', draftNote)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0D6E52] text-white text-xs font-bold rounded-lg hover:opacity-90"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>رد عبر واتساب</span>
                    </a>

                    {msg.status === 'جديد' && (
                      <button
                        type="button"
                        disabled={savingId === msg.id}
                        onClick={() => void updateMessageStatus(msg, 'تمت القراءة')}
                        className="inline-flex items-center gap-1 px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-semibold text-[#0F1E2E] rounded-lg cursor-pointer hover:bg-[#F3F0EA]"
                      >
                        <MailOpen className="w-3.5 h-3.5 text-[#8A641E]" />
                        <span>تمييز كمقروءة</span>
                      </button>
                    )}

                    {msg.status !== 'تم الرد' && (
                      <button
                        type="button"
                        disabled={savingId === msg.id}
                        onClick={() => void updateMessageStatus(msg, 'تم الرد')}
                        className="inline-flex items-center gap-1 px-3 py-2 bg-[#0B3B32] text-white text-xs font-semibold rounded-lg cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>تم الرد</span>
                      </button>
                    )}

                    {confirmDeleteId === msg.id ? (
                      <div className="inline-flex items-center gap-1 text-xs">
                        <button
                          type="button"
                          onClick={() => void handleDelete(msg.id)}
                          className="px-2.5 py-1.5 bg-[#B91C1C] text-white font-bold rounded cursor-pointer"
                        >
                          حذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-[#64748B] cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(msg.id)}
                        className="p-2 text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                        title="حذف الرسالة"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
