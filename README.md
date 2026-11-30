# 3Spine — public web interface and secretless CI runner

**Website:** https://vladleopold.github.io/3Spine/

This public repository contains the released frontend:
- `index.html` — the static browser interface;
- `app.js` — browser-side PSD preview and requests to separate API services;
- `.nojekyll` — a static-site marker.

The website is served by the public personal GitHub Pages repository `vladleopold/vladleopold.github.io`, at `/3Spine/`.

## Repository boundaries and linked workflows

This repository is the **public frontend and secretless live-service acceptance runner**. The [private 3Spine core repository](https://github.com/vladleopold/3Spine-core) remains the home for the backend, licensed Editor integration, private project assets, and credential-bearing infrastructure workflows.

Public workflows maintained here:
- [Frontend smoke CI](https://github.com/vladleopold/3Spine/actions/workflows/frontend-smoke.yml) — checks browser entrypoints, JavaScript syntax, and the public runner contract.
- [Spine-Link licensed cloud E2E](https://github.com/vladleopold/3Spine/actions/workflows/spine-link-licensed-e2e.yml) — validates the deployed conversion service and real Chromium playback without checking out the private core.
- [Studio planner diagnostic](https://github.com/vladleopold/3Spine/actions/workflows/diagnose-studio-plan.yml) — sends only synthetic two-layer input to the public planner and ZIP builder and verifies the returned package.

The workflow boundary is intentional: workflows that require Cloudflare credentials, private GitHub tokens, the Spine Editor license/installer, private source checkout, a private runner, or writes to private project storage stay in `3Spine-core` or their dedicated private execution repositories. They are **not copied wholesale** into this public repository. The public runner never checks out the private core.

## Public GitHub Actions runner

This repository hosts the Spine-Link live acceptance harness on standard ephemeral `ubuntu-24.04` GitHub-hosted runners in this **public** repository.

The runner is self-contained:
- the E2E harness is stored in this public repository;
- Playwright is pinned in `package.json` and `package-lock.json`;
- the official Spine 4.3 Spineboy fixture and its `license.txt` are fetched from the public EsotericSoftware runtime repository at job time;
- the workflow tests the live Spine-Link API, licensed conversion, published JSON/atlas/textures, unchanged source bytes, and real Chromium WebGL playback on desktop and mobile;
- the temporary test project is deleted by the harness, and only the diagnostic log is uploaded.

**No personal access token, cross-repository credential, Actions secret, private-source checkout, or self-hosted runner is needed by the public E2E workflow.**

Pull-request runs execute only the non-mutating workflow contract tests. Runs on `main`, hourly schedule, or manual dispatch execute the live cloud conversion and browser acceptance.

## Private core Actions

The privileged workflow catalogue and run history are maintained in the private [3Spine-core Actions](https://github.com/vladleopold/3Spine-core/actions) repository. See [the complete 27-workflow inventory and public/private execution boundary](docs/CORE-ACTIONS.md).

These workflows are not duplicated into this public repository: several perform repository migrations, branch deletion, Pages changes, Cloudflare deployments, credential rotation, or private/licensed asset operations. The public repository remains a secretless frontend and acceptance runner; privileged execution stays in the private core.

### Scope

The secretless E2E workflow validates the **currently deployed Spine-Link service and licensed conversion path**. The Studio diagnostic uses synthetic source layers only. Neither workflow checks out or tests arbitrary unmerged source changes from `3Spine-core`. That repository's source, backend, licensed editor, and project assets remain private.

## Private components remain private

**Not included:** the proprietary 3Spine engine, backend, licensed Spine Editor, source assets, private development repository history, or CI credentials. Those remain private in [vladleopold/3Spine-core](https://github.com/vladleopold/3Spine-core).

Browser requests are handled by separately hosted services. Publishing the interface and the acceptance harness does not publish the engine or make the complete processing pipeline publicly auditable.
