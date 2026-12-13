# Gwada Km

Combien coûte ton trajet en Guadeloupe ? Carte, distance par la route, relief, consommation de ton véhicule et prix du carburant du mois.

Site : https://victor-hub-g.github.io/gwada-km/

- Site statique, gratuit et sans publicité : pas de compte, pas de cookie, pas de mesure d'audience.
- Les prix maximums des carburants sont mis à jour chaque mois dans `prix.json`.
- Sources et licences des données : section « Méthode, limites et sources » du site.
- Contact (bugs, suggestions) : gwadakm@usako.net

## Tests de non-régression

Depuis la racine du dépôt, avec Node.js 20 ou plus récent et Playwright installé localement :

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/regression.cjs
```

La variable `CHROME_PATH` permet d'utiliser un navigateur Chrome déjà installé à la place du Chromium de Playwright.

Par défaut, le retour suit la route de l'aller, recalculée dans son propre sens : le test vérifie qu'il reste sur cette route et respecte les sens uniques. Un retour choisi « le plus rapide » est comparé au trajet simple inverse calculé séparément. Il contrôle les sens uniques, le coût, la distance, le dénivelé, la durée et les distances facturées. Pour chaque variante proposée dans chaque sens, il compare le montant affiché au résultat d'un recalcul complet. Le parcours sur écran mobile simulé teste le mode hors connexion, les favoris, le budget mensuel, les relevés compteur, les tarifs électriques et les traversées. Il n'interroge pas le site public. Les tests ne sont pas nécessaires au fonctionnement du site.
