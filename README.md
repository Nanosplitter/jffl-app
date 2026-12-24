# JFFL League Central

Public dashboard: https://jffl-live-colin.web.app

React, TypeScript, and Vite on Firebase Hosting. A Python adapter reads ESPN using
`espn-api==0.46.0`. Visitors read shared Firestore snapshots. An open tab can ask
the updater to refresh; the browser does not call ESPN.

## Deployment status

Implemented:

- Firebase Hosting frontend, Firestore public snapshots, and scheduled Python updater.
- Anonymous reads verified; browser writes, collection lists, and internal reads denied.
- All three leagues seeded with 2026 ESPN data; the updater refreshes league snapshots independently.
- Direct league and team links, competition pages, and light/dark themes.

Automatic refreshes continue while the owner's PC is off. Timestamps and delayed
update notices make retained snapshots visible. Production billing and spend
controls are configured in Firebase and Google Cloud consoles, not in this repo.

## Leagues and pages

| League | ESPN ID | Route |
| --- | --- | --- |
| Premier League | 831337 | `/league/premier` |
| Championship | 50597 | `/league/championship` |
| League One | 2035286513 | `/league/league-one` |

Overview `/`; team `/league/:slug/team/:teamId`; league match `/league/:slug/match/:matchId`; matchday `/matchday` and `/matchday/:slug/:teamId`; rostered players `/players` and `/players/:league`; player `/players/:playerId`.
`/matchday` opens the followed manager when someone is signed in and following. Otherwise it lists every manager. A direct link, the manager menu on a matchday, and the team page open any current manager without signing in. The page lists that manager's league matchup and any cup tie scoring the same week.
Player fantasy totals and projections are scoped to the corresponding league's
scoring. The player page keeps each played week's counting stats; a week with
no captured line stays blank. Missing numbers display as a dash. Starters,
bench, and IR follow the current scoring-period lineup. D/ST IDs remain
strings, including negative IDs.

Commissioner's pages:

- `/summary` and `/summary/:league`: searchable standings, points for/against, win percentage, previous-week/start/draft rank movement, league scoring averages, and provisional promotion/relegation bands. Choosing a league puts it in the path.
- `/cups`: all four cups; `/cups/jffl`, `/cups/premier`, `/cups/championship`, `/cups/league-one`: complete interactive brackets, per-week scores, and totals. A round is `/cups/{cup}/round/{round}`, such as `/cups/jffl/round/round-2`. A highlighted manager is `/cups/{cup}/highlight/{manager}`. Each match opens `/cups/{cup}/match/{id}` with the week-by-week scores and both starting lineups, including weeks that have already finished. Older `?manager=` links redirect to the highlight path.
- `/weekly` and `/weekly/:week`: scoring leaderboard, 100+ club, scoring extremes, margins, starting-player performances, and the wall of shame for that week. The wall lists a starter who was OUT or on NFL injured reserve on the last update before that player’s kickoff, and a starter left in on a bye once that week’s last NFL kickoff has passed. A player already in the fantasy IR slot is not listed, and a missing score is not treated as an absence. `/weekly` opens the current week, then the address becomes `/weekly/4` for week 4, so a copied link stays on that week. Copy for email pastes that week into a mail client. Older `?week=` links redirect to the path.
- `/history` and `/history/cup`: 13 current trophy races, the historical trophy table or the JFFL Cup table, and the league timeline. A league filter is `/history/premier` or `/history/cup/premier`.
- `/archive`: league history from the commissioner workbook through 2025, plus finished games from the season in progress. Scoring, the record book (`/archive/records/weekly`, `jffl`, `league`, or `bowl`), titles, a head-to-head series (`/archive/rivals/SeanT/Wayne`), manager careers, draft slot, and a week in history (`/archive/weeks/:week`). A finished week joins those lists as soon as both scores are final, and that season stays after the year ends. Related routes sit under `/archive/`.
- `/archive/ask`, `/archive/ask/t/:threadId`, `/archive/ask/s/:shareId`, and `/archive/ask/share#...`: the AI "Ask the archive" assistant, a saved chat, a frozen share, and older fragment shares (see below). Older `/history/archive` and `/history/ask` links redirect here.

The header's sun/moon button switches light and dark themes. The preference is
saved locally; the initial default follows the visitor's system preference.

