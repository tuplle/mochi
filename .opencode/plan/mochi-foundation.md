# Mochi — plán (stav a dohodnuté rozhodnutia)

Aktualizované 2026-11-15. Pravidlá agenta: žiadny `git commit` ani `git push`, žiadny `kubectl apply`.
Plány tohto projektu patria do projektového `.opencode/plan/` (v režime plánovania sa zapisuje do
`/home/milan/.opencode/plan/` a po prepnutí agenta sa kópia v projekte prepíše týmto súborom).

## 1. Stav: etapy 1–8 hotové a overené (2026-11-16)

Overené: `pnpm build` (typy + klient + server), `eslint`, `pnpm test.unit` (4), `pnpm test.integration`
(RLS 47, Better Auth 15, služby 15), `pnpm test.e2e` (40 HTTP kontrol proti zbuilovanému serveru), `drizzle-kit check`,
žiadny drift schémy voči migráciám. Každé kľúčové pravidlo bolo overené mutáciou (rozbitie pravidla zhodí test).

- **Základ (1–4):** Qwik 2 rc.5 + Fastify, Tailwind 4 + daisyUI 5, Drizzle v1, lokálna DB v podmane (PostgreSQL 18),
  RLS s `SECURITY DEFINER` helpermi, `withUserContext`, testy 5 rolí.
- **Etapa 5:** roly `mochi_admin|owner|app|auth`, platby odstránené zo schémy aj dokumentácie, migrácie pregenerované.
- **Etapa 6:** Better Auth (magic link + Google/GitHub, účty spájané podľa overeného e-mailu), rola `mochi_auth`,
  tabuľky `sessions|accounts|verifications` neprístupné pre `mochi_app`, cielené e-mailové pozvánky.
- **Etapa 7:** `split_mode` auto/manual, rovnomerný prepočet (zvyšok organizátorovi), súčet ≤ 100 pri commite,
  `leave_pool`/`leave_list`, mená prispievateľov pre vlastníka pri `mark_item_received`.
- **Etapa 8:** vertikálny rez aplikácie: prihlásenie, zoznamy, položky, odkaz na zdieľanie, pripojenie, rezervácia,
  pooly, prijaté dary. Servisná vrstva s oddelenými dotazmi pre vlastníka a hosťa (`src/lib/services/wishlist.ts`).

Chyby nájdené pri implementácii (všetky opravené a pokryté testom):
- Qwik Router v2 Node adaptér zapisuje hlavičky cez `res.setHeader` v slučke: viac `Set-Cookie` sa prepisuje.
  Cookies sa preto nastavujú cez `ev.cookie` (`src/lib/set-cookie.ts`).
- Better Auth vypína kontrolu Origin/`callbackURL` pri `NODE_ENV=test`: `disableOriginCheck: false` explicitne.
- Priame volania `auth.api.*` obchádzajú limiter (12 požiadaviek = 12 e-mailov): verejné formuláre idú cez `callAuth`.
- `current_app_user_id` bolo omylom prepísané pri premenovaní rolí; opravené, zvyšky overené `grep`.

Zostáva (viď AGENTS.md §8–§10): feed aktivity, úprava/zmazanie zoznamu a položiek, UI pre e-mailové pozvánky,
vizuálna kontrola v prehliadači (UI bolo overené len HTTP testami), limit pre `/join/<token>/`, zúženie `UPDATE` na
`reservations`, GDPR rutina a zásady ochrany údajov, Dockerfile a CI.

## 2. Dohodnuté rozhodnutia

