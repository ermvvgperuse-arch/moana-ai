import type { MemoryCategory, MemoryItem, MemorySuggestion } from '../types';
import { makeId } from './files';

const MEMORY_STORAGE_KEY = 'moana_ai_memories_v1';
const MEMORY_ENABLED_KEY = 'moana_ai_memory_enabled_v1';
const MAX_MEMORIES = 50;
const MAX_MEMORY_VALUE_LEN = 240;

const SENSITIVE_PATTERNS: RegExp[] = [
  // Passwords, passcodes, PINs, OTPs, CVV
  /\b(password|passwd|pwd|passcode|pin\s*code|atm\s*pin|upi\s*pin|otp|one[- ]?time\s*password|cvv|cvc|security\s*code)\b/i,
  /(पासवर्ड|ओटीपी|सीवीवी|यूपीआई\s*पिन|एटीएम\s*पिन|पिन\s*कोड|गुप्त\s*कोड)/,
  // Payment / bank details
  /\b(credit\s*card|debit\s*card|card\s*number|bank\s*account|account\s*number|routing\s*number|iban|swift\s*code|ifsc|net\s*banking)\b/i,
  /(क्रेडिट\s*कार्ड|डेबिट\s*कार्ड|कार्ड\s*नंबर|बैंक\s*खाता|खाता\s*संख्या|आईएफएससी)/,
  // 13–19 digit card-like sequences (spaces or dashes allowed)
  /\b(?:\d[ -]*?){13,19}\b/,
  // Aadhaar (12 digits grouped or plain)
  /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/,
  /\b(aadhaar|aadhar|pan\s*card|pan\s*number|passport\s*number|ssn|social\s*security)\b/i,
  /(आधार|पैन\s*कार्ड|पैन\s*नंबर|पासपोर्ट\s*नंबर)/,
  // PAN format (India)
  /\b[A-Z]{5}\d{4}[A-Z]\b/,
  // SSN format (US)
  /\b\d{3}-\d{2}-\d{4}\b/,
  // API keys / tokens / secrets
  /\b(sk-[a-zA-Z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]+|api[-_ ]?key|secret[-_ ]?key|access[-_ ]?token|private[-_ ]?key|bearer\s+[A-Za-z0-9._-]{12,})\b/i,
];

export function containsSensitiveData(text: string): boolean {
  if (!text) return false;
  return SENSITIVE_PATTERNS.some((pattern) => pattern.test(text));
}

export function isMemoryStorageAvailable(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const probeKey = '__moana_mem_probe__';
    window.localStorage.setItem(probeKey, '1');
    const ok = window.localStorage.getItem(probeKey) === '1';
    window.localStorage.removeItem(probeKey);
    return ok;
  } catch {
    return false;
  }
}

export function loadMemoryEnabled(): boolean {
  try {
    const saved = window.localStorage.getItem(MEMORY_ENABLED_KEY);
    if (saved === 'false') return false;
    return true;
  } catch {
    return false;
  }
}

export function saveMemoryEnabled(enabled: boolean): { ok: boolean; error?: string } {
  try {
    if (!isMemoryStorageAvailable()) {
      return {
        ok: false,
        error: 'Memory storage is unavailable in this browser. Your setting could not be saved.',
      };
    }
    window.localStorage.setItem(MEMORY_ENABLED_KEY, String(enabled));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Could not save Memory setting because browser storage is full or blocked.',
    };
  }
}

export function loadMemories(): { items: MemoryItem[]; storageAvailable: boolean } {
  if (!isMemoryStorageAvailable()) {
    return { items: [], storageAvailable: false };
  }
  try {
    const raw = window.localStorage.getItem(MEMORY_STORAGE_KEY);
    if (!raw) return { items: [], storageAvailable: true };
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { items: [], storageAvailable: true };
    const validCats = new Set<MemoryCategory>(['name', 'language', 'preference', 'project']);
    const items = parsed
      .filter(
        (m): m is MemoryItem =>
          m &&
          typeof m.id === 'string' &&
          validCats.has(m.category) &&
          typeof m.label === 'string' &&
          typeof m.value === 'string' &&
          !containsSensitiveData(m.value)
      )
      .slice(0, MAX_MEMORIES);
    return { items, storageAvailable: true };
  } catch {
    return { items: [], storageAvailable: true };
  }
}

