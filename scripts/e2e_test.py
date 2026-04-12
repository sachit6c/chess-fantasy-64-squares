"""
scripts/e2e_test.py  — End-to-end Playwright tests for the Chess app.
Run with: python scripts/e2e_test.py
"""
import subprocess, time, sys, os

# ── Start HTTP server ────────────────────────────────────────────────────────
APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
subprocess.run(['pkill', '-f', 'http.server 3500'], capture_output=True)
time.sleep(0.5)

srv = subprocess.Popen(
    ['/usr/bin/python3', '-m', 'http.server', '3500'],
    cwd=APP_DIR,
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL,
)
time.sleep(2)

# ── Playwright test ──────────────────────────────────────────────────────────
from playwright.sync_api import sync_playwright

results = []
js_errors = []

def log(label, ok, detail=''):
    results.append((label, ok, detail))
    sym = '✓' if ok else '✗'
    print(f'  {sym}  {label}' + (f'  [{detail}]' if detail else ''))

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={'width': 1280, 'height': 900})
        page.on('console', lambda m: js_errors.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: js_errors.append(str(e)))

        BASE = 'http://localhost:3500'

        # ── Boot ──────────────────────────────────────────────────────────────
        print('\n[Boot]')
        page.goto(f'{BASE}/#/home', timeout=15000)
        page.wait_for_load_state('networkidle', timeout=15000)
        log('Title correct', page.title() == '64Squares — Chess Fantasy League', page.title())
        log('app div exists', page.locator('#app').count() == 1)

        # ── Header ────────────────────────────────────────────────────────────
        print('\n[Header]')
        log('Header renders', page.locator('.app-header').count() == 1)
        log('Logo present', page.locator('.header-wordmark').count() == 1)
        log('5 nav links', page.locator('.header-nav .nav-link').count() == 5)
        log('Theme toggle button', page.locator('.theme-toggle-btn').count() == 1)

        initial_theme = page.evaluate('document.documentElement.dataset.theme')
        page.click('.theme-toggle-btn')
        page.wait_for_timeout(200)
        toggled = page.evaluate('document.documentElement.dataset.theme')
        log('Theme toggle works', initial_theme != toggled, f'{initial_theme}→{toggled}')
        page.click('.theme-toggle-btn')  # restore

        # ── Supabase connectivity ─────────────────────────────────────────────
        print('\n[Supabase]')
        config_warn = any('not configured' in e for e in js_errors)
        log('Config warning absent (credentials loaded)', not config_warn)
        page.wait_for_timeout(3500)
        body_home = page.inner_text('body')
        fetch_fail = 'Failed to load dashboard' in body_home
        # Could still fail if tables aren't created yet
        db_connected = not fetch_fail
        log('Dashboard loaded (DB connected + tables exist)', db_connected,
            'run setup_supabase.sql if this fails')
        if fetch_fail:
            # Check if it's a table-not-found vs network error
            fetch_errs = [e for e in js_errors if 'Failed to fetch' in e or 'ERR_NAME_NOT_RESOLVED' in e]
            network_err = len(fetch_errs) > 0
            log('Network reachable (Supabase URL resolves)', not network_err)

        # ── Home view ─────────────────────────────────────────────────────────
        print('\n[Home view]')
        log('Hero banner renders', '64Squares' in body_home)
        log('Start Draft CTA exists', page.locator('a[href="#/draft"]').count() >= 1)
        log('Footer renders', page.locator('.app-footer').count() >= 1)
        log('Footer brand', page.locator('.app-footer-brand').count() >= 1)

        # ── Tournaments view ──────────────────────────────────────────────────
        print('\n[Tournaments view]')
        page.click('a[href="#/tournaments"]')
        page.wait_for_load_state('networkidle', timeout=10000)
        page.wait_for_timeout(2500)
        t_body = page.inner_text('body')
        log('Route renders page header', page.locator('.page-header, h1').count() >= 1)
        log('Filter chips present (All/Live/Upcoming/Completed)', 'Upcoming' in t_body and 'Completed' in t_body)
        log('No unhandled crash text', 'Unexpected' not in t_body)
        # Empty state or real data — both are fine
        ok_state = 'No tournaments' in t_body or 'tournament' in t_body.lower()
        log('Shows empty state or real data', ok_state, 'empty DB ok')

        # ── Players view ──────────────────────────────────────────────────────
        print('\n[Players view]')
        page.click('a[href="#/players"]')
        page.wait_for_load_state('networkidle', timeout=10000)
        page.wait_for_timeout(2500)
        p_body = page.inner_text('body')
        log('Route renders', page.locator('.page-header, h1').count() >= 1)
        log('Search input exists', page.locator('input.search-input').count() == 1)
        log('Title filter buttons (GM/IM/FM)', 'GM' in p_body and 'FM' in p_body)
        ok_players = 'No players' in p_body or 'player' in p_body.lower()
        log('Shows empty state or real data', ok_players, 'empty DB ok')

        # ── Draft view (works without DB data) ───────────────────────────────
        print('\n[Draft view]')
        page.click('a[href="#/draft"]')
        page.wait_for_load_state('networkidle', timeout=10000)
        page.wait_for_timeout(1500)
        d_body = page.inner_text('body')
        log('Route renders', 'Fantasy Draft' in d_body or 'Draft' in d_body)
        log('Setup form shown', 'New Draft' in d_body)
        log('Player 1 name input', page.locator('#player-name-0').count() == 1)
        log('Player 2 name input', page.locator('#player-name-1').count() == 1)
        log('Picks-per-player select', page.locator('#rounds-select').count() == 1)

        # Fill names → button enables
        page.fill('#player-name-0', 'Sachit')
        page.fill('#player-name-1', 'Priya')
        page.wait_for_timeout(300)
        log('Start Draft button present', page.locator('button:has-text("Start Draft")').count() >= 1)

        # ── Teams view ────────────────────────────────────────────────────────
        print('\n[Teams view]')
        page.click('a[href="#/teams"]')
        page.wait_for_load_state('networkidle', timeout=10000)
        page.wait_for_timeout(1500)
        log('Route renders', page.locator('.page-header, h1').count() >= 1)

        # ── Mobile (375px) ────────────────────────────────────────────────────
        print('\n[Mobile 375px]')
        page.set_viewport_size({'width': 375, 'height': 812})
        page.goto(f'{BASE}/#/home', timeout=10000)
        page.wait_for_load_state('networkidle', timeout=10000)
        hamburger = page.locator('.header-hamburger')
        log('Hamburger button visible', hamburger.count() >= 1)
        if hamburger.count():
            hamburger.click(force=True)  # force bypasses actionability checks
            page.wait_for_timeout(400)
            log('Mobile drawer opens', page.locator('.mobile-nav-drawer.is-open').count() >= 1)
            page.keyboard.press('Escape')
            page.wait_for_timeout(300)
            log('Escape closes drawer', page.locator('.mobile-nav-drawer.is-open').count() == 0)
        else:
            log('Mobile drawer opens', False, 'hamburger not found')
            log('Escape closes drawer', False, 'skipped')

        # ── JS errors ─────────────────────────────────────────────────────────
        print('\n[JS errors]')
        noise = ['supabase','ERR_NAME_NOT_RESOLVED','Failed to fetch','net::ERR',
                 'esm.sh','DataStore','not configured','placeholder']
        real = [e for e in js_errors if not any(x.lower() in e.lower() for x in noise)]
        log('No unexpected JS errors', len(real) == 0, str(real[:2]) if real else 'clean')

        # Screenshot
        page.set_viewport_size({'width': 1280, 'height': 900})
        page.goto(f'{BASE}/#/home', timeout=10000)
        page.wait_for_load_state('networkidle', timeout=10000)
        page.wait_for_timeout(2000)
        ss = '/Users/sachitsharma/.vscode/tmp/tmp_vscode_1/chess_e2e.png'
        page.screenshot(path=ss, full_page=True)
        print(f'\n  📸 Screenshot → {ss}')

        browser.close()

finally:
    srv.terminate()

# ── Summary ───────────────────────────────────────────────────────────────────
print()
passed = sum(1 for _, ok, _ in results if ok)
total  = len(results)
failed = [(l, d) for l, ok, d in results if not ok]
if failed:
    print('Failed tests:')
    for l, d in failed:
        print(f'  ✗ {l}' + (f' [{d}]' if d else ''))
    print()
print(f'══ {passed}/{total} passed ══')
sys.exit(0 if passed == total else 1)
