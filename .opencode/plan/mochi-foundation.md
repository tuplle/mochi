# Mochi — plán (stav a dohodnuté rozhodnutia)

Aktualizované 2026-11-16. Pravidlá agenta: žiadny `git commit` ani `git push`, žiadny `kubectl apply`.
Plány tohto projektu patria do projektového `.opencode/plan/` (v režime plánovania sa zapisuje do
`/home/milan/.opencode/plan/` a po prepnutí agenta sa kópia v projekte prepíše týmto súborom).
**Plán sa dopĺňa priebežne**: každé nové rozhodnutie sa zapíše hneď. Etapy 9–12 (i18n, účet, dizajn, funkcie) sú
len naplánované, nič z nich nie je implementované.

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
- **E-mail (po etape 8):** odosielanie cez oficiálny balík `mailtrap` 6.2.1 (`src/lib/mail.ts`, unit testy 10/10).
  Lokálne testovanie cez **Email Testing sandbox**: `MAILTRAP_SANDBOX_ID=5027672`, `MAILTRAP_FROM_EMAIL=hello@example.com`
  (v sandboxe môže byť odosielateľ ľubovoľný). `testInboxId` je v SDK len deprecated alias za `sandboxId`.
  Overené používateľom v prehliadači: maily prichádzajú a prihlásenie magic linkom funguje. Reálne doručenie
  (bez sandboxu) potrebuje overenú odosielaciu doménu; správy: `https://mailtrap.io/sending/email_logs`.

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
| Jazyky | aplikácia musí byť v **angličtine aj slovenčine** (viď etapa 9) |
| i18n knižnica | **Paraglide JS 3.x** so spikeom na začiatku; záloha `compiled-i18n`; `qwik-speak` vylúčený (cieli na Qwik v1) |
| Výber jazyka | cookie, potom jazyk prehliadača (`Accept-Language`), potom angličtina; URL sa nemení |
| Rozsah i18n v1 | UI, chybové hlášky a prihlasovací e-mail; **bez** `users.locale` (jazyk používateľa sa do DB neukladá) |
| Zmena mena | používateľ si môže zmeniť zobrazované meno na stránke `/account/` (viď etapa 10) |
| Upozornenie na automatické meno | jemná, zatvoriteľná karta na domovskej stránke; nie povinný krok |
| Dizajn | **design agent navrhuje len obrazovky**, všetka implementácia je tu; maskot mochi koláčik, farby bielo-fialová |
| Poradie | i18n (9) a účet (10) **pred** novým dizajnom (11), aby sa texty prekladali raz a dizajn len štýloval |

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

## 8. Etapa 9 — i18n: angličtina a slovenčina (NAPLÁNOVANÉ)

Qwik i18n sám nerieši, dáva len nízkoúrovňové API (`getLocale`, `ev.locale()`); dokumentácia
(`next.qwik.dev/docs/integrations/i18n/`) odporúča tri knižnice. Overené 2026-11-16:

| Knižnica | Zistenie | Verdikt |
|---|---|---|
| `qwik-speak` 0.24 | peer len `@builder.io/qwik >=1.5.5` (Qwik v1), posledné vydanie dec 2025 | **vylúčená** |
| `compiled-i18n` 1.3 | peer `^2.0.0`, ale dokumentácia je pre v1 a produkčný režim buduje samostatný build na každý jazyk | **záloha** |
| **Paraglide JS 3.2** | vydanie 2026-11-10, nezávislé od frameworku, Vite plugin, typované funkcie `m.kluc({param})`, tree-shaking, ICU, serverový middleware s `AsyncLocalStorage` | **vybraná**, po spiku |

**Rozhodnuté:** jazyk určuje cookie `locale` -> `Accept-Language` -> `en`; URL sa nemení (žiadny prefix `/sk/`),
odkaz `/join/<token>/` je jazykovo neutrálny a návštevník ho uvidí vo svojom jazyku; predvolený jazyk `en`;
rozsah v1 = UI + chyby + prihlasovací e-mail; `users.locale` sa neukladá.

1. **Spike (go/no-go, najprv).** Paraglide v Qwik v2 rc.5. Server nastaví jazyk cez `ev.locale(...)` (Qwik ho zapíše do
   `q:locale` kontajnera) a `overwriteGetLocale(() => getLocale())` ho číta na serveri aj v prehliadači. Kritériá:
   - SSR aj hydratácia dávajú ten istý jazyk (žiadna nezhoda pri hydratácii),
   - texty vykreslené po formulárovej akcii a klientskej navigácii sú v správnom jazyku,
   - prepnutie jazyka (cookie + celé načítanie stránky) funguje pre prihláseného aj pre `/join/<token>/`,
   - `pnpm build` a Fastify server bežia bez samostatného buildu na jazyk,
   - generovaný `src/paraglide` prejde `tsc` a `eslint`; klient neťahá všetky správy (tree-shaking).
   Ak prvé štyri zlyhajú, prechod na `compiled-i18n` (runtime režim) a upraviť tento plán.
