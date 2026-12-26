import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  LanguageMode,
  PersonalizationLanguage,
  PersonalizationSettings,
  ResponseStyle,
} from '../types';
import { DEFAULT_PERSONALIZATION_SETTINGS } from '../utils/storage';

interface PersonalizationModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: LanguageMode;
  settings: PersonalizationSettings;
  onSave: (next: PersonalizationSettings) => { ok: boolean; error?: string };
}

const MAX_INSTRUCTIONS_LEN = 600;

export function PersonalizationModal({
  isOpen,
  onClose,
  language,
  settings,
  onSave,
}: PersonalizationModalProps) {
  const isHi = language === 'hi';

  const [draft, setDraft] = useState<PersonalizationSettings>(settings);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDraft(settings);
      setError(null);
      setConfirmReset(false);
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const languageOptions: { id: PersonalizationLanguage; labelEn: string; labelHi: string }[] = [
    { id: 'hi', labelEn: 'Hindi', labelHi: 'हिंदी' },
    { id: 'en', labelEn: 'English', labelHi: 'अंग्रेज़ी (EN)' },
    { id: 'both', labelEn: 'Both (Auto)', labelHi: 'दोनों (स्वतः)' },
  ];

  const styleOptions: {
    id: ResponseStyle;
    titleEn: string;
    titleHi: string;
    descEn: string;
    descHi: string;
  }[] = [
    {
      id: 'simple',
      titleEn: 'Simple',
      titleHi: 'सरल',
      descEn: 'Clear everyday words with short, easy examples.',
      descHi: 'आसान रोज़मर्रा की भाषा और छोटे उदाहरण।',
    },
    {
      id: 'detailed',
      titleEn: 'Detailed',
      titleHi: 'विस्तृत',
      descEn: 'Thorough explanations with context and key nuances.',
      descHi: 'पूरे विवरण और गहराई के साथ स्पष्ट उत्तर।',
    },
    {
      id: 'professional',
      titleEn: 'Professional',
      titleHi: 'पेशेवर',
      descEn: 'Concise, structured, formal, and work-ready tone.',
      descHi: 'संक्षिप्त, औपचारिक और सटीक शैली।',
    },
    {
      id: 'teacher',
      titleEn: 'Teacher Mode',
      titleHi: 'शिक्षक मोड',
      descEn: 'Step-by-step tutoring with summary and practice check.',
      descHi: 'कदम-दर-कदम पढ़ाई, सारांश और अभ्यास प्रश्न।',
    },
  ];

  const handleSave = () => {
    setError(null);
    const result = onSave({
      ...draft,
      customInstructions: draft.customInstructions.slice(0, MAX_INSTRUCTIONS_LEN),
      updatedAt: Date.now(),
    });
    if (!result.ok) {
      setError(
        result.error ||
          (isHi
            ? 'पसंद सहेजी नहीं जा सकी।'
            : 'Could not save preferences on this device.')
      );
      return;
    }
    onClose();
  };

  const handleResetAll = () => {
    const resetVal: PersonalizationSettings = {
      ...DEFAULT_PERSONALIZATION_SETTINGS,
      updatedAt: Date.now(),
    };
    const result = onSave(resetVal);
    if (!result.ok) {
      setError(
        result.error ||
          (isHi
            ? 'पसंद रीसेट नहीं हो सकी।'
            : 'Could not reset preferences on this device.')
      );
      return;
    }
    setDraft(resetVal);
    setConfirmReset(false);
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[1px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isHi ? 'वैयक्तिकरण और कस्टम निर्देश' : 'Personalization and Custom Instructions'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex flex-col w-full sm:max-w-xl max-h-[90dvh] rounded-t-2xl sm:rounded-2xl border border-[#DCE5E9] dark:border-[#243842] bg-[#F4F7F8] dark:bg-[#0E181D] overflow-hidden shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-[#DCE5E9] dark:border-[#1D2F38] bg-white dark:bg-[#111E24] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-5 h-5 text-[#0E6B78] dark:text-[#6EC6D2] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-[#0F222B] dark:text-[#EDF4F7] truncate">
                {isHi ? 'वैयक्तिकरण और निर्देश' : 'Personalization'}
              </h2>
              <p className="text-[11px] text-[#5D7580] dark:text-[#829BA6] truncate">
                {isHi
                  ? 'मोआना के उत्तर देने की भाषा और शैली तय करें'
                  : 'Customize how MOANA writes and responds'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isHi ? 'बंद करें' : 'Close'}
            className="rounded-lg p-2 text-[#4A626D] hover:bg-[#E7EEF1] dark:text-[#9BB2BC] dark:hover:bg-[#1C2F38] cursor-pointer shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#F3C2BF] dark:border-[#5C2A28] bg-[#FEF3F2] dark:bg-[#2A1616] px-3 py-2.5 text-xs text-[#912018] dark:text-[#FDA29B]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          {/* Enable / Disable switch */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#0F222B] dark:text-[#EDF4F7]">
                {isHi ? 'कस्टम निर्देश लागू करें' : 'Apply custom preferences'}
              </p>
              <p className="text-xs text-[#5D7580] dark:text-[#829BA6] leading-snug mt-0.5">
                {isHi
                  ? 'चालू होने पर ये प्राथमिकताएँ आने वाले सभी AI उत्तरों पर लागू होंगी।'
                  : 'When enabled, MOANA follows your chosen language, style, and instructions.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.enabled}
              onClick={() => setDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
              className={`rounded-lg px-3.5 py-2 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[38px] ${
                draft.enabled
                  ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                  : 'border-[#D4DFE3] bg-[#F4F7F8] text-[#5A717B] dark:border-[#243842] dark:bg-[#16272F] dark:text-[#86A0AC]'
              }`}
            >
              {draft.enabled ? (isHi ? 'चालू' : 'On') : isHi ? 'बंद' : 'Off'}
            </button>
          </div>

          {/* Response language */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#0F222B] dark:text-[#EDF4F7]">
              {isHi ? 'पसंदीदा उत्तर भाषा' : 'Preferred response language'}
            </p>
            <div
              role="group"
              aria-label="Preferred response language"
              className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#E4ECEF] dark:bg-[#15242B] p-1"
            >
              {languageOptions.map((opt) => {
                const active = draft.responseLanguage === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, responseLanguage: opt.id }))
                    }
                    className={`rounded-lg py-2 px-2 text-xs font-medium transition-colors cursor-pointer min-h-[40px] ${
                      active
                        ? 'bg-white dark:bg-[#21353F] text-[#0E6B78] dark:text-[#7CD0DB]'
                        : 'text-[#4C636E] dark:text-[#96AEBA] hover:text-[#0F222B] dark:hover:text-white'
                    }`}
                  >
                    {isHi ? opt.labelHi : opt.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Response style */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#0F222B] dark:text-[#EDF4F7]">
              {isHi ? 'उत्तर शैली' : 'Response style'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {styleOptions.map((opt) => {
                const active = draft.responseStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, responseStyle: opt.id }))
                    }
                    className={`rounded-xl border p-3 text-left transition-colors cursor-pointer min-h-[68px] ${
                      active
                        ? 'border-[#0E6B78] bg-[#E8F4F6] dark:border-[#38A3B0] dark:bg-[#14333B]'
                        : 'border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] hover:border-[#0E6B78]/40 dark:hover:border-[#38A3B0]/45'
                    }`}
                  >
                    <p
                      className={`text-xs font-semibold ${
                        active
                          ? 'text-[#0B5762] dark:text-[#7CD0DB]'
                          : 'text-[#0F222B] dark:text-[#EDF4F7]'
                      }`}
                    >
                      {isHi ? opt.titleHi : opt.titleEn}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#5D7580] dark:text-[#829BA6]">
                      {isHi ? opt.descHi : opt.descEn}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom instructions textarea */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="moana-custom-instructions"
                className="text-xs font-semibold text-[#0F222B] dark:text-[#EDF4F7]"
              >
                {isHi ? 'कस्टम निर्देश (वैकल्पिक)' : 'Custom instructions (optional)'}
              </label>
              <span className="text-[11px] text-[#647B86] dark:text-[#78929D] tabular-nums">
                {draft.customInstructions.length}/{MAX_INSTRUCTIONS_LEN}
              </span>
            </div>
            <textarea
              id="moana-custom-instructions"
              rows={4}
              maxLength={MAX_INSTRUCTIONS_LEN}
              value={draft.customInstructions}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  customInstructions: e.target.value,
                }))
              }
              placeholder={
                isHi
                  ? 'उदाहरण: उत्तर हमेशा छोटे बुलेट पॉइंट्स में दें, विज्ञान के विषयों को रोज़मर्रा के उदाहरण से समझाएँ...'
                  : 'Example: Use short bullet points, include practical examples, and highlight key terms clearly...'
              }
              className="w-full rounded-xl border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#111E24] px-3.5 py-2.5 text-sm leading-relaxed text-[#0F222B] dark:text-[#EBF2F5] placeholder:text-[#6B818B] dark:placeholder:text-[#748E99] focus:outline-none focus:border-[#0E6B78] dark:focus:border-[#38A3B0] resize-none"
            />
          </div>

          <p className="text-[11px] text-[#5D7580] dark:text-[#829BA6] leading-relaxed px-0.5">
            {isHi
              ? 'गोपनीयता: ये प्राथमिकताएँ केवल आपके इस डिवाइस पर स्थानीय रूप से सहेजी जाती हैं और आपकी अनुमति के बिना लॉन्ग-टर्म मेमोरी में नहीं जोड़ी जातीं।'
              : 'Privacy: Preferences are stored locally on this device only and are never saved to Long-Term Memory without your permission.'}
          </p>
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-t border-[#DCE5E9] dark:border-[#1D2F38] bg-white dark:bg-[#111E24] shrink-0">
          {confirmReset ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetAll}
                className="rounded-lg bg-[#B42318] text-white px-3 py-2 text-xs font-medium cursor-pointer min-h-[38px]"
              >
                {isHi ? 'हाँ, रीसेट करें' : 'Confirm reset'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] px-2.5 py-2 text-xs text-[#3D5560] dark:text-[#A8BEC7] cursor-pointer min-h-[38px]"
              >
                {isHi ? 'रद्द' : 'Cancel'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[#5A717B] hover:text-[#B42318] hover:bg-[#FEE4E2]/60 dark:text-[#8CA3AE] dark:hover:text-[#F97066] dark:hover:bg-[#3A1E1E] cursor-pointer min-h-[38px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isHi ? 'सभी रीसेट करें' : 'Reset all'}</span>
            </button>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] px-3.5 py-2 text-xs font-medium text-[#3D5560] dark:text-[#A8BEC7] hover:bg-[#ECF1F3] dark:hover:bg-[#1C2F38] cursor-pointer min-h-[38px]"
            >
              {isHi ? 'रद्द करें' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1A7F8D] dark:hover:bg-[#2291A0] px-4 py-2 text-xs font-medium text-white cursor-pointer min-h-[38px]"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isHi ? 'सहेजें' : 'Save preferences'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
