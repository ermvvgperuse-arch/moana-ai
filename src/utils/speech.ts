import {
  isNativeApp,
  speakNativeText,
  stopNativeSpeaking,
} from './nativePlatform';

export type VoiceLocale = 'hi-IN' | 'en-IN';

export interface VoiceSettings {
  enabled: boolean;
  autoSpeak: boolean;
  preferredLocale: VoiceLocale;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  enabled: true,
  autoSpeak: false,
  preferredLocale: 'en-IN',
};

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  if (isNativeApp()) return true;
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Explicitly asks for microphone permission via MediaDevices when available
 * and immediately stops the preview tracks so SpeechRecognition can own the mic
 * cleanly on Android Chrome.
 */
export async function ensureMicrophonePermission(): Promise<{
  granted: boolean;
  error?: string;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    // Some WebViews omit getUserMedia even when SpeechRecognition handles prompts directly.
    return { granted: true };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) {
      track.stop();
    }
    return { granted: true };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        granted: false,
        error:
          'Microphone permission denied. Please allow microphone access in your browser settings and try again. (माइक्रोफ़ोन की अनुमति नहीं मिली।)',
      };
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return {
        granted: false,
        error:
          'No microphone was found on this device. You can keep using normal text chat.',
      };
    }
    return {
      granted: false,
      error:
        'Could not access the microphone right now. Please check permissions or use text chat.',
    };
  }
}

export function createRecognitionInstance(
  lang: VoiceLocale
): SpeechRecognitionLike | null {
  const Ctor = getSpeechRecognitionConstructor();
  if (!Ctor) return null;

  const recognition = new Ctor();
  recognition.lang = lang;
  // continuous=false is far more reliable on Android Chrome (avoids repeated transcript duplication)
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  return recognition;
}

export function mapRecognitionError(code: string, lang: VoiceLocale): string {
  const isHi = lang === 'hi-IN';
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return isHi
        ? 'माइक्रोफ़ोन की अनुमति अस्वीकार की गई है। कृपया ब्राउज़र सेटिंग में माइक्रोफ़ोन की अनुमति दें।'
        : 'Microphone permission was blocked. Please allow microphone access in your browser settings.';
    case 'no-speech':
      return isHi
        ? 'कोई आवाज़ सुनाई नहीं दी। कृपया थोड़ा स्पष्ट बोलकर दोबारा प्रयास करें।'
        : 'No speech was detected. Please tap the mic and try speaking clearly.';
    case 'audio-capture':
      return isHi
        ? 'माइक्रोफ़ोन उपलब्ध नहीं है। कृपया डिवाइस की जाँच करें।'
        : 'No working microphone was detected on this device.';
    case 'network':
      return isHi
        ? 'आवाज़ पहचानने के लिए नेटवर्क कनेक्शन आवश्यक है। कृपया इंटरनेट जाँचें।'
        : 'A network error interrupted voice recognition. You can continue using text chat.';
    case 'language-not-supported':
      return isHi
        ? 'यह ब्राउज़र चयनित भाषा की वॉइस पहचान का समर्थन नहीं करता।'
        : 'The selected speech language is not supported by this browser.';
    default:
      return isHi
        ? 'वॉइस इनपुट में समस्या आई। कृपया फिर प्रयास करें या टाइप करके पूछें।'
        : 'Voice input stopped unexpectedly. Please try again or type your message.';
  }
}

export function containsDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

/**
 * Removes Markdown syntax so SpeechSynthesis reads answers aloud naturally.
 */
export function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\|/g, ', ')
    .replace(/[*_~>#]/g, '')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function splitIntoSpeechChunks(text: string, maxLen = 200): string[] {
  if (text.length <= maxLen) return [text];

  const sentences = text.match(/[^.!?।]+[.!?।]*/g) ?? [text];
  const chunks: string[] = [];
  let current = '';

  for (const raw of sentences) {
    const piece = raw.trim();
    if (!piece) continue;
    if ((current + ' ' + piece).trim().length <= maxLen) {
      current = (current + ' ' + piece).trim();
    } else {
      if (current) chunks.push(current);
      if (piece.length <= maxLen) {
        current = piece;
      } else {
        // Hard-wrap extremely long sentences on word boundaries for Android Chrome TTS stability
        const words = piece.split(/\s+/);
        let buf = '';
        for (const w of words) {
          if ((buf + ' ' + w).trim().length <= maxLen) {
            buf = (buf + ' ' + w).trim();
          } else {
            if (buf) chunks.push(buf);
            buf = w;
          }
        }
        current = buf;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function pickVoiceForLocale(locale: VoiceLocale): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const exact = voices.find(
    (v) => v.lang.toLowerCase() === locale.toLowerCase()
  );
  if (exact) return exact;

  const prefix = locale.split('-')[0].toLowerCase();
  const sameLang = voices.find((v) =>
    v.lang.toLowerCase().startsWith(`${prefix}-`)
  );
  if (sameLang) return sameLang;

  const loose = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (loose) return loose;

  return null;
}

let activeSessionToken = 0;

export function stopSpeaking(): void {
  activeSessionToken++;
  if (isNativeApp()) {
    void stopNativeSpeaking();
    return;
  }
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore synth cancel errors on restricted WebViews
  }
}

export function speakText(
  rawText: string,
  locale: VoiceLocale,
  callbacks: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (message: string) => void;
  }
): void {
  const cleaned = stripMarkdownForSpeech(rawText);
  if (!cleaned) {
    callbacks.onEnd?.();
    return;
  }

  if (isNativeApp()) {
    stopSpeaking();
    void speakNativeText(cleaned, locale, callbacks);
    return;
  }

  if (!isSpeechSynthesisSupported()) {
    callbacks.onError?.(
      'Text-to-speech is not supported in this browser.'
    );
    return;
  }

  stopSpeaking();
  const sessionToken = activeSessionToken;
  const chunks = splitIntoSpeechChunks(cleaned, 200);
  const voice = pickVoiceForLocale(locale);

  let idx = 0;
  let started = false;

  const speakNext = () => {
    if (sessionToken !== activeSessionToken) return;
    if (idx >= chunks.length) {
      callbacks.onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[idx]);
    utterance.lang = locale;
    utterance.rate = 0.98;
    utterance.pitch = 1.0;
    if (voice) utterance.voice = voice;

    utterance.onstart = () => {
      if (sessionToken !== activeSessionToken) return;
      if (!started) {
        started = true;
        callbacks.onStart?.();
      }
    };

    utterance.onend = () => {
      if (sessionToken !== activeSessionToken) return;
      idx++;
      speakNext();
    };

    utterance.onerror = (ev) => {
      if (sessionToken !== activeSessionToken) return;
      // Ignore intentional cancel/interrupted errors triggered by stopSpeaking
      if (ev.error === 'canceled' || ev.error === 'interrupted') {
        callbacks.onEnd?.();
        return;
      }
      callbacks.onError?.(
        locale === 'hi-IN'
          ? 'आवाज़ चलाने में समस्या आई।'
          : 'Could not play audio aloud in this browser.'
      );
      callbacks.onEnd?.();
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      callbacks.onError?.('Could not start speech playback.');
      callbacks.onEnd?.();
    }
  };

  speakNext();
}
