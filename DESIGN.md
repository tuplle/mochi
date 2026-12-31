---
name: Mochi
colors:
  base-100: "#ffffff"
  base-200: "#fef7ff"
  base-300: "#e9def5"
  base-content: "#1f1929"
  primary: "#6647b5"
  primary-content: "#ffffff"
  secondary: "#fdbce2"
  secondary-content: "#7a4768"
  accent: "#b7efd3"
  accent-content: "#19503b"
  neutral: "#494552"
  neutral-content: "#ffffff"
  info: "#e9ddff"
  info-content: "#512f9e"
  success: "#b7efd3"
  success-content: "#19503b"
  warning: "#ffe0a3"
  warning-content: "#4d3800"
  error: "#ba1a1a"
  error-content: "#ffffff"
  mascot-ink: "#2f2340"
  mascot-line: "#cbb8f2"
  mascot-shine: "#f5eaff"
  mascot-blush: "#f4a0c8"
  mascot-confetti: "#4a7f68"
typography:
  hero:
    fontFamily: Nunito Sans Variable
    fontSize: 36px
    fontWeight: 800
    lineHeight: 40px
  page-title:
    fontFamily: Nunito Sans Variable
    fontSize: 24px
    fontWeight: 700
    lineHeight: 32px
  celebration-title:
    fontFamily: Nunito Sans Variable
    fontSize: 20px
    fontWeight: 700
    lineHeight: 28px
  section-title:
    fontFamily: Nunito Sans Variable
    fontSize: 18px
    fontWeight: 700
    lineHeight: 28px
  wish-name:
    fontFamily: Nunito Sans Variable
    fontSize: 16px
    fontWeight: 700
    lineHeight: 24px
  body:
    fontFamily: Nunito Sans Variable
    fontSize: 16px
    fontWeight: 500
    lineHeight: 24px
  meta:
    fontFamily: Nunito Sans Variable
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
  button:
    fontFamily: Nunito Sans Variable
    fontSize: 14px
    fontWeight: 600
    lineHeight: 21px
rounded:
  selector: 2rem
  field: 2rem
  box: 1.5rem
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-content}"
    typography: "{typography.button}"
    rounded: "{rounded.field}"
    height: 48px
    padding: 0 16px
  button-destructive-confirm:
    backgroundColor: "{colors.error}"
    textColor: "{colors.error-content}"
    typography: "{typography.button}"
    rounded: "{rounded.field}"
    height: 48px
    padding: 0 16px
  input:
    backgroundColor: "{colors.base-100}"
    textColor: "{colors.base-content}"
    typography: "{typography.body}"
    rounded: "{rounded.field}"
    height: 48px
    padding: 0 12px
  textarea:
    backgroundColor: "{colors.base-100}"
    textColor: "{colors.base-content}"
    typography: "{typography.body}"
    rounded: "{rounded.box}"
    padding: 8px 12px
  card:
    backgroundColor: "{colors.base-100}"
    textColor: "{colors.base-content}"
    rounded: "{rounded.box}"
    padding: 24px
  badge:
    typography: "{typography.meta}"
    rounded: "{rounded.selector}"
    height: 24px
---

# Mochi design system

This document describes the design that Mochi has today. It's the basis for every new screen,
component, and e-mail. The code is the source of truth: when a change to the design lands, update
this document in the same change.

| What                            | Where                                  |
| ------------------------------- | -------------------------------------- |
| Theme, shadow, font, type fixes | `src/global.css`                       |
| Components                      | `src/components/`                      |
| Pages and page shell            | `src/routes/` (`layout.tsx`)           |
| Mascot                          | `src/components/mascot.tsx`            |
| Wish icons                      | `src/lib/wish-icons.ts`                |
| E-mail layout                   | `src/lib/mail-html.ts`                 |
| Logo, touch icon, link preview  | `public/favicon.svg` and the PNG files |

## Overview

Mochi shares wishlists with family and friends without spoiling the surprise. The design is soft and
calm: white cards on a very light lavender canvas, pill-shaped controls, one violet accent for the
main action, and a small mochi mascot that carries the feeling where words would be too much.

