# Content & site TODO

Things the rebuild found that need a decision or a real answer. Nothing here was
invented or quietly filled in — where copy was missing, the page carries the client's
own words or nothing at all.

## Needs the client's answer

Nothing outstanding on `/book-now`: every price, time and bullet on it came from the
old page. Items will be added here as pages 7–13 are rebuilt.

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
