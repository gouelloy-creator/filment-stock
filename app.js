// app.js — Filament Stock iPhone, version 2 (lot 11)
// Les écrans et le stockage. Les calculs sont dans noyau.js.

import * as N from './noyau.js';

// ───────────── Petits outils ─────────────

const $ = (s, r = document) => r.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pluriel = (n, mot, p = mot + 's') => `${n} ${n > 1 ? p : mot}`;
const dateLongue = d => (d ? new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'jamais');
const jourCourt = d => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
const jour = d => new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const ICONES = {
  stock: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.6"/>',
  historique: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  compat: '<path d="M12 3l7.5 3v5.5c0 4.5-3 7.8-7.5 9.5-4.500-1.700-7.500-5-7.500-9.500V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
  echange: '<path d="M4 8h15l-4-4M20 16H5l4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  fermer: '<path d="M6 6l12 12M18 6L6 18"/>',
  suite: '<path d="M9 5l7 7-7 7"/>',
  impression: '<path d="M4 20h16M6 20V5h12v15M10 5v4h4V5M12 9v3M9 16h6"/>'
};
const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONES[n]}</svg>`;

// ───────────── Stockage sur l'iPhone (IndexedDB) ─────────────

let base;
const ouvrirBase = () => new Promise((ok, non) => {
  const r = indexedDB.open('filament-stock', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('etat');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => non(r.error);
});
const lireBase = () => new Promise((ok, non) => {
  const r = base.transaction('etat').objectStore('etat').get('donnees');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => non(r.error);
});
async function ecrireBase(v) {
  const essai = () => new Promise((ok, non) => {
    const t = base.transaction('etat', 'readwrite');
    t.objectStore('etat').put(v, 'donnees');
    t.oncomplete = ok;
    t.onerror = t.onabort = () => non(t.error);
  });
  // iOS peut couper la base quand l'appli est restée longtemps en arrière-plan : on la rouvre une fois.
  try { await essai(); } catch { base = await ouvrirBase(); await essai(); }
}

let donnees = N.donneesVides();
let etat;                 // résultat de N.rejouer(donnees)
let occupe = false;

/** Enregistre d'abord, affiche ensuite. Renvoie false si rien n'a été enregistré. */
async function enregistrer(calcul) {
  if (occupe) return false;
  occupe = true;
  try {
    const nouvelles = calcul(donnees);
    await ecrireBase(nouvelles);
    donnees = nouvelles;
    actualiser();
    return true;
  } catch (e) {
    await question("Rien n'a été enregistré", e?.message || "L'iPhone a refusé l'enregistrement. Ferme l'appli, rouvre-la et recommence.", [['OK', true]]);
    return false;
  } finally { occupe = false; }
}

// ───────────── Catalogue ─────────────

const cat = {};
const lireJSON = async f => {
  const r = await fetch(f);
  if (!r.ok) throw new Error(`Fichier manquant : ${f}`);
  return r.json();
};

async function chargerCatalogue() {
  const [marques, matieres, finitions, compat] = await Promise.all(
    ['marques_v1.json', 'matieres_v1.json', 'finitions_v1.json', 'compatibilite_v1.json'].map(lireJSON));
  Object.assign(cat, {
    marquesDepart: marques.marques.map(m => ({ id: m.id, name: m.nom, aliases: m.alias, status: m.statut, parentId: m.parentId, archived: false })),
    matieresDepart: matieres.familles.map((f, i) => ({
      id: f.id, code: f.code, name: f.nom, group: f.groupe, variants: f.variantes, usage: f.usage, precautions: '',
      advanced: f.avancee, moistureSensitive: f.sensibleHumidite, printerCompatibility: f.compatKobraS1.machine,
      aceProCompatibility: f.compatKobraS1.acePro, compatibilityNote: f.compatKobraS1.remarque, archived: false, order: i
    })),
    groupes: matieres.groupes, renforts: matieres.renforts, finitions: finitions.finitions,
    modes: finitions.modesCouleur, supports: finitions.supportsBobine, familles: finitions.famillesCouleur,
    niveaux: Object.fromEntries(finitions.niveauxStock.map(n => [n.id, n.nom])), compat
  });
}

let nuancier;
const chargerNuancier = async () => (nuancier ??= new N.Nuancier(await lireJSON('couleurs_v1.json')));

function preparer() {
  etat = N.rejouer(donnees);
  const b = donnees.base;
  cat.marques = new Map((b?.brands?.length ? b.brands : cat.marquesDepart).map(m => [m.id, m]));
  cat.matieres = new Map((b?.materials?.length ? b.materials : cat.matieresDepart).map(m => [m.id, m]));
  const d = cat.compat.machineDepart;
  cat.machines = b?.printers?.length ? b.printers : [{
    id: d.id, name: d.nom, enclosed: d.enceinteFermee, nozzleMaxC: d.buseMaxC, bedMaxC: d.plateauMaxC,
    nozzleDiameterMm: d.buseMm, hardenedNozzle: d.buseResistante, hasFeeder: d.chargeur, feederName: d.chargeurNom,
    feedPath: 'chargeur', isDefault: true, archived: false
  }];
}

const seuil = () => donnees.base?.restockThresholdGrams ?? 100;
const bobines = () => [...etat.bobines.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
const aRacheter = b => N.aRacheter(b, seuil());
const actives = () => bobines().filter(b => !b.archived);
const machinesActives = () => cat.machines.filter(m => !m.archived);
const machineDefaut = () => machinesActives().find(m => m.isDefault) ?? machinesActives()[0] ?? cat.machines[0];
const nomDe = (liste, id) => liste.find(x => x.id === id)?.nom ?? '';
const nomFinition = id => nomDe(cat.finitions.flatMap(g => g.valeurs), id);

function titre(b) {
  const code = cat.matieres.get(b.materialId)?.code ?? b.materialId.toUpperCase();
  if (!b.variant) return code;
  return N.plier(b.variant).includes(N.plier(code)) ? b.variant : `${code} ${b.variant}`;
}
const marquesLiees = id => new Set([id, ...[...cat.marques.values()].filter(m => m.parentId === id).map(m => m.id)]);

function correspond(b, texte) {
  const m = cat.matieres.get(b.materialId);
  const tout = N.plier([b.brandName, b.variant, b.colorName, b.location, m?.name, m?.code, nomFinition(b.finishId), ...b.colors].join(' '));
  return N.plier(texte).split(/\s+/).every(t => tout.includes(t));
}

const dessin = (b, t) => N.dessinBobine(b.remainingWeightGrams, b.colors, b.colorMode, b.spoolType, t);
// Une forme par niveau, en plus de la couleur et du mot.
const FORMES = {
  pleine: '<circle cx="6" cy="6" r="5" fill="currentColor"/>',
  entamee: '<circle cx="6" cy="6" r="4.4"/><path d="M6 1.600a4.400 4.400 0 0 0 0 8.800z" fill="currentColor"/>',
  faible: '<circle cx="6" cy="6" r="4.4"/><path d="M1.600 6a4.400 4.400 0 0 0 8.800 0z" fill="currentColor"/>',
  'presque-vide': '<path d="M6 1.500l5 9H1z" fill="currentColor"/>',
  vide: '<circle cx="6" cy="6" r="4.4" stroke-dasharray="2 1.500"/>'
};
const badge = g => {
  const n = N.niveau(g);
  return `<span class="badge" style="color:var(--n-${n});background:var(--f-${n})"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">${FORMES[n]}</svg>${esc(cat.niveaux[n])}</span>`;
};
const rond = hex => `<span class="rond" aria-hidden="true">${hex.map(h => `<i style="background:${esc(h)}"></i>`).join('')}</span>`;

/** Ce que le poids seul ne dit pas : marquée à la main, ou déjà commandée. */
const texteRachat = b => (N.enCommande(b) ? `Commandée${b.orderedAt ? ` le ${jourCourt(b.orderedAt)}` : ''}`
  : b.restockStatus === 'demande' && !b.archived ? 'Marquée à racheter' : '');

const ligneBobine = (b, action = 'voirBobine') => `
  <button class="ligne" data-a="${action}" data-id="${esc(b.id)}">
    <span class="mini">${dessin(b)}</span>
    <span class="t"><b>${esc(titre(b))}</b><span class="s">${esc(b.brandName)}</span><span class="s">${esc(b.colorName)}</span>${texteRachat(b) ? `<span class="s">${texteRachat(b)}</span>` : ''}</span>
    <span class="d"><b class="chiffres">${N.grammes(b.remainingWeightGrams)}</b>${badge(b.remainingWeightGrams)}</span>
  </button>`;

// ───────────── Compatibilité ─────────────

const LIBELLES = {
  compatible: ['✓', 'Compatible', 'pleine'], selon_profil: ['!', 'Selon le profil', 'faible'],
  sous_conditions: ['!', 'Sous conditions', 'faible'], a_verifier: ['?', 'À vérifier', 'vide'],
  a_eviter: ['✕', 'À éviter', 'presque-vide'], deconseille: ['✕', 'Déconseillée', 'presque-vide'],
  non_compatible: ['✕', 'Non compatible', 'presque-vide']
};
const badgeCompat = v => {
  const [s, mot, c] = LIBELLES[v] ?? ['?', v, 'vide'];
  return `<span class="badge" style="color:var(--n-${c});background:var(--f-${c})"><span aria-hidden="true">${s}</span>${esc(mot)}</span>`;
};

function compatMatiere(matiere, machine) {
  if (machine.id === N.ID_KOBRA) {
    return { machine: matiere.printerCompatibility, chargeur: matiere.aceProCompatibility, remarque: matiere.compatibilityNote };
  }
  const c = donnees.base?.printerCompatibilities?.find(x => x.printerId === machine.id && x.materialId === matiere.id);
  return { machine: c?.printerCompatibility ?? 'a_verifier', chargeur: c?.feederCompatibility ?? 'a_verifier', remarque: c?.note ?? '' };
}

