// Saved only on this computer: { active, providers: { id: { apiKey, address, model, models } }, look }

// Position: row (top, middle, bottom) and column (left, center, right).
export const DEFAULT_LOOK = {
  textColor: '#dbdbdb',
  selectionColor: '#e7f3f5',
  position: 'middle-right',
};

export async function loadSettings() {
  // Keeps the API keys out of reach of scripts injected into pages.
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  const { settings } = await chrome.storage.local.get('settings');
  return settings ?? { active: null, providers: {} };
}

// Applies the change to the latest data, so two settings tabs cannot overwrite each other.
export function updateSettings(change) {
  return navigator.locks.request('settings', async () => {
    const settings = await loadSettings();
    change(settings);
    await chrome.storage.local.set({ settings });
    return settings;
  });
}
