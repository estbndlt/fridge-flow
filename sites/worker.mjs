import { views } from "./views.mjs";

const historyPageSize = 30;
const now = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const memberQuery = `
  SELECT u.id AS ID, m.household_id AS HouseholdID, m.role AS Role, h.name AS HouseholdName
  FROM users u JOIN household_memberships m ON m.user_id = u.id
  JOIN households h ON h.id = m.household_id WHERE u.chatgpt_user_id = ?`;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function currentMember(db, identity, ownerEmail) {
  const { id, email, name } = identity;
  const query = () => db.prepare(memberQuery).bind(id).first();
  const member = await query();
  if (member) return member;

  if (email === ownerEmail && !await db.prepare("SELECT id FROM households LIMIT 1").first()) {
    await db.batch([
      db.prepare(`INSERT INTO users(email, chatgpt_user_id, display_name)
        SELECT ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM households)
        ON CONFLICT(email) DO UPDATE SET chatgpt_user_id = excluded.chatgpt_user_id
        WHERE users.chatgpt_user_id IS NULL`).bind(email, id, name),
      db.prepare(`INSERT INTO households(name, owner_user_id)
        SELECT 'Household', id FROM users WHERE chatgpt_user_id = ?
        AND NOT EXISTS (SELECT 1 FROM households)`).bind(id),
      db.prepare(`INSERT INTO household_memberships(household_id, user_id, role)
        SELECT h.id, u.id, 'owner' FROM households h JOIN users u ON h.owner_user_id = u.id
        WHERE u.chatgpt_user_id = ? ON CONFLICT DO NOTHING`).bind(id),
    ]);
    return query();
  }

  const pending = "SELECT household_id FROM household_invites WHERE lower(email) = ? AND consumed_at IS NULL";
  if (!await db.prepare(pending).bind(email).first()) return null;
  await db.batch([
    db.prepare(`INSERT INTO users(email, chatgpt_user_id, display_name)
      SELECT ?, ?, ? WHERE EXISTS (${pending})
      ON CONFLICT(email) DO UPDATE SET chatgpt_user_id = excluded.chatgpt_user_id
      WHERE users.chatgpt_user_id IS NULL`).bind(email, id, name, email),
    db.prepare(`INSERT INTO household_memberships(household_id, user_id, role)
      SELECT i.household_id, u.id, 'member' FROM household_invites i
      JOIN users u ON u.email = i.email AND u.chatgpt_user_id = ?
      WHERE lower(i.email) = ? AND i.consumed_at IS NULL ON CONFLICT DO NOTHING`).bind(id, email),
    db.prepare(`UPDATE household_invites SET consumed_at = ${now}
      WHERE lower(email) = ? AND consumed_at IS NULL AND EXISTS (
        SELECT 1 FROM household_memberships m JOIN users u ON u.id = m.user_id
        WHERE m.household_id = household_invites.household_id AND u.chatgpt_user_id = ?
      )`).bind(email, id),
  ]);
  return query();
}

function readIdentity(request) {
  const id = request.headers.get("oai-authenticated-user-id");
  const email = request.headers.get("oai-authenticated-user-email")?.trim().toLowerCase();
  if (!id || !email) return null;
  let name = email;
  if (request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8") {
    try {
      name = decodeURIComponent(request.headers.get("oai-authenticated-user-full-name") || "") || email;
    } catch {
      // Keep the email as the display name when the optional field is malformed.
    }
  }
  return { id, email, name };
}

const responseHeaders = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
};

function respond(body, status = 200, type = "text/plain; charset=utf-8") {
  return new Response(body, { status, headers: { ...responseHeaders, "Content-Type": type } });
}

function render(view, data, status = 200) {
  return respond(views[view]({ AppName: "FridgeFlow", PollSeconds: 10, ...data }),
    status, "text/html; charset=utf-8");
}

function redirect(path) {
  return new Response(null, { status: 303, headers: { ...responseHeaders, Location: path } });
}

const routes = {
  home: ["/", "Shopping list", "items_fragment"],
  history: ["/history", "Purchase history", "history_fragment"],
  stores: ["/stores", "Stores", "stores_fragment"],
  members: ["/settings/members", "Household members", "members_fragment"],
  focus: [null, "Store focus", "focus_fragment"],
};