- **Simple:** few concepts, and one main action in a card or dialog.
- **Warm:** rounded shapes, a tinted shadow, friendly short texts.
- **Quiet:** no badges that count, no urgency, no decoration that moves on its own.
- **Honest to the surprise:** nothing on an owner's screen can hint at what others do.

The UI is built from ready-made [daisyUI](https://daisyui.com) components and Tailwind CSS
utilities. Write custom CSS only when neither can do it.

## Colors

Mochi has one theme, `mochi`, and it's light only. Markup uses semantic colour names (`bg-base-100`,
`text-primary`), never hex values. Hex values appear only in the theme, in SVG art, in e-mails, and in the `theme-color` meta tag
(`src/root.tsx`).

| Token       | Value     | Text on it | Used for                                                                        |
| ----------- | --------- | ---------- | ------------------------------------------------------------------------------- |
| `base-100`  | `#ffffff` | `#1f1929`  | Cards, navbar, dialogs, fields                                                  |
| `base-200`  | `#fef7ff` | `#1f1929`  | Page canvas, panel nested in a card, card hover                                 |
| `base-300`  | `#e9def5` | `#1f1929`  | Dividers, neutral icon tiles                                                    |
| `primary`   | `#6647b5` | `#ffffff`  | The main action, soft buttons, selected choice                                  |
| `secondary` | `#fdbce2` | `#7a4768`  | The "No peeking!" banner, wish icon tiles, mascot                               |
| `accent`    | `#b7efd3` | `#19503b`  | Wish icon tiles                                                                 |
| `neutral`   | `#494552` | `#ffffff`  | Secondary text (`text-neutral`), the **Reserved** badge, the chosen icon's ring |
| `info`      | `#e9ddff` | `#512f9e`  | Current menu item, member initials, wish icon tiles, new activity               |
| `success`   | `#b7efd3` | `#19503b`  | Result of a command that worked                                                 |
| `warning`   | `#ffe0a3` | `#4d3800`  | Something to do first (old sign-in link, sign in again)                         |
| `error`     | `#ba1a1a` | `#ffffff`  | Refusals, destructive actions                                                   |

The default text colour is `base-content` (`#1f1929`). The browser's theme colour is the canvas,
`#fef7ff`.

### Contrast

These are the measured ratios of the pairs in use. Text needs at least 4.5:1, and the outline of a
control at least 3:1.

| Pair                                  | Ratio  |
| ------------------------------------- | ------ |
| `base-content` on `base-100`          | 17.1:1 |
| `neutral` on `base-100`               | 9.3:1  |
| `neutral` on `base-200`               | 8.9:1  |
| `primary` on `base-100`               | 6.7:1  |
| `primary-content` on `primary`        | 6.7:1  |
| `secondary-content` on `secondary`    | 4.6:1  |
| `accent-content` on `accent`          | 7.2:1  |
| `info-content` on `info`              | 7.2:1  |
| `warning-content` on `warning`        | 8.7:1  |
| `error` on `base-100`                 | 6.5:1  |
| Label inside a field                  | 4.5:1  |
| Field outline (50% of `base-content`) | 3.3:1  |
| Placeholder text                      | 3.3:1  |

Placeholder text is below 4.5:1, so never put information only there that the user needs after
starting to type.

## Typography

Mochi uses one family, **Nunito Sans**, in its variable version, served by the app itself
(`@fontsource-variable/nunito-sans`). The fallback is the system sans-serif.

| Role              | Size and weight | Classes                                                                   |
| ----------------- | --------------- | ------------------------------------------------------------------------- |
| Hero              | 36px / 800      | `text-4xl font-extrabold` (signed-out home page only)                     |
| Page title        | 24px / 700      | `text-2xl font-bold`, one `h1` on a page (see `EmptyState` for its pages) |
| Wordmark          | 20px / 800      | `text-xl font-extrabold`                                                  |
| Celebration title | 20px / 700      | `text-xl font-bold`                                                       |
| Section title     | 18px / 700      | `text-lg font-bold` or `card-title`                                       |
| Wish name         | 16px / 700      | `font-bold`                                                               |
| Body              | 16px / 500      | The default, including fields, lists, menus, alerts                       |
| Meta              | 14px / 500      | `text-sm`, badges (step numbers are 16px), footer, dock labels            |
| Button            | 14px / 600      | Set by `btn`                                                              |