export function saveMemories(
  items: MemoryItem[],
  isHi = false
): { ok: boolean; error?: string } {
  try {
    if (!isMemoryStorageAvailable()) {
      return {
        ok: false,
        error: isHi
          ? 'इस ब्राउज़र में मेमोरी स्टोरेज उपलब्ध नहीं है, इसलिए जानकारी सहेजी नहीं जा सकी।'
          : 'Browser memory storage is unavailable, so this information was not saved.',
      };
    }
    const clean = items.slice(0, MAX_MEMORIES);
    window.localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(clean));
    // Verify write actually persisted
    const check = window.localStorage.getItem(MEMORY_STORAGE_KEY);
    if (check === null) {
      return {
        ok: false,
        error: isHi
          ? 'मेमोरी सहेजने की पुष्टि नहीं हो सकी। कृपया ब्राउज़र स्टोरेज अनुमति जाँचें।'
          : 'Could not confirm memory was saved. Please check browser storage permissions.',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: isHi
        ? 'ब्राउज़र स्टोरेज भर गया है या बंद है — मेमोरी सहेजी नहीं जा सकी।'
        : 'Browser storage is full or blocked — memory could not be saved.',
    };
  }
}

export function validateMemoryInput(
  value: string,
  isHi: boolean
): { ok: boolean; error?: string } {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2) {
    return {
      ok: false,
      error: isHi
        ? 'कृपया सहेजने के लिए कम से कम 2 अक्षर लिखें।'
        : 'Please enter at least 2 characters to save.',
    };
  }
  if (cleaned.length > MAX_MEMORY_VALUE_LEN) {
    return {
      ok: false,
      error: isHi
        ? `एक मेमोरी अधिकतम ${MAX_MEMORY_VALUE_LEN} अक्षरों की हो सकती है।`
        : `Each memory can be at most ${MAX_MEMORY_VALUE_LEN} characters.`,
    };
  }
  if (containsSensitiveData(cleaned)) {
    return {
      ok: false,
      error: isHi
        ? 'सुरक्षा के लिए पासवर्ड, OTP, कार्ड/बैंक विवरण, आधार, पैन या API कुंजी मेमोरी में सहेजे नहीं जाते।'
        : 'For your safety, passwords, OTPs, card/bank details, ID numbers, and API keys cannot be saved in Memory.',
    };
  }
  return { ok: true };
}

export function getCategoryLabel(category: MemoryCategory, isHi: boolean): string {
  switch (category) {
    case 'name':
      return isHi ? 'नाम' : 'Name';
    case 'language':
      return isHi ? 'भाषा' : 'Language';
    case 'preference':
      return isHi ? 'पसंद' : 'Preference';
    case 'project':
      return isHi ? 'प्रोजेक्ट' : 'Project';
  }
}

const EXCLUDED_NAME_WORDS = new Set([
  'happy', 'sad', 'tired', 'fine', 'good', 'great', 'here', 'back', 'ready', 'sorry',
  'asking', 'looking', 'trying', 'using', 'learning', 'studying', 'working', 'building',
  'making', 'going', 'coming', 'new', 'old', 'late', 'busy', 'free', 'from', 'in', 'a',
  'an', 'the', 'not', 'very', 'so', 'just', 'still', 'also', 'doing', 'getting', 'having',
  'student', 'teacher', 'developer', 'engineer', 'user', 'boy', 'girl',
]);

/**
 * Detects explicit, safe, non-sensitive personal details that the user may want
 * MOANA to remember. NEVER auto-saves — returns a suggestion so the UI can ask
 * for explicit permission first.
 */