Cup seeds, pairings, starting ranks, and historical trophy counts follow the
supplied 2026 Week 2 PDF. The Championship Cup first round uses **Josh vs. SeanH,
99–86**, as confirmed by the owner. JFFL Cup rounds span weeks 3–4, 6–7, 9–10,
12–13, and 15–16; league cups use weeks 2, 5, 8, and 11. A team advances only
after every required score is final. A level tie plays the following week, so a
league cup can run two weeks and the JFFL Cup three. If that replay is also
level, the match is an old fashioned duel and nobody advances.
No browser writes or administrative interface are exposed.

Live and completed team scores come from ESPN, including its historical score
corrections. Historical trophy/finals counts and through-2025 cup records are
labeled source snapshots from the supplied PDF/email. They do not automatically
gain new historical totals. Current-season cup results and trophy races update
from the live snapshots. Promotion bands are provisional because Jason's
trophy-based exceptions determine final allocations. Raw emails, PDF files,
contact information, and mail metadata are not published.

## Visits

The site sends usage to Google Analytics on the `jffl-live-colin` web app
(`JFFL Web`, measurement id `G-5S4ET93X25`). Reports:

https://console.firebase.google.com/project/jffl-live-colin/analytics/overview

Each screen sends one page view, named the way a person would say it: Leagues,
Matchday, Jason · Matchday, Jason · Matchday · Week 3, Jason · Team, Week 4,
Player · the player's name, Saved chat. The section (Matchday, Archive, and so
on), the league name, the manager, and the week go along as event parameters.
A link that immediately opens another route is not a second view. That covers
the weekly roundup landing, the record book, week in history, and old query
links. Changing the week on a matchday is a view of that week.

Active users are browsers, not people. The same browser counts once no matter
how often it comes back. A phone and a laptop count as two, until that person
signs in. Sign-in is the only id Analytics can use to join those devices, and
almost nobody signs in. Views are times a screen was opened, so one person can
add several. The browser, device, country, referrer, and site version are
included on those hits. Clicks, outbound links such as ESPN, filters, searches,
and 90% scrolls are events. Signing in the first time on a browser is a
sign-up; later sign-ins are logins. Following or unfollowing a manager, asking
the archive, trying a deeper answer, and sharing an answer are events too. Signed-in visitors are tied
to their Firebase user id, and the theme and followed league are user
properties.

Question text, email addresses, and Google account names are not sent. A page
title uses the manager nickname or player name already shown on that page. Ad
blockers and browsers that reject analytics cookies are missing from the
counts. Local development and localhost are not sent. League, manager, and
week show up as filters in Analytics only after they are registered as
event-scoped custom dimensions. The page title already carries those names
without that step.
Realtime shows a visit within a few minutes. Overview, retention, and
demographic charts lag, and demographics stay hidden until Google has enough
visitors to clear its threshold. There is no revenue, so the monetization
report stays empty. DebugView stays empty unless the Google Analytics Debugger
extension is on.

`VITE_FIREBASE_MEASUREMENT_ID` is that public `G-` id. Leave it empty to let the
SDK load the id registered on the web app. Add it to `PRODUCTION_ENV` before
the next hosting deploy.

## Ask the archive (AI assistant)

`/archive/ask` lets visitors ask questions about the 2002 to 2025 archive and the
2026 season in progress in plain language, and get answers with interactive charts.
Sign in with Google to save chats and reopen them at `/archive/ask/t/:threadId`.
Sharing a saved answer or chat writes a frozen copy at `/archive/ask/s/:shareId`.
Older `/archive/ask/share#...` links still open. Signing in can also follow one
manager, highlighted across the site. That choice is a preference, not a check
that the Google account belongs to them. Archive is a header section; Ask the
archive is one of its pages.
On `jffl.org`, Firebase Auth uses `jffl.org` as its auth domain so Safari keeps
the redirect state first-party. Keep `https://jffl.org/__/auth/handler` registered
as an authorized Google redirect URI when changing the Auth configuration.

How it works:

- The browser calls Gemini through **Firebase AI Logic** (`firebase/ai`). There is no
  Cloud Function and no Gemini key in the page. Requests are protected by App Check
  (reCAPTCHA Enterprise) and the project's Firebase AI quotas. The Gemini side can live in a
  separate Firebase project (set `VITE_AI_FIREBASE_*`, below); Firestore stays on the main one.
  This repo's setup uses the project that holds the Gemini prepay credits for AI Logic, App
  Check, and Remote Config, and `jffl-live-colin` for Firestore and hosting.
