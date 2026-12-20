// Sélecteur de langue FR / EN, fixé en bas à gauche de l'écran (pas dans la
// barre du haut). Il n'apparaît que sur les pages qui ont une version dans
// l'autre langue, déclarée par <link rel="alternate" hreflang="fr|en">.
(function () {
  const alt = (lang) => document.querySelector(`link[rel="alternate"][hreflang="${lang}"]`);
  const fr = alt('fr'), en = alt('en');
  if (!fr || !en) return;

  const current = (document.documentElement.lang || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr';
  const path = (link) => {
    const u = new URL(link.href, location.href);
    return u.pathname + location.hash;
  };

  const css = `
  .vl-lang{ position:fixed; left:20px; bottom:20px; z-index:90; display:flex; align-items:stretch;
    border:1px solid #2A2D38; background:rgba(16,18,24,0.88); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px);
    font:600 12px/1 'Inter', sans-serif; letter-spacing:0.06em; box-shadow:0 12px 32px rgba(0,0,0,0.35); }
  .vl-lang .vl-lang-icon{ display:flex; align-items:center; justify-content:center; width:38px; color:#9297A8; border-right:1px solid #2A2D38; }
  .vl-lang .vl-lang-icon svg{ width:16px; height:16px; }
  .vl-lang a, .vl-lang span.on{ display:flex; align-items:center; justify-content:center; min-width:42px; height:38px; padding:0 10px; text-decoration:none; }
  .vl-lang span.on{ background:#6E76FF; color:#0A0B0E; }
  .vl-lang a{ color:#9297A8; transition:color .15s ease, background .15s ease; }
  .vl-lang a:hover{ color:#ECEDF1; background:#14161D; }
  .vl-lang a:focus-visible{ outline:2px solid #6E76FF; outline-offset:-2px; }
  @media (max-width:720px){ .vl-lang{ left:12px; bottom:12px; } .vl-lang a, .vl-lang span.on{ height:34px; min-width:38px; } .vl-lang .vl-lang-icon{ width:34px; } }
  @media print{ .vl-lang{ display:none; } }`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  const globe = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/></svg>';
  const cell = (lang, label, title) => lang === current
    ? `<span class="on" aria-current="true" lang="${lang}">${label}</span>`
    : `<a href="${path(lang === 'fr' ? fr : en)}" hreflang="${lang}" lang="${lang}" title="${title}">${label}</a>`;

  const nav = document.createElement('nav');
  nav.className = 'vl-lang';
  nav.setAttribute('aria-label', current === 'en' ? 'Language' : 'Langue');
  nav.innerHTML = `<span class="vl-lang-icon">${globe}</span>${cell('fr', 'FR', 'Version française')}${cell('en', 'EN', 'English version')}`;
  document.body.appendChild(nav);
})();
