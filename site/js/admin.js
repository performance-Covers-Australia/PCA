(function () {
  const $ = (id) => document.getElementById(id);
  const show = (id, on) => $(id).classList.toggle("hidden", !on);
  const db = pcaClient();
  const STATUS_LABEL = { awaiting_payment: "Unpaid", paid: "New (paid)", in_production: "Making", shipped: "Shipped", cancelled: "Cancelled" };
  let statusFilter = "active";
  let orders = [];
  let sizes = [];

  if (!db) { show("setup-warning", true); return; }

  // ---------- Auth ----------
  async function route() {
    const { data: { session } } = await db.auth.getSession();
    if (!session) {
      show("login-view", true); show("dash-view", false); show("denied-view", false); show("logout", false);
      $("who").textContent = "";
      return;
    }
    $("who").textContent = session.user.email;
    show("logout", true);
    show("login-view", false);
    const { data: isAdmin } = await db.rpc("is_admin");
    show("denied-view", !isAdmin);
    show("dash-view", !!isAdmin);
    if (isAdmin) { loadOrders(); loadPrices(); }
  }

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("login-email").value.trim();
    const msg = $("login-msg");
    const redirect = location.origin + location.pathname;
    const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect, shouldCreateUser: false } });
    msg.classList.remove("hidden", "error", "ok");
    if (error) {
      msg.classList.add("error");
      msg.textContent = "We couldn't send a link to that email. Check it's the business email that was set up as an admin.";
    } else {
      msg.classList.add("ok");
      msg.textContent = "Check your inbox (and spam folder) for the login link. You can close this tab.";
    }
  });

  $("logout").addEventListener("click", async () => { await db.auth.signOut(); route(); });
  db.auth.onAuthStateChange((event) => { if (event === "SIGNED_IN" || event === "SIGNED_OUT") route(); });

  // ---------- Tabs ----------
  $("view-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    $("view-tabs").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    show("orders-panel", b.dataset.view === "orders");
    show("prices-panel", b.dataset.view === "prices");
  });
  $("status-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    $("status-tabs").querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    statusFilter = b.dataset.status;
    renderOrders();
  });
  $("refresh").addEventListener("click", () => { loadOrders(); loadPrices(); });

  // ---------- Orders ----------
  async function loadOrders() {
    const { data, error } = await db.from("orders").select("*").order("created_at", { ascending: false }).limit(500);
    if (error) { $("orders-body").innerHTML = `<tr><td colspan="7" class="notice error">Couldn't load orders: ${escapeHTML(error.message)}</td></tr>`; return; }
    orders = data;
    renderOrders();
  }

  function renderOrders() {
    const list = orders.filter((o) =>
      statusFilter === "all" ? true :
      statusFilter === "active" ? ["paid", "in_production"].includes(o.status) :
      o.status === statusFilter);
    if (!list.length) { $("orders-body").innerHTML = '<tr><td colspan="7" class="muted">No orders here.</td></tr>'; return; }
    const sizeLabel = (id) => (sizes.find((s) => s.id === id) || {}).label || id;
    $("orders-body").innerHTML = list.map((o) => `
      <tr class="order-row" data-id="${o.id}">
        <td><strong>${escapeHTML(o.order_number)}</strong></td>
        <td>${new Date(o.created_at).toLocaleDateString("en-AU")}</td>
        <td>${escapeHTML(o.customer_name)}</td>
        <td>${escapeHTML(`${o.car_year} ${o.car_make} ${o.car_model}`)}</td>
        <td>${escapeHTML(o.cover_type)} · ${escapeHTML(sizeLabel(o.size_id))}${o.logo_path ? " · logo" : ""}</td>
        <td>${formatAUD(o.amount_cents)}</td>
        <td><span class="badge ${o.status}">${STATUS_LABEL[o.status] || o.status}</span></td>
      </tr>
      <tr class="detail hidden" data-detail="${o.id}"><td colspan="7">
        <div class="detail-grid">
          <div><h4>Contact</h4>${escapeHTML(o.customer_name)}<br><a href="mailto:${escapeHTML(o.email)}">${escapeHTML(o.email)}</a><br><a href="tel:${escapeHTML(o.phone)}">${escapeHTML(o.phone)}</a></div>
          <div><h4>Deliver to</h4>${escapeHTML(o.address_line1)}<br>${o.address_line2 ? escapeHTML(o.address_line2) + "<br>" : ""}${escapeHTML(`${o.suburb} ${o.state} ${o.postcode}`)}</div>
          <div><h4>Notes</h4>${o.notes ? escapeHTML(o.notes).replace(/\n/g, "<br>") : '<span class="muted">None</span>'}</div>
          <div><h4>Logo</h4>${o.logo_path ? `<button class="btn secondary small" data-logo="${escapeHTML(o.logo_path)}" type="button">Open logo</button>` : '<span class="muted">No logo</span>'}</div>
          <div><h4>Paid</h4>${o.paid_at ? new Date(o.paid_at).toLocaleString("en-AU") : '<span class="muted">Not paid</span>'}</div>
          <div><h4>Change status</h4>
            <select data-status-for="${o.id}">
              ${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${k === o.status ? "selected" : ""}>${v}</option>`).join("")}
            </select>
          </div>
        </div>
      </td></tr>`).join("");
  }

  $("orders-body").addEventListener("click", async (e) => {
    const logoBtn = e.target.closest("[data-logo]");
    if (logoBtn) {
      const win = window.open("", "_blank");
      const { data, error } = await db.storage.from("logos").createSignedUrl(logoBtn.dataset.logo, 600, { download: false });
      if (error) { win && win.close(); alert("Couldn't open the logo: " + error.message); return; }
      if (win) win.location = data.signedUrl; else location.href = data.signedUrl;
      return;
    }
    if (e.target.closest("select, a, button")) return;
    const row = e.target.closest("tr.order-row");
    if (row) document.querySelector(`[data-detail="${row.dataset.id}"]`).classList.toggle("hidden");
  });

  $("orders-body").addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-status-for]");
    if (!sel) return;
    const id = sel.dataset.statusFor;
    const o = orders.find((x) => x.id === id);
    if (sel.value === "cancelled" && !confirm("Mark this order as cancelled? This does NOT refund the customer. Do refunds in Stripe.")) { sel.value = o.status; return; }
    const { error } = await db.from("orders").update({ status: sel.value }).eq("id", id);
    if (error) { alert("Couldn't update: " + error.message); sel.value = o.status; return; }
    o.status = sel.value;
    const badge = document.querySelector(`tr.order-row[data-id="${id}"] .badge`);
    badge.className = "badge " + o.status;
    badge.textContent = STATUS_LABEL[o.status];
  });

  // ---------- Prices ----------
  async function loadPrices() {
    const { data, error } = await db.from("sizes").select("*").order("sort");
    if (error) return;
    sizes = data;
    $("prices-body").innerHTML = data.map((s) => `
      <tr data-size="${escapeHTML(s.id)}">
        <td><strong>${escapeHTML(s.label)}</strong></td>
        <td><input type="text" data-f="description" value="${escapeHTML(s.description || "")}" maxlength="200"></td>
        <td><input class="price-input" type="number" min="1" step="0.01" data-f="indoor" value="${(s.indoor_price_cents / 100).toFixed(2)}"></td>
        <td><input class="price-input" type="number" min="1" step="0.01" data-f="outdoor" value="${(s.outdoor_price_cents / 100).toFixed(2)}"></td>
        <td><input type="checkbox" data-f="active" ${s.active ? "checked" : ""} aria-label="Show ${escapeHTML(s.label)}"></td>
      </tr>`).join("");
    renderOrders();
  }

  $("save-prices").addEventListener("click", async () => {
    const msg = $("prices-msg");
    msg.classList.remove("hidden", "error", "ok");
    const rows = [...document.querySelectorAll("#prices-body tr")];
    for (const tr of rows) {
      const indoor = Math.round(parseFloat(tr.querySelector('[data-f="indoor"]').value) * 100);
      const outdoor = Math.round(parseFloat(tr.querySelector('[data-f="outdoor"]').value) * 100);
      if (!(indoor >= 100) || !(outdoor >= 100)) {
        msg.classList.add("error"); msg.textContent = "Every price must be at least $1.00. Nothing was saved."; return;
      }
      tr._update = { indoor_price_cents: indoor, outdoor_price_cents: outdoor, description: tr.querySelector('[data-f="description"]').value.trim(), active: tr.querySelector('[data-f="active"]').checked };
    }
    for (const tr of rows) {
      const { error } = await db.from("sizes").update(tr._update).eq("id", tr.dataset.size);
      if (error) { msg.classList.add("error"); msg.textContent = "Couldn't save: " + error.message; return; }
    }
    msg.classList.add("ok");
    msg.textContent = "Prices saved. Customers will see the new prices straight away.";
    loadPrices();
  });

  route();
})();