2. **Infraštruktúra.** Vite plugin `@inlang/paraglide-js`, `project.inlang`, `messages/en.json` a `messages/sk.json`;
   plugin v routeri určí jazyk a zavolá `ev.locale(...)`; `<html lang>` v `entry.ssr.tsx`; prepínač **EN | SK** v navigácii
   (nastaví cookie a stránku načíta znova; `<a>`, nie `<Link>`); generovaný adresár v `.gitignore`.
   Pomocníci `src/lib/i18n.ts`: `formatPrice` (`€499.00` / `499,00 €`), `formatDate`, `formatList` (`Intl.ListFormat`),
   množné čísla („Prijaté dary (3)").
3. **Extrakcia reťazcov.** `layout.tsx`, `index.tsx`, `login/`, `lists/[id]/`, `join/[token]/`, `head` titulky. Kľúče stabilné,
   `oblasť.prvok.akcia` (napr. `list.owner.add_wish.title`), rovnaké parametre v oboch jazykoch.
4. **Chyby bez jazyka v službách.** `UserError` nesie **kód + parametre**, nie vetu; prekladá až trasa. `translate()` v
   `src/lib/services/wishlist.ts` mapuje aj hlášky z databázových funkcií na kódy (`transfer the organizer role first`,
   `list not found`, `pool not found`, `item not found`, `owner of the list`, `invalid share token`,
   `authentication required`). `runCommand` vráti `{ ok: false, code, params }`.
5. **Prihlasovací e-mail** (predmet aj telo) v jazyku požiadavky (cookie/`Accept-Language` z prihlasovacej akcie).
6. **Slovenčinu píše agent, kontroluje ju používateľ.**
7. **Testy.** Unit: každý kľúč existuje v oboch jazykoch, rovnaké parametre, žiadny prázdny preklad, každý kód
   `UserError` má preklad. E2E v oboch jazykoch (cookie `locale=sk`) s aserciami cez **`data-testid`**, nie cez text, aby
   ich nerozbil ani redizajn ani preklad. Slepota vlastníka: na stránkach vlastníka nesmie byť žiadny prvok
   `data-testid="reservation-*"` ani slová o rezerváciách a poolach v **EN aj SK** (zoznam zakázaných slov pre oba jazyky).
8. Obsah používateľov (názvy zoznamov a položiek, mená) sa neprekladá.

## 9. Etapa 10 — účet a zmena mena (NAPLÁNOVANÉ, po etape 9)

Prečo: prihlásenie magic linkom nepýta meno, takže sa odvodí z e-mailu (`gita-1731…`) a ostatní ho uvidia v zdieľaných
zoznamoch a poolach.

1. **Služba** `updateDisplayName(db, userId, name)` cez `withUserContext` a `mochi_app`. Nepotrebuje migráciu:
   `mochi_app` už má `UPDATE (display_name, updated_at)` a politiku `users_update_self` (test „can rename itself").
2. **Pravidlá mena:** orezať, zlúčiť opakované medzery, 1 až 60 znakov (podľa code pointov), žiadne riadiace ani
   obojsmerné znaky (U+200E/F, U+202A–202E, U+2066–2069), duplicity povolené. Meno vidia len ľudia, s ktorými sa zdieľa zoznam.
3. **Stránka `/account/`:** formulár na meno (chyby: prázdne, príliš dlhé; úspech), neskôr jazyk, odhlásenie a zmazanie
   účtu. Meno v navigácii na ňu odkazuje.
4. **Karta „Ako ti máme hovoriť?"** na domovskej stránke, kým `display_name == displayNameFromEmail(email)`. Nenaliehavá,
   zatvoriteľná; zatvorenie si pamätá cookie (bez zmeny schémy). Žiadny povinný krok (pravidlo z AGENTS.md §2.6).
5. **Okamžitá platnosť:** session číta meno z DB pri každom požiadavku (Better Auth nemá `cookieCache`).
6. **Dôsledky:**
   - mená v „Prijatých daroch" sú **snímka** v `activity_events.metadata` a pri premenovaní sa nemenia;
   - **GDPR rutina na zmazanie účtu musí tieto mená z udalostí odstrániť/anonymizovať** (doplniť do rutiny, etapa 12);
   - pohľad vlastníka sa premenovaním hosťa nijako nemení (pohľad `user_public_profiles` vystavuje len `id` a `display_name`).
7. **Testy:** služba (platné, orezanie, prázdne, dlhé, riadiace a obojsmerné znaky); cudzie meno sa zmeniť nedá (RLS);
   ostatní hostia vidia nové meno cez `user_public_profiles`; snímka v prijatých daroch ostane; e2e (navigácia aj pohľad
   hosťa); karta sa zobrazí a po zatvorení nevráti.
8. **Mimo rozsahu:** zmena e-mailu (e-mail je identita pre pozvánky a spájanie účtov; v Better Auth zámerne vypnutá).
9. Texty tejto etapy rovno ako i18n kľúče EN a SK.

## 10. Etapa 11 — nový dizajn (NAPLÁNOVANÉ, po etapách 9 a 10)

**Roly:** design agent navrhuje **len obrazovky** (mockupy HTML + Tailwind + daisyUI, štýlový sprievodca, maskot,
copy deck); **všetka implementácia je tu**. Používateľ už má návrh dvoch obrazoviek: **zoznam vlastníka** a
**zdieľaný zoznam z pohľadu hosťa**; agent k nim doplní chýbajúce stavy.

**Zadanie pre design agenta (zhrnutie):** jednoduchá, milá aplikácia; maskot je **mochi koláčik**; farby
**bielo-fialová**; daisyUI 5 téma cez `@plugin "daisyui/theme"` (všetky premenné), voliteľná tmavá; WCAG AA, ciele dotyku
≥ 44 px, jedna primárna akcia na obrazovku; veľkorysé zaoblenia, jemné tiene; písmo systémové alebo jedno zaoblené.
- **Maskot** ako inline SVG (`component$`), bez textu v obrázku; pózy: happy, sleepy (prázdne stavy), surprised (chyby),
  celebrating (po „I received it"), waiting, shy (statická dekorácia „bez nakúkania").
- **Pravidlo slepoty vlastníka v dizajne:** na obrazovkách vlastníka žiadny odznak, počet, farba, ikona, poradie, animácia
  ani text, ktorý by naznačil rezervácie, pooly alebo zapojených ľudí; výraz maskota **nesmie závisieť od dát, ktoré
  divák nemá vidieť**. Vlastník smie vidieť len **mená** prispievateľov v „Prijatých daroch", nikdy podiely ani časy.
  Hosť mimo poolu vidí len „Reserved", bez mien a podielov.
- **i18n v dizajne:** každá obrazovka v EN aj SK (slovenčina je o 15–30 % dlhšia), prepínač **EN | SK** v navigácii aj
  pre odhlásených, formáty `€499.00` / `499,00 €`, **copy deck** (tabuľka kľúč + EN + návrh SK), žiadne slovné hračky.

**Inventár obrazoviek** (mobil ~390 px aj desktop ~1280 px, EN aj SK; značky: [EXISTS] existuje, len ostýlovať,
[NEW] nová, [DONE] návrh už je, chýbajú stavy):
- **A. Spoločné:** A1 navigácia [EXISTS] (odhlásený/prihlásený, mobil, prepínač jazyka, meno odkazuje na účet);
  A2 oznámenia, chyby polí, toast, potvrdzovacie dialógy (odstrániť položku, zrušiť odkaz, opustiť zoznam/dar,
  zmazať zoznam/účet), načítavanie, skeleton; A3 prepínač jazyka.
- **B. Odhlásený:** B1 úvodná stránka [EXISTS] (hrdina s maskotom, jedna výzva, 3 kroky); B2 prihlásenie [EXISTS]
  (stavy: štandard, „skontroluj si schránku" s neutrálnym textom, neplatný e-mail, „príliš veľa požiadaviek", chyba
  odoslania, variant „prihlás sa a vrátime ťa späť"); B3 verejná stránka pozvánky `/join/<token>/` [EXISTS]
  (varianty: odhlásený, prihlásený, vlastník otvoril vlastný odkaz, neplatný/zrušený odkaz, prázdny zoznam; **žiadne
  údaje o rezerváciách**); B4 e-mail s magic linkom [NEW] (HTML + text, jedno tlačidlo, platnosť 10 minút);
  B5 náhľadová karta odkazu (Open Graph) [NEW], všeobecná, bez údajov zo zoznamu.
- **C. Domov a účet:** C1 domov [EXISTS] (moje zoznamy, zdieľané so mnou, prvé spustenie, veľa zoznamov, dlhé názvy,
  formulár nového zoznamu); C2 karta „Ako ti máme hovoriť?" [NEW]; C3 stránka účtu `/account/` [NEW] (zmena mena
  s validáciou, jazyk, odhlásenie, oblasť „Zmazať účet" s potvrdením, len dizajn).
- **D. Vlastník (nikdy nič o rezerváciách):** D1 zoznam vlastníka [DONE] (chýbajú: prázdny zoznam, po 1–2 prianiach
  výzva na zdieľanie, dlhé názvy, veľa prianí, s odkazom/cenou aj bez, chyby pridania); D2 panel zdieľania [DONE]
  (chýbajú: bez odkazu, jeden odkaz s kopírovaním a „skopírované", viac odkazov, zrušený odkaz, potvrdenie zrušenia);
  D3 úprava priania [NEW]; D4 nastavenia zoznamu [NEW] (úprava, zmazanie s potvrdením); D5 moment „I received it" [NEW]
  (potvrdenie + oslava s maskotom a **menami** prispievateľov); D6 sekcia prijatých darov [DONE]; D7 pozvánka e-mailom
  [NEW] (formulár, čakajúce pozvánky, zrušenie; prijme ju len daná adresa).
- **E. Hosť:** E1 zdieľaný zoznam [DONE] (chýbajú stavy priania: voľné; voľné ale hosť nemôže rezervovať; rezervované
  niekým iným bez mien a podielov; ja som rezervoval (organizujem); som členom daru; moja žiadosť čaká; žiadosť
  schválená; režim otvorený vs. so schválením; dlhé názvy; „Leave this list" s potvrdením); E2 panel poolu [NEW na
  dizajn] (členovia s podielmi v %, značka organizátora, môj riadok, ovládanie organizátora: rovnomerne/ručne,
  úprava podielu priamo v riadku, člen bez podielu „zatiaľ nenastavený", súčet a zvyšok, režim pripájania, žiadosti,
  odovzdanie organizovania, opustenie; variant člena len na čítanie; na mobile spodný panel); E3 odchody [NEW]
  (opustiť dar, opustiť dar ako jediný člen = položka sa uvoľní, organizátor musí najprv odovzdať, opustiť zoznam).
- **F. Feed aktivity [NEW]:** F1 pokojný chronologický zoznam „čo sa stalo, kým si bol preč", po dňoch, dva varianty:
  hosť (niekto sa pripojil, rezervoval, pridal sa k daru, dar bol prijatý, nové prianie) a **vlastník len udalosti
  `owner_safe`** (hosť sa pripojil/odišiel, prianie označené ako prijaté, pridané prianie), **bez akejkoľvek udalosti o
  rezerváciách alebo poolach**; stavy: prvé spustenie s vysvetlením, nenápadný banner „nová aktivita, obnoviť", dlhá
  história; žiadne červené odznaky, počítadlá ani nátlak na návrat.
- **G. Okrajové:** G1 nenájdené/bez prístupu (cudzí zoznam vyzerá rovnako ako neexistujúci), zrušený/expirovaný odkaz,
  vypršaná relácia, všeobecná chyba servera, obmedzenie počtu požiadaviek (mascot surprised); G2 offline/pomalé spojenie.
- **H. Značka:** H1 pózy maskota, logotyp, favicon/ikona aplikácie, animácia načítavania; H2 štýlový sprievodca,
  katalóg komponentov, copy deck.

**Priority dizajnu:** 1) A1, B1–B3, C1, D1–D2, E1–E2 (jadro) + B2 a maskot; 2) C2–C3, D5–D6, E3, A2–A3, G1, B4;
3) D3–D4, D7, F1, B5, G2.

**Odovzdanie a implementácia:** agent vráti mockupy, štýlový sprievodca, SVG maskota a copy deck. Implementácia v
poradí: téma (`src/global.css`) + maskot + navigácia -> domov, prihlásenie, pozvánka -> zoznam vlastníka -> zoznam hosťa a
panel poolu -> ostatné. Po každom kroku `pnpm build`, `pnpm test.e2e` v EN aj SK. Asercie e2e idú cez `data-testid`
(etapa 9), takže redizajn ani preklad ich nerozbijú. Nezmeniť správanie: názvy polí formulárov, skryté `cmd`, akcie a
loadery, koncové lomítka v odkazoch, serverový kód.

## 11. Etapa 12 — chýbajúce funkcie, ktoré dizajn vyžaduje (NAPLÁNOVANÉ)

Backend a trasy pre obrazovky označené [NEW]; poradie podľa priorít dizajnu.
1. **Potvrdenia a oznámenia (A2):** potvrdzovacie dialógy pre deštruktívne akcie, toast, chyby polí.
2. **Úprava a zmazanie** prianí (D3) a zoznamu (D4): služby cez `withUserContext`; zmazanie zoznamu odstráni aj
   rezervácie, pooly a pozvánky (kaskády už existujú); texty vysvetľujú, čo zmizne pre všetkých.
3. **„I received it" (D5):** dialóg a oslava s menami prispievateľov z udalosti `item_received` (mená bez podielov).
4. **Pozvánky e-mailom (D7):** DB je hotová (`invited_email`, cielené prijatie); doplniť formulár, zoznam čakajúcich
   pozvánok, zrušenie a odosielanie cez Mailtrap (v jazyku odosielateľa, EN/SK šablóna).
5. **Feed aktivity (F1):** dotazy zvlášť pre vlastníka a hosťa; **služby dnes nezapisujú udalosti o rezerváciách a
   pooloch** (zapisujú sa len `guest_joined`, `guest_left`, `item_received`), treba doplniť zápis udalostí
   `guest_only` pri rezervácii, pripojení do poolu a odchode; vlastník číta iba `owner_safe` (RLS to už zaručuje);
   banner „nová aktivita" cez nenáročné dopytovanie pri zameraní karty; bez počítadiel a odznakov.
6. **Zmazanie účtu (GDPR):** rutina volaná z Better Auth `deleteUser.beforeDelete`: prevod alebo rozpustenie poolov
   (kvôli `gift_pools.organizer_id ON DELETE RESTRICT`), odstránenie **mien v snímkach** `activity_events.metadata`,
   export údajov; potom tvrdé zmazanie.
7. **Technický dlh:** limit pre `/join/<token>/` a `accept_share_token`; zúženie `UPDATE` na `reservations` po stĺpcoch
   (`item_id` sa nesmie meniť); OG obrázok (B5).

## 12. Zostáva vedome odložené

Dockerfile a CI; produkčné poskytnutie rol (`mochi_owner`, `mochi_app`, `mochi_auth` musí vytvoriť platforma
pred prvou migráciou); zásady ochrany osobných údajov; ukladanie jazyka používateľa (`users.locale`) a z neho odvodené
upozornenia; odkazy iba na čítanie (UI); zmena e-mailu; platby.

## 13. Poradie a overenie

Hotové: etapy 5 -> 6 -> 7 -> 8. Plánované: **9 (i18n) -> 10 (účet a zmena mena) -> 11 (dizajn) -> 12 (funkcie)**;
etapy 11 a 12 sa môžu prelínať podľa priorít dizajnu.
Po každej etape: `pnpm db:reset` (ak sa mení schéma), `pnpm test.integration`, `pnpm test.unit`, `tsc`, `eslint`,
`pnpm build`, `pnpm test.e2e`. Pred dokončením každej etapy sa overí zmena mutáciou (rozbitie pravidla musí zhodiť test).
Po etape 9 e2e beží v EN aj SK. UI sa vizuálne kontroluje v prehliadači používateľom (testy kontrolujú len HTTP a obsah).

## 14. Posúdenie výstupov dizajnu `ui_design/` (2026-11-16)

Dodané: 16 obrazoviek (HTML + snímka), `mochi_wishlist/DESIGN.md` (tokeny), maskot a štýlový sprievodca, copy deck
(`mochi_i18n_copy_deck_localization_spec_en_sk.md`, ~50 kľúčov). **Verdikt: ako celok ešte NIE je pripravené na
implementáciu; podklady sa dajú rozdeliť na prevziať / opraviť / vrátiť.**

**Prevziať (pripravené):**
- Téma `mochi` pre daisyUI 5 (kompletný blok `@plugin "daisyui/theme"` v OKLCH, aj `mochi-night`), maskot v 6 pózach ako
  9 inline SVG (viewBox 100×80, pevné hex farby, treba prepojiť na premenné témy), logotyp, favicon, mapovanie na daisyUI
  triedy, odporúčané poradie implementácie.
- Prihlásenie (B2), úvodná stránka (B1, po úprave), zoznam vlastníka (D1) vo verziách desktop, mobil, SK, formulár
  pridania priania na mobile, verejná pozvánka (B3 so stavmi), domov (C1 + karta „Ako ti máme hovoriť?"), stránka účtu
  (C3, len podmnožina), modal „Gift Received" (D5, po úprave).

**Vrátiť dizajn agentovi (blokujúce chyby voči pravidlám produktu):**
1. **Hosť mimo poolu vidí, kto rezervoval, a kedy** („Reserved by Marcus", „Marcus Vance claimed this 2 days ago",
   „Reserved by Peter" na kartách domovskej stránky, „Rezervoval Marek K." na mobile). Rozhodnuté: hosť mimo poolu vidí
   len „Reserved", bez mien a podielov.
2. **Platby a peniaze v poole:** „Paid", „Card payment confirmed", „SEPA", „Apple Pay", „Mochi handles payment holding"
   (escrow), „€240 of €320 funded", „75 % Funded", „Pledged €35", „Chip in €15". Platby sú mimo plánu; pool eviduje len
   **podiely v %** (rovnomerne alebo ručne, súčet ≤ 100), nie sumy ani stav platby.
3. **Fixný počet podielov:** „3 of 4 shares joined", „1 spot left", „Final 4th share available", „Available Slot #4".
   Model nemá cieľový počet členov; pool je otvorený alebo so schválením.
4. **Funkcie, ktoré neexistujú:** tajný chat „Pool Whispers", doručovacia adresa „Delivery Coordination / Secret
   Shipping Details", „Invite via WhatsApp / Invite Another Member", „Start a Gift Pool" ako samostatné tlačidlo vedľa
   „Reserve" (v produkte je rezervácia = založenie poolu, organizátor), „Navrhnúť iný darček" (nápad mimo zoznamu).
5. **Feed:** udalosť „Matej viewed list / gently browsed your wishlist" (sledovanie prehliadania: neexistuje a je proti
   duchu produktu), sumy v príspevkoch, „Thank-you note ready to send". Owner variant inak správne neobsahuje rezervácie.
6. **Text strážnej garancie je nesprávny:** „We hide all reservations, contributor names…" odporuje rozhodnutiu, že
   vlastník po prijatí daru vidí **mená** prispievateľov (modal D5 ich správne ukazuje).
7. **Falošné tvrdenia a obsah:** vymyslené odporúčanie „Elena V., Mother of three" na úvodnej stránke, „PIN Protected"
   odkaz, „Family Circle Only" (prístup je cez odkaz, nie „rodinný kruh"), zvonček s červenou bodkou
   v navigácii (proti pravidlu žiadneho nátlaku), tretí jazyk (Čeština), prepínač „Light Blossom/Gentle Daylight".
