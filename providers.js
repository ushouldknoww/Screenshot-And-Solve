// Each provider lists its models that read images (which also verifies the key), builds the
// request and extracts the answer. `temperature` is never sent: several models reject it.

export class ProviderError extends Error {
  constructor(message, { auth = false } = {}) {
    super(message);
    this.auth = auth;
  }
}

const SERVER_UNREACHABLE = 'Server unreachable. Check that Unsloth is running and the address is correct.';

const bearer = (apiKey) => ({ Authorization: `Bearer ${apiKey}` });
const dataUrl = (image) => `data:${image.mimeType};base64,${image.base64}`;
const newestFirst = (a, b) => (b.created ?? 0) - (a.created ?? 0);
const byId = (model) => ({ id: model.id, label: model.id });

// "Responses" format, used by OpenAI and xAI.
const responsesApi = (url) => ({
  request: ({ apiKey, model, prompt, images }) => ({
    url,
    headers: bearer(apiKey),
    body: {
      model,
      store: false,
      input: [{
        role: 'user',
        content: [
          { type: 'input_text', text: prompt },
          ...images.map((image) => ({ type: 'input_image', image_url: dataUrl(image) })),
        ],
      }],
    },
  }),
  parse: (data) => (data.output ?? [])
    .filter((item) => item.type === 'message')
    .flatMap((item) => item.content ?? [])
    .map((part) => part.text ?? part.refusal ?? '')
    .join(''),
});

// "Chat Completions" format, used by DeepSeek, Mistral, Hugging Face, OpenRouter and Unsloth.
const chatCompletionsApi = (url) => ({
  request: ({ apiKey, model, prompt, images }) => ({
    url,
    headers: bearer(apiKey),
    body: {
      model,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          ...images.map((image) => ({ type: 'image_url', image_url: { url: dataUrl(image) } })),
        ],
      }],
    },
  }),
  parse: (data) => {
    const content = data.choices?.[0]?.message?.content ?? '';
    if (typeof content === 'string') return content;
    return content.filter((part) => part.type === 'text').map((part) => part.text).join('');
  },
});