- The model never sees the whole archive and never types numbers. It calls tools
  (`src/history/askTools.ts`) that run exact queries over the bundled `archive.json`:
  game and season queries, head-to-head, manager careers, record book, title years,
  draft slots, and week slices. Each game row carries the league each manager
  played in that season, whether the matchup crossed leagues, and both managers'
  final regular-season ranks, and the running win and loss streak inside that
  season. A season row also carries `careerSeason` (1 in a manager's first year,
  including a first year that is still in progress), the opening win and loss
  streak from that season's first finished game, and the longest win and loss
  streak anywhere in that season. A game still being played is not part of the
  streak. A missing or inconsistent weekly log stays null. Head-to-head results split regular season, cup, and
  Superbowl. It then asks for a chart by naming a returned dataset.
- The 2026 season comes from the same Firestore snapshots as the rest of the site
  (`publicLeagues` and `publicRosters`), never from ESPN directly. `src/history/liveSeason.ts`
  maps ESPN teams to manager nicknames and turns the snapshots into 2026 game and season rows
  plus a 2026-only `player_weeks` table (`query_players`: starters, bench, and points by week).
  The `schedule` tool lists each manager's league games for every scheduled week, including
  future ones, and their cup ties (opponents can be "Winner of ..." until earlier rounds finish).
  The `playoffs` tool returns each league's Superbowl bracket from the same code as the playoffs page,
  with who is still in and who is out. In the schedule, games between teams already out are marked Consolation.
  Future games never enter the results tables, so they cannot affect records or totals.
  Games still being played have `status: live`, and answers and caveats say so with the
  snapshot time. Records, head-to-head, and week-in-history count finished games only. 2026
  titles stay unknown until decided. The 2026 draft slot is the ESPN draft rank, or the commissioner sheet when ESPN has none. The same snapshots also answer scoring settings, the trophy room through 2025, could-have lineups, player counting stats, and the standings page's rank movement. Cup rows carry the scheduled week of that round, and same-week league and cup pairings are a separate query. Past-week
  bench players are not in ESPN's saved lineups, so their slot is unknown. The page shows
  "This season as of ..." and rebuilds the tables when a snapshot updates; charts already on
  screen keep their rows.
- A public fact that is not in the archive, such as the current Premier League table, uses
  `web_search`. That tool makes a second Gemini request whose only tool is Google Search, then
  returns a short passage and source links. JFFL scores, records, and standings still come only
  from the archive tools. The page lists the links under the answer, and shows Google's search
  suggestions when that grounded response includes them. At most two lookups run per answer.
- Charts (`src/history/chartSpec.ts`, `chartBuild.ts`, `recipes.ts`, `src/AskCharts.tsx`) are
  typed specs (line, area, bar, stacked bar, scatter, heatmap, radar, boxplot, table, stat cards,
  rank over time), seven league recipes (rivalry matrix, season race, career timeline, trophy
  wall, scoring distribution, draft slot curve, head-to-head scoreboard), or a sanitized Apache
  ECharts option. Specs are validated before drawing; unsafe or unknown fields are rejected.
  ECharts is lazy-loaded with only the chart types it needs.
- Each chart can re-run its saved query locally with new years, leagues, or game types
  ("Adjust this chart"), show its data table, export PNG or CSV, and make a share link.
  Clicking a point asks a follow-up about it.
- Current-season cards (`src/history/askCards.ts`, `src/AskCards.tsx`): the assistant's
  `show_card` tool names a league matchup, cup match, team, or league table by manager or league
  name, at most four per answer. The site checks the name against the snapshot and stores only a
  small recipe; the card itself (the same match sheet and standings table used elsewhere on the
  site) is drawn from the latest snapshot and links to the full page. The model never supplies
  card markup or URLs. League names and current managers are colored by the site from the
  words themselves. Older answers may still contain a color tag such as `{premier}…{/premier}`;
  those tags are removed before the answer is shown, and any other markup stays plain text. Manager names in answers link to their 2026 team page, or
  to their archive profile for past managers (first mention only). Copy for email turns each
  card into a line of text with a link.
- JFFL Cup scores are two-week totals; the tools flag mixing them with single weeks, and
  caveats are shown under each chart. Unknown values stay unknown, never zero.
