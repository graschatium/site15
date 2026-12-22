// Zone-17 « Onyx » : écrans propres à la Zone-17 dans l'intranet unique /rp/.
// Documents classifiés, rapports de recherche, registre des incidents,
// registres de département (modèles renvoyés par /api/z17/meta), guichet
// des demandes et niveaux d'accréditation. Tout le reste (connexion, choix du département,
// bulletin, effectifs, annuaire, messagerie) est l'intranet commun.
// Le rendu se fait dans un conteneur .z17m (styles dans rp/zone17-theme.css).
(function () {
  'use strict';
  let host = null; // { api, toast, getContext, getMeta }
  let ctx = null;
  let meta = null;
  const sync = () => { ctx = host.getContext(); meta = host.getMeta() || {}; };

  const esc = (s) => (s ?? '').toString().replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
  const fmtDateTime = (ms) => (ms ? new Date(ms).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
  function md(text) {
    if (!text) return '';
    if (window.marked && window.DOMPurify) return DOMPurify.sanitize(marked.parse(String(text)));
    return `<p>${esc(text).replace(/\n/g, '<br>')}</p>`;
  }
  const toast = (m, t) => host.toast(m, t);
  const api = (path, options = {}) => host.api(path, {
    ...options,
    ...(options.body && typeof options.body !== 'string' ? { body: JSON.stringify(options.body) } : {}),
  });
  const ERRORS = {
    forbidden: 'Accès refusé.',
    no_character: 'Aucun personnage Zone-17 actif.',
    not_your_character: "Ce personnage n'est pas le tien.",
    not_found: 'Introuvable (ou classifié au-dessus de ton niveau).',
    title_required: 'Le titre est obligatoire.',
    classification_too_high: 'Tu ne peux pas classer au-dessus de ton propre niveau.',
    invalid_level: 'Niveau invalide.',
    invalid_severity: 'Gravité invalide.',
    invalid_status: 'Statut invalide.',
    invalid_decision: 'Décision invalide.',
    note_required: 'Ajoute une note ou un changement de statut.',
    missing_fields: 'Champs manquants.',
    internal_error: 'Erreur du serveur, réessaie plus tard.',
  };
  const errText = (err) => ERRORS[err.message] || err.message || 'Erreur inconnue.';

  const I = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"${extra}>${d}</svg>`;
  const ICONS = {
    back: I('<path d="M15 18l-6-6 6-6"/>', ' stroke-width="2"'),
    plus: I('<path d="M12 5v14M5 12h14"/>', ' stroke-width="2"'),
    info: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 8v.01M12 11v5"/>'),
  };

  const deptName = (id) => window.Z17?.dept(id)?.name || ctx?.depts?.find((d) => d.deptId === id)?.name || id;
  const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  // Même règle que zone17Ranks.js (bot) : libellé le plus long d'abord.
  function accreditationOf(deptId, rank) {
    const grid = (meta?.ranks || {})[deptId];
    if (!grid) return null;
    const r = fold(rank);
    if (!r) return 0;
    const sorted = [...grid].sort((a, b) => b.label.length - a.label.length);
    const hit = sorted.find((x) => fold(x.label) === r) || sorted.find((x) => r.includes(fold(x.label)));
    return hit ? hit.accreditation : 0;
  }
  function accredHtml(n, label = 'NIV') {
    if (n === null || n === undefined) return '';
    const pips = [1, 2, 3, 4].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('');
    return `<span class="accred l${n}" title="Accréditation de niveau ${n}"><span class="pips">${pips}</span>${label} <b>${n}</b></span>`;
  }
  const levelLabel = (l) => (l === 'Surface' ? 'Surface' : `Niveau ${l}`);
  const classifHtml = (n) => `<span class="classif c${n || 0}" title="Lisible à partir de l'accréditation ${n || 0}">CLASSIF. ${n || 0}</span>`;
  function classificationOptions(selected = 0) {
    const max = ctx?.accreditation ?? 0;
    return [0, 1, 2, 3, 4].filter((n) => n <= max).map((n) => `<option value="${n}"${n === Number(selected) ? ' selected' : ''}>Niveau ${n}${n === 0 ? ', tout le personnel' : ''}</option>`).join('');
  }

  // ---- Documents de département (classifiés)
  async function mountDocs(el, deptId, editing = null) {
    el.innerHTML = '<div class="empty">Chargement…</div>';
    let data;
    try { data = await api(`/api/z17/depts/${encodeURIComponent(deptId)}/docs`); } catch (err) { el.innerHTML = `<div class="empty">${esc(errText(err))}</div>`; return; }
    const docs = data.docs || [];
    const current = editing === 'new' ? {} : docs.find((d) => d.id === editing) || null;
    const form = current ? `<div class="panel" style="margin-bottom:18px;"><div class="panel-head"><h2>${editing === 'new' ? 'Nouveau document' : 'Modifier le document'}</h2></div><div class="panel-body">
      <form class="form" id="doc-form">
        <div class="field"><label for="doc-title">Titre</label><input type="text" id="doc-title" maxlength="200" required value="${esc(current.title || '')}"></div>
        <div class="two">
          <div class="field"><label for="doc-classif">Classification</label><select id="doc-classif">${classificationOptions(current.classification || 0)}</select><div class="hint">Seul le personnel de ce niveau ou plus pourra le lire.</div></div>
          <div class="field"><label>&nbsp;</label><label class="check"><input type="checkbox" id="doc-pin"${current.pinned ? ' checked' : ''}> Épingler en haut</label></div>
        </div>
        <div class="field"><label for="doc-content">Contenu</label><textarea id="doc-content" style="min-height:220px;" placeholder="Markdown accepté">${esc(current.content || '')}</textarea></div>
        <div class="form-actions"><button class="btn ghost small" type="button" id="doc-cancel">Annuler</button><button class="btn small" type="submit">Enregistrer</button></div>
      </form></div></div>` : '';
    el.innerHTML = `<div class="toolbar"><span class="eyebrow">Documents du département</span><span class="spacer"></span>
        ${data.canPublish && !current ? `<button class="btn small" id="doc-new" type="button">${ICONS.plus} Nouveau document</button>` : ''}</div>
      ${form}
      <div class="panel">${docs.length ? docs.map((d) => `<div class="doc">
        <div class="doc-head"><h3>${d.pinned ? '📌 ' : ''}${esc(d.title)}</h3>${classifHtml(d.classification)}</div>
        <div class="doc-meta">${esc(d.authorName)} · ${fmtDate(d.createdAt)}${d.updatedAt && d.updatedAt !== d.createdAt ? ` · modifié le ${fmtDate(d.updatedAt)}` : ''}</div>
        <div class="md">${md(d.content)}</div>
        ${d.canEdit ? `<div class="doc-actions"><button class="btn ghost small" data-edit="${esc(d.id)}" type="button">Modifier</button><button class="btn danger small" data-del="${esc(d.id)}" type="button">Supprimer</button></div>` : ''}
      </div>`).join('') : '<div class="empty">Aucun document visible à ton niveau.</div>'}</div>`;
    document.getElementById('doc-new')?.addEventListener('click', () => mountDocs(el, deptId, 'new'));
    document.getElementById('doc-cancel')?.addEventListener('click', () => mountDocs(el, deptId));
    el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => mountDocs(el, deptId, b.dataset.edit)));
    el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Supprimer ce document ?')) return;
      try { await api(`/api/z17/depts/${encodeURIComponent(deptId)}/docs/${encodeURIComponent(b.dataset.del)}`, { method: 'DELETE' }); toast('Document supprimé.', 'success'); mountDocs(el, deptId); } catch (err) { toast(errText(err), 'error'); }
    }));
    document.getElementById('doc-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { title: document.getElementById('doc-title').value, classification: Number(document.getElementById('doc-classif').value), pinned: document.getElementById('doc-pin').checked, content: document.getElementById('doc-content').value };
      const btn = e.submitter; btn.disabled = true;
      try {
        if (editing === 'new') await api(`/api/z17/depts/${encodeURIComponent(deptId)}/docs`, { method: 'POST', body });
        else await api(`/api/z17/depts/${encodeURIComponent(deptId)}/docs/${encodeURIComponent(editing)}`, { method: 'PATCH', body });
        toast('Document enregistré.', 'success');
        mountDocs(el, deptId);
      } catch (err) { toast(errText(err), 'error'); btn.disabled = false; }
    });
  }

  // ---- Rapports de recherche
  const REPORT_STATUS = { brouillon: 'Brouillon', soumis: 'Soumis', valide: 'Validé', rejete: 'Rejeté' };
  async function mountReports(el, filter = 'all') {
    el.innerHTML = '<div class="empty">Chargement…</div>';
    let data;
    try { data = await api('/api/z17/research-reports'); } catch (err) { el.innerHTML = `<div class="empty">${esc(errText(err))}</div>`; return; }
    let list = data.reports || [];
    if (filter === 'mine') list = list.filter((r) => r.isMine);
    if (filter === 'review') list = list.filter((r) => r.canReview);
    const seg = [['all', 'Tous'], ['mine', 'Mes rapports'], ...(data.canReview ? [['review', 'À valider']] : [])];
    el.innerHTML = `<div class="toolbar">
        <div class="seg">${seg.map(([id, l]) => `<button type="button" data-f="${id}" class="${id === filter ? 'active' : ''}">${l}</button>`).join('')}</div>
        <span class="spacer"></span>
        ${data.canWrite ? `<button class="btn small" id="rep-new" type="button">${ICONS.plus} Nouveau rapport</button>` : ''}
      </div>
      <div class="panel"><div class="rows">${list.length ? list.map((r) => `<div class="row clickable" data-open="${esc(r.id)}" tabindex="0">
          <span class="ref">${esc(r.reference)}</span>
          <div class="main"><div class="t">${esc(r.title)}</div><div class="s">${esc(r.fields?.subject || '-')} · ${esc(r.authorName)} · ${fmtDate(r.createdAt)}</div></div>
          ${classifHtml(r.classification)}<span class="chip ${esc(r.status)}">${esc(REPORT_STATUS[r.status] || r.status)}</span>
        </div>`).join('') : '<div class="empty">Aucun rapport visible à ton niveau.</div>'}</div></div>`;
    el.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => mountReports(el, b.dataset.f)));
    document.getElementById('rep-new')?.addEventListener('click', () => mountReportForm(el, null));
    el.querySelectorAll('[data-open]').forEach((r) => {
      const open = () => mountReport(el, r.dataset.open);
      r.addEventListener('click', open);
      r.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  }

  async function mountReport(el, id) {
    el.innerHTML = '<div class="empty">Chargement…</div>';
    let r;
    try { r = (await api(`/api/z17/research-reports/${encodeURIComponent(id)}`)).report; } catch (err) { el.innerHTML = `<div class="empty">${esc(errText(err))}</div>`; return; }
    const tpl = meta.reportTemplate;
    const canDelete = (r.isMine && r.status === 'brouillon' && !ctx.readOnly) || ctx.isZoneDirector;
    el.innerHTML = `<button class="crumb" id="rep-back" type="button">${ICONS.back} Tous les rapports</button>
      <article class="report">
        <div class="report-head"><span class="ref mono" style="color:var(--ink-faint); font-size:12px;">${esc(r.reference)}</span>${classifHtml(r.classification)}<span class="chip ${esc(r.status)}">${esc(REPORT_STATUS[r.status] || r.status)}</span><h2>${esc(r.title)}</h2></div>
        <dl class="report-facts">
          ${tpl.fields.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(r.fields?.[f.key] || '-')}</dd></div>`).join('')}
          <div><dt>Auteur</dt><dd>${esc(r.authorName)}</dd></div>
          <div><dt>Créé le</dt><dd>${fmtDate(r.createdAt)}</dd></div>
          ${r.reviewerName ? `<div><dt>Examiné par</dt><dd>${esc(r.reviewerName)} · ${fmtDate(r.reviewedAt)}</dd></div>` : ''}
        </dl>
        ${r.reviewNote ? `<div class="notice">${ICONS.info}<div><strong>Avis de validation :</strong> ${esc(r.reviewNote)}</div></div>` : ''}
        ${tpl.sections.map((s) => `<section class="report-section"><h3>${esc(s.label)}</h3><div class="md">${md(r.sections?.[s.key]) || '<p style="color:var(--ink-faint)">-</p>'}</div></section>`).join('')}
        <div class="form-actions" style="margin-top:24px; justify-content:flex-start;">
          ${r.canEdit ? '<button class="btn ghost small" id="rep-edit" type="button">Modifier</button>' : ''}
          ${r.isMine && r.status === 'brouillon' && !ctx.readOnly ? '<button class="btn small" id="rep-submit" type="button">Soumettre pour validation</button>' : ''}
          ${canDelete ? '<button class="btn danger small" id="rep-del" type="button">Supprimer</button>' : ''}
        </div>
        ${r.canReview ? `<div class="review-box"><form class="form" id="rep-review">
          <div class="field"><label for="rev-note">Avis (facultatif pour une validation, conseillé pour un rejet)</label><textarea id="rev-note" maxlength="2000" style="min-height:80px;"></textarea></div>
          <div class="form-actions"><button class="btn danger small" type="submit" value="rejete">Rejeter</button><button class="btn small" type="submit" value="valide">Valider le rapport</button></div>
        </form></div>` : ''}
      </article>`;
    document.getElementById('rep-back').addEventListener('click', () => mountReports(el));
    document.getElementById('rep-edit')?.addEventListener('click', () => mountReportForm(el, r));
    document.getElementById('rep-submit')?.addEventListener('click', async () => {
      try { await api(`/api/z17/research-reports/${encodeURIComponent(r.id)}/submit`, { method: 'POST' }); toast('Rapport soumis.', 'success'); mountReport(el, r.id); } catch (err) { toast(errText(err), 'error'); }
    });
    document.getElementById('rep-del')?.addEventListener('click', async () => {
      if (!confirm('Supprimer ce rapport ?')) return;
      try { await api(`/api/z17/research-reports/${encodeURIComponent(r.id)}`, { method: 'DELETE' }); toast('Rapport supprimé.', 'success'); mountReports(el); } catch (err) { toast(errText(err), 'error'); }
    });
    document.getElementById('rep-review')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const decision = e.submitter.value;
      if (decision === 'rejete' && !confirm('Rejeter ce rapport ?')) return;
      try { await api(`/api/z17/research-reports/${encodeURIComponent(r.id)}/review`, { method: 'POST', body: { decision, note: document.getElementById('rev-note').value } }); toast(decision === 'valide' ? 'Rapport validé.' : 'Rapport rejeté.', 'success'); mountReport(el, r.id); } catch (err) { toast(errText(err), 'error'); }
    });
  }

  function mountReportForm(el, existing) {
    const tpl = meta.reportTemplate;
    const r = existing || {};
    el.innerHTML = `<button class="crumb" id="rep-back" type="button">${ICONS.back} ${existing ? 'Retour au rapport' : 'Tous les rapports'}</button>
      <div class="panel report"><div class="panel-head"><h2>${existing ? 'Modifier le rapport' : esc(tpl.title)}</h2>${existing ? `<span class="count">${esc(r.reference)}</span>` : ''}</div><div class="panel-body">
      <form class="form" id="rep-form">
        <div class="field"><label for="rep-title">Titre du rapport</label><input type="text" id="rep-title" maxlength="200" required value="${esc(r.title || '')}"></div>
        <div class="two">
          ${tpl.fields.map((f) => `<div class="field"><label for="rf-${esc(f.key)}">${esc(f.label)}</label><input type="text" id="rf-${esc(f.key)}" maxlength="${f.maxLength || 200}" value="${esc(r.fields?.[f.key] || '')}"><div class="hint">${esc(f.hint || '')}</div></div>`).join('')}
        </div>
        <div class="field" style="max-width:340px;"><label for="rep-classif">Classification</label><select id="rep-classif">${classificationOptions(r.classification || 0)}</select></div>
        ${tpl.sections.map((s) => `<div class="field"><label for="rs-${esc(s.key)}">${esc(s.label)}</label><textarea id="rs-${esc(s.key)}" placeholder="${esc(s.hint || '')}">${esc(r.sections?.[s.key] || '')}</textarea></div>`).join('')}
        <div class="form-actions"><button class="btn ghost small" type="button" id="rep-cancel">Annuler</button><button class="btn small" type="submit">${existing ? 'Enregistrer' : 'Enregistrer le brouillon'}</button></div>
      </form></div></div>`;
    const back = () => (existing ? mountReport(el, existing.id) : mountReports(el));
    document.getElementById('rep-back').addEventListener('click', back);
    document.getElementById('rep-cancel').addEventListener('click', back);
    document.getElementById('rep-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        title: document.getElementById('rep-title').value,
        classification: Number(document.getElementById('rep-classif').value),
        fields: Object.fromEntries(tpl.fields.map((f) => [f.key, document.getElementById(`rf-${f.key}`).value])),
        sections: Object.fromEntries(tpl.sections.map((s) => [s.key, document.getElementById(`rs-${s.key}`).value])),
      };
      const btn = e.submitter; btn.disabled = true;
      try {
        if (existing) { await api(`/api/z17/research-reports/${encodeURIComponent(existing.id)}`, { method: 'PATCH', body }); toast('Rapport enregistré.', 'success'); mountReport(el, existing.id); }
        else { const { id } = await api('/api/z17/research-reports', { method: 'POST', body }); toast('Brouillon enregistré. Soumets-le quand il est prêt.', 'success'); mountReport(el, id); }
      } catch (err) { toast(errText(err), 'error'); btn.disabled = false; }
    });
  }

  // ---- Registre des incidents
  const INC_STATUS = { ouvert: 'Ouvert', en_cours: 'En cours', clos: 'Clos' };
  const INC_SEV = { mineur: 'Mineur', modere: 'Modéré', majeur: 'Majeur', critique: 'Critique' };
  async function mountIncidents(el, filter = 'open') {
    el.innerHTML = '<div class="empty">Chargement…</div>';
    let data;
    try { data = await api('/api/z17/incidents'); } catch (err) { el.innerHTML = `<div class="empty">${esc(errText(err))}</div>`; return; }
    let list = data.incidents || [];
    if (filter === 'open') list = list.filter((i) => i.status !== 'clos');
    if (filter === 'closed') list = list.filter((i) => i.status === 'clos');
    el.innerHTML = `<div class="toolbar">
        <div class="seg">${[['open', 'En cours'], ['closed', 'Clos'], ['all', 'Tous']].map(([id, l]) => `<button type="button" data-f="${id}" class="${id === filter ? 'active' : ''}">${l}</button>`).join('')}</div>
        <span class="spacer"></span>
        ${data.canDeclare ? `<button class="btn small" id="inc-new" type="button">${ICONS.plus} Déclarer un incident</button>` : ''}
      </div>
      <div class="panel"><div class="rows">${list.length ? list.map((i) => `<div class="row clickable" data-open="${esc(i.id)}" tabindex="0">
          <span class="ref">${esc(i.reference)}</span>
          <div class="main"><div class="t">${esc(i.title)}</div><div class="s">${esc(levelLabel(i.level))}${i.location ? ` · ${esc(i.location)}` : ''} · ${esc(i.reportedBy)} · ${fmtDateTime(i.createdAt)}${i.followUps ? ` · ${i.followUps} suivi${i.followUps > 1 ? 's' : ''}` : ''}</div></div>
          <span class="chip sev-${esc(i.severity)}">${esc(INC_SEV[i.severity] || i.severity)}</span>
          <span class="chip ${esc(i.status)}">${esc(INC_STATUS[i.status] || i.status)}</span>
        </div>`).join('') : '<div class="empty">Aucun incident dans cette liste.</div>'}</div></div>`;
    el.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => mountIncidents(el, b.dataset.f)));
    document.getElementById('inc-new')?.addEventListener('click', () => mountIncidentForm(el));
    el.querySelectorAll('[data-open]').forEach((r) => {
      const open = () => mountIncident(el, r.dataset.open, data);
      r.addEventListener('click', open);
      r.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  }

  function mountIncidentForm(el) {
    const inc = meta.incident;
    el.innerHTML = `<button class="crumb" id="inc-back" type="button">${ICONS.back} Registre</button>
      <div class="panel report"><div class="panel-head"><h2>Déclarer un incident</h2></div><div class="panel-body">
      <form class="form" id="inc-form">
        <div class="field"><label for="inc-title">Intitulé</label><input type="text" id="inc-title" maxlength="200" required placeholder="Ex. : Coupure d'alimentation du laboratoire B-4"></div>
        <div class="two">
          <div class="field"><label for="inc-level">Niveau</label><select id="inc-level">${inc.levels.map((l) => `<option value="${esc(l)}">${esc(levelLabel(l))}</option>`).join('')}</select></div>
          <div class="field"><label for="inc-loc">Lieu précis</label><input type="text" id="inc-loc" maxlength="200" placeholder="Ex. : Couloir C, sas 2"></div>
        </div>
        <div class="two">
          <div class="field"><label for="inc-sev">Gravité</label><select id="inc-sev">${inc.severities.map((s) => `<option value="${esc(s)}">${esc(INC_SEV[s] || s)}</option>`).join('')}</select></div>
          <div class="field"><label for="inc-classif">Classification</label><select id="inc-classif">${classificationOptions(0)}</select></div>
        </div>
        <div class="field"><label for="inc-inv">Personnes impliquées</label><input type="text" id="inc-inv" maxlength="2000" placeholder="Noms, matricules…"></div>
        <div class="field"><label for="inc-desc">Description des faits</label><textarea id="inc-desc" style="min-height:160px;" placeholder="Ce qui s'est passé, dans l'ordre, sans interprétation."></textarea></div>
        <div class="form-actions"><button class="btn ghost small" type="button" id="inc-cancel">Annuler</button><button class="btn small" type="submit">Enregistrer la déclaration</button></div>
      </form></div></div>`;
    const back = () => mountIncidents(el);
    document.getElementById('inc-back').addEventListener('click', back);
    document.getElementById('inc-cancel').addEventListener('click', back);
    document.getElementById('inc-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        title: document.getElementById('inc-title').value,
        level: document.getElementById('inc-level').value,
        location: document.getElementById('inc-loc').value,
        severity: document.getElementById('inc-sev').value,
        classification: Number(document.getElementById('inc-classif').value),
        involved: document.getElementById('inc-inv').value,
        description: document.getElementById('inc-desc').value,
      };
      const btn = e.submitter; btn.disabled = true;
      try { const { id } = await api('/api/z17/incidents', { method: 'POST', body }); toast('Incident déclaré.', 'success'); mountIncident(el, id); } catch (err) { toast(errText(err), 'error'); btn.disabled = false; }
    });
  }

  async function mountIncident(el, id, listData) {
    el.innerHTML = '<div class="empty">Chargement…</div>';
    let i, rights = listData;
    try {
      const [one, list] = await Promise.all([api(`/api/z17/incidents/${encodeURIComponent(id)}`), rights ? Promise.resolve(rights) : api('/api/z17/incidents')]);
      i = one.incident; rights = list;
    } catch (err) { el.innerHTML = `<div class="empty">${esc(errText(err))}</div>`; return; }
    const statuses = meta.incident.statuses.filter((s) => s !== i.status && (rights.canClose || (s !== 'clos' && i.status !== 'clos')));
    el.innerHTML = `<button class="crumb" id="inc-back" type="button">${ICONS.back} Registre</button>
      <article class="report">
        <div class="report-head"><span class="ref mono" style="color:var(--ink-faint); font-size:12px;">${esc(i.reference)}</span>${classifHtml(i.classification)}<span class="chip sev-${esc(i.severity)}">${esc(INC_SEV[i.severity] || i.severity)}</span><span class="chip ${esc(i.status)}">${esc(INC_STATUS[i.status] || i.status)}</span><h2>${esc(i.title)}</h2></div>
        <dl class="report-facts">
          <div><dt>Niveau</dt><dd>${esc(levelLabel(i.level))}</dd></div>
          <div><dt>Lieu</dt><dd>${esc(i.location || '-')}</dd></div>
          <div><dt>Déclaré par</dt><dd>${esc(i.reportedBy)}${i.reportedByDeptId ? ` · ${esc(deptName(i.reportedByDeptId))}` : ''}</dd></div>
          <div><dt>Le</dt><dd>${fmtDateTime(i.createdAt)}</dd></div>
          ${i.involved ? `<div style="grid-column:1/-1;"><dt>Personnes impliquées</dt><dd>${esc(i.involved)}</dd></div>` : ''}
        </dl>
        <section class="report-section"><h3>Description</h3><div class="md">${md(i.description) || '<p style="color:var(--ink-faint)">-</p>'}</div></section>
        <section class="report-section"><h3>Suivi</h3>
          ${(i.log || []).length ? `<div class="timeline" style="margin-top:14px;">${i.log.map((l) => `<div class="tl"><div class="when">${fmtDateTime(l.at)} · ${esc(l.by)}${l.status ? ` · statut → ${esc(INC_STATUS[l.status] || l.status)}` : ''}</div>${l.note ? `<div class="what">${esc(l.note)}</div>` : ''}</div>`).join('')}</div>` : '<p class="md" style="color:var(--ink-faint)">Aucun suivi pour l\'instant.</p>'}
        </section>
        ${rights.canFollow ? `<div class="review-box"><form class="form" id="fu-form">
          <div class="field"><label for="fu-note">Ajouter un suivi</label><textarea id="fu-note" maxlength="2000" style="min-height:80px;" placeholder="Mesures prises, constatations…"></textarea></div>
          <div class="two"><div class="field"><label for="fu-status">Changer le statut</label><select id="fu-status"><option value="">Inchangé</option>${statuses.map((s) => `<option value="${esc(s)}">${esc(INC_STATUS[s] || s)}</option>`).join('')}</select></div><div></div></div>
          <div class="form-actions"><button class="btn small" type="submit">Enregistrer le suivi</button></div>
        </form></div>` : ''}
      </article>`;
    document.getElementById('inc-back').addEventListener('click', () => mountIncidents(el));
    document.getElementById('fu-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = document.getElementById('fu-status').value || undefined;
      const btn = e.submitter; btn.disabled = true;
      try { await api(`/api/z17/incidents/${encodeURIComponent(i.id)}/follow-ups`, { method: 'POST', body: { note: document.getElementById('fu-note').value, status } }); toast('Suivi enregistré.', 'success'); mountIncident(el, i.id); } catch (err) { toast(errText(err), 'error'); btn.disabled = false; }
    });
  }


  // ---- Registres de département (rondes, renforts, fiches, expéditions…)
  const registerOf = (deptId, regId) => ((meta?.registers || {})[deptId] || []).find((r) => r.id === regId) || null;
  const statusLabel = (reg, key) => reg.statuses.find((s) => s.key === key)?.label || key;
  // Statut terminé (dernier du cycle ou clôture) ou abandonné (refus,
  // annulation, destruction) : sert au filtre « À traiter » et à la teinte.
  const CANCELLED = /^(refus|annul|detruit)/;
  const DONE = /^(clos|termin|livr|repar|vise|arriv|leve|analyse$|archiv|realis|classe|trait|verifie)/;
  const isDone = (reg, key) => CANCELLED.test(key) || DONE.test(key) || key === reg.statuses[reg.statuses.length - 1].key;
  function statusChip(reg, key) {
    const cls = CANCELLED.test(key) ? 'rejete' : isDone(reg, key) ? 'valide' : key === reg.statuses[0].key ? 'soumis' : 'en_cours';
    return `<span class="chip ${cls}">${esc(statusLabel(reg, key))}</span>`;
  }
  const regPath = (deptId, regId, id = '') => `/api/z17/depts/${encodeURIComponent(deptId)}/registers/${encodeURIComponent(regId)}${id ? `/${encodeURIComponent(id)}` : ''}`;

  // Carte des secteurs d'exploration : une case par secteur, avec le nombre
  // de passages (expéditions, relevés), le dernier statut et la dernière date.
  function sectorMap(reg, list) {
    const by = {};
    list.forEach((r) => {
      const key = String(r.fields?.secteur || '').trim() || 'Secteur non précisé';
      const cur = by[key] || (by[key] = { n: 0, last: null });
      cur.n += 1;
      if (!cur.last || (r.createdAt || 0) > (cur.last.createdAt || 0)) cur.last = r;
    });
    const cells = Object.entries(by).sort((a, b) => (b[1].last?.createdAt || 0) - (a[1].last?.createdAt || 0));
    if (!cells.length) return '<div class="empty">Aucun secteur renseigné pour l\'instant.</div>';
    return `<div class="z17-map">${cells.map(([name, c]) => `<button type="button" class="z17-map-cell" data-open="${esc(c.last.id)}">
        <span class="z17-map-name">${esc(name)}</span>
        <span class="z17-map-n">${c.n} ${c.n > 1 ? 'passages' : 'passage'}</span>
        <span class="z17-map-last">${statusChip(reg, c.last.status)} ${fmtDate(c.last.createdAt)}</span>
      </button>`).join('')}</div>`;
  }
  // Prélèvements des 30 derniers jours, en barres empilées par nature.
  function sampleChart(list) {
    const DAY = 86400000;
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const t0 = start.getTime() - 29 * DAY;
    const natureOf = (r) => String(r.fields?.nature || '').trim() || 'Autre';
    const counts = {};
    list.forEach((r) => { counts[natureOf(r)] = (counts[natureOf(r)] || 0) + 1; });
    const natures = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).slice(0, 5);
    const COLORS = ['#4FD895', '#6E76FF', '#F0A83C', '#4FB8D8', '#D08A3A'];
    const days = Array.from({ length: 30 }, () => ({}));
    list.forEach((r) => {
      const i = Math.floor(((r.createdAt || 0) - t0) / DAY);
      if (i < 0 || i > 29) return;
      const n = natures.includes(natureOf(r)) ? natureOf(r) : natures[natures.length - 1];
      days[i][n] = (days[i][n] || 0) + 1;
    });
    const max = Math.max(1, ...days.map((d) => Object.values(d).reduce((a, b) => a + b, 0)));
    const W = 600; const H = 160; const bw = W / 30;
    const bars = days.map((d, i) => {
      let y = H;
      return natures.map((n, k) => {
        const v = d[n] || 0;
        if (!v) return '';
        const h = (v / max) * (H - 10);
        y -= h;
        return `<rect x="${(i * bw + 2).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${h.toFixed(1)}" fill="${COLORS[k]}"><title>${esc(n)} : ${v} (${new Date(t0 + i * DAY).toLocaleDateString('fr-FR')})</title></rect>`;
      }).join('');
    }).join('');
    const total = days.reduce((a, d) => a + Object.values(d).reduce((x, y) => x + y, 0), 0);
    return `<div class="panel z17-chart">
      <div class="z17-chart-head"><span>Prélèvements des 30 derniers jours</span><b>${total}</b></div>
      <svg viewBox="0 0 ${W} ${H + 18}" role="img" aria-label="Prélèvements par jour sur 30 jours, par nature">
        <line x1="0" y1="${H}" x2="${W}" y2="${H}" stroke="currentColor" stroke-opacity=".25"/>
        ${bars}
        <text x="0" y="${H + 14}" font-size="10" fill="currentColor" opacity=".6">${new Date(t0).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}</text>
        <text x="${W}" y="${H + 14}" font-size="10" fill="currentColor" opacity=".6" text-anchor="end">aujourd'hui</text>
      </svg>
      <div class="z17-chart-legend">${natures.length ? natures.map((n, k) => `<span><i style="background:${COLORS[k]}"></i>${esc(n)}</span>`).join('') : '<span>Aucun prélèvement.</span>'}</div>
    </div>`;
  }

  async function mountRegister(el, deptId, regId, opts = {}) {
    const reg = registerOf(deptId, regId);
    if (!reg) { el.innerHTML = '<div class="empty">Registre indisponible.</div>'; return; }
    el.innerHTML = '<div class="empty">Chargement…</div>';
    let data;
    try { data = await api(regPath(deptId, regId)); } catch (err) { el.innerHTML = `<div class="empty">${esc(errText(err))}</div>`; return; }
    const filter = opts.filter || 'open';
    let list = data.records || [];
    if (filter === 'open') list = list.filter((r) => !isDone(reg, r.status));
    if (filter === 'mine') list = list.filter((r) => r.isMine);
    const segs = [['open', 'À traiter'], ['all', 'Tout'], ['mine', 'Mes dépôts']];
    // Exploration : carte des secteurs. Biosurveillance : courbe des prélèvements.
    const hasMap = deptId === 'z17_exploration' && reg.fields.some((f) => f.key === 'secteur');
    const hasChart = deptId === 'z17_biosurveillance' && regId === 'prelevements';
    if (hasMap) segs.push(['map', 'Carte']);
    if (hasChart) segs.push(['chart', 'Courbe']);
    if (filter === 'map' || filter === 'chart') list = data.records || [];
    el.innerHTML = `${opts.back ? `<button class="crumb" id="reg-crumb" type="button">${ICONS.back} ${esc(opts.back.label)}</button>` : ''}
      <div class="toolbar">
        <span class="eyebrow">${esc(reg.label)} · ${esc(deptName(deptId))}</span>
        <div class="seg" style="margin-left:12px;">${segs.map(([id, l]) => `<button type="button" data-f="${id}" class="${id === filter ? 'active' : ''}">${l}</button>`).join('')}</div>
        <span class="spacer"></span>
        ${data.canCreate ? `<button class="btn small" id="reg-new" type="button">${ICONS.plus} ${esc(reg.title)}</button>` : ''}
      </div>
      ${data.onlyMine ? `<div class="notice">${ICONS.info}<div>Registre du département ${esc(deptName(deptId))} : tu n'y vois que tes propres dépôts.</div></div>` : ''}
      ${filter === 'map' ? sectorMap(reg, list) : filter === 'chart' ? sampleChart(list) : ''}
      <div class="panel"${filter === 'map' || filter === 'chart' ? ' hidden' : ''}><div class="rows">${list.length ? list.map((r) => `<div class="row clickable" data-open="${esc(r.id)}" tabindex="0">
          <span class="ref">${esc(r.reference)}</span>
          <div class="main"><div class="t">${esc(r.title)}</div><div class="s">${reg.fields.slice(0, 2).map((f) => esc(r.fields?.[f.key] || '-')).join(' · ')} · ${esc(r.authorName)} · ${fmtDateTime(r.createdAt)}${r.followUps ? ` · ${r.followUps} suivi${r.followUps > 1 ? 's' : ''}` : ''}</div></div>
          ${r.classification ? classifHtml(r.classification) : ''}${statusChip(reg, r.status)}
        </div>`).join('') : '<div class="empty">Rien dans cette liste.</div>'}</div></div>`;
    document.getElementById('reg-crumb')?.addEventListener('click', opts.back?.go);
    el.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => mountRegister(el, deptId, regId, { ...opts, filter: b.dataset.f })));
    document.getElementById('reg-new')?.addEventListener('click', () => mountRecordForm(el, deptId, regId, null, opts));
    el.querySelectorAll('[data-open]').forEach((r) => {
      const open = () => mountRecord(el, deptId, regId, r.dataset.open, opts);
      r.addEventListener('click', open);
      r.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  }

  function mountRecordForm(el, deptId, regId, existing, opts = {}) {
    const reg = registerOf(deptId, regId);
    const r = existing || {};
    el.innerHTML = `<button class="crumb" id="rec-back" type="button">${ICONS.back} ${existing ? 'Retour' : esc(reg.label)}</button>
      <div class="panel report"><div class="panel-head"><h2>${existing ? `Modifier · ${esc(reg.title)}` : esc(reg.title)}</h2><span class="count">${esc(deptName(deptId))}</span></div><div class="panel-body">
      <form class="form" id="rec-form">
        <div class="field"><label for="rec-title">Intitulé</label><input type="text" id="rec-title" maxlength="200" required value="${esc(r.title || '')}"></div>
        <div class="two">
          ${reg.fields.map((f) => `<div class="field"><label for="rf-${esc(f.key)}">${esc(f.label)}</label><input type="text" id="rf-${esc(f.key)}" maxlength="200" value="${esc(r.fields?.[f.key] || '')}"><div class="hint">${esc(f.hint || '')}</div></div>`).join('')}
          <div class="field"><label for="rec-classif">Classification</label><select id="rec-classif">${classificationOptions(r.classification || 0)}</select></div>
        </div>
        ${reg.sections.map((x) => `<div class="field"><label for="rs-${esc(x.key)}">${esc(x.label)}</label><textarea id="rs-${esc(x.key)}" placeholder="${esc(x.hint || '')}">${esc(r.sections?.[x.key] || '')}</textarea></div>`).join('')}
        <div class="form-actions"><button class="btn ghost small" type="button" id="rec-cancel">Annuler</button><button class="btn small" type="submit">Enregistrer</button></div>
      </form></div></div>`;
    const back = () => (existing ? mountRecord(el, deptId, regId, existing.id, opts) : mountRegister(el, deptId, regId, opts));
    document.getElementById('rec-back').addEventListener('click', back);
    document.getElementById('rec-cancel').addEventListener('click', back);
    document.getElementById('rec-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        title: document.getElementById('rec-title').value,
        classification: Number(document.getElementById('rec-classif').value),
        fields: Object.fromEntries(reg.fields.map((f) => [f.key, document.getElementById(`rf-${f.key}`).value])),
        sections: Object.fromEntries(reg.sections.map((x) => [x.key, document.getElementById(`rs-${x.key}`).value])),
      };
      const btn = e.submitter; btn.disabled = true;
      try {
        if (existing) { await api(regPath(deptId, regId, existing.id), { method: 'PATCH', body }); toast('Enregistré.', 'success'); mountRecord(el, deptId, regId, existing.id, opts); }
        else { const { id } = await api(regPath(deptId, regId), { method: 'POST', body }); toast('Déposé.', 'success'); mountRecord(el, deptId, regId, id, opts); }
      } catch (err) { toast(errText(err), 'error'); btn.disabled = false; }
    });
  }

  async function mountRecord(el, deptId, regId, id, opts = {}) {
    const reg = registerOf(deptId, regId);
    el.innerHTML = '<div class="empty">Chargement…</div>';
    let r;
    try { r = (await api(regPath(deptId, regId, id))).record; } catch (err) { el.innerHTML = `<div class="empty">${esc(errText(err))}</div>`; return; }
    const others = reg.statuses.filter((x) => x.key !== r.status);
    el.innerHTML = `<button class="crumb" id="rec-back" type="button">${ICONS.back} ${esc(reg.label)}</button>
      <article class="report">
        <div class="report-head"><span class="ref mono" style="color:var(--ink-faint); font-size:12px;">${esc(r.reference)}</span>${classifHtml(r.classification)}${statusChip(reg, r.status)}<h2>${esc(r.title)}</h2></div>
        <dl class="report-facts">
          ${reg.fields.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(r.fields?.[f.key] || '-')}</dd></div>`).join('')}
          <div><dt>Déposé par</dt><dd>${esc(r.authorName)}${r.authorDeptId ? ` · ${esc(deptName(r.authorDeptId))}` : ''}</dd></div>
          <div><dt>Le</dt><dd>${fmtDateTime(r.createdAt)}</dd></div>
        </dl>
        ${reg.sections.map((x) => `<section class="report-section"><h3>${esc(x.label)}</h3><div class="md">${md(r.sections?.[x.key]) || '<p style="color:var(--ink-faint)">-</p>'}</div></section>`).join('')}
        <section class="report-section"><h3>Suivi</h3>
          ${(r.log || []).length ? `<div class="timeline" style="margin-top:14px;">${r.log.map((l) => `<div class="tl"><div class="when">${fmtDateTime(l.at)} · ${esc(l.by)}${l.status ? ` · statut → ${esc(statusLabel(reg, l.status))}` : ''}</div>${l.note ? `<div class="what">${esc(l.note)}</div>` : ''}</div>`).join('')}</div>` : '<p class="md" style="color:var(--ink-faint)">Aucun suivi pour l\'instant.</p>'}
        </section>
        <div class="form-actions" style="margin-top:24px; justify-content:flex-start;">
          ${r.canEdit ? '<button class="btn ghost small" id="rec-edit" type="button">Modifier</button>' : ''}
          ${r.canDelete ? '<button class="btn danger small" id="rec-del" type="button">Supprimer</button>' : ''}
        </div>
        ${r.canManage ? `<div class="review-box"><form class="form" id="rec-fu">
          <div class="field"><label for="rec-note">Ajouter un suivi</label><textarea id="rec-note" maxlength="2000" style="min-height:80px;"></textarea></div>
          <div class="two"><div class="field"><label for="rec-status">Changer le statut</label><select id="rec-status"><option value="">Inchangé</option>${others.map((x) => `<option value="${esc(x.key)}">${esc(x.label)}</option>`).join('')}</select></div></div>
          <div class="form-actions"><button class="btn small" type="submit">Enregistrer le suivi</button></div>
        </form></div>` : ''}
      </article>`;
    document.getElementById('rec-back').addEventListener('click', () => mountRegister(el, deptId, regId, opts));
    document.getElementById('rec-edit')?.addEventListener('click', () => mountRecordForm(el, deptId, regId, r, opts));
    document.getElementById('rec-del')?.addEventListener('click', async () => {
      if (!confirm('Supprimer cette entrée ?')) return;
      try { await api(regPath(deptId, regId, r.id), { method: 'DELETE' }); toast('Supprimé.', 'success'); mountRegister(el, deptId, regId, opts); } catch (err) { toast(errText(err), 'error'); }
    });
    document.getElementById('rec-fu')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = document.getElementById('rec-status').value || undefined;
      const btn = e.submitter; btn.disabled = true;
      try { await api(`${regPath(deptId, regId, r.id)}/follow-ups`, { method: 'POST', body: { note: document.getElementById('rec-note').value, status } }); toast('Suivi enregistré.', 'success'); mountRecord(el, deptId, regId, r.id, opts); } catch (err) { toast(errText(err), 'error'); btn.disabled = false; }
    });
  }

  // ---- Guichet : registres ouverts à toute la Zone-17 (renfort, matériel…)
  async function mountRequests(el) {
    el.innerHTML = '<div class="empty">Chargement…</div>';
    let data;
    try { data = await api('/api/z17/requests'); } catch (err) { el.innerHTML = `<div class="empty">${esc(errText(err))}</div>`; return; }
    const home = () => mountRequests(el);
    const dept = (id) => window.Z17?.dept(id) || { name: deptName(id), color: 'var(--glow)' };
    el.innerHTML = `<div class="toolbar"><span class="eyebrow">Guichet des demandes</span></div>
      <p style="color:var(--ink-dim); font-size:14px; margin:-4px 0 18px;">Une demande pour un autre département : elle arrive dans son registre, et tu suis ici celles que tu as déposées.</p>
      <div class="selector-grid">${(data.registers || []).map((r) => {
        const d = dept(r.deptId);
        return `<button class="selector-card" type="button" data-dept="${esc(r.deptId)}" data-reg="${esc(r.registerId)}" style="--dept:${esc(d.color)}; text-align:left;">
          <div class="selector-row">
            ${d.badge ? `<img src="${esc(window.Z17.asset(d.badge))}" alt="" style="width:40px; height:40px;">` : ''}
            <div class="selector-main"><div class="selector-title">${esc(r.label)}</div><div class="selector-sub">${esc(d.name)}</div></div>
            <span class="selector-arrow">›</span>
          </div></button>`;
      }).join('')}</div>`;
    el.querySelectorAll('[data-reg]').forEach((b) => b.addEventListener('click', () => mountRegister(el, b.dataset.dept, b.dataset.reg, { filter: 'mine', back: { label: 'Guichet', go: home } })));
    // Suivi : toutes mes demandes, tous registres confondus, les plus récentes d'abord.
    const regs = data.registers || [];
    const track = document.createElement('div');
    track.className = 'panel z17-track';
    track.innerHTML = '<div class="z17-track-head">Mes demandes</div><div class="empty">Chargement du suivi…</div>';
    el.appendChild(track);
    const rows = [];
    await Promise.all(regs.map(async (r) => {
      const reg = registerOf(r.deptId, r.registerId);
      const out = await api(regPath(r.deptId, r.registerId)).catch(() => null);
      (out?.records || []).filter((x) => x.isMine).forEach((x) => rows.push({ ...x, reg, deptId: r.deptId, registerId: r.registerId }));
    }));
    if (!track.isConnected) return;
    rows.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    track.innerHTML = `<div class="z17-track-head">Mes demandes <b>${rows.length}</b></div>${rows.length ? `<div class="rows">${rows.slice(0, 30).map((x) => `<div class="row clickable" tabindex="0" data-tdept="${esc(x.deptId)}" data-treg="${esc(x.registerId)}" data-tid="${esc(x.id)}">
        <span class="ref">${esc(x.reference)}</span>
        <div class="main"><div class="t">${esc(x.title)}</div><div class="s">${esc(x.reg?.label || '')} · ${esc(deptName(x.deptId))} · ${fmtDateTime(x.updatedAt || x.createdAt)}</div></div>
        ${x.reg ? statusChip(x.reg, x.status) : ''}
      </div>`).join('')}</div>` : '<div class="empty">Tu n\'as déposé aucune demande.</div>'}`;
    track.querySelectorAll('[data-tid]').forEach((row) => {
      const open = () => mountRecord(el, row.dataset.tdept, row.dataset.treg, row.dataset.tid, { back: { label: 'Guichet', go: home } });
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
  }

  // Point d'entrée : chaque montage resynchronise le contexte de l'hôte.
  const wrap = (fn) => (...args) => { sync(); return fn(...args); };
  window.Z17APP = {
    init(h) { host = h; },
    mountDocs: wrap(mountDocs),
    mountReports: wrap(mountReports),
    mountIncidents: wrap(mountIncidents),
    mountRegister: wrap(mountRegister),
    mountRequests: wrap(mountRequests),
    registersOf: (deptId) => { sync(); return (meta?.registers || {})[deptId] || []; },
    accreditationOf: (deptId, rank) => { sync(); return accreditationOf(deptId, rank); },
    accredHtml,
    errText,
  };
})();
