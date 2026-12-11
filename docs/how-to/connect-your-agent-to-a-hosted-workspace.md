# Connect your agent on app.rastrata.com

Connect Claude, ChatGPT, Claude Code, Codex, opencode, or any agent that speaks MCP or runs shell commands to your Rastrata Cloud books in under two minutes. Rastrata hosts no model and sells no credits; your agent works with the permissions you choose, bound to one business, and can be disconnected at any time.

## Connect Claude, ChatGPT, or Claude Code (MCP)

To connect without installing the CLI, use the connector address shown under **Settings → Agents → Claude or ChatGPT**:

```
https://app.rastrata.com/mcp
```

- **Claude (web, desktop, or phone):** Open **Settings → Connectors** (or **Customize → Connectors**), choose **Add custom connector**, paste `https://app.rastrata.com/mcp`, and select **Connect**.
- **ChatGPT (plans with custom MCP apps):** Open **Settings → Apps & Connectors → Advanced settings**, turn on **Developer mode**, choose **Create app**, paste `https://app.rastrata.com/mcp`, and select **Create**.
- **Claude Code:** Run:

```sh
claude mcp add --transport http rastrata https://app.rastrata.com/mcp
```

Your browser opens Rastrata. Sign in if asked, pick the business (if you belong to more than one), choose an access level, and select **Allow**, then return to your agent and ask it to review your books.

The connection appears under **Settings → Agents → Connected** under the application's name (**Claude**, **ChatGPT**, or **Claude Code**), expires in 90 days, and can be disconnected there at any time. Each connection is bound to one business; to work in a second business, add another connector and choose that business on the approval screen.

Rastrata's MCP server is listed in the [Official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=rastrata) (`com.rastrata/rastrata`) and on Glama ([remote connector](https://glama.ai/mcp/connectors/com.rastrata.app/rastrata) and [open-source server](https://glama.ai/mcp/servers/Gant-Street/rastrata)).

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