8. **Nekonzistentnosť:** tri rôzne navigácie (B3 má „Family Circles / Quiet Surprises / Ideas"), rôzne logá a slogany,
   slovenské vety v anglických maketách a naopak (B3, mobil), € vs $ , rôzne roky v pätičke.

**Rozhodnutia o rozsahu (SCHVÁLENÉ používateľom 2026-11-16):**

| Téma | Rozhodnutie | Dôsledok pre implementáciu |
|---|---|---|
| Fotky prianí | **nie vo v1**; namiesto nich si vlastník pri priani zvolí **ikonu** | nový nullable stĺpec `list_items.icon` (text, kľúč z pevnej sady; overenie v aplikácii a `CHECK`), migrácia; sada ikon ako inline SVG; výber ikony vo formulári pridania/úpravy priania; predvolená ikona, keď nie je zvolená; stĺpec je owner-safe |
| Kategórie/štítky | **nie vo v1, odložené na neskôr** | nič; dizajn ich nemá kresliť |
| Dátum udalosti | **áno, teraz** (aby sa údaj už ukladal) | nový nullable stĺpec `lists.event_date` (`date`, vyplní vlastník; migrácia), nepovinný vo formulári zoznamu; zobrazí sa hosťom aj vlastníkovi; **typ príležitosti sa nerobí**; pripomienky a upozornenia na dátum sa nerobia (žiadny nátlak). Údaj je zadaný vlastníkom, takže slepotu neovplyvňuje |
| Poradie | **áno, podľa priority** | použiť existujúci stĺpec `priority`; ovládanie priority vo formulári priania; zoradenie `priority`, potom `created_at`, **nikdy** podľa stavu rezervácie ani `updated_at` (pravidlo 2.3/8); rovnaké poradie pre vlastníka aj hosťa; test slepoty poradia |
| QR kód odkazu | **áno** | generovaný na klientovi (bez volania externej služby), v paneli zdieľania pri každom odkaze; neodosiela token nikam inam |
| „Paste link" na úvodnej stránke | **áno** | malé pole: vložený odkaz `/join/<token>/` alebo samotný token sa overí a presmeruje na `/join/<token>/`; prijímať len odkazy na vlastnú doménu |
| „Paste from clipboard" pri odkaze priania | nie | |
| Väčšia úprava profilu | **nie** (profilová fotka, oznámenia a digest, súkromie, časové pásmo) | stránka účtu ostáva: meno, jazyk, odhlásenie, zmazanie účtu |
| „Rodinný kruh" | **nie** | prístup je len cez odkaz |
| Tmavá téma `mochi-night` | **neskôr, až po uzavretí hlavného dizajnu na všetkých obrazovkách** | v etape 11 sa nerobí; premenné témy sa píšu tak, aby ju šlo doplniť |
| Zmazanie účtu | **v rámci etapy 12** | UI na stránke účtu a logika (GDPR rutina) sa robia spolu v etape 12, nie vopred |

Pozn.: „dátum udalosti" som pochopil ako nepovinný dátum na zozname, ukladaný hneď ako údaj (pre budúce použitie). Ak
ste mysleli niečo iné (napr. aj čas), upraviť pred migráciou.

**Zmeny voči zadaniu pre design agenta (doplniť do rework briefu):** body 6 a 10 — namiesto kariet bez obrázkov
navrhnúť **výber ikony** pri priani a **ikonu** na karte/riadku; do formulára zoznamu pridať nepovinný **dátum udalosti**;
panel zdieľania má **QR kód**; úvodná stránka má pole **„Paste link"**; priorita je viditeľne ovládateľná a určuje poradie;
bez tmavej témy na žiadnej obrazovke.

**Schéma (nové migrácie v etape 12 alebo skôr, bez čakania na dizajn):** `list_items.icon`, `lists.event_date`;
aktualizovať `drizzle/schema.ts`, služby (`createItem`/`updateItem`, `createList`), `data-testid`, testy služieb a RLS
(stĺpce sú pre `mochi_app` už pokryté tabuľkovými grantmi; overiť, že owner dotazy ich čítajú a guest funkcie
`guest_view_items_by_token` ich vracajú, ale stále **bez rezervačných údajov**).

**Technické pravidlá implementácie:**
- Makety sú čistý Tailwind (CDN) s vlastnou Material konfiguráciou; **len stránka maskota používa daisyUI**. Všetko sa
  musí vyjadriť daisyUI triedami a témou `mochi`, nie preberať triedy z makiet.
- **Žiadne externé zdroje za behu:** písmo Nunito Sans self-host (balík fontsource, premenná verzia) namiesto Google
  Fonts (súkromie v EÚ aj rýchlosť); ikony ako inline SVG namiesto fontu Material Symbols; 49 obrázkov z
  `lh3.googleusercontent.com` je len maketový obsah, nepoužiť. Rozpor: téma uvádza `Nunito`, DESIGN.md `Nunito Sans`.
- Bez obrázkov prianí treba navrhnúť karty/riadky (maketa mobilného vlastníka má okrúhle fotky).
- Odstrániť prototypový obsah: prepínače stavov („Demo View State", „Invite State Switcher", „Empty State Preview",
  „Trigger Join Alert", „Organizer View / Member (Read-Only)"), vymyslené mená, polohy a vzťahy („Grandmother • Zvolen").
- Chýbajúce mobilné verzie (zadané boli obe): domov, účet, feed, panel poolu, pozvánka, prihlásenie, úvodná, modal.
- Prístupnosť: makety majú málo `label`/`aria`, mikro-texty 10–12 px a malé ikonové tlačidlá (< 44 px); pri implementácii
  dodržať AA, min. 16 px telo a cieľ dotyku ≥ 44 px.
- Navigácia: hore „Moje zoznamy / Zdieľané so mnou / Prehľad aktivít", na mobile spodná lišta s tromi položkami;
  vyžaduje samostatné trasy (`/shared/`, `/activity/`), dnes je to jedna domovská stránka.

**Chýbajúce obrazovky oproti inventáru (etapa 11):** A2 dialógy a toasty (okrem modalu D5), D3 úprava priania, D4 nastavenia
zoznamu, D7 pozvánka e-mailom, E3 odchody, G1/G2 chybové stavy, B4 e-mail, B5 OG karta; D2 len čiastočne (chýba stav bez
odkazu, viac odkazov, potvrdenie zrušenia); D5 chýba potvrdzovací krok pred oslavou.

**Copy deck:** pokrýva len ~50 kľúčov (navigácia, vlastník, hosť, pozvánka, začiatok prihlásenia); chýba domov, účet, feed,
chyby, dialógy, validácie, e-mail, panel poolu; obsahuje kľúče mimo rozsahu (doručenie, adresa, QR podpis, sumy)
a nesprávny text garancie (bod 6). Pre implementáciu sa **neberie ako zdroj pravdy**: kľúče a texty sa píšu v etape 9
podľa skutočných obrazoviek; deck slúži ako tón a návrh slovenčiny.

**Postup:** (1) etapy 9 a 10 a backend z etapy 12 pokračujú bez čakania (nezávisia od dizajnu); (2) dizajn agentovi ide
opravný brief s bodmi 1–8 a zoznamom chýbajúcich obrazoviek; (3) po potvrdení rozsahu sa implementuje schválená
podmnožina: téma, maskot, navigácia, prihlásenie, úvodná, zoznam vlastníka, pozvánka, domov; panel poolu a feed až po
oprave.

## 15. Posúdenie druhého kola dizajnu `ui_design/` (2026-11-16)

Dodané: 22 obrazoviek (HTML + snímka), `mochi_wishlist/DESIGN.md`, `mochi_en_sk_master_copy_deck.md` (v2.0, ~200 kľúčov).
**Verdikt: výrazný posun, jadro je takmer použiteľné, ale ešte nie ako celok.** Opravené oproti prvému kolu: hosť mimo
poolu vidí len „Reserved" (desktop), platby/escrow/„x of y shares"/chat/doručenie/sledovanie prehliadania zmizli z
desktopových obrazoviek, jedna navigácia (My lists / Shared with me / Activity), prepínač EN | SK, deck v2.0 s kľúčmi,
ikony namiesto fotiek na desktope, výber priority, dátum oslavy v nastaveniach zoznamu, potvrdenie „I received it", chybové
stránky, e-mail, OG karta, zdieľanie, úprava priania, nastavenia zoznamu.

**Tri obrazovky sa nezmenili vôbec** (staré mobilné: hosť, vlastník, pridanie priania; plus B3 pozvánka a B1 úvodná):
- mobilný hosť: „Rezervoval Marek K.", „Už zabezpečené Marekom", **75 % vyzbierané (3 zo 4 podielov)**, sumy v €, „Zostáva
  1 podiel", doručovanie, „Založiť spoločný darček" vedľa „Rezervovať", „Navrhnúť iný darček", fotky, zvonček;
- mobilný vlastník: fotky, zvonček, text „tajné rezervácie sú pred tebou skryté" (nič nehovorí o menách), mix EN/SK;
- mobilné pridanie priania: „Vložiť z pamäte" (schválené nie), **žiadny výber ikony ani priority**, text „nikdy sa
  nedozviete, kto ho rezervoval, až do dňa oslavy" (nepravda: mená uvidí po „I received it"), len slovenčina;
- B3 pozvánka: prepínač stavov „Invite State Switcher", fotky, „Family Circles / Quiet Surprises / Ideas", mix SK a EN,
  „Bratislava, Slovakia", „Milestone Birthday", kategórie („Ceramics & Kitchen", „Cookware"), „Group gift ideal";
- B1 úvodná: „Secretly reserved by Aunt Sophia" (rezervácia s menom na verejnej stránke), „Mother of three" (vymyslená
  recenzia), „$35", WhatsApp, „Family Circle", fotka, „Light Blossom", prihlásený používateľ v hlavičke na úvodnej.

**Nové blokujúce chyby:**
1. **B5 OG karta vyzrádza stav rezervácií** na verejnom náhľade odkazu: „Dutch Oven — Secret pool ready", „Merino Wool
   Throw — Secret pool ready", ostatné „Available". Náhľad musí byť všeobecný (názov zoznamu + maskot), bez položiek a
   bez stavov. Navyše je zabalený v „Inspector Studio" a spomína Nuxt/Next/Astro.
2. **Texty, ktoré už neplatia:** D2 aj `share.link.hint`: „You will never see who joins" (vlastník prihlásených hostí
   vidí: udalosť `guest_joined` a počet „Link shared (4 people)") — rozhodnúť (viď nižšie) a zjednotiť;
   `home.guarantee.desc`: „no contributor names" (po „I received it" ich vidí); D5a `receive.confirm.point_notify`:
   „Contributors will receive a quiet notification" a D4 „pools will be peacefully notified…archived" (oznámenia
   neexistujú; zmazanie zoznamu nič „neodkladá", maže); D4 podtitul „archive this list" (archivácia neexistuje);
   `account.delete.desc`: „Active gift pools you participate in will remain intact" (platí len pre pooly, kde nie ste
   organizátor; organizátorský pool sa pred zmazaním musí odovzdať alebo rozpustiť); E2 „Organizing & handling delivery".