/** b = une bobine (ou un brouillon) ; null pour juger la matière seule. */
function diagnostic(matiere, b, machine) {
  const r = cat.renforts.find(x => x.id === b?.reinforcementId);
  const base = compatMatiere(matiere, machine);
  const d = N.evaluer({
    variante: b?.variant ?? '', renfortNom: r?.nom, renfortAbrasif: !!r?.abrasif, finitionId: b?.finishId,
    supportId: b?.spoolType, sensibleHumidite: matiere.moistureSensitive,
    buseMin: b?.nozzleTempMinC, buseMax: b?.nozzleTempMaxC, plateauMin: b?.bedTempMinC, plateauMax: b?.bedTempMaxC
  }, base, cat.compat.reglages[matiere.id], machine, cat.compat);
  return { ...d, remarque: base.remarque };
}

const SIGNES = { bon: '✓', info: 'i', condition: '!', blocage: '✕' };
const listeRaisons = l => (l.length ? `<ul class="raisons">${l.map(r => `<li><b aria-hidden="true">${SIGNES[r.genre]}</b><span>${esc(r.texte)}</span></li>`).join('')}</ul>` : '');
const verdicts = (d, m) => `
  <dl class="infos"><dt>Imprimante</dt><dd>${badgeCompat(d.machine)}</dd>
  <dt>${m.hasFeeder ? 'Chargeur ' + esc(m.feederName) : 'Chargeur'}</dt><dd>${d.chargeur ? badgeCompat(d.chargeur) : 'Aucun'}</dd></dl>`;

// ───────────── Coût ─────────────

const montant = v => (v == null ? 'Non compté' : N.euros(v));
const blocCout = (c, aide = '') => `<div class="cout chiffres">${c.total == null ? '—' : N.euros(c.total)}</div>
  <dl class="infos"><dt>Filament</dt><dd>${montant(c.filament)}</dd><dt>Électricité</dt><dd>${montant(c.electricite)}</dd></dl>
  ${c.manques ? `<p class="petit doux">Coût incomplet : il manque ${esc(c.manques)}.${aide}</p>` : ''}`;

// ───────────── Fenêtres ─────────────

/** Ouvre une feuille. contenu() renvoie { corps, pied } ; elle est redessinée après chaque enregistrement si vivante. */
function feuille(titreTexte, contenu, { vivante = false } = {}) {
  const d = document.createElement('dialog');
  d.className = 'feuille';
  d.setAttribute('aria-label', titreTexte);
  d.innerHTML = `<div class="tete"><h2 tabindex="-1" autofocus>${esc(titreTexte)}</h2>
    <button data-a="fermer" aria-label="Fermer">${ic('fermer')}</button></div><div class="corps"></div><div class="pied" hidden></div>`;
  d.dessiner = () => {
    const c = contenu();
    if (!c) { d.close(); return; }
    if (c.titre) $('.tete h2', d).textContent = c.titre;
    const corps = $('.corps', d), y = corps.scrollTop;
    corps.innerHTML = c.corps;
    corps.scrollTop = y;
    $('.pied', d).hidden = !c.pied;
    $('.pied', d).innerHTML = c.pied ?? '';
  };
  d.vivante = vivante;
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.dessiner();
  d.showModal();
  return d;
}

/** Une question avec des boutons : [[texte, valeur, classe]]. Fermer sans répondre = undefined. */
function question(titreTexte, texte, boutons) {
  return new Promise(ok => {
    const d = document.createElement('dialog');
    d.className = 'question';
    d.setAttribute('role', 'alertdialog');
    d.innerHTML = `<h2 tabindex="-1" autofocus>${esc(titreTexte)}</h2><p style="white-space:pre-line">${esc(texte)}</p><div class="boutons">${
      boutons.map(([t, , c], i) => `<button class="${c ?? (i ? 'second' : 'principal')}" value="${i}">${esc(t)}</button>`).join('')}</div>`;
    let reponse;
    d.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (b) { reponse = boutons[b.value][1]; d.close(); }
    });
    d.addEventListener('close', () => { d.remove(); ok(reponse); });
    document.body.append(d);
    d.showModal();
  });
}

