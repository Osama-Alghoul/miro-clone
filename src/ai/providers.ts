import Anthropic from '@anthropic-ai/sdk';
import { PROVIDERS, modelFor, useAISettings, type AISettings, type Provider } from './settings';

/*
 * One call shape for every provider: a system prompt, a user message (plus optional
 * images) and a JSON schema; the result is parsed JSON. Claude goes through the official
 * SDK with structured outputs; the others use their own REST APIs from the browser.
 */

export interface AIRequest {
  system: string;
  user: string;
  images?: { mediaType: string; data: string }[]; // base64, no data: prefix
  schema: Record<string, unknown>;
}

export class AIError extends Error {}

/** Models that accept server-side refusal fallbacks with the "default" routing. */
const FALLBACK_MODELS = ['claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-1', 'claude-fable-5-2', 'claude-sonnet-5-5'];

export async function generateJSON(req: AIRequest, s: AISettings = useAISettings.getState()): Promise<unknown> {
  const model = modelFor(s);
  if (!model) throw new AIError('Choose a model in AI settings first.');
  switch (s.provider) {
    case 'anthropic':
      return callAnthropic(req, s.keys.anthropic ?? '', model);
    case 'openai':
      return callOpenAICompatible('https://api.openai.com/v1/chat/completions', s.keys.openai ?? '', model, req);
    case 'openrouter':
      return callOpenAICompatible('https://openrouter.ai/api/v1/chat/completions', s.keys.openrouter ?? '', model, req);
    case 'gemini':
      return callGemini(req, s.keys.gemini ?? '', model);
    case 'ollama':
      return callOllama(req, s.ollamaUrl, model);
  }
}

// ---------- Anthropic (official SDK) ----------

async function callAnthropic(req: AIRequest, apiKey: string, model: string): Promise<unknown> {
  // The key belongs to the person using this browser and is sent only to Anthropic.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...(req.images ?? []).map(
      (img): Anthropic.Beta.BetaImageBlockParam => ({
        type: 'image',
        source: { type: 'base64', media_type: img.mediaType as 'image/png', data: img.data },
      }),
    ),
    { type: 'text', text: req.user },
  ];
  const useFallbacks = FALLBACK_MODELS.includes(model);
  try {
    const message = await client.beta.messages
      .stream({
        model,
        max_tokens: 16000,
        system: req.system,
        messages: [{ role: 'user', content }],
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: req.schema } },
        // if a safety classifier declines, the API retries on a suitable model in the same call
        ...(useFallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      })
      .finalMessage();
    if (message.stop_reason === 'refusal') throw new AIError('The model declined this request.');
    if (message.stop_reason === 'max_tokens') throw new AIError('The answer was too long. Try asking for less.');
    const text = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return parseJSON(text);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new AIError('Anthropic rejected the API key.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new AIError('This API key may not use that model.');
    if (e instanceof Anthropic.NotFoundError) throw new AIError(`Model "${model}" was not found.`);
    if (e instanceof Anthropic.RateLimitError) throw new AIError('Rate limited by Anthropic. Wait a moment and try again.');
    if (e instanceof Anthropic.BadRequestError) throw new AIError(`Anthropic: ${e.message}`);
    if (e instanceof Anthropic.APIConnectionError) throw new AIError('Could not reach Anthropic. Are you offline?');
    if (e instanceof Anthropic.APIError) throw new AIError(`Anthropic error ${e.status}: ${e.message}`);
    throw e;
  }
}

// ---------- OpenAI and OpenRouter (chat completions) ----------

async function callOpenAICompatible(url: string, key: string, model: string, req: AIRequest): Promise<unknown> {
  const content = [
    { type: 'text', text: req.user },
    ...(req.images ?? []).map((img) => ({ type: 'image_url', image_url: { url: `data:${img.mediaType};base64,${img.data}` } })),
  ];
  const body = (format: unknown) => ({
    model,
    messages: [
      { role: 'system', content: withSchemaHint(req) },
      { role: 'user', content },
    ],
    response_format: format,
  });
  let res = await postJSON(url, { Authorization: `Bearer ${key}` }, body({ type: 'json_schema', json_schema: { name: 'board', strict: true, schema: req.schema } }));
  if (res.status === 400) {
    // some models don't support schemas; plain JSON mode with the schema in the prompt
    res = await postJSON(url, { Authorization: `Bearer ${key}` }, body({ type: 'json_object' }));
  }
  const data = await readOrThrow(res, url.includes('openrouter') ? 'OpenRouter' : 'OpenAI');
  const msg = data.choices?.[0]?.message;
  if (msg?.refusal) throw new AIError('The model declined this request.');
  return parseJSON(msg?.content ?? '');
}

