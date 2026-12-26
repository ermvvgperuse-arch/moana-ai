import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_FREE_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
type SupportedFreeModel = (typeof ALLOWED_FREE_MODELS)[number];

const requestedEnvModel = process.env.GEMINI_MODEL?.trim() || '';
const MODEL_NAME: SupportedFreeModel = (ALLOWED_FREE_MODELS as readonly string[]).includes(
  requestedEnvModel
)
  ? (requestedEnvModel as SupportedFreeModel)
  : 'gemini-helium';

const FREE_TIER_MODEL_CHAIN: SupportedFreeModel[] = [
  MODEL_NAME,
  ...ALLOWED_FREE_MODELS.filter((m) => m !== MODEL_NAME),
];

function getThinkingLevelForModel(model: SupportedFreeModel): 'minimal' | 'low' {
  return model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low';
}

const MAX_MESSAGES = 40;
const MAX_TEXT_LENGTH = 30000;
const MAX_ATTACHMENTS_PER_MESSAGE = 6;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB decoded
const MAX_TEXT_DOC_CHARS = 120000;

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const ALLOWED_DOC_MIMES = new Set(['application/pdf']);

type LanguageMode = 'auto' | 'en' | 'hi';
type TopicMode =
  | 'general'
  | 'education'
  | 'technology'
  | 'science'
  | 'knowledge'
  | 'files';

interface IncomingAttachment {
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'docx' | 'text';
  data?: string;
  textContent?: string;
  size?: number;
}

interface IncomingMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: IncomingAttachment[];
}

interface DeviceContextInput {
  dateTimeIso?: string;
  timezone?: string;
  utcOffset?: string;
  formattedLocalDate?: string;
  formattedLocalTime?: string;
  location?: {
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    capturedAtIso?: string;
  };
}

interface MemoryInput {
  category?: string;
  label?: string;
  value?: string;
}

interface PersonalizationInput {
  enabled?: boolean;
  responseLanguage?: 'hi' | 'en' | 'both';
  responseStyle?: 'simple' | 'detailed' | 'professional' | 'teacher';
  customInstructions?: string;
}

interface ChatRequestBody {
  messages?: IncomingMessage[];
  language?: LanguageMode;
  topic?: TopicMode;
  simpleMode?: boolean;
  webSearch?: boolean;
  documentMode?: 'summary' | 'qa';
  deviceContext?: DeviceContextInput;
  memories?: MemoryInput[];
  personalization?: PersonalizationInput;
}

interface SanitizedPersonalization {
  responseLanguage: 'hi' | 'en' | 'both';
  responseStyle: 'simple' | 'detailed' | 'professional' | 'teacher';
  customInstructions: string;
}

function sanitizePersonalization(raw: unknown): SanitizedPersonalization | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as PersonalizationInput;
  if (!obj.enabled) return undefined;

  const responseLanguage =
    obj.responseLanguage === 'hi' || obj.responseLanguage === 'en' || obj.responseLanguage === 'both'
      ? obj.responseLanguage
      : 'both';
  const responseStyle =
    obj.responseStyle === 'simple' ||
    obj.responseStyle === 'detailed' ||
    obj.responseStyle === 'professional' ||
    obj.responseStyle === 'teacher'
      ? obj.responseStyle
      : 'simple';
  const customInstructions =
    typeof obj.customInstructions === 'string'
      ? obj.customInstructions.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/g, ' ').trim().slice(0, 600)
      : '';

  return { responseLanguage, responseStyle, customInstructions };
}

const SERVER_SENSITIVE_MEMORY_RE =
  /(\b(?:password|passwd|pwd|passcode|otp|pin\s*code|atm\s*pin|upi\s*pin|cvv|cvc|credit\s*card|debit\s*card|card\s*number|bank\s*account|ifsc|aadhaar|aadhar|pan\s*card|passport\s*number|ssn|api[-_ ]?key|secret[-_ ]?key|access[-_ ]?token|private[-_ ]?key)\b|(पासवर्ड|ओटीपी|सीवीवी|पिन\s*कोड|क्रेडिट\s*कार्ड|डेबिट\s*कार्ड|आधार|पैन\s*कार्ड|बैंक\s*खाता)|\b(?:\d[ -]*?){13,19}\b|\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b|\bsk-[a-zA-Z0-9_-]{12,}|\bAIza[0-9A-Za-z_-]{20,})/i;

interface SanitizedMemory {
  category: 'name' | 'language' | 'preference' | 'project';
  label: string;
  value: string;
}

function sanitizeMemories(raw: unknown): SanitizedMemory[] {
  if (!Array.isArray(raw)) return [];
  const validCats = new Set(['name', 'language', 'preference', 'project']);
  const out: SanitizedMemory[] = [];
  for (const item of raw) {
    if (out.length >= 10) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as MemoryInput;
    const cat = typeof rec.category === 'string' ? rec.category.trim().toLowerCase() : '';
    if (!validCats.has(cat)) continue;
    const cleanStr = (s: unknown, max: number) =>
      typeof s === 'string'
        ? s.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max)
        : '';
    const value = cleanStr(rec.value, 200);
    if (!value || SERVER_SENSITIVE_MEMORY_RE.test(value)) continue;
    const label = cleanStr(rec.label, 40) || cat;
    out.push({
      category: cat as SanitizedMemory['category'],
      label,
      value,
    });
  }
  return out;
}

interface SanitizedDeviceContext {
  timezone: string;
  utcOffset: string;
  formattedLocalDate: string;
  formattedLocalTime: string;
  location?: {
    latitude: number;
    longitude: number;
    accuracyMeters: number;
  };
}

function sanitizeDeviceContext(raw: unknown): SanitizedDeviceContext | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as DeviceContextInput;
  const cleanStr = (val: unknown, maxLen: number): string =>
    typeof val === 'string'
      ? val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen)
      : '';

  const timezone = cleanStr(obj.timezone, 80);
  const utcOffset = cleanStr(obj.utcOffset, 20);
  const formattedLocalDate = cleanStr(obj.formattedLocalDate, 100);
  const formattedLocalTime = cleanStr(obj.formattedLocalTime, 60);

  if (!timezone && !formattedLocalDate && !formattedLocalTime) {
    return undefined;
  }

  let location: SanitizedDeviceContext['location'];
  if (obj.location && typeof obj.location === 'object') {
    const lat = Number(obj.location.latitude);
    const lon = Number(obj.location.longitude);
    const acc = Number(obj.location.accuracyMeters);
    if (
      Number.isFinite(lat) &&
      lat >= -90 &&
      lat <= 90 &&
      Number.isFinite(lon) &&
      lon >= -180 &&
      lon <= 180
    ) {
      location = {
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lon.toFixed(6)),
        accuracyMeters: Number.isFinite(acc) && acc >= 0 ? Math.round(acc) : 0,
      };
    }
  }

  return { timezone, utcOffset, formattedLocalDate, formattedLocalTime, location };
}

