// =========================================================
// Site settings. These two values come from YOUR Supabase
// project: Project Settings → API (or "Data API").
// The "anon / public" key is SAFE to put here — it is designed
// to be public. NEVER put the "service_role" key or any Stripe
// secret key in this file.
// =========================================================
window.PCA_CONFIG = {
  supabaseUrl: "PASTE_YOUR_SUPABASE_PROJECT_URL_HERE",
  supabaseAnonKey: "PASTE_YOUR_SUPABASE_ANON_PUBLIC_KEY_HERE",

  businessName: "Performance Covers Australia",
  // Largest logo file customers can upload (in megabytes).
  maxLogoMB: 5,
};

window.PCA_CONFIGURED =
  !window.PCA_CONFIG.supabaseUrl.startsWith("PASTE") &&
  !window.PCA_CONFIG.supabaseAnonKey.startsWith("PASTE");

window.pcaClient = function () {
  if (!window.PCA_CONFIGURED) return null;
  return window.supabase.createClient(window.PCA_CONFIG.supabaseUrl, window.PCA_CONFIG.supabaseAnonKey);
};

window.formatAUD = function (cents) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(cents / 100);
};

window.escapeHTML = function (s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
};