3. **Feed F1:** „Circles in motion", „Circle harmony – 7 moments this week" (graf aktivity = angažovanosť), „3 Active"
   ružový odznak, „Family & Circle Updates", citát „Thank you so much…" v príspevku, „members in circle", „0 spoiler
   leaks detected". Chýba **variant vlastníka** (len `owner_safe`) a prvý stav so vysvetlením. Zvyšok (po dňoch, „You're
   all caught up", bez odznakov) je dobrý.
4. **Vývojárske pozostatky v obrazovkách:** B2 prepínač „1. Form State / 2. Sent State / 3. Birthday Invite"; G1a/b/c
   horná lišta „System Overview / 404 / 500 / Offline / Empty Circle", panel „Master copy deck · string token
   reference", vysvetlenie „Why do 404 and Private states look identical?" (prezrádza bezpečnostný návrh), výmysly
   „99.98 % uptime", „Zero Data Loss · Background Recovery Active" (nepravdivý sľub), „Incident Diagnostics", „System
   Reliability Status"; B4 a B5 v „Inspector Studio" so „Spam Score", „TLS 1.3", „DMARC"; B4 pätička odkazuje na
   neexistujúce „Help Center / Family Privacy Charter / Email Preferences". G1b má pre svoj text serifové písmo
   (nenačítané písmo v makete).