let minuterie;
function annoncer(texte, bouton, action) {
  clearTimeout(minuterie);
  // Dans la fenêtre du dessus s'il y en a une, sinon le message serait caché derrière.
  $('#annonce')?.remove();
  const a = document.createElement('div');
  a.id = 'annonce';
  a.setAttribute('role', 'status');
  ([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(a);
  a.innerHTML = `<div><span>${esc(texte)}</span>${bouton ? `<button>${esc(bouton)}</button>` : ''}</div>`;
  if (bouton) $('button', a).onclick = () => { a.innerHTML = ''; action(); };
  if (action !== recharger) minuterie = setTimeout(() => { a.innerHTML = ''; }, bouton ? 8000 : 4000);
}
const recharger = () => location.reload();

// ───────────── Pages ─────────────

const vue = { onglet: 'stock', filtre: 'bobines', recherche: '', machine: null, chemin: null, compat: 'bobines' };

function actualiser() {
  preparer();
  dessinerPage();
  for (const d of document.querySelectorAll('dialog.feuille')) if (d.vivante) d.dessiner();
}

function dessinerPage() {
  $('#page').innerHTML = PAGES[vue.onglet]();
  const n = donnees.journal.filter(e => !e.envoye).length;
  $('#onglets').hidden = false;
  $('#onglets').innerHTML = [['stock', 'Stock'], ['historique', 'Historique'], ['compat', 'Compatibilité'], ['echange', 'Échange']]
    .map(([id, nom]) => `<button data-a="onglet" data-id="${id}" ${vue.onglet === id ? 'aria-current="page"' : ''}>${ic(id)}<span>${nom}</span>${
      id === 'echange' && n ? `<span class="pastille" aria-label="${pluriel(n, 'changement')} à envoyer">${n}</span>` : ''}</button>`).join('');
}

const segments = (action, choix, actuel) => `<div class="segments">${choix.map(([id, nom]) =>
  `<button data-a="${action}" data-id="${id}" aria-pressed="${id === actuel}">${esc(nom)}</button>`).join('')}</div>`;

function listeStock() {
  const s = seuil(), cherche = l => (vue.recherche.trim() ? l.filter(b => correspond(b, vue.recherche.trim())) : l);
  let l = vue.filtre === 'archives' ? bobines().filter(b => b.archived)
    : vue.filtre === 'racheter' ? actives().filter(aRacheter).sort((a, b) => a.remainingWeightGrams - b.remainingWeightGrams)
    : actives();
  l = cherche(l);
  if (vue.filtre === 'racheter') {
    const c = cherche(bobines().filter(N.enCommande));
    const liste = l.length ? `<div class="liste">${l.map(b => ligneBobine(b)).join('')}</div>`
      : `<p class="vide doux">${vue.recherche.trim() ? 'Aucune bobine à racheter ne correspond à cette recherche.' : `Rien à racheter : aucune bobine sous ${N.grammes(s)}, aucune marquée à racheter.`}</p>`;
    return `${liste}${c.length ? `<h2 style="margin:16px 0 8px">Commandées (${c.length})</h2><div class="liste">${c.map(b => ligneBobine(b)).join('')}</div>` : ''}
      <p class="petit doux" style="margin-top:12px">Commander, recevoir ou écarter une bobine se fait sur le Mac, page À racheter.</p>`;
  }
  if (l.length) return `<div class="liste">${l.map(b => ligneBobine(b)).join('')}</div>`;
  if (vue.recherche.trim()) return '<p class="vide doux">Aucune bobine ne correspond à cette recherche.</p>';
  if (vue.filtre === 'archives') return '<p class="vide doux">Aucune bobine archivée.</p>';
  return `<div class="carte vide"><span class="mini">${N.dessinBobine(0, ['#8C8C8C'], 'unicolore', 'plastique')}</span>
    <h2>${donnees.base ? 'Aucune bobine en stock' : "Récupère d'abord le stock du Mac"}</h2>
    <p class="doux">${donnees.base ? 'Ajoute ta première bobine.' : "Sur le Mac : Échanges > « Envoyer vers l'iPhone ». Puis importe ici le fichier reçu."}</p>
    ${donnees.base ? '' : '<button class="principal" data-a="onglet" data-id="echange">Aller à Échange</button>'}</div>`;
}

const PAGES = {
  stock() {
    const a = actives(), n = a.filter(aRacheter).length;
    if (!donnees.base && !etat.bobines.size) {
      return `<header><h1>Mon stock</h1></header>${listeStock()}<button class="second" data-a="ajouter">${ic('plus')}Ajouter une bobine sans le Mac</button>`;
    }
    const m = new Set(a.map(b => N.cleMarque(cat.marques, b))).size;
    return `<header><h1>Mon stock</h1><p class="doux petit">Dernier fichier reçu du Mac : ${dateLongue(donnees.recuLe)}</p></header>
      <section class="resume" aria-label="Chiffres clés">
        <div><div class="grand chiffres">${N.poidsTotal(a.reduce((t, b) => t + b.remainingWeightGrams, 0))}</div>en stock</div>
        <div class="trio"><div><b>${a.length}</b><span>${a.length > 1 ? 'bobines' : 'bobine'}</span></div>
          <div><b>${n}</b><span>à racheter</span></div><div><b>${m}</b><span>${m > 1 ? 'marques' : 'marque'}</span></div></div>
      </section>
      <div class="duo"><button class="principal" data-a="impression">${ic('impression')}Impression</button>
        <button class="second" data-a="ajouter">${ic('plus')}Bobine</button></div>
      ${segments('filtre', [['bobines', 'Bobines'], ['racheter', `À racheter (${n})`], ['archives', 'Archives']], vue.filtre)}
      <input type="search" data-i="recherche" value="${esc(vue.recherche)}" placeholder="Marque, matière, couleur…" aria-label="Rechercher une bobine" autocomplete="off" autocorrect="off" enterkeyhint="search">
      <div id="liste">${listeStock()}</div>`;
  },

  historique() {
    const l = N.historique(donnees, etat), jours = new Map();
    for (const e of l) { const j = jour(e.date); jours.set(j, [...(jours.get(j) ?? []), e]); }
    return `<header><h1>Historique</h1><p class="doux petit">Tout le filament retiré du stock, avec son coût estimé.</p></header>
      <button class="principal" data-a="impression">${ic('impression')}Noter une impression</button>
      ${l.length ? [...jours].map(([j, cs]) => `<section style="display:grid;gap:8px"><h2>${esc(j)}</h2><div class="liste">${cs.map(ligneImpression).join('')}</div></section>`).join('')
        : '<p class="vide doux">Aucune impression notée pour le moment.</p>'}`;
  },

  compat() {
    const m = machineCompat(), chemin = cheminCompat(m);
    const lignes = vue.compat === 'bobines'
      ? actives().map(b => [cat.matieres.get(b.materialId), b]).filter(x => x[0])
      : [...cat.matieres.values()].filter(f => !f.archived).sort((a, b) => a.order - b.order).map(f => [f, null]);
    return `<header><h1>Compatibilité</h1></header>
      <label class="champ"><span>Machine</span><select data-i="machine">${machinesActives().map(x =>
        `<option value="${esc(x.id)}" ${x.id === m.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      ${m.hasFeeder ? `<div class="champ"><span>Alimentation du filament</span>${segments('chemin', [['chargeur', m.feederName || 'Chargeur'], ['externe', 'Support externe']], chemin)}</div>` : ''}
      ${segments('vueCompat', [['bobines', 'Mes bobines'], ['matieres', 'Toutes les matières']], vue.compat)}
      ${lignes.length ? `<div class="liste">${lignes.map(([f, b]) => `<button class="ligne" data-a="voirCompat" data-id="${esc(f.id)}" data-bobine="${esc(b?.id ?? '')}">
        ${b ? rond(b.colors) : ''}<span class="t"><b>${esc(b ? titre(b) : f.code)}</b><span class="s">${esc(b ? `${b.brandName} · ${b.colorName}` : f.name === f.code ? cat.groupes[f.group] ?? '' : f.name)}</span></span>
        ${badgeCompat(N.verdict(diagnostic(f, b, m), chemin))}</button>`).join('')}</div>` : '<p class="vide doux">Aucune bobine en stock.</p>'}
      <p class="petit doux">Indicatif : l'étiquette et la fiche du fabricant font foi.</p>`;
  },

  echange() {
    const j = etat.lignes, aEnvoyer = j.filter(l => !l.entree.envoye).length, envoyes = j.length - aEnvoyer;
    return `<header><h1>Échange</h1><p class="doux petit">Entre l'iPhone et le Mac, par fichier. Rien n'est envoyé en ligne.</p></header>
      ${!installee() && surIPhone() ? `<section class="carte alerte"><h2>Appli pas installée</h2><p>Dans un onglet, Safari peut effacer tes données.</p><button class="second" data-a="installer">Comment l'installer</button></section>` : ''}
      <section class="carte"><h2>Vers le Mac</h2>
        <p>${j.length ? `<b>${pluriel(aEnvoyer, 'changement')} à envoyer</b>${envoyes ? `, ${envoyes} déjà ${envoyes > 1 ? 'envoyés' : 'envoyé'} sans réponse du Mac` : ''}.` : 'Rien à envoyer : le Mac a tout.'}</p>
        <button class="principal" data-a="envoyer" ${j.length ? '' : 'disabled'}>Envoyer vers le Mac</button>
        <p class="petit doux">Choisis AirDrop, puis le Mac. Ensuite, sur le Mac\u00a0: Échanges > « Importer le fichier de l'iPhone… ».</p>
        <p class="petit doux">Dernier envoi : ${dateLongue(donnees.envoyeLe)}</p></section>
      <section class="carte"><h2>Depuis le Mac</h2>
        <label class="principal">Importer le fichier du Mac<input class="cache" type="file" data-i="fichier" accept=".json,application/json"></label>
        <p class="petit doux">Sur le Mac : Échanges > « Envoyer vers l'iPhone ». Sur l'iPhone, enregistre le fichier dans Fichiers, puis choisis-le ici.</p>
        <p class="petit doux">Dernier fichier reçu : ${dateLongue(donnees.recuLe)}</p></section>
      ${j.length ? `<section style="display:grid;gap:8px"><h2>En attente du Mac</h2><div class="liste">${[...j].reverse().map(ligneJournal).join('')}</div>
        <p class="petit doux">Un changement disparaît d'ici quand un nouveau fichier du Mac confirme qu'il a été importé.</p></section>` : ''}
      <section class="carte"><h2>L'appli</h2><dl class="infos"><dt>Version</dt><dd>${N.VERSION}</dd><dt>Installée</dt><dd>${installee() ? 'Oui' : 'Non'}</dd></dl>
        <button class="second" data-a="miseAJour">Chercher une mise à jour</button>
        <p class="petit doux">Couleurs des fabricants : Open Filament Database (© 2025 SimplyPrint ApS et contributeurs) et SpoolmanDB (© 2024 Donkie), licence MIT.</p></section>`;
  }
};

function etatConso(c) {
  if (c.annulation) return c.annulation.envoye ? 'Annulation envoyée' : 'Annulation à envoyer';
  if (c.cancelled) return 'Annulée';
  if (c.surMac) return 'Sur le Mac';
  return c.entree.envoye ? 'Envoyée, pas encore confirmée' : 'À envoyer';
}
function ligneConso(c) {
  const b = etat.bobines.get(c.spoolId);
  return `<button class="ligne" data-a="voirConso" data-id="${esc(c.id)}">${b ? rond(b.colors) : ''}
    <span class="t"><b>${esc(c.printName || 'Sans nom')}</b><span class="s">${esc(b ? `${titre(b)} · ${b.colorName}` : 'Bobine supprimée')}</span><span class="s">${etatConso(c)}</span></span>
    <b class="chiffres">${c.cancelled ? `<s>−${N.grammes(c.grams)}</s>` : `−${N.grammes(c.grams)}`}</b></button>`;
}

const nomBobine = (c, b) => (b ? `${titre(b)} · ${b.colorName}` : c.spoolLabel || 'Bobine supprimée');
const nomImpression = e => e.nom || 'Sans nom';
const etatImpression = e => [...new Set((e.annulee ? e.lignes : e.actives).map(etatConso))].join(' · ');
const dureeEtMachine = e => [e.minutes > 0 ? N.duree(e.minutes) : '', cat.machines.find(m => m.id === e.machineId)?.name ?? ''].filter(Boolean).join(' · ');

function ligneImpression(e) {
  const c = e.lignes[0], n = e.lignes.length, couleurs = e.lignes.flatMap(x => etat.bobines.get(x.spoolId)?.colors ?? []);
  const g = `−${N.grammes(e.grammes)}`;
  return `<button class="ligne" data-a="voirConso" data-id="${esc(c.id)}">${couleurs.length ? rond(couleurs.slice(0, 6)) : ''}
    <span class="t"><b>${esc(nomImpression(e))}</b><span class="s">${esc(n > 1 ? `${n} bobines` : nomBobine(c, etat.bobines.get(c.spoolId)))}</span>
      ${dureeEtMachine(e) ? `<span class="s">${esc(dureeEtMachine(e))}</span>` : ''}<span class="s">${etatImpression(e)}</span></span>
    <span class="d"><b class="chiffres">${e.annulee ? `<s>${g}</s>` : g}</b>${e.annulee || e.cout.total == null ? ''
      : `<span class="chiffres">${N.euros(e.cout.total)}</span>${e.cout.manques ? '<span class="s">incomplet</span>' : ''}`}</span></button>`;
}

const valeur = (k, v) => {
  if (v == null || v === '') return 'vide';
  if (k === 'remainingWeightGrams') return N.grammes(v);
  if (k === 'purchasePriceEur') return N.euros(v);
  if (/Temp/.test(k)) return v + ' °C';
  if (k === 'archived') return v ? 'oui' : 'non';
  if (k === 'materialId') return cat.matieres.get(v)?.code ?? v;
  if (k === 'finishId') return nomFinition(v) || v;
  if (k === 'reinforcementId') return nomDe(cat.renforts, v) || v;
  if (k === 'colorMode') return nomDe(cat.modes, v) || v;
  if (k === 'spoolType') return nomDe(cat.supports, v) || v;
  return Array.isArray(v) ? v.join(' ') : v;
};
function texteJournal(l) {
  const c = l.change;
  if (c.type === 'spoolCreate') return 'Bobine ajoutée';
  if (c.type === 'consumption') return `−${N.grammes(c.grams)}${c.printName ? ` : ${c.printName}` : ''}${c.durationMinutes ? ` (${N.duree(c.durationMinutes)})` : ''}`;
  if (c.type === 'consumptionCancel') return `Annulation${l.conso ? ` : +${N.grammes(l.conso.removedGrams)}` : ''}`;
  return Object.keys(c.after).filter(k => k !== 'brandId').map(k => `${N.CHAMPS[k]} : ${valeur(k, c.before[k])} → ${valeur(k, c.after[k])}`).join(' ; ');
}
function ligneJournal(l) {
  const b = l.apres ?? l.avant ?? etat.bobines.get(l.bobineId);
  return `<div class="ligne"><span class="t"><b>${esc(b ? `${titre(b)} · ${b.colorName}` : 'Bobine inconnue')}</b><span class="s">${esc(texteJournal(l))}</span>
    <span class="s">${dateLongue(l.change.date)} · ${l.entree.envoye ? 'Envoyé' : 'À envoyer'}</span>${l.probleme ? `<span class="erreur">${esc(l.probleme)}</span>` : ''}</span>
    ${l.entree.envoye ? '' : `<button class="lien danger" data-a="effacer" data-id="${esc(l.change.id)}">Effacer</button>`}</div>`;
}

const machineCompat = () => machinesActives().find(m => m.id === vue.machine) ?? machineDefaut();
const cheminCompat = m => (m.hasFeeder ? vue.chemin ?? m.feedPath : 'externe');

function voirCompat(matiereId, bobineId) {
  const f = cat.matieres.get(matiereId), b = etat.bobines.get(bobineId) ?? null, m = machineCompat();
  const d = diagnostic(f, b, m), g = cat.compat.reglages[f.id];
  const temp = (p, fiche) => (p ? `${p} (${fiche ? 'étiquette' : 'générique'})` : 'Non renseigné');
  feuille(b ? titre(b) : f.name, () => ({ corps: `
    <p class="doux">${esc(b ? `${b.brandName} · ${b.colorName}` : f.usage)}<br>Sur ${esc(m.name)}</p>
    <section class="carte">${verdicts(d, m)}<p><b>${esc(d.conseil)}</b></p>${d.remarque ? `<p>${esc(d.remarque)}</p>` : ''}</section>
    <section class="carte"><h2>Imprimante</h2>${listeRaisons(d.raisonsMachine)}</section>
    ${d.chargeur ? `<section class="carte"><h2>Chargeur ${esc(m.feederName)}</h2>${listeRaisons(d.raisonsChargeur)}</section>` : ''}
    <section class="carte"><h2>Réglages</h2><dl class="infos">
      <dt>Buse</dt><dd>${temp(N.plage(d.reglages.buseMin, d.reglages.buseMax), d.buseDeLaFiche)}</dd>
      <dt>Plateau</dt><dd>${temp(N.plage(d.reglages.plateauMin, d.reglages.plateauMax), d.plateauDeLaFiche)}</dd>
      <dt>Séchage</dt><dd>${g?.sechageC ? `${g.sechageC} °C${g.sechageH ? `, ${g.sechageH} h` : ''} (générique)` : 'Non renseigné'}</dd></dl>
      ${g?.sechageC && m.feederDryingMaxC && g.sechageC > m.feederDryingMaxC ? `<p>${esc(m.feederName)} sèche à ${m.feederDryingMaxC} °C maximum : c'est moins que conseillé.</p>` : ''}
      ${g?.source ? `<p class="petit doux">Source des valeurs génériques : ${esc(g.source)}.</p>` : ''}</section>
    <p class="petit doux">Indicatif : l'étiquette et la fiche du fabricant font foi. Cela ne valide pas une pièce de sécurité ni un contact alimentaire.</p>` }));
}

// ───────────── Fiche d'une bobine et déduction ─────────────

function voirBobine(id) {
  const saisie = { g: '', nom: '' };
  const depart = etat.bobines.get(id);
  if (!depart) return;
  const f = feuille(titre(depart), () => {
    const b = etat.bobines.get(id);
    if (!b) return null;
    const mat = cat.matieres.get(b.materialId), m = machineDefaut(), d = mat && diagnostic(mat, b, m);
    const infos = [
      ['Matière', titre(b)], ['Couleurs', `${nomDe(cat.modes, b.colorMode)}, ${b.colors.join(' ')}`], ['Finition', nomFinition(b.finishId)],
      ['Renfort', nomDe(cat.renforts, b.reinforcementId)], ['Bobine', nomDe(cat.supports, b.spoolType)], ['Emplacement', b.location],
      ['Prix payé', b.purchasePriceEur == null ? '' : N.euros(b.purchasePriceEur)],
      ['Buse (étiquette)', N.plage(b.nozzleTempMinC, b.nozzleTempMaxC)], ['Plateau (étiquette)', N.plage(b.bedTempMinC, b.bedTempMaxC)],
      ['Ajoutée le', b.createdAt ? new Date(b.createdAt).toLocaleDateString('fr-FR') : ''], ['Rachat', texteRachat(b) || (b.restockStatus === 'ignore' ? 'Ne pas racheter' : aRacheter(b) ? `À racheter (sous ${N.grammes(seuil())})` : '')], ['Notes', b.notes]
    ].filter(x => x[1]);
    const consos = [...etat.consos.values()].filter(c => c.spoolId === id).sort((x, y) => Date.parse(y.date) - Date.parse(x.date));
    return {
      titre: titre(b),
      corps: `<div class="vedette"><div class="dessin">${dessin(b, `Bobine, ${N.grammes(b.remainingWeightGrams)} sur 1 000 g`)}</div>
          <div class="poids chiffres">${N.grammes(b.remainingWeightGrams)}</div>${badge(b.remainingWeightGrams)}
          <p>${esc(b.brandName)} · ${esc(b.colorName)}</p>${b.archived ? '<p class="doux">Bobine archivée</p>' : ''}</div>
        ${b.archived ? '' : `<section class="carte"><h2>Déduire du stock</h2>
          <div class="quantites">${[50, 100, 150].map(g => `<button class="puce" data-a="quantite" data-id="${g}" aria-pressed="false">−${g} g</button>`).join('')}</div>
          <label class="champ"><span>Autre quantité, en grammes</span><input data-champ="g" inputmode="decimal" autocomplete="off" placeholder="ex. 85,5" value="${esc(saisie.g)}"></label>
          <label class="champ"><span>Nom de l'impression (facultatif)</span><input data-champ="nom" autocomplete="off" placeholder="ex. Support casque" value="${esc(saisie.nom)}"></label>
          <p class="petit doux" id="apres" role="status"></p>
          <p class="petit doux">Pour noter aussi la durée : page Stock, bouton Impression.</p>
          <button class="principal" data-a="deduire">Enregistrer</button></section>`}
        <div class="duo"><button class="second" data-a="modifier" data-id="${esc(id)}">Modifier</button><button class="second" data-a="dupliquer" data-id="${esc(id)}">Dupliquer</button></div>
        ${d ? `<section class="carte"><h2>${esc(m.name)}</h2>${verdicts(d, m)}<p>${esc(d.conseil)}</p>
          ${listeRaisons([...d.raisonsMachine, ...d.raisonsChargeur].filter(r => r.genre === 'condition' || r.genre === 'blocage'))}</section>` : ''}
        <section class="carte"><h2>Détails</h2><dl class="infos">${infos.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>
        ${consos.length ? `<section style="display:grid;gap:8px"><h2>Impressions</h2><div class="liste">${consos.map(ligneConso).join('')}</div></section>` : ''}
        <button class="second ${b.archived ? '' : 'danger'}" data-a="archiver" data-id="${esc(id)}">${b.archived ? 'Remettre en stock' : 'Archiver la bobine'}</button>`
    };
  }, { vivante: true });

  const montrer = () => {
    const b = etat.bobines.get(id), g = N.lireNombre(saisie.g), p = $('#apres', f), i = $('[data-champ=g]', f);
    if (!p) return;
    for (const q of f.querySelectorAll('.quantites .puce')) q.setAttribute('aria-pressed', String(Number(q.dataset.id) === g));
    const faux = saisie.g.trim() && !(g > 0 && g <= N.POIDS_MAX);
    i.setAttribute('aria-invalid', String(!!faux));
    p.className = faux ? 'erreur' : 'petit doux';
    p.textContent = faux ? 'Tape un nombre entre 0,1 et 1 000 g.' : !saisie.g.trim() ? ''
      : g > b.remainingWeightGrams ? `Il ne reste que ${N.grammes(b.remainingWeightGrams)} : la bobine passera à 0 g.`
      : `${N.grammes(b.remainingWeightGrams)} → ${N.grammes(b.remainingWeightGrams - g)}`;
    if (!faux && g > 0 && b.purchasePriceEur != null) p.textContent += ` (${N.euros(g * b.purchasePriceEur / 1000)} de filament)`;
  };
  f.addEventListener('input', e => { const k = e.target.dataset.champ; if (k) { saisie[k] = e.target.value; montrer(); } });
  f.actions = {
    quantite: el => { saisie.g = el.dataset.id; $('[data-champ=g]', f).value = saisie.g; montrer(); },
    deduire: async () => {
      const g = N.lireNombre(saisie.g), b = etat.bobines.get(id);
      if (!(g > 0 && g <= N.POIDS_MAX)) { saisie.g ||= ' '; montrer(); $('[data-champ=g]', f).setAttribute('aria-invalid', 'true'); $('#apres', f).className = 'erreur'; $('#apres', f).textContent = 'Choisis une quantité entre 0,1 et 1 000 g.'; return; }
      if (!await confirmerDepassement([{ b, g }])) return;
      const nom = saisie.nom;
      if (!await enregistrer(d => N.noterImpression(d, [{ id, grammes: g }], nom, machineDefaut()?.id))) return;
      const cree = donnees.journal.at(-1).change.id;
      f.close();
      annoncer(`−${N.grammes(g)}, reste ${N.grammes(etat.bobines.get(id).remainingWeightGrams)}`, 'Annuler', () => enregistrer(d => N.effacer(d, cree)));
    }
  };
}

const confirmerDepassement = async l => {
  const trop = l.filter(x => x.g > x.b.remainingWeightGrams);
  if (!trop.length) return true;
  return question('Plus que ce qui reste', trop.map(x => `${titre(x.b)} · ${x.b.colorName} : ${N.grammes(x.g)} demandés, il reste ${N.grammes(x.b.remainingWeightGrams)}. La bobine passera à 0 g.`).join('\n'),
    [['Enregistrer quand même', true], ['Corriger', false]]);
};

// ───────────── Noter une impression (une ou plusieurs bobines) ─────────────

function impression() {
  if (!actives().length) { question('Aucune bobine', "Il faut d'abord une bobine en stock : importe le fichier du Mac ou ajoute une bobine.", [['OK', true]]); return; }
  const s = { nom: '', h: '', min: '', machine: machineDefaut().id, parts: [] };
  const f = feuille('Noter une impression', () => ({
    corps: `<label class="champ"><span>Nom de l'impression (facultatif)</span><input data-champ="nom" autocomplete="off" placeholder="ex. Support casque" value="${esc(s.nom)}"></label>
      <div class="champ"><span>Durée (facultatif)</span><div class="duree">
        <input data-champ="h" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="Heures" value="${esc(s.h)}"><span>h</span>
        <input data-champ="min" inputmode="numeric" autocomplete="off" placeholder="00" aria-label="Minutes" value="${esc(s.min)}"><span>min</span></div>
        <p id="duree" role="status" hidden></p></div>
      <label class="champ"><span>Machine</span><select data-champ="machine">${machinesActives().map(m => `<option value="${esc(m.id)}" ${m.id === s.machine ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      ${s.parts.map((p, i) => {
        const b = etat.bobines.get(p.id);
        return `<section class="carte"><div class="ligne" style="padding:0"><span class="mini">${dessin(b)}</span><span class="t"><b>${esc(titre(b))}</b><span class="s">${esc(b.brandName)} · ${esc(b.colorName)}</span><span class="s">Reste ${N.grammes(b.remainingWeightGrams)}</span></span>
          <button class="lien danger" data-a="retirerPart" data-id="${i}">Retirer</button></div>
          <label class="champ"><span>Grammes utilisés</span><input data-part="${i}" inputmode="decimal" autocomplete="off" placeholder="ex. 85,5" value="${esc(p.g)}"></label></section>`;
      }).join('')}
      <button class="second" data-a="choisirPart">${ic('plus')}${s.parts.length ? 'Ajouter une autre bobine' : 'Choisir la bobine'}</button>
      <section class="carte"><h2>Coût estimé</h2><div id="cout" style="display:grid;gap:10px"></div></section>`,
    pied: `<p class="petit centre" id="total" role="status"></p><button class="principal" data-a="noter">Enregistrer</button>`
  }));
  const minutes = () => N.lireDuree(s.h, s.min);
  const macSansDuree = () => donnees.base && !donnees.base.features?.includes(N.DUREE_IMPRESSION);
  const majCout = () => {
    const parts = s.parts.map(p => ({ grammes: N.lireNombre(p.g), prix: etat.bobines.get(p.id)?.purchasePriceEur ?? null })).filter(p => p.grammes > 0 && p.grammes <= N.POIDS_MAX);
    const m = minutes(), t = N.tarifs(donnees, s.machine), c = N.calculerCout({ parts, minutes: m ?? 0, ...t });
    $('#cout', f).innerHTML = parts.length || c.total != null
      ? blocCout(c, t.puissanceW == null || t.prixKwh == null ? ' La puissance et le prix du kWh se règlent sur le Mac, dans Paramètres.' : '')
      : '<p class="petit doux">Il se calcule avec les grammes et la durée.</p>';
    for (const k of ['h', 'min']) $(`[data-champ=${k}]`, f).setAttribute('aria-invalid', String(m == null));
    const d = $('#duree', f);
    d.hidden = m === 0 || (m != null && !macSansDuree());
    d.className = m == null ? 'erreur' : 'petit doux';
    d.textContent = m == null ? 'Des nombres entiers, avec 59 minutes au maximum.'
      : "Avant l'envoi, installe le lot 11 sur le Mac et réimporte son stock ici : sinon le Mac gardera les grammes, mais pas la durée.";
  };
  const total = message => {
    majCout();
    const g = s.parts.map(p => N.lireNombre(p.g));
    const t = $('#total', f);
    t.className = message ? 'erreur centre' : 'petit centre';
    t.textContent = message ?? (s.parts.length ? `Total : ${N.grammes(g.reduce((a, x) => a + (x > 0 ? x : 0), 0))}` : 'Choisis au moins une bobine.');
  };
  total();
  f.addEventListener('input', e => {
    const { champ, part } = e.target.dataset;
    if (champ) s[champ] = e.target.value;
    if (part) s.parts[part].g = e.target.value;
    if (champ !== 'nom') total();
  });
  f.actions = {
    choisirPart: () => choisirBobine(new Set(s.parts.map(p => p.id)), id => {
      s.parts.push({ id, g: '' }); f.dessiner(); total();
      $(`[data-part="${s.parts.length - 1}"]`, f).focus();
    }),
    retirerPart: el => { s.parts.splice(el.dataset.id, 1); f.dessiner(); total(); },
    noter: async () => {
      if (!s.parts.length) { total('Choisis au moins une bobine.'); return; }
      const l = s.parts.map(p => ({ b: etat.bobines.get(p.id), g: N.lireNombre(p.g) }));
      const faux = l.findIndex(x => !(x.g > 0 && x.g <= N.POIDS_MAX));
      if (faux >= 0) { total('Tape les grammes de chaque bobine, entre 0,1 et 1 000 g.'); $(`[data-part="${faux}"]`, f).focus(); return; }
      const m = minutes();
      if (m == null) { total('Durée : des nombres entiers, avec 59 minutes au maximum.'); $('[data-champ=h]', f).focus(); return; }
      if (!await confirmerDepassement(l)) return;
      if (!await enregistrer(d => N.noterImpression(d, l.map(x => ({ id: x.b.id, grammes: x.g })), s.nom, s.machine, undefined, m))) return;
      f.close();
      annoncer(`Impression notée : ${N.grammes(l.reduce((a, x) => a + x.g, 0))}`);
    }
  };
}

function choisirBobine(exclues, surChoix) {
  let r = '';
  const liste = () => actives().filter(b => !exclues.has(b.id) && (!r.trim() || correspond(b, r.trim()))).map(b => ligneBobine(b, 'prendre')).join('');
  const f = feuille('Choisir une bobine', () => ({ corps: `<input type="search" placeholder="Marque, matière, couleur…" aria-label="Rechercher" autocomplete="off" autocorrect="off"><div class="liste">${liste()}</div>` }));
  f.addEventListener('input', e => { r = e.target.value; $('.liste', f).innerHTML = liste() || '<p class="vide doux">Aucune bobine trouvée.</p>'; });
  f.actions = { prendre: el => { f.close(); surChoix(el.dataset.id); } };
}

const trouverImpression = id => N.historique(donnees, etat).find(e => e.lignes.some(c => c.id === id));

function voirConso(id) {
  feuille('Impression', () => {
    const e = trouverImpression(id);
    if (!e) return null;
    const m = cat.machines.find(x => x.id === e.machineId), surMac = e.lignes.every(c => c.surMac);
    const rendables = e.actives.filter(c => etat.bobines.has(c.spoolId));
    const lignes = e.lignes.map(c => {
      const b = etat.bobines.get(c.spoolId), g = N.grammes(c.grams);
      return `<div class="ligne">${b ? rond(b.colors) : ''}<span class="t"><b>${esc(nomBobine(c, b))}</b>${b ? `<span class="s">${esc(b.brandName)}</span>` : ''}
        ${c.removedGrams !== c.grams ? `<span class="s">Retiré du stock : ${N.grammes(c.removedGrams)}</span>` : ''}${c.cancelled && !e.annulee ? '<span class="s">Annulée</span>' : ''}</span>
        <b class="chiffres">${c.cancelled ? `<s>${g}</s>` : g}</b></div>`;
    }).join('');
    const resultat = { reussie: 'Réussie', defauts: 'Avec défauts', ratee: 'Ratée' }[e.resultat];
    return { corps: `<section class="carte"><h2>${esc(nomImpression(e))}</h2><dl class="infos">
        <dt>Filament</dt><dd>${N.grammes(e.grammes)}</dd><dt>Durée</dt><dd>${e.minutes > 0 ? N.duree(e.minutes) : 'Non renseignée'}</dd>
        ${m ? `<dt>Machine</dt><dd>${esc(m.name)}</dd>` : ''}<dt>Date</dt><dd>${dateLongue(e.date)}</dd>
        ${resultat && !e.annulee ? `<dt>Résultat</dt><dd>${resultat}</dd>` : ''}<dt>État</dt><dd>${etatImpression(e)}</dd>
        ${e.notes ? `<dt>Notes</dt><dd>${esc(e.notes)}</dd>` : ''}</dl></section>
      ${e.annulee ? '' : `<section class="carte"><h2>Coût estimé</h2>${blocCout(e.cout, surMac ? " Tu peux la compléter sur le Mac, dans l'Historique." : '')}</section>`}
      <section style="display:grid;gap:8px"><h2>${e.lignes.length > 1 ? 'Bobines' : 'Bobine'}</h2><div class="liste">${lignes}</div></section>
      ${rendables.length ? `<button class="second danger" data-a="annulerConso" data-id="${esc(id)}">Annuler cette impression</button>
        <p class="petit doux">${rendables.length > 1 ? 'Les grammes reviennent sur chaque bobine.' : `Les ${N.grammes(rendables[0].removedGrams)} reviennent sur la bobine.`}</p>` : ''}` };
  }, { vivante: true });
}

// ───────────── Formulaire d'une bobine ─────────────

const NOMBRES = {
  remainingWeightGrams: ['Poids restant : entre 0 et 1 000 g.', 0, 1000], purchasePriceEur: ['Prix : tape par exemple 24,90.', 0, 100000],
  nozzleTempMinC: ['Buse : entre 100 et 600 °C.', 100, 600], nozzleTempMaxC: ['Buse : entre 100 et 600 °C.', 100, 600],
  bedTempMinC: ['Plateau : entre 0 et 300 °C.', 0, 300], bedTempMaxC: ['Plateau : entre 0 et 300 °C.', 0, 300]
};

/** id = bobine à modifier ; modele = bobine à dupliquer ; rien = nouvelle bobine. */
async function formulaire(id, modele) {
  const source = id ? etat.bobines.get(id) : modele ?? N.bobineVide();
  const f = structuredClone(source);                       // brouillon
  for (const k of Object.keys(NOMBRES)) f[k] = f[k] == null ? '' : k === 'purchasePriceEur' ? N.decimal2(f[k]) : N.court(f[k]);
  const poidsDepart = f.remainingWeightGrams;
  chargerNuancier().then(() => majTeinte()).catch(() => {});

  const lu = k => (String(f[k]).trim() === '' ? null : N.lireNombre(f[k]));
  const fiche = () => {
    const r = { ...f };
    for (const k of Object.keys(NOMBRES)) r[k] = lu(k);
    for (const k of Object.keys(NOMBRES)) if (/Temp/.test(k) && r[k] != null) r[k] = Math.round(r[k]);
    for (const k of ['brandName', 'variant', 'colorName', 'location']) r[k] = r[k].trim();
    r.colors = r.colors.map(c => N.normaliserHex(c) ?? c);
    // Poids laissé tel quel : on garde la valeur exacte (764,5 g), sans créer de changement.
    if (f.remainingWeightGrams === poidsDepart) r.remainingWeightGrams = source.remainingWeightGrams;
    return r;
  };
  const erreurs = () => {
    const e = {};
    if (!f.brandName.trim()) e.brandName = 'Choisis une marque.';
    if (!f.colorName.trim()) e.colorName = 'Donne un nom à la couleur.';
    if (f.colors.some(c => !N.normaliserHex(c))) e.colors = 'Code couleur invalide : 6 caractères, par exemple #347BE8.';
    for (const [k, [m, a, b]] of Object.entries(NOMBRES)) {
      const vide = String(f[k]).trim() === '', v = lu(k);
      if (vide ? k === 'remainingWeightGrams' : v == null || v < a || v > b) e[k] = m;
    }
    if (!e.nozzleTempMinC && lu('nozzleTempMinC') != null && lu('nozzleTempMaxC') != null && lu('nozzleTempMinC') > lu('nozzleTempMaxC')) e.nozzleTempMinC = 'Buse : le minimum dépasse le maximum.';
    if (!e.bedTempMinC && lu('bedTempMinC') != null && lu('bedTempMaxC') != null && lu('bedTempMinC') > lu('bedTempMaxC')) e.bedTempMinC = 'Plateau : le minimum dépasse le maximum.';
    return e;
  };

  const texte = (k, nom, plus = '') => `<label class="champ"><span>${nom}</span><input data-f="${k}" value="${esc(f[k])}" autocomplete="off" ${plus}></label>`;
  const nombre = (k, nom, ex = '') => texte(k, nom, `inputmode="decimal" placeholder="${ex}"`);
  const options = (l, choisi) => l.map(x => `<option value="${esc(x.id)}" ${x.id === (choisi ?? '') ? 'selected' : ''}>${esc(x.nom)}</option>`).join('');
  const matieres = [...cat.matieres.values()].filter(m => !m.archived || m.id === f.materialId).sort((a, b) => a.order - b.order);

  const d = feuille(id ? 'Modifier la bobine' : modele ? 'Dupliquer la bobine' : 'Ajouter une bobine', () => ({
    corps: `<div class="vedette"><div class="dessin" id="apercu" style="width:120px;height:120px"></div><span id="niveau"></span></div>
      <section class="carte"><h2>Filament</h2>
        <div class="champ"><span>Marque</span><button class="second" data-a="marque" id="marque"></button></div>
        <label class="champ"><span>Matière</span><select data-f="materialId">${Object.entries(cat.groupes).map(([g, nom]) => {
          const l = matieres.filter(m => m.group === g);
          return l.length ? `<optgroup label="${esc(nom)}">${options(l.map(m => ({ id: m.id, nom: m.advanced ? `${m.name} (avancée)` : m.name })), f.materialId)}</optgroup>` : '';
        }).join('')}</select></label>
        ${texte('variant', 'Variante / gamme (facultatif)', 'placeholder="ex. PLA Matte, PETG HF"')}<div class="puces" id="variantes"></div>
        <label class="champ"><span>Renfort</span><select data-f="reinforcementId"><option value="">Aucun</option>${options(cat.renforts, f.reinforcementId)}</select></label>
        <label class="champ"><span>Finition</span><select data-f="finishId"><option value="">Aucune</option>${cat.finitions.map(g => `<optgroup label="${esc(g.nom)}">${options(g.valeurs, f.finishId)}</optgroup>`).join('')}</select></label></section>
      <section class="carte"><h2>Couleur</h2>
        ${texte('colorName', 'Nom de la couleur', 'placeholder="ex. Bleu glacier"')}<div id="teinte"></div>
        <label class="champ"><span>Type</span><select data-f="colorMode">${options(cat.modes, f.colorMode)}</select></label><div id="couleurs" style="display:grid;gap:12px"></div></section>
      <section class="carte"><h2>Poids restant</h2>${nombre('remainingWeightGrams', 'En grammes (bobine pleine : 1 000 g)')}</section>
      <section class="carte" id="compat"></section>
      <section class="carte"><h2>Rangement et achat</h2>
        <label class="champ"><span>Type de bobine</span><select data-f="spoolType">${options(cat.supports, f.spoolType)}</select></label>
        ${texte('location', 'Emplacement (facultatif)', 'placeholder="ex. Étagère 2, boîte sèche"')}${nombre('purchasePriceEur', 'Prix payé en € (facultatif)', 'ex. 24,90')}
        <label class="champ"><span>Notes (facultatif)</span><textarea data-f="notes">${esc(f.notes)}</textarea></label></section>
      <section class="carte"><h2>Températures de l'étiquette</h2><p class="petit doux">Facultatif, en °C. Elles remplacent les valeurs génériques pour cette bobine.</p>
        <div class="duo">${nombre('nozzleTempMinC', 'Buse, minimum')}${nombre('nozzleTempMaxC', 'Buse, maximum')}${nombre('bedTempMinC', 'Plateau, minimum')}${nombre('bedTempMaxC', 'Plateau, maximum')}</div></section>`,
    pied: '<p class="erreur centre" id="erreur" role="alert"></p><button class="principal" data-a="enregistrerFiche">Enregistrer</button>'
  }));

  const majTeinte = () => {
    const z = $('#teinte', d);
    if (!z) return;
    const t = nuancier && f.colors.length === 1 && f.colorName.trim().length > 1
      ? nuancier.teinte(f.colorName, f.brandId ? marquesLiees(f.brandId) : null, f.materialId) : null;
    if (!t || t.hex.join() === f.colors.join()) { z.innerHTML = ''; return; }
    z.innerHTML = `<button class="ligne second" style="justify-content:start;border-radius:12px" data-a="prendreTeinte">${rond(t.hex)}<span class="t"><b>Utiliser cette teinte</b><span class="s">${esc(t.nom)} (${esc(t.origine)})</span></span></button>`;
    z.teinte = t;
  };
  const majCouleurs = () => {
    const n = f.colors.length, arc = f.colorMode === 'arc-en-ciel';
    $('#couleurs', d).innerHTML = f.colors.map((c, i) => `<div class="champ"><span>${n > 1 ? `Couleur ${i + 1}` : 'Couleur'}</span><div class="avec-unite">${rond([N.normaliserHex(c) ?? '#8C8C8C'])}
        <input data-couleur="${i}" value="${esc(c)}" aria-label="Code HEX" autocomplete="off" autocapitalize="characters" autocorrect="off" maxlength="7"><button class="lien" data-a="nuancier" data-id="${i}">Nuancier</button></div></div>`).join('')
      + (n > 1 ? `<div class="puces">${arc ? `<button class="puce" data-a="plusCouleur" ${n >= 10 ? 'disabled' : ''}>Ajouter</button><button class="puce" data-a="moinsCouleur" ${n <= 3 ? 'disabled' : ''}>Retirer</button>` : ''}
        <button class="puce" data-a="nuancier" data-id="">Multicolore d'un fabricant</button></div>` : '');
  };
  const maj = () => {
    const p = lu('remainingWeightGrams') ?? 0;
    $('#apercu', d).innerHTML = N.dessinBobine(p, f.colors.map(c => N.normaliserHex(c) ?? '#8C8C8C'), f.colorMode, f.spoolType, 'Aperçu de la bobine');
    $('#niveau', d).innerHTML = badge(Math.min(1000, Math.max(0, p)));
    const mat = cat.matieres.get(f.materialId), m = machineDefaut();
    if (mat) {
      const x = diagnostic(mat, fiche(), m);
      $('#compat', d).innerHTML = `<h2>${esc(m.name)}</h2>${verdicts(x, m)}${listeRaisons([...x.raisonsMachine, ...x.raisonsChargeur].filter(r => r.genre === 'condition' || r.genre === 'blocage'))}`;
    }
    if ($('#erreur', d).textContent) montrerErreurs();
  };
  const majMatiere = () => {
    const mat = cat.matieres.get(f.materialId);
    $('#variantes', d).innerHTML = (mat?.variants ?? []).map(v => {
      const p = N.plier(v).includes(N.plier(mat.code)) ? v : `${mat.code} ${v}`;
      return `<button class="puce" data-a="variante" data-id="${esc(p)}">${esc(v)}</button>`;
    }).join('');
  };
  const majMarque = () => { $('#marque', d).textContent = f.brandName || 'Choisir…'; };
  const montrerErreurs = () => {
    const e = erreurs(), k = Object.keys(e)[0];
    for (const i of d.querySelectorAll('[data-f]')) i.setAttribute('aria-invalid', String(!!e[i.dataset.f]));
    $('#marque', d).setAttribute('aria-invalid', String(!!e.brandName));
    for (const i of d.querySelectorAll('[data-couleur]')) i.setAttribute('aria-invalid', String(!N.normaliserHex(i.value)));
    $('#erreur', d).textContent = k ? e[k] : '';
    return k;
  };
  const ajusterCouleurs = () => {
    const nb = cat.modes.find(m => m.id === f.colorMode)?.nbCouleurs, r = ['#347BE8', '#EA4DAB', '#F4B942', '#18A978'];
    if (nb == null && f.colors.length >= 3) return;
    const n = nb ?? 4;
    while (f.colors.length < n) f.colors.push(r[f.colors.length % 4]);
    f.colors.length = n;
  };
  const toutMettreAJour = () => {
    for (const i of d.querySelectorAll('[data-f]')) i.value = f[i.dataset.f] ?? '';
    majMarque(); majMatiere(); majCouleurs(); majTeinte(); maj();
  };
  toutMettreAJour();

  d.addEventListener('input', e => {
    const { f: k, couleur } = e.target.dataset;
    if (couleur) {
      f.colors[couleur] = e.target.value;
      $('.rond', e.target.parentElement).outerHTML = rond([N.normaliserHex(e.target.value) ?? '#8C8C8C']);
      majTeinte();
    } else if (k) {
      f[k] = e.target.value;
      if (k === 'reinforcementId' || k === 'finishId') f[k] ||= null;
      if (k === 'materialId') majMatiere();
      if (k === 'colorMode') { ajusterCouleurs(); majCouleurs(); }
      if (k === 'colorName' || k === 'materialId' || k === 'colorMode') majTeinte();
    } else return;
    maj();
  });

  /** Même règle que sur le Mac : une seule couleur, ou toute la bobine (index vide). */
  const appliquer = (c, index) => {
    if (index != null) { f.colors[index] = c.hex[0]; } else {
      const garder = c.hex.length === 1 && f.colors.length === 1 && c.mode === 'unicolore';
      f.colors = [...c.hex];
      if (!garder) f.colorMode = c.mode;
    }
    if (c.nom) f.colorName = c.nom;
    if (c.fabricant) {
      const x = c.fabricant;
      f.brandId = x.marqueId ?? null;
      f.brandName = cat.marques.get(x.marqueId)?.name ?? x.marque;
      if (x.matiereId && cat.matieres.has(x.matiereId)) { f.materialId = x.matiereId; f.variant = N.memeTexte(x.gamme, x.matiere) ? '' : x.gamme; }
      f.finishId = x.finitionId;
    }
    if (cat.modes.find(m => m.id === f.colorMode)?.nbCouleurs !== f.colors.length && f.colorMode !== 'arc-en-ciel') ajusterCouleurs();
    toutMettreAJour();
  };

  d.actions = {
    marque: () => choisirMarque(m => {
      f.brandId = m.id; f.brandName = m.nom;
      if (m.gamme && !f.variant.trim()) f.variant = m.gamme;
      toutMettreAJour();
    }),
    variante: el => { f.variant = el.dataset.id; toutMettreAJour(); },
    prendreTeinte: () => { const t = $('#teinte', d).teinte; appliquer({ hex: t.hex, mode: t.mode }, null); },
    plusCouleur: () => { f.colors.push('#EA4DAB'); majCouleurs(); maj(); },
    moinsCouleur: () => { f.colors.pop(); majCouleurs(); maj(); },
    nuancier: el => {
      const index = el.dataset.id === '' || f.colors.length === 1 ? null : Number(el.dataset.id);
      ouvrirNuancier({ hex: N.normaliserHex(f.colors[index ?? 0]) ?? '#347BE8', uneSeule: index != null, onglet: el.dataset.id === '' ? 'fabricants' : 'palette', brouillon: f }, c => appliquer(c, index));
    },
    enregistrerFiche: async () => {
      const k = montrerErreurs();
      if (k) { ($(`[data-f="${k}"]`, d) ?? $(k === 'brandName' ? '#marque' : '[data-couleur]', d)).scrollIntoView({ block: 'center' }); return; }
      const v = fiche();
      const ok = await enregistrer(x => {
        const y = id ? N.modifierBobine(x, id, v) : N.creerBobine(x, Object.fromEntries(Object.keys(N.bobineVide()).map(c => [c, v[c]]))).donnees;
        return { ...y, recentes: [...new Set([...v.colors, ...(y.recentes ?? [])])].slice(0, 12) };
      });
      if (ok) { d.sur = true; d.close(); annoncer(id ? 'Bobine modifiée' : 'Bobine ajoutée'); }
    }
  };
  const empreinte = JSON.stringify(f);
  d.avantFermer = async () => JSON.stringify(f) === empreinte
    || question('Abandonner la saisie ?', "Ce que tu as tapé n'est pas enregistré.", [['Continuer la saisie', false], ['Abandonner', true, 'second danger']]);
}

function choisirMarque(surChoix) {
  let r = '';
  const toutes = [...cat.marques.values()].filter(m => !m.archived && m.status !== 'alias').sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  // Les marques déjà en stock d'abord : ce sont les plus utilisées.
  const enStock = new Set(actives().map(b => b.brandId));
  const liste = () => {
    const t = N.plier(r.trim());
    const l = toutes.filter(m => !t || N.plier(m.name).includes(t) || (m.aliases ?? []).some(a => N.plier(a).includes(t)));
    const existe = toutes.some(m => N.memeTexte(m.name, r) || (m.aliases ?? []).some(a => N.memeTexte(a, r)));
    const ligne = m => `<button class="ligne" data-a="prendreMarque" data-id="${esc(m.id)}"><span class="t"><b>${esc(m.name)}</b>${m.status === 'gamme' && m.parentId ? `<span class="s">gamme de ${esc(cat.marques.get(m.parentId)?.name)}</span>` : ''}</span></button>`;
    const devant = t ? [] : l.filter(m => enStock.has(m.id));
    return (t && !existe ? `<button class="ligne" data-a="nouvelleMarque"><span class="t"><b>Ajouter « ${esc(r.trim())} »</b><span class="s">Nouvelle marque, créée sur le Mac à l'import</span></span></button>` : '')
      + [...devant, ...l.filter(m => !devant.includes(m))].map(ligne).join('');
  };
  const f = feuille('Marque', () => ({ corps: `<input type="search" placeholder="Rechercher ou ajouter une marque" aria-label="Rechercher une marque" autocomplete="off" autocorrect="off"><div class="liste">${liste()}</div>` }));
  f.addEventListener('input', e => { r = e.target.value; $('.liste', f).innerHTML = liste(); });
  f.actions = {
    prendreMarque: el => {
      const m = cat.marques.get(el.dataset.id), p = m.status === 'gamme' ? cat.marques.get(m.parentId) : null;
      f.close();
      surChoix(p ? { id: p.id, nom: p.name, gamme: m.name } : { id: m.id, nom: m.name });
    },
    nouvelleMarque: () => { f.close(); surChoix({ id: null, nom: r.trim() }); }
  };
}

// ───────────── Nuancier : palette, fabricants, réglage manuel ─────────────

async function ouvrirNuancier({ hex, uneSeule, onglet, brouillon }, surChoix) {
  try { await chargerNuancier(); } catch { question('Nuancier indisponible', "La liste des couleurs n'a pas pu être lue. Reconnecte l'iPhone à Internet, puis rouvre l'appli.", [['OK', true]]); return; }
  const v = { onglet, texte: '', famille: '', marque: !!brouillon.brandId && nuancier.fabricants.some(c => c.marqueId === brouillon.brandId), matiere: true, max: 80, tsl: N.hexVersTSL(hex) };
  const pastille = (h, nom) => `<button data-a="prendreCouleur" data-hex="${esc(h)}" data-nom="${esc(nom)}"><i style="background:${esc(h)}"></i>${esc(nom || h)}</button>`;
  const resultats = () => {
    if (v.onglet === 'palette') {
      const l = nuancier.chercherPalette(v.texte, v.famille || null), libre = !v.texte.trim() && !v.famille;
      const bloc = (t, x) => (x.length && libre ? `<h2>${t}</h2><div class="nuances">${x.join('')}</div>` : '');
      return bloc('Mes couleurs', (donnees.base?.myColors ?? []).map(c => pastille(c.hex, c.name))) + bloc('Récentes', (donnees.recentes ?? []).map(h => pastille(h, '')))
        + (libre ? '<h2>Palette</h2>' : '') + (l.length ? `<div class="nuances">${l.map(p => pastille(p.hex, p.nom)).join('')}</div>` : '<p class="vide doux">Aucune teinte trouvée.</p>');
    }
    const l = nuancier.chercherFabricants(v.texte, { marques: v.marque ? marquesLiees(brouillon.brandId) : null, matiereId: v.matiere ? brouillon.materialId : null, uneSeule });
    v.resultats = l;
    return `<p class="petit doux">${pluriel(l.length, 'couleur')}. Teintes indicatives.</p>` + (l.length ? `<div class="liste">${l.slice(0, v.max).map((c, i) => `<button class="ligne" data-a="prendreFabricant" data-id="${i}">${rond(c.hex)}
      <span class="t"><b>${esc(c.nom)}</b><span class="s">${esc(c.marque)} · ${esc(c.gamme)}${c.arretee ? ' · plus vendue' : ''}</span></span></button>`).join('')}</div>` : '')
      + (l.length > v.max ? '<button class="second" data-a="plus">Afficher la suite</button>' : '');
  };
  const f = feuille('Choisir une couleur', () => {
    const tete = segments('ongletCouleur', [['palette', 'Palette'], ['fabricants', 'Fabricants'], ['manuel', 'Réglage']], v.onglet);
    if (v.onglet === 'manuel') {
      return {
        corps: `${tete}<div class="apercu"></div>${[['t', 'Teinte', 360], ['s', 'Saturation', 100], ['l', 'Luminosité', 100]].map(([k, n, m]) =>
          `<label class="champ"><span>${n}</span><input type="range" data-tsl="${k}" min="0" max="${m}" value="${Math.round(v.tsl[k] * (k === 't' ? 1 : 100))}"></label>`).join('')}
          <label class="champ"><span>Code HEX</span><input data-hexa autocomplete="off" autocapitalize="characters" autocorrect="off" maxlength="7"></label>`,
        pied: '<button class="principal" data-a="prendreManuel">Utiliser cette couleur</button>'
      };
    }
    return { corps: `${tete}<input type="search" value="${esc(v.texte)}" placeholder="Nom ou code #RRGGBB" aria-label="Rechercher une couleur" autocomplete="off" autocorrect="off">
      ${v.onglet === 'palette' ? `<select data-famille aria-label="Famille de couleur"><option value="">Toutes les familles</option>${cat.familles.filter(x => x.id !== 'multicolore').map(x => `<option value="${x.id}" ${x.id === v.famille ? 'selected' : ''}>${esc(x.nom)}</option>`).join('')}</select>`
        : `<div class="puces">${brouillon.brandId ? `<button class="puce" data-a="filtreMarque" aria-pressed="${v.marque}">${esc(brouillon.brandName)} seulement</button>` : ''}
          <button class="puce" data-a="filtreMatiere" aria-pressed="${v.matiere}">${esc(cat.matieres.get(brouillon.materialId)?.code)} seulement</button></div>`}
      <div class="res" style="display:grid;gap:12px">${resultats()}</div>` };
  });
  const maj = (depuisHex) => {
    if (v.onglet !== 'manuel') return;
    const h = N.tslVersHex(v.tsl), { t, s } = v.tsl, x = (a, b, c) => N.tslVersHex({ t: a, s: b, l: c });
    $('.apercu', f).style.background = h;
    $('[data-tsl=t]', f).style.setProperty('--piste', 'linear-gradient(90deg,red,#ff0,#0f0,#0ff,#00f,#f0f,red)');
    $('[data-tsl=s]', f).style.setProperty('--piste', `linear-gradient(90deg,${x(t, 0, .5)},${x(t, 1, .5)})`);
    $('[data-tsl=l]', f).style.setProperty('--piste', `linear-gradient(90deg,#000,${x(t, s, .5)},#fff)`);
    if (!depuisHex) $('[data-hexa]', f).value = h;
  };
  const redessiner = () => { f.dessiner(); maj(); };
  maj();
  let attente;
  f.addEventListener('input', e => {
    const c = e.target;
    if (c.dataset.tsl) { v.tsl[c.dataset.tsl] = c.value / (c.dataset.tsl === 't' ? 1 : 100); maj(); return; }
    if ('hexa' in c.dataset) {
      const h = N.normaliserHex(c.value);
      c.setAttribute('aria-invalid', String(!h));
      if (h) { v.tsl = N.hexVersTSL(h); for (const k of 'tsl') $(`[data-tsl=${k}]`, f).value = Math.round(v.tsl[k] * (k === 't' ? 1 : 100)); maj(true); }
      return;
    }
    if ('famille' in c.dataset) v.famille = c.value; else v.texte = c.value;
    v.max = 80;
    clearTimeout(attente);
    attente = setTimeout(() => { const z = $('.res', f); if (z) z.innerHTML = resultats(); }, 120);
  });
  const finir = c => { f.close(); surChoix(c); };
  f.actions = {
    ongletCouleur: el => { v.onglet = el.dataset.id; redessiner(); $('.corps', f).scrollTop = 0; },
    filtreMarque: () => { v.marque = !v.marque; redessiner(); },
    filtreMatiere: () => { v.matiere = !v.matiere; redessiner(); },
    plus: () => { v.max += 150; $('.res', f).innerHTML = resultats(); },
    prendreCouleur: el => finir({ hex: [el.dataset.hex], mode: 'unicolore', nom: el.dataset.nom || null }),
    prendreFabricant: el => {
      const c = v.resultats[el.dataset.id];
      finir({ hex: c.hex, mode: c.mode, nom: c.nom, fabricant: uneSeule ? null : c });
    },
    prendreManuel: () => {
      // Un code tapé exactement est gardé tel quel (la conversion en curseurs peut l'arrondir).
      const tape = $('[data-hexa]', f).value;
      if (!N.normaliserHex(tape)) { $('[data-hexa]', f).focus(); return; }
      finir({ hex: [N.normaliserHex(tape)], mode: 'unicolore', nom: null });
    }
  };
}

// ───────────── Échange avec le Mac ─────────────

function nomFichier() {
  const d = new Date(), z = n => String(n).padStart(2, '0');
  return `Filament Stock - pour Mac ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}h${z(d.getMinutes())}.json`;
}

async function envoyer() {
  // Tout est déjà en mémoire : iOS exige que le partage s'ouvre tout de suite après le toucher.
  const ids = new Set(donnees.journal.map(e => e.change.id));
  const fichier = new File([JSON.stringify(N.fichierPourMac(donnees), null, 2)], nomFichier(), { type: 'application/json' });
  let parti = true;
  if (navigator.canShare?.({ files: [fichier] })) {
    try { await navigator.share({ files: [fichier] }); } catch (e) {
      if (e.name !== 'AbortError') { telecharger(fichier); } else {
        parti = await question('Le fichier est-il arrivé sur le Mac ?', "Dans le doute, réponds Non : tu pourras le renvoyer, le Mac ne compte jamais deux fois.", [['Non', false], ['Oui, il est arrivé', true]]);
      }
    }
  } else telecharger(fichier);
  if (!parti) return;
  if (await enregistrer(d => N.marquerEnvoyes(d, ids, new Date().toISOString()))) {
    annoncer("Fichier prêt. Importe-le sur le Mac, page Échanges.");
  }
}
function telecharger(fichier) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(fichier);
  a.download = fichier.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function importer(fichier) {
  let r;
  try { r = N.recevoir(donnees, N.lireFichierMac(await fichier.text())); } catch (e) {
    await question('Import impossible', e.message, [['OK', true]]);
    return;
  }
  const lignes = [`Le stock de l'iPhone sera remplacé par celui du Mac : ${pluriel(r.donnees.base.spools.filter(b => !b.archived).length, 'bobine')}.`];
  if (r.acceptes.length) lignes.push(`${pluriel(r.acceptes.length, 'changement')} de l'iPhone bien ${r.acceptes.length > 1 ? 'importés' : 'importé'} sur le Mac.`);
  if (r.refuses.length) lignes.push(`${pluriel(r.refuses.length, 'changement')} ${r.refuses.length > 1 ? 'refusés' : 'refusé'} sur le Mac : ${r.refuses.length > 1 ? 'ils disparaissent' : 'il disparaît'} de l'iPhone.`);
  if (r.restants.length) lignes.push(`${pluriel(r.restants.length, 'changement')} pas encore sur le Mac : ${r.restants.length > 1 ? 'gardés' : 'gardé'} sur l'iPhone.`);
  if (!await question('Importer ce fichier ?', lignes.join('\n'), [['Importer', true], ['Annuler', false]])) return;
  if (await enregistrer(() => r.donnees)) { vue.onglet = 'stock'; dessinerPage(); scrollTo(0, 0); annoncer('Stock du Mac importé'); }
}

// ───────────── Installation ─────────────

const installee = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const surIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

const etapesInstallation = `<ol class="etapes">
  <li>Dans Safari, touche le bouton <b>Partager</b> (un carré avec une flèche vers le haut). S'il n'est pas visible, il est dans le menu <b>···</b>.</li>
  <li>Fais défiler et touche <b>Sur l'écran d'accueil</b>.</li>
  <li>Si un interrupteur parle d'app web, laisse-le activé. Touche <b>Ajouter</b>.</li>
  <li>Ferme Safari et ouvre <b>Filament Stock</b> avec sa nouvelle icône.</li></ol>`;

function accueilInstallation() {
  $('#page').innerHTML = `<div class="vedette"><img src="icone-192.png" alt="" width="96" height="96" style="border-radius:22px"><h1>Filament Stock</h1><p class="doux">Installe d'abord l'appli sur l'écran d'accueil.</p></div>
    <section class="carte">${etapesInstallation}</section>
    <p class="doux petit">Pourquoi ? Dans un simple onglet, Safari peut effacer les données. Une fois installée, l'appli s'ouvre aussi sans réseau.</p>
    <button class="lien" data-a="essayer" style="justify-content:center">Juste essayer, sans installer</button>`;
}

// ───────────── Actions ─────────────

const ACTIONS = {
  onglet: el => { vue.onglet = el.dataset.id; dessinerPage(); scrollTo(0, 0); },
  filtre: el => { vue.filtre = el.dataset.id; dessinerPage(); },
  chemin: el => { vue.chemin = el.dataset.id; dessinerPage(); },
  vueCompat: el => { vue.compat = el.dataset.id; dessinerPage(); },
  voirBobine: el => voirBobine(el.dataset.id),
  voirCompat: el => voirCompat(el.dataset.id, el.dataset.bobine),
  voirConso: el => voirConso(el.dataset.id),
  impression, envoyer, ajouter: () => formulaire(), essayer: () => dessinerPage(),
  modifier: el => formulaire(el.dataset.id),
  dupliquer: el => {
    const b = etat.bobines.get(el.dataset.id);
    el.closest('dialog').close();
    formulaire(null, { ...b, remainingWeightGrams: N.POIDS_MAX, archived: false });
  },
  archiver: async el => {
    const b = etat.bobines.get(el.dataset.id), d = el.closest('dialog');
    if (!b.archived && !await question('Archiver cette bobine ?', "Elle sort du stock mais n'est pas supprimée : tu la retrouves dans Archives.", [['Archiver', true], ['Annuler', false]])) return;
    if (await enregistrer(x => N.modifierBobine(x, b.id, { archived: !b.archived }))) { d.close(); annoncer(b.archived ? 'Bobine remise en stock' : 'Bobine archivée'); }
  },
  annulerConso: async el => {
    const d = el.closest('dialog'), l = trouverImpression(el.dataset.id).actives.filter(c => etat.bobines.has(c.spoolId));
    const g = N.grammes(l.reduce((s, c) => s + c.removedGrams, 0)), dejaEnvoyee = l.some(c => c.surMac || c.entree.envoye);
    if (!await question('Annuler cette impression ?', `${g} reviennent sur ${l.length > 1 ? `les ${l.length} bobines` : 'la bobine'}.${dejaEnvoyee ? ' Le Mac le verra au prochain envoi.' : ''}`, [["Annuler l'impression", true], ['Ne rien changer', false]])) return;
    if (await enregistrer(x => N.annulerImpression(x, l.map(c => c.id)))) { if (d.open) d.close(); annoncer('Impression annulée'); }
  },
  effacer: async el => {
    const e = donnees.journal.find(x => x.change.id === el.dataset.id);
    const creation = e.change.type === 'spoolCreate';
    if (await question('Effacer ce changement ?', creation ? "La bobine ajoutée disparaît de l'iPhone, avec tout ce que tu as noté dessus." : "La bobine revient à son état d'avant. Le Mac n'en saura rien.", [['Effacer', true], ['Annuler', false]])) enregistrer(x => N.effacer(x, e.change.id));
  },
  installer: () => feuille("Installer l'appli", () => ({ corps: `<section class="carte">${etapesInstallation}</section>` })),
  miseAJour: async () => {
    if (!navigator.onLine) { annoncer('Pas de réseau pour le moment'); return; }
    try {
      const r = await navigator.serviceWorker?.getRegistration();
      if (!r) { annoncer('Mise à jour impossible ici'); return; }
      await r.update();
      annoncer(r.installing || r.waiting ? 'Nouvelle version en cours de chargement…' : 'Tu as la dernière version');
    } catch { annoncer('Vérification impossible, réessaie plus tard'); }
  },
  fermer: async el => {
    const d = el.closest('dialog');
    if (!d.avantFermer || await d.avantFermer()) d.close();
  }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.disabled) return;
  const a = el.closest('dialog')?.actions?.[el.dataset.a] ?? ACTIONS[el.dataset.a];
  a?.(el);
});
// Touche Échap ou geste de fermeture : même contrôle que le bouton Fermer.
document.addEventListener('cancel', e => {
  if (e.target.avantFermer) { e.preventDefault(); ACTIONS.fermer(e.target.firstElementChild); }
}, true);
document.addEventListener('input', e => {
  if (e.target.dataset.i === 'recherche') { vue.recherche = e.target.value; $('#liste').innerHTML = listeStock(); }
});
document.addEventListener('change', e => {
  const c = e.target;
  if (c.dataset.i === 'machine') { vue.machine = c.value; vue.chemin = null; dessinerPage(); }
  if (c.dataset.i === 'fichier' && c.files[0]) { const f = c.files[0]; c.value = ''; importer(f); }
});

// ───────────── Démarrage ─────────────

async function demarrer() {
  const dejaControlee = !!navigator.serviceWorker?.controller;
  navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (dejaControlee) annoncer('Nouvelle version prête', 'Recharger', recharger);
  });
  try {
    [base] = await Promise.all([ouvrirBase(), chargerCatalogue()]);
    donnees = { ...N.donneesVides(), ...(await lireBase() ?? {}) };
    preparer();
  } catch (e) {
    $('#page').innerHTML = `<div class="carte alerte"><h2>L'appli n'a pas pu s'ouvrir</h2><p>Ferme-la complètement et rouvre-la avec du réseau. Ne la supprime pas : tes données sont dedans.</p><p class="petit">${esc(e?.message)}</p></div>`;
    return;
  }
  navigator.storage?.persist?.().catch(() => {});
  if (surIPhone() && !installee() && !donnees.base && !donnees.journal.length) accueilInstallation(); else dessinerPage();
}
demarrer();
