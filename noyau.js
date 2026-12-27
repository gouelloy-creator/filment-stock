// noyau.js — Filament Stock iPhone, version 2 (lot 11)
// Le « cerveau » : nombres, journal des changements, fichiers d'échange, coûts, rachat,
// compatibilité, nuancier.
// Aucun affichage et aucun accès au stockage ici. Les règles sont les mêmes que sur le Mac
// (AnalyseEchange, Couts, Rachat, Compatibilite et NuancierCouleurs.swift).
// Les clés des fichiers (spools, changes…) ne doivent JAMAIS être renommées.

export const VERSION = '2.0';
export const FORMAT_ECHANGE = 'filament-stock-echange';
export const FORMAT_SAUVEGARDE = 'filament-stock-sauvegarde';
export const FORMAT_VERSION = 1;
export const POIDS_MAX = 1000;
export const ID_KOBRA = 'kobra-s1-combo';
/** Annoncé par le Mac à partir du lot 11 : il sait enregistrer la durée d'une impression. */
export const DUREE_IMPRESSION = 'printDuration';

// ───────────── Nombres (virgule ou point) ─────────────

/** « 24,90 », « 24.90 », « 1 000 g » -> nombre ; null si ce n'est pas un nombre. */
export function lireNombre(texte) {
  const t = String(texte ?? '').replace(/\s/g, '').replace(/(€|°C|g)$/i, '').replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null;
}

const enFrancais = (v, min, max, groupes = true) =>
  v.toLocaleString('fr-FR', { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: groupes });

/** 850 g, 764,5 g, 1 000 g */
export const grammes = g => enFrancais(g, 0, 1) + '\u00a0g';
/** 850 g sous un kilo, 12,4 kg au-delà */
export const poidsTotal = g => (g < 1000 ? grammes(g) : enFrancais(g / 1000, 1, 1) + '\u00a0kg');
export const euros = v => enFrancais(v, 2, 2) + '\u00a0€';
export const decimal2 = v => enFrancais(v, 2, 2, false);
export const court = v => enFrancais(v, 0, 2, false);

export function plage(min, max) {
  if (min == null && max == null) return null;
  if (max == null) return `${min} °C minimum`;
  if (min == null) return `${max} °C maximum`;
  return min === max ? `${min} °C` : `${min} à ${max} °C`;
}

// ───────────── Textes ─────────────

export const plier = s => String(s ?? '').replace(/œ/gi, 'oe').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const memeTexte = (a, b) => plier(a).trim() === plier(b).trim();