5. **C3 účet:** „Verified Mochi Circle", „Active", karta „Participating Wishlists" („Family Holiday '25 · 5 members ·
   Active Pool"), fotografia mochi s popisom, „Zero ad trackers active", náhľad formátovania cien. Ostáva: meno,
   e-mail (len na čítanie), jazyk, odhlásenie, zmazanie účtu (potvrdenie existuje).
6. **D5 oslava chýba** (priečinok z prvého kola zmizol; zostalo len potvrdenie D5a).

**Čo je podľa mňa pripravené (po drobných textových opravách, ktoré urobím ja pri písaní i18n kľúčov):**
téma `mochi` a maskot (nezmenené, prijaté), B2 prihlásenie (bez prepínača), D1 zoznam vlastníka (desktop), E1 zoznam
hosťa (desktop), E2 panel poolu (desktop), D3 úprava priania, D4 nastavenia zoznamu, D5a potvrdenie, D2 zdieľanie
(chýbajú stavy a QR), C1 domov, G1a–c po očistení, B4 e-mail po vyňatí z „Inspector Studio".

**Rozpory dizajn vs. rozhodnutia, ktoré treba rozhodnúť (odporúčanie v zátvorke):**
- Vidí vlastník, **kto sa pripojil k zoznamu** (nie k poolu)? Dizajn (C1 „Link shared (4 people)") aj DB (RLS `list_shares_select`
  pre vlastníka, udalosti `guest_joined`/`guest_left` ako `owner_safe`, overené) hovoria áno, texty „never see who joins" nie. (Áno: mená a počet pripojených k zoznamu; rezervácie a pooly nikdy; texty opraviť.)
