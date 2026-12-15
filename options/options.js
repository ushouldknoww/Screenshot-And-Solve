import { PROVIDERS, parseAddress } from '../providers.js';
import { DEFAULT_LOOK, loadSettings, updateSettings } from '../settings.js';

const CUSTOM = '__custom__';
const POSITIONS = {
  'top-left': 'Top left',
  'top-center': 'Top center',
  'top-right': 'Top right',
  'middle-left': 'Middle left',
  'middle-center': 'Center',
  'middle-right': 'Middle right',
  'bottom-left': 'Bottom left',
  'bottom-center': 'Bottom center',
  'bottom-right': 'Bottom right',
};
const $ = (id) => document.getElementById(id);

let settings = await loadSettings();
const drafts = {}; // keys and addresses typed but not saved yet, by provider
const logos = {}; // icons already loaded, by provider
let viewed = settings.active ?? Object.keys(PROVIDERS)[0];

const savedFor = (id) => settings.providers[id];

async function save(change) {
  settings = await updateSettings(change);
}

function render() {
  renderProviders();
  renderForm();
}

function renderProviders() {
  $('providers').replaceChildren(...Object.entries(PROVIDERS).map(([id, provider]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.id = id;
    if (id === viewed) button.setAttribute('aria-current', 'true');

    const active = id === settings.active;
    const badge = span('badge', provider.name[0].toUpperCase());
    if (logos[id]) showLogo(badge, logos[id]);
    badge.setAttribute('aria-hidden', 'true');
    const state = active ? 'In use' : savedFor(id) ? 'Key saved' : 'No key';
    button.append(badge, span('name', provider.name), span(active ? 'state active' : 'state', state));

    const item = document.createElement('li');
    item.append(button);
    return item;
  }));
}

// The icons come from Google's favicon service. Until they load, the initial stays visible.
function loadLogos() {
  for (const [id, { site }] of Object.entries(PROVIDERS)) {
    fetchLogo(site).then((logo) => {
      logos[id] = logo;
      showLogo(document.querySelector(`[data-id="${id}"] .badge`), logo);
    }).catch(() => {});
  }
}

async function fetchLogo(site) {
  const query = `client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=http://${site}&size=128`;
  const response = await fetch(`https://t1.gstatic.com/faviconV2?${query}`);
  if (!response.ok) throw new Error(`No icon for ${site}`);
  return prepareLogo(await createImageBitmap(await response.blob()));
}

// Decides how the icon sits in its circle so that no square edge is visible:
// - plain: a shape on a white or transparent background, on a white circle
// - filled: a solid background, and the circle takes the same color
// - cover: any other background, and the icon itself fills the circle
async function prepareLogo(bitmap) {
  const size = 128;
  const source = new OffscreenCanvas(size, size);
  const context = source.getContext('2d');
  context.drawImage(bitmap, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  const pixel = (x, y) => data.subarray((y * size + x) * 4, (y * size + x) * 4 + 4);

  // A full square covers everything and a full circle 78%. Plain shapes cover much less.
  let opaque = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 240) opaque += 1;
  const middle = size / 2;
  const inset = 8;
  const edges = [[middle, inset], [middle, size - inset], [inset, middle], [size - inset, middle]]
    .map(([x, y]) => [...pixel(x, y)]);
  const [background] = edges;
  const isWhite = edges.every((edge) => edge.every((value) => value > 240));
  const hasBackground = opaque / (size * size) >= 0.7 && edges.every((edge) => edge[3] > 240);
  const uniform = edges.every((edge) => edge.every((value, i) => Math.abs(value - background[i]) <= 4));

  if (hasBackground && !isWhite && !uniform) return { image: await crop(source, 0, 0, size), fit: 'cover', background: '' };

  // Icons come with very different margins: cutting them off makes all the logos the same size.
  const solid = isWhite || hasBackground;
  let [left, top, right, bottom] = [size, size, 0, 0];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const color = pixel(x, y);
      if (color[3] < 32 || (solid && color.every((value, i) => Math.abs(value - background[i]) < 24))) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  const side = Math.max(right - left, bottom - top, size / 2);
  return {
    image: await crop(source, (left + right - side) / 2, (top + bottom - side) / 2, side),
    fit: isWhite || !hasBackground ? 'plain' : 'filled',
    background: isWhite || !hasBackground ? '' : `rgb(${background.slice(0, 3).join(' ')})`,
  };
}

async function crop(source, x, y, side) {
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  canvas.getContext('2d').drawImage(source, -x, -y);
  const image = new Image();
  image.alt = '';
  image.src = canvas.toDataURL();
  await image.decode();
  return image;
}

function showLogo(badge, { image, fit, background }) {
  badge.className = `badge logo ${fit}`;
  badge.style.background = background;
  badge.replaceChildren(image);
}

function span(className, text) {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  return node;
}

