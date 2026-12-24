// Pages de projet : en-tête, apparition des blocs, sommaire actif et
// blocs alimentés par le bot (recrutements, état des services, chiffres).
(function () {
  var API_BASE = 'https://site15-bot.onrender.com';
  var TOKEN_KEY = 'vs_token';
  // Pages anglaises (/en/projects/…) : mêmes blocs, textes en anglais.
  var EN = document.documentElement.lang === 'en';
  function T(fr, en) { return EN ? en : fr; }
  var LOCALE = EN ? 'en-US' : 'fr-FR';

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
    [/mod[ée]ration|mod[ée]rateur/i, 'Modération', 'Moderation'], [/animation|animateur/i, 'Animation', 'Events'],
    [/d[ée]veloppe|d[ée]v\b|script|build/i, 'Développement', 'Development'], [/s[ée]curit[ée]|d\.se/i, 'Sécurité', 'Security'],
    [/m[ée]dical|m[ée]decin|infirm/i, 'Médical', 'Medical'], [/scienti|recherche|chercheur/i, 'Scientifique', 'Science'],
    [/\bfim\b|intervention/i, 'FIM', 'MTF'], [/administrati|direction|directeur/i, 'Administration', 'Administration']
  ];
  function formPole(title) {
    for (var i = 0; i < POLES.length; i++) if (POLES[i][0].test(title || '')) return EN ? POLES[i][2] : POLES[i][1];
    return 'Staff';
  }
  var formsEl = document.querySelector('[data-live="forms"]');
  if (formsEl) {
    var site = formsEl.getAttribute('data-site');
    var token = getToken();
    var loginUrl = API_BASE + '/auth/discord/login?return_to=' + encodeURIComponent(location.pathname);

    if (!token) {
      setNote('forms-note', T('Connexion requise', 'Sign-in required'), true);
      formsEl.innerHTML =
        '<div class="empty"><h3>' + T('Connecte-toi pour voir les candidatures ouvertes', 'Sign in to see open applications') + '</h3>' +
        '<p>' + T('Les formulaires de recrutement sont réservés aux membres connectés avec Discord.', 'Recruitment forms are for members signed in with Discord. The forms are in French.') + '</p>' +
        '<a class="btn primary" href="' + esc(loginUrl) + '">' + T('Se connecter avec Discord', 'Sign in with Discord') + '</a></div>';
    } else {
      getJSON('/api/forms', token).then(function (data) {
        var forms = (data.forms || []).filter(function (f) {
          var z = Z17_RE.test((f.title || '') + ' ' + (f.description || ''));
          return site === 'zone17' ? z : !z;
        });
        setNote('forms-note', forms.length + (EN ? (forms.length > 1 ? ' openings' : ' opening') : (forms.length > 1 ? ' offres' : ' offre')));
        if (!forms.length) {
          formsEl.innerHTML = site === 'zone17'
            ? T('<div class="empty"><h3>Pas encore de recrutement</h3><p>Les départements de la Zone-17 ouvriront leurs recrutements à l\'ouverture. Garde un œil sur le Discord.</p></div>',
                '<div class="empty"><h3>No recruitment yet</h3><p>Zone-17 departments will open recruitment at launch. Keep an eye on the Discord.</p></div>')
            : T('<div class="empty"><h3>Aucune candidature ouverte</h3><p>Aucun recrutement staff n\'est actif pour le moment. Les ouvertures sont annoncées sur le Discord.</p></div>',
                '<div class="empty"><h3>No open applications</h3><p>No staff recruitment is running right now. Openings are announced on the Discord.</p></div>');
          return;
        }
        formsEl.innerHTML = forms.map(function (f) {
          return '<a class="form-item" href="/postuler/?form=' + encodeURIComponent(f.id) + '">' +
            '<span class="pole">' + esc(formPole(f.title)) + '</span>' +
            '<h3>' + esc(f.title) + '</h3>' +
            (f.description ? '<p>' + esc(f.description) + '</p>' : '') +
            '<span class="go">' + T('Postuler →', 'Apply (in French) →') + '</span></a>';
        }).join('');
      }).catch(function (err) {
        setNote('forms-note', T('Indisponible', 'Unavailable'), true);
        formsEl.innerHTML = err.status === 401
          ? '<div class="empty"><h3>' + T('Session expirée', 'Session expired') + '</h3><p>' + T('Reconnecte-toi pour voir les candidatures ouvertes.', 'Sign in again to see open applications.') + '</p><a class="btn primary" href="' + esc(loginUrl) + '">' + T('Se reconnecter', 'Sign in again') + '</a></div>'
          : T('<div class="empty"><h3>Liste indisponible</h3><p>Impossible de charger les recrutements pour l\'instant. Tu peux passer directement par la page <a href="/postuler/" style="color:var(--accent)">Postuler</a>.</p></div>',
              '<div class="empty"><h3>List unavailable</h3><p>Recruitment could not be loaded right now. You can go straight to the <a href="/postuler/" style="color:var(--accent)">Apply page</a> (in French).</p></div>');
      });
    }
  }

  // ---------- État des services ----------
  var STATUS = EN ? {
    operational: 'Operational', degraded: 'Degraded', partial_outage: 'Partial outage',
    major_outage: 'Major outage', offline: 'Offline', maintenance: 'Maintenance'
  } : {
    operational: 'Opérationnel', degraded: 'Dégradé', partial_outage: 'Panne partielle',
    major_outage: 'Panne majeure', offline: 'Hors ligne', maintenance: 'Maintenance'
  };
  var statusEl = document.querySelector('[data-live="status"]');
  if (statusEl) {
    getJSON('/api/status').then(function (data) {
      // Page Site-15 : les services de la Zone-17 n'y ont pas leur place.
      var comps = (data.components || []).filter(function (c) { return c.group !== 'zone17'; });
      if (!comps.length) throw new Error('vide');
      statusEl.innerHTML = comps.map(function (c) {
        var s = STATUS[c.status] ? c.status : 'operational';
        return '<div class="svc"><span>' + esc(c.name) + '</span><span class="pill ' + s + '">' + STATUS[s] + '</span></div>';
      }).join('');
    }).catch(function () {
      statusEl.innerHTML = T('<p class="panel-msg">État indisponible pour l\'instant. Voir la <a href="/statut/" style="color:var(--accent)">page de statut</a>.</p>',
        '<p class="panel-msg">Status unavailable right now. See the <a href="/statut/" style="color:var(--accent)">status page</a>.</p>');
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
        affNote.textContent = T('Pas encore assez de données', 'Not enough data yet');
        affEl.innerHTML = '<p class="panel-msg">' + T('Le graphique apparaîtra après quelques jours de sessions.', 'The chart will appear after a few days of sessions.') + '</p>';
        return;
      }
      var fr = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 });
      // formatToParts : en fr-FR, format() donne « 19 h », pas un nombre.
      var nowH = Number((new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date()).find(function (p) { return p.type === 'hour'; }) || {}).value);
      var peakH = hours.indexOf(max);
      affNote.textContent = T('Moyenne sur ' + (Number(d.days) || 14) + ' jours', 'Average over ' + (Number(d.days) || 14) + ' days, Paris time');
      affNote.classList.remove('off');
      affEl.innerHTML = hours.map(function (v, h) {
        var tip = EN ? (h + ':00: ' + fr.format(v) + ' player' + (v === 1 ? '' : 's') + ' on average')
          : (h + 'h : ' + fr.format(v) + ' joueur' + (v >= 2 ? 's' : '') + ' en moyenne');
        return '<div class="hbar' + (h === nowH ? ' now' : '') + (h === peakH ? ' peak' : '') + '" role="listitem" tabindex="0" aria-label="' + tip + '" data-t="' + tip + '">' +
          '<div class="col"><i style="height:' + Math.max(2, (v / max) * 100).toFixed(1) + '%">' +
          (h === peakH ? '<em>' + fr.format(v) + '</em>' : '') + '</i></div>' +
          '<span>' + (h === nowH ? T('maint.', 'now') : h % 3 === 0 && Math.abs(h - nowH) > 1 ? h + T('h', ':00') : '') + '</span></div>';
      }).join('');
    }).catch(function () {
      affNote.textContent = T('Indisponible', 'Unavailable');
      affEl.innerHTML = '<p class="panel-msg">' + T('Affluence indisponible pour l\'instant.', 'Player activity unavailable right now.') + '</p>';
    });
  }

  // ---------- Joueurs en jeu (rafraîchi chaque minute) ----------
  var onlineEl = document.querySelector('[data-live="online"]');
  if (onlineEl) {
    var el = function (k) { return onlineEl.querySelector('[data-k="' + k + '"]'); };
    var fmtN = new Intl.NumberFormat(LOCALE);
    var loadOnline = function () {
      getJSON('/api/public/game-live').then(function (d) {
        var n = Number(d.players) || 0;
        var s = Number(d.servers) || 0;
        // Aucun serveur n'a donné signe de vie depuis 90 s : serveur fermé, pas « 0 joueur ».
        el('players').textContent = s ? fmtN.format(n) : T('Fermé', 'Closed');
        el('players').nextElementSibling.textContent = !s ? T('le serveur est fermé pour l\'instant', 'the server is closed for now')
          : EN ? (n === 1 ? 'player in game right now' : 'players in game right now')
          : n > 1 ? 'joueurs en jeu en ce moment' : 'joueur en jeu en ce moment';
        el('servers').textContent = s ? s + (EN ? (s > 1 ? ' servers open' : ' server open') : (s > 1 ? ' serveurs ouverts' : ' serveur ouvert')) : T('Voir les horaires de session', 'See session hours');
        el('servers').classList.toggle('off', !s);
        el('discord').textContent = d.discordMembers == null ? '?' : fmtN.format(Number(d.discordMembers) || 0);
      }).catch(function () {
        el('players').textContent = '?';
        el('discord').textContent = '?';
        el('servers').textContent = T('Indisponible', 'Unavailable');
        el('servers').classList.add('off');
      });
    };
    loadOnline();
    setInterval(loadOnline, 60000);
  }

})();
