// Configuration commune de Zone-17 « Onyx » (site public + intranet).
//
// C'est le SEUL endroit à modifier pour passer d'un sous-dossier du site
// actuel (/zone17) à un sous-domaine (zone17.<domaine>) :
//   - BASE_PATH : '' sur un sous-domaine dédié, '/zone17' aujourd'hui ;
//   - MAIN_SITE : adresse du site principal (liens « Mon compte », Site-15…),
//     '' tant que la Zone-17 est servie depuis le même site ;
//   - côté bot : ajouter l'origine du sous-domaine à FRONTEND_ORIGINS.
// Toutes les pages Zone-17 construisent leurs liens avec Z17.path() et
// Z17.main() ; aucun chemin n'est écrit en dur ailleurs.
(function () {
  var BASE_PATH = '/zone17';
  var MAIN_SITE = '';
  var API_BASE = 'https://site15-bot.onrender.com';

  function path(p) {
    return BASE_PATH + (p || '/');
  }
  function main(p) {
    return MAIN_SITE + (p || '/');
  }
  // Chemin ou URL de retour après connexion Discord. Sur le même site, un
  // chemin suffit ; sur un sous-domaine, l'URL complète (son origine doit
  // figurer dans FRONTEND_ORIGINS côté bot, sinon le bot la refuse).
  function returnTo(p) {
    var target = path(p);
    return MAIN_SITE ? window.location.origin + target : target;
  }

  window.Z17 = {
    BASE_PATH: BASE_PATH,
    MAIN_SITE: MAIN_SITE,
    API_BASE: API_BASE,
    TOKEN_KEY: 'vs_token',
    SITE: 'zone17',
    path: path,
    main: main,
    loginUrl: function (p) {
      return API_BASE + '/auth/discord/login?return_to=' + encodeURIComponent(returnTo(p));
    },
    asset: function (p) {
      return path('/assets/' + p);
    },
    NAME: 'Zone-17',
    CODENAME: 'Onyx',
    MOTTO: 'Sécuriser. Contenir. Protéger.',
    // Départements : ids = ceux du bot (deptChoices.js), couleurs et badges
    // fournis par la direction.
    DEPTS: [
      { id: 'z17_administratif', name: 'Administratif', code: 'Z17-ADM', color: '#f2b01e', badge: 'badges/badge-administratif.svg', icon: 'briefcase', level: '-1', mission: 'Direction de la Zone, personnel, archives et accréditations.' },
      { id: 'z17_securite', name: 'Sécurité', code: 'Z17-SEC', color: '#a29cab', badge: 'badges/badge-securite.svg', icon: 'shield', level: '-1', mission: 'Contrôle des accès, rondes, incidents et protection du personnel.' },
      { id: 'z17_medical', name: 'Médical', code: 'Z17-MED', color: '#e8483a', badge: 'badges/badge-medical.svg', icon: 'cross', level: '-1', mission: 'Soins, suivi sanitaire et vie du personnel.' },
      { id: 'z17_recherches', name: 'Recherches', code: 'Z17-REC', color: '#4a90f0', badge: 'badges/badge-recherches.svg', icon: 'atom', level: '-2', mission: 'Recherche fondamentale sur les principes qui expliquent les anomalies.' },
      { id: 'z17_dist', name: 'DI&ST', code: 'Z17-IST', color: '#a5521f', badge: 'badges/badge-dist.svg', icon: 'gear', level: '-2', mission: 'Infrastructures, systèmes et soutien technique des laboratoires.' },
    ],
    dept: function (id) {
      for (var i = 0; i < this.DEPTS.length; i++) if (this.DEPTS[i].id === id) return this.DEPTS[i];
      return null;
    },
  };
})();
