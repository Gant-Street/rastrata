<p align="center">
  <a href="https://rastrata.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="packages/ui/brand/rastrata-wordmark-white.svg" />
      <source media="(prefers-color-scheme: light)" srcset="packages/ui/brand/rastrata-wordmark.svg" />
      <img src="packages/ui/brand/rastrata-wordmark.svg" width="240" alt="Rastrata" />
    </picture>
  </a>
</p>

<h3 align="center">Open-source accounting your own AI agent runs.</h3>

<p align="center">
  The open-source alternative to QuickBooks and Xero. Keep your books in one SQLite file.<br />
  Connect Claude Code, Codex, or ChatGPT with no AI markup. Lean 4 proofs guard the math.
</p>

<p align="center">
  <a href="https://rastrata.com">Website</a>
  |
  <a href="https://app.rastrata.com">Rastrata Cloud</a>
  |
  <a href="https://rastrata.com/help/self-hosting/">Self-host</a>
  |
  <a href="https://rastrata.com/agents/">Connect an agent</a>
  |
  <a href="https://marketplace.stripe.com/apps/rastrata">Stripe App</a>
  |
  <a href="https://rastrata.com/help/">Docs</a>
</p>

<p align="center">
  <a href="https://rastrata.com/video/claude-code-97a99b9a.mp4">
    <img src="docs/media/claude-code.webp" width="100%" alt="Claude Code drafting 37 accounting entries in Rastrata and flagging 2 lines for review" />
  </a>
</p>

<p align="center">
  <em>Claude Code drafted 37 entries for Willow Lane Studio and flagged the 2 lines that need a human answer. <a href="https://rastrata.com/video/claude-code-97a99b9a.mp4">Watch the 45-second video.</a></em>
</p>

---

## Why Rastrata

You pay for QuickBooks or Xero, and you still spend hours sorting transactions. Or you pay an AI bookkeeping startup a markup on tokens to lock your books in their cloud.

Rastrata flips both. Bring the AI agent you pay for. Your agent imports statements, sorts lines, writes rules, and drafts entries. You answer the two hard questions and close the month at `$0.00`.

### Stripe payouts, split right

<p align="center">
  <img src="docs/media/stripe-payout.png" width="540" alt="One Stripe payout split into sales, sales tax, refunds, and Stripe fees balancing to $103.65" />
</p>

One lump-sum Stripe payout splits into sales, sales tax, refunds, disputes, and Stripe fees. Sales, tax, refunds, and Stripe fees balance to `$103.65`.

### Clean books. Clear agent limits.

<p align="center">
  <img src="docs/media/home.png" width="100%" alt="Rastrata Today screen showing cash on hand, money in, money out, net profit, and items to review" />
</p>

<p align="center">
  <img src="docs/media/agents.png" width="100%" alt="Rastrata Agents settings showing Auto, Prepare, and Read only access levels" />
</p>

Choose what your agent can do: full access, prepare for approval, or read only. Every change stays in the audit log, and you can revoke any token in one click.

---

## Quick start

### 1. Self-host with Docker ($0 forever)

Run the web app, API, SQLite file, backups, and CLI in one container using [`docker-compose.yml`](docker-compose.yml):

```sh
export RASTRATA_PASSWORD="$(openssl rand -base64 18)"
docker compose up -d
```