- The current chat lives in `sessionStorage` for the tab. Nothing is stored on a server. Share
  links hold the chart recipe and the queries (not rows) in the URL fragment, compressed
  (limit 8 KB). The receiving browser re-validates and rebuilds everything from its own copy of
  the archive and makes no model call. The written summary in a link is unverified text and is
  shown as plain text with a note. A link whose charts use 2026 data also holds the snapshot
  time; the receiver's charts use their current snapshot and say the numbers may have changed.
  Cards in the answer travel as recipes too and always show the receiver's latest numbers.
- Questions, tool results, and any live-lookup query are sent to Google (Gemini and Google Search)
  through Firebase, so the page tells visitors not to include personal details.

Local use (no Firebase project changes needed):

```powershell
$env:VITE_ASK_MOCK = 'true'   # canned local assistant; real archive numbers, canned wording
npm run dev
```

Without `VITE_ASK_MOCK` and without `.env.local`, the dev server also uses the local assistant.
With `.env.local` pointing at a real project, a question goes to that project's Firebase AI Logic
(which only works after the rollout steps below). Production builds never include the local assistant.

Configuration (all public client config; no secrets):

| Setting | Where | Purpose |
| --- | --- | --- |
| `VITE_AI_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_APP_ID` | `.env.local` / build env | Optional web config of a separate Firebase project used only for the assistant. Without them the main project is used. Must also be present in the production build env. |
| `VITE_RECAPTCHA_SITE_KEY` | `.env.local` / build env | reCAPTCHA Enterprise site key for App Check, created in the AI project. Required in production; without it the assistant shows as not set up. |
| `VITE_ASK_MOCK` | dev only | Use the local assistant even when Firebase is configured. |
| `VITE_APPCHECK_DEBUG_TOKEN` | dev only | Debug token registered in the console for local App Check. |
| `ask_enabled` | Remote Config | Kill switch. `false` pauses the assistant without a deploy. |
| `ask_web_search` | Remote Config | Live lookup. `false` removes `web_search` without a deploy. Default on. |
| `ask_model` | Remote Config | Model name, default `gemini-3.8-flash`. |
| `ask_thinking` | Remote Config | `minimal`, `low` (default), `medium`, `high`, or `default`. A Think harder retry uses `high` for that one answer. |
| `ask_max_output_tokens` | Remote Config | Default 65536, the Gemini 3.x Flash maximum. The page clamps this between 512 and 65536. Thinking tokens count toward the same budget. |

Client-side courtesy limits (`src/history/askGuards.ts`): 500 characters per question, 20 questions
per chat, a short cooldown, and 40 questions per browser per day. They are not security; App Check,
quotas, and budget alerts are.

When an answer runs out of steps, or comes back without an answer, the latest reply offers **Think harder**.
That retries the same question once, with high thinking and a larger step limit, and replaces the incomplete
reply. A signed-in visitor starts it immediately. A signed-out visitor gets the existing Google sign-in, and
the same retry continues after the popup or the phone redirect. It counts toward the daily courtesy limit.
Signing in does not enforce the retry: the browser still calls Firebase AI Logic directly, and App Check,
quotas, and budget alerts remain the protection. A second miss does not offer another deeper retry.

Budget plan (about $10 a month): start on the free tier, and when billing is enabled keep Gemini
requests around 60 a day, lower the per-user requests-per-minute quota from 100 to about 10, and set
budget alerts at $5 and $10. At the introductory $0.75 in / $3.75 out per million tokens (until the end
of 2026; $1.50 / $7.50 after), an answer with a few tool steps is typically a fraction of a cent. Run
the evaluation below to measure the real cost per question before widening access.
Gemini 3 Google Search includes 5,000 free search queries a month, then $14 per 1,000, with a
default cap of 1,500 a day. One `web_search` can run more than one billed query. Archive-only
questions do not search. The eval script leaves `web_search` off so the golden questions stay on
the archive tools. Set `ask_web_search` to `false` to stop live lookups immediately.

Quality check (local, billable, never run in CI): `scripts/eval-ask.ts` sends about 19 golden
questions (`src/history/askEval.ts`) to the Gemini API with your own key and compares answers with
numbers computed from the archive. The current-season question uses the committed week 3
fixtures in `tests/fixtures/`, not live ESPN data.

```powershell
$env:GEMINI_API_KEY = '<your key>'   # shell only; do not write it to a file
node --experimental-strip-types scripts/eval-ask.ts --only most-super-bowls,chart-trend
```