- Running text is at least 16px and meta text 14px. Nothing is smaller.
- Secondary text is `text-neutral`, not a lighter opacity.
- There's no letter spacing and no all-capitals text.
- daisyUI sets several components to 14px. `src/global.css` puts them back to 16px.

## Layout and spacing

The layout is one centred column that gets narrower as the page gets more focused. It's designed for
a phone first and only grows a little on a desktop.

### Page shell

Every page has the same frame, defined in `src/routes/layout.tsx`.

- **Navbar** (`navbar bg-base-100 shadow-sm`, 64px): the logo on the left, the menu in the middle,
  the account on the right. A visitor gets **Sign in** instead.
- **Main:** at most 1024px wide (`max-w-5xl`), padding 16px, or 24px from 640px.
- **Footer:** source code and privacy links.
- **Dock:** on a phone the menu moves to a bar at the bottom (`dock md:hidden`, 64px).
- The shell respects the safe areas of a phone (`env(safe-area-inset-*)`).

### Page widths

Pick the width by what the page does.

| Width  | Class       | Used for                                                    |
| ------ | ----------- | ----------------------------------------------------------- |
| 1024px | (main)      | Grids of lists: the signed-in home page, **Shared with me** |
| 768px  | `max-w-3xl` | A list, an invitation, activity, the signed-out home page   |
| 672px  | `max-w-2xl` | Long text: privacy                                          |
| 576px  | `max-w-xl`  | A single card with a form on the home page                  |
| 448px  | `max-w-md`  | Sign in, account, "not found", and error pages              |

### Breakpoints

| From   | What changes                                                            |
| ------ | ----------------------------------------------------------------------- |
| 640px  | Dialogs move from the bottom to the middle, forms and grids get columns |
| 768px  | The dock is replaced by the menu in the navbar                          |
| 1024px | List cards get 3 columns                                                |

Wishes are always one column. Only list cards and the home page's explanation form a grid.

### Spacing

Spacing comes from Tailwind's 4px scale.

| Space | Used for                                                   |
| ----- | ---------------------------------------------------------- |
| 4px   | The action buttons under a wish (`gap-1`)                  |
| 8px   | Buttons beside each other, a title and its text (`gap-2`)  |
| 12px  | Inside cards and between wishes (`gap-3`)                  |
| 16px  | Between parts of a list page, between grid cards (`gap-4`) |
| 24px  | Card padding, between parts of the home pages (`gap-6`)    |

A card with one wish is tighter: `card-body p-4` (16px).

## Elevation and depth

Depth comes from white cards on the tinted canvas and one violet shadow, not from borders.

| Level        | Treatment                                                          |
| ------------ | ------------------------------------------------------------------ |
| Canvas       | `bg-base-200`, flat                                                |
| Card         | `bg-base-100 shadow-bloom`, no border                              |
| Nested panel | `bg-base-200 rounded-box p-3`, flat (the gift panel inside a wish) |
| Navbar       | `shadow-sm`                                                        |
| Dialog       | daisyUI's default dialog shadow over a 40% black backdrop          |

`shadow-bloom` is defined in `src/global.css`:

```css
0 12px 32px -8px rgb(102 71 181 / 0.12), 0 4px 12px -2px rgb(102 71 181 / 0.08)
```

The theme sets `--depth: 0` and `--noise: 0`, so daisyUI adds no bevel or grain. To draw attention
to one card, use a ring (`ring-primary ring-2`), as the share card does while a list with wishes
hasn't been shared.

## Shapes

Controls and cards are rounded. Only what spans the screen is square: the navbar, the dock, and
the lower edge of a phone's bottom sheet.

