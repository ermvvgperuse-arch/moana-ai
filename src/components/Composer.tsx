import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  BookOpen,
  FileText,
  Globe,
  Image as ImageIcon,
  Mic,
  MicOff,
  Paperclip,
  Square,
  X,
} from 'lucide-react';
import type { Attachment, LanguageMode } from '../types';
import type { VoiceLocale } from '../utils/speech';
import {
  MAX_ATTACHMENTS,
  formatFileSize,
  processFileToAttachment,
} from '../utils/files';

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  attachments: Attachment[];
  onAddAttachments: (newItems: Attachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  language: LanguageMode;
  onLanguageChange: (lang: LanguageMode) => void;
  simpleMode: boolean;
  onToggleSimpleMode: () => void;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  isStreaming: boolean;
  retrySecondsLeft?: number;
  voiceEnabled: boolean;
  speechSupported: boolean;
  isListening: boolean;
  listeningLocale: VoiceLocale;
  interimTranscript: string;
  onToggleListening: () => void;
  onSend: () => void;
  onStop: () => void;
  onError: (message: string | null) => void;
  onPreviewImage: (src: string, alt: string) => void;
}

const ACCEPTED_FILES =
  'image/png,image/jpeg,image/webp,image/gif,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,.txt,.md,.markdown,.csv,.json,.xml,.html,.css,.js,.ts,.tsx,.jsx,.py,.java,.c,.cpp,.sql,.yaml,.yml,.log';

