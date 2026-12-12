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
  function sync() {
    var st = document.getElementById('stTxt');
    var txt = st ? st.textContent.trim() : '';
    store.textContent = txt || '\u2013';
    var n = document.querySelectorAll('#folders .folder:not(.skel)').length;
    drives.textContent = n ? String(n) : '\u2013';
    var demoBar = document.getElementById('demoBar');
    var demo = demoBar ? !demoBar.hidden : false;
    badge.textContent = demo ? 'Demo' : 'Connected';
    badge.classList.toggle('demo', demo);
    mode.textContent = demo ? 'Sample data' : 'Your drives';
  }
  new MutationObserver(sync).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  sync();
})();
