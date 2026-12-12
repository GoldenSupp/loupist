# Local Mac desktop

The private build of `Loupist.app` uses the fork's desktop main, preload and packaged renderer. It opens the same profile store, workspace, runtime, saved-chat journal and window IPC as the desktop. Investment features come from the integrated source tree. This target supplies no replacement UI, portfolio data, login or provider authority.

## Build and package

After review, use a clean macOS build workspace with the pinned dependencies already available. From the repository root, run `pnpm exec electron-vite build --config config/electron.vite.mac-local.config.ts`. The production-mode build writes only its desktop outputs to `.cache/mac-local/out/{main,preload,renderer}`. Keep `.cache/mac-local/empty-public` unused so the build emits chunk-relative native assets. Keep ordinary `out`, release packaging and dev commands separate. All five [product gates](../../src/shared/app-lifecycle/identity/aie-product.json) must remain false.

The separate local packager must stage a self-contained, independently verified bundle in a new private directory. Do not install it or replace an existing application.

- Use an XML Info.plist with identifier `ai.loupist.aie.local`. Set the display name and executable to `Loupist`. Omit document and URL registrations. Keep `CFBundleName`, package `productName` and the pre-ready Electron name at `Loupist AIE Local` for private native defaults and Keychain service identity. At ready, set the displayed name to `Loupist` and verify the pinned paths again.
- Place `app.asar` in `Contents/Resources`. Set main to `./out/main/mac-local.mjs` and keep the wrapper packed. Its top-level await holds Electron startup until the CommonJS `index.js` and `main-runtime.js` finish admission and synchronous desktop registration. Retain the generated `out/main/MAC_LOCAL_ONLY` file, preload, renderer HTML and assets. Preserve relative paths for real worker files, dependencies and native resources. Check bundle signatures, fuses, package identity, relocation and integrity independently.
- Normal Finder startup takes no arguments, project directory, environment override, development server or running Orca instance. The local bootstrap runs before the main imports. Both normal generated entries still refuse native launch. Local daemon, backend and relay entries also refuse launch.

## Private state

Finder uses `~/Library/Application Support/loupist-aie-local` as its private home. The nested `Library/Application Support/loupist-aie` directory holds the desktop profile and Electron session. The bootstrap checks the actual account home and its parents down to Application Support, requires an owned, unlinked private root and mode-specific marker, replaces the inherited environment and pins Electron paths before loading shared code. A missing or inconsistent marker in an existing directory stops startup. Do not adopt, delete or repair an unknown directory. Electron singleton admission and the shared desktop lock both remain required.

The local path skips startup login-shell hydration, managed provider maintenance and hook installation, agent file sync, automatic usage polling, plugins, remote listeners and companion startup. The default Electron session cancels HTTP(S), WS(S) and FTP requests. This does not establish process-wide isolation. Other sessions, native helpers, explicit IPC actions, Node networking and account integrations require independent review. Keep provider credentials, personal files and network access outside the validation environment.

## Interrupted first launch

The first writer creates the private marker exclusively, appends the identity and syncs the file. It retries an out-of-space error once. Only the creator can complete a matching prefix through its original open file. Startup never removes a file or directory to undo creation.

If creation stops, free space elsewhere and reopen once. A complete, verified marker allows a normal restart. A missing, partial, replaced or multiply linked marker can leave startup blocked. This includes an older interrupted publication with two names for one file. The Finder error or background diagnostic gives the affected private root.

Quit every writer before using Finder’s Go to Folder with that path. Keep the entire original folder including hidden files, marker, index, databases, sidecars and backups. Preserve a stopped copy for controlled recovery. Do not remove a link, reset an identity or mix Finder and background profiles. Have the original compatible owner verify a known-good complete snapshot for the same account, mode and path before considering any restore.

## Validation after independent approval

Use a disposable account with synthetic data, a fresh private root and verified offline isolation. Background automation requires `ORCA_BACKGROUND_LAUNCH=1`. That mode selects `loupist-aie-local-qa`, withholds secure storage and accepts only the optional debugging pipe. Never enter secrets. The Finder profile retains its own native Keychain identity. Keep visible Finder and focus validation on an isolated display. The separate windowless guest fixture keeps its own rules.

1. Confirm unmodified standard entries and incorrectly packaged local entries refuse before creating profile state. Check unsafe directories, an inherited profile, a lock override and a second launch. A duplicate desktop should exit with code 3. On an isolated display verify the Finder, Dock, application menu, About, Hide and Quit names. Verify that Electron waits for the entry before ready and that native defaults and the Keychain service stay private using only synthetic instrumentation. Hold launch on a personal account until verified.
2. Verify a cold start, local resources, actual workspace and investment views, catalog search and picker selection with a reproducible viewport. Confirm the structured session host opens the local journal. Check for unexpected network requests, credential prompts, helper launches, sockets and writes outside the isolated profile.
3. Quit completely, check for child cleanup and lock release, reopen the same test profile and confirm persistence. Repeat cold-start checks in fresh state. Confirm Finder opens the staged bundle with the checkout unavailable. Record any failures before authorizing wider use.
