// Persistent player profile (Salvage, best score, stats, settings) stored in the app's userData
// folder. Salvage is each run's score, banked; it has nothing to buy yet. Old profiles may still
// carry `levels`, `char`, `unlocked` and `completed` from the story maps; loadProfile drops them.
export function defaultProfile() {
  return {
    version: 1,
    name: 'Survivor',
    salvage: 0,
    best: 0, // the best run's Salvage
    finale: false, // won a run against Patient Zero: the finale cutscene can be rewatched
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
  const { unlocked, completed, levels, char, ...rest } = data;
  return {
    ...def,
    ...rest,
    best: typeof data.best === 'number' ? data.best : 0, // the story maps kept a best threat per map
    finale: !!data.finale || (Array.isArray(completed) && completed.includes(5)), // beat the old Ground Zero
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
