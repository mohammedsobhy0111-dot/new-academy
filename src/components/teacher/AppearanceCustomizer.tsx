import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ArrowDown,
  ArrowUp,
  Award,
  BookOpen,
  Calendar,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Type,
  Upload,
  UserCircle2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  DEFAULT_ACCOMPLISH_IMAGE,
  DEFAULT_HERO_IMAGE,
  DEFAULT_PORTAL_COPY,
  DEFAULT_PORTAL_VISIBILITY,
  DEFAULT_SITE_APPEARANCE,
  mergeAppearanceSections,
  PORTAL_LAYOUT_REVISION,
  resolvePortalCopy,
  resolvePortalVisibility,
  type CardRadiusStyle,
  type HeroTextSize,
  type IconFrameStyle,
  type PortalCopyKey,
  type PortalSectionConfig,
  type PortalVisibilityKey,
  normalizeSocialLinks,
  SOCIAL_LINK_PLATFORMS,
  type CenterSocialLinks,
  type SectionSize,
  type SiteAppearance,
  type SpacingScale,
} from '../../types';

interface AppearanceCustomizerProps {
  appearance: SiteAppearance;
  ownerId: string;
}

interface ColorPreset {
  name: string;
  primaryColor: string;
  accentColor: string;
  canvasColor: string;
}

const COLOR_PRESETS: ColorPreset[] = [
  {
    name: 'الزمردي والذهبي (مستوحى من المنصة)',
    primaryColor: '#0B3B32',
    accentColor: '#B8860B',
    canvasColor: '#F6FAF8',
  },
  {
    name: 'الكحلي والذهبي الملكي',
    primaryColor: '#0F1E2E',
    accentColor: '#9E7221',
    canvasColor: '#FAF8F5',
  },
  {
    name: 'العنابي الكلاسيكي',
    primaryColor: '#3B1219',
    accentColor: '#B07D2B',
    canvasColor: '#FBF7F5',
  },
  {
    name: 'الأردوازي والفضي',
    primaryColor: '#1E293B',
    accentColor: '#0D6E52',
    canvasColor: '#F8FAFC',
  },
];

