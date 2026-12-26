import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Download,
  FileSpreadsheet,
  FileText,
  MessageSquareText,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { LanguageMode, ParsedDocument, PersonalizationSettings } from '../types';
import { formatFileSize, makeId } from '../utils/files';
import {
  answerLocallyFromDocuments,
  buildFormattedDocumentContext,
  buildLocalSummaryMarkdown,
  exportSummaryAsPdf,
  exportSummaryAsTxt,
  parseDocumentFile,
} from '../utils/documentParser';
import { MarkdownMessage } from './MarkdownMessage';
import { API_ENDPOINTS, buildApiUrl } from '../utils/api';

interface DocumentStudioProps {
  language: LanguageMode;
  onLanguageChange: (lang: LanguageMode) => void;
  personalization?: PersonalizationSettings;
}

interface DocQaEntry {
  id: string;
  question: string;
  answer: string;
  source: 'ai' | 'local';
  isError?: boolean;
  found?: boolean;
  createdAt: number;
}

const ACCEPTED_DOCS =
  '.pdf,.docx,.txt,.md,.markdown,.csv,.log,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

const MAX_DOCS = 6;

async function streamDocumentAiRequest(
  prompt: string,
  formattedContext: string,
  language: LanguageMode,
  mode: 'summary' | 'qa',
  personalization: PersonalizationSettings | undefined,
  onDelta: (fullText: string) => void
): Promise<{ text: string; error?: string; isQuota?: boolean; retryAfter?: number }> {
  const response = await fetch(buildApiUrl(API_ENDPOINTS.chat), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [
        {
          role: 'user',
          content: prompt,
          attachments: [
            {
              name: 'uploaded-documents.txt',
              mimeType: 'text/plain',
              kind: 'text',
              textContent: formattedContext,
            },
          ],
        },
      ],
      language,
      topic: 'files',
      simpleMode: false,
      documentMode: mode,
      personalization: personalization?.enabled ? personalization : undefined,
    }),
  });

  if (!response.ok) {
    let message =
      response.status === 429
        ? language === 'hi'
          ? 'मुफ़्त Gemini API कोटा अभी समाप्त हो गया है। आप नीचे "फ़्री लोकल सारांश / खोज" का तुरंत उपयोग कर सकते हैं।'
          : 'Free Gemini API quota is currently exhausted. You can use the free local summary / document search right away.'
        : 'Could not reach MOANA AI right now.';
    let retryAfter = 30;
    let errCode = '';
    try {
      const errJson = (await response.json()) as {
        error?: string;
        code?: string;
        retryAfterSeconds?: number;
      };
      if (errJson.error) message = errJson.error;
      if (typeof errJson.code === 'string') errCode = errJson.code;
      if (typeof errJson.retryAfterSeconds === 'number') {
        retryAfter = errJson.retryAfterSeconds;
      }
    } catch {
      // Keep default message
    }
    const isQuota =
      response.status === 429 ||
      errCode === 'QUOTA_EXHAUSTED' ||
      errCode === 'DAILY_QUOTA_EXHAUSTED';
    return { text: '', error: message, isQuota, retryAfter };
  }

  if (!response.body) {
    return { text: '', error: 'Streaming response is unavailable.' };
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  const processChunk = (rawChunk: string): { err?: string; isQuota?: boolean; retryAfter?: number } => {
    const lines = rawChunk
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .filter(Boolean);

    for (const jsonText of lines) {
      let parsed: {
        type?: string;
        text?: string;
        message?: string;
        status?: number;
        retryAfterSeconds?: number;
      };
      try {
        parsed = JSON.parse(jsonText);
      } catch {
        continue;
      }

      if (parsed.type === 'delta' && typeof parsed.text === 'string') {
        fullText += parsed.text;
        onDelta(fullText);
      } else if (parsed.type === 'error') {
        const errCode = (parsed as { code?: string }).code;
        return {
          err: parsed.message || 'MOANA ran into an error while reading the document.',
          isQuota:
            parsed.status === 429 ||
            errCode === 'QUOTA_EXHAUSTED' ||
            errCode === 'DAILY_QUOTA_EXHAUSTED',
          retryAfter: parsed.retryAfterSeconds || (parsed.status === 503 ? 15 : 30),
        };
      }
    }
    return {};
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';
    for (const ev of events) {
      const res = processChunk(ev);
      if (res.err) {
        return {
          text: fullText,
          error: res.err,
          isQuota: res.isQuota,
          retryAfter: res.retryAfter,
        };
      }
    }
  }

  buffer += decoder.decode().replace(/\r\n/g, '\n');
  if (buffer.trim()) {
    const res = processChunk(buffer);
    if (res.err) {
      return {
        text: fullText,
        error: res.err,
        isQuota: res.isQuota,
        retryAfter: res.retryAfter,
      };
    }
  }

  return { text: fullText };
}

