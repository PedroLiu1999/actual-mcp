# MCP Tools Reference

`actual-mcp` exposes **20 MCP tools** over `POST /mcp`, grouped into three categories:
- **10 Read Tools** (`readOnlyHint: true`, `destructiveHint: false`)
- **5 Deep Resource Facades** (`readOnlyHint: false`, `destructiveHint: true`)
- **5 Budget & Bank Sync Write Tools** (`readOnlyHint: false`, `destructiveHint: false`)

All monetary values at the MCP tool boundary use **Decimal Amounts** (e.g. `-12.34` for a $12.34 expense, `100.00` for a $100.00 inflow) rather than internal integer minor units.

---

## In-Process Entity Resolution

You do not need to look up UUIDs before calling tools. Across query, transaction, category, payee, account, budget, and automation tools, the **Entity Resolver** (`src/gateway/resolver.ts`) resolves human-readable names or UUIDs in-process against the local Budget Cache:
- Exact UUIDs and exact case-insensitive names resolve automatically.
- Ambiguous or missing names return structured error feedback with matching `suggestions`.

---

## 1. Read Tools (`readOnlyHint: true`, `destructiveHint: false`)

| Tool | Description | Parameters |
| :--- | :--- | :--- |
| `list_accounts` | List all accounts in the target budget with ID, name, `offbudget` flag, `closed` flag, and current balance as a decimal amount. | `forceSync?` (`boolean`) |
| `get_transactions` | Query transactions with enriched `accountName`, `categoryName`, and `payeeName` alongside IDs and decimal amounts. Accepts human-readable names or UUIDs for filters. | `account?` / `accountId?` (`string`), `startDate?` (`YYYY-MM-DD`), `endDate?` (`YYYY-MM-DD`), `category?` / `categoryId?` (`string`), `payee?` / `payeeId?` (`string`), `searchText?` (`string`, case-insensitive match on payee or notes), `limit?` (`1..500`, default `100`), `forceSync?` (`boolean`) |
| `get_spending_summary` | Aggregate transactions over a date range into a spending summary grouped by `'category'`, `'payee'`, or `'month'` with split transactions inlined. Excludes internal transfers and off-budget accounts by default. | `startDate` (`YYYY-MM-DD`, required), `endDate` (`YYYY-MM-DD`, required), `groupBy?` (`'category' \| 'payee' \| 'month'`, default `'category'`), `includeTransfers?` (`boolean`, default `false`), `includeOffBudget?` (`boolean`, default `false`), `forceSync?` (`boolean`) |
| `run_aql_query` | Execute a validated, read-only AQL query against `@actual-app/api` and convert monetary fields to decimal amounts. | `table` (`'transactions' \| 'accounts' \| 'categories' \| 'category_groups' \| 'payees' \| 'schedules' \| 'rules'`), `filter?` (`object`), `select?` (`string \| Array<string \| object>`), `groupBy?` (`string \| string[]`), `orderBy?` (`string \| object \| Array`), `limit?` (`1..1000`, default `100`), `offset?` (`number`), `splits?` (`'inline' \| 'grouped' \| 'all'`, default `'inline'`), `forceSync?` (`boolean`) |
| `list_categories` | List all category groups and their child categories (`id`, `name`, `group_id`, `is_income`, `hidden`). | `forceSync?` (`boolean`) |
| `list_payees` | List all payees (`id`, `name`, `transfer_acct`). | `forceSync?` (`boolean`) |
| `list_budget_months` | List available `YYYY-MM` budget months in the target budget. | `forceSync?` (`boolean`) |
| `get_budget_month` | Inspect a `YYYY-MM` budget month summary (`toBudget`, `totalIncome`, `totalBudgeted`, `totalSpent`, `totalBalance`, and per-category amounts in decimal units). | `month` (`YYYY-MM`, required), `forceSync?` (`boolean`) |
| `list_schedules` | List all recurring schedules in the target budget with ID, name, rule ID, next date, completed flag, transaction posting flag, payee ID, account ID, decimal amount, amount operator, and recurrence configuration. | `forceSync?` (`boolean`) |
| `list_rules` | List all automation rules in the target budget with conditions, actions, stage, and operator, with optional payee filtering. Amounts in conditions and actions are converted to decimal amounts. | `payeeId?` (`string`), `forceSync?` (`boolean`) |

