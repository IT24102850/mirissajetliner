# Content map

Where every piece of the old site's copy now lives. One table per page, filled in as
each page is rebuilt. Nothing is reworded: if a line reads differently here, that is a
bug, not an edit.

Status: `/book-now` done. Pages 7–13 follow.

---

## /book-now

Old file: `public/book-now.html` (pre-rebuild, 1406 lines). Template B — glass panels
over a calm underwater background. URL unchanged, every anchor (`#tickets`,
`#other-tours`, `#private-charters`, `#booking-form`) unchanged.

| Old content | New location |
|---|---|
| Hero: eyebrow "Secure Your Spot", h1 "Book Your Adventure", intro line | `section.page-intro` — the pinned intro flight (h1 is the page's only `h1`) |
| — (new) | 3 jump chips in the intro: Whale Watching Tickets · Snorkeling, Diving, Coastal & Photo Tours · The Whole Boat, Just for Your Group. Links only, no new copy |
| "Whale Watching Tickets" section, eyebrow "Shared Boat · Daily 06:30 Departure (Boarding 06:00–06:30)", intro paragraph | `#tickets` panel |
| Adult Ticket LKR 11,000 + its 4 bullets | `#tickets` → first `.price-card` (`data-lkr="11000"`) |
| Child Ticket LKR 5,500 + its 4 bullets | `#tickets` → second `.price-card` (`data-lkr="5500"`) |
| "Snorkeling, Diving, Coastal & Photo Tours", eyebrow "More Tours · Season November–April", the scuba/infants/pickup/weather paragraph | `#other-tours` panel |
| Snorkeling $25 / child $12.50 | `#other-tours` card 1 (`data-usd="25"`, `data-usd="12.5"`) |
| Scuba Diving "Ask us for the price" + WhatsApp price button | `#other-tours` card 2 (same `wa.me` text) |
| Coastal Boat Tour $300 + wildlife ticket LKR 7,000 | `#other-tours` card 3 (`?charter=coastal`) |
| Photo Tour "Per hour, price on request" | `#other-tours` card 4 (`?charter=photo`) |
| "The Whole Boat, Just for Your Group", eyebrow "Private Speed Boat Charters", Nihal intro line | `#private-charters` panel |
| Private Whale Watching $300 + poster image + 3 bullets | `#private-charters` → first `.charter-card` (poster now shown whole, never cropped) |
| Private Deep Sea Fishing $400 + poster image + 4 bullets | `#private-charters` → second `.charter-card` |
| Wildlife ticket LKR 6,500 · on-board list · call/WhatsApp | `#private-charters` → `.charter-extras` (3 tiles) |
| "Reserve Your Trip" + Shared/Private tabs | `#booking-form` panel header + `.booking-switch` (`#tabShared` / `#tabPrivate`, ids unchanged) |
| Unify booking widget (`data-unify-booking`, `embed.js`, `__unifyEager`, message listener, `?activity` mapping) | `#paneShared` → `#unifyWidget`, carried over **verbatim**, in a solid container with no blur or transform on it or any ancestor |
| Fallback WhatsApp form "Reserve Your Seats" (all fields + validation) | `#bookingFallback` — same ids, restyled with `.form-field` / `.form-grid` |
| "Booking Summary" + totals + WhatsApp button | `#bookingSummary` — same ids, `.summary-grid` + `.total-row` |
| "Request a Private Speed Boat" charter form | `#panePrivate` → `#charterForm`, same ids |
| "Charter Request" summary | `#cSummary`, same ids |
| "Prefer to chat? Message us on WhatsApp…" | `.booking-alt` under the booking panel |
| Site header + mobile menu | shared `partials/nav.html` (bar turns solid on scroll, as the old header did) |
| Social dock (YouTube, TikTok, Tripadvisor, Instagram, Facebook, WeChat) | shared `partials/footer.html` — the dock is gone, the links live in the footer |
| Cinema film HUD dock (play/speed/telemetry) | dropped: it belonged to the old `ocean-cinema.js` home page, and `/book-now` is a working page, not a film |
| — (new) | mobile sticky Book bar (`#bookBar`): Book Now · WhatsApp · call. Links only |

Page-level additions, none of them client copy:

- `TouristTrip` + `Offer` JSON-LD built from the prices already on the page, and the
  shared `LocalBusiness` entity (`@id` `…/#business`) also used by the home page.
- Canonical `https://www.mirissajetliner.com/book-now`.
