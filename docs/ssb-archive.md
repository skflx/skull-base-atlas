# SSB archive (2026-12-14)

SSB, the Sinus & Skull Base 3D viewer (`ssb.html`), was taken off `main` on 2026-12-14. Nothing was lost: the whole repository as it stood that day, SSB included, is on the branch **`claude/ssb-archive-2026-12-14`** (commit `7c00434`). Keep that branch; it is the archive.

## What stayed on main

OLSB and the temporal-bone pipeline use these, so they were not removed:

- `js/ssb/volume.js`, `js/ssb/stamps.js` (OLSB Real CT, via `js/olsb/ct.js`)
- `tools/ssb-pipeline/` (imported by `tools/tbone-pipeline/`)
- `ssb/LICENSE-data.md` (UW data credit)
- `docs/ssb.md` and the SSB plans in `plans/` (history)

## What was removed

`ssb.html`, `css/ssb.css`, every other file in `js/ssb/`, the served data in `ssb/` (content, geometry, models, CT), `tools/test-ssb.mjs`, `tools/ssb-content.mjs`, `tools/ssb-fixture-ct.mjs`, `tools/ssb-frames.mjs`, `docs/authoring-ssb.md`, `docs/ssb-imagegen.md`, and SSB's entries in `tools/check-data.mjs`, `tools/smoke-pages.mjs` and CI.

## Restore

Easiest: revert the pull request that removed SSB (GitHub's Revert button on the merged PR), then run `node tools/stamp-assets.mjs` and `node tools/check-data.mjs`.

By hand, from a checkout of `main`:

```bash
git fetch origin claude/ssb-archive-2026-12-14
A=origin/claude/ssb-archive-2026-12-14
git checkout $A -- ssb.html css/ssb.css js/ssb ssb \
  tools/test-ssb.mjs tools/ssb-content.mjs tools/ssb-fixture-ct.mjs tools/ssb-frames.mjs \
  tools/check-data.mjs tools/smoke-pages.mjs .github/workflows/ci.yml \
  docs/authoring-ssb.md docs/ssb-imagegen.md README.md AGENTS.md
node tools/stamp-assets.mjs
node tools/check-data.mjs
```

The second route also brings back the old README, AGENTS.md, checks and CI as they were, so look over any OLSB changes made since and keep them.