export function normaliserHex(texte) {
  const s = String(texte ?? '').trim().replace(/^#/, '').toUpperCase();
  return /^[0-9A-F]{6}$/.test(s) ? '#' + s : null;
}

/** Identifiants en majuscules, comme ceux que le Mac écrit : « 8F2C… ». */
export const nouvelId = () => crypto.randomUUID().toUpperCase();
const cle = id => (id == null ? null : String(id).toUpperCase());

// ───────────── Niveaux de stock ─────────────

export function niveau(g) {
  const n = Math.round(g);
  if (n <= 0) return 'vide';
  if (n < 100) return 'presque-vide';
  if (n < 350) return 'faible';
  if (n < 750) return 'entamee';
  return 'pleine';
}

// ───────────── Bobines ─────────────

export const CHAMPS = {
  brandId: 'Marque', brandName: 'Marque', materialId: 'Matière', variant: 'Variante',
  colorName: 'Nom de couleur', colorMode: 'Type de couleur', colors: 'Couleurs',
  remainingWeightGrams: 'Poids restant', finishId: 'Finition', reinforcementId: 'Renfort',
  spoolType: 'Type de bobine', location: 'Emplacement', purchasePriceEur: 'Prix payé',
  notes: 'Notes', archived: 'Archivée',
  nozzleTempMinC: 'Buse mini', nozzleTempMaxC: 'Buse maxi',
  bedTempMinC: 'Plateau mini', bedTempMaxC: 'Plateau maxi'
};

export function bobineVide() {
  return {
    brandId: null, brandName: '', materialId: 'pla', variant: '', colorName: '',
    colorMode: 'unicolore', colors: ['#347BE8'], remainingWeightGrams: POIDS_MAX,
    finishId: null, reinforcementId: null, spoolType: 'plastique', location: '',
    purchasePriceEur: null, notes: '', archived: false,
    nozzleTempMinC: null, nozzleTempMaxC: null, bedTempMinC: null, bedTempMaxC: null
  };
}

/** Complète une bobine reçue : les champs absents prennent leur valeur par défaut. */
function completer(b) {
  const r = { ...bobineVide(), ...b, id: cle(b.id) };
  for (const [k, v] of Object.entries(bobineVide())) if (r[k] === undefined || (r[k] === null && v !== null)) r[k] = v;
  if (!Array.isArray(r.colors) || !r.colors.length) r.colors = ['#347BE8'];
  r.colors = r.colors.map(c => normaliserHex(c) ?? '#8C8C8C');
  return r;
}

/** Même valeur à l'œil : poids au gramme, prix au centime (règle du Mac). */
export function pareil(champ, a, b) {
  a ??= null; b ??= null;
  if (typeof a === 'number' && typeof b === 'number') {
    return champ === 'remainingWeightGrams' ? Math.round(a) === Math.round(b) : Math.abs(a - b) < 0.005;
  }
  if (Array.isArray(a) && Array.isArray(b)) return a.join().toUpperCase() === b.join().toUpperCase();
  return a === b;
}

// ───────────── Journal ─────────────
// donnees = {
//   base     : dernier contenu reçu du Mac (snapshot), ou null
//   journal  : changements pas encore confirmés par le Mac : { envoye, change }
//   … }
// L'état affiché = base + journal rejoué par-dessus. On ne modifie jamais la base à la main.

export function donneesVides() {
  return { base: null, baseDate: null, recuLe: null, envoyeLe: null, journal: [], recentes: [] };
}

/** Rejoue le journal. Renvoie les bobines, les consommations et le détail de chaque changement. */
export function rejouer(donnees) {
  const bobines = new Map((donnees.base?.spools ?? []).map(b => [b.id, b]));
  const consos = new Map((donnees.base?.consumptions ?? []).map(c => [c.id, { ...c, surMac: true }]));
  const lignes = [];
  for (const e of donnees.journal) {
    const c = e.change;
    const l = { entree: e, change: c, avant: null, apres: null, probleme: null };
    const id = c.spoolId ?? consos.get(c.consumptionId)?.spoolId ?? c.spool?.id;
    const b = bobines.get(id);
    l.avant = b ?? null;
    l.bobineId = id;
    const seuil = donnees.base?.restockThresholdGrams ?? 100;
    const garder = n => {
      // Même règle que le Mac : une bobine « à ne pas racheter » remplie à la main est de nouveau surveillée.
      if (b?.restockStatus === 'ignore' && b.remainingWeightGrams < seuil && n.remainingWeightGrams >= seuil) {
        n = { ...n, restockStatus: null };
      }
      bobines.set(id, n);
      l.apres = n;
    };
    if (c.type === 'spoolCreate') {
      if (b) l.probleme = 'Cette bobine est déjà dans le stock.';
      else garder(completer(c.spool));
    } else if (c.type === 'consumption') {
      if (consos.has(c.id)) l.probleme = 'Déjà comptée par le Mac.';
      else if (!b) l.probleme = "Cette bobine n'est plus dans le stock du Mac.";
      else {
        const retires = Math.min(c.grams, b.remainingWeightGrams);
        garder({ ...b, remainingWeightGrams: b.remainingWeightGrams - retires });
        consos.set(c.id, {
          id: c.id, spoolId: id, grams: c.grams, removedGrams: retires, printName: c.printName ?? '',
          printerId: c.printerId ?? '', date: c.date, source: 'iphone', cancelled: false,
          printJobId: c.printJobId ?? null, durationMinutes: c.durationMinutes ?? 0,
          surMac: false, entree: e
        });
      }
    } else if (c.type === 'consumptionCancel') {
      const f = consos.get(c.consumptionId);
      if (!f) l.probleme = "La consommation à annuler n'existe plus.";
      else if (f.cancelled) l.probleme = 'Déjà annulée.';
      else if (!b) l.probleme = "Cette bobine n'est plus dans le stock du Mac.";
      else {
        garder({ ...b, remainingWeightGrams: Math.min(POIDS_MAX, b.remainingWeightGrams + f.removedGrams) });
        consos.set(f.id, { ...f, cancelled: true, annulation: e });
        l.conso = f;
      }
    } else if (c.type === 'spoolUpdate') {
      if (!b) l.probleme = "Cette bobine n'est plus dans le stock du Mac.";
      else garder({ ...b, ...c.after, updatedAt: c.date });
    }
    lignes.push(l);
  }
  return { bobines, consos, lignes };
}

/** Date du changement : jamais avant le précédent, pour que le Mac garde le même ordre. */
function dateSuivante(donnees, maintenant = Date.now()) {
  const d = donnees.journal.at(-1)?.change.date;
  return new Date(Math.max(maintenant, d ? Date.parse(d) + 1 : 0)).toISOString();
}

function ajouter(donnees, champs, maintenant) {
  const change = { id: nouvelId(), ...champs, date: dateSuivante(donnees, maintenant) };
  return { ...donnees, journal: [...donnees.journal, { envoye: false, change }] };
}

export function creerBobine(donnees, fiche, maintenant) {
  const d = dateSuivante(donnees, maintenant);
  const spool = { ...fiche, id: nouvelId(), createdAt: d, updatedAt: d };
  for (const k of Object.keys(spool)) if (spool[k] === null) delete spool[k];
  return { donnees: ajouter(donnees, { type: 'spoolCreate', spool }, maintenant), id: spool.id };
}

/** N'enregistre que les champs vraiment changés. Renvoie les mêmes données s'il n'y en a aucun. */
export function modifierBobine(donnees, id, fiche, maintenant) {
  const actuelle = rejouer(donnees).bobines.get(id);
  if (!actuelle) throw new Error("Cette bobine n'existe plus.");
  const before = {}, after = {};
  for (const k of Object.keys(CHAMPS)) {
    if (!(k in fiche) || pareil(k, actuelle[k], fiche[k])) continue;
    before[k] = actuelle[k] ?? null;
    after[k] = fiche[k] ?? null;
  }
  if (!Object.keys(after).length) return donnees;
  return ajouter(donnees, { type: 'spoolUpdate', spoolId: id, before, after }, maintenant);
}

/**
 * Une impression : une consommation par bobine. parts = [{ id, grammes }]
 * Avec une durée, les consommations portent le même printJobId : le Mac n'en fait qu'une impression.
 */
export function noterImpression(donnees, parts, nom, machineId, maintenant, minutes = 0) {
  let d = donnees;
  const impression = minutes > 0 ? { printJobId: nouvelId(), durationMinutes: minutes } : {};
  for (const p of parts) {
    if (!(p.grammes > 0 && p.grammes <= POIDS_MAX)) throw new Error('Quantité incorrecte.');
    const champs = { type: 'consumption', spoolId: p.id, grams: p.grammes, printName: nom.trim(), ...impression };
    if (machineId) champs.printerId = machineId;
    d = ajouter(d, champs, maintenant);
  }
  return d;
}

export const annulerConso = (donnees, id, maintenant) =>
  ajouter(donnees, { type: 'consumptionCancel', consumptionId: id }, maintenant);

/** Annule toute une impression : efface ce qui n'est pas encore parti, annule le reste auprès du Mac. */
export function annulerImpression(donnees, ids, maintenant) {
  let d = donnees;
  for (const id of ids) {
    const e = d.journal.find(x => x.change.id === id);
    d = e && !e.envoye ? effacer(d, id) : annulerConso(d, id, maintenant);
  }
  return d;
}

/**
 * Efface un changement PAS ENCORE ENVOYÉ. Effacer un ajout de bobine efface aussi ce qui suit
 * pour cette bobine. Les valeurs « avant » des modifications suivantes sont recalculées :
 * sans cela, le Mac croirait à un conflit.
 */
export function effacer(donnees, id) {
  const cible = donnees.journal.find(e => e.change.id === id);
  if (!cible || cible.envoye) throw new Error('Ce changement a déjà été envoyé.');
  const avant = rejouer(donnees);
  const bobineCreee = cible.change.type === 'spoolCreate' ? cible.change.spool.id : null;
  const retires = new Set([id]);
  for (const l of avant.lignes) {
    if (bobineCreee && l.bobineId === bobineCreee) retires.add(l.change.id);
    if (l.change.consumptionId && retires.has(l.change.consumptionId)) retires.add(l.change.id);
  }
  let d = { ...donnees, journal: donnees.journal.filter(e => !retires.has(e.change.id)) };
  const anciens = new Map(avant.lignes.map(l => [l.change.id, l.avant]));
  for (let i = 0; i < d.journal.length; i++) {
    const { change, envoye } = d.journal[i];
    if (change.type !== 'spoolUpdate' || envoye) continue;
    const vieux = anciens.get(change.id), neuf = rejouer(d).lignes[i].avant;
    if (!vieux || !neuf) continue;
    const before = { ...change.before };
    for (const k of Object.keys(before)) if (pareil(k, before[k], vieux[k])) before[k] = neuf[k] ?? null;
    d = { ...d, journal: d.journal.with(i, { envoye, change: { ...change, before } }) };
  }
  return d;
}

// ───────────── Fichiers d'échange ─────────────

export function fichierPourMac(donnees, maintenant = new Date()) {
  return {
    format: FORMAT_ECHANGE, formatVersion: FORMAT_VERSION, source: 'iphone',
    createdAt: maintenant.toISOString(), changes: donnees.journal.map(e => e.change)
  };
}

export const marquerEnvoyes = (donnees, ids, date) => ({
  ...donnees, envoyeLe: date,
  journal: donnees.journal.map(e => (ids.has(e.change.id) ? { ...e, envoye: true } : e))
});

/** Lit le texte d'un fichier du Mac. Lève une erreur claire si ce n'est pas le bon fichier. */
export function lireFichierMac(texte) {
  let f;
  try { f = JSON.parse(texte.replace(/^\uFEFF/, '')); } catch {
    throw new Error("Ce fichier n'est pas lisible : il est abîmé, ou ce n'est pas un fichier Filament Stock.");
  }
  if (f?.format === FORMAT_SAUVEGARDE) {
    throw new Error("C'est une sauvegarde du Mac. Il faut le fichier créé avec « Envoyer vers l'iPhone », page Échanges du Mac.");
  }
  if (f?.format !== FORMAT_ECHANGE || typeof f.formatVersion !== 'number') {
    throw new Error('Ce fichier ne vient pas de Filament Stock.');
  }
  if (f.formatVersion > FORMAT_VERSION) {
    throw new Error("Ce fichier vient d'une version plus récente du Mac. Mets d'abord cette appli à jour.");
  }
  if (f.source !== 'mac' || !f.snapshot) {
    throw new Error("C'est un fichier créé par l'iPhone. Il faut celui du Mac : Échanges > « Envoyer vers l'iPhone ».");
  }
  const s = f.snapshot;
  const ok = Array.isArray(s.spools) && Array.isArray(s.brands) && Array.isArray(s.materials)
    && !Number.isNaN(Date.parse(f.createdAt))
    && s.spools.every(b => b?.id && b.materialId && b.remainingWeightGrams >= 0 && b.remainingWeightGrams <= POIDS_MAX);
  if (!ok) throw new Error("Le fichier est incomplet ou abîmé. Rien n'a été modifié.");
  return {
    createdAt: f.createdAt,
    base: {
      ...s, features: Array.isArray(f.features) ? f.features : [],
      spools: s.spools.map(completer),
      consumptions: (s.consumptions ?? []).map(c => ({ ...c, id: cle(c.id), spoolId: cle(c.spoolId) })),
      processedChanges: (s.processedChanges ?? []).map(p => ({ ...p, id: cle(p.id) })),
      myColors: s.myColors ?? [], restockThresholdGrams: s.restockThresholdGrams ?? 100
    }
  };
}

/** Ce que donnerait la réception de ce fichier, sans rien enregistrer. */
export function recevoir(donnees, fichier, maintenant = new Date()) {
  if (donnees.baseDate && Date.parse(fichier.createdAt) < Date.parse(donnees.baseDate)) {
    throw new Error("Ce fichier est plus ancien que le dernier reçu : l'importer ferait revenir le stock en arrière. Refais « Envoyer vers l'iPhone » sur le Mac.");
  }
  const traites = new Map(fichier.base.processedChanges.map(p => [p.id, p.accepted]));
  const restants = [], acceptes = [], refuses = [];
  for (const e of donnees.journal) {
    if (!traites.has(e.change.id)) restants.push(e);
    else (traites.get(e.change.id) ? acceptes : refuses).push(e.change);
  }
  return {
    donnees: { ...donnees, base: fichier.base, baseDate: fichier.createdAt, recuLe: maintenant.toISOString(), journal: restants },
    acceptes, refuses, restants
  };
}

// ───────────── Rachat (mêmes règles que Rachat.swift) ─────────────
// restockStatus : 'demande', 'commandee' ou 'ignore' ; absent = automatique, selon le seuil.
// L'iPhone affiche cet état, il se change sur le Mac.

export function aRacheter(b, seuil) {
  if (b.archived || b.restockStatus === 'commandee' || b.restockStatus === 'ignore') return false;
  return b.restockStatus === 'demande' || b.remainingWeightGrams < seuil;
}
/** Même archivée : une commande en cours ne doit pas disparaître. */
export const enCommande = b => b.restockStatus === 'commandee';

// ───────────── Coûts (mêmes règles que Couts.swift) ─────────────
// Filament = grammes × prix de la bobine de 1 kg ÷ 1 000 ; électricité = heures × kW × prix du kWh.
// Une donnée inconnue n'est jamais inventée : le coût est alors annoncé « incomplet ».

const centimes = v => Math.round(v * 100) / 100;

/** 260 -> « 4 h 20 », 45 -> « 45 min » */
export function duree(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h === 0 ? `${m}\u00a0min` : m === 0 ? `${h}\u00a0h` : `${h}\u00a0h\u00a0${String(m).padStart(2, '0')}`;
}

/** Heures et minutes tapées -> minutes. 0 si rien n'est tapé, null si c'est incorrect. */
export function lireDuree(heures, minutes) {
  const entier = (t, max) => {
    const s = String(t ?? '').trim();
    if (!s) return 0;
    return /^\d+$/.test(s) && Number(s) <= max ? Number(s) : null;
  };
  const h = entier(heures, 999), m = entier(minutes, 59);
  return h == null || m == null ? null : h * 60 + m;
}

/** parts = [{ grammes, prix }], prix null = inconnu. Montant null = aucune donnée pour le calculer. */
export function calculerCout({ parts, minutes, puissanceW, prixKwh }) {
  const connues = parts.filter(p => p.prix != null), sansPrix = parts.length - connues.length;
  const filament = connues.length ? connues.reduce((t, p) => t + p.grammes * p.prix / 1000, 0) : null;
  const electricite = minutes > 0 && puissanceW != null && prixKwh != null
    ? minutes / 60 * puissanceW / 1000 * prixKwh : null;
  const l = [];
  if (sansPrix) l.push(sansPrix > 1 ? `le prix de ${sansPrix} bobines` : parts.length > 1 ? "le prix d'une bobine" : 'le prix de la bobine');
  if (!(minutes > 0)) l.push('la durée');
  if (puissanceW == null) l.push('la puissance de la machine');
  if (prixKwh == null) l.push('le prix du kWh');
  return {
    filament, electricite,
    // Somme des deux montants arrondis : le total affiché tombe toujours juste.
    total: filament == null && electricite == null ? null : centimes(filament ?? 0) + centimes(electricite ?? 0),
    manques: l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l.at(-1)}` : l[0] ?? null
  };
}

/** Tarifs actuels, reçus du Mac. */
export const tarifs = (donnees, machineId) => ({
  puissanceW: donnees.base?.printers?.find(m => m.id === machineId)?.averagePowerW ?? null,
  prixKwh: donnees.base?.electricityPriceEurPerKwh ?? null
});

/** L'historique : une entrée par impression, même avec plusieurs bobines. La plus récente d'abord. */
export function historique(donnees, etat) {
  const jobs = new Map((donnees.base?.printJobs ?? []).map(j => [cle(j.id), j]));
  const meme = (a, b) => a.source === 'iphone' && b.source === 'iphone' && a.printName === b.printName
    && a.printerId === b.printerId && a.spoolId !== b.spoolId && Date.parse(b.date) - Date.parse(a.date) < 500;
  const parImpression = new Map(), seules = [];
  const triees = [...etat.consos.values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || (a.id < b.id ? -1 : 1));
  for (const c of triees) {
    const id = cle(c.printJobId), derniere = seules.at(-1);
    if (id && (jobs.has(id) || c.durationMinutes > 0)) parImpression.set(id, [...(parImpression.get(id) ?? []), c]);
    else if (derniere && meme(derniere.at(-1), c)) derniere.push(c);
    else seules.push([c]);
  }
  const entree = (lignes, job) => {
    const actives = lignes.filter(c => !c.cancelled), c = lignes[0];
    const machineId = job?.printerId ?? c.printerId ?? '', minutes = job?.durationMinutes ?? c.durationMinutes ?? 0;
    // Impression déjà sur le Mac : ses tarifs du jour. Sinon les tarifs actuels.
    const t = job ? { puissanceW: job.averagePowerW ?? null, prixKwh: job.electricityPriceEurPerKwh ?? null } : tarifs(donnees, machineId);
    return {
      id: job ? cle(job.id) : c.id, nom: job?.name ?? c.printName ?? '', date: job?.date ?? c.date, notes: job?.notes ?? '',
      resultat: job?.result ?? null, machineId, minutes, lignes, actives, annulee: !actives.length,
      grammes: (actives.length ? actives : lignes).reduce((s, x) => s + x.grams, 0),
      cout: calculerCout({
        parts: actives.map(x => ({ grammes: x.grams, prix: x.spoolPriceEur ?? etat.bobines.get(x.spoolId)?.purchasePriceEur ?? null })),
        minutes, ...t
      })
    };
  };
  return [...[...parImpression].map(([id, l]) => entree(l, jobs.get(id))), ...seules.map(l => entree(l, null))]
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || (a.id < b.id ? 1 : -1));
}

// ───────────── Marques ─────────────

export function cleMarque(marques, b) {
  if (!b.brandId) return b.brandName.toLowerCase();
  let id = b.brandId;
  for (let i = 0; i < 5; i++) {
    const p = marques.get(id)?.parentId;
    if (!p || p === id) break;
    id = p;
  }
  return id;
}

// ───────────── Compatibilité (mêmes règles que Compatibilite.swift) ─────────────

const GRAVITE = {
  compatible: 0, selon_profil: 1, sous_conditions: 2, a_verifier: 3, a_eviter: 4, deconseille: 5, non_compatible: 6
};
export const gravite = v => GRAVITE[v] ?? 3;
const plusSevere = (a, b) => (gravite(b) > gravite(a) ? b : a);

function comparer(min, max, limite) {
  if (min == null && max == null) return 'inconnue';
  if (min != null && min > limite) return 'depassee';
  if (max != null && max > limite) return 'partielle';
  return 'correcte';
}

export function motAbrasif(variante, mots) {
  return variante.toUpperCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).some(m => {
    const lettres = m.replace(/[^\p{L}]/gu, '');
    return mots.includes(m) || mots.includes(lettres) || (/\p{N}/u.test(m) && mots.some(x => m.endsWith(x)));
  });
}

/**
 * f = { variante, renfortNom, renfortAbrasif, finitionId, supportId, sensibleHumidite,
 *       buseMin, buseMax, plateauMin, plateauMax }
 * base = { machine, chargeur } ; g = réglages génériques de la matière ; m = machine (clés du fichier)
 */
export function evaluer(f, base, g, m, regles) {
  const d = {
    machine: base.machine, chargeur: m.hasFeeder ? base.chargeur : null,
    raisonsMachine: [], raisonsChargeur: [], reglages: {}
  };
  const machine = (genre, texte, auMoins) => {
    d.raisonsMachine.push({ genre, texte });
    if (auMoins) d.machine = plusSevere(d.machine, auMoins);
  };
  const nom = m.feederName || 'Chargeur';
  d.buseDeLaFiche = f.buseMin != null || f.buseMax != null;
  d.plateauDeLaFiche = f.plateauMin != null || f.plateauMax != null;
  const sb = d.buseDeLaFiche ? f : g ?? {}, sp = d.plateauDeLaFiche ? f : g ?? {};
  const r = d.reglages = {
    buseMin: sb.buseMin ?? null, buseMax: sb.buseMax ?? null,
    plateauMin: sp.plateauMin ?? null, plateauMax: sp.plateauMax ?? null
  };

  switch (comparer(r.buseMin, r.buseMax, m.nozzleMaxC)) {
    case 'depassee': machine('blocage', `Buse trop froide : il faut au moins ${r.buseMin} °C, la machine monte à ${m.nozzleMaxC} °C.`, 'deconseille'); break;
    case 'partielle': machine('condition', `Buse : ne pas dépasser ${m.nozzleMaxC} °C, le maximum de la machine.`, 'sous_conditions'); break;
    case 'correcte': machine('bon', `Température de buse dans les limites de la machine (${m.nozzleMaxC} °C maximum).`); break;
    default: machine('info', "Température de buse non renseignée : lis-la sur l'étiquette de la bobine.");
  }
  switch (comparer(r.plateauMin, r.plateauMax, m.bedMaxC)) {
    case 'depassee': machine('blocage', `Plateau trop froid : il faut au moins ${r.plateauMin} °C, la machine monte à ${m.bedMaxC} °C.`, 'deconseille'); break;
    case 'partielle': machine('condition', `Plateau : ne pas dépasser ${m.bedMaxC} °C, le maximum de la machine.`, 'sous_conditions'); break;
    case 'correcte': machine('bon', `Température de plateau dans les limites de la machine (${m.bedMaxC} °C maximum).`); break;
    default: machine('info', 'Température de plateau non renseignée.');
  }

  const abrasif = f.renfortAbrasif || regles.finitionsAbrasives.includes(f.finitionId)
    || motAbrasif(f.variante ?? '', regles.motsAbrasifs);
  if (abrasif) {
    const quoi = f.renfortAbrasif ? f.renfortNom ?? 'Filament chargé' : 'Filament chargé';
    machine('condition', m.hardenedNozzle
      ? `${quoi} : abrasif. La buse résistante à l'usure est bien installée ; vérifie le grade exact.`
      : `${quoi} : abrasif. Installe une buse résistante à l'usure (acier trempé…) avant d'imprimer.`, 'sous_conditions');
    if (m.nozzleDiameterMm < 0.4) {
      machine('condition', `Buse de ${court(m.nozzleDiameterMm)} mm : risque de bouchon avec un filament chargé. Prends 0,4 mm ou plus.`, 'sous_conditions');
    }
  }
  if (g?.enceinteConseillee && !m.enclosed) machine('condition', "Enceinte fermée conseillée pour cette matière : la machine n'en a pas.", 'sous_conditions');
  if (f.sensibleHumidite) machine('condition', "Sensible à l'humidité : sécher la bobine avant d'imprimer.", 'sous_conditions');

  if (d.chargeur) {
    let c = d.chargeur;
    const ch = (genre, texte) => d.raisonsChargeur.push({ genre, texte });
    if (abrasif && gravite(c) < 3) {
      c = 'a_verifier';
      ch('condition', "Filament chargé : vérifie sur sa fiche qu'il est accepté par un chargeur.");
    }
    if (c === 'compatible') ch('bon', `Peut passer par : ${nom}.`);
    else if (c === 'selon_profil') ch('info', 'Possible, selon le profil du filament et la bobine.');
    else if (c === 'a_verifier') ch('info', `Pas assez d'informations pour conclure sur : ${nom}.`);
    else if (['a_eviter', 'deconseille', 'non_compatible'].includes(c)) ch('blocage', `Ne pas passer par : ${nom}. Utilise le support externe.`);
    else ch('condition', 'Possible sous conditions : lis la remarque.');
    if (f.supportId === 'carton') ch('info', "Bobine en carton : vérifie qu'elle tourne librement dans le chargeur.");
    if (['refill-recharge', 'sans-flasque'].includes(f.supportId)) ch('condition', "Recharge sans bobine : monte-la d'abord sur un support réutilisable.");
    d.chargeur = c;
  }

  if (['deconseille', 'non_compatible', 'a_eviter'].includes(d.machine)) d.conseil = 'Impression déconseillée sur cette machine.';
  else if (d.machine === 'a_verifier') d.conseil = "À vérifier avant d'imprimer : lis la fiche du fabricant.";
  else {
    const debut = d.machine === 'sous_conditions' ? 'Imprimable en respectant les conditions ci-dessous. ' : 'Imprimable. ';
    const n = d.chargeur == null ? null : gravite(d.chargeur);
    d.conseil = debut + (n == null ? 'Alimentation : support externe.'
      : n <= 2 ? `Alimentation : ${nom} ou support externe.`
      : n === 3 ? `Alimentation : support externe conseillé, ${nom} à vérifier.`
      : 'Alimentation : support externe uniquement.');
  }
  return d;
}

