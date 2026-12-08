# Content & site TODO

Things the rebuild found that need a decision or a real answer. Nothing here was
invented or quietly filled in — where copy was missing, the page carries the client's
own words or nothing at all.

## Needs the client's answer

Nothing outstanding on `/book-now`: every price, time and bullet on it came from the
old page. Items will be added here as pages 7–13 are rebuilt.

### `/gallery` — "Step Aboard" boat tour

The tour shows every space in the 59 ft model, but the site only publishes facts about
some of them. The places below appear in the tour under a **neutral name only**
(`confirmed: false` in `public/data/boat-tour.json`). For each one the owner answers,
set `confirmed: true`, fill in `body` with their wording, then run `npm run tour:html`.

| Place (JSON id) | Stop | Question for the owner |
|---|---|---|
| `foredeck` | 4 | Can guests go out on the foredeck during a trip, or is it crew-only? |
| `radar` | 9 | Is a radar fitted and in use? Can we say so? |
| `salon` | 13 | Is the enclosed salon open to all guests on shared tours, or only on private charters? |
| `salon_tv` | 13 | Is there a TV in the salon, and is it used (e.g. whale footage, safety briefing)? |
| `galley` | 14 | Is food prepared on board in the galley, or is breakfast brought aboard ready? |
| `lower_helm` | 15 | Is the boat steered from the lower helm, the upper helm, or both? Can guests visit it? |
| `washrooms` | 12 | How many washrooms are on board, and are they available on shared tours (the site only mentions toilets for private charters)? |
| `cabin` | 16 | Is the forward cabin open to guests (e.g. to rest if seasick), or crew/storage only? |
| `generator` | 17 | Is there a generator? (Only "1700 HP, 850 HP per engine" is published.) |

Also confirm:

- **Electronics** at the helms (chartplotter, GPS, VHF radio, horn, searchlight): the tour
  points them out by name only. Can we say "VHF radio contact with the coastguard" or similar?
- **Fire safety**: no extinguishers or fire suppression are mentioned anywhere on the site, so
  the tour says nothing about them. Add a line if the owner wants one.
- **Seat count**: the model has 49 upper-deck seats plus foredeck cushions, but the only
  published figure is "max 120 passengers". The tour never shows a seat count; keep it that
  way unless the owner gives a number.

## Booking

- `/book-now` no longer uses the Unify widget. All three forms (shared seats,
  snorkeling & diving, private speed boat) build a WhatsApp message; nothing reaches
  the Unify dashboard. `js/warm-booking.js` and its page includes are gone.
- `.github/workflows/keep-booking-warm.yml` still pings the Unify backend on Render.
  Keep it only if Unify is still used outside this site; otherwise delete it.

## Site issues (not content)

- **`admin_dashboard.html` has no authentication** — it is served publicly. Decide:
  delete it, move it behind the backend, or at minimum `noindex` + `Disallow`.
- **Stray and test files** in `public/` (old page backups, `test*.html`,
  `_qa-old-book.html`). Listed and removed in step 14, with confirmation first.
- **`public/partials/` is publicly served.** Add `Disallow: /partials` to `robots.txt`
  in step 14 so the raw fragments are not indexed.
- **Duplicate GLB models** in `public/models/` (`blue_whale.glb` + `blue_whale copy.glb`,
  `humpback-whale.glb` + `humpback_whale_-_animated…glb`, two whale-shark files, one of
  them 137 MB). None of the big ones are referenced by the site. They should not be in
  git; they are not deleted without confirmation.
- **The WeChat social icon has no link** (it was `href="#"` in the old footer). Either
  give it a WeChat ID / QR target or drop the icon — currently dropped from the new
  footer, which lists the five channels that do have links.
