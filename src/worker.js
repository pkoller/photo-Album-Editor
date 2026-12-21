// Runs beside the page, several copies at once: reads photos and cuts them for the PDF.
let heif;
const latin = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
function indexOf(b, text, from = 0, to = b.length) {
  const t = [...text].map(c => c.charCodeAt(0)), end = Math.min(to, b.length) - t.length;
  outer: for (let i = b.indexOf(t[0], from); i >= 0 && i <= end; i = b.indexOf(t[0], i + 1)) { for (let k = 1; k < t.length; k++) if (b[i + k] !== t[k]) continue outer; return i; }
  return -1;
}

/* ---------- when was it taken ---------- */
function exifDate(b) {
  for (const mark of ['Exif\0\0', 'EXIF', 'eXIf']) for (let i = indexOf(b, mark); i >= 0; i = indexOf(b, mark, i + 1)) {
    for (const at of mark === 'EXIF' ? [i + 8, i + 14] : [i + mark.length]) if (/^(MM\0\*|II\*\0)$/.test(latin(b, at, 4))) { try { return tiffDate(b.subarray(at)); } catch { return null; } }
  }
  return null;
}
function tiffDate(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49, u16 = i => v.getUint16(i, le), u32 = i => v.getUint32(i, le);
  const tags = at => { const m = {}; for (let n = u16(at), i = at + 2; n--; i += 12) m[u16(i)] = i; return m; };
  const text = i => { const n = u32(i + 4); return latin(b, n > 4 ? u32(i + 8) : i + 8, Math.min(n, 40)); };
  const top = tags(u32(4)); let raw;
  if (top[0x8769]) try { const sub = tags(u32(top[0x8769] + 8)); if (sub[36867]) raw = text(sub[36867]); } catch { /* damaged part */ }
  if (!raw && top[306]) raw = text(top[306]);
  return made(raw?.replace(/^[\0 ]+/, '').match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/)?.slice(1));
}
function made(p) {                                    // [year, month, day, hour, minute, second] → "2026-01-31T12:00:00", or null if there is no such day
  if (!p) return null; const [y, m, d, h, i, s] = p.map(Number), t = new Date(Date.UTC(y, m - 1, d, h, i, s));
  return y > 1800 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && h < 24 && i < 60 && s < 60 ? t.toISOString().slice(0, 19) : null;
}
function nameDate(n) {
  let m; if (m = n.match(/(20\d\d)(\d\d)(\d\d)[_-](\d\d)(\d\d)(\d\d)/) || n.match(/(20\d\d)-(\d\d)-(\d\d) at (\d\d)\.(\d\d)\.(\d\d)/)) return made(m.slice(1));
  if (m = n.match(/(\d\d)\.(\d\d)\.(\d\d) at (\d\d)\.(\d\d)/)) return made(['20' + m[3], m[2], m[1], m[4], m[5], 0]);
  return null;
}