/** Verdict final pour un chemin (« chargeur » ou « externe »). */
export const verdict = (d, chemin) =>
  (chemin === 'chargeur' && d.chargeur ? plusSevere(d.machine, d.chargeur) : d.machine);

// ───────────── Couleurs ─────────────

const composantes = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);

export function hexVersTSL(hex) {
  const [r, v, b] = composantes(hex);
  const haut = Math.max(r, v, b), bas = Math.min(r, v, b), e = haut - bas, l = (haut + bas) / 2;
  if (e < 0.0001) return { t: 0, s: 0, l };
  let t = haut === r ? (v - b) / e : haut === v ? (b - r) / e + 2 : (r - v) / e + 4;
  t *= 60;
  return { t: t < 0 ? t + 360 : t, s: e / (1 - Math.abs(2 * l - 1)), l };
}

export function tslVersHex({ t, s, l }) {
  const c = (1 - Math.abs(2 * l - 1)) * s, q = (t % 360) / 60;
  const x = c * (1 - Math.abs((q % 2) - 1)), m = l - c / 2;
  const [r, v, b] = q < 1 ? [c, x, 0] : q < 2 ? [x, c, 0] : q < 3 ? [0, c, x] : q < 4 ? [0, x, c] : q < 5 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, v, b].map(n => Math.min(255, Math.max(0, Math.round((n + m) * 255)))
    .toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function ecartCouleur(a, b) {
  const x = composantes(a), y = composantes(b), m = (x[0] + y[0]) / 2;
  return (2 + m) * (x[0] - y[0]) ** 2 + 4 * (x[1] - y[1]) ** 2 + (3 - m) * (x[2] - y[2]) ** 2;
}

const VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'a', 'au', 'aux', 'en']);
export const mots = s => plier(s).split(/[^\p{L}\p{N}]+/u).filter(m => m && !VIDES.has(m));
const trouve = (cherche, mot) => (cherche.length <= 2 ? mot === cherche : mot.startsWith(cherche));