- **Farba dlaždice ikony priania** (D3 ponúka 4 pastelové akcenty): vyžaduje ďalší stĺpec. (Nie: farba je pevne daná
  ikonou, jeden stĺpec `icon`.) D3 navyše ukazuje len jednu ikonu, nie mriežku na výber.
- **Priorita:** deck má 3 úrovne (Nice to have / High / Dream), D1 ukazuje 4 rôzne štítky („High", „Dream wish",
  „Medium", „Fun & hobby"). (3 úrovne; `priority` smallint: NULL alebo 0 = poteší, 1 = veľmi si prajem, 2 = vysnívaný;
  zoradenie zostupne, potom `created_at`.)
- **Ikony na kartách zoznamov** (C1: torta, mesiac): zoznam ikonu nemá. (Nie; neutrálna dlaždica.)
- **Pozdrav podľa času** („Good afternoon") vyžaduje časové pásmo. (Jednoduché „Hi, Elena".)
- **Prihlásený vs. nepripojený hosť na `/join/<token>/`:** B3 treba prekresliť podľa D1/E1 (bez fotiek).

**Čo stále chýba:**
- **Mobilné verzie** pre všetko okrem troch starých: domov, účet, feed, panel poolu, pozvánka, prihlásenie, úvodná, D2–D5a,
  G1. (Zadanie: obe šírky pre každú obrazovku.)
