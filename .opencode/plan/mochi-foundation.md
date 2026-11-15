# Mochi — plán: priviesť projekt do chodivého stavu

Stav k 2026-11-15. Pravidlá agenta: žiadny git commit ani push, žiadny kubectl apply.
Plán je v češtine/slovenčine kvôli používateľovi; kód a názvy súborov v angličtine.

## STAV IMPLEMENTÁCIE (2026-11-15)

Etapy 1–4 hotové a overené (`pnpm build`, `tsc`, `eslint`, `pnpm test.rls` = 34/34, `drizzle-kit check`, žiadny drift
schémy voči migráciám). Etapa 5 (kostra aplikácie: layout, OAuth, routy) zostáva.

Odchýlky od pôvodného plánu:
- `POSTGRES_USER` je samostatný superuser `mochi_admin`; migrácie bežia pod `mochi_owner` (nie superuser), aplikácia pod `app_user`.
- RLS: `ENABLE` namiesto `FORCE` (definer helpery vlastnené `mochi_owner` obchádzajú RLS práve vďaka výnimke vlastníka).
- `SET LOCAL ... = $1` nejde s parametrom -> `set_config('app.current_user_id', $1, true)` v `withUserContext`.
- Anonymný pohľad cez token nevracia rezervácie (vlastník by si mohol otvoriť vlastný odkaz bez prihlásenia).
- `app_user` nemá `UPDATE` na `users.plan`/`email`; `users_insert` povolí len `id = current_app_user_id()` a plán `free`.
- Pridané triggery: vlastník nemôže byť hosťom vlastného zoznamu; súčet percent v poole <= 100 (so zámkom poolu).
- `src/components/` je prázdny (príklad zmazal používateľ), preto `test.unit` beží s `--passWithNoTests`.

Otvorené: pozri AGENTS.md §8 a §9.

## Aktuálny stav (overené) — pôvodný stav pred implementáciou

Funguje: `eslint`, `vitest` (3 testy), client build, Fastify server build, zbuildovaný server vracia HTTP 200
(Qwik 2 rc.5, Fastify, Tailwind 4 + daisyUI 5.8).

Padá / chýba:

| # | Problém | Dopad |
|---|---|---|
| 1 | `drizzle.config.ts`: `url: process.env.DATABASE_URL` môže byť `undefined`, `dotenv` sa nenačíta | `tsc` zlyhá, `pnpm build` (`qwik build`) končí `Type check failed` |
| 2 | `postinstall: drizzle-kit generate` | každý `pnpm install` generuje migrácie |
| 3 | `drizzle/schema.ts` importuje `relations` z `drizzle-orm` (v 1.0 rc.5 neexistuje) | `drizzle-kit generate` padá |
| 4 | `out: ./drizzle`, ručné SQL v `drizzle/migrations/`, `meta/` prázdny | `0001`/`0002` Drizzle nepozná |
| 5 | Žiadna lokálna databáza | RLS sa nedá overiť |
| 6 | RLS návrh (rekurzie, diera v INSERT pre rezervácie, viditeľnosť poolov, pohľad `user_public_profiles`, token prístup, tok "received") | pozri AGENTS.md §8 |
| 7 | Duplicity: `drizzle/db/schema.sql` a RLS súbory sú aj v `claude-artifacts/` | riziko driftu |

## Etapa 1 — Build zelený (malé úpravy)

1. `drizzle.config.ts`: `import "dotenv/config"`, URL z `DATABASE_URL_MIGRATOR`, ošetriť `undefined`
   (explicitná chyba pri chýbajúcej premennej), `out: "./drizzle/migrations"`.
2. `package.json`: odstrániť `postinstall`; pridať skripty `db:up`, `db:down`, `db:reset`, `db:logs` (viď etapa 2).
3. Pridať `.env.example` (bez tajomstiev), overiť, že `.gitignore` ignoruje `.env`, ale nie `.env.example`.
4. Hotovo, keď: `pnpm build.types`, `pnpm lint`, `pnpm test.unit`, `pnpm build` prejdú.