Output goes to `ask-eval-output/` (ignored). Numbers in an answer that no tool returned are listed for
review.

### Rollout checklist (needs explicit owner approval; nothing here runs automatically)

These change the production Firebase project, so they are documented rather than done:

1. Choose the Firebase target explicitly (`.firebaserc` is intentionally absent) and confirm it. If
   Gemini billing lives in a different project, run these steps against that project and set
   `VITE_AI_FIREBASE_*`.
2. Enable Firebase AI Logic with the Gemini Developer API (`firebase init ailogic` or the console).
3. Create a reCAPTCHA Enterprise key, register the web app in App Check, put the site key in
   `VITE_RECAPTCHA_SITE_KEY`, and register debug tokens for local testing. Enforce App Check for
   Firebase AI Logic only after confirming a real browser passes.
4. Add the Remote Config parameters above (`ask_enabled` true, `ask_web_search` true, `ask_model`, `ask_thinking`).
5. Set the per-user quota and budget alerts described above.
6. Run `scripts/eval-ask.ts`, review failures, then `npm run build` and `firebase deploy --only hosting`.
7. To stop spending quickly: set `ask_enabled` to `false` in Remote Config, or disable the API.

## Feedback

`/feedback` sends a message to the `siteFeedback` function, which saves it in the private `feedback`
collection and opens a GitHub issue with the `feedback` label through a GitHub App. No sign-in is needed.
The issue is public. It holds the message, the optional name, the page the visitor came from, and their
screen size, theme, and browser. Each visitor can send 5 messages a day, and the whole site 40. If GitHub
is down the message stays in Firestore with `issueStatus: failed`, and the function logs an error.

The function needs three Secret Manager secrets in `jffl-live-colin`: `GITHUB_APP_ID`,
`GITHUB_APP_PRIVATE_KEY`, and `GITHUB_APP_INSTALLATION_ID`. The app must be installed on this repository
with write access to issues.

A push to `feedback/<issue>-<name>` opens a pull request with before and after screenshots in its description and Artifacts
tab. When the owner approves it, `feedback-merge.yml` merges and deploys it. This needs "Allow GitHub Actions
to create and approve pull requests" in the repository's Actions settings. See `AGENTS.md` for the branch and
commit format.

## Pull request previews

Every open pull request from this repository has its own site, linked at the top of its description.
`preview.yml` publishes it to the Firebase Hosting channel `pr-<number>` and deletes it when the pull request
closes. A daily run removes any that were left behind. Previews use the live Firestore data, sign-in, and
functions, so signing in there changes the same account as on jffl.org. They are kept out of Analytics and
search engines. The deploy account needs permission to edit the Google sign-in domains in `jffl-live-colin` and
the allowed domains of the JAI reCAPTCHA key.

## Link previews

Shared links get a 1200×630 card and a specific title. Chat apps read the first HTML response, so the preview is not taken from the React page after it loads.

Static pages, such as a league, the standings, a cup bracket, or an archive section, are written into the site build with their own title, description, and picture. A team, matchup, matchday, player, weekly roundup, cup match, manager, rivalry, or saved Ask answer is rendered by the `social` Cloud Functions when the link is opened. The function returns the normal site with those tags filled in, and the picture is drawn from the public league snapshot. A matchday, league matchup, or cup matchup picture also draws that week's saved score and win-chance lines when the timeline has them. A cup line includes points from the earlier legs of the tie. A public share picture includes the opening of that frozen answer. A saved chat at `/archive/ask/t/:threadId` stays generic and is marked `noindex`. Older `/archive/ask/share#...` links stay generic because the part after `#` never reaches the server.

The picture address includes a version of the visible text and score, so an unchanged card can be cached and a changed score gets a new address. Missing scores stay blank. Preview images use the same public team logos as the site: HTTPS ESPN hosts, or another HTTPS image the league already displays, with a size and time limit. If rendering fails, the link falls back to the general JFFL card.

Review every preview together before a deploy:

```powershell
npm run build
npm run social:gallery
```

Open `http://127.0.0.1:4177/__social/gallery`. The page uses `functions/local-data.json` when that local snapshot exists, and otherwise the committed week 3 fixture. It is not a public page and is marked `noindex`.