Open `http://localhost:7278` and sign in with your password. Set `RASTRATA_PUBLIC_ORIGIN=https://books.example.com` behind a reverse proxy or custom domain. See the [self-hosting guide](https://rastrata.com/help/self-hosting/) for Docker Secrets, Railway, and backups.

### 2. Connect your AI agent (CLI or MCP)

Install the MIT CLI on macOS or Linux:

```sh
curl -fsSL https://rastrata.com/install.sh | sh
rastrata login
```

On Windows (PowerShell):

```powershell
irm https://rastrata.com/install.ps1 | iex
rastrata login
```

Connect Claude or ChatGPT to Rastrata Cloud over remote MCP at `https://app.rastrata.com/mcp`, or start a zero-auth local SQLite book over stdio MCP in Claude Desktop, Cursor, or Docker Desktop:

```sh
docker run --rm -i \
  -v rastrata-data:/data \
  ghcr.io/gant-street/rastrata-mcp:latest
```

Pass `-e RASTRATA_TOKEN="rst_..."` to connect the same container to Rastrata Cloud (`https://app.rastrata.com`) or a self-hosted server (`-e RASTRATA_API_URL="https://books.example.com"`).

### 3. Self-hosted vs. Rastrata Cloud

Do not want to manage servers or upload bank CSVs? Try [Rastrata Cloud](https://rastrata.com) free for 30 days (`$19/month` after). Export your books anytime to self-host.

| Capability | Self-hosted ($0) | Rastrata Cloud ($19/mo) | QuickBooks / Xero |
| --- | --- | --- | --- |
| Double-entry engine, web app, and Lean 4 proofs | Included | Included | Proprietary |
| SQLite file and open CSV / JSONL export | Included | Included | Export limits |
| Bring your own AI agent (CLI & MCP, no AI markup) | Included | Included | Locked in |
| Live US bank feeds (daily sync) | Manual / SimpleFIN / plugins | Included | Included |
| One-click Stripe payout sync ([Stripe App](https://marketplace.stripe.com/apps/rastrata)) | CLI / API key / plugins | Included | Paid add-ons |
| Remote MCP (`https://app.rastrata.com/mcp`) | Self-managed HTTPS | Included | None |
| Managed daily backups & unlimited team / CPA seats | Self-managed | Included | Per-seat fees |

---

## Why Lean 4

AI agents make mistakes. Rastrata keeps your books safe in the engine, not in a prompt. Lean 4 proofs in [`proofs/`](proofs/) check the accounting rules, and our build tests the code against them:

- Every journal entry balances to `$0.00`.
- Posted entries never change. Fixes post a reversal tied to the original entry.
- Closed months stay locked.
- Reconciliations close only when the difference equals `$0.00`.

---

<details>
<summary><strong>Local development & repository layout</strong></summary>

### Run from source

`.bun-version` and `.go-version` pin the tool versions.

```sh
bun install --frozen-lockfile
bun run dev:api                                        # http://127.0.0.1:4010
RASTRATA_API_URL=http://127.0.0.1:4010 bun run dev:web # http://127.0.0.1:4000
```

Build the Go CLI and TUI:

```sh
bun run --cwd apps/terminal build
apps/terminal/dist/rastrata tui
```

Build the single-executable package (`rastrata-service` + `rastrata` + `install.sh`):

```sh
bun run package
```

Verify:

```sh
bun run gate
bun run typecheck
bun run lint
bun run format:check
bun run test
```

### Repository layout

| Path | License | Purpose |
| --- | --- | --- |
| `packages/kernel/` | AGPL-3.0 | Double-entry accounting kernel (100% test coverage) |
| `packages/ledger/` | AGPL-3.0 | Durable book storage and replay |
| `packages/application/` | AGPL-3.0 | Bookkeeping workflows, ingestion, rules, reconciliation, tax, and reports |
| `packages/booklog/` | AGPL-3.0 | Hash-chained book log and snapshotting |
| `packages/plugin-sdk/` | MIT | Zero-dependency SDK, runner, and test harness for ingestion plugins |
| `packages/plugin-stripe/` | MIT | Official Stripe payout, evidence, and bank-clearing plugin |
| `packages/plugin-ramp/` | MIT | Official Ramp corporate card, pending authorizations, and OCR receipt plugin |
| `packages/mcp-tools/` | MIT | Shared MCP tool schemas and handlers for local and remote agent connectors |
| `packages/telemetry/` | AGPL-3.0 | Static OpenTelemetry metric and span catalog |
| `packages/ui/` | AGPL-3.0 | SolidJS and Ark UI ledger design system |
| `apps/api/` | AGPL-3.0 | Application HTTP server and single-file `rastrata-service` binary |
| `apps/web/` | AGPL-3.0 | Web application (SolidJS) |
| `apps/terminal/` | MIT | Go CLI and TUI (`rastrata`) |
| `apps/mcp/` | MIT | Model Context Protocol (MCP) server (HTTP and stdio) |
| `plugins/rastrata/` | MIT | Agent plugin manifest and bookkeeping skills |
| `proofs/` | AGPL-3.0 | Lean 4 proofs of the accounting kernel |
| `docs/` | AGPL-3.0 | Tutorials, how-to guides, and architecture explanations |

</details>

---

## Licensing and contributing

- **Core engine, service, web app, and proofs:** [GNU AGPLv3](LICENSE)
- **CLI, MCP server, and plugin SDK:** [MIT](LICENSE-MIT)
- **Trademarks:** [TRADEMARK.md](TRADEMARK.md)
- **Security:** [SECURITY.md](SECURITY.md)
- **Contributing and CLA:** [CONTRIBUTING.md](CONTRIBUTING.md)

Like what we are building? Star this repo to follow releases.
