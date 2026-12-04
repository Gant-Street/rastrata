# Connect your agent on app.rastrata.com

Connect Claude, ChatGPT, Claude Code, Codex, opencode, or any agent that speaks MCP or runs shell commands to your Rastrata Cloud books in under two minutes. Rastrata hosts no model and sells no credits; your agent works with the permissions you choose, bound to one business, and can be disconnected at any time.

## Connect Claude, ChatGPT, or Claude Code (MCP)

To connect without installing the CLI, use the remote MCP server URL shown under **Settings → Agents → MCP server**:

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

## Connect a coding agent (CLI)

### 1. Install the `rastrata` CLI

Download the CLI for macOS or Linux from [rastrata.com/install](https://rastrata.com/install/), verify its checksum, and run the installer:

```sh
shasum -a 256 -c rastrata-cli-VERSION-OS-ARCH.tar.gz.sha256
tar -xzf rastrata-cli-VERSION-OS-ARCH.tar.gz
cd rastrata-cli-VERSION-OS-ARCH
./install.sh
rastrata version
```

The installer places `rastrata` in `~/.local/bin` and starts no background services.

### 2. Choose an access level

Sign in at [app.rastrata.com](https://app.rastrata.com/), open **Settings → Agents**, select **Connect CLI**, and pick one of three access levels:

- **Auto (full access)** *(default for owners and admins)*: sets up, imports, posts, corrects, reconciles, and closes periods. Every change is logged under the agent's name in **Reports → Activity**.
- **Prepare, for my approval** *(default for members and accountants)*: reads and drafts entries; nothing posts until you accept it.
- **Read only**: reads balances, transactions, and reports without changing anything.

In every mode, agents can never connect other agents, invite members, change billing, or delete a business.

### 3. Run the connect command

Select **Get command**, copy the one-time code, and run it inside the folder where your agent works:

```sh
rastrata connect R7K2-9QDM-4XHT
```

The command exchanges the 10-minute code for a 90-day scoped credential stored privately on your machine (never in your repo) and installs Rastrata's agent instructions for Claude Code, Codex, and opencode. Pass `--name "Claude Code on my laptop"` to label the connection.

## Working across multiple businesses

> **Tip:** Connect each business with `--alias` so one terminal and agent session can run bookkeeping across every business you own.

```sh
rastrata connect CODE --alias acme-llc
rastrata workspaces
rastrata --workspace acme-llc reports profit-loss
rastrata disconnect acme-llc
```

## Disconnect or use an environment token

Open **Settings → Agents** and click **Disconnect** beside any agent to revoke its access immediately. Its posted history stays intact.

For CI or headless scripts without a project folder, set `RASTRATA_TOKEN` and `RASTRATA_API_URL=https://app.rastrata.com`, then run `rastrata agent status` to verify.
