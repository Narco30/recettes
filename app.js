/* Application recettes : deux cuisines, recettes de la semaine, menu, liste de courses.
   Les recettes viennent de data/<semaine>.json (publiées chaque semaine).
   Les choix de chaque cuisine sont dans Supabase (ou dans le téléphone en mode local). */
(function () {
  'use strict';

  var CFG = window.RECETTES_CONFIG || {};
  var DISTANT = !!(CFG.supabaseUrl && CFG.anonKey);
  var MIN_P = 2, MAX_P = 8;
  var RAYONS = ['Fruits et légumes', 'Boucherie et poissonnerie', 'Crèmerie et œufs', 'Épicerie salée', 'Épicerie sucrée', 'Surgelés', 'Boissons', 'Autres'];
  // Produits considérés comme toujours en stock (jamais dans la liste de courses).
  var BASE = ['sel', 'poivre', 'sel et poivre', 'huile', "huile d'olive", 'huile de tournesol', 'huile neutre', 'eau', 'eau bouillante',
    'curcuma', 'cumin', 'paprika', 'paprika doux', 'curry', 'curry doux', 'cannelle', 'muscade', 'noix de muscade', 'laurier',
    'feuille de laurier', 'thym', 'bouillon', 'herbes de provence', 'origan', 'origan seche', 'epices italiennes', 'piment', 'piment d espelette',
    'gingembre en poudre', 'quatre epices', 'ras el hanout', 'cube de bouillon', 'bouillon cube', 'sucre', 'farine', 'maizena',
    'fecule de mais', 'levure chimique', 'vinaigre', 'moutarde', 'ail en poudre', 'chapelure'];

  // ---------- Outils ----------
  function $(id) { return document.getElementById(id); }
  function h(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) ajouter(n, arguments[i]);
    return n;
  }
  function ajouter(n, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { ajouter(n, x); }); return; }
    n.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/œ/g, 'oe')
      .replace(/[’']/g, ' ').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
      .map(function (w) { return w.length > 3 ? w.replace(/(s|x)$/, '') : w; }).join(' ');
  }
  // Clé d'un ingrédient pour le placard et le regroupement : « 3 brins de persil plat » → « persil plat ».
  function cleNom(s) {
    return norm(s).replace(/^((un|une|quelque|petit|gros|grosse) )?(brin|branche|feuille|gousse|tranche|botte|bouquet|poignee|pincee|filet|morceau|boite|sachet|pot|verre|cube) (d |de |du )?/, '')
      .replace(/^(du|de la|de|d|des) /, '');
  }
  // Produits vus sur la page publique d'Uni-Vert (data/univert.json, mis à jour chaque semaine).
  var UV = [], UVinfo = null;
  function chargerUV() {
    return fetch('data/univert.json', { cache: 'no-cache' }).then(function (r) { return r.json(); })
      .then(function (u) { UVinfo = u; UV = (u.produits || []).map(norm); }).catch(function () {});
  }
  function chezUV(nomIngr) {
    var n = cleNom(nomIngr);
    return UV.some(function (p) { return n === p || n.indexOf(p + ' ') === 0; });
  }
  function nomsUV(r) {
    var vus = [];
    (r.ingredients || []).forEach(function (x) {
      var i = ingr(x);
      if (!estBase(i) && chezUV(i.cle || i.nom)) { var n = nomCourt(i.cle || i.nom).replace(/\s*\(.*$/, ''); if (vus.indexOf(n) < 0) vus.push(n); }
    });
    return vus;
  }
  function nomCourt(s) {
    return cap(String(s || '').replace(/^(brins?|branches?|feuilles?|gousses?|tranches?|bottes?|bouquets?|morceaux?|bo[iî]tes?|sachets?|pots?|cubes?)\s+(de |d'|d’|du )/i, ''));
  }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function fmtNb(x) {
    var e = Math.floor(x), f = Math.round((x - e) * 4) / 4;
    if (Math.abs(x - e - f) > 0.01) return String(Math.round(x * 100) / 100).replace('.', ',');
    if (f === 1) { e++; f = 0; }
    var fr = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[f] || '';
    return (e ? String(e) : '') + fr || '0';
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }

  // ---------- Ingrédients ----------
  // Format structuré : {q, u, nom, pl, cpl, qt, rayon, base}
  // q : quantité pour la base de la recette (null si non chiffrée) ; u : unité ('', 'g', 'kg', 'cl', 'ml', 'l', 'c. à soupe', ...)
  // nom / pl : singulier / pluriel ; cpl : complément affiché après (", émincé") ; qt : quantité en mots ("un peu de").
  var UNITES = ['kg', 'g', 'cm', 'cl', 'ml', 'l', 'c. à soupe', 'c. à café', 'cuillères à soupe', 'cuillères à café', 'pincée', 'pincées', 'verre', 'verres'];
  function lireLigne(t) {
    t = String(t || '').trim();
    var m = t.match(/^(\d+(?:[.,]\d+)?)(\s+et\s+demie?)?\s*([\s\S]*)$/i);
    if (!m) return { q: null, nom: t, libre: true };
    var q = parseFloat(m[1].replace(',', '.')) + (m[2] ? 0.5 : 0), reste = m[3], u = '';
    for (var i = 0; i < UNITES.length; i++) {
      var un = UNITES[i], re = new RegExp('^' + un.replace(/\./g, '\\.') + '(?![a-zà-ÿ])\\s*', 'i');
      if (re.test(reste)) { u = un; reste = reste.replace(re, ''); break; }
    }
    if (/^et demie?\b/i.test(reste)) { q += 0.5; reste = reste.replace(/^et demie?\s*/i, ''); }
    var md = reste.match(/^(.{1,25}?)\s+et\s+demie?\b/i);
    if (md) { q += 0.5; reste = md[1] + reste.slice(md[0].length); }
    if (u) reste = reste.replace(/^(de |d’|d')/i, '');
    var cpl = '', pv = reste.indexOf(', ');
    if (pv > 0) { cpl = reste.slice(pv + 2); reste = reste.slice(0, pv); }
    var o = { q: q, u: u, nom: reste, cpl: cpl };
    if (!u && q > 1) { o.pl = reste; o.nom = accorder(reste, false); }
    else if (!u) o.pl = accorder(reste, true);
    return o;
  }
  // Met au singulier ou au pluriel les mots avant « de », « à », « au », « en ».
  function accorder(s, pluriel) {
    var m = String(s).match(/^(.*?)(\s+(?:de|d'|d’|à|au|aux|en|pour)\b.*|\s*\(.*)?$/i);
    var tete = m ? m[1] : s, suite = m && m[2] ? m[2] : '';
    tete = tete.split(' ').map(function (w) {
      if (w.length < 3) return w;
      if (pluriel) return /[sxz]$/i.test(w) ? w : (/(eau|eu)$/i.test(w) ? w + 'x' : w + 's');
      return /eaux$/i.test(w) ? w.slice(0, -1) : (/[^s]s$/i.test(w) && w.length > 3 ? w.slice(0, -1) : w);
    }).join(' ');
    return tete + suite;
  }
  function ingr(x) {
    if (typeof x === 'string') return lireLigne(x);
    if (x && x.t) { var o = lireLigne(x.t); if (x.r) o.rayon = x.r; if (x.n) o.cle = x.n; if (x.base) o.base = true; if (x.e === false) o.entier = false; return o; }
    return x;
  }
  function estBase(i) {
    if (i.base) return true;
    var parts = String(i.nom || '').split(/,| et | ou /);
    return parts.every(function (p) {
      var n = norm(p).replace(/^((un|une|quelque) )?(filet|peu|pincee|trait|brin|branche|feuille|cuillere) (d |de |du )?/, '').replace(/^(du|de la|de|d) /, '');
      return n && BASE.some(function (b) { b = norm(b); return n === b || n.indexOf(b + ' ') === 0; });
    });
  }
  // Rayon du magasin d'après le nom (les données peuvent l'imposer avec "r").
  var RAYON_MOTS = [
    ['Épicerie salée', ['beurre de cacahuete', 'tomate en boite', 'tomate concassee', 'pulpe de tomate', 'coulis', 'concentre', 'lait de coco', 'pois chiche', 'haricot rouge', 'mais', 'olive']],
    ['Fruits et légumes', ['pomme de terre', 'patate douce', 'carotte', 'oignon', 'echalote', 'gousse', 'ail', 'celeri', 'chou', 'brocoli', 'endive', 'potimarron', 'potiron', 'courge', 'poireau', 'courgette', 'aubergine', 'tomate', 'citron', 'clementine', 'orange', 'pomme', 'poire', 'banane', 'persil', 'aneth', 'coriandre', 'basilic', 'ciboulette', 'gingembre', 'champignon', 'pleurote', 'salade', 'epinard', 'navet', 'panais', 'poivron', 'avocat', 'concombre', 'radis', 'betterave', 'fenouil', 'cebette', 'thym frai', 'romarin']],
    ['Boucherie et poissonnerie', ['poulet', 'veau', 'porc', 'boeuf', 'saucisse', 'lardon', 'pancetta', 'bacon', 'jambon', 'chorizo', 'cabillaud', 'saumon', 'poisson', 'lieu', 'merlu', 'colin', 'dinde', 'canard', 'agneau', 'escalope', 'viande', 'crevette', 'thon frai', 'filet mignon', 'echine', 'roti', 'cuisse']],
    ['Crèmerie et œufs', ['lait', 'creme', 'beurre', 'oeuf', 'jaune', 'fromage', 'gruyere', 'parmesan', 'maroille', 'chevre', 'boursin', 'emmental', 'mozzarella', 'yaourt', 'pecorino', 'comte', 'reblochon', 'cheddar', 'feta', 'ricotta', 'mascarpone', 'pate brisee', 'pate feuilletee', 'pate a pizza', 'feuille de brick', 'brick']],
    ['Épicerie sucrée', ['chocolat', 'sucre glace', 'miel', 'confiture', 'vanille', 'cacao', 'biscuit', 'amande', 'noisette', 'noix']],
    ['Boissons', ['vin', 'biere', 'cidre', 'jus de']],
    ['Surgelés', ['surgele']]
  ];
  function rayonDe(nom) {
    var n = ' ' + norm(nom) + ' ';
    for (var i = 0; i < RAYON_MOTS.length; i++) {
      for (var j = 0; j < RAYON_MOTS[i][1].length; j++) if (n.indexOf(' ' + RAYON_MOTS[i][1][j] + ' ') >= 0) return RAYON_MOTS[i][0];
    }
    return 'Épicerie salée';
  }
  function deDe(nom) { return /^[aeiouyhéèêâîôûœ]/i.test(nom) ? "d'" : 'de '; }
  function arrondir(q, u, entier) {
    if (u === 'g') return q >= 100 ? Math.round(q / 10) * 10 : Math.max(5, Math.round(q / 5) * 5);
    if (u === 'kg') return Math.max(0.05, Math.round(q * 20) / 20);
    if (u === 'cl' || u === 'ml') return Math.max(1, Math.round(q));
    if (entier) return Math.max(1, Math.round(q));
    return Math.max(0.25, Math.round(q * 4) / 4);
  }
  function texteIngr(i, f) {
    i = ingr(i);
    if (i.q == null) return cap((i.qt ? i.qt + ' ' : '') + i.nom + (i.cpl ? ', ' + i.cpl : ''));
    var q = f === 1 ? i.q : arrondir(i.q * f, i.u, i.entier !== false && !i.u), u = i.u;
    if (u === 'cl' && q >= 100) { u = 'l'; q = Math.round(q) / 100; }
    else if (u === 'g' && q >= 1000) { u = 'kg'; q = Math.round(q / 10) / 100; }
    var nom = u ? i.nom : (q > 1 && i.pl ? i.pl : i.nom);
    var s = fmtNb(q) + ' ' + (u ? u + ' ' + deDe(nom) : '') + nom + (i.cpl ? ', ' + i.cpl : '');
    return s.replace(/\s+/g, ' ').replace(/d' /g, "d'");
  }

  // ---------- Stockage (Supabase ou local) ----------
  var etat = { code: null, cuisine: null, nomCuisine: '', elements: {}, enAttente: lsGet('rc-attente', []), enLigne: true };
  function cleEl(type, cle) { return type + '|' + cle; }
  function lireEl(type) {
    var out = [];
    Object.keys(etat.elements).forEach(function (k) {
      var e = etat.elements[k];
      if (e.type === type) out.push(e);
    });
    return out;
  }
  function el(type, cle) { var e = etat.elements[cleEl(type, cle)]; return e ? e.valeur : undefined; }
  function rpc(fn, args) {
    return fetch(CFG.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      // Clé « publishable » (sb_publishable_…) : en-tête apikey seul ; ancienne clé anon (JWT) : aussi en Authorization.
      headers: Object.assign({ apikey: CFG.anonKey, 'Content-Type': 'application/json' },
        /^eyJ/.test(CFG.anonKey) ? { Authorization: 'Bearer ' + CFG.anonKey } : {}),
      body: JSON.stringify(args)
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { var e = new Error(t || r.status); e.status = r.status; throw e; });
      return r.status === 204 ? null : r.json();
    });
  }
  function poser(type, cle, valeur) {
    etat.elements[cleEl(type, cle)] = { type: type, cle: cle, valeur: valeur };
    envoyer({ op: 'poser', type: type, cle: cle, valeur: valeur });
  }
  function retirer(type, cle) {
    delete etat.elements[cleEl(type, cle)];
    envoyer({ op: 'retirer', type: type, cle: cle });
  }
  function envoyer(op) {
    if (!DISTANT) { lsSet('rc-local-' + etat.cuisine, etat.elements); return; }
    etat.enAttente.push(op);
    lsSet('rc-attente', etat.enAttente);
    lsSet('rc-cache', etat.elements);
    vider();
  }
  var envoiEnCours = false;
  function vider() {
    if (envoiEnCours || !etat.enAttente.length) return Promise.resolve();
    envoiEnCours = true;
    var op = etat.enAttente[0];
    var p = op.op === 'poser'
      ? rpc('poser', { p_code: etat.code, p_type: op.type, p_cle: op.cle, p_valeur: op.valeur })
      : rpc('retirer', { p_code: etat.code, p_type: op.type, p_cle: op.cle });
    return p.then(function () {
      etat.enAttente.shift(); lsSet('rc-attente', etat.enAttente); envoiEnCours = false; majSync(true);
      return vider();
    }, function () { envoiEnCours = false; majSync(false); });
  }
  function charger() {
    if (!DISTANT) {
      etat.elements = lsGet('rc-local-' + etat.cuisine, {});
      return Promise.resolve();
    }
    return vider().then(function () { return rpc('lister', { p_code: etat.code }); }).then(function (r) {
      etat.nomCuisine = r.cuisine.nom; etat.cuisine = r.cuisine.id; appliquerAffichage();
      lsSet('rc-cuisine', { id: etat.cuisine, nom: etat.nomCuisine });
      var els = {};
      (r.elements || []).forEach(function (e) { els[cleEl(e.type, e.cle)] = { type: e.type, cle: e.cle, valeur: e.valeur }; });
      etat.enAttente.forEach(function (op) {
        if (op.op === 'poser') els[cleEl(op.type, op.cle)] = { type: op.type, cle: op.cle, valeur: op.valeur };
        else delete els[cleEl(op.type, op.cle)];
      });
      etat.elements = els; lsSet('rc-cache', els); majSync(true);
    }, function (e) {
      if (e && e.status && /code inconnu/.test(e.message)) { lsSet('rc-code', null); throw e; }
      etat.elements = lsGet('rc-cache', {}); majSync(false);
    });
  }
  function majSync(ok) {
    etat.enLigne = ok;
    var s = $('sync');
    if (!DISTANT) { s.hidden = false; s.textContent = 'Mode test : les données restent dans ce téléphone.'; return; }
    s.hidden = ok && !etat.enAttente.length;
    s.textContent = ok ? 'Envoi des modifications…' : 'Hors connexion : les modifications seront envoyées au retour du réseau.';
  }

  // ---------- Recettes de la semaine ----------
  var donnees = { index: null, semaine: null };
  function chargerSemaine(id) {
    return fetch('data/' + id + '.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (s) { donnees.semaine = s; });
  }
  var ETIQ = { nous: 'Sophie', papymamie: 'Papy Mamie', christian: 'Christian' };
  var vueCuisine = null;
  function recettesSemaine(cuisine) {
    var s = donnees.semaine, c = s && s.cuisines && s.cuisines[cuisine || etat.cuisine];
    return (c && c.recettes) || [];
  }
  function portionsDefaut() { return el('reglage', 'portions') || (etat.cuisine === 'christian' ? 2 : 6); }
  function toutesRecettesConnues() {
    var m = {};
    recettesSemaine().forEach(function (r) { m[r.id] = r; });
    lireEl('favori').forEach(function (e) { if (e.valeur) m[e.cle] = e.valeur; });
    lireEl('perso').forEach(function (e) { if (e.valeur) m[e.cle] = e.valeur; });
    return m;
  }

  // ---------- Liste de courses ----------
  function familleUnite(u) {
    if (u === 'g' || u === 'kg') return { f: 'g', k: u === 'kg' ? 1000 : 1 };
    if (u === 'cl' || u === 'ml' || u === 'l') return { f: 'cl', k: u === 'l' ? 100 : u === 'ml' ? 0.1 : 1 };
    return { f: u || '', k: 1 };
  }
  function enStock(nomNorm) {
    var stock = lireEl('stock').map(function (e) { return e.cle; });
    return stock.some(function (s) { return nomNorm === s || nomNorm.indexOf(s + ' ') === 0; });
  }
  function calculerCourses() {
    var lignes = {}, base = 0;
    lireEl('choix').forEach(function (c) {
      var v = c.valeur; if (!v || v.achete || !v.recette) return;
      var r = v.recette, f = (v.portions || r.base || 6) / (r.base || 6);
      (r.ingredients || []).forEach(function (x) {
        var i = ingr(x);
        if (estBase(i)) { base++; return; }
        var fu = familleUnite(i.u), n = cleNom(i.cle || i.nom);
        var cle = n + '|' + fu.f;
        var L = lignes[cle] || (lignes[cle] = { cle: cle, nom: i.cle || i.nom, pl: i.cle ? null : i.pl, nomNorm: n, f: fu.f, q: 0, nonChiffre: false, pour: [], rayon: i.rayon || rayonDe(i.nom), modele: i });
        if (i.q == null) L.nonChiffre = true; else L.q += i.q * f * fu.k;
        if (L.pour.indexOf(r.titre) < 0) L.pour.push(r.titre);
      });
    });
    lireEl('courses').forEach(function (e) {
      var v = e.valeur || {};
      lignes['perso|' + e.cle] = { cle: 'perso|' + e.cle, perso: e.cle, nom: v.texte, nomNorm: cleNom(v.texte), q: 0, nonChiffre: true, pour: [], rayon: rayonDe(v.texte) === 'Épicerie salée' ? 'Autres' : rayonDe(v.texte) };
    });
    var res = Object.keys(lignes).map(function (k) { return lignes[k]; });
    res.forEach(function (L) { L.stock = !L.perso && enStock(L.nomNorm); L.texte = texteLigne(L); });
    return { lignes: res, base: base };
  }
  function texteLigne(L) {
    if (L.perso || !L.q) return cap(L.nom);
    var q = L.q, u = L.f;
    if (u === 'g' && q >= 1000) { u = 'kg'; q = Math.round(q / 100) / 10; }
    else if (u === 'g') q = q >= 100 ? Math.round(q / 10) * 10 : Math.round(q / 5) * 5 || 5;
    else if (u === 'cl' && q >= 100) { u = 'l'; q = Math.round(q / 10) / 10; }
    else if (u === 'cl') q = Math.round(q);
    else if (!u) q = (L.modele && L.modele.entier === false) ? Math.round(q * 4) / 4 : Math.ceil(q - 0.01);
    else q = Math.round(q * 4) / 4;
    var nom = !u && q > 1 ? (L.pl || accorder(L.nom, true)) : L.nom;
    return (fmtNb(q) + ' ' + (u ? u + ' ' + deDe(nom) : '') + nom).replace(/d' /g, "d'") + (L.nonChiffre ? ' (+ un peu)' : '');
  }

  // ---------- Vues ----------
  var vue = 'recettes', ouvertes = {}, filtre = 'toutes', portionsVues = {};
  function rendre() {
    var v = $('vue'); v.textContent = '';
    var nbChoix = lireEl('choix').filter(function (c) { return c.valeur && !c.valeur.achete; }).length;
    $('nbMenu').textContent = nbChoix ? '(' + nbChoix + ')' : '';
    var nbC = calculerCourses().lignes.filter(function (L) { return !L.stock && !el('coche', L.cle); }).length;
    $('nbCourses').textContent = nbC ? '(' + nbC + ')' : '';
    $('titre').textContent = vue === 'recettes' && donnees.semaine ? donnees.semaine.titre : { recettes: 'Recettes', menu: 'Notre menu', courses: 'Liste de courses', mes: 'Mes recettes' }[vue];
    $('sousTitre').textContent = etat.nomCuisine + (vue === 'recettes' && donnees.semaine ? ' · ' + donnees.semaine.periode : '');
    Array.prototype.forEach.call(document.querySelectorAll('.onglets button'), function (b) {
      if (b.dataset.vue === vue) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    ({ recettes: vueRecettes, menu: vueMenu, courses: vueCourses, mes: vueMes })[vue](v);
  }

  function pas(valeur, surChange) {
    var out = h('output', { text: valeur + ' pers.' });
    function m(d) { valeur = Math.min(MAX_P, Math.max(MIN_P, valeur + d)); out.textContent = valeur + ' pers.'; surChange(valeur); }
    return h('span', { class: 'pas' }, h('button', { type: 'button', 'aria-label': 'Une personne de moins', onclick: function () { m(-1); }, text: '−' }), out,
      h('button', { type: 'button', 'aria-label': 'Une personne de plus', onclick: function () { m(1); }, text: '+' }));
  }

  function carte(r, opts) {
    opts = opts || {};
    var choix = el('choix', r.id), fav = el('favori', r.id);
    var portions = (choix && choix.portions) || portionsVues[r.id] || portionsDefaut();
    var ouvert = !!ouvertes[r.id];
    var f = portions / (r.base || 6);
    var corps = null, uv = nomsUV(r), nu = r.nutrition && r.nutrition.kcal != null ? r.nutrition : null;
    if (ouvert) {
      corps = h('div', { class: 'corps' },
        r.intro ? h('p', { class: 'discret', text: r.intro }) : null,
        h('h3', { text: 'Ingrédients pour ' + portions + ' personnes' }),
        h('ul', null, (r.ingredients || []).map(function (i) {
          var ii = ingr(i);
          return h('li', { class: estBase(ii) ? 'discret' : null, text: texteIngr(ii, f) + (!estBase(ii) && chezUV(ii.cle || ii.nom) ? ' 🌱' : '') });
        })),
        nu ? h('div', { class: 'notes' }, h('strong', { text: 'Par personne (estimation)' }),
          h('ul', null,
            h('li', { text: '≈ ' + nu.kcal + ' kcal' }),
            h('li', { text: 'Protéines ≈ ' + nu.prot + ' g · Lipides ≈ ' + nu.lip + ' g' }),
            h('li', { text: 'Glucides ≈ ' + nu.gluc + ' g (dont sucres ≈ ' + nu.sucres + ' g) · Fibres ≈ ' + nu.fib + ' g' }),
            nu.repere ? h('li', { text: 'Repère glucides : ' + nu.repere }) : null),
          h('p', { class: 'discret', text: 'Calculé d\'après la table Ciqual (Anses, copie non officielle) et les quantités de la recette ; valeurs approximatives, hors accompagnement non prévu à la recette.' })) : null,
        uv.length ? h('p', { class: 'discret', text: '🌱 Chez Uni-Vert (Saint-Gilles) : ' + uv.join(', ') + '. Sur place, on achète la quantité voulue.' }) : null,
        portions !== (r.base || 6) ? h('p', { class: 'discret orange', text: 'Recette prévue pour ' + (r.base || 6) + ' : seuls les ingrédients sont recalculés. Temps de cuisson et quantités dans les étapes : ceux pour ' + (r.base || 6) + '.' }) : null,
        (r.etapes && r.etapes.length) ? [h('h3', { text: 'Étapes' }), h('ol', null, r.etapes.map(function (e) { return h('li', { text: e }); }))] : null,
        (r.notes && r.notes.length) ? h('div', { class: 'notes' }, h('strong', { text: 'À vérifier' }), h('ul', null, r.notes.map(function (n) { return h('li', { text: n }); }))) : null,
        r.source && r.source.url ? h('p', { class: 'source' }, 'Source : ', h('a', { href: r.source.url, target: '_blank', rel: 'noopener', text: r.source.titre || r.source.url }),
          r.source.base ? ' (' + r.source.base + ')' : '') : null,
        h('div', { class: 'actions' },
          pas(portions, function (p) {
            if (choix) { choix.portions = p; poser('choix', r.id, choix); } else portionsVues[r.id] = p;
            rendre();
          }),
          h('button', { type: 'button', class: 'btn' + (choix ? '' : ' plein'), 'aria-pressed': choix ? 'true' : 'false',
            text: choix ? '✓ Au menu' : 'Choisir',
            onclick: function () {
              if (choix) retirer('choix', r.id);
              else poser('choix', r.id, { portions: portions, semaine: donnees.semaine && donnees.semaine.id, recette: r, ajout: new Date().toISOString() });
              rendre();
            } }),
          h('button', { type: 'button', class: 'btn', 'aria-pressed': fav ? 'true' : 'false', text: fav ? '★ Favori' : '☆ Favori',
            onclick: function () { if (fav) retirer('favori', r.id); else poser('favori', r.id, r); rendre(); } }),
          opts.perso ? h('button', { type: 'button', class: 'btn danger petit', text: 'Supprimer',
            onclick: function () { if (confirm('Supprimer la recette « ' + r.titre + ' » ?')) { retirer('perso', r.id); retirer('choix', r.id); rendre(); } } }) : null,
          opts.perso ? h('button', { type: 'button', class: 'btn petit', text: 'Modifier', onclick: function () { formRecette(r); } }) : null));
    }
    return h('article', { class: 'carte' },
      h('div', { class: 'tete', role: 'button', tabindex: '0', 'aria-expanded': ouvert ? 'true' : 'false',
        onclick: function () { ouvertes[r.id] = !ouvert; rendre(); },
        onkeydown: function (e) { if (e.key === 'Enter') { ouvertes[r.id] = !ouvert; rendre(); } } },
        opts.num ? h('span', { class: 'num', text: opts.num }) : null,
        h('div', { class: 'nom' }, h('strong', { text: r.titre }),
          h('div', { class: 'meta' },
            choix ? h('span', { class: 'tag choisi', text: 'Au menu · ' + portions + ' pers.' }) : null,
            r.appareil ? h('span', { class: 'tag', text: r.appareil }) : null,
            opts.autre ? h('span', { class: 'tag', text: 'Cuisine de ' + opts.autre }) : null,
            uv.length ? h('span', { class: 'tag', text: '🌱 Uni-Vert' }) : null,
            nu ? h('span', { text: '≈ ' + nu.kcal + ' kcal · ' + nu.prot + ' g prot.' + (nu.repere ? ' · glucides ' + nu.repere : '') }) : null,
            r.duree ? h('span', { text: r.duree }) : null,
            r.categorie ? h('span', { text: r.categorie }) : null,
            fav ? h('span', { text: '★' }) : null)),
        h('span', { 'aria-hidden': 'true', text: ouvert ? '▴' : '▾' })),
      corps);
  }

  function vueRecettes(v) {
    if (!donnees.semaine) { v.appendChild(h('p', { class: 'vide', text: 'Recettes indisponibles : vérifiez la connexion.' })); return; }
    var cles = Object.keys(ETIQ).filter(function (k) { return donnees.semaine.cuisines[k]; });
    var cle = cles.indexOf(vueCuisine) >= 0 ? vueCuisine : etat.cuisine;
    var liste = recettesSemaine(cle);
    if (cles.length > 1) {
      v.appendChild(h('div', { class: 'bascule', role: 'group', 'aria-label': 'Recettes de' }, cles.map(function (k) {
        return h('button', { type: 'button', class: 'btn', 'aria-pressed': k === cle ? 'true' : 'false', text: ETIQ[k],
          onclick: function () { vueCuisine = k; filtre = 'toutes'; rendre(); } });
      })));
    }
    var cats = [];
    liste.forEach(function (r) { if (r.type && cats.indexOf(r.type) < 0) cats.push(r.type); });
    if (cats.length > 1) {
      v.appendChild(h('div', { class: 'filtres' }, ['toutes'].concat(cats).map(function (t) {
        return h('button', { type: 'button', class: 'btn petit', 'aria-pressed': filtre === t ? 'true' : 'false', text: t === 'toutes' ? 'Toutes' : t,
          onclick: function () { filtre = t; rendre(); } });
      })));
    }
    if (!liste.length) v.appendChild(h('p', { class: 'vide', text: 'Pas encore de recettes pour cette cuisine cette semaine.' }));
    liste.forEach(function (r, i) {
      if (filtre !== 'toutes' && r.type !== filtre) return;
      v.appendChild(carte(r, { num: String(i + 1).padStart(2, '0'), autre: cle !== etat.cuisine ? ETIQ[cle] : null }));
    });
    var sem = (donnees.index && donnees.index.semaines) || [];
    if (sem.length > 1) {
      v.appendChild(h('label', { class: 'champ' }, 'Autre semaine',
        h('select', { onchange: function (e) { chargerSemaine(e.target.value).then(rendre); } },
          sem.map(function (s) { return h('option', { value: s.id, selected: donnees.semaine.id === s.id, text: s.titre }); }))));
    }
  }

  function vueMenu(v) {
    var choix = lireEl('choix').map(function (c) { return c.valeur; }).filter(function (c) { return c && c.recette; });
    var aFaire = choix.filter(function (c) { return !c.achete; }), achetes = choix.filter(function (c) { return c.achete; });
    if (!choix.length) { v.appendChild(h('p', { class: 'vide', text: 'Aucune recette choisie. Touchez une recette puis « Choisir ».' })); return; }
    if (aFaire.length) {
      v.appendChild(h('h2', { text: 'À acheter (' + aFaire.length + ')' }));
      aFaire.forEach(function (c) { v.appendChild(carte(c.recette)); });
    }
    if (achetes.length) {
      v.appendChild(h('h2', { text: 'Courses faites (' + achetes.length + ')' }));
      v.appendChild(h('p', { class: 'discret', text: 'Ces recettes ne comptent plus dans la liste de courses.' }));
      achetes.forEach(function (c) { v.appendChild(carte(c.recette)); });
      v.appendChild(h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn petit', text: 'Retirer les recettes déjà cuisinées',
        onclick: function () { lireEl('choix').forEach(function (c) { if (c.valeur && c.valeur.achete) retirer('choix', c.cle); }); rendre(); } })));
    }
  }

  function vueCourses(v) {
    var res = calculerCourses(), lignes = res.lignes;
    v.appendChild(h('form', { class: 'saisie', onsubmit: function (e) {
      e.preventDefault(); var t = e.target.elements.art.value.trim(); if (!t) return;
      poser('courses', uid(), { texte: t, rayon: 'Autres' }); rendre();
    } }, h('input', { name: 'art', placeholder: 'Ajouter un article (lait, papier…)', autocomplete: 'off', 'aria-label': 'Article à ajouter' }),
      h('button', { class: 'btn plein', type: 'submit', text: 'Ajouter' })));
    var aAcheter = lignes.filter(function (L) { return !L.stock; }), stock = lignes.filter(function (L) { return L.stock; });
    if (!lignes.length) { v.appendChild(h('p', { class: 'vide', text: 'La liste est vide. Choisissez des recettes ou ajoutez un article.' })); return; }
    var PANIERS = [
      { id: 'uv', titre: '🌱 Panier Uni-Vert', vide: 'Rien à acheter chez Uni-Vert pour l\'instant.' },
      { id: 'classique', titre: '🛒 Panier classique (Intermarché, Leclerc Drive…)', vide: 'Rien dans le panier classique.' }
    ];
    PANIERS.forEach(function (pn) {
      var duPanier = aAcheter.filter(function (L) { return panierDe(L) === pn.id; });
      v.appendChild(h('h2', { text: pn.titre + ' (' + duPanier.length + ')' }));
      if (!duPanier.length) { v.appendChild(h('p', { class: 'discret', text: pn.vide })); return; }
      RAYONS.forEach(function (ray) {
        var ls = duPanier.filter(function (L) { return (RAYONS.indexOf(L.rayon) >= 0 ? L.rayon : 'Autres') === ray; });
        if (!ls.length) return;
        ls.sort(function (a, b) { return a.texte.localeCompare(b.texte, 'fr'); });
        v.appendChild(h('h3', { text: ray }));
        v.appendChild(h('div', { class: 'encart' }, ls.map(function (L) {
          var coche = !!el('coche', L.cle);
          return h('div', { class: 'ligne' + (coche ? ' fait' : '') },
            h('input', { type: 'checkbox', checked: coche, 'aria-label': 'Pris : ' + L.texte,
              onchange: function (e) { if (e.target.checked) poser('coche', L.cle, true); else retirer('coche', L.cle); rendre(); } }),
            h('span', { class: 'txt' }, h('span', { text: L.texte }), L.pour.length ? h('span', { class: 'pour', text: 'Pour : ' + L.pour.join(' · ') }) : null),
            h('button', { type: 'button', class: 'btn petit', text: pn.id === 'uv' ? '→ Classique' : '→ Uni-Vert',
              'aria-label': 'Déplacer ' + L.texte + (pn.id === 'uv' ? ' vers le panier classique' : ' vers le panier Uni-Vert'),
              onclick: function () { poser('reglage', 'panier|' + L.cle, pn.id === 'uv' ? 'classique' : 'uv'); rendre(); } }),
            L.perso ? h('button', { type: 'button', class: 'btn petit danger', text: 'Retirer', onclick: function () { retirer('courses', L.perso); retirer('coche', L.cle); rendre(); } })
              : h('button', { type: 'button', class: 'btn petit', text: "J'en ai", onclick: function () { poser('stock', L.nomNorm, { nom: nomCourt(L.nom) }); rendre(); } }));
        })));
      });
    });
    if (stock.length) {
      v.appendChild(h('h3', { text: 'Déjà à la maison (' + stock.length + ')' }));
      v.appendChild(h('div', { class: 'encart' }, stock.map(function (L) {
        return h('div', { class: 'ligne fait' }, h('span', { class: 'txt' }, h('span', { text: L.texte }), h('span', { class: 'pour', text: 'Pour : ' + L.pour.join(' · ') })),
          h('button', { type: 'button', class: 'btn petit', text: "Je n'en ai plus", onclick: function () {
            lireEl('stock').forEach(function (s) { if (L.nomNorm === s.cle || L.nomNorm.indexOf(s.cle + ' ') === 0) retirer('stock', s.cle); }); rendre();
          } }));
      })));
    }
    if (UV.length) v.appendChild(h('p', { class: 'discret', text: 'Le panier Uni-Vert reprend les produits vus sur leur page publique' + (UVinfo && UVinfo.maj ? ' le ' + UVinfo.maj : '') + ' (liste partielle : « → Uni-Vert » ou « → Classique » corrige un article). Chez Uni-Vert, on achète la quantité voulue : inutile d\'arrondir.' }));
    if (res.base) v.appendChild(h('p', { class: 'discret', text: 'Sel, poivre, huile, épices, farine, sucre et bouillon sont considérés comme toujours en stock et ne figurent pas dans la liste.' }));
    v.appendChild(h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn', text: 'Partager la liste', onclick: function () { partagerListe(aAcheter); } }),
      h('button', { type: 'button', class: 'btn plein', text: 'Vider le panier', onclick: function () {
        if (!confirm('Vider le panier : les articles ajoutés et les coches sont effacés, et les recettes du menu passent en « courses faites ». Continuer ?')) return;
        lireEl('choix').forEach(function (c) { if (c.valeur && !c.valeur.achete) { var x = c.valeur; x.achete = true; poser('choix', c.cle, x); } });
        lireEl('courses').forEach(function (c) { retirer('courses', c.cle); });
        lireEl('coche').forEach(function (c) { retirer('coche', c.cle); });
        lireEl('reglage').forEach(function (c) { if (String(c.cle).indexOf('panier|') === 0) retirer('reglage', c.cle); });
        rendre();
      } })));
  }
  // Panier d'un article : choix manuel, sinon Uni-Vert si le produit y a été vu.
  function panierDe(L) {
    var m = el('reglage', 'panier|' + L.cle);
    if (m === 'uv' || m === 'classique') return m;
    return !L.perso && chezUV(L.nom) ? 'uv' : 'classique';
  }
  function partagerListe(lignes) {
    var reste = lignes.filter(function (L) { return !el('coche', L.cle); });
    function bloc(titre, id) {
      var ls = reste.filter(function (L) { return panierDe(L) === id; });
      return ls.length ? titre + '\n' + ls.map(function (L) { return '- ' + L.texte; }).join('\n') : '';
    }
    var txt = [bloc('Uni-Vert', 'uv'), bloc('Panier classique', 'classique')].filter(Boolean).join('\n\n');
    if (navigator.share) navigator.share({ text: txt }).catch(function () {});
    else if (navigator.clipboard) navigator.clipboard.writeText(txt).then(function () { alert('Liste copiée.'); });
  }

  function vueMes(v) {
    v.appendChild(h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn plein', text: '+ Ajouter une recette', onclick: function () { formRecette(null); } })));
    var favs = lireEl('favori').map(function (e) { return e.valeur; }).filter(Boolean).sort(function (a, b) { return a.titre.localeCompare(b.titre, 'fr'); });
    var persos = lireEl('perso').map(function (e) { return e.valeur; }).filter(Boolean).sort(function (a, b) { return a.titre.localeCompare(b.titre, 'fr'); });
    v.appendChild(h('h2', { text: 'Nos recettes (' + persos.length + ')' }));
    if (!persos.length) v.appendChild(h('p', { class: 'discret', text: 'Ajoutez vos propres recettes : elles pourront être choisies comme les autres.' }));
    persos.forEach(function (r) { v.appendChild(carte(r, { perso: true })); });
    v.appendChild(h('h2', { text: 'Favoris (' + favs.length + ')' }));
    if (!favs.length) v.appendChild(h('p', { class: 'discret', text: 'Touchez « ☆ Favori » sur une recette pour la garder ici, d\'une semaine à l\'autre.' }));
    favs.forEach(function (r) { v.appendChild(carte(r)); });
  }

  function formRecette(r) {
    var d = $('dlg'), c = $('dlgCorps'); c.textContent = '';
    var f = h('form', { method: 'dialog' },
      h('h2', { text: r ? 'Modifier la recette' : 'Nouvelle recette' }),
      h('label', { class: 'champ' }, 'Titre', h('input', { name: 'titre', required: true, value: r ? r.titre : '' })),
      h('label', { class: 'champ' }, 'Appareil', h('select', { name: 'appareil' }, ['Cookéo', 'Thermomix', 'Air fryer', 'Four', 'Poêle', 'Casserole', 'Sans cuisson'].map(function (a) {
        return h('option', { selected: r && r.appareil === a, text: a });
      }))),
      h('label', { class: 'champ' }, 'Pour combien de personnes ?', h('input', { name: 'base', type: 'number', min: 1, max: 12, value: r ? r.base : 6 })),
      h('label', { class: 'champ' }, 'Ingrédients, un par ligne (ex : 500 g de poulet, 2 oignons, sel)',
        h('textarea', { name: 'ing', required: true }, r ? (r.ingredients || []).map(function (i) { return texteIngr(i, 1); }).join('\n') : '')),
      h('label', { class: 'champ' }, 'Étapes, une par ligne', h('textarea', { name: 'eta' }, r ? (r.etapes || []).join('\n') : '')),
      h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn plein', value: 'ok', text: 'Enregistrer' }),
        h('button', { type: 'button', class: 'btn', text: 'Annuler', onclick: function () { d.close(); } })));
    f.addEventListener('submit', function () {
      var e = f.elements, lignes = function (t) { return t.split('\n').map(function (x) { return x.trim(); }).filter(Boolean); };
      var rec = { id: r ? r.id : 'perso-' + uid(), titre: e.titre.value.trim(), appareil: e.appareil.value, base: Math.max(1, +e.base.value || 6),
        ingredients: lignes(e.ing.value), etapes: lignes(e.eta.value), perso: true };
      poser('perso', rec.id, rec);
      if (el('choix', rec.id)) { var ch = el('choix', rec.id); ch.recette = rec; poser('choix', rec.id, ch); }
      if (el('favori', rec.id)) poser('favori', rec.id, rec);
      rendre();
    });
    c.appendChild(f); d.showModal();
  }

  function reglages() {
    var d = $('dlg'), c = $('dlgCorps'); c.textContent = '';
    var theme = lsGet('rc-theme', themeDefaut()), taille = lsGet('rc-taille', tailleDefaut());
    c.appendChild(h('div', null,
      h('h2', { text: 'Réglages' }),
      h('p', { text: 'Cuisine : ' + etat.nomCuisine }),
      h('label', { class: 'champ' }, 'Nombre de personnes par défaut', h('div', null, pas(portionsDefaut(), function (p) { poser('reglage', 'portions', p); }))),
      h('label', { class: 'champ' }, 'Couleurs', h('select', { onchange: function (e) { lsSet('rc-theme', e.target.value); appliquerAffichage(); } },
        [['auto', 'Comme l\'appareil'], ['clair', 'Clair'], ['sombre', 'Sombre'], ['contraste', 'Contraste fort (noir sur blanc)']].map(function (o) { return h('option', { value: o[0], selected: theme === o[0], text: o[1] }); }))),
      h('label', { class: 'champ' }, 'Taille du texte', h('select', { onchange: function (e) { lsSet('rc-taille', e.target.value); appliquerAffichage(); } },
        [['normal', 'Normale'], ['grand', 'Grande'], ['tresgrand', 'Très grande'], ['enorme', 'Énorme']].map(function (o) { return h('option', { value: o[0], selected: taille === o[0], text: o[1] }); }))),
      DISTANT ? h('div', null, h('h3', { text: 'Ajouter un autre téléphone' }),
        h('p', { class: 'discret', text: 'Ouvrir ce lien sur l\'autre téléphone de la même cuisine. Ne pas le diffuser : il donne accès à cette cuisine.' }),
        h('p', { class: 'lien', text: lienCuisine() }),
        h('button', { type: 'button', class: 'btn petit', text: 'Copier le lien', onclick: function () { navigator.clipboard && navigator.clipboard.writeText(lienCuisine()); } }))
        : h('button', { type: 'button', class: 'btn', text: 'Changer de cuisine (mode test)', onclick: function () { lsSet('rc-cuisine', null); location.reload(); } }),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn plein', text: 'Fermer', onclick: function () { d.close(); rendre(); } }))));
    d.showModal();
  }
  function lienCuisine() { return location.origin + location.pathname + '#c=' + etat.code; }
  function appliquerAffichage() {
    var t = lsGet('rc-theme', themeDefaut());
    if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
    document.documentElement.setAttribute('data-taille', lsGet('rc-taille', tailleDefaut()));
  }
  // Papy Mamie : tablette et vue basse, donc très grand texte et fond clair par défaut (modifiable dans les réglages).
  function tailleDefaut() { return etat.cuisine === 'papymamie' ? 'tresgrand' : 'normal'; }
  function themeDefaut() { return etat.cuisine === 'papymamie' ? 'clair' : 'auto'; }

  function ecranAccueil(msg) {
    var v = $('vue'); v.textContent = '';
    $('onglets').hidden = true;
    $('titre').textContent = 'Recettes de la semaine';
    if (DISTANT) {
      v.appendChild(h('p', { class: 'vide', text: msg || 'Ouvrez le lien personnel reçu pour votre cuisine, ou collez-le ci-dessous.' }));
      v.appendChild(h('form', { class: 'saisie', onsubmit: function (e) {
        e.preventDefault();
        var t = e.target.elements.lien.value, mm = t.match(/c=([A-Za-z0-9]+)/) || t.trim().match(/^([A-Za-z0-9]{20,})$/);
        if (!mm) { alert('Ce n\'est pas un lien de cuisine valide.'); return; }
        lsSet('rc-code', mm[1]); location.hash = 'c=' + mm[1]; location.reload();
      } }, h('input', { name: 'lien', placeholder: 'Coller le lien ici', autocomplete: 'off', 'aria-label': 'Lien personnel de la cuisine' }),
        h('button', { class: 'btn plein', type: 'submit', text: 'Ouvrir' })));
      return;
    }
    v.appendChild(h('p', { text: 'Mode test : choisissez une cuisine.' }));
    var cs = (donnees.semaine && donnees.semaine.cuisines) || {};
    v.appendChild(h('div', { class: 'actions' }, Object.keys(cs).map(function (k) {
      return h('button', { type: 'button', class: 'btn plein', text: cs[k].nom || k, onclick: function () {
        lsSet('rc-cuisine', { id: k, nom: cs[k].nom || k }); location.reload();
      } });
    })));
  }

  // ---------- Démarrage ----------
  function demarrer() {
    appliquerAffichage();
    var m = location.hash.match(/c=([A-Za-z0-9]+)/);
    if (m) lsSet('rc-code', m[1]);
    etat.code = lsGet('rc-code', null);
    // Le code reste dans l'adresse : sur iPad/iPhone, « Sur l'écran d'accueil » enregistre l'adresse affichée,
    // et l'appli installée n'a pas accès aux données de Safari.
    if (etat.code && !m) history.replaceState(null, '', location.pathname + '#c=' + etat.code);
    var cu = lsGet('rc-cuisine', null);
    if (cu) { etat.cuisine = cu.id; etat.nomCuisine = cu.nom; appliquerAffichage(); }

    Array.prototype.forEach.call(document.querySelectorAll('.onglets button'), function (b) {
      b.addEventListener('click', function () { vue = b.dataset.vue; rendre(); window.scrollTo(0, 0); });
    });
    $('btnReglages').addEventListener('click', reglages);

    var pIndex = fetch('data/index.json', { cache: 'no-cache' }).then(function (r) { return r.json(); })
      .then(function (ix) { donnees.index = ix; return chargerSemaine(ix.derniere); }).then(chargerUV).catch(function () {});

    pIndex.then(function () {
      if (DISTANT ? !etat.code : !etat.cuisine) return ecranAccueil();
      return charger().then(function () {
        majSync(etat.enLigne); rendre();
        setInterval(function () { if (!document.hidden) charger().then(rendre); }, 20000);
        document.addEventListener('visibilitychange', function () { if (!document.hidden) charger().then(rendre); });
        window.addEventListener('online', function () { charger().then(rendre); });
      }, function () { ecranAccueil('Ce lien n\'est plus valable. Demandez un nouveau lien.'); });
    });

    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  demarrer();
})();