export function detectMemorySuggestion(
  rawText: string,
  existing: MemoryItem[],
  isHi: boolean
): MemorySuggestion | null {
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (!text || text.length < 6 || text.length > 300) return null;
  if (containsSensitiveData(text)) return null;

  const isDuplicate = (category: MemoryCategory, value: string): boolean => {
    const norm = value.toLowerCase().trim();
    return existing.some(
      (m) => m.category === category && m.value.toLowerCase().trim() === norm
    );
  };

  // 1. Name (only when explicitly shared)
  const namePatterns = [
    /\b(?:my name is|call me|you can call me|i am called)\s+([A-Za-z][A-Za-z'-]{1,28}(?:\s+[A-Za-z][A-Za-z'-]{1,28})?)\b/i,
    /\bmera naam\s+([A-Za-z]{2,28}(?:\s+[A-Za-z]{2,28})?)\s+hai\b/i,
    /(?:मेरा नाम|मुझे)\s+([\u0900-\u097F]{2,25}(?:\s+[\u0900-\u097F]{2,25})?)\s*(?:है|बुलाएँ|कहकर बुलाएँ|कहें)/,
  ];
  for (const pat of namePatterns) {
    const m = text.match(pat);
    if (m?.[1]) {
      const candidate = m[1].trim();
      const firstWord = candidate.toLowerCase().split(/\s+/)[0];
      if (!EXCLUDED_NAME_WORDS.has(firstWord) && !isDuplicate('name', candidate)) {
        return {
          id: makeId(),
          category: 'name',
          label: isHi ? 'नाम' : 'Preferred name',
          value: candidate,
          sourceText: text,
        };
      }
    }
  }

  // 2. Language preference
  if (
    /\b(always reply in|please reply in|prefer|talk to me in|speak to me in|answer in|respond in)\s+(hindi|english|hinglish|simple english|simple hindi)\b/i.test(
      text
    ) ||
    /(हमेशा|मुझे)\s*(हिंदी|अंग्रेज़ी|अंग्रेजी|हिंग्लिश|सरल हिंदी|सरल अंग्रेज़ी)\s*में\s*(जवाब|उत्तर|बात|समझाना)/.test(
      text
    )
  ) {
    const langMatch = text.match(
      /(simple english|simple hindi|hindi|english|hinglish|सरल हिंदी|सरल अंग्रेज़ी|हिंदी|अंग्रेज़ी|अंग्रेजी|हिंग्लिश)/i
    );
    if (langMatch?.[1]) {
      const value = langMatch[1].trim();
      if (!isDuplicate('language', value)) {
        return {
          id: makeId(),
          category: 'language',
          label: isHi ? 'पसंदीदा भाषा' : 'Preferred language',
          value,
          sourceText: text,
        };
      }
    }
  }

  // 3. Learning / response preference
  const prefPatterns = [
    /\b(i prefer\s+[^.?!]{4,90}|remember that i like\s+[^.?!]{4,90}|always explain\s+[^.?!]{4,90})\b/i,
    /(मुझे\s+[^.?!।]{4,70}\s+पसंद\s+है|याद\s+रखना\s+कि\s+[^.?!।]{4,80})/,
  ];
  for (const pat of prefPatterns) {
    const m = text.match(pat);
    if (m?.[1]) {
      const value = m[1].trim().slice(0, MAX_MEMORY_VALUE_LEN);
      if (!containsSensitiveData(value) && !isDuplicate('preference', value)) {
        return {
          id: makeId(),
          category: 'preference',
          label: isHi ? 'उत्तर प्राथमिकता' : 'Preference',
          value,
          sourceText: text,
        };
      }
    }
  }

  // 4. Ongoing project details
  const projPatterns = [
    /\b(?:i am working on|i'm working on|i am building|i'm building|my project is|my current project is)\s+([^.?!]{4,110})/i,
    /(?:मैं|हम)\s+([^\n.?!।]{4,90})\s*(?:प्रोजेक्ट|ऐप|वेबसाइट|पर काम कर रहा हूँ|पर काम कर रही हूँ|बना रहा हूँ|बना रही हूँ)/,
  ];
  for (const pat of projPatterns) {
    const m = text.match(pat);
    if (m?.[1]) {
      const value = m[1].trim().slice(0, MAX_MEMORY_VALUE_LEN);
      if (!containsSensitiveData(value) && !isDuplicate('project', value)) {
        return {
          id: makeId(),
          category: 'project',
          label: isHi ? 'चालू प्रोजेक्ट' : 'Ongoing project',
          value,
          sourceText: text,
        };
      }
    }
  }

  return null;
}

/**
 * Selects only safe, relevant saved memories for the current conversation turn.
 */
export function selectRelevantMemories(
  memories: MemoryItem[],
  query: string,
  maxItems = 8
): MemoryItem[] {
  if (memories.length === 0) return [];
  const lowerQ = query.toLowerCase();

  const core = memories.filter(
    (m) => m.category === 'name' || m.category === 'language' || m.category === 'preference'
  );
  const projects = memories.filter((m) => m.category === 'project');

  const scoredProjects = projects
    .map((p) => {
      const words = p.value
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 3);
      const matches = words.reduce((acc, w) => (lowerQ.includes(w) ? acc + 1 : acc), 0);
      return { item: p, score: matches };
    })
    .sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt)
    .map((x) => x.item);

  return [...core.slice(0, 5), ...scoredProjects.slice(0, 3)].slice(0, maxItems);
}
