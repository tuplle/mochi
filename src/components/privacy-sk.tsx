import { Link } from "@qwik.dev/router";
import { Contact, type PrivacyFacts } from "./privacy-en";

/** How long a session lasts, in the case "po" asks for. */
const after = (days: number) => (days === 1 ? "jednom dni" : `${days} dňoch`);

// the Slovak text of `privacy-en.tsx`, under the same headings
export function PrivacySk({ controller, days }: PrivacyFacts) {
  return (
    <>
      <h1 class="card-title text-2xl">Súkromie</h1>
      <p>Čo o tebe Mochi uchováva a prečo. Nie je tu reklama, analytika ani sledovanie a nič sa nikomu nepredáva.</p>

      <h2 class="pt-2 text-lg font-bold">Kto za to zodpovedá</h2>
      {controller ? (
        <p>
          {controller.name}, kontakt: <Contact contact={controller.contact} />
        </p>
      ) : (
        <p>Kontaktné údaje prevádzkovateľa tejto inštalácie zatiaľ chýbajú.</p>
      )}

      <h2 class="pt-2 text-lg font-bold">Čo sa uchováva</h2>
      <ul class="list-disc space-y-1 pl-5">
        <li>
          Tvoj účet: e-mailová adresa a zobrazované meno, naposledy použitý jazyk a či je to tvoja vlastná voľba, a či
          je otázka na meno už vybavená. Ak sa prihlasuješ cez Google alebo GitHub, aj tvoj tamojší identifikátor a
          adresa profilového obrázka.
        </li>
        <li>
          Tvoje zoznamy a darčeky: čo do zoznamov pridáš, s kým ich zdieľaš, darčeky, ktoré rezervuješ alebo na ktoré sa
          skladáš, tvoj podiel na nich a záznamy v novinkách a oznámenia, ktoré z toho vznikajú.
        </li>
        <li>Pozvánky: ak ťa niekto pozve e-mailom, tvoja adresa ostáva pri danom zozname, kým sa zoznam nezmaže.</li>
        <li>Každé prihlásené zariadenie: jeho IP adresa a to, ako sa predstavuje jeho prehliadač.</li>
        <li>
          Prístupové kľúče, ak si nejaký pridáš: verejný kľúč a identifikátor, druh zariadenia alebo správcu hesiel a
          čas pridania. Odtlačok prsta, tvár ani PIN tvoje zariadenie neopúšťajú.
        </li>
        <li>
          Prihlasovacie odkazy: ak si vyžiadaš prihlasovací odkaz, tvoja adresa ostáva pri tejto žiadosti. Odkaz platí
          10 minút.
        </li>
        <li>
          Záznamy servera: IP adresa a požadovaná stránka bez tajných častí pozývacích a prihlasovacích odkazov. IP a
          e-mailové adresy sa navyše krátko počítajú, aby sa obmedzilo zneužívanie.
        </li>
      </ul>

      <h2 class="pt-2 text-lg font-bold">Prečo je to dovolené</h2>
      <p>
        Účet, zoznamy, darčeky a relácie sú potrebné na poskytnutie služby, o ktorú žiadaš (čl. 6 ods. 1 písm. b) GDPR).
        Záznamy servera, obmedzenia počtu požiadaviek a pozvánky ľuďom bez účtu sa opierajú o oprávnený záujem udržať
        službu bezpečnú a umožniť ľuďom zdieľať zoznamy (čl. 6 ods. 1 písm. f)).
      </p>

      <h2 class="pt-2 text-lg font-bold">Kto to vidí</h2>
      <ul class="list-disc space-y-1 pl-5">
        <li>
          Každý, kto má odkaz na zdieľanie tvojho zoznamu, vidí bez prihlásenia názov, popis a dátum zoznamu, počet
          prianí a tvoje meno. Po prihlásení sa môže do zoznamu pridať a uvidí aj priania. Posielaj ho len tým, ktorí
          ich majú vidieť.
        </li>
        <li>
          Ľudia v zozname vidia tvoje zobrazované meno a tí, s ktorými sa skladáš na darček, aj tvoj podiel. Autor
          zoznamu nikdy nevidí, čo je rezervované; po označení darčeka ako prijatého vidí, od koho je.
        </li>
        <li>Nie sú tu verejné profily ani vyhľadávanie.</li>
        <li>
          Firmy, ktoré spracúvajú údaje, aby služba bežala: poskytovateľ hostingu aplikácie a databázy a Mailtrap, ktorý
          doručuje e-maily.
        </li>
        <li>
          Google alebo GitHub len vtedy, ak sa cez ne prihlásiš. Údaje môžu spracúvať aj mimo EÚ podľa vlastných
          podmienok.
        </li>
      </ul>

      <h2 class="pt-2 text-lg font-bold">Cookies</h2>
      <p>
        Len to, čo stránka potrebuje: jedna drží tvoje prihlásenie, krátkodobé sprevádzajú prihlásenie cez Google,
        GitHub alebo prístupový kľúč, jedna si 30 minút pamätá, do ktorého zoznamu sa chceš pridať, a jedna si rok
        pamätá jazyk, ktorý si vyberieš. Sledovacie cookies tu nie sú.
      </p>

      <h2 class="pt-2 text-lg font-bold">Ako dlho</h2>
      <ul class="list-disc space-y-1 pl-5">
        <li>Relácia sa končí po {after(days)} bez používania. Skončené relácie sa odstránia pri ďalšom prihlásení.</li>
        <li>Oznámenia pre teba sa po 30 dňoch skryjú a potom odstránia.</li>
        <li>Účet, zoznamy a darčeky sa uchovávajú, kým ich nezmažeš ty alebo autor zoznamu.</li>
        <li>Ako dlho sa uchovávajú záznamy servera, závisí od prevádzky tejto inštalácie.</li>
        <li>
          Zmazaním účtu sa odstránia tvoj e-mail, meno, obrázok, jazyk, relácie, prístupové kľúče a tvoje vlastné
          zoznamy. Spoločné darčeky prevezme niekto iný a pri už darovaných stojí „Zmazaný účet“.
        </li>
      </ul>

      <h2 class="pt-2 text-lg font-bold">Tvoje práva</h2>
      <p>
        Údaje si môžeš stiahnuť, meno zmeniť a účet zmazať na{" "}
        <Link href="/account/" class="link">
          stránke účtu
        </Link>
        . Prevádzkovateľa môžeš požiadať aj o prístup, opravu, vymazanie či obmedzenie spracúvania, môžeš proti
        spracúvaniu namietať a sťažnosť podať úradu na ochranu osobných údajov vo svojej krajine EÚ.
      </p>

      <p class="text-neutral pt-2 text-sm">Naposledy upravené: 1. januára 2027</p>
    </>
  );
}