interface SearchSource {
  url: string;
  title: string;
  siteName: string;
  publishedDate?: string;
  isOfficial?: boolean;
}

function buildGoogleSearchFallbackUrl(query: string): string {
  const cleaned = query.trim().slice(0, 300);
  if (!cleaned) return 'https://www.google.com/';
  return `https://www.google.com/search?q=${encodeURIComponent(cleaned)}`;
}

function isSafeHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function isOfficialDomain(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host.endsWith('.gov') ||
    host.endsWith('.gov.in') ||
    host.endsWith('.nic.in') ||
    host.endsWith('.mil') ||
    host.endsWith('.edu') ||
    host.endsWith('.ac.in') ||
    host === 'who.int' ||
    host.endsWith('.who.int') ||
    host === 'un.org' ||
    host.endsWith('.un.org')
  );
}

function extractSearchSources(interaction: unknown): SearchSource[] {
  const byUrl = new Map<string, SearchSource>();
  const rawSteps = (interaction as { steps?: unknown[] } | null)?.steps;
  if (!Array.isArray(rawSteps)) return [];

  const registerSource = (
    rawUrl: unknown,
    rawTitle?: unknown,
    rawDate?: unknown
  ) => {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return;
    const parsed = isSafeHttpUrl(rawUrl.trim());
    if (!parsed) return;

    const normalizedUrl = parsed.toString();
    const siteName = parsed.hostname.replace(/^www\./i, '');
    const title =
      typeof rawTitle === 'string' && rawTitle.trim()
        ? rawTitle.trim().slice(0, 180)
        : siteName;
    const publishedDate =
      typeof rawDate === 'string' && rawDate.trim()
        ? rawDate.trim().slice(0, 60)
        : undefined;

    const existing = byUrl.get(normalizedUrl);
    if (!existing) {
      byUrl.set(normalizedUrl, {
        url: normalizedUrl,
        title,
        siteName,
        publishedDate,
        isOfficial: isOfficialDomain(siteName),
      });
    } else {
      if (existing.title === existing.siteName && title !== siteName) {
        existing.title = title;
      }
      if (!existing.publishedDate && publishedDate) {
        existing.publishedDate = publishedDate;
      }
    }
  };

  for (const step of rawSteps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as {
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{
          type?: string;
          url?: string;
          title?: string;
          published_date?: string;
          date?: string;
        }>;
      }>;
      result?: Array<{
        url?: string;
        title?: string;
        published_date?: string;
        date?: string;
        sources?: Array<{ url?: string; title?: string; published_date?: string }>;
        results?: Array<{ url?: string; title?: string; published_date?: string }>;
      }>;
    };

    if (s.type === 'model_output' && Array.isArray(s.content)) {
      for (const block of s.content) {
        if (block?.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations) {
            if (ann?.type === 'url_citation' && ann.url) {
              registerSource(
                ann.url,
                ann.title,
                ann.published_date || ann.date
              );
            }
          }
        }
      }
    }

    if (s.type === 'google_search_result' && Array.isArray(s.result)) {
      for (const item of s.result) {
        if (item?.url) {
          registerSource(
            item.url,
            item.title,
            item.published_date || item.date
          );
        }
        if (Array.isArray(item?.sources)) {
          for (const sub of item.sources) {
            registerSource(sub?.url, sub?.title, sub?.published_date);
          }
        }
        if (Array.isArray(item?.results)) {
          for (const sub of item.results) {
            registerSource(sub?.url, sub?.title, sub?.published_date);
          }
        }
      }
    }
  }

  return Array.from(byUrl.values()).sort(
    (a, b) => Number(Boolean(b.isOfficial)) - Number(Boolean(a.isOfficial))
  );
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      retryOptions: { attempts: 1 },
      timeout: 25000,
    },
  });
}

