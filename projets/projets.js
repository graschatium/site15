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
  var formsEl = document.querySelector('[data-live="forms"]');
  if (formsEl) {
    var site = formsEl.getAttribute('data-site');
    var token = getToken();
    var loginUrl = API_BASE + '/auth/discord/login?return_to=' + encodeURIComponent(location.pathname);

    if (!token) {
      setNote('forms-note', 'Connexion requise', true);
      formsEl.innerHTML =
        '<div class="empty"><h3>Connecte-toi pour voir les postes ouverts</h3>' +
        '<p>Les formulaires de recrutement sont réservés aux membres connectés avec Discord.</p>' +
        '<a class="btn primary" href="' + esc(loginUrl) + '">Se connecter avec Discord</a></div>';
    } else {
      getJSON('/api/forms', token).then(function (data) {
        var forms = (data.forms || []).filter(function (f) {
          var z = Z17_RE.test((f.title || '') + ' ' + (f.description || ''));
          return site === 'zone17' ? z : !z;
        });
        setNote('forms-note', forms.length + (forms.length > 1 ? ' postes ouverts' : ' poste ouvert'));
        if (!forms.length) {
          formsEl.innerHTML = site === 'zone17'
            ? '<div class="empty"><h3>Pas encore de recrutement</h3><p>Les départements de la Zone-17 ouvriront leurs recrutements à l\'ouverture. Garde un œil sur le Discord.</p></div>'
            : '<div class="empty"><h3>Aucun poste ouvert</h3><p>Aucun recrutement n\'est actif pour le moment. Reviens bientôt, les postes ouvrent régulièrement.</p></div>';
          return;
        }
        formsEl.innerHTML = forms.map(function (f) {
          return '<a class="form-item" href="/postuler/?form=' + encodeURIComponent(f.id) + '">' +
            '<h3>' + esc(f.title) + '</h3>' +
            (f.description ? '<p>' + esc(f.description) + '</p>' : '') +
            '<span class="go">Remplir le formulaire →</span></a>';
        }).join('');
      }).catch(function (err) {
        setNote('forms-note', 'Indisponible', true);
        formsEl.innerHTML = err.status === 401
          ? '<div class="empty"><h3>Session expirée</h3><p>Reconnecte-toi pour voir les postes ouverts.</p><a class="btn primary" href="' + esc(loginUrl) + '">Se reconnecter</a></div>'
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

  // ---------- Chiffres de l'intranet ----------
  var statsEl = document.querySelector('[data-live="stats"]');
  if (statsEl) {
    getJSON('/api/public/stats-wrapped').then(function (d) {
      var fmt = new Intl.NumberFormat('fr-FR');
      var rows = [
        [d.cardScans, 'badges scannés'],
        [d.microscopeExams, 'examens au microscope'],
        [d.doctoscpAppointments, 'rendez-vous médicaux'],
        [(d.securityReports || 0) + (d.scienceReports || 0), 'rapports rédigés'],
        [d.securityDocs, 'documents de sécurité'],
        [d.recruitmentApplications, 'candidatures reçues']
      ];
      statsEl.innerHTML = rows.map(function (r) {
        return '<div class="stat"><b>' + fmt.format(Number(r[0]) || 0) + '</b><span>' + r[1] + '</span></div>';
      }).join('');
    }).catch(function () {
      statsEl.innerHTML = '<p class="panel-msg" style="grid-column:1/-1">Chiffres indisponibles pour l\'instant.</p>';
    });
  }
})();
