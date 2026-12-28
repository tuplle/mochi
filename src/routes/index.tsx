import { component$ } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$, type DocumentHead } from "@qwik.dev/router";
import { EditDialog } from "~/components/edit-dialog";
import { EventDateField } from "~/components/event-date";
import { ListCard } from "~/components/list-card";
import { Mascot } from "~/components/mascot";
import { NameForm } from "~/components/name-form";
import { OpenLink } from "~/components/open-link";
import { SurprisePreview } from "~/components/surprise-preview";
import { Toast } from "~/components/toast";
import { displayNameFromEmail } from "~/lib/auth";
import { runCommand } from "~/lib/commands";
import { getDb } from "~/lib/db/server";
import { closeNameCard, currentSession, currentUserId, nameCardClosed } from "~/lib/session";
import { listMyLists } from "~/lib/services/wishlist";
import { socialMeta } from "~/lib/social";
import { useOpenLink, useRename, useViewer } from "./layout";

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
  const viewer = useViewer();

  if (!lists.value) {
    return (
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <div class="card bg-base-100 shadow-bloom">
          <div class="card-body items-center py-10 text-center">
            <Mascot pose="happy" class="w-40" />
            <h1 class="text-4xl font-extrabold">Wishlists without spoilers</h1>
            <p class="max-w-md py-4">
              Write down what you wish for and share the list with family and friends. They reserve gifts and split the
              cost, and you never see what has been taken.
            </p>
            <Link href="/login/" class="btn btn-primary">
              Get started
            </Link>
            <div class="w-full max-w-md pt-6">
              <OpenLink open={openLink} />
            </div>
          </div>
        </div>

        <SurprisePreview />

        <section class="flex flex-col gap-3">
          <h2 class="text-lg font-bold">How it works</h2>
          <ol class="grid gap-4 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} class="card bg-base-100 shadow-bloom">
                <div class="card-body gap-2">
                  {/* the list already numbers the steps for a screen reader */}
                  <span class="badge badge-soft badge-primary badge-lg" aria-hidden="true">
                    {i + 1}
                  </span>
                  <h3 class="font-bold">{step.title}</h3>
                  <p class="text-neutral">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section class="card bg-base-100 shadow-bloom">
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
  const shared = lists.value.length - owned.length;

  const titleField = (
    <label class="input w-full sm:col-span-2">
      <span class="label">Title</span>
      <input type="text" name="title" required maxLength={120} placeholder="Birthday 2027" />
    </label>
  );

  return (
    <div class="flex flex-col gap-6">
      {nameCard.value !== null && (
        <div class={["card bg-base-100 shadow-bloom w-full max-w-xl", owned.length === 0 && "mx-auto"]}>
          <div class="card-body gap-3">
            <h2 class="card-title">How should we call you?</h2>
            <p class="text-neutral">People on your lists see this name.</p>
            <NameForm rename={rename} value={nameCard.value} />
            <Form action={closeCard}>
              <button class="btn btn-ghost">Not now</button>
            </Form>
          </div>
        </div>
      )}
      <Toast command={rename} />
      {owned.length === 0 ? (
        <div class="card bg-base-100 shadow-bloom mx-auto w-full max-w-xl">
          <div class="card-body gap-3">
            <Mascot pose="happy" class="mx-auto w-32" />
            <h1 class="card-title text-2xl">Create your first list</h1>
            <p class="text-neutral">
              Give it a name, add what you wish for, then share the link with the people who should see it.
            </p>
            <Form action={create} class="flex flex-col gap-3">
              {titleField}
              <EventDateField />
              <button class="btn btn-primary">Create list</button>
              {create.value && !create.value.ok && (
                <div role="alert" class="alert alert-error">
                  <span>{create.value.message}</span>
                </div>
              )}
            </Form>
            {shared > 0 && (
              <Link href="/shared/" class="btn btn-soft btn-primary">
                {`Lists shared with you (${shared})`}
              </Link>
            )}
          </div>
        </div>
      ) : (
        <>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h1 class="min-w-0 text-2xl font-bold wrap-anywhere">{`Hi, ${viewer.value?.name ?? ""}`}</h1>
            <EditDialog
              command={create}
              cmd="createList"
              label="New list"
              title="New list"
              buttonClass="btn btn-primary"
              submitLabel="Create list"
              keepOpenOnError
            >
              {titleField}
              <EventDateField />
            </EditDialog>
          </div>
          <section class="flex flex-col gap-3">
            <h2 class="text-lg font-bold">My lists</h2>
            <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {owned.map((list) => (
                <li key={list.id} class="min-w-0">
                  <ListCard list={list} />
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <div class={["w-full max-w-xl", owned.length === 0 && "self-center"]}>
        <OpenLink open={openLink} />
      </div>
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
