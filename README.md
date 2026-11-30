# skull-base-atlas

Standalone development repository for two interactive skull-base anatomy viewers (split from `skflx/skflx.github.io`):

- **`ssb.html`** — Sinus & Skull Base 3D (Specimen, CT, and Scope stages over a typed knowledge graph in `ssb/content/`).
- **`OLSB.html`** — Otology & Lateral Skull Base (3D voxel model, 2D layered dioramas, and Real CT slices).

No build step: plain HTML, CSS, and vanilla JS served directly from the repo root.

## Running locally

```bash
python3 -m http.server 8000
# Open http://localhost:8000/ssb.html or http://localhost:8000/OLSB.html
```

## Verification

```bash
node tools/stamp-assets.mjs   # refresh ?v= cache-busting stamps
node tools/check-data.mjs     # data, security, stamps, and anatomy invariants
node tools/smoke-pages.mjs    # headless Chromium smoke suite
node tools/test-ssb.mjs       # SSB behaviour suite
```

## Data attribution

Specimen CT data in `ssb/` and `tbone/` is derived from *Interactive CT Sinus Anatomy* and *Temporal Bone CT*, University of Washington Department of Radiology, used with permission. **Credit the UW atlas and its institution, never its authors by name** — see `ssb/LICENSE-data.md`, `tbone/README.md`, and `openear/LICENSE-data.md`.
