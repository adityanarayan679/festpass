// FestPass settings.
//
// 1. Copy this file to "config.js" (config.js is in .gitignore, so your keys never get committed).
// 2. Fill in the values below from your own Supabase project.
//
// If config.js is missing or the Supabase values are empty, the app runs in DEMO MODE:
// everything works, but data stays in the visitor's browser only.
window.FESTPASS_CONFIG = {
  SUPABASE_URL: "",              // e.g. "https://abcdxyz.supabase.co"   (Supabase: Settings, API)
  SUPABASE_PUBLISHABLE_KEY: "",  // starts with sb_publishable_  (public by design)
                                 // NEVER put a secret key (sb_secret_...) or the service_role key here.
  UPI_ID: "",                    // e.g. "name@okaxis". Turns on the "Pay in your UPI app" button on phones.
  PAYEE_NAME: "FestPass",        // name shown in the UPI app
};
