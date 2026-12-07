export type SkinId = 'none' | 'winter';

export const SKIN_STORAGE_KEY = 'starrychat.skin';

export function readSkinPreference(): SkinId {
  try {
    const saved = window.localStorage.getItem(SKIN_STORAGE_KEY);
    if (saved === 'winter') return 'winter';
    if (saved === 'none') return 'none';
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return 'none';
}

export function writeSkinPreference(skin: SkinId) {
  try {
    window.localStorage.setItem(SKIN_STORAGE_KEY, skin);
  } catch {
    // Ignore storage access errors.
  }
}
