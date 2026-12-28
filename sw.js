/* PokerHQ service worker — keeps the app shell available offline.
   Navigations and same-origin assets are network-first so a deploy is never
   half-applied (fresh HTML must pair with fresh JS/CSS); the cache is the
   offline fallback. Cross-origin CDN assets (fonts, jspdf, gstatic modules)
   are stale-while-revalidate. Sync/API traffic is never cached.
   Weak venue wifi often connects and then never answers, so the network gets
   NETWORK_WAIT_MS before a saved copy is used instead. */
var CACHE_NAME = 'pokerhq-shell-v89';
var ASSET_VERSION = '20261228a';
/* Fonts, jsPDF and the Firebase SDK have their version in the URL. Kept apart so an
   update tapped on weak wifi doesn't throw away the copies the app needs to start. */
var CDN_CACHE = 'pokerhq-cdn';

var PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles/app.css',
  './js/app.js',
  './js/data/config.js',
  './js/data/util.js',
  './js/data/multi-day.js',
  './js/features/multi-day.js',
  './js/data/backup-format.js',
  './js/data/privacy.js',
  './js/data/markers.js',
  './js/data/inbox.js',
  './js/data/journey.js',
  './js/data/slate.js',
  './js/data/trueroi.js',
  './js/data/poster.js',
  './js/data/merge.js',
  './js/data/pushfold.js',
  './js/data/icm.js',
  './js/data/stats.js',
  './js/data/drills.js',
  './js/data/planning.js',
  './js/data/live-clock.js',
  './js/data/stack-log.js',
  './js/data/player-planning.js',
  './js/features/reentry-guard.js',
  './js/features/calendar-cleanup.js',
  './js/features/live-clock.js',
  './js/features/table-mode.js',
  './js/features/practice-drills.js',
  './js/features/demo-tour.js',
  './js/data/config-runtime.js',
  './js/data/ai-proxy.js',
  './js/data/sync.js',
  './js/features/active-session.js',
  './js/features/demo-mode.js',
  './js/features/calculator.js',
  './js/features/staking.js',
  './js/features/package-report.js',
  './js/features/review.js',
  './js/features/calendar.js',
  './js/features/slate-optimizer.js',
  './js/features/study-loop.js',
  './js/features/strategy.js',
  './js/features/hands.js',
  './js/features/live-markers.js',
  './js/features/review-inbox.js',
  './js/features/trips.js',
  './js/features/poster-import.js',
  './js/features/treasury.js',
  './js/features/bankroll-chart.js',
  './js/features/library.js',
  './js/features/push.js',
  './js/features/onboarding.js',
  './js/features/daily-drill.js',
  './js/features/today-glance.js',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon-180.png'
].map(function(url) { return url + '?v=' + ASSET_VERSION; });

var NETWORK_WAIT_MS = 3000;
var STALL_MS = 30000;     // after a wait ran out, use saved copies straight away for this long
var stalledUntil = 0;

/* Live data and AI calls must always hit the network. */
var BYPASS_HOSTS = [
  'firestore.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'identitytoolkit.googleapis.com',
  'www.googleapis.com',
  'api.openai.com',
  'api.anthropic.com',
  'asia-southeast1-pokerhq-a67e4.cloudfunctions.net'
];

self.addEventListener('install', function(event) {
  // Do NOT skipWaiting here — a new version waits until the user clicks
  // "Reload" in the in-app update banner, which posts SKIP_WAITING.
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      // A new shell must not reuse older browser HTTP-cache entries during an
      // update. Versioned URLs also keep returning clients on one asset release.
      return cache.addAll(PRECACHE.map(function(url) {
        return new Request(new URL(url, self.registration.scope).href, { cache: 'reload' });
      }));
    })
  );
});

self.addEventListener('message', function(event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(keys.filter(function(key) {
        // Only clean up THIS app's own old caches. caches is per-origin and shared
        // with sibling apps (bob, enclave) on github.io — never delete theirs.
        return key.indexOf('pokerhq-shell-') === 0 && key !== CACHE_NAME;
      }).map(function(key) {
        return caches.delete(key);
      }));
    }).then(function() { return self.clients.claim(); })
  );
});

