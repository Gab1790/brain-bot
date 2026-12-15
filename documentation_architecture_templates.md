# Architecture des annonces communautaires

Cette version de Brain-Bot conserve son architecture CommonJS actuelle : les
commandes sont chargées depuis `commands/` et déployées automatiquement au
démarrage. La configuration des salons, rôles et cooldowns est stockée dans
SQLite via `utils/db.js`; les annonces sont conservées dans la table `ads`.
Les commandes communautaires disponibles sont `/selling`, `/buying`, `/market`
et `/boost`.

## Cycle d'une annonce

- `/selling` et `/buying` créent respectivement une annonce `SELL` ou `BUY`.
- Les images personnalisées sont prioritaires. Si aucune n'est fournie,
  `utils/fandomImage.js` recherche une miniature sur le Wiki Fandom, avec une
  requête nettoyée, un délai maximal de 2,5 secondes et un cache mémoire d'une
  heure.
- Les annonces actives ont `status = 'OPEN'`. Le bouton
  `trade_accept_listing_<id>` ouvre un salon privé pour les deux membres et,
  lorsque le créateur a demandé un Middleman, les rôles configurés.
- `/market` n'affiche que les annonces ouvertes, place les boosts actifs en
  premier et fournit le lien vers chaque message d'annonce.
- `/boost` permet au propriétaire de choisir une annonce ouverte. Un boost
  dure 24 heures et le propriétaire a un cooldown de 6 heures.

## Confirmation et réputation

Chaque salon créé pour une annonce est associé à une ligne dans
`trade_sessions`. Seuls le créateur et l'autre participant peuvent confirmer
l'échange. Après les deux confirmations, chaque joueur reçoit un point dans
`guild_members`, l'annonce passe à `CLOSED` et son bouton d'origine est
désactivé.

Les identifiants historiques `trade_accept_<userId>` et
`trade_accept_<userId>_<mmFlag>` restent pris en charge pour ouvrir un salon
privé sans annonce liée.
