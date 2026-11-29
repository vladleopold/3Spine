# 3Spine — public web interface and secretless CI runner

**Website:** https://vladleopold.github.io/3Spine/

This public repository contains the released frontend:
- `index.html` — the static browser interface;
- `app.js` — browser-side PSD preview and requests to separate API services;
- `.nojekyll` — a static-site marker.

The website is served by the public personal GitHub Pages repository `vladleopold/vladleopold.github.io`, at `/3Spine/`.

## Public GitHub Actions runner

This repository hosts the Spine-Link live acceptance harness on standard ephemeral `ubuntu-24.04` GitHub-hosted runners in this **public** repository.

The runner is self-contained:
- the E2E harness is stored in this public repository;
- Playwright is pinned in `package.json` and `package-lock.json`;
- the official Spine 4.3 Spineboy fixture and its `license.txt` are fetched from the public EsotericSoftware runtime repository at job time;
- the workflow tests the live Spine-Link API, licensed conversion, published JSON/atlas/textures, unchanged source bytes, and real Chromium WebGL playback on desktop and mobile;
- the temporary test project is deleted by the harness, and only the diagnostic log is uploaded.

**No personal access token, cross-repository credential, Actions secret, private-source checkout, or self-hosted runner is needed.**

Pull-request runs execute only the non-mutating workflow contract tests. Runs on `main`, hourly schedule, or manual dispatch execute the live cloud conversion and browser acceptance.

## Private core Actions

The privileged workflow catalogue and run history are maintained in the private [3Spine-core Actions](https://github.com/vladleopold/3Spine-core/actions) repository. See [the complete 27-workflow inventory and public/private execution boundary](docs/CORE-ACTIONS.md).

These workflows are not duplicated into this public repository: several perform repository migrations, branch deletion, Pages changes, Cloudflare deployments, credential rotation, or private/licensed asset operations. The public repository remains a secretless frontend and acceptance runner; privileged execution stays in the private core.

### Scope

This secretless workflow validates the **currently deployed Spine-Link service and licensed conversion path**. It does not check out or test arbitrary unmerged source changes from `3Spine-core`. That repository's source, backend, licensed editor, and development history remain private.

## Private components remain private

**Not included:** the proprietary 3Spine engine, backend, licensed Spine Editor, source assets, private development repository history, or CI credentials. Those remain private.

Browser requests are handled by separately hosted services. Publishing the interface and the acceptance harness does not publish the engine or make the complete processing pipeline publicly auditable.
