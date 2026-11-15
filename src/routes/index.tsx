import { component$ } from "@qwik.dev/core";
import { Form, Link, routeAction$, routeLoader$, type DocumentHead } from "@qwik.dev/router";
import { runCommand } from "~/lib/commands";
import { getDb } from "~/lib/db/server";
import { currentUserId } from "~/lib/session";
import { listMyLists } from "~/lib/services/wishlist";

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

export default component$(() => {
  const lists = useMyLists();
  const create = useCreateList();

  if (!lists.value) {
    return (
      <div class="hero rounded-box bg-base-100 py-16 shadow-sm">
        <div class="hero-content text-center">
          <div class="max-w-md">
            <h1 class="text-4xl font-bold">Wishlists without spoilers</h1>
            <p class="py-6">
              Share a list with your family. They can reserve gifts and split the cost, and you never see what has been taken.
            </p>
            <Link href="/login/" class="btn btn-primary">
              Get started
            </Link>
          </div>
        </div>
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
      {lists.value.length === 0 ? (
        <div class="card bg-base-100 shadow-sm">
          <div class="card-body gap-3">
            <h1 class="card-title text-2xl">Create your first list</h1>
            <p class="opacity-70">Give it a name, add what you wish for, then share the link with the people who should see it.</p>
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
            <details class="collapse collapse-arrow bg-base-100 shadow-sm">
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
    </div>
  );
});

export const head: DocumentHead = {
  title: "Mochi",
  meta: [{ name: "description", content: "Wishlists without spoilers." }],
};
