import { useMemo, useState } from 'react';
import {
  Brain,
  Check,
  Clock,
  FileText,
  Image as ImageIcon,
  MapPin,
  MessageSquare,
  Moon,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Conversation, LanguageMode, ThemeMode, TopicMode } from '../types';
import type { VoiceSettings } from '../utils/speech';
import { MOANA_EMBLEM_URL, TOPICS, getTopicLabel } from '../data/prompts';

interface SidebarProps {
  workspaceMode: 'chat' | 'docs' | 'studio';
  onChangeWorkspaceMode: (mode: 'chat' | 'docs' | 'studio') => void;
  conversations: Conversation[];
  activeId: string | null;
  activeTopic: TopicMode;
  language: LanguageMode;
  theme: ThemeMode;
  isOpen: boolean;
  onClose: () => void;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  onSelectTopic: (topic: TopicMode) => void;
  onToggleTheme: () => void;
  voiceSettings: VoiceSettings;
  onUpdateVoiceSettings: (next: VoiceSettings) => void;
  showLiveClock: boolean;
  onToggleLiveClock: () => void;
  liveClockText: string;
  deviceTimezone: string;
  locationShared: boolean;
  locationBusy: boolean;
  onRequestLocation: () => void;
  onClearLocation: () => void;
  memoryEnabled: boolean;
  memoryCount: number;
  memoryStorageAvailable: boolean;
  onToggleMemory: () => void;
  onOpenMemoryModal: () => void;
  personalizationEnabled: boolean;
  onOpenPersonalizationModal: () => void;
}

