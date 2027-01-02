# Jarvis

The Erickson family command center. One web page that fills the Lenovo tablet in landscape and stacks into one column on an iPhone.

- The site files sit at the top of the repo (plain HTML, CSS and JavaScript, no build step), served by GitHub Pages.
- `supabase/migrations/001_jarvis_v1.sql` adds the Jarvis tables to the Chore Royale Supabase project.
- `supabase/functions/jarvis-cal/` reads the private calendar feeds and hands back the next 8 days.

## How it fits together

- Data lives in the Chore Royale Supabase project. Every read and write goes through functions that check the family code, the same code Chore Royale uses. Because both sites live on dustdingo.github.io, entering the code once unlocks both.
- Weather comes straight from Open-Meteo (free, no key).
- Calendar feed links are stored in `jarvis_config` (keys `cal_adam`, `cal_hannah`, `cal_family`), never in this repo.
- Family calendar rules: an all-day event that starts with "Dress:" shows as the dress day. Events from noon on show under Afternoon plans.
- An event on both parents' calendars (same title, overlapping times) shows once, as "Adam and Hannah".
- Lunch: everyone packs unless marked Buying.
- Hair up: `jarvis_kid_info.hair_up_days` holds ISO weekdays (1 = Monday). Rules to be set after Christmas.

## Burn-in care (OLED)

- True black background, off-white text, no large bright areas.
- The page drifts a few pixels every 2 minutes.
- Every 20 minutes it fades to black for a moment and redraws.
- 10 PM to 6 AM only a dim, wandering clock shows. A tap wakes the page for 2 minutes.
- The page reloads itself every 6 hours.
- Add `?awake` to the address to skip night mode when testing.
- Kitchen sensor (optional): Home Assistant reports the room through `jarvis_presence_set`, and the kitchen tablet dims to the clock after `emptyMinutes` (config.js). Only a large Android touch screen listens; laptops, phones and iPads ignore it. If reports stop for 15 minutes, the screen stays on. Home Assistant holds the token; jarvis_config `presence_token_sha256` holds only its fingerprint.

## Today extras

- School-morning timer (6:15 to 7:35 on school days): steps and times live in `config.js` under `morning`.
- Evening mode (`eveningWindow` in `config.js`, 7 to 10 PM): tomorrow's lunches, pickups, don't-forgets, schedule and drop-off weather.
- To-dos are hidden everywhere (`showTodos: false` in `config.js`); the Reminders sync still runs.
- Day view (after drop-off): left is getting ready (Get Ready, After school), middle is the rest of today and a family photo, right looks forward (tomorrow, coming up, countdowns, verse).
- The menu button holds Just added (what Claude or Alexa added in the last week) and Plan.
- Dinner (`jarvis_notes` kind `dinner`, one night or weekly): tonight's shows on every view except the school morning; evening mode shows tomorrow's. Set with the connector's `set_dinners` or in Plan. Nothing planned, no card.
- Tap a kid's picture for their own page. Red badges count the chores they still have today in Chore Royale (from 2 PM on school days).
- Who's picking up: an "After school" note titled `Pickup: <name>`, for one kid or everyone. Half-day times are `half_pickup` in `jarvis_kid_info`.
- Every × takes a second tap ("Remove?") to confirm. Removing something shows an Undo for 10 seconds. The kitchen tablet returns to Today after 3 minutes without a touch. Data more than 30 minutes old gets a "Can't refresh" line.
- Trash reminder: the evening before and the morning of `trashDay` in `config.js` (Thursday). A note of kind `trash` moves one week's pickup, for holidays.
- No-school and half days: `jarvis_school_calendar` (BCSD 2026-27, December onward). Alerts show up to 4 days ahead; the timer and lunch toggles skip days off.
- Verse of the day: `jarvis-verse` function, ESV text, one verse per day from a fixed list. Needs the `ESV_API_KEY` edge function secret.

## Declutter 2027 (`/declutter/`)

- A shared checklist for Adam and Hannah, made for phones: this week, rooms, the year, and a list of things to sell. Same family code; each phone remembers who is using it.
- Tables and functions: `supabase/migrations/015_declutter.sql`. The rooms, tasks, tips and floor plan live only in the database, never in this public repo.
- `declutter_tasks.things_id` is the matching to-do in Things. The page can't check it off there; Claude can.
- The House page draws the floor plan. Each room is cut into even pieces, one per task, and a piece turns green when its task is done. "Show where things are" lets someone drag each section to its real spot (`016_declutter_spots.sql`); that room is then drawn from those spots.
- Jarvis's Declutter tab opens this same page inside Jarvis, dark and without its title bar. On a shared screen, "Both of us" shows everyone's tasks and records no name.
- Outside that tab, Jarvis shows only the coming rooms ("Declutter: Garage") in Tomorrow, Coming up and The week ahead, read from `declutter_ahead`.

## Daily briefing (`/adambriefing/`)

- Adam's own page, for a phone, an iPad mini and an iPad Pro: Today, Week, Projects, Faith, Fitness, Time, and one page per area. It has its own code, separate from the family code. The first visit asks for the family code once and sets the new one.
- `app.js` works out what to show. `templates/` holds one layout per screen size: `pro` from 1200 px wide, `mini` from 900, `phone` below that.
- Tables and functions: `supabase/migrations/017` to `020`. Tasks, projects, names and the rules for sorting them live only in `brief_doc`, never in this public repo.
- Things sync: `mac/things-sync.js` runs every 2 minutes on the Mac that has Things. It sends open tasks and makes the changes tapped on the page (check off, reopen, add, move a due date). It never deletes. Install with `mac/install-briefing.sh`; it asks for the briefing code and makes its own token.
- The calendar comes from the same feed cache Jarvis uses. The morning briefing's data is picked up every 10 minutes by `briefing-morning` (pg_cron).
- An area gets an orange "!" when it has open tasks and nothing was finished in it for 14 days (`NEGLECT` in `app.js`).