After a hosting and functions deploy, Facebook, Slack, Discord, LinkedIn, and iMessage may keep the previous card. Fetch the shared URL again in each platform's debugger, or share a URL whose preview version changed. Deploy with the manual Deploy workflow so both the static cards and the `social` functions are published. A hosting-only deploy updates section cards and leaves the dynamic renderer on its previous version.

## Local development

Requires Node.js 22+ and Python 3.13. This workspace uses a project-local venv.

```powershell
npm ci
uv venv functions/venv --python 3.13
uv pip install --python functions/venv/Scripts/python.exe -r functions/requirements.txt -r functions/requirements-dev.txt
functions/venv/Scripts/python.exe functions/verify_live.py --export
npm run dev
```

Without `.env.local`, Vite serves the ignored real development snapshot through
`/__local-data`. This route is available only in the development server; it is
never included in the production build. With `.env.local`, the site reads the
configured Firebase project. Copy `.env.example` and fill in the public Firebase
web SDK values, or run `node scripts/cloud-setup.cjs web-config` using the existing
an authorized Firebase CLI login. Firebase web API keys are public configuration, not access
credentials; Firestore rules enforce access.

For local Firestore testing use `VITE_USE_EMULATORS=true` and a demo Firebase
project. Do not point destructive development tests at production.

## Verification

```powershell
npm run build
npm run test:competitions
$env:PYTHONPATH = Join-Path (Get-Location) 'functions'
functions/venv/Scripts/python.exe -m pytest functions/tests -q
firebase --project demo-jffl emulators:exec --only firestore "npm run test:rules"
functions/venv/Scripts/python.exe functions/verify_live.py
node scripts/verify-public.cjs
```

Firestore emulator tests need Java 21+. A project-local JRE used for verification
is ignored under `.tools/java21/`; it does not modify system Java settings.

Checks completed on 2026-09-28: production build, 11 Python tests, 5 cup tests, 3 emulator rule
tests, live comparison of every team's list/record/standing/roster and every
rostered player's scored points, deployed anonymous security checks, desktop and
phone layouts, searchable/filterable players, and hosted direct team links.
Cup tests use a fixed public Week 3 fixture in `tests/fixtures/`, independent of
credentials, ESPN availability, and changing live scores. They check PDF pairings,
Week 2 results, two-leg completion, tied scores, and missing-league behavior.

## Updater and storage

`functions/main.py` defines two functions in `us-east1`, both with zero minimum
instances, one maximum instance, concurrency one, 256 MB RAM, and first-generation
CPU allocation. `refresh_jffl` is scheduled every minute with a 150-second timeout
and no scheduler retries. Most of those wakes return before any ESPN request.
`nudge_jffl` is a public POST at `/__refresh`. An open, recently used tab calls it
about every 30 seconds. The body is ignored. Hosting rewrites that path, so
functions and hosting need to ship together. An expiring Firestore transaction
lease keeps a scheduled run and a nudge from overlapping.

The ESPN adapter bounds each league refresh to a 42-second request deadline,
uses connection/read timeouts, and allows at most one retry of selected transient
errors. Each league refresh runs independently. A validated summary and roster
are committed together in a Firestore batch:

- `publicLeagues/{slug}`: teams, standings, weekly matchups for every scheduled week (future weeks are `pending` with null scores; playoff slots appear once ESPN assigns teams), completed weeks, scoring, freshness. A matchup projection ESPN sends is kept on later refreshes. A missing projection stays null, and a later refresh does not replace a saved number with null. A finished score is kept the same way when a later fetch drops it.
- `publicRosters/{slug}`: rostered players, slots, current-week and cumulative stats, and `weeks`, the weeks stored in `publicRosterWeeks`.
- `publicRosterWeeks/{season}-{slug}-{week}`: that week's player stat lines and lineups, one document per week so no document grows over a season. Readers join them back with `src/rosterWeeks.ts` (`functions/roster_weeks.py` on the updater). A refresh keeps rows it does not have, so an earlier week is never erased. Until a starter’s kickoff, the lineup remembers the last injury status seen. Once kickoff passes, an OUT or NFL injured-reserve status becomes a permanent `locked` record and stays even if a later refresh changes the status or drops the player.
- `publicHistory/{year}`: the season archive. Each successful refresh copies that league's teams and weekly matchups into the document for the season year, with manager nicknames, and never replaces a saved score with null. The client reads it for seasons that are no longer the live snapshot. Visitors can get a year document and cannot list or write the collection.
- `publicLive/{slug}`: this week's score history and the NFL scoreboard, written after a successful league publish or live tick. A point is stored only when a team's score or live projection changes. A missing score stays null. Visitors can get a league document and cannot list or write the collection. The refresh also makes one public NFL scoreboard request per run. If that request or the live write fails, the league snapshot is still published and the other leagues continue.
- `publicLiveWeeks/{season}-{slug}-{week}`: the same score history, kept for that season and week. Every successful refresh writes the current week here, and the previous week is copied once when the week number changes. A later week does not replace an earlier one. Visitors can get one week document and cannot list or write the collection. Weeks recorded before this archive existed have final scores and lineups on the league snapshot. Their score line can be rebuilt from NFL play-by-play (`scripts/replay-week.py`); the projection series stays empty, so win chance is only shown for a week that was recorded live.
- `_sync/lease`, `_sync/slate`, and `_sync/audience`: private synchronization state. The slate remembers the last full sync, the last live tick, and the NFL scoreboard used to choose the next interval. The audience document is the last time a tab asked for a refresh.