export function Composer({
  value,
  onChange,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  language,
  onLanguageChange,
  simpleMode,
  onToggleSimpleMode,
  webSearch,
  onToggleWebSearch,
  isStreaming,
  retrySecondsLeft = 0,
  voiceEnabled,
  speechSupported,
  isListening,
  listeningLocale,
  interimTranscript,
  onToggleListening,
  onSend,
  onStop,
  onError,
  onPreviewImage,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const isHi = language === 'hi';

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(el.scrollHeight, 180);
    el.style.height = `${Math.max(next, 48)}px`;
  }, [value]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    onError(null);

    const remaining = MAX_ATTACHMENTS - attachments.length;
    if (remaining <= 0) {
      onError(
        isHi
          ? `एक संदेश में अधिकतम ${MAX_ATTACHMENTS} फ़ाइलें संलग्न की जा सकती हैं।`
          : `You can attach up to ${MAX_ATTACHMENTS} files per message.`
      );
      return;
    }

    const files = Array.from(fileList).slice(0, remaining);
    const results = await Promise.all(files.map(processFileToAttachment));

    const valid: Attachment[] = [];
    const errors: string[] = [];

    for (const r of results) {
      if (r.attachment) valid.push(r.attachment);
      if (r.error) errors.push(r.error);
    }

    if (valid.length > 0) onAddAttachments(valid);
    if (errors.length > 0) onError(errors[0]);
  };

  const canSend =
    !isStreaming &&
    retrySecondsLeft <= 0 &&
    (value.trim().length > 0 || attachments.length > 0);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (canSend) onSend();
    }
  };

  return (
    <div
      className="relative w-full max-w-3xl mx-auto px-4 pb-4 pt-2"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        void handleFiles(e.dataTransfer.files);
      }}
    >
      <div
        className={`rounded-2xl border transition-colors bg-white dark:bg-[#111E24] ${
          isDragging
            ? 'border-[#0E6B78] dark:border-[#4ABAC8] bg-[#EEF6F7] dark:bg-[#142830]'
            : 'border-[#CFDBE0] dark:border-[#243842] focus-within:border-[#0E6B78] dark:focus-within:border-[#38A3B0]'
        }`}
      >
        {/* Drag overlay hint */}
        {isDragging && (
          <div className="px-4 pt-3 text-xs font-medium text-[#0E6B78] dark:text-[#6EC6D2]">
            {isHi
              ? 'छवि, PDF या टेक्स्ट दस्तावेज़ जोड़ने के लिए यहाँ छोड़ें'
              : 'Drop images, PDFs, or text documents here to attach'}
          </div>
        )}

        {/* Attachment previews */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3.5 pt-3">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-2 rounded-lg border border-[#DCE5E9] dark:border-[#243842] bg-[#F4F7F8] dark:bg-[#16272F] pl-2 pr-1.5 py-1.5 max-w-[240px]"
              >
                {att.kind === 'image' && att.previewUrl ? (
                  <button
                    type="button"
                    onClick={() => onPreviewImage(att.previewUrl!, att.name)}
                    className="shrink-0 cursor-pointer rounded overflow-hidden"
                    aria-label={`Preview ${att.name}`}
                  >
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 object-cover rounded"
                    />
                  </button>
                ) : att.kind === 'image' ? (
                  <ImageIcon className="w-4 h-4 text-[#0E6B78] dark:text-[#4ABAC8] shrink-0" />
                ) : (
                  <FileText className="w-4 h-4 text-[#0E6B78] dark:text-[#4ABAC8] shrink-0" />
                )}

                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-[#0F222B] dark:text-[#E6EEF2]">
                    {att.name}
                  </p>
                  <p className="text-[11px] text-[#627882] dark:text-[#7D97A2] tabular-nums">
                    {formatFileSize(att.size)}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  aria-label={`Remove ${att.name}`}
                  className="rounded p-1 text-[#627882] hover:text-[#0F222B] hover:bg-[#DCE5E9] dark:text-[#8CA3AE] dark:hover:text-white dark:hover:bg-[#22343D] cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Live microphone listening status */}
        {isListening && (
          <div
            role="status"
            aria-live="polite"
            className="mx-3.5 mt-3 flex items-center justify-between gap-3 rounded-lg border border-[#0E6B78]/35 bg-[#E8F4F6] dark:border-[#38A3B0]/45 dark:bg-[#143038] px-3 py-2"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <span className="inline-flex h-2.5 w-2.5 rounded-full bg-[#D92D20] animate-pulse shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-[#0B5762] dark:text-[#7CD0DB] whitespace-nowrap">
                  {listeningLocale === 'hi-IN'
                    ? 'सुन रही हूँ · हिंदी (hi-IN)'
                    : 'Listening · English (en-IN)'}
                </p>
                {interimTranscript && (
                  <p className="truncate text-xs text-[#28404B] dark:text-[#D5E6EC] mt-0.5">
                    {interimTranscript}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleListening}
              className="rounded-md bg-white dark:bg-[#1F3A44] border border-[#C6DCE0] dark:border-[#2C4E59] px-2.5 py-1 text-xs font-medium text-[#0B5762] dark:text-[#98DDE6] hover:bg-[#F4F9FA] cursor-pointer shrink-0 whitespace-nowrap"
            >
              {isHi ? 'रोकें' : 'Done'}
            </button>
          </div>
        )}

        {/* Textarea */}
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            webSearch
              ? isHi
                ? 'इंटरनेट पर खोजें और स्रोतों के साथ जवाब पाएँ...'
                : 'Search the web for answers with sources...'
              : isHi
              ? 'मोआना से कुछ भी पूछें — हिंदी या अंग्रेज़ी में...'
              : 'Ask MOANA anything in English or Hindi...'
          }
          aria-label={isHi ? 'संदेश लिखें' : 'Message MOANA'}
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-relaxed text-[#0F222B] dark:text-[#EBF2F5] placeholder:text-[#6B818B] dark:placeholder:text-[#748E99] focus:outline-none"
        />

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_FILES}
              multiple
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title={isHi ? 'छवि या दस्तावेज़ जोड़ें' : 'Attach image or document'}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#3D5560] dark:text-[#A8BEC7] hover:bg-[#ECF1F3] dark:hover:bg-[#192B33] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Paperclip className="w-3.5 h-3.5" />
              <span>{isHi ? 'फ़ाइल जोड़ें' : 'Attach'}</span>
            </button>

            {/* Segmented language control */}
            <div
              role="group"
              aria-label="Response language"
              className="inline-flex items-center rounded-lg bg-[#ECF1F3] dark:bg-[#17272E] p-0.5"
            >
              {(
                [
                  { id: 'auto', label: isHi ? 'स्वतः' : 'Auto' },
                  { id: 'en', label: 'EN' },
                  { id: 'hi', label: 'हिंदी' },
                ] as const
              ).map((opt) => {
                const active = language === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onLanguageChange(opt.id)}
                    className={`rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-[#243943] text-[#0E6B78] dark:text-[#7CD0DB]'
                        : 'text-[#526A75] dark:text-[#92AAB4] hover:text-[#0F222B] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Simple explain toggle */}
            <button
              type="button"
              onClick={onToggleSimpleMode}
              aria-pressed={simpleMode}
              title={
                isHi
                  ? 'कठिन विषयों को बहुत सरल भाषा में समझाएँ'
                  : 'Explain difficult topics in very simple everyday language'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                simpleMode
                  ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                  : 'border-transparent text-[#3D5560] dark:text-[#A8BEC7] hover:bg-[#ECF1F3] dark:hover:bg-[#192B33]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{isHi ? 'सरल भाषा' : 'Simple explain'}</span>
            </button>

            {/* Web Search toggle */}
            <button
              type="button"
              onClick={onToggleWebSearch}
              aria-pressed={webSearch}
              title={
                isHi
                  ? 'Google Search के ज़रिए ताज़ा और विश्वसनीय जानकारी खोजें'
                  : 'Search the internet using Google Search grounding and cite real sources'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 border min-h-[34px] ${
                webSearch
                  ? 'border-[#0E6B78]/45 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/55 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                  : 'border-transparent text-[#3D5560] dark:text-[#A8BEC7] hover:bg-[#ECF1F3] dark:hover:bg-[#192B33]'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isHi ? 'वेब खोज' : 'Web Search'}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {voiceEnabled && (
              <button
                type="button"
                onClick={onToggleListening}
                disabled={isStreaming}
                aria-pressed={isListening}
                aria-label={
                  isListening
                    ? isHi
                      ? 'सुनना बंद करें'
                      : 'Stop listening'
                    : isHi
                    ? `माइक्रोफ़ोन से बोलें (${listeningLocale})`
                    : `Voice input (${listeningLocale})`
                }
                title={
                  !speechSupported
                    ? isHi
                      ? 'इस ब्राउज़र में वॉइस पहचान उपलब्ध नहीं है'
                      : 'Voice recognition not supported in this browser'
                    : isListening
                    ? isHi
                      ? 'सुनना बंद करें'
                      : 'Stop listening'
                    : isHi
                    ? `बोलकर लिखें (${listeningLocale})`
                    : `Speak your message (${listeningLocale})`
                }
                className={`inline-flex items-center justify-center rounded-lg w-10 h-10 transition-colors shrink-0 border ${
                  isListening
                    ? 'bg-[#D92D20] border-[#D92D20] text-white hover:bg-[#B42318] cursor-pointer'
                    : !speechSupported
                    ? 'border-[#DCE5E9] dark:border-[#243842] text-[#8DA2AC] dark:text-[#5C7580] cursor-pointer'
                    : isStreaming
                    ? 'border-transparent text-[#8DA2AC] dark:text-[#556E79] cursor-not-allowed'
                    : 'border-[#D4DFE3] dark:border-[#243842] bg-[#F4F7F8] dark:bg-[#17272E] text-[#28404B] dark:text-[#C8D8DF] hover:bg-[#E4F2F4] hover:text-[#0E6B78] dark:hover:bg-[#19333B] dark:hover:text-[#7CD0DB] cursor-pointer'
                }`}
              >
                {isListening ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
            )}

            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                aria-label={isHi ? 'रोकें' : 'Stop generating'}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F222B] hover:bg-[#1B3440] dark:bg-[#EBF2F5] dark:hover:bg-white px-3 h-10 text-xs font-medium text-white dark:text-[#0B1418] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>{isHi ? 'रोकें' : 'Stop'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onSend}
                disabled={!canSend}
                aria-label={isHi ? 'भेजें' : 'Send message'}
                className={`inline-flex items-center justify-center rounded-lg w-10 h-10 transition-colors shrink-0 ${
                  canSend
                    ? 'bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#228B99] dark:hover:bg-[#2AA0B0] text-white cursor-pointer'
                    : 'bg-[#DFE8EC] dark:bg-[#1B2D35] text-[#8DA2AC] dark:text-[#556E79] cursor-not-allowed'
                }`}
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] text-[#647B86] dark:text-[#78929D] tabular-nums">
        {retrySecondsLeft > 0
          ? isHi
            ? `कोटा सीमा सक्रिय है — कृपया ${retrySecondsLeft} सेकंड बाद पुनः प्रयास करें`
            : `Rate limit cooldown active — please wait ${retrySecondsLeft}s before sending again`
          : webSearch
          ? isHi
            ? 'वेब खोज चालू है · आधिकारिक व विश्वसनीय स्रोतों सहित उत्तर · कोटा समाप्त होने पर Google Search लिंक मिलेगा'
            : 'Web Search enabled · Answers cite real sources when quota is available, with Google Search fallback'
          : isHi
          ? 'MOANA हिंदी और अंग्रेज़ी में छवियाँ, PDF और टेक्स्ट फ़ाइलें समझ सकती है · Enter भेजने के लिए'
          : 'Supports PNG, JPEG, PDF & text files · Shift + Enter for a new line'}
      </p>
    </div>
  );
}
