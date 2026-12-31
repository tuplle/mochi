import { component$ } from "@qwik.dev/core";
import { routeLoader$, type DocumentHead } from "@qwik.dev/router";
import { PrivacyEn } from "~/components/privacy-en";
import { PrivacySk } from "~/components/privacy-sk";
import { currentLocale, m } from "~/lib/i18n/m";
import { sessionDays } from "~/lib/required-env";

/** Who runs this installation: a legal requirement, and different for everybody who deploys the app. */
export const useController = routeLoader$((ev) => {
  const name = ev.env.get("PRIVACY_CONTROLLER");
  const contact = ev.env.get("PRIVACY_CONTACT");
  return name && contact ? { name, contact } : null;
});

export const useSessionDays = routeLoader$((ev) => sessionDays(ev.env.get("SESSION_DAYS")));

export default component$(() => {
  const controller = useController();
  const days = useSessionDays();
  // two whole texts, not messages: a legal text is checked as it reads
  const Text = currentLocale() === "sk" ? PrivacySk : PrivacyEn;

  return (
    <article class="card bg-base-100 shadow-bloom mx-auto w-full max-w-2xl">
      <div class="card-body gap-3">{Text({ controller: controller.value, days: days.value })}</div>
    </article>
  );
});

export const head: DocumentHead = () => ({ title: m.privacy_meta() });
