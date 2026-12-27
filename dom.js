// Small helpers shared by the three views.
export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
export const link = (text, href) => (/^https?:\/\//.test(href ?? '') ? el('a', { href, textContent: text, target: '_blank', rel: 'noopener' }) : text);
export const plural = (n, a, b = `${a}s`) => `${n} ${n === 1 ? a : b}`;
export const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: keep going without saving */ } },
};
