# 3Spine — public web interface and CI runner

**Website:** https://vladleopold.github.io/3Spine/

This public repository contains the released frontend:
- `index.html` — the static browser interface;
- `app.js` — browser-side PSD preview and requests to separate API services;
- `.nojekyll` — a static-site marker.

The website is served by the public personal GitHub Pages repository `vladleopold/vladleopold.github.io`, at `/3Spine/`.

## Public GitHub Actions runner

This repository also hosts the public runner workflow for the licensed Spine-Link cloud acceptance test. It uses standard ephemeral `ubuntu-24.04` GitHub-hosted runners in this **public** repository.

The workflow:
- reads the selected pull request's exact HEAD SHA from the private `vladleopold/3Spine-core` repository;
- checks out that SHA into the temporary runner using a read-only `SOURCE_REPO_TOKEN`;
- runs the private repository's existing unit tests and licensed Spine-Link browser E2E;
- uploads only the diagnostic log, never the private checkout or project source.

The private source is not copied into this repository's Git history. Checkout credentials are not persisted on the runner, and the token is never written to logs or artifacts.

### Required repository secret

Configure `SOURCE_REPO_TOKEN` in this public repository as a fine-grained token with access to **only** `vladleopold/3Spine-core` and:
- Contents: Read-only
- Pull requests: Read-only

Set it using GitHub CLI:

```bash
gh secret set SOURCE_REPO_TOKEN --repo vladleopold/3Spine
```

Do not put the token in a file, workflow input, commit, or artifact.

## Private components remain private

**Not included:** the proprietary 3Spine engine, backend, licensed Spine Editor, source assets, private development repository history, or CI credentials. Those remain private.

Browser requests are handled by separately hosted services. Publishing the interface and the runner orchestration does not publish the engine or make the complete processing pipeline publicly auditable.
