import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  MapPin,
  Menu,
  MessageSquare,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  Attachment,
  ChatMessage,
  Conversation,
  LanguageMode,
  MemoryCategory,
  MemoryItem,
  PersonalizationSettings,
  SearchSource,
  ThemeMode,
  TopicMode,
} from './types';
import { getTopicLabel } from './data/prompts';
import { formatFileSize, makeId } from './utils/files';
import {
  exportConversationAsMarkdown,
  loadConversations,
  loadLanguage,
  loadPersonalizationSettings,
  loadShowLiveClock,
  loadSimpleMode,
  loadTheme,
  loadVoiceSettings,
  saveConversations,
  saveLanguage,
  savePersonalizationSettings,
  saveShowLiveClock,
  saveSimpleMode,
  saveTheme,
  saveVoiceSettings,
} from './utils/storage';
import {
  containsDevanagari,
  createRecognitionInstance,
  ensureMicrophonePermission,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  mapRecognitionError,
  speakText,
  stopSpeaking,
  type SpeechRecognitionLike,
  type VoiceLocale,
  type VoiceSettings,
} from './utils/speech';
import {
  buildDeviceContextPayload,
  buildLocalTimeAnswer,
  buildVerifiedLocationReply,
  classifyTimeQuery,
  getDeviceTimeSnapshot,
  isLocationQuery,
  requestBrowserLocation,
  type DeviceLocation,
} from './utils/deviceContext';
import { MoanaEmblem, Sidebar } from './components/Sidebar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { Composer } from './components/Composer';
import { MarkdownMessage } from './components/MarkdownMessage';
import { ImageLightbox } from './components/ImageLightbox';
import { PhotoStudio } from './components/PhotoStudio';
import { DocumentStudio } from './components/DocumentStudio';
import { MemoryModal } from './components/MemoryModal';
import { PersonalizationModal } from './components/PersonalizationModal';
import { API_ENDPOINTS, buildApiUrl } from './utils/api';
import {
  isNativeApp,
  startNativeListening,
  stopNativeListening,
} from './utils/nativePlatform';
import {
  detectMemorySuggestion,
  getCategoryLabel,
  loadMemories,
  loadMemoryEnabled,
  saveMemories,
  saveMemoryEnabled,
  selectRelevantMemories,
  validateMemoryInput,
} from './utils/memory';

function deriveTitle(text: string, attachments: Attachment[]): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned) {
    return cleaned.length > 44 ? `${cleaned.slice(0, 44).trim()}…` : cleaned;
  }
  if (attachments.length > 0) {
    return attachments[0].name.slice(0, 44);
  }
  return 'New conversation';
}

function isSafeExternalUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function buildGoogleSearchUrl(query: string): string {
  const cleaned = query.trim().slice(0, 300);
  return `https://www.google.com/search?q=${encodeURIComponent(cleaned || 'MOANA AI search')}`;
}

function formatRetryWait(seconds: number, isHi: boolean): string {
  const s = Math.max(1, Math.ceil(seconds));
  if (s < 60) return isHi ? `${s} सेकंड` : `${s}s`;
  const m = Math.ceil(s / 60);
  if (m < 60) return isHi ? `${m} मिनट` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return isHi
    ? remM > 0
      ? `${h} घंटे ${remM} मिनट`
      : `${h} घंटे`
    : remM > 0
    ? `${h}h ${remM}m`
    : `${h}h`;
}

