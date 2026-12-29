// Small helpers shared by the three views.
export const $ = (id) => document.getElementById(id);
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
export const link = (text, href) => (/^https?:\/\//.test(href ?? '') ? el('a', { href, textContent: text, target: '_blank', rel: 'noopener' }) : text);
export const plural = (n, a, b = `${a}s`) => `${n} ${n === 1 ? a : b}`;
export const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: keep going without saving */ } },
};
// Offers a file. False if the person declined or the page may not save files.
export async function download(name, text, type = 'text/csv') {
  if (window.claude?.use) { // hosted as a Claude artifact, where ordinary downloads are blocked
    try {
      const downloads = await window.claude.use('downloads');
      if (!downloads) throw new Error('unavailable');
      await downloads.save({ filename: name, data: text });
      return true;
    } catch (err) { console.warn('Download not saved', err); return false; }
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
export const svg = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids.filter((k) => k != null));
  return n;
};
