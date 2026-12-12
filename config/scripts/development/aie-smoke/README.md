# AIE guest smoke

This dev-only fixture is separate from the product build. Leave all launch, registration, update and hosted-service switches off. The fixture exercises Electron readiness without a window, two locks, a profile-local metadata reader, duplicate refusal and restart. It never starts the operational CLI, a server or the desktop service graph.

Native use requires separate approval after isolation review. Use only a disposable offline macOS VM with an isolated display, no network interface, no host mounts, no credential forwarding and no personal accounts. The guest image and its supervisor are the trust boundary. The additional Seatbelt profile cannot establish VM isolation. Do not run on a developer account.

Prepare a fresh non-root guest account whose native home is `/private/tmp/loupist-aie-smoke`. The directory must be absent. The parent creates it exclusively and never removes or reuses an existing tree. Discard the VM after each run.

The verified read-only image must supply root-owned, non-group-writable tools and files under `/opt/loupist-aie-smoke` with canonical paths. Stage an approved Node executable as `node`, a dev `Electron.app`, `guest.sb`, executable `launch.sh`, and individual CommonJS bundles for `parent.ts`, `desktop.ts` and `cli.ts` named `parent.cjs`, `desktop.cjs` and `cli.cjs`. Bundle each separately for Node with only builtins and Electron external. Verify the image, binaries and bundles outside the guest before boot.

The guest supervisor starts the absolute `launch.sh` with no arguments, only `ORCA_BACKGROUND_LAUNCH=1` in the environment and no inherited descriptors beyond standard streams. It must never retry with weaker permissions. Missing tools, an unexpected environment, a different native home or a failed sandbox probe are launch failures. The guest profile, native child environment and launch behavior still need verification on the target VM.