function formatRelativeDate(ts: number, language: LanguageMode): string {
  const diffMs = Date.now() - ts;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return language === 'hi' ? 'अभी' : 'Just now';
  if (diffMin < 60) {
    return language === 'hi' ? `${diffMin} मि. पहले` : `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return language === 'hi' ? `${diffHr} घं. पहले` : `${diffHr}h ago`;
  }
  const d = new Date(ts);
  return d.toLocaleDateString(language === 'hi' ? 'hi-IN' : 'en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function MoanaEmblem({ size = 32 }: { size?: number }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-lg bg-[#0E6B78] text-white flex items-center justify-center shrink-0"
        aria-hidden="true"
      >
        <svg
          width={Math.round(size * 0.6)}
          height={Math.round(size * 0.6)}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        >
          <path d="M3 15c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 2.5-1.5 3-2" />
          <path d="M6 10a6 6 0 0 1 12 0" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src={MOANA_EMBLEM_URL}
      alt="MOANA AI emblem"
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className="rounded-lg object-cover shrink-0 border border-[#D4DFE3] dark:border-[#243842]"
      style={{ width: size, height: size }}
    />
  );
}

export function Sidebar({
  workspaceMode,
  onChangeWorkspaceMode,
  conversations,
  activeId,
  activeTopic,
  language,
  theme,
  isOpen,
  onClose,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  onSelectTopic,
  onToggleTheme,
  voiceSettings,
  onUpdateVoiceSettings,
  showLiveClock,
  onToggleLiveClock,
  liveClockText,
  deviceTimezone,
  locationShared,
  locationBusy,
  onRequestLocation,
  onClearLocation,
  memoryEnabled,
  memoryCount,
  memoryStorageAvailable,
  onToggleMemory,
  onOpenMemoryModal,
  personalizationEnabled,
  onOpenPersonalizationModal,
}: SidebarProps) {
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const isHi = language === 'hi';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return sorted;
    return sorted.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [conversations, query]);

  const sidebarBody = (
    <aside className="flex h-full w-[272px] shrink-0 flex-col bg-[#ECF1F3] dark:bg-[#0E181D] border-r border-[#DCE5E9] dark:border-[#1D2F38]">
      {/* Brand header */}
      <div className="flex items-center justify-between px-4 h-16 shrink-0 border-b border-[#DCE5E9] dark:border-[#1D2F38]">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onClose();
          }}
          className="flex items-center gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E6B78] rounded-lg"
        >
          <MoanaEmblem size={30} />
          <span className="font-display text-[17px] font-semibold tracking-tight text-[#0F222B] dark:text-[#EDF4F7] whitespace-nowrap shrink-0">
            MOANA AI
          </span>
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close sidebar"
          className="lg:hidden rounded-lg p-2 text-[#4A626D] hover:bg-[#DFE8EC] dark:text-[#9BB2BC] dark:hover:bg-[#192931] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode switcher + Primary New Chat + Search */}
      <div className="p-4 space-y-3 shrink-0">
        <div
          role="group"
          aria-label="Workspace mode"
          className="grid grid-cols-3 gap-1 rounded-lg bg-[#E0E7EA] dark:bg-[#15242B] p-1"
        >
          <button
            type="button"
            onClick={() => {
              onChangeWorkspaceMode('chat');
              onClose();
            }}
            className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap min-h-[34px] ${
              workspaceMode === 'chat'
                ? 'bg-white dark:bg-[#21353F] text-[#0E6B78] dark:text-[#7CD0DB]'
                : 'text-[#4C636E] dark:text-[#96AEBA] hover:text-[#0F222B] dark:hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>{isHi ? 'चैट' : 'Chat'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeWorkspaceMode('docs');
              onClose();
            }}
            className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap min-h-[34px] ${
              workspaceMode === 'docs'
                ? 'bg-white dark:bg-[#21353F] text-[#0E6B78] dark:text-[#7CD0DB]'
                : 'text-[#4C636E] dark:text-[#96AEBA] hover:text-[#0F222B] dark:hover:text-white'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>{isHi ? 'दस्तावेज़' : 'Docs'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeWorkspaceMode('studio');
              onClose();
            }}
            className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap min-h-[34px] ${
              workspaceMode === 'studio'
                ? 'bg-white dark:bg-[#21353F] text-[#0E6B78] dark:text-[#7CD0DB]'
                : 'text-[#4C636E] dark:text-[#96AEBA] hover:text-[#0F222B] dark:hover:text-white'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 shrink-0" />
            <span>{isHi ? 'स्टूडियो' : 'Studio'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onChangeWorkspaceMode('chat');
            onNewChat();
            onClose();
          }}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0E6B78] hover:bg-[#0B5762] dark:bg-[#1A7F8D] dark:hover:bg-[#2291A0] px-4 py-2.5 text-sm font-medium text-white transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0E6B78] focus-visible:ring-offset-2"
        >
          <Plus className="w-4 h-4" />
          <span>{isHi ? 'नई बातचीत' : 'New chat'}</span>
        </button>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#627882] dark:text-[#7D97A2]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isHi ? 'बातचीत खोजें' : 'Search chats'}
            aria-label={isHi ? 'बातचीत खोजें' : 'Search conversations'}
            className="w-full rounded-lg border border-[#D4DFE3] dark:border-[#243842] bg-white dark:bg-[#122026] pl-8.5 pr-8 py-2 text-xs text-[#0F222B] dark:text-[#EBF2F5] placeholder:text-[#6E848E] dark:placeholder:text-[#6F8A96] focus:outline-none focus:border-[#0E6B78] dark:focus:border-[#38A3B0]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#627882] hover:text-[#0F222B] dark:text-[#7D97A2] dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Topic focus list */}
      <div className="px-4 pb-3 border-b border-[#DCE5E9] dark:border-[#1D2F38] shrink-0">
        <p className="px-2 pb-1.5 text-[11px] font-medium text-[#5A717B] dark:text-[#7F98A3]">
          {isHi ? 'विषय चुनें' : 'Focus topic'}
        </p>
        <div className="space-y-0.5">
          {TOPICS.map((topic) => {
            const active = topic.id === activeTopic;
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => {
                  onSelectTopic(topic.id);
                  if (window.innerWidth < 1024) onClose();
                }}
                className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#172830] text-[#0E6B78] dark:text-[#6EC6D2] font-medium border border-[#D4DFE3] dark:border-[#243842]'
                    : 'text-[#3D5560] dark:text-[#A4B9C2] hover:bg-[#E1E9EC] dark:hover:bg-[#15242B] border border-transparent'
                }`}
              >
                <span className="truncate">
                  {isHi ? topic.labelHi : topic.labelEn}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable history */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        <div className="flex items-center justify-between px-2 pb-1">
          <p className="text-[11px] font-medium text-[#5A717B] dark:text-[#7F98A3]">
            {isHi ? 'हाल की बातचीत' : 'Recent chats'}
          </p>
          {conversations.length > 0 && (
            <span className="text-[11px] text-[#6E848E] dark:text-[#6E8995] tabular-nums">
              {filtered.length}
            </span>
          )}
        </div>

        {filtered.length === 0 ? (
          <p className="px-2 py-4 text-xs leading-relaxed text-[#627882] dark:text-[#7F98A3]">
            {query
              ? isHi
                ? 'कोई मिलती-जुलती बातचीत नहीं मिली।'
                : 'No matching conversations found.'
              : isHi
              ? 'आपकी सहेजी गई बातचीत यहाँ दिखाई देगी।'
              : 'Your conversations will appear here automatically.'}
          </p>
        ) : (
          filtered.map((conv) => {
            const isSelected = conv.id === activeId;
            const isConfirming = confirmDeleteId === conv.id;

            return (
              <div
                key={conv.id}
                className={`group flex items-center gap-1 rounded-lg px-2 py-2 transition-colors ${
                  isSelected
                    ? 'bg-white dark:bg-[#172830] border border-[#D4DFE3] dark:border-[#243842]'
                    : 'border border-transparent hover:bg-[#E1E9EC] dark:hover:bg-[#15242B]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onChangeWorkspaceMode('chat');
                    onSelectConversation(conv.id);
                    onClose();
                  }}
                  className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none"
                >
                  <p
                    className={`truncate text-[13px] leading-snug ${
                      isSelected
                        ? 'font-medium text-[#0F222B] dark:text-white'
                        : 'text-[#28404B] dark:text-[#C5D5DC]'
                    }`}
                  >
                    {conv.title}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#627882] dark:text-[#7D97A2] truncate tabular-nums">
                    <span>{getTopicLabel(conv.topic, language)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatRelativeDate(conv.updatedAt, language)}</span>
                  </p>
                </button>

                {isConfirming ? (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteConversation(conv.id);
                        setConfirmDeleteId(null);
                      }}
                      aria-label="Confirm delete"
                      className="rounded p-1 text-[#B42318] hover:bg-[#FEE4E2] dark:text-[#F97066] dark:hover:bg-[#3A1E1E] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      aria-label="Cancel delete"
                      className="rounded p-1 text-[#5A717B] hover:bg-[#DCE5E9] dark:text-[#9BB2BC] dark:hover:bg-[#22343D] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(conv.id)}
                    aria-label={isHi ? 'बातचीत हटाएँ' : 'Delete conversation'}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-1.5 text-[#627882] hover:text-[#B42318] hover:bg-[#DCE5E9]/70 dark:text-[#7D97A2] dark:hover:text-[#F97066] dark:hover:bg-[#21333C] transition-all cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Voice assistant settings */}
      <div className="px-4 py-3 border-t border-[#DCE5E9] dark:border-[#1D2F38] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
            {voiceSettings.enabled ? (
              <Volume2 className="w-3.5 h-3.5 text-[#0E6B78] dark:text-[#6EC6D2]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-[#6E848E] dark:text-[#7D97A2]" />
            )}
            <span>{isHi ? 'वॉइस असिस्टेंट' : 'Voice'}</span>
          </span>

          <button
            type="button"
            role="switch"
            aria-checked={voiceSettings.enabled}
            onClick={() =>
              onUpdateVoiceSettings({
                ...voiceSettings,
                enabled: !voiceSettings.enabled,
              })
            }
            className={`rounded-md px-2 py-1 text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              voiceSettings.enabled
                ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                : 'border-[#D4DFE3] bg-white text-[#5A717B] dark:border-[#243842] dark:bg-[#14232A] dark:text-[#86A0AC]'
            }`}
          >
            {voiceSettings.enabled
              ? isHi
                ? 'चालू'
                : 'On'
              : isHi
              ? 'बंद'
              : 'Off'}
          </button>
        </div>

        {voiceSettings.enabled && (
          <div className="flex items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Voice language"
              className="inline-flex items-center rounded-md bg-[#E0E7EA] dark:bg-[#15242B] p-0.5"
            >
              {(['en-IN', 'hi-IN'] as const).map((loc) => {
                const active = voiceSettings.preferredLocale === loc;
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() =>
                      onUpdateVoiceSettings({
                        ...voiceSettings,
                        preferredLocale: loc,
                      })
                    }
                    className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#21353F] text-[#0E6B78] dark:text-[#7CD0DB]'
                        : 'text-[#526A75] dark:text-[#92AAB4]'
                    }`}
                  >
                    {loc === 'hi-IN' ? 'hi-IN' : 'en-IN'}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={voiceSettings.autoSpeak}
              onClick={() =>
                onUpdateVoiceSettings({
                  ...voiceSettings,
                  autoSpeak: !voiceSettings.autoSpeak,
                })
              }
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap border ${
                voiceSettings.autoSpeak
                  ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                  : 'border-transparent text-[#526A75] dark:text-[#92AAB4] hover:bg-[#E1E9EC] dark:hover:bg-[#15242B]'
              }`}
            >
              {isHi ? 'स्वतः बोलें' : 'Auto-speak'}
            </button>
          </div>
        )}
      </div>

      {/* Device context settings: Live clock & explicit location consent */}
      <div className="px-4 py-3 border-t border-[#DCE5E9] dark:border-[#1D2F38] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
            <Clock
              className={`w-3.5 h-3.5 ${
                showLiveClock
                  ? 'text-[#0E6B78] dark:text-[#6EC6D2]'
                  : 'text-[#6E848E] dark:text-[#7D97A2]'
              }`}
            />
            <span>{isHi ? 'लाइव घड़ी' : 'Live clock'}</span>
          </span>

          <button
            type="button"
            role="switch"
            aria-checked={showLiveClock}
            onClick={onToggleLiveClock}
            className={`rounded-md px-2 py-1 text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              showLiveClock
                ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                : 'border-[#D4DFE3] bg-white text-[#5A717B] dark:border-[#243842] dark:bg-[#14232A] dark:text-[#86A0AC]'
            }`}
          >
            {showLiveClock ? (isHi ? 'चालू' : 'On') : isHi ? 'बंद' : 'Off'}
          </button>
        </div>

        {showLiveClock && (
          <div className="rounded-md border border-[#DCE5E9] dark:border-[#243842] bg-white dark:bg-[#122026] px-2.5 py-1.5">
            <p className="text-xs font-medium text-[#0F222B] dark:text-[#E6EEF2] tabular-nums">
              {liveClockText}
            </p>
            <p className="text-[11px] text-[#5D7580] dark:text-[#829BA6] truncate">
              {deviceTimezone}
            </p>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
            <MapPin
              className={`w-3.5 h-3.5 ${
                locationShared
                  ? 'text-[#0E6B78] dark:text-[#6EC6D2]'
                  : 'text-[#6E848E] dark:text-[#7D97A2]'
              }`}
            />
            <span>{isHi ? 'लोकेशन' : 'Location'}</span>
          </span>

          {locationShared ? (
            <button
              type="button"
              onClick={onClearLocation}
              className="rounded-md px-2 py-1 text-[11px] font-medium border border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB] hover:bg-[#D4EAEF] dark:hover:bg-[#1A3E47] transition-colors cursor-pointer whitespace-nowrap"
            >
              {isHi ? 'हटाएँ' : 'Clear'}
            </button>
          ) : (
            <button
              type="button"
              disabled={locationBusy}
              onClick={onRequestLocation}
              className="rounded-md px-2 py-1 text-[11px] font-medium border border-[#D4DFE3] bg-white text-[#3D5560] hover:bg-[#E7EEF1] dark:border-[#243842] dark:bg-[#14232A] dark:text-[#A8BEC7] dark:hover:bg-[#1C2F38] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {locationBusy
                ? isHi
                  ? 'ले रही...'
                  : 'Asking...'
                : isHi
                ? 'अनुमति दें'
                : 'Allow'}
            </button>
          )}
        </div>
      </div>

      {/* Long-Term Memory settings */}
      <div className="px-4 py-3 border-t border-[#DCE5E9] dark:border-[#1D2F38] space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
            <Brain
              className={`w-3.5 h-3.5 ${
                memoryEnabled
                  ? 'text-[#0E6B78] dark:text-[#6EC6D2]'
                  : 'text-[#6E848E] dark:text-[#7D97A2]'
              }`}
            />
            <span>{isHi ? 'मेमोरी' : 'Memory'}</span>
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onOpenMemoryModal();
                if (window.innerWidth < 1024) onClose();
              }}
              className="rounded-md px-2 py-1 text-[11px] font-medium border border-[#D4DFE3] bg-white text-[#3D5560] hover:bg-[#E7EEF1] dark:border-[#243842] dark:bg-[#14232A] dark:text-[#A8BEC7] dark:hover:bg-[#1C2F38] transition-colors cursor-pointer whitespace-nowrap tabular-nums"
            >
              {isHi ? `देखें (${memoryCount})` : `Manage (${memoryCount})`}
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={memoryEnabled}
              onClick={onToggleMemory}
              className={`rounded-md px-2 py-1 text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                memoryEnabled
                  ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                  : 'border-[#D4DFE3] bg-white text-[#5A717B] dark:border-[#243842] dark:bg-[#14232A] dark:text-[#86A0AC]'
              }`}
            >
              {memoryEnabled ? (isHi ? 'चालू' : 'On') : isHi ? 'बंद' : 'Off'}
            </button>
          </div>
        </div>
        {!memoryStorageAvailable && (
          <p className="text-[11px] text-[#B42318] dark:text-[#FDA29B] leading-snug">
            {isHi
              ? 'ब्राउज़र स्टोरेज अनुपलब्ध है — मेमोरी सहेजी नहीं जा सकती।'
              : 'Storage unavailable — memories cannot be saved.'}
          </p>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#28404B] dark:text-[#C8D8DF]">
            <SlidersHorizontal
              className={`w-3.5 h-3.5 ${
                personalizationEnabled
                  ? 'text-[#0E6B78] dark:text-[#6EC6D2]'
                  : 'text-[#6E848E] dark:text-[#7D97A2]'
              }`}
            />
            <span>{isHi ? 'वैयक्तिकरण' : 'Personalize'}</span>
          </span>

          <button
            type="button"
            onClick={() => {
              onOpenPersonalizationModal();
              if (window.innerWidth < 1024) onClose();
            }}
            className={`rounded-md px-2 py-1 text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap ${
              personalizationEnabled
                ? 'border-[#0E6B78]/40 bg-[#E4F2F4] text-[#0B5762] dark:border-[#38A3B0]/50 dark:bg-[#14333B] dark:text-[#7CD0DB]'
                : 'border-[#D4DFE3] bg-white text-[#3D5560] hover:bg-[#E7EEF1] dark:border-[#243842] dark:bg-[#14232A] dark:text-[#A8BEC7] dark:hover:bg-[#1C2F38]'
            }`}
          >
            {personalizationEnabled
              ? isHi
                ? 'चालू · सेटिंग'
                : 'On · Edit'
              : isHi
              ? 'सेटिंग'
              : 'Customize'}
          </button>
        </div>
      </div>

      {/* Footer preferences */}
      <div className="px-4 py-3 border-t border-[#DCE5E9] dark:border-[#1D2F38] flex items-center justify-between gap-2 shrink-0">
        <span className="text-xs text-[#5A717B] dark:text-[#86A0AC] whitespace-nowrap">
          {isHi ? 'हिंदी · English' : 'English · हिंदी'}
        </span>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={
            theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFE3] dark:border-[#243842] bg-white dark:bg-[#14232A] px-2.5 py-1.5 text-xs font-medium text-[#28404B] dark:text-[#D1E0E6] hover:bg-[#E7EEF1] dark:hover:bg-[#1C2F38] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5" />
              <span>{isHi ? 'लाइट' : 'Light'}</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5" />
              <span>{isHi ? 'डार्क' : 'Dark'}</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop rail */}
      <div className="hidden lg:flex h-full">{sidebarBody}</div>

      {/* Mobile slide-over drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
            onClick={onClose}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarBody}</div>
        </div>
      )}
    </>
  );
}