// ---------- Gemini ----------

async function callGemini(req: AIRequest, key: string, model: string): Promise<unknown> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await postJSON(url, { 'x-goog-api-key': key }, {
    systemInstruction: { parts: [{ text: withSchemaHint(req) }] },
    contents: [
      {
        role: 'user',
        parts: [...(req.images ?? []).map((img) => ({ inlineData: { mimeType: img.mediaType, data: img.data } })), { text: req.user }],
      },
    ],
    generationConfig: { responseMimeType: 'application/json' },
  });
  const data = await readOrThrow(res, 'Gemini');
  const text = data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
  if (!text) throw new AIError('Gemini returned no answer (it may have blocked the request).');
  return parseJSON(text);
}

// ---------- Ollama (local) ----------

async function callOllama(req: AIRequest, baseUrl: string, model: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        format: req.schema,
        messages: [
          { role: 'system', content: withSchemaHint(req) },
          { role: 'user', content: req.user, ...(req.images?.length ? { images: req.images.map((i) => i.data) } : {}) },
        ],
      }),
    });
  } catch {
    throw new AIError(`Could not reach Ollama at ${baseUrl}. Is it running, and does OLLAMA_ORIGINS allow this site?`);
  }
  const data = await readOrThrow(res, 'Ollama');
  return parseJSON(data.message?.content ?? '');
}

// ---------- model lists (for the settings picker) ----------

export async function listModels(p: Provider, s: AISettings): Promise<string[]> {
  const key = s.keys[p] ?? '';
  switch (p) {
    case 'anthropic': {
      const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
      const ids: string[] = [];
      for await (const m of client.models.list()) ids.push(m.id);
      return ids;
    }
    case 'openai': {
      const data = await readOrThrow(await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } }), 'OpenAI');
      return (data.data ?? []).map((m: { id: string }) => m.id).sort();
    }
    case 'openrouter': {
      const data = await readOrThrow(await fetch('https://openrouter.ai/api/v1/models'), 'OpenRouter');
      return (data.data ?? []).map((m: { id: string }) => m.id).sort();
    }
    case 'gemini': {
      const data = await readOrThrow(
        await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } }),
        'Gemini',
      );
      return (data.models ?? [])
        .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m: { name: string }) => m.name.replace(/^models\//, ''));
    }
    case 'ollama': {
      const data = await readOrThrow(await fetch(`${s.ollamaUrl.replace(/\/$/, '')}/api/tags`), 'Ollama');
      return (data.models ?? []).map((m: { name: string }) => m.name);
    }
  }
}

// ---------- helpers ----------

function withSchemaHint(req: AIRequest) {
  return `${req.system}\n\nReply with only a JSON object that matches this JSON Schema:\n${JSON.stringify(req.schema)}`;
}

async function postJSON(url: string, headers: Record<string, string>, body: unknown) {
  try {
    return await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  } catch {
    throw new AIError(`Could not reach ${new URL(url).host}. Are you offline?`);
  }
}

async function readOrThrow(res: Response, who: string): Promise<any> {
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not json */
  }
  if (!res.ok) {
    const msg = data?.error?.message ?? data?.error ?? text.slice(0, 200) ?? res.statusText;
    if (res.status === 401 || res.status === 403) throw new AIError(`${who} rejected the API key (${msg}).`);
    if (res.status === 429) throw new AIError(`${who} rate limit or quota reached. ${msg}`);
    throw new AIError(`${who} error ${res.status}: ${msg}`);
  }
  return data;
}

/** Parses a JSON answer, tolerating code fences or text around the object. */
export function parseJSON(text: string): unknown {
  const t = text.trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(t.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new AIError('The model did not return valid JSON. Try again or pick a stronger model.');
  }
}

export function providerName(p: Provider) {
  return PROVIDERS.find((x) => x.id === p)?.name ?? p;
}
