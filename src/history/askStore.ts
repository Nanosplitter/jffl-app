import type { ModelContent } from './askAgent.ts';
import { isCardItem, type CardItem } from './askCards.ts';
import { cleanSources, suggestionHtml, type WebSource } from './askSearch.ts';
import type { Controls, Source } from './askTools.ts';
import type { ChartSpec } from './chartSpec.ts';

export interface ChartItem { id: string; spec: ChartSpec; warnings: string[]; controls?: Controls }
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  charts: ChartItem[];
  cards?: CardItem[];
  followUps: string[];
  webSources?: WebSource[];
  searchSuggestions?: string;
  error?: string;
}
export interface Stored {
  v: 1;
  messages: ChatMessage[];
  contents: ModelContent[];
  sources: Array<{ id: string; source: Source }>;
}

export const STORE_KEY = 'jffl.ask.chat.v1';
export const THINK_HARDER_KEY = 'jffl.ask.think-harder';

export interface ThinkHarderIntent { v: 1; question: string; answerId: string }

export function serializeThinkHarder(intent: ThinkHarderIntent) {
  return JSON.stringify({ v: 1, question: intent.question.trim().slice(0, 500), answerId: intent.answerId } satisfies ThinkHarderIntent);
}

export function deserializeThinkHarder(raw: string | null): ThinkHarderIntent | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ThinkHarderIntent> | null;
    if (!value || value.v !== 1 || typeof value.question !== 'string' || typeof value.answerId !== 'string') return null;
    const question = value.question.trim();
    if (!question || !value.answerId) return null;
    return { v: 1, question: question.slice(0, 500), answerId: value.answerId };
  } catch {
    return null;
  }
}
const MAX_STORED_CHARS = 1_500_000;

export function serialize(state: Omit<Stored, 'v'>): string | null {
  const text = JSON.stringify({ v: 1, ...state } satisfies Stored);
  return text.length > MAX_STORED_CHARS ? null : text;
}

export function deserialize(raw: string | null): Stored | null {
  if (!raw || raw.length > MAX_STORED_CHARS) return null;
  try {
    const value = JSON.parse(raw) as Partial<Stored> | null;
    if (!value || value.v !== 1 || !Array.isArray(value.messages) || !Array.isArray(value.contents) || !Array.isArray(value.sources)) return null;
    const messages = value.messages.filter((message): message is ChatMessage => !!message && (message.role === 'user' || message.role === 'assistant')
      && typeof message.text === 'string' && Array.isArray(message.charts) && Array.isArray(message.followUps))
      .map(message => {
        const webSources = cleanSources(message.webSources);
        const searchSuggestions = suggestionHtml(message.searchSuggestions);
        const { webSources: _web, searchSuggestions: _html, ...rest } = message;
        return {
          ...rest,
          ...(message.cards === undefined ? {} : { cards: Array.isArray(message.cards) ? message.cards.filter(isCardItem).slice(0, 4) : [] }),
          ...(webSources.length ? { webSources } : {}),
          ...(searchSuggestions ? { searchSuggestions } : {}),
        };
      });
    return { v: 1, messages, contents: value.contents as ModelContent[], sources: value.sources };
  } catch {
    return null;
  }
}
