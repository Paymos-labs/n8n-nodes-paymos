# Changelog

All notable changes to `n8n-nodes-paymos` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.1] - 2026-12-30

- fix(plugins,sdks): harden webhook env parity, retry storms, SSRF, redirects & release scripts (Waves 3-10)

## [0.3.0] - 2026-12-27

- feat(merchant-api): add discovery, rates, payout estimate/controls, project payment window, SDK/MCP/docs/Elsa parity

## [0.2.4] - 2026-11-27

- fix(n8n): remove undocumented codex subcategories and upgrade @n8n/node-cli to 0.25.0
- docs(n8n-nodes-paymos): fix relative ../LICENSE link in docs/README.*.md
- docs(plugins): add 6-language READMEs (EN/zh-CN/ru/es/de/tr) and YouTube walkthrough previews across all 25 Paymos-labs repos
- chore(mcp,n8n): add marketplace PNG logos, Dockerfile, Glama badge/config, MCP Registry CI job, and GEO FAQs

## [0.2.3] - 2026-11-23

- fix(tests,blazor,n8n): resolve all failing Fast suite, architecture guard, and MoneyFormat notification tests

## [0.2.2] - 2026-11-23

- fix(n8n): align PaymosApi.authenticate wire URL with canonical HMAC query and polish RU docs tone

## [0.2.1] - 2026-11-23

- fix(n8n): pass n8n Creator Portal automated review checks

## [0.2.0] - 2026-11-23

- feat(n8n): switch publish.yml to OIDC Trusted Publisher (npm publish --access public --provenance)

## [0.1.0] - 2026-11-23

### Added

- `PaymosApi` credential (`paymosApi`) with Payment API key validation (`pk_live_` / `pk_test_`, rejecting `rk_` payout keys), optional `whsec_` webhook secret, HMAC-SHA256 request signing on built-in `node:crypto`, and programmatic `paymosApiTest` (`GET /v1/invoices?limit=1`).
- `Paymos` action node with `usableAsTool: true` for n8n AI Agent workflows and 18 operations across 4 resources:
  - **Invoice**: Create, Get, Get Many (cursor pagination), Confirm Payment, Cancel, Simulate Sandbox Payment.
  - **Payment Channel**: Create, Get, Get Many (cursor pagination), Block, Unblock, Simulate Sandbox Deposit.
  - **Payment Channel Deposit**: Get, Get Many (single-page cursor feed polling returning `{ items, next_cursor, blocked? }`).
  - **Refund**: Create (`full` or `overpayment`), Get, Get Many (cursor pagination), Simulate Sandbox Refund.
- `Paymos Trigger` webhook node covering all 18 canonical Paymos webhook events plus wildcard (`*`), raw-body `X-Webhook-Signature` verification with multi-`v1=` rotation support and 300-second timestamp tolerance.
- Zero runtime npm dependencies (`"dependencies": {}`), `@n8n/node-cli` compliance, SDK conformance vectors, and GitHub Actions npm `--provenance` release workflow.