| Téma | Rozhodnutie |
|---|---|
| Prihlasovanie | **Better Auth**; poskytovatelia: Google, GitHub, e-mailový magic link (odosielanie cez Mailtrap) |
| Spájanie účtov | automaticky pri zhodnom **overenom** e-maile (predvolené správanie Better Auth; `trustedProviders` nenastavovať) |
| Odkaz na zoznam | opakovane použiteľný; každý príjemca dostane vlastné členstvo |
| E-mailová pozvánka | cielená: prijme ju len používateľ, ktorého overený e-mail sa zhoduje s `invited_email` (inak všeobecná chyba `invalid share token`) |
| Rozdelenie podielov v poole | v **%**; režim `auto` (rovnomerne) alebo `manual`; súčet ≤ 100; **mení len organizátor**; zvyšok pri zaokrúhľovaní dostane organizátor |
| Hostia mimo poolu | vidia len pool a režim pripájania, **nie** členov ani podiely |
| Odchod hosťa zo zoznamu | môže odísť, ale nie ako organizátor bez prevodu role; odchod ho vyradí z jeho poolov |
| Odkazy iba na čítanie | stĺpec `can_reserve` ostáva, **UI vo v1 nie** |
| Čo sa vlastník dozvie o prispievateľoch | **po tom, čo označí dar ako prijatý, len mená** (nikdy podiely ani čas rezervácie). Žiadne `gifted_at`: ak vlastník podvádza a označí dar skôr, aby videl mená, je to jeho rozhodnutie; cenou je, že položka zmizne zo zoznamu a už sa s ňou nedá nič robiť |
| DB roly | **všetky aplikačné roly majú prefix `mochi_`** (viď etapa 5) |
| Platby / platený režim | **mimo plánu**. Nerieši sa; odstrániť zo schémy a dokumentácie (viď etapa 5) |

## 3. Etapa 5 — úpravy základu (HOTOVO)

Migrácie sa **upravia na mieste** a DB sa resetuje (`pnpm db:reset`): nič nie je nasadené a nič nie je v `git`.

1. **Premenovanie rol** (init skript, migrácie, `.env`, `.env.example`, testy, `AGENTS.md`):
   - `mochi_admin`: bootstrap superuser, len init skript.
   - `mochi_owner`: vlastník schémy, migrácie, nie superuser.
   - `mochi_app` (bolo `app_user`): runtime aplikácie, bez `SUPERUSER`/`BYPASSRLS`.
   - `mochi_auth` (nová): Better Auth, viď etapa 6.
   - Premenné: `MOCHI_OWNER_PASSWORD`, `MOCHI_APP_PASSWORD`, `MOCHI_AUTH_PASSWORD`;
     `DATABASE_URL` (`mochi_app`), `DATABASE_URL_AUTH`, `DATABASE_URL_MIGRATOR`, `DATABASE_URL_TEST*`.
