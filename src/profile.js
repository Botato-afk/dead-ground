// Persistent player profile (progress, settings) stored in the app's userData folder.
// Salvage still accrues between games but has nothing to buy while the skill web replaces the
// old class upgrades. Old profiles may still carry `levels` and `char`; nothing reads them.
export function defaultProfile() {
  return {
    version: 1,
    name: 'Survivor',
    salvage: 0,
    unlocked: 1,
    completed: [],
    best: {},
    stats: { kills: 0, games: 0, wins: 0 },
    bugReports: [],
    settings: { master: 0.8, sfx: 0.9, music: 0.35, shake: true, graphics: 'high', fullscreen: true, lastJoin: '127.0.0.1', port: 27015, keys: {} },
  };
}

export async function loadProfile() {
  let data = null;
  try {
    data = window.native ? await window.native.loadProfile() : JSON.parse(localStorage.getItem('profile') || 'null');
  } catch {}
  const def = defaultProfile();
  if (!data) return { ...def, isNew: true };
  return {
    ...def,
    ...data,
    settings: { ...def.settings, ...(data.settings || {}) },
    stats: { ...def.stats, ...(data.stats || {}) },
  };
}

export async function saveProfile(p) {
  try {
    if (window.native) await window.native.saveProfile(p);
    else localStorage.setItem('profile', JSON.stringify(p));
  } catch (e) {
    console.error('save failed', e);
  }
}
