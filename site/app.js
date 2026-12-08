// 1. Dark Mode Toggle (two-state: System default <-> Override)
(() => {
  const STORAGE_KEY = 'color-scheme';
  const meta = document.querySelector('meta[name="color-scheme"]');
  const toggleBtn = document.getElementById('theme-toggle');
  if (!meta || !toggleBtn) return;

  const getStored = () => {
    try {
      const val = localStorage.getItem(STORAGE_KEY);
      return val === 'light' || val === 'dark' ? val : null;
    } catch {
      return null;
    }
  };

  const getSystemScheme = () =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

  const applyScheme = (stored) => {
    meta.content = stored ?? 'light dark';
  };

  toggleBtn.addEventListener('click', () => {
    const system = getSystemScheme();
    const currentRendered = getStored() ?? system;
    const target = currentRendered === 'dark' ? 'light' : 'dark';

    try {
      if (target === system) {
        localStorage.removeItem(STORAGE_KEY);
        applyScheme(null);
      } else {
        localStorage.setItem(STORAGE_KEY, target);
        applyScheme(target);
      }
    } catch {
      applyScheme(target === system ? null : target);
    }
  });

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      applyScheme(event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : null);
    }
  });
})();

// 2. Copy Button (Invoker Commands + Fallback + VoiceOver-safe status region)
(() => {
  const timers = new WeakMap();
  let lastMessage = '';

  function legacyCopy(text) {
    const previousFocus = document.activeElement;
    const field = Object.assign(document.createElement('textarea'), { value: text });
    field.setAttribute('readonly', '');
    field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
    document.body.append(field);
    field.select();
    try {
      return document.execCommand('copy');
    } finally {
      field.remove();
      previousFocus?.focus({ preventScroll: true });
    }
  }

  function report(button, ok) {
    const tip = button.nextElementSibling;
    if (!tip) return;
    clearTimeout(timers.get(button));
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');

    let message = ok ? 'Copied' : 'Copy failed';
    if (message === lastMessage) message += '\u00A0';
    lastMessage = message;

    tip.textContent = '';
    void button.offsetWidth;
    button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
    requestAnimationFrame(() => {
      tip.textContent = message;
    });

    timers.set(
      button,
      setTimeout(() => {
        button.removeAttribute('data-copied');
        button.removeAttribute('data-failed');
        tip.textContent = '';
      }, 2000)
    );
  }

  async function copy(button, target) {
    const text = target.matches('input, textarea')
      ? target.value
      : target.innerText.trim();
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
      report(button, true);
    } catch {
      report(button, legacyCopy(text));
    }
  }

  if ('CommandEvent' in window) {
    document.addEventListener(
      'command',
      (event) => {
        if (event.command === '--copy' && event.source && event.target) {
          copy(event.source, event.target);
        }
      },
      true
    );
  } else {
    document.addEventListener('click', (event) => {
      if (event.defaultPrevented) return;
      const button = event.target.closest('button[command="--copy"]');
      if (!button) return;
      const target = document.getElementById(button.getAttribute('commandfor'));
      if (target) copy(button, target);
    });
  }
})();

// 3. Accessible AI Client Setup Tabs (selection follows focus + find-in-page beforematch)
(() => {
  const tablist = document.querySelector('[role="tablist"]');
  if (!tablist) return;

  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
  const panels = tabs.map((tab) =>
    document.querySelector(`[role="tabpanel"][aria-labelledby="${CSS.escape(tab.id)}"]`)
  );

  function selectTab(nextTab, focusTab = false) {
    tabs.forEach((tab, idx) => {
      const selected = tab === nextTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      const panel = panels[idx];
      if (panel) {
        if (selected) {
          panel.removeAttribute('hidden');
          panel.tabIndex = 0;
        } else {
          panel.hidden = 'until-found';
          panel.removeAttribute('tabindex');
        }
      }
    });

    nextTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focusTab) nextTab.focus();
  }

  tablist.addEventListener('click', (event) => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) selectTab(tab);
  });

  tablist.addEventListener('keydown', (event) => {
    const current = event.target.closest('[role="tab"]');
    if (!current) return;
    const idx = tabs.indexOf(current);
    let nextIdx = -1;

    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = tabs.length - 1;

    if (nextIdx !== -1) {
      event.preventDefault();
      selectTab(tabs[nextIdx], true);
    }
  });

  panels.forEach((panel, idx) => {
    if (!panel) return;
    panel.addEventListener('beforematch', () => {
      selectTab(tabs[idx]);
    });
  });
})();

