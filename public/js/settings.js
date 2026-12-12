// Settings page: Sign out and sidebar navigation. Everything else on the page is a plain link.
(function () {
  var note = document.getElementById('accountNote');
  var out = document.getElementById('signOut');
  if (out) {
    out.addEventListener('click', function () {
      out.disabled = true;
      note.textContent = 'Signing out…';
      fetch('/api/logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        .catch(function () {})
        .then(function () { location.href = '/login.html'; });
    });
  }

  // Sidebar links: go to the page, or scroll to a section on this page.
  document.querySelectorAll('nav [data-go]').forEach(function (b) {
    b.addEventListener('click', function () {
      var dest = b.dataset.go;
      if (dest.indexOf('#') >= 0 && dest.split('#')[0] === location.pathname) {
        document.getElementById(dest.split('#')[1]).scrollIntoView({ behavior: 'smooth', block: 'start' });
        history.replaceState(null, '', dest);
      } else {
        location.href = dest;
      }
    });
  });

  // Opening /settings.html#help scrolls straight to the help section.
  if (location.hash) {
    var target = document.getElementById(location.hash.slice(1));
    if (target) target.scrollIntoView({ block: 'start' });
  }
})();
