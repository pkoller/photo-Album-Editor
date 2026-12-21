/* ---------- the PDF: pictures as JPEG, text with the embedded font ---------- */
const pdf = {
  font(b, name, stem) {                                           // the parts of the TrueType file that a PDF needs
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), t = {}; for (let i = 0; i < v.getUint16(4); i++) { const o = 12 + i * 16; t[String.fromCharCode(...b.subarray(o, o + 4))] = v.getUint32(o + 8); }
    const em = v.getUint16(t.head + 18), k = 1000 / em, n = v.getUint16(t.hhea + 34); let sub = 0;
    for (let i = 0; i < v.getUint16(t.cmap + 2); i++) { const o = t.cmap + v.getUint32(t.cmap + 4 + i * 8 + 4); if (v.getUint16(o) === 4) sub = o; }
    const c = v.getUint16(sub + 6);                   // twice the number of segments
    const glyph = u => { for (let i = 0; i < c; i += 2) { if (u > v.getUint16(sub + 14 + i)) continue; const first = v.getUint16(sub + 16 + c + i); if (u < first) return 0;
      const delta = v.getUint16(sub + 16 + 2 * c + i), at = sub + 16 + 3 * c + i, off = v.getUint16(at), g = off ? v.getUint16(at + off + 2 * (u - first)) : u; return g && g + delta & 65535; } return 0; };
    return { bytes: b, name: '/' + name, stem, used: new Map(), glyph, width: g => v.getUint16(t.hmtx + 4 * Math.min(g, n - 1)) * k, up: v.getInt16(t.hhea + 4) * k, down: v.getInt16(t.hhea + 6) * k, box: [36, 38, 40, 42].map(o => Math.round(v.getInt16(t.head + o) * k)) };
  },
  async build(pages, title, fonts, [W, H]) {          // pages: [{ pics: [{ jpeg, w, h, box }], texts: [{ font, glyphs, x, y, size }] }]
    const parts = [], at = [], enc = new TextEncoder(); let pos = 0, count = 2;
    const add = x => { if (typeof x === 'string') x = enc.encode(x); parts.push(x); pos += x.size ?? x.length; };
    const object = (id, dict, data) => { at[id] = pos; add(`${id} 0 obj\n`); if (data) { add(`${dict.slice(0, -2)}/Length ${data.size ?? data.length}>>\nstream\n`); add(data); add('\nendstream'); } else add(dict); add('\nendobj\n'); };
    const hex = n => n.toString(16).padStart(4, '0').toUpperCase(), f = n => +n.toFixed(3) + '', id = () => ++count;
    add(new Uint8Array([...enc.encode('%PDF-1.4\n%'), 200, 201, 202, 203, 10]));
    fonts = fonts.filter(t => pages.some(p => p.texts.some(x => x.font === t))); const kids = []; for (const t of fonts) t.id = id();
    for (const p of pages) {
      const names = []; let s = '';
      for (const { jpeg, w, h, box: [x0, y0, x1, y1] } of p.pics) { const i = id(); object(i, `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode>>`, jpeg); names.push(`/I${i} ${i} 0 R`); s += `q ${f(x1 - x0)} 0 0 ${f(y1 - y0)} ${f(x0)} ${f(H - y1)} cm /I${i} Do Q\n`; }
      for (const t of p.texts) { t.glyphs.forEach(([g, u]) => t.font.used.set(g, u)); s += `BT /F${t.font.id} ${f(t.size)} Tf ${f(t.x)} ${f(H - t.y)} Td <${t.glyphs.map(([g]) => hex(g)).join('')}> Tj ET\n`; }
      const c = id(), q = id(); object(c, '<<>>', enc.encode(s)); object(q, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents ${c} 0 R/Resources<</Font<<${fonts.map(t => `/F${t.id} ${t.id} 0 R`).join(' ')}>>/XObject<<${names.join(' ')}>>>>>>`); kids.push(`${q} 0 R`);
    }
    for (const font of fonts) {
    const D = id(), Q = id(), B = id(), U = id(), { name } = font, all = [...font.used].sort((a, b) => a[0] - b[0]);
    const packed = new Uint8Array(await new Response(new Blob([font.bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    object(B, `<</Filter/FlateDecode/Length1 ${font.bytes.length}>>`, packed);
    object(Q, `<</Type/FontDescriptor/FontName${name}/Flags 4/FontBBox[${font.box.join(' ')}]/ItalicAngle 0/Ascent ${f(font.up)}/Descent ${f(font.down)}/CapHeight 711/StemV ${font.stem}/FontFile2 ${B} 0 R>>`);
    object(D, `<</Type/Font/Subtype/CIDFontType2/BaseFont${name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${Q} 0 R/CIDToGIDMap/Identity/DW 500/W[${all.map(([g]) => `${g}[${f(font.width(g))}]`).join(' ')}]>>`);
    const maps = []; for (let i = 0; i < all.length; i += 100) { const m = all.slice(i, i + 100); maps.push(`${m.length} beginbfchar\n${m.map(([g, u]) => `<${hex(g)}><${hex(u)}>`).join('\n')}\nendbfchar\n`); }
    object(U, '<<>>', enc.encode(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>>def /CMapName/Adobe-Identity-UCS def /CMapType 2 def\n1 begincodespacerange <0000><FFFF> endcodespacerange\n${maps.join('')}endcmap CMapName currentdict /CMap defineresource pop end end`));
    object(font.id, `<</Type/Font/Subtype/Type0/BaseFont${name}/Encoding/Identity-H/DescendantFonts[${D} 0 R]/ToUnicode ${U} 0 R>>`);
    }
    const info = id(); object(info, `<</Title<FEFF${[...title].map(c => hex(c.charCodeAt(0))).join('')}>>>`);
    object(1, '<</Type/Catalog/Pages 2 0 R>>'); object(2, `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`);
    const start = pos; add(`xref\n0 ${count + 1}\n0000000000 65535 f \n${Array.from({ length: count }, (_, i) => String(at[i + 1]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${count + 1}/Root 1 0 R/Info ${info} 0 R>>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  },
};
async function makePdf(progress, ask) {                    // the same sums as in the desktop version's export
  const light = pdf.font(engine.fontBytes, 'Roboto-Light', 60), bold = pdf.font(engine.boldBytes, 'Roboto-Bold', 140), C = S.caption, notes = [], out = pages.map(() => ({ pics: [], texts: [] })); let done = 0;
  const note = (i, t) => notes.push([i, `Page ${i + 1}: ${t}`]);
  await Promise.all(pages.map(async (pg, i) => {
    const boxes = frame(pg.t, i);
    out[i].pics = (await Promise.all(pg.s.map(async (s, n) => {
      const p = s && byId[s.id]; if (!p) { note(i, 'empty photo space'); return null; }
      const box = boxes[n], job = { job: 'cut', s: { ...s }, w: box[2] - box[0], h: box[3] - box[1] }; let r;
      try { if (!engine.files.get(p.id)) throw 0; r = await engine.run({ ...job, file: engine.files.get(p.id) }); }
      catch { note(i, `${p.file} could not be opened, so its small copy is used`); const b = engine.small(p.id); r = await engine.run({ ...job, file: new File([b], 'small.jpg') }); }
      if (r.dpi < 150) note(i, `${p.file} prints at only ${Math.round(r.dpi)} dpi`); const [a, b] = r.free, x = box[0] + a * s.fx, y = box[1] + b * s.fy; return { ...r, name: p.file, box: [x, y, box[2] - a + a * s.fx, box[3] - b + b * s.fy] };
    }))).filter(Boolean);
    write(light, i, pg.c, pg.fs || size, C.baseline, w => C.cx + shift(i) - w / 2, textWidth(i));
    if (hasMonth(i)) write(bold, i, monthOf(i), size, monthAt().y, () => monthAt().x, S.page[0] - 2 * monthAt().x);
    progress(++done, pages.length);
  }));
  function write(font, i, text, fs, y, x, most) {
    const all = [...text.trim()].map(c => [c.codePointAt(0) < 65536 ? font.glyph(c.codePointAt(0)) : 0, c.codePointAt(0), c]), lost = [...new Set(all.filter(x => !x[0]).map(x => x[2]))], good = all.filter(x => x[0]);
    if (lost.length) note(i, `the font has no ${lost.join(' ')}`);
    if (good.length) { const w = good.reduce((a, [g]) => a + font.width(g), 0) * fs / 1000; if (w > most) note(i, 'the text is too long for one line'); out[i].texts.push({ font, glyphs: good, size: fs, x: x(w), y }); }
  }
  const pics = out.flatMap((p, i) => p.pics.map(x => [x, i])), photos = pics.reduce((a, [x]) => a + x.jpeg.size, 0), extra = 1e6 + 2000 * pages.length;  // extra: fonts and texts
  const want = await ask(photos + extra, extra + 2e4 * pics.length); if (want === null) return null;  // { goal: bytes to stay under, split }, false: full quality, null: cancelled
  const goal = want && want.goal, split = want && want.split; let less = null;
  if (goal && !split && photos + extra > goal) {
    const room = goal - extra; done = 0; less = { goal, quality: [], fewer: 0, was: Infinity, now: Infinity };
    await Promise.all(pics.map(async ([x, i]) => {    // every photo gives up the same share
      const r = await engine.run({ job: 'shrink', jpeg: x.jpeg, max: Math.floor(x.jpeg.size * room / photos) }), was = Math.min(x.dpi, 300), now = was * r.scale;
      Object.assign(x, { jpeg: r.jpeg, w: r.w, h: r.h }); if (was >= 150 && now < 150) note(i, `${x.name} prints at only ${Math.round(now)} dpi, to keep the file small enough`);
      less.quality.push(r.quality); if (r.scale < 1) less.fewer++; less.was = Math.min(less.was, was); less.now = Math.min(less.now, now);
      progress(++done, pics.length, goal);
    }));
    less.photos = pics.length;
  }
  let groups = [out.map((_, i) => i)];
  if (split && photos + extra > goal) {              // whole double pages, as many as fit under the goal; page 1 stands alone
    const units = out.length ? [[0]] : [], room = goal - 1e6, cost = i => out[i].pics.reduce((a, x) => a + x.jpeg.size, 0) + 2000; let now = [], size = 0;
    for (let i = 1; i < out.length; i += 2) units.push(i + 1 < out.length ? [i, i + 1] : [i]);
    groups = [];
    for (const u of units) { const c = u.reduce((a, i) => a + cost(i), 0); if (now.length && size + c > room) { groups.push(now); now = []; size = 0; } now.push(...u); size += c; }
    if (now.length) groups.push(now);
  }
  const files = [];
  for (const [n, g] of groups.entries()) {
    const blob = await pdf.build(g.map(i => out[i]), groups.length > 1 ? `${title()}, part ${n + 1} of ${groups.length}` : title(), [light, bold], S.page);
    try { for (let i = 0; i < blob.size; i += 2e7) await blob.slice(i, i + 2e7).arrayBuffer(); } catch { throw Error('The browser ran out of memory. Reload the page and export again. Your book is saved.'); }  // better than a broken download
    files.push({ blob, from: g[0] + 1, to: g[g.length - 1] + 1 });
  }
  if (less) less.full = files[0].blob.size - pics.reduce((a, [x]) => a + x.jpeg.size, 0) + photos;  // the same file with the photos at full quality
  return { less, goal, split, files, notes: notes.sort((a, b) => a[0] - b[0]).map(n => n[1]) };
}