/** Lit couleurs_v1.json et sait y chercher (« rouge feu » trouve aussi « Fire Red »). */
export class Nuancier {
  constructor(fichier) {
    this.credits = fichier.credits;
    this.palette = fichier.palette.map(p => ({ ...p, mots: [...mots(p.nom), p.famille] }));
    this.traductions = fichier.traductions;
    this.fabricants = [];
    for (const p of fichier.fabricants) {
      const produit = [...mots(p.marque), ...mots(p.gamme), ...mots(p.matiere)];
      for (const c of p.couleurs) {
        const nom = mots(c.n);
        this.fabricants.push({
          i: this.fabricants.length, nom: c.n, hex: c.h, famille: c.f, mode: c.m ?? 'unicolore',
          finitionId: c.x ?? null, arretee: !!c.a, marque: p.marque, marqueId: p.marqueId,
          matiere: p.matiere, matiereId: p.matiereId, gamme: p.gamme,
          motsNom: nom, mots: [...nom, ...produit, c.f]
        });
      }
    }
  }

  #demandes(texte) {
    return mots(texte).map(d => ({ d, t: new Set((this.traductions[d] ?? []).map(plier)) }));
  }

  chercherPalette(texte, famille = null) {
    const base = this.palette.filter(p => !famille || p.famille === famille);
    const h = texte.trim().startsWith('#') ? normaliserHex(texte) : null;
    if (h) return base.map(p => [ecartCouleur(h, p.hex), p]).sort((a, b) => a[0] - b[0]).slice(0, 24).map(x => x[1]);
    const dem = mots(texte);
    if (!dem.length) return base;
    const ok = base.filter(p => dem.every(d => p.mots.some(m => trouve(d, m))));
    return [...ok.filter(p => p.mots[0] === dem[0]), ...ok.filter(p => p.mots[0] !== dem[0])];
  }

  chercherFabricants(texte, { marques = null, matiereId = null, uneSeule = false } = {}) {
    const base = this.fabricants.filter(c => (!marques || marques.has(c.marqueId))
      && (!matiereId || c.matiereId === matiereId) && (!uneSeule || c.hex.length === 1));
    const h = texte.trim().startsWith('#') ? normaliserHex(texte) : null;
    if (h) {
      return base.filter(c => c.hex.length === 1).map(c => [ecartCouleur(h, c.hex[0]), c])
        .sort((a, b) => a[0] - b[0]).slice(0, 200).map(x => x[1]);
    }
    const dem = this.#demandes(texte);
    if (!dem.length) return base;
    const va = (liste, { d, t }) => liste.some(m => trouve(d, m) || t.has(m));
    return base.filter(c => dem.every(x => va(c.mots, x)))
      .map(c => [dem.filter(x => !va(c.motsNom, x)).length * 1000 + Math.min(999, c.nom.length), c])
      .sort((a, b) => a[0] - b[0] || a[1].i - b[1].i).map(x => x[1]);
  }

  /** « bleu glacier » -> { nom, hex, mode, origine } ou null. */
  teinte(nom, marques = null, matiereId = null) {
    const dem = mots(nom), meme = l => l.join(' ') === dem.join(' ');
    if (!dem.length) return null;
    if (marques) {
      const ex = this.fabricants.filter(c => marques.has(c.marqueId) && meme(c.motsNom));
      const c = ex.find(x => x.matiereId === matiereId) ?? ex[0];
      if (c) return { nom: c.nom, hex: c.hex, mode: c.mode, origine: c.marque };
    }
    const pal = p => ({ nom: p.nom, hex: [p.hex], mode: 'unicolore', origine: 'palette' });
    const exacte = this.palette.find(p => meme(mots(p.nom)));
    if (exacte) return pal(exacte);
    const proches = this.palette.filter(p => dem.every(d => p.mots.some(m => trouve(d, m))));
    if (proches.length) return pal(proches.reduce((a, b) => (b.nom.length < a.nom.length ? b : a)));
    const c = this.chercherFabricants(nom, { uneSeule: true })[0];
    if (c) return { nom: c.nom, hex: c.hex, mode: c.mode, origine: c.marque };
    for (let n = dem.length - 1; n > 0; n--) {
      const p = this.palette.find(x => mots(x.nom).join(' ') === dem.slice(0, n).join(' '));
      if (p) return pal(p);
    }
    return null;
  }
}

