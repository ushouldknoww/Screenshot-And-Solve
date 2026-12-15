// Injected on every activation: area selection first, then the answer panel.
(() => {
  const MIN_SIZE = 10;
  const PING_MS = 20_000;
  const look = globalThis.musicMatchLook;

  // A previous answer would end up in the screenshot.
  globalThis.musicMatchClose?.();

  const host = document.createElement('music-match');
  host.style.cssText = 'all: initial; position: fixed; inset: 0 auto auto 0; z-index: 2147483647;';
  const root = host.attachShadow({ mode: 'closed' });
  const styles = new CSSStyleSheet();
  styles.replaceSync(`
    dialog { width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0;
      border: 0; outline: 0; background: none; }
    dialog::backdrop { background: none; }
    .overlay { position: fixed; inset: 0; cursor: crosshair; touch-action: none; }
    .area { position: fixed; box-sizing: border-box; border: 1px solid ${look.selectionColor}a8;
      box-shadow: 0 0 0 1px ${look.selectionColor}a8; }
    .panel { position: fixed; box-sizing: border-box;
      min-width: 120px; max-width: 220px; padding: 12px 8px 12px 32px; color: ${look.textColor};
      font: 500 16px/1.4 sans-serif; cursor: move; touch-action: none; user-select: none; }
    .text { max-height: 50vh; padding-right: 6px; overflow: hidden auto; overscroll-behavior: contain; overflow-wrap: anywhere; white-space: pre-wrap; }
    .text::-webkit-scrollbar { width: 8px; }
    /* The transparent border leaves a 2px bar that is still easy to grab. */
    .text::-webkit-scrollbar-thumb { border: 3px solid transparent; border-radius: 4px; background: ${look.textColor} padding-box; }
    button { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
    button:focus-visible { outline: 1px solid currentColor; }
    .close { position: absolute; top: 6px; left: 10px; font-size: 22px; line-height: 1; }
    .settings { margin-top: 8px; text-decoration: underline; }
  `);
  root.adoptedStyleSheets = [styles];

  let port = null;
  let pingTimer = null;

  const close = () => {
    clearInterval(pingTimer);
    port?.disconnect();
    clear();
    host.remove();
    document.removeEventListener('keydown', onKeyDown, true);
    if (globalThis.musicMatchClose === close) delete globalThis.musicMatchClose;
  };
  const onKeyDown = (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  globalThis.musicMatchClose = close;
  document.addEventListener('keydown', onKeyDown, true);

  startSelection();

  // Puts the host above the whole page and shows the node in it.
  function show(node) {
    // A modal dialog or a full-screen element covers and blocks everything outside itself.
    const covering = [...document.querySelectorAll(':modal')].at(-1);
    if (covering?.matches('iframe, embed, object, video, canvas')) {
      // These cannot display children. Only a modal dialog can go above them and be clicked.
      document.documentElement.append(host);
      const dialog = element('dialog');
      dialog.append(node);
      dialog.addEventListener('cancel', close);
      // The page stays blocked while the dialog is open, so a click outside the answer closes it.
      dialog.addEventListener('pointerdown', (event) => { if (event.target === dialog) close(); });
      root.append(dialog);
      dialog.showModal();
      return;
    }
    root.append(node);
    (covering ?? document.documentElement).append(host);
    host.popover = 'manual';
    host.showPopover();
    // While an iframe has the focus, Esc would never reach this document.
    if (document.activeElement?.tagName === 'IFRAME') document.activeElement.blur();
  }

  function clear() {
    root.querySelector('dialog')?.close();
    root.replaceChildren();
  }

  function startSelection() {
    const overlay = element('div', 'overlay');
    show(overlay);

    overlay.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      overlay.setPointerCapture(event.pointerId);

      const area = element('div', 'area');
      overlay.replaceChildren(area);
      const start = { x: event.clientX, y: event.clientY };
      let rect = { x: start.x, y: start.y, width: 0, height: 0 };

      overlay.onpointermove = (move) => {
        const x = clamp(move.clientX, 0, innerWidth);
        const y = clamp(move.clientY, 0, innerHeight);
        rect = {
          x: Math.min(x, start.x),
          y: Math.min(y, start.y),
          width: Math.abs(x - start.x),
          height: Math.abs(y - start.y),
        };
        Object.assign(area.style, {
          left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px`,
        });
      };
      overlay.onpointercancel = close;
      overlay.onpointerup = () => {
        clear();
        if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) close();
        else requestAnswer(rect);
      };
    });
  }

  async function requestAnswer(rect) {
    // Two frames, so the selection is off the screen before the screenshot.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (!host.isConnected) return;

    port = chrome.runtime.connect();
    pingTimer = setInterval(() => port.postMessage({ type: 'ping' }), PING_MS);

    let answered = false;
    port.onMessage.addListener((message) => {
      answered = true;
      clearInterval(pingTimer);
      showPanel(message);
    });
    port.onDisconnect.addListener(() => {
      clearInterval(pingTimer);
      if (!answered) showPanel({ text: 'The request was interrupted. Try again.' });
    });
    port.postMessage({ type: 'solve', rect, viewportWidth: innerWidth });
  }

  function showPanel({ text, openOptions }) {
    const panel = element('div', 'panel');
    Object.assign(panel.style, startPosition());
    const content = element('div', 'text', text);
    content.setAttribute('role', 'status');
    const closeButton = button('close', '×', close);
    closeButton.setAttribute('aria-label', 'Close');
    panel.append(closeButton, content);
    if (openOptions) {
      panel.append(button('settings', 'Settings', () => chrome.runtime.sendMessage({ type: 'openOptions' })));
    }
    makeDraggable(panel);
    show(panel);
  }

  function startPosition() {
    const [row, column] = look.position.split('-');
    const vertical = { top: { top: '60px' }, middle: { top: '50%' }, bottom: { bottom: '60px' } }[row];
    const horizontal = { left: { left: '80px' }, center: { left: '50%' }, right: { right: '80px' } }[column];
    const transform = `translate(${column === 'center' ? '-50%' : '0'}, ${row === 'middle' ? '-50%' : '0'})`;
    return { ...vertical, ...horizontal, transform };
  }

  function makeDraggable(node) {
    node.addEventListener('pointerdown', (event) => {
      const onScrollbar = event.offsetX >= event.target.clientWidth && event.target.className === 'text';
      if (event.button !== 0 || onScrollbar || event.target.closest('button')) return;
      event.preventDefault();
      node.setPointerCapture(event.pointerId);
      const box = node.getBoundingClientRect();
      const offset = { x: event.clientX - box.left, y: event.clientY - box.top };
      node.onpointermove = (move) => {
        Object.assign(node.style, {
          left: `${clamp(move.clientX - offset.x, 0, innerWidth - box.width)}px`,
          top: `${clamp(move.clientY - offset.y, 0, innerHeight - box.height)}px`,
          right: 'auto',
          bottom: 'auto',
          transform: 'none',
        });
      };
      node.onpointerup = node.onpointercancel = () => { node.onpointermove = null; };
    });
  }

  function element(tag, className = '', text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function button(className, label, onClick) {
    const node = element('button', className, label);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(value, max));
  }
})();
