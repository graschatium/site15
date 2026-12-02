// Ban global (/gban sur Discord) : le compte est bloqué sur TOUT le site.
// Chargé (sans defer) dans le <head> de chaque page. Le bot refuse déjà
// toutes les requêtes connectées d'un compte banni ; ce script remplace en
// plus la page par un écran de blocage.
// Le blocage est retenu dans le navigateur (vs_gban) : se déconnecter ne
// suffit pas à le contourner. Il n'est levé qu'après une vérification qui
// répond « non banni » (reconnexion après un déban).
(function () {
  var API_BASE = 'https://site15-bot.onrender.com';
  var TOKEN_KEY = 'vs_token';
  var FLAG_KEY = 'vs_gban';
  var LOGIN_URL = API_BASE + '/auth/discord/login';

  function store(fn) { try { return fn(window.localStorage); } catch (e) { return null; } }

  var urlToken = null;
  try { urlToken = new URL(window.location.href).searchParams.get('token'); } catch (e) { /* ignore */ }
  var token = urlToken || store(function (s) { return s.getItem(TOKEN_KEY); });
  var saved = store(function (s) { return s.getItem(FLAG_KEY); });

  var hideStyle = null;
  function hidePage() {
    if (hideStyle) return;
    hideStyle = document.createElement('style');
    hideStyle.textContent = 'body > *:not(#gban-screen){ display:none !important; } html, body{ overflow:hidden !important; background:#07080B !important; }';
    (document.head || document.documentElement).appendChild(hideStyle);
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function render(info) {
    hidePage();
    var draw = function () {
      if (document.getElementById('gban-screen')) return;
      var date = info.bannedAt ? new Date(info.bannedAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }) : null;
      var el = document.createElement('div');
      el.id = 'gban-screen';
      el.setAttribute('role', 'alert');
      el.innerHTML =
        '<style>' +
        '#gban-screen{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;' +
        'background:radial-gradient(900px 600px at 50% 30%,rgba(240,82,90,0.12),transparent 60%),#07080B;color:#EEF0F6;' +
        "font-family:Inter,system-ui,sans-serif;text-align:center}" +
        '#gban-screen .g-box{max-width:480px;width:100%}' +
        '#gban-screen .g-icon{width:64px;height:64px;margin:0 auto 22px;border-radius:18px;display:grid;place-items:center;' +
        'background:rgba(240,82,90,0.10);border:1px solid rgba(240,82,90,0.35);color:#F0525A;box-shadow:0 14px 40px -12px rgba(240,82,90,0.6)}' +
        '#gban-screen .g-icon svg{width:30px;height:30px}' +
        "#gban-screen .g-title{font-family:'Space Grotesk',Inter,sans-serif;font-size:26px;font-weight:700;letter-spacing:.12em;color:#F0525A;margin-bottom:12px}" +
        '#gban-screen .g-text{font-size:14.5px;line-height:1.65;color:#9AA0B4}' +
        '#gban-screen .g-reason{margin-top:20px;text-align:left;padding:14px 16px;border-radius:12px;background:rgba(240,82,90,0.07);border:1px solid rgba(240,82,90,0.28);font-size:14px;line-height:1.55}' +
        "#gban-screen .g-reason b{display:block;font-family:'JetBrains Mono',monospace;font-size:10.5px;letter-spacing:.12em;color:#F0525A;margin-bottom:6px;text-transform:uppercase}" +
        "#gban-screen .g-meta{margin-top:18px;font-family:'JetBrains Mono',monospace;font-size:11px;color:#5E6477}" +
        '#gban-screen .g-retry{display:inline-block;margin-top:22px;font-size:12.5px;color:#9AA0B4;text-decoration:underline;text-underline-offset:3px}' +
        '</style>' +
        '<div class="g-box">' +
        '<div class="g-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg></div>' +
        '<div class="g-title">COMPTE BANNI</div>' +
        '<p class="g-text">Ton compte a été banni de l\'ensemble des services du Site-15 (ban global). L\'accès à ce site t\'est entièrement bloqué.</p>' +
        (info.reason ? '<div class="g-reason"><b>Motif</b>' + esc(info.reason) + '</div>' : '') +
        '<div class="g-meta">' + (date ? 'Banni le ' + esc(date) + ' · ' : '') + 'Voidline Studio</div>' +
        '<a class="g-retry" href="' + LOGIN_URL + '">Ban levé ? Se reconnecter pour vérifier</a>' +
        '</div>';
      document.body.appendChild(el);
    };
    if (document.body) draw();
    else document.addEventListener('DOMContentLoaded', draw);
  }

  // 1) Déjà marqué banni dans ce navigateur : on bloque tout de suite.
  if (saved) {
    var info = {};
    try { info = JSON.parse(saved) || {}; } catch (e) { /* ignore */ }
    render(info);
  }

  // 2) Vérification auprès du bot (si connecté).
  if (!token) return;
  fetch(API_BASE + '/api/account/ban-status', { headers: { Authorization: 'Bearer ' + token } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) {
      if (!data) return;
      if (data.banned) {
        var payload = { reason: data.reason || null, bannedAt: data.bannedAt || null };
        store(function (s) { s.setItem(FLAG_KEY, JSON.stringify(payload)); });
        render(payload);
      } else if (saved) {
        // Ban levé : on débloque.
        store(function (s) { s.removeItem(FLAG_KEY); });
        window.location.reload();
      }
    })
    .catch(function () { /* bot injoignable : on ne bloque pas sur une erreur réseau */ });
})();
