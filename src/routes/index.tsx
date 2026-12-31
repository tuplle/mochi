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
import { markNameCardClosed } from "~/lib/services/account";
import { currentSession, currentUserId } from "~/lib/session";
import { listMyLists } from "~/lib/services/wishlist";
import { socialMeta } from "~/lib/social";
import { useOpenLink, useRename } from "./layout";
import { m } from "~/lib/i18n/m";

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
  const user = currentSession(ev)?.user;
  if (!user) return null;
  // compared here: the e-mail address never reaches the page
  if (user.name !== displayNameFromEmail(user.email)) return null;
  return user.nameCardClosed ? null : user.name;
});

export const useCloseNameCard = routeAction$(async (_, ev) => {
  const user = currentSession(ev)?.user;
  if (!user) return;
  await markNameCardClosed(getDb(ev.env), user.id);
  // the loaders run again in this request: without this they would still show the card
  user.nameCardClosed = true;
});

const steps = () => [
  { title: m.step_make_title(), text: m.step_make_text() },
  { title: m.step_share_title(), text: m.step_share_text() },
  { title: m.step_surprise_title(), text: m.step_surprise_text() },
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
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <div class="card bg-base-100 shadow-bloom">
          <div class="card-body items-center py-10 text-center">
            <Mascot pose="happy" class="w-40" />
            <h1 class="text-4xl font-extrabold">{m.landing_title()}</h1>
            <p class="max-w-md py-4">{m.landing_intro()}</p>
            <Link href="/login/" class="btn btn-primary">
              {m.landing_start()}
            </Link>
            <div class="w-full max-w-md pt-6">
              <OpenLink open={openLink} />
            </div>
          </div>
        </div>

        <SurprisePreview />

        <section class="flex flex-col gap-3">
          <h2 class="text-lg font-bold">{m.landing_how()}</h2>
          <ol class="grid gap-4 sm:grid-cols-3">
            {steps().map((step, i) => (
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
            <h2 class="card-title">{m.landing_good()}</h2>
            <ul class="list-disc pl-5">
              <li>{m.good_free()}</li>
              <li>{m.good_password()}</li>
              <li>{m.good_money()}</li>
              <li>{m.good_profiles()}</li>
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
      <span class="label">{m.field_title()}</span>
      <input type="text" name="title" required maxLength={120} placeholder={m.field_title_example()} />
    </label>
  );

  return (
    <div class="flex flex-col gap-6">
      {nameCard.value !== null && (
        <div class={["card bg-base-100 shadow-bloom w-full max-w-xl", owned.length === 0 && "mx-auto"]}>
          <div class="card-body gap-3">
            <h2 class="card-title">{m.home_name_title()}</h2>
            <p class="text-neutral">{m.home_name_text()}</p>
            <NameForm rename={rename} value={nameCard.value} />
            <Form action={closeCard}>
              <button class="btn btn-ghost -ml-4">{m.home_name_later()}</button>
            </Form>
          </div>
        </div>
      )}
      <Toast command={rename} />
      {owned.length === 0 ? (
        <div class="card bg-base-100 shadow-bloom mx-auto w-full max-w-xl">
          <div class="card-body gap-3">
            <Mascot pose="happy" class="mx-auto w-32" />
            <h1 class="card-title text-2xl">{m.home_first_title()}</h1>
            <p class="text-neutral">{m.home_first_text()}</p>
            <Form action={create} class="flex flex-col gap-3">
              {titleField}
              <EventDateField />
              <button class="btn btn-primary">{m.home_create()}</button>
              {create.value && !create.value.ok && (
                <div role="alert" class="alert alert-error">
                  <span>{create.value.message}</span>
                </div>
              )}
            </Form>
            {shared > 0 && (
              <Link href="/shared/" class="btn btn-soft btn-primary">
                {m.home_shared_link({ count: shared })}
              </Link>
            )}
          </div>
        </div>
      ) : (
        <>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h1 class="text-2xl font-bold">{m.nav_my_lists()}</h1>
            <EditDialog
              command={create}
              cmd="createList"
              label={m.home_new_list()}
              title={m.home_new_list()}
              buttonClass="btn btn-primary"
              submitLabel={m.home_create()}
              keepOpenOnError
            >
              {titleField}
              <EventDateField />
            </EditDialog>
          </div>
          <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {owned.map((list) => (
              <li key={list.id} class="min-w-0">
                <ListCard list={list} />
              </li>
            ))}
          </ul>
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
  meta: socialMeta(url.origin, m.meta_home_title(), m.meta_home_description()),
});
