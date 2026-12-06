# Content & site TODO

Things the rebuild found that need a decision or a real answer. Nothing here was
invented or quietly filled in — where copy was missing, the page carries the client's
own words or nothing at all.

## Needs the client's answer

Nothing outstanding on `/book-now`: every price, time and bullet on it came from the
old page. Items will be added here as pages 7–13 are rebuilt.

## Booking widget (third-party, Unify)

- **The widget never reports its height.** Its `ResizeObserver` is attached in a
  mount-only effect that runs before the booking form renders, so `embed.js` never
  receives a `unify-booking:height` message and leaves the iframe at
  `data-min-height`. With `scrolling="no"` that clips the form — on a phone the date,
  time and the Book button were cut off, on the old page too. There is a stopgap in
  `book-now.html` (search `STOPGAP`) that gives the iframe room if no height message
  arrives 4 s after it loads. Fix it in the Unify app and delete the stopgap; the host
  side already handles real height messages (QA proves it).
- Decide whether `data-min-height="820"` is still the right starting height once the
  widget reports its own.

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
