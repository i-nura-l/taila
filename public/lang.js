// Runs before the page draws: people who chose Kyrgyz do not see a flash of Russian.
// A separate file (not inline) so the site's Content-Security-Policy can forbid inline scripts.
try {
  if (localStorage.getItem('taila_lang') === 'ky') {
    document.documentElement.lang = 'ky';
    document.documentElement.classList.add('ky-pending');
    setTimeout(function () { document.documentElement.classList.remove('ky-pending'); }, 1500);
  }
} catch (e) {}
