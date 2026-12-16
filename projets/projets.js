// Pages de projet : en-tête, apparition des blocs, sommaire actif et
// blocs alimentés par le bot (recrutements, état des services, chiffres).
(function () {
  var API_BASE = 'https://site15-bot.onrender.com';
  var TOKEN_KEY = 'vs_token';

  var header = document.querySelector('header');
  function onScroll() { header.classList.toggle('scrolled', window.scrollY > 20); }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  var hasIO = 'IntersectionObserver' in window;
  var items = document.querySelectorAll('.reveal');
  if (hasIO) {
    var revealObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('in'); revealObs.unobserve(e.target); }
      });
    }, { threshold: 0.12 });
    items.forEach(function (el) { revealObs.observe(el); });
  } else {
    items.forEach(function (el) { el.classList.add('in'); });
  }

  // Sommaire : surligne la section visible.
  var links = document.querySelectorAll('.subnav a[href^="#"]');
  if (hasIO && links.length) {
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute('href').slice(1)] = a; });
    var navObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        links.forEach(function (a) { a.classList.remove('on'); });
        var a = byId[e.target.id];
        if (a) {
          a.classList.add('on');
          a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      });
    }, { rootMargin: '-40% 0px -55% 0px' });
    Object.keys(byId).forEach(function (id) {
      var s = document.getElementById(id);
      if (s) navObs.observe(s);
    });
  }

  // Horaires de session : surligne le jour actuel (heure locale du visiteur).
  var todayEl = document.querySelector('[data-hours] [data-day="' + new Date().getDay() + '"]');
  if (todayEl) todayEl.classList.add('today');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function getToken() {
    try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
  }
  function getJSON(path, auth) {
    var headers = {};
    if (auth) headers.Authorization = 'Bearer ' + auth;
    return fetch(API_BASE + path, { headers: headers }).then(function (res) {
      if (!res.ok) { var err = new Error('HTTP ' + res.status); err.status = res.status; throw err; }
      return res.json();
    });
  }
  function setNote(id, text, off) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('off', !!off);
  }

  // ---------- Recrutements ouverts ----------
  // Les formulaires sont communs aux deux installations : ceux dont le titre
  // ou la description parle de la Zone-17 vont sur sa page, le reste sur
  // celle de Site-15.
  var Z17_RE = /zone[\s-]?17|onyx|\bz17\b/i;
  // Pôle affiché au-dessus d'une offre, déduit du titre (le bot n'a pas de
  // champ catégorie). Premier mot-clé trouvé, sinon « Staff ».
  var POLES = [
    [/mod[ée]ration|mod[ée]rateur/i, 'Modération'], [/animation|animateur/i, 'Animation'],
    [/d[ée]veloppe|d[ée]v\b|script|build/i, 'Développement'], [/s[ée]curit[ée]|d\.se/i, 'Sécurité'],
    [/m[ée]dical|m[ée]decin|infirm/i, 'Médical'], [/scienti|recherche|chercheur/i, 'Scientifique'],
    [/\bfim\b|intervention/i, 'FIM'], [/administrati|direction|directeur/i, 'Administration']
  ];
  function formPole(title) {
    for (var i = 0; i < POLES.length; i++) if (POLES[i][0].test(title || '')) return POLES[i][1];
    return 'Staff';
  }
  var formsEl = document.querySelector('[data-live="forms"]');
  if (formsEl) {
    var site = formsEl.getAttribute('data-site');
    var token = getToken();
    var loginUrl = API_BASE + '/auth/discord/login?return_to=' + encodeURIComponent(location.pathname);

    if (!token) {
      setNote('forms-note', 'Connexion requise', true);
      formsEl.innerHTML =
        '<div class="empty"><h3>Connecte-toi pour voir les candidatures ouvertes</h3>' +
        '<p>Les formulaires de recrutement sont réservés aux membres connectés avec Discord.</p>' +
        '<a class="btn primary" href="' + esc(loginUrl) + '">Se connecter avec Discord</a></div>';
    } else {
      getJSON('/api/forms', token).then(function (data) {
        var forms = (data.forms || []).filter(function (f) {
          var z = Z17_RE.test((f.title || '') + ' ' + (f.description || ''));
          return site === 'zone17' ? z : !z;
        });
        setNote('forms-note', forms.length + (forms.length > 1 ? ' offres' : ' offre'));
        if (!forms.length) {
          formsEl.innerHTML = site === 'zone17'
            ? '<div class="empty"><h3>Pas encore de recrutement</h3><p>Les départements de la Zone-17 ouvriront leurs recrutements à l\'ouverture. Garde un œil sur le Discord.</p></div>'
            : '<div class="empty"><h3>Aucune candidature ouverte</h3><p>Aucun recrutement staff n\'est actif pour le moment. Les ouvertures sont annoncées sur le Discord.</p></div>';
          return;
        }
        formsEl.innerHTML = forms.map(function (f) {
          return '<a class="form-item" href="/postuler/?form=' + encodeURIComponent(f.id) + '">' +
            '<span class="pole">' + esc(formPole(f.title)) + '</span>' +
            '<h3>' + esc(f.title) + '</h3>' +
            (f.description ? '<p>' + esc(f.description) + '</p>' : '') +
            '<span class="go">Postuler →</span></a>';
        }).join('');
      }).catch(function (err) {
        setNote('forms-note', 'Indisponible', true);
        formsEl.innerHTML = err.status === 401
          ? '<div class="empty"><h3>Session expirée</h3><p>Reconnecte-toi pour voir les candidatures ouvertes.</p><a class="btn primary" href="' + esc(loginUrl) + '">Se reconnecter</a></div>'
          : '<div class="empty"><h3>Liste indisponible</h3><p>Impossible de charger les recrutements pour l\'instant. Tu peux passer directement par la page <a href="/postuler/" style="color:var(--accent)">Postuler</a>.</p></div>';
      });
    }
  }

  // ---------- État des services ----------
  var STATUS = {
    operational: 'Opérationnel', degraded: 'Dégradé', partial_outage: 'Panne partielle',
    major_outage: 'Panne majeure', offline: 'Hors ligne', maintenance: 'Maintenance'
  };
  var statusEl = document.querySelector('[data-live="status"]');
  if (statusEl) {
    getJSON('/api/status').then(function (data) {
      var comps = data.components || [];
      if (!comps.length) throw new Error('vide');
      statusEl.innerHTML = comps.map(function (c) {
        var s = STATUS[c.status] ? c.status : 'operational';
        return '<div class="svc"><span>' + esc(c.name) + '</span><span class="pill ' + s + '">' + STATUS[s] + '</span></div>';
      }).join('');
    }).catch(function () {
      statusEl.innerHTML = '<p class="panel-msg">État indisponible pour l\'instant. Voir la <a href="/statut/" style="color:var(--accent)">page de statut</a>.</p>';
    });
  }

  // ---------- Affluence moyenne par heure (14 jours, heure de Paris) ----------
  var affEl = document.querySelector('[data-live="hours"]');
  if (affEl) {
    var affNote = document.querySelector('[data-k="aff-note"]');
    getJSON('/api/public/game-hours').then(function (d) {
      var hours = (d.hourly || []).map(function (h) { return Number(h.average) || 0; });
      var max = Math.max.apply(null, hours.concat([0]));
      if (hours.length !== 24 || !max) {
        affNote.textContent = 'Pas encore assez de données';
        affEl.innerHTML = '<p class="panel-msg">Le graphique apparaîtra après quelques jours de sessions.</p>';
        return;
      }
      var fr = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
      // formatToParts : en fr-FR, format() donne « 19 h », pas un nombre.
      var nowH = Number((new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date()).find(function (p) { return p.type === 'hour'; }) || {}).value);
      var peakH = hours.indexOf(max);
      affNote.textContent = 'Moyenne sur ' + (Number(d.days) || 14) + ' jours';
      affNote.classList.remove('off');
      affEl.innerHTML = hours.map(function (v, h) {
        var tip = h + 'h : ' + fr.format(v) + ' joueur' + (v >= 2 ? 's' : '') + ' en moyenne';
        return '<div class="hbar' + (h === nowH ? ' now' : '') + (h === peakH ? ' peak' : '') + '" role="listitem" tabindex="0" aria-label="' + tip + '" data-t="' + tip + '">' +
          '<div class="col"><i style="height:' + Math.max(2, (v / max) * 100).toFixed(1) + '%">' +
          (h === peakH ? '<em>' + fr.format(v) + '</em>' : '') + '</i></div>' +
          '<span>' + (h === nowH ? 'maint.' : h % 3 === 0 && Math.abs(h - nowH) > 1 ? h + 'h' : '') + '</span></div>';
      }).join('');
    }).catch(function () {
      affNote.textContent = 'Indisponible';
      affEl.innerHTML = '<p class="panel-msg">Affluence indisponible pour l\'instant.</p>';
    });
  }

  // ---------- Joueurs en jeu (rafraîchi chaque minute) ----------
  var onlineEl = document.querySelector('[data-live="online"]');
  if (onlineEl) {
    var el = function (k) { return onlineEl.querySelector('[data-k="' + k + '"]'); };
    var fmtN = new Intl.NumberFormat('fr-FR');
    var loadOnline = function () {
      getJSON('/api/public/game-live').then(function (d) {
        var n = Number(d.players) || 0;
        var s = Number(d.servers) || 0;
        // Aucun serveur n'a donné signe de vie depuis 90 s : serveur fermé, pas « 0 joueur ».
        el('players').textContent = s ? fmtN.format(n) : 'Fermé';
        el('players').nextElementSibling.textContent = !s ? 'le serveur est fermé pour l\'instant'
          : n > 1 ? 'joueurs en jeu en ce moment' : 'joueur en jeu en ce moment';
        el('servers').textContent = s ? s + (s > 1 ? ' serveurs ouverts' : ' serveur ouvert') : 'Voir les horaires de session';
        el('servers').classList.toggle('off', !s);
        el('discord').textContent = d.discordMembers == null ? '?' : fmtN.format(Number(d.discordMembers) || 0);
      }).catch(function () {
        el('players').textContent = '?';
        el('discord').textContent = '?';
        el('servers').textContent = 'Indisponible';
        el('servers').classList.add('off');
      });
    };
    loadOnline();
    setInterval(loadOnline, 60000);
  }

})();