export const PROVIDERS = {
  anthropic: {
    name: 'Anthropic',
    site: 'claude.ai',
    keyPage: { label: 'Claude Console', url: 'https://platform.claude.com/settings/keys' },
    keyHint: 'sk-ant-…',
    models: [
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
      { id: 'claude-fable-5-2', label: 'Claude Fable 5.2' },
      { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
    ],
    headers: (apiKey) => ({
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    }),
    async listModels(apiKey) {
      const data = await callApi({
        url: 'https://api.anthropic.com/v1/models?limit=1000',
        headers: this.headers(apiKey),
      });
      return (data.data ?? []).map((model) => ({ id: model.id, label: model.display_name ?? model.id }));
    },
    request({ apiKey, model, prompt, images }) {
      return {
        url: 'https://api.anthropic.com/v1/messages',
        headers: this.headers(apiKey),
        body: {
          model,
          // Covers the model's reasoning as well as the answer.
          max_tokens: 16000,
          messages: [{
            role: 'user',
            content: [
              ...images.map((image) => ({
                type: 'image',
                source: { type: 'base64', media_type: image.mimeType, data: image.base64 },
              })),
              { type: 'text', text: prompt },
            ],
          }],
        },
      };
    },
    parse: (data) => (data.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join(''),
  },

  google: {
    name: 'Google Gemini',
    site: 'gemini.google.com',
    keyPage: { label: 'Google AI Studio', url: 'https://aistudio.google.com/app/apikey' },
    keyHint: 'AIza…',
    models: [
      { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
      { id: 'gemini-4-argon', label: 'Gemini 4 Argon' },
      { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
    ],
    async listModels(apiKey) {
      const data = await callApi({
        url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
        headers: { 'x-goog-api-key': apiKey },
      });
      return (data.models ?? [])
        .map((model) => ({ ...model, id: model.name.replace('models/', '') }))
        .filter((model) => model.id.startsWith('gemini-')
          && model.supportedGenerationMethods?.includes('generateContent')
          && !/tts|image|audio|live|embedding|robotics|computer-use/.test(model.id))
        .map((model) => ({ id: model.id, label: model.displayName ?? model.id }));
    },
    request: ({ apiKey, model, prompt, images }) => ({
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      headers: { 'x-goog-api-key': apiKey },
      body: {
        contents: [{
          role: 'user',
          parts: [
            { text: prompt },
            ...images.map((image) => ({ inline_data: { mime_type: image.mimeType, data: image.base64 } })),
          ],
        }],
      },
    }),
    parse: (data) => {
      if (data.promptFeedback?.blockReason) {
        throw new ProviderError(`Google blocked the request (${data.promptFeedback.blockReason}).`);
      }
      return (data.candidates?.[0]?.content?.parts ?? [])
        .filter((part) => !part.thought)
        .map((part) => part.text ?? '')
        .join('');
    },
  },

  openai: {
    name: 'OpenAI',
    site: 'openai.com',
    keyPage: { label: 'OpenAI Platform', url: 'https://platform.openai.com/api-keys' },
    keyHint: 'sk-…',
    models: [
      { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
      { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra' },
      { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' },
      { id: 'gpt-6-luna', label: 'GPT-6 Luna' },
    ],
    async listModels(apiKey) {
      const data = await callApi({ url: 'https://api.openai.com/v1/models', headers: bearer(apiKey) });
      return (data.data ?? [])
        .filter(({ id }) => /^(gpt-|o\d|chat-latest)/.test(id)
          && !/audio|realtime|image|transcribe|tts|search|codex|instruct|live|gpt-3|gpt-oss/.test(id))
        .sort(newestFirst)
        .map(byId);
    },
    ...responsesApi('https://api.openai.com/v1/responses'),
  },

  deepseek: {
    name: 'DeepSeek',
    site: 'deepseek.com',
    keyPage: { label: 'DeepSeek Platform', url: 'https://platform.deepseek.com/api_keys' },
    keyHint: 'sk-…',
    models: [{ id: 'deepseek-flash', label: 'DeepSeek Flash' }],
    async listModels(apiKey) {
      const data = await callApi({ url: 'https://api.deepseek.com/models', headers: bearer(apiKey) });
      // The Pro models are text-only, and the list does not say so.
      return (data.data ?? []).filter(({ id }) => !id.includes('-pro')).map(byId);
    },
    ...chatCompletionsApi('https://api.deepseek.com/chat/completions'),
  },

  mistral: {
    name: 'Mistral',
    site: 'mistral.ai',
    keyPage: { label: 'Mistral Console', url: 'https://console.mistral.ai/api-keys' },
    keyHint: 'Paste your key',
    models: [
      { id: 'mistral-medium-latest', label: 'Mistral Medium' },
      { id: 'mistral-small-latest', label: 'Mistral Small' },
    ],
    async listModels(apiKey) {
      const data = await callApi({ url: 'https://api.mistral.ai/v1/models', headers: bearer(apiKey) });
      const models = (data.data ?? [])
        .filter((model) => model.capabilities?.vision && model.capabilities?.completion_chat)
        .map(byId);
      // Mistral repeats the same model when it has several aliases.
      return [...new Map(models.map((model) => [model.id, model])).values()];
    },
    ...chatCompletionsApi('https://api.mistral.ai/v1/chat/completions'),
  },

  xai: {
    name: 'xAI Grok',
    site: 'x.ai',
    keyPage: { label: 'xAI Console', url: 'https://console.x.ai' },
    keyHint: 'xai-…',
    models: [{ id: 'grok-4.7', label: 'Grok 4.7' }],
    async listModels(apiKey) {
      const data = await callApi({ url: 'https://api.x.ai/v1/models', headers: bearer(apiKey) });
      return (data.data ?? [])
        .filter(({ id }) => id.startsWith('grok-') && !/image|imagine|video|voice|tts|code/.test(id))
        .sort(newestFirst)
        .map(byId);
    },
    ...responsesApi('https://api.x.ai/v1/responses'),
  },

  huggingface: {
    name: 'Hugging Face',
    site: 'huggingface.co',
    keyPage: {
      label: 'Hugging Face',
      // Opens the form with the right permission already selected.
      url: 'https://huggingface.co/settings/tokens/new?ownUserPermissions=inference.serverless.write&tokenType=fineGrained',
    },
    keyHint: 'hf_…',
    models: [
      { id: 'Qwen/Qwen4-35B-A3B', label: 'Qwen/Qwen4-35B-A3B' },
      { id: 'google/gemma-4-26B-A4B-it', label: 'google/gemma-4-26B-A4B-it' },
    ],
    async listModels(apiKey) {
      // The model list is public: only this call verifies the key.
      await callApi({ url: 'https://huggingface.co/api/whoami-v2', headers: bearer(apiKey) });
      const data = await callApi({ url: 'https://router.huggingface.co/v1/models', headers: bearer(apiKey) });
      return (data.data ?? [])
        .filter((model) => model.architecture?.input_modalities?.includes('image'))
        .map(byId);
    },
    ...chatCompletionsApi('https://router.huggingface.co/v1/chat/completions'),
  },

  openrouter: {
    name: 'OpenRouter',
    site: 'openrouter.ai',
    keyPage: { label: 'OpenRouter', url: 'https://openrouter.ai/keys' },
    keyHint: 'sk-or-…',
    models: [{ id: 'google/gemini-3.8-flash', label: 'Google: Gemini 3.8 Flash' }],
    async listModels(apiKey) {
      // The model list is public: only this call verifies the key.
      await callApi({ url: 'https://openrouter.ai/api/v1/key', headers: bearer(apiKey) });
      const data = await callApi({ url: 'https://openrouter.ai/api/v1/models', headers: bearer(apiKey) });
      return (data.data ?? [])
        .filter((model) => model.architecture?.input_modalities?.includes('image'))
        .map((model) => ({ id: model.id, label: model.name ?? model.id }))
        .sort((a, b) => a.label.localeCompare(b.label));
    },
    ...chatCompletionsApi('https://openrouter.ai/api/v1/chat/completions'),
  },

  // The user's own server, local or remote. Also works with Ollama, llama.cpp and vLLM.
  unsloth: {
    name: 'Unsloth',
    site: 'unsloth.ai',
    keyPage: { label: 'Unsloth (Settings, API)', url: 'https://unsloth.ai/docs/basics/api' },
    keyHint: 'sk-unsloth-…',
    needsAddress: true,
    // Local models can be slow. After 5 minutes Chrome stops the service worker.
    timeoutMs: 240_000,
    models: [],
    async listModels(apiKey, address) {
      const data = await callApi({ url: `${address}/v1/models`, headers: bearer(apiKey), unreachable: SERVER_UNREACHABLE });
      return (data.data ?? []).map(byId);
    },
    request({ address, ...input }) {
      const request = chatCompletionsApi(`${address}/v1/chat/completions`).request(input);
      // Tools stay off: text in the screenshot must not be able to run code on the user's computer.
      Object.assign(request.body, { stream: false, enable_tools: false });
      return { ...request, unreachable: SERVER_UNREACHABLE };
    },
    parse: (data) => chatCompletionsApi().parse(data).replace(/^\s*<think>[\s\S]*?<\/think>/, ''),
  },
};

// Turns "localhost:8888/v1/" into "http://localhost:8888". Throws if the address is unusable.
export function parseAddress(text) {
  const typed = text.trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(typed) ? typed : `http://${typed}`);
  } catch {
    throw new ProviderError('The address is not valid. Example: http://localhost:8888');
  }
  if (!isPrivateHost(url.hostname)) {
    if (/^http:/i.test(typed)) {
      throw new ProviderError('Outside your network, use an https address. Over http your key would be sent unencrypted.');
    }
    url.protocol = 'https:';
  }
  return url.origin;
}

// This computer, the home network and Tailscale (100.64.0.0/10 and *.ts.net, already encrypted).
function isPrivateHost(host) {
  if (host.startsWith('[')) return /^\[(::1\]|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/.test(host);
  if (!host.includes('.') || /\.(local|lan|home\.arpa|ts\.net)$/.test(host)) return true;
  if (!/^\d+(\.\d+){3}$/.test(host)) return false;
  const [a, b] = host.split('.').map(Number);
  return a === 10 || a === 127 || (a === 192 && b === 168)
    || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}

export async function askProvider(id, { signal, ...input }) {
  const provider = PROVIDERS[id];
  const data = await callApi({ ...provider.request(input), signal });
  const answer = provider.parse(data).trim();
  if (!answer) throw new ProviderError('The model returned an empty answer. Try again or choose another model.');
  return answer;
}

async function callApi({
  url,
  headers,
  body,
  signal = AbortSignal.timeout(20_000),
  unreachable = 'Could not reach the provider. Check your connection.',
}) {
  let response;
  let text;
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
      body: body && JSON.stringify(body),
      signal,
    });
    text = await response.text();
  } catch (error) {
    if (error.name === 'TimeoutError') throw new ProviderError('The provider took too long to respond. Try again.');
    if (error.name === 'AbortError') throw error;
    throw new ProviderError(unreachable);
  }

  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Gateway errors can arrive as HTML.
  }

  // Some providers report an error inside a 200 response.
  if (!response.ok || data?.error) throw httpError(response.status, data);
  if (!data) throw new ProviderError('The provider sent an invalid response. Try again.');
  return data;
}

function httpError(status, data) {
  const detail = [data?.error?.message, data?.message, data?.error, data?.detail]
    .find((value) => typeof value === 'string') ?? '';

  // Google reports a wrong key with 400 instead of 401.
  if (status === 401 || (status === 400 && /api key/i.test(detail))) {
    return new ProviderError('Invalid API key. Check that you copied all of it.', { auth: true });
  }
  if (/mmproj|not support.*image|image.*not support/i.test(detail)) {
    return new ProviderError('This model cannot read images. Choose a multimodal one.');
  }
  const reason = {
    402: 'Your account is out of credit.',
    403: 'The key lacks the required permissions.',
    404: 'This model is not available for your key. Choose another one in the settings.',
    429: 'Rate limit or credit limit reached. Wait a moment or check your plan.',
    524: 'The model took too long and the tunnel closed the request. Try a faster model.',
    530: 'The tunnel is not running. Restart it and update the address in the settings.',
  }[status] ?? (status >= 500 ? 'The provider has a temporary problem. Try again shortly.' : 'Request rejected.');
  return new ProviderError(`${reason} (${status}${detail ? `: ${detail.slice(0, 200)}` : ''})`);
}