- **Stavy:** D1 prázdny zoznam, výzva na zdieľanie po 1–2 prianiach, dlhé názvy a veľa prianí; D2 bez odkazu / viac odkazov
  / zrušený odkaz, **QR kód**; D3 mriežka ikon a chyby polí; E1 stavy „voľné ale nemôžem rezervovať", „moja žiadosť
  čaká", „schválená", režim so schválením; E2 variant člena len na čítanie a mobilný spodný panel; E3 odchody
  (opustiť dar, opustiť zoznam, jediný člen, organizátor musí odovzdať); `Leave this list` s potvrdením; toasty a chyby
  polí; úvodná stránka a domov s poľom **„Paste link"** (je len v 404 a na úvodnej v jednom riadku); formulár zoznamu s
  **dátumom udalosti** pri vytváraní (je len v nastaveniach); D7 pozvánka e-mailom so zoznamom čakajúcich.
- **Obrazovky domov a „Shared with me":** C1 má vnútri záložky „My wishlists / Shared with me" aj navigácia hore má
  „Shared with me" — navrhnúť jednu cestu (`/shared/` ako samostatná trasa).

**Poznámka k deck-u:** použiteľný ako zdroj tónu a slovenčiny (~200 kľúčov), ale **zdrojom kľúčov ostáva implementácia**
(etapa 9). Vyradiť: `common.badge.owner_blind`, `settings.blindness.*` (falošný prepínač), `receive.confirm.point_notify`,
`activity.sidebar.*`, `activity.event.blind_note`, celé „Circles in motion/Circle harmony", „Family Circle" formulácie.
Tón „quiet/peaceful/surprise" je silný; zredukovať marketingové nálepky („Zero Spoilers Mode", „0 spoiler leaks",
„Strict owner-blindness" odznaky na každej obrazovke) — vlastníka majú upokojiť, nie nútiť ho mať stále na očiach, že
mu niečo skrývame. Odporúčanie: záruka jedenkrát na zozname vlastníka a jedenkrát pri zdieľaní, nie na každej stránke.

**Technické (platí ďalej z oddielu 14):** makety sú Tailwind CDN s Material konfiguráciou, nie daisyUI (okrem stránky
maskota); Google Fonts a Material Symbols sa nepoužijú (self-host Nunito, inline SVG ikony); fotky sa nepoužijú.

