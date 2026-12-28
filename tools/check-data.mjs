#!/usr/bin/env node
/* =============================================================
   check-data.mjs — committed-data invariant checker (dev-only).

   Pure Node, ZERO npm dependencies. Reports PASS/FAIL per check and
   exits nonzero if any check fails.

   Usage:  node tools/check-data.mjs
   ============================================================= */
import crypto from 'crypto';
import fs from 'fs';
import zlib from 'zlib';
import path from 'path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'url';
import { stampHtml, stampSsb, rootPages } from './stamp-assets.mjs';
import { validate as validateSsb, contentFiles as ssbFiles, validateGeometry as validateSsbGeometry } from './ssb-content.mjs';
/* Resolve repo root from this file so the checker runs from anywhere. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.join(ROOT, p);

let failures = 0;
let checks = 0;
function pass(msg) { checks++; console.log('  PASS  ' + msg); }
function fail(msg) { checks++; failures++; console.log('  FAIL  ' + msg); }
/* Assert helper: cond true → pass(okMsg); else fail(failMsg). */
function ok(cond, okMsg, failMsg) { cond ? pass(okMsg) : fail(failMsg || okMsg); }

/* ====================================================   OLSB dioramas <-> glossary (OLSB.html)
   Every drawn structure names a glossary entry, every relation and
   every tour step points at something that exists, and the page loads
   the glossary before the dioramas it lists.
   =========================================================== */
