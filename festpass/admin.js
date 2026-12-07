(() => {
  "use strict";
  const API = window.FP;
  const EVENTS = window.FP_EVENTS;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "");
  const title = (id) => (EVENTS.find((e) => e.id === id) || { title: id }).title;

  let rows = [];
  let status = "all";
  let query = "";
  let refreshTimer = null;

  let toastTimer;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), 4200);
  }

  // ---------- banner ----------
  const banner = $("mode-banner");
  if (API.mode === "demo") {
    banner.innerHTML = "<b>Demo mode:</b> no database connected, nothing here is secure. Sign in with <b>admin@demo.test</b> / <b>demo</b>.";
    banner.classList.remove("hidden");
    $("login-hint").textContent = "Demo login: admin@demo.test / demo";
  } else if (API.mode === "error") {
    banner.textContent = "Couldn't load the database library. Check your internet connection and reload.";
    banner.classList.add("err");
    banner.classList.remove("hidden");
  }

  // ---------- auth ----------
  async function showDash() {
    $("login-view").classList.add("hidden");
    $("dash-view").classList.remove("hidden");
    $("signout-btn").classList.remove("hidden");
    await reload();
    clearInterval(refreshTimer);
    refreshTimer = setInterval(() => { if (!document.hidden && !$("atab-regs").classList.contains("hidden")) reload(true); }, 30000);
  }
  function showLogin() {
    clearInterval(refreshTimer);
    $("dash-view").classList.add("hidden");
    $("login-view").classList.remove("hidden");
    $("signout-btn").classList.add("hidden");
  }

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("login-error").textContent = "";
    $("login-btn").disabled = true;
    try {
      await API.admin.signIn($("login-email").value, $("login-password").value);
      if (!(await API.admin.isAdmin())) {
        await API.admin.signOut();
        $("login-error").textContent = "This account isn't an admin.";
      } else {
        $("login-password").value = "";
        await showDash();
      }
    } catch (err) {
      $("login-error").textContent = API.friendly(err);
    } finally {
      $("login-btn").disabled = false;
    }
  });
  $("signout-btn").addEventListener("click", async () => { await API.admin.signOut(); rows = []; showLogin(); });

  // ---------- data ----------
  async function reload(silent) {
    try {
      rows = await API.admin.list();
      renderStats(); renderTable();
      if (!silent) toast("Loaded " + rows.length + " registrations.");
    } catch (err) {
      toast(API.friendly(err));
    }
  }

  function renderStats() {
    const paid = rows.filter((r) => r.status === "paid");
    $("stat-total").textContent = rows.length;
    $("stat-pending").textContent = rows.filter((r) => r.status === "pending").length;
    $("stat-paid").textContent = "₹" + paid.reduce((s, r) => s + r.amount, 0);
    $("stat-paid-label").textContent = `Collected (${paid.length} paid)`;
    $("stat-in").textContent = rows.filter((r) => r.checked_in).length;
  }

  function filtered() {
    const q = query.trim().toLowerCase();
    return rows.filter((r) =>
      (status === "all" || r.status === status) &&
      (!q || [r.name, r.email, r.roll_no, r.utr, r.ticket_code].some((v) => String(v ?? "").toLowerCase().includes(q))));
  }

  function renderTable() {
    const list = filtered();
    if (!list.length) {
      $("reg-body").innerHTML = `<tr><td colspan="8" class="empty-row">Nothing here.</td></tr>`;
      return;
    }
    $("reg-body").innerHTML = list.map((r) => {
      const acts = r.status === "pending"
        ? `<button class="secondary-btn" data-act="paid" data-id="${r.id}">Mark paid</button><button class="danger-btn" data-act="rejected" data-id="${r.id}">Reject</button>`
        : `<button class="secondary-btn" data-act="pending" data-id="${r.id}">${r.status === "paid" ? "Undo" : "Re-open"}</button>`;
      return `<tr>
        <td>${esc(fmt(r.created_at))}</td>
        <td><strong>${esc(r.name)}</strong><span class="mini">${esc(r.roll_no)}</span><span class="mini">${esc(r.email)}</span></td>
        <td>${r.events.map((id) => esc(title(id))).join("<br>")}</td>
        <td>₹${r.amount}</td>
        <td class="mono">${r.utr ? esc(r.utr) : `<span class="mini">not given</span>`}</td>
        <td class="mono">${esc(r.ticket_code)}${r.checked_in ? `<span class="mini">in ${esc(fmt(r.checked_in_at))}</span>` : ""}</td>
        <td><span class="st st-${r.status}">${r.status[0].toUpperCase() + r.status.slice(1)}</span></td>
        <td><div class="row-actions">${acts}</div></td></tr>`;
    }).join("");
  }

  $("status-chips").addEventListener("click", (e) => {
    const c = e.target.closest(".chip");
    if (!c) return;
    status = c.dataset.status;
    document.querySelectorAll("#status-chips .chip").forEach((x) => x.classList.toggle("active", x === c));
    renderTable();
  });
  $("reg-search").addEventListener("input", (e) => { query = e.target.value; renderTable(); });
  $("reload-btn").addEventListener("click", () => reload());

  $("reg-body").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    b.disabled = true;
    try {
      await API.admin.setStatus([b.dataset.id], b.dataset.act);
      await reload(true);
    } catch (err) { toast(API.friendly(err)); b.disabled = false; }
  });

  // ---------- bulk verify ----------
  $("bulk-btn").addEventListener("click", async () => {
    const found = [...new Set(($("bulk-input").value.match(/\b\d{12}\b/g) || []))];
    const out = $("bulk-result");
    if (!found.length) { out.textContent = "No 12-digit transaction IDs found in what you pasted."; return; }
    const pending = rows.filter((r) => r.status === "pending" && r.utr);
    const hits = pending.filter((r) => found.includes(r.utr));
    const missing = found.filter((u) => !pending.some((r) => r.utr === u));
    if (!hits.length) { out.textContent = `None of the ${found.length} IDs match a pending registration.`; return; }
    const total = hits.reduce((s, r) => s + r.amount, 0);
    if (!confirm(`Mark ${hits.length} registration(s) worth ₹${total} as paid?\n\nCheck that each amount on your statement matches.`)) return;
    try {
      await API.admin.setStatus(hits.map((r) => r.id), "paid");
      await reload(true);
      out.textContent = `Marked ${hits.length} as paid (₹${total}). ` + (missing.length ? `${missing.length} ID(s) matched no pending registration: ${missing.join(", ")}` : "Every ID matched.");
      $("bulk-input").value = "";
    } catch (err) { out.textContent = API.friendly(err); }
  });

  // ---------- CSV export ----------
  const cell = (v) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;      // stop spreadsheet formula injection
    return `"${s.replace(/"/g, '""')}"`;
  };
  $("csv-btn").addEventListener("click", () => {
    const list = filtered();
    if (!list.length) { toast("Nothing to export."); return; }
    const head = ["Ticket code", "Name", "Roll number", "Email", "Events", "Amount (INR)", "UTR", "Status", "Submitted at", "Verified at", "Checked in", "Checked in at"];
    const lines = [head.map(cell).join(",")].concat(list.map((r) => [
      r.ticket_code, r.name, r.roll_no, r.email, r.events.map(title).join("; "), r.amount, r.utr, r.status,
      r.created_at, r.verified_at || "", r.checked_in ? "yes" : "no", r.checked_in_at || "",
    ].map(cell).join(",")));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `festpass-registrations-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ---------- tabs ----------
  document.querySelectorAll("[data-atab]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-atab]").forEach((x) => x.classList.toggle("active", x === b));
    $("atab-regs").classList.toggle("hidden", b.dataset.atab !== "regs");
    $("atab-gate").classList.toggle("hidden", b.dataset.atab !== "gate");
    if (b.dataset.atab !== "gate") stopCamera();
    else $("scan-input").focus();
  }));

  // ---------- gate ----------
  function burst(el) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !el.animate) return;
    const r = el.getBoundingClientRect();
    const colors = ["#ffd23f", "#ff9ec7", "#b8a7ff", "#6fe3b0", "#2340ff", "#ffffff"];
    for (let i = 0; i < 46; i++) {
      const p = document.createElement("div");
      p.className = "confetti";
      p.style.background = colors[i % colors.length];
      p.style.borderRadius = i % 3 === 0 ? "50%" : "2px";
      p.style.left = r.left + r.width * (0.2 + Math.random() * 0.6) + "px";
      p.style.top = r.top + 30 + "px";
      document.body.appendChild(p);
      const dx = (Math.random() - 0.5) * 520, rise = 140 + Math.random() * 220;
      p.animate([
        { transform: "translate(0,0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx * 0.6}px,${-rise}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${dx}px,${rise * 0.9}px) rotate(${Math.random() * 720}deg)`, opacity: 0 },
      ], { duration: 1100 + Math.random() * 700, easing: "cubic-bezier(.2,.7,.4,1)" }).onfinish = () => p.remove();
    }
  }

  function extractCode(raw) {
    const t = String(raw || "").trim();
    try { const j = JSON.parse(t); if (j && j.id) return String(j.id).toUpperCase(); } catch {}
    return t.toUpperCase();
  }

  async function verify(raw, confirm) {
    const code = extractCode(raw);
    if (!code) return;
    const box = $("scan-result");
    box.classList.remove("hidden", "valid", "duplicate", "invalid");
    box.style.animation = "none"; void box.offsetWidth; box.style.animation = "";
    let r;
    try { r = await API.admin.checkIn(code, !!confirm); }
    catch (err) { box.classList.add("invalid"); box.innerHTML = `<strong>Error</strong><p>${esc(API.friendly(err))}</p>`; return; }

    const who = r.name ? `${esc(r.name)} (${esc(r.roll_no)})` : "";
    if (r.result === "ok") {
      box.classList.add("valid");
      box.innerHTML = `<strong>Welcome in!</strong><p>${who} · ${(r.events || []).map((id) => esc(title(id))).join(", ")}${r.confirmed_now ? ` · <b>₹${r.amount} marked as received</b>` : ""}</p>`;
      burst(box);
      loadQuiet();
    } else if (r.result === "already") {
      box.classList.add("duplicate");
      box.innerHTML = `<strong>Already in</strong><p>${who} was checked in at <b>${esc(fmt(r.checked_in_at))}</b>. Don't let a second person in on this pass.</p>`;
    } else if (r.result === "pending") {
      box.classList.add("duplicate");
      box.innerHTML = `<strong>Collect ₹${r.amount}</strong><p>${who}: payment isn't confirmed yet. Look for it in your UPI app (amount, time, sender name). A screenshot from the attendee isn't proof.</p>
        <div class="row-actions" style="margin-top:14px"><button type="button" class="primary-btn" data-confirm="${esc(code)}">Payment received: let in</button><button type="button" class="secondary-btn" data-dismiss>Not paid: turn away</button></div>`;
    } else if (r.result === "rejected") {
      box.classList.add("invalid");
      box.innerHTML = `<strong>Rejected</strong><p>${who}: this payment was rejected. No entry.</p>`;
    } else {
      box.classList.add("invalid");
      box.innerHTML = `<strong>Nope.</strong><p>No pass found with code <code>${esc(code)}</code>.</p>`;
    }
  }
  $("scan-result").addEventListener("click", (e) => {
    const c = e.target.closest("[data-confirm]");
    if (c) { c.disabled = true; verify(c.dataset.confirm, true); return; }
    if (e.target.closest("[data-dismiss]")) $("scan-result").classList.add("hidden");
  });
  async function loadQuiet() { try { rows = await API.admin.list(); renderStats(); renderTable(); } catch {} }

  $("verify-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("scan-input").value;
    $("scan-input").value = "";
    verify(v);
  });

  // camera: uses the browser's built-in QR reader when it has one (Chrome on Android),
  // otherwise falls back to the jsQR library so it works in any browser with a camera.
  let stream = null, scanning = false;
  async function startCamera() {
    const hasNative = "BarcodeDetector" in window;
    const hasFallback = typeof window.jsQR === "function";
    if (!hasNative && !hasFallback) { toast("Couldn't load the QR reader. Check your internet connection, or type the ticket code."); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast("The camera needs a secure page (https or localhost). Type the ticket code instead."); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } });
    } catch (err) {
      toast(err && err.name === "NotFoundError" ? "No camera found on this device." : "Camera permission denied. Allow it in the browser's address bar, then try again.");
      return;
    }
    const video = $("camera-video");
    video.srcObject = stream;
    try { await video.play(); } catch {}
    $("camera-container").classList.remove("hidden");
    $("camera-btn").classList.add("hidden"); $("stop-camera-btn").classList.remove("hidden");

    let detect;
    if (hasNative) {
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      detect = async () => { const c = await detector.detect(video); return c.length ? c[0].rawValue : null; };
    } else {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      detect = async () => {
        if (video.readyState < 2 || !video.videoWidth) return null;
        const scale = Math.min(1, 640 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const r = window.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
        return r ? r.data : null;
      };
    }

    scanning = true;
    let lastScan = 0, lastTry = 0;
    const tick = async () => {
      if (!scanning) return;
      const now = Date.now();
      if (now - lastTry > 120) {
        lastTry = now;
        try {
          const value = await detect();
          if (value && now - lastScan > 3500) { lastScan = now; await verify(value); }
        } catch {}
      }
      requestAnimationFrame(tick);
    };
    tick();
  }
  function stopCamera() {
    scanning = false;
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    $("camera-container").classList.add("hidden");
    $("stop-camera-btn").classList.add("hidden"); $("camera-btn").classList.remove("hidden");
  }
  $("camera-btn").addEventListener("click", startCamera);
  $("stop-camera-btn").addEventListener("click", stopCamera);

  // ---------- boot ----------
  (async () => {
    try {
      if ((await API.admin.session()) && (await API.admin.isAdmin())) await showDash(); else showLogin();
    } catch { showLogin(); }
  })();
})();
