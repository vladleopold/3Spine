# Private core GitHub Actions catalogue

The authoritative workflow implementations remain in the private repository:

- **Run history and manual dispatch:** https://github.com/vladleopold/3Spine-core/actions
- **Workflow source files:** https://github.com/vladleopold/3Spine-core/tree/main/.github/workflows
- **Private core repository:** https://github.com/vladleopold/3Spine-core

## Transfer boundary

The private core currently contains **27 root-level GitHub workflow files**. They are catalogued here so this public repository has one discoverable entry point, but they are **not copied as executable workflows**.

This is intentional. The set includes workflows that can archive or delete branches, change Pages settings, migrate or rename repositories, publish source to other repositories, deploy Cloudflare Workers, rotate credentials, and access private/licensed assets. Copying them unchanged into a public repository would change their execution context and could run operations against the wrong repository. Some workflows also expect private repository secrets and source paths that do not exist here.

The public repository therefore keeps its own secretless frontend and Spine-Link acceptance workflows. The private core remains the execution authority for privileged operations. No secret values, private source files, licensed editor binaries, or private artifacts belong in this public catalogue.

## Complete workflow inventory

| Private core workflow | Operational area |
|---|---|
| `archive-3spine-branches-and-audit.yml` | Branch archive and consolidation audit |
| `check-site-migration-permissions.yml` | Private/public repository permission preflight |
| `configure-public-pages-mode.yml` | Pages configuration and deployment dispatch |
| `consolidate-redundant-branches.yml` | Branch cleanup and archival |
| `credential-readiness-preflight.yml` | Boolean-only private credential readiness |
| `deploy-2spine-private-archive.yml` | Private archive Worker deployment and credential setup |
| `deploy-worker.yml` | Cloudflare broker Worker deployment |
| `diagnose-studio-plan.yml` | Production Studio planner diagnostic |
| `download-assets.yml` | Game asset capture and extraction |
| `enable-public-source-pages.yml` | Public staging Pages configuration |
| `migrate-3spine-public.yml` | Historical private/public repository split |
| `migrate-safe-spine-pages.yml` | Historical private archive and public Pages migration |
| `pages.yml` | Deliberately disabled private Pages workflow |
| `probe-capture.yml` | Capture and KTX tooling probe |
| `probe-d4mmri-ai-preview.yml` | AI preview canary |
| `probe-glm-canary-2spine.yml` | 2Spine planner schema canary |
| `probe-production-studio-plan-2spine.yml` | Production planner and ZIP acceptance probe |
| `probe-production-studio-source-matrix.yml` | Production source-layer matrix probe |
| `prune-actions-artifacts.yml` | Actions artifact retention cleanup |
| `publish-isolated-web-source.yml` | Allowlisted public web-source publishing |
| `recover-yanshi-spine-export.yml` | Spine export recovery workflow |
| `repair-mvgu41je.yml` | Targeted project repair workflow |
| `repoint-private-2spine-ci.yml` | Private CI reference maintenance |
| `restore-personal-pages.yml` | Personal Pages restoration |
| `restore-private-3spine.yml` | Private repository restoration |
| `selected-native-frame-sha256.yml` | Native-frame integrity verification |
| `sync-public-pages.yml` | Allowlisted public Pages synchronization |

## How the repositories are linked

- Public frontend and secretless acceptance runner: https://github.com/vladleopold/3Spine
- Private engine, privileged workflows, and operational run history: https://github.com/vladleopold/3Spine-core/actions

The public repository does not attempt to trigger private workflows with its own `GITHUB_TOKEN`: that token is scoped to this repository and is not a cross-repository credential. A future executable bridge must use an explicitly authorized GitHub App or another narrowly scoped credential, with the private workflow validating its caller and inputs. Until that trust boundary exists, the direct Actions link is the safe integration.
