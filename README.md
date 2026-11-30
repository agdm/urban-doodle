# Highball

A daily weather-call game that runs inside a Reddit post. Each day there are three questions about tomorrow's weather, built from the live National Weather Service forecast. You call each one before midnight, and the day after the weather the official record settles them. Calls against the crowd pay more.

Built on [Devvit Web](https://developers.reddit.com/) with React, Hono, Tailwind and TypeScript.

## How to play

1. **Open today's post.** In the feed, the daily post (for example "Highball for Sat, Nov 28: make your calls on Sunday's weather") shows a card with today's three questions and where the crowd leans. Tap **Make your calls** to open the game. A subreddit with a hometown gets that city's question first:
   - **Hometown:** "Will the high in Chicago be over 39.5°F?"
   - **Rain:** "Will Detroit get measurable rain on Monday (midnight to midnight)?"
   - **Steady:** "Will the high in Seattle be over 51.5°F?"
2. **Make your calls.** Tap Over/Under or Yes/No on each card, or open a question to see the crowd chart first. One call per question, and it's locked once made.
3. **Share it if you like.** On the Call locked screen, **Comment my call** posts your message as a comment on the post.
4. **Come back for results.** Calls settle at 7am Eastern the morning after the weather. Today's results banner and the Results screen show how you and the crowds did.

**Sound and motion.** Locking a call plays a short "thunk" and pops the check mark; the crowd % ticks to its new value after your call. On Results, the chart draws in, the winning side sweeps open, your points count up and a chime plays (rising for a winning day, soft for a losing one). Sounds are synthesized in the browser (`src/client/sound.ts`, no audio files) and only start after your first tap; the speaker button next to the Highball title mutes them, remembered per browser. The feed card never makes sound, and animations shrink to nothing under the system's reduced-motion setting.

### Scoring

Your **price** is the crowd's % on your side at the moment you call, from 1 to 99.

| Outcome | Points |
| --- | --- |
| Your side wins | 100 − price + 5 |
| Your side loses | −(price − 5) |

Every call earns a **+5 bonus** win or lose, so a player who keeps pace with the crowd drifts up instead of hovering around zero.

**Example:** the crowd is 62% Over. Taking Under costs 38: it wins **+67** or loses **−33**. Taking Over costs 62: it wins **+43** or loses **−57**.

### Seasons, streaks and the leaderboard

- **All time:** the Results header also shows your all-time total, every settled day across all seasons (`allTimePoints`). Points are kept until 400 days after your last scored day.
- **Season:** a calendar month. Points reset on the 1st, and each day's points count toward the month they settle in, so they always land in the season on screen. The last two game days of a month settle on the 1st and 2nd, so they count toward the next month (`seasonOf` in `src/server/core/season.ts`).
- **Streak:** game days played in a row. Any call counts, and a bad weather day doesn't break it.
- **Leaderboard:** tap **Leaderboard** on Today for this month's top 25 in your subreddit. Your own row is added after a gap when you're further down.

### The daily schedule

Everything runs on US Eastern time. Everyone shares one lock, and the Today screen shows it on your own clock ("Locks at 9pm" in Seattle).

| When (Eastern) | What happens |
| --- | --- |
| 12:05am, game day | The new daily post goes up and today's questions are built from the forecast. Calls open. |
| Midnight, end of game day | Calls lock. The weather day begins. |
| 7am, the day after the weather | Calls settle from the official record. Results and season points update. |

### Old posts

Each daily post remembers its own game day. Opening an earlier day's post shows "This was Friday's game" with a button to today's post. Before that day settles, the post says when it will. Once it has, it shows that day's results, or a short "What happened" list if you didn't play. You can also stay and make today's calls from an old post.

## Development

### Setup

1. Install **Node 24** (`.nvmrc` pins 24.18.0; `package.json` requires 24 or later).
2. `npm install`
3. `npm run login` to connect the Devvit CLI to your Reddit account.
4. `npm run dev` to build in watch mode and run the app live on the dev subreddit, [r/highball_daily_dev](https://www.reddit.com/r/highball_daily_dev).

### Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Playtest live on the dev subreddit, rebuilding on change |
| `npm run build` | Build the client and server into `dist/` |
| `npm run test:types` | Type-check client, server and shared code |
| `npm run lint` | ESLint over `src/` |
| `npm run test:unit` | Run `src/**/*.test.ts` with Node's test runner |
| `npm run deploy` | Type-check, lint, then upload a new version |
| `npm run launch` | Deploy, then publish the app for review |
| `npm run login` | Log the Devvit CLI into Reddit |

CI runs type checks, lint, unit tests and the build on every push and pull request to `main`.

### Project layout

```text
src/
  client/            React app shown in the post
    game.tsx         the expanded game view and its navigation
    splash.tsx       the card shown in the feed (light: one small request)
    sound.ts         Web Audio UI sounds and the mute setting
    hooks/           useRemote, useNow, useCountUp (animated numbers)
    screens/         Today, Question, Call locked, Results, Leaderboard, past post
    components/      prop-driven building blocks, each with its own .css
  server/
    index.ts         Hono server: /api/* for the client, /internal/* for Devvit
    stores.ts        the one place that picks the Redis keyspaces
    routes/          api.ts, scheduler.ts, triggers.ts, menu.ts, forms.ts
    core/            game logic: questions, calls, settlement, seasons, daily job
  shared/            types, scoring rules, formatting and time helpers
devvit.json          app manifest: entrypoints, permissions, scheduler, triggers
```

## How it works

### Questions

Each game day, every city's question is built once from the NWS forecast for tomorrow, then frozen in Redis (`questions:{date}:cities`) so the line doesn't move when NWS updates its forecast. A ranked lineup (`lineup:{date}`) picks which three the day shows, the same everywhere on Reddit. The daily job builds them just after midnight; the first player request builds them if the job hasn't yet.

- **Cities.** There are 20, listed in `CITIES` in `src/server/core/questions.ts`. Each is forecast at the station whose daily climate report settles it: the main airport, except New York, which uses Central Park. A city's id is stored on its questions, and settling looks up the station by it, so a played id never changes.

  | Time zone | Cities (climate report station) |
  | --- | --- |
  | Eastern | New York (NYC), Boston (BOS), Philadelphia (PHL), Washington, DC (DCA), Atlanta (ATL), Miami (MIA), Detroit (DTW) |
  | Central | Chicago (ORD), Minneapolis (MSP), Dallas (DFW), Houston (IAH), New Orleans (MSY) |
  | Mountain | Denver (DEN), Phoenix (PHX, no daylight saving) |
  | Pacific | Las Vegas (LAS), Los Angeles (LAX), San Diego (SAN), San Francisco (SFO), Portland (PDX), Seattle (SEA) |

- **The day's three** come from `rankQuestions`, which picks one at a time and prefers, in order:
  1. no more than one rain question, for a mix of rain and highs
  2. a city that wasn't shown in the last two days
  3. a time zone the day doesn't have yet (by UTC offset, so Detroit counts as Eastern)
  4. the rain question closest to 50%, the closest call. High lines all sit near a coin flip by design, so among them the pick is a daily shuffle that's the same for everyone.

- **Hometown.** A mod can pick the subreddit's hometown in the app's settings (**Hometown city**, one of the 20 or **None**, the default). That city's question leads the subreddit's day, labeled Hometown, followed by the top two of the shared lineup; if the hometown is one of the shared three, the fourth fills in. Other subreddits see the same question under its usual label.
  - The setting is read once per game day and fixed under `hometown:{date}` (`src/server/core/hometown.ts`), so a change shows from the next game day and never swaps out a question someone has already called.
  - If NWS can't build the hometown's question when the day is fixed, that subreddit gets three shared questions for the day.
- **Question type** is picked each day from the forecast. A city gets a rain question when the whole-day chance is between 20% and 80% (`RAIN_RANGE`), and a high-temperature question otherwise, so a city never gets a near-certain rain call.
- **High lines** sit half a degree under the forecast high, so there's never a push. The forecast high is NWS's daytime high, raised if the hourly forecast has a warmer hour anywhere in the day, for example on a mild night before a front (`dayHigh`).
- **Rain** covers the whole date, midnight to midnight. Its chance combines the daytime forecast block with half of each overnight block (`dayRainChance`).
- **If NWS fails** for a city, that city is skipped and the daily job tries it again every hour. The lineup is frozen as soon as three cities are built; until then the day shows what it has, or the sample questions if nothing is built. Player requests stop fetching from NWS once the lineup is frozen.
- **Days from before the 20 cities** keep the three questions frozen under `questions:{date}`, so a deploy mid-day doesn't change the questions anyone has already called.

### Calls and crowds

- **One call per player per question per game day.** The server sets the price from the live crowd, and a second call on the same question keeps the first.
- **The crowd** starts from the forecast: the rain chance for a rain question, 55% Over for a high line. It's kept within 5–95%. The starting % counts as 10 calls, so the first few calls nudge it rather than swing it.
- **Two crowds per question:** your subreddit's, and All Reddit.
- **Trend lines:** each call saves the crowd's new % in a 15-minute bucket, so the chart runs from the start, through each snapshot, to now.
- **Call dots:** each call also leaves a dot on its subreddit's chart, orange for Over/Yes and blue for Under/No, where the crowd stood right after it. A chart shows the latest 60.
- **In the client,** a call shows at once and is replaced by the server's copy. If saving fails, it's removed and a toast says so.

### Settlement

Questions settle from the **NWS Daily Climate Report** (`src/server/core/climate.ts`), the official record of each station's high and rainfall for a date.

- **Only the final report counts.** Stations also publish a preliminary report around 5pm, which is ignored. A trace of rain counts as 0, since it isn't measurable.
- **The report's day** is midnight to midnight local standard time, so 1am to 1am during daylight saving. Highs and rain chances use the same window.
- **Timing:** a game day settles at 7am Eastern two days after it started, once each final report is out. A question still waiting for its report is retried every hour.
- **Catching up:** the job retries every unsettled game day from the past week (`SETTLE_WINDOW_DAYS`). NWS keeps only about a week of reports, so a day that leaves the window unsettled is logged as a warning ("leaves the settle window") and its calls stay unscored.
- **Scoring** happens when results are read (`src/server/core/results.ts`), from the player's stored calls. Results also show how you, your subreddit's crowd and All Reddit did. A crowd counts as right when it leaned to the winning side at lock. Results cover the three questions the subreddit's day showed, in order, with the hometown first. Every city settles each day, though, so a call made in another subreddit still scores.

### Seasons and the leaderboard

Once the questions a player called have settled, the daily job adds their points for that day to their season (`src/server/core/season.ts`). A late report for a city they didn't call doesn't hold them up. If a report never comes, the day's last run in the settle window scores everyone on what did settle, the same as Results shows. It sets each month's leaderboards to the recomputed total, so scoring a day twice changes nothing. Usernames are saved with each call, so the leaderboard needs no Reddit lookups.

### The daily job

A scheduled task runs at five past every hour, UTC (`scheduler.tasks.daily` in `devvit.json`, `runDaily` in `src/server/core/daily.ts`). Each run:

1. Settles any game day from the past week that isn't settled yet, and adds settled days to seasons.
2. Builds and freezes the question of any city not built yet, and the day's lineup once three are built.
3. Creates the day's post once, stamped with its game day (`postData.gameDate`), and saves its id.
4. Fixes the subreddit's hometown for the day from its setting.
5. Pins the day's post and unpins the one it pinned the day before. It takes the bottom-most free sticky slot, so a mod's own pin in the top slot stays. It pins each post once: if a mod unpins today's post, the job leaves it alone.

Every step is skipped once done, so extra runs are harmless, and a run that hits an NWS or Reddit error is retried an hour later. The post goes up even if NWS is down. Installing the app runs the same job, so a new subreddit gets today's post right away. The **Create a new post** mod menu item still makes an extra, undated post on demand.

### Sharing

**Comment my call** sends `POST /api/share`, which posts a comment as the player (`reddit.submitComment` with `runAs: 'USER'`). The comment is the player's message plus one line the server builds from their saved call, so the call it names is always the real one:

> Front's coming in early. Taking the Under.
>
> ^(My Highball call: Will the high in New York be over 54.5°F? Under at 45)

Messages are 1–500 characters. Each call can be shared once, and a failed post can be retried. Today's response lists the calls you've shared, so the box stays "Comment posted" after a reload.

## API

| Endpoint | What it returns or does |
| --- | --- |
| `GET /api/splash` | The feed card's data: each question's short label, crowd lean and your side, players today, the lock time, your rank, and `pastPost` for an old post |
| `GET /api/today` | Today's questions, crowds, your calls (and which you've shared), your season stats and yesterday's results. For an old post, also `pastPost`. |
| `GET /api/question/:id` | One question with both crowds and their trend lines |
| `GET /api/results` | Your results for the latest settled day; `?date=YYYY-MM-DD` for an earlier one |
| `GET /api/leaderboard` | This month's top 25 for your subreddit, plus your row |
| `POST /api/call` | Saves a call: `{ questionId, side }` |
| `POST /api/share` | Posts your call as a comment: `{ questionId, message }` |

Request and response types live in `src/shared/api.ts`. Devvit calls `/internal/*` routes for the scheduler, the install trigger, the mod menu and forms; each must match an entry in `devvit.json`.

## Data

All storage is Redis, behind a small `Store` type (`src/server/core/store.ts`). Tests use in-memory stores.

### Two keyspaces

`src/server/stores.ts` is the only file that imports Redis:

| Store | Holds | Should live in |
| --- | --- | --- |
| `gameStore` | Questions, calls, crowds, trends, settlements, players, points, leaderboards | Global Redis, shared by every subreddit |
| `installStore` | Each day's post id | Per subreddit, since each has its own post |

Both use the per-subreddit `redis` for now, so All Reddit counts only the current subreddit's players. Devvit rejects global Redis for this app until Reddit enables it ("global redis is not supported on this app"). After that, change `gameStore` to `redis.global` in `stores.ts`. Two things change then:

- Every subreddit's hourly job will also settle and score the shared days. That's safe, since finished work is skipped, but it repeats work.
- Data saved per subreddit before the switch won't carry over, so start fresh.

### Keys

| Key | Type | Contents |
| --- | --- | --- |
| `questions:{date}:cities` | hash | Question id → frozen question, one per city |
| `avatar:{userId}` | string | The player's snoovatar URL, or empty for none; kept a day |
| `hometown:{date}` | string | The city id leading the subreddit's day, or `none` (install store) |
| `lineup:{date}` | string | Question ids, ranked; the first three are shown |
| `questions:{date}` | string | A day's three questions, from before the 20 cities (read only) |
| `calls:{date}:{userId}` | hash | questionId → call |
| `crowd:{date}:{questionId}:{all\|r/sub}` | hash | yes / no counts |
| `trend:{date}:{questionId}:{scope}` | hash | 15-minute bucket → yes % |
| `marks:{date}:{questionId}:r/{sub}` | hash | userId → call dot (time, side, crowd %) |
| `players:{date}` | hash | userId → subreddit played from |
| `days:{userId}` | hash | Game days played, for the streak |
| `names` | hash | userId → username |
| `settlements:{date}` | hash | questionId → outcome |
| `points:{userId}` | hash | Game day → points |
| `board:{YYYY-MM}` | sorted set | All Reddit season totals |
| `board:{YYYY-MM}:r/{sub}` | sorted set | Season totals for one subreddit |
| `scored:{date}` | string | Set once a day's players are scored |
| `shares:{date}:{userId}` | hash | questionId → comment id |
| `post:{date}` | string | The day's post id (install store) |
| `pinned` | string | The daily post the job last pinned (install store) |

`{date}` is the game day, `YYYY-MM-DD` in Eastern time.

## Weather data

Highball uses the [National Weather Service API](https://www.weather.gov/documentation/services-web-api) (`api.weather.gov`), which is free and needs no key.

- All requests go from the Devvit server, never the browser (`src/server/core/weather.ts` and `climate.ts`). NWS requires a `User-Agent` header, which both set.
- Devvit only lets apps fetch allow-listed domains. `api.weather.gov` is listed under `permissions.http.domains` in `devvit.json`, and Reddit must approve the domain before it works in a deployed app.

### Permissions

| `devvit.json` permission | Why |
| --- | --- |
| `http.domains: ["api.weather.gov"]` | Forecasts and climate reports |
| `redis: true` | All game data |
| `reddit.scope: "user"` | Posting share comments as the player |

## Client

- **Splash** (`src/client/splash.tsx`): the card in the feed, from the design's splash board. It makes one small request (`GET /api/splash`) so it loads quickly for everyone scrolling past. The two crowd lines fill whatever height the post has, so it fits Devvit's inline heights without overflowing. Its button reads **Make your calls**, **Finish your calls (1 of 3)** partway through, or **View your calls** once you've called all of today's questions, and the card refreshes when you come back from the game. On an old daily post it says "This was Wednesday's game" and its button opens that day's results.
- **Screens** (`src/client/screens/`) each take one API response type plus callbacks. `game.tsx` holds the current view and loads each one's data with `hooks/useRemote.ts`, showing a loading screen, then the screen or an error with **Try again**.
- **Components** (`src/client/components/`) are driven by props only, with no fetching and no app state. Parents compute game values with `src/shared/scoring.ts`; text comes from `src/shared/format.ts` and chart math from `src/shared/chartGeometry.ts`.
- **Styling:** design tokens (colors, fonts, radii) live in a Tailwind `@theme` block in `src/client/index.css`, usable as CSS variables (`var(--color-over)`) and as Tailwind utilities. Each component's stylesheet targets its `data-component`, `data-part` and `data-*` attributes. A parent can recolor a chart with `--chart-primary`.
- **Your snoovatar** marks your call on the Locked and Results charts, ringed in your side's color. The server looks it up with `reddit.getSnoovatarUrl` and caches it for a day (`avatar:{userId}`, `src/server/core/avatar.ts`); with no snoovatar, or if the image doesn't load, the chart shows a plain dot. Other players' calls on the question chart show their snoovatars too, small and ringed in their side's color: each call saves the caller's avatar link on its dot (`marks:…`), so drawing the chart needs no extra lookups.
- **Desktop:** the game sits in a centered column up to 600px wide (`index.css`); the feed card still fills its card. Charts keep a fixed 200px height and fill the column's width, with text and dots at their normal size.
- **Dark mode:** Reddit's dark theme reaches the post as `prefers-color-scheme: dark`, and `index.css` swaps the theme tokens (page, surface, text, lines, soft fills, win/loss) for a dark palette. The splash card and the results hero and teaser use always-dark tokens (`--color-night`), so they look the same in both themes; the primary button and hometown badge flip to light. Inter and Space Grotesk are bundled through `@fontsource-variable`, because a Reddit post can't load Google Fonts.

## Operations

- **Server logs:** `npx devvit logs highball_daily_dev --since 2h`. The daily job logs a `Task daily:` line each run, plus warnings for questions it couldn't build or days leaving the settle window.
- **Hometown:** on the subreddit, open the app's settings (Mod Tools → Installed Apps → Highball → Settings) and pick **Hometown city**. It applies from the next game day.
- **Playtest data** lives in the dev subreddit's Redis. Questions already saved for a game day aren't rebuilt, so forecast changes apply from the next game day.

## Known gaps

- Global Redis isn't enabled yet, so All Reddit counts only the current subreddit, and the subreddit-vs-subreddit rank is hidden.

See [TODO.md](TODO.md) for the full list.