A full sync still fetches each league, including past weeks. It runs about every
15 minutes during a slate, every 10 minutes when someone is browsing and no game
is on, and about once an hour when the site is idle and the slate is quiet. A
failed attempt is retried within 10 minutes. While a game is on, or a kickoff is
within 15 minutes, a lighter live tick updates the current week's scores,
projections, player points, and the scoreboard. That tick runs about every 30
seconds when a tab is open and about every 5 minutes when nobody is looking. It
does not refetch past weeks, and it keeps saved lineups, finished scores, and
lineup locks. A missing score stays null. A failed live tick leaves the last
good snapshot in place.

Matchday can render before `publicLive` is readable. Until a rules deploy allows `publicLive` reads and a refresh has stored the first samples, win chance falls back to kickoff times and the chart says history starts with the next update. Shipping that rules change is separate from the hosting and functions deploy, and needs an explicit request.

Validation checks ownership, duplicate IDs, finite JSON numbers, and a conservative
700 KB ceiling per document. Published data excludes account identities, email
addresses, cookies, and credentials. Failures retain the previous successful
snapshot and record the failed attempt separately. If even the status write fails,
the next league still refreshes; the client recognizes stale timestamps.

The frontend subscribes to three summaries. Rosters load only for team/player
pages and after the first question in Ask the archive. All visitors share the same provider reads. Visiting a page never contacts
ESPN directly. Arrays are exempted from Firestore indexing to avoid unnecessary index work.

## Cloud maintenance

The helpers reuse the existing Firebase CLI login **in memory** and never print or
save authentication tokens. `firebase-admin.cjs` locates a Windows global Firebase
CLI installation under `%APPDATA%/npm/node_modules/firebase-tools`.

Choose the intended Firebase project explicitly before deploying. `.firebaserc`
is local-only and ignored; do not commit a personal deployment target. Set an
Artifact Registry cleanup policy when prompted by the Firebase CLI. Grant
the updater's runtime service account `roles/datastore.user` if it does not have
Firestore access; avoid broader project roles. The scheduler-created service
account must retain the invoker permission configured by Firebase.

Manage service caps and budget alerts in the Firebase and Google Cloud consoles.
Budget alerts do not pause services. Treat production billing configuration as
out-of-band operational state; never put account details or project bindings in
source control.

After backend changes, deploy functions and wait for a natural scheduled
invocation. Verify all three public `updatedAt` timestamps advance with
`refreshStatus: ok` and the new schema fields before publishing dependent pages.

Manual seeding (administrator operation):

```powershell
functions/venv/Scripts/python.exe functions/verify_live.py --export
node scripts/seed-firestore.cjs
```

Publish hosting and the updater from GitHub: Actions → Deploy → Run workflow.
The default publishes both. Hosting-only and functions-only are the other choices.
The workflow targets `jffl-live-colin` and does not deploy Auth or Firestore rules.

Two repository secrets are required:

- `FIREBASE_SERVICE_ACCOUNT`: JSON key for a deploy service account on that project.
  Grant Firebase Hosting Admin, Cloud Functions Admin, Cloud Scheduler Admin,
  Service Account User, and Cloud Build Editor. Artifact Registry Writer is also
  required when a functions deploy builds a container.