**Rework brief č. 2 pre design agenta (EN):** uložený v tomto súbore nižšie.

```text
# Rework brief #2 — Mochi design (second round)

Round 2 fixed most of the first brief on desktop. Keep the theme, mascot, shell, and the screens that are right (sign-in,
owner list, guest list, pool panel, edit wish, list settings, "I received it" confirm, error pages). Fix the following.
Product facts: NO payments / money / fixed group size / notifications / photos / categories / profile photo. A pool
tracks only each member's SHARE IN PERCENT. Reserving a wish creates the pool and makes the reserver its organizer.

A. NOT UPDATED AT ALL — redo to the round-2 standard (single shell, no photos, one language per mock, no switchers):
   1. Mobile guest list, mobile owner list, mobile "add wish" form (390px).
   2. B3 public invite page /join/<token>/ (states: signed out, signed in, owner opens own link, invalid/revoked, empty).
   3. B1 landing page. Remove: "Secretly reserved by ...", testimonial ("Mother of three"), "$35", WhatsApp, "Family
      Circle", stock photo, theme-name toggle, signed-in user in the header. Keep one clear CTA + the "Paste link" field.

B. LEAKS AND FALSE STATEMENTS:
   4. B5 link-preview card is public: it must NOT show wish items or any status ("Secret pool ready", "Available").
      Generic card only: list title + mascot + "Mochi". Remove the "Inspector Studio" frame, Nuxt/Next/Astro mentions.
   5. Guest outside a pool sees ONLY "Reserved". Never names or times (mobile guest list still shows "Rezervoval Marek K.").
   6. Remove every monetary or progress element from mobile: prices as "Est." only; no "75% funded", "3 of 4 shares",
      "1 share left", delivery notes.
   7. Fix statements: the owner DOES see the names (never shares or times) of contributors after "I received it" — change
      the home guarantee card ("no contributor names") and the mobile add form ("never find out who reserved it until the
      party day"). The owner DOES see who joined the list (names/count) — change "You will never see who joins".
      There are NO notifications: remove "Contributors will receive a quiet notification" and "pools will be peacefully
      notified". Deleting a list DELETES it (no "archive"). Delete-account text: pools where you are NOT the organizer
      continue; pools you organize must be handed over or dissolved first.

C. REMOVE PROTOTYPE/DEV ARTEFACTS: B2 state switcher; G1a/G1b/G1c top bar (System Overview/404/500/Offline/Empty Circle),
   "Master copy deck string token reference", "Why do 404 and Private states look identical?", "99.98% uptime",
   "Zero Data Loss · Background Recovery Active", "Incident Diagnostics", "System Reliability Status"; B4/B5 "Inspector
   Studio" frames, Spam Score/TLS/DMARC, footer links to non-existent pages (Help Center, Privacy Charter, Email
   Preferences); the fake "Strict Owner-Blindness" toggle in list settings; serif fallback font on G1b.
   Show the guarantee ONCE on the owner list and ONCE in the share panel, not on every screen. No "Zero spoilers" badges.

D. FEED (F1): remove "Circles in motion", "Circle harmony" chart, "3 Active" badge, "Family & Circle Updates" title,
   "members in circle", thank-you quotes, "spoiler leaks" widget. ADD the OWNER variant (only owner-safe events: a guest
   joined/left the list, a wish was added, a wish was received; NEVER anything about reservations or pools) and the
   first-run explanation. Keep: grouping by day, "You're all caught up", no unread counters, no red badges.

E. ACCOUNT (C3): keep name (editable), e-mail (read only), language, sign out, delete account (with confirm). Remove:
   "Verified Mochi Circle", "Active", "Participating Wishlists" card, photo with caption, "Zero ad trackers" card, price
   format preview card.

F. NEW SCOPE DECISIONS (apply everywhere):
   - Item icon: owner picks ONE icon per wish from a grid of ~24 icons (D3 must show the grid, not a single icon). No tile
     colour choice: the colour is fixed per icon. Cards/rows use that icon, never photos.
   - Priority: exactly 3 levels with ONE vocabulary (Nice to have / High priority / Dream wish) on D1, D3, E1 and mobile.
     Lists are ordered by priority.
   - Event date: optional date field on the CREATE-list form too (not only in settings); show it on the list header and on
     list cards. No countdowns, no reminders.
   - Share panel (D2) must show the QR code for each link, and these states: no link yet, one link, several links, a
     revoked link, revoke confirmation, "link copied" toast.
   - "Paste link" field on the landing page and on the signed-in home.
   - No per-list icon on list cards (lists have none): use a neutral tile or the mascot.
   - Greeting without time of day ("Hi, Elena").
   - One route for "Shared with me" (no duplicate tab inside "My lists" page).
   - No dark theme anywhere yet.

G. MISSING STATES AND SCREENS (mobile 390px AND desktop for each; one language per mock):
   Mobile for: home, shared-with-me, account, feed (guest + owner), pool panel (bottom sheet), invite, sign-in (+sent
   state), landing, share panel, edit wish, list settings, "I received it" confirm + celebration, 404, session expired, 500.
   States: owner list empty / after 1–2 wishes (share prompt) / long titles / many wishes; guest list: free, free but I
   cannot reserve, reserved by someone else (no names), I reserved (organizer), I am a member, my request is pending,
   approved, open vs approval-required; pool panel: read-only member variant, organizer variant, unassigned remainder,
   "share not set yet"; leave flows (leave pool as member, as sole member = item freed, organizer must hand over first,
   leave list); invite-by-e-mail with pending invites + revoke; field validation errors; toasts; confirmation dialogs
   (remove wish, revoke link, delete list, delete account); the "I received it" CELEBRATION modal (was in round 1, missing now).

H. COPY: extend the deck to every string on every screen (including errors, validation, toasts, dialogs, e-mail). Keep one
   key per string and identical placeholders in EN and SK. Remove the keys listed in the plan (owner_blind badge,
   settings.blindness.*, point_notify, activity.sidebar.*, blind_note, circles).
```
