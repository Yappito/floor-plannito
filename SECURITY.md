# Security policy

## Supported versions

Floor Plannito currently supports only the latest released version from this repository. Older builds and locally modified deployments may not receive fixes.

| Version | Supported |
| --- | --- |
| Current release | Yes |
| Older releases | No |

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability. Use the repository host's private security-advisory feature when available, or contact the maintainer through an established private repository channel. Include affected version/commit, reproduction steps, impact, and any suggested mitigation. Do not include real users' project files or other sensitive data. The maintainer can then coordinate validation and disclosure; no response-time or bounty commitment is implied.

## Threat model

The application has no backend, authentication, cloud storage, telemetry, or server-side project persistence. Project documents, the optional local profile, and imported assets live in IndexedDB under the deployment origin. Local processing prevents normal uploads, but it does not make data encrypted or inaccessible to same-origin code, privileged browser extensions, malware, people with access to the operating-system/browser profile, or recipients of an exported archive.

Clearing/evicting site data, losing the browser profile/device, or changing deployment origin can remove access to local projects. Users must keep portable `.floorplannito` backups. Archives include integrity hashes but are neither encrypted nor signed. Imported local files remain untrusted input and are subject to documented type, size, pixel, page, archive, path, and schema validation limits.

The production Nginx configuration supplies defense-in-depth response headers. They do not apply to Vite development mode and are not a substitute for HTTPS, browser updates, dependency maintenance, or origin isolation.

## Deployment responsibilities

Operators are responsible for:

- serving the app over HTTPS on a dedicated, stable origin and preserving the supplied security headers;
- restricting public traffic to the intended endpoint and keeping `/healthz` suitable for local/infrastructure probes;
- updating application dependencies and rebuilding after security fixes;
- regularly refreshing and reviewing the digest-pinned Node and Nginx base images;
- testing the final reverse-proxy response, CSP, static asset loading, and browser workflows after changes; and
- communicating origin changes and backup requirements before migrations.

The container is stateless. Do not add a database or volume expecting it to contain visitor projects; those remain in each visitor's browser.