// ───────────── Dessin de la bobine (SVG, mêmes calculs que DessinBobine.swift) ─────────────
// La SURFACE colorée est proportionnelle au poids : R = √(17² + (53² − 17²) × poids / 1000).

const SUPPORTS = {
  carton: ['#C69C6D', '#9C7347', '#D9B88E', '#B89466', '#EFE3CF', '#B89466', '#7A5634'],
  defaut: ['#2C2643', '#4A4366', '#352E50', '#3F3860', '#E9E4F5', '#B9B1D3', '#2C2643']
};

export function dessinBobine(poids, couleurs, mode, support, titre = '') {
  const n = x => +x.toFixed(2);
  const cercle = (r, a) => `<circle cx="60" cy="60" r="${n(r)}" ${a}/>`;
  const nu = support === 'refill-recharge' || support === 'sans-flasque';
  const [fl, bf, ff, re, mo, bm, tr] = SUPPORTS[support] ?? SUPPORTS.defaut;
  const pointille = (r, t) => cercle(r, `fill="none" stroke="#8E88A0" stroke-width="1.2" stroke-dasharray="${t} ${t}"`);
  let s = nu ? pointille(53, 3)
    : cercle(57, `fill="${fl}" stroke="${bf}" stroke-width="2"`) + cercle(53, `fill="${ff}"`)
      + cercle(44, `fill="none" stroke="${re}"`) + cercle(34, `fill="none" stroke="${re}"`);

  const p = Math.min(1000, Math.max(0, poids));
  if (p >= 0.5) {
    const R = Math.sqrt(289 + (2809 - 289) * p / 1000), rm = (17 + R) / 2, e = R - 17;
    const arc = (a, b, c) => {
      const pt = d => `${n(60 + rm * Math.cos(d * Math.PI / 180))} ${n(60 + rm * Math.sin(d * Math.PI / 180))}`;
      return `<path d="M${pt(a)}A${n(rm)} ${n(rm)} 0 ${b - a > 180 ? 1 : 0} 1 ${pt(b)}" fill="none" stroke="${c}" stroke-width="${n(e)}"/>`;
    };
    if (couleurs.length === 1 || mode === 'unicolore' || mode === 'marbre-paillete') {
      s += cercle(rm, `fill="none" stroke="${couleurs[0]}" stroke-width="${n(e)}"`);
    } else if (mode === 'degrade') {
      const boucle = [...couleurs, couleurs[0]].map(composantes), k = 48;
      for (let i = 0; i < k; i++) {
        const x = i / k * (boucle.length - 1), j = Math.floor(x), t = x - j;
        const c = boucle[j].map((v, q) => Math.round((v + (boucle[j + 1][q] - v) * t) * 255));
        s += arc(-90 + 360 * i / k, -90 + 360 * (i + 1) / k + 0.8, `rgb(${c})`);
      }
    } else {
      const k = couleurs.length;
      couleurs.forEach((c, i) => { s += arc(-90 + 360 * i / k, -90 + 360 * (i + 1) / k + 0.6, c); });
    }
    if (mode === 'marbre-paillete' && e > 3) {
      for (let k = 0; k < 26; k++) {
        const a = k * 2.39996, r = 18.5 + (e - 3) * ((k * 37) % 26) / 26;
        s += `<circle cx="${n(60 + Math.cos(a) * r)}" cy="${n(60 + Math.sin(a) * r)}" r=".9" fill="#fff" fill-opacity=".6"/>`;
      }
    }
    for (let r = 21; r < R - 1; r += 4.5) s += cercle(r, 'fill="none" stroke="#000" stroke-opacity=".13" stroke-width=".7"');
    s += cercle(Math.max(17, R - 0.5), 'fill="none" stroke="#fff" stroke-opacity=".35"');
  }
  s += nu ? pointille(17, 2)
    : cercle(17, `fill="${mo}" stroke="${bm}" stroke-width="1.5"`) + cercle(7, `fill="${tr}"`)
      + [[0, -22], [19, 11], [-19, 11]].map(([x, y]) => `<circle cx="${60 + x}" cy="${60 + y}" r="2.6" fill="${bm}"/>`).join('');
  return `<svg class="bobine" viewBox="0 0 120 120" ${titre ? `role="img" aria-label="${titre}"` : 'aria-hidden="true"'}>${s}</svg>`;
}
