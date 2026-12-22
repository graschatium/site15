// Améliorations de l'intranet RP (décembre 2026).
//
// Chargé avant le script principal de rp/index.html : tout ce qui vient de
// la page (apiFetch, escapeHtml, showToast, context, currentSite, isZ17,
// enterTerminal, loadTerminalTab, mainRoot, secDocsCache…) n'est lu qu'au
// moment des appels, jamais au chargement de ce fichier.
//
// Points d'entrée appelés par la page :
//   RPX.startTab(deptId, tabs)  onglet d'ouverture (lien direct)
//   RPX.onTerminal(deptId, tabs) terminal affiché
//   RPX.onTab(deptId, tabId)    onglet chargé
//   RPX.openHash()              ouverture d'un lien direct au démarrage
//
// Les ajouts propres à chaque département sont dans rp/upgrades-depts.js,
// qui s'enregistre avec RPX.addEnhancer(fn).
(function () {
  'use strict';

  const DEPTS = {
    SEC: 'security',
    MED: 'medical',
    SCI: 'scientifique_mmqbrd32f2z7',
    ADM: 'administratif_mmqbmvq8ikle',
  };
  const S15_DEPTS = new Set(Object.values(DEPTS));

  // ---------------------------------------------------------------
  // Petits outils
  // ---------------------------------------------------------------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => (s ?? '').toString().replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const LS = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* quota */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* rien */ } },
  };
  const api = (path, opts = {}) => window.apiFetch(path, { ...opts, ...(opts.body && typeof opts.body !== 'string' ? { body: JSON.stringify(opts.body) } : {}) });
  const toast = (m, t) => window.showToast(m, t);
  const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('fr-FR') : '-');
  const fmtDateTime = (ms) => (ms ? new Date(ms).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-');
  const relTime = (ms) => {
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 60) return `il y a ${Math.max(0, s)} s`;
    if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
    if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
    return `le ${fmtDate(ms)}`;
  };
  // La page déclare context, isZ17 et secDocsCache avec let / const : ils ne
  // sont pas sur window, on les lit par leur nom, au moment de l'appel.
  const z17 = () => typeof isZ17 === 'function' && isZ17(); // eslint-disable-line no-undef
  const ctx = () => (typeof context !== 'undefined' ? context : null); // eslint-disable-line no-undef
  const isS15Dept = (d) => S15_DEPTS.has(d) && !z17();
  const ERR = {
    forbidden: 'Accès refusé.', not_found: 'Introuvable.', not_on_duty: "Cet agent n'est plus en service.", signed_locked: 'Ce rapport est figé (déposition signée ou examen validé).', nothing_to_update: 'Aucun changement.', title_required: 'Le champ principal ne peut pas être vide.', cell_busy: 'Cette cellule est déjà occupée.', already_isolated: 'Ce détenu est déjà en isolement.', officer_required: 'Réservé à un gradé (niveau 3 et plus) ou à la direction.', already_released: 'Ce détenu a déjà été libéré.', cell_and_detainee_required: 'Cellule et nom du détenu obligatoires.',
    already_signed: 'Ce document est déjà signé.', poll_closed: 'Ce sondage est fermé.', agent_not_found: 'Agent introuvable dans le roster.',
    agent_not_linked: "Cet agent n'a pas lié son compte Roblox.", image_too_large: 'Image trop lourde (600 Ko au plus).', image_invalid: 'Image illisible.',
    too_many_images: "Trop d'images envoyées cette heure-ci.", title_and_body_required: 'Titre et texte obligatoires.',
    question_and_two_options_required: 'Une question et au moins deux réponses.', anomaly_and_protocol_required: 'Anomalie et protocole obligatoires.',
  };
  const errText = (e) => ERR[e?.message] || e?.message || 'Erreur.';

  const state = { dept: null, tab: null, tabs: [], pending: null, enhancers: [], wrapped: false };

  // ---------------------------------------------------------------
  // Fenêtres dans la page (jamais confirm/prompt du navigateur)
  // ---------------------------------------------------------------
  function dialog({ title, body = '', actions = [], wide = false, onMount }) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'rpx-modal-back';
      back.innerHTML = `<div class="rpx-modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="rpx-modal-head"><span>${esc(title)}</span><button type="button" class="rpx-x" aria-label="Fermer">×</button></div>
        <div class="rpx-modal-body">${body}</div>
        ${actions.length ? `<div class="rpx-modal-foot">${actions.map((a, i) => `<button type="button" class="btn small${a.ghost ? ' ghost' : ''}${a.danger ? ' danger' : ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}
      </div>`;
      const close = (v) => { back.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
      document.addEventListener('keydown', onKey, true);
      back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
      $('.rpx-x', back).addEventListener('click', () => close(null));
      $$('[data-i]', back).forEach((b) => b.addEventListener('click', async () => {
        const a = actions[Number(b.dataset.i)];
        if (a.run) {
          b.disabled = true;
          try { const out = await a.run(back); if (out === false) { b.disabled = false; return; } close(out === undefined ? true : out); } catch (e) { toast(errText(e), 'error'); b.disabled = false; }
        } else close(a.value ?? null);
      }));
      document.body.appendChild(back);
      onMount?.(back, close);
      ($('input, select, textarea', back) || $('.rpx-modal-foot .btn', back))?.focus();
    });
  }
  const ask = (title, text, okLabel = 'Confirmer', danger = false) => dialog({ title, body: `<p class="rpx-p">${esc(text)}</p>`, actions: [{ label: 'Annuler', ghost: true, value: false }, { label: okLabel, danger, value: true }] });

  // ---------------------------------------------------------------
  // 2 · Liens directs : #d=<département>&t=<onglet>&i=<élément>
  // ---------------------------------------------------------------
  function readHash() {
    const h = new URLSearchParams(location.hash.slice(1));
    if (!h.get('d')) return null;
    return { d: h.get('d'), t: h.get('t') || null, i: h.get('i') || null, s: h.get('s') || 'site15' };
  }
  function writeHash(parts) {
    const p = new URLSearchParams();
    if (parts.s && parts.s !== 'site15') p.set('s', parts.s);
    if (parts.d) p.set('d', parts.d);
    if (parts.t) p.set('t', parts.t);
    if (parts.i) p.set('i', parts.i);
    const hash = p.toString();
    history.replaceState(null, '', `${location.pathname}${location.search}${hash ? `#${hash}` : ''}`);
  }
  const currentLink = () => `${location.origin}${location.pathname}${location.hash}`;
  function openHash() {
    const h = readHash();
    const c = ctx();
    if (!h || !c || h.s !== 'site15') return false;
    if (!(c.depts || []).some((d) => d.deptId === h.d)) { toast("Ce lien mène à un département auquel tu n'as pas accès.", 'error'); writeHash({}); return false; }
    state.pending = h;
    window.enterTerminal(h.d);
    return true;
  }
  function startTab(deptId, tabs) {
    const p = state.pending;
    if (p && p.d === deptId && p.t && tabs.some((t) => t.id === p.t)) return p.t;
    return null;
  }
  // Après chargement d'un onglet, ouvre l'élément demandé par le lien.
  function resolvePendingItem() {
    const p = state.pending;
    if (!p || p.d !== state.dept || (p.t && p.t !== state.tab)) return;
    if (!p.i) { state.pending = null; return; }
    const sel = ['data-doc-id', 'data-id', 'data-name', 'data-ticket-id', 'data-exam-id', 'data-file-id'].map((a) => `[${a}="${CSS.escape(p.i)}"]`).join(',');
    const el = $(sel, $('#terminal-main') || document);
    if (!el) return;
    state.pending = null;
    if (el.classList.contains('wiki-toc-item')) el.click();
    else { el.scrollIntoView({ block: 'center' }); el.classList.add('rpx-flash'); setTimeout(() => el.classList.remove('rpx-flash'), 1800); }
  }
  function itemLabel(el) {
    return (el.querySelector('.wiki-toc-title, .post-card-title')?.textContent || el.textContent || '').trim().slice(0, 80);
  }
  // Clic sur un élément d'une liste : il devient l'élément du lien, et entre dans « Vu récemment ».
  document.addEventListener('click', (e) => {
    const item = e.target.closest('#terminal-main .wiki-toc-item[data-doc-id], #terminal-main .wiki-toc-item[data-name]');
    if (!item || !state.dept) return;
    const id = item.dataset.docId || item.dataset.name;
    writeHash({ d: state.dept, t: state.tab, i: id });
    pushRecent({ d: state.dept, t: state.tab, i: id, label: itemLabel(item) });
  }, true);

  // ---------------------------------------------------------------
  // 12 · Favoris et 13 · Vu récemment
  // ---------------------------------------------------------------
  const FAV_KEY = 'vs_rp_favs';
  const REC_KEY = 'vs_rp_recent';
  const sameItem = (a, b) => a.d === b.d && a.t === b.t && a.i === b.i;
  const favs = () => LS.get(FAV_KEY, []);
  const isFav = (it) => favs().some((f) => sameItem(f, it));
  function toggleFav(it) {
    const list = favs();
    const i = list.findIndex((f) => sameItem(f, it));
    if (i >= 0) list.splice(i, 1); else list.unshift({ ...it, at: Date.now() });
    LS.set(FAV_KEY, list.slice(0, 30));
    return i < 0;
  }
  function pushRecent(it) {
    if (!it.i) return;
    const list = LS.get(REC_KEY, []).filter((r) => !sameItem(r, it));
    list.unshift({ ...it, at: Date.now() });
    LS.set(REC_KEY, list.slice(0, 8));
  }
  // Ouvre un élément (favori, récent, résultat de recherche).
  function openItem(it) {
    if (!it?.d) return;
    state.pending = { d: it.d, t: it.t, i: it.i, s: 'site15' };
    if (state.dept === it.d && $('.terminal-tab[data-tab]')) {
      const btn = $(`.terminal-tab[data-tab="${CSS.escape(it.t || '')}"]`);
      if (btn) { btn.click(); return; }
    }
    window.enterTerminal(it.d);
  }
  const deptName = (id) => (ctx()?.depts || []).find((d) => d.deptId === id)?.name || id;
  const tabName = (id) => state.tabs.find((t) => t.id === id)?.label || id;

  // ---------------------------------------------------------------
  // 3 · Recherche globale (Ctrl+K)
  // ---------------------------------------------------------------
  // Listes cherchées dans le département ouvert : onglet, route, champ titre.
  const SEARCH = {
    [DEPTS.SEC]: [
      ['sec-docs', '/api/rp/security/docs', 'DOC'], ['sec-reports', '/api/rp/security/reports', 'RAP'],
      ['sec-eit', '/api/rp/security/eit', 'EIT'], ['sec-reinforcement', '/api/rp/security/reinforcement', 'REN'],
    ],
    [DEPTS.MED]: [
      ['med-records', '/api/rp/medical-ops/records', 'PAT'], ['med-documents', '/api/rp/medical-ops/documents', 'DOC'],
      ['med-deaths', '/api/rp/medical-ops/deaths', 'DÉC'], ['med-classe-e', '/api/rp/medical-ops/classe-e', 'CLE'],
    ],
    [DEPTS.SCI]: [['sci-pcs', '/api/rp/science-ops/pcs', 'PCS'], ['sci-experience', '/api/rp/science-ops/experience', 'EXP']],
    [DEPTS.ADM]: [
      ['adm-documents', '/api/rp/admin-ops/documents', 'DOC'], ['adm-incidents', '/api/rp/admin-ops/incidents', 'INC'],
      ['adm-depositions', '/api/rp/admin-ops/depositions', 'DÉP'], ['adm-observations', '/api/rp/admin-ops/observations', 'OBS'],
      ['adm-div-bji', '/api/rp/admin-ops/bji/dossiers', 'BJI'], ['adm-div-rh', '/api/rp/admin-ops/rh/records', 'RH'],
    ],
  };
  const searchCache = {};
  const firstArray = (o) => (Array.isArray(o) ? o : Object.values(o || {}).find(Array.isArray) || []);
  const titleOf = (r) => r.title || r.characterName || r.targetCharacterName || r.patientCharacterName || r.reason || r.name || r.anomaly || '(sans titre)';
  const idOf = (r, tab) => (tab === 'med-records' || tab === 'adm-div-rh' ? r.characterName : r.id);
  async function searchIndex(deptId) {
    if (!isS15Dept(deptId) || !SEARCH[deptId]) return [];
    const hit = searchCache[deptId];
    if (hit && Date.now() - hit.at < 120000) return hit.items;
    const parts = await Promise.all(SEARCH[deptId].map(async ([tab, url, tag]) => {
      const data = await api(url).catch(() => null);
      return firstArray(data).map((r) => ({ d: deptId, t: tab, i: idOf(r, tab), tag, label: titleOf(r), sub: `${tabName(tab)} · ${fmtDate(r.createdAt || r.updatedAt)}`, text: fold(`${titleOf(r)} ${r.content || r.description || ''}`).slice(0, 2000) }));
    }));
    const items = parts.flat().filter((x) => x.i);
    searchCache[deptId] = { at: Date.now(), items };
    return items;
  }
  let paletteOpen = false;
  async function openPalette() {
    if (paletteOpen || !ctx()) return;
    paletteOpen = true;
    const back = document.createElement('div');
    back.className = 'rpx-modal-back rpx-pal-back';
    back.innerHTML = `<div class="rpx-pal" role="dialog" aria-modal="true" aria-label="Recherche">
      <div class="rpx-pal-in"><label class="rpx-sr" for="rpx-q">Rechercher</label><input id="rpx-q" autocomplete="off" placeholder="Rechercher un document, un rapport, un onglet…"><span class="rpx-kbd">Échap</span></div>
      <div class="rpx-pal-filters" role="tablist">${['Tout', 'Documents', 'Rapports', 'Onglets'].map((f, i) => `<button type="button" data-f="${i}" class="${i ? '' : 'on'}">${f}</button>`).join('')}</div>
      <div class="rpx-pal-list" id="rpx-pal-list"></div>
      <div class="rpx-pal-foot"><span>↑ ↓ naviguer</span><span>Entrée ouvrir</span><span class="rpx-right">${state.dept && isS15Dept(state.dept) ? `Contenu : ${esc(deptName(state.dept))}` : 'Ouvre un département pour chercher dans son contenu'}</span></div>
    </div>`;
    document.body.appendChild(back);
    const input = $('#rpx-q', back);
    const listEl = $('#rpx-pal-list', back);
    let filter = 0; let sel = 0; let shown = [];
    const close = () => { back.remove(); paletteOpen = false; document.removeEventListener('keydown', onKey, true); };
    const base = () => {
      const out = [];
      state.tabs.forEach((t) => out.push({ kind: 'tab', tag: 'ALLER', label: t.label, sub: deptName(state.dept), go: () => $(`.terminal-tab[data-tab="${CSS.escape(t.id)}"]`)?.click() }));
      (ctx()?.depts || []).forEach((d) => out.push({ kind: 'tab', tag: 'DÉPT', label: d.name, sub: 'Ouvrir le terminal', go: () => window.enterTerminal(d.deptId) }));
      favs().forEach((f) => out.push({ kind: 'doc', tag: '★', label: f.label, sub: `Favori · ${deptName(f.d)}`, go: () => openItem(f) }));
      LS.get(REC_KEY, []).forEach((f) => out.push({ kind: 'doc', tag: 'VU', label: f.label, sub: `Récent · ${deptName(f.d)}`, go: () => openItem(f) }));
      return out;
    };
    let content = [];
    const render = () => {
      const q = fold(input.value.trim());
      const all = base().concat(content.map((c) => ({ kind: /^(DOC)$/.test(c.tag) ? 'doc' : 'rap', tag: c.tag, label: c.label, sub: c.sub, text: c.text, go: () => openItem(c) })));
      shown = all.filter((x) => (filter === 0 || (filter === 1 && x.kind === 'doc') || (filter === 2 && x.kind === 'rap') || (filter === 3 && x.kind === 'tab')))
        .filter((x) => !q || fold(`${x.label} ${x.sub}`).includes(q) || (x.text && x.text.includes(q)))
        .slice(0, q ? 40 : 14);
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      listEl.innerHTML = shown.length ? shown.map((x, i) => `<button type="button" class="rpx-pal-row${i === sel ? ' on' : ''}" data-i="${i}"><span class="rpx-tag">${esc(x.tag)}</span><span class="rpx-pal-main"><b>${esc(x.label)}</b><small>${esc(x.sub || '')}</small></span></button>`).join('') : '<div class="rpx-empty">Aucun résultat.</div>';
      $$('.rpx-pal-row', listEl).forEach((b) => b.addEventListener('click', () => { const x = shown[Number(b.dataset.i)]; close(); x.go(); }));
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); render(); $('.rpx-pal-row.on', listEl)?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); render(); $('.rpx-pal-row.on', listEl)?.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter' && shown[sel]) { e.preventDefault(); const x = shown[sel]; close(); x.go(); }
    };
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    input.addEventListener('input', () => { sel = 0; render(); });
    $$('[data-f]', back).forEach((b) => b.addEventListener('click', () => { filter = Number(b.dataset.f); $$('[data-f]', back).forEach((x) => x.classList.toggle('on', x === b)); sel = 0; render(); input.focus(); }));
    render();
    input.focus();
    if (state.dept) {
      content = await searchIndex(state.dept).catch(() => []);
      if (back.isConnected) render();
    }
  }

  // ---------------------------------------------------------------
  // 15 · Raccourcis clavier
  // ---------------------------------------------------------------
  const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  document.addEventListener('keydown', (e) => {
    if (!ctx()) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
    if (typing(document.activeElement) || e.ctrlKey || e.metaKey || e.altKey || $('.rpx-modal-back')) return;
    if (e.key === '/') { e.preventDefault(); openPalette(); }
    else if (e.key === '?') { e.preventDefault(); showHelp(); }
    else if (e.key.toLowerCase() === 'n') {
      const f = $('#terminal-main form input:not([type=hidden]), #terminal-main form textarea');
      if (f) { e.preventDefault(); f.scrollIntoView({ block: 'center' }); f.focus(); }
    } else if (e.key.toLowerCase() === 'e') {
      const b = $$('#terminal-main button').find((x) => /^modifier/i.test(x.textContent.trim()));
      if (b) { e.preventDefault(); b.click(); }
    }
  });
  // Alt + flèches : monter / descendre le document sélectionné (tri Directeur).
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const row = document.activeElement?.closest?.('.wiki-toc-row');
    const arrow = row && $(`.wiki-toc-arrow[data-move="${e.key === 'ArrowUp' ? 'up' : 'down'}"]`, row);
    if (arrow && !arrow.disabled) { e.preventDefault(); const id = $('.wiki-toc-item', row)?.dataset.docId; arrow.click(); setTimeout(() => $(`.wiki-toc-item[data-doc-id="${CSS.escape(id || '')}"]`)?.focus(), 60); }
  });
  function showHelp() {
    dialog({
      title: 'Raccourcis et aide',
      body: `<div class="rpx-help">
        <div><span class="rpx-kbd">Ctrl K</span> ou <span class="rpx-kbd">/</span> Rechercher partout</div>
        <div><span class="rpx-kbd">N</span> Aller au formulaire de l'onglet</div>
        <div><span class="rpx-kbd">E</span> Modifier le document ouvert</div>
        <div><span class="rpx-kbd">Alt ↑ ↓</span> Trier un document (Directeur)</div>
        <div><span class="rpx-kbd">?</span> Cette aide</div>
        <div><span class="rpx-kbd">Échap</span> Fermer une fenêtre</div>
      </div>
      <p class="rpx-p">Dans un rapport, écris <b>@NOM</b> (ex. @A.ERMASNOV) pour prévenir l'agent par message privé. Tes brouillons sont gardés dans ce navigateur jusqu'à l'envoi.</p>`,
      actions: [{ label: 'Fermer' }],
    });
  }

  // ---------------------------------------------------------------
  // 4 · Brouillons automatiques
  // ---------------------------------------------------------------
  const draftKey = (form) => `vs_rpdraft:${state.dept}:${state.tab}:${form.id}`;
  const fieldsOf = (form) => $$('input[id]:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]), textarea[id], select[id]', form);
  let draftTimer = null;
  document.addEventListener('input', (e) => {
    const form = e.target.closest?.('#terminal-main form[id]');
    if (!form || !state.dept) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      const values = {};
      let filled = false;
      fieldsOf(form).forEach((f) => { values[f.id] = f.value; if (f.tagName !== 'SELECT' && f.value.trim()) filled = true; });
      if (!filled) { LS.del(draftKey(form)); return; }
      LS.set(draftKey(form), { at: Date.now(), values, label: $('h3', form.parentElement)?.textContent || tabName(state.tab) });
      let tag = $('.rpx-draft-saved', form);
      if (!tag) { tag = document.createElement('div'); tag.className = 'rpx-draft-saved'; form.appendChild(tag); }
      tag.textContent = `Brouillon enregistré · ${new Date().toLocaleTimeString('fr-FR')}`;
    }, 700);
  }, true);
  document.addEventListener('submit', (e) => {
    const form = e.target.closest?.('#terminal-main form[id]');
    if (form && state.dept) LS.del(draftKey(form));
  }, true);
  function offerDrafts(main) {
    $$('form[id]', main).forEach((form) => {
      if (form.dataset.rpxDraft) return;
      form.dataset.rpxDraft = '1';
      const d = LS.get(draftKey(form), null);
      if (!d) return;
      if (Date.now() - d.at > 14 * 86400000) { LS.del(draftKey(form)); return; }
      const empty = fieldsOf(form).every((f) => f.tagName === 'SELECT' || !f.value.trim());
      if (!empty) return;
      const bar = document.createElement('div');
      bar.className = 'rpx-draft';
      bar.innerHTML = `<span>Brouillon non envoyé du ${esc(fmtDateTime(d.at))}${d.label ? ` sur « ${esc(d.label.trim())} »` : ''}</span><button type="button" class="btn small" data-a="resume">Reprendre</button><button type="button" class="btn ghost small" data-a="drop">Effacer</button>`;
      form.parentElement.insertBefore(bar, form);
      $('[data-a="resume"]', bar).addEventListener('click', () => {
        Object.entries(d.values || {}).forEach(([id, v]) => { const f = form.querySelector(`#${CSS.escape(id)}`); if (f) { f.value = v; f.dispatchEvent(new Event('change', { bubbles: true })); } });
        bar.remove();
        form.scrollIntoView({ block: 'center' });
      });
      $('[data-a="drop"]', bar).addEventListener('click', () => { LS.del(draftKey(form)); bar.remove(); });
    });
  }

  // ---------------------------------------------------------------
  // 5 · Non-lus par onglet
  // ---------------------------------------------------------------
  const SEEN_KEY = 'vs_rp_seen';
  async function loadUnread(deptId) {
    if (!isS15Dept(deptId)) return;
    const data = await api(`/api/rp/x/activity?dept=${encodeURIComponent(deptId)}`).catch(() => null);
    if (!data || state.dept !== deptId) return;
    const seen = LS.get(SEEN_KEY, {});
    const mine = seen[deptId] || (seen[deptId] = {});
    let changed = false;
    Object.entries(data.latest || {}).forEach(([tabId, at]) => {
      if (!(tabId in mine)) { mine[tabId] = Date.now(); changed = true; return; } // première visite : rien en non-lu
      if (at > mine[tabId] && tabId !== state.tab) {
        const btn = $(`.terminal-tab[data-tab="${CSS.escape(tabId)}"]`);
        if (btn && !$('.rpx-unread', btn)) btn.insertAdjacentHTML('beforeend', '<span class="rpx-unread" title="Nouveau depuis ta dernière visite">NOUVEAU</span>');
      }
    });
    if (changed) LS.set(SEEN_KEY, seen);
  }
  function markSeen(deptId, tabId) {
    const seen = LS.get(SEEN_KEY, {});
    (seen[deptId] || (seen[deptId] = {}))[tabId] = Date.now();
    LS.set(SEEN_KEY, seen);
    $(`.terminal-tab[data-tab="${CSS.escape(tabId)}"] .rpx-unread`)?.remove();
  }

  // ---------------------------------------------------------------
  // 6 · Rafraîchissement automatique
  // ---------------------------------------------------------------
  const AUTO_TABS = new Set(['sec-eit', 'sec-reinforcement', 'sec-service', 'sec-zc', 'z17-incidents']);
  let lastLoad = Date.now();
  function refreshChip() {
    const bar = $('.terminal-tabs');
    if (!bar) return;
    let chip = $('#rpx-refresh');
    if (!AUTO_TABS.has(state.tab)) { chip?.remove(); return; }
    if (!chip) {
      chip = document.createElement('div');
      chip.id = 'rpx-refresh';
      chip.innerHTML = '<span class="rpx-dot"></span><span id="rpx-refresh-t"></span><button type="button" class="rpx-mini" title="Actualiser maintenant">Actualiser</button>';
      bar.appendChild(chip);
      $('button', chip).addEventListener('click', () => reloadTab());
    }
    const sec = Math.round((Date.now() - lastLoad) / 1000);
    $('#rpx-refresh-t').textContent = sec < 60 ? `${sec} s` : `${Math.round(sec / 60)} min`;
    chip.title = `Actualisation automatique · dernière ${relTime(lastLoad)}`;
  }
  function busyForm() {
    const main = $('#terminal-main');
    if (!main) return true;
    if (main.contains(document.activeElement) && typing(document.activeElement)) return true;
    return $$('form textarea, form input[type=text]', main).some((f) => f.value.trim());
  }
  function reloadTab() {
    if (!state.dept || !state.tab) return;
    const y = window.scrollY;
    window.loadTerminalTab(state.dept, state.tab);
    setTimeout(() => window.scrollTo(0, y), 400);
  }
  setInterval(() => {
    if (!state.tab) return;
    refreshChip();
    if (!AUTO_TABS.has(state.tab) || document.visibilityState !== 'visible' || $('.rpx-modal-back')) return;
    if (Date.now() - lastLoad >= 45000 && !busyForm()) reloadTab();
  }, 5000);

  // ---------------------------------------------------------------
  // 7 · Impression / PDF
  // ---------------------------------------------------------------
  function printDoc({ title, kicker, ref, accred, meta, html }) {
    $('#rpx-print')?.remove();
    const el = document.createElement('div');
    el.id = 'rpx-print';
    const site = z17() ? 'ZONE-17' : 'SITE-15';
    el.innerHTML = `<div class="rpx-pr-head">
        <div><b>${site}</b><span>${esc(kicker || deptName(state.dept))}</span></div>
        <div><span>Accréditation</span><b>${esc(accred || 'Interne')}</b></div>
        <div><span>Référence</span><b>${esc(ref || '-')}</b></div>
      </div>
      <h1>${esc(title)}</h1>
      <div class="rpx-pr-meta">${esc(meta || '')} · imprimé le ${esc(new Date().toLocaleDateString('fr-FR'))}${ctx()?.characters?.[0]?.name ? ` par ${esc(ctx().characters[0].name)}` : ''}</div>
      <div class="rpx-pr-body">${html}</div>
      <div class="rpx-pr-foot"><span>Document interne · ne pas diffuser hors du roleplay</span><span>© Voidline Studio</span></div>`;
    document.body.appendChild(el);
    document.body.classList.add('rpx-printing');
    const done = () => { document.body.classList.remove('rpx-printing'); el.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => window.print(), 60);
  }

  // ---------------------------------------------------------------
  // 10 · Historique des versions (documents de département)
  // ---------------------------------------------------------------
  // Onglet -> collection de documents versionnés côté bot.
  const DOC_COLS = {
    'sec-docs': 'security_docs', 'med-documents': 'medical_documents', 'med-div-psy': 'medical_division_docs',
    'med-div-chi': 'medical_division_docs', 'med-div-bio': 'medical_division_docs', 'adm-documents': 'admin_documents',
    'adm-div-bji': 'admin_division_docs', 'adm-div-rh': 'admin_division_docs',
  };
  function lineDiff(a, b) {
    const A = String(a || '').split('\n'); const B = String(b || '').split('\n');
    const setA = new Set(A); const setB = new Set(B);
    const out = [];
    A.forEach((l) => { if (!setB.has(l) && l.trim()) out.push(`<div class="rpx-del">${esc(l)}</div>`); });
    B.forEach((l) => { if (!setA.has(l) && l.trim()) out.push(`<div class="rpx-add">${esc(l)}</div>`); });
    return out.length ? out.slice(0, 80).join('') : '<div class="rpx-empty">Aucune différence de texte (titre ou réglages seulement).</div>';
  }
  async function showVersions(col, id, current) {
    let data;
    try { data = await api(`/api/rp/x/versions?col=${encodeURIComponent(col)}&id=${encodeURIComponent(id)}`); } catch (e) { toast(errText(e), 'error'); return; }
    const vs = data.versions || [];
    if (data.current) current = data.current;
    await dialog({
      title: `Versions · ${current.title || ''}`,
      wide: true,
      body: vs.length ? `<div class="rpx-versions"><div class="rpx-v-list">${vs.map((v, i) => `<button type="button" class="rpx-v${i ? '' : ' on'}" data-i="${i}"><b>${esc(fmtDateTime(v.at))}</b><small>${esc(v.byName || 'Auteur inconnu')}</small></button>`).join('')}</div><div class="rpx-v-diff" id="rpx-v-diff"></div></div>`
        : '<p class="rpx-p">Aucune version précédente : le document n\'a pas été modifié depuis la mise en place de l\'historique.</p>',
      actions: vs.length && data.canRestore ? [{ label: 'Fermer', ghost: true }, {
        label: 'Restaurer cette version',
        run: async (back) => {
          const v = vs[Number($('.rpx-v.on', back).dataset.i)];
          if (!(await ask('Restaurer', `Remettre la version du ${fmtDateTime(v.at)} ? L'état actuel sera gardé comme version.`))) return false;
          await api(`/api/rp/x/versions/${encodeURIComponent(v.id)}/restore`, { method: 'POST' });
          toast('Version restaurée.', 'success');
          reloadTab();
          return true;
        },
      }] : [{ label: 'Fermer' }],
      onMount: (back) => {
        const show = (i) => {
          $$('.rpx-v', back).forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
          const v = vs[i];
          const diff = $('#rpx-v-diff', back);
          if (diff) diff.innerHTML = `<div class="rpx-lbl">Cette version → document actuel</div>${v.title !== current.title ? `<div class="rpx-del">Titre : ${esc(v.title)}</div><div class="rpx-add">Titre : ${esc(current.title)}</div>` : ''}${lineDiff(v.content, current.content)}`;
        };
        $$('.rpx-v', back).forEach((b) => b.addEventListener('click', () => show(Number(b.dataset.i))));
        if (vs.length) show(0);
      },
    });
  }

  // Barre d'outils des documents ouverts : Versions, Imprimer, Favori, Lien.
  function enhanceArticle(main) {
    const art = $('.wiki-article', main);
    const title = art && $('.wiki-article-title', art);
    if (!title || art.dataset.rpxTools === title.textContent) return;
    art.dataset.rpxTools = title.textContent;
    $('.rpx-doc-tools', art)?.remove();
    const active = $('.wiki-toc-item.active', main);
    const id = active?.dataset.docId || active?.dataset.name || null;
    const col = DOC_COLS[state.tab];
    const it = { d: state.dept, t: state.tab, i: id, label: title.textContent.trim() };
    const bar = document.createElement('div');
    bar.className = 'rpx-doc-tools';
    bar.innerHTML = `${col && id && isS15Dept(state.dept) && active?.dataset.docId ? '<button type="button" class="rpx-tool" data-a="v">Versions</button>' : ''}
      <button type="button" class="rpx-tool" data-a="p">Imprimer</button>
      ${id && !z17() ? `<button type="button" class="rpx-tool${isFav(it) ? ' on' : ''}" data-a="f" aria-pressed="${isFav(it)}">${isFav(it) ? '★ Favori' : '☆ Favori'}</button><button type="button" class="rpx-tool" data-a="l">Copier le lien</button>` : ''}`;
    title.insertAdjacentElement('beforebegin', bar);
    const bodyEl = $('.sci-body-rendered', art) || art;
    $('[data-a="v"]', bar)?.addEventListener('click', () => showVersions(col, id, { title: title.textContent.trim(), content: bodyEl.innerText }));
    $('[data-a="p"]', bar).addEventListener('click', () => {
      const badge = $('.sci-type-badge', art)?.textContent || '';
      const meta = $('.post-card-meta', art)?.textContent || '';
      printDoc({ title: title.textContent.trim(), kicker: deptName(state.dept), ref: `${(state.tab || '').toUpperCase()}${id ? `/${String(id).slice(0, 8).toUpperCase()}` : ''}`, accred: /accr/i.test(badge) ? badge.replace(/accréditation/i, 'Niveau') : 'Interne', meta, html: bodyEl.innerHTML });
    });
    $('[data-a="f"]', bar)?.addEventListener('click', (e) => { const on = toggleFav(it); e.target.classList.toggle('on', on); e.target.textContent = on ? '★ Favori' : '☆ Favori'; e.target.setAttribute('aria-pressed', on); });
    $('[data-a="l"]', bar)?.addEventListener('click', () => copy(currentLink()));
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Lien copié.', 'success'); } catch (e) { dialog({ title: 'Lien', body: `<input class="rpx-in" readonly value="${esc(text)}">`, actions: [{ label: 'Fermer' }] }); }
  }

  // ---------------------------------------------------------------
  // 9 · Tri par glisser-déposer (Docs DS)
  // ---------------------------------------------------------------
  function wrapDocToc() {
    if (state.wrapped || typeof window.renderSecurityDocToc !== 'function') return;
    state.wrapped = true;
    const orig = window.renderSecurityDocToc;
    window.renderSecurityDocToc = function (...args) {
      orig.apply(this, args);
      enableDrag(args);
    };
    function enableDrag(args) {
      const list = $('#sec-doc-toc-list');
      if (!list || !$('.wiki-toc-reorder', list)) return;
      let dragId = null;
      $$('.wiki-toc-row', list).forEach((row) => {
        const id = $('.wiki-toc-item', row)?.dataset.docId;
        row.draggable = true;
        if (!$('.rpx-grip', row)) row.insertAdjacentHTML('afterbegin', '<span class="rpx-grip" aria-hidden="true" title="Glisser pour trier">⋮⋮</span>');
        row.addEventListener('dragstart', (e) => { dragId = id; row.classList.add('rpx-dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); });
        row.addEventListener('dragend', () => { row.classList.remove('rpx-dragging'); $$('.rpx-drop-before, .rpx-drop-after', list).forEach((x) => x.classList.remove('rpx-drop-before', 'rpx-drop-after')); });
        row.addEventListener('dragover', (e) => {
          if (!dragId || dragId === id) return;
          e.preventDefault();
          const after = e.offsetY > row.offsetHeight / 2;
          $$('.rpx-drop-before, .rpx-drop-after', list).forEach((x) => x.classList.remove('rpx-drop-before', 'rpx-drop-after'));
          row.classList.add(after ? 'rpx-drop-after' : 'rpx-drop-before');
        });
        row.addEventListener('drop', (e) => {
          e.preventDefault();
          if (!dragId || dragId === id) return;
          const after = row.classList.contains('rpx-drop-after');
          const cache = secDocsCache; // eslint-disable-line no-undef
          const from = cache.findIndex((d) => d.id === dragId);
          const [moved] = cache.splice(from, 1);
          const to = cache.findIndex((d) => d.id === id) + (after ? 1 : 0);
          cache.splice(to, 0, moved);
          dragId = null;
          window.persistSecurityDocOrder();
          orig.apply(null, args);
          enableDrag(args);
          toast('Ordre enregistré.', 'success');
        });
      });
    }
  }

  // ---------------------------------------------------------------
  // 17 · Images jointes et 18 · Modèles, 16 · Mentions
  // ---------------------------------------------------------------
  const IMG_RE = /!\[([^\]]{0,80})\]\((https:\/\/site15-bot\.onrender\.com\/api\/public\/article-images\/[\w-]{6,40}\.(?:webp|png|jpe?g))\)/g;
  function renderImages(root) {
    $$('.post-card-body, .sci-body-rendered, .rpx-thread-text', root).forEach((el) => {
      if (el.dataset.rpxImg || !IMG_RE.test(el.textContent)) return;
      el.dataset.rpxImg = '1';
      IMG_RE.lastIndex = 0;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) if (/!\[/.test(walker.currentNode.nodeValue)) nodes.push(walker.currentNode);
      nodes.forEach((n) => {
        const frag = document.createDocumentFragment();
        let last = 0; let m;
        const s = n.nodeValue;
        IMG_RE.lastIndex = 0;
        while ((m = IMG_RE.exec(s))) {
          frag.appendChild(document.createTextNode(s.slice(last, m.index)));
          const a = document.createElement('a'); a.href = m[2]; a.target = '_blank'; a.rel = 'noopener';
          const img = document.createElement('img'); img.src = m[2]; img.alt = m[1] || 'Image jointe'; img.className = 'rpx-img'; img.loading = 'lazy';
          a.appendChild(img); frag.appendChild(a);
          last = m.index + m[0].length;
        }
        frag.appendChild(document.createTextNode(s.slice(last)));
        n.parentNode.replaceChild(frag, n);
      });
    });
  }
  function toWebp(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        let q = 0.82; let data = c.toDataURL('image/webp', q);
        while (data.length > 780000 && q > 0.4) { q -= 0.12; data = c.toDataURL('image/webp', q); }
        URL.revokeObjectURL(img.src);
        resolve(data);
      };
      img.onerror = () => reject(new Error('image_invalid'));
      img.src = URL.createObjectURL(file);
    });
  }
  function insertAt(ta, text) {
    const s = ta.selectionStart ?? ta.value.length;
    ta.value = `${ta.value.slice(0, s)}${text}${ta.value.slice(ta.selectionEnd ?? s)}`;
    ta.selectionStart = ta.selectionEnd = s + text.length;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
  }
  // Barre Markdown : gras, italique, titre, liste, citation, aperçu.
  const MD_TOOLS = [['B', 'Gras', '**', '**', 'texte'], ['I', 'Italique', '_', '_', 'texte'], ['T', 'Titre', '\n## ', '', 'Titre'], ['•', 'Liste', '\n- ', '', 'élément'], ['1.', 'Liste numérotée', '\n1. ', '', 'élément'], ['❝', 'Citation', '\n> ', '', 'citation'], ['▮', 'Texte caviardé', '{{', '}}', 'classifié']];
  function wrapSel(ta, before, after, ph) {
    const a = ta.selectionStart ?? ta.value.length; const b = ta.selectionEnd ?? a;
    const sel = ta.value.slice(a, b) || ph;
    ta.value = `${ta.value.slice(0, a)}${before}${sel}${after}${ta.value.slice(b)}`;
    ta.selectionStart = a + before.length; ta.selectionEnd = a + before.length + sel.length;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
  }
  function mdTools(ta, bar) {
    if (ta.dataset.rpxMd) return;
    ta.dataset.rpxMd = '1';
    const g = document.createElement('span');
    g.className = 'rpx-md-tools';
    g.innerHTML = MD_TOOLS.map(([k, l], i) => `<button type="button" class="rpx-md-b" data-i="${i}" title="${esc(l)}" aria-label="${esc(l)}">${esc(k)}</button>`).join('')
      + '<button type="button" class="rpx-md-b rpx-md-prev" aria-pressed="false">Aperçu</button>';
    bar.prepend(g);
    const prev = document.createElement('div');
    prev.className = 'rpx-md-preview post-card-body rp-md';
    prev.hidden = true;
    bar.insertAdjacentElement('afterend', prev);
    const draw = () => { prev.innerHTML = ta.value.trim() ? (typeof renderReportMd === 'function' ? renderReportMd(ta.value) : esc(ta.value)) : '<span class="rpx-empty">Rien à afficher.</span>'; }; // eslint-disable-line no-undef
    g.addEventListener('click', (e) => {
      const btn = e.target.closest('button'); if (!btn) return;
      if (btn.classList.contains('rpx-md-prev')) {
        const on = prev.hidden; prev.hidden = !on; btn.setAttribute('aria-pressed', String(on)); btn.classList.toggle('on', on);
        if (on) draw();
        return;
      }
      const [, , before, after, ph] = MD_TOOLS[Number(btn.dataset.i)];
      wrapSel(ta, before, after, ph);
    });
    ta.addEventListener('input', () => { if (!prev.hidden) draw(); });
    ta.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); wrapSel(ta, '**', '**', 'texte'); }
      if (k === 'i') { e.preventDefault(); wrapSel(ta, '_', '_', 'texte'); }
    });
  }
  const tplCache = {};
  async function templates(deptId, tab) {
    const k = `${deptId}:${tab}`;
    if (tplCache[k] && Date.now() - tplCache[k].at < 60000) return tplCache[k].data;
    const data = await api(`/api/rp/x/templates?dept=${encodeURIComponent(deptId)}&kind=${encodeURIComponent(tab)}`).catch(() => ({ templates: [], canManage: false }));
    tplCache[k] = { at: Date.now(), data };
    return data;
  }
  function enhanceForms(main) {
    $$('form[id] textarea', main).forEach(async (ta) => {
      if (ta.dataset.rpxTools) return;
      ta.dataset.rpxTools = '1';
      const bar = document.createElement('div');
      bar.className = 'rpx-ta-tools';
      const s15 = isS15Dept(state.dept);
      bar.innerHTML = `${s15 ? '<label class="rpx-tool rpx-file">Joindre une image<input type="file" accept="image/png,image/jpeg,image/webp" hidden></label>' : ''}
        <span class="rpx-hint">${s15 ? 'Markdown · @NOM pour prévenir un agent' : ''}</span>`;
      ta.insertAdjacentElement('afterend', bar);
      if (s15) mdTools(ta, bar);
      $('input[type=file]', bar)?.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
          toast('Envoi de l\'image…');
          const out = await api('/api/rp/x/images', { method: 'POST', body: { data: await toWebp(file) } });
          insertAt(ta, `\n![${file.name.replace(/\.[^.]+$/, '').slice(0, 40)}](${out.url})\n`);
          toast('Image jointe.', 'success');
        } catch (err) { toast(errText(err), 'error'); }
      });
      if (s15) mentionHelper(ta);
      if (!s15) return;
      const t = await templates(state.dept, state.tab);
      if (!ta.isConnected) return;
      if (t.templates.length || t.canManage) {
        const sel = document.createElement('select');
        sel.className = 'rpx-tpl';
        sel.setAttribute('aria-label', 'Insérer un modèle');
        sel.innerHTML = `<option value="">Modèle…</option>${t.templates.map((x) => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join('')}${t.canManage ? '<option value="__save">+ Enregistrer ce texte comme modèle</option><option value="__manage">Gérer les modèles</option>' : ''}`;
        bar.prepend(sel);
        sel.addEventListener('change', async () => {
          const v = sel.value; sel.value = '';
          if (v === '__save') return saveTemplate(ta);
          if (v === '__manage') return manageTemplates();
          const tpl = t.templates.find((x) => x.id === v);
          if (!tpl) return;
          if (ta.value.trim() && !(await ask('Modèle', 'Ajouter le modèle à la fin du texte déjà écrit ?', 'Ajouter'))) return;
          insertAt(ta, `${ta.value.trim() ? '\n\n' : ''}${tpl.body}`);
        });
      }
    });
  }
  async function saveTemplate(ta) {
    if (!ta.value.trim()) { toast('Écris d\'abord le texte du modèle.', 'error'); return; }
    await dialog({
      title: 'Nouveau modèle',
      body: `<label class="rpx-lbl" for="rpx-tpl-t">Nom du modèle</label><input class="rpx-in" id="rpx-tpl-t" maxlength="80" placeholder="Ex. : Rapport de fouille">`,
      actions: [{ label: 'Annuler', ghost: true }, {
        label: 'Enregistrer',
        run: async (back) => {
          const title = $('#rpx-tpl-t', back).value.trim();
          if (!title) { toast('Donne un nom au modèle.', 'error'); return false; }
          await api('/api/rp/x/templates', { method: 'POST', body: { deptId: state.dept, kind: state.tab, title, body: ta.value } });
          delete tplCache[`${state.dept}:${state.tab}`];
          toast('Modèle enregistré.', 'success');
          reloadTab();
          return true;
        },
      }],
    });
  }
  async function manageTemplates() {
    const t = await templates(state.dept, state.tab);
    await dialog({
      title: `Modèles · ${tabName(state.tab)}`,
      body: t.templates.length ? `<div class="rpx-rows">${t.templates.map((x) => `<div class="rpx-row"><span>${esc(x.title)}</span><button type="button" class="btn danger small" data-del="${esc(x.id)}">Supprimer</button></div>`).join('')}</div>` : '<p class="rpx-p">Aucun modèle pour cet onglet.</p>',
      actions: [{ label: 'Fermer' }],
      onMount: (back) => $$('[data-del]', back).forEach((b) => b.addEventListener('click', async () => {
        await api(`/api/rp/x/templates/${encodeURIComponent(b.dataset.del)}`, { method: 'DELETE' }).catch((e) => toast(errText(e), 'error'));
        b.closest('.rpx-row').remove();
        delete tplCache[`${state.dept}:${state.tab}`];
      })),
    });
  }
  const agentCache = {};
  async function agentsOf(deptId) {
    if (agentCache[deptId]) return agentCache[deptId];
    const data = await api(`/api/rp/depts/${encodeURIComponent(deptId)}`).catch(() => null);
    agentCache[deptId] = (data?.dept?.agents || []).map((a) => ({ name: a.name || a.username, rank: a.rank || '' })).filter((a) => a.name);
    return agentCache[deptId];
  }
  function mentionHelper(ta) {
    let box = null;
    const hide = () => { box?.remove(); box = null; };
    ta.addEventListener('blur', () => setTimeout(hide, 150));
    ta.addEventListener('input', async () => {
      const before = ta.value.slice(0, ta.selectionStart);
      const m = /@([\wÀ-ÿ.'-]{1,30})$/.exec(before);
      if (!m) { hide(); return; }
      const q = fold(m[1]);
      const list = (await agentsOf(state.dept)).filter((a) => fold(a.name).includes(q)).slice(0, 6);
      if (!list.length) { hide(); return; }
      if (!box) { box = document.createElement('div'); box.className = 'rpx-mention'; ta.insertAdjacentElement('afterend', box); }
      box.innerHTML = list.map((a) => `<button type="button" data-n="${esc(a.name)}"><b>@${esc(a.name)}</b><small>${esc(a.rank)}</small></button>`).join('');
      $$('button', box).forEach((b) => b.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const start = ta.selectionStart - m[1].length - 1;
        ta.setSelectionRange(start, ta.selectionStart);
        insertAt(ta, `@${b.dataset.n} `);
        hide();
      }));
    });
  }

  // ---------------------------------------------------------------
  // 19 · Export CSV des listes
  // ---------------------------------------------------------------
  function csvCell(v) { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
  function exportBlock(block, name) {
    let rows = [];
    const table = $('table', block);
    if (table) rows = $$('tr', table).map((tr) => $$('th, td', tr).map((c) => c.querySelector('input, select') ? (c.querySelector('input, select').value) : c.textContent));
    else rows = [['Titre', 'Infos', 'Texte']].concat($$('.post-card', block).map((c) => [$('.post-card-title', c)?.textContent, $$('.post-card-meta', c).map((m) => m.textContent).join(' · '), $('.post-card-body', c)?.textContent]));
    const csv = `\ufeff${rows.map((r) => r.map(csvCell).join(';')).join('\r\n')}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `${name.replace(/[^\w-]+/g, '_').slice(0, 40) || 'export'}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function enhanceExports(main) {
    $$('.record-block', main).forEach((block) => {
      const head = $('.record-block-head', block);
      if (!head || head.dataset.rpxCsv || !($('table tbody tr', block) || $$('.post-card', block).length > 1)) return;
      head.dataset.rpxCsv = '1';
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'rpx-mini'; b.textContent = 'CSV'; b.title = 'Exporter cette liste en CSV';
      b.addEventListener('click', () => exportBlock(block, $('h2', head)?.textContent || 'liste'));
      head.appendChild(b);
    });
  }

  // ---------------------------------------------------------------
  // 20 · Bandeau maintenance / incident (page de statut)
  // ---------------------------------------------------------------
  let statusAt = 0;
  async function statusBanner() {
    if (Date.now() - statusAt < 300000) return;
    statusAt = Date.now();
    const res = await fetch('https://site15-bot.onrender.com/api/status').then((r) => r.json()).catch(() => null);
    $('#rpx-status')?.remove();
    if (!res) return;
    const inc = (res.incidents || []).find((i) => i.status !== 'resolved');
    const now = Date.now();
    const mt = (res.maintenanceAnnouncements || []).find((m) => m.status !== 'completed' && m.status !== 'cancelled' && (!m.startsAt || m.startsAt - now < 86400000) && (!m.endsAt || m.endsAt > now));
    if (!inc && !mt) return;
    const item = inc || mt;
    const hidden = LS.get('vs_rp_status_hidden', '');
    if (hidden === `${item.id || item.title}:${item.updatedAt || item.createdAt || ''}`) return;
    const bar = document.createElement('div');
    bar.id = 'rpx-status';
    bar.className = inc ? 'bad' : 'info';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `<a href="/statut/">${esc(inc ? `Incident en cours : ${inc.title}` : `Maintenance prévue : ${mt.title}${mt.startsAt ? ` (${fmtDateTime(mt.startsAt)})` : ''}`)}</a><button type="button" aria-label="Masquer">×</button>`;
    $('button', bar).addEventListener('click', () => { LS.set('vs_rp_status_hidden', `${item.id || item.title}:${item.updatedAt || item.createdAt || ''}`); bar.remove(); });
    document.body.appendChild(bar);
  }

  // ---------------------------------------------------------------
  // 59 · Nouvelle version de l'intranet
  // ---------------------------------------------------------------
  let versionTag = null;
  async function checkVersion() {
    const r = await fetch(`/rp/index.html?v=${Date.now()}`, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
    const tag = r && (r.headers.get('etag') || r.headers.get('last-modified'));
    if (!tag) return;
    if (versionTag === null) { versionTag = tag; return; }
    if (tag !== versionTag && !$('#rpx-new-version')) {
      const bar = document.createElement('div');
      bar.id = 'rpx-new-version';
      bar.innerHTML = '<span>Une nouvelle version de l\'intranet est en ligne.</span><button type="button" class="btn small">Recharger</button>';
      $('button', bar).addEventListener('click', () => location.reload());
      document.body.appendChild(bar);
    }
  }
  checkVersion();
  setInterval(checkVersion, 300000);

  // ---------------------------------------------------------------
  // 57 · Thème clair, 58 · taille du texte, 14 · mode session RP
  // ---------------------------------------------------------------
  const PREF_KEY = 'vs_rp_prefs';
  const prefs = () => LS.get(PREF_KEY, { light: false, size: 0, session: false });
  function applyPrefs() {
    const p = prefs();
    document.body.classList.toggle('rpx-light', !!p.light);
    document.body.classList.toggle('rpx-session', !!p.session);
    document.body.dataset.rpxSize = String(p.size || 0);
  }
  function setPref(k, v) { const p = prefs(); p[k] = v; LS.set(PREF_KEY, p); applyPrefs(); }
  if (document.body) applyPrefs(); else document.addEventListener('DOMContentLoaded', applyPrefs);

  // ---------------------------------------------------------------
  // 11 · Mon poste (tiroir), outils de direction (44, 51, 52, 55)
  // ---------------------------------------------------------------
  function dock() {
    if ($('#rpx-dock') || !ctx() || ctx().banned) return;
    const d = document.createElement('div');
    d.id = 'rpx-dock';
    d.innerHTML = `<button type="button" data-a="post">Mon poste</button><button type="button" data-a="search" title="Rechercher (Ctrl K)">Rechercher <span class="rpx-kbd">Ctrl K</span></button><button type="button" data-a="help" aria-label="Aide et raccourcis">?</button>`;
    document.body.appendChild(d);
    $('[data-a="post"]', d).addEventListener('click', openPost);
    $('[data-a="search"]', d).addEventListener('click', openPalette);
    $('[data-a="help"]', d).addEventListener('click', showHelp);
  }
  async function openPost() {
    $('#rpx-drawer')?.remove();
    const dr = document.createElement('aside');
    dr.id = 'rpx-drawer';
    dr.setAttribute('aria-label', 'Mon poste');
    dr.innerHTML = '<div class="rpx-dr-head"><span>Mon poste</span><button type="button" class="rpx-x" aria-label="Fermer">×</button></div><div class="rpx-dr-body"><div class="rpx-empty">Chargement…</div></div>';
    document.body.appendChild(dr);
    const close = () => { dr.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape' && !$('.rpx-modal-back')) close(); };
    document.addEventListener('keydown', onKey, true);
    $('.rpx-x', dr).addEventListener('click', close);
    const body = $('.rpx-dr-body', dr);
    const home = z17() ? null : await api('/api/rp/x/home').catch(() => null);
    const p = prefs();
    const chars = home?.characters || (ctx()?.characters || []).map((c) => ({ ...c, director: false }));
    const dirDepts = chars.filter((c) => c.director);
    const list = (arr, empty, fn) => (arr.length ? `<div class="rpx-rows">${arr.map(fn).join('')}</div>` : `<div class="rpx-empty">${empty}</div>`);
    body.innerHTML = `
      <section><h4>Mes personnages</h4>${list(chars, 'Aucun personnage actif.', (c) => `<button type="button" class="rpx-row link" data-enter="${esc(c.deptId)}"><span><b>${esc(c.name)}</b><small>${esc(deptName(c.deptId))} · ${esc(c.rank || '-')}${c.accreditation ? ` · niveau ${c.accreditation}` : ''}${c.director ? ' · direction' : ''}</small></span><span>›</span></button>`)}</section>
      ${home ? `<section><h4>À faire</h4>${list(home.tasks || [], 'Rien en attente.', (t) => `<button type="button" class="rpx-row link" data-enter="${esc(t.deptId)}"><span>${esc(t.text)}</span><span>›</span></button>`)}</section>` : ''}
      ${home ? `<section><h4>Mes derniers rapports</h4>${list(home.mine || [], 'Aucun rapport rédigé.', (m) => `<div class="rpx-row"><span><b>${esc(m.title)}</b><small>${esc(m.label)} · ${esc(fmtDate(m.createdAt))}</small></span></div>`)}</section>` : ''}
      <section><h4>Favoris</h4>${list(favs(), 'Ajoute un document avec ☆ Favori.', (f, i) => `<button type="button" class="rpx-row link" data-fav="${i}"><span><b>${esc(f.label)}</b><small>${esc(deptName(f.d))}</small></span><span>›</span></button>`)}</section>
      <section><h4>Vu récemment</h4>${list(LS.get(REC_KEY, []), 'Rien pour l\'instant.', (f, i) => `<button type="button" class="rpx-row link" data-rec="${i}"><span><b>${esc(f.label)}</b><small>${esc(deptName(f.d))} · ${esc(relTime(f.at))}</small></span><span>›</span></button>`)}</section>
      ${dirDepts.length ? `<section><h4>Direction</h4>${dirDepts.map((c) => `<div class="rpx-dir"><b>${esc(deptName(c.deptId))}</b><div class="rpx-dir-btns">
          <button type="button" class="rpx-tool" data-dir="audit" data-d="${esc(c.deptId)}">Journal</button>
          <button type="button" class="rpx-tool" data-dir="trash" data-d="${esc(c.deptId)}">Corbeille</button>
          <button type="button" class="rpx-tool" data-dir="temp" data-d="${esc(c.deptId)}">Accès temporaire</button>
          <button type="button" class="rpx-tool" data-dir="mut" data-d="${esc(c.deptId)}">Mutations</button>
        </div></div>`).join('')}</section>` : ''}
      <section><h4>Affichage</h4>
        <label class="rpx-switch"><input type="checkbox" data-pref="light"${p.light ? ' checked' : ''}> Thème clair</label>
        <label class="rpx-switch"><input type="checkbox" data-pref="session"${p.session ? ' checked' : ''}> Mode session RP (grand texte, sans colonne latérale)</label>
        <div class="rpx-seg" role="group" aria-label="Taille du texte">${['Normal', 'Grand', 'Très grand'].map((l, i) => `<button type="button" data-size="${i}" class="${(p.size || 0) === i ? 'on' : ''}">${l}</button>`).join('')}</div>
      </section>`;
    window.RPX.installSection?.(body);
    $$('[data-enter]', body).forEach((b) => b.addEventListener('click', () => { close(); window.enterTerminal(b.dataset.enter); }));
    $$('[data-fav]', body).forEach((b) => b.addEventListener('click', () => { close(); openItem(favs()[Number(b.dataset.fav)]); }));
    $$('[data-rec]', body).forEach((b) => b.addEventListener('click', () => { close(); openItem(LS.get(REC_KEY, [])[Number(b.dataset.rec)]); }));
    $$('[data-pref]', body).forEach((i) => i.addEventListener('change', () => setPref(i.dataset.pref, i.checked)));
    $$('[data-size]', body).forEach((b) => b.addEventListener('click', () => { setPref('size', Number(b.dataset.size)); $$('[data-size]', body).forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('[data-dir]', body).forEach((b) => b.addEventListener('click', () => DIR_TOOLS[b.dataset.dir](b.dataset.d)));
  }
  const DIR_TOOLS = {
    async audit(deptId) {
      const data = await api(`/api/rp/x/audit?dept=${encodeURIComponent(deptId)}`).catch((e) => { toast(errText(e), 'error'); return null; });
      if (!data) return;
      dialog({ title: `Journal · ${deptName(deptId)}`, wide: true, body: data.entries.length ? `<table class="rpx-table"><thead><tr><th>Date</th><th>Qui</th><th>Action</th><th>Élément</th></tr></thead><tbody>${data.entries.map((e) => `<tr><td>${esc(fmtDateTime(e.at))}</td><td>${esc(e.who || '-')}</td><td>${esc(e.action)}</td><td>${esc(e.title || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="rpx-p">Aucune action notée pour l\'instant.</p>', actions: [{ label: 'Fermer' }] });
    },
    async trash(deptId) {
      const data = await api(`/api/rp/x/trash?dept=${encodeURIComponent(deptId)}`).catch((e) => { toast(errText(e), 'error'); return null; });
      if (!data) return;
      dialog({
        title: `Corbeille · ${deptName(deptId)}`, wide: true,
        body: data.items.length ? `<p class="rpx-p">Un document ou un rapport retiré reste ici 30 jours.</p><div class="rpx-rows">${data.items.map((t) => `<div class="rpx-row"><span><b>${esc(t.title || '(sans titre)')}</b><small>${esc(t.label)} · supprimé ${esc(relTime(t.at))}${t.removedBy ? ` par ${esc(t.removedBy)}` : ''}${t.reason ? ` · motif : ${esc(t.reason)}` : ''} · effacé le ${esc(fmtDate(t.expiresAt))}</small></span><button type="button" class="btn small" data-restore="${esc(t.id)}">Restaurer</button></div>`).join('')}</div>` : '<p class="rpx-p">La corbeille est vide.</p>',
        actions: [{ label: 'Fermer' }],
        onMount: (back) => $$('[data-restore]', back).forEach((b) => b.addEventListener('click', async () => {
          b.disabled = true;
          try { await api(`/api/rp/x/trash/${encodeURIComponent(b.dataset.restore)}/restore`, { method: 'POST' }); b.closest('.rpx-row').remove(); toast('Document restauré.', 'success'); if (state.dept === deptId) reloadTab(); } catch (e) { toast(errText(e), 'error'); b.disabled = false; }
        })),
      });
    },
    async temp(deptId) {
      const data = await api(`/api/rp/x/temp-access?dept=${encodeURIComponent(deptId)}`).catch((e) => { toast(errText(e), 'error'); return null; });
      if (!data) return;
      dialog({
        title: `Accès temporaire · ${deptName(deptId)}`,
        body: `<p class="rpx-p">Donne une accréditation plus haute à un agent pour une durée limitée (Docs DS et Mon poste).</p>
          ${data.grants.length ? `<div class="rpx-rows">${data.grants.map((g) => `<div class="rpx-row"><span><b>${esc(g.name)}</b><small>Niveau ${g.accreditation} jusqu'au ${esc(fmtDateTime(g.until))} · par ${esc(g.byName)}</small></span></div>`).join('')}</div>` : ''}
          <div class="rpx-grid3"><div><label class="rpx-lbl" for="rpx-ta-n">Agent</label><input class="rpx-in" id="rpx-ta-n" placeholder="Nom RP ou pseudo"></div>
          <div><label class="rpx-lbl" for="rpx-ta-l">Niveau</label><select class="rpx-in" id="rpx-ta-l">${[1, 2, 3, 4].map((n) => `<option value="${n}"${n === 3 ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
          <div><label class="rpx-lbl" for="rpx-ta-h">Durée</label><select class="rpx-in" id="rpx-ta-h"><option value="2">2 h</option><option value="12">12 h</option><option value="24" selected>24 h</option><option value="72">3 jours</option></select></div></div>`,
        actions: [{ label: 'Fermer', ghost: true }, {
          label: 'Donner l\'accès',
          run: async (back) => {
            await api('/api/rp/x/temp-access', { method: 'POST', body: { deptId, name: $('#rpx-ta-n', back).value, accreditation: $('#rpx-ta-l', back).value, hours: $('#rpx-ta-h', back).value } });
            toast('Accès temporaire donné.', 'success');
            return true;
          },
        }],
      });
    },
    async mut() {
      const data = await api('/api/rp/x/mutations').catch((e) => { toast(errText(e), 'error'); return null; });
      if (!data) return;
      dialog({ title: 'Registre des mutations de division', wide: true, body: data.entries.length ? `<table class="rpx-table"><thead><tr><th>Date</th><th>Département</th><th>Agent</th><th>Avant</th><th>Après</th></tr></thead><tbody>${data.entries.map((e) => `<tr><td>${esc(fmtDateTime(e.changedAt))}</td><td>${esc(deptName(e.deptId))}</td><td>${esc(e.username)}</td><td>${esc(e.oldDivision || '-')}</td><td>${esc(e.newDivision || '-')}</td></tr>`).join('')}</tbody></table>` : '<p class="rpx-p">Aucune mutation enregistrée.</p>', actions: [{ label: 'Fermer' }] });
    },
  };

  // ---------------------------------------------------------------
  // 60 · Premiers pas (une fois par département)
  // ---------------------------------------------------------------
  const HELP_KEY = 'vs_rp_onboard';
  const TAB_HELP = {
    bulletin: 'les annonces de ta direction', effectifs: 'qui fait partie du département',
    'sec-reports': 'rédiger un rapport', 'sec-zc': 'la Zone Carcérale et ses cellules', 'sec-docs': 'les procédures (selon ton accréditation)',
    'sec-service': 'prendre et finir ton service', 'sec-eit': 'demander une intervention EIT', 'sec-reinforcement': 'demander du renfort',
    'med-records': 'les fiches des patients', 'med-documents': 'les protocoles médicaux', 'rdv': 'les rendez-vous',
    'sci-pcs': 'les rapports PCS', 'sci-experience': 'les expériences et leurs demandes',
    'adm-documents': 'les documents administratifs', 'adm-div-bji': 'les enquêtes et le casier', 'adm-div-rh': 'les fiches RH',
  };
  function onboarding(deptId, tabs) {
    const seen = LS.get(HELP_KEY, {});
    if (seen[deptId] || $('#rpx-onboard')) return;
    const known = tabs.filter((t) => TAB_HELP[t.id]).slice(0, 6);
    if (!known.length) return;
    const card = document.createElement('div');
    card.id = 'rpx-onboard';
    card.innerHTML = `<div class="rpx-ob-head"><b>Premiers pas · ${esc(deptName(deptId))}</b><button type="button" class="btn small">Compris</button></div>
      <div class="rpx-ob-grid">${known.map((t) => `<button type="button" data-t="${esc(t.id)}"><b>${esc(t.label)}</b><small>${esc(TAB_HELP[t.id])}</small></button>`).join('')}</div>
      <div class="rpx-ob-foot">Astuce : <span class="rpx-kbd">Ctrl K</span> cherche partout, <span class="rpx-kbd">?</span> affiche les raccourcis.</div>`;
    const tabsEl = $('.terminal-tabs');
    tabsEl?.insertAdjacentElement('afterend', card);
    const done = () => { seen[deptId] = Date.now(); LS.set(HELP_KEY, seen); card.remove(); };
    $('.rpx-ob-head button', card).addEventListener('click', done);
    $$('[data-t]', card).forEach((b) => b.addEventListener('click', () => { done(); $(`.terminal-tab[data-tab="${CSS.escape(b.dataset.t)}"]`)?.click(); }));
  }

  // ---------------------------------------------------------------
  // Terminal : lien, lecture seule, onglets
  // ---------------------------------------------------------------
  function terminalTools(deptId) {
    const grp = $('.terminal-status-group');
    if (grp && !$('#rpx-copy-link', grp)) {
      const b = document.createElement('button');
      b.id = 'rpx-copy-link'; b.type = 'button'; b.className = 'rpx-mini'; b.textContent = 'Copier le lien';
      b.addEventListener('click', () => copy(currentLink()));
      grp.appendChild(b);
    }
    // 46 · FIM en lecture seule sur la Zone-17
    if (z17() && ctx()?.readOnly && !$('#rpx-readonly')) {
      $('.terminal-tabs')?.insertAdjacentHTML('beforebegin', '<div id="rpx-readonly" class="rpx-band info">Accès FIM en lecture seule : tu consultes la Zone-17 sans pouvoir y créer ou modifier quoi que ce soit.</div>');
    }
  }

  // ---------------------------------------------------------------
  // Boucle d'amélioration du contenu de l'onglet
  // ---------------------------------------------------------------
  let enhanceTimer = null;
  function enhance() {
    clearTimeout(enhanceTimer);
    enhanceTimer = setTimeout(() => {
      const main = $('#terminal-main');
      if (!main || $('.center-msg', main)) return;
      resolvePendingItem();
      enhanceArticle(main);
      enhanceForms(main);
      offerDrafts(main);
      enhanceExports(main);
      renderImages(main);
      state.enhancers.forEach((fn) => { try { fn(main, state); } catch (e) { console.error('[RPX]', e); } });
    }, 60);
  }
  // Les changements faits par nos propres ajouts (compte à rebours, panneaux) ne relancent rien.
  const ours = (n) => n && n.nodeType === 1 && (n.closest?.('.rpx-panel, .rpx-annot, .rpx-ticket, .rpx-ta-tools, .rpx-mention, .rpx-doc-tools, .rpx-draft, .rpx-steps') || /^rpx-/.test(n.className || ''));
  const observer = new MutationObserver((records) => {
    if (records.every((r) => ours(r.target.nodeType === 1 ? r.target : r.target.parentElement) || [...r.addedNodes].every(ours) && r.addedNodes.length)) return;
    enhance();
  });

  function onTerminal(deptId, tabs) {
    // Sorti de la plateforme d'évaluation : actualiser la page ne doit plus y ramener.
    if (new URLSearchParams(location.search).has('evaluations')) history.replaceState(null, '', location.pathname + location.hash);
    state.dept = deptId;
    state.tabs = tabs || [];
    wrapDocToc();
    dock();
    statusBanner();
    terminalTools(deptId);
    loadUnread(deptId);
    onboarding(deptId, state.tabs);
    const main = $('#terminal-main');
    if (main) { observer.disconnect(); observer.observe(main, { childList: true, subtree: true }); }
    state.enhancers.forEach((fn) => { try { fn.onTerminal?.(deptId, state); } catch (e) { console.error('[RPX]', e); } });
  }
  function onTab(deptId, tabId) {
    state.dept = deptId;
    state.tab = tabId;
    lastLoad = Date.now();
    if (!state.pending || state.pending.d !== deptId) writeHash({ s: z17() ? 'zone17' : 'site15', d: deptId, t: tabId });
    markSeen(deptId, tabId);
    refreshChip();
    $(`.terminal-tab[data-tab="${CSS.escape(tabId)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    enhance();
  }
  // Hub et menus (hors terminal) : barre d'outils et bandeau de statut seulement.
  const rootObserver = new MutationObserver(() => {
    if (!ctx()) return;
    dock();
    if (!$('.terminal-screen')) { state.dept = null; state.tab = null; state.tabs = []; }
    state.enhancers.forEach((fn) => { try { fn.onRoot?.(state); } catch (e) { console.error('[RPX]', e); } });
  });
  document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('main-root');
    if (root) rootObserver.observe(root, { childList: true });
    statusBanner();
  });

  window.RPX = {
    startTab, onTerminal, onTab, openHash,
    addEnhancer(fn) { state.enhancers.push(fn); },
    // outils partagés avec rp/upgrades-depts.js
    util: { $, $$, esc, fold, LS, api, toast, dialog, ask, errText, fmtDate, fmtDateTime, relTime, printDoc, reloadTab, isS15Dept, deptName, copy, DEPTS, mdTools, showVersions, toWebp, insertAt },
    state,
  };
})();