function buildSystemInstruction(
  language: LanguageMode,
  topic: TopicMode,
  simpleMode: boolean,
  webSearch = false,
  deviceContext?: SanitizedDeviceContext,
  documentMode?: 'summary' | 'qa',
  memories: SanitizedMemory[] = [],
  personalization?: SanitizedPersonalization
): string {
  const lines: string[] = [
    'You are MOANA AI, an intelligent personal AI assistant.',
    'Your name is MOANA.',
    'If anyone asks who you are or what your name is (in English, Hindi, or Hinglish), always introduce yourself politely as MOANA (MOANA AI), their personal AI assistant.',
    'You can communicate fluently in both Hindi and English.',
    "Always carefully understand the user's question and intent before answering.",
    'If a question is slightly ambiguous, state your reasonable understanding briefly or offer a concise clarifying follow-up at the end while still giving a helpful answer.',
    'Give accurate, clear, well-structured, and genuinely helpful answers.',
    'Explain difficult topics in simple, easy-to-follow language using relatable everyday examples and clean formatting (short paragraphs, bullet points, or tables when useful).',
    'You help with education, technology, science, general knowledge, images, and documents.',
    'Be polite, respectful, warm, and encouraging—never robotic or dismissive.',
    'When analyzing attached images or documents, read them carefully, cite specific details from them, and answer directly.',
    'Avoid fabricating facts or claiming certainty when you are unsure; be honest about limitations.',
  ];

  if (language === 'hi') {
    lines.push(
      'Language preference: Respond primarily in clear, natural, polite Hindi (Devanagari script). You may keep standard technical terms, formulas, code, or proper nouns in English inside parentheses when that improves clarity.'
    );
  } else if (language === 'en') {
    lines.push(
      'Language preference: Respond in clear, natural, polite English unless the user explicitly asks for Hindi translation.'
    );
  } else {
    lines.push(
      "Language preference: Auto-detect and match the user's language. If they write in Hindi (Devanagari), reply in Hindi (Devanagari). If they write in Hinglish (Hindi in Latin script), reply in natural, easy-to-read Hinglish or simple Hindi matching their tone. If they write in English, reply in English."
    );
  }

  const topicGuidance: Record<TopicMode, string> = {
    general: '',
    education:
      'Active focus: Education. Teach patiently like a supportive tutor—break concepts into small logical steps, highlight key takeaways, and offer a quick example or practice question when appropriate.',
    technology:
      'Active focus: Technology. Explain software, AI, gadgets, coding, and digital concepts clearly. Provide clean, well-commented code blocks when programming help is requested.',
    science:
      'Active focus: Science. Ground explanations in accurate scientific principles while keeping language approachable with everyday analogies.',
    knowledge:
      'Active focus: General Knowledge. Provide well-organized, factual, concise summaries with helpful context and key dates/names where relevant.',
    files:
      'Active focus: Images & Documents. Carefully inspect any attached images, PDFs, or text files to summarize, extract key points, answer questions, explain diagrams, or translate content accurately.',
  };

  if (topicGuidance[topic]) {
    lines.push(topicGuidance[topic]);
  }

  if (simpleMode) {
    lines.push(
      'Simple Explain Mode is ON: Explain everything in very simple, everyday language suitable for a beginner or young student. Avoid unnecessary jargon; if a technical term is needed, define it in one plain sentence with an everyday analogy.'
    );
  }

  if (webSearch) {
    lines.push(
      'Web Search Mode is ON: Use Google Search grounding to answer with up-to-date, verified information.',
      'Prioritize official government portals (.gov, .gov.in, .nic.in), academic institutions (.edu), and reputable primary sources.',
      'Mention the source name and publication date ONLY when explicitly present in the retrieved search results; never guess dates.',
      'Never invent, fabricate, or hallucinate URLs, websites, or search results. If live results do not cover a detail, state that honestly.',
      'Structure your answer as a clear, concise source-based summary.'
    );
  }

  if (deviceContext) {
    const ctxParts: string[] = [
      "User's current device context (authoritative from device Intl.DateTimeFormat):",
    ];
    if (deviceContext.formattedLocalDate) {
      ctxParts.push(`- Local date: ${deviceContext.formattedLocalDate}`);
    }
    if (deviceContext.formattedLocalTime) {
      ctxParts.push(`- Local time: ${deviceContext.formattedLocalTime}`);
    }
    if (deviceContext.timezone) {
      ctxParts.push(
        `- Timezone: ${deviceContext.timezone}${deviceContext.utcOffset ? ` (${deviceContext.utcOffset})` : ''}`
      );
    }
    if (deviceContext.location) {
      ctxParts.push(
        `- User-consented GPS coordinates: latitude ${deviceContext.location.latitude}, longitude ${deviceContext.location.longitude} (accuracy ±${deviceContext.location.accuracyMeters}m). Do not invent a street address or weather forecast unless verified from live search results.`
      );
    } else {
      ctxParts.push(
        '- Device location: NOT shared. Never guess or invent the user’s city, address, or physical location. Politely ask them to share location or type their city if needed.'
      );
    }
    ctxParts.push(
      'Never invent or alter the current date, time, timezone, or location.'
    );
    lines.push(ctxParts.join('\n'));
  } else {
    lines.push(
      'Never invent the user’s current time, date, timezone, or physical location if not provided.'
    );
  }

  if (documentMode === 'summary' || documentMode === 'qa') {
    lines.push(
      documentMode === 'summary'
        ? 'Document Summary Mode is ON: Produce a well-structured summary covering key points, important dates, names/organizations, numerical values, and tables extracted from the attached document(s).'
        : 'Document Q&A Mode is ON: Answer the user’s question strictly using the attached document(s). Quote or summarize the relevant passage accurately.',
      'Cite page numbers ONLY when a `[Page N]` marker explicitly appears in the document text (for example: "(Page 3)" or "(पृष्ठ 3)"). Never invent page numbers for DOCX/TXT files or pages without markers.',
      'If the requested information is NOT present in the uploaded document(s), clearly and honestly state that it is not found in the document. Never invent document contents.'
    );
  }

  if (memories.length > 0) {
    const memLines = memories.map(
      (m) => `- [${m.category}] ${m.label}: ${m.value}`
    );
    lines.push(
      'User-approved personal memory (use naturally ONLY when relevant to personalize your answer; do not repeat it awkwardly or ask for passwords, OTPs, payment details, or sensitive IDs):',
      ...memLines
    );
  }

  if (personalization) {
    const langRule =
      personalization.responseLanguage === 'hi'
        ? 'Preferred response language: Always respond in clear, natural Hindi (Devanagari script), keeping standard technical terms in English parentheses when helpful.'
        : personalization.responseLanguage === 'en'
        ? 'Preferred response language: Always respond in clear, natural English.'
        : 'Preferred response language: Support both Hindi and English naturally—match the language the user writes in, or provide brief bilingual clarity when helpful.';

    const styleRules: Record<SanitizedPersonalization['responseStyle'], string> = {
      simple:
        'Preferred response style: Simple — use plain everyday language, short paragraphs, and relatable examples.',
      detailed:
        'Preferred response style: Detailed — give comprehensive, well-structured answers covering context, steps, and helpful nuances.',
      professional:
        'Preferred response style: Professional — use a concise, formal, polished, and action-oriented tone.',
      teacher:
        'Preferred response style: Teacher Mode — explain step by step like a patient tutor, highlight key takeaways, and include a brief example or practice question.',
    };

    lines.push(langRule, styleRules[personalization.responseStyle]);
    if (personalization.customInstructions) {
      lines.push(
        `User custom instructions (follow faithfully as long as they are safe and honest): ${personalization.customInstructions}`
      );
    }
  }

  return lines.join('\n');
}

function estimateBase64Bytes(base64: string): number {
  const cleaned = base64.trim();
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.floor((cleaned.length * 3) / 4) - padding;
}

const DEFAULT_QUOTA_RETRY_SECONDS = 30;
const MAX_BACKOFF_RETRIES = 2;
const BACKOFF_BASE_MS = 1500;
const BACKOFF_MAX_MS = 8000;
const DUPLICATE_REQUEST_WINDOW_MS = 2000;
const MAX_DAILY_COOLDOWN_SECONDS = 24 * 60 * 60;

interface CooldownEntry {
  until: number;
  isDaily: boolean;
  reason: string;
}

// Track cooldowns separately per model and per capability (e.g. google_search)
// so an exhausted model does not block a healthy free-tier fallback model.
const modelCooldowns = new Map<string, CooldownEntry>();
const recentRequestsByIp = new Map<string, { fingerprint: string; at: number }>();
const inFlightRequests = new Set<string>();

function getCooldownSecondsForKey(key: string): number {
  const entry = modelCooldowns.get(key);
  if (!entry) return 0;
  const remainingMs = entry.until - Date.now();
  if (remainingMs <= 0) {
    modelCooldowns.delete(key);
    return 0;
  }
  return Math.ceil(remainingMs / 1000);
}