| Element                     | Radius                               |
| --------------------------- | ------------------------------------ |
| Buttons, inputs, selects    | 32px (`--radius-field`), a full pill |
| Badges                      | 32px (`--radius-selector`), a pill   |
| Cards, dialogs, alerts      | 24px (`--radius-box`, `rounded-box`) |
| Text areas                  | 24px (a pill is for one line)        |
| Icon tiles, member initials | Circles                              |

Controls in a `join` share their outer corners only.

## Components

Use the existing component before you write a new one. Component names in this section are files in
`src/components/`.

### Buttons

A button's style says how important the action is. There's at most one primary button in a card or a
dialog. A list repeats **Reserve** on each free wish.

| Style                       | Used for                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------- |
| `btn btn-primary`           | The one main action: **Add a wish**, **Reserve**, **Save**, **Yes, I received it**                 |
| `btn btn-soft btn-primary`  | Other useful actions: **Share**, **Copy**                                                          |
| `btn btn-ghost`             | Quiet actions: **Cancel**, **Edit**, **I received it**, **Not now**, back links                    |
| `btn btn-ghost text-error`  | Opens the question before something is taken away: **Remove**, **Leave**, **Revoke**, **Withdraw** |
| `btn btn-error`             | The confirming button in a `ConfirmAction` dialog, when something is taken away                    |
| `btn btn-error btn-outline` | **Delete my account** only                                                                         |

- Buttons are 48px high with 16px side padding.
- A ghost button that stands alone at the start of a column gets a negative margin (`-ml-4`, or
  `-ml-2` with `px-2`), so its text lines up with the text around it.
- An action repeated on every card is quiet (`btn-ghost`). A happy step is confirmed with
  `btn-primary` (`confirmClass` of `ConfirmAction`), never in red.
- An empty list has one primary button, the one in the empty state. **Add a wish** above it is soft
  until there's a wish.
- Don't use a bare `btn` (it melts into the canvas), `btn-sm`, or `btn-xs` (too small to touch). The
  one exception is the segmented choice of a wish's priority.
- A pressed button shrinks to 97%.
- While a command in a dialog runs, its button is disabled and shows `loading loading-spinner`.

### Fields and forms

Fields are white pills with a visible outline, so people can see where to type.

- Use `input w-full`. In a form with several fields, the label is inside
  (`<span class="label">Name</span>`).
- Where the field has no visible label (text areas, invitation, share link), give it an
  `aria-label`. A placeholder alone doesn't name a field.
- A field with its button is a `join`: name, share link, invitation, pasted link. Don't join a
  `select` with a long button, because a phone squeezes the value out.
- Forms in dialogs are a grid: `grid gap-3 sm:grid-cols-2`.
- The outline is 50% of the text colour. With focus it's the full text colour plus a 2px outline.
- That rule in `src/global.css` also wins over daisyUI's colour modifiers on a field (for example
  `input-error`). None is used today.
- Check a value in the browser (`required`, `pattern`, `type`) before it's sent.

### Choices

Mochi shows no plain checkboxes or radio buttons. A choice looks like what it chooses.

- **Priority:** three radio buttons as a segmented `join`, at least 44px high. The chosen one is
  filled with `primary`.
- **Icon:** a row of icon tiles, each a hidden radio button. The chosen one has a ring. Closed, it
  shows only the chosen icon and **Change**.

### Cards

Cards are the main containers. There are no photos and no decoration.

- **Wish** (`card-body p-4`): icon tile, name (underlined when it has a link), priority badge, price
  as `€89.90` in meta text, note. The owner's actions sit below, aligned right. A guest's **Reserve**
  button or **Reserved** badge sits beside the text. `WishText` draws the text the
  same way for the owner, a guest, and a visitor.
- **List** (`ListCard`): a gift icon on `base-300`, title, owner's name, description (2 lines), date,
  and counts. The whole card is one link with a `base-200` hover.
- **Section:** `card-title` and content, for example sharing or account settings.
- **Gift panel** (`PoolPanel`): inside a wish card, on `base-200`. Members have an initial in an
  `info` circle, their name, and their share under the name.
- **Example** (`SurprisePreview`): one made-up wish as the owner and as others see it.
- **Name card** (home page): asks a new user for a display name, with `NameForm`.

