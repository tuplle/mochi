import { component$ } from "@qwik.dev/core";
import { Link, routeLoader$, type DocumentHead } from "@qwik.dev/router";
import { sessionDays } from "~/lib/required-env";

/** Who runs this installation: a legal requirement, and different for everybody who deploys the app. */
export const useController = routeLoader$((ev) => {
  const name = ev.env.get("PRIVACY_CONTROLLER");
  const contact = ev.env.get("PRIVACY_CONTACT");
  return name && contact ? { name, contact } : null;
});

export const useSessionDays = routeLoader$((ev) => sessionDays(ev.env.get("SESSION_DAYS")));

// keep in step with what the code does: the schema, `erase_my_account()` and `exportAccount`
export default component$(() => {
  const controller = useController();
  const days = useSessionDays();

  return (
    <article class="card bg-base-100 shadow-bloom mx-auto w-full max-w-2xl">
      <div class="card-body gap-3">
        <h1 class="card-title text-2xl">Privacy</h1>
        <p>
          What Mochi keeps about you and why. There is no advertising, analytics or tracking, and nothing is sold to
          anybody.
        </p>

        <h2 class="pt-2 text-lg font-semibold">Who is responsible</h2>
        {controller.value ? (
          <p>
            {controller.value.name}, contact:{" "}
            {/^[^\s@/]+@[^\s@/]+$/.test(controller.value.contact) ? (
              <a class="link" href={`mailto:${controller.value.contact}`}>
                {controller.value.contact}
              </a>
            ) : (
              controller.value.contact
            )}
          </p>
        ) : (
          <p>Whoever runs this installation has not added its contact details yet.</p>
        )}

        <h2 class="pt-2 text-lg font-semibold">What is kept</h2>
        <ul class="list-disc space-y-1 pl-5">
          <li>
            Your account: e-mail address and display name. If you sign in with Google or GitHub, also your identifier
            there and the address of your profile picture.
          </li>
          <li>
            Your lists and gifts: what you put on your lists, who you share them with, the gifts you reserve or join,
            your share of them, and the activity entries and notices that come from this.
          </li>
          <li>
            Invitations: if somebody invites you by e-mail, your address is kept with that list until the list is
            deleted.
          </li>
          <li>Each signed-in device: its IP address and how its browser identifies itself.</li>
          <li>
            Passkeys, if you add one: a public key and identifier, the kind of device or password manager and when you
            added it. Your fingerprint, face or PIN never leaves your device.
          </li>
          <li>
            Sign-in links: If you ask for a sign-in link, your address is kept with that request. The link works for 10
            minutes.
          </li>
          <li>
            Server logs: the IP address and the page asked for, without the secret parts of invitation and sign-in
            links. IP and e-mail addresses are also counted for a short time to limit abuse.
          </li>
        </ul>

        <h2 class="pt-2 text-lg font-semibold">Why it is allowed</h2>
        <p>
          Your account, lists, gifts and sessions are needed to provide the service you ask for (GDPR Art. 6(1)(b)).
          Logs, rate limits and invitations to people without an account rest on the legitimate interest in keeping the
          service safe and letting people share their lists (Art. 6(1)(f)).
        </p>

        <h2 class="pt-2 text-lg font-semibold">Who sees it</h2>
        <ul class="list-disc space-y-1 pl-5">
          <li>
            Anyone who has a share link of your list can see the list, its wishes and your name without signing in. Pass
            it only to people you want to see them.
          </li>
          <li>
            People on a list see your display name, and those in a gift with you also see your share. The owner of a
            list never sees what was reserved; after marking a gift as received they see who gave it.
          </li>
          <li>There are no public profiles and no search.</li>
          <li>
            Companies that process data to run the service: the hosting provider of the app and its database, and
            Mailtrap, which delivers the e-mails.
          </li>
          <li>
            Google or GitHub only if you choose to sign in with them. They may process data outside the EU under their
            own terms.
          </li>
        </ul>

        <h2 class="pt-2 text-lg font-semibold">Cookies</h2>
        <p>
          Only what the site needs: one keeps you signed in, short-lived ones carry a sign-in with Google, GitHub or a
          passkey, one remembers for 30 minutes which list you asked to join, and one remembers for a year that you
          answered the question about your name. There are no tracking cookies.
        </p>

        <h2 class="pt-2 text-lg font-semibold">How long</h2>
        <ul class="list-disc space-y-1 pl-5">
          <li>
            A session ends after {days.value === 1 ? "a day" : `${days.value} days`} without use. Ended sessions are
            removed when somebody signs in later.
          </li>
          <li>Notices to you are hidden after 30 days and removed afterwards.</li>
          <li>Your account, lists and gifts are kept until you, or the owner of the list, delete them.</li>
          <li>How long server logs are kept depends on how this installation is run.</li>
          <li>
            Deleting your account removes your e-mail, name, picture, sessions, passkeys and your own lists. Gifts you
            share with others are handed over, and gifts already given show “Deleted user”.
          </li>
        </ul>

        <h2 class="pt-2 text-lg font-semibold">Your rights</h2>
        <p>
          You can download your data, change your name and delete your account on the{" "}
          <Link href="/account/" class="link">
            account page
          </Link>
          . You can also ask whoever is responsible for access, correction, erasure, restriction or to object, and you
          can complain to the data protection authority of your EU country.
        </p>

        <p class="text-neutral pt-2 text-sm">Last updated: 29 December 2026</p>
      </div>
    </article>
  );
});

export const head: DocumentHead = { title: "Privacy · Mochi" };
