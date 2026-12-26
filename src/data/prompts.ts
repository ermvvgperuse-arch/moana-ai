import type { LanguageMode, TopicMode } from '../types';

export const MOANA_EMBLEM_URL = '/src/assets/images/moana_emblem_1798210469344.jpg';

export interface TopicDefinition {
  id: TopicMode;
  labelEn: string;
  labelHi: string;
  shortDescEn: string;
  shortDescHi: string;
}

export const TOPICS: TopicDefinition[] = [
  {
    id: 'general',
    labelEn: 'General',
    labelHi: 'सामान्य',
    shortDescEn: 'Everyday help, writing, and clear explanations',
    shortDescHi: 'रोज़मर्रा की मदद, लेखन और सरल व्याख्या',
  },
  {
    id: 'education',
    labelEn: 'Education',
    labelHi: 'शिक्षा',
    shortDescEn: 'Study guides, step-by-step lessons, and practice',
    shortDescHi: 'अध्ययन सामग्री, आसान पाठ और अभ्यास',
  },
  {
    id: 'technology',
    labelEn: 'Technology',
    labelHi: 'प्रौद्योगिकी',
    shortDescEn: 'Coding, AI, apps, and digital concepts',
    shortDescHi: 'कोडिंग, एआई, ऐप्स और तकनीकी समझ',
  },
  {
    id: 'science',
    labelEn: 'Science',
    labelHi: 'विज्ञान',
    shortDescEn: 'Physics, biology, chemistry, and space made simple',
    shortDescHi: 'भौतिकी, जीव विज्ञान, रसायन और अंतरिक्ष',
  },
  {
    id: 'knowledge',
    labelEn: 'General Knowledge',
    labelHi: 'सामान्य ज्ञान',
    shortDescEn: 'History, geography, world affairs, and facts',
    shortDescHi: 'इतिहास, भूगोल, दुनिया और रोचक तथ्य',
  },
  {
    id: 'files',
    labelEn: 'Images & Docs',
    labelHi: 'छवि और दस्तावेज़',
    shortDescEn: 'Upload photos, diagrams, PDFs, or text files',
    shortDescHi: 'फ़ोटो, आरेख, PDF या टेक्स्ट फ़ाइलें समझें',
  },
];

export interface StarterPrompt {
  title: string;
  prompt: string;
}

const PROMPTS_EN: Record<TopicMode, StarterPrompt[]> = {
  general: [
    {
      title: 'Plan a study routine',
      prompt: 'Help me build a calm, practical 2-hour daily study routine.',
    },
    {
      title: 'Explain in Hindi & English',
      prompt: 'Explain the difference between weather and climate in simple English and Hindi.',
    },
    {
      title: 'Write a polite email',
      prompt: 'Draft a clear, polite email asking a teacher for an assignment extension.',
    },
    {
      title: 'Everyday science question',
      prompt: 'Why does the sky look blue during the day and orange at sunset?',
    },
  ],
  education: [
    {
      title: 'Understand photosynthesis',
      prompt: 'Explain photosynthesis step by step with a simple everyday analogy.',
    },
    {
      title: 'Fractions made easy',
      prompt: 'Teach me how to add fractions with different denominators using easy examples.',
    },
    {
      title: 'Exam revision tips',
      prompt: 'Share 5 proven techniques to remember concepts better before an exam.',
    },
    {
      title: 'Practice quiz',
      prompt: 'Create a 5-question beginner quiz on the Indian Constitution with answers at the end.',
    },
  ],
  technology: [
    {
      title: 'How the internet works',
      prompt: 'Explain how a website loads in my browser in simple, non-technical language.',
    },
    {
      title: 'Learn Python basics',
      prompt: 'Show me a beginner-friendly Python example explaining loops and lists.',
    },
    {
      title: 'Stay safe online',
      prompt: 'What are the most important everyday habits to keep my accounts safe from scams?',
    },
    {
      title: 'AI vs Machine Learning',
      prompt: 'Explain the difference between AI and Machine Learning using a simple example.',
    },
  ],
  science: [
    {
      title: 'How black holes form',
      prompt: 'Explain how a black hole forms and why light cannot escape it in simple language.',
    },
    {
      title: 'DNA explained simply',
      prompt: 'What is DNA and how does it act like an instruction manual for living things?',
    },
    {
      title: 'Electricity & voltage',
      prompt: 'Explain current, voltage, and resistance using a water pipe analogy.',
    },
    {
      title: 'Why seasons change',
      prompt: 'Explain why Earth has summer and winter in a clear, easy way.',
    },
  ],
  knowledge: [
    {
      title: 'Solar system overview',
      prompt: 'Give me a concise comparison table of the 8 planets in our solar system.',
    },
    {
      title: 'World rivers & capitals',
      prompt: 'List 6 major rivers of the world along with the countries they flow through.',
    },
    {
      title: 'Renewable energy types',
      prompt: 'Compare solar, wind, and hydro energy with their main strengths and limits.',
    },
    {
      title: 'Key historical inventions',
      prompt: 'Name 5 inventions that changed everyday human life and explain why.',
    },
  ],
  files: [
    {
      title: 'Summarize a PDF',
      prompt: 'Attach a PDF below and ask me: "Summarize the key points of this document in simple language."',
    },
    {
      title: 'Explain a diagram or photo',
      prompt: 'Upload an image or textbook diagram and ask me to explain every part clearly.',
    },
    {
      title: 'Translate a document',
      prompt: 'Share any English or Hindi document and ask me to translate it naturally.',
    },
    {
      title: 'Solve a homework photo',
      prompt: 'Upload a clear photo of a problem and ask for a step-by-step explanation.',
    },
  ],
};

