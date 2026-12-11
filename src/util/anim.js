// Small cosmetic math helpers shared by the cutscenes (finale, trailer). rand / pick use
// Math.random: never use them in the simulation, which must stay seeded.
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (a) => a[(Math.random() * a.length) | 0];
export const clamp01 = (v) => Math.max(0, Math.min(1, v));
export const smooth = (t) => (t = clamp01(t)) * t * (3 - 2 * t); // smoothstep
export const lerp = (a, b, k) => a + (b - a) * k;
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // angle to [-pi, pi]
export const ease = (rate, dt) => 1 - Math.exp(-rate * dt); // frame-rate independent approach factor