## Etapa 2 — Databáza cez compose + podman

### Súbor `docker-compose.yml` (v koreni projektu)

Spúšťa sa cez `podman compose` (použije externého providera `/usr/local/bin/docker-compose` v5.5.0).
Bez `podman-compose`. Vlastnosti:

- **Služba `db`**: image s plným názvom `docker.io/library/postgres:18` (podman nemá predvolený registry).
  **Rozhodnuté: posledná verzia = PG 18** (overené 2026-11-15: 18.7 je `current`, podpora do 2030-11; tag 19 neexistuje).
  Pripnúť hlavnú verziu 18, nie `latest`, aby veľký skok verzie nerozbil dáta vo volume.
  PG 18 image: dátový adresár je `/var/lib/postgresql/18/docker`, preto pripojiť volume na
  `/var/lib/postgresql` (overiť pri prvom spustení).
- **Port**: `127.0.0.1:5432:5432` (len localhost). Pred spustením overené, že 5432 je voľný.
- **Volume**: pomenovaný `mochi-pgdata` (perzistencia); `db:reset` ho zmaže (`down -v`).
- **Healthcheck**: `pg_isready -U $POSTGRES_USER -d $POSTGRES_DB`; `podman compose up -d --wait` čaká na zdravie.
- **Init skripty**: `docker/postgres/init/` pripojené read-only s príznakom `:Z` (SELinux na Fedore, inak
  neprečíta). Bežia len pri prvom štarte prázdneho volume.
- **Tajomstvá z `.env`**, nie v compose súbore: `POSTGRES_PASSWORD`, `APP_USER_PASSWORD`. Žiadne reálne heslá v repozitári.

### Role a databázy (init skript `01-roles.sh`)

- `POSTGRES_USER=mochi_owner` — vlastník schémy a migrácií, **nie superuser** (nie je to `postgres`), aby neobchádzal RLS
  tam, kde to nemá. Použije ho `drizzle-kit migrate`.
- `app_user` — `LOGIN`, bez `SUPERUSER`/`BYPASSRLS`, heslo z `APP_USER_PASSWORD`. Použije ho aplikácia.
- Databázy: `mochi` (vývoj) a `mochi_test` (integračné testy RLS; testy ju môžu bezpečne resetovať).
- Dôsledok pre migráciu `0001`: odstrániť z nej `CREATE ROLE app_user ... PASSWORD 'CHANGE_ME...'`
  (rola vzniká v init skripte); zachovať len `GRANT`y a `ALTER DEFAULT PRIVILEGES` (spúšťané ako `mochi_owner`).
  `ALTER DEFAULT PRIVILEGES` musí byť `FOR ROLE mochi_owner`, inak neplatí pre tabuľky vytvorené migráciou.

### `.env.example`

```
POSTGRES_USER=mochi_owner
POSTGRES_PASSWORD=change-me
POSTGRES_DB=mochi
APP_USER_PASSWORD=change-me-too
DATABASE_URL=postgres://app_user:change-me-too@localhost:5432/mochi
DATABASE_URL_MIGRATOR=postgres://mochi_owner:change-me@localhost:5432/mochi
DATABASE_URL_TEST=postgres://mochi_owner:change-me@localhost:5432/mochi_test
```

### Skripty v `package.json`

- `db:up`: `podman compose up -d --wait`
- `db:down`: `podman compose down`
- `db:reset`: `podman compose down -v && podman compose up -d --wait`
- `db:logs`: `podman compose logs -f db`

### Overenie etapy 2

1. `podman compose config` (validácia súboru bez spustenia).
2. `pnpm db:up` → kontajner `healthy`; `podman exec` + `psql`: existujú role `mochi_owner`, `app_user`
   a obe databázy; `app_user` nemá `rolsuper` ani `rolbypassrls`.
