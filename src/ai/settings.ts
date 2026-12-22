import { create } from 'zustand';

/*
 * AI settings live only in this browser (localStorage). Keys are never written to the
 * board, to presence, or to any peer message: in a session a guest can use the host's
 * AI only by asking the host's browser to run the request (see session.ts).
 */

export type Provider = 'anthropic' | 'openai' | 'gemini' | 'openrouter' | 'ollama';

export const PROVIDERS: { id: Provider; name: string; needsKey: boolean; keyUrl?: string; defaultModel: string }[] = [
  { id: 'anthropic', name: 'Anthropic (Claude)', needsKey: true, keyUrl: 'https://platform.claude.com/settings/keys', defaultModel: 'claude-opus-5-5' },
  { id: 'openai', name: 'OpenAI', needsKey: true, keyUrl: 'https://platform.openai.com/api-keys', defaultModel: '' },
  { id: 'gemini', name: 'Google Gemini', needsKey: true, keyUrl: 'https://aistudio.google.com/apikey', defaultModel: '' },
  { id: 'openrouter', name: 'OpenRouter', needsKey: true, keyUrl: 'https://openrouter.ai/keys', defaultModel: '' },
  { id: 'ollama', name: 'Ollama (local, free)', needsKey: false, defaultModel: '' },
];

export interface AISettings {
  provider: Provider;
  keys: Partial<Record<Provider, string>>;
  models: Partial<Record<Provider, string>>;
  ollamaUrl: string;
  /** when hosting a session, let editors run AI actions on this browser's AI */
  shareWithGuests: boolean;
}

const KEY = 'lawha.ai';

function load(): AISettings {
  const base: AISettings = { provider: 'anthropic', keys: {}, models: {}, ollamaUrl: 'http://localhost:11434', shareWithGuests: false };
  try {
    return { ...base, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return base;
  }
}

export const useAISettings = create<AISettings>(() => load());

export function updateAISettings(patch: Partial<AISettings>) {
  useAISettings.setState(patch);
  localStorage.setItem(KEY, JSON.stringify(useAISettings.getState()));
}

export function modelFor(s: AISettings, p: Provider = s.provider) {
  return s.models[p]?.trim() || PROVIDERS.find((x) => x.id === p)!.defaultModel;
}

/** True when this browser can run AI requests itself. */
export function hasOwnAI(s: AISettings = useAISettings.getState()) {
  const info = PROVIDERS.find((x) => x.id === s.provider)!;
  return (!info.needsKey || !!s.keys[s.provider]?.trim()) && !!modelFor(s);
}
