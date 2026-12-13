import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Printer, X } from 'lucide-react';
import type { Student } from '../../types';

interface StudentQrCardProps {
  student: Student;
  url: string;
  brandName?: string;
  onClose: () => void;
}

const CARD_BG = '#FFFFFF';
const CARD_INK = '#0F1E2E';
const CARD_GOLD = '#9E7221';

export const StudentQrCard: React.FC<StudentQrCardProps> = ({
  student,
  url,
  brandName = 'نيو أكاديمي',
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [downloading, setDownloading] = useState(false);

  const code = (student.studentCode || '').trim();

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(url, {
      width: 620,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: CARD_INK, light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setErrorMsg('تعذر توليد كود الكارت.');
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const drawCard = async (): Promise<HTMLCanvasElement | null> => {
    if (!qrDataUrl) return null;
    const width = 1000;
    const height = 1400;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FAF8F5';
    ctx.fillRect(0, 0, width, height);

    const pad = 40;
    const radius = 44;
    ctx.fillStyle = CARD_BG;
    ctx.beginPath();
    ctx.moveTo(pad + radius, pad);
    ctx.lineTo(width - pad - radius, pad);
    ctx.quadraticCurveTo(width - pad, pad, width - pad, pad + radius);
    ctx.lineTo(width - pad, height - pad - radius);
    ctx.quadraticCurveTo(width - pad, height - pad, width - pad - radius, height - pad);
    ctx.lineTo(pad + radius, height - pad);
    ctx.quadraticCurveTo(pad, height - pad, pad, height - pad - radius);
    ctx.lineTo(pad, pad + radius);
    ctx.quadraticCurveTo(pad, pad, pad + radius, pad);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#E5E0D5';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.fillStyle = CARD_GOLD;
    ctx.font = 'bold 46px system-ui, sans-serif';
    ctx.fillText(brandName, width / 2, 150);

    ctx.fillStyle = '#64748B';
    ctx.font = '30px system-ui, sans-serif';
    ctx.fillText('كارت الطالب', width / 2, 210);

    ctx.fillStyle = CARD_INK;
    ctx.font = 'bold 150px system-ui, sans-serif';
    ctx.fillText(code || '—', width / 2, 400);

    const qrImg = new Image();
    await new Promise<void>((resolve, reject) => {
      qrImg.onload = () => resolve();
      qrImg.onerror = () => reject(new Error('qr'));
      qrImg.src = qrDataUrl;
    });
    const qrSize = 560;
    ctx.drawImage(qrImg, (width - qrSize) / 2, 470, qrSize, qrSize);

    ctx.fillStyle = '#64748B';
    ctx.font = '28px system-ui, sans-serif';
    ctx.fillText('امسح الكود لمتابعة تقرير الطالب', width / 2, 1120);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '22px system-ui, sans-serif';
    const shortUrl = url.replace(/^https?:\/\//, '');
    ctx.fillText(shortUrl.slice(0, 60), width / 2, 1170);

    ctx.fillStyle = CARD_GOLD;
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText('نيو أكاديمي', width / 2, 1280);

    return canvas;
  };

  const handleDownload = async () => {
    setDownloading(true);
    setErrorMsg('');
    try {
      const canvas = await drawCard();
      if (!canvas) {
        setErrorMsg('تعذر تجهيز صورة الكارت.');
        return;
      }
      const link = document.createElement('a');
      link.download = `كارت-${code || student.fullName}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch {
      setErrorMsg('تعذر تحميل الكارت، حاول مجدداً.');
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    if (!qrDataUrl) return;
    const win = window.open('', '_blank', 'width=900,height=1200');
    if (!win) {
      setErrorMsg('المتصفح منع نافذة الطباعة.');
      return;
    }
    win.document.write(
      `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8" /><title>كارت الطالب ${code}</title>` +
        `<style>body{margin:0;font-family:system-ui,sans-serif;background:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh}` +
        `.card{width:340px;border:1px solid #E5E0D5;border-radius:18px;padding:26px 20px;text-align:center}` +
        `.brand{color:${CARD_GOLD};font-weight:800;font-size:18px;margin:0}` +
        `.label{color:#64748B;font-size:12px;margin:4px 0 14px}` +
        `.code{color:${CARD_INK};font-size:44px;font-weight:800;margin:0 0 14px;letter-spacing:2px}` +
        `img{width:230px;height:230px}` +
        `.hint{color:#64748B;font-size:11px;margin-top:14px}` +
        `@media print{@page{margin:10mm}}</style></head><body>` +
        `<div class="card"><p class="brand">${brandName}</p><p class="label">كارت الطالب</p>` +
        `<p class="code">${code || '—'}</p><img src="${qrDataUrl}" alt="QR" />` +
        `<p class="hint">امسح الكود لمتابعة تقرير الطالب</p></div></body></html>`
    );
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-[#E5E0D5] w-full max-w-sm p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#0F1E2E]">كارت الطالب</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-[#FAF8F5] border border-[#E5E0D5] text-[#0F1E2E] cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="border border-[#E5E0D5] rounded-2xl px-5 py-6 text-center space-y-3 bg-white">
          <p className="text-sm font-bold" style={{ color: CARD_GOLD }}>
            {brandName}
          </p>
          <p className="text-[11px] text-[#64748B]">كارت الطالب</p>
          <p className="font-display text-4xl font-bold text-[#0F1E2E] tracking-widest">
            {code || '—'}
          </p>
          {qrDataUrl ? (
            <img src={qrDataUrl} alt="QR" className="w-44 h-44 mx-auto" />
          ) : (
            <div className="w-44 h-44 mx-auto bg-[#FAF8F5] border border-dashed border-[#D8D1C4] rounded-xl" />
          )}
          <p className="text-[11px] text-[#64748B]">امسح الكود لمتابعة تقرير الطالب</p>
        </div>

        {errorMsg && <p className="text-xs text-[#B91C1C]">{errorMsg}</p>}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!qrDataUrl || downloading}
            onClick={() => void handleDownload()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#0B3B32] text-white text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#F5D08A]" />
            <span>{downloading ? 'جاري التجهيز...' : 'تحميل الكارت'}</span>
          </button>
          <button
            type="button"
            disabled={!qrDataUrl}
            onClick={handlePrint}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white border border-[#D8D1C4] text-[#0F1E2E] text-xs font-bold rounded-lg disabled:opacity-50 cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#9E7221]" />
            <span>طباعة</span>
          </button>
        </div>
      </div>
    </div>
  );
};
