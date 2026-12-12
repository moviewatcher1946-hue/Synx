// Top bar and status row. Lives in its own file so it loads under a strict script policy (no inline scripts).
(function () {
  // New forwards to the sidebar Upload button; Search reuses the '/' shortcut that main.js already handles.
  document.querySelectorAll('[data-fwd]').forEach(function (b) {
    b.addEventListener('click', function () {
      var target = document.getElementById(b.dataset.fwd);
      if (target) target.click();
    });
  });
  document.querySelectorAll('[data-slash]').forEach(function (b) {
    b.addEventListener('click', function () {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/' }));
    });
  });

  // Status row: mirrors the dashboard's own storage text, drive cards and demo flag.
  var badge = document.getElementById('sxBadge');
  var store = document.getElementById('sxStore');
  var drives = document.getElementById('sxDrives');
  var mode = document.getElementById('sxMode');
  if (!badge || !store || !drives || !mode) return;

  // Only write when a value actually changes. Writing the same text again would fire the observer again.
  function setText(el, value) {
    if (el.textContent !== value) el.textContent = value;
  }
  function setClass(el, name, on) {
    if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
  }

  var busy = false;
  function sync() {
    if (busy) return;
    busy = true;
    try {
      var st = document.getElementById('stTxt');
      var txt = st ? st.textContent.trim() : '';
      setText(store, txt || '\u2013');
      var n = document.querySelectorAll('#folders .folder:not(.skel)').length;
      setText(drives, n ? String(n) : '\u2013');
      var demoBar = document.getElementById('demoBar');
      var demo = demoBar ? !demoBar.hidden : false;
      setText(badge, demo ? 'Demo' : 'Connected');
      setClass(badge, 'demo', demo);
      setText(mode, demo ? 'Sample data' : 'Your drives');
    } finally {
      busy = false;
    }
  }

  // Watch only the places sync() reads from, never the whole body, so our own writes cannot re-trigger it.
  var watch = [
    ['stTxt', { childList: true, characterData: true, subtree: true }],
    ['folders', { childList: true, subtree: true }],
    ['demoBar', { attributes: true, attributeFilter: ['hidden'] }]
  ];
  watch.forEach(function (w) {
    var el = document.getElementById(w[0]);
    if (el) new MutationObserver(sync).observe(el, w[1]);
  });
  sync();
})();
