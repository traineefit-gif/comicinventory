// set theme before first paint (no flash)
(function () {
  var s;
  try { s = localStorage.getItem('theme'); } catch { s = null; }
  var dark = s ? s === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
