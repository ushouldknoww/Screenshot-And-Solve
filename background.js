import { PROVIDERS, ProviderError, askProvider } from './providers.js';
import { DEFAULT_LOOK, loadSettings } from './settings.js';

const PROMPT = `I am giving you two images. The first is the full screenshot of a quiz page (the context). The second is a crop showing the specific area you must concentrate on (the focus).

Your task is to:
1. Find the question from the focus image within the context image.
2. Ignore all the other questions.
3. Answer that specific question.

Reply ONLY with the full text of the correct option, exactly as written and in its original language.`;

const ANSWER_TIMEOUT_MS = 120_000;
const MAX_IMAGE_SIDE = 2000;

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return;
  const { active } = await loadSettings();
  // Chrome silently skips the shortcut when another extension already uses it.
  const [command] = await chrome.commands.getAll();
  if (!active || !command?.shortcut) chrome.runtime.openOptionsPage();
});

chrome.action.onClicked.addListener(async (tab) => {
  const { look } = await loadSettings();
  const target = { tabId: tab.id };
  try {
    // The page only receives the look, never the API keys.
    await chrome.scripting.executeScript({
      target,
      func: (values) => { globalThis.musicMatchLook = values; },
      args: [{ ...DEFAULT_LOOK, ...look }],
    });
    await chrome.scripting.executeScript({ target, files: ['content.js'] });
  } catch {
    // Pages such as chrome:// and the Chrome Web Store do not accept scripts.
    await chrome.action.setBadgeBackgroundColor({ color: '#B3261E' });
    await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
    await chrome.action.setTitle({ tabId: tab.id, title: 'Chrome does not allow extensions on this page' });
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'openOptions') chrome.runtime.openOptionsPage();
});

// Closing the port (Esc) cancels the request. The "ping" messages keep the service worker alive.
chrome.runtime.onConnect.addListener((port) => {
  const closed = new AbortController();
  port.onDisconnect.addListener(() => closed.abort());
  port.onMessage.addListener((message) => {
    if (message.type === 'solve') solve(port, message, closed.signal);
  });
});

async function solve(port, { rect, viewportWidth }, closedSignal) {
  const send = (message) => {
    if (!closedSignal.aborted) port.postMessage(message);
  };

  try {
    const screenshot = await chrome.tabs.captureVisibleTab(port.sender.tab.windowId, { format: 'png' });

    const { active, providers } = await loadSettings();
    const provider = PROVIDERS[active];
    const saved = providers[active];
    if (!provider || !saved) {
      send({ text: 'No API key yet. Add one in the settings.', openOptions: true });
      return;
    }

    const { apiKey, address, model = provider.models[0]?.id } = saved;
    const text = await askProvider(active, {
      apiKey,
      address,
      model,
      prompt: PROMPT,
      images: await prepareImages(screenshot, rect, viewportWidth),
      signal: AbortSignal.any([closedSignal, AbortSignal.timeout(provider.timeoutMs ?? ANSWER_TIMEOUT_MS)]),
    });
    send({ text });
  } catch (error) {
    if (closedSignal.aborted) return;
    if (!(error instanceof ProviderError)) console.error(error);
    send({
      text: error instanceof ProviderError ? error.message : `Unexpected error: ${error.message}`,
      openOptions: Boolean(error.auth),
    });
  }
}

async function prepareImages(screenshotUrl, rect, viewportWidth) {
  const bitmap = await createImageBitmap(await (await fetch(screenshotUrl)).blob());
  // Screenshot pixels per CSS pixel: changes with HiDPI screens and zoom.
  const scale = bitmap.width / viewportWidth;
  const focus = {
    x: rect.x * scale,
    y: rect.y * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
  const full = { x: 0, y: 0, width: bitmap.width, height: bitmap.height };

  const images = await Promise.all([
    renderArea(bitmap, full, 'image/jpeg'),
    renderArea(bitmap, focus, 'image/png'),
  ]);
  bitmap.close();
  return images;
}

async function renderArea(bitmap, area, mimeType) {
  const shrink = Math.min(1, MAX_IMAGE_SIDE / Math.max(area.width, area.height));
  const canvas = new OffscreenCanvas(Math.round(area.width * shrink), Math.round(area.height * shrink));
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height);
  const blob = await canvas.convertToBlob({ type: mimeType, quality: 0.9 });
  return { mimeType, base64: await toBase64(blob) };
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
