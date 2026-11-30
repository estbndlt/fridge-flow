const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Los_Angeles",
});
const timestamp = (value) => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateFormatter.format(date) : "";
};

export const views = {
  page_start: (data) => `
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${escape(data.Title)} · ${escape(data.AppName)}</title>
  <meta name="theme-color" content="#10222D">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <link rel="manifest" href="/static/manifest.webmanifest">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" sizes="180x180" href="/static/icons/apple-touch-icon.png">
  <link rel="preload" href="/static/fonts/manrope-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/static/app.css">
  <script defer src="/static/app.js"></script>
</head>
<body>
  <main class="app-shell${!(data.CurrentUser) ? ` app-shell--guest` : ""}">
`,
  page_end: (data) => `
  </main>
  ${data.CurrentUser ? `
    ${views.mobile_nav(data)}
  ` : ""}
</body>
</html>
`,
  topbar: (data) => `
<header class="shell-bar">
  <div class="shell-bar__identity">
    <p class="shell-bar__app">${escape(data.AppName)}</p>
    <div class="shell-bar__title-group">
      <h1>${escape(data.Title)}</h1>
    </div>
  </div>
  ${data.CurrentUser ? `
  <div class="shell-bar__actions">
    <span class="shell-badge">${escape(data.CurrentUser.HouseholdName)}</span>
    <a class="secondary-button" href="/signout-with-chatgpt?return_to=%2Flogin" target="_top">Sign out</a>
  </div>
  ` : ""}
</header>
`,
  flash: (data) => `
${data.Error ? `
<div class="flash flash--error">${escape(data.Error)}</div>
` : ""}
`,
  mobile_nav: (data) => `
<nav class="bottom-dock" aria-label="Primary">
  <a class="${(data.ActiveTab === "home") ? `is-active` : ""}" href="/"><span>List</span></a>
  <a class="${(data.ActiveTab === "history") ? `is-active` : ""}" href="/history"><span>History</span></a>
  <a class="${(data.ActiveTab === "stores") ? `is-active` : ""}" href="/stores"><span>Stores</span></a>
  <a class="${(data.ActiveTab === "members") ? `is-active` : ""}" href="/settings/members"><span>Members</span></a>
</nav>
`,
  focus: (data) => `
${views.page_start(data)}
${views.flash(data)}
<section class="focus-header">
  <div class="focus-header__copy">
    <a class="focus-header__back" href="/">Back to all stores</a>
    <h1>${escape(data.Store.Name)}</h1>
  </div>
</section>
${data.Store.Archived ? "" : `
<section class="utility-panel focus-add">
  <form action="/items" method="post" class="utility-form" data-async-form
        data-refresh-targets="#focus-panel" data-reset-on-success="true"
        data-continue-entry="true" data-message-target="#focus-add-message">
    <input type="hidden" name="store_id" value="${escape(data.Store.ID)}">
    <input type="hidden" name="redirect_to" value="/stores/${escape(data.Store.ID)}/focus">
    <label for="focus-add-name" class="field-label">Add an item</label>
    <div class="focus-add__entry">
      <input id="focus-add-name" name="name" type="text" placeholder="Eggs"
             required autocomplete="off" enterkeyhint="go">
      <button class="primary-button" type="submit">Add</button>
    </div>
    <span id="focus-add-message" class="inline-message" role="status"></span>
  </form>
</section>
`}
<section id="focus-panel" data-poll-url="/stores/${escape(data.Store.ID)}/focus?fragment=1" data-poll-interval="${escape(data.PollSeconds)}">
  ${views.focus_fragment(data)}
</section>
${views.page_end(data)}
`,
  focus_fragment: (data) => `
${!(data.Items.length) ? `
<section class="empty-panel">
  <h2>This stop is clear</h2>
  <p>Nothing is left to buy at ${escape(data.Store.Name)}.</p>
</section>
` : `
<div class="focus-stack">
  <span class="count-chip focus-list-count">${escape(data.Items.length)} left</span>
  ${data.Items.map((row1) => `
  <article class="item-row item-row--focus">
    <div class="item-row__main">
      <div class="item-row__headline">
        ${row1.QuantityText ? `<span class="quantity-chip">${escape(row1.QuantityText)}</span>` : ""}
        <p class="item-row__name">${escape(row1.Name)}</p>
      </div>
      <div class="item-row__meta">
        ${row1.Notes ? `<p>${escape(row1.Notes)}</p>` : `<p>Pick it up at this stop.</p>`}
      </div>
    </div>
    <form action="/items/${escape(row1.ID)}/purchase" method="post" class="item-row__action" data-async-form data-refresh-targets="#focus-panel,#items-panel">
      <input type="hidden" name="redirect_to" value="/stores/${escape(data.Store.ID)}/focus">
      <button class="primary-button primary-button--block" type="submit">Mark as bought</button>
    </form>
  </article>
  `).join("")}
</div>
`}
`,
  history: (data) => `
${views.page_start(data)}
${views.topbar(data)}
${views.flash(data)}
<section class="section-banner">
  <div class="section-banner__body">
    <p class="section-banner__kicker">Purchased items</p>
    <h2>Repeat buys</h2>
    <p class="section-banner__copy">Keep regulars close so you can bring them back to the live list in one tap.</p>
  </div>
</section>
<section id="history-panel" data-poll-url="/history?fragment=1&amp;page=${escape(data.HistoryPage)}" data-poll-interval="${escape(data.PollSeconds)}">
  ${views.history_fragment(data)}
</section>
${views.page_end(data)}
`,
  history_fragment: (data) => `
${!(data.Items.length) ? `
<section class="empty-panel">
  <h2>No repeat buys yet</h2>
  <p>Purchased items will land here so they are easy to bring back.</p>
</section>
` : `
<div class="receipt-list">
  ${data.Items.map((row1) => {
    const purchasedAt = row1.PurchasedAt ? timestamp(row1.PurchasedAt) : "";
    return `
  <article class="receipt-row">
    <div class="receipt-row__main">
      <div class="item-row__headline">
        ${row1.QuantityText ? `<span class="quantity-chip">${escape(row1.QuantityText)}</span>` : ""}
        <h2>${escape(row1.Name)}</h2>
      </div>
      <div class="item-row__meta">
        <div class="receipt-row__meta-line">
          <span class="count-chip count-chip--muted">${escape(row1.StoreName)}</span>
          ${purchasedAt ? `<span class="receipt-row__timestamp">Bought ${escape(purchasedAt)}</span>` : ""}
        </div>
        ${row1.Notes ? `<p>${escape(row1.Notes)}</p>` : ""}
      </div>
    </div>
    <div class="receipt-row__action">
      <form action="/items/${escape(row1.ID)}/restore" method="post" data-async-form data-refresh-targets="#history-panel,#items-panel">
        <button class="secondary-button" type="submit">Re-add</button>
      </form>
    </div>
  </article>
    `;
  }).join("")}
</div>
`}
${data.HistoryPage > 1 || data.HasOlderPurchases ? `
<nav class="button-row history-pagination" aria-label="Purchase history pages">
  ${data.HistoryPage > 1 ? `<a class="secondary-button" href="/history?page=${data.HistoryPage - 1}">Newer purchases</a>` : ""}
  ${data.HasOlderPurchases ? `<a class="secondary-button" href="/history?page=${data.HistoryPage + 1}">Older purchases</a>` : ""}
</nav>
` : ""}
`,
  home: (data) => `
${views.page_start(data)}
${views.topbar(data)}
<section class="section-banner section-banner--split">
  <div class="section-banner__body">
    <p class="section-banner__kicker">Shared grocery list</p>
    <h2>List by stop</h2>
    <p class="section-banner__copy">Keep each store separate so the run is faster once you are out the door.</p>
  </div>
  <div class="section-banner__aside">
    <span class="count-chip">${data.Groups.length ? `${escape(data.Groups.length)} store${(data.Groups.length !== 1) ? `s` : ""}` : `No active stores`}</span>
  </div>
</section>
${views.flash(data)}
<section class="utility-panel utility-panel--feature">
  <div class="section-heading">
    <div class="section-heading__copy">
      <h2>Quick add</h2>
    </div>
    <span id="home-form-message" class="inline-message"></span>
  </div>
  <form action="/items" method="post" class="utility-form" data-async-form data-refresh-targets="#items-panel" data-reset-on-success="true" data-message-target="#home-form-message">
    <label>
      <span class="field-label">Item</span>
      <input type="text" name="name" placeholder="Eggs" autocomplete="off" required>
    </label>
    <div class="form-grid">
      <label>
        <span class="field-label">Quantity</span>
        <input type="text" name="quantity_text" placeholder="2 dozen">
      </label>
      <label>
        <span class="field-label">Store</span>
        <select name="store_id" required>
          <option value="">Choose a store</option>
          ${data.Stores.map((row1) => `
          <option value="${escape(row1.ID)}">${escape(row1.Name)}</option>
          `).join("")}
        </select>
      </label>
    </div>
    <label>
      <span class="field-label">Notes</span>
      <input type="text" name="notes" placeholder="Cage free if possible">
    </label>
    <button class="primary-button" type="submit">Add to list</button>
  </form>
</section>

<section id="items-panel" data-poll-url="/items/fragment" data-poll-interval="${escape(data.PollSeconds)}">
  ${views.items_fragment(data)}
</section>
${views.page_end(data)}
`,
  items_fragment: (data) => `
${!(data.Groups.length) ? `
<section class="empty-panel">
  <h2>No stores yet</h2>
  <p><a href="/stores">Add a store</a> to start your list.</p>
</section>
` : `
<div class="list-stack">
  ${data.Groups.map((row1) => `
  <section class="store-panel">
    <div class="store-panel__header">
      <div class="store-panel__title">
        <div class="store-panel__copy">
          <h2>${escape(row1.StoreName)}</h2>
        </div>
        <div class="store-panel__badges">
          <span class="count-chip">${escape(row1.Items.length)} item${(row1.Items.length !== 1) ? `s` : ""}</span>
        </div>
      </div>
      <div class="button-row">
        <a class="secondary-button" href="/stores/${escape(row1.StoreID)}/focus">${row1.Items.length ? "Focus view" : "Add item"}</a>
      </div>
    </div>
    <div class="item-stack">
      ${row1.Items.map((row2) => `
      <article class="item-row">
        <div class="item-row__main">
          <div class="item-row__headline">
            ${row2.QuantityText ? `<span class="quantity-chip">${escape(row2.QuantityText)}</span>` : ""}
            <p class="item-row__name">${escape(row2.Name)}</p>
          </div>
          <div class="item-row__meta">
            ${row2.Notes ? `<p>${escape(row2.Notes)}</p>` : `<p>Ready for this stop.</p>`}
          </div>
        </div>
        <form action="/items/${escape(row2.ID)}/purchase" method="post" class="inline-form item-row__action" data-async-form data-refresh-targets="#items-panel">
          <input type="hidden" name="redirect_to" value="/">
          <button class="primary-button primary-button--compact" type="submit">Bought</button>
        </form>
        <details class="detail-panel">
          <summary class="detail-panel__toggle">Edit item</summary>

          <form action="/items/${escape(row2.ID)}/update" method="post" class="utility-form utility-form--compact" data-async-form data-refresh-targets="#items-panel">
            <input type="hidden" name="redirect_to" value="/">
            <label>
              <span class="field-label">Name</span>
              <input type="text" name="name" value="${escape(row2.Name)}" required>
            </label>
            <div class="form-grid">
              <label>
                <span class="field-label">Quantity</span>
                <input type="text" name="quantity_text" value="${escape(row2.QuantityText)}">
              </label>
              <label>
                <span class="field-label">Store</span>
                <select name="store_id" required>
                  ${data.Stores.map((row3) => `
                  <option value="${escape(row3.ID)}" ${(row3.ID === row2.StoreID) ? `selected` : ""}>${escape(row3.Name)}</option>
                  `).join("")}
                </select>
              </label>
            </div>
            <label>
              <span class="field-label">Notes</span>
              <input type="text" name="notes" value="${escape(row2.Notes)}">
            </label>
            <div class="button-row">
              <button class="secondary-button" type="submit">Save</button>
            </div>
          </form>
          <form action="/items/${escape(row2.ID)}/delete" method="post" class="inline-form" data-async-form data-refresh-targets="#items-panel">
            <input type="hidden" name="redirect_to" value="/">
            <button class="danger-button" type="submit">Delete</button>
          </form>
        </details>
      </article>
      `).join("")}
    </div>
  </section>
  `).join("")}
</div>
`}
`,
  login: (data) => `
${views.page_start(data)}
<section class="auth-panel">
  <div class="auth-panel__header">
    <p class="shell-bar__app">FridgeFlow</p>
    <div class="auth-panel__title-group">
      <h1>Shared household grocery list</h1>
      <p class="section-banner__copy">Store-first lists, quick in-aisle focus mode, and invite-only household access.</p>
    </div>
  </div>
  <div class="auth-benefits">
    <div class="auth-benefit">Grouped by store</div>
    <div class="auth-benefit">Fast focus mode</div>
    <div class="auth-benefit">Invite-only access</div>
  </div>
  ${views.flash(data)}
  <a class="primary-button primary-button--block" href="${escape(data.SignInPath)}" target="_top">Continue with ChatGPT</a>
  <p class="auth-panel__note">FridgeFlow uses your ChatGPT account ID and email to identify your household membership.</p>
</section>
${views.page_end(data)}
`,
  members: (data) => `
${views.page_start(data)}
${views.topbar(data)}
${views.flash(data)}
${data.IsOwner ? `
<section class="utility-panel utility-panel--feature">
  <div class="section-heading">
    <div class="section-heading__copy">
      <h2>Invite member</h2>
    </div>
    <span id="members-message" class="inline-message"></span>
  </div>
  <form action="/settings/members/invite" method="post" class="utility-form" data-async-form data-refresh-targets="#members-panel" data-reset-on-success="true" data-message-target="#members-message">
    <label>
      <span class="field-label">Email</span>
      <input type="email" name="email" placeholder="name@gmail.com" required>
    </label>
    <button class="primary-button" type="submit">Create invite</button>
  </form>
</section>
` : ""}
<section id="members-panel" data-poll-url="/settings/members?fragment=1" data-poll-interval="${escape(data.PollSeconds)}">
  ${views.members_fragment(data)}
</section>
${views.page_end(data)}
`,
  members_fragment: (data) => `
<section class="utility-panel">
  <div class="section-heading">
    <div class="section-heading__copy">
      <h2>Household members</h2>
    </div>
  </div>
  <div class="list-stack">
    ${data.Members.map((row1) => `
    <article class="member-row">
      <div class="member-row__main">
        <div class="member-row__title">
          <div class="member-row__identity">
            <h2>${escape(row1.DisplayName)}</h2>
          </div>
          <span class="role-chip">${(row1.Role === "owner") ? `OWNER` : `MEMBER`}</span>
        </div>
        <p class="item-row__meta">${escape(row1.Email)}</p>
      </div>
      <div class="member-row__action">
        ${(data.IsOwner && (row1.Role !== "owner")) ? `
        <form action="/settings/members/${escape(row1.UserID)}/remove" method="post" data-async-form data-refresh-targets="#members-panel">
          <button class="danger-button danger-button--ghost" type="submit">Remove</button>
        </form>
        ` : ""}
      </div>
    </article>
    `).join("")}
  </div>
</section>

<section class="utility-panel">
  <div class="section-heading">
    <div class="section-heading__copy">
      <h2>Pending invites</h2>
    </div>
  </div>
  ${!(data.Invites.length) ? `
  <p class="item-row__meta">No pending invites.</p>
  ` : `
  <div class="list-stack">
    ${data.Invites.map((row1) => `
    <article class="member-row">
      <div class="member-row__main">
        <div class="member-row__title">
          <div class="member-row__identity">
            <h2>${escape(row1.Email)}</h2>
          </div>
          <span class="role-chip role-chip--muted">INVITE</span>
        </div>
        <p class="item-row__meta">Created ${escape(timestamp(row1.CreatedAt))}</p>
      </div>
    </article>
    `).join("")}
  </div>
  `}
</section>
`,
  stores: (data) => `
${views.page_start(data)}
${views.topbar(data)}
${views.flash(data)}
<section class="utility-panel utility-panel--feature">
  <div class="section-heading">
    <div class="section-heading__copy">
      <h2>Add store</h2>
    </div>
    <span id="stores-message" class="inline-message"></span>
  </div>
  <form action="/stores" method="post" class="utility-form" data-async-form data-refresh-targets="#stores-panel" data-reset-on-success="true" data-message-target="#stores-message">
    <label>
      <span class="field-label">Store name</span>
      <input type="text" name="name" placeholder="Trader Joe's" required>
    </label>
    <button class="primary-button" type="submit">Save store</button>
  </form>
</section>
<section id="stores-panel" data-poll-url="/stores?fragment=1" data-poll-interval="${escape(data.PollSeconds)}">
  ${views.stores_fragment(data)}
</section>
${views.page_end(data)}
`,
  stores_fragment: (data) => `
${!(data.Stores.length) ? `
<section class="empty-panel">
  <h2>No stores yet.</h2>
  <p>Add the stores you actually shop so every item has a destination.</p>
</section>
` : `
<div class="list-stack">
  ${data.Stores.map((row1) => `
  <article class="utility-panel utility-panel--compact">
    <div class="store-panel__header">
      <div class="store-panel__title">
        <div class="store-panel__copy">
          <h2>${escape(row1.Name)}</h2>
        </div>
        <div class="store-panel__badges">
          <span class="count-chip ${row1.Archived ? `count-chip--muted` : ""}">${escape(row1.ActiveItemCount)} active item${(row1.ActiveItemCount !== 1) ? `s` : ""}</span>
          ${row1.Archived ? `<span class="count-chip count-chip--muted">Archived</span>` : ""}
        </div>
      </div>
      ${!(row1.Archived) ? `
      <div class="button-row">
        <a class="secondary-button" href="/stores/${escape(row1.ID)}/focus">Focus</a>
        <form action="/stores/${escape(row1.ID)}/archive" method="post" data-async-form data-refresh-targets="#stores-panel,#items-panel">
          <button class="danger-button danger-button--ghost" type="submit" ${(row1.ActiveItemCount > 0) ? `disabled` : ""}>Archive</button>
        </form>
      </div>
      ` : ""}
    </div>
  </article>
  `).join("")}
</div>
`}
`,
  unauthorized: (data) => `
${views.page_start(data)}
<section class="auth-panel auth-panel--warning">
  <div class="auth-panel__header">
    <p class="shell-bar__app">Access pending</p>
    <div class="auth-panel__title-group">
      <h1>This account is not in the household yet.</h1>
      <p class="section-banner__copy">Ask the household owner to invite the email address on your ChatGPT account, then try again.</p>
    </div>
  </div>
  <a class="primary-button primary-button--block" href="/">Try again</a>
</section>
${views.page_end(data)}
`,
};