function renderForm() {
  const provider = PROVIDERS[viewed];
  const saved = savedFor(viewed);

  $('providerName').textContent = provider.name;
  $('keyPage').textContent = provider.keyPage.label;
  $('keyPage').href = provider.keyPage.url;
  $('apiKey').value = drafts[viewed]?.apiKey ?? saved?.apiKey ?? '';
  $('apiKey').placeholder = provider.keyHint;
  $('addressField').hidden = !provider.needsAddress;
  $('address').value = drafts[viewed]?.address ?? saved?.address ?? '';
  showKey(false);
  renderModels(saved?.models ?? provider.models, saved?.model);
  $('modelHint').textContent = provider.needsAddress
    ? 'After verifying, the models loaded on your server appear here. Choose one that can read images.'
    : 'After verifying, all the models available for your key appear here.';
  $('modelHint').hidden = Boolean(saved?.models);
  $('use').hidden = !saved || viewed === settings.active;
  $('remove').hidden = !saved;
  setStatus('');
}

function renderModels(models, selected = models[0]?.id ?? '') {
  const options = models.map(({ id, label }) => new Option(label, id));
  // A model typed by hand stays visible even when it is not in the list.
  if (!models.some(({ id }) => id === selected)) options.unshift(new Option(selected || 'Choose after verifying', selected));
  options.push(new Option('Other model…', CUSTOM));
  $('model').replaceChildren(...options);
  $('model').value = selected;
  $('customModel').value = '';
  $('customModelField').hidden = true;
}

function chosenModel() {
  return $('model').value === CUSTOM ? $('customModel').value.trim() : $('model').value;
}

function setStatus(text, kind = '') {
  $('status').textContent = text;
  $('status').className = kind;
  $('apiKey').removeAttribute('aria-invalid');
  $('address').removeAttribute('aria-invalid');
  $('customModel').removeAttribute('aria-invalid');
  $('saveAnyway').hidden = true;
}

function showKey(visible) {
  $('apiKey').type = visible ? 'text' : 'password';
  $('toggleKey').textContent = visible ? 'Hide' : 'Show';
  $('toggleKey').setAttribute('aria-pressed', String(visible));
}

// Returns null after flagging the first field that is missing or wrong.
function readForm({ modelRequired }) {
  const values = { apiKey: $('apiKey').value.trim(), model: chosenModel() };
  if (PROVIDERS[viewed].needsAddress) {
    try {
      values.address = parseAddress($('address').value);
    } catch (error) {
      return invalid('address', error.message);
    }
  }
  if (!values.apiKey) return invalid('apiKey', 'Paste an API key before saving.');
  if (/[^\x21-\x7e]/.test(values.apiKey)) {
    return invalid('apiKey', 'The key contains spaces or characters that do not belong. Copy it again.');
  }
  if (!values.model && (modelRequired || $('model').value === CUSTOM)) {
    $('model').value = CUSTOM;
    $('customModelField').hidden = false;
    return invalid('customModel', 'Enter the model ID before saving.');
  }
  return values;
}

function invalid(id, message) {
  setStatus(message, 'bad');
  $(id).setAttribute('aria-invalid', 'true');
  $(id).focus();
  return null;
}

// Chrome grants access by host name, whatever the port.
const permissionFor = (address) => {
  const { protocol, hostname } = new URL(address);
  return { origins: [`${protocol}//${hostname}/*`] };
};

async function dropPermission(oldAddress, newAddress) {
  if (!oldAddress) return;
  const old = permissionFor(oldAddress);
  if (newAddress && permissionFor(newAddress).origins[0] === old.origins[0]) return;
  // Fails only for hosts already listed in the manifest.
  await chrome.permissions.remove(old).catch(() => {});
}

async function store(id, values) {
  await dropPermission(settings.providers[id]?.address, values.address);
  await save((latest) => {
    latest.providers[id] = values;
    latest.active = id;
  });
  delete drafts[id];
}

async function verifyAndSave(event) {
  event.preventDefault();
  const values = readForm({ modelRequired: false });
  if (!values) return;

  const id = viewed;
  const provider = PROVIDERS[id];
  const known = savedFor(id)?.models ?? provider.models;
  const typedByHand = $('model').value === CUSTOM
    || (values.model && !known.some((model) => model.id === values.model));
  setBusy(true);
  try {
    // Must be requested right after the click, or Chrome rejects it.
    if (values.address && !await chrome.permissions.request(permissionFor(values.address))) {
      setStatus(`Without permission the extension cannot reach ${values.address}. Try again and choose Allow.`, 'bad');
      return;
    }
    setStatus(`Verifying the key with ${provider.name}…`);
    const models = await provider.listModels(values.apiKey, values.address);
    const isAvailable = (model) => models.some((available) => available.id === model.id);
    if (models.length) {
      values.models = models;
      // A listed model can be missing for this key. One typed by hand is never replaced.
      if (!typedByHand && !isAvailable({ id: values.model })) {
        values.model = (provider.models.find(isAvailable) ?? models[0]).id;
      }
    }
    if (!values.model) {
      setStatus('The key is valid, but the server has no models. Load one and verify again.', 'bad');
      return;
    }
    await store(id, values);
    render();
    setStatus(`Key verified and saved. ${provider.name} is now in use.`, 'ok');
  } catch (error) {
    setStatus(error.message, 'bad');
    if (error.auth) $('apiKey').setAttribute('aria-invalid', 'true');
    else $('saveAnyway').hidden = false;
  } finally {
    setBusy(false);
  }
}