/* ---------- pictures ---------- */
const isHeic = b => latin(b, 4, 4) === 'ftyp' && !/^avi[fs]/.test(latin(b, 8, 4));
function wideColour(b) {                              // iPhones store the larger Display P3 colours
  const to = Math.min(b.length, 2e6), icc = indexOf(b, 'colrprof', 0, to); if (icc >= 0) return indexOf(b, 'D\0i\0s\0p\0l\0a\0y\0 \0P\x003', icc, icc + 4000) >= 0 || indexOf(b, 'Display P3', icc, icc + 4000) >= 0;
  const n = indexOf(b, 'colrnclx', 0, to); return n >= 0 && b[n + 9] === 12;
}
let tables;
function toSrgb(d) {
  tables ??= { lin: Float32Array.from({ length: 256 }, (_, i) => (i /= 255) <= .04045 ? i / 12.92 : ((i + .055) / 1.055) ** 2.4), out: Uint8ClampedArray.from({ length: 4097 }, (_, i) => 255 * ((i /= 4096) <= .0031308 ? i * 12.92 : 1.055 * i ** (1 / 2.4) - .055)) };
  const { lin, out } = tables, g = x => out[x <= 0 ? 0 : x >= 1 ? 4096 : x * 4096 + .5 | 0];
  for (let i = 0; i < d.length; i += 4) {
    const r = lin[d[i]], v = lin[d[i + 1]], b = lin[d[i + 2]];
    d[i] = g(1.2249401 * r - .2249402 * v); d[i + 1] = g(-.0420569 * r + 1.0420571 * v); d[i + 2] = g(-.0196376 * r - .0786361 * v + 1.0982735 * b);
  }
}
async function decode(file, bytes) {             // upright picture in sRGB
  if (!isHeic(bytes)) return createImageBitmap(file);
  try { return await createImageBitmap(file); } catch { /* only Safari reads HEIC by itself */ }
  heif ??= loadHeif()();                             // the HEIC reader, added to this script by engine.js
  const dec = new heif.HeifDecoder(), all = dec.decode(bytes), im = all.find(x => x.is_primary()) || all[0];
  if (!im) throw Error('this HEIC file cannot be read');
  try {
    const w = im.get_width(), h = im.get_height(), data = new ImageData(w, h);
    await new Promise((ok, no) => im.display(data, x => x ? ok() : no(Error('this HEIC file cannot be read'))));
    if (wideColour(bytes)) toSrgb(data.data);
    const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(data, 0, 0); return c;
  } finally { all.forEach(x => x.free()); heif.heif_context_free(dec.decoder); }
}
function canvas(w, h) {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; return [c, g];
}
function smaller(im, px) { const k = Math.min(1, px / Math.max(im.width, im.height)), [c, g] = canvas(Math.max(1, Math.round(im.width * k)), Math.max(1, Math.round(im.height * k))); g.drawImage(im, 0, 0, c.width, c.height); return c; }
const jpeg = (c, quality) => c.convertToBlob({ type: 'image/jpeg', quality });

const jobs = {
  async read({ file }) {
    const bytes = new Uint8Array(await file.arrayBuffer()), im = await decode(file, bytes), p = smaller(im, 1500);
    const head = isHeic(bytes) || !/^\xff\xd8/.test(latin(bytes, 0, 2)) ? bytes : bytes.subarray(0, 262144);
    return { date: exifDate(head) || nameDate(file.name), w: im.width, h: im.height, preview: await jpeg(p, .88), thumb: await jpeg(smaller(p, 360), .85) };
  },
  async cut({ file, s, w, h }) {                 // the part of the photo that fills a space of w × h points, at 300 dpi at most
    let im = await decode(file, new Uint8Array(await file.arrayBuffer()));
    if (s.r) { const odd = s.r % 2, [c, g] = canvas(odd ? im.height : im.width, odd ? im.width : im.height); g.translate(c.width / 2, c.height / 2); g.rotate(s.r * Math.PI / 2); g.drawImage(im, -im.width / 2, -im.height / 2); im.close?.(); im = c; }
    const k = Math.max(Math.max(w / im.width, h / im.height) * s.z, Math.min(w / im.width, h / im.height)), cw = Math.min(im.width, w / k), ch = Math.min(im.height, h / k), dpi = 72 / k, px = Math.min(1, 300 / dpi);
    const [c, g] = canvas(Math.max(1, Math.round(cw * px)), Math.max(1, Math.round(ch * px)));
    g.drawImage(im, (im.width - cw) * s.fx, (im.height - ch) * s.fy, cw, ch, 0, 0, c.width, c.height); im.close?.();
    return { jpeg: await jpeg(c, .95), w: c.width, h: c.height, dpi, free: [w - cw * k, h - ch * k].map(x => x > .01 ? x : 0) };  // free: what the photo leaves empty when zoomed out
  },
  async shrink({ jpeg: file, max }) {            // the same picture in at most max bytes: lower quality first, below .7 fewer pixels instead
    const im = await createImageBitmap(file);
    for (let scale = 1; ; scale *= .85) {
      const [c, g] = canvas(Math.max(1, Math.round(im.width * scale)), Math.max(1, Math.round(im.height * scale))); g.drawImage(im, 0, 0, c.width, c.height);
      let best = await jpeg(c, .7), lo = 70, hi = 95; if (best.size > max && scale > .1) continue;
      while (hi - lo > 1) { const q = lo + hi >> 1, b = await jpeg(c, q / 100); if (b.size <= max) { best = b; lo = q; } else hi = q; }
      im.close?.(); return { jpeg: best, w: c.width, h: c.height, scale, quality: lo };
    }
  },
};
onmessage = async ({ data }) => { try { postMessage({ ok: await jobs[data.job](data) }); } catch (e) { postMessage({ error: String(e?.message || e) }); } };
