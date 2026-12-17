/* Everything the page needs besides the editor itself: the photo folder, storage in this browser, and the PDF.
   Nothing here talks to a server; the page's security policy forbids it as well. */
const engine = (() => {
  const EXT = /\.(jpe?g|png|webp|avif|heic|heif)$/i, BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const text = id => document.getElementById(id).textContent, link = code => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const [fontBytes, boldBytes] = ['font', 'fontbold'].map(id => Uint8Array.from(atob(text(id).trim()), c => c.charCodeAt(0)));

  /* ---------- storage in this browser ---------- */
  let db;
  const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const end = t => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error || Error('the browser could not store this')); });
  const get = (s, k) => req(db.transaction(s).objectStore(s).get(k));
  const all = s => req(db.transaction(s).objectStore(s).getAll());
  async function put(...items) { const t = db.transaction([...new Set(items.map(i => i[0]))], 'readwrite'); for (const [s, k, v] of items) v === undefined ? t.objectStore(s).delete(k) : t.objectStore(s).put(v, k); await end(t); }
  async function open() {
    const r = indexedDB.open('photobook', 1); r.onupgradeneeded = () => { for (const n of ['kv', 'photos', 'thumb', 'preview', 'designs']) r.result.createObjectStore(n); };
    db = await req(r); db.onversionchange = () => db.close();
    for (const [name, bytes] of [['Caption', fontBytes], ['CaptionBold', boldBytes]]) document.fonts.add(await new FontFace(name, bytes).load());
  }
  async function clear() { const names = [...db.objectStoreNames], t = db.transaction(names, 'readwrite'); for (const n of names) t.objectStore(n).clear(); await end(t); }

  /* ---------- checking books, also those from a file ---------- */
  const num = (v, lo, hi) => { if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw Error('a value in the book is out of range'); return v; };
  const { defaults: D, limits: L, room: R, caption: C, templates: T } = LAYOUT;
  function cleanBook(b) {
    const set = {}; for (const k in D) set[k] = num(b.set?.[k] ?? D[k], ...L[k]);
    if (set.min > set.max || set.min % 1 || set.max % 1 || set.month % 1 || set.top + set.h > R.h + .06 || set.side + set.w > R.w + .06) throw Error('the settings in the book do not fit together');
    return { size: num(b.size || C.size, C.min, C.max), set, design: String(b.design || '').slice(0, 80), pages: b.pages.map(p => {
      if (!Object.hasOwn(T, p.t) || p.s.length !== T[p.t].length) throw Error('the book uses an unknown layout');
      return { k: String(p.k), t: p.t, c: String(p.c || '').slice(0, 400), fs: p.fs == null ? null : num(p.fs, C.min, C.max), m: p.m == null ? null : String(p.m).slice(0, 80),
        s: p.s.map(s => s && { id: String(s.id), fx: num(s.fx, 0, 1), fy: num(s.fy, 0, 1), z: num(s.z, .01, 4), r: num(s.r, 0, 3) | 0 }) };
    }) };
  }
  async function saveBook(data) {                     // throws Error('conflict') if another window has saved since
    const book = cleanBook(data), t = db.transaction('kv', 'readwrite'), s = t.objectStore('kv'), fin = end(t), old = await req(s.get('book'));
    if ((old?.rev || 0) !== data.rev) { await fin; throw Error('conflict'); }
    s.put({ rev: data.rev + 1, ...book }, 'book'); await fin; return data.rev + 1;
  }

  /* ---------- saved designs ---------- */
  const newest = (a, b) => b.saved < a.saved ? -1 : 1, stamp = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 23); };
  const designs = async () => (await all('designs')).sort(newest).map(d => ({ ...d, pages: d.pages.length, photos: d.pages.flatMap(p => p.s).filter(Boolean).length, texts: d.pages.filter(p => p.c.trim()).length }));
  async function saveDesign({ name, auto, ...data }) { // named designs replace one of the same name; automatic copies keep the last 10
    const book = cleanBook(data), key = d => JSON.stringify([d.size, d.set, d.pages]), have = await all('designs');
    if (auto && have.some(d => key(d) === key(book))) return;
    const id = auto ? 'auto' + Date.now() : 'n:' + name.toLowerCase(), old = have.filter(d => d.auto).sort(newest).slice(9);
    await put(['designs', id, { id, name, auto, saved: stamp(), ...book }], ...(auto ? old.map(d => ['designs', d.id]) : []));
  }
  const loadDesign = id => get('designs', id), deleteDesign = id => put(['designs', id]);

  /* ---------- workers ---------- */
  // one script: a page opened straight from disk may not load a second one into a worker
  const code = link(`${text('worker')}\nfunction loadHeif() {\n${text('libheif')}\nreturn libheif; }`), idle = [], queue = []; let made = 0;
  const most = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
  function run(job) { return new Promise((ok, no) => { queue.push({ job, ok, no }); next(); }); }
  function next() {
    if (!queue.length || !idle.length && made >= most) return;
    const w = idle.pop() || (made++, new Worker(code)), { job, ok, no } = queue.shift();
    w.onmessage = ({ data }) => { idle.push(w); data.error ? no(Error(data.error)) : ok(data.ok); next(); };
    w.onerror = e => { e.preventDefault(); w.terminate(); made--; no(Error('the photo is too large or damaged')); next(); };
    w.postMessage(job);
  }

  /* ---------- the photo folder ---------- */
  const files = new Map(), blobs = { thumb: new Map(), preview: new Map() }, urls = {}; let folder = null;
  const base = p => p.slice(p.lastIndexOf('/') + 1).normalize('NFC');
  async function walk(dir, path = '', out = Object.assign([], { failed: [] })) {  // one photo or subfolder that cannot be opened does not stop the rest
    for await (const [name, h] of dir.entries()) {
      if (name.startsWith('.') || h.kind !== 'directory' && !EXT.test(name)) continue;
      try { if (h.kind === 'directory') await walk(h, path + name + '/', out); else out.push({ rel: path + name, file: await h.getFile() }); } catch { out.failed.push(path + name); }
    } return out;
  }
  async function pick() {                             // must follow a click; null if the person cancels
    if (window.showDirectoryPicker) {
      try { const dir = await showDirectoryPicker({ id: 'photos', mode: 'read', startIn: 'pictures' }); return { dir, read: () => walk(dir) }; } catch (e) { if (e.name === 'AbortError') return null; throw e; }
    }
    return new Promise(ok => {
      const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.webkitdirectory = true; i.oncancel = () => ok(null);
      i.onchange = () => ok({ dir: null, read: async () => [...i.files].filter(f => EXT.test(f.name) && !f.name.startsWith('.')).map(file => ({ rel: file.webkitRelativePath.split('/').slice(1).join('/') || file.name, file })) }); i.click();
    });
  }
  async function again(mayAsk) {                      // the folder from last time, if the browser remembers it and still may read it
    const dir = folder; if (!dir?.queryPermission) return null;
    let p = await dir.queryPermission({ mode: 'read' }); if (p !== 'granted' && mayAsk) p = await dir.requestPermission({ mode: 'read' });
    return p === 'granted' ? { dir, read: () => walk(dir) } : null;
  }
  async function identify(found, used) {                  // same numbers as before for photos that are known, even if the folder moved
    for (const f of found) f.id = [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${f.rel.normalize('NFC')}|${f.file.size}`)))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 14);
    const refs = [...await all('photos'), ...await get('kv', 'refs') || []], known = new Set(refs.map(r => r.id)), here = new Set(found.map(f => f.id)), lost = new Map();
    for (const r of refs) if (!here.has(r.id)) lost.set(`${base(r.file)}|${r.size}`, r.id);
    for (const f of found) { const k = `${base(f.rel)}|${f.file.size}`, id = lost.get(k); if (id && (!known.has(f.id) || used.has(id) && !used.has(f.id))) { f.id = id; lost.delete(k); } }
    return found;
  }
  async function use(dir, found, progress) {          // reads what is new; returns the names of unreadable files
    const have = new Set((await all('photos')).map(p => p.id)), fresh = found.filter(f => !have.has(f.id)), failed = []; let done = 0, broken = null;
    await Promise.all(fresh.map(async f => {
      let r; try { if (broken) return; r = await run({ job: 'read', file: f.file }); } catch (e) { failed.push(f.rel); }
      if (r) try { await put(['photos', f.id, { id: f.id, file: f.rel, size: f.file.size, date: r.date, w: r.w, h: r.h }], ['thumb', f.id, r.thumb], ['preview', f.id, r.preview]); } catch (e) { broken = e; }
      progress(++done, fresh.length);
    }));
    if (broken) throw Error(`This browser has no room left for the small copies of your photos (${broken.name})`);
    await put(['kv', 'list', found.map(f => f.id)], ['kv', 'folder', dir || undefined]); folder = dir; files.clear(); for (const f of found) files.set(f.id, f.file);
    navigator.storage?.persist?.(); return failed;
  }
  async function photos() {                           // numbered by creation time; undated ones come last
    const list = new Set(await get('kv', 'list') || []), t = db.transaction(['photos', 'thumb', 'preview']), ids = (await req(t.objectStore('photos').getAllKeys())).filter(id => list.has(id)), out = [];
    await Promise.all(ids.map(async id => { const [p, a, b] = await Promise.all(['photos', 'thumb', 'preview'].map(s => req(t.objectStore(s).get(id)))); out.push(p); blobs.thumb.set(id, a); blobs.preview.set(id, b); }));
    return out.sort((a, b) => { const x = a.date || '9', y = b.date || '9'; return x < y ? -1 : x > y ? 1 : a.file < b.file ? -1 : 1; }).map((p, i) => ({ ...p, n: i + 1 }));
  }
  function image(kind, s, ready) {                    // address of the small copy; turned ones are made on first use, then ready() is called
    const r = s.r || 0, key = kind + s.id + r, b = blobs[kind].get(s.id); if (urls[key]) return urls[key]; if (!b) return BLANK;
    if (!r) return urls[key] = URL.createObjectURL(b);
    urls[key] = BLANK;
    createImageBitmap(b).then(im => { const c = document.createElement('canvas'), g = c.getContext('2d'), odd = r % 2; c.width = odd ? im.height : im.width; c.height = odd ? im.width : im.height; g.translate(c.width / 2, c.height / 2); g.rotate(r * Math.PI / 2); g.drawImage(im, -im.width / 2, -im.height / 2); c.toBlob(x => { urls[key] = URL.createObjectURL(x); ready(); }, 'image/jpeg', .9); });
    return BLANK;
  }

  /* ---------- the book as a file ---------- */
  async function toFile(book) { const refs = [...await all('photos'), ...await get('kv', 'refs') || []].map(({ id, file, size }) => ({ id, file, size })); return new Blob([JSON.stringify({ app: 'photobook', version: 1, book, designs: await all('designs'), photos: [...new Map(refs.map(r => [r.id, r])).values()] }, null, 1)], { type: 'application/json' }); }
  async function fromFile(file) {                     // returns the checked book; keeps its designs and photo names
    let j; try { j = JSON.parse(await file.text()); } catch { throw Error('This is not a book file'); }
    const raw = j?.app === 'photobook' ? j.book : j; if (!Array.isArray(raw?.pages)) throw Error('This is not a book file');
    const book = cleanBook(raw), mine = new Map((await all('designs')).map(d => [d.id, d]));
    const extra = (j.designs || []).map(d => ({ id: String(d.id), name: String(d.name).slice(0, 80), auto: !!d.auto, saved: String(d.saved), ...cleanBook(d) })).filter(d => !(mine.get(d.id)?.saved >= d.saved));
    const refs = (j.photos || []).map(p => ({ id: String(p.id), file: String(p.file), size: +p.size }));
    await put(['kv', 'refs', [...await get('kv', 'refs') || [], ...refs]], ...extra.map(d => ['designs', d.id, d])); return book;
  }
  const start = async () => { await open(); folder = await get('kv', 'folder') || null; return { book: await get('kv', 'book') || { rev: 0, pages: [] }, listed: !!await get('kv', 'list') }; };

  return { start, clear, cleanBook, saveBook, designs, saveDesign, loadDesign, deleteDesign, pick, again, identify, use, photos, image, toFile, fromFile, run, files, small: id => blobs.preview.get(id), fontBytes, boldBytes, text };
})();