2. **Odstránenie platieb**: tabuľka `subscriptions`, enum `plan_tier`, stĺpce `users.plan` a `users.plan_renews_at`,
   ich politiky, `GRANT`y a kontrola `plan = 'free'` v `users_insert`, vzťahy v `relations.ts`, testy
   (`plan`/`subscriptions`), v `AGENTS.md` celá časť o monetizácii (Stripe, DPH, 14-dňové odstúpenie, fakturácia,
   „paid tier"). **Zostáva** GDPR (zásady ochrany údajov, export a zmazanie, kaskádové čistenie).
   Snapshoty Drizzle sa pregenerujú (`drizzle-kit generate`), nie ručne.
3. `.env`: lokálne heslá sú náhodné a nie sú v repozitári; po resete DB ich zosúladiť s novými rolami.

## 4. Etapa 6 — Better Auth (HOTOVO)

Better Auth nemá funkčnú Qwik integráciu (komunitný `better-auth-qwik` je z npm odstránený a cielil na Qwik v1).
Wrapper sa napíše ručne; `auth.handler(request)` je webový `Request` -> `Response`.

1. **Spike** (najprv): `src/routes/api/auth/[...all]/index.ts` s `onRequest`, session cez
   `auth.api.getSession({ headers })` v `plugin.ts` -> `sharedMap`. Overiť prenos viacerých `Set-Cookie`.
   Rozhodnúť: prihlásenie cez `routeAction$` na serveri (Qwik idióm, bez klientskej knižnice) vs. `better-auth/client`.
2. **Schéma**:
   - `users` -> model `user` cez `modelName`/`fields` (`name` -> `display_name`), pridať `email_verified boolean not null default false`
     (a nullable `image`, ak ho schéma vyžaduje; overiť `auth check schema`).
   - Odstrániť `users.oauth_provider`, `users.oauth_subject` a unikátny index (nahrádza ich `account`).
   - Nové tabuľky `session`, `account`, `verification` (UUID, snake_case, FK `account.user_id` -> `users` cascade).
   - `advanced.database.generateId` pre PostgreSQL: UUID generuje databáza.
3. **Rola `mochi_auth`**: `GRANT` len na `users`, `session`, `account`, `verification`; politiky `users ... TO mochi_auth`
   (číta/vkladá/mení všetky riadky, pretože pred prihlásením neexistuje identita). `mochi_app` **nemá** prístup
   k `session`/`account`/`verification` a stráca `INSERT` na `users`. Zrušiť `find_user_id_by_oauth` a politiku `users_insert`.
4. **Konfigurácia**: `emailAndPassword` vypnuté; `socialProviders` Google, GitHub; plugin `magicLink` s
   `sendMagicLink` cez Mailtrap; `user.validateUserInfo` odmietne neoverený e-mail;
   `databaseHooks.account.create.before` zahodí `accessToken`/`refreshToken`/`idToken` (aplikácia ich nepotrebuje,
   Better Auth ich neukladá šifrované); minimálne scopy; `user.deleteUser.beforeDelete` zavolá rutinu na prevod
   alebo rozpustenie poolov (kvôli `gift_pools.organizer_id ON DELETE RESTRICT`).
5. **Identita**: `session.user.id` je náš UUID a ide priamo do `withUserContext`. Better Auth používa vlastný
   `pg.Pool` s `DATABASE_URL_AUTH`.
6. **Pozvánky**: `accept_share_token` pri e-mailovej pozvánke porovná `lower(users.email)` s `lower(invited_email)`.
7. **Return-to**: po prihlásení návrat na pôvodný zoznam; cieľ validovať voči allowlistu vlastných domén.
8. **Rate limiting**: zapnúť vstavaný limiter Better Auth na auth endpointoch (overiť v spiku) a doplniť limit na
   `guest_view_*_by_token` a `accept_share_token`.
9. **Testy**: izolácia rol (`mochi_app` nesmie čítať `session`/`account`/`verification`, `mochi_auth` nesmie čítať
   `lists` ani `reservations`); `accept_share_token` so zhodou a nezhodou e-mailu; prihlásenie e-mailom a Google
   (mock) vytvorí `users` riadok s `email_verified = true`.
10. **Tajomstvá** (`BETTER_AUTH_SECRET`, Google/GitHub client id a secret, prístup do Mailtrapu): zadávať cez
    bezpečný formulár pri implementácii, nikdy do chatu ani do repozitára.

## 5. Etapa 7 — pool: rozdelenie podielov a mená pre vlastníka (HOTOVO)

Nová migrácia (nie úprava existujúcej, ak etapa 5 už prebehla).

1. `gift_pools.split_mode` (`auto` | `manual`, predvolene `auto`); `gift_contributions.share_percentage` nullable
   (NULL = organizátor ešte nezadal podiel novému členovi v manuálnom režime).
2. **Auto**: databázový trigger po pridaní/odchode člena a po prevode role prepočíta rovnomerný podiel:
   ostatní členovia `floor(100/n, 2 des. miesta)`, **organizátor dostane zvyšok** (3 členovia: 33,33 + 33,33 + 33,34).
   Po prevode role sa zvyšok presunie na nového organizátora. Trigger chráni `pg_trigger_depth()`.
3. **Manual**: podiely nastavuje len organizátor; nový člen vznikne s NULL; pri odchode člena sa uvoľnený
   podiel nikam nerozdelí (súčet môže byť < 100).
4. **Prepnutie manual -> auto**: ručné hodnoty sa prepíšu rovnomerným rozdelením. **auto -> manual**: ponechať aktuálne
   hodnoty ako východisko (moja voľba, môže sa zmeniť).
5. **RLS**: `UPDATE` na `gift_contributions` len pre organizátora (člen si podiel nemení); člen môže vložiť len vlastný
   riadok s `share_percentage IS NULL` (v auto režime ho vyplní trigger); režim mení len organizátor.
6. **Súčet ≤ 100**: dnešný `BEFORE` trigger sa nahradí odloženým constraint triggerom (kontrola pri commite, zámok
   poolu zostáva, NULL = 0).
7. **Odchod hosťa zo zoznamu**: `DELETE` politika na vlastný share riadok + čistenie jeho členstiev v poolach;
   blokované, kým je organizátorom bez prevodu role. Organizátorov riadok príspevku vzniká automaticky pri založení poolu.
8. **Mená pre vlastníka**: `mark_item_received` zapíše do `activity_events` (`owner_safe`) v `metadata` **iba zoznam
   mien prispievateľov** (z `user_public_profiles`/`users.display_name`), nikdy podiely ani čas rezervácie. Pre nerezervovanú
   položku je zoznam prázdny. Vstup a výstup funkcie sa inak nemení.
9. **Testy**: rovnomerné rozdelenie pre 1 až 4 členov so súčtom presne 100; prevod role posúva zvyšok; odchod v auto
   aj manual režime; prepnutie manual -> auto; člen nemôže meniť podiel; nový člen v manuálnom režime má NULL;
   vlastník dostane v udalosti len mená; hosť mimo poolu nevidí členov.

## 6. Etapa 8 — aplikácia (vertikálny rez HOTOVÝ, viď stav)

Layout s daisyUI (skill `.agents/skills/daisyui/` povinný pri písaní markupu), nahradenie placeholder stránky, `routeLoader$`
a `routeAction$` výlučne cez `withUserContext`; oddelené dotazy pre pohľad vlastníka a hosťa; zdieľanie odkazom;
feed s oknom „nová aktivita, obnoviť"; stav prázdneho zoznamu ako onboarding.

## 7. Odovzdané dary — kde končia (SCHVÁLENÉ používateľom)

Dnes: po `mark_item_received` zostane riadok `list_items` s `is_cleared = true` a `cleared_at`, rezervácia je
`fulfilled`, pool a jeho príspevky zostávajú v databáze. Anonymný pohľad cez token cleared položky skrýva; ostatné
pohľady ich zatiaľ nefiltrujú (filtrovanie je na aplikácii). Žiadne automatické mazanie ani archív neexistuje.

Návrh: v zozname vlastníka zbalená sekcia **„Prijaté dary"** (názov, dátum prijatia, mená prispievateľov z udalosti);
hostia cleared položky v zozname nevidia a pool/rezervácie k nim zostávajú len pre históriu členov;
**žiadna automatická retencia**: dáta sa zmažú so zoznamom alebo s účtom (GDPR rutina). Vlastník nemá možnosť
dar „odznačiť" (cena za predčasné označenie).

## 8. Zostáva vedome odložené

Dockerfile a CI; produkčné poskytnutie rol (`mochi_owner`, `mochi_app`, `mochi_auth` musí vytvoriť platforma
pred prvou migráciou); GDPR rutina a zásady ochrany osobných údajov; rate limiting detaily; zmazanie používateľa
(`organizer_id ON DELETE RESTRICT`).

## 9. Poradie a overenie

Etapy 5 -> 6 -> 7 -> 8. Po každej: `pnpm db:reset`, `pnpm test.rls`, `tsc`, `eslint`, `pnpm build`, smoke test servera.
Pred dokončením každej etapy sa overí zmena mutáciou (rozbitie politiky musí zhodiť test).