- `PRODUCTION_ENV`: the public Vite settings from `.env.example` (`VITE_FIREBASE_*`,
  including `VITE_FIREBASE_MEASUREMENT_ID`, `VITE_AI_FIREBASE_*`, and
  `VITE_RECAPTCHA_SITE_KEY`). Leave out
  `VITE_APPCHECK_DEBUG_TOKEN`, `VITE_ASK_MOCK`, and `VITE_USE_EMULATORS`. The
  workflow drops those three if they are present.

A local release, when the workflow cannot run:

```powershell
npm run build
firebase deploy --only hosting,functions --project <your-firebase-project>
```

## Discord bot

`discord_bot/` is the Python bot for the JFFL Discord server. It stays in the server.
`functions/.env.local` holds `DISCORD_BOT_TOKEN`. That file is gitignored, and Firebase
does not deploy `.env.local`. Do not put the token in the root `.env.local`, in chat,
or in a `VITE_` variable.

The bot needs Manage Roles and Manage Server. Sync the thirty team roles and the
pre-join question with:

```powershell
python3 -m discord_bot
```

Each role is `Manager (Team)`, mentionable, and not hoisted, so league colors still
show. The question is “What team are you on?”. One answer assigns that role.
Running it again updates the question in place.

To answer questions, install the live dependency, add `GEMINI_API_KEY` to
`functions/.env.local`, and turn on the Message Content intent for the bot in
the Discord developer portal. The bot role also needs Send Messages, Create Public
Threads, and Send Messages in Threads. Then leave this running:

```powershell
uv run --python 3.13 python -m discord_bot.live
```

A message that @mentions JAI is answered with the same archive agent as the site.
The Discord turn adds Discord's own markdown, so an answer can use bold, italic,
underline, lists, headings, and subtext. The reply stays in the channel, and a matchup or standings card is the link on
that same message, so it stays with the thread. A chart
is attached as an image. A seed or place number in front of a name is sent as a
superscript digit. A thread under the
reply holds suggested follow-ups as buttons, and a typed reply in that thread
continues the conversation without another mention. Questions are sent to Gemini. A question
about a public fact outside the archive can use Google Search, and the reply lists those source
links. Discord cannot show Google's search-suggestion widget.
The bot stops answering for the day after 60 questions, and after 40 from one
person. Thread history is kept in `discord_bot/threads.json`, which is gitignored.

The hosted copy runs on the existing PebbleHost server. The panel start file is
the root `bot.py`. That file downloads uv, and uv installs Python 3.13 and the
packages in `pyproject.toml`. The root `requirements.txt` is intentionally empty
so the host's own installer does not reinstall the previous bot. `bot.py` also
downloads Node, because chart pictures are drawn by the archive script, then
starts the bot. Git Management tracks `https://github.com/Nanosplitter/jffl-app`
branch `main` and pulls when the server restarts. The running bot also checks
that branch about every 90 seconds and restarts through uv after a fast-forward,
so a push to `main` reaches the server without a panel click. Keys stay in
`functions/.env.local` on that server. That file is gitignored, so a pull leaves
it in place. Do not commit it.

## Costs and limitations

The target is below $5/month, not a guaranteed total. The scheduler wakes every
minute and usually does not call ESPN. Published writes follow score changes and
the slower full syncs, not a flat three-minute cadence. Empty wakes, lease traffic,
visitor document reads, hosting transfer, logs, builds, and container storage also
contribute. Inactive functions scale to zero. One scheduler job serves all leagues.
Ask the archive reads the three roster documents only once a visitor sends a first
question (or opens a saved chat or share link that used player data). That adds
three document reads, plus three more each time the updater publishes a new roster
snapshot while the page stays open. Visits without a question add none.

[Firebase spend caps](https://firebase.google.com/docs/projects/billing/spend-caps)
are currently a preview feature, use gross estimated costs before credits, and
can overshoot during reporting delays. A Functions cap does not cover Firestore,
Hosting, Scheduler, or every supporting service. A project budget is alerts only.

ESPN's API is unofficial and `espn-api` is community maintained. Provider changes
may require adapter updates. No ESPN authentication is required for these leagues
as verified today. The first version covers the 2026 season and rostered players;
it does not include free agents, historical ESPN season browsing, roster writes,
or AI advice. The separately supplied historical commissioner records are shown
as a source snapshot.

Pull requests get their own preview site while they are open.
