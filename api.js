// One interface, two backends: Supabase ("live") or a browser-only "demo" so the site works before setup.
(() => {
  "use strict";
  const CFG = window.FESTPASS_CONFIG || {};
  const KEY = CFG.SUPABASE_PUBLISHABLE_KEY || CFG.SUPABASE_ANON_KEY;   // anon = legacy name
  const hasCfg = !!(CFG.SUPABASE_URL && KEY);
  const mode = hasCfg ? (window.supabase ? "live" : "error") : "demo";
  const PRICE = 100;
  const CAPS = {};
  (window.FP_EVENTS || []).forEach((e) => (CAPS[e.id] = e.capacity));

  function friendly(err) {
    const m = String((err && err.message) || err || "");
    if (m.includes("bad_utr")) return "The transaction ID must be exactly 12 digits.";
    if (m.includes("utr_taken")) return "That transaction ID has already been submitted.";
    if (m.includes("sold_out")) return "One of those events just sold out. Refresh and pick again.";
    if (m.includes("bad_events")) return "Pick at least one event.";
    if (m.includes("bad_input")) return "Please check your name, email and roll number.";
    if (m.includes("not_admin")) return "This account isn't an admin.";
    if (m.includes("offline")) return "Can't reach the database. Check your internet connection.";
    if (m.toLowerCase().includes("invalid login")) return "Wrong email or password.";
    return "Something went wrong. Please try again.";
  }

  // ---------------- live (Supabase) ----------------
  const unwrap = ({ data, error }) => { if (error) throw error; return data; };
  let sb = null;
  if (mode === "live") sb = window.supabase.createClient(CFG.SUPABASE_URL, KEY);

  const live = {
    seatsTaken: async () => {
      const o = {};
      (unwrap(await sb.rpc("seats_taken")) || []).forEach((r) => (o[r.event_id] = r.taken));
      return o;
    },
    register: async (f) =>
      unwrap(await sb.rpc("register_pass", { p_name: f.name, p_email: f.email, p_roll: f.roll, p_events: f.events, p_utr: f.utr || null })),
    getPass: async (code) => unwrap(await sb.rpc("get_pass", { p_code: code })),
    admin: {
      session: async () => (await sb.auth.getSession()).data.session,
      signIn: async (email, password) => { unwrap(await sb.auth.signInWithPassword({ email, password })); },
      signOut: async () => { await sb.auth.signOut(); },
      isAdmin: async () => !!unwrap(await sb.rpc("is_admin")),
      list: async () => unwrap(await sb.from("registrations").select("*").order("created_at", { ascending: false })),
      setStatus: async (ids, status) => {
        unwrap(await sb.from("registrations").update({ status, verified_at: status === "paid" ? new Date().toISOString() : null }).in("id", ids));
      },
      checkIn: async (code, confirm) => unwrap(await sb.rpc("check_in_ticket", { p_code: code, p_confirm_payment: !!confirm })),
    },
  };

  // ---------------- demo (this browser only) ----------------
  const DB = "festpass_demo_db_v1", SES = "festpass_demo_admin_v1";
  const read = () => { try { return JSON.parse(localStorage.getItem(DB)) || []; } catch { return []; } };
  const write = (rows) => localStorage.setItem(DB, JSON.stringify(rows));
  const makeCode = () => {
    const h = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    return `FP-${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8, 12)}`;
  };
  const publicView = (r) => ({ ticket_code: r.ticket_code, name: r.name, roll_no: r.roll_no, events: r.events, amount: r.amount, status: r.status, checked_in: r.checked_in, checked_in_at: r.checked_in_at });

  const demo = {
    seatsTaken: async () => {
      const o = {};
      Object.keys(CAPS).forEach((id) => (o[id] = 0));
      read().filter((r) => r.status !== "rejected").forEach((r) => r.events.forEach((id) => { o[id] = (o[id] || 0) + 1; }));
      return o;
    },
    register: async (f) => {
      const utr = String(f.utr || "").trim().toUpperCase() || null;
      if (utr && !/^[0-9]{12}$/.test(utr)) throw new Error("bad_utr");
      const name = String(f.name || "").trim(), roll = String(f.roll || "").trim().toUpperCase(), email = String(f.email || "").trim().toLowerCase();
      if (name.length < 2 || roll.length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("bad_input");
      const events = [...new Set(f.events || [])].filter((id) => CAPS[id]);
      if (!events.length) throw new Error("bad_events");
      const rows = read();
      if (utr && rows.some((r) => r.utr === utr)) throw new Error("utr_taken");
      const taken = await demo.seatsTaken();
      if (events.some((id) => taken[id] >= CAPS[id])) throw new Error("sold_out");
      const row = { id: crypto.randomUUID(), ticket_code: makeCode(), name, email, roll_no: roll, events, amount: events.length * PRICE, utr,
        status: "pending", checked_in: false, checked_in_at: null, verified_at: null, created_at: new Date().toISOString() };
      rows.unshift(row); write(rows);
      return { ticket_code: row.ticket_code, amount: row.amount };
    },
    getPass: async (code) => {
      const r = read().find((x) => x.ticket_code === String(code || "").trim().toUpperCase());
      return r ? publicView(r) : null;
    },
    admin: {
      session: async () => (localStorage.getItem(SES) ? { demo: true } : null),
      signIn: async (email, password) => {
        if (String(email).trim().toLowerCase() === "admin@demo.test" && password === "demo") localStorage.setItem(SES, "1");
        else throw new Error("Invalid login credentials");
      },
      signOut: async () => localStorage.removeItem(SES),
      isAdmin: async () => !!localStorage.getItem(SES),
      list: async () => read(),
      setStatus: async (ids, status) => {
        const rows = read();
        rows.forEach((r) => { if (ids.includes(r.id)) { r.status = status; r.verified_at = status === "paid" ? new Date().toISOString() : null; } });
        write(rows);
      },
      checkIn: async (code, confirm) => {
        const c = String(code || "").trim().toUpperCase();
        const rows = read();
        const r = rows.find((x) => x.ticket_code === c);
        if (!r) return { result: "notfound" };
        const base = { name: r.name, roll_no: r.roll_no, ticket_code: r.ticket_code, events: r.events, amount: r.amount, checked_in_at: r.checked_in_at };
        let confirmedNow = false;
        if (confirm && r.status === "pending") { r.status = "paid"; r.verified_at = new Date().toISOString(); confirmedNow = true; }
        if (r.status === "pending") return { result: "pending", ...base };
        if (r.status === "rejected") return { result: "rejected", ...base };
        if (r.checked_in) return { result: "already", ...base };
        r.checked_in = true; r.checked_in_at = new Date().toISOString(); write(rows);
        return { result: "ok", ...base, checked_in_at: r.checked_in_at, confirmed_now: confirmedNow };
      },
    },
  };

  const offline = () => Promise.reject(new Error("offline"));
  const dead = { seatsTaken: offline, register: offline, getPass: offline,
    admin: { session: async () => null, signIn: offline, signOut: async () => {}, isAdmin: offline, list: offline, setStatus: offline, checkIn: offline } };

  window.FP = { mode, friendly, PRICE, ...(mode === "live" ? live : mode === "demo" ? demo : dead) };
})();
