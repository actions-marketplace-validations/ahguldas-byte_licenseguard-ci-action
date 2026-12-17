# LicenseGuard CI — PR Copyleft & License Compliance Blocker

Catch accidental **`GPL`**, **`AGPL`**, **`SSPL`**, **`BUSL`**, and restrictive transitive dependencies in Pull Requests in **under 1 second** — with **zero external dependencies** and zero data leaving your runner.

## Quick Start

```yaml
name: License Compliance
on: [pull_request]

jobs:
  license-guard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ahguldas-byte/licenseguard-ci-action@v1.0.1
        with:
          deny_licenses: 'GPL,AGPL,SSPL,BUSL,CPAL'
          github_token: ${{ secrets.GITHUB_TOKEN }}
```

## Features
- **Instant Transitive Scan:** Inspects `package-lock.json`, `node_modules`, and `pyproject.toml` with zero npm install overhead.
- **Smart Dual-License Handling:** Automatically allows `(MIT OR GPL-3.0)` while blocking strict `GPL-3.0-only`, `AGPL-3.0`, and `SSPL-1.0`.
- **Clean PR Summary Comment & Annotations:** Flags violating packages inline on Pull Requests.
- **Optional Team Pro ($19/mo):** Custom package allowlists (`allow_packages`) and SPDX-style JSON SBOM inventory output (`sbom_file`) for private repositories.
