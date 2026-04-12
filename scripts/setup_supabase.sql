-- scripts/setup_supabase.sql
-- Run this once in the Supabase SQL editor to create the schema.
-- Enable Row Level Security on all tables after creation.

-- ── Players ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS players (
  id                TEXT PRIMARY KEY,          -- e.g. 'magnus-carlsen'
  name              TEXT NOT NULL,
  fide_classical    INT,
  fide_rapid        INT,
  fide_blitz        INT,
  title             TEXT,                       -- GM·IM·FM·WGM·WIM·WFM·CM·WCM
  avatar_url        TEXT,
  chess_com_username TEXT,
  lichess_username  TEXT,
  country           TEXT,                       -- ISO 3166-1 alpha-2, e.g. 'NO'
  fide_id           TEXT,
  birth_year        INT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Tournaments ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tournaments (
  id                    TEXT PRIMARY KEY,       -- e.g. 'candidates-2024'
  name                  TEXT NOT NULL,
  category              TEXT NOT NULL DEFAULT 'other', -- world-championship|candidates|gct|olympiad|other
  year                  INT  NOT NULL,
  status                TEXT NOT NULL DEFAULT 'upcoming', -- upcoming|live|completed
  total_rounds          INT,
  current_round         INT  NOT NULL DEFAULT 0,
  lichess_broadcast_id  TEXT,                   -- Lichess Broadcasts tour ID
  type                  TEXT,                   -- round-robin|swiss|knockout
  location              TEXT,
  start_date            DATE,
  end_date              DATE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Tournament participants ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tournament_players (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  player_id     TEXT NOT NULL REFERENCES players(id)     ON DELETE CASCADE,
  seed          INT,
  PRIMARY KEY (tournament_id, player_id)
);

-- ── Rounds ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS rounds (
  id               TEXT PRIMARY KEY,            -- e.g. 'candidates-2024-r1'
  tournament_id    TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round_number     INT  NOT NULL,
  status           TEXT NOT NULL DEFAULT 'upcoming', -- upcoming|live|completed
  date             DATE,
  lichess_round_id TEXT                          -- Lichess broadcast round ID
);

-- ── Games ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS games (
  id               TEXT PRIMARY KEY,
  round_id         TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  white_player_id  TEXT REFERENCES players(id),
  black_player_id  TEXT REFERENCES players(id),
  result           TEXT NOT NULL DEFAULT '*',   -- 1-0 | 0-1 | 1/2-1/2 | *
  pgn              TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Draft sessions ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS draft_sessions (
  id            TEXT PRIMARY KEY,               -- e.g. 'draft_1720000000000'
  player1_name  TEXT NOT NULL,
  player2_name  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'setup',  -- setup|in_progress|completed
  tournament_id TEXT REFERENCES tournaments(id),
  picks_data    JSONB NOT NULL DEFAULT '{}',    -- serialized picks, rosters, config
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Indexes ───────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_tournaments_status  ON tournaments(status);
CREATE INDEX IF NOT EXISTS idx_rounds_tournament   ON rounds(tournament_id);
CREATE INDEX IF NOT EXISTS idx_games_round         ON games(round_id);
CREATE INDEX IF NOT EXISTS idx_games_white         ON games(white_player_id);
CREATE INDEX IF NOT EXISTS idx_games_black         ON games(black_player_id);
CREATE INDEX IF NOT EXISTS idx_tp_tournament       ON tournament_players(tournament_id);
CREATE INDEX IF NOT EXISTS idx_tp_player           ON tournament_players(player_id);
CREATE INDEX IF NOT EXISTS idx_players_rating      ON players(fide_classical DESC);

-- ── Row Level Security ────────────────────────────────────────────────────────
-- Enable RLS on all tables (restricts anonymous writes while allowing reads)

ALTER TABLE players          ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournaments      ENABLE ROW LEVEL SECURITY;
ALTER TABLE tournament_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE rounds           ENABLE ROW LEVEL SECURITY;
ALTER TABLE games            ENABLE ROW LEVEL SECURITY;
ALTER TABLE draft_sessions   ENABLE ROW LEVEL SECURITY;

-- Allow anyone (anon key) to read all data
CREATE POLICY "Public read players"           ON players            FOR SELECT USING (true);
CREATE POLICY "Public read tournaments"       ON tournaments        FOR SELECT USING (true);
CREATE POLICY "Public read tournament_players" ON tournament_players FOR SELECT USING (true);
CREATE POLICY "Public read rounds"            ON rounds             FOR SELECT USING (true);
CREATE POLICY "Public read games"             ON games              FOR SELECT USING (true);
CREATE POLICY "Public read draft_sessions"    ON draft_sessions     FOR SELECT USING (true);

-- Allow anon to write games (live-sync.js upserts from the browser during live tournaments)
CREATE POLICY "Public write games"            ON games
  FOR ALL USING (true) WITH CHECK (true);

-- Allow anon to write draft_sessions (two players share via URL-shared session ID)
CREATE POLICY "Public write draft_sessions"   ON draft_sessions
  FOR ALL USING (true) WITH CHECK (true);

-- Write access to other tables requires service_role (Python scripts only)
-- No public INSERT/UPDATE/DELETE policy is created for players, tournaments, etc.