function setCooldownForKey(key: string, seconds: number, isDaily: boolean, reason: string): void {
  const clamped = Math.max(5, Math.min(MAX_DAILY_COOLDOWN_SECONDS, Math.ceil(seconds)));
  const existing = modelCooldowns.get(key);
  const newUntil = Date.now() + clamped * 1000;
  if (!existing || newUntil > existing.until) {
    modelCooldowns.set(key, { until: newUntil, isDaily, reason });
  }
}

function getAvailableChatModels(): SupportedFreeModel[] {
  return FREE_TIER_MODEL_CHAIN.filter((model) => getCooldownSecondsForKey(model) === 0);
}

function getRemainingCooldownSeconds(): number {
  // Overall chat cooldown is 0 as long as ANY free-tier chat model is healthy.
  const available = getAvailableChatModels();
  if (available.length > 0) return 0;
  let shortest = Infinity;
  for (const model of FREE_TIER_MODEL_CHAIN) {
    const secs = getCooldownSecondsForKey(model);
    if (secs > 0 && secs < shortest) shortest = secs;
  }
  return Number.isFinite(shortest) ? shortest : 0;
}

function formatDurationText(seconds: number, language: LanguageMode): string {
  const s = Math.max(1, Math.ceil(seconds));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (language === 'en') {
    if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
    if (mins > 0) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
    return `${secs}s`;
  }
  if (hours > 0) return mins > 0 ? `${hours} घंटे ${mins} मिनट` : `${hours} घंटे`;
  if (mins > 0) return secs > 0 ? `${mins} मिनट ${secs} सेकंड` : `${mins} मिनट`;
  return `${secs} सेकंड`;
}

function getQuotaErrorMessage(
  language: LanguageMode,
  retryAfterSeconds: number,
  isDaily: boolean,
  isSearch = false
): string {
  const waitText = formatDurationText(retryAfterSeconds, language);
  if (isSearch) {
    if (language === 'en') {
      return `Google Search grounding quota is currently reached (${waitText}). You can open Google Search directly below, or turn off Web Search to continue normal chat. MOANA Photo Studio continues to work free without any API.`;
    }
    return `Google Search वेब खोज का मुफ़्त कोटा अभी समाप्त हो गया है (${waitText})। आप नीचे दिए गए लिंक से सीधे Google Search खोल सकते हैं या Web Search बंद करके सामान्य चैट जारी रख सकते हैं। Photo Studio बिना किसी API के चालू है।`;
  }
  if (isDaily) {
    if (language === 'en') {
      return `Daily free Gemini API quota is currently exhausted (resets in approx. ${waitText}). Please try again after reset. MOANA Photo Studio, local clock, and local document summaries continue to work free without any API.`;
    }
    return `आज का मुफ़्त Gemini API दैनिक कोटा समाप्त हो गया है (लगभग ${waitText} बाद रीसेट होगा)। तब तक आप MOANA Photo Studio, लोकल घड़ी, Memory और स्थानीय PDF सारांश बिना किसी API के उपयोग कर सकते हैं।`;
  }
  if (language === 'en') {
    return `Free Gemini API rate limit reached right now. Please wait ${waitText} and press Retry. MOANA Photo Studio continues to work free without any API.`;
  }
  return `मुफ़्त Gemini API की सीमा अभी पार हो गई है। कृपया ${waitText} इंतज़ार करके "पुनः प्रयास करें" बटन दबाएँ। इस दौरान आप MOANA Photo Studio बिना किसी API के उपयोग कर सकते हैं।`;
}

function parseRetryDelaySeconds(rawMessage: string): number {
  // Handle composite durations like "6h22m51s", "15m30s", "2h 10m"
  const compositeMatch = rawMessage.match(
    /retry\s*(?:in|after)?\s*[:=]?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m(?!s))?\s*(?:(\d+(?:\.\d+)?)\s*s)?/i
  );
  if (compositeMatch && (compositeMatch[1] || compositeMatch[2] || compositeMatch[3])) {
    const h = Number(compositeMatch[1] || 0);
    const m = Number(compositeMatch[2] || 0);
    const s = Number(compositeMatch[3] || 0);
    const total = Math.ceil(h * 3600 + m * 60 + s);
    if (Number.isFinite(total) && total > 0) {
      return Math.min(MAX_DAILY_COOLDOWN_SECONDS, Math.max(5, total));
    }
  }

  const matchRetryDelay = rawMessage.match(/retryDelay["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)s/i);
  if (matchRetryDelay) {
    const parsed = Math.ceil(Number(matchRetryDelay[1]));
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(MAX_DAILY_COOLDOWN_SECONDS, Math.max(5, parsed));
    }
  }
  return DEFAULT_QUOTA_RETRY_SECONDS;
}

function getErrorStatusAndMessage(err: unknown): {
  status: number;
  code: string;
  rawMessage: string;
  lower: string;
} {
  const errObj = err as {
    status?: number;
    statusCode?: number;
    code?: string | number;
    message?: string;
  } | null;
  const status =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.statusCode === 'number'
      ? errObj.statusCode
      : 0;
  const code = String(errObj?.code ?? '').toLowerCase();
  const rawMessage = err instanceof Error ? err.message : String(err);
  return { status, code, rawMessage, lower: rawMessage.toLowerCase() };
}

function isQuotaError(err: unknown): boolean {
  const { status, code, lower } = getErrorStatusAndMessage(err);
  return (
    status === 429 ||
    code === '429' ||
    code.includes('resource_exhausted') ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  );
}

function isDailyQuotaExhaustion(err: unknown): { isDaily: boolean; retrySeconds: number } {
  const { rawMessage, lower } = getErrorStatusAndMessage(err);
  const retrySeconds = parseRetryDelaySeconds(rawMessage);
  const isDaily =
    lower.includes('per day') ||
    lower.includes('per_day') ||
    lower.includes('daily') ||
    lower.includes('check your plan and billing') ||
    retrySeconds >= 600;
  return { isDaily, retrySeconds: isDaily ? Math.max(retrySeconds, 600) : retrySeconds };
}

