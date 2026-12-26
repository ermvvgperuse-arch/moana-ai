export type LanguageMode = 'auto' | 'en' | 'hi';

export type ThemeMode = 'light' | 'dark';

export type TopicMode =
  | 'general'
  | 'education'
  | 'technology'
  | 'science'
  | 'knowledge'
  | 'files';

export type AttachmentKind = 'image' | 'pdf' | 'docx' | 'text';

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  kind: AttachmentKind;
  size: number;
  /** Base64 payload (without data URL prefix) for images and PDFs */
  data?: string;
  /** Data URL for rendering image previews in the browser */
  previewUrl?: string;
  /** UTF-8 text content for plain text / code / markdown / CSV / DOCX / extracted PDF files */
  textContent?: string;
  /** Page count when extracted from a multi-page PDF */
  pageCount?: number;
  /** Flag when raw binary data was dropped during localStorage quota cleanup */
  strippedFromStorage?: boolean;
}

export interface ParsedPage {
  pageNumber: number;
  text: string;
}

export interface ParsedTable {
  id: string;
  pageNumber?: number;
  headers: string[];
  rows: string[][];
}

export interface DocumentEntityItem {
  value: string;
  pages: number[];
}

export interface ExtractedEntities {
  dates: DocumentEntityItem[];
  names: DocumentEntityItem[];
  organizations: DocumentEntityItem[];
  amounts: DocumentEntityItem[];
  contacts: DocumentEntityItem[];
}

export interface ParsedDocument {
  id: string;
  name: string;
  kind: 'pdf' | 'docx' | 'txt';
  mimeType: string;
  size: number;
  pages: ParsedPage[];
  pageCount: number;
  pageNumbersAvailable: boolean;
  fullText: string;
  wordCount: number;
  tables: ParsedTable[];
  entities: ExtractedEntities;
  extractiveSummary: { text: string; pageNumber?: number }[];
  isScannedLike: boolean;
  truncatedPages?: boolean;
  base64Pdf?: string;
  uploadedAt: number;
}

export interface SearchSource {
  url: string;
  title: string;
  siteName: string;
  publishedDate?: string;
  isOfficial?: boolean;
}

export type MemoryCategory = 'name' | 'language' | 'preference' | 'project';

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  label: string;
  value: string;
  createdAt: number;
  updatedAt: number;
}

export interface MemorySuggestion {
  id: string;
  category: MemoryCategory;
  label: string;
  value: string;
  sourceText: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: Attachment[];
  sources?: SearchSource[];
  usedWebSearch?: boolean;
  searchFallbackUrl?: string;
  localAnswer?: boolean;
  locationPrompt?: {
    query: string;
    status: 'pending' | 'granted' | 'denied';
  };
  memorySuggestion?: MemorySuggestion & {
    status: 'pending' | 'saved' | 'dismissed';
  };
  createdAt: number;
  isError?: boolean;
}

export type PersonalizationLanguage = 'hi' | 'en' | 'both';

export type ResponseStyle = 'simple' | 'detailed' | 'professional' | 'teacher';

export interface PersonalizationSettings {
  enabled: boolean;
  responseLanguage: PersonalizationLanguage;
  responseStyle: ResponseStyle;
  customInstructions: string;
  updatedAt: number;
}

export interface Conversation {
  id: string;
  title: string;
  topic: TopicMode;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}
