# FestPass

An event ticketing and QR check-in web application built without a payment gateway or custom backend server. Attendees browse events, pay via UPI, and receive a pass with a unique QR code. Organisers confirm payments, export attendee lists, and scan passes at the gate—where each pass is strictly single-use.

> **Note:** This is a **portfolio project** demonstrating how a college tech fest or community event can handle ticketing with zero hosting costs. It uses simulated sample data (five events at ₹100 each) and has not been deployed for a live commercial event.

## Live Demo

- **Application:** [https://your-username.github.io/festpass](https://your-username.github.io/festpass) *(Replace with your actual GitHub Pages URL)*
- **Demo Admin Credentials:** `admin@demo.test` / `demo` *(Runs entirely in your browser via `localStorage`; see [Demo mode](#demo-mode))*

---

## Features

### For Attendees (`index.html`)
- **Event Discovery:** Browse events grouped by day, filter by category, and search by name or venue.
- **Smart Cart:** Add multiple events to a cart with automatic total calculation.
- **Frictionless UPI Payment:** Pay by scanning a static UPI QR code, or tap **Pay in your UPI app** on mobile devices to deep-link directly into an installed UPI app with the exact amount pre-filled.
- **Instant Pass Generation:** Receive a pass immediately upon registration featuring a unique ticket code (`FP-XXXX-XXXX-XXXX`) and a scannable QR code.
- **Self-Service Status:** Revisit **My passes** anytime to check live ticket status (`Pending`, `Valid`, or `Checked In`).

### For Organisers (`admin.html`)
- **Role-Based Access:** Secure sign-in via Supabase Authentication restricted to authorized admin accounts.
- **Registration Management:** View all registrations with attendee details (name, roll number, email, selected events, amount, timestamp, and payment status).
- **Payment Verification:** Individually mark payments as paid, reject invalid entries, or undo actions with built-in search and status filters.
- **Bulk Verification:** Paste multiple 12-digit UPI Transaction IDs (UTRs) directly from a bank statement to verify payments in batch.
- **CSV Export:** Download attendee lists formatted safely for Excel or Google Sheets.
- **Gate Check-In Scanner:** Scan attendee QR codes using a mobile device camera (with automatic fallback) or manually enter ticket codes for instant validation.

---

## Ticket Lifecycle

```mermaid
flowchart LR
  A["Attendee picks events"] --> B["Pays by UPI"]
  B --> C["Gets pass + QR (pending)"]
  C --> D["Volunteer scans QR at the gate"]
  D --> E{"Already paid?"}
  E -- "Yes" --> H["Admit once"]
  E -- "No" --> F["Check payment in organiser's UPI app"]
  F --> G["Mark paid & admit"]
```

### Why Payment Confirmation is Manual

A static UPI QR code cannot notify a website when funds are transferred. Automating this requires a payment gateway (like Razorpay or Cashfree), which introduces transaction fees, KYC verification, and server-side webhooks. To keep FestPass completely free to host and simple to deploy, payment verification is human-in-the-loop:

1. **Registration:** The attendee pays via UPI and submits the form (providing the 12-digit UTR is optional). The system generates a pass with status `pending`.
2. **Gate Scan:** At the entrance, a volunteer scans the QR code. If the ticket is unpaid, the scanner prompts: **Collect ₹X**.
3. **Verification:** The volunteer verifies the incoming transaction in the organiser's UPI app (matching amount, timestamp, and sender) and taps **Payment received: let in**, which atomically marks the pass as paid and checks the attendee in.
4. **Single-Use Enforcement:** Any subsequent scan of the same QR code is immediately rejected.

---

## Architecture

```
Browser (Static HTML/CSS/JS on GitHub Pages)
        │
        │  Supabase JS Client (Publishable Anon Key)
        ▼
Supabase (PostgreSQL + Auth)
   ├── Tables:     events, registrations, admins
   ├── RPCs:       register_pass, get_pass, seats_taken, check_in_ticket, is_admin
   └── Security:   Row Level Security (RLS) enforced on all tables
```

- **Frontend:** Vanilla HTML, CSS, and JavaScript with zero build steps. Dependencies (`supabase-js`, `qrcodejs`, and `jsQR`) are loaded via CDN.
- **Backend:** Supabase (PostgreSQL database, Auth, and PL/pgSQL RPC functions).
- **Hosting:** GitHub Pages (or any static file host).

### Security Model

Because the frontend code is completely public, all business logic and access controls are enforced at the database layer:

- **Strict Table Isolation:** Public users cannot query or mutate the `registrations` table directly. All public interactions go through three controlled database functions: `register_pass`, `get_pass` (requires knowing the secret ticket code), and `seats_taken`.
- **Database-Enforced Admin Roles:** Only users whose `user_id` exists in the `admins` table can read registrations, update payment statuses, or execute `check_in_ticket`, enforced via Row Level Security (RLS).
- **Server-Side Price Calculation:** Ticket totals are computed inside PostgreSQL using authoritative prices from the `events` table—client-submitted amounts are ignored.
- **Concurrency & Oversell Protection:** Event capacities are verified inside a locked database transaction during registration, preventing race conditions from overselling seats.
- **Atomic Check-Ins:** `check_in_ticket` executes a single atomic update, ensuring two volunteers scanning the same pass simultaneously cannot admit two people.
- **Non-Guessable Ticket Codes:** Codes (`FP-XXXX-XXXX-XXXX`) are generated server-side using PostgreSQL's cryptographic UUID generator.
- **Duplicate UTR Prevention:** Submitted transaction IDs are constrained as unique in the database so a single payment cannot be claimed twice.
- **CSV Injection Mitigation:** Exported CSV cells beginning with `=`, `+`, `-`, or `@` are automatically escaped to prevent spreadsheet formula execution.
- **Safe Client Keys:** `config.js` only uses Supabase's public `anon` key. The `service_role` secret key is never exposed.

---

## Demo Mode

If `config.js` is missing or has empty Supabase credentials, FestPass automatically boots into **Demo Mode**. 

- Uses the exact same UI and application logic, backed by browser `localStorage` instead of PostgreSQL.
- Displays a persistent banner indicating that data is stored locally.
- Allows evaluators to test the entire attendee and admin lifecycle immediately without setting up a database.
- **Demo Credentials:** `admin@demo.test` / `demo`

---

## Local Setup & Deployment

### 1. Database Setup (Supabase)
1. Create a free project at [supabase.com](https://supabase.com).
2. Navigate to the **SQL Editor**, paste the entire contents of `supabase-setup.sql`, and run it to create the tables, RLS policies, and RPC functions.
3. Create an admin account under **Authentication → Users → Add user** (enter an email/password and check **Auto Confirm User**).
4. Disable public sign-ups under **Authentication → Providers → Email** by turning off **Allow new users to sign up**.
5. Grant admin privileges to your user by running the following query in the SQL Editor:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```

### 2. Application Configuration
1. Duplicate `config.example.js` and rename it to `config.js`.
2. Add your Supabase **Project URL** and **Publishable (`anon`) Key** (found under **Project Settings → API**).
3. *(Optional)* Set `UPI_ID` and `PAYEE_NAME` in `config.js` to enable the **Pay in your UPI app** deep-link button on mobile devices. Replace `upi-qr.png` with your own UPI QR code image.

### 3. Run Locally
Serve the root directory using any local HTTP server (do not open `index.html` directly via `file://`):
```bash
# Using Python
python3 -m http.server 8000

# Or using Node.js
npx serve .
```
Open `http://localhost:8000` in your browser.

### 4. Deploy to GitHub Pages
1. Push the repository to GitHub (ensure `config.js` is committed if you want the live site connected to Supabase, as the `anon` key is safe for public clients).
2. Go to **Repository Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**, choose `main` and `/ (root)`, and click **Save**.

---

## Project Structure

| File | Description |
| :--- | :--- |
| `index.html`, `app.js` | Public storefront: event browsing, cart, UPI payment flow, and **My passes** view. |
| `admin.html`, `admin.js` | Organiser dashboard: payment verification, bulk UTR matching, CSV export, and QR gate scanner. |
| `api.js` | Unified data-access layer switching seamlessly between Supabase (live) and `localStorage` (demo). |
| `events.js` | Frontend event catalog metadata (must stay synchronized with the database `events` table). |
| `config.example.js` | Configuration template for Supabase credentials and UPI payee details. |
| `supabase-setup.sql` | Complete PostgreSQL schema, Row Level Security policies, and RPC functions. |
| `style.css` | Responsive styling for both attendee and organiser interfaces. |
| `upi-qr.png` | Static UPI QR code image displayed during checkout. |

---

## Known Limitations

- **Manual Payment Verification:** Checking incoming UPI transfers manually works well for small-to-medium college fests, but can create bottlenecks at the gate during peak entry times.
- **Unpaid Seat Reservations:** Because registration precedes payment confirmation, a user can reserve a seat without paying until an organiser manually rejects the registration.
- **No Transactional Emails:** Attendees must revisit the web app or save their ticket code/QR screenshot to check confirmation status.
- **Browser Camera Variance:** Native `BarcodeDetector` support varies across mobile browsers; `jsQR` provides a canvas-based fallback, and manual code entry is always available.
- **Dual Event Definitions:** Event details exist in both `events.js` and the PostgreSQL `events` table and must be updated together when making changes.

## Future Roadmap

- [ ] **Payment Gateway Integration:** Add Razorpay or Cashfree webhooks to automate payment verification.
- [ ] **Automated Email Passes:** Send confirmation emails with embedded QR codes via Supabase Edge Functions and Resend.
- [ ] **Bot Protection:** Integrate Cloudflare Turnstile on the registration form to prevent spam reservations.
- [ ] **End-to-End Testing:** Add Playwright test suites covering registration, bulk verification, and concurrent gate check-ins.
- [ ] **Volunteer Audit Logs:** Support individual volunteer logins to track which organiser admitted each attendee.