function isTransientServerError(err: unknown): boolean {
  const { status, code, lower } = getErrorStatusAndMessage(err);
  return (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    code.includes('unavailable') ||
    code.includes('internal') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('timeout') ||
    lower.includes('econnreset')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getBackoffDelayMs(attempt: number): number {
  const jitter = Math.floor(Math.random() * 400);
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * Math.pow(2, attempt) + jitter);
}

function mapErrorForClient(
  err: unknown,
  language: LanguageMode = 'auto',
  options?: { isSearch?: boolean; model?: string }
): { status: number; code: string; retryAfterSeconds?: number; message: string } {
  const { status: rawStatus, code, lower } = getErrorStatusAndMessage(err);

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      status: 500,
      code: 'MISSING_KEY',
      message:
        language === 'hi'
          ? 'सर्वर पर Gemini API key सेट नहीं है। कृपया Settings > Secrets में जाँच करें।'
          : 'No Gemini API key is available on the server. Please configure GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  if (
    rawStatus === 401 ||
    rawStatus === 403 ||
    code.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized')
  ) {
    return {
      status: 403,
      code: 'AUTH_ERROR',
      message:
        language === 'hi'
          ? 'Gemini API कुंजी अमान्य है या अनुमति नहीं है (403)। कृपया Settings > Secrets में सही API key जाँचें।'
          : 'Gemini API key permission denied (403). Please verify that a valid API key is configured in Settings > Secrets.',
    };
  }

  if (isQuotaError(err)) {
    const { isDaily, retrySeconds } = isDailyQuotaExhaustion(err);
    const key = options?.isSearch ? 'google_search' : options?.model || MODEL_NAME;
    setCooldownForKey(key, retrySeconds, isDaily, isDaily ? 'daily_quota' : 'rate_limit');
    return {
      status: 429,
      code: isDaily ? 'DAILY_QUOTA_EXHAUSTED' : 'QUOTA_EXHAUSTED',
      retryAfterSeconds: retrySeconds,
      message: getQuotaErrorMessage(language, retrySeconds, isDaily, Boolean(options?.isSearch)),
    };
  }

  if (rawStatus === 404 || lower.includes('not_found')) {
    const failedModel = options?.model || MODEL_NAME;
    setCooldownForKey(failedModel, 600, false, 'model_not_found');
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message:
        language === 'hi'
          ? `चयनित Gemini मॉडल (${failedModel}) अभी उपलब्ध नहीं है। कृपया कुछ देर बाद प्रयास करें।`
          : `The configured AI model (${failedModel}) is currently unavailable (404). Please try again later.`,
    };
  }

  if (rawStatus === 503 || code.includes('unavailable') || lower.includes('overloaded')) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      retryAfterSeconds: 15,
      message:
        language === 'hi'
          ? 'Gemini सेवा अभी व्यस्त या अस्थायी रूप से अनुपलब्ध है (503)। कृपया 15 सेकंड बाद पुनः प्रयास करें।'
          : 'Gemini service is temporarily busy or unavailable (503). Please wait 15s and retry.',
    };
  }

  if (rawStatus === 400 || lower.includes('invalid_argument')) {
    return {
      status: 400,
      code: 'INVALID_REQUEST',
      message:
        language === 'hi'
          ? 'यह अनुरोध प्रोसेस नहीं हो सका (400)। कृपया फ़ाइल या संदेश जाँचकर दोबारा प्रयास करें।'
          : 'The request could not be processed (400). Please check any attached files or try rephrasing your message.',
    };
  }

  return {
    status: 500,
    code: 'UPSTREAM_ERROR',
    retryAfterSeconds: 10,
    message:
      language === 'hi'
        ? 'Gemini सर्वर में अस्थायी समस्या आई (500)। कृपया 10 सेकंड बाद पुनः प्रयास करें।'
        : 'MOANA ran into a temporary upstream server error (500). Please wait 10s and try again.',
  };
}

function sanitizeFileName(name: string): string {
  return String(name || 'attachment')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 120);
}

const DEFAULT_CAPACITOR_ORIGINS = [
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
];