3. Je to jediný krok, ktorý spúšťa kontajner. Príkazy `podman compose` sú v poriadku (pravidlo zakazuje len kubectl apply).

### Riziká

- `podman compose` cez docker-compose provider potrebuje rootless socket. `podman.socket` je teraz `inactive`;
  ak príkaz zlyhá, treba `systemctl --user enable --now podman.socket`.
- Image sa musí stiahnuť (zatiaľ nie je lokálne).
- SELinux: bez `:Z` na bind mountoch init skripty nebudú čitateľné.

## Etapa 3 — Drizzle schéma a migrácie

1. Presunúť vzťahy zo `schema.ts` do `drizzle/relations.ts` cez `defineRelations` (rieši aj AGENTS.md §8 bod 7;
   `reservations` ↔ `gift_pools` modelovať na strane s cudzím kľúčom).
2. Odstrániť zbytočný `idx_list_shares_token` (token je už `unique`).
3. Zmazať duplicitu `drizzle/db/schema.sql` (prvý draft; `schema.ts` je zdroj pravdy) a prázdny `meta/`.
   `claude-artifacts/` je už zmazaný používateľom, takže `drizzle/migrations/*.sql` sú teraz jediné kópie RLS návrhu.
4. `drizzle-kit generate --name=init`, potom `generate --custom --name=rls` a `--name=user_visibility`;
   obsah ručných SQL prenesený z `0001`/`0002` po opravách z etapy 4.
5. `pnpm drizzle:migrate` proti `mochi`; overiť, že schéma sedí (`drizzle-kit check`).

## Etapa 4 — Oprava RLS a testy owner-blindness

1. Rozbiť rekurzie (`gift_pools` ↔ `gift_contributions`/`join_requests`, `lists` ↔ `list_shares`)
   cez `SECURITY DEFINER` helpery (`is_list_member`, `is_list_owner`, `is_pool_member`) so `SET search_path`.
2. Viditeľnosť: každý prijatý nie-vlastník zoznamu vidí rezerváciu, pool a jeho `join_mode`; člen poolu vidí ostatných členov.
3. `reservations_insert`: vyžadovať prijatý `list_shares` s `can_reserve = true`.
4. `activity_events`: INSERT cesta (funkcia/politika), vlastník dostane len `owner_safe`.
5. `user_public_profiles`: `SECURITY DEFINER` funkcia alebo pohľad vlastnený rolou s `BYPASSRLS`
   (`FORCE RLS` inak zúži pohľad na jeden riadok).
6. Token prístup: úzka funkcia `list_by_share_token(token)` pre anonymov (len jeden zoznam, bez rezervácií).
7. Tok "received": `SECURITY DEFINER` funkcia, ktorá prepne rezerváciu na `fulfilled` a upratá pool bez úniku vlastníkovi.
8. Integračné testy (vitest proti `mochi_test`) pre 5 rolí: vlastník, hosť, člen poolu, nečlen, anonym.
   Vlastník nesmie dostať žiadny riadok rezervácií/poolov/príspevkov ani únik cez poradie, časové značky, počty a chyby.

## Etapa 5 — Kostra aplikácie (neskôr)

`src/lib/db` s `withUserContext`, layout s daisyUI, nahradenie placeholder stránky, potom OAuth, zoznamy, zdieľanie.

## Rozhodnuté používateľom

- PostgreSQL: posledná verzia (= 18, pripnutá hlavná verzia).
- `claude-artifacts/` zmazaný používateľom.
- `.agents/skills/daisyui/` ostáva v repozitári.

## Poznámky

- Plány tohto projektu patria do projektového `.opencode/plan/`. Plán bol zapísaný do `/home/milan/.opencode/plan/` kvôli obmedzeniu režimu plánovania; po prepnutí agenta ho
  skopírovať do projektového `.opencode/plan/`.