async function compressImageFile(
  file: File,
  maxWidth: number,
  maxChars: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('الملف المختار ليس صورة صالحة.'));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / Math.max(1, img.width));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('المتصفح لا يدعم معالجة الصور.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.78;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > maxChars && quality > 0.32) {
          quality -= 0.12;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        if (dataUrl.length > maxChars) {
          reject(new Error('حجم الصورة كبير جداً. يرجى اختيار صورة أصغر حجماً.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const AppearanceCustomizer: React.FC<AppearanceCustomizerProps> = ({
  appearance,
  ownerId,
}) => {
  const [draft, setDraft] = useState<SiteAppearance>(() => ({
    ...appearance,
    sections: mergeAppearanceSections(appearance.sections),
    visibility: resolvePortalVisibility(appearance),
    copy: resolvePortalCopy(appearance),
  }));
  const [saving, setSaving] = useState(false);
  const [quickSavingId, setQuickSavingId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [quickFeedback, setQuickFeedback] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [openCopyGroup, setOpenCopyGroup] = useState<string | null>('hero');

  useEffect(() => {
    setDraft({
      ...appearance,
      sections: mergeAppearanceSections(appearance.sections),
      visibility: resolvePortalVisibility(appearance),
      copy: resolvePortalCopy(appearance),
    });
  }, [appearance]);

  const updateField = <K extends keyof SiteAppearance>(
    key: K,
    value: SiteAppearance[K]
  ) => {
    setSavedNotice(false);
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const updateSocialLink = (key: keyof CenterSocialLinks, value: string) => {
    setSavedNotice(false);
    setDraft((prev) => ({
      ...prev,
      socialLinks: { ...(prev.socialLinks || {}), [key]: value },
    }));
  };

  const updateVisibility = (key: PortalVisibilityKey, value: boolean) => {
    setSavedNotice(false);
    setDraft((prev) => ({
      ...prev,
      visibility: {
        ...resolvePortalVisibility(prev),
        [key]: value,
      },
    }));
  };

  const updateCopy = (key: PortalCopyKey, value: string) => {
    setSavedNotice(false);
    setDraft((prev) => ({
      ...prev,
      copy: {
        ...resolvePortalCopy(prev),
        [key]: value,
      },
    }));
  };

  const handleImageUpload = async (
    file: File | undefined,
    field: 'heroImageUrl' | 'summaryImageUrl' | 'accomplishImageUrl' | 'teacherPhotoUrl',
    toggleField: 'showHeroImage' | 'showSummaryImage' | 'showAccomplishImage' | 'showTeacherCard'
  ) => {
    if (!file) return;
    setUploadError(null);
    try {
      const isAvatar = field === 'teacherPhotoUrl';
      const dataUrl = await compressImageFile(
        file,
        isAvatar ? 360 : 880,
        isAvatar ? 185000 : 330000
      );
      setSavedNotice(false);
      setDraft((prev) => ({
        ...prev,
        [field]: dataUrl,
        [toggleField]: true,
      }));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'حدث خطأ أثناء رفع الصورة.');
    }
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= draft.sections.length) return;
    setSavedNotice(false);
    setDraft((prev) => {
      const copy = [...prev.sections];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, moved);
      return { ...prev, sections: copy };
    });
  };

  const handleDropSection = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex) {
      setDragIndex(null);
      return;
    }
    setSavedNotice(false);
    setDraft((prev) => {
      const copy = [...prev.sections];
      const [moved] = copy.splice(dragIndex, 1);
      copy.splice(targetIndex, 0, moved);
      return { ...prev, sections: copy };
    });
    setDragIndex(null);
  };

  const updateSection = (index: number, patch: Partial<PortalSectionConfig>) => {
    setSavedNotice(false);
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((sec, i) => (i === index ? { ...sec, ...patch } : sec)),
    }));
  };

  const persistAppearanceState = async (stateToSave: SiteAppearance, feedback?: string) => {
    const path = 'site_settings/portal_appearance';
    const cleanSections = (
      stateToSave.sections && stateToSave.sections.length > 0
        ? stateToSave.sections
        : DEFAULT_SITE_APPEARANCE.sections
    ).slice(0, 15);

    const resolvedVis = resolvePortalVisibility(stateToSave);
    const cleanVisibility: Record<string, boolean> = {};
    (Object.keys(DEFAULT_PORTAL_VISIBILITY) as PortalVisibilityKey[]).forEach((k) => {
      cleanVisibility[k] = Boolean(resolvedVis[k]);
    });

    const resolvedCopy = resolvePortalCopy(stateToSave);
    const cleanCopy: Record<string, string> = {};
    (Object.keys(DEFAULT_PORTAL_COPY) as PortalCopyKey[]).forEach((k) => {
      const raw = stateToSave.copy?.[k];
      const finalVal =
        typeof raw === 'string' && raw.trim() ? raw.trim() : resolvedCopy[k];
      cleanCopy[k] = finalVal.slice(0, 400);
    });

    await setDoc(doc(db, 'site_settings', 'portal_appearance'), {
      brandName: (stateToSave.brandName.trim() || DEFAULT_SITE_APPEARANCE.brandName).slice(0, 80),
      heroTitle: (stateToSave.heroTitle.trim() || DEFAULT_SITE_APPEARANCE.heroTitle).slice(0, 160),
      heroSubtitle: (stateToSave.heroSubtitle || '').trim().slice(0, 500),
      primaryColor: stateToSave.primaryColor || DEFAULT_SITE_APPEARANCE.primaryColor,
      accentColor: stateToSave.accentColor || DEFAULT_SITE_APPEARANCE.accentColor,
      canvasColor: stateToSave.canvasColor || DEFAULT_SITE_APPEARANCE.canvasColor,
      iconStyle: stateToSave.iconStyle,
      cardRadius: stateToSave.cardRadius,
      spacingScale: stateToSave.spacingScale,
      heroTextSize: stateToSave.heroTextSize,
      showHeroImage: Boolean(stateToSave.showHeroImage),
      heroImageUrl: (stateToSave.heroImageUrl || '').slice(0, 345000),
      showSummaryImage: Boolean(stateToSave.showSummaryImage),
      summaryImageUrl: (stateToSave.summaryImageUrl || '').slice(0, 345000),
      showAccomplishImage: Boolean(stateToSave.showAccomplishImage),
      accomplishImageUrl: (stateToSave.accomplishImageUrl || '').slice(0, 345000),
      showTeacherCard: Boolean(stateToSave.showTeacherCard),
      teacherName: (stateToSave.teacherName || '').trim().slice(0, 120),
      teacherTitle: (stateToSave.teacherTitle || '').trim().slice(0, 120),
      teacherPhotoUrl: (stateToSave.teacherPhotoUrl || '').slice(0, 195000),
      sections: cleanSections,
      visibility: cleanVisibility,
      copy: cleanCopy,
      socialLinks: normalizeSocialLinks(stateToSave.socialLinks),
      layoutRevision: PORTAL_LAYOUT_REVISION,
      updatedBy: ownerId,
      updatedAt: serverTimestamp(),
    });
    if (feedback) setQuickFeedback(feedback);
  };

  const handleSave = async () => {
    setSaving(true);
    setUploadError(null);
    const path = 'site_settings/portal_appearance';
    try {
      await persistAppearanceState(draft, 'تم حفظ ونشر جميع التعديلات على الشاشة الرئيسية فوراً.');
      setSavedNotice(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    } finally {
      setSaving(false);
    }
  };

  const instantToggleSection = async (index: number) => {
    const targetSec = draft.sections[index];
    if (!targetSec) return;
    const nextVisible = !targetSec.visible;
    const nextSections = draft.sections.map((sec, i) =>
      i === index ? { ...sec, visible: nextVisible } : sec
    );
    const nextDraft: SiteAppearance = { ...draft, sections: nextSections };
    setDraft(nextDraft);
    setQuickSavingId(targetSec.id);
    setUploadError(null);
    try {
      await persistAppearanceState(
        nextDraft,
        nextVisible
          ? `تم إظهار «${targetSec.label}» في الشاشة الرئيسية.`
          : `تم إخفاء «${targetSec.label}» من الشاشة الرئيسية تماماً.`
      );
      setSavedNotice(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'site_settings/portal_appearance');
    } finally {
      setQuickSavingId(null);
    }
  };

  const instantToggleTeacherCard = async () => {
    const nextVal = !draft.showTeacherCard;
    const nextDraft: SiteAppearance = { ...draft, showTeacherCard: nextVal };
    setDraft(nextDraft);
    setQuickSavingId('teacher_card');
    setUploadError(null);
    try {
      await persistAppearanceState(
        nextDraft,
        nextVal
          ? 'تم إظهار بطاقة المعلم المشرف في الواجهة الرئيسية فوراً.'
          : 'تم إخفاء بطاقة المعلم المشرف من الواجهة الرئيسية.'
      );
      setSavedNotice(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'site_settings/portal_appearance');
    } finally {
      setQuickSavingId(null);
    }
  };

  const applyOrganizedMinimalPreset = async () => {
    const keepVisibleIds = new Set([
      'teachers',
      'honors',
      'subject_tabs',
      'announcements',
      'why_academy',
    ]);
    const nextSections = draft.sections.map((sec) => ({
      ...sec,
      visible: keepVisibleIds.has(sec.id),
    }));
    const nextDraft: SiteAppearance = {
      ...draft,
      sections: nextSections,
      visibility: {
        ...resolvePortalVisibility(draft),
        heroSecondaryCta: false,
      },
    };
    setDraft(nextDraft);
    setQuickSavingId('preset_clean');
    setUploadError(null);
    try {
      await persistAppearanceState(
        nextDraft,
        'تم تفعيل الترتيب المنظم: معلمو السنتر ثم الأوائل ثم المواد ثم حاجات تهمك، مع إخفاء الأقسام المكررة.'
      );
      setSavedNotice(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'site_settings/portal_appearance');
    } finally {
      setQuickSavingId(null);
    }
  };

  const restoreDefaults = () => {
    setSavedNotice(false);
    setQuickFeedback(null);
    setUploadError(null);
    setDraft({
      ...DEFAULT_SITE_APPEARANCE,
      visibility: { ...DEFAULT_PORTAL_VISIBILITY },
      copy: { ...DEFAULT_PORTAL_COPY },
    });
  };

  const previewRadiusClass =
    draft.cardRadius === 'sharp'
      ? 'rounded-sm'
      : draft.cardRadius === 'soft'
      ? 'rounded-3xl'
      : 'rounded-xl';

  return (
    <div className="space-y-6">
      {/* Header + Save Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-[#E5E0D5] rounded-xl p-6">
        <div>
          <p className="text-xs font-medium text-[#8A641E] mb-1">
            استوديو التصميم المرئي بدون أكواد
          </p>
          <h2 className="font-display text-2xl font-bold text-[#0F1E2E]">
            التحكم في شكل ومظهر بوابة نيو أكاديمي
          </h2>
          <p className="text-sm text-[#4A5568] mt-1">
            غيّر الألوان، شكل الأيقونات، أحجام الأقسام، ترتيبها على الشاشة، وأضف صورتك الشخصية أو صور البوابة بدون كتابة أي كود.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={restoreDefaults}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#FAF8F5] border border-[#D8D1C4] text-[#334155] text-xs font-semibold rounded-lg hover:bg-[#F3F0EA] cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>استعادة الافتراضي</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F1E2E] text-white text-xs font-semibold rounded-lg hover:bg-[#1A2F45] disabled:opacity-50 cursor-pointer"
          >
            {savedNotice ? <Check className="w-4 h-4 text-[#D4A94E]" /> : <Save className="w-4 h-4" />}
            <span>{saving ? 'جاري النشر...' : savedNotice ? 'تم نشر الشكل الجديد' : 'حفظ ونشر للطلاب'}</span>
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
          {uploadError}
        </div>
      )}

      {quickFeedback && (
        <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#0D6E52] flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{quickFeedback}</span>
          </span>
          <button
            type="button"
            onClick={() => setQuickFeedback(null)}
            className="text-[#0B3B32] cursor-pointer text-[11px] underline"
          >
            إخفاء الرسالة
          </button>
        </div>
      )}

      {/* Instant 1-Click Section Show / Hide Panel for General Admin */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-[#E5E0D5]">
          <div>
            <p className="text-xs font-semibold text-[#8A641E] mb-0.5">
              إخفاء وإظهار فوري بضغطة زر
            </p>
            <h3 className="font-display text-lg font-bold text-[#0F1E2E]">
              التحكم السريع في أقسام الشاشة الرئيسية
            </h3>
            <p className="text-xs text-[#64748B]">
              اضغط على أي قسم لإخفائه تماماً من الشاشة الرئيسية أو إعادته فوراً دون أي خطوات إضافية.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void applyOrganizedMinimalPreset()}
            disabled={quickSavingId === 'preset_clean'}
            className="px-4 py-2 bg-[#FAF8F5] border border-[#D8D1C4] text-xs font-bold text-[#0B3B32] rounded-lg hover:bg-[#F3F0EA] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {quickSavingId === 'preset_clean'
              ? 'جاري التطبيق...'
              : 'الوضع المنظم (إخفاء الأقسام العامة خارج المواد)'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {/* Instant 1-Click Toggle for Supervisor Card in Hero */}
          <button
            type="button"
            disabled={quickSavingId === 'teacher_card'}
            onClick={() => void instantToggleTeacherCard()}
            className={`p-3.5 rounded-xl border text-right flex items-center justify-between gap-3 transition-colors cursor-pointer disabled:opacity-60 ${
              draft.showTeacherCard
                ? 'bg-[#FAF5EB] border-[#9E7221]/60 hover:border-[#9E7221]'
                : 'bg-[#F8FAFC] border-dashed border-[#CBD5E1] opacity-85 hover:opacity-100'
            }`}
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#0F1E2E] truncate">
                بطاقة المعلم المشرف ({draft.teacherName || 'أ. محمد صبحي'})
              </p>
              <p
                className={`text-[11px] font-semibold mt-0.5 ${
                  draft.showTeacherCard ? 'text-[#8A641E]' : 'text-[#64748B]'
                }`}
              >
                {quickSavingId === 'teacher_card'
                  ? 'جاري التحديث...'
                  : draft.showTeacherCard
                  ? 'ظاهرة بالواجهة · اضغط للإخفاء'
                  : 'مخفية من الواجهة · اضغط للإظهار'}
              </p>
            </div>
            <span
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 inline-flex items-center gap-1 ${
                draft.showTeacherCard
                  ? 'bg-[#9E7221] text-white'
                  : 'bg-white border border-[#CBD5E1] text-[#64748B]'
              }`}
            >
              {draft.showTeacherCard ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}
              <span>{draft.showTeacherCard ? 'ظاهرة' : 'مخفية'}</span>
            </span>
          </button>

          {draft.sections.map((sec, idx) => {
            const busy = quickSavingId === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                disabled={busy}
                onClick={() => void instantToggleSection(idx)}
                className={`p-3.5 rounded-xl border text-right flex items-center justify-between gap-3 transition-colors cursor-pointer disabled:opacity-60 ${
                  sec.visible
                    ? 'bg-[#FAF8F5] border-[#0B3B32]/30 hover:border-[#0B3B32]'
                    : 'bg-[#F8FAFC] border-dashed border-[#CBD5E1] opacity-80 hover:opacity-100'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F1E2E] truncate">{sec.label}</p>
                  <p
                    className={`text-[11px] font-semibold mt-0.5 ${
                      sec.visible ? 'text-[#0D6E52]' : 'text-[#64748B]'
                    }`}
                  >
                    {busy
                      ? 'جاري التحديث...'
                      : sec.visible
                      ? 'ظاهر في الشاشة الرئيسية · اضغط للإخفاء'
                      : 'مخفي تماماً · اضغط للإظهار'}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 inline-flex items-center gap-1 ${
                    sec.visible
                      ? 'bg-[#0B3B32] text-white'
                      : 'bg-white border border-[#CBD5E1] text-[#64748B]'
                  }`}
                >
                  {sec.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{sec.visible ? 'ظاهر' : 'مخفي'}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Mini Preview Strip */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between text-xs text-[#64748B]">
          <span className="font-semibold text-[#0F1E2E] inline-flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#9E7221]" />
            <span>معاينة فورية لشكل البوابة</span>
          </span>
          <span>اضغط "حفظ ونشر للطلاب" لتطبيق التعديلات على الموقع مباشرة</span>
        </div>

        <div
          className={`border border-[#E5E0D5] p-5 transition-all ${previewRadiusClass}`}
          style={{ backgroundColor: draft.canvasColor }}
        >
          <div
            className={`bg-white border border-[#E5E0D5] p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${previewRadiusClass}`}
          >
            <div className="space-y-1.5 flex-1">
              <div className="flex items-center gap-2">
                <span
                  className="font-display font-bold text-sm"
                  style={{ color: draft.primaryColor }}
                >
                  {draft.brandName || 'نيو أكاديمي'}
                </span>
                {draft.showTeacherCard && draft.teacherName && (
                  <span className="text-xs text-[#64748B]">
                    · {draft.teacherName}
                  </span>
                )}
              </div>
              <p
                className={`font-display font-bold leading-snug ${
                  draft.heroTextSize === 'xlarge'
                    ? 'text-xl'
                    : draft.heroTextSize === 'medium'
                    ? 'text-base'
                    : 'text-lg'
                }`}
                style={{ color: draft.primaryColor }}
              >
                {draft.heroTitle}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span
                  className={`inline-block px-3 py-1 text-[11px] font-semibold text-white ${previewRadiusClass}`}
                  style={{ backgroundColor: draft.primaryColor }}
                >
                  زر رئيسي
                </span>
                <span
                  className={`inline-block px-3 py-1 text-[11px] font-semibold text-white ${previewRadiusClass}`}
                  style={{ backgroundColor: draft.accentColor }}
                >
                  تمييز ذهبي
                </span>
              </div>
            </div>

            {draft.showTeacherCard && (
              <div
                className={`flex items-center gap-2.5 px-3 py-2 bg-[#FAF8F5] border border-[#E5E0D5] ${previewRadiusClass}`}
              >
                {draft.teacherPhotoUrl ? (
                  <img
                    src={draft.teacherPhotoUrl}
                    alt={draft.teacherName || 'صورة المعلم'}
                    referrerPolicy="no-referrer"
                    className={`w-10 h-10 object-cover ${
                      draft.iconStyle === 'circle' ? 'rounded-full' : 'rounded-lg'
                    }`}
                  />
                ) : (
                  <div
                    className={`w-10 h-10 flex items-center justify-center text-white ${
                      draft.iconStyle === 'circle' ? 'rounded-full' : 'rounded-lg'
                    }`}
                    style={{ backgroundColor: draft.primaryColor }}
                  >
                    <UserCircle2 className="w-5 h-5" />
                  </div>
                )}
                <div className="text-xs">
                  <p className="font-bold" style={{ color: draft.primaryColor }}>
                    {draft.teacherName || 'المعلم'}
                  </p>
                  <p className="text-[11px] text-[#64748B]">{draft.teacherTitle}</p>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              {[Award, Calendar, BookOpen].map((Icon, i) => (
                <div
                  key={i}
                  className={`w-9 h-9 flex items-center justify-center ${
                    draft.iconStyle === 'circle'
                      ? 'rounded-full'
                      : draft.iconStyle === 'soft_square'
                      ? 'rounded-lg'
                      : draft.iconStyle === 'outlined'
                      ? 'rounded-lg border'
                      : 'rounded-none'
                  }`}
                  style={{
                    backgroundColor:
                      draft.iconStyle === 'outlined' || draft.iconStyle === 'minimal'
                        ? 'transparent'
                        : `${draft.accentColor}1A`,
                    borderColor: draft.iconStyle === 'outlined' ? draft.accentColor : 'transparent',
                    color: draft.accentColor,
                  }}
                >
                  <Icon className="w-4 h-4" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Centre social links */}
        <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-[#0F1E2E]">
            <Sparkles className="w-5 h-5 text-[#9E7221]" />
            <h3 className="font-display text-lg font-bold">روابط التواصل الاجتماعي للسنتر</h3>
          </div>
          <p className="text-[11px] text-[#64748B] leading-relaxed">
            تُعرض هذه الروابط في تذييل الصفحة الرئيسية. اترك أي حقل فارغاً لإخفاء أيقونته.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {SOCIAL_LINK_PLATFORMS.map((platform) => (
              <div key={platform.key}>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  {platform.label}
                </label>
                <input
                  type="url"
                  dir="ltr"
                  placeholder={platform.placeholder}
                  maxLength={300}
                  value={draft.socialLinks?.[platform.key] || ''}
                  onChange={(e) => updateSocialLink(platform.key, e.target.value)}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>
            ))}
          </div>
        </div>

      {/* Main Customizer Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Colors, Icons, Sizing, Texts */}
        <div className="lg:col-span-6 space-y-6">
          {/* 1. Colors & Presets */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#0F1E2E]">
              <Palette className="w-5 h-5 text-[#9E7221]" />
              <h3 className="font-display text-lg font-bold">الألوان والثيم العام</h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {COLOR_PRESETS.map((preset) => {
                const active =
                  draft.primaryColor.toLowerCase() === preset.primaryColor.toLowerCase() &&
                  draft.accentColor.toLowerCase() === preset.accentColor.toLowerCase();
                return (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => {
                      setSavedNotice(false);
                      setDraft((prev) => ({
                        ...prev,
                        primaryColor: preset.primaryColor,
                        accentColor: preset.accentColor,
                        canvasColor: preset.canvasColor,
                      }));
                    }}
                    className={`p-3 rounded-lg border text-right cursor-pointer transition-colors ${
                      active
                        ? 'border-[#0F1E2E] bg-[#FAF8F5]'
                        : 'border-[#E5E0D5] hover:border-[#C7BFA9]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-2">
                      <span
                        className="w-4 h-4 rounded-full border border-black/10"
                        style={{ backgroundColor: preset.primaryColor }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-black/10"
                        style={{ backgroundColor: preset.accentColor }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-black/10"
                        style={{ backgroundColor: preset.canvasColor }}
                      />
                    </div>
                    <p className="text-xs font-semibold text-[#0F1E2E]">{preset.name}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#E5E0D5]">
              <div>
                <label className="block text-[11px] font-semibold text-[#4A5568] mb-1">
                  اللون الرئيسي
                </label>
                <div className="flex items-center gap-2 p-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg">
                  <input
                    type="color"
                    value={draft.primaryColor}
                    onChange={(e) => updateField('primaryColor', e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <span className="font-mono text-[11px] text-[#334155]">
                    {draft.primaryColor}
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4A5568] mb-1">
                  اللون الثانوي
                </label>
                <div className="flex items-center gap-2 p-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg">
                  <input
                    type="color"
                    value={draft.accentColor}
                    onChange={(e) => updateField('accentColor', e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <span className="font-mono text-[11px] text-[#334155]">
                    {draft.accentColor}
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4A5568] mb-1">
                  خلفية الصفحة
                </label>
                <div className="flex items-center gap-2 p-1.5 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg">
                  <input
                    type="color"
                    value={draft.canvasColor}
                    onChange={(e) => updateField('canvasColor', e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <span className="font-mono text-[11px] text-[#334155]">
                    {draft.canvasColor}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 2. Icons, Corners & Text Sizing */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-5">
            <div className="flex items-center gap-2 text-[#0F1E2E]">
              <Type className="w-5 h-5 text-[#9E7221]" />
              <h3 className="font-display text-lg font-bold">
                شكل الأيقونات والحواف والمقاسات
              </h3>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-2">
                نمط الأيقونات
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'soft_square', label: 'مربع ناعم' },
                    { id: 'circle', label: 'دائري' },
                    { id: 'outlined', label: 'بإطار محدد' },
                    { id: 'minimal', label: 'بسيط بدون خلفية' },
                  ] as { id: IconFrameStyle; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateField('iconStyle', opt.id)}
                    className={`py-2 px-2.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                      draft.iconStyle === opt.id
                        ? 'bg-[#0F1E2E] text-white border-[#0F1E2E]'
                        : 'bg-[#FAF8F5] text-[#334155] border-[#E5E0D5]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-2">
                  استدارة الكروت
                </label>
                <select
                  value={draft.cardRadius}
                  onChange={(e) => updateField('cardRadius', e.target.value as CardRadiusStyle)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
                >
                  <option value="sharp">حواف حادة رسمية</option>
                  <option value="rounded">حواف معتدلة (افتراضي)</option>
                  <option value="soft">حواف دائرية ناعمة</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-2">
                  حجم العنوان الرئيسي
                </label>
                <select
                  value={draft.heroTextSize}
                  onChange={(e) => updateField('heroTextSize', e.target.value as HeroTextSize)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
                >
                  <option value="medium">متوسط</option>
                  <option value="large">كبير (افتراضي)</option>
                  <option value="xlarge">ضخم وبارز</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-2">
                  تباعد العناصر
                </label>
                <select
                  value={draft.spacingScale}
                  onChange={(e) => updateField('spacingScale', e.target.value as SpacingScale)}
                  className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs font-semibold"
                >
                  <option value="compact">مضغوط (مساحات أقل)</option>
                  <option value="normal">متوازن (افتراضي)</option>
                  <option value="relaxed">مريح وواسع</option>
                </select>
              </div>
            </div>

            {/* Editable Hero Text */}
            <div className="space-y-3 pt-3 border-t border-[#E5E0D5]">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  اسم السنتر / البوابة في الشريط العلوي
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={draft.brandName}
                  onChange={(e) => updateField('brandName', e.target.value)}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  العنوان الرئيسي في الواجهة
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={draft.heroTitle}
                  onChange={(e) => updateField('heroTitle', e.target.value)}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  النص الترحيبي أسفل العنوان
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={draft.heroSubtitle || ''}
                  onChange={(e) => updateField('heroSubtitle', e.target.value)}
                  className="w-full px-3.5 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Reorder & Resize Sections + Teacher Photo & Images */}
        <div className="lg:col-span-6 space-y-6">
          {/* 3. Move, Reorder, Resize, Show/Hide Sections */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#0F1E2E]">
                <Layers className="w-5 h-5 text-[#9E7221]" />
                <h3 className="font-display text-lg font-bold">
                  ترتيب وأحجام أقسام البوابة
                </h3>
              </div>
              <span className="text-[11px] text-[#64748B]">اسحب للترتيب أو استخدم الأسهم</span>
            </div>

            <div className="space-y-2.5">
              {draft.sections.map((sec, idx) => (
                <div
                  key={sec.id}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropSection(idx)}
                  className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    sec.visible
                      ? 'bg-[#FAF8F5] border-[#E5E0D5]'
                      : 'bg-[#F8FAFC] border-dashed border-[#CBD5E1] opacity-70'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <GripVertical className="w-4 h-4 text-[#94A3B8] cursor-grab shrink-0" />
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-[#0F1E2E]">{sec.label}</span>
                      <span className="text-[11px] text-[#64748B]">
                        الترتيب: #{idx + 1}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={sec.size}
                      onChange={(e) =>
                        updateSection(idx, { size: e.target.value as SectionSize })
                      }
                      aria-label={`حجم قسم ${sec.label}`}
                      className="px-2.5 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-semibold"
                    >
                      <option value="compact">حجم صغير</option>
                      <option value="normal">حجم متوسط</option>
                      <option value="large">حجم كبير</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => updateSection(idx, { visible: !sec.visible })}
                      title={sec.visible ? 'إخفاء القسم' : 'إظهار القسم'}
                      className={`p-1.5 rounded-lg border cursor-pointer ${
                        sec.visible
                          ? 'bg-white border-[#D8D1C4] text-[#0D6E52]'
                          : 'bg-white border-[#D8D1C4] text-[#64748B]'
                      }`}
                    >
                      {sec.visible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => moveSection(idx, -1)}
                      disabled={idx === 0}
                      title="نقل لأعلى"
                      className="p-1.5 bg-white border border-[#D8D1C4] rounded-lg text-[#334155] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => moveSection(idx, 1)}
                      disabled={idx === draft.sections.length - 1}
                      title="نقل لأسفل"
                      className="p-1.5 bg-white border border-[#D8D1C4] rounded-lg text-[#334155] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 4. Teacher Photo & Portal Images */}
          <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-5">
            <div className="flex items-center gap-2 text-[#0F1E2E]">
              <ImageIcon className="w-5 h-5 text-[#9E7221]" />
              <h3 className="font-display text-lg font-bold">
                الصور وصورة المعلم الشخصية
              </h3>
            </div>

            {/* Teacher Profile Card Control */}
            <div className="p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0F1E2E]">
                  بطاقة وصورة المعلم في الواجهة
                </span>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.showTeacherCard}
                    onChange={(e) => updateField('showTeacherCard', e.target.checked)}
                    className="accent-[#9E7221] w-4 h-4"
                  />
                  <span>{draft.showTeacherCard ? 'ظاهرة' : 'مخفية'}</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  maxLength={120}
                  value={draft.teacherName || ''}
                  onChange={(e) => updateField('teacherName', e.target.value)}
                  placeholder="اسم المعلم (مثال: أ. محمد صبحي)"
                  className="px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={draft.teacherTitle || ''}
                  onChange={(e) => updateField('teacherTitle', e.target.value)}
                  placeholder="المسمى (مثال: مدرس أول الفيزياء)"
                  className="px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {draft.teacherPhotoUrl && (
                  <img
                    src={draft.teacherPhotoUrl}
                    alt="صورة المعلم"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-lg object-cover border border-[#D8D1C4]"
                  />
                )}
                <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#D8D1C4] rounded-lg text-xs font-semibold text-[#0F1E2E] cursor-pointer hover:bg-[#F3F0EA]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>رفع صورة المعلم</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      handleImageUpload(e.target.files?.[0], 'teacherPhotoUrl', 'showTeacherCard')
                    }
                  />
                </label>
                {draft.teacherPhotoUrl && (
                  <button
                    type="button"
                    onClick={() => updateField('teacherPhotoUrl', '')}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>إزالة الصورة</span>
                  </button>
                )}
              </div>
            </div>

            {/* Hero & Accomplishments Images */}
            {(
              [
                {
                  title: 'صورة الواجهة الرئيسية (البانر)',
                  showKey: 'showHeroImage' as const,
                  urlKey: 'heroImageUrl' as const,
                  defaultUrl: DEFAULT_HERO_IMAGE,
                },
                {
                  title: 'صورة قسم ما أنجزناه',
                  showKey: 'showAccomplishImage' as const,
                  urlKey: 'accomplishImageUrl' as const,
                  defaultUrl: DEFAULT_ACCOMPLISH_IMAGE,
                },
              ] as const
            ).map((item) => {
              const isVisible = draft[item.showKey];
              const currentUrl = draft[item.urlKey] || '';
              return (
                <div
                  key={item.urlKey}
                  className="p-4 bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#0F1E2E]">{item.title}</span>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isVisible}
                        onChange={(e) => updateField(item.showKey, e.target.checked)}
                        className="accent-[#9E7221] w-4 h-4"
                      />
                      <span>{isVisible ? 'إظهار الصورة' : 'إخفاء الصورة'}</span>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {currentUrl && isVisible && (
                      <img
                        src={currentUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-16 h-11 rounded object-cover border border-[#D8D1C4]"
                      />
                    )}
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#D8D1C4] rounded-lg text-xs font-semibold text-[#0F1E2E] cursor-pointer hover:bg-[#F3F0EA]">
                      <Upload className="w-3.5 h-3.5" />
                      <span>تغيير بصورة من جهازك</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleImageUpload(e.target.files?.[0], item.urlKey, item.showKey)
                        }
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => updateField(item.urlKey, item.defaultUrl)}
                      className="px-2.5 py-1.5 text-xs text-[#4A5568] hover:underline cursor-pointer"
                    >
                      الصورة الافتراضية
                    </button>

                    <button
                      type="button"
                      onClick={() => updateField(item.showKey, false)}
                      className="px-2.5 py-1.5 text-xs text-[#B91C1C] hover:underline cursor-pointer"
                    >
                      شيل الصورة
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 5. Granular Element & Icon Visibility Control (إظهار / إخفاء كل أيقونة وعنصر) */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5E0D5]">
          <div className="flex items-center gap-2 text-[#0F1E2E]">
            <Eye className="w-5 h-5 text-[#9E7221]" />
            <div>
              <h3 className="font-display text-lg font-bold">
                التحكم في إظهار وإخفاء كل أيقونة وعنصر على الشاشة
              </h3>
              <p className="text-xs text-[#64748B]">
                أوقف أي عنصر أو زر أو بطاقة أو تبويب فرعي لتختفي فوراً من شاشة الطالب وولي الأمر.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {(
            [
              {
                groupTitle: 'الشريط العلوي والواجهة الرئيسية',
                items: [
                  { key: 'splashIntro' as PortalVisibilityKey, label: 'شاشة البداية المتحركة عند الفتح' },
                  { key: 'navbarLinks' as PortalVisibilityKey, label: 'روابط التنقل في الشريط العلوي' },
                  { key: 'heroKicker' as PortalVisibilityKey, label: 'الشارة العلوية فوق العنوان' },
                  { key: 'heroSubtitle' as PortalVisibilityKey, label: 'النص التعريفي أسفل العنوان' },
                  { key: 'heroPrimaryCta' as PortalVisibilityKey, label: 'زر تصفح المواد والخطط' },
                  { key: 'heroSecondaryCta' as PortalVisibilityKey, label: 'زر كلم الدعم / تواصل معنا' },
                  { key: 'heroVisualBadge' as PortalVisibilityKey, label: 'شريط الوصف فوق صورة الواجهة' },
                  { key: 'supportFloatingBtn' as PortalVisibilityKey, label: 'أيقونة رسالة «كلم الدعم» السريعة' },
                ],
              },
              {
                groupTitle: 'داخل تبويبات المواد (الرياضيات / العلوم...)',
                items: [
                  { key: 'subjectTabsTeachers' as PortalVisibilityKey, label: 'قسم مين المدرسين للمادة' },
                  { key: 'subjectTabsPlans' as PortalVisibilityKey, label: 'أوائل الخطط التي سنمشي بها' },
                  { key: 'subjectTabsSchedules' as PortalVisibilityKey, label: 'مواعيد الحصص للمادة' },
                  { key: 'subjectTabsSummaries' as PortalVisibilityKey, label: 'ملخصات المعلم اليدوية' },
                  { key: 'subjectTabsExams' as PortalVisibilityKey, label: 'قسم الامتحان الشامل داخل التاب' },
                  { key: 'subjectTabsHonors' as PortalVisibilityKey, label: 'أوائل الطلاب داخل المادة' },
                ],
              },
              {
                groupTitle: 'المعلمون والأوائل وبوابة التسجيل',
                items: [
                  { key: 'teachersHeader' as PortalVisibilityKey, label: 'عنوان قسم هيئة التدريس' },
                  { key: 'teacherCardBio' as PortalVisibilityKey, label: 'النبذة المختصرة على كارت المعلم' },
                  { key: 'teacherCardButtons' as PortalVisibilityKey, label: 'أزرار التفاعل على كارت المعلم' },
                  { key: 'whyAcademyCards' as PortalVisibilityKey, label: 'الـ 5 بطاقات المميزة في «ليه تنضم لينا؟»' },
                  { key: 'honorsHeader' as PortalVisibilityKey, label: 'عنوان قسم أوائل الطلاب' },
                  { key: 'honorsTierStrip' as PortalVisibilityKey, label: 'شريط الفئات (ماسي / ذهبي / فضي)' },
                  { key: 'roleGatewayCards' as PortalVisibilityKey, label: 'بوابة التسجيل (طالب / ولي أمر — اختياري)' },
                ],
              },
              {
                groupTitle: 'تفاصيل المتابعة والتذييل',
                items: [
                  { key: 'studentWorkspaceSchedules' as PortalVisibilityKey, label: 'مواعيد الحصص داخل المتابعة' },
                  { key: 'studentWorkspaceMetrics' as PortalVisibilityKey, label: 'تقييم الطالب والنسبة %' },
                  { key: 'studentWorkspaceAlerts' as PortalVisibilityKey, label: 'التنبيهات (إظهار أو إخفاء)' },
                  { key: 'studentWorkspaceSummaries' as PortalVisibilityKey, label: 'ملخصات الدروس داخل المتابعة' },
                  { key: 'footerSection' as PortalVisibilityKey, label: 'شريط التذييل أسفل الموقع' },
                ],
              },
            ] as const
          ).map((group) => {
            const vis = resolvePortalVisibility(draft);
            return (
              <div
                key={group.groupTitle}
                className="bg-[#FAF8F5] border border-[#E5E0D5] rounded-xl p-4 space-y-2.5"
              >
                <p className="text-xs font-bold text-[#8A641E] pb-2 border-b border-[#E5E0D5]">
                  {group.groupTitle}
                </p>
                <div className="space-y-2">
                  {group.items.map((item) => {
                    const checked = vis[item.key];
                    return (
                      <label
                        key={item.key}
                        className="flex items-center justify-between gap-2 text-xs text-[#0F1E2E] cursor-pointer py-1"
                      >
                        <span className={checked ? 'font-medium' : 'text-[#94A3B8] line-through'}>
                          {item.label}
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => updateVisibility(item.key, e.target.checked)}
                          className="accent-[#0B3B32] w-4 h-4 shrink-0 cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 6. Full Inline Copy Editor (تعديل كل النصوص والعناوين والأزرار) */}
      <div className="bg-white border border-[#E5E0D5] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#E5E0D5]">
          <div className="flex items-center gap-2 text-[#0F1E2E]">
            <Type className="w-5 h-5 text-[#9E7221]" />
            <div>
              <h3 className="font-display text-lg font-bold">
                تعديل جميع النصوص والعناوين والأزرار في الموقع
              </h3>
              <p className="text-xs text-[#64748B]">
                عدّل أي سطر مكتوب أو عنوان قسم أو نص زر عبر التبويبات التالية، ثم اضغط «حفظ ونشر للطلاب».
              </p>
            </div>
          </div>
        </div>

        {/* Copy Groups Selector Tabs */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'hero', label: 'الواجهة والشريط العلوي' },
              { id: 'tabs_exams_support', label: 'المواد، الامتحان الشامل، الفورم، الدعم' },
              { id: 'teachers_role', label: 'المعلمون وبوابة الدور' },
              { id: 'why', label: 'قسم ليه تنضم لينا؟ (1–5)' },
              { id: 'honors_workspace', label: 'لوحة الشرف والتذييل' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setOpenCopyGroup(openCopyGroup === tab.id ? null : tab.id)}
              className={`px-3.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                openCopyGroup === tab.id
                  ? 'bg-[#0B3B32] text-white border-[#0B3B32]'
                  : 'bg-[#FAF8F5] text-[#0F1E2E] border-[#D8D1C4] hover:border-[#0B3B32]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {openCopyGroup && (() => {
          const copyMap = resolvePortalCopy(draft);
          const groupFields: Record<
            string,
            { key: PortalCopyKey; label: string; multiline?: boolean }[]
          > = {
            hero: [
              { key: 'splashTagline', label: 'جملة شاشة البداية المتحركة' },
              { key: 'navTeachers', label: 'رابط الشريط العلوي (المعلمون)' },
              { key: 'navHonors', label: 'رابط الشريط العلوي (الأوائل)' },
              { key: 'navSubjects', label: 'رابط الشريط العلوي (المواد)' },
              { key: 'navAnnouncements', label: 'رابط الشريط العلوي (حاجات تهمك)' },
              { key: 'navSupport', label: 'رابط الشريط العلوي (كلم الدعم)' },
              { key: 'heroKicker', label: 'السطر الصغير فوق العنوان الرئيسي' },
              { key: 'heroPrimaryCta', label: 'نص الزر الرئيسي في الواجهة' },
              { key: 'heroSecondaryCta', label: 'نص الزر الثانوي في الواجهة' },
              { key: 'heroVisualKicker', label: 'النص الصغير أعلى بطاقة الصورة' },
              { key: 'heroVisualTitle', label: 'النص العريض أسفل بطاقة الصورة' },
            ],
            tabs_exams_support: [
              { key: 'announcementsKicker', label: 'سطر التقديم لقسم حاجات تهمك' },
              { key: 'announcementsTitle', label: 'عنوان قسم حاجات تهمك' },
              { key: 'announcementsHint', label: 'التوضيح أسفل قسم حاجات تهمك' },
              { key: 'subjectTabsKicker', label: 'سطر التقديم لقسم المواد' },
              { key: 'subjectTabsTitle', label: 'عنوان قسم المواد الدراسية' },
              { key: 'subjectTabsHint', label: 'التوضيح أسفل عنوان المواد' },
              { key: 'examsKicker', label: 'سطر التقديم لقسم الامتحان الشامل' },
              { key: 'examsTitle', label: 'عنوان قسم الامتحانات الشاملة' },
              { key: 'examsHint', label: 'التوضيح أسفل قسم الامتحانات الشاملة' },
              { key: 'surveysKicker', label: 'سطر التقديم لقسم الفورم والاستطلاعات' },
              { key: 'surveysTitle', label: 'عنوان قسم الفورم التفاعلي' },
              { key: 'surveysHint', label: 'التوضيح أسفل عنوان الفورم' },
              { key: 'supportKicker', label: 'سطر التقديم لقسم الدعم' },
              { key: 'supportTitle', label: 'عنوان قسم «كلم الدعم / تواصل معنا»' },
              { key: 'supportHint', label: 'التوضيح أسفل قسم الدعم' },
              { key: 'supportBtnLabel', label: 'نص زر علامة الرسالة العائم' },
            ],
            teachers_role: [
              { key: 'teachersKicker', label: 'سطر التقديم لقسم المعلمين' },
              { key: 'teachersTitle', label: 'العنوان الرئيسي لقسم المعلمين' },
              { key: 'teachersHint', label: 'التوضيح أسفل عنوان المعلمين' },
              { key: 'teacherViewBtn', label: 'نص زر عرض نبذة المعلم' },
              { key: 'teacherEnrollBtn', label: 'نص زر مراسلة بخصوص المادة' },
              { key: 'roleGatewayKicker', label: 'سطر التقديم فوق أيقونتي الطالب / ولي الأمر' },
              { key: 'roleGatewayTitle', label: 'عنوان بوابة اختيار الدور' },
              { key: 'roleGatewayHint', label: 'سطر التوضيح أسفل عنوان اختيار الدور' },
              { key: 'studentRoleTitle', label: 'عنوان بطاقة الطالب' },
              { key: 'studentRoleDesc', label: 'وصف بطاقة الطالب', multiline: true },
              { key: 'parentRoleTitle', label: 'عنوان بطاقة ولي الأمر' },
              { key: 'parentRoleDesc', label: 'وصف بطاقة ولي الأمر', multiline: true },
            ],
            why: [
              { key: 'whyKicker', label: 'سطر التقديم لقسم ليه تنضم لينا' },
              { key: 'whyTitle', label: 'عنوان قسم ليه تنضم لينا' },
              { key: 'whyHint', label: 'السطر التوضيحي للقسم' },
              { key: 'why1Title', label: 'عنوان الميزة 01' },
              { key: 'why1Desc', label: 'وصف الميزة 01', multiline: true },
              { key: 'why2Title', label: 'عنوان الميزة 02' },
              { key: 'why2Desc', label: 'وصف الميزة 02', multiline: true },
              { key: 'why3Title', label: 'عنوان الميزة 03' },
              { key: 'why3Desc', label: 'وصف الميزة 03', multiline: true },
              { key: 'why4Title', label: 'عنوان الميزة 04' },
              { key: 'why4Desc', label: 'وصف الميزة 04', multiline: true },
              { key: 'why5Title', label: 'عنوان الميزة 05' },
              { key: 'why5Desc', label: 'وصف الميزة 05', multiline: true },
            ],
            honors_workspace: [
              { key: 'honorsKicker', label: 'سطر التقديم للوحة الشرف' },
              { key: 'honorsTitle', label: 'عنوان قسم أوائل الطلاب' },
              { key: 'honorsSubtitle', label: 'الوصف أسفل عنوان لوحة الشرف' },
              { key: 'footerTitle', label: 'وصف السنتر في التذييل' },
              { key: 'footerRights', label: 'جملة الحقوق في التذييل' },
            ],
          };

          const fields = groupFields[openCopyGroup] || [];
          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2">
              {fields.map((f) => (
                <div key={f.key} className={f.multiline ? 'md:col-span-2' : ''}>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    {f.label}
                  </label>
                  {f.multiline ? (
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={copyMap[f.key]}
                      onChange={(e) => updateCopy(f.key, e.target.value)}
                      className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                    />
                  ) : (
                    <input
                      type="text"
                      maxLength={400}
                      value={copyMap[f.key]}
                      onChange={(e) => updateCopy(f.key, e.target.value)}
                      className="w-full px-3 py-2 bg-[#FAF8F5] border border-[#D8D1C4] rounded-lg text-xs"
                    />
                  )}
                </div>
              ))}
            </div>
          );
        })()}
      </div>
    </div>
  );
};
