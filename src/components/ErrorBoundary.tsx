import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'حدث خطأ غير متوقع في النظام.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const msg = this.state.errorMessage || '';
      let friendlyMessage = 'حدث خطأ غير متوقع أثناء عرض الصفحة. يرجى الضغط على إعادة المحاولة.';
      if (msg.includes('Missing or insufficient permissions') || msg.includes('PERMISSION_DENIED')) {
        friendlyMessage =
          'لا تملك الصلاحية الكافية لتنفيذ هذه العملية. تأكد من تسجيل الدخول بحساب المعلم المعتمد.';
      } else if (
        msg.toLowerCase().includes('network') ||
        msg.toLowerCase().includes('offline') ||
        msg.toLowerCase().includes('failed to fetch')
      ) {
        friendlyMessage = 'حدث خطأ أثناء الاتصال بالبيانات. يرجى المحاولة مرة أخرى.';
      }

      return (
        <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center p-6" dir="rtl">
          <div className="max-w-lg w-full bg-white border border-[#E5E0D5] rounded-xl p-8 text-center">
            <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-bold text-[#0F1E2E] mb-2">
              تعذر إتمام العملية
            </h1>
            <p className="text-sm text-[#4A5568] leading-relaxed mb-4">{friendlyMessage}</p>
            {msg && (
              <p className="text-[11px] font-mono text-[#64748B] bg-[#FAF8F5] border border-[#E5E0D5] rounded-lg px-3 py-2 mb-5 break-words" dir="ltr">
                {msg.slice(0, 180)}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, errorMessage: '' })}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B3B32] text-white text-sm font-medium rounded-lg hover:bg-[#134E42] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>إعادة المحاولة</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D1C4] bg-white text-[#0F1E2E] text-sm font-medium rounded-lg hover:bg-[#FAF8F5] transition-colors cursor-pointer"
              >
                <span>إعادة تحميل الصفحة</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
