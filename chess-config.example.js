// chess-config.example.js
// ──────────────────────────────────────────────────────────────────────────────
// Copy this file to chess-config.js and fill in your values.
// chess-config.js is gitignored — NEVER commit it.
//
// How to find these values:
//   1. Go to https://supabase.com → your project → Settings → API
//   2. Copy "Project URL" → SUPABASE_URL
//   3. Copy "anon public" key → SUPABASE_ANON_KEY
//
// The anon key is safe to ship in the browser. Row Level Security (RLS)
// controls what users can read/write — see scripts/setup_supabase.sql.
// ──────────────────────────────────────────────────────────────────────────────

export const SUPABASE_URL      = 'https://YOUR_PROJECT_REF.supabase.co';
export const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_PUBLIC_KEY_HERE';