### Banner, share link, and other parts

A few parts aren't cards.

- **No peeking!** banner (owner's list): `bg-secondary rounded-box` with the `shy` mascot. It always
  says the same.
- **Share link** (`CopyLink`): a read-only field joined with **Copy**, which reads **Copied** for 2
  seconds.
- **Pasted link** (`OpenLink`): a field joined with **Open**, for a link that arrived as text.
- **Divider** (`divider`): **or** between two ways to do the same thing.
- **Text link:** `link`, underlined. Footer links use `link link-hover`.

### Dialogs

Dialogs are native `<dialog>` elements with `modal modal-bottom sm:modal-middle`: a bottom sheet on a phone,
centred from 640px. All but `Celebration` are popovers, which open without JavaScript.

- `EditDialog` holds a form. It doesn't focus the first field when it opens, so a phone's keyboard
  doesn't pop up.
- `ConfirmAction` asks before something is taken away or can't be undone. The focus is on **Cancel**.
  When the action isn't possible, the dialog explains why and offers only **Close**.
- `QrCode` shows a share link as a black and white QR code, without a title.
- `Celebration` names who gave a received gift. It opens by itself, with the celebrating mascot and
  a centred `text-xl` title.

`EditDialog` and `ConfirmAction` have a title in `text-lg font-bold` and their buttons in
`modal-action`. An explanation is `text-neutral`.

### Messages and states

Show the outcome where people look, and use a status only when it helps them act.

| Element                          | Used for                                                                  |
| -------------------------------- | ------------------------------------------------------------------------- |
| `Toast` with `alert-success`     | A command worked. An `<output>` that fades after 5 seconds                |
| `Toast` with `alert-error`       | A command was refused. Stays until closed                                 |
| `alert alert-error` in a form    | A refusal inside the dialog or page where it happened                     |
| `alert alert-info`               | **There is new activity.** with a **Refresh** button                      |
| `alert alert-warning`            | Something to do before going on                                           |
| `badge badge-neutral`            | **Reserved**                                                              |
| `badge badge-ghost`              | **Available**                                                             |
| `badge badge-soft badge-primary` | Priority, **organizer**, step numbers                                     |
| Text with an icon                | A request that waits or was declined (not a pill, it looks like a button) |

`EmptyState` is a card with the mascot, a title, a short text, and what to do next. Use it for empty
lists, "not found", and error pages. With `page`, its title is the page's `h1`, at `card-title`
size (18px).

After the sign-in e-mail is sent, the confirmation takes the place of the form, with the `peeking`
mascot above it and **Send another link** below.

### Navigation

There are three places: **My lists**, **Shared with me** (**Shared** in the dock), and **Activity**.

- **Menu** (desktop): 44px items, the current one a bold `info` pill, without daisyUI's line under
  it.
- **Dock** (phone): a 24px icon over a 14px label. The current one is `primary` with daisyUI's
  indicator bar, the others `neutral`.
- **Back link:** `btn btn-ghost -ml-2 w-fit px-2` with an arrow and the name of the place.
- The title of the signed-in home page is **My lists**, with no greeting.
- Mark the current item with `aria-current="page"`.

### Lists and disclosure

Pick by what a row holds.

- Rows with an action: `ul` with `divide-base-300 divide-y` (people, invitations, passkeys).
- Rows of history: `list` with `list-row` (activity, received gifts, finished gifts).
- Older content: `collapse collapse-arrow` with a count in the title.

## Iconography and illustration

Icons explain, and the mascot sets the mood. Both are decorative: the text beside them says the
same, and screen readers skip them (`aria-hidden`).

### Icons

Icons come from [Lucide](https://lucide.dev) (`lucide-static`), drawn with `Icon`. They're 20px, or
24px in the navigation and the account link.

A wish has one of 24 icons (`src/lib/wish-icons.ts`) on a 44px circle. The tile's colour follows the
icon, in turn: soft `primary`, `secondary`, `accent`, and `info`.

### Mascot

The mascot is a mochi with a face. It has no hands and no bow, so it has no gender. It's inline SVG
without text.

| Pose          | When                                                |
| ------------- | --------------------------------------------------- |
| `happy`       | Welcome: home page, sign in, invitation, first list |
| `sleepy`      | Nothing here yet                                    |
| `surprised`   | Not found, invalid link, error                      |
| `celebrating` | A gift was received                                 |
| `peeking`     | The sign-in link was sent                           |
| `shy`         | The "No peeking!" banner on the owner's list        |

The default width is 128px (`w-32`). The sign-in and invitation pages use 112px, the banner 48px,
and the signed-out home page 160px.

### Logo and images

The logo is the mascot's face on a `primary` rounded square (`public/favicon.svg`) beside the word
**Mochi**. `public/apple-touch-icon.png` and `public/og.png` (1200 by 630) are drawn from the same
mascot. A link preview never contains anything about a list.

### E-mails

E-mails (`src/lib/mail-html.ts`) repeat the app's look with inline styles: the canvas colour, a white
card of at most 480px with a 24px radius, the **Mochi** wordmark in `primary`, and one pill button.
They load no images and nothing from elsewhere. Every value is escaped.

## Motion

Motion answers what the user did. Nothing moves to attract attention.

- A pressed button shrinks to 97%.
- A success toast stays for 4 seconds and fades out during the fifth, without JavaScript.
- **Copy** reads **Copied** for 2 seconds.
- A running command shows a spinner.
- Dialogs and collapsed sections use daisyUI's transitions.

## Accessibility

These rules apply to every screen.

- Buttons and fields are 48px high. Menu items, priority choices, and icon tiles are at least 44px.
  Text links, in a sentence or in the footer, are the exception.
- Text is at least 14px, and contrast follows [Contrast](#contrast).
- Keep the visible focus outline. The list card, menu items, icon tiles, and **Change** draw their
  own in `primary`. daisyUI removes it from menu items, so a new menu needs the same classes as the
  one in `layout.tsx`.
- One `h1` per page, and don't skip heading levels.
- Give an icon-only or repeated button a name that says what it acts on, for example
  `Remove Camera`. Some repeated buttons don't have one yet: **Reserve**, **Join this gift**,
  **I received it**, **Revoke**, **Leave**, **Approve**, **Decline**, **Copy link**, and
  **QR code**.
- Toasts and status messages are `<output>`, errors use `role="alert"`. So does the sign-in
  confirmation, which appears with its text already in it.
- A chosen state stays visible in forced colours mode (`forced-colors:`).
- The app needs JavaScript.

## Content and voice

Texts are short, friendly, and say what happens next. The app is in English.

- Use British spelling (**colour**, **jewellery**) with `-ize` endings (**organizer**).
- Use sentence case. Buttons usually start with a verb: **Add a wish**, **Leave gift**.
- A question before a destructive action says what's lost. A wish or list name in it goes in curly quotes. A person's name doesn't.
- Dates are written out: **31 December 2026**. Use `formatDay` from `src/lib/format-day.ts`.
  Activity's day headings have the same form in the server's time zone.
- Prices are `€89.90`. Shares are `33.33%`, or `33.33% · €166.31` with a price.
- In a list of people with shares, each person has their own line.
- In the interface a wishlist is called a **list** (**Anna's list**). **Wishlist** describes the
  product: the home page heading, page titles, link previews, and e-mails.
- An error page never shows the error's own message.

## Do's and don'ts

Most rules above are about looks. These protect the surprise, and they outrank the others.

**Do:**

- Keep the owner's screen the same whatever others reserve or share: same pose, same order, same
  texts.
- Order wishes by priority and then by when they were added.
- Tell guests that the owner never sees what they reserve.

**Don't:**

- Put "reserved", "organiz", "Join this gift", "Leave this list", or a percentage on an owner's page.
  `tests/e2e/smoke.mjs` checks this.
- Show counts, progress bars, or unread marks about reservations, contributions, or unfinished
  gifts. Counting finished gifts is fine.
- Write hex values in markup, or use `dark:` variants.
- Add photos, uppercase labels, gradients, or glows.
- Make a status look like a button.
