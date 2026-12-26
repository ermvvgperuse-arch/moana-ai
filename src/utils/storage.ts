import type {
  Conversation,
  LanguageMode,
  PersonalizationSettings,
  ThemeMode,
} from '../types';
import {
  DEFAULT_VOICE_SETTINGS,
  type VoiceSettings,
} from './speech';
import { saveOrShareBlob } from './nativePlatform';

const CONVERSATIONS_KEY = 'moana_ai_conversations_v1';
const THEME_KEY = 'moana_ai_theme_v1';
const LANGUAGE_KEY = 'moana_ai_language_v1';
const SIMPLE_MODE_KEY = 'moana_ai_simple_mode_v1';
const VOICE_SETTINGS_KEY = 'moana_ai_voice_settings_v1';
const LIVE_CLOCK_KEY = 'moana_ai_live_clock_v1';
const PERSONALIZATION_KEY = 'moana_ai_personalization_v1';

export const DEFAULT_PERSONALIZATION_SETTINGS: PersonalizationSettings = {
  enabled: false,
  responseLanguage: 'both',
  responseStyle: 'simple',
  customInstructions: '',
  updatedAt: 0,
};

export function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(CONVERSATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is Conversation =>
        c &&
        typeof c.id === 'string' &&
        typeof c.title === 'string' &&
        Array.isArray(c.messages)
    );
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]): void {
  try {
    localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations));
  } catch {
    // If localStorage quota is exceeded by large base64 attachments, strip heavy binaries
    // so conversation text history is still reliably saved.
    try {
      const compact = conversations.map((conv) => ({
        ...conv,
        messages: conv.messages.map((msg) => ({
          ...msg,
          attachments: msg.attachments?.map((att) =>
            att.kind === 'text'
              ? {
                  ...att,
                  textContent: att.textContent?.slice(0, 8000),
                }
              : {
                  id: att.id,
                  name: att.name,
                  mimeType: att.mimeType,
                  kind: att.kind,
                  size: att.size,
                  strippedFromStorage: true,
                }
          ),
        })),
      }));
      localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(compact));
    } catch {
      // Silently ignore if storage is completely unavailable
    }
  }
}

export function loadTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ) {
      return 'dark';
    }
  } catch {
    // Ignore storage read error
  }
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
}

export function loadLanguage(): LanguageMode {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved === 'auto' || saved === 'en' || saved === 'hi') return saved;
  } catch {
    // Ignore
  }
  return 'auto';
}

export function saveLanguage(language: LanguageMode): void {
  try {
    localStorage.setItem(LANGUAGE_KEY, language);
  } catch {
    // Ignore
  }
}

export function loadSimpleMode(): boolean {
  try {
    return localStorage.getItem(SIMPLE_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveSimpleMode(enabled: boolean): void {
  try {
    localStorage.setItem(SIMPLE_MODE_KEY, String(enabled));
  } catch {
    // Ignore
  }
}

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_KEY);
    if (!raw) return DEFAULT_VOICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_VOICE_SETTINGS.enabled,
      autoSpeak:
        typeof parsed.autoSpeak === 'boolean'
          ? parsed.autoSpeak
          : DEFAULT_VOICE_SETTINGS.autoSpeak,
      preferredLocale:
        parsed.preferredLocale === 'hi-IN' || parsed.preferredLocale === 'en-IN'
          ? parsed.preferredLocale
          : DEFAULT_VOICE_SETTINGS.preferredLocale,
    };
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

export function saveVoiceSettings(settings: VoiceSettings): void {
  try {
    localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore
  }
}

export function loadShowLiveClock(): boolean {
  try {
    const saved = localStorage.getItem(LIVE_CLOCK_KEY);
    if (saved === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function saveShowLiveClock(enabled: boolean): void {
  try {
    localStorage.setItem(LIVE_CLOCK_KEY, String(enabled));
  } catch {
    // Ignore
  }
}

export function loadPersonalizationSettings(): PersonalizationSettings {
  try {
    const raw = localStorage.getItem(PERSONALIZATION_KEY);
    if (!raw) return { ...DEFAULT_PERSONALIZATION_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<PersonalizationSettings>;
    const lang =
      parsed.responseLanguage === 'hi' ||
      parsed.responseLanguage === 'en' ||
      parsed.responseLanguage === 'both'
        ? parsed.responseLanguage
        : DEFAULT_PERSONALIZATION_SETTINGS.responseLanguage;
    const style =
      parsed.responseStyle === 'simple' ||
      parsed.responseStyle === 'detailed' ||
      parsed.responseStyle === 'professional' ||
      parsed.responseStyle === 'teacher'
        ? parsed.responseStyle
        : DEFAULT_PERSONALIZATION_SETTINGS.responseStyle;
    const customInstructions =
      typeof parsed.customInstructions === 'string'
        ? parsed.customInstructions.slice(0, 600)
        : '';
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_PERSONALIZATION_SETTINGS.enabled,
      responseLanguage: lang,
      responseStyle: style,
      customInstructions,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return { ...DEFAULT_PERSONALIZATION_SETTINGS };
  }
}

export function savePersonalizationSettings(
  settings: PersonalizationSettings,
  isHi = false
): { ok: boolean; error?: string } {
  try {
    const sanitized: PersonalizationSettings = {
      enabled: Boolean(settings.enabled),
      responseLanguage:
        settings.responseLanguage === 'hi' ||
        settings.responseLanguage === 'en' ||
        settings.responseLanguage === 'both'
          ? settings.responseLanguage
          : 'both',
      responseStyle:
        settings.responseStyle === 'simple' ||
        settings.responseStyle === 'detailed' ||
        settings.responseStyle === 'professional' ||
        settings.responseStyle === 'teacher'
          ? settings.responseStyle
          : 'simple',
      customInstructions: String(settings.customInstructions || '').slice(0, 600),
      updatedAt: Date.now(),
    };
    localStorage.setItem(PERSONALIZATION_KEY, JSON.stringify(sanitized));
    if (localStorage.getItem(PERSONALIZATION_KEY) === null) {
      return {
        ok: false,
        error: isHi
          ? 'पसंद सहेजने की पुष्टि नहीं हो सकी। कृपया ब्राउज़र स्टोरेज अनुमति जाँचें।'
          : 'Could not confirm your preferences were saved. Please check browser storage permissions.',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: isHi
        ? 'इस डिवाइस पर लोकल स्टोरेज उपलब्ध नहीं है — पसंद सहेजी नहीं जा सकी।'
        : 'Local storage is unavailable on this device — preferences could not be saved.',
    };
  }
}

export function exportConversationAsMarkdown(conversation: Conversation): void {
  const lines: string[] = [
    `# ${conversation.title}`,
    `Exported from MOANA AI · ${new Date(conversation.updatedAt).toLocaleString()}`,
    '',
    '---',
    '',
  ];

  for (const msg of conversation.messages) {
    lines.push(msg.role === 'user' ? '### You' : '### MOANA');
    if (msg.attachments && msg.attachments.length > 0) {
      lines.push(
        `Attachments: ${msg.attachments.map((a) => a.name).join(', ')}`
      );
      lines.push('');
    }
    lines.push(msg.content);
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const safeName = conversation.title
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  void saveOrShareBlob(
    blob,
    `${safeName || 'moana-chat'}.md`,
    'text/markdown',
    'MOANA AI Chat Export'
  );
}