### `run_aql_query` Examples

Allowed filter operators (`src/gateway/aql.ts`): `$eq`, `$ne`, `$lt`, `$lte`, `$gt`, `$gte`, `$oneof`, `$like`, `$notlike`, `$regex`, `$transform`.
Allowed expression operators: `$sum`, `$count`, `$avg`, `$min`, `$max`, `$month`, `$year`, `$day`, `$abs`, `$lower`, `$neg`, `$substr`.

**Example 1: Top 5 largest expenses in 2026**
```json
{
  "table": "transactions",
  "filter": {
    "date": { "$gte": "2026-01-01" },
    "amount": { "$lt": 0 }
  },
  "select": ["date", "payee.name", "category.name", "amount", "notes"],
  "orderBy": [{ "amount": "asc" }],
  "limit": 5
}
```

**Example 2: Total spending per category**
```json
{
  "table": "transactions",
  "filter": { "amount": { "$lt": 0 } },
  "select": ["category.name", { "total": { "$sum": "$amount" } }],
  "groupBy": ["category.name"],
  "orderBy": [{ "total": "asc" }]
}
```

---

## 2. Deep Resource Facades (`readOnlyHint: false`, `destructiveHint: true`)

| Tool | Description | Parameters |
| :--- | :--- | :--- |
| `manage_transactions` | Consolidated Resource Facade for transaction lifecycle (`action: 'create' \| 'update' \| 'delete'`). Supports batch creation (1–50 items with decimal amounts, in-process account/category/payee name resolution, and `runRules` default `true`), single or bulk updates across 1–50 transaction IDs with automatic payee creation, and single or bulk deletions. | `action` (`'create' \| 'update' \| 'delete'`, required), `account?` / `accountId?` (`string`), `transactions?` (`Array<{ date, amount, payee?, payeeName?, payeeId?, category?, categoryId?, notes?, cleared?, importedId? }>`, 1–50 items), `runRules?` (`boolean`, default `true`), `id?` (`string`), `ids?` (`string[]`, 1–50 items), `date?` (`YYYY-MM-DD`), `amount?` (`number`), `payee?` / `payeeId?` / `payeeName?` (`string \| null`), `category?` / `categoryId?` (`string \| null`), `notes?` (`string \| null`), `cleared?` (`boolean`) |
| `manage_categories` | Consolidated Resource Facade for category and category group lifecycle (`action: 'create' \| 'update' \| 'delete' \| 'move'`, `target: 'category' \| 'group'`). Resolves names or UUIDs in-process, automatically creates missing category groups on category create/move, and enforces `transferTo` when deleting non-empty categories or groups. | `action` (`'create' \| 'update' \| 'delete' \| 'move'`, required), `target?` (`'category' \| 'group'`, default `'category'`), `id?` (`string`), `name?` (`string`), `newName?` (`string`), `group?` / `groupId?` (`string`), `isIncome?` (`boolean`), `hidden?` (`boolean`), `transferTo?` / `transferCategoryId?` (`string`) |
| `manage_payees` | Consolidated Resource Facade for payee lifecycle (`action: 'create' \| 'update' \| 'delete' \| 'merge'`). Accepts human-readable payee names or UUIDs and merges duplicate payees in a single call. | `action` (`'create' \| 'update' \| 'delete' \| 'merge'`, required), `id?` / `name?` / `payee?` (`string`), `newName?` (`string`), `target?` / `targetId?` / `targetPayeeId?` (`string`), `merge?` / `mergeIds?` / `sourcePayeeIds?` (`string[]`, min 1) |
| `manage_accounts` | Consolidated Resource Facade for account lifecycle (`action: 'create' \| 'update' \| 'close' \| 'reopen'`). Accepts human-readable names or UUIDs for accounts and transfer categories, and enforces safe balance transfer on closure. | `action` (`'create' \| 'update' \| 'close' \| 'reopen'`, required), `id?` / `name?` / `account?` (`string`), `newName?` (`string`), `type?` (`'checking' \| 'savings' \| 'credit' \| 'investment' \| 'mortgage' \| 'debt' \| 'other'`), `offbudget?` (`boolean`), `initialBalance?` (`number`), `transferTo?` / `transferAccountId?` (`string`), `transferCategory?` / `transferCategoryId?` (`string`), `forced?` (`boolean`) |
| `manage_automations` | Consolidated Resource Facade for recurring schedules and automation rules (`target: 'schedule' \| 'rule'`, `action: 'create' \| 'update' \| 'delete' \| 'preview_dates'`). Resolves account, payee, category, and schedule names in-process and converts decimal amounts automatically. | `target` (`'schedule' \| 'rule'`, required), `action` (`'create' \| 'update' \| 'delete' \| 'preview_dates'`, required), `id?` / `scheduleId?` / `name?` (`string`), `account?` / `accountId?` (`string`), `payee?` / `payeeId?` (`string \| null`), `amount?` (`number \| { num1, num2 }`), `amountOp?` (`'is' \| 'isapprox' \| 'isbetween'`), `date?` (`string \| object`), `postsTransaction?` / `posts_transaction?` (`boolean`), `resetNextDate?` (`boolean`), `start?` / `end?` (`YYYY-MM-DD`), `count?` (`1..100`), `forceSync?` (`boolean`), `stage?` (`'pre' \| 'post' \| 'default' \| null`), `conditionsOp?` (`'and' \| 'or'`), `conditions?` (`Array`), `actions?` (`Array`) |