async function readPage(url, db, member) {
  const focus = url.pathname.match(/^\/stores\/(\d+)\/focus$/);
  const tab = focus ? "focus" : Object.keys(routes).find((key) => routes[key][0] === url.pathname);
  const view = url.pathname === "/items/fragment" ? "home" : tab;
  if (!view) return respond("Page not found.", 404);
  const [, title, fragment] = routes[view];
  const data = {
    Title: title, CurrentUser: member, IsOwner: member.Role === "owner",
    ActiveTab: view === "focus" ? "home" : view, Error: url.searchParams.get("error"),
  };
  const household = member.HouseholdID;
  const all = async (sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;

  if (view === "home" || view === "stores") {
    data.Stores = await all(`SELECT s.id AS ID, s.name AS Name, s.archived AS Archived,
      COUNT(g.id) AS ActiveItemCount FROM stores s
      LEFT JOIN grocery_items g ON g.store_id = s.id AND g.status = 'active'
      WHERE s.household_id = ? GROUP BY s.id ORDER BY s.archived, lower(s.name), s.id`, household);
  }
  if (view === "members") {
    data.Members = await all(`SELECT u.id AS UserID, u.email AS Email, u.display_name AS DisplayName, m.role AS Role
      FROM household_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.household_id = ? ORDER BY m.role DESC, lower(u.display_name)`, household);
    data.Invites = await all(`SELECT email AS Email, created_at AS CreatedAt FROM household_invites
      WHERE household_id = ? AND consumed_at IS NULL ORDER BY created_at DESC`, household);
  }
  if (view === "focus") {
    data.Store = await db.prepare("SELECT id AS ID, name AS Name, archived AS Archived FROM stores WHERE household_id = ? AND id = ?")
      .bind(household, Number(focus[1])).first();
    if (!data.Store) return respond("Store not found.", 404);
  }
  if (view === "home" || view === "focus" || view === "history") {
    const isHistory = view === "history";
    const page = Number(url.searchParams.get("page"));
    const historyPage = Number.isSafeInteger(page) && page > 0 && page <= Math.floor(Number.MAX_SAFE_INTEGER / historyPageSize)
      ? page : 1;
    const filter = {
      home: "g.status = 'active' AND s.archived = 0 ORDER BY lower(s.name), g.created_at DESC, g.id DESC",
      focus: "g.status = 'active' AND s.id = ? ORDER BY g.created_at DESC, g.id DESC",
      history: "g.status = 'purchased' ORDER BY g.purchased_at DESC, g.created_at DESC, g.id DESC LIMIT ? OFFSET ?",
    };
    const parameters = focus ? [data.Store.ID] : [];
    if (isHistory) parameters.push(historyPageSize + 1, (historyPage - 1) * historyPageSize);
    data.Items = await all(`SELECT g.id AS ID, g.name AS Name, g.quantity_text AS QuantityText, g.notes AS Notes,
      s.id AS StoreID, s.name AS StoreName, g.purchased_at AS PurchasedAt
      FROM grocery_items g JOIN stores s ON s.id = g.store_id
      WHERE g.household_id = ? AND ${filter[view]}`, household, ...parameters);
    if (isHistory) {
      data.HistoryPage = historyPage;
      data.HasOlderPurchases = data.Items.length > historyPageSize;
      if (data.HasOlderPurchases) data.Items.pop();
    }
  }
  if (view === "home") {
    data.Stores = data.Stores.filter((store) => !store.Archived);
    const groups = Map.groupBy(data.Items, (item) => item.StoreID);
    data.Groups = data.Stores.map((store) => ({
      StoreID: store.ID, StoreName: store.Name, Items: groups.get(store.ID) ?? [],
    }));
  }
  return render(!tab || url.searchParams.get("fragment") === "1" ? fragment : view, data);
}

async function mutate(db, member, path, form) {
  const household = member.HouseholdID;
  const value = (key) => String(form.get(key) ?? "").trim();
  const required = (key, label) => {
    const result = value(key);
    if (!result) throw new RequestError(400, `${label} is required.`);
    return result;
  };
  const write = async (sql, args, failure) => {
    const result = await db.prepare(sql).bind(...args).run();
    if (!result.meta.changes) throw new RequestError(409, failure);
  };
  const activeStore = "SELECT id FROM stores WHERE household_id = ? AND id = ? AND archived = 0";
  const itemInput = () => {
    const store = Number(value("store_id"));
    if (!Number.isSafeInteger(store) || store <= 0) throw new RequestError(400, "Choose an active store.");
    return [required("name", "Item name"), value("quantity_text"), value("notes"), store];
  };

  if (path === "/items") {
    const [name, quantity, notes, store] = itemInput();
    return write(`INSERT INTO grocery_items(household_id, store_id, name, quantity_text, notes, status, added_by_user_id)
      SELECT ?, id, ?, ?, ?, 'active', ? FROM (${activeStore})`,
      [household, name, quantity, notes, member.ID, household, store], "Choose an active store.");
  }
  const item = path.match(/^\/items\/(\d+)\/(update|purchase|restore|delete)$/);
  if (item) {
    const id = Number(item[1]);
    const key = [household, id];
    const activeItem = "WHERE household_id = ? AND id = ? AND status = 'active'";
    switch (item[2]) {
      case "update": {
        const [name, quantity, notes, store] = itemInput();
        return write(`UPDATE grocery_items SET name = ?, quantity_text = ?, notes = ?, store_id = ?, updated_at = ${now}
          ${activeItem} AND EXISTS (${activeStore})`, [name, quantity, notes, store, ...key, household, store],
          "The item or store is no longer active.");
      }
      case "purchase":
        return write(`UPDATE grocery_items SET status = 'purchased', purchased_by_user_id = ?,
          purchased_at = ${now}, updated_at = ${now} ${activeItem}`, [member.ID, ...key], "Item is no longer active.");
      case "delete":
        return write(`UPDATE grocery_items SET status = 'deleted', updated_at = ${now} ${activeItem}`,
          key, "Item is no longer active.");
      case "restore":
        return write(`INSERT INTO grocery_items(household_id, store_id, name, quantity_text, notes, status, added_by_user_id)
          SELECT g.household_id, g.store_id, g.name, g.quantity_text, g.notes, 'active', ?
          FROM grocery_items g JOIN stores s ON s.id = g.store_id
          WHERE g.household_id = ? AND g.id = ? AND g.status = 'purchased' AND s.archived = 0`,
          [member.ID, ...key], "This purchase or its store is unavailable.");
    }
  }
  if (path === "/stores") {
    return write(`INSERT INTO stores(household_id, name, created_by_user_id) VALUES (?, ?, ?)
      ON CONFLICT DO NOTHING`, [household, required("name", "Store name"), member.ID], "An active store already has that name.");
  }
  const store = path.match(/^\/stores\/(\d+)\/archive$/);
  if (store) {
    return write(`UPDATE stores SET archived = 1, updated_at = ${now}
      WHERE household_id = ? AND id = ? AND archived = 0 AND NOT EXISTS (
        SELECT 1 FROM grocery_items WHERE store_id = stores.id AND status = 'active'
      )`, [household, Number(store[1])], "Archive an active store after clearing its shopping list.");
  }
  const remove = path.match(/^\/settings\/members\/(\d+)\/remove$/);
  if (path === "/settings/members/invite" || remove) {
    if (member.Role !== "owner") throw new RequestError(403, "Only the household owner can manage members.");
    if (remove) {
      return write("DELETE FROM household_memberships WHERE household_id = ? AND user_id = ? AND role = 'member'",
        [household, Number(remove[1])], "Member not found.");
    }
    const email = required("email", "Email").toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new RequestError(400, "Enter a valid email address.");
    return write(`INSERT INTO household_invites(household_id, email, invited_by_user_id)
      SELECT ?, ?, ? WHERE NOT EXISTS (
        SELECT 1 FROM users u JOIN household_memberships m ON m.user_id = u.id
        WHERE u.email = ? AND m.household_id = ?
      ) ON CONFLICT DO NOTHING`, [household, email, member.ID, email, household],
      "That email already belongs to a member or has a pending invitation.");
  }
  throw new RequestError(404, "Action not found.");
}

function mutationReturn(path, form) {
  if (path.startsWith("/settings/members/")) return "/settings/members";
  if (path.startsWith("/stores")) return "/stores";
  if (path.endsWith("/restore")) return "/history";
  const focus = String(form.get("redirect_to") ?? "");
  return /^\/stores\/\d+\/focus$/.test(focus) ? focus : "/";
}

export async function handleRequest(request, env, assets) {
  const url = new URL(request.url);
  const path = url.pathname;
  const asyncRequest = request.headers.get("X-FridgeFlow-Async") === "1";
  try {
    if (request.method === "GET") {
      if (Object.hasOwn(assets, path)) {
        const [type, content] = assets[path];
        return respond(Uint8Array.from(atob(content), (char) => char.charCodeAt(0)), 200, type);
      }
      if (path === "/healthz") {
        await env.DB.prepare("SELECT id FROM households LIMIT 1").first();
        return respond("ok");
      }
    } else if (request.method === "POST") {
      // Browser form submissions and fetch both send Origin on same-origin POSTs.
      if (request.headers.get("Origin") !== url.origin) return respond("Invalid request origin.", 403);
    } else {
      return respond("Method not allowed.", 405);
    }
    const identity = readIdentity(request);
    if (!identity) {
      if (request.method !== "GET" || asyncRequest) return respond("Sign in to continue.", 401);
      return render("login", {
        Title: "Sign in",
        SignInPath: "/signin-with-chatgpt?return_to=" + encodeURIComponent(path === "/login" || path.startsWith("//") ? "/" : path),
      });
    }
    const member = await currentMember(env.DB, identity, env.FRIDGEFLOW_OWNER_EMAIL?.trim().toLowerCase());
    if (!member) {
      if (request.method !== "GET" || asyncRequest) return respond("Household access required.", 403);
      return render("unauthorized", { Title: "Household access" }, 403);
    }
    if (request.method === "GET") return path === "/login" ? redirect("/") : await readPage(url, env.DB, member);
    let form;
    try {
      form = await request.formData();
    } catch {
      return respond("Invalid form.", 400);
    }
    const target = mutationReturn(path, form);
    try {
      await mutate(env.DB, member, path, form);
      return asyncRequest ? respond(null, 204) : redirect(target);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      return asyncRequest || error.status === 404 ? respond(error.message, error.status)
        : redirect(target + "?error=" + encodeURIComponent(error.message));
    }
  } catch (error) {
    console.error(error);
    return respond("FridgeFlow could not complete this request.", 500);
  }
}