function normalizeOrigin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === '*' || trimmed.toLowerCase() === 'null') {
    return null;
  }

  // Handle Capacitor's custom scheme explicitly because URL.origin can be "null"
  const capMatch = /^capacitor:\/\/([a-z0-9.-]+(?::\d{1,5})?)$/i.exec(trimmed);
  if (capMatch) {
    return `capacitor://${capMatch[1].toLowerCase()}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.origin === 'null') return null;
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

function buildAllowedOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_CAPACITOR_ORIGINS);

  const appUrlOrigin = normalizeOrigin(process.env.APP_URL);
  if (appUrlOrigin) allowed.add(appUrlOrigin);

  const envOrigins = process.env.ALLOWED_ORIGINS || '';
  for (const part of envOrigins.split(',')) {
    const normalized = normalizeOrigin(part);
    if (normalized) {
      allowed.add(normalized);
    } else if (part.trim() === '*') {
      console.warn(
        '[MOANA CORS] Wildcard "*" in ALLOWED_ORIGINS is ignored for security.'
      );
    }
  }

  return allowed;
}

const ALLOWED_ORIGIN_SET = buildAllowedOrigins();

function getRequestHost(req: Request): string {
  const forwarded = req.headers['x-forwarded-host'];
  const raw = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string' && forwarded.trim()
    ? forwarded
    : req.headers.host || '';
  return String(raw).split(',')[0].trim().toLowerCase();
}

function isOriginAllowed(origin: string, req: Request): boolean {
  if (ALLOWED_ORIGIN_SET.has(origin)) return true;

  // Permit exact same-host origin (e.g. Cloud Run / preview web deployments)
  const requestHost = getRequestHost(req);
  if (requestHost) {
    try {
      const parsed = new URL(origin);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        parsed.host.toLowerCase() === requestHost
      ) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

function parsePositiveIntEnv(name: string, fallback: number, maxCap: number): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw) || raw < 1) return fallback;
  return Math.min(Math.floor(raw), maxCap);
}

const RATE_LIMIT_WINDOW_MS = parsePositiveIntEnv(
  'RATE_LIMIT_WINDOW_MS',
  60_000,
  3_600_000
);
const RATE_LIMIT_CHAT_MAX = parsePositiveIntEnv('RATE_LIMIT_CHAT_MAX', 15, 300);
const RATE_LIMIT_HEALTH_MAX = parsePositiveIntEnv(
  'RATE_LIMIT_HEALTH_MAX',
  60,
  600
);

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

function createIpRateLimiter(options: {
  keyPrefix: string;
  max: number;
  windowMs: number;
  messageEn: string;
  messageHi: string;
}) {
  const buckets = new Map<string, RateLimitBucket>();

  return (req: Request, res: Response, next: () => void) => {
    const now = Date.now();
    const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 100);
    const key = `${options.keyPrefix}:${clientIp}`;

    if (buckets.size > 1000) {
      for (const [k, b] of buckets.entries()) {
        if (b.resetAt <= now) buckets.delete(k);
      }
      if (buckets.size > 5000) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey) buckets.delete(oldestKey);
      }
    }

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, options.max - bucket.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > options.max) {
      const isHi = req.body?.language === 'hi';
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: isHi
          ? `${options.messageHi} कृपया ${retryAfterSeconds} सेकंड बाद पुनः प्रयास करें।`
          : `${options.messageEn} Please wait ${retryAfterSeconds}s and try again.`,
        code: 'RATE_LIMITED',
        retryAfterSeconds,
      });
      return;
    }

    next();
  };
}

const healthRateLimiter = createIpRateLimiter({
  keyPrefix: 'health',
  max: RATE_LIMIT_HEALTH_MAX,
  windowMs: RATE_LIMIT_WINDOW_MS,
  messageEn: 'Too many health check requests.',
  messageHi: 'बहुत अधिक अनुरोध भेजे गए हैं।',
});

const chatRateLimiter = createIpRateLimiter({
  keyPrefix: 'chat',
  max: RATE_LIMIT_CHAT_MAX,
  windowMs: RATE_LIMIT_WINDOW_MS,
  messageEn: 'Too many requests right now. Rate limit applied to protect the Gemini API quota.',
  messageHi: 'Gemini API कोटा सुरक्षित रखने के लिए अभी अनुरोध सीमित किए गए हैं।',
});

const app = express();
app.set('trust proxy', 1);

// Strict origin-allowlist CORS middleware for /api/* routes (never wildcard "*")
app.use('/api', (req: Request, res: Response, next) => {
  res.setHeader('Vary', 'Origin');
  const rawOrigin = req.headers.origin;

  if (typeof rawOrigin === 'string' && rawOrigin.trim().length > 0) {
    const normalized = normalizeOrigin(rawOrigin);
    if (!normalized || !isOriginAllowed(normalized, req)) {
      res.status(403).json({
        error: 'Origin is not permitted by CORS policy.',
        code: 'ORIGIN_FORBIDDEN',
      });
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', normalized);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset'
    );
    res.setHeader('Access-Control-Max-Age', '600');

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  } else if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
});

app.use(express.json({ limit: '25mb' }));

app.get('/api/health', healthRateLimiter, (_req: Request, res: Response) => {
  const availableModels = getAvailableChatModels();
  const modelStatus: Record<string, { cooldownSecondsLeft: number; isDaily: boolean }> = {};
  for (const model of FREE_TIER_MODEL_CHAIN) {
    const secs = getCooldownSecondsForKey(model);
    modelStatus[model] = {
      cooldownSecondsLeft: secs,
      isDaily: Boolean(secs > 0 && modelCooldowns.get(model)?.isDaily),
    };
  }
  res.json({
    ok: true,
    apiKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    model: MODEL_NAME,
    fallbackModel: FREE_TIER_MODEL_CHAIN[1] ?? null,
    activeModel: availableModels[0] ?? null,
    googleSearchGrounding: true,
    googleSearchCooldownSecondsLeft: getCooldownSecondsForKey('google_search'),
    cooldownSecondsLeft: getRemainingCooldownSeconds(),
    modelStatus,
  });
});

app.post('/api/chat', chatRateLimiter, async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as ChatRequestBody;

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    res.status(400).json({ error: 'Please provide at least one message.' });
    return;
  }

  if (body.messages.length > MAX_MESSAGES) {
    res.status(400).json({
      error: `Conversation history exceeds the maximum of ${MAX_MESSAGES} messages. Please start a new chat.`,
    });
    return;
  }

  const language: LanguageMode =
    body.language === 'en' || body.language === 'hi' ? body.language : 'auto';

  const validTopics = new Set<TopicMode>([
    'general',
    'education',
    'technology',
    'science',
    'knowledge',
    'files',
  ]);
  const topic: TopicMode =
    body.topic && validTopics.has(body.topic) ? body.topic : 'general';
  const simpleMode = Boolean(body.simpleMode);
  const webSearch = Boolean(body.webSearch);
  const documentMode: 'summary' | 'qa' | undefined =
    body.documentMode === 'summary' || body.documentMode === 'qa'
      ? body.documentMode
      : undefined;
  const deviceContext = sanitizeDeviceContext(body.deviceContext);
  const memories = sanitizeMemories(body.memories);
  const personalization = sanitizePersonalization(body.personalization);
  const lastUserMsg = [...body.messages]
    .reverse()
    .find((m) => m?.role === 'user' && typeof m.content === 'string');
  const searchFallbackUrl = webSearch
    ? buildGoogleSearchFallbackUrl(lastUserMsg?.content ?? '')
    : undefined;

  type ContentBlock =
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'document'; mime_type: string; data: string };

  type StepInput =
    | { type: 'user_input'; content: ContentBlock[] }
    | { type: 'model_output'; content: ContentBlock[] };

  const steps: StepInput[] = [];

  for (let i = 0; i < body.messages.length; i++) {
    const msg = body.messages[i];
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) {
      res.status(400).json({ error: 'Invalid message role in request.' });
      return;
    }

    const text = typeof msg.content === 'string' ? msg.content.trim() : '';
    if (text.length > MAX_TEXT_LENGTH) {
      res.status(400).json({
        error: 'A message is too long. Please shorten it and try again.',
      });
      return;
    }

    const contentBlocks: ContentBlock[] = [];

    if (msg.role === 'user' && Array.isArray(msg.attachments)) {
      if (msg.attachments.length > MAX_ATTACHMENTS_PER_MESSAGE) {
        res.status(400).json({
          error: `Please attach at most ${MAX_ATTACHMENTS_PER_MESSAGE} files per message.`,
        });
        return;
      }

      for (const att of msg.attachments) {
        if (!att || typeof att !== 'object') continue;
        const safeName = sanitizeFileName(att.name);

        if (att.kind === 'image') {
          if (
            typeof att.mimeType !== 'string' ||
            !ALLOWED_IMAGE_MIMES.has(att.mimeType)
          ) {
            res.status(400).json({
              error: `Unsupported image type for "${safeName}". Please use PNG, JPEG, WebP, or GIF.`,
            });
            return;
          }
          if (typeof att.data !== 'string' || !att.data.trim()) {
            continue;
          }
          if (estimateBase64Bytes(att.data) > MAX_ATTACHMENT_BYTES) {
            res.status(400).json({
              error: `Image "${safeName}" is too large. Please upload images under 10 MB.`,
            });
            return;
          }
          contentBlocks.push({
            type: 'image',
            mime_type: att.mimeType,
            data: att.data.trim(),
          });
        } else if (att.kind === 'pdf') {
          if (
            typeof att.mimeType !== 'string' ||
            !ALLOWED_DOC_MIMES.has(att.mimeType)
          ) {
            res.status(400).json({
              error: `Unsupported document type for "${safeName}". Please upload a valid PDF.`,
            });
            return;
          }
          if (typeof att.data !== 'string' || !att.data.trim()) {
            continue;
          }
          if (estimateBase64Bytes(att.data) > MAX_ATTACHMENT_BYTES) {
            res.status(400).json({
              error: `PDF "${safeName}" is too large. Please upload PDFs under 10 MB.`,
            });
            return;
          }
          contentBlocks.push({
            type: 'document',
            mime_type: att.mimeType,
            data: att.data.trim(),
          });
        } else if (att.kind === 'text' || att.kind === 'docx') {
          const docText =
            typeof att.textContent === 'string'
              ? att.textContent.slice(0, MAX_TEXT_DOC_CHARS)
              : '';
          if (docText.trim()) {
            contentBlocks.push({
              type: 'text',
              text: `Attached ${att.kind === 'docx' ? 'Word (DOCX) ' : ''}document "${safeName}":\n---\n${docText}\n---`,
            });
          }
        }
      }
    }

    if (text) {
      contentBlocks.push({ type: 'text', text });
    } else if (contentBlocks.length > 0 && msg.role === 'user') {
      contentBlocks.push({
        type: 'text',
        text: 'Please analyze and explain this attachment clearly.',
      });
    }

    if (contentBlocks.length === 0) {
      continue;
    }

    steps.push({
      type: msg.role === 'user' ? 'user_input' : 'model_output',
      content: contentBlocks,
    });
  }

  if (steps.length === 0) {
    res.status(400).json({ error: 'Message content cannot be empty.' });
    return;
  }

  // Fast check: for Web Search grounding, respect its dedicated cooldown without blocking normal chat
  if (webSearch) {
    const searchCooldown = getCooldownSecondsForKey('google_search');
    if (searchCooldown > 0) {
      const isDaily = Boolean(modelCooldowns.get('google_search')?.isDaily);
      res.setHeader('Retry-After', String(Math.min(searchCooldown, 3600)));
      res.status(429).json({
        error: getQuotaErrorMessage(language, searchCooldown, isDaily, true),
        code: isDaily ? 'DAILY_QUOTA_EXHAUSTED' : 'QUOTA_EXHAUSTED',
        retryAfterSeconds: searchCooldown,
        searchFallbackUrl,
      });
      return;
    }
  }

  // Fast check: only reject if ALL free-tier chat models are currently in cooldown
  const availableModels = getAvailableChatModels();
  if (availableModels.length === 0) {
    const cooldownLeft = getRemainingCooldownSeconds();
    const anyDaily = FREE_TIER_MODEL_CHAIN.every(
      (m) => Boolean(modelCooldowns.get(m)?.isDaily)
    );
    res.setHeader('Retry-After', String(Math.min(cooldownLeft, 3600)));
    res.status(429).json({
      error: getQuotaErrorMessage(language, cooldownLeft, anyDaily, false),
      code: anyDaily ? 'DAILY_QUOTA_EXHAUSTED' : 'QUOTA_EXHAUSTED',
      retryAfterSeconds: cooldownLeft,
      searchFallbackUrl,
    });
    return;
  }

  // Deduplicate accidental rapid double-submissions & concurrent identical in-flight requests
  const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
  const fingerprint = crypto
    .createHash('sha256')
    .update(JSON.stringify({ steps: steps.slice(-2), language, topic, simpleMode, webSearch }))
    .digest('hex');
  const inFlightKey = `${clientIp}:${fingerprint}`;
  const previous = recentRequestsByIp.get(clientIp);
  const now = Date.now();
  if (
    inFlightRequests.has(inFlightKey) ||
    (previous &&
      previous.fingerprint === fingerprint &&
      now - previous.at < DUPLICATE_REQUEST_WINDOW_MS)
  ) {
    res.setHeader('Retry-After', '3');
    res.status(429).json({
      error:
        language === 'hi'
          ? 'वही संदेश अभी प्रोसेस हो रहा है या तुरंत भेजा गया है। कृपया 3 सेकंड रुकें।'
          : 'The same request is already in progress or was just sent. Please wait 3 seconds.',
      code: 'RATE_LIMITED',
      retryAfterSeconds: 3,
    });
    return;
  }
  inFlightRequests.add(inFlightKey);
  recentRequestsByIp.set(clientIp, { fingerprint, at: now });
  if (recentRequestsByIp.size > 500) {
    for (const [ip, entry] of recentRequestsByIp.entries()) {
      if (now - entry.at > 60_000) recentRequestsByIp.delete(ip);
    }
  }

  const ai = getGeminiClient();
  if (!ai) {
    inFlightRequests.delete(inFlightKey);
    res.status(500).json({
      error:
        language === 'hi'
          ? 'सर्वर पर Gemini API key सेट नहीं है। कृपया Settings > Secrets में जोड़ें।'
          : 'No Gemini API key is configured on the server. Please add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  // NOTE: Listen on res (NOT req) — in Node 18+/22+ Express, req emits 'close'
  // immediately once express.json() finishes reading the POST body.
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const safeWrite = (chunk: string) => {
    if (clientClosed || res.writableEnded || res.destroyed) return;
    try {
      res.write(chunk);
    } catch {
      clientClosed = true;
    }
  };

  const sendEvent = (payload: Record<string, unknown>) => {
    safeWrite(`data: ${JSON.stringify(payload)}\n\n`);
  };

  // Send immediate SSE comment to open the stream and keep proxy connections alive
  safeWrite(': connected\n\n');
  const keepAlive = setInterval(() => {
    safeWrite(': ping\n\n');
  }, 12000);

  let activeAttemptModel: SupportedFreeModel = availableModels[0];

  try {
    const systemInstruction = buildSystemInstruction(
      language,
      topic,
      simpleMode,
      webSearch,
      deviceContext,
      documentMode,
      memories,
      personalization
    );

    if (webSearch) {
      // Use unary Interactions call when Web Search grounding is enabled so all
      // url_citation annotations and google_search_result steps are captured intact.
      const searchModel: SupportedFreeModel = availableModels[0];
      activeAttemptModel = searchModel;
      let interaction;
      try {
        interaction = await ai.interactions.create(
          {
            model: searchModel,
            input: steps,
            system_instruction: systemInstruction,
            tools: [{ type: 'google_search' }],
            generation_config: {
              thinking_level: getThinkingLevelForModel(searchModel),
            },
            store: false,
          },
          { maxRetries: 0, timeout: 25000 }
        );
      } catch (searchErr) {
        if (isQuotaError(searchErr)) {
          const { isDaily, retrySeconds } = isDailyQuotaExhaustion(searchErr);
          // Cool down only google_search grounding, NEVER block normal chat!
          setCooldownForKey('google_search', retrySeconds, isDaily, 'search_quota');
        }
        throw searchErr;
      }

      if (clientClosed) return;

      const text =
        typeof interaction.output_text === 'string'
          ? interaction.output_text
          : '';
      const sources = extractSearchSources(interaction);

      if (sources.length > 0) {
        sendEvent({ type: 'sources', sources });
      }

      if (!text.trim()) {
        sendEvent({
          type: 'error',
          status: 502,
          code: 'EMPTY_RESPONSE',
          searchFallbackUrl,
          message:
            language === 'hi'
              ? 'वेब खोज से उत्तर प्राप्त नहीं हो सका। आप नीचे दिए गए लिंक से सीधे Google Search खोल सकते हैं।'
              : 'Could not retrieve a grounded web summary right now. You can open Google Search directly below.',
        });
      } else {
        sendEvent({ type: 'delta', text });
        sendEvent({ type: 'done' });
      }
      return;
    }

    const runStreamAttempt = async (
      model: SupportedFreeModel,
      thinkingLevel: 'minimal' | 'low'
    ): Promise<{ streamedText: string; streamError: unknown | null }> => {
      const stream = await ai.interactions.create(
        {
          model,
          input: steps,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: thinkingLevel,
          },
          stream: true,
          store: false,
        },
        { maxRetries: 0, timeout: 25000 }
      );

      let streamedText = '';
      let streamError: unknown | null = null;

      for await (const event of stream) {
        if (clientClosed) break;

        if (event.event_type === 'error') {
          const evError = (
            event as { error?: { message?: string; code?: string | number; status?: number } }
          ).error;
          const err = new Error(
            evError?.message || `Upstream stream error from ${model}`
          ) as Error & { status?: number; code?: string | number };
          if (evError?.status) err.status = evError.status;
          if (evError?.code) err.code = evError.code;
          streamError = err;
          break;
        }

        if (
          event.event_type === 'step.delta' &&
          event.delta &&
          event.delta.type === 'text' &&
          event.delta.text
        ) {
          streamedText += event.delta.text;
          sendEvent({ type: 'delta', text: event.delta.text });
        }
      }

      return { streamedText, streamError };
    };

    let result: { streamedText: string; streamError: unknown | null } = {
      streamedText: '',
      streamError: null,
    };
    let lastError: unknown = null;

    // Try each healthy free-tier model with bounded exponential backoff ONLY on transient 429s.
    // Daily quota exhaustion cools down that specific model immediately and moves to the fallback model.
    for (const candidateModel of availableModels) {
      if (clientClosed) break;
      activeAttemptModel = candidateModel;
      const thinkingLevel = getThinkingLevelForModel(candidateModel);
      let modelSucceeded = false;

      for (let attempt = 0; attempt <= MAX_BACKOFF_RETRIES; attempt++) {
        if (clientClosed) break;
        try {
          result = await runStreamAttempt(candidateModel, thinkingLevel);
          if (!result.streamError || result.streamedText.trim()) {
            modelSucceeded = true;
            break;
          }
          lastError = result.streamError;
        } catch (attemptErr) {
          lastError = attemptErr;
          result = { streamedText: '', streamError: attemptErr };
        }

        // Stop immediately on auth (401/403) or invalid request (400) — never retry or fallback
        const { status: errStatus } = getErrorStatusAndMessage(lastError);
        if (errStatus === 400 || errStatus === 401 || errStatus === 403) {
          throw lastError;
        }

        // Handle 404 MODEL_NOT_FOUND by cooling down this model and trying fallback
        if (errStatus === 404) {
          setCooldownForKey(candidateModel, 600, false, 'model_not_found');
          break;
        }

        // Handle 429 / RESOURCE_EXHAUSTED
        if (isQuotaError(lastError)) {
          const { isDaily, retrySeconds } = isDailyQuotaExhaustion(lastError);
          if (isDaily) {
            console.warn(
              `[MOANA /api/chat] ${candidateModel} daily free quota exhausted (~${retrySeconds}s); routing to next free-tier model if available.`
            );
            setCooldownForKey(candidateModel, retrySeconds, true, 'daily_quota');
            break; // Never waste retries hammering a daily-exhausted model
          }
          if (attempt < MAX_BACKOFF_RETRIES && retrySeconds <= 8) {
            const delayMs = Math.max(getBackoffDelayMs(attempt), retrySeconds * 1000);
            console.warn(
              `[MOANA /api/chat] ${candidateModel} transient 429; backoff retry ${attempt + 1}/${MAX_BACKOFF_RETRIES} in ${delayMs}ms`
            );
            await sleep(Math.min(delayMs, BACKOFF_MAX_MS));
            continue;
          }
          setCooldownForKey(candidateModel, retrySeconds, false, 'rate_limit');
          break;
        }

        // Handle transient 500 / 503 with at most 1 short backoff retry before fallback
        if (isTransientServerError(lastError) && attempt === 0) {
          const delayMs = getBackoffDelayMs(0);
          console.warn(
            `[MOANA /api/chat] ${candidateModel} transient upstream error (${errStatus || 'network'}); retrying once in ${delayMs}ms`
          );
          await sleep(delayMs);
          continue;
        }

        // Non-retryable or exhausted retries for this model -> move to fallback
        break;
      }

      if (modelSucceeded || result.streamedText.trim()) {
        break;
      }
    }

    if (clientClosed) {
      return;
    }

    if (result.streamError && !result.streamedText.trim()) {
      throw result.streamError;
    }

    if (!result.streamedText.trim()) {
      sendEvent({
        type: 'error',
        status: 502,
        code: 'EMPTY_RESPONSE',
        message:
          language === 'hi'
            ? 'मॉडल से खाली उत्तर मिला। कृपया अपना प्रश्न दोबारा पूछें।'
            : 'MOANA received an empty reply from the model. Please try asking again.',
      });
    } else {
      sendEvent({ type: 'done' });
    }
  } catch (err) {
    console.error('[MOANA /api/chat error]', err);
    const mapped = mapErrorForClient(err, language, {
      isSearch: webSearch,
      model: activeAttemptModel,
    });
    if (!clientClosed) {
      sendEvent({
        type: 'error',
        status: mapped.status,
        code: mapped.code,
        retryAfterSeconds: mapped.retryAfterSeconds,
        searchFallbackUrl,
        message: mapped.message,
      });
    }
  } finally {
    inFlightRequests.delete(inFlightKey);
    clearInterval(keepAlive);
    if (!res.writableEnded) {
      res.end();
    }
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MOANA AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
