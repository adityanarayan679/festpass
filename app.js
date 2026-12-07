(() => {
  "use strict";
  const CFG = window.FESTPASS_CONFIG || {};
  const API = window.FP;
  const EVENTS = window.FP_EVENTS;
  const KEYS = { CART: "festpass_cart_v2", CODES: "festpass_codes_v2" };

  const CAT = {
    Coding:   { color: "#ffd23f", icon: '<path d="M22 18 8 32l14 14M42 18l14 14-14 14M36 12 28 52"/>' },
    Design:   { color: "#ff9ec7", icon: '<path d="M10 54 14 40 42 12l10 10-28 28ZM36 18l10 10M10 54l12-3"/>' },
    "AI/ML":  { color: "#b8a7ff", icon: '<path d="M14 32 32 14l18 18-18 18ZM14 32h36M32 14v36"/><circle cx="14" cy="32" r="5"/><circle cx="32" cy="14" r="5"/><circle cx="50" cy="32" r="5"/><circle cx="32" cy="50" r="5"/>' },
    Security: { color: "#6fe3b0", icon: '<rect x="13" y="28" width="38" height="26" rx="5"/><path d="M21 28v-8a11 11 0 0 1 22 0v8M32 38v7"/>' },
  };

  // ---------- helpers ----------
  const load = (k, d) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (id) => document.getElementById(id);
  const fmt = (iso) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  const byId = (id) => EVENTS.find((e) => e.id === id);

  let toastTimer;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), 4200);
  }

  // ---------- state ----------
  let cartIds = load(KEYS.CART, []).filter((id) => byId(id));
  let myCodes = load(KEYS.CODES, []);
  let passes = {};
  let seats = {};
  let activeCategory = "All";
  let query = "";
  let lastAdded = null;
  let submitting = false;

  // ---------- banner ----------
  const banner = $("mode-banner");
  if (API.mode === "demo") {
    banner.innerHTML = "<b>Demo mode:</b> not connected to a database yet. Everything you enter stays in this browser only.";
    banner.classList.remove("hidden");
  } else if (API.mode === "error") {
    banner.textContent = "Couldn't load the database library. Check your internet connection and reload.";
    banner.classList.add("err");
    banner.classList.remove("hidden");
  }

  if (API.mode === "demo") $("demo-pay-note").classList.remove("hidden");

  // ---------- events ----------
  function renderCatalog() {
    const q = query.trim().toLowerCase();
    const list = EVENTS.filter((e) =>
      (activeCategory === "All" || e.category === activeCategory) &&
      (!q || e.title.toLowerCase().includes(q) || e.description.toLowerCase().includes(q) || e.venue.toLowerCase().includes(q)));
    if (!list.length) {
      $("events-grid").innerHTML = `<div class="empty-state"><span class="scrawl">hmm, nothing here</span>No events match “${esc(query)}”.</div>`;
      return;
    }
    const days = [...new Set(list.map((e) => e.day))];
    $("events-grid").innerHTML = days.map((day) => {
      const dayEvents = list.filter((e) => e.day === day);
      const slabs = dayEvents.map((evt) => {
        const inCart = cartIds.includes(evt.id);
        const left = Math.max(0, evt.capacity - (seats[evt.id] || 0));
        const soldOut = left === 0;
        const low = left <= evt.capacity * 0.2;
        const filled = soldOut ? 0 : Math.max(1, Math.round((left / evt.capacity) * 10));
        const dots = Array.from({ length: 10 }, (_, i) => `<i class="${i < filled ? "f" : ""}"></i>`).join("");
        const cat = CAT[evt.category];
        const [hm, ap] = evt.time.split(" ");
        return `
        <article class="slab ${inCart ? "on" : ""} ${evt.id === lastAdded ? "fresh" : ""}" style="--bg:${cat.color}">
          <div class="doodle" aria-hidden="true"><svg viewBox="0 0 64 64">${cat.icon}</svg></div>
          ${inCart ? `<div class="stamp">In!</div>` : ""}
          <div class="slab-top">
            <div><div class="slab-time">${esc(hm)}<small>${esc(ap)}</small></div><div class="slab-cat">${esc(evt.category)}</div></div>
            <span class="slab-price">₹${evt.price}</span>
          </div>
          <h3>${esc(evt.title)}</h3>
          <p>${esc(evt.description)}</p>
          <div class="slab-meta">
            <span class="where"><svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>${esc(evt.venue)}</span>
            <span class="seatrow"><span class="seats ${low ? "low" : ""}">${soldOut ? "Sold out" : left + " seats left"}</span><span class="dots ${low ? "low" : ""}" aria-hidden="true">${dots}</span></span>
          </div>
          <button type="button" class="slab-btn" data-toggle-cart="${evt.id}" ${soldOut ? "disabled" : ""}>${soldOut ? "Sold out" : inCart ? "Remove from cart" : "Add to cart"}</button>
        </article>`;
      }).join("");
      return `<section class="day"><div class="day-head"><h2>${esc(day)}</h2><span class="scrawl">${dayEvents.length} ${dayEvents.length === 1 ? "event" : "events"} this day →</span></div><div class="slabs">${slabs}</div></section>`;
    }).join("");
  }

  // ---------- cart ----------
  function renderCart() {
    const sel = cartIds.map(byId).filter(Boolean);
    const total = sel.reduce((s, e) => s + e.price, 0);
    $("cart-badge").textContent = sel.length;
    $("cart-badge").hidden = sel.length === 0;
    $("cart-total").textContent = `₹${total}`;
    $("pay-amount").textContent = `₹${total}`;
    $("checkout-btn").disabled = sel.length === 0 || submitting;
    renderCartBar();
    $("cart-bar-count").textContent = `${sel.length} ${sel.length === 1 ? "event" : "events"}`;
    $("cart-bar-total").textContent = `₹${total}`;

    // "Pay in your UPI app" button (needs UPI_ID in config.js). Only shown on touch devices by CSS.
    const link = $("upi-link"), copyBtn = $("copy-upi");
    if (CFG.UPI_ID && total > 0) {
      const enc = encodeURIComponent;
      link.href = `upi://pay?pa=${enc(CFG.UPI_ID).replace(/%40/g, "@")}&pn=${enc(CFG.PAYEE_NAME || "FestPass")}&am=${total.toFixed(2)}&cu=INR&tn=${enc("FestPass tickets")}`;
      link.textContent = `Pay ₹${total} in your UPI app`;
      link.classList.remove("hidden");
      copyBtn.classList.remove("hidden");
    } else { link.classList.add("hidden"); copyBtn.classList.add("hidden"); }

    $("cart-items").innerHTML = sel.length
      ? sel.map((e) => `
        <div class="cart-item" style="--c:${CAT[e.category].color}">
          <div class="cart-item-info"><strong>${esc(e.title)}</strong><span class="muted small">${esc(e.day)} · ${esc(e.time)} · ₹${e.price}</span></div>
          <button type="button" class="text-btn" data-remove-cart="${e.id}">Remove</button>
        </div>`).join("")
      : `<p class="muted small">Your cart is empty. Add an event to get started.</p>`;
  }

  // ---------- passes ----------
  function passHtml(code) {
    const p = passes[code];
    if (!p) {
      return `<article class="ticket-card rejected"><div class="ticket-top"><span class="ticket-id">${esc(code)}</span><span class="status-pill status-rejected">Not found</span></div>
        <div class="ticket-body"><div class="ticket-details"><p>No ticket with this code exists.</p></div></div>
        <div class="ticket-actions"><button type="button" class="secondary-btn" data-forget="${esc(code)}">Remove from this list</button></div></article>`;
    }
    const used = p.checked_in;
    const state = used ? "used" : p.status;
    const pill = { pending: "Payment to be confirmed", paid: "Valid", rejected: "Payment not found", used: "Checked in" }[state];
    const qr = p.status !== "rejected"
      ? `<div class="qr-box" id="qr-${esc(code)}"></div>`
      : `<div class="qr-box locked">This registration was rejected</div>`;
    const note = p.status === "pending"
      ? `<div class="note">Payment isn’t confirmed yet. At the entrance, show your UPI payment so a volunteer can confirm it, then they’ll scan this QR.</div>`
      : p.status === "rejected"
      ? `<div class="note">The organisers rejected this registration. Contact them if you think that’s a mistake.</div>` : "";
    return `
      <article class="ticket-card ${state}">
        <div class="ticket-top"><span class="ticket-id">${esc(p.ticket_code)}</span><span class="status-pill status-${p.status === "paid" && !used ? "valid" : state}">${pill}</span></div>
        <div class="ticket-body">
          <div class="ticket-details">
            <p><strong>${esc(p.name)}</strong> (${esc(p.roll_no)})</p>
            <p>₹${p.amount} · ${p.events.length} ${p.events.length === 1 ? "event" : "events"}</p>
            <ul class="ticket-events-list">${p.events.map((id) => { const e = byId(id); return e ? `<li style="--c:${CAT[e.category].color}">${esc(e.title)}</li>` : ""; }).join("")}</ul>
            ${note}
          </div>
          ${qr}
        </div>
        ${used ? `<div class="void"><b>Used</b><small>${esc(fmt(p.checked_in_at))}</small></div>` : ""}
        <div class="ticket-actions">
          <button type="button" class="secondary-btn" data-copy-id="${esc(p.ticket_code)}">Copy code</button>
          ${p.status !== "rejected" ? `<button type="button" class="secondary-btn" data-download-qr="${esc(p.ticket_code)}">Save QR</button>` : ""}
          <button type="button" class="secondary-btn" data-forget="${esc(p.ticket_code)}">Remove</button>
        </div>
      </article>`;
  }

  function renderTickets() {
    $("tickets-badge").textContent = myCodes.length;
    $("tickets-badge").hidden = myCodes.length === 0;
    $("tickets-empty").classList.toggle("hidden", myCodes.length > 0);
    $("tickets-grid").innerHTML = myCodes.map(passHtml).join("");
    myCodes.forEach((code) => {
      const p = passes[code];
      const box = $(`qr-${code}`);
      if (!p || !box) return;
      box.innerHTML = "";
      if (typeof QRCode !== "undefined") {
        new QRCode(box, { text: JSON.stringify({ id: p.ticket_code }), width: 118, height: 118, colorDark: "#14141f", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.M });
      } else box.textContent = p.ticket_code;
    });
  }

  async function refreshSeats() { try { seats = await API.seatsTaken(); } catch {} }
  async function refreshPasses() {
    if (myCodes.length) {
      const res = await Promise.all(myCodes.map((c) => API.getPass(c).catch(() => undefined)));
      res.forEach((p, i) => { if (p !== undefined) passes[myCodes[i]] = p; });
    }
    renderTickets();
  }

  function switchTab(name) {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${name}`));
    window.scrollTo({ top: 0 });
    if (name === "tickets") refreshPasses();
    if (name === "store") refreshSeats().then(renderCatalog);
  }

  // ---------- events wiring ----------
  document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
  $("search-input").addEventListener("input", (e) => { query = e.target.value; renderCatalog(); });
  $("category-filters").addEventListener("click", (e) => {
    const pill = e.target.closest(".pill");
    if (!pill) return;
    activeCategory = pill.dataset.category;
    document.querySelectorAll("#category-filters .pill").forEach((p) => p.classList.toggle("active", p === pill));
    renderCatalog();
  });

  $("events-grid").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-toggle-cart]");
    if (!btn) return;
    const id = btn.dataset.toggleCart;
    if (cartIds.includes(id)) { cartIds = cartIds.filter((x) => x !== id); lastAdded = null; }
    else { cartIds.push(id); lastAdded = id; }
    save(KEYS.CART, cartIds);
    renderCatalog(); renderCart();
  });
  $("cart-items").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-cart]");
    if (!btn) return;
    cartIds = cartIds.filter((x) => x !== btn.dataset.removeCart);
    lastAdded = null;
    save(KEYS.CART, cartIds);
    renderCatalog(); renderCart();
  });
  $("clear-cart-btn").addEventListener("click", () => {
    if (!cartIds.length) return;
    cartIds = []; lastAdded = null; save(KEYS.CART, cartIds);
    renderCatalog(); renderCart();
    toast("Cart cleared.");
  });

  $("upi-link").addEventListener("click", () => {
    toast("Opening your UPI app. After you pay, come back here and tap “Get my pass”.");
    // if the browser stays in front, no UPI app took the link: tell the user what to do instead
    let left = false;
    const onHide = () => { if (document.hidden) left = true; };
    document.addEventListener("visibilitychange", onHide);
    setTimeout(() => {
      document.removeEventListener("visibilitychange", onHide);
      if (!left) toast("No UPI app opened? Copy the UPI ID or scan the QR with another phone.");
    }, 2500);
  });
  $("copy-upi").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(CFG.UPI_ID); toast(`UPI ID copied. Paste it in your UPI app and pay the exact amount.`); }
    catch { toast(`UPI ID: ${CFG.UPI_ID}`); }
  });

  $("checkout-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!cartIds.length || submitting) return;
    const utr = $("payment-utr").value.replace(/\s/g, "");
    if (utr && !/^\d{12}$/.test(utr)) {
      toast("The transaction ID must be exactly 12 digits, or leave it empty.");
      document.querySelector(".utr-opt").open = true; $("payment-utr").focus(); return;
    }
    submitting = true;
    $("checkout-btn").textContent = "Getting your pass…";
    renderCart();
    try {
      const res = await API.register({ name: $("attendee-name").value, email: $("attendee-email").value, roll: $("attendee-roll").value, events: cartIds.slice(), utr });
      myCodes.unshift(res.ticket_code); save(KEYS.CODES, myCodes);
      cartIds = []; lastAdded = null; save(KEYS.CART, cartIds);
      $("checkout-form").reset();
      await Promise.all([refreshSeats(), refreshPasses()]);
      renderCatalog(); renderCart();
      switchTab("tickets");
      toast(`You\u2019re registered. Ticket ${res.ticket_code} is ready; payment is confirmed at the entrance.`);
    } catch (err) {
      toast(API.friendly(err));
    } finally {
      submitting = false;
      $("checkout-btn").textContent = "Get my pass";
      renderCart();
    }
  });

  $("tickets-grid").addEventListener("click", async (e) => {
    const copy = e.target.closest("[data-copy-id]");
    const dl = e.target.closest("[data-download-qr]");
    const forget = e.target.closest("[data-forget]");
    if (copy) {
      const id = copy.dataset.copyId;
      try { await navigator.clipboard.writeText(id); toast(`Copied ${id}.`); } catch { toast(`Ticket code: ${id}`); }
    } else if (dl) {
      const id = dl.dataset.downloadQr;
      const box = $(`qr-${id}`);
      const canvas = box && box.querySelector("canvas");
      const img = box && box.querySelector("img");
      const href = canvas ? canvas.toDataURL("image/png") : img && img.src;
      if (!href) { toast("QR image isn't ready yet."); return; }
      const a = document.createElement("a");
      a.href = href; a.download = `${id}.png`; document.body.appendChild(a); a.click(); a.remove();
    } else if (forget) {
      myCodes = myCodes.filter((c) => c !== forget.dataset.forget);
      save(KEYS.CODES, myCodes);
      renderTickets();
      toast("Removed from this device. The ticket itself still exists.");
    }
  });

  $("refresh-btn").addEventListener("click", async () => { await refreshPasses(); toast("Status updated."); });
  $("lookup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = $("lookup-code").value.trim().toUpperCase();
    if (!code) return;
    try {
      const p = await API.getPass(code);
      if (!p) { toast("No ticket found with that code."); return; }
      if (!myCodes.includes(p.ticket_code)) { myCodes.unshift(p.ticket_code); save(KEYS.CODES, myCodes); }
      passes[p.ticket_code] = p;
      $("lookup-code").value = "";
      renderTickets();
    } catch (err) { toast(API.friendly(err)); }
  });

  // tilt + shine on passes (mouse only)
  $("tickets-grid").addEventListener("pointermove", (e) => {
    const card = e.target.closest(".ticket-card");
    if (!card || e.pointerType === "touch") return;
    const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    card.classList.add("tilting");
    card.style.setProperty("--rx", ((0.5 - y) * 12).toFixed(2) + "deg");
    card.style.setProperty("--ry", ((x - 0.5) * 14).toFixed(2) + "deg");
    card.style.setProperty("--mx", (x * 100).toFixed(1) + "%");
    card.style.setProperty("--my", (y * 100).toFixed(1) + "%");
    card.style.setProperty("--mx-n", x.toFixed(3));
    card.style.setProperty("--my-n", y.toFixed(3));
  });
  $("tickets-grid").addEventListener("pointerout", (e) => {
    const card = e.target.closest(".ticket-card");
    if (!card || card.contains(e.relatedTarget)) return;
    card.classList.remove("tilting");
    card.style.removeProperty("--rx"); card.style.removeProperty("--ry");
  });

  setInterval(() => {
    if ($("tab-tickets").classList.contains("active") && myCodes.length && !document.hidden) refreshPasses();
  }, 20000);

  // hide the floating "jump to cart" bar while the cart itself is on screen
  let cartInView = false;
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((en) => { cartInView = en[0].isIntersecting; renderCartBar(); }, { threshold: 0.15 }).observe($("cart-panel"));
  }
  function renderCartBar() { $("cart-bar").classList.toggle("hidden", cartIds.length === 0 || cartInView); }

  // ---------- boot ----------
  renderCatalog(); renderCart(); renderTickets();
  refreshSeats().then(renderCatalog);
  refreshPasses();
})();
