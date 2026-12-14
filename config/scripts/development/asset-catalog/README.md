# Offline asset catalog

The distributed catalog is empty. Private OpenFIGI responses stay in the profile cache.
Saved references retain their original FIGI and digest. A missing match requires explicit
selection before it can be used as current evidence.

Run `node config/scripts/development/asset-catalog/generate.mjs` to reproduce the empty seed.
Use `--check` to verify it.
