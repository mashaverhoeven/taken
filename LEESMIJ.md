# Taken – iPhone-app

Takenlijst per dag van de week, in dezelfde stijl als Maandlasten. Taken toevoegen met een omschrijving, afvinken per dag, slepen naar een andere volgorde of een andere dag, en een rood bolletje op het app-icoon met het aantal open taken van vandaag.

## Nieuwe .ipa bouwen

1. Ga op GitHub naar **Actions → iPhone-app bouwen (.ipa) → Run workflow**.
2. Wacht tot de run klaar is (± 10–15 minuten) en download onderaan **Taken-ipa**.
3. Pak die zip uit: daarin zit **Taken.ipa**. Sleep die in Sideloadly en klik op Start.

Je taken blijven staan als je een nieuwe versie over de oude heen installeert.

## Rood bolletje op het icoon

De eerste keer dat je de app opent, vraagt je iPhone of Taken meldingen mag sturen. Kies **Sta toe**: je krijgt geen berichten, alleen het getal op het icoon. Aan- of uitzetten kan in **Instellingen** in de app (of in de iPhone-instellingen onder Meldingen › Taken › Badges).

## Iets aanpassen

De app zelf staat in `www/`. Verhoog `APP_VERSION` bovenin `www/app.js` bij elke wijziging. De iPhone-code voor het bolletje staat onderaan `ios/App/App/AppDelegate.swift`.
