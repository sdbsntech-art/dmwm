/**
 * config.js — Configuration du Panel Bureau Conseil
 *
 * ⚠️  NE JAMAIS mettre l'email ou le mot de passe ici.
 *     Les identifiants sont gérés exclusivement par le backend via variables .env
 *
 * Ce fichier contient uniquement la configuration publique de l'application.
 */
"use strict";

/* URL du backend. En production, remplacer par l'URL de votre serveur. */
window.API_BASE_URL = window.API_BASE_URL || "http://localhost:3000";

/* Commissions du Bureau Conseil */
window.COMMISSIONS = [
  "Points Focaux",
  "Commission Administrative",
  "CTC",
  "CIPS",
  "Logistique",
  "Soxnas",
  "Skils academy"
];

/* Données initiales des membres (utilisées si localStorage vide) */
window.INITIAL_MEMBERS = [
  { id: 1, prenom: "Cheikh Ahmed Tidiane", nom: "Fall",    section: "Section 07C", commission: "Points Focaux",          fonction: "Membre PF",         type: "titulaire", telephone: "+221 78 557 72 29", email: "fallchei099@gmail.com"           },
  { id: 2, prenom: "Seydou",               nom: "Bakhayokho", section: "Section 07C", commission: "Commission Administrative", fonction: "Membre CA",      type: "titulaire", telephone: "+221 77 362 45 39", email: "seydoubakhayokho1@gmail.com"     },
  { id: 3, prenom: "Mouhamed",             nom: "Badiane", section: "Section 10C", commission: "CTC",                   fonction: "Membre CTC",        type: "titulaire", telephone: "+221 77 769 68 87", email: "metamedzo18@gmail.com"           },
  { id: 4, prenom: "Mouhamed",             nom: "Mbengue", section: "Section 06C", commission: "Logistique",             fonction: "Membre Logistique", type: "titulaire", telephone: "+221 76 328 46 57", email: "muhamedmbengue221@gmail.com"     },
  { id: 5, prenom: "Mariama",              nom: "Niang",   section: "Section 10C", commission: "Soxnas",                 fonction: "Membre Soxnas",     type: "titulaire", telephone: "+221 78 372 57 01", email: "mariamaniang387@icloud.com"      },
  { id: 6, prenom: "Mame Moussa",          nom: "Fall",    section: "Section 05C", commission: "Skils academy",          fonction: "Membre Skils",      type: "titulaire", telephone: "+221 78 608 96 39", email: "fmoussa2101@gmail.com"           },
  { id: 7, prenom: "Baba Abdoul",          nom: "Sow",     section: "Section 07C", commission: "CIPS",                   fonction: "Membre CIPS",       type: "titulaire", telephone: "+221 78 481 08 18", email: "kingbabsvip@gmail.com"           }
];