export default function App() {
  const [workspaceMode, setWorkspaceMode] = useState<'chat' | 'docs' | 'studio'>('chat');
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    loadConversations()
  );
  const [activeId, setActiveId] = useState<string | null>(() => {
    const initial = loadConversations();
    return initial.length > 0 ? initial[0].id : null;
  });
  const [topic, setTopic] = useState<TopicMode>('general');
  const [language, setLanguage] = useState<LanguageMode>(() => loadLanguage());
  const [simpleMode, setSimpleMode] = useState<boolean>(() => loadSimpleMode());
  const [webSearch, setWebSearch] = useState<boolean>(false);
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [inputValue, setInputValue] = useState('');
  const [draftAttachments, setDraftAttachments] = useState<Attachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number>(0);
  const [retrySecondsLeft, setRetrySecondsLeft] = useState<number>(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(
    null
  );
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() =>
    loadVoiceSettings()
  );
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [showLiveClock, setShowLiveClock] = useState<boolean>(() =>
    loadShowLiveClock()
  );
  const [clockNow, setClockNow] = useState<Date>(() => new Date());
  const [deviceLocation, setDeviceLocation] = useState<DeviceLocation | null>(
    null
  );
  const [locationBusy, setLocationBusy] = useState(false);
  const initialMemoryLoad = useMemo(() => loadMemories(), []);
  const [memories, setMemories] = useState<MemoryItem[]>(
    () => initialMemoryLoad.items
  );
  const [memoryStorageAvailable, setMemoryStorageAvailable] = useState<boolean>(
    () => initialMemoryLoad.storageAvailable
  );
  const [memoryStorageError, setMemoryStorageError] = useState<string | null>(
    null
  );
  const [memoryEnabled, setMemoryEnabled] = useState<boolean>(() =>
    loadMemoryEnabled()
  );
  const [memoryModalOpen, setMemoryModalOpen] = useState(false);
  const [personalization, setPersonalization] =
    useState<PersonalizationSettings>(() => loadPersonalizationSettings());
  const [personalizationModalOpen, setPersonalizationModalOpen] =
    useState(false);

  const speechSupported = useMemo(
    () => isNativeApp() || isSpeechRecognitionSupported(),
    []
  );
  const ttsSupported = useMemo(() => isSpeechSynthesisSupported(), []);

  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);

  const isHi = language === 'hi';
  const activeVoiceLocale: VoiceLocale =
    language === 'hi'
      ? 'hi-IN'
      : language === 'en'
      ? 'en-IN'
      : voiceSettings.preferredLocale;

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  );

  // Sync theme class on document root
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveLanguage(language);
  }, [language]);

  useEffect(() => {
    saveSimpleMode(simpleMode);
  }, [simpleMode]);

  useEffect(() => {
    saveShowLiveClock(showLiveClock);
    if (!showLiveClock) return;
    setClockNow(new Date());
    const id = window.setInterval(() => setClockNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [showLiveClock]);

  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  useEffect(() => {
    saveVoiceSettings(voiceSettings);
    if (!voiceSettings.enabled) {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      setIsListening(false);
      setInterimTranscript('');
      stopSpeaking();
      setSpeakingMsgId(null);
    }
  }, [voiceSettings]);

  // Preload browser voices on Android Chrome and clean up speech on unmount
  useEffect(() => {
    if (ttsSupported) {
      window.speechSynthesis.getVoices();
      const handleVoices = () => window.speechSynthesis.getVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', handleVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.(
          'voiceschanged',
          handleVoices
        );
        recognitionRef.current?.abort();
        stopSpeaking();
      };
    }
    return () => {
      recognitionRef.current?.abort();
      stopSpeaking();
    };
  }, [ttsSupported]);

  // Countdown timer for HTTP 429 / quota cooldown
  useEffect(() => {
    if (cooldownUntil <= Date.now()) {
      setRetrySecondsLeft(0);
      return;
    }

    const updateCountdown = () => {
      const remaining = Math.ceil((cooldownUntil - Date.now()) / 1000);
      if (remaining <= 0) {
        setRetrySecondsLeft(0);
        setCooldownUntil(0);
      } else {
        setRetrySecondsLeft(remaining);
      }
    };

    updateCountdown();
    const timer = window.setInterval(updateCountdown, 500);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  // Keep active topic aligned with selected conversation
  useEffect(() => {
    if (activeConversation) {
      setTopic(activeConversation.topic);
    }
  }, [activeConversation?.id]);

  // Auto-scroll during streaming
  useEffect(() => {
    if (!shouldAutoScrollRef.current) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [activeConversation?.messages, isStreaming]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom < 120;
    setShowScrollBtn(distanceFromBottom > 180);
  };

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    shouldAutoScrollRef.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setActiveId(null);
    setInputValue('');
    setDraftAttachments([]);
    setErrorMsg(null);
  };

  const handleDeleteConversation = (id: string) => {
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (activeId === id) {
        setActiveId(next.length > 0 ? next[0].id : null);
      }
      return next;
    });
  };

  const handleSelectTopic = (nextTopic: TopicMode) => {
    setTopic(nextTopic);
    if (activeConversation) {
      setConversations((prev) =>
        prev.map((c) => (c.id === activeConversation.id ? { ...c, topic: nextTopic } : c))
      );
    }
  };

  const handleCopyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(msgId);
      window.setTimeout(() => setCopiedMsgId(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const streamAssistantReply = async (
    conversationId: string,
    historyForRequest: ChatMessage[],
    activeTopic: TopicMode,
    assistantMsgId: string,
    useWebSearch: boolean
  ) => {
    if (sendingRef.current) return;
    sendingRef.current = true;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsStreaming(true);
    setErrorMsg(null);
    shouldAutoScrollRef.current = true;

    const lastUserText =
      [...historyForRequest]
        .reverse()
        .find((m) => m.role === 'user' && m.content.trim())?.content ?? '';
    let resolvedFallbackUrl: string | undefined = useWebSearch
      ? buildGoogleSearchUrl(lastUserText)
      : undefined;

    const payloadMessages = historyForRequest
      .filter((m) => !m.isError)
      .slice(-40)
      .map((m) => ({
        role: m.role,
        content: m.content,
        attachments: m.attachments
          ?.filter((a) => !a.strippedFromStorage)
          .map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            kind: a.kind,
            data: a.data,
            textContent: a.textContent,
            size: a.size,
          })),
      }));

    const startCooldown = (seconds: number) => {
      const safeSec = Math.min(120, Math.max(3, Math.ceil(seconds)));
      setCooldownUntil(Date.now() + safeSec * 1000);
      setRetrySecondsLeft(safeSec);
    };

    try {
      const relevantMemories = memoryEnabled
        ? selectRelevantMemories(memories, lastUserText).map((m) => ({
            category: m.category,
            label: m.label,
            value: m.value,
          }))
        : [];

      const response = await fetch(buildApiUrl(API_ENDPOINTS.chat), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: payloadMessages,
          language,
          topic: activeTopic,
          simpleMode,
          webSearch: useWebSearch,
          deviceContext: buildDeviceContextPayload(deviceLocation),
          memories: relevantMemories.length > 0 ? relevantMemories : undefined,
          personalization: personalization.enabled
            ? personalization
            : undefined,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let serverError =
          response.status === 429
            ? 'मुफ़्त Gemini API कोटा अभी समाप्त हो गया है। कृपया थोड़ा इंतज़ार करके पुनः प्रयास करें।'
            : isHi
            ? 'उत्तर प्राप्त करने में समस्या आई। कृपया पुनः प्रयास करें।'
            : 'Could not reach MOANA right now. Please try again.';
        let retryAfter = 0;
        const headerRetry = Number(response.headers.get('Retry-After'));
        if (Number.isFinite(headerRetry) && headerRetry > 0) {
          retryAfter = headerRetry;
        }
        let errCode = '';
        try {
          const errJson = (await response.json()) as {
            error?: string;
            code?: string;
            retryAfterSeconds?: number;
            searchFallbackUrl?: string;
          };
          if (errJson?.error) serverError = errJson.error;
          if (typeof errJson?.code === 'string') errCode = errJson.code;
          if (
            typeof errJson?.retryAfterSeconds === 'number' &&
            errJson.retryAfterSeconds > 0
          ) {
            retryAfter = errJson.retryAfterSeconds;
          }
          const safeServerFallback = isSafeExternalUrl(errJson?.searchFallbackUrl);
          if (safeServerFallback) {
            resolvedFallbackUrl = safeServerFallback;
          }
        } catch {
          // Keep default error
        }
        if (response.status === 429 || response.status === 503) {
          const lockSecs =
            errCode === 'DAILY_QUOTA_EXHAUSTED'
              ? Math.min(retryAfter || 60, 60)
              : Math.min(retryAfter || (response.status === 503 ? 15 : 30), 120);
          startCooldown(lockSecs);
        }
        throw new Error(serverError);
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const jsonBody = (await response.json()) as {
          error?: string;
          message?: string;
          retryAfterSeconds?: number;
          searchFallbackUrl?: string;
        };
        if (
          typeof jsonBody.retryAfterSeconds === 'number' &&
          jsonBody.retryAfterSeconds > 0
        ) {
          startCooldown(jsonBody.retryAfterSeconds);
        }
        const safeServerFallback = isSafeExternalUrl(jsonBody.searchFallbackUrl);
        if (safeServerFallback) {
          resolvedFallbackUrl = safeServerFallback;
        }
        throw new Error(
          jsonBody.error ||
            jsonBody.message ||
            'MOANA returned an unexpected response. Please try again.'
        );
      }

      if (!response.body) {
        throw new Error('Streaming response is not available.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';

      const processChunk = (rawChunk: string) => {
        const dataLines = rawChunk
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .filter(Boolean);

        for (const jsonText of dataLines) {
          let parsed: {
            type?: string;
            text?: string;
            message?: string;
            status?: number;
            retryAfterSeconds?: number;
            sources?: SearchSource[];
            searchFallbackUrl?: string;
          };
          try {
            parsed = JSON.parse(jsonText);
          } catch {
            continue;
          }

          if (parsed.type === 'sources' && Array.isArray(parsed.sources)) {
            const safeSources: SearchSource[] = [];
            for (const src of parsed.sources) {
              const safeUrl = isSafeExternalUrl(src?.url);
              if (!safeUrl) continue;
              safeSources.push({
                url: safeUrl,
                title: typeof src.title === 'string' && src.title.trim() ? src.title.trim() : src.siteName || safeUrl,
                siteName: typeof src.siteName === 'string' && src.siteName.trim() ? src.siteName.trim() : new URL(safeUrl).hostname,
                publishedDate:
                  typeof src.publishedDate === 'string' && src.publishedDate.trim()
                    ? src.publishedDate.trim()
                    : undefined,
                isOfficial: Boolean(src.isOfficial),
              });
            }
            if (safeSources.length > 0) {
              setConversations((prev) =>
                prev.map((c) =>
                  c.id === conversationId
                    ? {
                        ...c,
                        updatedAt: Date.now(),
                        messages: c.messages.map((m) =>
                          m.id === assistantMsgId
                            ? { ...m, sources: safeSources, usedWebSearch: true }
                            : m
                        ),
                      }
                    : c
                )
              );
            }
          } else if (parsed.type === 'delta' && typeof parsed.text === 'string') {
            fullText += parsed.text;
            const currentText = fullText;
            setConversations((prev) =>
              prev.map((c) =>
                c.id === conversationId
                  ? {
                      ...c,
                      updatedAt: Date.now(),
                      messages: c.messages.map((m) =>
                        m.id === assistantMsgId
                          ? { ...m, content: currentText, isError: false }
                          : m
                      ),
                    }
                  : c
              )
            );
          } else if (parsed.type === 'error') {
            if (parsed.status === 429 || parsed.status === 503) {
              const errCode = (parsed as { code?: string }).code;
              const rawWait = parsed.retryAfterSeconds || (parsed.status === 503 ? 15 : 30);
              const lockSecs =
                errCode === 'DAILY_QUOTA_EXHAUSTED'
                  ? Math.min(rawWait, 60)
                  : Math.min(rawWait, 120);
              startCooldown(lockSecs);
            }
            const safeServerFallback = isSafeExternalUrl(parsed.searchFallbackUrl);
            if (safeServerFallback) {
              resolvedFallbackUrl = safeServerFallback;
            }
            throw new Error(
              parsed.message || 'MOANA ran into an error. Please try again.'
            );
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const chunk of events) {
          processChunk(chunk);
        }
      }

      // Flush any trailing bytes from the decoder or final unterminated event
      buffer += decoder.decode().replace(/\r\n/g, '\n');
      if (buffer.trim()) {
        processChunk(buffer);
      }

      if (!fullText.trim()) {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          content: isHi
                            ? 'क्षमा करें, मुझे कोई उत्तर नहीं मिल सका। कृपया अपना प्रश्न फिर से पूछें।'
                            : 'Sorry, I could not generate a response for that. Please try rephrasing your question.',
                          isError: true,
                          usedWebSearch: useWebSearch || m.usedWebSearch,
                          searchFallbackUrl: resolvedFallbackUrl,
                        }
                      : m
                  ),
                }
              : c
          )
        );
      } else if (voiceSettings.enabled && voiceSettings.autoSpeak && ttsSupported) {
        const replyLocale: VoiceLocale =
          language === 'hi'
            ? 'hi-IN'
            : language === 'en'
            ? 'en-IN'
            : containsDevanagari(fullText)
            ? 'hi-IN'
            : voiceSettings.preferredLocale;
        speakText(fullText, replyLocale, {
          onStart: () => setSpeakingMsgId(assistantMsgId),
          onEnd: () => setSpeakingMsgId(null),
          onError: (msg) => setErrorMsg(msg),
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        // User stopped generation cleanly
        setConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId
              ? {
                  ...c,
                  messages: c.messages.filter(
                    (m) => !(m.id === assistantMsgId && !m.content.trim())
                  ),
                }
              : c
          )
        );
        return;
      }

      const message =
        err instanceof Error
          ? err.message
          : isHi
          ? 'उत्तर प्राप्त करने में त्रुटि हुई।'
          : 'An unexpected error occurred. Please try again.';
      setErrorMsg(message);

      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.id === assistantMsgId && !m.content.trim()
                    ? {
                        ...m,
                        content: message,
                        isError: true,
                        usedWebSearch: useWebSearch || m.usedWebSearch,
                        searchFallbackUrl: resolvedFallbackUrl,
                      }
                    : m
                ),
              }
            : c
        )
      );
    } finally {
      sendingRef.current = false;
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsStreaming(false);
    }
  };

  const handleRequestLocation = async (targetPromptMsgId?: string) => {
    if (locationBusy) return;
    setLocationBusy(true);
    setErrorMsg(null);
    const result = await requestBrowserLocation(isHi);
    setLocationBusy(false);

    if (result.ok && result.location) {
      setDeviceLocation(result.location);
      const replyText = buildVerifiedLocationReply(result.location, isHi);
      if (targetPromptMsgId) {
        setConversations((prev) =>
          prev.map((c) => ({
            ...c,
            updatedAt: Date.now(),
            messages: c.messages.map((m) =>
              m.id === targetPromptMsgId
                ? {
                    ...m,
                    content: replyText,
                    localAnswer: true,
                    locationPrompt: m.locationPrompt
                      ? { ...m.locationPrompt, status: 'granted' }
                      : undefined,
                  }
                : m
            ),
          }))
        );
      }
      return;
    }

    if (result.error) {
      setErrorMsg(result.error);
    }
    if (targetPromptMsgId) {
      setConversations((prev) =>
        prev.map((c) => ({
          ...c,
          messages: c.messages.map((m) =>
            m.id === targetPromptMsgId
              ? {
                  ...m,
                  content:
                    result.error ||
                    (isHi
                      ? 'लोकेशन अनुमति उपलब्ध नहीं है। आप अपना शहर लिखकर पूछ सकते हैं।'
                      : 'Location permission was not granted. You can type your city name instead.'),
                  locationPrompt: m.locationPrompt
                    ? { ...m.locationPrompt, status: 'denied' }
                    : undefined,
                }
              : m
          ),
        }))
      );
    }
  };

  const handleClearLocation = () => {
    setDeviceLocation(null);
  };

  const appendInstantExchange = (
    text: string,
    userAttachments: Attachment[],
    assistantReply: ChatMessage
  ) => {
    const now = Date.now();
    const userMsg: ChatMessage = {
      id: makeId(),
      role: 'user',
      content: text,
      attachments: userAttachments.length > 0 ? userAttachments : undefined,
      createdAt: now,
    };

    if (activeConversation) {
      const targetConvId = activeConversation.id;
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                updatedAt: now,
                messages: [...c.messages, userMsg, assistantReply],
              }
            : c
        )
      );
    } else {
      const newConvId = makeId();
      const newConv: Conversation = {
        id: newConvId,
        title: deriveTitle(text, userAttachments),
        topic,
        messages: [userMsg, assistantReply],
        createdAt: now,
        updatedAt: now,
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveId(newConvId);
    }

    shouldAutoScrollRef.current = true;
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? inputValue).trim();
    const attachmentsToSend = overrideText !== undefined ? [] : draftAttachments;

    if (!text && attachmentsToSend.length === 0) return;

    // 1. Answer unambiguous local device date/time/timezone questions immediately
    //    using Intl.DateTimeFormat — works free, offline, and during API quota cooldowns.
    const timeKind = attachmentsToSend.length === 0 ? classifyTimeQuery(text) : null;
    if (timeKind) {
      if (overrideText === undefined) {
        setInputValue('');
        setDraftAttachments([]);
      }
      setErrorMsg(null);
      const replyContent = buildLocalTimeAnswer(timeKind, text, language);
      const assistantMsg: ChatMessage = {
        id: makeId(),
        role: 'assistant',
        content: replyContent,
        localAnswer: true,
        createdAt: Date.now() + 1,
      };
      appendInstantExchange(text, attachmentsToSend, assistantMsg);

      if (voiceSettings.enabled && voiceSettings.autoSpeak && ttsSupported) {
        const replyLocale: VoiceLocale =
          language === 'hi'
            ? 'hi-IN'
            : language === 'en'
            ? 'en-IN'
            : containsDevanagari(replyContent)
            ? 'hi-IN'
            : voiceSettings.preferredLocale;
        speakText(replyContent, replyLocale, {
          onStart: () => setSpeakingMsgId(assistantMsg.id),
          onEnd: () => setSpeakingMsgId(null),
          onError: (msg) => setErrorMsg(msg),
        });
      }
      return;
    }

    // 2. For location-based queries without granted permission, ask explicitly first.
    //    Never auto-read location or invent a city/weather.
    if (
      attachmentsToSend.length === 0 &&
      isLocationQuery(text) &&
      !deviceLocation
    ) {
      if (overrideText === undefined) {
        setInputValue('');
        setDraftAttachments([]);
      }
      setErrorMsg(null);
      const askHindi = isHi || (language === 'auto' && containsDevanagari(text));
      const assistantMsg: ChatMessage = {
        id: makeId(),
        role: 'assistant',
        content: askHindi
          ? 'इस प्रश्न के लिए आपकी **डिवाइस लोकेशन** उपयोगी होगी। गोपनीयता के लिए मोआना आपकी अनुमति के बिना लोकेशन नहीं लेती और न ही शहर का अनुमान लगाती है।\n\nक्या आप अभी अपनी ब्राउज़र लोकेशन साझा करना चाहते हैं? (या अपना शहर का नाम लिखकर पूछ सकते हैं।)'
          : 'This question needs your **device location**. For your privacy, MOANA never accesses or guesses your location without consent.\n\nWould you like to share your browser location now? (Or you can simply type your city name.)',
        localAnswer: true,
        locationPrompt: {
          query: text,
          status: 'pending',
        },
        createdAt: Date.now() + 1,
      };
      appendInstantExchange(text, attachmentsToSend, assistantMsg);
      return;
    }

    // 3. Detect explicit, safe personal details and ask permission BEFORE saving.
    //    Never auto-saves and never stores passwords, OTPs, payment, or sensitive info.
    const memorySuggestion =
      memoryEnabled && attachmentsToSend.length === 0
        ? detectMemorySuggestion(text, memories, isHi)
        : null;
    if (memorySuggestion && (isStreaming || sendingRef.current || retrySecondsLeft > 0)) {
      if (overrideText === undefined) {
        setInputValue('');
        setDraftAttachments([]);
      }
      const askHi = isHi || (language === 'auto' && containsDevanagari(text));
      const askMsg: ChatMessage = {
        id: makeId(),
        role: 'assistant',
        content: askHi
          ? `क्या आप चाहते हैं कि मैं इसे आपकी निजी मेमोरी में सहेज लूँ?\n\n- **${getCategoryLabel(memorySuggestion.category, true)}:** ${memorySuggestion.value}`
          : `Would you like me to save this to your private Memory on this device?\n\n- **${getCategoryLabel(memorySuggestion.category, false)}:** ${memorySuggestion.value}`,
        localAnswer: true,
        memorySuggestion: { ...memorySuggestion, status: 'pending' },
        createdAt: Date.now() + 1,
      };
      appendInstantExchange(text, attachmentsToSend, askMsg);
      return;
    }

    if (isStreaming || sendingRef.current || retrySecondsLeft > 0) return;

    const now = Date.now();
    const userMsg: ChatMessage = {
      id: makeId(),
      role: 'user',
      content: text,
      attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
      createdAt: now,
    };

    const assistantMsgId = makeId();
    const useSearchForTurn = webSearch;
    const placeholderAssistant: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      usedWebSearch: useSearchForTurn || undefined,
      memorySuggestion: memorySuggestion
        ? { ...memorySuggestion, status: 'pending' }
        : undefined,
      createdAt: now + 1,
    };

    if (overrideText === undefined) {
      setInputValue('');
      setDraftAttachments([]);
    }
    setErrorMsg(null);

    let targetConvId: string;
    let historyForRequest: ChatMessage[];
    let activeTopic = topic;

    if (activeConversation) {
      targetConvId = activeConversation.id;
      activeTopic = activeConversation.topic;
      historyForRequest = [...activeConversation.messages, userMsg];
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                updatedAt: now,
                messages: [...c.messages, userMsg, placeholderAssistant],
              }
            : c
        )
      );
    } else {
      targetConvId = makeId();
      const newConv: Conversation = {
        id: targetConvId,
        title: deriveTitle(text, attachmentsToSend),
        topic,
        messages: [userMsg, placeholderAssistant],
        createdAt: now,
        updatedAt: now,
      };
      historyForRequest = [userMsg];
      setConversations((prev) => [newConv, ...prev]);
      setActiveId(targetConvId);
    }

    await streamAssistantReply(
      targetConvId,
      historyForRequest,
      activeTopic,
      assistantMsgId,
      useSearchForTurn
    );
  };

  const handleRegenerate = async () => {
    if (isStreaming || sendingRef.current || retrySecondsLeft > 0 || !activeConversation) return;
    setErrorMsg(null);

    const msgs = activeConversation.messages;
    if (msgs.length === 0) return;

    // Trim trailing assistant message if present
    let baseMsgs = msgs;
    let useSearchForRetry = webSearch;
    if (msgs[msgs.length - 1].role === 'assistant') {
      useSearchForRetry = Boolean(msgs[msgs.length - 1].usedWebSearch ?? webSearch);
      baseMsgs = msgs.slice(0, -1);
    }
    if (baseMsgs.length === 0) return;

    const assistantMsgId = makeId();
    const placeholder: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      usedWebSearch: useSearchForRetry || undefined,
      createdAt: Date.now(),
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? {
              ...c,
              updatedAt: Date.now(),
              messages: [...baseMsgs, placeholder],
            }
          : c
      )
    );

    await streamAssistantReply(
      activeConversation.id,
      baseMsgs,
      activeConversation.topic,
      assistantMsgId,
      useSearchForRetry
    );
  };

  const handlePickPrompt = (prompt: string) => {
    if (topic === 'files') {
      setInputValue(prompt);
      return;
    }
    void handleSend(prompt);
  };

  const handleStopSpeaking = () => {
    stopSpeaking();
    setSpeakingMsgId(null);
  };

  const handleSpeakMessage = (msg: ChatMessage) => {
    if (!voiceSettings.enabled) return;
    if (!ttsSupported) {
      setErrorMsg(
        isHi
          ? 'इस ब्राउज़र में टेक्स्ट-टू-स्पीच उपलब्ध नहीं है।'
          : 'Text-to-speech is not supported in this browser. Normal chat still works.'
      );
      return;
    }

    if (speakingMsgId === msg.id) {
      handleStopSpeaking();
      return;
    }

    const locale: VoiceLocale =
      language === 'hi'
        ? 'hi-IN'
        : language === 'en'
        ? 'en-IN'
        : containsDevanagari(msg.content)
        ? 'hi-IN'
        : voiceSettings.preferredLocale;

    setErrorMsg(null);
    speakText(msg.content, locale, {
      onStart: () => setSpeakingMsgId(msg.id),
      onEnd: () => setSpeakingMsgId((prev) => (prev === msg.id ? null : prev)),
      onError: (message) => setErrorMsg(message),
    });
  };

  const handleToggleListening = async () => {
    if (!voiceSettings.enabled) return;

    if (isListening) {
      if (isNativeApp()) {
        void stopNativeListening();
      } else {
        recognitionRef.current?.stop();
      }
      setIsListening(false);
      setInterimTranscript('');
      return;
    }

    if (isNativeApp()) {
      handleStopSpeaking();
      setErrorMsg(null);
      setIsListening(true);
      setInterimTranscript('');
      await startNativeListening({
        locale: activeVoiceLocale,
        onPartial: (text) => setInterimTranscript(text),
        onFinal: (finalText) => {
          setInputValue((prev) =>
            prev.trim() ? `${prev.trim()} ${finalText}` : finalText
          );
          setInterimTranscript('');
          setIsListening(false);
        },
        onError: (message) => {
          setErrorMsg(message);
          setInterimTranscript('');
          setIsListening(false);
        },
        onEnd: () => {
          setInterimTranscript('');
          setIsListening(false);
        },
      });
      return;
    }

    if (!speechSupported) {
      setErrorMsg(
        isHi
          ? 'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है। आप सामान्य टेक्स्ट चैट का उपयोग जारी रख सकते हैं।'
          : 'Voice recognition is not supported in this browser. Please use Android Chrome or continue with text chat.'
      );
      return;
    }

    // Stop any active audio playback so the mic does not record MOANA speaking
    handleStopSpeaking();
    setErrorMsg(null);

    const perm = await ensureMicrophonePermission();
    if (!perm.granted) {
      setErrorMsg(
        perm.error || 'Microphone permission is required for voice input.'
      );
      return;
    }

    const recognition = createRecognitionInstance(activeVoiceLocale);
    if (!recognition) {
      setErrorMsg('Voice recognition is not available in this browser.');
      return;
    }

    recognitionRef.current = recognition;
    let finalAccumulated = '';

    recognition.onstart = () => {
      setIsListening(true);
      setInterimTranscript('');
    };

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalAccumulated += (finalAccumulated ? ' ' : '') + transcript.trim();
        } else {
          interim += transcript;
        }
      }
      setInterimTranscript(interim.trim());
    };

    recognition.onerror = (event) => {
      if (event.error !== 'aborted') {
        setErrorMsg(mapRecognitionError(event.error, activeVoiceLocale));
      }
      setIsListening(false);
      setInterimTranscript('');
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setIsListening(false);
      setInterimTranscript('');
      const finalText = finalAccumulated.trim();
      if (finalText) {
        setInputValue((prev) =>
          prev.trim() ? `${prev.trim()} ${finalText}` : finalText
        );
      }
    };

    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setInterimTranscript('');
      setErrorMsg(
        isHi
          ? 'माइक्रोफ़ोन शुरू नहीं हो सका। कृपया दोबारा प्रयास करें।'
          : 'Could not start voice listening. Please try again.'
      );
    }
  };

  const handleSendPhotoToChat = (attachment: Attachment) => {
    setDraftAttachments((prev) => [...prev, attachment].slice(-4));
    setTopic('files');
    setWorkspaceMode('chat');
  };

  const messages = activeConversation?.messages ?? [];

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#F4F7F8] dark:bg-[#0B1418]">
      <Sidebar
        workspaceMode={workspaceMode}
        onChangeWorkspaceMode={setWorkspaceMode}
        conversations={conversations}
        activeId={activeId}
        activeTopic={topic}
        language={language}
        theme={theme}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSelectConversation={(id) => {
          abortRef.current?.abort();
          handleStopSpeaking();
          recognitionRef.current?.abort();
          setIsListening(false);
          setIsStreaming(false);
          setActiveId(id);
          setWorkspaceMode('chat');
          setErrorMsg(null);
        }}
        onNewChat={() => {
          handleStopSpeaking();
          recognitionRef.current?.abort();
          setIsListening(false);
          handleNewChat();
        }}
        onDeleteConversation={handleDeleteConversation}
        onSelectTopic={(nextTopic) => {
          handleSelectTopic(nextTopic);
          setWorkspaceMode('chat');
        }}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
        }
        voiceSettings={voiceSettings}
        onUpdateVoiceSettings={setVoiceSettings}
        showLiveClock={showLiveClock}
        onToggleLiveClock={() => setShowLiveClock((v) => !v)}
        liveClockText={
          isHi
            ? getDeviceTimeSnapshot(clockNow).timeHi
            : getDeviceTimeSnapshot(clockNow).timeEn
        }
        deviceTimezone={`${getDeviceTimeSnapshot(clockNow).timezone} · ${
          getDeviceTimeSnapshot(clockNow).utcOffset
        }`}
        locationShared={Boolean(deviceLocation)}
        locationBusy={locationBusy}
        onRequestLocation={() => void handleRequestLocation()}
        onClearLocation={handleClearLocation}
        memoryEnabled={memoryEnabled}
        memoryCount={memories.length}
        memoryStorageAvailable={memoryStorageAvailable}
        onToggleMemory={() => {
          const next = !memoryEnabled;
          const res = saveMemoryEnabled(next);
          if (!res.ok) {
            setMemoryStorageAvailable(false);
            setMemoryStorageError(res.error || 'Memory storage is unavailable.');
            setErrorMsg(res.error || 'Memory storage is unavailable.');
            return;
          }
          setMemoryStorageAvailable(true);
          setMemoryStorageError(null);
          setMemoryEnabled(next);
        }}
        onOpenMemoryModal={() => setMemoryModalOpen(true)}
        personalizationEnabled={personalization.enabled}
        onOpenPersonalizationModal={() => setPersonalizationModalOpen(true)}
      />

      {/* Main workspace column */}
      <div className="flex flex-1 min-w-0 flex-col h-full">
        {/* Top bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-3 px-4 sm:px-6 border-b border-[#DCE5E9] dark:border-[#1D2F38] bg-[#F4F7F8]/95 dark:bg-[#0B1418]/95 backdrop-blur-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
              className="lg:hidden rounded-lg p-2 text-[#3D5560] hover:bg-[#E4ECEF] dark:text-[#A4B9C2] dark:hover:bg-[#172830] transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="min-w-0 flex items-center gap-2 text-sm">
              <span className="lg:hidden font-display font-semibold text-[#0F222B] dark:text-white whitespace-nowrap shrink-0">
                MOANA
              </span>
              <span className="hidden sm:inline truncate font-medium text-[#0F222B] dark:text-[#EDF4F7] max-w-[300px]">
                {workspaceMode === 'studio'
                  ? isHi
                    ? 'फ़ोटो स्टूडियो'
                    : 'Photo Studio'
                  : workspaceMode === 'docs'
                  ? isHi
                    ? 'दस्तावेज़ इंटेलिजेंस'
                    : 'Document Intelligence'
                  : activeConversation
                  ? activeConversation.title
                  : isHi
                  ? 'नई बातचीत'
                  : 'New chat'}
              </span>
              {workspaceMode === 'chat' && (
                <>
                  <span
                    className="hidden sm:inline text-[#8CA0A9] dark:text-[#5B7480]"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className="hidden sm:inline text-xs text-[#58707B] dark:text-[#8CA3AE] whitespace-nowrap shrink-0">
                    {getTopicLabel(topic, language)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showLiveClock && (
              <div
                title={`${getDeviceTimeSnapshot(clockNow).timezone} (${getDeviceTimeSnapshot(clockNow).utcOffset})`}
                className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] px-2.5 py-1.5 text-xs text-[#28404B] dark:text-[#C5D5DC] tabular-nums whitespace-nowrap shrink-0 min-h-[36px]"
              >
                <Clock className="w-3.5 h-3.5 text-[#0E6B78] dark:text-[#6EC6D2]" />
                <span>
                  {isHi
                    ? getDeviceTimeSnapshot(clockNow).timeShortHi
                    : getDeviceTimeSnapshot(clockNow).timeShortEn}
                </span>
              </div>
            )}

            {speakingMsgId && (
              <button
                type="button"
                onClick={handleStopSpeaking}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[36px]"
              >
                <VolumeX className="w-3.5 h-3.5" />
                <span>{isHi ? 'बोलना रोकें' : 'Stop speaking'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                setWorkspaceMode((prev) => (prev === 'docs' ? 'chat' : 'docs'))
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[36px] ${
                workspaceMode === 'docs'
                  ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                  : 'border-[#D4DFE3] dark:border-[#243842] bg-white dark:bg-[#111E24] hover:bg-[#ECF1F3] dark:hover:bg-[#172830] text-[#28404B] dark:text-[#C5D5DC]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{isHi ? 'दस्तावेज़' : 'Docs'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setWorkspaceMode((prev) => (prev === 'studio' ? 'chat' : 'studio'))
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[36px] ${
                workspaceMode === 'studio'
                  ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                  : 'border-[#D4DFE3] dark:border-[#243842] bg-white dark:bg-[#111E24] hover:bg-[#ECF1F3] dark:hover:bg-[#172830] text-[#28404B] dark:text-[#C5D5DC]'
              }`}
            >
              {workspaceMode === 'studio' ? (
                <>
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>{isHi ? 'चैट' : 'Chat'}</span>
                </>
              ) : (
                <>
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {isHi ? 'फ़ोटो स्टूडियो' : 'Photo Studio'}
                  </span>
                  <span className="sm:hidden">{isHi ? 'स्टूडियो' : 'Studio'}</span>
                </>
              )}
            </button>

            {workspaceMode === 'chat' &&
              activeConversation &&
              activeConversation.messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportConversationAsMarkdown(activeConversation)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFE3] dark:border-[#243842] bg-white dark:bg-[#111E24] hover:bg-[#ECF1F3] dark:hover:bg-[#172830] px-3 py-1.5 text-xs font-medium text-[#28404B] dark:text-[#C5D5DC] transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[36px]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {isHi ? 'सहेजें' : 'Export'}
                  </span>
                </button>
              )}

            {workspaceMode === 'chat' && (
              <button
                type="button"
                onClick={handleNewChat}
                className="lg:hidden inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] px-3 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 min-h-[36px]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isHi ? 'नया' : 'New'}</span>
              </button>
            )}
          </div>
        </header>

        {/* Workspace body: Chat vs Document Intelligence vs Photo Studio */}
        {workspaceMode === 'studio' ? (
          <PhotoStudio
            language={language}
            onSendToChat={handleSendPhotoToChat}
          />
        ) : workspaceMode === 'docs' ? (
          <DocumentStudio
            language={language}
            onLanguageChange={setLanguage}
            personalization={personalization}
          />
        ) : (
          <>

        {/* Scrollable chat viewport */}
        <main
          ref={scrollRef}
          onScroll={handleScroll}
          className="relative flex-1 overflow-y-auto"
        >
          {messages.length === 0 ? (
            <WelcomeScreen
              topic={topic}
              language={language}
              onSelectTopic={handleSelectTopic}
              onPickPrompt={handlePickPrompt}
            />
          ) : (
            <div className="w-full max-w-3xl mx-auto px-4 py-6 sm:py-8 space-y-6">
              {messages.map((msg, idx) => {
                const isLast = idx === messages.length - 1;
                const isUser = msg.role === 'user';

                if (isUser) {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] sm:max-w-[78%] space-y-2">
                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-2">
                            {msg.attachments.map((att) => {
                              if (att.kind === 'image' && att.previewUrl) {
                                return (
                                  <button
                                    key={att.id}
                                    type="button"
                                    onClick={() =>
                                      setLightbox({
                                        src: att.previewUrl!,
                                        alt: att.name,
                                      })
                                    }
                                    className="overflow-hidden rounded-xl border border-[#CFDBE0] dark:border-[#243842] cursor-pointer hover:opacity-95 transition-opacity"
                                  >
                                    <img
                                      src={att.previewUrl}
                                      alt={att.name}
                                      referrerPolicy="no-referrer"
                                      className="max-h-56 max-w-[260px] object-cover"
                                    />
                                  </button>
                                );
                              }

                              return (
                                <div
                                  key={att.id}
                                  className="inline-flex items-center gap-2 rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#14232A] px-3 py-2 text-xs text-[#28404B] dark:text-[#C5D5DC]"
                                >
                                  {att.kind === 'image' ? (
                                    <ImageIcon className="w-3.5 h-3.5 text-[#0E6B78] dark:text-[#4ABAC8] shrink-0" />
                                  ) : (
                                    <FileText className="w-3.5 h-3.5 text-[#0E6B78] dark:text-[#4ABAC8] shrink-0" />
                                  )}
                                  <span className="truncate max-w-[180px] font-medium">
                                    {att.name}
                                  </span>
                                  <span className="text-[#627882] dark:text-[#7D97A2] tabular-nums">
                                    {formatFileSize(att.size)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {msg.content && (
                          <div className="rounded-2xl bg-[#0E6B78] dark:bg-[#186873] px-4 py-3 text-[15px] leading-relaxed text-white whitespace-pre-wrap break-words">
                            {msg.content}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }

                // Assistant message
                return (
                  <div key={msg.id} className="flex items-start gap-3.5">
                    <div className="mt-0.5 shrink-0">
                      <MoanaEmblem size={30} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-display text-sm font-semibold text-[#0F222B] dark:text-white">
                          MOANA
                        </span>
                        <span className="text-[11px] text-[#6A818B] dark:text-[#7D97A2] tabular-nums">
                          {new Date(msg.createdAt).toLocaleTimeString(
                            isHi ? 'hi-IN' : 'en-US',
                            { hour: 'numeric', minute: '2-digit' }
                          )}
                        </span>
                        {msg.usedWebSearch && !msg.isError && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#0E6B78] dark:text-[#6EC6D2]">
                            <span aria-hidden="true" className="text-[#8CA0A9] dark:text-[#5B7480]">·</span>
                            <Globe className="w-3 h-3" />
                            <span>{isHi ? 'वेब खोज' : 'Web Search'}</span>
                          </span>
                        )}
                        {msg.localAnswer && !msg.isError && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#58707B] dark:text-[#8CA3AE]">
                            <span aria-hidden="true" className="text-[#8CA0A9] dark:text-[#5B7480]">·</span>
                            <span>
                              {msg.locationPrompt
                                ? isHi
                                  ? 'लोकेशन अनुमति'
                                  : 'Location'
                                : isHi
                                ? 'डिवाइस समय'
                                : 'Device time'}
                            </span>
                          </span>
                        )}
                      </div>

                      {!msg.content && isStreaming && isLast ? (
                        <div className="py-2 flex items-center gap-2 text-sm text-[#58707B] dark:text-[#8CA3AE]">
                          <span className="inline-block w-4 h-4 rounded-full border-2 border-[#0E6B78]/30 border-t-[#0E6B78] dark:border-[#4ABAC8]/30 dark:border-t-[#4ABAC8] animate-spin" />
                          <span>
                            {msg.usedWebSearch
                              ? isHi
                                ? 'वेब पर विश्वसनीय स्रोत खोज रही हूँ...'
                                : 'Searching the web for sources...'
                              : isHi
                              ? 'समझ रही हूँ...'
                              : 'Thinking carefully...'}
                          </span>
                        </div>
                      ) : msg.isError ? (
                        <div className="rounded-xl border border-[#F3C2BF] dark:border-[#5C2A28] bg-[#FEF3F2] dark:bg-[#2A1616] px-4 py-3 text-sm text-[#912018] dark:text-[#FDA29B] space-y-2.5">
                          <p className="leading-relaxed">{msg.content}</p>
                          <div className="flex flex-wrap items-center gap-2">
                            {isLast && (
                              <button
                                type="button"
                                disabled={retrySecondsLeft > 0 || isStreaming}
                                onClick={() => void handleRegenerate()}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors tabular-nums min-h-[36px] ${
                                  retrySecondsLeft > 0 || isStreaming
                                    ? 'border-[#E6B2AF] dark:border-[#4E2826] text-[#9E4B45] dark:text-[#D18580] cursor-not-allowed opacity-80'
                                    : 'border-[#D99B97] dark:border-[#7B3A37] bg-white dark:bg-[#3A1E1E] text-[#912018] dark:text-[#FDA29B] hover:bg-[#FEE4E2] dark:hover:bg-[#492525] cursor-pointer'
                                }`}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>
                                  {retrySecondsLeft > 0
                                    ? isHi
                                      ? `${formatRetryWait(retrySecondsLeft, true)} बाद पुनः प्रयास करें`
                                      : `Retry in ${formatRetryWait(retrySecondsLeft, false)}`
                                    : isHi
                                    ? 'पुनः प्रयास करें'
                                    : 'Retry'}
                                </span>
                              </button>
                            )}
                            {isSafeExternalUrl(msg.searchFallbackUrl) && (
                              <a
                                href={isSafeExternalUrl(msg.searchFallbackUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0E6B78]/40 dark:border-[#38A3B0]/50 bg-white dark:bg-[#142B33] px-3 py-1.5 text-xs font-medium text-[#0B5762] dark:text-[#7CD0DB] hover:bg-[#E4F2F4] dark:hover:bg-[#1A3942] transition-colors min-h-[36px]"
                              >
                                <Globe className="w-3.5 h-3.5" />
                                <span>
                                  {isHi ? 'Google पर खोजें' : 'Open in Google Search'}
                                </span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      ) : (
                        <>
                          <MarkdownMessage content={msg.content} />
                          {msg.locationPrompt?.status === 'pending' && (
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={locationBusy}
                                onClick={() => void handleRequestLocation(msg.id)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1A7F8D] dark:hover:bg-[#2291A0] px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer disabled:opacity-60 min-h-[36px]"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                <span>
                                  {locationBusy
                                    ? isHi
                                      ? 'अनुमति ली जा रही है...'
                                      : 'Requesting permission...'
                                    : isHi
                                    ? 'लोकेशन की अनुमति दें'
                                    : 'Allow location'}
                                </span>
                              </button>
                              <a
                                href={buildGoogleSearchUrl(msg.locationPrompt.query)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFE3] dark:border-[#243842] bg-white dark:bg-[#14232A] hover:bg-[#ECF1F3] dark:hover:bg-[#1C2F38] px-3.5 py-2 text-xs font-medium text-[#28404B] dark:text-[#C5D5DC] transition-colors min-h-[36px]"
                              >
                                <Globe className="w-3.5 h-3.5" />
                                <span>
                                  {isHi ? 'Google पर खोजें' : 'Search on Google'}
                                </span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                          {msg.memorySuggestion && (
                            <div className="mt-3 rounded-lg border border-[#DCE5E9] dark:border-[#243842] bg-[#F4F8F9] dark:bg-[#13232A] px-3.5 py-2.5 space-y-2">
                              <p className="text-xs text-[#28404B] dark:text-[#C5D5DC] leading-relaxed">
                                {msg.memorySuggestion.status === 'saved'
                                  ? isHi
                                    ? `मेमोरी में सहेजा गया: ${msg.memorySuggestion.value}`
                                    : `Saved to your private Memory: ${msg.memorySuggestion.value}`
                                  : msg.memorySuggestion.status === 'dismissed'
                                  ? isHi
                                    ? 'सहेजा नहीं गया।'
                                    : 'Not saved to Memory.'
                                  : isHi
                                  ? `क्या मैं "${msg.memorySuggestion.value}" को आपकी निजी मेमोरी में सहेज लूँ?`
                                  : `Save "${msg.memorySuggestion.value}" to your private Memory?`}
                              </p>
                              {msg.memorySuggestion.status === 'pending' && (
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const sug = msg.memorySuggestion!;
                                      const check = validateMemoryInput(sug.value, isHi);
                                      if (!check.ok) {
                                        setErrorMsg(check.error || 'Cannot save sensitive info.');
                                        return;
                                      }
                                      const nowTs = Date.now();
                                      const nextMem: MemoryItem[] = [
                                        {
                                          id: makeId(),
                                          category: sug.category,
                                          label: sug.label,
                                          value: sug.value,
                                          createdAt: nowTs,
                                          updatedAt: nowTs,
                                        },
                                        ...memories,
                                      ];
                                      const saved = saveMemories(nextMem, isHi);
                                      if (!saved.ok) {
                                        setMemoryStorageAvailable(false);
                                        setMemoryStorageError(saved.error || 'Storage unavailable.');
                                        setErrorMsg(
                                          saved.error ||
                                            (isHi
                                              ? 'स्टोरेज उपलब्ध नहीं है — जानकारी सहेजी नहीं जा सकी।'
                                              : 'Storage is unavailable — memory could not be saved.')
                                        );
                                        return;
                                      }
                                      setMemoryStorageAvailable(true);
                                      setMemoryStorageError(null);
                                      setMemories(nextMem);
                                      setConversations((prev) =>
                                        prev.map((c) => ({
                                          ...c,
                                          messages: c.messages.map((m) =>
                                            m.id === msg.id && m.memorySuggestion
                                              ? {
                                                  ...m,
                                                  memorySuggestion: {
                                                    ...m.memorySuggestion,
                                                    status: 'saved',
                                                  },
                                                }
                                              : m
                                          ),
                                        }))
                                      );
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] text-white px-3 py-1.5 text-xs font-medium cursor-pointer min-h-[36px]"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>{isHi ? 'सहेजें' : 'Save'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConversations((prev) =>
                                        prev.map((c) => ({
                                          ...c,
                                          messages: c.messages.map((m) =>
                                            m.id === msg.id && m.memorySuggestion
                                              ? {
                                                  ...m,
                                                  memorySuggestion: {
                                                    ...m.memorySuggestion,
                                                    status: 'dismissed',
                                                  },
                                                }
                                              : m
                                          ),
                                        }))
                                      );
                                    }}
                                    className="rounded-lg border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#14232A] px-3 py-1.5 text-xs text-[#3D5560] dark:text-[#A8BEC7] cursor-pointer min-h-[36px]"
                                  >
                                    {isHi ? 'अभी नहीं' : 'No thanks'}
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                          {msg.sources && msg.sources.length > 0 && (
                            <div className="mt-3 pt-3 border-t border-[#DCE5E9] dark:border-[#1D2F38]">
                              <p className="text-[11px] font-medium text-[#58707B] dark:text-[#8CA3AE] mb-2 tabular-nums">
                                {isHi
                                  ? `स्रोत · ${msg.sources.length}`
                                  : `Sources · ${msg.sources.length}`}
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {msg.sources.map((src) => {
                                  const safeUrl = isSafeExternalUrl(src.url);
                                  if (!safeUrl) return null;
                                  return (
                                    <a
                                      key={safeUrl}
                                      href={safeUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="group flex items-start justify-between gap-2 rounded-lg border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#111E24] hover:border-[#0E6B78]/50 dark:hover:border-[#38A3B0]/60 px-3 py-2 transition-colors"
                                    >
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs font-medium text-[#0F222B] dark:text-[#E6EEF2] group-hover:text-[#0E6B78] dark:group-hover:text-[#7CD0DB] line-clamp-2 leading-snug">
                                          {src.title}
                                        </p>
                                        <p className="mt-1 text-[11px] text-[#5D7580] dark:text-[#829BA6] truncate">
                                          <span>{src.siteName}</span>
                                          {src.isOfficial && (
                                            <>
                                              <span aria-hidden="true"> · </span>
                                              <span className="font-medium text-[#0B5762] dark:text-[#7CD0DB]">
                                                {isHi ? 'आधिकारिक' : 'Official'}
                                              </span>
                                            </>
                                          )}
                                          {src.publishedDate && (
                                            <>
                                              <span aria-hidden="true"> · </span>
                                              <span className="tabular-nums">
                                                {src.publishedDate}
                                              </span>
                                            </>
                                          )}
                                        </p>
                                      </div>
                                      <ExternalLink className="w-3.5 h-3.5 text-[#7A909A] group-hover:text-[#0E6B78] dark:group-hover:text-[#7CD0DB] shrink-0 mt-0.5" />
                                    </a>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      {/* Message actions */}
                      {msg.content && !msg.isError && !(isStreaming && isLast) && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1">
                          {voiceSettings.enabled && (
                            <button
                              type="button"
                              onClick={() => handleSpeakMessage(msg)}
                              aria-label={
                                speakingMsgId === msg.id
                                  ? isHi
                                    ? 'बोलना रोकें'
                                    : 'Stop speaking'
                                  : isHi
                                  ? 'यह उत्तर सुनें'
                                  : 'Listen to answer'
                              }
                              className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition-colors cursor-pointer ${
                                speakingMsgId === msg.id
                                  ? 'bg-[#E4F2F4] text-[#0B5762] dark:bg-[#14333B] dark:text-[#7CD0DB] font-medium'
                                  : 'text-[#58707B] hover:text-[#0F222B] hover:bg-[#E7EEF1] dark:text-[#8CA3AE] dark:hover:text-white dark:hover:bg-[#172830]'
                              }`}
                            >
                              {speakingMsgId === msg.id ? (
                                <>
                                  <VolumeX className="w-3.5 h-3.5" />
                                  <span>{isHi ? 'रोकें' : 'Stop'}</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="w-3.5 h-3.5" />
                                  <span>{isHi ? 'सुनें' : 'Listen'}</span>
                                </>
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-[#58707B] hover:text-[#0F222B] hover:bg-[#E7EEF1] dark:text-[#8CA3AE] dark:hover:text-white dark:hover:bg-[#172830] transition-colors cursor-pointer"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#0E6B78] dark:text-[#5FD0BC]" />
                                <span>{isHi ? 'कॉपी हुआ' : 'Copied'}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{isHi ? 'कॉपी करें' : 'Copy'}</span>
                              </>
                            )}
                          </button>

                          {isLast && (
                            <button
                              type="button"
                              disabled={retrySecondsLeft > 0}
                              onClick={() => void handleRegenerate()}
                              className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition-colors tabular-nums ${
                                retrySecondsLeft > 0
                                  ? 'text-[#96A9B2] dark:text-[#57707B] cursor-not-allowed'
                                  : 'text-[#58707B] hover:text-[#0F222B] hover:bg-[#E7EEF1] dark:text-[#8CA3AE] dark:hover:text-white dark:hover:bg-[#172830] cursor-pointer'
                              }`}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>
                                {retrySecondsLeft > 0
                                  ? isHi
                                    ? `${formatRetryWait(retrySecondsLeft, true)} में दोबारा`
                                    : `Retry in ${formatRetryWait(retrySecondsLeft, false)}`
                                  : isHi
                                  ? 'दोबारा उत्तर दें'
                                  : 'Regenerate'}
                              </span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {showScrollBtn && (
            <button
              type="button"
              onClick={scrollToBottom}
              aria-label="Scroll to latest message"
              className="fixed bottom-36 right-6 z-20 inline-flex items-center justify-center rounded-full border border-[#CFDBE0] dark:border-[#243842] bg-white dark:bg-[#14232A] w-9 h-9 text-[#28404B] dark:text-[#D1E0E6] shadow-sm hover:bg-[#ECF1F3] dark:hover:bg-[#1D303A] transition-colors cursor-pointer"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
          )}
        </main>

        {/* Inline error alert */}
        {errorMsg && (
          <div className="w-full max-w-3xl mx-auto px-4 pb-1">
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F3C2BF] dark:border-[#5C2A28] bg-[#FEF3F2] dark:bg-[#2A1616] px-3.5 py-2 text-xs text-[#912018] dark:text-[#FDA29B]"
            >
              <span className="flex-1 min-w-[200px] leading-relaxed">{errorMsg}</span>
              <div className="flex items-center gap-2 shrink-0">
                {(() => {
                  const lastMsg =
                    activeConversation?.messages[
                      activeConversation.messages.length - 1
                    ];
                  const safeFallback = isSafeExternalUrl(
                    lastMsg?.isError ? lastMsg.searchFallbackUrl : undefined
                  );
                  if (!safeFallback) return null;
                  return (
                    <a
                      href={safeFallback}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-[#0E6B78]/40 dark:border-[#38A3B0]/50 bg-white dark:bg-[#142B33] px-2.5 py-1 text-xs font-medium text-[#0B5762] dark:text-[#7CD0DB] hover:bg-[#E4F2F4] dark:hover:bg-[#1A3942]"
                    >
                      <Globe className="w-3 h-3" />
                      <span>{isHi ? 'Google खोज' : 'Google Search'}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  );
                })()}
                {activeConversation && activeConversation.messages.length > 0 && (
                  <button
                    type="button"
                    disabled={retrySecondsLeft > 0 || isStreaming}
                    onClick={() => void handleRegenerate()}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums ${
                      retrySecondsLeft > 0 || isStreaming
                        ? 'border-[#E6B2AF] dark:border-[#4E2826] opacity-75 cursor-not-allowed'
                        : 'border-[#D99B97] dark:border-[#7B3A37] bg-white dark:bg-[#3A1E1E] hover:bg-[#FEE4E2] cursor-pointer'
                    }`}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>
                      {retrySecondsLeft > 0
                        ? formatRetryWait(retrySecondsLeft, false)
                        : isHi
                        ? 'पुनः प्रयास'
                        : 'Retry'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  aria-label="Dismiss error"
                  className="p-0.5 hover:opacity-75 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Composer */}
        <Composer
          value={inputValue}
          onChange={setInputValue}
          attachments={draftAttachments}
          onAddAttachments={(items) =>
            setDraftAttachments((prev) => [...prev, ...items])
          }
          onRemoveAttachment={(id) =>
            setDraftAttachments((prev) => prev.filter((a) => a.id !== id))
          }
          language={language}
          onLanguageChange={setLanguage}
          simpleMode={simpleMode}
          onToggleSimpleMode={() => setSimpleMode((v) => !v)}
          webSearch={webSearch}
          onToggleWebSearch={() => setWebSearch((v) => !v)}
          isStreaming={isStreaming}
          retrySecondsLeft={retrySecondsLeft}
          voiceEnabled={voiceSettings.enabled}
          speechSupported={speechSupported}
          isListening={isListening}
          listeningLocale={activeVoiceLocale}
          interimTranscript={interimTranscript}
          onToggleListening={() => void handleToggleListening()}
          onSend={() => void handleSend()}
          onStop={handleStop}
          onError={setErrorMsg}
          onPreviewImage={(src, alt) => setLightbox({ src, alt })}
        />
          </>
        )}
      </div>

      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          alt={lightbox.alt}
          onClose={() => setLightbox(null)}
        />
      )}

      <MemoryModal
        isOpen={memoryModalOpen}
        onClose={() => setMemoryModalOpen(false)}
        language={language}
        memoryEnabled={memoryEnabled}
        storageAvailable={memoryStorageAvailable}
        storageError={memoryStorageError}
        memories={memories}
        onToggleEnabled={() => {
          const next = !memoryEnabled;
          const res = saveMemoryEnabled(next);
          if (!res.ok) {
            setMemoryStorageAvailable(false);
            setMemoryStorageError(res.error || 'Memory storage is unavailable.');
            return;
          }
          setMemoryStorageAvailable(true);
          setMemoryStorageError(null);
          setMemoryEnabled(next);
        }}
        onAddMemory={(category, label, value) => {
          const check = validateMemoryInput(value, isHi);
          if (!check.ok) return check;
          const nowTs = Date.now();
          const next: MemoryItem[] = [
            {
              id: makeId(),
              category,
              label: label.trim() || getCategoryLabel(category, isHi),
              value: value.trim(),
              createdAt: nowTs,
              updatedAt: nowTs,
            },
            ...memories,
          ];
          const saved = saveMemories(next, isHi);
          if (!saved.ok) {
            setMemoryStorageAvailable(false);
            setMemoryStorageError(saved.error || 'Storage unavailable.');
            return saved;
          }
          setMemoryStorageAvailable(true);
          setMemoryStorageError(null);
          setMemories(next);
          return { ok: true };
        }}
        onUpdateMemory={(id, category, label, value) => {
          const check = validateMemoryInput(value, isHi);
          if (!check.ok) return check;
          const next = memories.map((m) =>
            m.id === id
              ? {
                  ...m,
                  category,
                  label: label.trim() || getCategoryLabel(category, isHi),
                  value: value.trim(),
                  updatedAt: Date.now(),
                }
              : m
          );
          const saved = saveMemories(next, isHi);
          if (!saved.ok) {
            setMemoryStorageAvailable(false);
            setMemoryStorageError(saved.error || 'Storage unavailable.');
            return saved;
          }
          setMemoryStorageAvailable(true);
          setMemoryStorageError(null);
          setMemories(next);
          return { ok: true };
        }}
        onDeleteMemory={(id) => {
          const next = memories.filter((m) => m.id !== id);
          const saved = saveMemories(next, isHi);
          if (!saved.ok) {
            setMemoryStorageAvailable(false);
            setMemoryStorageError(saved.error || 'Storage unavailable.');
            return;
          }
          setMemories(next);
        }}
        onClearAll={() => {
          const saved = saveMemories([], isHi);
          if (!saved.ok) {
            setMemoryStorageAvailable(false);
            setMemoryStorageError(saved.error || 'Storage unavailable.');
            return;
          }
          setMemories([]);
        }}
      />

      <PersonalizationModal
        isOpen={personalizationModalOpen}
        onClose={() => setPersonalizationModalOpen(false)}
        language={language}
        settings={personalization}
        onSave={(next) => {
          const res = savePersonalizationSettings(next, isHi);
          if (res.ok) {
            setPersonalization({
              ...next,
              customInstructions: String(next.customInstructions || '').slice(
                0,
                600
              ),
              updatedAt: Date.now(),
            });
          }
          return res;
        }}
      />
    </div>
  );
}
