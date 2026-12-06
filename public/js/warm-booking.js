/* Wake the Unify booking backend before anyone opens the booking form.
 *
 * The backend runs on Render's free plan, which puts it to sleep after 15
 * minutes without traffic; the first request after that waits 30-60 s while
 * it boots. Every page fires one background request so the server is already
 * starting while the visitor is still reading, and book-now fires it from
 * <head> so the wake-up overlaps the booking iframe's own loading.
 *
 * Opaque no-cors GET: the backend doesn't send CORS headers for this site and
 * the response isn't needed, only that the request arrives. Throttled to once
 * every 5 minutes per tab, well inside Render's 15-minute idle window.
 */
(function () {
  var URL_ = 'https://sme-backend-lxsp.onrender.com/api/public/booking/f15bae97-fa7e-42f5-95b7-b624db319ad2/catalog';
  var KEY = 'mjl-booking-warm';
  try {
    var last = Number(sessionStorage.getItem(KEY)) || 0;
    if (Date.now() - last < 5 * 60 * 1000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch (e) { /* storage blocked: just ping */ }

  if (window.fetch) {
    fetch(URL_, { mode: 'no-cors', credentials: 'omit', cache: 'no-store', keepalive: true })
      .catch(function () {});
  } else {
    new Image().src = URL_;
  }
})();
