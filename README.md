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
- Lunch: everyone packs unless marked Buying.
- Hair up: `jarvis_kid_info.hair_up_days` holds ISO weekdays (1 = Monday). Rules to be set after Christmas.

## Burn-in care (OLED)

- True black background, off-white text, no large bright areas.
- The page drifts a few pixels every 2 minutes.
- Every 20 minutes it fades to black for a moment and redraws.
- 10 PM to 6 AM only a dim, wandering clock shows. A tap wakes the page for 2 minutes.
- The page reloads itself every 6 hours.
- Add `?awake` to the address to skip night mode when testing.
