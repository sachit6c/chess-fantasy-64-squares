# 64Squares — Chess Fantasy League

A two-player H2H fantasy league and tournament tracker for elite over-the-board chess events (World Championship, Candidates, Grand Chess Tour, etc.).

Built with vanilla JavaScript (ES modules), Supabase, and Lichess Broadcasts — no bundler required.

---

## Features

- **Tournament tracker** — live standings, round-by-round game results pulled from Lichess Broadcasts
- **PGN game viewer** — interactive board with full move navigation powered by chess.js + cm-chessboard
- **Player profiles** — FIDE ratings, national flag, avatar, tournament history
- **Two-player H2H snake draft** — pick chess players before a tournament; cross-device sync via Supabase
- **Fantasy scoring** — wins/draws, upset bonuses, final standing bonuses, performance-rating bonuses
- **Live polling** — browser polls Lichess Broadcasts every 30 s while a tournament is live
- **Dark/light theme** — persisted to localStorage, no flash on load
- **Mobile responsive** — hamburger nav, fluid layout

---

## Quick Start

### 1. Create a Supabase project

1. Sign up at [supabase.com](https://supabase.com) and create a new project.
2. Open **SQL Editor** and paste the contents of [`scripts/setup_supabase.sql`](scripts/setup_supabase.sql).
3. Click **Run** — this creates all 6 tables with Row Level Security policies.

### 2. Configure the app

```bash
cp chess-config.example.js chess-config.js
```

Open `chess-config.js` and fill in your Supabase **Project URL** and **anon public key**  
(found at **Settings → API** in your Supabase project).

### 3. Install dev dependencies (optional — only for running tests)

```bash
npm install
```

### 4. Start the local dev server

```bash
npm start
# or: npx serve .
```

Open [http://localhost:3000](http://localhost:3000).

---

## Populating Data

The app reads from Supabase. Use the Python scripts to populate it.

### Requirements

```bash
pip install requests supabase python-dotenv
```

Create a `.env` file in the project root (gitignored):

```
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
```

> **Note**: The service role key bypasses RLS — never expose it in the browser or commit it.

---

### Fetch GM players from Chess.com

```bash
python scripts/fetch_players.py --title GM
# Also fetch IMs:
python scripts/fetch_players.py --title GM --title IM
```

This inserts/updates player records with names, avatars, Chess.com ratings, and country codes.

### Sync FIDE ratings

```bash
python scripts/sync_fide_ratings.py
```

Downloads the FIDE monthly ratings file and updates `fide_classical`, `title`, and `country` for all players already in your database.

### Add a tournament

```bash
python scripts/add_tournament.py
```

Interactive CLI — enter the tournament name, type, dates, and pick players from your DB.  
Pass `--broadcast <lichess_broadcast_id>` to link live PGN ingestion.

To find a Lichess broadcast ID: go to [lichess.org/broadcast](https://lichess.org/broadcast), open a tournament, and copy the ID from the URL.

### Sync game results from Lichess

```bash
python scripts/sync_broadcast.py <lichess_broadcast_id> <tournament_id>

# Example:
python scripts/sync_broadcast.py nMeYzNmA candidates-2024
```

This fetches all rounds, parses PGN game headers, and upserts `rounds` + `games` into Supabase.

Run this on a schedule (e.g., cron every 5 minutes) while a tournament is live:

```cron
*/5 * * * * cd /path/to/chess && python scripts/sync_broadcast.py nMeYzNmA candidates-2024
```

---

## Architecture

```
Chess/
├── app.js                     # Entry point — boots theme, registers views, starts router
├── index.html                 # App shell — CSS links + CDN scripts + module loader
├── chess-config.js            # (gitignored) Supabase URL + anon key
├── chess-config.example.js    # Template — copy to chess-config.js
│
├── lib/
│   ├── supabase-client.js     # Supabase singleton (reads chess-config.js)
│   ├── data-store.js          # All Supabase queries with LRU cache
│   ├── lichess-api.js         # Lichess Broadcasts REST client
│   ├── chess-com-api.js       # Chess.com PubAPI client
│   ├── live-sync.js           # 30s browser-side polling + game upsert
│   ├── theme.js               # Dark/light toggle + localStorage
│   ├── toast.js               # Toast notification system
│   ├── fantasy-scoring-config.js  # Point values constants
│   ├── fantasy-scorer.js      # Compute fantasy points per player/team
│   ├── draft-config.js        # DRAFT_STATUS enum + default config
│   ├── draft-rules.js         # Snake-draft order calculation
│   └── draft-store.js         # Draft state — persisted to Supabase
│
├── components/
│   └── header.js              # App header + mobile hamburger drawer
│
├── views/
│   ├── base-view.js           # Abstract base class for all views
│   ├── view-manager.js        # Hash router + footer
│   ├── home-view.js           # Dashboard: stats + active tournaments
│   ├── tournaments-view.js    # Tournament directory + status filter
│   ├── tournament-detail-view.js  # Standings + games browser + live sync
│   ├── players-list-view.js   # Player grid + search + title filter
│   ├── player-profile-view.js # Player detail + tournament history
│   ├── game-viewer-view.js    # PGN viewer with cm-chessboard
│   ├── draft-view.js          # Snake draft UI
│   └── team-comparison-view.js # H2H fantasy scorecard
│
├── styles/                    # Modular CSS (no preprocessor)
│   ├── variables.css          # Design tokens (colours, spacing, fonts)
│   ├── reset.css
│   ├── base.css
│   ├── header.css
│   ├── components.css
│   ├── tournaments.css
│   ├── tournament-detail.css
│   ├── players.css
│   ├── player-profile.css
│   ├── game-viewer.css
│   ├── draft.css
│   └── team-comparison.css
│
└── scripts/
    ├── setup_supabase.sql     # One-time DB setup (run in Supabase SQL editor)
    ├── fetch_players.py       # Chess.com GM list → Supabase players
    ├── sync_fide_ratings.py   # FIDE bulk TXT → update ratings
    ├── sync_broadcast.py      # Lichess PGN → Supabase rounds + games
    └── add_tournament.py      # Interactive CLI to register tournaments
```

---

## Routing

Hash-based SPA routing:

| Hash                    | View                        |
|-------------------------|-----------------------------|
| `#/home`                | Dashboard                   |
| `#/tournaments`         | Tournament directory        |
| `#/tournament/:id`      | Tournament detail           |
| `#/players`             | Player grid                 |
| `#/player/:id`          | Player profile              |
| `#/game/:id`            | PGN game viewer             |
| `#/draft`               | Snake draft                 |
| `#/teams`               | H2H team comparison         |

---

## Fantasy Scoring

| Event                                 | Points |
|---------------------------------------|--------|
| Win                                   | +3     |
| Draw                                  | +1     |
| Loss                                  | 0      |
| Upset win (opponent ≥50 higher rated) | +2 bonus |
| Unbeaten tournament bonus             | +5     |
| TPR 100+ above FIDE rating            | +5     |
| Final standing — 1st                  | +20    |
| Final standing — 2nd                  | +14    |
| Final standing — 3rd                  | +10    |
| Final standing — 4th                  | +7     |
| Final standing — 5th                  | +5     |
| Final standing — 6th–7th–8th          | +3/+2/+1 |

---

## Supabase Schema

Six tables: `players`, `tournaments`, `tournament_players`, `rounds`, `games`, `draft_sessions`.

**Row Level Security:**
- All tables: **public read** (SELECT for anon)
- `draft_sessions`: **public write** (INSERT/UPDATE for anon — secured by session ID)
- All other tables: **service role write only** (populated via Python scripts)

---

## Technology Stack

| Layer        | Choice                                         |
|--------------|------------------------------------------------|
| Frontend     | Vanilla JS ES modules, HTML, CSS               |
| Database     | Supabase (PostgreSQL + auto REST API)          |
| Live data    | Lichess Broadcasts API                         |
| Player data  | Chess.com Public API + FIDE bulk download      |
| PGN viewer   | chess.js + cm-chessboard (CDN globals)         |
| Charts       | Chart.js 4.4.1 (CDN)                           |
| Deployment   | Vercel (static, rewrites to index.html)        |

---

## Deployment

```bash
# Install Vercel CLI globally if needed
npm install -g vercel

vercel --prod
```

The `vercel.json` file is already configured to serve static files and rewrite all routes to `index.html`.

---

## License

MIT
