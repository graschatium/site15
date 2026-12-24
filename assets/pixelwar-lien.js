// Barre et entrée de menu « Pixel War », visibles seulement quand une guerre est
// annoncée ou en cours. Se charge en dernier et ne montre rien en cas d'erreur.
(function () {
  var local = /^(localhost$|127\.|10\.|192\.168\.)/.test(location.hostname);
  var api = (local ? '' : 'https://site15-bot.onrender.com') + '/api/pixelwar/statut';
  function duree(ms) {
    var m = Math.max(1, Math.round(ms / 60000)), h = Math.floor(m / 60), j = Math.floor(h / 24);
    return j >= 2 ? j + ' jours' : h ? h + ' h ' + String(m % 60).padStart(2, '0') : m + ' min';
  }
  fetch(api).then(function (r) { return r.ok ? r.json() : null; }).then(function (s) {
    if (!s || !s.existe || s.finie) return;
    document.querySelectorAll('[data-pixelwar]').forEach(function (e) { e.hidden = false; });
    var cle = 'vs_pixelwar_ferme', garde = null;
    try { garde = sessionStorage.getItem(cle); } catch (e) { /* ignoré */ }
    if (garde === String(s.debut) + s.commencee) return;
    var css = document.createElement('style');
    css.textContent = 'body.site-z17 #pw-barre{display:none!important}'
      + '#pw-barre{position:fixed;left:0;right:0;bottom:0;z-index:90;display:flex;align-items:stretch;min-height:56px;background:#5059E0;color:#fff;font:500 15px/1.3 Inter,system-ui,sans-serif;padding-bottom:env(safe-area-inset-bottom)}'
      + '#pw-barre p{flex:1;margin:0;padding:10px 20px;align-self:center;min-width:0}#pw-barre b{font:600 17px/1.2 "Space Grotesk",Inter,sans-serif;margin-right:10px}'
      + '#pw-barre a{display:flex;align-items:center;padding:0 26px;background:#fff;color:#0B0C10;font:600 16px "Space Grotesk",Inter,sans-serif;text-decoration:none}'
      + '#pw-barre button{width:52px;border:0;background:#3B43B8;color:#fff;font-size:22px;cursor:pointer}#pw-barre :focus-visible{outline:2px solid #0B0C10;outline-offset:-4px}'
      + '@media(max-width:560px){#pw-barre p{padding:8px 14px;font-size:13px}#pw-barre b{display:block;font-size:15px}#pw-barre a{padding:0 18px}#pw-barre button{width:44px}}';
    var d = document.createElement('div'); d.id = 'pw-barre'; d.setAttribute('role', 'region'); d.setAttribute('aria-label', 'Pixel War');
    var p = document.createElement('p'), b = document.createElement('b'), t = document.createElement('span'), a = document.createElement('a'), f = document.createElement('button');
    b.textContent = s.commencee ? 'Pixel War en cours' : 'Pixel War bientôt';
    t.textContent = s.commencee ? (s.mene ? s.mene + ' mène, ' : '') + 'fin dans ' + duree(s.fin - Date.now()) : 'Début dans ' + duree(s.debut - Date.now());
    a.href = '/pixelwar/'; a.textContent = s.commencee ? 'Jouer' : 'Voir'; f.textContent = '×'; f.setAttribute('aria-label', 'Masquer');
    f.onclick = function () { d.remove(); try { sessionStorage.setItem(cle, String(s.debut) + s.commencee); } catch (e) { /* ignoré */ } };
    p.append(b, t); d.append(p, a, f); document.head.append(css); document.body.append(d);
  }).catch(function () { /* le site marche sans */ });
})();
