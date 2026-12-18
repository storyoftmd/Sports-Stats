# Courtside Edge: NBA stats for smarter parlays

## Start it
Double-click **`start.bat`**. It opens http://localhost:8080 and starts the local server (close the window to stop).
No installs needed. The server is plain Windows PowerShell (`serve.ps1`).

## Tabs
## Hosting on Cloudflare Pages (free)

The repo is ready for Cloudflare Pages: the site is in `public/`, and `functions/api/` holds the hosted
versions of the two server routes (`/api/proxy` and `/api/injury-reports`) that `serve.ps1` handles locally.

In Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**, pick this repo, then
- Production branch: `main`
- Framework preset: `None`, build command: *(empty)*
- Build output directory: `public`

Every push to `main` redeploys the site.

| Tab | Agent | What it does |
|---|---|---|
| Home | Michael Jordan | Start page: today's games (scores, spread, O/U; click one to open the matchup) and the latest NBA news with filters for trades & signings, coaches & front office, injuries; click any story to read it |
| Today's Games | Michael Jordan | Pick one of today's games: projected matchups (starters paired PG vs PG … C vs C from the depth charts, Out players skipped), and both full rosters with every player's last-5 averages, each game on click, and his numbers vs tonight's opponent |
| Teams & Rosters | LeBron James | All 30 teams → roster split into Guards / Forwards / Centers (ESPN's listings). ★ = started the last game, ☆ = depth-chart starter who didn't start it |
| Player Form | Kobe Bryant | Last 5 or last 10 games: every game's full box line, averages vs season, prop-line hit-rate checker |
| Head-to-Head | Larry Bird | Every meeting between two teams this season: scores, team stats per game, player stats per game + average |
| Injury Report | Magic Johnson | Laid out like nba.com: every 15-minute official report for the day as a button grid (newest auto-selected, re-checked every 5 min), plus earlier days. Out / Doubtful / Questionable / Probable / Available + reason, plus injury notes and return dates |
| 🚫 Banned List | Michael Jordan | Your grudge list: ban a player with your name and the reason. Tracks his games since the ban to see if he's redeemed himself. Banned players get a 🚫 across the site. Saved in your browser only |

## Esports soccer (⚽ Esports switch)
Over / under picks for matches starting soon, from Island Luck's esports soccer lines and Esports Battle's public results.
- **Over / Under**: matches in the next 30 minutes, 1 hour or 2 hours, with the pick, the chance, the price and the reasons.
- **Player Form** and **Head-to-Head**: any Esports Battle player's recent totals, or every recent meeting of two players.
- **Record**: every pick as it stood at kickoff, graded from the final score, at Island Luck's prices, next to simply taking
  Island Luck's favorite. Kept in the visitor's browser; counts only matches that were on their screen before kickoff.
- Cyber Live Arena matches are listed with their line but get no pick: that league's past results aren't published.
- `public/esomodel.js` holds the method: both players' scoring and conceding over their last 40 matches in the same format,
  then their meetings; the final chance is half that, half Island Luck's price. Picks under 55% are marked "skip it".
- Player-record half checked on 6,068 finished matches (12 to 18 Dec 2026), predicting each from earlier ones only:

| Chance given | 2x4 min really hit | 2x6 min really hit |
|---|---|---|
| 50-55% | 51% | 57% |
| 55-60% | 59% | 58% |
| 60-65% | 63% | 63% |
| 65-70% | 68% | 64% |
| 70-80% | 76% | 75% |

That test used standard lines (4.5 to 6.5 and 7.5 to 9.5), not Island Luck's own, so it does not show a profit against the book.

## The Office (just for you, not on the site)
Double-click **`office.bat`** (or open http://localhost:8080/office.html while the site is running).
The six agents work at desks on an NBA court in their team jerseys: Jordan (Bulls #23) at center court with his six
trophies, LeBron (Heat #6), Kobe (Lakers #24), Bird (Celtics #33), Magic (Lakers #32) and Kareem (Bucks #33, with goggles and the
server rack). Speech bubbles show what each one is doing live (today's slate, the latest injury report, data-feed health, the last
player and matchup you looked at). MJ's grudge board shows your Banned List. Click an agent for his role and a link to his tab.

## Agents (`agents/`)
Detailed role prompts, written as Claude Code subagent files:
`michael-jordan-slate-director` (lead), `lebron-james-rosters`, `kobe-bryant-player-form`, `larry-bird-head-to-head`,
`magic-johnson-injury-report`, `kareem-abdul-jabbar-data-integrity`.
To use them as Claude Code subagents, copy them into `.claude/agents/`.

## Data
ESPN public feeds (teams, rosters, depth charts, schedules, box scores, game logs, injury notes) and the official NBA injury
report PDFs (`ak-static.cms.nba.com`). The server caches these: injuries 5 min, game logs 10 min, rosters 6 h.

For information only. Bet responsibly. 21+. 1-800-GAMBLER.