/* Phone notifications (Web Push). The server sends {title, body, tag, url}.
   Browsers require every push to show a notification, so this always does. */
self.addEventListener('push', function(event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(self.registration.showNotification(data.title || 'PokerHQ', {
    body: data.body || '',
    tag: data.tag || 'pokerhq',
    icon: './assets/icons/icon-192.png',
    data: { url: data.url || './' }
  }));
});

/* Tapping a notification focuses the app if it's open, otherwise opens it. */
self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].url.indexOf(self.registration.scope) === 0 && 'focus' in list[i]) return list[i].focus();
    }
    return self.clients.openWindow(target);
  }));
});

/* The files saved at install are one complete release, so they are never written again:
   rewriting them all on every open could lose one when the app was closed meanwhile,
   and an old page's request would store a newer release's file under the old ?v=. */
function saveIfNew(req, res) {
  return caches.open(CACHE_NAME).then(function(cache) {
    return cache.match(req, { ignoreSearch: req.mode === 'navigate' }).then(function(hit) {
      if (!hit) return cache.put(req, res);
    });
  }).catch(function() {});
}

/* Resolves once the WHOLE answer is here: on weak wifi the headers can arrive and
   the rest never follow. */
function fromNetwork(req) {
  // Revalidate with the server so the HTTP cache can't pin a stale asset
  // (navigation Requests can't be cloned with a cache override, so they keep req).
  var sent = req.mode === 'navigate'
    ? fetch(req)
    : fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
  return sent.then(function(res) {
    if (!res || res.status !== 200) return res;
    var copy = res.clone();
    return res.clone().arrayBuffer().then(function() {
      saveIfNew(req, copy);
      return res;
    });
  });
}

/* The network failed outright: anything saved is better than nothing. */
function offlineCopy(req) {
  return caches.match(req).then(function(exact) {
    return (req.mode !== 'navigate' && exact) || caches.match(req, { ignoreSearch: true }).then(function(hit) {
      return hit || (req.mode === 'navigate' ? caches.match('./index.html', { ignoreSearch: true }) : Response.error());
    });
  });
}

function networkFirst(req) {
  var isPage = req.mode === 'navigate';
  // While the network may still answer, an asset is only replaced by the exact same
  // release (?v= included): a new page must never run an older release's scripts.
  function saved() { return caches.match(req, { ignoreSearch: isPage }); }
  function ask() {
    return new Promise(function(resolve) {
      var answered = false;
      function answer(res) { answered = true; clearTimeout(timer); resolve(res); }
      var timer = setTimeout(function() {
        saved().then(function(hit) {
          if (!hit || answered) return;      // nothing saved: keep waiting for the network
          stalledUntil = Date.now() + STALL_MS;
          answer(hit);
        });
      }, NETWORK_WAIT_MS);
      fromNetwork(req).then(function(res) {
        if (isPage && !answered) stalledUntil = 0;
        answer(res);
      }, function() { offlineCopy(req).then(answer); });
    });
  }
  // A page from the cache needs its scripts from the cache too, without waiting for each.
  if (!isPage && Date.now() < stalledUntil) return saved().then(function(hit) { return hit || ask(); });
  return ask();
}

self.addEventListener('fetch', function(event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (BYPASS_HOSTS.indexOf(url.hostname) !== -1) return;

  if (req.mode === 'navigate' || url.origin === self.location.origin) {
    event.respondWith(networkFirst(req));
    return;
  }

  event.respondWith(
    caches.match(req).then(function(hit) {
      // Its version is in the URL, so a saved copy is never out of date (see saveIfNew).
      if (hit && req.url.indexOf('https://www.gstatic.com/firebasejs/') === 0) return hit;
      var refresh = fetch(req).then(function(res) {
        if (res && (res.status === 200 || res.type === 'opaque')) {
          var copy = res.clone();
          caches.open(CDN_CACHE).then(function(cache) { return cache.put(req, copy); }).catch(function() {});
        }
        return res;
      }).catch(function() { return hit; });
      return hit || refresh;
    })
  );
});