const PROMPTS_HI: Record<TopicMode, StarterPrompt[]> = {
  general: [
    {
      title: 'पढ़ाई की दिनचर्या बनाएँ',
      prompt: 'मेरे लिए रोज़ाना 2 घंटे की सरल और असरदार पढ़ाई की योजना बनाइए।',
    },
    {
      title: 'मौसम और जलवायु',
      prompt: 'मौसम और जलवायु में क्या अंतर है? कृपया आसान उदाहरण से समझाइए।',
    },
    {
      title: 'विनम्र ईमेल लिखें',
      prompt: 'असाइनमेंट जमा करने के लिए थोड़ा अतिरिक्त समय माँगने हेतु एक विनम्र ईमेल लिखें।',
    },
    {
      title: 'आसमान नीला क्यों है',
      prompt: 'दिन में आसमान नीला और सूर्यास्त के समय नारंगी क्यों दिखाई देता है?',
    },
  ],
  education: [
    {
      title: 'प्रकाश संश्लेषण समझें',
      prompt: 'प्रकाश संश्लेषण (Photosynthesis) को सरल उदाहरण सहित चरण-दर-चरण समझाइए।',
    },
    {
      title: 'भिन्न (Fractions) सीखें',
      prompt: 'अलग-अलग हर वाली भिन्नों को जोड़ने का तरीका आसान उदाहरणों से सिखाइए।',
    },
    {
      title: 'परीक्षा की तैयारी',
      prompt: 'परीक्षा से पहले पढ़ाई को लंबे समय तक याद रखने के 5 आसान तरीके बताइए।',
    },
    {
      title: 'अभ्यास प्रश्नोत्तरी',
      prompt: 'भारतीय संविधान पर 5 सरल प्रश्न और उनके उत्तर तैयार कीजिए।',
    },
  ],
  technology: [
    {
      title: 'इंटरनेट कैसे काम करता है',
      prompt: 'जब हम ब्राउज़र में कोई वेबसाइट खोलते हैं तो पर्दे के पीछे क्या होता है? सरल भाषा में बताइए।',
    },
    {
      title: 'Python की शुरुआत',
      prompt: 'Python में list और loop को एक छोटे और आसान उदाहरण के साथ समझाइए।',
    },
    {
      title: 'ऑनलाइन सुरक्षा',
      prompt: 'ऑनलाइन ठगी से बचने और अपने खाते सुरक्षित रखने के सबसे ज़रूरी नियम बताइए।',
    },
    {
      title: 'AI और मशीन लर्निंग',
      prompt: 'AI और Machine Learning में क्या अंतर है? आसान हिंदी में समझाइए।',
    },
  ],
  science: [
    {
      title: 'ब्लैक होल क्या होता है',
      prompt: 'ब्लैक होल कैसे बनता है और प्रकाश भी उससे बाहर क्यों नहीं निकल पाता?',
    },
    {
      title: 'DNA की सरल समझ',
      prompt: 'DNA क्या होता है और यह हमारे शरीर के लिए निर्देश पुस्तिका की तरह कैसे काम करता है?',
    },
    {
      title: 'वोल्टेज और करंट',
      prompt: 'पानी के पाइप के उदाहरण से करंट, वोल्टेज और रेज़िस्टेंस को समझाइए।',
    },
    {
      title: 'मौसम क्यों बदलते हैं',
      prompt: 'पृथ्वी पर गर्मी, सर्दी और बारिश के मौसम क्यों बदलते हैं?',
    },
  ],
  knowledge: [
    {
      title: 'सौरमंडल के ग्रह',
      prompt: 'हमारे सौरमंडल के सभी 8 ग्रहों की संक्षिप्त तुलना तालिका बनाइए।',
    },
    {
      title: 'विश्व की प्रमुख नदियाँ',
      prompt: 'दुनिया की 6 प्रमुख नदियों के नाम और वे किन देशों से बहती हैं, बताइए।',
    },
    {
      title: 'नवीकरणीय ऊर्जा',
      prompt: 'सौर, पवन और जल ऊर्जा के मुख्य लाभ और सीमाएँ बताइए।',
    },
    {
      title: 'प्रमुख आविष्कार',
      prompt: 'ऐसे 5 आविष्कार बताइए जिन्होंने मानव जीवन को पूरी तरह बदल दिया।',
    },
  ],
  files: [
    {
      title: 'PDF का सारांश',
      prompt: 'नीचे से कोई PDF संलग्न करें और पूछें: "इस दस्तावेज़ के मुख्य बिंदु सरल भाषा में बताइए।"',
    },
    {
      title: 'चित्र या आरेख समझें',
      prompt: 'कोई फ़ोटो या किताब का चित्र अपलोड करें और उसके हर हिस्से की व्याख्या माँगें।',
    },
    {
      title: 'दस्तावेज़ का अनुवाद',
      prompt: 'अंग्रेज़ी या हिंदी की कोई फ़ाइल जोड़ें और उसका सहज अनुवाद प्राप्त करें।',
    },
    {
      title: 'प्रश्न हल करें',
      prompt: 'किसी प्रश्न की साफ़ फ़ोटो अपलोड करें और चरण-दर-चरण हल पूछें।',
    },
  ],
};

export function getStarterPrompts(
  topic: TopicMode,
  language: LanguageMode
): StarterPrompt[] {
  if (language === 'hi') {
    return PROMPTS_HI[topic] ?? PROMPTS_HI.general;
  }
  return PROMPTS_EN[topic] ?? PROMPTS_EN.general;
}

export function getTopicLabel(
  topic: TopicMode,
  language: LanguageMode
): string {
  const found = TOPICS.find((t) => t.id === topic) ?? TOPICS[0];
  return language === 'hi' ? found.labelHi : found.labelEn;
}
