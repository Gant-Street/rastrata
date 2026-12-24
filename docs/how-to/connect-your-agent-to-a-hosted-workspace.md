# Connect your agent on app.rastrata.com

Connect Claude, ChatGPT, Claude Code, Codex, opencode, or any agent that speaks MCP or runs shell commands to your Rastrata Cloud books in under two minutes. Rastrata hosts no model and sells no credits; your agent works with the permissions you choose, in the businesses you choose, and can be disconnected at any time.

## Connect Claude, ChatGPT, or Claude Code (MCP)

Install Rastrata directly from the official directory, or paste the connector address (`https://app.rastrata.com/mcp`, also shown under **Settings → Agents → Claude or ChatGPT**):

- **Claude (web, desktop, or phone):** Install from the [Claude Connectors Directory](https://claude.ai/directory/connectors/rastrata) and select **Connect**. You can also add it manually under **Settings → Connectors** (or **Customize → Connectors**) → **Add custom connector** with `https://app.rastrata.com/mcp`.
- **ChatGPT and Codex:** Install from the [ChatGPT Plugins Directory](https://chatgpt.com/plugins/plugin_asdk_app_6b1a31c27af4819198f45edf5dd7307d) and select **Connect**. On plans with custom MCP apps, you can also add `https://app.rastrata.com/mcp` manually under **Settings → Apps & Connectors → Advanced settings → Developer mode → Create app**.
- **Claude Code:** Run:

```sh
claude mcp add --transport http rastrata https://app.rastrata.com/mcp
```

Your browser opens Rastrata. Sign in if asked, tick the businesses it may work in (or create your first business right on the approval screen), choose an access level, and select **Allow**, then return to your agent and ask it to review your books.

The connection appears under **Settings → Agents → Connected** under the application's name (**Claude**, **ChatGPT**, or **Claude Code**), stays connected while you use it (it ends after a year unused), and can be disconnected there at any time.

One connection covers every business you tick, and your agent says which one it is working in. Each business lists the connection in its own settings, and disconnecting it there stops it in that business only. To add a business later, disconnect Rastrata in the application, connect it again, and tick them all. ChatGPT connects to one business at a time for now.

Rastrata's MCP server is published in the [Claude Connectors Directory](https://claude.ai/directory/connectors/rastrata), the [ChatGPT Plugins Directory](https://chatgpt.com/plugins/plugin_asdk_app_6b1a31c27af4819198f45edf5dd7307d), the [Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=rastrata) (`com.rastrata/rastrata`), and on Glama ([remote connector](https://glama.ai/mcp/connectors/com.rastrata.app/rastrata) and [open-source server](https://glama.ai/mcp/servers/Gant-Street/rastrata)).

## Connect an agent (CLI)

### 1. Install the `rastrata` CLI

Run the one-line installer (see [rastrata.com/install](https://rastrata.com/install/) for direct downloads and SHA-256 checksums):

**macOS and Linux:**

```sh
curl -fsSL https://rastrata.com/install.sh | sh
```

**Windows (PowerShell):**

```powershell
irm https://rastrata.com/install.ps1 | iex
```

Both installers verify the SHA-256 checksum, install `rastrata` into your user folder (`~/.local/bin` on macOS/Linux, `%LOCALAPPDATA%\Rastrata\bin` on Windows), need no administrator password, and start no background services. To upgrade later, run `rastrata update`. Run `rastrata doctor` any time to check your install, credentials, and connection.

### 2. Sign in and connect your business

Run `rastrata login` inside the folder where your agent works:

```sh
rastrata login
```

Your browser opens Rastrata. Sign in if asked, pick a business, and choose one of three access levels:

- **Auto**, full access (the default for owners and admins): sets up, imports, posts, corrects, reconciles, and closes periods. Every change is logged under the agent's name in **Reports → Activity**.
- **Prepare, for my approval** *(default for members and accountants)*: reads and drafts entries; nothing posts until you accept it.
- **Read only**: reads balances, transactions, and reports without changing anything.

In every mode, agents can never connect other agents, invite members, change billing, or delete a business. Once approved, `rastrata` stores a 90-day scoped credential privately on your machine (never in your repo). To add agent instructions for Claude Code, Codex, and opencode inside a project folder, pass `--agent all` or run `rastrata agent init`. Pass `--name "Claude Code on my laptop"` to label the connection.

> **Headless or SSH session?** Open **Settings → Agents**, choose **Connect a terminal agent**, then **Get a connect code**, and run the command it shows, such as `rastrata connect R7K2-9QDM-4XHT`. The code works once, for ten minutes.

## Working across multiple businesses

> **Tip:** Connect each business with `--alias` so one terminal and agent session can run bookkeeping across every business you own.

```sh
rastrata login --alias acme-llc
rastrata workspaces
rastrata --workspace acme-llc reports profit-loss
rastrata disconnect acme-llc
```

## Disconnect or use an environment token

Open **Settings → Agents** and click **Disconnect** beside any agent to revoke its access immediately. Its posted history stays intact.

For CI or headless scripts without a project folder, set `RASTRATA_TOKEN` and `RASTRATA_API_URL=https://app.rastrata.com`, then run `rastrata agent status` to verify.
