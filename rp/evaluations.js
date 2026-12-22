// Plateforme d'évaluation de l'intranet RP (Site-15).
//
// Écran transversal ouvert depuis le menu Site-15 (ou /rp/?evaluations) :
//   Mes évaluations   passer une évaluation, voir sa note
//   Portails          ouvrir un portail pour des candidats, corriger les copies
//   Bibliothèque      créer, modifier, importer et exporter (JSON)
//   En évaluation     (direction) fermer les documents à un agent
//   Rôles             (direction) qui crée, qui fait passer, qui forme
//
// Chargé après rp/upgrades.js, dont il reprend les outils (window.RPX.util).
// Routes du bot : /api/rp/x/eval/* (src/evaluationRoutes.js).
(function () {
  'use strict';
  const { $, $$, esc, api, toast, dialog, ask, fmtDate, fmtDateTime } = window.RPX.util;
  const B = '/api/rp/x/eval';
  const enc = encodeURIComponent;
  const TYPES = { texte: 'Réponse développée', court: 'Réponse courte', trous: 'Texte à trous', ordre: "Remettre dans l'ordre", choix: 'Choix unique', choix_multiple: 'Choix multiple' };
  const KINDS = { examen: 'Examen', concours: 'Concours', formation: 'Formation' };
  const STATUS = { scheduled: ['Rattrapage prévu', 'info'], in_progress: ['En cours', 'info'], submitted: ['À corriger', 'warn'], graded: ['Note prête', 'info'], published: ['Note publiée', 'good'] };
  const LOCKS = { none: 'Documents ouverts', during: 'Documents fermés pendant la copie', open: "Documents fermés dès l'ouverture" };
  const RULES = { rank: 'Grade', division: 'Division', discord: 'Rôle Discord', agent: 'Agent' };
  const RIGHTS = [['edit', 'Créer', 'Créer et modifier les évaluations'], ['exams', 'Examens', 'Ouvrir un portail et corriger les copies'], ['trainings', 'Formations', 'Publier des formations sur le portail des formations']];
  const ERR = {
    forbidden: "Tu n'as pas ce droit dans ce département.", not_found: 'Introuvable : cet élément a peut-être été supprimé.', audience_required: 'Choisis au moins un candidat, un grade ou un département.',
    lock_open_agents_only: "Pour fermer les documents dès l'ouverture, choisis des agents précis (pas un grade ni un département).", lock_open_own_dept: "Tu ne peux fermer les documents dès l'ouverture que pour les agents de ton département.",
    bad_closing_date: 'La fermeture doit être dans le futur (un an au plus).', bad_date: 'La date de fin doit être dans le futur (un an au plus).', portal_closed: 'Ce portail est fermé.', no_character: 'Il te faut un personnage actif.',
    time_over: 'Le temps est écoulé : ta copie a été remise avec les dernières réponses enregistrées.', already_submitted: 'Cette copie est déjà remise.', still_composing: 'Le candidat compose encore.', own_copy: 'Tu ne peux pas corriger ta propre copie.',
    not_graded: "Valide d'abord la note.", director_required: 'Ce portail contient des copies : seule la direction peut le supprimer.', agent_not_found: 'Agent introuvable dans ce département.', already_restricted: 'Cet agent est déjà en évaluation.',
    own_restriction: "Tu ne peux pas lever ta propre mise en évaluation : demande à un autre membre de la direction.", not_timed: "Cette copie n'a pas de limite de temps.", under_evaluation: 'Documents fermés : tu es en évaluation.', oral_only: "Épreuve orale : c'est l'évaluateur qui ouvre ta fiche.", too_early: "Ce rattrapage n'est pas encore ouvert.", two_reviewers: 'Deux correcteurs notent déjà cette copie.', not_published: "Publie d'abord la note.", already_retaken: 'Un rattrapage a déjà été accordé pour cette copie.', parts_required: 'Choisis au moins une partie.', marks_missing: 'Il reste des questions à noter.', internal_error: 'Erreur du serveur, réessaie dans un instant.',
  };
  const msg = (e) => e?.detail && typeof e.detail === 'string' ? e.detail : ERR[e?.message] || e?.message || 'Erreur.';
  const fr = (n) => String(Math.round((Number(n) || 0) * 100) / 100).replace('.', ',');
  const md = (t) => (typeof renderReportMd === 'function' ? renderReportMd(t || '') : esc(t || '').replace(/\n/g, '<br>')); // eslint-disable-line no-undef
  const tag = (label, kind = '') => `<span class="ev-tag ${kind}">${esc(label)}</span>`;
  const empty = (t) => `<div class="empty-row">${t}</div>`;
  const block = (title, side, body) => `<section class="ev-block"><div class="ev-block-head"><h2>${title}</h2><div class="ev-block-side">${side || ''}</div></div>${body}</section>`;
  // Action d'un bouton : désactivé pendant l'appel, erreur affichée en clair.
  async function run(btn, fn) {
    if (btn) btn.disabled = true;
    try { return await fn(); } catch (e) { toast(msg(e), 'error'); return undefined; } finally { if (btn?.isConnected) btn.disabled = false; }
  }
  const localInput = (ms) => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

  let root = null; let onBack = null; let home = null; let tab = 'mine'; let dept = null; let leave = null; let people = null;

  // ---------------------------------------------------------------
  // Cadre : en-tête, onglets, choix du département
  // ---------------------------------------------------------------
  async function open(el, back) {
    root = el; onBack = back; tab = 'mine'; dept = null; people = null;
    root.innerHTML = '<div class="center-msg">Chargement de la plateforme…</div>';
    try { home = await api(`${B}/home`); } catch (e) { root.innerHTML = `<div class="center-msg">${esc(msg(e))}</div>`; return; }
    frame();
  }
  // Mode administrateur du staff : même mécanisme que la case du choix de département.
  /* global adminOverrideDeptId:writable, context */
  const canAdmin = () => typeof context !== 'undefined' && !!context?.canUseAdminOverride;
  const deptsWith = (...rights) => home.depts.filter((d) => rights.some((r) => home.rights[d.id]?.[r]));
  const tabs = () => [
    ['mine', 'Mes évaluations', home.depts],
    ['sessions', 'Portails et copies', deptsWith('exams')],
    ['library', 'Bibliothèque', deptsWith('edit', 'exams')],
    ['restrict', 'En évaluation', deptsWith('director')],
    ['roles', 'Rôles', deptsWith('director')],
  ].filter(([, , d]) => d.length);
  const VIEWS = { mine: viewMine, sessions: viewSessions, library: viewLibrary, restrict: viewRestrict, roles: viewRoles };

  // Quitter une copie ou un éditeur : leave() peut refuser (travail non enregistré).
  async function canLeave() {
    if (!leave) return true;
    if (!(await leave())) return false;
    leave = null;
    return true;
  }
  function frame() {
    leave = null;
    const list = tabs();
    if (!list.some(([id]) => id === tab)) tab = 'mine';
    const usable = list.find(([id]) => id === tab)[2];
    if (tab !== 'mine' && !usable.some((d) => d.id === dept)) dept = usable[0].id;
    root.innerHTML = `<div class="ev-screen">
      <div class="terminal-topbar"><div class="terminal-topbar-inner"><div>
        <button class="terminal-breadcrumb" id="ev-back" type="button">← SITE-15 // RETOUR AU MENU</button>
        <div class="terminal-title" style="margin-top:8px;">PLATEFORME D'ÉVALUATION</div>
        <div class="terminal-subtitle">TRANSVERSAL // EXAMENS, CONCOURS ET FORMATIONS</div>
      </div>${canAdmin() ? `<label class="rpx-switch"><input type="checkbox" id="ev-admin"${adminOverrideDeptId ? ' checked' : ''}> Mode administrateur</label>` : ''}</div></div>
      <div class="terminal-tabs" role="tablist">${list.map(([id, label]) => `<button class="terminal-tab${id === tab ? ' active' : ''}" role="tab" aria-selected="${id === tab}" data-evtab="${id}" type="button">${label}</button>`).join('')}</div>
      <div class="ev-body">
        ${home.restriction ? restrictionBand(home.restriction) : ''}
        ${tab !== 'mine' && usable.length > 1 ? `<div class="ev-dept"><label for="ev-dept">Département</label><select id="ev-dept">${usable.map((d) => `<option value="${esc(d.id)}"${d.id === dept ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></div>` : ''}
        <div id="ev-main"><div class="center-msg">Chargement…</div></div>
      </div></div>`;
    $('#ev-back', root).addEventListener('click', async () => { if (await canLeave()) { adminOverrideDeptId = null; onBack(); } });
    $$('[data-evtab]', root).forEach((b) => b.addEventListener('click', async () => { if (await canLeave()) { tab = b.dataset.evtab; if (tab === 'mine') home = await api(`${B}/home`).catch(() => home); frame(); } }));
    $('#ev-admin', root)?.addEventListener('change', async (e) => {
      if (!(await canLeave())) { e.target.checked = !e.target.checked; return; }
      adminOverrideDeptId = e.target.checked ? 'security' : null;
      open(root, onBack);
    });
    $('#ev-dept', root)?.addEventListener('change', async (e) => { if (await canLeave()) { dept = e.target.value; frame(); } else e.target.value = dept; });
    show(VIEWS[tab]);
  }
  // Affiche une vue ; une réponse arrivée après un changement d'écran est ignorée.
  let turn = 0;
  async function show(view, ...args) {
    turn += 1;
    const mine = turn;
    // Conteneur neuf à chaque écran : les écouteurs de l'écran précédent partent avec l'ancien.
    const main = document.createElement('div');
    main.id = 'ev-main';
    main.innerHTML = '<div class="center-msg">Chargement…</div>';
    $('#ev-main', root).replaceWith(main);
    try { await view({ main, stale: () => mine !== turn || !main.isConnected }, ...args); } catch (e) { if (mine === turn) main.innerHTML = `<div class="center-msg">${esc(msg(e))}</div>`; }
    if (mine === turn) window.scrollTo({ top: 0 });
  }
  const restrictionText = (r) => `${r.source === 'direction' ? `Mise en évaluation${r.byName ? ` par ${r.byName}` : ''}` : `Évaluation « ${r.reason} »`}${r.source === 'direction' && r.reason ? ` · ${r.reason}` : ''} · ${r.until ? `jusqu'au ${fmtDateTime(r.until)}` : r.source === 'direction' ? 'jusqu\'à la levée par ta direction' : 'jusqu\'à la remise de ta copie'}`;
  const restrictionBand = (r) => `<div class="rpx-band warn"><span><b>Tu es en évaluation : les documents de l'intranet te sont fermés.</b><br>${esc(restrictionText(r))}</span></div>`;

  // ---------------------------------------------------------------
  // Mes évaluations
  // ---------------------------------------------------------------
  const verdict = (r) => (r.elimine ? tag('Éliminé', 'bad') : r.admis === true ? tag('Admis', 'good') : r.admis === false ? tag('Non admis', 'bad') : '');
  async function viewMine({ main }) {
    const cur = home.copies.filter((c) => c.status === 'in_progress');
    const retakes = home.copies.filter((c) => c.status === 'scheduled');
    const past = home.copies.filter((c) => c.status !== 'in_progress' && c.status !== 'scheduled');
    const todo = home.open.length + cur.length + retakes.length;
    main.innerHTML = `
      ${block('À passer', `<span class="count">${todo}</span>`, todo ? `<div class="ev-cards">${cur.map((c) => `
        <article class="ev-card"><div class="ev-card-top">${tag('En cours', 'warn')}<span>${esc(c.deptName)}</span></div><h3>${esc(c.title)}</h3>
          <p>${c.deadlineAt ? `À remettre avant le ${esc(fmtDateTime(c.deadlineAt))}.` : 'Sans limite de temps.'}</p><button class="btn small" type="button" data-copy="${esc(c.id)}">Reprendre ma copie</button></article>`).join('')}${retakes.map((c) => `
        <article class="ev-card"><div class="ev-card-top">${tag('Rattrapage', 'warn')}<span>${esc(c.deptName)}</span></div><h3>${esc(c.title)}</h3>
          <p>${esc((c.partTitles || []).join(', '))} · ${c.minutes ? `${fr(c.minutes)} min` : 'sans limite de temps'}${c.availableAt > Date.now() ? ` · à partir du ${esc(fmtDateTime(c.availableAt))}` : ''}</p>
          <button class="btn small" type="button" data-begin="${esc(c.id)}"${c.availableAt > Date.now() ? ' disabled' : ''}>Commencer le rattrapage</button></article>`).join('')}${home.open.map((s) => `
        <article class="ev-card"><div class="ev-card-top">${tag(KINDS[s.type])}<span>${esc(s.deptName)}</span></div><h3>${esc(s.title)}</h3>
          <p>${s.questions} questions · noté sur ${fr(s.noteSur)} · ${s.oral ? 'épreuve orale ou pratique' : s.dureeMinutes ? `${fr(s.dureeMinutes)} min` : 'sans limite de temps'}${s.closesAt ? ` · ferme le ${esc(fmtDateTime(s.closesAt))}` : ''}</p>
          ${s.oral ? `<p>Présente-toi à ${esc(s.byName)} : ton évaluateur te note en direct.</p>` : `<button class="btn small" type="button" data-start="${esc(s.id)}">Voir et commencer</button>`}</article>`).join('')}</div>` : empty("Aucune évaluation n'est ouverte pour toi en ce moment."))}
      ${block('Mes copies', `<span class="count">${past.length}</span>`, past.length ? `<div class="ev-list">${past.map((c) => `
        <button type="button" class="ev-row link" data-copy="${esc(c.id)}"><span class="ev-row-main"><b>${esc(c.title)}</b><small>${esc(c.deptName)} · remise le ${esc(fmtDateTime(c.submittedAt))}</small></span>${c.result ? `<span class="ev-note">${fr(c.result.note)}<small>/${fr(c.result.sur)}</small></span>${verdict(c.result)}` : tag('En correction', 'info')}</button>`).join('')}</div>` : empty('Tes copies remises et tes notes apparaîtront ici.'))}`;
    $$('[data-copy]', main).forEach((b) => b.addEventListener('click', () => show(viewCopy, b.dataset.copy)));
    $$('[data-begin]', main).forEach((b) => b.addEventListener('click', () => run(b, async () => {
      const c = retakes.find((x) => x.id === b.dataset.begin);
      if (!(await ask(c.title, `${c.minutes ? `Tu as ${fr(c.minutes)} minutes. ` : ''}Tu ne repasses que : ${(c.partTitles || []).join(', ')}. La nouvelle note remplace l'ancienne sur ${c.partTitles?.length > 1 ? 'ces parties' : 'cette partie'}.`, 'Commencer'))) return;
      await api(`${B}/copies/${enc(c.id)}/begin`, { method: 'POST' });
      show(viewCopy, c.id);
    })));
    $$('[data-start]', main).forEach((b) => b.addEventListener('click', () => {
      const s = home.open.find((x) => x.id === b.dataset.start);
      dialog({
        title: s.title,
        body: `${s.description ? `<p class="rpx-p">${esc(s.description)}</p>` : ''}${s.consignes ? `<div class="ev-md">${md(s.consignes)}</div>` : ''}
          <ul class="ev-points">${s.dureeMinutes ? `<li>Tu as <b>${fr(s.dureeMinutes)} minutes</b>. Le temps démarre maintenant et continue même si tu fermes la page.</li>` : ''}${s.lock !== 'none' ? "<li>Les documents de l'intranet te sont fermés jusqu'à la remise de ta copie.</li>" : ''}<li>Tes réponses s'enregistrent toutes seules. Une seule tentative.</li><li>Reste sur cette page : le correcteur voit combien de fois tu l'as quittée.</li></ul>`,
        actions: [{ label: 'Plus tard', ghost: true }, { label: 'Commencer', run: async () => {
          try { const out = await api(`${B}/sessions/${enc(s.id)}/start`, { method: 'POST' }); show(viewCopy, out.id); return true; } catch (e) { toast(msg(e), 'error'); return false; }
        } }],
      });
    }));
  }
  async function backToMine() { home = await api(`${B}/home`).catch(() => home); tab = 'mine'; frame(); }

  // ---------------------------------------------------------------
  // Passer une évaluation
  // ---------------------------------------------------------------
  const qHead = (q, n) => `<div class="ev-q-head"><span class="ev-q-n">${n}</span><div class="ev-q-t">${q.titre ? `<h4>${esc(q.titre)}</h4>` : ''}<div class="ev-md">${md(q.enonce)}</div></div><div class="ev-q-meta">${q.eliminatoire ? tag('Éliminatoire', 'bad') : ''}${q.optionnelle ? tag('Facultatif') : ''}${q.coef ? `<span>Coef. ${fr(q.coef)}</span>` : ''}</div></div>`;
  const filled = (q, a) => (a === undefined ? false : typeof a === 'string' ? !!a.trim() : a.some((x) => x !== ''));

  // Navigation entre les parties d'une copie : une partie à la fois, ou tout (index -1).
  function partNav(main, parts, { all = false, start = 0, onGo } = {}) {
    const secs = $$('.ev-part', main); const nav = $('.ev-nav', main);
    if (parts.length < 2) { nav.remove(); onGo?.(-1); return { go() {}, info() {}, of: () => 0 }; }
    nav.innerHTML = `${all ? '<button type="button" data-go="-1"><b>Tout</b></button>' : ''}${parts.map((p, i) => `<button type="button" data-go="${i}" title="${esc(p.titre)}"><b>Partie ${i + 1}</b><small></small></button>`).join('')}`;
    function go(i, scroll = true) {
      secs.forEach((s, k) => { s.hidden = i >= 0 && k !== i; });
      $$('[data-go]', nav).forEach((b) => { const on = Number(b.dataset.go) === i; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'step' : 'false'); });
      onGo?.(i);
      if (scroll) nav.scrollIntoView({ block: 'start' });
    }
    nav.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(Number(b.dataset.go)); });
    go(start, false);
    return { go, info: (i, t) => { $(`[data-go="${i}"] small`, nav).textContent = t; }, of: (qid) => parts.findIndex((p) => p.questions.some((q) => q.id === qid)) };
  }

  async function viewCopy(v, id) {
    const c = await api(`${B}/copies/${enc(id)}`);
    if (v.stale()) return;
    if (c.status === 'scheduled') { backToMine(); return; }
    if (c.status !== 'in_progress') { copyResult(v, c); return; }
    const { main } = v;
    const ev = c.evaluation; const answers = c.answers || {};
    const questions = ev.parties.flatMap((p) => p.questions);
    const skew = c.now - Date.now();
    const steps = ev.affichage === 'parties' && ev.parties.length > 1;
    let n = 0;
    const field = (q) => {
      const a = answers[q.id]; const f = `ev-a-${q.id}`; const name = esc(q.titre || q.enonce.slice(0, 80));
      if (q.type === 'texte') return `<textarea id="${f}" data-q="${q.id}" rows="6" maxlength="8000" aria-label="${name}" placeholder="Ta réponse">${esc(a || '')}</textarea>`;
      if (q.type === 'court') return `<input id="${f}" data-q="${q.id}" maxlength="500" aria-label="${name}" placeholder="Ta réponse" value="${esc(a || '')}">`;
      if (q.type === 'trous') { let k = 0; return `<div class="ev-holes" data-holes="${q.id}">${q.lignes.map((l) => `<p>${esc(l.texte)} ${Array.from({ length: l.cases }, (_, i) => `<input maxlength="100" aria-label="${esc(l.texte)}, case ${i + 1}" value="${esc(a?.[k++] || '')}">`).join(' ')}</p>`).join('')}</div>`; }
      if (q.type === 'ordre') return `<div class="ev-order" data-order="${q.id}"></div>`;
      return `<div class="ev-opts">${q.options.map((o, i) => `<label class="ev-opt"><input type="${q.type === 'choix' ? 'radio' : 'checkbox'}" name="${f}" data-opt="${q.id}" value="${i}"${a?.includes(i) ? ' checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`;
    };
    main.innerHTML = `<div class="ev-exam">
      <div class="ev-bar"><div><b>${esc(ev.titre)}</b><small>${esc(c.name)}${c.rank ? ` · ${esc(c.rank)}` : ''}</small></div><span id="ev-done"></span><span id="ev-saved" role="status"></span>${c.deadlineAt ? '<span id="ev-time" role="timer"></span>' : ''}<button class="btn small" type="button" data-submit>Remettre</button></div>
      ${ev.consignes ? `<div class="ev-consignes"><h3>Consignes</h3><div class="ev-md">${md(ev.consignes)}</div></div>` : ''}
      ${steps ? '<nav class="ev-nav" aria-label="Parties"></nav>' : ''}
      ${ev.parties.map((p) => `<section class="ev-part"><div class="ev-part-head"><h2>${esc(p.titre)}</h2><span>${p.optionnelle ? 'Facultatif' : p.sur ? `${fr(p.sur)} points` : ''}</span></div>${p.consigne ? `<div class="ev-md ev-part-c">${md(p.consigne)}</div>` : ''}${p.questions.map((q) => { n += 1; return `<div class="ev-q">${qHead(q, n)}${field(q)}</div>`; }).join('')}</section>`).join('')}
      <div class="ev-end">${steps ? '<button class="btn ghost" type="button" data-step="-1">Partie précédente</button><button class="btn" type="button" data-step="1">Partie suivante</button>' : ''}<button class="btn" type="button" data-submit id="ev-last">Remettre ma copie</button></div></div>`;

    // Une partie à la fois : on reprend à la première partie incomplète.
    let nav = null; let part = 0;
    if (steps) {
      nav = partNav(main, ev.parties, {
        start: Math.max(0, ev.parties.findIndex((p) => p.questions.some((q) => !q.optionnelle && !filled(q, answers[q.id])))),
        onGo: (i) => { part = i; const last = i === ev.parties.length - 1; $('[data-step="-1"]', main).hidden = i === 0; $('[data-step="1"]', main).hidden = last; $('#ev-last', main).hidden = !last; },
      });
      $$('[data-step]', main).forEach((b) => b.addEventListener('click', () => nav.go(part + Number(b.dataset.step))));
    }
    // Enregistrement automatique, un seul envoi à la fois.
    let dirty = false; let timer = null; let saving = null; let over = false; let checking = false;
    const savedEl = $('#ev-saved', main);
    const count = () => { const need = questions.filter((q) => !q.optionnelle); $('#ev-done', main).textContent = `${need.filter((q) => filled(q, answers[q.id])).length}/${need.length} répondues`; if (nav) ev.parties.forEach((p, i) => { const r = p.questions.filter((q) => !q.optionnelle); nav.info(i, r.length ? `${r.filter((q) => filled(q, answers[q.id])).length}/${r.length}` : 'Facultatif'); }); };
    const plan = (ms) => { clearTimeout(timer); timer = setTimeout(save, ms); };
    async function save() {
      clearTimeout(timer);
      if (saving) { await saving; }
      if (!dirty || over) return;
      dirty = false;
      savedEl.textContent = 'Enregistrement…';
      saving = api(`${B}/copies/${enc(id)}/answers`, { method: 'PUT', body: { answers } })
        .then((r) => { if (r?.deadlineAt) c.deadlineAt = r.deadlineAt; savedEl.className = ''; savedEl.textContent = `Enregistré à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`; })
        .catch((e) => {
          if (e.message === 'time_over' || e.message === 'already_submitted') { over = true; toast(msg(e), 'error'); finish(); return; }
          dirty = true; savedEl.className = 'bad'; savedEl.textContent = 'Non enregistré, nouvel essai…'; plan(5000);
        }).finally(() => { saving = null; });
      await saving;
    }
    const touch = (qid, value) => { answers[qid] = value; dirty = true; count(); plan(2500); };
    const onUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', onUnload);
    // Sorties de page : comptées quand l'onglet n'est plus affiché.
    let away = null;
    const onHide = () => {
      if (over) return;
      if (document.hidden) { away = Date.now(); api(`${B}/copies/${enc(id)}/exit`, { method: 'POST', body: {} }).catch(() => {}); save(); } else if (away) { api(`${B}/copies/${enc(id)}/exit`, { method: 'POST', body: { back: true, ms: Date.now() - away } }).catch(() => {}); away = null; }
    };
    document.addEventListener('visibilitychange', onHide);
    const cleanup = () => { document.removeEventListener('visibilitychange', onHide); clearTimeout(timer); clearInterval(clock); window.removeEventListener('beforeunload', onUnload); leave = null; };
    function finish() { cleanup(); if (!v.stale()) backToMine(); }
    leave = async () => {
      await save();
      if (dirty && !(await ask('Quitter', "Tes dernières réponses n'ont pas pu être enregistrées. Quitter quand même ?", 'Quitter', true))) return false;
      cleanup(); return true;
    };
    async function submit() {
      clearTimeout(timer);
      if (saving) await saving;
      if (over) return;
      over = true;
      try { await api(`${B}/copies/${enc(id)}/submit`, { method: 'POST', body: { answers } }); toast('Copie remise.', 'success'); } catch (e) {
        if (e.message !== 'time_over' && e.message !== 'already_submitted') { over = false; dirty = true; toast(`Copie non remise : ${msg(e)}`, 'error'); plan(5000); return; }
        toast(msg(e), 'error');
      }
      finish();
    }
    const clock = setInterval(() => {
      if (!main.isConnected || v.stale()) { cleanup(); return; }
      const el = $('#ev-time', main); if (!el) return;
      const left = Math.max(0, Math.ceil((c.deadlineAt - Date.now() - skew) / 1000));
      const h = Math.floor(left / 3600);
      el.textContent = `${h ? `${h}:` : ''}${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
      el.classList.toggle('bad', left < 300);
      if (!left && !over && !checking) {
        // Le correcteur a peut-être ajouté du temps : on vérifie avant de remettre.
        checking = true;
        api(`${B}/copies/${enc(id)}`).catch(() => null).then((x) => {
          if (x?.status === 'in_progress' && x.deadlineAt > c.deadlineAt) { c.deadlineAt = x.deadlineAt; toast('Du temps a été ajouté à ta copie.', 'success'); } else return submit();
          return null;
        }).finally(() => { checking = false; });
      }
    }, 1000);

    main.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.q) touch(t.dataset.q, t.value);
      else if (t.dataset.opt) touch(t.dataset.opt, $$(`[data-opt="${t.dataset.opt}"]:checked`, main).map((x) => Number(x.value)));
      else { const h = t.closest('[data-holes]'); if (h) touch(h.dataset.holes, $$('input', h).map((x) => x.value)); }
    });
    // Remettre dans l'ordre : flèches (clavier et tactile) ou glisser-déposer.
    questions.filter((q) => q.type === 'ordre').forEach((q) => {
      const box = $(`[data-order="${q.id}"]`, main);
      let items = [...(answers[q.id] || q.elements)]; let from = null;
      const fixed = (i) => q.extremitesFixes && (i === 0 || i === items.length - 1);
      const move = (a, b, focus) => { if (b < 0 || b >= items.length || fixed(a) || fixed(b) || a === b) return; items.splice(b, 0, items.splice(a, 1)[0]); touch(q.id, [...items]); draw(); if (focus) ($(`[data-i="${b}"] [data-m="${focus}"]:not(:disabled)`, box) || $(`[data-i="${b}"] button:not(:disabled)`, box))?.focus(); };
      function draw() {
        box.innerHTML = items.map((x, i) => `<div class="ev-ord${fixed(i) ? ' fixed' : ''}" data-i="${i}" draggable="${!fixed(i)}"><span>${i + 1}</span><b>${esc(x)}</b>${fixed(i) ? '<small>Fixe</small>' : `<button type="button" data-m="-1" aria-label="Monter ${esc(x)}"${i === 0 || fixed(i - 1) ? ' disabled' : ''}>↑</button><button type="button" data-m="1" aria-label="Descendre ${esc(x)}"${i === items.length - 1 || fixed(i + 1) ? ' disabled' : ''}>↓</button>`}</div>`).join('');
      }
      box.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) { const i = Number(b.closest('[data-i]').dataset.i); move(i, i + Number(b.dataset.m), b.dataset.m); } });
      box.addEventListener('dragstart', (e) => { from = Number(e.target.closest('[data-i]')?.dataset.i); e.dataTransfer.effectAllowed = 'move'; });
      box.addEventListener('dragover', (e) => { if (from !== null) e.preventDefault(); });
      box.addEventListener('drop', (e) => { e.preventDefault(); const t = e.target.closest('[data-i]'); if (t && from !== null) move(from, Number(t.dataset.i)); from = null; });
      box.addEventListener('dragend', () => { from = null; });
      draw();
    });
    $$('[data-submit]', main).forEach((b) => b.addEventListener('click', async () => {
      const todo = questions.filter((q) => !q.optionnelle && !filled(q, answers[q.id])); const left = todo.length;
      const where = nav && left ? [...new Set(todo.map((q) => nav.of(q.id) + 1))] : [];
      if (await ask('Remettre ma copie', `${left ? `Il reste ${left} question${left > 1 ? 's' : ''} sans réponse${where.length ? ` (partie${where.length > 1 ? 's' : ''} ${where.join(', ')})` : ''}. ` : ''}Une fois remise, ta copie ne peut plus être modifiée.`, 'Remettre')) run(b, submit);
    }));
    count();
  }

  function answerHtml(q, a, view) {
    if (!filled(q, a)) return '<div class="ev-ans none">Sans réponse</div>';
    if (q.type === 'texte' || q.type === 'court') return `<div class="ev-ans">${esc(a)}</div>`;
    if (q.type === 'trous') { let k = 0; return `<div class="ev-ans">${q.lignes.map((l) => `<p>${esc(l.texte)} ${Array.from({ length: l.cases }, () => `<u>${esc(a[k++] || '…')}</u>`).join(' ')}</p>`).join('')}</div>`; }
    if (q.type === 'ordre') return `<ol class="ev-ans ev-ans-ord">${a.map((x, i) => `<li class="${view === 'grade' ? (x === q.elements[i] ? 'ok' : 'ko') : ''}">${esc(x)}</li>`).join('')}</ol>`;
    return `<div class="ev-ans">${a.map((i) => `<p class="${view === 'grade' && q.bonnes?.length ? (q.bonnes.includes(i) ? 'ok' : 'ko') : ''}">${esc(q.options[i])}</p>`).join('')}</div>`;
  }
  function copyResult({ main }, c) {
    const r = c.result; let n = 0;
    main.innerHTML = `<button class="btn ghost small" type="button" id="ev-ret">← Mes évaluations</button>
      <div class="ev-result"><div><h2>${esc(c.title)}${c.retake ? ' · rattrapage' : ''}</h2><p>${esc(c.deptName)} · copie de ${esc(c.name)} · remise le ${esc(fmtDateTime(c.submittedAt))}${c.correctorName ? ` · corrigée par ${esc(c.correctorName)}` : ''}</p></div>${r ? `<div class="ev-big">${fr(r.note)}<small>/${fr(r.sur)}</small></div>${verdict(r)}` : tag('En correction', 'info')}</div>
      ${!r ? empty('Ta copie est remise. Tu recevras un message privé quand la note sera publiée.') : `
        ${r.elimine ? `<div class="rpx-band bad"><span>Question éliminatoire non validée : ${esc(r.eliminations.join(' · '))}</span></div>` : ''}
        <div class="rpx-kpis">${r.parties.filter((p) => p.sur).map((p) => `<div><b>${fr(p.points)}<i>/${fr(p.sur)}</i></b><small>${esc(p.titre)}</small></div>`).join('')}</div>
        ${c.commentaire ? `<div class="ev-consignes"><h3>Avis du correcteur</h3><div class="ev-md">${md(c.commentaire)}</div></div>` : ''}
        ${c.evaluation ? c.evaluation.parties.map((p) => `<section class="ev-part"><div class="ev-part-head"><h2>${esc(p.titre)}</h2></div>${p.questions.map((q) => { n += 1; const m = c.marks[q.id] || {}; return `<div class="ev-q">${qHead(q, n)}${c.oral ? '' : answerHtml(q, c.answers[q.id])}<div class="ev-mark-view">${q.coef && p.sur && m.points !== undefined ? `<b>${fr(m.points)}/${fr(q.coef)}</b>` : ''}${m.valide === false ? tag('Non validée', 'bad') : m.valide ? tag('Validée', 'good') : ''}${m.commentaire ? `<span>${esc(m.commentaire)}</span>` : ''}</div></div>`; }).join('')}</section>`).join('') : ''}`}`;
    $('#ev-ret', main).addEventListener('click', backToMine);
  }

  // ---------------------------------------------------------------
  // Portails et copies
  // ---------------------------------------------------------------
  const audienceText = (a) => (a.all ? 'Tout le Site-15' : [
    ...a.depts.map((d) => home.depts.find((x) => x.id === d)?.name || d),
    ...a.ranks.map((r) => `${r.rank} (${home.depts.find((x) => x.id === r.deptId)?.name || r.deptId})`),
    ...a.agents.map((x) => x.name || x.username)].join(', '));
  async function viewSessions({ main, stale }) {
    const { sessions } = await api(`${B}/sessions?dept=${enc(dept)}`);
    if (stale()) return;
    const row = (s) => `<button type="button" class="ev-row link" data-s="${esc(s.id)}"><span class="ev-row-main"><b>${esc(s.title)}</b><small>${esc(audienceText(s.audience).slice(0, 140))} · ouvert le ${esc(fmtDateTime(s.createdAt))} par ${esc(s.byName)}${s.open && s.closesAt ? ` · ferme le ${esc(fmtDateTime(s.closesAt))}` : ''}</small></span>${s.counts.in_progress ? tag(`${s.counts.in_progress} en cours`, 'info') : ''}${s.counts.submitted ? tag(`${s.counts.submitted} à corriger`, 'warn') : ''}${s.counts.graded ? tag(`${s.counts.graded} à publier`, 'info') : ''}<span class="ev-row-n">${s.counts.total} copie${s.counts.total > 1 ? 's' : ''}</span></button>`;
    const on = sessions.filter((s) => s.open); const off = sessions.filter((s) => !s.open);
    main.innerHTML = block('Portails ouverts', '<button class="btn small" type="button" id="ev-new">Ouvrir un portail</button>', on.length ? `<div class="ev-list">${on.map(row).join('')}</div>` : empty('Aucun portail ouvert. Ouvre un portail pour faire passer une évaluation de la bibliothèque.'))
      + (off.length ? block('Portails fermés', `<span class="count">${off.length}</span>`, `<div class="ev-list">${off.map(row).join('')}</div>`) : '');
    $('#ev-new', main).addEventListener('click', (e) => run(e.currentTarget, () => openPortal()));
    $$('[data-s]', main).forEach((b) => b.addEventListener('click', () => show(viewSession, b.dataset.s)));
  }

  async function openPortal(templateId) {
    const [{ items }, ppl] = await Promise.all([api(`${B}/library?dept=${enc(dept)}`), people || api(`${B}/people`)]);
    people = ppl;
    if (!items.length) { toast("La bibliothèque est vide : crée ou importe d'abord une évaluation.", 'error'); return; }
    const aud = { all: false, depts: [], ranks: [], agents: [] };
    const director = home.rights[dept]?.director;
    await dialog({
      title: 'Ouvrir un portail', wide: true,
      body: `<label class="rpx-lbl" for="evp-t">Évaluation</label><select class="rpx-in" id="evp-t">${items.map((i) => `<option value="${esc(i.id)}"${i.id === templateId ? ' selected' : ''}>${esc(i.title)}</option>`).join('')}</select>
        <div class="rpx-lbl">Pour qui</div>
        <div class="ev-aud"><select class="rpx-in" id="evp-d" aria-label="Département">${ppl.depts.map((d) => `<option value="${esc(d.id)}"${d.id === dept ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
          <select class="rpx-in" id="evp-k" aria-label="Type de public"><option value="agents">Un agent</option><option value="ranks">Un grade</option><option value="depts">Tout le département</option></select>
          <select class="rpx-in" id="evp-v" aria-label="Choix"></select><button class="btn ghost small" type="button" id="evp-add">Ajouter</button></div>
        <div class="ev-chips" id="evp-chips"></div>
        <label class="rpx-switch"><input type="checkbox" id="evp-all"> Ouvrir à tout le Site-15</label>
        <div class="ev-two"><div><label class="rpx-lbl" for="evp-end">Fermeture (facultatif)</label><input class="rpx-in" type="datetime-local" id="evp-end" min="${localInput(Date.now())}"></div>
          <div><label class="rpx-lbl" for="evp-lock">Documents de l'intranet</label><select class="rpx-in" id="evp-lock"><option value="during">Fermés pendant la copie</option>${director ? "<option value=\"open\">Fermés dès l'ouverture du portail</option>" : ''}<option value="none">Laissés ouverts</option></select></div></div>
        <label class="rpx-switch"><input type="checkbox" id="evp-dm" checked> Prévenir les candidats par message privé (40 au plus)</label>
        <label class="rpx-switch"><input type="checkbox" id="evp-anon"> Copies anonymes : le nom apparaît à la publication</label>
        <label class="rpx-switch"><input type="checkbox" id="evp-double"> Double correction : deux correcteurs notent sans se voir</label>
        <label class="rpx-switch"><input type="checkbox" id="evp-show" checked> Montrer la copie corrigée au candidat avec sa note</label>`,
      actions: [{ label: 'Annuler', ghost: true }, { label: 'Ouvrir le portail', run: async (back) => {
        const end = $('#evp-end', back).value;
        try {
          aud.all = $('#evp-all', back).checked;
          const out = await api(`${B}/sessions`, { method: 'POST', body: { deptId: dept, templateId: $('#evp-t', back).value, audience: aud, closesAt: end ? new Date(end).getTime() : null, lock: $('#evp-lock', back).value, notify: $('#evp-dm', back).checked, showCopy: $('#evp-show', back).checked, anonymous: $('#evp-anon', back).checked && !$('#evp-anon', back).disabled, double: $('#evp-double', back).checked } });
          toast(`Portail ouvert pour ${out.targets} agent${out.targets > 1 ? 's' : ''}.`, 'success');
          tab = 'sessions'; frame();
          return true;
        } catch (e) { toast(msg(e), 'error'); return false; }
      } }],
      onMount: (back) => {
        const d = $('#evp-d', back); const k = $('#evp-k', back); const val = $('#evp-v', back);
        const cur = () => ppl.depts.find((x) => x.id === d.value);
        const fill = () => {
          val.hidden = k.value === 'depts';
          const agents = [...cur().agents].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
          val.innerHTML = (k.value === 'agents' ? agents.map((a) => [a.username, `${a.name}${a.rank ? ` · ${a.rank}` : ''}`]) : [...new Set(agents.map((a) => a.rank).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')).map((r) => [r, r])).map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('') || '<option value="">Aucun</option>';
        };
        const chips = () => {
          const all = $('#evp-all', back).checked;
          const list = [...aud.depts.map((x, i) => ['depts', i, ppl.depts.find((y) => y.id === x).name]), ...aud.ranks.map((r, i) => ['ranks', i, `${r.rank} · ${ppl.depts.find((y) => y.id === r.deptId).name}`]), ...aud.agents.map((a, i) => ['agents', i, a.name])];
          $('#evp-chips', back).innerHTML = all ? '<span class="rpx-empty">Tous les personnages actifs du Site-15.</span>' : list.map(([key, i, l]) => `<button type="button" class="ev-chip" data-key="${key}" data-i="${i}" aria-label="Retirer ${esc(l)}">${esc(l)} ×</button>`).join('') || '<span class="rpx-empty">Personne pour le moment.</span>';
        };
        d.addEventListener('change', fill); k.addEventListener('change', fill); $('#evp-all', back).addEventListener('change', chips);
        $('#evp-add', back).addEventListener('click', () => {
          if (k.value === 'depts') { if (!aud.depts.includes(d.value)) aud.depts.push(d.value); } else if (!val.value) return;
          else if (k.value === 'ranks') { if (!aud.ranks.some((r) => r.deptId === d.value && r.rank === val.value)) aud.ranks.push({ deptId: d.value, rank: val.value }); } else if (!aud.agents.some((a) => a.username === val.value)) aud.agents.push({ username: val.value, name: cur().agents.find((a) => a.username === val.value).name });
          chips();
        });
        $('#evp-chips', back).addEventListener('click', (e) => { const b = e.target.closest('[data-key]'); if (b) { aud[b.dataset.key].splice(Number(b.dataset.i), 1); chips(); } });
        // Une épreuve orale se note devant le candidat : ni anonymat, ni documents à fermer.
        const kind = () => { const o = !!items.find((i) => i.id === $('#evp-t', back).value)?.oral; $('#evp-anon', back).disabled = o; $('#evp-lock', back).disabled = o; if (o) $('#evp-lock', back).value = 'none'; };
        $('#evp-t', back).addEventListener('change', kind);
        kind(); fill(); chips();
      },
    });
  }

  const exitText = (c) => (c.exits?.n ? `Page quittée ${c.exits.n} fois${c.exits.ms >= 1000 ? `, ${c.exits.ms < 60000 ? `${Math.round(c.exits.ms / 1000)} s` : `${Math.round(c.exits.ms / 60000)} min`} en tout` : ''}` : '');
  const stateTag = (c) => (c.arbitrage ? tag('À arbitrer', 'bad') : c.status === 'submitted' && c.reviews === 1 ? tag('1 avis sur 2', 'warn') : tag(...STATUS[c.status]));
  function retakeDialog(c, s, done) {
    const parts = c.result.parties;
    dialog({
      title: `Rattrapage · ${c.name}`,
      body: `<p class="rpx-p">Choisis les parties à repasser. La nouvelle note les remplace, les autres sont gardées.</p>
        ${parts.map((p, i) => `<label class="rpx-switch"><input type="checkbox" data-part="${i}"${p.sur && p.points < p.sur / 2 ? ' checked' : ''}> ${esc(p.titre)}${p.sur ? ` · ${fr(p.points)}/${fr(p.sur)}` : ''}</label>`).join('')}
        <div class="ev-two"><div><label class="rpx-lbl" for="evt-d">Possible à partir de</label><select class="rpx-in" id="evt-d"><option value="0">Maintenant</option><option value="24">Demain</option><option value="72" selected>Dans 3 jours</option><option value="168">Dans 7 jours</option><option value="336">Dans 14 jours</option></select></div>
        ${s.oral ? '' : '<div><label class="rpx-lbl" for="evt-m">Durée en minutes</label><input class="rpx-in" type="number" min="1" max="1440" id="evt-m" placeholder="Au prorata"></div>'}</div>`,
      actions: [{ label: 'Annuler', ghost: true }, { label: 'Accorder le rattrapage', run: async (back) => {
        try {
          await api(`${B}/copies/${enc(c.id)}/retake`, { method: 'POST', body: { parts: $$('[data-part]:checked', back).map((x) => Number(x.dataset.part)), delayHours: Number($('#evt-d', back).value), minutes: $('#evt-m', back)?.value || null } });
          toast('Rattrapage accordé.', 'success'); done(); return true;
        } catch (e) { toast(msg(e), 'error'); return false; }
      } }],
      onMount: (back) => { if (s.oral) $('#evt-d', back).closest('.ev-two').remove(); },
    });
  }
  async function viewStats({ main, stale }, src, back) {
    const d = await api(`${B}/stats?${src.session ? `session=${enc(src.session)}` : `template=${enc(src.template)}`}`);
    if (stale()) return;
    const top = Math.max(1, ...(d.repartition || []));
    main.innerHTML = `<button class="btn ghost small" type="button" id="ev-ret">← Retour</button>
      <div class="ev-result"><div><h2>${esc(src.title)}</h2><p>${d.copies ? `${d.copies} copie${d.copies > 1 ? 's' : ''} notée${d.copies > 1 ? 's' : ''}${src.template ? `, ${d.sessions} portail${d.sessions > 1 ? 's' : ''}` : ''}. Les rattrapages ne comptent pas.` : 'Aucune copie notée.'}</p></div></div>
      ${d.copies ? `<div class="rpx-kpis">${[['Moyenne', `${fr(d.moyenne)}<i>/${fr(d.sur)}</i>`], ['Médiane', fr(d.mediane)], ['Plus basse', fr(d.min)], ['Plus haute', fr(d.max)], ['Admis', d.reussite === null ? '-' : `${d.reussite}<i> %</i>`], ['Éliminés', d.elimines]].map(([l, v]) => `<div><b>${v}</b><small>${l}</small></div>`).join('')}</div>
      ${block('Répartition des notes', '', `<div class="ev-bars">${d.repartition.map((n, i) => `<div><span>${fr((i * d.sur) / 5)} à ${fr(((i + 1) * d.sur) / 5)}</span><i><b style="width:${(n / top) * 100}%"></b></i><em>${n}</em></div>`).join('')}</div>`)}
      ${block('Questions, de la plus ratée à la mieux réussie', '', `<div class="ev-bars wide">${d.questions.map((q) => `<div><span>${esc(q.titre)}${q.refus ? ` <small>${q.refus} refus éliminatoire${q.refus > 1 ? 's' : ''}</small>` : ''}</span><i><b class="${q.reussite < 40 ? 'bad' : q.reussite < 65 ? 'warn' : ''}" style="width:${q.reussite}%"></b></i><em>${q.reussite} %</em></div>`).join('')}</div>`)}` : empty('Les statistiques apparaissent dès la première note validée.')}`;
    $('#ev-ret', main).addEventListener('click', back);
  }

  async function viewSession({ main, stale }, id) {
    const { session: s, copies, waiting, waitingCount } = await api(`${B}/sessions/${enc(id)}`);
    if (stale()) return;
    const reload = () => show(viewSession, id);
    const act = (path, method = 'POST', body) => api(`${B}/${path}`, { method, ...(body ? { body } : {}) });
    main.innerHTML = `<button class="btn ghost small" type="button" id="ev-ret">← Portails</button>
      <div class="ev-result"><div><h2>${esc(s.title)}</h2><p>${esc(audienceText(s.audience))}</p><p>${s.closesAt ? `Fermeture le ${esc(fmtDateTime(s.closesAt))}` : 'Fermeture à la main'} · ${s.oral ? 'épreuve orale ou pratique' : `${s.dureeMinutes ? `${fr(s.dureeMinutes)} min` : 'sans limite de temps'} · ${esc(LOCKS[s.lock])}`}${s.anonymous ? ' · copies anonymes' : ''}${s.double ? ' · double correction' : ''}</p></div>${s.open ? tag('Ouvert', 'good') : tag('Fermé')}</div>
      <div class="ev-actions">${s.open ? '<button class="btn small" type="button" data-a="link">Copier le lien</button><button class="btn ghost small" type="button" data-a="close">Fermer le portail</button>' : '<button class="btn ghost small" type="button" data-a="reopen">Rouvrir le portail</button>'}${s.counts.graded ? `<button class="btn small" type="button" data-a="publish">Publier les notes prêtes (${s.counts.graded})</button>` : ''}<button class="btn ghost small" type="button" data-a="stats">Statistiques</button>${s.double ? '<button class="btn ghost small" type="button" data-a="single">Arrêter la double correction</button>' : ''}<button class="btn danger small" type="button" data-a="delete">Supprimer</button></div>
      ${block('Copies', `<span class="count">${copies.length}</span>`, copies.length ? `<div class="ev-table"><table><thead><tr><th>Candidat</th><th>État</th><th>${s.oral ? 'Évaluation' : 'Remise'}</th><th>Note</th><th></th></tr></thead><tbody>${copies.map((c) => `<tr><td><b>${esc(c.name)}</b><br><small>${esc([c.retake ? 'Rattrapage' : '', c.rank, c.deptName].filter(Boolean).join(' · '))}</small></td><td>${stateTag(c)}</td><td>${c.submittedAt ? `${esc(fmtDateTime(c.submittedAt))}${c.auto ? '<br><small>Remise automatique</small>' : ''}${exitText(c) ? `<br><small>${exitText(c)}</small>` : ''}` : c.status === 'scheduled' ? `Dès le ${esc(fmtDateTime(c.availableAt))}` : c.deadlineAt ? `Avant ${esc(fmtDateTime(c.deadlineAt))}` : '-'}</td><td>${c.result ? `<b>${fr(c.result.note)}/${fr(c.result.sur)}</b> ${verdict(c.result)}` : '-'}${c.gap !== null && c.gap !== undefined ? `<br><small>Écart entre correcteurs : ${fr(c.gap)}</small>` : ''}</td>
        <td><div class="ev-cell-btns">${c.status === 'in_progress' ? (c.deadlineAt ? `<button class="btn ghost small" type="button" data-time="${esc(c.id)}">+ 10 min</button>` : '') : c.status === 'scheduled' ? '' : `<button class="btn small" type="button" data-grade="${esc(c.id)}">${c.arbitrage ? 'Arbitrer' : c.status === 'submitted' ? (c.mine ? 'Revoir mon avis' : 'Corriger') : 'Revoir'}</button>`}${c.status === 'published' && !c.retaken ? `<button class="btn ghost small" type="button" data-retake="${esc(c.id)}">Rattrapage</button>` : ''}<button class="btn danger small" type="button" data-reset="${esc(c.id)}" data-n="${esc(c.name)}">Refaire passer</button></div></td></tr>`).join('')}</tbody></table></div>` : empty('Aucune copie pour le moment.'))}
      ${s.oral && s.open && waiting.length ? block('À évaluer', `<span class="count">${waiting.length}</span>`, `<div class="ev-list">${waiting.map((w) => `<div class="ev-row"><span class="ev-row-main"><b>${esc(w.name)}</b></span><button class="btn small" type="button" data-oral="${esc(w.username)}">Évaluer maintenant</button></div>`).join('')}</div>`)
    : waiting.length ? block("N'ont pas commencé", `<span class="count">${waiting.length}</span>`, `<p class="ev-wait">${waiting.map((w) => esc(w.name)).join(', ')}</p>`)
      : waitingCount ? `<p class="ev-wait">${waitingCount} candidat${waitingCount > 1 ? 's n\'ont' : ' n\'a'} pas commencé.</p>` : ''}`;
    $('#ev-ret', main).addEventListener('click', frame);
    $$('[data-oral]', main).forEach((b) => b.addEventListener('click', () => run(b, async () => { const r = await act(`sessions/${enc(id)}/oral`, 'POST', { username: b.dataset.oral }); show(viewGrade, r.id, id); })));
    $$('[data-retake]', main).forEach((b) => b.addEventListener('click', () => retakeDialog(copies.find((c) => c.id === b.dataset.retake), s, reload)));
    const ACT = {
      stats: async () => show(viewStats, { session: id, title: s.title }, () => show(viewSession, id)),
      single: async () => { if (await ask('Arrêter la double correction', "Une seule note suffira. Une copie déjà notée par un correcteur garde cette note.", 'Arrêter')) { await act(`sessions/${enc(id)}/single`); reload(); } },
      link: async () => { await navigator.clipboard.writeText(`${location.origin}/rp/?evaluations`); toast('Lien copié.', 'success'); },
      close: async () => { if (await ask('Fermer le portail', `Plus personne ne pourra commencer.${s.counts.in_progress ? ` ${s.counts.in_progress} copie(s) en cours seront remises telles quelles.` : ''}`, 'Fermer le portail')) { await act(`sessions/${enc(id)}/close`); reload(); } },
      reopen: async () => { await act(`sessions/${enc(id)}/reopen`); reload(); },
      publish: async () => { if (await ask('Publier les notes', 'Chaque candidat verra sa note et recevra un message privé.', 'Publier')) { const r = await act(`sessions/${enc(id)}/publish`); toast(`${r.published} note(s) publiée(s).`, 'success'); reload(); } },
      delete: async () => { if (await ask('Supprimer le portail', copies.length ? `Les ${copies.length} copie(s) et leurs notes seront effacées pour toujours.` : 'Ce portail sera supprimé.', 'Supprimer', true)) { await act(`sessions/${enc(id)}`, 'DELETE'); frame(); } },
    };
    $$('[data-a]', main).forEach((b) => b.addEventListener('click', () => run(b, ACT[b.dataset.a])));
    $$('[data-grade]', main).forEach((b) => b.addEventListener('click', () => show(viewGrade, b.dataset.grade, id)));
    $$('[data-time]', main).forEach((b) => b.addEventListener('click', () => run(b, async () => { await act(`copies/${enc(b.dataset.time)}/time`, 'POST', { minutes: 10 }); toast('10 minutes ajoutées à la copie.', 'success'); reload(); })));
    $$('[data-reset]', main).forEach((b) => b.addEventListener('click', () => run(b, async () => { if (await ask('Refaire passer', `La copie de ${b.dataset.n} sera effacée pour toujours. L'agent pourra recommencer si le portail est ouvert.`, 'Effacer la copie', true)) { await act(`copies/${enc(b.dataset.reset)}/reset`); reload(); } })));
  }

  // ---------------------------------------------------------------
  // Correction
  // ---------------------------------------------------------------
  function keyHtml(q) {
    const parts = [];
    if (q.type === 'ordre') parts.push(`Bon ordre : ${q.elements.map(esc).join(' → ')}`);
    if (q.bonnes?.length) parts.push(`Bonne réponse : ${q.bonnes.map((i) => esc(q.options[i])).join(', ')}`);
    if (q.type === 'trous' && q.lignes.some((l) => l.reponses.length)) parts.push(q.lignes.map((l) => `${esc(l.texte)} <b>${l.reponses.map(esc).join(' ')}</b>`).join('<br>'));
    if (q.corrige) parts.push(md(q.corrige));
    return parts.length ? `<details class="ev-key"${q.type === 'texte' || q.type === 'court' ? ' open' : ''}><summary>Corrigé</summary>${parts.map((p) => `<div>${p}</div>`).join('')}</details>` : '';
  }
  async function viewGrade({ main, stale }, id, sessionId) {
    const d = await api(`${B}/copies/${enc(id)}/correction`);
    if (stale()) return;
    const ev = d.evaluation; const w = d.weights; const fresh = !Object.keys(d.marks).length;
    const marks = JSON.parse(JSON.stringify(d.marks));
    if (fresh) Object.entries(d.suggestions).forEach(([k, p]) => { marks[k] = { points: p }; });
    let n = 0; let dirty = false;
    main.innerHTML = `<button class="btn ghost small" type="button" id="ev-ret">← Retour au portail</button>
      <div class="ev-grade"><div>
        <div class="ev-result"><div><h2>${esc(d.title)}</h2><p>Copie de <b>${esc(d.copy.name)}</b>${d.copy.rank ? ` · ${esc(d.copy.rank)}` : ''} ${d.copy.deptName ? ` · ${esc(d.copy.deptName)}` : ''}${d.oral ? ' · épreuve orale ou pratique' : ` · remise le ${esc(fmtDateTime(d.copy.submittedAt))}${d.copy.auto ? ' (automatique)' : ''}`}${d.copy.retake ? ' · rattrapage' : ''}</p>${exitText(d.copy) ? `<p>${exitText(d.copy)}. Changer d'onglet n'est pas une preuve de triche.</p>` : ''}</div></div>
        ${d.phase === 'review' ? '<div class="rpx-band info"><span>Double correction : ta note reste cachée à l\'autre correcteur, et la sienne à toi.</span></div>' : d.phase === 'arbitrage' ? `<div class="rpx-band warn"><span>Les deux correcteurs ne sont pas d'accord (écart de ${fr(d.copy.gap)} points${d.reviews.length ? ` : ${d.reviews.map((r) => esc(r.name)).join(' et ')}` : ''}). Fixe la note finale : les points affichés sont leur moyenne.</span></div>` : ''}
        <nav class="ev-nav" aria-label="Parties"></nav>
        ${ev.parties.map((p, i) => `<section class="ev-part"><div class="ev-part-head"><h2>${esc(p.titre)}</h2><span>${w[i] ? `${fr(w[i])} points` : 'Hors note'}</span></div>${p.questions.map((q) => { n += 1; const m = marks[q.id] || {}; const pts = q.coef > 0 && w[i] > 0; return `<div class="ev-q" data-g="${q.id}">${qHead(q, n)}${d.oral ? '' : answerHtml(q, d.answers[q.id], 'grade')}${keyHtml(q)}${d.reviews.length ? `<p class="ev-two-marks">${d.reviews.map((r) => { const x = r.marks[q.id] || {}; return `<span>${esc(r.name)} : <b>${x.points !== undefined ? fr(x.points) : '-'}</b>${x.valide === true ? ' validée' : x.valide === false ? ' non validée' : ''}</span>`; }).join('')}</p>` : ''}
          <div class="ev-mark">${pts ? `<div class="ev-pts"><input type="number" min="0" max="${q.coef}" step="0.25" inputmode="decimal" aria-label="Points, question ${n}" data-p value="${m.points ?? ''}"><span>/ ${fr(q.coef)}</span>${[[0, '0'], [q.coef / 2, 'Moitié'], [q.coef, 'Tout']].map(([x, l]) => `<button type="button" class="rpx-mini" data-set="${x}">${l}</button>`).join('')}${fresh && d.suggestions[q.id] !== undefined ? '<em>proposé</em>' : ''}</div>` : ''}
            ${q.eliminatoire ? `<div class="rpx-seg small" role="group" aria-label="Question éliminatoire"><button type="button" data-ok="1" class="${m.valide === true ? 'on' : ''}">Validée</button><button type="button" data-ok="0" class="${m.valide === false ? 'on' : ''}">Non validée</button></div>` : ''}
            <input class="ev-com" data-c maxlength="1000" placeholder="Commentaire (facultatif)" aria-label="Commentaire, question ${n}" value="${esc(m.commentaire || '')}"></div></div>`; }).join('')}</section>`).join('')}
      </div>
      <aside class="ev-side"><div class="ev-side-in"><div class="rpx-lbl">Note</div><div class="ev-big" id="evg-note"></div><div id="evg-state" role="status"></div>
        <label class="rpx-lbl" for="evg-com">Avis général</label><textarea id="evg-com" rows="5" maxlength="3000">${esc(d.commentaire)}</textarea>
        ${d.copy.status === 'published' ? '<button class="btn" type="button" data-save="1">Enregistrer la note</button>' : `<button class="btn" type="button" data-save="1">${d.phase === 'review' ? 'Rendre mon avis' : 'Valider la note'}</button>${d.phase === 'review' ? '' : '<button class="btn ghost" type="button" data-save="pub">Valider et publier</button>'}<button class="btn ghost" type="button" data-save="0">Finir plus tard</button>`}</div></aside></div>`;
    const state = () => {
      const miss = []; const out = []; let note = d.acquired || 0;
      ev.parties.forEach((p, i) => {
        const coef = p.questions.reduce((s, q) => s + q.coef, 0);
        p.questions.forEach((q) => {
          const m = marks[q.id] || {};
          if ((w[i] > 0 && q.coef > 0 && m.points === undefined) || (q.eliminatoire && m.valide === undefined)) miss.push(q.id);
          if (q.eliminatoire && m.valide === false) out.push(q.id);
          if (coef) note += ((m.points || 0) / coef) * w[i];
        });
      });
      return { miss, out, note };
    };
    const nav = partNav(main, ev.parties, { all: true, start: ev.affichage === 'parties' ? 0 : -1 });
    const draw = () => {
      const s = state();
      ev.parties.forEach((p, i) => { const k = p.questions.filter((q) => s.miss.includes(q.id)).length; nav.info(i, k ? `${k} à noter` : 'Noté'); });
      $('#evg-note', main).innerHTML = `${fr(s.note)}<small>/${fr(ev.noteSur)}</small>`;
      $('#evg-state', main).innerHTML = `${s.out.length ? tag('Éliminé', 'bad') : ev.noteMinimale != null && !s.miss.length ? (s.note >= ev.noteMinimale - 0.005 ? tag('Admis', 'good') : tag('Non admis', 'bad')) : ''}${s.miss.length ? `<button type="button" class="ev-miss">${s.miss.length} question${s.miss.length > 1 ? 's' : ''} à noter</button>` : ''}`;
      $('.ev-miss', main)?.addEventListener('click', () => { const el = $(`[data-g="${s.miss[0]}"]`, main); if (el.closest('.ev-part').hidden) nav.go(nav.of(s.miss[0])); el.scrollIntoView({ block: 'center' }); $('[data-p], [data-ok]', el)?.focus(); });
    };
    const mark = (el) => { const q = el.closest('[data-g]').dataset.g; dirty = true; return (marks[q] = marks[q] || {}); };
    main.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'evg-com') { dirty = true; return; }
      if (t.dataset.p !== undefined) { const m = mark(t); if (t.value === '') delete m.points; else m.points = Math.max(0, Math.min(Number(t.max), Number(t.value) || 0)); $('em', t.parentElement)?.remove(); draw(); }
      if (t.dataset.c !== undefined) mark(t).commentaire = t.value;
    });
    main.addEventListener('change', (e) => { if (e.target.dataset.p !== undefined && e.target.value !== '') e.target.value = marks[e.target.closest('[data-g]').dataset.g].points; });
    main.addEventListener('click', (e) => {
      const s = e.target.closest('[data-set]'); const o = e.target.closest('[data-ok]');
      if (s) { mark(s).points = Number(s.dataset.set); $('[data-p]', s.parentElement).value = s.dataset.set; $('em', s.parentElement)?.remove(); draw(); }
      if (o) { mark(o).valide = o.dataset.ok === '1'; $$('[data-ok]', o.parentElement).forEach((x) => x.classList.toggle('on', x === o)); draw(); }
    });
    leave = async () => !dirty || ask('Quitter la correction', "Tes changements ne sont pas enregistrés.", 'Quitter sans enregistrer', true);
    $('#ev-ret', main).addEventListener('click', async () => { if (await canLeave()) show(viewSession, sessionId); });
    $$('[data-save]', main).forEach((b) => b.addEventListener('click', () => run(b, async () => {
      const done = b.dataset.save !== '0'; const s = state();
      if (done && s.miss.length) { toast(`Il reste ${s.miss.length} question(s) à noter.`, 'error'); $('.ev-miss', main)?.click(); return; }
      const r = await api(`${B}/copies/${enc(id)}/marks`, { method: 'PUT', body: { marks, commentaire: $('#evg-com', main).value, done } });
      dirty = false;
      if (b.dataset.save === 'pub') await api(`${B}/copies/${enc(id)}/publish`, { method: 'POST' });
      toast(b.dataset.save === 'pub' ? 'Note publiée, le candidat est prévenu.' : r.waiting ? 'Avis rendu. La note sera prête après le deuxième correcteur.' : r.arbitrage ? `Écart de ${fr(r.gap)} points : la copie est à arbitrer.` : done ? 'Note enregistrée.' : 'Correction gardée pour plus tard.', 'success');
      leave = null; show(viewSession, sessionId);
    })));
    draw();
  }

  // ---------------------------------------------------------------
  // Bibliothèque
  // ---------------------------------------------------------------
  function download(name, data) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-').slice(0, 60).toLowerCase()}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const blankQ = () => ({ type: 'texte', titre: '', enonce: '', coef: 1 });
  const blankEval = () => ({ titre: '', type: 'examen', epreuve: 'ecrit', description: '', consignes: '', noteSur: 20, dureeMinutes: null, noteMinimale: null, parties: [{ titre: 'Première partie', points: null, questions: [blankQ()] }] });
  async function viewLibrary({ main, stale }) {
    const [{ items, canEdit }, bank] = await Promise.all([api(`${B}/library?dept=${enc(dept)}`), api(`${B}/bank?dept=${enc(dept)}`)]);
    if (stale()) return;
    const canOpen = home.rights[dept]?.exams;
    main.innerHTML = block('Évaluations', canEdit ? '<button class="btn ghost small" type="button" id="evl-tpl">Modèle JSON</button><button class="btn ghost small" type="button" id="evl-imp">Importer un JSON</button><button class="btn small" type="button" id="evl-new">Nouvelle évaluation</button>' : `<span class="count">${items.length}</span>`,
      items.length ? `<div class="ev-list">${items.map((t) => `<div class="ev-row"><span class="ev-row-main"><b>${esc(t.title)}</b><small>${esc(KINDS[t.type])}${t.oral ? ' oral' : ''} · ${t.parties} partie${t.parties > 1 ? 's' : ''}, ${t.questions} question${t.questions > 1 ? 's' : ''}${t.pool > t.questions ? ` tirées parmi ${t.pool}` : ''} · sur ${fr(t.noteSur)}${t.dureeMinutes ? ` · ${fr(t.dureeMinutes)} min` : ''} · modifiée le ${esc(fmtDate(t.updatedAt))} par ${esc(t.byName)}</small></span><span class="ev-cell-btns">
        ${canOpen ? `<button class="btn small" type="button" data-open="${esc(t.id)}">Ouvrir un portail</button><button class="btn ghost small" type="button" data-stats="${esc(t.id)}">Statistiques</button>` : ''}${canEdit ? `<button class="btn ghost small" type="button" data-edit="${esc(t.id)}">Modifier</button><button class="btn ghost small" type="button" data-dup="${esc(t.id)}">Dupliquer</button>` : ''}<button class="btn ghost small" type="button" data-exp="${esc(t.id)}">Exporter</button>${canEdit ? `<button class="btn danger small" type="button" data-del="${esc(t.id)}" data-n="${esc(t.title)}">Supprimer</button>` : ''}</span></div>`).join('')}</div>` : empty('La bibliothèque est vide. Crée une évaluation ou importe un fichier JSON.'))
      + block('Banque de questions', `<span class="count">${bank.items.length}</span>`, bank.items.length ? `<div class="ev-list">${bank.items.map((q) => `<div class="ev-row"><span class="ev-row-main"><b>${esc(q.question.titre || q.question.enonce.slice(0, 140))}</b><small>${esc(TYPES[q.question.type])} · coef. ${fr(q.question.coef)} · ajoutée par ${esc(q.byName)}</small></span>${tag(q.theme)}${bank.canEdit ? `<span class="ev-cell-btns"><button class="btn ghost small" type="button" data-theme="${esc(q.id)}" data-v="${esc(q.theme)}">Thème</button><button class="btn danger small" type="button" data-bdel="${esc(q.id)}">Retirer</button></span>` : ''}</div>`).join('')}</div>` : empty('Aucune question. Dans l\'éditeur, « Vers la banque » garde une question pour la réutiliser.'));
    const get = (id) => api(`${B}/library/${enc(id)}`).then((r) => r.evaluation);
    const on = (key, fn) => $$(`[data-${key}]`, main).forEach((b) => b.addEventListener('click', () => run(b, () => fn(b.dataset[key], b))));
    on('open', openPortal);
    on('stats', async (id) => show(viewStats, { template: id, title: items.find((t) => t.id === id).title }, frame));
    on('bdel', async (id) => { if (await ask('Retirer la question', 'Elle quitte la banque. Les évaluations qui la contiennent ne changent pas.', 'Retirer', true)) { await api(`${B}/bank/${enc(id)}`, { method: 'DELETE' }); frame(); } });
    on('theme', async (id, b) => { const t = await askTheme(b.dataset.v, bank.items); if (t) { await api(`${B}/bank/${enc(id)}`, { method: 'PATCH', body: { theme: t } }); frame(); } });
    on('edit', async (id) => show(viewEditor, await get(id), id));
    on('dup', async (id) => { const e = await get(id); e.titre = `${e.titre} (copie)`.slice(0, 150); show(viewEditor, e, null); });
    on('exp', async (id) => { const e = await get(id); download(e.titre, e); });
    on('del', async (id, b) => { if (await ask("Supprimer l'évaluation", `« ${b.dataset.n} » sera retirée de la bibliothèque. Les portails déjà ouverts et leurs copies ne changent pas.`, 'Supprimer', true)) { await api(`${B}/library/${enc(id)}`, { method: 'DELETE' }); frame(); } });
    $('#evl-new', main)?.addEventListener('click', () => show(viewEditor, blankEval(), null));
    $('#evl-tpl', main)?.addEventListener('click', (e) => run(e.currentTarget, async () => download('modele-evaluation', (await api(`${B}/example`)).evaluation)));
    $('#evl-imp', main)?.addEventListener('click', importDialog);
  }
  async function askTheme(value, items) {
    let theme = null;
    await dialog({
      title: 'Thème de la question',
      body: `<label class="rpx-lbl" for="evb-t">Thème</label><input class="rpx-in" id="evb-t" maxlength="60" list="evb-l" value="${esc(value || '')}" placeholder="Ex. : Règlement"><datalist id="evb-l">${[...new Set(items.map((i) => i.theme))].map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`,
      actions: [{ label: 'Annuler', ghost: true }, { label: 'Enregistrer', run: async (back) => { theme = $('#evb-t', back).value.trim() || 'Général'; return true; } }],
    });
    return theme;
  }
  // Choix de questions de la banque, par thème ; renvoie des copies à placer dans l'évaluation.
  async function pickFromBank() {
    const { items } = await api(`${B}/bank?dept=${enc(dept)}`);
    if (!items.length) { toast('La banque est vide : utilise « Vers la banque » sur une question.', 'error'); return []; }
    let out = [];
    await dialog({
      title: 'Ajouter depuis la banque', wide: true,
      body: `<label class="rpx-lbl" for="evb-f">Thème</label><select class="rpx-in" id="evb-f"><option value="">Tous les thèmes</option>${[...new Set(items.map((i) => i.theme))].map((t) => `<option>${esc(t)}</option>`).join('')}</select><div class="ev-pick">${items.map((q, i) => `<label class="ev-opt" data-t="${esc(q.theme)}"><input type="checkbox" value="${i}"><span>${esc(q.question.titre || q.question.enonce.slice(0, 200))}<small>${esc(q.theme)} · ${esc(TYPES[q.question.type])}</small></span></label>`).join('')}</div>`,
      actions: [{ label: 'Annuler', ghost: true }, { label: 'Ajouter', run: async (back) => { out = $$('.ev-pick input:checked', back).map((x) => JSON.parse(JSON.stringify(items[Number(x.value)].question))); return true; } }],
      onMount: (back) => $('#evb-f', back).addEventListener('change', (e) => $$('.ev-pick label', back).forEach((l) => { l.hidden = !!e.target.value && l.dataset.t !== e.target.value; })),
    });
    return out;
  }
  function importDialog() {
    dialog({
      title: 'Importer une évaluation (JSON)', wide: true,
      body: `<p class="rpx-p">Choisis un fichier ou colle le JSON. Seuls le titre et les parties avec leurs questions sont obligatoires ; le bouton « Modèle JSON » de la bibliothèque donne un exemple de chaque type de question.</p>
        <label class="rpx-tool rpx-file ev-file">Choisir un fichier<input type="file" id="evi-f" accept=".json,application/json" hidden></label>
        <textarea class="rpx-in ev-json" id="evi-t" rows="12" spellcheck="false" aria-label="JSON de l'évaluation" placeholder='{ "titre": "…", "noteSur": 20, "parties": [ … ] }'></textarea><div class="ev-err" id="evi-e" role="alert"></div>`,
      actions: [{ label: 'Annuler', ghost: true }, { label: 'Importer', run: async (back) => {
        try { await api(`${B}/library`, { method: 'POST', body: { deptId: dept, evaluation: $('#evi-t', back).value } }); toast('Évaluation importée.', 'success'); frame(); return true; } catch (e) { $('#evi-e', back).textContent = msg(e); return false; }
      } }],
      onMount: (back) => $('#evi-f', back).addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) $('#evi-t', back).value = await f.text(); $('#evi-e', back).textContent = ''; }),
    });
  }

  // Points réels de chaque partie, même règle que le bot (evaluationFormat.js).
  function weights(ev) {
    const sur = Number(ev.noteSur) || 0;
    const coefs = ev.parties.map((p) => p.questions.reduce((s, q) => s + (Number(q.coef) || 0), 0));
    const fixed = ev.parties.map((p, i) => (p.points == null || p.points === '' ? null : coefs[i] ? Number(p.points) || 0 : 0));
    const rest = Math.max(0, sur - fixed.reduce((s, x) => s + (x || 0), 0)); const free = coefs.reduce((s, c, i) => s + (fixed[i] === null ? c : 0), 0);
    const w = fixed.map((x, i) => (x !== null ? x : free ? (coefs[i] / free) * rest : 0)); const total = w.reduce((s, x) => s + x, 0);
    return total ? w.map((x) => (x * sur) / total) : w;
  }
  async function viewEditor({ main }, ev, id) {
    let dirty = !id;
    const inp = (path, label, v, extra = '') => `<div><label for="eve-${path}">${label}</label><input id="eve-${path}" data-f="${path}" value="${esc(v ?? '')}" ${extra}></div>`;
    const area = (path, label, v, rows, ph = '') => `<div><label for="eve-${path}">${label}</label><textarea id="eve-${path}" data-f="${path}" rows="${rows}" placeholder="${esc(ph)}">${esc(v ?? '')}</textarea></div>`;
    const number = 'type="number" step="any" min="0" inputmode="decimal"';
    const lines = (a) => (a || []).join('\n');
    function qForm(q, i, j) {
      const p = `${i}.${j}.`; let special = '';
      if (q.type === 'ordre') special = `${area(`${p}elements`, "Éléments, un par ligne, dans le BON ordre (mélangés pour le candidat)", lines(q.elements), 6)}<label class="rpx-switch"><input type="checkbox" data-f="${p}extremitesFixes"${q.extremitesFixes ? ' checked' : ''}> Donner le premier et le dernier</label>`;
      if (q.type === 'choix' || q.type === 'choix_multiple') special = area(`${p}options`, 'Options, une par ligne. Mets * devant une bonne réponse', (q.options || []).map((o, k) => `${(q.bonnes || []).includes(k) ? '*' : ''}${o}`).join('\n'), 5, '*Keter\nEuclide');
      if (q.type === 'trous') special = area(`${p}lignes`, 'Une phrase par ligne : texte | nombre de cases, ou texte | mots attendus', (q.lignes || []).map((l) => `${l.texte} | ${l.reponses?.length ? l.reponses.join(' ') : l.cases}`).join('\n'), 4, '1. Une arme | 6\nSécuriser, | Contenir Protéger');
      return `<div class="ev-q"><div class="ev-eq-head"><b>Question ${j + 1}</b><select data-f="${p}type" aria-label="Type de question">${Object.entries(TYPES).map(([k, l]) => `<option value="${k}"${q.type === k ? ' selected' : ''}>${l}</option>`).join('')}</select><span class="ev-cell-btns"><button type="button" class="rpx-mini" data-op="up" data-i="${i}" data-j="${j}" aria-label="Monter la question"${j ? '' : ' disabled'}>↑</button><button type="button" class="rpx-mini" data-op="down" data-i="${i}" data-j="${j}" aria-label="Descendre la question"${j < ev.parties[i].questions.length - 1 ? '' : ' disabled'}>↓</button><button type="button" class="rpx-mini" data-op="copy" data-i="${i}" data-j="${j}">Dupliquer</button><button type="button" class="rpx-mini" data-op="bank" data-i="${i}" data-j="${j}">Vers la banque</button><button type="button" class="rpx-mini" data-op="rm" data-i="${i}" data-j="${j}">Retirer</button></span></div>
        <div class="ev-form">${area(`${p}enonce`, 'Énoncé (Markdown)', q.enonce, 3)}${special}<div class="ev-two">${inp(`${p}titre`, 'Titre (facultatif)', q.titre, 'maxlength="200"')}${inp(`${p}coef`, 'Coef.', q.coef ?? 1, number)}</div>${area(`${p}corrige`, 'Corrigé, vu du correcteur seulement (facultatif)', q.corrige, 2)}
        <div class="ev-checks"><label class="rpx-switch"><input type="checkbox" data-f="${p}eliminatoire"${q.eliminatoire ? ' checked' : ''}> Éliminatoire</label><label class="rpx-switch"><input type="checkbox" data-f="${p}optionnelle"${q.optionnelle ? ' checked' : ''}> Facultative</label></div></div></div>`;
    }
    const points = () => { const w = weights(ev); $$('[data-w]', main).forEach((el) => { el.textContent = w[Number(el.dataset.w)] ? `vaut ${ev.parties.some((p) => p.tirage) ? 'environ ' : ''}${fr(w[Number(el.dataset.w)])} sur ${fr(ev.noteSur)}` : 'hors note'; }); };
    function draw() {
      main.innerHTML = `<div class="ev-bar"><div><b>${id ? "Modifier l'évaluation" : 'Nouvelle évaluation'}</b><small>${esc(home.depts.find((d) => d.id === dept)?.name || '')}</small></div><button class="btn ghost small" type="button" id="eve-cancel">Retour</button><button class="btn small" type="button" id="eve-save">Enregistrer</button></div><div class="ev-err" id="eve-err" role="alert"></div>
        <section class="ev-part"><div class="ev-part-head"><h2>Général</h2></div><div class="ev-q"><div class="ev-form">
          <div class="ev-two">${inp('titre', 'Titre', ev.titre, 'maxlength="150"')}<div><label for="eve-type">Type</label><select id="eve-type" data-f="type">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}"${(ev.type || 'examen') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div></div>
          <div class="ev-three">${inp('noteSur', 'Noté sur', ev.noteSur ?? 20, number)}${inp('noteMinimale', 'Note pour être admis (facultatif)', ev.noteMinimale, number)}${inp('dureeMinutes', 'Durée en minutes (facultatif)', ev.dureeMinutes, number)}</div>
          ${inp('description', 'Description', ev.description, 'maxlength="1000"')}${area('consignes', 'Consignes (Markdown)', ev.consignes, 4)}
          <div class="ev-half"><div><label for="eve-epreuve">Épreuve</label><select id="eve-epreuve" data-f="epreuve"><option value="ecrit">Écrite : le candidat remplit une copie</option><option value="oral"${ev.epreuve === 'oral' ? ' selected' : ''}>Orale ou pratique : l'évaluateur note en direct</option></select></div>
          <div><label for="eve-affichage">Affichage pour le candidat</label><select id="eve-affichage" data-f="affichage"><option value="complet">Toutes les parties sur une page</option><option value="parties"${ev.affichage === 'parties' ? ' selected' : ''}>Partie par partie</option></select></div></div></div></div></section>
        ${ev.parties.map((p, i) => `<section class="ev-part"><div class="ev-part-head"><h2>Partie ${i + 1}</h2><span data-w="${i}"></span><span class="ev-cell-btns"><button type="button" class="rpx-mini" data-op="pup" data-i="${i}" aria-label="Monter la partie"${i ? '' : ' disabled'}>↑</button><button type="button" class="rpx-mini" data-op="pdown" data-i="${i}" aria-label="Descendre la partie"${i < ev.parties.length - 1 ? '' : ' disabled'}>↓</button><button type="button" class="rpx-mini" data-op="prm" data-i="${i}"${ev.parties.length > 1 ? '' : ' disabled'}>Retirer la partie</button></span></div>
          <div class="ev-q"><div class="ev-form">${inp(`${i}.titre`, 'Titre de la partie', p.titre, 'maxlength="200"')}<div class="ev-half">${inp(`${i}.points`, 'Points de la partie (vide : selon les coefs)', p.points, number)}${inp(`${i}.tirage`, `Questions tirées au sort (vide : les ${p.questions.length})`, p.tirage, 'type="number" step="1" min="1" inputmode="numeric"')}</div>${area(`${i}.consigne`, 'Consigne de la partie (facultatif)', p.consigne, 2)}<label class="rpx-switch"><input type="checkbox" data-f="${i}.optionnelle"${p.optionnelle ? ' checked' : ''}> Partie facultative</label></div></div>
          ${p.questions.map((q, j) => qForm(q, i, j)).join('')}<div class="ev-add"><button class="btn ghost small" type="button" data-op="add" data-i="${i}">Ajouter une question</button> <button class="btn ghost small" type="button" data-op="frombank" data-i="${i}">Depuis la banque</button></div></section>`).join('')}
        <div class="ev-end"><button class="btn ghost" type="button" data-op="padd">Ajouter une partie</button></div>`;
      points();
      $('#eve-cancel', main).addEventListener('click', async () => { if (await canLeave()) frame(); });
      $('#eve-save', main).addEventListener('click', (e) => run(e.currentTarget, async () => {
        try { await api(id ? `${B}/library/${enc(id)}` : `${B}/library`, { method: id ? 'PUT' : 'POST', body: { deptId: dept, evaluation: ev } }); } catch (x) { $('#eve-err', main).textContent = msg(x); throw x; }
        toast('Évaluation enregistrée.', 'success'); leave = null; frame();
      }));
    }
    const parse = {
      elements: (v) => v.split('\n').map((s) => s.trim()).filter(Boolean),
      lignes: (v) => v.split('\n').filter((s) => s.trim()).map((s) => { const k = s.lastIndexOf('|'); const right = k < 0 ? '1' : s.slice(k + 1).trim(); const texte = (k < 0 ? s : s.slice(0, k)).trim(); if (/^\d+$/.test(right) || !right) return { texte, cases: Number(right) || 1 }; const reponses = right.split(/\s+/); return { texte, cases: reponses.length, reponses }; }),
    };
    const onField = (e) => {
      const f = e.target.dataset.f; if (!f) return;
      dirty = true;
      const path = f.split('.'); const key = path.pop();
      const o = path.length === 2 ? ev.parties[path[0]].questions[path[1]] : path.length === 1 ? ev.parties[path[0]] : ev;
      const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (key === 'options') { const l = parse.elements(v); o.options = l.map((s) => s.replace(/^\*\s*/, '')); o.bonnes = l.map((s, i) => (s.startsWith('*') ? i : -1)).filter((i) => i >= 0); } else if (parse[key]) o[key] = parse[key](v);
      else o[key] = v === '' && e.target.type === 'number' ? null : v;
      if (key === 'type' && path.length === 2) { if (v === 'choix') o.bonnes = (o.bonnes || []).slice(0, 1); draw(); } else points();
    };
    main.addEventListener('input', onField);
    main.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-op]'); if (!b) return;
      const i = Number(b.dataset.i); const j = Number(b.dataset.j); const qs = ev.parties[i]?.questions;
      const swap = (a, x, y) => { [a[x], a[y]] = [a[y], a[x]]; };
      const op = b.dataset.op;
      if (op === 'bank') {
        await run(b, async () => {
          const { items } = await api(`${B}/bank?dept=${enc(dept)}`);
          const theme = await askTheme(ev.parties[i].titre, items);
          if (!theme) return;
          await api(`${B}/bank`, { method: 'POST', body: { deptId: dept, theme, question: qs[j] } });
          toast('Question gardée dans la banque.', 'success');
        });
        return;
      }
      if (op === 'frombank') { const got = await run(b, pickFromBank); if (!got?.length) return; if (qs.length === 1 && !qs[0].enonce && !qs[0].titre) qs.length = 0; qs.push(...got); }
      if (op === 'add') qs.push(blankQ());
      if (op === 'copy') qs.splice(j + 1, 0, JSON.parse(JSON.stringify(qs[j])));
      if (op === 'rm') { if (qs.length === 1) { toast('Une partie garde au moins une question.', 'error'); return; } qs.splice(j, 1); }
      if (op === 'up') swap(qs, j, j - 1);
      if (op === 'down') swap(qs, j, j + 1);
      if (op === 'padd') ev.parties.push({ titre: '', points: null, questions: [blankQ()] });
      if (op === 'prm') { if (!(await ask('Retirer la partie', `La partie ${i + 1} et ses ${qs.length} question(s) seront retirées.`, 'Retirer', true))) return; ev.parties.splice(i, 1); }
      if (op === 'pup') swap(ev.parties, i, i - 1);
      if (op === 'pdown') swap(ev.parties, i, i + 1);
      dirty = true;
      const y = window.scrollY; draw(); window.scrollTo(0, y);
      if (op === 'add') $(`[data-f="${i}.${qs.length - 1}.enonce"]`, main).focus();
    });
    leave = async () => !dirty || ask("Quitter l'éditeur", 'Tes changements ne sont pas enregistrés.', 'Quitter sans enregistrer', true);
    draw();
  }

  // ---------------------------------------------------------------
  // Mise en évaluation (direction)
  // ---------------------------------------------------------------
  async function viewRestrict({ main, stale }) {
    const [d, r] = await Promise.all([api(`${B}/restrictions?dept=${enc(dept)}`), api(`${B}/rights/${enc(dept)}`)]);
    if (stale()) return;
    const agents = r.choices.agent.sort((a, b) => a.label.localeCompare(b.label, 'fr'));
    main.innerHTML = block('Mettre un agent en évaluation', '', `<form id="evr-form" class="ev-panel"><p class="rpx-p">Pendant son évaluation, l'agent ne peut plus ouvrir aucun document de l'intranet Site-15 : Docs DS, documents et manuels médicaux, Docs DA, BJI et RH, doctrine et cours FIM, archives. Ses rapports, son service et sa messagerie restent ouverts.</p>
        <div class="ev-three"><div><label for="evr-a">Agent</label><select id="evr-a">${agents.map((a) => `<option value="${esc(a.value)}">${esc(a.label)}</option>`).join('') || '<option value="">Aucun agent</option>'}</select></div>
        <div><label for="evr-u">Jusqu'à</label><select id="evr-u"><option value="">Ce que je la lève</option><option value="2">Dans 2 heures</option><option value="24">Dans 24 heures</option><option value="72">Dans 3 jours</option><option value="168">Dans 7 jours</option></select></div>
        <div><label for="evr-r">Motif (facultatif)</label><input id="evr-r" maxlength="300" placeholder="Concours sous-officier"></div></div><button class="btn small" type="submit">Mettre en évaluation</button></form>`)
      + block('En évaluation', `<span class="count">${d.active.length}</span>`, d.active.length ? `<div class="ev-list">${d.active.map((x) => `<div class="ev-row"><span class="ev-row-main"><b>${esc(x.name)}</b><small>${esc([x.rank, x.reason].filter(Boolean).join(' · '))}${x.rank || x.reason ? ' · ' : ''}depuis le ${esc(fmtDateTime(x.at))}, par ${esc(x.byName)}</small></span>${tag(x.until ? `Jusqu'au ${fmtDateTime(x.until)}` : 'Jusqu\'à la levée', 'warn')}<button class="btn ghost small" type="button" data-lift="${esc(x.id)}">Lever</button></div>`).join('')}</div>` : empty("Aucun agent n'est en évaluation."))
      + (d.history.length ? block('Historique', '', `<div class="ev-list">${d.history.map((x) => `<div class="ev-row"><span class="ev-row-main"><b>${esc(x.name)}</b><small>Du ${esc(fmtDateTime(x.at))} au ${esc(fmtDateTime(x.endedAt || x.until))}${x.endedBy ? `, levée par ${esc(x.endedBy)}` : ''}${x.reason ? ` · ${esc(x.reason)}` : ''}</small></span></div>`).join('')}</div>`) : '');
    $('#evr-form', main).addEventListener('submit', (e) => { e.preventDefault(); run($('button', e.target), async () => { const h = $('#evr-u', main).value; await restrict(dept, $('#evr-a', main).value, h, $('#evr-r', main).value); toast('Agent mis en évaluation.', 'success'); frame(); }); });
    $$('[data-lift]', main).forEach((b) => b.addEventListener('click', () => run(b, async () => { await api(`${B}/restrictions/${enc(b.dataset.lift)}`, { method: 'DELETE' }); toast('Évaluation levée.', 'success'); frame(); })));
  }
  const restrict = (deptId, agent, hours, reason) => api(`${B}/restrictions`, { method: 'POST', body: { deptId, agent, until: hours ? Date.now() + Number(hours) * 3600000 : null, reason } });

  // ---------------------------------------------------------------
  // Rôles (direction)
  // ---------------------------------------------------------------
  async function viewRoles({ main, stale }) {
    const { rules, choices } = await api(`${B}/rights/${enc(dept)}`);
    if (stale()) return;
    let dirty = false;
    main.innerHTML = block('Qui peut faire quoi', '<button class="btn small" type="button" id="evo-save">Enregistrer</button>', `<p class="rpx-p">La direction a toujours tous les droits. Ajoute un grade, une division, un rôle Discord ou un agent, puis coche ce qu'il peut faire. Il faut aussi avoir un personnage actif dans le département.</p>
      <div class="ev-aud"><select id="evo-t" aria-label="Type">${Object.entries(RULES).filter(([k]) => choices[k].length).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><select id="evo-v" aria-label="Choix"></select><button class="btn ghost small" type="button" id="evo-add">Ajouter</button></div><div id="evo-list"></div>`);
    const draw = () => {
      $('#evo-list', main).innerHTML = rules.length ? `<div class="ev-table"><table><thead><tr><th>Rôle</th>${RIGHTS.map(([, l, t]) => `<th title="${t}">${l}</th>`).join('')}<th></th></tr></thead><tbody>${rules.map((r, i) => `<tr><td><b>${esc(r.label)}</b><br><small>${RULES[r.type]}</small></td>${RIGHTS.map(([k, , t]) => `<td><input type="checkbox" class="ev-check" data-r="${i}" data-k="${k}" aria-label="${esc(r.label)} : ${t}"${r[k] ? ' checked' : ''}></td>`).join('')}<td><button class="btn danger small" type="button" data-x="${i}">Retirer</button></td></tr>`).join('')}</tbody></table></div><ul class="ev-points">${RIGHTS.map(([, l, t]) => `<li><b>${l}</b> : ${t.charAt(0).toLowerCase()}${t.slice(1)}.</li>`).join('')}</ul>` : empty("Aucun rôle autorisé : seule la direction peut créer et faire passer des évaluations.");
    };
    const fill = () => { $('#evo-v', main).innerHTML = (choices[$('#evo-t', main).value] || []).map((c) => `<option value="${esc(c.value)}">${esc(c.label)}</option>`).join(''); };
    $('#evo-t', main).addEventListener('change', fill);
    $('#evo-add', main).addEventListener('click', () => { const type = $('#evo-t', main).value; const s = $('#evo-v', main); if (!s.value) return; if (rules.some((r) => r.type === type && r.value === s.value)) { toast('Ce rôle est déjà dans la liste.', 'error'); return; } rules.push({ type, value: s.value, label: s.selectedOptions[0].textContent, edit: false, exams: true, trainings: false }); dirty = true; draw(); });
    $('#evo-list', main).addEventListener('change', (e) => { const t = e.target; if (t.dataset.k) { rules[t.dataset.r][t.dataset.k] = t.checked; dirty = true; } });
    $('#evo-list', main).addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b) { rules.splice(Number(b.dataset.x), 1); dirty = true; draw(); } });
    $('#evo-save', main).addEventListener('click', (e) => run(e.currentTarget, async () => { await api(`${B}/rights/${enc(dept)}`, { method: 'PUT', body: { deptId: dept, rules } }); toast('Rôles enregistrés.', 'success'); leave = null; frame(); }));
    leave = async () => !dirty || ask('Quitter', 'Les rôles modifiés ne sont pas enregistrés.', 'Quitter sans enregistrer', true);
    fill(); draw();
  }

  // ---------------------------------------------------------------
  // Ajouts au reste de l'intranet
  // ---------------------------------------------------------------
  // Carte du menu Site-15, avec le nombre d'évaluations à passer.
  function menuCard(grid, go) {
    if (!grid) return;
    const card = document.createElement('button');
    card.className = 'topchoice-card'; card.type = 'button'; card.id = 'topchoice-evaluations';
    card.innerHTML = '<div class="topchoice-eyebrow">Transversal<span class="ev-menu-n"></span></div><div class="topchoice-title">Plateforme d\'évaluation</div><div class="topchoice-desc">Passe tes examens et concours, consulte tes notes. Les évaluateurs y ouvrent les portails et corrigent les copies.</div>';
    card.addEventListener('click', go);
    grid.appendChild(card);
    api(`${B}/home`).then((h) => { const n = h.open.length + h.copies.filter((c) => c.status === 'in_progress').length; if (n) $('.ev-menu-n', card).textContent = ` · ${n} à passer`; }).catch(() => {});
  }
  // Une route de documents a refusé : l'écran d'erreur devient une explication.
  function onBlocked(r) {
    setTimeout(() => $$('#terminal-main .center-msg').filter((el) => /under_evaluation/.test(el.textContent)).forEach((el) => {
      el.className = 'ev-blocked';
      el.innerHTML = `<h2>Documents fermés</h2><p>Tu es en évaluation. Tu retrouveras l'accès aux documents dès qu'elle sera terminée.</p><p class="ev-blocked-why">${esc(restrictionText(r || { source: 'direction' }))}</p><button class="btn small" type="button">Ouvrir mes évaluations</button>`;
      $('button', el).addEventListener('click', () => window.openEvaluations());
    }), 0);
  }
  // Onglet Effectifs : la direction met un agent en évaluation depuis sa ligne.
  window.RPX.addEnhancer(async (main, S) => {
    if (S.tab !== 'effectifs' || (typeof isZ17 === 'function' && isZ17())) return; // eslint-disable-line no-undef
    const rows = $$('tr[data-username]', main).filter((tr) => $('.rp-agent-remove-btn', tr));
    if (!rows.length || rows[0].dataset.evDone) return;
    rows.forEach((tr) => { tr.dataset.evDone = '1'; });
    const deptId = S.dept;
    const d = await api(`${B}/restrictions?dept=${enc(deptId)}`).catch(() => null);
    if (!d) return;
    rows.forEach((tr) => {
      const user = tr.dataset.username; if (!user) return;
      const cur = d.active.find((x) => x.username.toLowerCase() === user.toLowerCase());
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ghost small ev-agent-btn'; b.textContent = cur ? 'Lever' : 'Évaluer'; b.title = cur ? 'Terminer la mise en évaluation' : 'Mettre en évaluation : ferme les documents à cet agent';
      if (cur) tr.cells[0].insertAdjacentHTML('beforeend', ` ${tag('En évaluation', 'warn')}`);
      $('.rp-agent-remove-btn', tr).insertAdjacentElement('beforebegin', b);
      const name = $('.rpx-agent-btn', tr)?.textContent || tr.cells[0].firstChild.textContent.trim();
      b.addEventListener('click', () => {
        if (cur) { run(b, async () => { await api(`${B}/restrictions/${enc(cur.id)}`, { method: 'DELETE' }); toast('Évaluation levée.', 'success'); window.RPX.util.reloadTab(); }); return; }
        dialog({
          title: `Mise en évaluation · ${name}`,
          body: `<p class="rpx-p">${esc(name)} ne pourra plus ouvrir les documents de l'intranet et sera prévenu par message privé.</p><label class="rpx-lbl" for="eva-u">Jusqu'à</label><select class="rpx-in" id="eva-u"><option value="">Ce que je la lève</option><option value="2">Dans 2 heures</option><option value="24">Dans 24 heures</option><option value="72">Dans 3 jours</option><option value="168">Dans 7 jours</option></select><label class="rpx-lbl" for="eva-r">Motif (facultatif)</label><input class="rpx-in" id="eva-r" maxlength="300">`,
          actions: [{ label: 'Annuler', ghost: true }, { label: 'Mettre en évaluation', run: async (back) => { try { await restrict(deptId, user, $('#eva-u', back).value, $('#eva-r', back).value); toast('Agent mis en évaluation.', 'success'); window.RPX.util.reloadTab(); return true; } catch (e) { toast(msg(e), 'error'); return false; } } }],
        });
      });
    });
  });

  window.EVAL = { open, menuCard, onBlocked };
})();
