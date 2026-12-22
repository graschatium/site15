// Améliorations de l'intranet RP : ajouts propres à chaque département de
// Site-15 (sécurité, médical, science, administratif) et au bulletin.
// S'appuie sur rp/upgrades.js (window.RPX), chargé juste avant.
(function () {
  'use strict';
  if (!window.RPX) return;
  const { $, $$, esc, fold, api, toast, dialog, ask, errText, fmtDate, fmtDateTime, relTime, printDoc, reloadTab, isS15Dept, deptName, DEPTS, mdTools, showVersions, toWebp, insertAt } = window.RPX.util;
  const S = window.RPX.state;
  const once = (el, key) => { if (!el || el.dataset[key]) return false; el.dataset[key] = '1'; return true; };
  const blockByTitle = (main, re) => $$('.record-block', main).find((b) => re.test($('.record-block-head h2', b)?.textContent || ''));
  const panel = (cls, html) => { const d = document.createElement('div'); d.className = `record-block rpx-panel ${cls}`; d.innerHTML = html; return d; };
  const myName = () => (typeof context !== 'undefined' && context?.characters?.find((c) => c.deptId === S.dept)?.name) || ''; // eslint-disable-line no-undef

  // ---------------------------------------------------------------
  // Annotations (risque, étapes BJI, signature, liens) : lecture groupée
  // ---------------------------------------------------------------
  async function annotations(col, ids) {
    if (!ids.length) return {};
    const out = await api(`/api/rp/x/annot?col=${encodeURIComponent(col)}&ids=${encodeURIComponent(ids.join(','))}`).catch(() => null);
    return out?.annotations || {};
  }
  const setAnnot = (col, id, patch) => api('/api/rp/x/annot', { method: 'PATCH', body: { col, id, patch } });
  const RISKS = [['faible', 'Faible'], ['modere', 'Modéré'], ['eleve', 'Élevé'], ['critique', 'Critique']];
  const STEPS = [['ouverte', 'Ouverte'], ['preuves', 'Preuves'], ['audition', 'Audition'], ['conclusion', 'Conclusion']];
  // Onglet -> collection annotable, et ce qu'on y ajoute.
  const ANNOT_TABS = {
    'sec-reports': { col: 'security_reports', risk: true, links: true },
    'sci-pcs': { col: 'science_reports_pcs', risk: true, links: true },
    'sci-experience': { col: 'science_reports_experience', risk: true, links: true },
    'adm-incidents': { col: 'admin_reports_incident', risk: true, links: true },
    'adm-observations': { col: 'admin_reports_observation', links: true },
    'adm-depositions': { col: 'admin_reports_deposition', sign: true, links: true },
  };
  ['sci-div-dtma', 'sci-div-tci', 'sci-div-bmzb', 'sci-div-mad', 'sci-div-tpsp'].forEach((t) => { ANNOT_TABS[t] = { col: 'science_division_reports', risk: true, links: true }; });

  function riskHtml(a, editable) {
    const cur = a?.risk || '';
    if (!editable) return cur ? `<span class="rpx-risk ${cur}">Risque ${esc(RISKS.find((r) => r[0] === cur)?.[1] || cur)}</span>` : '';
    return `<label class="rpx-risk-sel"><span class="rpx-sr">Niveau de risque</span><select data-rpx-risk>${['<option value="">Risque : non évalué</option>'].concat(RISKS.map(([k, l]) => `<option value="${k}"${k === cur ? ' selected' : ''}>Risque : ${l}</option>`)).join('')}</select></label>`;
  }
  function linksHtml(a) {
    const links = a?.links || [];
    return `<div class="rpx-links">${links.map((l) => `<span class="rpx-link">${esc(l.type)} · ${esc(l.label)}</span>`).join('')}<button type="button" class="rpx-mini" data-rpx-link>+ Lier</button></div>`;
  }
  function signHtml(a) {
    if (a?.signature) return `<div class="rpx-sign done">Signé par ${esc(a.signature.name)}${a.signature.rank ? ` (${esc(a.signature.rank)})` : ''} le ${esc(fmtDateTime(a.signature.at))} · document verrouillé</div>`;
    return '<div class="rpx-sign"><span>Non signé</span><button type="button" class="btn small" data-rpx-sign>Signer la déposition</button></div>';
  }
  async function annotateCards(main) {
    const conf = ANNOT_TABS[S.tab];
    if (!conf || !isS15Dept(S.dept)) return;
    const cards = $$('.post-card[data-id]', main).filter((c) => !c.dataset.rpxAnnot);
    if (!cards.length) return;
    cards.forEach((c) => { c.dataset.rpxAnnot = '1'; });
    const map = await annotations(conf.col, cards.map((c) => c.dataset.id));
    cards.forEach((card) => {
      const id = card.dataset.id;
      const a = map[id] || {};
      const box = document.createElement('div');
      box.className = 'rpx-annot';
      box.innerHTML = `${conf.risk ? riskHtml(a, true) : ''}${conf.sign ? signHtml(a) : ''}${conf.links ? linksHtml(a) : ''}`;
      card.appendChild(box);
      if (a.risk) card.dataset.risk = a.risk;
      $('[data-rpx-risk]', box)?.addEventListener('change', async (e) => {
        try { await setAnnot(conf.col, id, { risk: e.target.value }); card.dataset.risk = e.target.value; toast('Niveau de risque enregistré.', 'success'); } catch (err) { toast(errText(err), 'error'); }
      });
      $('[data-rpx-sign]', box)?.addEventListener('click', async () => {
        if (!(await ask('Signature', 'Signer cette déposition ? Une fois signée, elle ne peut plus être signée à nouveau.', 'Signer'))) return;
        try { const out = await setAnnot(conf.col, id, { signature: true }); $('.rpx-sign', box).outerHTML = signHtml(out.annotation); toast('Déposition signée.', 'success'); } catch (err) { toast(errText(err), 'error'); }
      });
      $('[data-rpx-link]', box)?.addEventListener('click', () => editLinks(conf.col, id, a, box));
    });
  }
  async function editLinks(col, id, a, box) {
    const links = (a.links || []).slice();
    const TYPES = ['Rapport', 'Dossier BJI', 'Patient', 'Anomalie', 'Agent', 'Incident'];
    const draw = (back) => {
      $('#rpx-lk-list', back).innerHTML = links.length ? links.map((l, i) => `<div class="rpx-row"><span><b>${esc(l.label)}</b><small>${esc(l.type)}</small></span><button type="button" class="btn ghost small" data-rm="${i}">Retirer</button></div>`).join('') : '<div class="rpx-empty">Aucun lien.</div>';
      $$('[data-rm]', back).forEach((b) => b.addEventListener('click', () => { links.splice(Number(b.dataset.rm), 1); draw(back); }));
    };
    await dialog({
      title: 'Éléments liés',
      body: `<p class="rpx-p">Relie ce rapport à un autre élément du site (référence, nom de patient, anomalie…).</p><div class="rpx-rows" id="rpx-lk-list"></div>
        <div class="rpx-grid3"><div><label class="rpx-lbl" for="rpx-lk-t">Type</label><select class="rpx-in" id="rpx-lk-t">${TYPES.map((t) => `<option>${t}</option>`).join('')}</select></div>
        <div style="grid-column:span 2"><label class="rpx-lbl" for="rpx-lk-l">Référence ou nom</label><input class="rpx-in" id="rpx-lk-l" maxlength="120" placeholder="Ex. : SCP-049, Dossier BJI n° 12"></div></div>
        <button type="button" class="btn ghost small" id="rpx-lk-add" style="margin-top:8px">Ajouter</button>`,
      onMount: (back) => {
        draw(back);
        $('#rpx-lk-add', back).addEventListener('click', () => {
          const label = $('#rpx-lk-l', back).value.trim();
          if (!label) return;
          links.push({ type: $('#rpx-lk-t', back).value, id: label, label });
          $('#rpx-lk-l', back).value = '';
          draw(back);
        });
      },
      actions: [{ label: 'Annuler', ghost: true }, {
        label: 'Enregistrer',
        run: async () => {
          const out = await setAnnot(col, id, { links });
          a.links = out.annotation.links;
          $('.rpx-links', box).outerHTML = linksHtml(a);
          $('[data-rpx-link]', box).addEventListener('click', () => editLinks(col, id, a, box));
          toast('Liens enregistrés.', 'success');
        },
      }],
    });
  }

  // ---------------------------------------------------------------
  // 53 · Épingles et lectures, 54 · sondages (bulletin)
  // ---------------------------------------------------------------
  async function bulletin(main) {
    const list = $('#announcements-list', main);
    if (!list || !once(list, 'rpxMeta') || !isS15Dept(S.dept)) return;
    const deptId = S.dept;
    const [meta, polls] = await Promise.all([
      api(`/api/rp/x/announcements/meta?dept=${encodeURIComponent(deptId)}`).catch(() => null),
      api(`/api/rp/x/polls?dept=${encodeURIComponent(deptId)}`).catch(() => null),
    ]);
    if (!list.isConnected) return;
    if (meta) {
      const cards = $$('.post-card[data-id]', list);
      cards.forEach((c) => {
        const m = meta.meta[c.dataset.id] || { pinned: false, reads: 0, readByMe: false };
        if (m.pinned) { c.classList.add('rpx-pinned'); list.prepend(c); }
        const foot = document.createElement('div');
        foot.className = 'rpx-ann-foot';
        foot.innerHTML = `${m.pinned ? '<span class="rpx-tag">ÉPINGLÉ</span>' : ''}<span class="rpx-reads">Lu par ${m.reads}${meta.total ? ` / ${meta.total}` : ''}</span>
          ${m.readByMe ? '<span class="rpx-read-ok">Lu</span>' : '<button type="button" class="rpx-mini" data-read>J\'ai lu</button>'}
          ${meta.canPin ? `<button type="button" class="rpx-mini" data-pin="${m.pinned ? '0' : '1'}">${m.pinned ? 'Désépingler' : 'Épingler'}</button>` : ''}`;
        c.appendChild(foot);
        $('[data-read]', foot)?.addEventListener('click', async (e) => {
          try { await api(`/api/rp/x/announcements/${encodeURIComponent(c.dataset.id)}/read`, { method: 'POST' }); m.reads += 1; $('.rpx-reads', foot).textContent = `Lu par ${m.reads}${meta.total ? ` / ${meta.total}` : ''}`; e.target.outerHTML = '<span class="rpx-read-ok">Lu</span>'; } catch (err) { toast(errText(err), 'error'); }
        });
        $('[data-pin]', foot)?.addEventListener('click', async (e) => {
          try { await api(`/api/rp/x/announcements/${encodeURIComponent(c.dataset.id)}/pin`, { method: 'PATCH', body: { pinned: e.target.dataset.pin === '1' } }); reloadTab(); } catch (err) { toast(errText(err), 'error'); }
        });
      });
    }
    if (polls) {
      const host = panel('rpx-polls', `<div class="record-block-head"><h2>Sondages</h2><span class="count">${polls.polls.length}</span>${polls.canCreate ? '<button type="button" class="rpx-mini" data-new-poll>+ Nouveau sondage</button>' : ''}</div><div class="rpx-poll-list"></div>`);
      const block = list.closest('.record-block') || list;
      block.insertAdjacentElement('beforebegin', host);
      const drawPoll = (p) => {
        const max = Math.max(1, p.total);
        return `<div class="rpx-poll" data-poll="${esc(p.id)}"><div class="rpx-poll-q"><b>${esc(p.question)}</b><small>${esc(p.byName)} · ${p.closed ? 'fermé' : `clôture le ${esc(fmtDateTime(p.closesAt))}`} · ${p.total} vote${p.total > 1 ? 's' : ''}</small></div>
          ${p.options.map((o, i) => `<button type="button" class="rpx-poll-opt${p.myVote === i ? ' mine' : ''}" data-opt="${i}"${p.closed ? ' disabled' : ''}><span class="rpx-poll-bar" style="width:${Math.round((p.counts[i] / max) * 100)}%"></span><span class="rpx-poll-l">${esc(o)}</span><span class="rpx-poll-n">${p.counts[i]}</span></button>`).join('')}
          ${polls.canCreate && !p.closed ? '<button type="button" class="rpx-mini" data-close>Fermer le sondage</button>' : ''}</div>`;
      };
      const pl = $('.rpx-poll-list', host);
      const bind = () => {
        $$('.rpx-poll', pl).forEach((el) => {
          $$('[data-opt]', el).forEach((b) => b.addEventListener('click', async () => {
            try { const out = await api(`/api/rp/x/polls/${encodeURIComponent(el.dataset.poll)}/vote`, { method: 'POST', body: { option: Number(b.dataset.opt) } }); const i = polls.polls.findIndex((p) => p.id === out.poll.id); polls.polls[i] = out.poll; el.outerHTML = drawPoll(out.poll); bind(); } catch (err) { toast(errText(err), 'error'); }
          }));
          $('[data-close]', el)?.addEventListener('click', async () => { await api(`/api/rp/x/polls/${encodeURIComponent(el.dataset.poll)}/close`, { method: 'POST' }).catch((e) => toast(errText(e), 'error')); reloadTab(); });
        });
      };
      pl.innerHTML = polls.polls.length ? polls.polls.map(drawPoll).join('') : '<div class="empty-row">Aucun sondage en cours.</div>';
      bind();
      $('[data-new-poll]', host)?.addEventListener('click', () => dialog({
        title: 'Nouveau sondage',
        body: `<label class="rpx-lbl" for="rpx-pq">Question</label><input class="rpx-in" id="rpx-pq" maxlength="200">
          <label class="rpx-lbl" for="rpx-po">Réponses (une par ligne, 2 à 6)</label><textarea class="rpx-in" id="rpx-po" rows="4">Oui\nNon</textarea>
          <label class="rpx-lbl" for="rpx-pd">Durée</label><select class="rpx-in" id="rpx-pd"><option value="1">1 jour</option><option value="3" selected>3 jours</option><option value="7">7 jours</option></select>`,
        actions: [{ label: 'Annuler', ghost: true }, {
          label: 'Publier',
          run: async (back) => {
            await api('/api/rp/x/polls', { method: 'POST', body: { deptId, question: $('#rpx-pq', back).value, options: $('#rpx-po', back).value.split('\n'), days: $('#rpx-pd', back).value } });
            toast('Sondage publié.', 'success');
            reloadTab();
          },
        }],
      }));
    }
  }

  // ---------------------------------------------------------------
  // 25 · Fiche agent depuis les effectifs, 41 · dossier de promotion
  // ---------------------------------------------------------------
  function effectifs(main) {
    if (S.tab !== 'effectifs' || !isS15Dept(S.dept)) return;
    const table = $('.record-block table', main);
    if (!once(table, 'rpxAgents')) return;
    $$('tbody tr', table).forEach((tr) => {
      const cell = tr.cells[0];
      const name = cell?.childNodes[0]?.textContent.trim();
      if (!name || name === '-') return;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'rpx-agent-btn'; b.textContent = name;
      cell.replaceChild(b, cell.childNodes[0]);
      b.addEventListener('click', () => agentFile(S.dept, name));
    });
  }
  async function agentFile(deptId, name) {
    let d;
    try { d = await api(`/api/rp/x/agent?dept=${encodeURIComponent(deptId)}&name=${encodeURIComponent(name)}`); } catch (e) { toast(errText(e), 'error'); return; }
    const a = d.agent;
    const career = d.career.map((c) => `<div class="rpx-tl"><span>${esc(fmtDate(c.createdAt))}</span><b>${esc(c.action || c.type || 'Carrière')}</b><small>${esc([c.fromRank && `${c.fromRank} → ${c.toRank || ''}`, c.note || c.reason].filter(Boolean).join(' · '))}</small></div>`).join('');
    const divs = d.divisions.map((x) => `<div class="rpx-tl"><span>${esc(fmtDate(x.changedAt))}</span><b>Mutation</b><small>${esc(x.oldDivision || 'aucune')} → ${esc(x.newDivision || 'aucune')}</small></div>`).join('');
    const reports = d.reports.map((r) => `<div class="rpx-tl"><span>${esc(fmtDate(r.createdAt))}</span><b>${esc(r.label)}</b><small>${esc(r.title)}</small></div>`).join('');
    const html = `<div class="rpx-agent">
        <div class="rpx-agent-id"><div class="rpx-avatar">${esc((String(a.name || '?').split(/[^A-Za-zÀ-ÿ]+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2) || '?').toUpperCase())}</div><div><b>${esc(a.name)}</b><small>${esc(a.rank || '-')}${a.division ? ` · ${esc(a.division)}` : ''} · ${esc(a.status)}</small></div></div>
        <div class="rpx-kpis">
          <div><b>${d.reportCount}</b><small>Rapports</small></div>
          ${d.serviceHours30 !== null ? `<div><b>${d.serviceHours30} h</b><small>Service (30 j)</small></div>` : ''}
          ${d.accreditation !== null ? `<div><b>${d.accreditation}</b><small>Accréditation</small></div>` : ''}
          <div><b>${d.career.length}</b><small>Évènements</small></div>
        </div>
        <h4>Carrière</h4>${career || '<div class="rpx-empty">Aucun évènement de carrière.</div>'}
        ${divs ? `<h4>Divisions</h4>${divs}` : ''}
        <h4>Derniers rapports</h4>${reports || '<div class="rpx-empty">Aucun rapport.</div>'}
      </div>`;
    dialog({
      title: `Fiche agent · ${a.name}`, wide: true, body: html,
      actions: [{ label: 'Imprimer le dossier de promotion', ghost: true, run: () => { printDoc({ title: `Dossier de promotion · ${a.name}`, kicker: deptName(deptId), ref: `PROMO/${String(a.username || a.name).toUpperCase().slice(0, 12)}`, meta: `${a.rank || '-'}${a.division ? ` · ${a.division}` : ''}`, html: `${html}<div class="rpx-pr-sign"><div>Avis du supérieur direct</div><div>Décision de la direction</div></div>` }); return true; } }, { label: 'Fermer' }],
    });
  }

  // ---------------------------------------------------------------
  // Sécurité : 24 code d'alerte, 21 effectifs en service, 26 classement,
  // 22/23 cellules ZC, 27 tickets
  // ---------------------------------------------------------------
  const ALERT_CSS = { VERT: 'vert', JAUNE: 'jaune', ORANGE: 'orange', ROUGE: 'rouge', MAUVE: 'mauve', NOIR: 'noir' };
  async function alertBanner() {
    if (S.dept !== DEPTS.SEC || !isS15Dept(S.dept)) return;
    const tabs = $('.terminal-tabs');
    if (!tabs) return;
    const data = await api('/api/rp/x/security/alert').catch(() => null);
    $('#rpx-alert')?.remove();
    if (!data || S.dept !== DEPTS.SEC) return;
    const a = data.alert;
    const bar = document.createElement('div');
    bar.id = 'rpx-alert';
    bar.className = `rpx-alert ${a ? ALERT_CSS[a.code] : 'vert'}`;
    bar.innerHTML = `<span class="rpx-alert-code">CODE ${esc(a ? a.code : 'VERT')}</span><span class="rpx-alert-txt">${a ? `${esc(data.codes[a.code]?.label || '')}${a.note ? ` · ${esc(a.note)}` : ''} · déclaré par ${esc(a.byName)} ${esc(relTime(a.at))}` : 'Situation normale'}</span>${data.canDeclare ? '<button type="button" class="rpx-mini">Changer le code</button>' : ''}`;
    tabs.insertAdjacentElement('beforebegin', bar);
    $('button', bar)?.addEventListener('click', () => dialog({
      title: 'Déclarer un code d\'alerte',
      body: `<div class="rpx-codes">${Object.entries(data.codes).map(([k, v]) => `<label class="rpx-code ${ALERT_CSS[k]}"><input type="radio" name="rpx-code" value="${k}"${(a ? a.code : 'VERT') === k ? ' checked' : ''}><b>${k}</b><small>${esc(v.label)}</small></label>`).join('')}</div>
        <label class="rpx-lbl" for="rpx-code-n">Consigne (facultatif)</label><input class="rpx-in" id="rpx-code-n" maxlength="300" placeholder="Ex. : SCP-173 hors confinement, secteur B">
        <p class="rpx-p">Le code est publié dans le salon d'alerte Discord.</p>`,
      actions: [{ label: 'Annuler', ghost: true }, {
        label: 'Déclarer',
        danger: true,
        run: async (back) => {
          const code = $('input[name="rpx-code"]:checked', back)?.value;
          await api('/api/rp/x/security/alert', { method: 'POST', body: { code, note: $('#rpx-code-n', back).value } });
          toast(`Code ${code} déclaré.`, 'success');
          alertBanner();
        },
      }],
    }));
  }
  async function securityService(main) {
    if (S.tab !== 'sec-service' || $('.rpx-staff, .rpx-board', main) || !once(main, 'rpxStaffBusy')) return;
    setTimeout(() => { delete main.dataset.rpxStaffBusy; }, 3000);
    const [staff, board] = await Promise.all([api('/api/rp/x/security/staffing').catch(() => null), api('/api/rp/x/security/leaderboard?days=7').catch(() => null)]);
    if (!main.isConnected) return;
    const top = main.firstElementChild;
    if (staff) {
      const byDiv = {};
      staff.onDuty.forEach((s) => { const k = s.division || 'Sans division'; (byDiv[k] = byDiv[k] || []).push(s); });
      const p = panel('rpx-staff', `<div class="record-block-head"><h2>Effectifs en service</h2><span class="count">${staff.onDuty.length} / ${staff.total}</span></div>
        <div class="rpx-staff-grid">${Object.entries(byDiv).map(([k, list]) => `<div class="rpx-staff-cell"><b>${esc(k)}</b><span>${list.length}</span><small>${list.map((s) => esc(s.name)).join(', ')}</small></div>`).join('') || '<div class="empty-row">Personne en service.</div>'}</div>
        ${staff.onDuty.length && !staff.onDuty.some((s) => (s.level || 0) >= 3) ? '<div class="rpx-band warn">Aucun officier en service : pas de hiérarchie sur le terrain.</div>' : ''}`);
      top.insertAdjacentElement('beforebegin', p);
    }
    if (staff?.canForce) forceButtons(main);
    if (board) {
      const max = Math.max(1, ...board.rows.map((r) => r.hours));
      const p = panel('rpx-board', `<div class="record-block-head"><h2>Heures de service · 7 jours</h2><span class="count">${board.rows.length}</span><div class="rpx-seg small">${[7, 30].map((d) => `<button type="button" data-days="${d}" class="${d === 7 ? 'on' : ''}">${d} j</button>`).join('')}</div></div><div class="rpx-board-list"></div>`);
      const draw = (rows) => { $('.rpx-board-list', p).innerHTML = rows.length ? rows.slice(0, 15).map((r, i) => `<div class="rpx-bar-row"><span class="rpx-rank">${i + 1}</span><span class="rpx-bar-name">${esc(r.name)}</span><span class="rpx-bar"><i style="width:${(r.hours / Math.max(1, rows[0].hours)) * 100}%"></i></span><b>${r.hours} h</b></div>`).join('') : '<div class="empty-row">Aucune heure enregistrée.</div>'; };
      draw(board.rows);
      void max;
      $$('[data-days]', p).forEach((b) => b.addEventListener('click', async () => {
        $$('[data-days]', p).forEach((x) => x.classList.toggle('on', x === b));
        const out = await api(`/api/rp/x/security/leaderboard?days=${b.dataset.days}`).catch(() => null);
        if (out) { $('h2', p).textContent = `Heures de service · ${out.days} jours`; draw(out.rows); }
      }));
      main.appendChild(p);
    }
  }
  // Mise hors service forcée (officiers et direction).
  function forceButtons(main) {
    const block = blockByTitle(main, /^Actuellement en service/);
    const table = block && $('table', block);
    if (!table || !once(table, 'rpxForce')) return;
    $('thead tr', table)?.insertAdjacentHTML('beforeend', '<th></th>');
    $$('tbody tr', table).forEach((tr) => {
      const name = tr.cells[0]?.textContent.trim();
      const td = document.createElement('td');
      td.style.textAlign = 'right';
      if (name && name !== myName()) {
        td.innerHTML = '<button type="button" class="btn danger small">Mettre hors service</button>';
        $('button', td).addEventListener('click', () => dialog({
          title: `Mettre hors service · ${name}`,
          body: `<p class="rpx-p">Termine le service de <b>${esc(name)}</b> à sa place (oubli, déconnexion, sanction). L'historique indiquera que la fin a été forcée et par qui, et l'agent est prévenu par message privé.</p>
            <label class="rpx-lbl" for="rpx-force-r">Motif</label><input class="rpx-in" id="rpx-force-r" maxlength="300" placeholder="Ex. : déconnecté sans finir son service">`,
          actions: [{ label: 'Annuler', ghost: true }, {
            label: 'Mettre hors service', danger: true,
            run: async (back) => {
              await api('/api/rp/x/security/service/force', { method: 'POST', body: { name, reason: $('#rpx-force-r', back).value } });
              toast(`${name} est hors service.`, 'success');
              reloadTab();
            },
          }],
        }));
      }
      tr.appendChild(td);
    });
  }
  let cellTimer = null;
  async function securityCells(main) {
    if (S.tab !== 'sec-zc' || $('.rpx-cells', main) || !once(main, 'rpxCellsBusy')) return;
    setTimeout(() => { delete main.dataset.rpxCellsBusy; }, 3000);
    const data = await api('/api/rp/x/security/cells').catch(() => null);
    if (!data || !main.isConnected) return;
    const busy = Object.fromEntries(data.cells.map((c) => [String(c.cell), c]));
    const [m1, m2] = data.steps || [5, 10];
    const rule = `1re fois ${m1} min · récidive ${m2} min · ensuite en attente d'un gradé (sur ${data.windowHours || 24} h)`;
    const cellUrl = (c) => `/api/rp/x/security/cells/${encodeURIComponent(c.id)}`;
    const p = panel('rpx-cells', `<div class="record-block-head"><h2>Isolement</h2><span class="count">${data.cells.length} / ${data.cellCount} occupées</span><span class="rpx-cell-rule">${esc(rule)}</span></div>
      <div class="rpx-cell-grid">${Array.from({ length: data.cellCount }, (_, i) => {
        const id = String(i + 1); const c = busy[id];
        if (!c) return `<button type="button" class="rpx-cell" data-cell="${id}"${data.canManage ? '' : ' disabled'}><span class="rpx-cell-n">Isolement ${id}</span><small>Libre</small></button>`;
        return `<button type="button" class="rpx-cell busy${c.waitingOfficer ? ' wait' : ''}" data-cell="${id}" data-id="${esc(c.id)}"><span class="rpx-cell-n">Isolement ${id}${c.offense > 1 ? ` · ${c.offense}e fois` : ''}</span><b>${esc(c.detainee)}</b>${c.waitingOfficer ? '<span class="rpx-cd-wait">En attente d\'un gradé</span>' : `<span class="rpx-cd" data-end="${c.endAt}"></span>`}</button>`;
      }).join('')}</div>
      ${data.history.length ? `<details class="rpx-hist"><summary>Dernières libérations (${data.history.length})</summary>${data.history.map((h) => `<div class="rpx-row"><span><b>Isolement ${esc(h.cell)} · ${esc(h.detainee)}</b><small>${h.offense ? `${h.offense === 1 ? '1re' : `${h.offense}e`} fois · ` : ''}${esc(h.reason || '')} · libéré ${esc(relTime(h.releasedAt))} par ${esc(h.releasedBy || '-')}</small></span></div>`).join('')}</details>` : ''}`);
    main.firstElementChild.insertAdjacentElement('beforebegin', p);
    const tick = () => {
      if (!p.isConnected) { clearInterval(cellTimer); return; }
      $$('.rpx-cd', p).forEach((el) => {
        const left = Number(el.dataset.end) - Date.now();
        const m = Math.floor(Math.abs(left) / 60000); const s = Math.floor((Math.abs(left) % 60000) / 1000);
        el.textContent = left > 0 ? `${m}:${String(s).padStart(2, '0')}` : `Peine finie +${m} min`;
        el.closest('.rpx-cell').classList.toggle('over', left <= 0);
      });
    };
    clearInterval(cellTimer); tick(); cellTimer = setInterval(tick, 1000);
    const decide = (c) => dialog({
      title: `Décision · ${c.detainee}`,
      body: `<p class="rpx-p">${c.waitingOfficer ? `${c.offense}e isolement en 24 h : à toi de fixer la durée.` : 'Remplace la durée restante.'}</p><label class="rpx-lbl" for="rpx-dec-m">Durée à partir de maintenant (minutes)</label><input class="rpx-in" id="rpx-dec-m" type="number" min="1" max="1440" value="${m2 * 2}">`,
      actions: [{ label: 'Annuler', ghost: true }, { label: 'Fixer la durée', run: async (back) => { await api(cellUrl(c), { method: 'PATCH', body: { setMinutes: $('#rpx-dec-m', back).value } }); toast('Durée fixée.', 'success'); reloadTab(); } }],
    });
    $$('.rpx-cell', p).forEach((b) => b.addEventListener('click', () => {
      const c = busy[b.dataset.cell];
      if (!c) {
        return dialog({
          title: `Isoler · cellule ${b.dataset.cell}`,
          body: `<label class="rpx-lbl" for="rpx-cd-n">Détenu</label><input class="rpx-in" id="rpx-cd-n" maxlength="80" placeholder="Nom RP ou matricule">
            <label class="rpx-lbl" for="rpx-cd-r">Motif</label><input class="rpx-in" id="rpx-cd-r" maxlength="300">
            <div class="rpx-iso-prev" id="rpx-iso-prev">Durée : ${m1} min (1re fois). ${esc(rule)}.</div>`,
          actions: [{ label: 'Annuler', ghost: true }, {
            label: 'Isoler',
            run: async (back) => {
              const out = await api('/api/rp/x/security/cells', { method: 'POST', body: { cell: b.dataset.cell, detainee: $('#rpx-cd-n', back).value, reason: $('#rpx-cd-r', back).value } });
              toast(out.waitingOfficer ? `${out.offense}e fois : en attente d'un gradé.` : `Isolé pour ${out.minutes} min${out.offense > 1 ? ' (récidive)' : ''}.`, out.waitingOfficer ? undefined : 'success');
              reloadTab();
            },
          }],
          onMount: (back) => {
            const input = $('#rpx-cd-n', back); const prev = $('#rpx-iso-prev', back);
            let t = null;
            input.addEventListener('input', () => {
              clearTimeout(t);
              t = setTimeout(async () => {
                const name = input.value.trim();
                const r = name ? await api(`/api/rp/x/security/cells/priors?name=${encodeURIComponent(name)}`).catch(() => null) : null;
                if (!r || !prev.isConnected) return;
                prev.classList.toggle('warn', r.priors > 0);
                prev.textContent = r.minutes ? `Durée : ${r.minutes} min (${r.priors ? `récidive, ${r.priors + 1}e fois en 24 h` : '1re fois'}).` : `${r.priors + 1}e fois en 24 h : pas de minuteur, en attente d'un gradé.`;
              }, 300);
            });
            input.focus();
          },
        });
      }
      const actions = [];
      if (data.canDecide) actions.push({ label: c.waitingOfficer ? 'Fixer la durée' : 'Changer la durée', ghost: !c.waitingOfficer, run: async () => { setTimeout(() => decide(c), 0); return true; } });
      if (data.canDecide && !c.waitingOfficer) actions.push({ label: '+5 min', ghost: true, run: async () => { await api(cellUrl(c), { method: 'PATCH', body: { addMinutes: 5 } }); reloadTab(); } });
      if (data.canManage && (!c.waitingOfficer || data.canDecide)) actions.push({ label: 'Libérer', danger: true, run: async () => { await api(cellUrl(c), { method: 'PATCH', body: { release: true } }); toast('Détenu libéré.', 'success'); reloadTab(); } });
      if (!actions.length) actions.push({ label: 'Fermer' });
      return dialog({
        title: `Isolement ${c.cell} · ${c.detainee}`,
        body: `<div class="rpx-rows"><div class="rpx-row"><span>Motif</span><b>${esc(c.reason || '-')}</b></div><div class="rpx-row"><span>Passage</span><b>${c.offense ? `${c.offense === 1 ? '1re' : `${c.offense}e`} fois en 24 h` : '-'}</b></div><div class="rpx-row"><span>Entrée</span><b>${esc(fmtDateTime(c.startAt))} par ${esc(c.byName)}</b></div><div class="rpx-row"><span>Fin</span><b>${c.waitingOfficer ? 'En attente d\'un gradé' : esc(fmtDateTime(c.endAt))}${c.decidedBy ? ` · décidé par ${esc(c.decidedBy)}` : ''}</b></div></div>
          ${c.waitingOfficer && !data.canDecide ? '<p class="rpx-p rpx-rep-note">Seul un gradé (niveau 3 et plus) ou la direction peut fixer la durée ou libérer.</p>' : ''}`,
        actions,
      });
    }));
  }
  const PRIOS = [['basse', 'Basse'], ['normale', 'Normale'], ['haute', 'Haute'], ['critique', 'Critique']];
  const WF = [['ouvert', 'Ouvert'], ['pris', 'Pris en charge'], ['ferme', 'Fermé']];
  async function securityTickets(main) {
    const kind = S.tab === 'sec-eit' ? 'eit' : S.tab === 'sec-reinforcement' ? 'reinforcement' : null;
    if (!kind) return;
    const cards = $$('.post-card[data-ticket-id]', main).filter((c) => once(c, 'rpxTicket'));
    if (!cards.length) return;
    const data = await api(kind === 'eit' ? '/api/rp/security/eit' : '/api/rp/security/reinforcement').catch(() => null);
    const byId = Object.fromEntries((data?.requests || []).map((r) => [r.id, r]));
    cards.forEach((card) => {
      const r = byId[card.dataset.ticketId] || {};
      const wf = r.workflow || (r.status === 'handled' ? 'ferme' : 'ouvert');
      const box = document.createElement('div');
      box.className = 'rpx-ticket';
      box.innerHTML = `<div class="rpx-ticket-ctl">
          <label><span class="rpx-sr">Priorité</span><select data-k="priority">${PRIOS.map(([k, l]) => `<option value="${k}"${(r.priority || 'normale') === k ? ' selected' : ''}>Priorité ${l}</option>`).join('')}</select></label>
          <label><span class="rpx-sr">Statut</span><select data-k="status">${WF.map(([k, l]) => `<option value="${k}"${wf === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
          ${r.assignee ? `<span class="rpx-tag">Assigné · ${esc(r.assignee)}</span>` : ''}<button type="button" class="rpx-mini" data-me>Me l'attribuer</button>
          <button type="button" class="rpx-mini" data-thread>Fil (${(r.replies || []).length})</button></div>
        <div class="rpx-thread" hidden>${(r.replies || []).map((x) => `<div class="rpx-msg"><b>${esc(x.name)}</b><small>${esc(fmtDateTime(x.at))}</small><div class="rpx-thread-text">${esc(x.text)}</div></div>`).join('')}
          <form class="rpx-reply"><label class="rpx-sr" for="rpx-r-${esc(card.dataset.ticketId)}">Réponse</label><input class="rpx-in" id="rpx-r-${esc(card.dataset.ticketId)}" maxlength="1000" placeholder="Répondre dans le fil…"><button class="btn small" type="submit">Envoyer</button></form></div>`;
      card.dataset.prio = r.priority || 'normale';
      card.appendChild(box);
      const patch = async (body) => { try { await api(`/api/rp/x/tickets/${kind}/${encodeURIComponent(card.dataset.ticketId)}`, { method: 'PATCH', body }); toast('Ticket mis à jour.', 'success'); reloadTab(); } catch (e) { toast(errText(e), 'error'); } };
      $$('select', box).forEach((s) => s.addEventListener('change', () => patch({ [s.dataset.k]: s.value })));
      $('[data-me]', box).addEventListener('click', () => patch({ assignee: 'me', status: wf === 'ouvert' ? 'pris' : undefined }));
      $('[data-thread]', box).addEventListener('click', () => { $('.rpx-thread', box).hidden = !$('.rpx-thread', box).hidden; });
      $('.rpx-reply', box).addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = $('input', e.target);
        if (!input.value.trim()) return;
        try { await api(`/api/rp/x/tickets/${kind}/${encodeURIComponent(card.dataset.ticketId)}/replies`, { method: 'POST', body: { text: input.value } }); reloadTab(); } catch (err) { toast(errText(err), 'error'); }
      });
    });
  }

  // ---------------------------------------------------------------
  // Médical : 30 alertes du dossier, 29 chronologie, 34 certificat,
  // 32 planning PPA, 33 statistiques, 31 modèles d'ordonnance
  // ---------------------------------------------------------------
  async function medicalRecord(main) {
    if (S.tab !== 'med-records') return;
    const art = $('.wiki-article', main);
    const title = art && $('.wiki-article-title', art);
    if (!title || !$('.stat-grid', art) || art.dataset.rpxMed === title.textContent) return;
    art.dataset.rpxMed = title.textContent;
    const name = title.textContent.trim();
    const allergyRow = $$('.access-row', art).find((r) => /allergies/i.test(r.firstElementChild?.textContent || ''));
    const allergies = allergyRow?.lastElementChild?.textContent.trim();
    const [al, notes, ppa, deaths, classeE] = await Promise.all([
      api(`/api/rp/x/medical/alerts/${encodeURIComponent(name)}`).catch(() => null),
      api(`/api/rp/medical-ops/records/${encodeURIComponent(name)}/notes`).catch(() => null),
      api('/api/rp/medical-ops/ppa').catch(() => null),
      api('/api/rp/medical-ops/deaths').catch(() => null),
      api('/api/rp/medical-ops/classe-e').catch(() => null),
    ]);
    if (!art.isConnected) return;
    const a = al?.alerts || {};
    const warn = [allergies && allergies !== '-' ? `Allergies : ${allergies}` : '', a.allergies ? `Allergies : ${a.allergies}` : '', a.contraindications ? `Contre-indications : ${a.contraindications}` : ''].filter(Boolean);
    const band = document.createElement('div');
    band.className = `rpx-band ${warn.length ? 'bad' : 'info'} rpx-med-alert`;
    band.innerHTML = `<span>${warn.length ? esc([...new Set(warn)].join(' · ')) : 'Aucune allergie ni contre-indication signalée.'}</span><button type="button" class="rpx-mini">Modifier les alertes</button><button type="button" class="rpx-mini" data-cert>Certificat d'aptitude</button>`;
    title.insertAdjacentElement('afterend', band);
    $('button', band).addEventListener('click', () => dialog({
      title: `Alertes médicales · ${name}`,
      body: `<label class="rpx-lbl" for="rpx-al-a">Allergies</label><input class="rpx-in" id="rpx-al-a" maxlength="300" value="${esc(a.allergies || '')}">
        <label class="rpx-lbl" for="rpx-al-c">Contre-indications</label><input class="rpx-in" id="rpx-al-c" maxlength="300" value="${esc(a.contraindications || '')}">`,
      actions: [{ label: 'Annuler', ghost: true }, { label: 'Enregistrer', run: async (back) => { await api(`/api/rp/x/medical/alerts/${encodeURIComponent(name)}`, { method: 'PUT', body: { allergies: $('#rpx-al-a', back).value, contraindications: $('#rpx-al-c', back).value } }); toast('Alertes enregistrées.', 'success'); art.dataset.rpxMed = ''; medicalRecord(main); } }],
    }));
    const same = (n) => fold(n) === fold(name);
    const events = []
      .concat((notes?.notes || []).map((n) => ({ at: n.createdAt, kind: 'Note', text: n.content, by: n.authorCharacterName })))
      .concat((ppa?.exams || []).filter((e) => same(e.targetCharacterName)).map((e) => ({ at: e.createdAt, kind: 'Examen PPA', text: `${e.result || ''} ${e.status === 'validated' ? '(validé)' : '(en attente)'}`, by: e.examinerCharacterName })))
      .concat((classeE?.files || []).filter((f) => same(f.characterName)).map((f) => ({ at: f.createdAt, kind: 'Classe-E', text: f.anomalyInvolved || '', by: f.authorCharacterName })))
      .concat((deaths?.deaths || []).filter((d) => same(d.characterName)).map((d) => ({ at: d.createdAt, kind: 'Décès', text: d.causeOfDeath || '', by: d.authorCharacterName })))
      .sort((x, y) => (y.at || 0) - (x.at || 0));
    const tl = document.createElement('div');
    tl.className = 'rpx-med-tl';
    tl.innerHTML = `<div class="side-panel-title" style="margin-top:20px;">Chronologie</div>${events.length ? events.slice(0, 30).map((e) => `<div class="rpx-tl k-${esc(fold(e.kind).replace(/[^a-z]/g, ''))}"><span>${esc(fmtDate(e.at))}</span><b>${esc(e.kind)}</b><small>${esc(String(e.text || '').slice(0, 140))}${e.by ? ` · ${esc(e.by)}` : ''}</small></div>`).join('') : '<div class="rpx-empty">Aucun évènement.</div>'}`;
    (($('.stat-grid', art)?.nextElementSibling) || art).insertAdjacentElement('afterend', tl);
    $('[data-cert]', band).addEventListener('click', () => {
      const lastPpa = (ppa?.exams || []).filter((e) => same(e.targetCharacterName) && e.status === 'validated').sort((x, y) => (y.validatedAt || y.createdAt) - (x.validatedAt || x.createdAt))[0];
      const rows = $$('.access-row', art).map((r) => `<tr><td>${esc(r.firstElementChild.textContent)}</td><td>${esc(r.lastElementChild.textContent)}</td></tr>`).join('');
      printDoc({
        title: `Certificat d'aptitude · ${name}`, kicker: 'Département médical', ref: `CERT/${fold(name).replace(/[^a-z0-9]/g, '').toUpperCase().slice(0, 10)}`, accred: 'Médical',
        meta: lastPpa ? `Dernier examen PPA validé le ${fmtDate(lastPpa.validatedAt || lastPpa.createdAt)}` : 'Aucun examen PPA validé',
        html: `<table>${rows}</table><p>Le département médical certifie que <b>${esc(name)}</b> a été examiné(e) et déclaré(e) <b>${lastPpa ? 'apte' : 'à réévaluer'}</b> au service${warn.length ? `, sous réserve : ${esc(warn.join(' · '))}` : ''}.</p><p>Certificat valable 30 jours à compter de sa date d'émission.</p><div class="rpx-pr-sign"><div>Médecin examinateur</div><div>Cachet du département</div></div>`,
      });
    });
  }
  async function medicalPpa(main) {
    const block = blockByTitle(main, /Examens PPA, en attente/);
    if (!once(block, 'rpxPlan')) return;
    const data = await api('/api/rp/x/medical/ppa-plan').catch(() => null);
    if (!data || !block.isConnected) return;
    const p = panel('rpx-ppa', `<div class="record-block-head"><h2>Planning des aptitudes</h2><span class="count">${data.plan.filter((x) => x.overdue).length} à refaire</span></div>
      <p class="rpx-p">Une aptitude PPA est valable ${data.validDays} jours.</p>
      ${data.plan.length ? `<table class="rpx-table"><thead><tr><th>Agent</th><th>Dernier examen</th><th>À refaire avant</th><th>État</th></tr></thead><tbody>${data.plan.map((x) => `<tr class="${x.overdue ? 'bad' : x.dueAt - Date.now() < 7 * 86400000 ? 'warn' : ''}"><td>${esc(x.name)}</td><td>${esc(fmtDate(x.lastAt))}</td><td>${esc(fmtDate(x.dueAt))}</td><td>${x.pending ? 'Examen en attente' : x.overdue ? 'Expirée' : x.dueAt - Date.now() < 7 * 86400000 ? 'Bientôt' : 'Valide'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty-row">Aucun examen validé pour l\'instant.</div>'}`);
    block.insertAdjacentElement('beforebegin', p);
  }
  async function medicalStats(main) {
    if (S.tab !== 'med-deaths') return;
    const block = blockByTitle(main, /Actes de décès/);
    if (!once(block, 'rpxStats')) return;
    const [deaths, classeE, ppa] = await Promise.all([api('/api/rp/medical-ops/deaths').catch(() => null), api('/api/rp/medical-ops/classe-e').catch(() => null), api('/api/rp/medical-ops/ppa').catch(() => null)]);
    if (!block.isConnected) return;
    const since = Date.now() - 30 * 86400000;
    const d30 = (deaths?.deaths || []).filter((d) => (d.createdAt || 0) > since);
    const causes = {};
    d30.forEach((d) => { const k = (d.causeOfDeath || 'Non précisée').trim().slice(0, 40); causes[k] = (causes[k] || 0) + 1; });
    const top = Object.entries(causes).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const max = Math.max(1, ...top.map((t) => t[1]));
    const p = panel('rpx-medstats', `<div class="record-block-head"><h2>Statistiques · 30 jours</h2></div>
      <div class="rpx-kpis"><div><b>${d30.length}</b><small>Décès</small></div><div><b>${(classeE?.files || []).filter((f) => (f.createdAt || 0) > since).length}</b><small>Classe-E</small></div><div><b>${(ppa?.exams || []).filter((e) => (e.createdAt || 0) > since).length}</b><small>Examens PPA</small></div></div>
      <h4>Causes de décès</h4>${top.length ? top.map(([k, n]) => `<div class="rpx-bar-row"><span class="rpx-bar-name">${esc(k)}</span><span class="rpx-bar"><i style="width:${(n / max) * 100}%"></i></span><b>${n}</b></div>`).join('') : '<div class="rpx-empty">Aucun décès ces 30 derniers jours.</div>'}`);
    block.insertAdjacentElement('beforebegin', p);
  }

  // ---------------------------------------------------------------
  // Science : 36 demandes d'expérience, 35 vue par anomalie, 37 galerie
  // ---------------------------------------------------------------
  const RISK_L = Object.fromEntries(RISKS);
  async function scienceRequests(main) {
    if (S.tab !== 'sci-experience') return;
    const block = blockByTitle(main, /Rapports d'Expérience/);
    if (!once(block, 'rpxReq')) return;
    const data = await api('/api/rp/x/science/requests').catch(() => null);
    if (!data || !block.isConnected) return;
    const ST = { pending: 'En attente', approved: 'Validée', rejected: 'Refusée', done: 'Test réalisé' };
    const p = panel('rpx-sci-req', `<div class="record-block-head"><h2>Demandes d'expérience</h2><span class="count">${data.requests.filter((r) => r.status === 'pending').length} en attente</span><button type="button" class="rpx-mini" data-new>+ Nouvelle demande</button></div>
      ${data.requests.length ? data.requests.slice(0, 20).map((r) => `<div class="post-card rpx-req ${esc(r.status)}" data-req="${esc(r.id)}"><div class="post-card-head"><span class="post-card-title">${esc(r.anomaly)}</span><span class="rpx-tag st-${esc(r.status)}">${ST[r.status] || r.status}</span></div>
        <div class="post-card-meta">${esc(r.byName)} · ${esc(fmtDateTime(r.createdAt))}${r.date ? ` · prévue ${esc(r.date)}` : ''} · <span class="rpx-risk ${esc(r.risk)}">Risque ${esc(RISK_L[r.risk] || r.risk)}</span>${r.staff ? ` · ${esc(r.staff)}` : ''}</div>
        <div class="post-card-body">${esc(r.protocol)}</div>
        ${r.decidedBy ? `<div class="post-card-meta">${r.status === 'done' ? 'Validée' : ST[r.status]} par ${esc(r.decidedBy)}${r.reason ? ` · ${esc(r.reason)}` : ''}</div>` : ''}${r.summary ? `<div class="post-card-body"><b>Résultat :</b> ${esc(r.summary)}</div><div class="post-card-meta">Test réalisé par ${esc(r.doneBy)} le ${esc(fmtDateTime(r.doneAt))}</div>` : ''}${r.status === 'approved' && (data.canDecide || r.byName === myName()) ? '<div class="sci-card-actions"><button type="button" class="btn small" data-done>Test réalisé</button></div>' : ''}
        ${data.canDecide && r.status === 'pending' ? '<div class="sci-card-actions"><button type="button" class="btn small" data-dec="approve">Valider</button><button type="button" class="btn ghost small" data-dec="reject">Refuser</button></div>' : ''}</div>`).join('') : '<div class="empty-row">Aucune demande.</div>'}`);
    block.insertAdjacentElement('beforebegin', p);
    $('[data-new]', p).addEventListener('click', () => dialog({
      title: 'Demande d\'expérience',
      body: `<div class="rpx-grid3"><div><label class="rpx-lbl" for="rpx-sr-a">Anomalie</label><input class="rpx-in" id="rpx-sr-a" maxlength="60" placeholder="SCP-XXX"></div>
        <div><label class="rpx-lbl" for="rpx-sr-r">Risque estimé</label><select class="rpx-in" id="rpx-sr-r">${RISKS.map(([k, l]) => `<option value="${k}"${k === 'modere' ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
        <div><label class="rpx-lbl" for="rpx-sr-d">Date prévue</label><input class="rpx-in" id="rpx-sr-d" maxlength="40" placeholder="Ex. : samedi 21 h"></div></div>
        <label class="rpx-lbl" for="rpx-sr-s">Personnel demandé</label><input class="rpx-in" id="rpx-sr-s" maxlength="300" placeholder="Ex. : 2 agents DS, 3 Classe-D">
        <label class="rpx-lbl" for="rpx-sr-p">Protocole</label><textarea class="rpx-in" id="rpx-sr-p" rows="6"></textarea>`,
      actions: [{ label: 'Annuler', ghost: true }, { label: 'Envoyer à la direction', run: async (back) => { await api('/api/rp/x/science/requests', { method: 'POST', body: { anomaly: $('#rpx-sr-a', back).value, risk: $('#rpx-sr-r', back).value, date: $('#rpx-sr-d', back).value, staff: $('#rpx-sr-s', back).value, protocol: $('#rpx-sr-p', back).value } }); toast('Demande envoyée à la direction.', 'success'); reloadTab(); } }],
    }));
    $$('[data-done]', p).forEach((b) => b.addEventListener('click', () => {
      const id = b.closest('[data-req]').dataset.req;
      dialog({ title: 'Résultat du test', body: '<label class="rpx-lbl" for="rpx-sr-res">Ce qui s\'est passé</label><textarea class="rpx-in" id="rpx-sr-res" rows="6" maxlength="3000"></textarea>', actions: [{ label: 'Annuler', ghost: true }, { label: 'Enregistrer', run: async (back) => { const summary = $('#rpx-sr-res', back).value.trim(); if (!summary) { toast('Écris le résultat du test.', 'error'); return false; } await api(`/api/rp/x/life/tests/${encodeURIComponent(id)}`, { method: 'PATCH', body: { summary } }); toast('Résultat enregistré.', 'success'); reloadTab(); return true; } }] });
    }));
    $$('[data-dec]', p).forEach((b) => b.addEventListener('click', () => {
      const id = b.closest('[data-req]').dataset.req;
      dialog({
        title: b.dataset.dec === 'approve' ? 'Valider la demande' : 'Refuser la demande',
        body: '<label class="rpx-lbl" for="rpx-sr-why">Motif (envoyé au demandeur)</label><input class="rpx-in" id="rpx-sr-why" maxlength="300">',
        actions: [{ label: 'Annuler', ghost: true }, { label: 'Confirmer', run: async (back) => { await api(`/api/rp/x/science/requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: { decision: b.dataset.dec, reason: $('#rpx-sr-why', back).value } }); toast('Décision envoyée.', 'success'); reloadTab(); } }],
      });
    }));
  }
  function scienceAnomalies(main) {
    if (S.tab !== 'sci-pcs' && S.tab !== 'sci-experience') return;
    const block = blockByTitle(main, /Rapports (PCS|d'Expérience)/);
    if (!once(block, 'rpxAno')) return;
    const cards = $$('.post-card[data-id]', block);
    const by = {};
    cards.forEach((c) => { const k = ($('.post-card-title', c)?.textContent || '').trim().toUpperCase(); if (k) (by[k] = by[k] || []).push(c); });
    const keys = Object.keys(by).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
    if (keys.length < 2) return;
    const bar = document.createElement('div');
    bar.className = 'rpx-ano';
    bar.innerHTML = `<button type="button" class="on" data-k="">Toutes (${cards.length})</button>${keys.map((k) => `<button type="button" data-k="${esc(k)}">${esc(k)} (${by[k].length})</button>`).join('')}<button type="button" data-gal>Galerie</button>`;
    $('.record-block-head', block).insertAdjacentElement('afterend', bar);
    $$('[data-k]', bar).forEach((b) => b.addEventListener('click', () => {
      $$('button', bar).forEach((x) => x.classList.toggle('on', x === b));
      cards.forEach((c) => { c.hidden = !!b.dataset.k && ($('.post-card-title', c)?.textContent || '').trim().toUpperCase() !== b.dataset.k; });
    }));
    $('[data-gal]', bar).addEventListener('click', () => {
      const imgs = $$('img.rpx-img', block);
      dialog({ title: 'Galerie des rapports', wide: true, body: imgs.length ? `<div class="rpx-gallery">${imgs.map((i) => `<a href="${esc(i.src)}" target="_blank" rel="noopener"><img src="${esc(i.src)}" alt="${esc(i.alt)}" loading="lazy"><span>${esc(($('.post-card-title', i.closest('.post-card'))?.textContent || ''))}</span></a>`).join('')}</div>` : '<p class="rpx-p">Aucune image jointe dans ces rapports. Ajoute-en avec « Joindre une image » dans le formulaire.</p>', actions: [{ label: 'Fermer' }] });
    });
  }

  // ---------------------------------------------------------------
  // Administratif : 39 étapes BJI, 40 casier (recherche, fusion),
  // 42 fiches RH à évaluer
  // ---------------------------------------------------------------
  async function bjiDossiers(main) {
    const block = blockByTitle(main, /^Dossiers BJI/);
    if (!once(block, 'rpxSteps')) return;
    const cards = $$('.post-card[data-id]', block);
    const map = await annotations('admin_bji_dossiers', cards.map((c) => c.dataset.id));
    cards.forEach((card) => {
      const a = map[card.dataset.id] || {};
      const cur = a.step || 'ouverte';
      const idx = STEPS.findIndex((s) => s[0] === cur);
      const box = document.createElement('div');
      box.className = 'rpx-steps';
      box.innerHTML = STEPS.map(([k, l], i) => `<button type="button" class="${i < idx ? 'done' : i === idx ? 'on' : ''}" data-step="${k}" title="${a.steps?.[k] ? `${esc(a.steps[k].by)} · ${esc(fmtDate(a.steps[k].at))}` : 'Passer à cette étape'}"><span>${i + 1}</span>${l}</button>`).join('');
      card.appendChild(box);
      $$('[data-step]', box).forEach((b) => b.addEventListener('click', async () => {
        try { await setAnnot('admin_bji_dossiers', card.dataset.id, { step: b.dataset.step }); block.dataset.rpxSteps = ''; $$('.rpx-steps', block).forEach((x) => x.remove()); bjiDossiers(main); toast('Étape enregistrée.', 'success'); } catch (e) { toast(errText(e), 'error'); }
      }));
    });
  }
  function casier(main) {
    const block = blockByTitle(main, /^Casier judiciaire/);
    if (!once(block, 'rpxCasier')) return;
    const cards = $$('.post-card[data-id]', block);
    const names = [...new Set(cards.map((c) => ($('.post-card-title', c)?.textContent || '').trim()))].sort((a, b) => a.localeCompare(b, 'fr'));
    if (names.length < 2) return;
    const bar = document.createElement('button');
    bar.type = 'button'; bar.className = 'rpx-mini'; bar.dataset.merge = '1'; bar.textContent = 'Fusionner deux fiches';
    $('.record-block-head', block).appendChild(bar);
    bar.addEventListener('click', () => dialog({
      title: 'Fusionner deux fiches du casier',
      body: `<p class="rpx-p">Toutes les entrées du premier nom passent sous le second (doublon, faute de frappe).</p>
        <label class="rpx-lbl" for="rpx-mg-a">Nom à fusionner</label><select class="rpx-in" id="rpx-mg-a">${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select>
        <label class="rpx-lbl" for="rpx-mg-b">Nom à garder</label><select class="rpx-in" id="rpx-mg-b">${names.map((n, i) => `<option${i === 1 ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`,
      actions: [{ label: 'Annuler', ghost: true }, { label: 'Fusionner', danger: true, run: async (back) => { const out = await api('/api/rp/x/admin/casier/merge', { method: 'POST', body: { from: $('#rpx-mg-a', back).value, into: $('#rpx-mg-b', back).value } }); toast(`${out.moved} entrée${out.moved > 1 ? 's' : ''} fusionnée${out.moved > 1 ? 's' : ''}.`, 'success'); reloadTab(); } }],
    }));
  }
  let rhCache = null;
  async function rhRecords(main) {
    const list = $$('.wiki-toc-item[data-name]', main);
    const head = $$('.wiki-toc-head .record-block-head-title', main).find((h) => h.textContent.trim() === 'Personnel');
    if (!head || !list.length || !once(head, 'rpxRh')) return;
    if (!rhCache || Date.now() - rhCache.at > 60000) rhCache = { at: Date.now(), data: await api('/api/rp/admin-ops/rh/records').catch(() => null) };
    const records = rhCache.data?.records || [];
    const old = Date.now() - 30 * 86400000;
    let n = 0;
    list.forEach((btn) => {
      const r = records.find((x) => x.characterName === btn.dataset.name);
      if (r && (r.updatedAt || r.createdAt || 0) < old) { n += 1; btn.insertAdjacentHTML('beforeend', '<span class="rpx-due" title="Fiche non mise à jour depuis 30 jours">À ÉVALUER</span>'); }
    });
    if (n) head.insertAdjacentHTML('afterend', `<span class="rpx-due">${n} à évaluer</span>`);
  }

  // ---------------------------------------------------------------
  // 50 · Compteurs sur le hub (rien à faire sur mes départements)
  // ---------------------------------------------------------------
  let homeAt = 0;
  async function hubCounts() {
    if (Date.now() - homeAt < 60000) return;
    const cards = $$('#main-root .selector-card[data-dept-id]');
    if (!cards.length) return;
    homeAt = Date.now();
    const home = await api('/api/rp/x/home').catch(() => null);
    if (!home) return;
    const by = {};
    (home.tasks || []).forEach((t) => { by[t.deptId] = (by[t.deptId] || 0) + (t.count || 1); });
    cards.forEach((c) => {
      const id = c.dataset.deptId || c.dataset.dept;
      if (by[id] && !$('.rpx-hub-count', c)) c.insertAdjacentHTML('beforeend', `<span class="rpx-hub-count" title="Éléments à traiter">${by[id]}</span>`);
    });
  }

  // ---------------------------------------------------------------
  // Rapports : modifier, retirer, versions (routes /api/rp/x/reports)
  // ---------------------------------------------------------------
  const repId = (card) => card.dataset.id || card.dataset.fileId || card.dataset.examId || '';
  async function reportTools(main) {
    const cards = $$('.post-card[data-col]', main).filter((c) => !c.dataset.rpxRep && repId(c));
    if (!cards.length) return;
    cards.forEach((c) => { c.dataset.rpxRep = '1'; });
    const byCol = {};
    cards.forEach((c) => { (byCol[c.dataset.col] = byCol[c.dataset.col] || []).push(c); });
    await Promise.all(Object.entries(byCol).map(async ([col, list]) => {
      const out = await api(`/api/rp/x/reports/${encodeURIComponent(col)}?ids=${encodeURIComponent(list.map(repId).join(','))}`).catch(() => null);
      if (!out) return;
      list.forEach((card) => {
        const p = out.perms[repId(card)];
        if (!p || !card.isConnected) return;
        const bar = document.createElement('div');
        bar.className = 'rpx-rep-tools';
        bar.innerHTML = `<span class="rpx-rep-meta">${p.editedAt ? `Modifié ${esc(relTime(p.editedAt))}${p.editedBy ? ` par ${esc(p.editedBy)}` : ''}${p.editCount > 1 ? ` · ${p.editCount} modifications` : ''}` : ''}${p.locked ? '<span class="rpx-rep-lock">Figé</span>' : ''}</span>
          ${p.editCount ? '<button type="button" class="rpx-tool" data-a="versions">Versions</button>' : ''}
          ${p.canEdit && !p.locked ? '<button type="button" class="rpx-tool" data-a="edit">Modifier</button>' : ''}
          ${p.canEdit ? '<button type="button" class="rpx-tool rpx-danger" data-a="remove">Retirer</button>' : ''}`;
        if (!bar.querySelector('button') && !p.editedAt && !p.locked) return;
        card.appendChild(bar);
        bar.addEventListener('click', (e) => {
          const a = e.target.closest('button')?.dataset.a;
          const title = $('.post-card-title', card)?.textContent.trim() || out.label;
          if (a === 'edit') editReport(col, repId(card));
          if (a === 'remove') removeReport(col, repId(card), out.label, title);
          if (a === 'versions') showVersions(col, repId(card), { title, content: '' });
        });
      });
    }));
  }
  function fieldHtml([key, label, type, max], val) {
    const id = `rpx-rf-${key}`;
    if (type === 'md') return `<label class="rpx-lbl" for="${id}">${esc(label)}</label><textarea class="rpx-in rpx-rep-ta" id="${id}" data-k="${key}" rows="9" maxlength="${max}">${esc(val)}</textarea><div class="rpx-ta-tools" data-for="${id}"><label class="rpx-tool rpx-file">Joindre une image<input type="file" accept="image/png,image/jpeg,image/webp" hidden></label><span class="rpx-hint">Markdown</span></div>`;
    if (type === 'num') return `<label class="rpx-lbl" for="${id}">${esc(label)}</label><input class="rpx-in" type="number" min="0" max="999" id="${id}" data-k="${key}" value="${esc(val)}">`;
    return `<label class="rpx-lbl" for="${id}">${esc(label)}</label><input class="rpx-in" id="${id}" data-k="${key}" maxlength="${max}" value="${esc(val)}">`;
  }
  async function editReport(col, id) {
    let data;
    try { data = await api(`/api/rp/x/reports/${encodeURIComponent(col)}/${encodeURIComponent(id)}`); } catch (e) { toast(errText(e), 'error'); return; }
    if (!data.canEdit || data.locked) { toast(errText({ message: data.locked ? 'signed_locked' : 'forbidden' }), 'error'); return; }
    await dialog({
      title: `Modifier · ${data.label}`,
      wide: true,
      body: `<div class="rpx-rep-form">${data.fields.map((f) => fieldHtml(f, data.item[f[0]] ?? '')).join('')}</div>
        <p class="rpx-p rpx-rep-note">L'ancienne version est gardée dans l'historique du rapport.</p>`,
      actions: [{ label: 'Annuler', ghost: true }, {
        label: 'Enregistrer',
        run: async (back) => {
          const patch = {};
          $$('[data-k]', back).forEach((el) => {
            const before = String(data.item[el.dataset.k] ?? '');
            if (el.value !== before) patch[el.dataset.k] = el.value;
          });
          if (!Object.keys(patch).length) { toast('Aucun changement.'); return true; }
          await api(`/api/rp/x/reports/${encodeURIComponent(col)}/${encodeURIComponent(id)}`, { method: 'PATCH', body: { patch } });
          toast('Rapport modifié.', 'success');
          reloadTab();
          return true;
        },
      }],
      onMount: (back) => {
        $$('.rpx-rep-ta', back).forEach((ta) => {
          const bar = $(`.rpx-ta-tools[data-for="${ta.id}"]`, back);
          mdTools(ta, bar);
          $('input[type=file]', bar).addEventListener('change', async (e) => {
            const file = e.target.files[0]; e.target.value = '';
            if (!file) return;
            try {
              toast('Envoi de l\'image…');
              const up = await api('/api/rp/x/images', { method: 'POST', body: { data: await toWebp(file) } });
              insertAt(ta, `\n![${file.name.replace(/\.[^.]+$/, '').slice(0, 40)}](${up.url})\n`);
            } catch (err) { toast(errText(err), 'error'); }
          });
        });
        $('[data-k]', back)?.focus();
      },
    });
  }
  async function removeReport(col, id, label, title) {
    await dialog({
      title: `Retirer · ${title}`,
      body: `<p class="rpx-p"><b>${esc(title)}</b> (${esc(label)}) disparaît de l'intranet. Il reste 30 jours dans la corbeille, d'où la direction peut le remettre.</p>
        <label class="rpx-lbl" for="rpx-rm-r">Motif</label><input class="rpx-in" id="rpx-rm-r" maxlength="300" placeholder="Ex. : doublon, erreur de saisie">`,
      actions: [{ label: 'Annuler', ghost: true }, {
        label: 'Retirer', danger: true,
        run: async (back) => {
          await api(`/api/rp/x/reports/${encodeURIComponent(col)}/${encodeURIComponent(id)}`, { method: 'DELETE', body: { reason: $('#rpx-rm-r', back).value } });
          toast('Rapport retiré (corbeille, 30 jours).', 'success');
          reloadTab();
          return true;
        },
      }],
    });
  }

  window.RPX.addEnhancer(Object.assign(function deptEnhancer(main) {
    bulletin(main);
    reportTools(main);
    effectifs(main);
    annotateCards(main);
    if (S.dept === DEPTS.SEC) { securityService(main); securityCells(main); securityTickets(main); }
    if (S.dept === DEPTS.MED) { medicalRecord(main); medicalPpa(main); medicalStats(main); }
    if (S.dept === DEPTS.SCI) { scienceRequests(main); scienceAnomalies(main); }
    if (S.dept === DEPTS.ADM) { bjiDossiers(main); casier(main); rhRecords(main); }
  }, {
    onTerminal(deptId) { if (deptId === DEPTS.SEC) alertBanner(); else $('#rpx-alert')?.remove(); },
    onRoot() { if (!$('.terminal-screen')) hubCounts(); },
  }));
})();
