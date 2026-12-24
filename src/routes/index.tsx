import { component$ } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$, type DocumentHead } from "@qwik.dev/router";
import { EventDateField } from "~/components/event-date";
import { NameForm } from "~/components/name-form";
import { OpenLink } from "~/components/open-link";
import { Toast } from "~/components/toast";
import { displayNameFromEmail } from "~/lib/auth";
import { runCommand } from "~/lib/commands";
import { getDb } from "~/lib/db/server";
import { closeNameCard, currentSession, currentUserId, nameCardClosed } from "~/lib/session";
import { invitePath } from "~/lib/redirect";
import { listMyLists } from "~/lib/services/wishlist";
import { socialMeta } from "~/lib/social";
import { useRename } from "./layout";

export const useMyLists = routeLoader$(async (ev) => {
  const userId = currentUserId(ev);
  if (!userId) return null;
  return listMyLists(getDb(ev.env), userId);
});

export const useCreateList = routeAction$(async (data, ev) => {
  const userId = currentUserId(ev);
  if (!userId) throw ev.redirect(302, "/login/");
  const result = await runCommand(getDb(ev.env), userId, { ...data, cmd: "createList" });
  if (result.ok && result.redirectTo) throw ev.redirect(302, result.redirectTo);
  return result;
});

/** Only finds the way to the invitation page, which has the rate limit; the token is not looked up here. */
export const useOpenLink = routeAction$((data, ev) => {
  const path = invitePath(data.link, ev.url.origin);
  if (path) throw ev.redirect(302, path);
  return ev.fail(400, {});
});

/** The name to suggest changing while it is still the one made up from the e-mail address, else `null`. */
export const useNameCard = routeLoader$((ev) => {
  const session = currentSession(ev);
  // compared here: the e-mail address never reaches the page
  if (!session || session.user.name !== displayNameFromEmail(session.user.email)) return null;
  return nameCardClosed(ev, session.user.id) ? null : session.user.name;
});

export const useCloseNameCard = routeAction$((_, ev) => {
  const userId = currentUserId(ev);
  if (userId) closeNameCard(ev, userId);
});

const STEPS = [
  { title: "Make a list", text: "Add your wishes with a link, a price and a note." },
  { title: "Share it", text: "Send a link. Anyone can look without signing in." },
  {
    title: "Keep the surprise",
    text: "Others reserve a gift or split it. You learn who gave it only once you have it.",
  },
];

export default component$(() => {
  const lists = useMyLists();
  const create = useCreateList();
  const nameCard = useNameCard();
  const closeCard = useCloseNameCard();
  const rename = useRename();
  const openLink = useOpenLink();

  if (!lists.value) {
    return (
      <div class="flex flex-col gap-4">
        <div class="hero rounded-box bg-base-100 py-10 shadow-sm">
          <div class="hero-content text-center">
            <div class="max-w-md">
              <h1 class="text-4xl font-bold">Welcome to Mochi</h1>
              <p class="text-primary pt-2 text-xl font-bold">Wishlists without spoilers</p>
              <p class="py-6">
                Write down what you wish for and share the list with family and friends. They reserve gifts and split
                the cost, and you never see what has been taken.
              </p>
              <Link href="/login/" class="btn btn-primary">
                Get started
              </Link>
              <div class="pt-8">
                <OpenLink open={openLink} />
              </div>
            </div>
          </div>
        </div>

        <section class="card bg-base-100 shadow-sm">
          <div class="card-body gap-4">
            <h2 class="card-title">How it works</h2>
            <ol class="grid gap-4 sm:grid-cols-3">
              {STEPS.map((step, i) => (
                <li key={step.title}>
                  {/* the list already numbers the steps for a screen reader */}
                  <span class="badge badge-soft badge-primary badge-lg" aria-hidden="true">
                    {i + 1}
                  </span>
                  <h3 class="pt-2 font-semibold">{step.title}</h3>
                  <p class="opacity-70">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section class="card bg-base-100 shadow-sm">
          <div class="card-body gap-3">
            <h2 class="card-title">Good to know</h2>
            <ul class="list-disc pl-5">
              <li>Free to use</li>
              <li>No password needed: we e-mail you a sign-in link</li>
              <li>Mochi never handles money, it only keeps track of who chips in</li>
              <li>No public profiles or search: people reach your list only through your link or invitation</li>
            </ul>
          </div>
        </section>
      </div>
    );
  }

  const owned = lists.value.filter((l) => l.isOwner);
  const shared = lists.value.filter((l) => !l.isOwner);

  const createForm = (
    <Form action={create} class="flex flex-col gap-3">
      <label class="input w-full">
        <span class="label">Title</span>
        <input type="text" name="title" required maxLength={120} placeholder="Birthday 2027" />
      </label>
      <EventDateField />
      <button class="btn btn-primary">Create list</button>
      {create.value && !create.value.ok && (
        <div role="alert" class="alert alert-error">
          <span>{create.value.message}</span>
        </div>
      )}
    </Form>
  );

  return (
    <div class="flex flex-col gap-6">
      {nameCard.value !== null && (
        <div class="card bg-base-100 shadow-sm">
          <div class="card-body gap-3">
            <h2 class="card-title">How should we call you?</h2>
            <p class="text-sm opacity-70">People on your lists see this name.</p>
            <NameForm rename={rename} value={nameCard.value} />
            <Form action={closeCard}>
              <button class="btn btn-ghost btn-sm">Not now</button>
            </Form>
          </div>
        </div>
      )}
      <Toast command={rename} />
      {lists.value.length === 0 ? (
        <div class="card bg-base-100 shadow-sm">
          <div class="card-body gap-3">
            <h1 class="card-title text-2xl">Create your first list</h1>
            <p class="opacity-70">
              Give it a name, add what you wish for, then share the link with the people who should see it.
            </p>
            {createForm}
          </div>
        </div>
      ) : (
        <>
          <section class="flex flex-col gap-3">
            <h2 class="text-lg font-semibold">My lists</h2>
            {owned.length === 0 && <p class="opacity-70">You do not have a list of your own yet.</p>}
            <ul class="list rounded-box bg-base-100 shadow-sm">
              {owned.map((l) => (
                <li key={l.id} class="list-row items-center">
                  <div>
                    <div class="font-medium">{l.title}</div>
                    {l.description && <div class="text-sm opacity-70">{l.description}</div>}
                  </div>
                  <Link href={`/lists/${l.id}/`} class="btn btn-sm">
                    Open
                  </Link>
                </li>
              ))}
            </ul>
            <details class="collapse-arrow bg-base-100 collapse shadow-sm">
              <summary class="collapse-title font-medium">New list</summary>
              <div class="collapse-content">{createForm}</div>
            </details>
          </section>

          {shared.length > 0 && (
            <section class="flex flex-col gap-3">
              <h2 class="text-lg font-semibold">Shared with me</h2>
              <ul class="list rounded-box bg-base-100 shadow-sm">
                {shared.map((l) => (
                  <li key={l.id} class="list-row items-center">
                    <div class="font-medium">{l.title}</div>
                    <Link href={`/lists/${l.id}/`} class="btn btn-sm">
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <OpenLink open={openLink} />
    </div>
  );
});

export const head: DocumentHead = ({ url }) => ({
  title: "Mochi",
  meta: socialMeta(
    url.origin,
    "Mochi: wishlists without spoilers",
    "Share a wishlist with your family. They reserve gifts and split the cost, and you never see what is taken.",
  ),
});