export function DocumentStudio({
  language,
  onLanguageChange,
  personalization,
}: DocumentStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [docs, setDocs] = useState<ParsedDocument[]>([]);
  const [selectedScope, setSelectedScope] = useState<string>('all');
  const [docMode, setDocMode] = useState<'summary' | 'qa'>('summary');
  const [isParsing, setIsParsing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [summaryText, setSummaryText] = useState('');
  const [summarySource, setSummarySource] = useState<'ai' | 'local' | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);

  const [question, setQuestion] = useState('');
  const [qaHistory, setQaHistory] = useState<DocQaEntry[]>([]);
  const [isAnswering, setIsAnswering] = useState(false);

  const isHi = language === 'hi';

  const scopedDocs = useMemo(() => {
    if (selectedScope === 'all') return docs;
    const found = docs.find((d) => d.id === selectedScope);
    return found ? [found] : docs;
  }, [docs, selectedScope]);

  const combinedStats = useMemo(() => {
    const totalPages = scopedDocs.reduce(
      (sum, d) => sum + (d.pageNumbersAvailable ? d.pageCount : 0),
      0
    );
    const totalWords = scopedDocs.reduce((sum, d) => sum + d.wordCount, 0);
    const totalTables = scopedDocs.reduce((sum, d) => sum + d.tables.length, 0);
    const totalDates = scopedDocs.reduce((sum, d) => sum + d.entities.dates.length, 0);
    const totalNames = scopedDocs.reduce(
      (sum, d) => sum + d.entities.names.length + d.entities.organizations.length,
      0
    );
    return { totalPages, totalWords, totalTables, totalDates, totalNames };
  }, [scopedDocs]);

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setStatusError(null);

    const remaining = MAX_DOCS - docs.length;
    if (remaining <= 0) {
      setStatusError(
        isHi
          ? `एक साथ अधिकतम ${MAX_DOCS} दस्तावेज़ अपलोड किए जा सकते हैं।`
          : `You can analyze up to ${MAX_DOCS} documents at a time.`
      );
      return;
    }

    const files = Array.from(fileList).slice(0, remaining);
    setIsParsing(true);

    const added: ParsedDocument[] = [];
    const errors: string[] = [];

    for (const file of files) {
      const result = await parseDocumentFile(file);
      if (result.document) added.push(result.document);
      if (result.error) errors.push(result.error);
    }

    setIsParsing(false);

    if (added.length > 0) {
      const nextDocs = [...docs, ...added];
      setDocs(nextDocs);
      if (nextDocs.length === 1) {
        setSelectedScope(nextDocs[0].id);
      } else {
        setSelectedScope('all');
      }
      // Immediately compute a free local summary so the user sees extracted insights right away
      const localSummary = buildLocalSummaryMarkdown(
        nextDocs.length === 1 ? added : nextDocs,
        isHi
      );
      setSummaryText(localSummary);
      setSummarySource('local');
    }

    if (errors.length > 0) {
      setStatusError(errors[0]);
    }
  };

  const handleRemoveDoc = (id: string) => {
    const next = docs.filter((d) => d.id !== id);
    setDocs(next);
    if (selectedScope === id) {
      setSelectedScope(next.length === 1 ? next[0].id : 'all');
    }
    if (next.length === 0) {
      setSummaryText('');
      setSummarySource(null);
      setQaHistory([]);
    } else {
      const nextScoped =
        selectedScope === id || selectedScope === 'all'
          ? next
          : next.filter((d) => d.id === selectedScope);
      setSummaryText(buildLocalSummaryMarkdown(nextScoped, isHi));
      setSummarySource('local');
    }
  };

  const handleGenerateLocalSummary = () => {
    if (scopedDocs.length === 0) return;
    setStatusError(null);
    setSummaryText(buildLocalSummaryMarkdown(scopedDocs, isHi));
    setSummarySource('local');
  };

  const handleGenerateAiSummary = async () => {
    if (scopedDocs.length === 0 || isSummarizing) return;
    setStatusError(null);
    setIsSummarizing(true);
    setSummaryText('');
    setSummarySource('ai');

    const context = buildFormattedDocumentContext(scopedDocs);
    const prompt = isHi
      ? 'कृपया इन अपलोड किए गए दस्तावेज़(ों) का पूरा, स्पष्ट और संरचित सारांश हिंदी में दें। मुख्य बिंदु, महत्वपूर्ण तारीखें, नाम/संस्थाएँ, राशियाँ और तालिकाएँ शामिल करें। जहाँ `[Page N]` चिह्न उपलब्ध हो केवल वहीं सटीक पृष्ठ संख्या लिखें।'
      : 'Please provide a complete, well-structured summary of the uploaded document(s). Include key points, important dates, names/organizations, numerical values, and tables. Cite page numbers ONLY where `[Page N]` markers appear in the document text.';

    const result = await streamDocumentAiRequest(
      prompt,
      context,
      language,
      'summary',
      personalization,
      (partial) => setSummaryText(partial)
    );

    setIsSummarizing(false);

    if (result.error) {
      setStatusError(result.error);
      if (!result.text.trim()) {
        // Fall back smoothly to the free local summary so the user always has usable output
        setSummaryText(buildLocalSummaryMarkdown(scopedDocs, isHi));
        setSummarySource('local');
      }
    }
  };

  const handleAskLocal = (qText?: string) => {
    const q = (qText ?? question).trim();
    if (!q || scopedDocs.length === 0) return;
    if (qText === undefined) setQuestion('');
    setStatusError(null);

    const local = answerLocallyFromDocuments(scopedDocs, q, isHi);
    setQaHistory((prev) => [
      ...prev,
      {
        id: makeId(),
        question: q,
        answer: local.answer,
        source: 'local',
        found: local.found,
        createdAt: Date.now(),
      },
    ]);
  };

  const handleAskAi = async (qText?: string) => {
    const q = (qText ?? question).trim();
    if (!q || scopedDocs.length === 0 || isAnswering) return;
    if (qText === undefined) setQuestion('');
    setStatusError(null);
    setIsAnswering(true);

    const entryId = makeId();
    setQaHistory((prev) => [
      ...prev,
      {
        id: entryId,
        question: q,
        answer: '',
        source: 'ai',
        createdAt: Date.now(),
      },
    ]);

    const context = buildFormattedDocumentContext(scopedDocs);
    const result = await streamDocumentAiRequest(
      q,
      context,
      language,
      'qa',
      personalization,
      (partial) => {
        setQaHistory((prev) =>
          prev.map((item) =>
            item.id === entryId ? { ...item, answer: partial } : item
          )
        );
      }
    );

    setIsAnswering(false);

    if (result.error) {
      setStatusError(result.error);
      if (!result.text.trim()) {
        // Provide exact local document match honestly instead of leaving a dead box
        const local = answerLocallyFromDocuments(scopedDocs, q, isHi);
        setQaHistory((prev) =>
          prev.map((item) =>
            item.id === entryId
              ? {
                  ...item,
                  answer: local.answer,
                  source: 'local',
                  found: local.found,
                }
              : item
          )
        );
      }
    }
  };

  const summaryTitle =
    scopedDocs.length === 1
      ? `${scopedDocs[0].name} — Summary`
      : `MOANA Document Summary (${scopedDocs.length} files)`;

  const quickPrompts = isHi
    ? [
        'इस दस्तावेज़ की महत्वपूर्ण तारीखें निकालें',
        'मुख्य नाम और संस्थाएँ कौन सी हैं?',
        'दस्तावेज़ की तालिकाएँ दिखाएँ',
        'मुख्य निष्कर्ष क्या हैं?',
      ]
    : [
        'Extract all important dates',
        'List key names and organizations',
        'Show tables from the document',
        'What are the main conclusions?',
      ];

  return (
    <div className="flex-1 overflow-y-auto bg-[#F4F7F8] dark:bg-[#0B1418]">
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {/* Heading & Upload trigger */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-lg sm:text-xl font-semibold text-[#0F222B] dark:text-[#EDF4F7]">
              {isHi ? 'दस्तावेज़ इंटेलिजेंस (PDF, DOCX, TXT)' : 'Document Intelligence'}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#566E78] dark:text-[#8CA3AE]">
              {isHi
                ? 'बहु-पृष्ठीय PDF, Word (DOCX) और TXT अपलोड करें — पृष्ठ संख्या सहित सारांश, तारीखें, नाम, तालिकाएँ और प्रश्न-उत्तर पाएँ।'
                : 'Upload multi-page PDF, DOCX, and TXT files to extract dates, names, tables, summaries, and page-referenced answers.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Summary language"
              className="inline-flex items-center rounded-lg bg-[#E4ECEF] dark:bg-[#17272E] p-0.5"
            >
              {(
                [
                  { id: 'auto', label: isHi ? 'स्वतः' : 'Auto' },
                  { id: 'en', label: 'EN' },
                  { id: 'hi', label: 'हिंदी' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onLanguageChange(opt.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap min-h-[34px] ${
                    language === opt.id
                      ? 'bg-white dark:bg-[#243943] text-[#0E6B78] dark:text-[#7CD0DB]'
                      : 'text-[#526A75] dark:text-[#92AAB4]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Hidden multi-file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_DOCS}
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUploadFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Upload Dropzone */}
        <div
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
            void handleUploadFiles(e.dataTransfer.files);
          }}
          className={`rounded-xl border border-dashed transition-colors p-4 sm:p-5 ${
            isDragging
              ? 'border-[#0E6B78] bg-[#E8F4F6] dark:border-[#4ABAC8] dark:bg-[#142D35]'
              : 'border-[#C5D4DA] dark:border-[#28404B] bg-white dark:bg-[#111E24]'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="rounded-lg bg-[#E4F2F4] dark:bg-[#14333B] p-2.5 text-[#0E6B78] dark:text-[#6EC6D2] shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#0F222B] dark:text-[#EDF4F7]">
                  {isParsing
                    ? isHi
                      ? 'दस्तावेज़ पढ़ा जा रहा है...'
                      : 'Reading document pages...'
                    : isHi
                    ? 'PDF, DOCX या TXT फ़ाइलें चुनें या यहाँ छोड़ें'
                    : 'Choose or drop PDF, DOCX, or TXT files'}
                </p>
                <p className="mt-0.5 text-xs text-[#5D7580] dark:text-[#829BA6]">
                  {isHi
                    ? `एक बार में अधिकतम ${MAX_DOCS} फ़ाइलें · 15 MB तक प्रति फ़ाइल · स्थानीय रूप से प्रोसेस`
                    : `Up to ${MAX_DOCS} files · max 15 MB each · parsed privately in your browser`}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isParsing || docs.length >= MAX_DOCS}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1A7F8D] dark:hover:bg-[#2291A0] px-4 py-2.5 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 min-h-[42px]"
            >
              <Upload className="w-4 h-4" />
              <span>{isHi ? 'फ़ाइल जोड़ें' : 'Upload documents'}</span>
            </button>
          </div>
        </div>

        {/* Error alert */}
        {statusError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[#F3C2BF] dark:border-[#5C2A28] bg-[#FEF3F2] dark:bg-[#2A1616] px-3.5 py-2.5 text-xs text-[#912018] dark:text-[#FDA29B]"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{statusError}</span>
          </div>
        )}

        {/* Uploaded documents list */}
        {docs.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#4A626D] dark:text-[#9BB2BC] tabular-nums">
                {isHi
                  ? `अपलोड किए गए दस्तावेज़ · ${docs.length}`
                  : `Uploaded documents · ${docs.length}`}
              </p>

              {docs.length > 1 && (
                <select
                  value={selectedScope}
                  onChange={(e) => setSelectedScope(e.target.value)}
                  aria-label="Select document scope"
                  className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#122026] px-2.5 py-1.5 text-xs text-[#0F222B] dark:text-[#E6EEF2] min-h-[36px]"
                >
                  <option value="all">
                    {isHi
                      ? `सभी दस्तावेज़ (${docs.length})`
                      : `All documents (${docs.length})`}
                  </option>
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {docs.map((doc) => {
                const selected = selectedScope === 'all' || selectedScope === doc.id;
                return (
                  <div
                    key={doc.id}
                    className={`rounded-lg border p-3 transition-colors ${
                      selected
                        ? 'border-[#0E6B78]/45 dark:border-[#38A3B0]/55 bg-white dark:bg-[#111E24]'
                        : 'border-[#DCE5E9] dark:border-[#1D2F38] bg-[#F8FAFB] dark:bg-[#0E181D] opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedScope((prev) => (prev === doc.id ? 'all' : doc.id))
                        }
                        className="flex items-start gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <FileText className="w-4 h-4 text-[#0E6B78] dark:text-[#6EC6D2] shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-[#0F222B] dark:text-[#E6EEF2]">
                            {doc.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#5D7580] dark:text-[#829BA6] tabular-nums">
                            {doc.kind.toUpperCase()} · {formatFileSize(doc.size)}
                            {doc.pageNumbersAvailable
                              ? ` · ${doc.pageCount} ${isHi ? 'पृष्ठ' : 'pg'}`
                              : ''}
                            {` · ${doc.wordCount} ${isHi ? 'शब्द' : 'w'}`}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveDoc(doc.id)}
                        aria-label={`Remove ${doc.name}`}
                        className="rounded p-1.5 text-[#627882] hover:text-[#B42318] hover:bg-[#FEE4E2]/70 dark:text-[#7D97A2] dark:hover:text-[#F97066] dark:hover:bg-[#3A1E1E] cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {doc.isScannedLike && (
                      <p className="mt-2 text-[11px] text-[#9A3412] dark:text-[#FDBA74] leading-snug">
                        {isHi
                          ? 'चेतावनी: इस फ़ाइल में बहुत कम टेक्स्ट मिला (स्कैन की गई PDF हो सकती है)।'
                          : 'Note: Little selectable text detected (may be a scanned image PDF).'}
                      </p>
                    )}
                    {doc.truncatedPages && (
                      <p className="mt-1 text-[11px] text-[#5D7580] dark:text-[#829BA6]">
                        {isHi
                          ? 'पहले 150 पृष्ठ पढ़े गए।'
                          : 'First 150 pages were extracted.'}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Mode switch & Active Workspace */}
        {docs.length > 0 && (
          <div className="space-y-4">
            {/* Segmented Mode Control + Key Counts */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE5E9] dark:border-[#1D2F38] pb-3">
              <div
                role="tablist"
                aria-label="Document analysis mode"
                className="inline-flex items-center rounded-lg bg-[#E4ECEF] dark:bg-[#15242B] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={docMode === 'summary'}
                  onClick={() => setDocMode('summary')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium cursor-pointer whitespace-nowrap min-h-[38px] ${
                    docMode === 'summary'
                      ? 'bg-white dark:bg-[#21353F] text-[#0E6B78] dark:text-[#7CD0DB]'
                      : 'text-[#4C636E] dark:text-[#96AEBA]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isHi ? 'सारांश मोड' : 'Summary mode'}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={docMode === 'qa'}
                  onClick={() => setDocMode('qa')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium cursor-pointer whitespace-nowrap min-h-[38px] ${
                    docMode === 'qa'
                      ? 'bg-white dark:bg-[#21353F] text-[#0E6B78] dark:text-[#7CD0DB]'
                      : 'text-[#4C636E] dark:text-[#96AEBA]'
                  }`}
                >
                  <MessageSquareText className="w-3.5 h-3.5" />
                  <span>{isHi ? 'प्रश्न-उत्तर मोड' : 'Q&A mode'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#58707B] dark:text-[#8CA3AE] tabular-nums">
                {combinedStats.totalPages > 0 && (
                  <span>
                    {combinedStats.totalPages} {isHi ? 'पृष्ठ' : 'pages'}
                  </span>
                )}
                <span>
                  {combinedStats.totalWords.toLocaleString()}{' '}
                  {isHi ? 'शब्द' : 'words'}
                </span>
                <span>
                  {combinedStats.totalDates} {isHi ? 'तारीखें' : 'dates'}
                </span>
                <span>
                  {combinedStats.totalNames} {isHi ? 'नाम' : 'names'}
                </span>
                <span>
                  {combinedStats.totalTables} {isHi ? 'तालिकाएँ' : 'tables'}
                </span>
              </div>
            </div>

            {docMode === 'summary' ? (
              <div className="space-y-4">
                {/* Summary Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isSummarizing}
                      onClick={() => void handleGenerateAiSummary()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1A7F8D] dark:hover:bg-[#2291A0] px-3.5 py-2 text-xs font-medium text-white cursor-pointer whitespace-nowrap disabled:opacity-60 min-h-[40px]"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {isSummarizing
                          ? isHi
                            ? 'सारांश बन रहा...'
                            : 'Summarizing...'
                          : isHi
                          ? 'AI सारांश (Gemini)'
                          : 'AI Summary (Gemini)'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isSummarizing}
                      onClick={handleGenerateLocalSummary}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#111E24] hover:bg-[#ECF1F3] dark:hover:bg-[#172830] px-3.5 py-2 text-xs font-medium text-[#28404B] dark:text-[#C5D5DC] cursor-pointer whitespace-nowrap min-h-[40px]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isHi ? 'फ़्री लोकल सारांश' : 'Instant local summary'}</span>
                    </button>
                  </div>

                  {summaryText && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => exportSummaryAsTxt(summaryTitle, summaryText)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#111E24] hover:bg-[#ECF1F3] dark:hover:bg-[#172830] px-3 py-2 text-xs font-medium text-[#28404B] dark:text-[#C5D5DC] cursor-pointer whitespace-nowrap min-h-[40px]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>TXT</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => exportSummaryAsPdf(summaryTitle, summaryText)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#111E24] hover:bg-[#ECF1F3] dark:hover:bg-[#172830] px-3 py-2 text-xs font-medium text-[#28404B] dark:text-[#C5D5DC] cursor-pointer whitespace-nowrap min-h-[40px]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Summary Panel */}
                <div className="rounded-xl border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#E7EEF1] dark:border-[#1D2F38]">
                    <p className="text-xs font-medium text-[#4A626D] dark:text-[#9BB2BC]">
                      {summarySource === 'ai'
                        ? isHi
                          ? 'Gemini AI सारांश (दस्तावेज़ आधारित)'
                          : 'Gemini AI Summary (grounded in uploaded docs)'
                        : isHi
                        ? 'तुरंत स्थानीय सारांश (बिना किसी API के)'
                        : 'Instant Local Summary (free, on-device)'}
                    </p>
                  </div>

                  {isSummarizing && !summaryText ? (
                    <div className="py-6 flex items-center gap-2 text-sm text-[#58707B] dark:text-[#8CA3AE]">
                      <span className="inline-block w-4 h-4 rounded-full border-2 border-[#0E6B78]/30 border-t-[#0E6B78] dark:border-[#4ABAC8]/30 dark:border-t-[#4ABAC8] animate-spin" />
                      <span>
                        {isHi
                          ? 'सभी पृष्ठ पढ़कर सारांश तैयार हो रहा है...'
                          : 'Analyzing all pages and preparing summary...'}
                      </span>
                    </div>
                  ) : summaryText ? (
                    <MarkdownMessage content={summaryText} />
                  ) : (
                    <p className="text-sm text-[#627882] dark:text-[#7D97A2]">
                      {isHi
                        ? 'सारांश देखने के लिए ऊपर किसी बटन पर टैप करें।'
                        : 'Tap a summary option above to generate a complete document summary.'}
                    </p>
                  )}
                </div>

                {/* Extracted Structured Entities & Tables */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Dates */}
                  <div className="rounded-xl border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] p-4">
                    <h2 className="text-xs font-semibold text-[#0F222B] dark:text-[#EDF4F7] mb-2.5">
                      {isHi ? 'महत्वपूर्ण तारीखें' : 'Important dates'}
                    </h2>
                    {combinedStats.totalDates === 0 ? (
                      <p className="text-xs text-[#627882] dark:text-[#7D97A2]">
                        {isHi
                          ? 'दस्तावेज़ में कोई तारीख नहीं मिली।'
                          : 'No dates detected in the selected document(s).'}
                      </p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-[#28404B] dark:text-[#C5D5DC] max-h-56 overflow-y-auto pr-1">
                        {scopedDocs.flatMap((d) =>
                          d.entities.dates.map((item, idx) => (
                            <li
                              key={`${d.id}-d-${idx}`}
                              className="flex items-start justify-between gap-2"
                            >
                              <span>{item.value}</span>
                              {item.pages.length > 0 && (
                                <span className="text-[11px] text-[#5D7580] dark:text-[#829BA6] tabular-nums shrink-0">
                                  p.{item.pages.join(', ')}
                                </span>
                              )}
                            </li>
                          ))
                        )}
                      </ul>
                    )}
                  </div>

                  {/* Names & Organizations */}
                  <div className="rounded-xl border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] p-4">
                    <h2 className="text-xs font-semibold text-[#0F222B] dark:text-[#EDF4F7] mb-2.5">
                      {isHi ? 'नाम और संस्थाएँ' : 'Names & organizations'}
                    </h2>
                    {combinedStats.totalNames === 0 ? (
                      <p className="text-xs text-[#627882] dark:text-[#7D97A2]">
                        {isHi
                          ? 'दस्तावेज़ में कोई स्पष्ट नाम या संस्था नहीं मिली।'
                          : 'No titled names or organizations detected.'}
                      </p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-[#28404B] dark:text-[#C5D5DC] max-h-56 overflow-y-auto pr-1">
                        {scopedDocs.flatMap((d) =>
                          [...d.entities.names, ...d.entities.organizations].map(
                            (item, idx) => (
                              <li
                                key={`${d.id}-n-${idx}`}
                                className="flex items-start justify-between gap-2"
                              >
                                <span className="min-w-0">{item.value}</span>
                                {item.pages.length > 0 && (
                                  <span className="text-[11px] text-[#5D7580] dark:text-[#829BA6] tabular-nums shrink-0">
                                    p.{item.pages.join(', ')}
                                  </span>
                                )}
                              </li>
                            )
                          )
                        )}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Extracted Tables */}
                {combinedStats.totalTables > 0 && (
                  <div className="rounded-xl border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] p-4 space-y-4">
                    <div className="flex items-center gap-2">
                      <FileSpreadsheet className="w-4 h-4 text-[#0E6B78] dark:text-[#6EC6D2]" />
                      <h2 className="text-xs font-semibold text-[#0F222B] dark:text-[#EDF4F7]">
                        {isHi
                          ? `निकाली गई तालिकाएँ · ${combinedStats.totalTables}`
                          : `Extracted tables · ${combinedStats.totalTables}`}
                      </h2>
                    </div>

                    <div className="space-y-4">
                      {scopedDocs.flatMap((doc) =>
                        doc.tables.map((tbl) => (
                          <div key={tbl.id} className="space-y-1.5">
                            <p className="text-[11px] text-[#5D7580] dark:text-[#829BA6]">
                              {doc.name}
                              {tbl.pageNumber
                                ? ` · ${isHi ? 'पृष्ठ' : 'Page'} ${tbl.pageNumber}`
                                : ''}
                            </p>
                            <div className="overflow-x-auto rounded-lg border border-[#DCE5E9] dark:border-[#243842]">
                              <table className="w-full border-collapse text-left text-xs">
                                <thead className="bg-[#EEF3F5] dark:bg-[#16272F] text-[#0F222B] dark:text-[#E6EEF2]">
                                  <tr>
                                    {tbl.headers.map((h, i) => (
                                      <th
                                        key={i}
                                        className="px-3 py-2 font-medium border-b border-[#DCE5E9] dark:border-[#243842] whitespace-nowrap"
                                      >
                                        {h || '—'}
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {tbl.rows.map((row, ri) => (
                                    <tr
                                      key={ri}
                                      className="border-b last:border-b-0 border-[#E7EEF1] dark:border-[#1D2F38]"
                                    >
                                      {row.map((cell, ci) => (
                                        <td
                                          key={ci}
                                          className="px-3 py-2 text-[#28404B] dark:text-[#C5D5DC] whitespace-nowrap"
                                        >
                                          {cell || '—'}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Q&A Mode */
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {quickPrompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleAskLocal(p)}
                      className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#111E24] hover:border-[#0E6B78]/50 dark:hover:border-[#38A3B0]/60 px-3 py-1.5 text-xs text-[#28404B] dark:text-[#C5D5DC] transition-colors cursor-pointer min-h-[36px]"
                    >
                      {p}
                    </button>
                  ))}
                </div>

                {/* Question composer */}
                <div className="rounded-xl border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#111E24] p-3 space-y-2.5">
                  <textarea
                    rows={2}
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleAskAi();
                      }
                    }}
                    placeholder={
                      isHi
                        ? 'दस्तावेज़ के बारे में हिंदी या अंग्रेज़ी में प्रश्न पूछें...'
                        : 'Ask a question about your uploaded document(s)...'
                    }
                    className="w-full resize-none bg-transparent text-sm text-[#0F222B] dark:text-[#EBF2F5] placeholder:text-[#6B818B] dark:placeholder:text-[#748E99] focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={!question.trim()}
                      onClick={() => handleAskLocal()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-[#F4F7F8] dark:bg-[#16272F] hover:bg-[#E4ECEF] dark:hover:bg-[#1D303A] px-3 py-2 text-xs font-medium text-[#28404B] dark:text-[#C5D5DC] cursor-pointer whitespace-nowrap disabled:opacity-50 min-h-[38px]"
                    >
                      <span>{isHi ? 'फ़्री दस्तावेज़ खोज' : 'Search in docs (Free)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!question.trim() || isAnswering}
                      onClick={() => void handleAskAi()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1A7F8D] dark:hover:bg-[#2291A0] px-3.5 py-2 text-xs font-medium text-white cursor-pointer whitespace-nowrap disabled:opacity-50 min-h-[38px]"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                      <span>
                        {isAnswering
                          ? isHi
                            ? 'उत्तर बना रही...'
                            : 'Answering...'
                          : isHi
                          ? 'AI से पूछें'
                          : 'Ask AI'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Q&A Results */}
                {qaHistory.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#627882] dark:text-[#7D97A2]">
                    {isHi
                      ? 'प्रश्न पूछें — मोआना केवल दस्तावेज़ में मौजूद जानकारी और सटीक पृष्ठ संख्या बताएगी।'
                      : 'Ask a question above. MOANA cites real page numbers and clearly states when information is not in the document.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {qaHistory.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-medium text-[#0F222B] dark:text-[#EDF4F7]">
                            {item.question}
                          </p>
                          <span className="text-[11px] text-[#5D7580] dark:text-[#829BA6] whitespace-nowrap shrink-0">
                            {item.source === 'ai'
                              ? 'Gemini AI'
                              : isHi
                              ? 'लोकल खोज'
                              : 'Local search'}
                          </span>
                        </div>
                        {item.answer ? (
                          <MarkdownMessage content={item.answer} />
                        ) : (
                          <div className="py-2 flex items-center gap-2 text-xs text-[#58707B] dark:text-[#8CA3AE]">
                            <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-[#0E6B78]/30 border-t-[#0E6B78] dark:border-[#4ABAC8]/30 dark:border-t-[#4ABAC8] animate-spin" />
                            <span>
                              {isHi ? 'दस्तावेज़ जाँच रही हूँ...' : 'Checking documents...'}
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