function checkOlsb() {
  console.log('\nolsb: dioramas, glossary, relations, tours');
  const html = fs.readFileSync(rel('OLSB.html'), 'utf8');
  const files = [...html.matchAll(/<script\b(?![^>]*type="module")[^>]*\bsrc="(js\/olsb\/(?!main\.)[a-z]+\.js)/g)].map((m) => m[1]);
  ok(files[0] === 'js/olsb/glossary.js' && files.length > 1, 'OLSB.html loads the glossary first, then the dioramas',
    `OLSB.html script order: ${files.join(', ')}`);
  const win = {};
  for (const f of files) new Function('window', fs.readFileSync(rel(f), 'utf8') + '\n;return window;')(win);
  const O = win.OLSB;
  if (!O) { fail('window.OLSB missing'); return; }
  const G = O.glossary;
  const DIRS = new Set(['sup', 'inf', 'ant', 'post', 'med', 'lat']);
  const badRel = [];
  for (const [id, e] of Object.entries(G)) {
    if (!e.name || !e.note) badRel.push(`${id}: no name/note`);
    for (const [dir, list] of Object.entries(e.rel || {})) {
      if (!DIRS.has(dir)) badRel.push(`${id}: direction ${dir}`);
      for (const o of list) if (!G[o]) badRel.push(`${id}.${dir} -> ${o}`);
    }
  }
  ok(badRel.length === 0, `glossary: ${Object.keys(G).length} entries, every relation resolves`, `glossary: ${badRel.slice(0, 5).join('; ')}`);
  const dioIds = new Set();
  for (const d of O.dioramas) {
    const problems = [];
    if (dioIds.has(d.id)) problems.push('duplicate diorama id');
    dioIds.add(d.id);
    const layers = new Set(d.layers.map((l) => l.id).concat(['base']));
    const ids = new Set();
    for (const s of d.structures) {
      if (ids.has(s.id)) problems.push(`duplicate ${s.id}`);
      ids.add(s.id);
      if (!layers.has(s.layer)) problems.push(`${s.id}: layer ${s.layer}`);
      if (!s.inert && !G[s.id]) problems.push(`${s.id}: no glossary entry`);
      if (!s.inert && !s.at) problems.push(`${s.id}: no label anchor`);
    }
    const views = new Set(d.views.map((v) => v.id));
    for (const t of d.tours) for (const st of t.steps) {
      for (const f of st.focus || []) if (!ids.has(f)) problems.push(`${t.id}/${st.title}: focus ${f}`);
      for (const l of st.layers || []) if (!layers.has(l)) problems.push(`${t.id}/${st.title}: layer ${l}`);
      if (st.view && !views.has(st.view)) problems.push(`${t.id}/${st.title}: view ${st.view}`);
    }
    ok(problems.length === 0, `diorama ${d.id}: structures, tours and views resolve`, `diorama ${d.id}: ${problems.slice(0, 5).join('; ')}`);
  }
  checkOlsbVolume(O);
}

/* The 3D model (js/olsb/volume.js): its labels are glossary entries, its tour resolves, every
   structure it names is actually built, and its geometry agrees with every directional relation
   in the glossary between two structures it draws. A relation is tested over the columns both
   structures occupy along its axis (so a plate above a cavity counts where they overlap), or by
   centroid when they share none. */
function checkOlsbVolume(O) {
  const V = O.volume;
  if (!V) { fail('OLSB.volume missing (js/olsb/volume.js not loaded by OLSB.html)'); return; }
  const G = O.glossary;
  const unknown = V.LABELS.filter((l) => l && !G[l.id]).map((l) => l.id);
  ok(unknown.length === 0, '3D model: every label is a glossary entry', `3D labels without a glossary entry: ${unknown.join(', ')}`);
  const vol = V.build(V.LEVELS.coarse);
  const { nx, ny, lab, vox } = vol;
  const byId = {};
  for (let i = 0; i < lab.length; i++) if (lab[i]) (byId[V.LABELS[lab[i]].id] ||= []).push(i);
  const empty = V.LABELS.filter((l) => l && !l.drilled && !byId[l.id]).map((l) => l.id);
  ok(empty.length === 0, '3D model: every label is built', `3D labels with no voxels: ${[...new Set(empty)].join(', ')}`);
  const problems = [];
  const states = new Set(V.STATES.map((x) => x.id)), views = new Set(V.VIEWS.map((x) => x.id)), layers = new Set(V.LAYERS.map((x) => x.id));
  for (const t of V.TOURS) for (const sp of t.steps) {
    if (!states.has(sp.state)) problems.push(`${sp.title}: state ${sp.state}`);
    if (!views.has(sp.view)) problems.push(`${sp.title}: view ${sp.view}`);
    for (const l of sp.layers) if (!layers.has(l)) problems.push(`${sp.title}: layer ${l}`);
    for (const f of sp.focus) if (!byId[f]) problems.push(`${sp.title}: focus ${f} not in the model`);
  }
  for (const s of V.STATES) { try { V.carve(vol, s.id); } catch (e) { problems.push(`carve ${s.id}: ${e.message}`); } }
  ok(problems.length === 0, '3D model: tour steps, views and drill states resolve', `3D model: ${problems.slice(0, 5).join('; ')}`);

  const AX = { sup: 2, inf: 2, ant: 1, post: 1, lat: 0, med: 0 }, SG = { sup: 1, inf: -1, ant: 1, post: -1, lat: 1, med: -1 };
  const coord = (i) => [i % nx, ((i / nx) | 0) % ny, (i / (nx * ny)) | 0];
  const mean = (id, ax) => byId[id].reduce((a, i) => a + coord(i)[ax], 0) / byId[id].length;
  function offset(a, b, ax) {
    const key = (c) => (ax === 0 ? c[1] * 65536 + c[2] : ax === 1 ? c[0] * 65536 + c[2] : c[0] * 65536 + c[1]);
    const cols = new Map();
    for (const i of byId[a]) { const c = coord(i), e = cols.get(key(c)) || [0, 0, 0, 0]; e[0] += c[ax]; e[1]++; cols.set(key(c), e); }
    for (const i of byId[b]) { const c = coord(i), e = cols.get(key(c)); if (e) { e[2] += c[ax]; e[3]++; } }
    let d = 0, n = 0;
    for (const e of cols.values()) if (e[3]) { d += e[2] / e[3] - e[0] / e[1]; n++; }
    return (n ? d / n : mean(b, ax) - mean(a, ax)) * vox;
  }
  const wrong = [];
  let tested = 0;
  for (const [id, e] of Object.entries(G)) for (const [dir, list] of Object.entries(e.rel || {})) for (const o of list) {
    if (!byId[id] || !byId[o]) continue;
    tested++;
    const d = offset(id, o, AX[dir]) * SG[dir];
    if (!(d > 0)) wrong.push(`${o} is not ${dir} to ${id} (${d.toFixed(1)} mm)`);
  }
  ok(wrong.length === 0 && tested > 40, `3D model agrees with the glossary's relations (${tested} tested)`, `3D model vs glossary: ${wrong.slice(0, 5).join('; ')}`);
  checkOlsbTruth(V, vol, byId);
}

/* "olsb truth (tbone landmarks)" (plan 2026-11-09-ear-truth-concordance, WP E3). For each UW label tip in
   tbone/geometry/landmarks.json whose glossary id OLSB draws: the distance from the tip to the NEAREST voxel centre
   labelled with that id in the same coarse volume built above (0 inside the structure; below half a voxel diagonal
   counts as 0). A tip marks a place on a structure, so this measures placement, not extent. Both data sets are in the
   OLSB frame (tbone/ct/ct.json "frame"; mm, right ear, x lateral, y anterior, z superior, origin = oval-window
   centre), so no transform. Vector = landmark -> nearest voxel (where the OLSB structure lies relative to the tip).
   Gate (MVP, owner 2026-11-11): an id fails when its median distance exceeds base(class) + 10 % of the landmark
   median's distance from the origin (the inferred scale is +-10 %). Classes: compact middle-ear parts 2.5 mm,
   labyrinth and canals 2.5 mm, extended regions 3.5 mm (blur about 0.7 mm, the coarse voxel and where a tip sits on a
   structure). Every compared id needs a class; each id in TRUTH_EXCEPT is reported, not failed, until the owner vets
   it, and fails once it is back inside its limit (so the list cannot go stale). One specimen: catches gross error
   only. OLSB_TRUTH=1 prints the full table. */
const TRUTH_CLASS = {
  compact: ['stapes', 'incus', 'malleus', 'tm', 'rw', 'promontory', 'stapedius', 'tensor', 'pyramid', 'recess', 'sinustymp',
    'prussak', 'fn-tymp', 'fn-lab', 'geniculate'],
  labyrinth: ['cochlea', 'vestibule', 'lscc', 'pscc', 'ssc', 'iac'],
  extended: ['fn', 'eac', 'annulus', 'scutum', 'epitympanum', 'hypotympanum', 'tegment', 'aditus', 'antrum', 'mastoidcells',
    'sigmoid', 'jb', 'ica', 'et', 'tip'],
};
const TRUTH_BASE = { compact: 2.5, labyrinth: 2.5, extended: 3.5 };
/* Outside the limit at the first enforcing run (2026-11-11); each is the owner's to vet (#250): move the anchor, or keep. */
const TRUTH_EXCEPT = {
  incus: 'tips mark the body about 3 mm anterior to where OLSB places it, but they sit at the long-process height and conflict with the malleus tips; not moved, owner to vet',
  annulus: 'about 5 mm from 2 tips while tm agrees within 1.1 mm: likely where the label tip sits, not geometry; not moved',
};

function checkOlsbTruth(V, vol, byId) {
  console.log('\nolsb truth (tbone landmarks)');
  let lm;
  try {
    lm = JSON.parse(fs.readFileSync(rel('tbone/geometry/landmarks.json'), 'utf8'));
    if (!Array.isArray(lm.landmarks)) throw new Error('no landmarks array');
  } catch (e) {
    const msg = `olsb truth: cannot read tbone/geometry/landmarks.json (${e.code || e.message})`;
    ok(false, msg, msg);
    return;
  }
  const med = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const { nx, ny } = vol, zero = vol.vox * Math.sqrt(3) / 2;
  const tb = {};
  for (const l of lm.landmarks) if (l.g && byId[l.g]) (tb[l.g] ||= []).push(l);
  const rows = [];
  for (const id of Object.keys(tb)) {
    const pts = byId[id].map((i) => vol.p(i % nx, ((i / nx) | 0) % ny, (i / (nx * ny)) | 0));
    const res = tb[id].map((l) => {
      let bd = Infinity, bv = null;
      for (const q of pts) {
        const v = [q[0] - l.point_mm[0], q[1] - l.point_mm[1], q[2] - l.point_mm[2]], d = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
        if (d < bd) { bd = d; bv = v; }
      }
      bd = Math.sqrt(bd);
      return bd < zero ? { d: 0, v: null } : { d: bd, v: bv };
    });
    const nz = res.filter((r) => r.v);
    rows.push({ id, n: res.length, inside: res.length - nz.length, med: med(res.map((r) => r.d)), max: Math.max(...res.map((r) => r.d)),
      vec: nz.length ? [0, 1, 2].map((k) => med(nz.map((r) => r.v[k]))) : null });
  }
  rows.sort((a, b) => b.med - a.med || b.max - a.max);
  const f = (x) => (x >= 0 ? '+' : '') + x.toFixed(1);
  const clsOf = {};
  for (const [c, ids] of Object.entries(TRUTH_CLASS)) for (const id of ids) clsOf[id] = c;
  for (const r of rows) {
    r.cls = clsOf[r.id];
    const c = [0, 1, 2].map((k) => med(tb[r.id].map((l) => l.point_mm[k])));
    r.lim = r.cls ? TRUTH_BASE[r.cls] + 0.1 * Math.hypot(...c) : NaN;
  }
  if (process.env.OLSB_TRUTH === '1') {
    console.log('  id | class | n | n inside | median d | limit | max d | median vector landmark->OLSB structure, non-zero only (dx dy dz mm)');
    for (const r of rows) console.log(`  ${r.id}${TRUTH_EXCEPT[r.id] ? ' (exception)' : ''} | ${r.cls || '?'} | ${r.n} | ${r.inside} | ${r.med.toFixed(1)} | ${r.lim.toFixed(1)} | ${r.max.toFixed(1)} | ${r.vec ? r.vec.map(f).join(' ') : '-'}`);
  }
  const noCls = rows.filter((r) => !r.cls).map((r) => r.id);
  ok(rows.length > 0 && noCls.length === 0, `olsb truth: ${rows.length} ids compared, each with a tolerance class`,
    rows.length ? `olsb truth: no tolerance class (TRUTH_CLASS) for ${noCls.join(', ')}` : 'olsb truth: no glossary id is both drawn and in tbone landmarks');
  const over = rows.filter((r) => r.cls && r.med > r.lim);
  const bad = over.filter((r) => !TRUTH_EXCEPT[r.id]);
  ok(bad.length === 0, `olsb truth: ${rows.length - over.length} ids within limit, ${over.length} listed exceptions (owner to vet, #250)`,
    `olsb truth: OLSB is off the CT landmarks beyond the limit (one specimen, inferred scale +-10 %, so this is gross error): ${bad.map((r) => `${r.id} ${r.med.toFixed(1)} > ${r.lim.toFixed(1)} mm`).join('; ')}`);
  const stale = Object.keys(TRUTH_EXCEPT).filter((id) => { const r = rows.find((x) => x.id === id); return !r || !(r.med > r.lim); });
  ok(stale.length === 0, 'olsb truth: every exception is still outside its limit', `olsb truth: drop from TRUTH_EXCEPT (now within limit or not compared): ${stale.join(', ')}`);
  console.log('  (per-id table: OLSB_TRUTH=1 node tools/check-data.mjs)');
}

/* ====================================================   Security invariants
   Static checks over every shipped page, so a regression fails CI
   instead of waiting for someone to notice. Regex, not a parser:
   the pages are hand-written and these patterns are simple.
   =========================================================== */

/* SHA-384 of each vendored file (js/vendor/README.md). A mismatch
   means the file was edited or swapped — re-derive it from npm. */
const VENDOR_SHA384 = {
  /* three.js 0.186.1 (SSB). The two build files are byte-identical to the npm
     tarball; each addon differs from it only in its bare 'three' import,
     rewritten to a relative path (js/vendor/README.md). */
  'js/vendor/three-0.186.1/build/three.module.js': 'm8JoFX52V6NGv2usipnlLJKnJfL7IE8dbniPDDCSGSQv3Hm4n6PjfV6syVwfuoRc',
  'js/vendor/three-0.186.1/build/three.core.js': 'mdKeCwPEcbDvzaxwhm+MVuLoMou+E7jQqrs4tmu/n8HBYPGI1kZt0MkJxlMR4zFM',
  'js/vendor/three-0.186.1/examples/jsm/controls/OrbitControls.js': 'qPsQxHJQusTrZkJM/pV9+9Ar5wamA5KT4tS5DssTyclVxwLoIXzCoJLxdFE3rrbT',
  'js/vendor/three-0.186.1/examples/jsm/loaders/GLTFLoader.js': 'TY1cL389i0uKzt8Zef+4ZTyT95lXTtcBQeMs0ax19sXELjIjHWgGNQSO9EaOrkfv',
  'js/vendor/three-0.186.1/examples/jsm/utils/BufferGeometryUtils.js': '80MKp/CJ09MRFS7LKwTZfs+4FOsnlOG8NSuvB3RLMWod2+6UFOfwSkLo937gpx8S',
  'js/vendor/three-0.186.1/examples/jsm/utils/SkeletonUtils.js': '9wnnny/bCGM+AmRCOO5igFReelvUyFf3GxRjMbg7DRZE/ErDbTH7hvDc+eS0yFWG',
};

/* Pages that must make no third-party request at all. */
const SELF_CONTAINED = new Set(['ssb.html', 'OLSB.html']);

function checkSecurity() {
  console.log('\nsecurity: vendored scripts + page policies');

  for (const [file, want] of Object.entries(VENDOR_SHA384)) {
    let got = null;
    try { got = crypto.createHash('sha384').update(fs.readFileSync(rel(file))).digest('base64'); } catch (e) { /* missing */ }
    ok(got === want, `${file} matches pinned SHA-384`, `${file} ${got ? 'hash changed' : 'missing'}`);
  }

  const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();
  for (const page of pages) {
    const html = fs.readFileSync(rel(page), 'utf8');
    const problems = [];

    const csp = (html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i) || [])[1];
    if (!csp) problems.push('no CSP meta');
    else {
      const dir = (name) => (csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(name + ' ')) || '');
      const scriptSrc = dir('script-src') || dir('default-src');
      if (!scriptSrc) problems.push('CSP has no script-src/default-src');
      if (/'unsafe-inline'|'unsafe-eval'|\*|https?:|data:/.test(scriptSrc)) problems.push(`script-src too broad: "${scriptSrc}"`);
      if (!/object-src 'none'/.test(csp)) problems.push("CSP lacks object-src 'none'");
      if (!/base-uri 'none'|base-uri 'self'/.test(csp)) problems.push('CSP lacks base-uri');
      if (SELF_CONTAINED.has(page) && /https?:/.test(csp)) problems.push('self-contained page allows a remote origin in CSP');
    }

    /* Inline executable script: a <script> without src whose type is not a data block. */
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      const attrs = m[1];
      if (/\bsrc\s*=/.test(attrs)) {
        const src = (attrs.match(/\bsrc\s*=\s*"([^"]+)"/) || [])[1] || '';
        if (/^(https?:)?\/\//i.test(src)) problems.push(`third-party script ${src}`);
        else if (!fs.existsSync(rel(src.split('?')[0]))) problems.push(`script src missing on disk: ${src}`);
      } else if (!/type\s*=\s*"application\/(ld\+)?json"/i.test(attrs) && m[2].trim()) {
        problems.push('inline <script> (move it to a file; CSP forbids it)');
      }
    }
    if (/\son[a-z]+\s*=\s*["']/i.test(html.replace(/<script\b[\s\S]*?<\/script>/gi, ''))) problems.push('inline on*= event handler');
    if (/href\s*=\s*["']\s*javascript:/i.test(html)) problems.push('javascript: URL');

    for (const m of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/gi)) {
      if (!/rel="[^"]*noopener/.test(m[0])) problems.push(`target=_blank without rel=noopener: ${m[0].slice(0, 80)}`);
    }

    if (SELF_CONTAINED.has(page)) {
      const loaded = [...html.matchAll(/<(?:link|script|img|iframe|source)\b[^>]*>/gi)]
        .map((m) => m[0]).filter((tag) => !/rel="canonical"/i.test(tag))
        .map((tag) => (tag.match(/(?:href|src|srcset)\s*=\s*"(https?:\/\/[^"]+)"/i) || [])[1]).filter(Boolean);
      if (loaded.length) problems.push(`loads remote resources: ${loaded.join(', ')}`);
    }

    ok(problems.length === 0, `${page}: CSP present, no inline/third-party script`, `${page}: ${problems.join(' ; ')}`);
  }
}

/* ====================================================   4. Asset stamps (tools/stamp-assets.mjs)
   Every same-origin CSS/JS reference carries ?v=<hash of the file>,
   so a deploy can never pair new HTML with a cached old stylesheet.
   Editing a CSS/JS file without re-stamping fails here.
   =========================================================== */
function checkStamps() {
  console.log('\nasset stamps: ?v= matches each css/ and js/ file');
  for (const page of rootPages()) {
    const { stale } = stampHtml(fs.readFileSync(rel(page), 'utf8'));
    ok(stale.length === 0, `${page}: asset stamps current`,
      `${page}: stale stamp (run node tools/stamp-assets.mjs): ${stale.join(' ; ')}`);
  }
  /* SSB's ES-module graph and its data-hash map (docs/ssb.md 6.2). */
  const ssb = stampSsb();
  ok(ssb.errors.length === 0, 'js/ssb: imports resolve, no cycle', `js/ssb: ${ssb.errors.join(' ; ')}`);
  ok(ssb.stale.length === 0, 'js/ssb: module specifiers and stamps.js current',
    `js/ssb: stale (run node tools/stamp-assets.mjs):\n        ` + ssb.stale.join('\n        '));
}

/* ====================================================   5. SSB knowledge graph (ssb/content/*.json)
   Schema, id format, vocabularies, every reference resolving, and
   the review gate (verified content stands on verified sources).
   Rules: docs/authoring-ssb.md; checker: tools/ssb-content.mjs.
   =========================================================== */
function checkSsb() {
  console.log('\nssb: knowledge graph schema + references');
  const files = ssbFiles();
  if (!files.length) { pass('ssb: no content yet'); return; }
  const { errors, index } = validateSsb(files);
  ok(errors.length === 0, `ssb: ${files.length} file(s), graph consistent`,
    `ssb: ${errors.length} problem(s) (node tools/ssb-content.mjs):\n        ` + errors.slice(0, 20).join('\n        '));
  ok(index.size > 0, 'ssb: graph has entities', 'ssb: content files present but empty');
  const geo = validateSsbGeometry(index);
  ok(geo.length === 0, 'ssb: specimen geometry names only graph ids',
    `ssb: ${geo.length} geometry reference problem(s):\n        ` + geo.slice(0, 20).join('\n        '));
  checkLiningMeshes();
}

/* ---- SSB lining packs (WP L1): no zero-thickness fins, no zero normals ----
   A fin is two faces on the same three vertices; its area-weighted vertex normals cancel to zero and it is drawn
   black. Every ssb/models/lining*.glb.gz (the base lining) must be free of
   both; the cleaner is meshes.py clean_lining. Reads the quantized glTF meshes written by meshes.py write_glb. */
function glbMeshes(buf) {
  const jl = buf.readUInt32LE(12);
  const doc = JSON.parse(buf.slice(20, 20 + jl).toString());
  const bin = buf.slice(20 + jl + 8);
  const view = (a) => { const v = doc.bufferViews[doc.accessors[a].bufferView]; return bin.subarray(v.byteOffset, v.byteOffset + v.byteLength); };
  return doc.nodes.map((nd) => {
    const p = doc.meshes[nd.mesh].primitives[0];
    const n = doc.accessors[p.attributes.NORMAL], ix = doc.accessors[p.indices];
    const nb = view(p.attributes.NORMAL), ib = view(p.indices);
    const idx = ix.componentType === 5123 ? new Uint16Array(ib.buffer, ib.byteOffset, ix.count) : new Uint32Array(ib.buffer, ib.byteOffset, ix.count);
    return { name: nd.name, count: n.count, nb, idx };
  });
}
function liningDefects(buf) {
  let twins = 0, zero = 0;
  for (const m of glbMeshes(buf)) {
    const seen = new Set();
    for (let i = 0; i < m.idx.length; i += 3) {
      const t = [m.idx[i], m.idx[i + 1], m.idx[i + 2]].sort((a, b) => a - b).join(',');
      if (seen.has(t)) twins++; else seen.add(t);
    }
    for (let v = 0; v < m.count; v++) {
      const x = (m.nb[v * 4] << 24 >> 24) / 127, y = (m.nb[v * 4 + 1] << 24 >> 24) / 127, z = (m.nb[v * 4 + 2] << 24 >> 24) / 127;
      if (Math.hypot(x, y, z) < 0.25) zero++;
    }
  }
  return { twins, zero };
}
function checkLiningMeshes() {
  const dir = rel('ssb/models');
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter((f) => /^lining.*\.glb\.gz$/.test(f)).sort();
  for (const f of files) {
    let d;
    try { d = liningDefects(zlib.gunzipSync(fs.readFileSync(path.join(dir, f)))); }
    catch (e) { fail(`ssb lining: ${f} unreadable — ${e.message}`); continue; }
    ok(d.twins === 0 && d.zero === 0, `ssb lining: ${f} has no twin faces or zero normals`,
      `ssb lining: ${f} has ${d.twins} twin face(s) and ${d.zero} zero-length normal(s) (rerun lining.py)`);
  }
}

/* tbone/ct/ct.json (the temporal-bone CT, WP E1) must parse as SSB's ct.json v1 header: js/ssb/volume.js
   parseHeader is the reader, imported here (it is an ES module; Node reads it by syntax detection). */
async function checkTboneHeader() {
  console.log('\ntbone: CT header reads as SSB ct.json v1');
  const { parseHeader } = await import(new URL('../js/ssb/volume.js', import.meta.url).href);
  let err = null;
  try { parseHeader(JSON.parse(fs.readFileSync(rel('tbone/ct/ct.json'), 'utf8')), 'tbone'); } catch (e) { err = e.message; }
  ok(err === null, 'tbone: ct.json passes js/ssb/volume.js parseHeader', 'tbone: ' + err);
}

/* openear/zeta: the committed derived OpenEar volume (owner decision 2026-11-11, docs/decisions.md §11). Folder <= 20 MB,
   ct.json keys within the exporter's ALLOW list (tools/tbone-pipeline/openear-export.py), the attribution in ct.json and
   LICENSE-data.md, and a proper placement rotation (det +1). No page reads it. */
function checkOpenear() {
  console.log('\nopenear: derived OpenEar volume (no page reads it)');
  const CT_KEYS = ['version', 'dims', 'dims_order', 'spacing', 'origin', 'affine', 'affineNote', 'frame', 'dtype', 'window', 'method', 'source', 'attribution'];
  const ATTRIB = 'Temporal bone CT derived from the OpenEar library (Sieber et al., Sci Data 2019, doi:10.1038/sdata.2018.297; data doi:10.5281/zenodo.1473724), CC BY 4.0; resampled and cropped.';
  const MAX_BYTES = 20 * 1024 * 1024;
  if (!fs.existsSync(rel('openear/zeta')) || !fs.statSync(rel('openear/zeta')).isDirectory()) { fail('openear/zeta/ is missing'); return; }
  pass('openear/zeta/ exists');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const bytes = walk(rel('openear')).reduce((s, f) => s + fs.statSync(f).size, 0);
  ok(bytes <= MAX_BYTES, `openear/: ${(bytes / 1048576).toFixed(2)} MB <= 20 MB`, `openear/: ${(bytes / 1048576).toFixed(2)} MB exceeds 20 MB`);
  let ct = null;
  let frame = null;
  try { ct = JSON.parse(fs.readFileSync(rel('openear/zeta/ct.json'), 'utf8')); } catch (e) { fail('openear: ct.json unreadable: ' + e.message); }
  try { frame = JSON.parse(fs.readFileSync(rel('openear/zeta/frame.json'), 'utf8')); } catch (e) { fail('openear: frame.json unreadable: ' + e.message); }
  if (ct) {
    const extra = Object.keys(ct).filter((k) => !CT_KEYS.includes(k));
    ok(extra.length === 0, `openear: ct.json keys within the allowlist (${Object.keys(ct).length})`, 'openear: ct.json keys outside the allowlist: ' + extra.join(', '));
    ok(ct.attribution === ATTRIB, 'openear: ct.json attribution is the required line', 'openear: ct.json attribution is not the required line');
  }
  const lic = fs.existsSync(rel('openear/LICENSE-data.md')) ? fs.readFileSync(rel('openear/LICENSE-data.md'), 'utf8') : '';
  ok(lic.includes(ATTRIB), 'openear: LICENSE-data.md carries the attribution', 'openear: LICENSE-data.md lacks the attribution line');
  if (frame && Array.isArray(frame.matrix)) {
    const m = frame.matrix;
    const det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    ok(Math.abs(det - 1) < 1e-6, `openear: frame determinant ${det.toFixed(9)} = +1`, `openear: frame determinant ${det} is not +1`);
  } else {
    fail('openear: frame.json has no matrix');
  }
}

/* No e-mail addresses in tracked text (owner decision 2026-11-11, docs/decisions.md §11). Author names may
   appear; e-mail addresses may not. Reports file:line only, never the address. Allowed: GitHub no-reply
   addresses and the reserved example domains. An npm-style "@scope/pkg" has no dot-TLD domain, so it never matches. */
function checkNoEmails() {
  console.log('\nsecurity: no e-mail addresses in tracked text');
  const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g;
  const ALLOW = /(^|\.)(users\.noreply\.github\.com|example\.(com|org|net)|test)$/i;
  const SKIP = /^(js\/vendor\/|node_modules\/|ssb\/ct\/|tbone\/ct\/|openear\/)|\.min\.js$/;
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, maxBuffer: 1 << 28 }).toString('utf8').split('\0').filter(Boolean);
  const hits = [];
  let scanned = 0;
  for (const file of files) {
    if (SKIP.test(file) || !fs.existsSync(rel(file))) continue;
    const buf = fs.readFileSync(rel(file));
    if (buf.subarray(0, 8000).includes(0)) continue; /* binary */
    scanned++;
    const lines = buf.toString('utf8').split('\n');
    lines.forEach((line, i) => {
      for (const m of line.matchAll(EMAIL)) {
        if (!ALLOW.test(m[1])) { hits.push(`${file}:${i + 1}`); break; }
      }
    });
  }
  ok(hits.length === 0, `no e-mail addresses in ${scanned} tracked text files`, 'e-mail address shape at ' + hits.join(', '));
}

/* ---- pipeline inputs (tools/ssb-pipeline) ----
   A pipeline script reads its inputs by path. Commit 3148f00 deleted ssb/reference/ and broke four of them, with no
   check to say so. Every input is listed here; every `uw/reference/uw-sinusanatomy2/<name>.json` literal in a script
   must exist; and no script may name the deleted ssb/reference/ directory. Pipeline inputs live under
   tools/ssb-pipeline, never under the served ssb/ tree. */
const PIPELINE_INPUTS = [
  'tools/ssb-pipeline/uw/reference/uw-sinusanatomy2/slices.json',
  'tools/ssb-pipeline/uw/reference/uw-sinusanatomy2/labels.json',
  'tools/ssb-pipeline/uw/reference/uw-sinusanatomy2/crosswalk.json',
  'tools/ssb-pipeline/uw/reference/uw-sinusanatomy2/split.json',
  'tools/ssb-pipeline/uw/vocab-extra.json',
  'tools/ssb-pipeline/uw/registration.json',
  'ssb/geometry/landmarks.json',
  'ssb/geometry/labels.json',
];
function checkPipelineInputs() {
  console.log('\npipeline inputs: tools/ssb-pipeline reads exist');
  const problems = [];
  for (const f of PIPELINE_INPUTS) if (!fs.existsSync(rel(f))) problems.push(`listed input ${f} is missing`);
  const LITERAL = /uw\/reference\/uw-sinusanatomy2\/[\w.-]+\.json/g;
  let literals = 0;
  for (const f of fs.readdirSync(rel('tools/ssb-pipeline'), { recursive: true })) {
    if (!String(f).endsWith('.py')) continue;
    const src = fs.readFileSync(rel(path.join('tools/ssb-pipeline', String(f))), 'utf8');
    for (const m of src.matchAll(LITERAL)) {
      literals++;
      if (!fs.existsSync(rel('tools/ssb-pipeline/' + m[0]))) problems.push(`${f} names missing ${m[0]}`);
    }
    if (src.includes('ssb/reference/')) problems.push(`${f} names the deleted ssb/reference/ directory`);
  }
  ok(problems.length === 0,
    `pipeline inputs: ${PIPELINE_INPUTS.length} listed and ${literals} script literals exist; none names ssb/reference/`,
    'pipeline inputs: ' + problems.join('; '));
}

/* The site owns the palette: every colour token here must match its css/site.css (sibling checkout, as for the glossary). */
function checkPalette() {
  console.log('\npalette: css/site.css vs skflx.github.io');
  const tokens = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/(--[\w-]+):\s*(#[0-9a-f]{3,8})\b/gi)].map((m) => `${m[1]} ${m[2].toUpperCase()}`);
  const site = path.join(ROOT, '..', 'skflx.github.io', 'css', 'site.css');
  if (!fs.existsSync(site)) { fail('palette: no skflx.github.io checkout next to this one'); return; }
  const theirs = tokens(site), ours = tokens(rel('css/site.css'));
  const diff = ours.filter((t, i) => t !== theirs[i]);
  ok(ours.length > 0 && ours.length === theirs.length && diff.length === 0, `palette: ${ours.length} colour tokens match the site`,
    `palette differs from the site (${ours.length} tokens here, ${theirs.length} there): ${diff.slice(0, 5).join('; ')}`);
}

/* ---- run ---- */
console.log('=== check-data.mjs ===');
checkSecurity();
checkStamps();
checkPalette();
checkSsb();
checkOlsb();
checkNoEmails();
checkPipelineInputs();
await checkTboneHeader();
checkOpenear();
console.log(`\n${failures ? 'FAILED' : 'OK'} — ${checks - failures}/${checks} checks passed.`);
process.exit(failures ? 1 : 0);
