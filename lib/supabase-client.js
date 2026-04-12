// lib/supabase-client.js
// Supabase client singleton — imports credentials from chess-config.js (gitignored)
// To set up: copy chess-config.example.js → chess-config.js and fill in your values.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../chess-config.js';

if (SUPABASE_URL === 'REPLACE_ME' || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.warn(
    '[64Squares] Supabase not configured. ' +
    'Copy chess-config.example.js → chess-config.js and fill in your project URL and anon key.'
  );
}

export const supabase = createClient(
  SUPABASE_URL === 'REPLACE_ME' ? 'https://placeholder.supabase.co' : SUPABASE_URL,
  SUPABASE_ANON_KEY === 'REPLACE_ME' ? 'placeholder' : SUPABASE_ANON_KEY
);
