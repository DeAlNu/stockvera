# Security Policy

## Supported Versions

Security fixes are applied to the active `main` branch and the live portfolio deployment at `https://stockvera.dealnu.web.id`.

| Version / Branch | Supported |
| :--- | :---: |
| `main` (production deployment) | Yes |
| Earlier commits / tags | No |

## Reporting a Vulnerability

Please do not open public GitHub issues for suspected security vulnerabilities.

Preferred reporting channels (aligned with [`/.well-known/security.txt`](https://stockvera.dealnu.web.id/.well-known/security.txt)):

1. **GitHub Private Vulnerability Reporting (Security Advisories)** on `DeAlNu/stockvera` (preferred).
2. **Author contact page:** [https://dealnu.web.id/](https://dealnu.web.id/).

When submitting a report, please include:

- The affected endpoint, module, or file path.
- Clear step-by-step reproduction instructions or a minimal proof of concept.
- Potential impact (data exposure, privilege escalation, integrity bypass, or availability).

You can expect an initial acknowledgment within 5 business days and follow-up once the issue is verified and triaged.

## Scope & Known Intentional Behavior

- **Public Demo Workspace (`demo-mart`):** The live deployment intentionally provides passwordless one-click role switching via `POST /v1/demo/session` for portfolio evaluation on the **DemoMart Nusantara** workspace (`tenants.is_demo = TRUE`). Access to demo accounts is by design and is not a vulnerability.
- **Out of Scope:** Automated denial-of-service (DoS), stress testing, or high-volume brute-force scans against the live VPS (`stockvera.dealnu.web.id`) are out of scope. Please use local Docker instances for load testing (`tests/load/pos_wms_k6.js`).
- **Co-hosted Infrastructure:** Other subdomains on the parent domain are outside Stockvera's scope and must not be tested.

For architecture and threat-model details, see [docs/TECHNICAL.md](./docs/TECHNICAL.md).
