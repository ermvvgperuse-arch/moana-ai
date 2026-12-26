import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { QueueStrategy, TextToSpeech } from '@capacitor-community/text-to-speech';

/**
 * Returns true when running inside a packaged native Capacitor app (Android/iOS).
 * Always returns false in standard web browsers so existing web behavior stays intact.
 */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

function sanitizeNativeFileName(name: string): string {
  const cleaned = String(name || 'moana-export')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return cleaned || 'moana-export';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Failed to encode file data.'));
        return;
      }
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file data.'));
    reader.readAsDataURL(blob);
  });
}

function triggerWebBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Saves/shares a generated Blob file (JPG, PNG, PDF, TXT, MD).
 * - On web browsers: uses the existing <a download> flow unchanged.
 * - On native Android (Capacitor): writes to app cache and opens the native
 *   Android share/save sheet (no broad legacy storage permission required).
 */
export async function saveOrShareBlob(
  blob: Blob,
  fileName: string,
  _mimeType?: string,
  dialogTitle?: string
): Promise<{ mode: 'native-share' | 'web-download'; ok: boolean; error?: string }> {
  const safeName = sanitizeNativeFileName(fileName);

  if (!isNativeApp()) {
    triggerWebBlobDownload(blob, safeName);
    return { mode: 'web-download', ok: true };
  }

  try {
    const base64Data = await blobToBase64(blob);
    await Filesystem.writeFile({
      path: safeName,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    });
    const uriResult = await Filesystem.getUri({
      path: safeName,
      directory: Directory.Cache,
    });
    await Share.share({
      title: dialogTitle || safeName,
      url: uriResult.uri,
      dialogTitle: dialogTitle || 'Save or share file',
    });
    return { mode: 'native-share', ok: true };
  } catch (err) {
    // User cancelling the share sheet is not a fatal failure
    const message = err instanceof Error ? err.message : String(err || '');
    if (/cancel/i.test(message)) {
      return { mode: 'native-share', ok: true };
    }
    return {
      mode: 'native-share',
      ok: false,
      error: message || 'Could not save or share file on Android.',
    };
  }
}

/**
 * Opens an external http/https URL in Android Chrome Custom Tabs when running
 * inside Capacitor, keeping WebView navigation isolated to MOANA AI.
 */
export async function openExternalUrl(rawUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (isNativeApp()) {
      await Browser.open({ url: parsed.toString() });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

let activePartialListener: PluginListenerHandle | null = null;
let activeStateListener: PluginListenerHandle | null = null;

async function cleanupNativeSpeechListeners(): Promise<void> {
  try {
    await activePartialListener?.remove();
  } catch {
    // Ignore listener cleanup errors
  }
  activePartialListener = null;
  try {
    await activeStateListener?.remove();
  } catch {
    // Ignore listener cleanup errors
  }
  activeStateListener = null;
}

export async function isNativeSpeechAvailable(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const res = await SpeechRecognition.available();
    return Boolean(res.available);
  } catch {
    return false;
  }
}

export async function requestNativeSpeechPermission(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const status = await SpeechRecognition.checkPermissions();
    if (status.speechRecognition === 'granted') return true;
    const req = await SpeechRecognition.requestPermissions();
    return req.speechRecognition === 'granted';
  } catch {
    return false;
  }
}

export async function startNativeListening(options: {
  locale: 'hi-IN' | 'en-IN';
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): Promise<boolean> {
  if (!isNativeApp()) return false;

  const isHi = options.locale === 'hi-IN';
  const available = await isNativeSpeechAvailable();
  if (!available) {
    options.onError(
      isHi
        ? 'इस Android डिवाइस पर नेटिव वॉइस पहचान उपलब्ध नहीं है।'
        : 'Native speech recognition is not available on this Android device.'
    );
    options.onEnd();
    return false;
  }

  const permitted = await requestNativeSpeechPermission();
  if (!permitted) {
    options.onError(
      isHi
        ? 'माइक्रोफ़ोन की अनुमति अस्वीकार की गई है। कृपया Android Settings में अनुमति दें।'
        : 'Microphone permission was denied. Please allow it in Android Settings.'
    );
    options.onEnd();
    return false;
  }

  await cleanupNativeSpeechListeners();

  try {
    activePartialListener = await SpeechRecognition.addListener(
      'partialResults',
      (data) => {
        const best = data.matches?.[0]?.trim();
        if (best) options.onPartial?.(best);
      }
    );

    activeStateListener = await SpeechRecognition.addListener(
      'listeningState',
      (data) => {
        if (data.status === 'stopped') {
          void cleanupNativeSpeechListeners();
          options.onEnd();
        }
      }
    );

    const result = await SpeechRecognition.start({
      language: options.locale,
      maxResults: 1,
      popup: false,
      partialResults: true,
    });

    const finalText = result.matches?.[0]?.trim();
    if (finalText) {
      options.onFinal(finalText);
    }
    return true;
  } catch (err) {
    await cleanupNativeSpeechListeners();
    const msg = err instanceof Error ? err.message : '';
    options.onError(
      isHi
        ? msg
          ? `वॉइस इनपुट समस्या: ${msg}`
          : 'वॉइस इनपुट शुरू नहीं हो सका। आप टाइप करके पूछ सकते हैं।'
        : msg || 'Could not start voice input. You can continue using text chat.'
    );
    options.onEnd();
    return false;
  }
}

export async function stopNativeListening(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await SpeechRecognition.stop();
  } catch {
    // Ignore stop errors when already stopped
  } finally {
    await cleanupNativeSpeechListeners();
  }
}

export async function speakNativeText(
  text: string,
  locale: 'hi-IN' | 'en-IN',
  callbacks: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (message: string) => void;
  }
): Promise<void> {
  if (!isNativeApp()) return;
  try {
    callbacks.onStart?.();
    await TextToSpeech.speak({
      text,
      lang: locale,
      rate: 0.98,
      pitch: 1.0,
      volume: 1.0,
      queueStrategy: QueueStrategy.Flush,
    });
    callbacks.onEnd?.();
  } catch {
    callbacks.onError?.(
      locale === 'hi-IN'
        ? 'Android आवाज़ (TTS) चलाने में समस्या आई। कृपया डिवाइस TTS सेटिंग जाँचें।'
        : 'Could not play audio using Android Text-to-Speech. Please check device TTS settings.'
    );
    callbacks.onEnd?.();
  }
}

export async function stopNativeSpeaking(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await TextToSpeech.stop();
  } catch {
    // Ignore stop errors
  }
}
