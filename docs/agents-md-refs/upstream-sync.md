# Sync Loupist with upstream

Use a clean, isolated branch at the intended Loupist base. Check `git status -sb` and `git remote -v`. The fetch URL for `upstream` should identify `stablyai/orca`. Keep its push URL disabled. No script here changes a remote or publishes anything.

```sh
git fetch upstream
pnpm upstream:plan
```

Save the printed `--base` and `--upstream` hashes. Set `ORCA_CODE_QUALITY_BASE` to the saved Loupist base for standalone ratchets and skill checks, especially when this checkout has no `origin/main`. The common ancestor identifies the last shared history. Review `git log --oneline <base>..<upstream>` and the listed paths. The list includes automatic merges, even those with no textual conflicts. New upstream files also need review, particularly launchers, startup tasks, networking and release workflows.

Merge the pinned commit with `git merge --no-ff --no-commit <upstream>`. To abandon the merge before committing, use `git merge --abort` in that clean worktree.

- Keep Loupist's package identity, icons, version, disabled hosted services and workflows. Check new code paths for inherited Orca profiles, credentials, CLI names and background downloads. Preserve attribution and existing wire names.
- Check layout ownership, persistence, trusted frames and workers for the local research tools. Exercise investment tab opens and restores. Check remote, folder and bot workspaces.
- Resolve skill sources under `src/cli/skills/{guides,stubs}`. Public topic mapping is in `config/scripts/skills/bundle-generation/loupist-guide-projection.mjs`. Preserve released skill digests. Resolve locale catalogs by key, including translation changes and deletions.
- Install frozen dependencies with Node 24 at the root and in `mobile` when affected. Regenerate derived files after resolving source conflicts. Inspect and stage the results.

```sh
pnpm generate:rpc-params-catalog
pnpm generate:plugin-authoring-skill-references
pnpm generate:skill-bundle-manifest
pnpm sync:localization-catalogs
pnpm sync:mobile-localization
```

## Prepare the checks

Set `ORCA_BACKGROUND_LAUNCH=1` before running tests or launching the app. On macOS, check the actual binaries on `PATH`. Node 24.22.1, Git 2.56.1 and Bash 5.3 passed the concatenated Zstandard, sparse checkout and WSL shell tests respectively. Older system versions can fail these cases.

A main-only fetch can omit releases referenced by the [cross-version tests](../../tests/e2e/cross-version-wire). Check the literal release names in the incoming tests. The baseline override only selects a dynamic release. To test fixed releases without mixing their tags into the fork, use a disposable clone with its own dependencies. For a shallow source, clone with `--no-local --no-tags` so Git transfers the shallow boundary. In that disposable clone, fetch only the required releases. For example, the identity and layout checks use the following pair.

```sh
git fetch --no-tags --depth=1 https://github.com/stablyai/orca.git \
  refs/tags/v1.4.199:refs/tags/v1.4.199 refs/tags/v1.4.304:refs/tags/v1.4.304
```

Run `pnpm upstream:plan --verify --base=<base> --upstream=<upstream>` after staging. It checks the merge target and compares both the index and working copies of product metadata, artwork, license and workflows against the original fork tip. It also loads the staged desktop build configuration from the clean working copy and checks the app ID, product name, Windows executable and publishing settings. It does not validate runtime behavior. Build the CLI, check version, help and skill discovery in a temporary home, and run [local checks](../../.github/CONTRIBUTING.md#local-checks) against the **original Loupist base**. Include native Rust checks if affected. Commit locally with `git commit -s`.
