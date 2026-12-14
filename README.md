# skull-base-atlas

Standalone development repository for an interactive skull-base anatomy viewer (split from `skflx/skflx.github.io`):

- **`OLSB.html`** — Otology & Lateral Skull Base (3D voxel model, 2D layered dioramas, and Real CT slices).

SSB (Sinus & Skull Base 3D) was archived on 2026-12-14. It is kept whole on the branch `claude/ssb-archive-2026-12-14`; see `docs/ssb-archive.md` to restore it.

No build step: plain HTML, CSS, and vanilla JS served directly from the repo root.

## Running locally

```bash
python3 -m http.server 8000
# Open http://localhost:8000/OLSB.html
```

## Verification

```bash
node tools/stamp-assets.mjs   # refresh ?v= cache-busting stamps
node tools/check-data.mjs     # data, security, stamps, and anatomy invariants
node tools/smoke-pages.mjs    # headless Chromium smoke suite
```

## Data attribution

Specimen CT data in `tbone/` (and formerly `ssb/`) is derived from *Interactive CT Sinus Anatomy* and *Temporal Bone CT*, University of Washington Department of Radiology, used with permission. **Credit the UW atlas and its institution, never its authors by name** — see `ssb/LICENSE-data.md`, `tbone/README.md`, and `openear/LICENSE-data.md`.