// Locked while verifying, so the result always refers to the provider shown.
function setBusy(busy) {
  document.querySelectorAll('nav button, form button, form input, form select')
    .forEach((control) => { control.disabled = busy; });
}

async function saveWithoutCheck() {
  const values = readForm({ modelRequired: true });
  if (!values) return;
  await store(viewed, values);
  render();
  setStatus(`Key saved without verifying. ${PROVIDERS[viewed].name} is now in use.`, 'ok');
}

// With a key already saved, a new model takes effect immediately.
async function updateModel() {
  const model = chosenModel();
  const id = viewed;
  if (!savedFor(id) || !model || model === savedFor(id).model) return;
  await save(({ providers }) => { if (providers[id]) providers[id].model = model; });
  setStatus('Model updated.', 'ok');
}

async function activate() {
  await save((latest) => { latest.active = viewed; });
  render();
  setStatus(`${PROVIDERS[viewed].name} is now in use.`, 'ok');
}

async function removeKey() {
  await dropPermission(savedFor(viewed).address);
  await save((latest) => {
    delete latest.providers[viewed];
    if (latest.active === viewed) latest.active = Object.keys(PROVIDERS).find((id) => latest.providers[id]) ?? null;
  });
  delete drafts[viewed];
  render();
  const next = settings.active ? ` ${PROVIDERS[settings.active].name} is now in use.` : '';
  setStatus(`Key removed.${next}`, 'ok');
  $('apiKey').focus();
}

function buildPositions() {
  $('positions').append(...Object.entries(POSITIONS).map(([id, name]) => {
    const label = document.createElement('label');
    label.title = name;
    const input = document.createElement('input');
    Object.assign(input, { type: 'radio', name: 'position', value: id });
    input.setAttribute('aria-label', name);
    label.append(input);
    return label;
  }));
}

function renderLook() {
  const look = { ...DEFAULT_LOOK, ...settings.look };
  for (const id of ['textColor', 'selectionColor']) {
    $(id).value = look[id];
    $(`${id}Hex`).textContent = look[id];
  }
  document.querySelector(`[name="position"][value="${look.position}"]`).checked = true;
  $('positionName').textContent = `${POSITIONS[look.position]}. You can always drag it.`;
}

// Saved at once: each choice applies from the next answer.
async function changeLook(values) {
  await save((latest) => { latest.look = values && { ...latest.look, ...values }; });
  renderLook();
}

async function renderShortcut() {
  const [command] = await chrome.commands.getAll();
  const shortcut = command?.shortcut;
  $('shortcut').textContent = shortcut;
  $('shortcutReady').hidden = !shortcut;
  $('shortcutMissing').hidden = Boolean(shortcut);
  $('editShortcut').textContent = shortcut ? 'Change shortcut' : 'Assign shortcut';
}

$('providers').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  viewed = button.dataset.id;
  render();
  document.querySelector(`[data-id="${viewed}"]`).focus();
});
for (const field of ['apiKey', 'address']) {
  $(field).addEventListener('input', () => {
    drafts[viewed] = { ...drafts[viewed], [field]: $(field).value };
    setStatus('');
  });
}
$('toggleKey').addEventListener('click', () => showKey($('apiKey').type === 'password'));
$('model').addEventListener('change', () => {
  const custom = $('model').value === CUSTOM;
  $('customModelField').hidden = !custom;
  if (custom) $('customModel').focus();
  else updateModel();
});
$('customModel').addEventListener('change', updateModel);
$('form').addEventListener('submit', verifyAndSave);
$('saveAnyway').addEventListener('click', saveWithoutCheck);
$('use').addEventListener('click', activate);
$('remove').addEventListener('click', removeKey);
for (const id of ['textColor', 'selectionColor']) {
  $(id).addEventListener('input', () => { $(`${id}Hex`).textContent = $(id).value; });
  $(id).addEventListener('change', () => changeLook({ [id]: $(id).value }));
}
$('positions').addEventListener('change', (event) => changeLook({ position: event.target.value }));
$('resetLook').addEventListener('click', () => changeLook(undefined));
$('editShortcut').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
window.addEventListener('focus', renderShortcut);

render();
loadLogos();
buildPositions();
renderLook();
renderShortcut();
