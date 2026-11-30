// AFTER-PAINT SCRIPTS (perf): a page can list scripts as <script type="text/x-after-paint" src="...">. The browser does not fetch or run those (an unknown type), so nothing competes with the page's first paint
// and its largest image on a slow connection. This file waits until the browser has painted the largest content once (a safety timer, the tab becoming hidden, or a browser without the observer all start them
// anyway), then loads them in their written order exactly like normal scripts (same src including its cache stamp, executed in order). The scripts never relied on DOMContentLoaded or load. No storage, no network of its own.
(function () {
  'use strict';
  var started = false;
  function start() {
    if (started) return; started = true;
    var tags = Array.prototype.slice.call(document.querySelectorAll('script[type="text/x-after-paint"][src]'));
    tags.forEach(function (t) {
      var s = document.createElement('script'); s.src = t.getAttribute('src'); s.async = false;   // async=false: injected scripts keep their order
      t.parentNode.replaceChild(s, t);
    });
  }
  function soon() { setTimeout(start, 0); }
  try {
    var po = new PerformanceObserver(function (list) { if (list.getEntries().length) soon(); });
    po.observe({ type: 'largest-contentful-paint', buffered: true });
  } catch (e) { soon(); }
  setTimeout(start, 3000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') start(); });
}());
