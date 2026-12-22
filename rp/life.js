// Vie des départements de Site-15 : carrière, patrouilles, visites
// médicales, ordonnances, labos, documents à signer, travaux des Classe-D.
// Onglets ajoutés par rp/index.html (LIFE.tabs), chargés par LIFE.load.
// Routes du bot : /api/rp/x/life/* (src/rpLife.js).
(function () {
  'use strict';
  if (!window.RPX) return;
  const { $, $$, esc, api, toast, dialog, ask, fmtDate, fmtDateTime, reloadTab, DEPTS } = window.RPX.util;
  const B = '/api/rp/x/life';
  const enc = encodeURIComponent;
  const CLASSE_D = 'classe_d_mmqbk7ziqke2';
  const FIM = 'fim_mmqbs55q2vge'; // la FIM a son propre intranet
  const DAY = 86400000;
  const ERR = {
    forbidden: "Tu n'as pas ce droit.", not_found: 'Introuvable : cet élément a peut-être été supprimé.', internal_error: 'Erreur du serveur, réessaie dans un instant.', no_character: "Il te faut un personnage actif dans ce département.",
    text_too_short: 'Explique ta demande en une phrase ou deux (20 caractères au moins).', no_next_rank: "Il n'y a pas de grade au-dessus du tien.", rank_closed: "Ce grade s'obtient seulement sur décision de la direction.", already_pending: 'Tu as déjà une demande en attente.', wait_after_refusal: 'Attends 3 jours après un refus.',
    own_request: 'Un autre directeur doit traiter ta demande.', already_decided: 'Cette demande est déjà traitée.', rank_changed: "Le grade de l'agent a changé depuis sa demande : refuse-la et demande-lui d'en refaire une.", agent_not_found: "Cet agent n'est plus dans l'effectif actif.",
    not_yourself: 'Tu ne peux pas voter pour toi.', bad_range: 'Vérifie les heures : fin après le début, 12 heures au plus, pas dans le passé.', post_required: 'Indique le poste ou la zone.', patrol_full: 'Cette patrouille est complète.', patrol_clash: 'Tu es déjà inscrit sur une patrouille au même moment.', patrol_over: 'Cette patrouille est terminée.',
    own_visit: 'Un collègue doit faire ta visite.', bad_status: "Choisis l'aptitude.", restrictions_required: "Indique la consigne de service (ex. : pas d'intervention armée).", bad_days: 'Nombre de jours invalide.', not_linked: "Le compte Discord de cet agent n'est pas lié : préviens-le en jeu.", rx_required: 'Patient, traitement et posologie sont obligatoires.', rx_over: 'Ce traitement est déjà terminé.',
    room_taken: 'Cette salle est déjà réservée à ce moment.', bad_room: "Cette salle n'existe plus.", purpose_required: "Indique l'objet de la réservation.", rooms_required: 'Garde au moins une salle.', summary_required: 'Écris le résultat du test.', test_not_approved: "Ce test n'est pas validé.",
    title_and_body_required: 'Titre et texte sont obligatoires.', reminded_recently: 'Un rappel est déjà parti il y a moins de 12 heures.', title_required: 'Donne un titre au travail.', task_full: 'Ce travail est complet.', task_closed: 'Ce travail est terminé.', task_judged: 'Ton travail a déjà été jugé.', own_task: 'Tu ne peux pas valider ton propre travail.',
  };
  const msg = (e) => ERR[e?.message] || e?.message || 'Erreur.';
  const fr = (n) => String(Math.round((Number(n) || 0) * 10) / 10).replace('.', ',');
  const md = (t) => (typeof renderReportMd === 'function' ? renderReportMd(t || '') : esc(t || '').replace(/\n/g, '<br>')); // eslint-disable-line no-undef
  const tag = (label, kind = '') => `<span class="ev-tag ${kind}">${esc(label)}</span>`;
  const empty = (t) => `<div class="empty-row">${t}</div>`;
  const block = (title, side, body) => `<section class="ev-block"><div class="ev-block-head"><h2>${title}</h2><div class="ev-block-side">${side || ''}</div></div>${body}</section>`;
  const list = (rows) => `<div class="ev-list">${rows.join('')}</div>`;
  const row = (title, small, side = '') => `<div class="ev-row"><span class="ev-row-main"><b>${title}</b>${small ? `<small>${small}</small>` : ''}</span>${side}</div>`;
  const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
  const local = (ms) => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  const hour = (ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const dayName = (ms) => new Date(ms).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  async function run(btn, fn) {
    if (btn) btn.disabled = true;
    try { return await fn(); } catch (e) { toast(msg(e), 'error'); return undefined; } finally { if (btn?.isConnected) btn.disabled = false; }
  }
  const on = (root, sel, fn) => $$(sel, root).forEach((b) => b.addEventListener('click', () => run(b, () => fn(b))));
  // Fenêtre avec un envoi : reste ouverte et explique si le bot refuse.
  const form = (title, body, label, send, extra = {}) => dialog({ title, body, wide: extra.wide, onMount: extra.onMount, actions: [{ label: 'Annuler', ghost: true }, { label, run: async (back) => { try { const done = await send(back); if (done === false) return false; reloadTab(); return true; } catch (e) { toast(msg(e), 'error'); return false; } } }] });
  const val = (back, id) => $(`#${id}`, back).value.trim();
  const field = (id, label, control) => `<div><label class="rpx-lbl" for="${id}">${label}</label>${control}</div>`;
  const input = (id, label, attrs = '') => field(id, label, `<input class="rpx-in" id="${id}" ${attrs}>`);
  const area = (id, label, rows, attrs = '') => field(id, label, `<textarea class="rpx-in" id="${id}" rows="${rows}" ${attrs}></textarea>`);
  const select = (id, label, opts) => field(id, label, `<select class="rpx-in" id="${id}">${opts.map(([v, l, s]) => `<option value="${esc(v)}"${s ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`);

  // ---------------------------------------------------------------
  // Carrière
  // ---------------------------------------------------------------
  let sub = 'moi';
  async function carriere(main, dept) {
    const path = await api(`${B}/path?dept=${enc(dept)}`);
    const subs = [['moi', 'Mon parcours'], ['org', 'Organigramme'], ['promo', path.canEdit ? 'Promotions' : 'Mes demandes'], ...(path.canEdit ? [['inactifs', 'Agents inactifs'], ['regles', 'Conditions']] : [])];
    if (!subs.some(([k]) => k === sub)) sub = 'moi';
    main.innerHTML = `<div class="med-subnav">${subs.map(([k, l]) => `<button class="med-subnav-btn${k === sub ? ' active' : ''}" type="button" data-sub="${k}">${l}</button>`).join('')}</div><div id="life-body"><div class="ev-wait">Chargement…</div></div>`;
    $$('[data-sub]', main).forEach((b) => b.addEventListener('click', () => { sub = b.dataset.sub; reloadTab(); }));
    await { moi: parcours, org: organigramme, promo: promotions, inactifs, regles }[sub]($('#life-body', main), dept, path);
  }
  const checkRow = (c) => `<div class="life-check ${c.ok ? 'ok' : ''}"><span>${esc(c.label)}${c.about ? ' <small>compté depuis le premier relevé</small>' : ''}</span><i><b style="width:${Math.min(100, Math.round((c.have / c.need) * 100))}%"></b></i><em>${c.text ? esc(c.text) : `${fr(c.have)}/${fr(c.need)}`}</em></div>`;
  async function parcours(el, dept, path) {
    const me = await api(`${B}/me`);
    const promo = await api(`${B}/promotions?dept=${enc(dept)}`);
    const pending = promo.promotions.some((p) => p.own && p.status === 'pending');
    el.innerHTML = (path.mine.length ? path.mine.map((c) => `<div class="life-path"><div class="life-ranks"><div><small>Grade actuel</small><b>${esc(c.rank || '-')}</b></div><span aria-hidden="true">→</span><div><small>Grade suivant</small><b>${esc(c.next || (c.top ? 'Tu es au sommet' : 'Inconnu'))}</b></div></div>
        ${c.checks.map(checkRow).join('')}
        ${c.next && !c.checks.length && !c.closed ? '<p class="rpx-p">La direction n\'a pas encore fixé de conditions pour ce grade.</p>' : ''}${c.unknown ? '<p class="rpx-p">Ton grade ne figure pas dans la grille du département.</p>' : ''}${c.closed ? '<p class="rpx-p">Ce grade s\'obtient seulement sur décision de la direction.</p>' : ''}${c.note ? `<p class="rpx-p">${esc(c.note)}</p>` : ''}
        ${c.next && !c.closed ? `<div class="life-foot">${pending ? tag('Demande en attente', 'warn') : `<button class="btn small" type="button" data-ask>Demander ${c.ready && c.checks.length ? 'ma promotion' : 'une promotion'}</button>${c.checks.length && !c.ready ? '<span>Tu peux demander dès maintenant : la direction verra ce qu\'il te manque.</span>' : ''}`}</div>` : ''}</div>`).join('') : empty("Tu n'as pas de personnage actif dans ce département."))
      + block('Mon suivi', '', (() => {
        const rows = [
          ...me.toSign.map((d) => row(esc(d.title), 'Document à lire et signer', tag('À signer', 'warn'))),
          ...me.patrols.map((p) => row(esc(p.post), `Patrouille · ${esc(dayName(p.start))}, ${hour(p.start)} à ${hour(p.end)}`)),
          ...me.visits.map((v) => row(`Visite médicale · ${esc(v.name)}`, v.dueAt ? `${v.late ? 'À refaire depuis le' : 'Valable jusqu\'au'} ${esc(fmtDate(v.dueAt))}${v.restrictions ? ` · ${esc(v.restrictions)}` : ''}` : 'Aucune visite enregistrée', v.late ? tag('À passer', 'warn') : tag(v.label, v.status === 'apte' ? 'good' : 'warn'))),
          ...me.rx.map((r) => row(esc(r.drug), `${esc(r.dosage)} · jusqu'au ${esc(fmtDate(r.endsAt))}`, tag('Traitement', 'info'))),
        ];
        return rows.length ? list(rows) : empty('Rien à suivre.');
      })());
    $('[data-ask]', el)?.addEventListener('click', () => form('Demande de promotion', `<p class="rpx-p">${esc(path.mine[0].rank)} vers <b>${esc(path.mine[0].next)}</b>. La direction voit aussi ta progression.</p>${area('lp-t', 'Pourquoi toi ?', 6, 'maxlength="2000"')}`, 'Envoyer à la direction', async (back) => { await api(`${B}/promotions`, { method: 'POST', body: { deptId: dept, text: val(back, 'lp-t') } }); toast('Demande envoyée.', 'success'); }));
  }
  async function organigramme(el, dept) {
    const { tiers } = await api(`${B}/org?dept=${enc(dept)}`);
    el.innerHTML = tiers.length ? `<div class="life-org">${tiers.map((t) => `<section><h3>${esc(t.rank)}<small>${t.agents.length}</small></h3><div>${t.agents.map((a) => `<span><b>${esc(a.name)}</b>${a.division ? `<small>${esc(a.division)}</small>` : ''}</span>`).join('')}</div></section>`).join('')}</div>` : empty('Aucun agent actif.');
  }
  async function promotions(el, dept) {
    const { promotions: all, canDecide } = await api(`${B}/promotions?dept=${enc(dept)}`);
    const ST = { pending: ['En attente', 'warn'], accepted: ['Acceptée', 'good'], refused: ['Refusée', 'bad'] };
    const card = (p) => `<article class="life-card"><div class="life-card-head"><b>${esc(p.name)}</b>${tag(...ST[p.status])}</div><p class="life-dim">${esc(p.from)} vers <b>${esc(p.to)}</b> · demandé le ${esc(fmtDateTime(p.at))}</p><p class="life-text">${esc(p.text)}</p>
      ${p.checks.length ? p.checks.map(checkRow).join('') : ''}${p.decidedBy ? `<p class="life-dim">${ST[p.status][0]} par ${esc(p.decidedBy)} le ${esc(fmtDateTime(p.decidedAt))}${p.reason ? ` · ${esc(p.reason)}` : ''}</p>` : ''}
      ${canDecide && p.status === 'pending' ? `<div class="life-foot"><button class="btn small" type="button" data-ok="${esc(p.id)}">Accepter</button><button class="btn ghost small" type="button" data-no="${esc(p.id)}">Refuser</button></div>` : ''}</article>`;
    const wait = all.filter((p) => p.status === 'pending'); const past = all.filter((p) => p.status !== 'pending');
    el.innerHTML = block('En attente', `<span class="count">${wait.length}</span>`, wait.length ? wait.map(card).join('') : empty('Aucune demande en attente.')) + (past.length ? block('Traitées', '', past.map(card).join('')) : '');
    const decide = (id, ok) => { const p = all.find((x) => x.id === id); form(ok ? `Promouvoir ${p.name}` : `Refuser la demande de ${p.name}`, `${ok ? `<p class="rpx-p">Son grade passe à <b>${esc(p.to)}</b> dans l'effectif. Donne-lui aussi le rôle Discord : sans lui, la synchronisation peut remettre l'ancien grade.</p>` : ''}${input('lp-r', ok ? 'Mot pour l\'agent (facultatif)' : 'Motif, envoyé à l\'agent', 'maxlength="500"')}`, ok ? 'Promouvoir' : 'Refuser', async (back) => { await api(`${B}/promotions/${enc(id)}`, { method: 'PATCH', body: { decision: ok ? 'accept' : 'refuse', reason: val(back, 'lp-r') } }); toast(ok ? 'Promotion enregistrée.' : 'Demande refusée.', 'success'); }); };
    $$('[data-ok]', el).forEach((b) => b.addEventListener('click', () => decide(b.dataset.ok, true)));
    $$('[data-no]', el).forEach((b) => b.addEventListener('click', () => decide(b.dataset.no, false)));
  }
  let idle = 14;
  async function inactifs(el, dept) {
    const d = await api(`${B}/inactive?dept=${enc(dept)}&days=${idle}`);
    el.innerHTML = block('Agents inactifs', `<div class="rpx-seg small" role="group" aria-label="Période">${[7, 14, 30].map((n) => `<button type="button" data-days="${n}" class="${n === idle ? 'on' : ''}">${n} jours</button>`).join('')}</div>`, `<p class="rpx-p">${d.rows.length} sur ${d.total} sans activité depuis ${d.days} jours. Comptent : ${dept === DEPTS.SEC ? 'les prises de service, ' : ''}les rapports${d.playtime ? ' et le temps de jeu relevé par le serveur' : ''}.</p>
      ${d.rows.length ? list(d.rows.map((r) => row(esc(r.name), `${esc(r.rank || 'Sans grade')} · ${r.lastAt ? `dernière activité le ${esc(fmtDate(r.lastAt))}` : 'aucune activité trouvée'}`, r.absent ? tag(`Absence déclarée${r.absent.back ? `, retour ${r.absent.back}` : ''}`, 'info') : ''))) : empty('Tout le monde a été actif.')}`);
    $$('[data-days]', el).forEach((b) => b.addEventListener('click', () => { idle = Number(b.dataset.days); reloadTab(); }));
  }
  async function regles(el, dept, path) {
    const of = (r) => path.steps.find((s) => s.rank === r) || {};
    const num = (r, k, max) => `<td><input type="number" min="0" max="${max}" data-k="${k}" aria-label="${esc(r)}, ${k}" value="${of(r)[k] || ''}"></td>`;
    el.innerHTML = block('Conditions pour chaque grade', '<button class="btn small" type="button" data-save>Enregistrer</button>', `<p class="rpx-p">Ce qu'il faut remplir pour <b>passer</b> à ce grade. Une case vide ne compte pas. Les agents peuvent demander avant d'avoir tout : tu gardes la décision.</p>
      <div class="ev-table"><table class="life-rules"><thead><tr><th>Grade</th><th>Jours dans le grade</th>${path.service ? '<th>Heures de service (90 j)</th>' : ''}<th>Rapports</th><th>Évaluation réussie</th><th>Remarque</th><th>Sur décision</th></tr></thead><tbody>${path.ranks.slice(1).map((r) => `<tr data-rank="${esc(r)}"><td><b>${esc(r)}</b></td>${num(r, 'days', 365)}${path.service ? num(r, 'hours', 1000) : ''}${num(r, 'reports', 500)}<td><select data-k="evalId" aria-label="${esc(r)}, évaluation"><option value="">Aucune</option>${path.evals.map((e) => `<option value="${esc(e.id)}"${of(r).evalId === e.id ? ' selected' : ''}>${esc(e.title)}</option>`).join('')}</select></td><td><input data-k="note" maxlength="300" aria-label="${esc(r)}, remarque" value="${esc(of(r).note || '')}"></td><td><input type="checkbox" class="ev-check" data-k="closed" aria-label="${esc(r)}, sur décision seulement"${of(r).closed ? ' checked' : ''}></td></tr>`).join('')}</tbody></table></div>`);
    on(el, '[data-save]', async () => {
      const steps = $$('[data-rank]', el).map((tr) => ({ rank: tr.dataset.rank, ...Object.fromEntries($$('[data-k]', tr).map((i) => [i.dataset.k, i.type === 'checkbox' ? i.checked : i.value])) }));
      await api(`${B}/path`, { method: 'PUT', body: { deptId: dept, steps } });
      toast('Conditions enregistrées.', 'success');
    });
  }

  // Agent du mois, dans le bulletin.
  const monthName = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  async function monthPanel(main, dept) {
    if ($('.life-month', main)) return;
    const box = document.createElement('div');
    box.className = 'record-block rpx-panel life-month';
    main.appendChild(box);
    const d = await api(`${B}/month?dept=${enc(dept)}`).catch(() => null);
    if (!d || !box.isConnected) { box.remove(); return; }
    box.innerHTML = `<div class="record-block-head"><h2>Agent du mois</h2><span class="count">${plural(d.voters, 'vote')} en ${esc(monthName(d.month))}</span></div>
      <div class="life-winner">${d.winners.length ? `<b>${d.winners.map((w) => esc(w.name)).join(' et ')}</b><small>Élu${d.winners.length > 1 ? 's à égalité' : ''} pour ${esc(monthName(d.previous))}, ${d.winners[0].votes} voix</small>` : `<small>Pas de vote en ${esc(monthName(d.previous))}. Le résultat de ce mois sera affiché le 1er.</small>`}</div>
      ${d.canVote && d.agents.length ? `<div class="life-vote"><select aria-label="Ton vote">${d.agents.map((a) => `<option value="${esc(a.username)}"${a.name === d.mine ? ' selected' : ''}>${esc(a.name)}${a.rank ? ` · ${esc(a.rank)}` : ''}</option>`).join('')}</select><button class="btn small" type="button">${d.mine ? 'Changer mon vote' : 'Voter'}</button></div>${d.mine ? `<p class="life-dim">Tu as voté pour ${esc(d.mine)}.</p>` : ''}` : ''}`;
    $('.life-vote button', box)?.addEventListener('click', (e) => run(e.currentTarget, async () => { await api(`${B}/month`, { method: 'POST', body: { deptId: dept, username: $('select', box).value } }); toast('Vote enregistré.', 'success'); box.remove(); monthPanel(main, dept); }));
  }

  // ---------------------------------------------------------------
  // Sécurité : patrouilles
  // ---------------------------------------------------------------
  async function patrouilles(main) {
    const d = await api(`${B}/patrols`);
    const days = new Map();
    d.patrols.forEach((p) => { const k = dayName(p.start); if (!days.has(k)) days.set(k, []); days.get(k).push(p); });
    main.innerHTML = block('Planning des patrouilles', d.canManage ? '<button class="btn small" type="button" data-new>Nouvelle patrouille</button>' : '', days.size ? [...days].map(([k, ps]) => `<h3 class="life-day">${esc(k)}</h3>${list(ps.map((p) => { const over = p.end < Date.now(); const full = p.members.length >= p.places; return `<div class="ev-row${over ? ' past' : ''}"><span class="life-hours">${hour(p.start)}<br>${hour(p.end)}</span><span class="ev-row-main"><b>${esc(p.post)}</b><small>${p.members.length ? esc(p.members.join(', ')) : 'Personne pour le moment'}${p.note ? ` · ${esc(p.note)}` : ''}</small></span>${tag(`${p.members.length}/${p.places}`, full ? 'good' : 'warn')}<span class="ev-cell-btns">${over || !d.canJoin ? '' : p.mine ? `<button class="btn ghost small" type="button" data-out="${esc(p.id)}">Me retirer</button>` : full ? '' : `<button class="btn small" type="button" data-in="${esc(p.id)}">Prendre le poste</button>`}${d.canManage ? `<button class="btn danger small" type="button" data-del="${esc(p.id)}">Supprimer</button>` : ''}</span></div>`; }))}`).join('') : empty(`Aucune patrouille prévue.${d.canManage ? '' : ' Un gradé peut en ajouter.'}`)) + '<p class="life-dim">Un message privé te prévient 15 minutes avant ta patrouille.</p>';
    const start = Math.ceil((Date.now() + 3600000) / 1800000) * 1800000;
    $('[data-new]', main)?.addEventListener('click', () => form('Nouvelle patrouille', `<div class="ev-two">${input('lt-p', 'Poste ou zone', 'maxlength="80" list="lt-l" placeholder="Zone Carcérale"')}${input('lt-n', 'Places', 'type="number" min="1" max="30" value="2"')}</div><datalist id="lt-l">${[...new Set(['Zone Carcérale', 'Entrée principale', 'Zone de confinement', 'Zone médicale', ...d.patrols.map((p) => p.post)])].map((p) => `<option value="${esc(p)}">`).join('')}</datalist><div class="ev-half">${input('lt-s', 'Début', `type="datetime-local" value="${local(start)}"`)}${input('lt-e', 'Fin', `type="datetime-local" value="${local(start + 3600000)}"`)}</div>${input('lt-c', 'Consignes (facultatif)', 'maxlength="300"')}`, 'Ajouter', async (back) => { await api(`${B}/patrols`, { method: 'POST', body: { post: val(back, 'lt-p'), places: val(back, 'lt-n'), start: new Date(val(back, 'lt-s')).getTime(), end: new Date(val(back, 'lt-e')).getTime(), note: val(back, 'lt-c') } }); toast('Patrouille ajoutée.', 'success'); }));
    on(main, '[data-in]', async (b) => { await api(`${B}/patrols/${enc(b.dataset.in)}/join`, { method: 'POST', body: { on: true } }); toast('Poste réservé.', 'success'); reloadTab(); });
    on(main, '[data-out]', async (b) => { await api(`${B}/patrols/${enc(b.dataset.out)}/join`, { method: 'POST', body: { on: false } }); reloadTab(); });
    on(main, '[data-del]', async (b) => { if (await ask('Supprimer la patrouille', 'Les agents inscrits seront prévenus.', 'Supprimer', true)) { await api(`${B}/patrols/${enc(b.dataset.del)}`, { method: 'DELETE' }); reloadTab(); } });
  }

  // ---------------------------------------------------------------
  // Médical : visites et aptitude, ordonnances
  // ---------------------------------------------------------------
  const FIT = { apte: ['Apte', 'good'], apte_surveillance: ['Aptitude limitée', 'warn'], inapte: ['Inapte', 'bad'] };
  let visitFilter = 'late'; let visitDept = '';
  async function visites(main) {
    const d = await api(`${B}/visits`);
    const late = d.rows.filter((r) => r.late);
    const depts = [...new Map(d.rows.map((r) => [r.deptId, r.deptName]))];
    const rows = (visitFilter === 'late' ? late : d.rows).filter((r) => !visitDept || r.deptId === visitDept).sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0) || a.name.localeCompare(b.name, 'fr'));
    main.innerHTML = block('Visites médicales', `<div class="rpx-seg small" role="group" aria-label="Affichage"><button type="button" data-f="late" class="${visitFilter === 'late' ? 'on' : ''}">À faire (${late.length})</button><button type="button" data-f="all" class="${visitFilter === 'all' ? 'on' : ''}">Tous (${d.rows.length})</button></div>`, `<p class="rpx-p">Chaque agent doit passer une visite tous les ${d.days} jours. Un certificat délivré dans DoctoSCP compte aussi. La direction de l'agent voit son aptitude et la consigne, jamais tes notes.${d.canConfig ? ' <button class="rpx-mini" type="button" data-cfg>Changer le délai</button>' : ''}</p>
      <div class="life-filter"><select aria-label="Département"><option value="">Tous les départements</option>${depts.map(([id, n]) => `<option value="${esc(id)}"${id === visitDept ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      ${rows.length ? list(rows.map((r) => row(esc(r.name), `${esc([r.rank, r.deptName].filter(Boolean).join(' · '))} · ${r.lastAt ? `vu le ${esc(fmtDate(r.lastAt))}, ${r.late ? 'à revoir depuis le' : 'prochaine le'} ${esc(fmtDate(r.dueAt))}` : 'jamais vu'}${r.restrictions ? ` · ${esc(r.restrictions)}` : ''}`, `${r.status ? tag(...FIT[r.status]) : ''}<span class="ev-cell-btns"><button class="btn small" type="button" data-v="${esc(r.name)}">Visite faite</button>${r.late ? `<button class="btn ghost small" type="button" data-r="${esc(r.name)}">Rappeler</button>` : ''}</span>`))) : empty('Aucune visite à faire.')}`);
    $$('[data-f]', main).forEach((b) => b.addEventListener('click', () => { visitFilter = b.dataset.f; reloadTab(); }));
    $('.life-filter select', main).addEventListener('change', (e) => { visitDept = e.target.value; reloadTab(); });
    $('[data-cfg]', main)?.addEventListener('click', () => form('Délai entre deux visites', input('lv-d', 'Jours', `type="number" min="7" max="365" value="${d.days}"`), 'Enregistrer', async (back) => { await api(`${B}/visits/config`, { method: 'PUT', body: { days: val(back, 'lv-d') } }); }));
    $$('[data-v]', main).forEach((b) => b.addEventListener('click', () => form(`Visite de ${b.dataset.v}`, `${select('lv-s', 'Aptitude au service', Object.entries(FIT).map(([k, [l]]) => [k, l]))}${input('lv-c', 'Consigne de service, vue par sa direction', 'maxlength="200" placeholder="Ex. : pas d\'intervention armée pendant 7 jours"')}${area('lv-n', 'Notes médicales, vues par le Médical seulement', 4, 'maxlength="2000"')}`, 'Enregistrer la visite', async (back) => { await api(`${B}/visits`, { method: 'POST', body: { name: b.dataset.v, status: $('#lv-s', back).value, restrictions: val(back, 'lv-c'), notes: val(back, 'lv-n') } }); toast('Visite enregistrée.', 'success'); })));
    on(main, '[data-r]', async (b) => { await api(`${B}/visits/remind`, { method: 'POST', body: { name: b.dataset.r } }); toast('Rappel envoyé.', 'success'); });
  }
  async function ordonnances(main) {
    const { rx, patients } = await api(`${B}/rx`);
    const cur = rx.filter((r) => r.status === 'active' && r.endsAt > Date.now()); const past = rx.filter((r) => !cur.includes(r));
    main.innerHTML = block('Traitements en cours', '<button class="btn small" type="button" data-new>Nouvelle ordonnance</button>', cur.length ? list(cur.sort((a, b) => a.endsAt - b.endsAt).map((r) => row(`${esc(r.patient)} · ${esc(r.drug)}`, `${esc(r.dosage)} · prescrit par ${esc(r.byName)} · fin le ${esc(fmtDate(r.endsAt))}${r.notes ? ` · ${esc(r.notes)}` : ''}`, `${tag(`Encore ${plural(Math.max(1, Math.ceil((r.endsAt - Date.now()) / DAY)), 'jour')}`, 'info')}<button class="btn ghost small" type="button" data-stop="${esc(r.id)}">Arrêter</button>`))) : empty('Aucun traitement en cours.'))
      + (past.length ? block('Terminés', '', list(past.slice(0, 40).map((r) => row(`${esc(r.patient)} · ${esc(r.drug)}`, `${esc(r.dosage)} · ${r.status === 'stopped' ? `arrêté par ${esc(r.endedBy)} le ${esc(fmtDate(r.endedAt))}` : `terminé le ${esc(fmtDate(r.endsAt))}`}`)))) : '')
      + '<p class="life-dim">Le patient reçoit l\'ordonnance en message privé. À la fin, lui et le prescripteur sont prévenus.</p>';
    $('[data-new]', main).addEventListener('click', () => form('Nouvelle ordonnance', `${input('lx-p', 'Patient', 'maxlength="80" list="lx-l"')}<datalist id="lx-l">${patients.map((p) => `<option value="${esc(p)}">`).join('')}</datalist><div class="ev-two">${input('lx-d', 'Traitement', 'maxlength="120"')}${input('lx-j', 'Durée en jours', 'type="number" min="1" max="180" value="7"')}</div>${input('lx-o', 'Posologie', 'maxlength="300" placeholder="1 comprimé matin et soir"')}${input('lx-n', 'Notes, vues par le Médical (facultatif)', 'maxlength="500"')}`, 'Prescrire', async (back) => { await api(`${B}/rx`, { method: 'POST', body: { patient: val(back, 'lx-p'), drug: val(back, 'lx-d'), days: val(back, 'lx-j'), dosage: val(back, 'lx-o'), notes: val(back, 'lx-n') } }); toast('Ordonnance enregistrée.', 'success'); }));
    on(main, '[data-stop]', async (b) => { if (await ask('Arrêter le traitement', 'Le patient sera prévenu.', 'Arrêter', true)) { await api(`${B}/rx/${enc(b.dataset.stop)}`, { method: 'DELETE' }); reloadTab(); } });
  }

  // ---------------------------------------------------------------
  // Science : réservation des labos
  // ---------------------------------------------------------------
  let week = 0;
  async function labos(main) {
    const d0 = new Date(); d0.setHours(0, 0, 0, 0); d0.setDate(d0.getDate() + week * 7);
    const days = Array.from({ length: 7 }, (_, i) => { const x = new Date(d0); x.setDate(x.getDate() + i); return x.getTime(); });
    const d = await api(`${B}/labs?from=${days[0]}`);
    const cell = (room, day, next) => d.bookings.filter((b) => b.room === room && b.start < next && b.end > day).map((b) => `<div class="life-slot${b.mine ? ' mine' : ''}"><b>${hour(Math.max(b.start, day))} à ${hour(Math.min(b.end, next))}</b><span>${esc(b.purpose)}</span><small>${esc(b.name)}</small>${b.mine || d.canConfig ? `<button type="button" class="rpx-mini" data-del="${esc(b.id)}">Annuler</button>` : ''}</div>`).join('');
    main.innerHTML = block('Réservation des labos', `<button class="btn ghost small" type="button" data-w="-1"${week ? '' : ' disabled'}>← Avant</button><button class="btn ghost small" type="button" data-w="1"${week < 8 ? '' : ' disabled'}>Après →</button>${d.canConfig ? '<button class="btn ghost small" type="button" data-cfg>Salles</button>' : ''}${d.canBook ? '<button class="btn small" type="button" data-new>Réserver</button>' : ''}`, `<div class="life-cal-wrap"><table class="life-cal"><thead><tr><th>Jour</th>${d.rooms.map((r) => `<th>${esc(r)}</th>`).join('')}</tr></thead><tbody>${days.map((day, i) => { const next = i < 6 ? days[i + 1] : new Date(new Date(day).setDate(new Date(day).getDate() + 1)).getTime(); return `<tr><th scope="row">${esc(new Date(day).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }))}</th>${d.rooms.map((r) => `<td>${cell(r, day, next)}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>`);
    $$('[data-w]', main).forEach((b) => b.addEventListener('click', () => { week += Number(b.dataset.w); reloadTab(); }));
    const start = Math.max(days[0], Math.ceil((Date.now() + 1800000) / 1800000) * 1800000);
    $('[data-new]', main)?.addEventListener('click', () => form('Réserver un labo', `${select('ll-r', 'Salle', d.rooms.map((r) => [r, r]))}<div class="ev-half">${input('ll-s', 'Début', `type="datetime-local" value="${local(start)}"`)}${input('ll-e', 'Fin', `type="datetime-local" value="${local(start + 3600000)}"`)}</div>${input('ll-p', 'Objet', 'maxlength="200" placeholder="Test sur SCP-173"')}`, 'Réserver', async (back) => { await api(`${B}/labs/bookings`, { method: 'POST', body: { room: $('#ll-r', back).value, start: new Date(val(back, 'll-s')).getTime(), end: new Date(val(back, 'll-e')).getTime(), purpose: val(back, 'll-p') } }); toast('Salle réservée.', 'success'); }));
    $('[data-cfg]', main)?.addEventListener('click', () => form('Salles', `${area('ll-c', 'Une salle par ligne', 8)}`, 'Enregistrer', async (back) => { await api(`${B}/labs`, { method: 'PUT', body: { rooms: $('#ll-c', back).value.split('\n') } }); }, { onMount: (back) => { $('#ll-c', back).value = d.rooms.join('\n'); } }));
    on(main, '[data-del]', async (b) => { if (await ask('Annuler la réservation', 'Le créneau redevient libre.', 'Annuler la réservation', true)) { await api(`${B}/labs/bookings/${enc(b.dataset.del)}`, { method: 'DELETE' }); reloadTab(); } });
  }

  // ---------------------------------------------------------------
  // Documents à lire et signer
  // ---------------------------------------------------------------
  async function signatures(main, dept) {
    const d = await api(`${B}/signs?dept=${enc(dept)}`);
    main.innerHTML = block('Documents à signer', d.canCreate || d.canSite ? '<button class="btn small" type="button" data-new>Nouveau document</button>' : '', d.docs.length ? d.docs.map((x) => `<article class="life-card"><div class="life-card-head"><b>${esc(x.title)}</b>${x.mine ? tag(`Signé le ${fmtDate(x.mine)}`, 'good') : x.mustSign ? tag('À signer', 'warn') : ''}</div><p class="life-dim">${x.scope === 'site' ? 'Tout le Site-15' : esc(x.deptName)} · publié par ${esc(x.byName)} le ${esc(fmtDate(x.at))}</p>
        <details${x.mustSign ? ' open' : ''}><summary>Lire le document</summary><div class="ev-md">${md(x.body)}</div></details>
        ${x.manage ? `<details><summary>${plural(x.signed.length, 'signature')}, ${x.missing.length} en attente</summary><p class="life-text"><b>Signé :</b> ${x.signed.map((s) => `${esc(s.name)} (${esc(fmtDate(s.at))})`).join(', ') || 'personne'}</p><p class="life-text"><b>En attente :</b> ${x.missing.map(esc).join(', ') || 'personne'}</p></details>` : ''}
        <div class="life-foot">${x.mustSign ? `<button class="btn small" type="button" data-sign="${esc(x.id)}">J'ai lu et je signe</button>` : ''}${x.manage && x.missing.length ? `<button class="btn ghost small" type="button" data-rem="${esc(x.id)}">Relancer les absents</button>` : ''}${x.manage ? `<button class="btn danger small" type="button" data-del="${esc(x.id)}">Supprimer</button>` : ''}</div></article>`).join('') : empty('Aucun document à signer.'));
    $('[data-new]', main)?.addEventListener('click', () => form('Document à faire signer', `${input('ls-t', 'Titre', 'maxlength="150"')}${d.canSite ? select('ls-s', 'Pour qui', [...(d.canCreate ? [['dept', 'Ce département']] : []), ['site', 'Tout le Site-15 (sauf Classe-D)']]) : ''}${area('ls-b', 'Texte (Markdown)', 14, 'maxlength="20000"')}`, 'Publier', async (back) => { await api(`${B}/signs`, { method: 'POST', body: { deptId: dept, scope: $('#ls-s', back)?.value || 'dept', title: val(back, 'ls-t'), body: val(back, 'ls-b') } }); toast('Document publié.', 'success'); }, { wide: true }));
    on(main, '[data-sign]', async (b) => { if (await ask('Signer', 'Tu confirmes avoir lu ce document. Ta signature porte ton nom et la date.', 'Signer')) { await api(`${B}/signs/${enc(b.dataset.sign)}/sign`, { method: 'POST' }); toast('Document signé.', 'success'); reloadTab(); } });
    on(main, '[data-rem]', async (b) => { const r = await api(`${B}/signs/${enc(b.dataset.rem)}/remind`, { method: 'POST' }); toast(`Rappel envoyé à ${plural(r.count, 'agent')}${r.left > r.count ? ` sur ${r.left}` : ''}.`, 'success'); });
    on(main, '[data-del]', async (b) => { if (await ask('Supprimer le document', 'Le texte et toutes les signatures seront effacés pour toujours.', 'Supprimer', true)) { await api(`${B}/signs/${enc(b.dataset.del)}`, { method: 'DELETE' }); reloadTab(); } });
  }

  // ---------------------------------------------------------------
  // Travaux des Classe-D
  // ---------------------------------------------------------------
  async function travaux(main) {
    const d = await api(`${B}/tasks`);
    const W = { todo: ['À valider', 'warn'], done: ['Fait', 'good'], failed: ['Non fait', 'bad'] };
    const card = (t) => { const free = t.places - t.workers.length; const me = t.mine; return `<article class="life-card"><div class="life-card-head"><b>${esc(t.title)}</b>${t.status === 'open' ? tag(free > 0 ? plural(free, 'place') : 'Complet', free > 0 ? 'info' : '') : tag('Terminé', 'good')}</div><p class="life-dim">${esc([t.place, t.reward ? `Récompense : ${t.reward}` : '', `donné par ${t.byName} le ${fmtDateTime(t.at)}`].filter(Boolean).join(' · '))}</p>${t.details ? `<p class="life-text">${esc(t.details)}</p>` : ''}
      ${t.workers.length ? list(t.workers.map((w) => row(esc(w.name), w.by ? `Jugé par ${esc(w.by)}` : '', `${d.canManage && w.state === 'todo' && t.status === 'open' ? `<span class="ev-cell-btns"><button class="btn small" type="button" data-ok="${esc(t.id)}" data-u="${esc(w.username)}">Fait</button><button class="btn ghost small" type="button" data-ko="${esc(t.id)}" data-u="${esc(w.username)}">Non fait</button></span>` : tag(...W[w.state])}`))) : ''}
      <div class="life-foot">${d.canTake && t.status === 'open' ? (me ? `<button class="btn ghost small" type="button" data-out="${esc(t.id)}">Abandonner</button>` : free > 0 ? `<button class="btn small" type="button" data-in="${esc(t.id)}">Prendre ce travail</button>` : '') : ''}${d.canManage && t.status === 'open' ? `<button class="btn danger small" type="button" data-del="${esc(t.id)}">Retirer</button>` : ''}</div></article>`; };
    const open = d.tasks.filter((t) => t.status === 'open'); const over = d.tasks.filter((t) => t.status !== 'open');
    main.innerHTML = block('Travaux des Classe-D', d.canManage ? '<button class="btn small" type="button" data-new>Nouveau travail</button>' : '', open.length ? open.map(card).join('') : empty('Aucun travail en cours.'))
      + (d.board.length ? block('Travaux validés par Classe-D', '', list(d.board.map((b) => row(esc(b.name), '', `<span class="ev-row-n">${b.done} ${b.done > 1 ? 'travaux' : 'travail'}</span>`)))) : '')
      + (over.length ? block('Terminés depuis 14 jours', '', over.map(card).join('')) : '');
    $('[data-new]', main)?.addEventListener('click', () => form('Nouveau travail', `<div class="ev-two">${input('lw-t', 'Travail', 'maxlength="120" placeholder="Nettoyer le réfectoire"')}${input('lw-n', 'Places', 'type="number" min="1" max="30" value="2"')}</div><div class="ev-half">${input('lw-p', 'Lieu (facultatif)', 'maxlength="80"')}${input('lw-r', 'Récompense (facultatif)', 'maxlength="120"')}</div>${area('lw-d', 'Consignes (facultatif)', 3, 'maxlength="1000"')}<div class="rpx-lbl">Affecter tout de suite (facultatif)</div>${d.prisoners.length ? `<div class="ev-pick">${d.prisoners.map((p) => `<label class="ev-opt"><input type="checkbox" value="${esc(p.username)}"><span>${esc(p.name)}</span></label>`).join('')}</div>` : '<p class="rpx-p">Aucun Classe-D actif dans l\'effectif.</p>'}`, 'Créer', async (back) => { await api(`${B}/tasks`, { method: 'POST', body: { title: val(back, 'lw-t'), places: val(back, 'lw-n'), place: val(back, 'lw-p'), reward: val(back, 'lw-r'), details: val(back, 'lw-d'), workers: $$('.ev-pick input:checked', back).map((x) => x.value) } }); toast('Travail créé.', 'success'); }));
    const post = (path, body) => api(`${B}/tasks/${path}`, { method: 'POST', body }).then(reloadTab);
    on(main, '[data-in]', (b) => post(`${enc(b.dataset.in)}/take`, { on: true }));
    on(main, '[data-out]', (b) => post(`${enc(b.dataset.out)}/take`, { on: false }));
    on(main, '[data-ok]', (b) => post(`${enc(b.dataset.ok)}/validate`, { username: b.dataset.u, ok: true }));
    on(main, '[data-ko]', (b) => post(`${enc(b.dataset.ko)}/validate`, { username: b.dataset.u, ok: false }));
    on(main, '[data-del]', async (b) => { if (await ask('Retirer le travail', 'Les travaux déjà jugés restent comptés.', 'Retirer', true)) { await api(`${B}/tasks/${enc(b.dataset.del)}`, { method: 'DELETE' }); reloadTab(); } });
  }

  // ---------------------------------------------------------------
  // Branchement dans le terminal
  // ---------------------------------------------------------------
  const TABS = {
    'life-carriere': carriere, 'life-patrouilles': patrouilles, 'life-visites': visites, 'life-ordonnances': ordonnances, 'life-labos': labos, 'life-signer': signatures, 'life-travaux': travaux,
  };
  function tabs(dept) {
    if (dept === FIM) return [];
    const T = (id, label, icon) => ({ id: `life-${id}`, label, icon });
    if (dept === CLASSE_D) return [T('travaux', 'Travaux', 'briefcase'), T('signer', 'À signer', 'document')];
    return [
      ...(dept === DEPTS.SEC ? [T('patrouilles', 'Patrouilles', 'shield')] : []),
      ...(dept === DEPTS.MED ? [T('visites', 'Visites', 'heartFile'), T('ordonnances', 'Ordonnances', 'document')] : []),
      ...(dept === DEPTS.SCI ? [T('labos', 'Labos', 'flask')] : []),
      ...([DEPTS.SEC, DEPTS.ADM, DEPTS.SCI].includes(dept) ? [T('travaux', 'Travaux Classe-D', 'briefcase')] : []),
      T('carriere', 'Carrière', 'badge'), T('signer', 'À signer', 'document'),
    ];
  }
  let turn = 0;
  async function load(tabId, dept) {
    turn += 1; const mine = turn;
    const host = document.getElementById('terminal-main');
    host.innerHTML = '<div class="center-msg">Chargement…</div>';
    const main = document.createElement('div'); main.className = 'life';
    try { await TABS[tabId](main, dept); } catch (e) { main.innerHTML = `<div class="center-msg">${esc(e.message === 'under_evaluation' ? e.message : msg(e))}</div>`; }
    if (mine === turn && host.isConnected && window.RPX.state.tab === tabId) host.replaceChildren(main);
    if (/under_evaluation/.test(main.textContent)) window.EVAL?.onBlocked();
  }
  window.RPX.addEnhancer(async (main, S) => {
    if (!S.dept || S.dept === FIM || (typeof isZ17 === 'function' && isZ17())) return; // eslint-disable-line no-undef
    if (S.tab === 'bulletin' && !main.dataset.lifeMonth && !$('.center-msg', main)) { main.dataset.lifeMonth = '1'; await monthPanel(main, S.dept); delete main.dataset.lifeMonth; }
    // Aptitude au service dans les effectifs, pour la direction.
    if (S.tab === 'effectifs' && S.dept !== CLASSE_D) {
      const rows = $$('tr[data-username]', main).filter((tr) => $('.rp-agent-remove-btn', tr));
      if (!rows.length || rows[0].dataset.fit) return;
      rows.forEach((tr) => { tr.dataset.fit = '1'; });
      const d = await api(`${B}/fitness?dept=${enc(S.dept)}`).catch(() => null);
      rows.forEach((tr) => {
        const name = ($('.rpx-agent-btn', tr)?.textContent || tr.cells[0].firstChild?.textContent || '').trim();
        const f = d?.rows.find((r) => r.name === name);
        if (f?.status && f.status !== 'apte') tr.cells[0].insertAdjacentHTML('beforeend', ` <span title="${esc(f.restrictions || 'Voir le Médical')}">${tag(FIT[f.status][0], FIT[f.status][1])}</span>`);
      });
    }
  });
  window.LIFE = { tabs, load };

  // ---------------------------------------------------------------
  // Installation sur téléphone et ordinateur
  // ---------------------------------------------------------------
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
  window.addEventListener('appinstalled', () => { installEvent = null; toast('Intranet installé.', 'success'); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/rp/sw.js', { scope: '/rp/' }).catch(() => {});
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  // Section ajoutée au tiroir « Mon poste ».
  window.RPX.installSection = (body) => {
    if (standalone()) return;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const s = document.createElement('section');
    s.innerHTML = `<h4>Application</h4>${installEvent ? '<button type="button" class="rpx-tool">Installer l\'intranet</button>' : `<div class="rpx-empty">${ios ? 'Dans Safari : bouton Partager, puis « Sur l\'écran d\'accueil ».' : 'Dans le menu de ton navigateur : « Installer l\'application » ou « Ajouter à l\'écran d\'accueil ».'}</div>`}`;
    $('button', s)?.addEventListener('click', async () => { const e = installEvent; installEvent = null; await e.prompt(); s.remove(); });
    body.appendChild(s);
  };
})();
