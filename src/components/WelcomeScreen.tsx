import type { LanguageMode, TopicMode } from '../types';
import { TOPICS, getStarterPrompts } from '../data/prompts';
import { MoanaEmblem } from './Sidebar';

interface WelcomeScreenProps {
  topic: TopicMode;
  language: LanguageMode;
  onSelectTopic: (topic: TopicMode) => void;
  onPickPrompt: (prompt: string) => void;
}

export function WelcomeScreen({
  topic,
  language,
  onSelectTopic,
  onPickPrompt,
}: WelcomeScreenProps) {
  const isHi = language === 'hi';
  const prompts = getStarterPrompts(topic, language);

  return (
    <div className="flex flex-col items-center justify-center min-h-full px-4 py-8 sm:py-12">
      <div className="w-full max-w-2xl mx-auto">
        <div className="flex flex-col items-center text-center">
          <MoanaEmblem size={56} />
          <h1
            className="mt-5 font-display text-[clamp(1.85rem,3.4vw,2.5rem)] font-semibold tracking-tight text-[#0F222B] dark:text-white leading-tight"
            style={{ textWrap: 'balance' }}
          >
            {isHi ? 'नमस्ते, मैं मोआना हूँ।' : "Hello, I'm MOANA."}
          </h1>
          <p className="mt-2.5 max-w-lg text-[15px] leading-relaxed text-[#4C636E] dark:text-[#9CB3BD]">
            {isHi
              ? 'आपकी व्यक्तिगत हिंदी और अंग्रेज़ी सहायक — शिक्षा, प्रौद्योगिकी, विज्ञान, सामान्य ज्ञान, छवियों और दस्तावेज़ों के स्पष्ट और सरल उत्तरों के लिए।'
              : 'Your personal assistant in English and Hindi for education, technology, science, general knowledge, images, and documents.'}
          </p>
        </div>

        {/* Topic quick selector */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-1.5">
          {TOPICS.map((t) => {
            const active = t.id === topic;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTopic(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                  active
                    ? 'bg-[#0E6B78] border-[#0E6B78] text-white dark:bg-[#1E818F] dark:border-[#1E818F]'
                    : 'bg-white border-[#D6E0E4] text-[#354E59] hover:bg-[#ECF1F3] dark:bg-[#111E24] dark:border-[#243842] dark:text-[#B4C8D1] dark:hover:bg-[#172830]'
                }`}
              >
                {isHi ? t.labelHi : t.labelEn}
              </button>
            );
          })}
        </div>

        {/* Starter prompt cards */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {prompts.map((item) => (
            <button
              key={item.title}
              type="button"
              onClick={() => onPickPrompt(item.prompt)}
              className="group text-left rounded-xl border border-[#DCE5E9] dark:border-[#22353E] bg-white dark:bg-[#111E24] hover:border-[#0E6B78]/60 dark:hover:border-[#38A3B0]/60 px-4 py-3.5 transition-colors cursor-pointer"
            >
              <p className="text-sm font-medium text-[#0F222B] dark:text-[#EDF4F7] group-hover:text-[#0E6B78] dark:group-hover:text-[#6EC6D2] transition-colors">
                {item.title}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#58707B] dark:text-[#8CA3AE] line-clamp-2">
                {item.prompt}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
