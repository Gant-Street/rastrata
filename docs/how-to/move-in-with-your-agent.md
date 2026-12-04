# Migrate your books with an agent

Use the `rastrata intake` CLI with your coding agent (Claude Code, Codex, or opencode) to migrate a business from any prior system using bank statements (CSV, OFX, QFX), trial balances, and charts of accounts.

Your agent parses unfamiliar statement layouts into declarative JSON **recipes**, while Rastrata enforces deterministic balance, date, and sign verification **gates** before anything imports. Nothing posts automatically; imported lines queue in **For review** for your approval.
<!-- help: skip -->
Architecture details: [Recipes and gates](../explanation/recipes-and-gates.md).
<!-- help: end -->

## Prerequisites

- A business with accounts created for every bank and credit card you plan to import ([Set up your books](set-up-your-books.md)).
- A local folder (outside any git repository) holding your statements, opening trial balance, and chart of accounts.
- A connected coding agent with at least `draft` permissions ([Connect your agent](connect-your-agent.md)).
- Three owner decisions: your **cutover date** (typically the first of a month), **which accounts have statements**, and **the end date** to import through.

## 1. Scan your source folder

Upload and inspect every file in your migration folder without importing anything:

```sh
rastrata intake scan ~/move-in --brief=true --format text
```

Rastrata identifies each file by byte signature and SHA-256 hash (never following symlinks outside the folder or extracting ZIP archives), reports column layouts, date formats, and running balances, and classifies what each file needs next (`none`, `recipe`, `human`, or `agent`).
<!-- help: installed -->
Over MCP, upload files via the CLI and pass their hashes to `rastrata_scan_intake_files`.
<!-- help: end -->

## 2. Build and validate a migration plan

Create `plan.json` referencing files by their SHA-256 IDs:

```json
{
  "cutoverDate": "2026-08-01",
  "through": "2026-10-31",
  "sources": [
    { "account": "1010", "files": ["<id>", "<id>", "<id>"] },
    { "account": "2100", "files": ["<id>", "<id>", "<id>"] }
  ],
  "files": ["<every id the scan found>"],
  "trialBalance": "<id>",
  "chart": "<id>",
  "balances": [{ "file": "<id>", "opening": "1000.00", "ending": "1209.90" }],
  "ignore": ["<id of an intentionally excluded file>"]
}
```

Check for coverage gaps, continuity breaks, duplicates, or trial-balance mismatches:

```sh
rastrata intake plan --input plan.json --gaps-only=true --format text
```

Pass `--check=true` to exit with code `3` while required items remain missing. Re-run after each fix until the plan reports zero gaps.

## 3. Create and verify statement recipes

For bank CSV layouts not matched by a built-in preset, write a declarative JSON recipe (data only, never executable code):

```json
{
  "version": 1,
  "name": "Harbor Federal savings",
  "accountKind": "bank",
  "encoding": "utf-8",
  "mapping": {
    "delimiter": ";",
    "headerRow": 1,
    "date": { "header": "Posted" },
    "dateOrder": "dmy",
    "amount": { "kind": "signed", "amount": { "header": "Amount" } },
    "description": [{ "header": "Details" }],
    "balance": { "header": "Balance" },
    "decimal": ","
  }
}
```

Test the recipe against the statement's printed opening and ending balances:

```sh
rastrata intake recipe test harbor-savings.recipe.json ~/move-in/harbor-savings-2026-05.csv \
  --opening-balance 25000.00 --ending-balance 26160.58 --account 1020 --format text
```

Testing exits with code `3` if any verification gate fails:

| Gate | What it catches |
| --- | --- |
| `balance_chain` | Running balance does not match transaction amounts (missing or misparsed row). |
| `ending_balance` | Opening balance plus transactions does not equal the statement ending balance. |
| `sign_convention` | Debits and credits are inverted relative to bank or credit card conventions. |
| `date_order`, `date_period` | Ambiguous `MM/DD` vs. `DD/MM` dates outside the statement period. |
| `encoding` | File encoding does not match the recipe declaration. |
| `pending_rows` | Pending, authorized, or declined rows would be imported. |
| `multiline_memo` | Unquoted line breaks split a transaction across rows. |
| `rejected_rows` | Unparseable rows (totals or headers); requires `--skip-invalid-rows=true` with exact balance proof. |
| `hostile_text` | Cells containing spreadsheet formulas, control characters, or prompt-injection text (flagged and treated strictly as data). |

Once all gates pass, save the verified recipe as a reusable import profile:

```sh
rastrata intake recipe save harbor-savings.recipe.json ~/move-in/harbor-savings-2026-05.csv \
  --opening-balance 25000.00 --ending-balance 26160.58 --account 1020
```

For OFX, QFX, or built-in preset statements, verify directly with:

```sh
rastrata intake verify ~/move-in/harbor-business-2026-05.ofx --ending-balance 8643.35
```

## 4. Preview and import statements

Preview first, then import (duplicate imports are ignored safely):

```sh
rastrata import ~/move-in/harbor-savings-2026-05.csv --account 1020 --profile "Harbor Federal savings" --dry-run=true
rastrata import ~/move-in/harbor-savings-2026-05.csv --account 1020 --profile "Harbor Federal savings"
```

See [Import a bank statement](import-a-bank-statement.md).

## 5. Set opening balances, reconcile, and close

1. **Record your cutover date and opening balances:** Run `rastrata cutover set --date 2026-08-01 --accounts ...`, parse your prior trial balance with `rastrata intake trial-balance tb.csv --balances-only=true`, substitute your bank and card statement balances where they differ, and commit via `rastrata opening review`, `opening plan`, and `operations commit`. (For Xero exports, see [Migrate from Xero](move-from-xero.md).)
2. **Categorize and add rules:** See [Set up bank rules](write-bank-rules.md) and [Review and categorize transactions](work-through-the-inbox.md).
3. **Reconcile every account to `$0.00`:** Reconcile each bank and card account month by month against its statements ([Reconcile a bank or card account](reconcile-an-account.md)).
4. **Verify readiness to close:** Run `rastrata cutover checklist`.

## Track migration progress

Rastrata logs open gaps and agent retries automatically. Inspect status or export the log at any time:

```sh
rastrata intake status --format text
rastrata intake friction list --status open
rastrata intake friction add --kind human_input --source cutover --reason "confirmed cutover date"
rastrata intake friction export > friction.json
```

## Permissions

| Command group | Minimum scope |
| --- | --- |
| `intake plan`, `intake trial-balance`, `intake recipe list`, `intake friction list/export`, `intake status` | `read` |
| File uploads (`intake scan`, `intake recipe test/save`, `intake verify`), `intake friction add/resolve` | `draft` |

No intake command requires `post`, `configure`, or `close` permissions.

## Limitations

- **Zero-activity months:** A CSV with no transactions cannot confirm its date range; confirm empty months manually (OFX files report their period directly).
- **Non-tabular files:** PDFs, spreadsheets, and archives are inventoried but not parsed directly; download CSV, OFX, or QFX exports from your bank when available.
- **Historical journals:** Use [Import historical books](bring-in-history.md) for prior fiscal years rather than mixing opening balances and historical journals for the same period.
- **Chart mapping:** Automated chart mapping supports Xero exports. For other systems, create accounts with `rastrata accounts prepare-create`.
- **Format changes:** If a bank changes its CSV export layout later, the balance and sign gates reject the mismatch before importing.
<!-- help: skip -->
## Local verification harness

Run `bun scripts/intake-harness.ts` to test every intake command and negative gate control locally (intake lane record).
<!-- help: end -->