---

## 3. Budget & Bank Sync Write Tools (`readOnlyHint: false`, `destructiveHint: false`)

| Tool | Description | Parameters |
| :--- | :--- | :--- |
| `set_budget_amount` | Update a category budgeted decimal amount or overspending carryover flag in a `YYYY-MM` budget month, returning `{ previous, updated }` states. | `month` (`YYYY-MM`, required), `category` / `categoryId` (`string`, name or UUID, required), `budgeted?` (`number`), `carryover?` (`boolean`) |
| `run_bank_sync` | Trigger bank synchronization for a single account or for all linked accounts when omitted. Returns `{ updatedAccountIds, newTransactionsCount, matchedTransactionsCount, errors }`. | `account?` / `accountId?` (`string`, name or UUID) |
| `set_budget_carryover` | Set the overspending carryover flag for a category envelope in a budget month (`YYYY-MM`). When true, overspent category balance rolls into the next month. | `month` (`YYYY-MM`, required), `category` / `categoryId` (`string`, name or UUID, required), `carryover` (`boolean`, required) |
| `hold_budget_for_next_month` | Hold a decimal amount from the current month available budget for the next month. | `month` (`YYYY-MM`, required), `amount` (`number`, finite decimal amount, required) |
| `reset_budget_hold` | Reset the budget hold for a month and return held funds to the available budget. | `month` (`YYYY-MM`, required) |

---

## Sample Natural-Language Prompts

- *"What are my current account balances?"* → `list_accounts`
- *"How much did I spend by category last month?"* → `get_spending_summary`
- *"Add a -$42.50 expense at Trader Joe's on Checking today under Groceries."* → `manage_transactions` (`action: "create"`)
- *"Move $150 to my Dining Out budget for 2026-12."* → `set_budget_amount`
- *"Merge 'AMZN Mktp' and 'Amazon.com' into 'Amazon'."* → `manage_payees` (`action: "merge"`)
- *"Sync all my linked bank accounts and summarize any new transactions."* → `run_bank_sync`