// 4. Interactive 20-Tool Explorer
(() => {
  const TOOLS = [
    // 10 Read tools
    {
      name: 'list_accounts',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'List all accounts in the target budget with ID, name, offbudget flag, closed flag, and current balance as a decimal amount.',
      params: [{ name: 'forceSync?', type: 'boolean', detail: 'Force sync with Actual server before reading.' }]
    },
    {
      name: 'get_transactions',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'Query transactions with enriched accountName, categoryName, and payeeName alongside IDs and decimal amounts. Accepts human-readable names or UUIDs for filters.',
      params: [
        { name: 'account? / accountId?', type: 'string', detail: 'Account name or UUID.' },
        { name: 'startDate?', type: 'YYYY-MM-DD', detail: 'Inclusive start date.' },
        { name: 'endDate?', type: 'YYYY-MM-DD', detail: 'Inclusive end date.' },
        { name: 'category? / categoryId?', type: 'string', detail: 'Category name or UUID.' },
        { name: 'payee? / payeeId?', type: 'string', detail: 'Payee name or UUID.' },
        { name: 'searchText?', type: 'string', detail: 'Case-insensitive match on payee or notes.' },
        { name: 'limit?', type: '1..500', detail: 'Max rows (default 100).' },
        { name: 'forceSync?', type: 'boolean', detail: 'Force sync before reading.' }
      ]
    },
    {
      name: 'get_spending_summary',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'Aggregate transactions over a date range into a spending summary grouped by category, payee, or month with split transactions inlined. Excludes internal transfers and off-budget accounts by default.',
      params: [
        { name: 'startDate', type: 'YYYY-MM-DD (required)', detail: 'Inclusive start date.' },
        { name: 'endDate', type: 'YYYY-MM-DD (required)', detail: 'Inclusive end date.' },
        { name: 'groupBy?', type: "'category' | 'payee' | 'month'", detail: "Default 'category'." },
        { name: 'includeTransfers?', type: 'boolean', detail: 'Default false.' },
        { name: 'includeOffBudget?', type: 'boolean', detail: 'Default false.' },
        { name: 'forceSync?', type: 'boolean', detail: 'Force sync before reading.' }
      ]
    },
    {
      name: 'run_aql_query',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'Execute a validated, read-only AQL query against @actual-app/api and convert monetary fields to decimal amounts.',
      params: [
        { name: 'table', type: "'transactions' | 'accounts' | 'categories' | 'category_groups' | 'payees' | 'schedules' | 'rules'", detail: 'Target AQL table (required).' },
        { name: 'filter?', type: 'object', detail: 'AQL filter expression.' },
        { name: 'select?', type: 'string | Array<string | object>', detail: 'Fields to return.' },
        { name: 'groupBy?', type: 'string | string[]', detail: 'Grouping fields.' },
        { name: 'orderBy?', type: 'string | object | Array', detail: 'Sort order.' },
        { name: 'limit?', type: '1..1000', detail: 'Default 100.' },
        { name: 'offset?', type: 'number', detail: 'Pagination offset.' },
        { name: 'splits?', type: "'inline' | 'grouped' | 'all'", detail: "Default 'inline'." },
        { name: 'forceSync?', type: 'boolean', detail: 'Force sync before reading.' }
      ]
    },
    {
      name: 'list_categories',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'List all category groups and their child categories (id, name, group_id, is_income, hidden).',
      params: [{ name: 'forceSync?', type: 'boolean', detail: 'Force sync before reading.' }]
    },
    {
      name: 'list_payees',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'List all payees (id, name, transfer_acct).',
      params: [{ name: 'forceSync?', type: 'boolean', detail: 'Force sync before reading.' }]
    },
    {
      name: 'list_budget_months',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'List available YYYY-MM budget months in the target budget.',
      params: [{ name: 'forceSync?', type: 'boolean', detail: 'Force sync before reading.' }]
    },
    {
      name: 'get_budget_month',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'Inspect a YYYY-MM budget month summary (toBudget, totalIncome, totalBudgeted, totalSpent, totalBalance, and per-category amounts in decimal units).',
      params: [
        { name: 'month', type: 'YYYY-MM (required)', detail: 'Budget month to inspect.' },
        { name: 'forceSync?', type: 'boolean', detail: 'Force sync before reading.' }
      ]
    },
    {
      name: 'list_schedules',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'List all recurring schedules in the target budget with ID, name, rule ID, next date, completed flag, transaction posting flag, payee ID, account ID, decimal amount, amount operator, and recurrence configuration.',
      params: [{ name: 'forceSync?', type: 'boolean', detail: 'Force sync before reading.' }]
    },
    {
      name: 'list_rules',
      group: 'read',
      readOnly: true,
      destructive: false,
      description: 'List all automation rules in the target budget with conditions, actions, stage, and operator, with optional payee filtering. Amounts in conditions and actions are converted to decimal amounts.',
      params: [
        { name: 'payeeId?', type: 'string', detail: 'Filter rules by payee UUID.' },
        { name: 'forceSync?', type: 'boolean', detail: 'Force sync before reading.' }
      ]
    },

    // 5 Deep Resource Facades
    {
      name: 'manage_transactions',
      group: 'facade',
      readOnly: false,
      destructive: true,
      description: 'Consolidated Resource Facade for transaction lifecycle (create, update, delete). Supports batch creation (1-50 items with decimal amounts, in-process account/category/payee name resolution, and runRules default true), single or bulk updates across 1-50 IDs, and single or bulk deletions.',
      params: [
        { name: 'action', type: "'create' | 'update' | 'delete' (required)", detail: 'Lifecycle operation.' },
        { name: 'account? / accountId?', type: 'string', detail: 'Target account name or UUID.' },
        { name: 'transactions?', type: 'Array<...>', detail: '1-50 items ({ date, amount, payee?, payeeName?, payeeId?, category?, categoryId?, notes?, cleared?, importedId? }).' },
        { name: 'runRules?', type: 'boolean', detail: 'Default true.' },
        { name: 'id? / ids?', type: 'string / string[]', detail: 'Single ID or 1-50 IDs for update/delete.' },
        { name: 'date? / amount? / payee? / category? / notes? / cleared?', type: 'fields', detail: 'Fields to update.' }
      ]
    },
    {
      name: 'manage_categories',
      group: 'facade',
      readOnly: false,
      destructive: true,
      description: 'Consolidated Resource Facade for category and category group lifecycle (create, update, delete, move). Resolves names or UUIDs in-process, automatically creates missing category groups on category create/move, and enforces transferTo when deleting non-empty categories or groups.',
      params: [
        { name: 'action', type: "'create' | 'update' | 'delete' | 'move' (required)", detail: 'Lifecycle operation.' },
        { name: 'target?', type: "'category' | 'group'", detail: "Default 'category'." },
        { name: 'id? / name? / newName?', type: 'string', detail: 'Target identifier and new name.' },
        { name: 'group? / groupId?', type: 'string', detail: 'Parent group name or UUID.' },
        { name: 'isIncome? / hidden?', type: 'boolean', detail: 'Category flags.' },
        { name: 'transferTo? / transferCategoryId?', type: 'string', detail: 'Required when deleting non-empty categories/groups.' }
      ]
    },
    {
      name: 'manage_payees',
      group: 'facade',
      readOnly: false,
      destructive: true,
      description: 'Consolidated Resource Facade for payee lifecycle (create, update, delete, merge). Accepts human-readable payee names or UUIDs and merges duplicate payees in a single call.',
      params: [
        { name: 'action', type: "'create' | 'update' | 'delete' | 'merge' (required)", detail: 'Lifecycle operation.' },
        { name: 'id? / name? / payee?', type: 'string', detail: 'Payee name or UUID.' },
        { name: 'newName?', type: 'string', detail: 'Updated payee name.' },
        { name: 'target? / targetId? / targetPayeeId?', type: 'string', detail: 'Destination payee for merge.' },
        { name: 'merge? / mergeIds? / sourcePayeeIds?', type: 'string[]', detail: 'Source payees to merge (min 1).' }
      ]
    },
    {
      name: 'manage_accounts',
      group: 'facade',
      readOnly: false,
      destructive: true,
      description: 'Consolidated Resource Facade for account lifecycle (create, update, close, reopen). Accepts human-readable names or UUIDs for accounts and transfer categories, and enforces safe balance transfer on closure.',
      params: [
        { name: 'action', type: "'create' | 'update' | 'close' | 'reopen' (required)", detail: 'Lifecycle operation.' },
        { name: 'id? / name? / account?', type: 'string', detail: 'Account name or UUID.' },
        { name: 'newName?', type: 'string', detail: 'Updated account name.' },
        { name: 'type?', type: "'checking' | 'savings' | 'credit' | 'investment' | 'mortgage' | 'debt' | 'other'", detail: 'Account type.' },
        { name: 'offbudget? / initialBalance? / forced?', type: 'boolean / number', detail: 'Account configuration.' },
        { name: 'transferTo? / transferAccountId? / transferCategory? / transferCategoryId?', type: 'string', detail: 'Balance transfer target when closing.' }
      ]
    },
    {
      name: 'manage_automations',
      group: 'facade',
      readOnly: false,
      destructive: true,
      description: 'Consolidated Resource Facade for recurring schedules and automation rules (create, update, delete, preview_dates). Resolves account, payee, category, and schedule names in-process and converts decimal amounts automatically.',
      params: [
        { name: 'target', type: "'schedule' | 'rule' (required)", detail: 'Automation type.' },
        { name: 'action', type: "'create' | 'update' | 'delete' | 'preview_dates' (required)", detail: 'Lifecycle operation.' },
        { name: 'id? / scheduleId? / name?', type: 'string', detail: 'Schedule or rule identifier.' },
        { name: 'account? / payee?', type: 'string', detail: 'Account or payee name/UUID.' },
        { name: 'amount? / amountOp?', type: "number | { num1, num2 }, 'is' | 'isapprox' | 'isbetween'", detail: 'Decimal amount and comparison operator.' },
        { name: 'date? / postsTransaction? / resetNextDate?', type: 'string | object / boolean', detail: 'Schedule recurrence options.' },
        { name: 'start? / end? / count?', type: 'YYYY-MM-DD / 1..100', detail: 'Options for preview_dates.' },
        { name: 'stage? / conditionsOp? / conditions? / actions?', type: 'rule fields', detail: 'Rule stage and condition/action arrays.' }
      ]
    },

    // 5 Budget & Bank Sync write tools
    {
      name: 'set_budget_amount',
      group: 'sync',
      readOnly: false,
      destructive: false,
      description: 'Update a category budgeted decimal amount or overspending carryover flag in a YYYY-MM budget month, returning { previous, updated } states.',
      params: [
        { name: 'month', type: 'YYYY-MM (required)', detail: 'Target budget month.' },
        { name: 'category / categoryId', type: 'string (required)', detail: 'Category name or UUID.' },
        { name: 'budgeted?', type: 'number', detail: 'Decimal amount to budget.' },
        { name: 'carryover?', type: 'boolean', detail: 'Overspending carryover flag.' }
      ]
    },
    {
      name: 'run_bank_sync',
      group: 'sync',
      readOnly: false,
      destructive: false,
      description: 'Trigger bank synchronization for a single account or for all linked accounts when omitted. Returns { updatedAccountIds, newTransactionsCount, matchedTransactionsCount, errors }.',
      params: [{ name: 'account? / accountId?', type: 'string', detail: 'Optional account name or UUID.' }]
    },
    {
      name: 'set_budget_carryover',
      group: 'sync',
      readOnly: false,
      destructive: false,
      description: 'Set the overspending carryover flag for a category envelope in a budget month (YYYY-MM). When true, overspent category balance rolls into the next month.',
      params: [
        { name: 'month', type: 'YYYY-MM (required)', detail: 'Target budget month.' },
        { name: 'category / categoryId', type: 'string (required)', detail: 'Category name or UUID.' },
        { name: 'carryover', type: 'boolean (required)', detail: 'Carryover enabled.' }
      ]
    },
    {
      name: 'hold_budget_for_next_month',
      group: 'sync',
      readOnly: false,
      destructive: false,
      description: 'Hold a decimal amount from the current month available budget for the next month.',
      params: [
        { name: 'month', type: 'YYYY-MM (required)', detail: 'Target budget month.' },
        { name: 'amount', type: 'number (required)', detail: 'Finite decimal amount to hold.' }
      ]
    },
    {
      name: 'reset_budget_hold',
      group: 'sync',
      readOnly: false,
      destructive: false,
      description: 'Reset the budget hold for a month and return held funds to the available budget.',
      params: [{ name: 'month', type: 'YYYY-MM (required)', detail: 'Target budget month.' }]
    }
  ];

  const listEl = document.getElementById('tools-list');
  const statusEl = document.getElementById('tools-status');
  const searchInput = document.getElementById('tool-search-input');
  const filterButtons = Array.from(document.querySelectorAll('.filter-btn'));
  if (!listEl || !statusEl || !searchInput) return;

  let activeFilter = 'all';

  const groupLabels = {
    read: { text: 'Read-Only', cls: 'hint-badge--read', icon: '📖' },
    facade: { text: 'Destructive Facade', cls: 'hint-badge--facade', icon: '⚡' },
    sync: { text: 'Budget / Sync Write', cls: 'hint-badge--sync', icon: '🔄' }
  };

  function createToolElement(tool) {
    const details = document.createElement('details');
    details.className = 'tool-item';

    const summary = document.createElement('summary');
    const nameSpan = document.createElement('span');
    nameSpan.className = 'tool-name';
    nameSpan.textContent = tool.name;

    const badges = document.createElement('span');
    badges.className = 'tool-badges';
    const meta = groupLabels[tool.group];
    const badge = document.createElement('span');
    badge.className = `hint-badge ${meta.cls}`;
    badge.textContent = `${meta.icon} ${meta.text}`;
    badges.append(badge);

    summary.append(nameSpan, badges);

    const body = document.createElement('div');
    body.className = 'tool-body';

    const desc = document.createElement('p');
    desc.textContent = tool.description;
    body.append(desc);

    const paramHeading = document.createElement('p');
    paramHeading.className = 'param-heading';
    paramHeading.textContent = 'Parameters';
    body.append(paramHeading);

    const ul = document.createElement('ul');
    ul.className = 'param-list';
    for (const param of tool.params) {
      const li = document.createElement('li');
      const code = document.createElement('code');
      code.textContent = param.name;
      const typeSpan = document.createElement('span');
      typeSpan.className = 'param-type';
      typeSpan.textContent = ` (${param.type})`;
      const detailText = document.createTextNode(` — ${param.detail}`);
      li.append(code, typeSpan, detailText);
      ul.append(li);
    }
    body.append(ul);

    details.append(summary, body);
    return details;
  }

  function render() {
    const query = searchInput.value.trim().toLowerCase();
    const matches = TOOLS.filter((tool) => {
      if (activeFilter !== 'all' && tool.group !== activeFilter) return false;
      if (!query) return true;
      const haystack = [
        tool.name,
        tool.description,
        ...tool.params.map((p) => `${p.name} ${p.type} ${p.detail}`)
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });

    listEl.replaceChildren(...matches.map(createToolElement));
    statusEl.textContent = `Showing ${matches.length} of ${TOOLS.length} tools`;
  }

  filterButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      filterButtons.forEach((b) =>
        b.setAttribute('aria-pressed', String(b === btn))
      );
      render();
    });
  });

  searchInput.addEventListener('input', render);
  render();
})();
