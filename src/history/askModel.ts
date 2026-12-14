import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, ThinkingLevel, type Content } from 'firebase/ai';
import { fetchAndActivate, getRemoteConfig, getValue } from 'firebase/remote-config';
import { getAiFirebaseApp } from '../firebaseApp';
import type { ModelLike } from './askAgent.ts';
import { buildSystemPrompt, declarationsFor, type LivePromptInfo } from './askDeclarations.ts';
import { readGrounding, SEARCH_MAX_OUTPUT_TOKENS, SEARCH_SYSTEM, type WebLookup } from './askSearch.ts';

/** Gemini 3.x Flash output ceiling. Thinking tokens count toward the same budget, so a low cap cuts the visible answer off. */
export const MAX_OUTPUT_TOKENS = 65_536;

/** Remote Config defaults. Changing them in the Firebase console takes effect without a deploy. */
export const REMOTE_DEFAULTS = {
  ask_enabled: true,
  ask_web_search: true,
  ask_model: 'gemini-3.8-flash',
  ask_thinking: 'low',
  ask_max_output_tokens: MAX_OUTPUT_TOKENS,
} as const;

export interface Assistant { model: ModelLike; hardModel: ModelLike; modelName: string; mock: boolean; search?: (query: string, signal?: AbortSignal) => Promise<WebLookup> }

export class AssistantUnavailable extends Error {
  constructor(message: string) { super(message); this.name = 'AssistantUnavailable'; }
}

const THINKING: Record<string, string | undefined> = {
  minimal: ThinkingLevel.MINIMAL, low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH, default: undefined,
};

async function readRemote(app: NonNullable<ReturnType<typeof getAiFirebaseApp>>) {
  const values = { ...REMOTE_DEFAULTS } as { ask_enabled: boolean; ask_web_search: boolean; ask_model: string; ask_thinking: string; ask_max_output_tokens: number };
  try {
    const config = getRemoteConfig(app);
    config.defaultConfig = { ...REMOTE_DEFAULTS };
    config.settings.minimumFetchIntervalMillis = 60 * 60 * 1000;
    config.settings.fetchTimeoutMillis = 4000;
    await fetchAndActivate(config);
    values.ask_enabled = getValue(config, 'ask_enabled').asBoolean();
    values.ask_web_search = getValue(config, 'ask_web_search').asBoolean();
    values.ask_model = getValue(config, 'ask_model').asString() || REMOTE_DEFAULTS.ask_model;
    values.ask_thinking = getValue(config, 'ask_thinking').asString() || REMOTE_DEFAULTS.ask_thinking;
    values.ask_max_output_tokens = getValue(config, 'ask_max_output_tokens').asNumber() || REMOTE_DEFAULTS.ask_max_output_tokens;
  } catch {
    // A failed fetch keeps the defaults; the kill switch only works when Remote Config is reachable.
  }
  return values;
}

/**
 * Connects to Gemini through Firebase AI Logic. The browser never holds a Gemini key: requests go through Firebase,
 * protected by App Check and the project's quotas.
 */
export async function loadAssistant(managers: string[], live?: LivePromptInfo | null): Promise<Assistant> {
  const app = getAiFirebaseApp();
  if (!app) {
    if (import.meta.env.DEV) {
      const { createMockModel } = await import('./askMock.ts');
      const model = createMockModel();
      return { model, hardModel: model, modelName: 'local-mock', mock: true };
    }
    throw new AssistantUnavailable('The assistant is not set up on this site yet.');
  }
  if (import.meta.env.DEV && import.meta.env.VITE_ASK_MOCK === 'true') {
    const { createMockModel } = await import('./askMock.ts');
    const model = createMockModel();
    return { model, hardModel: model, modelName: 'local-mock', mock: true };
  }

  const siteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;
  if (!siteKey && !import.meta.env.DEV) throw new AssistantUnavailable('The assistant is not set up on this site yet.');

  const remote = await readRemote(app);
  if (!remote.ask_enabled) throw new AssistantUnavailable('The assistant is paused right now. Please check back later.');

  if (siteKey) {
    if (import.meta.env.DEV) (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
    try {
      initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true });
    } catch {
      // Already initialized in this page session.
    }
  }

  const ai = getAI(app, { backend: new GoogleAIBackend() });
  const web = remote.ask_web_search;
  const systemInstruction = buildSystemPrompt(managers, live, { web });
  const tools = [{ functionDeclarations: declarationsFor(web) as never }];
  const model = bindModel(getGenerativeModel(ai, {
    model: remote.ask_model, systemInstruction, tools, generationConfig: generationConfig(remote.ask_max_output_tokens, remote.ask_thinking),
  }));
  const hardModel = bindModel(getGenerativeModel(ai, {
    model: remote.ask_model, systemInstruction, tools, generationConfig: generationConfig(remote.ask_max_output_tokens, 'high'),
  }));
  const search = web ? bindSearch(getGenerativeModel(ai, {
    model: remote.ask_model,
    systemInstruction: SEARCH_SYSTEM,
    tools: [{ googleSearch: {} }] as never,
    generationConfig: { maxOutputTokens: SEARCH_MAX_OUTPUT_TOKENS, thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } },
  })) : undefined;
  return { model, hardModel, modelName: remote.ask_model, mock: false, ...(search ? { search } : {}) };
}

function bindSearch(generative: { generateContent: (request: string, options?: { signal?: AbortSignal }) => Promise<{ response: unknown }> }): (query: string, signal?: AbortSignal) => Promise<WebLookup> {
  return async (query, signal) => {
    const result = await generative.generateContent(query, signal ? { signal } : undefined);
    const lookup = readGrounding(result.response);
    if (!lookup.text.trim()) throw new Error('empty');
    return lookup;
  };
}

function generationConfig(maxOutputTokens: number, thinking: string) {
  const level = THINKING[thinking.toLowerCase()];
  return {
    maxOutputTokens: Math.min(Math.max(maxOutputTokens, 512), MAX_OUTPUT_TOKENS),
    ...(level ? { thinkingConfig: { thinkingLevel: level as never } } : {}),
  };
}

function bindModel(generative: ReturnType<typeof getGenerativeModel>): ModelLike {
  return {
    async generateContentStream(request, options) {
      const result = await generative.generateContentStream({ contents: request.contents as unknown as Content[] }, options?.signal ? { signal: options.signal } : undefined);
      return { stream: result.stream as AsyncIterable<never>, response: result.response as Promise<never> };
    },
  };
}
