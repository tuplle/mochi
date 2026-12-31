import { expect, test } from "vitest";
import { escapeHtml, mailHtml } from "./mail-html";

test("escapes everything HTML reads as markup", () => {
  expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
});

test("nothing a user typed becomes markup", () => {
  const html = mailHtml({
    lang: "en",
    title: "<img src=x onerror=alert(1)>",
    paragraphs: ['Tom & "Jerry"'],
    button: { label: "Open", url: 'https://app.test/a?x=1&y="2"' },
    items: [{ heading: "<b>list</b>", lines: ["<script>x</script>"] }],
    footer: "<i>f</i>",
  });
  // no user markup, and nothing loaded from elsewhere
  expect(html).not.toMatch(/<(img|script|b|i|link)[\s>]|url\(/);
  expect(html).toContain("Tom &amp; &quot;Jerry&quot;");
  expect(html).toContain('href="https://app.test/a?x=1&amp;y=&quot;2&quot;"');
  // a sign-in or invitation link must not be rewritten by the sender's click tracking
  expect(html).toContain("<a data-mt-no-track ");
  expect(html).toContain("&lt;b&gt;list&lt;/b&gt;");
  expect(html).toContain("&lt;i&gt;f&lt;/i&gt;");
});

test("parts that were not given are left out", () => {
  const html = mailHtml({ lang: "en", title: "Hello", paragraphs: ["One", "Two"] });
  expect(html).toContain("One");
  expect(html).toContain("Two");
  expect(html).not.toMatch(/<(a|ul|h2)[\s>]|undefined/);
});

test("says which language it is in", () => {
  expect(mailHtml({ lang: "sk", title: "Ahoj", paragraphs: [] })).toContain('<html lang="sk">');
});

// the whole document, so that nothing is added to or lost from a mail unnoticed
test("the document with all parts and with none", () => {
  const lines = (html: string) => html.replaceAll("><", ">\n<");
  expect(
    lines(
      mailHtml({
        lang: "en",
        title: "Title",
        paragraphs: ["One", "Two"],
        button: { label: "Open", url: "https://app.test/" },
        items: [{ heading: "Heading", lines: ["a", "b"] }],
        footer: "Footer",
      }),
    ),
  ).toMatchInlineSnapshot(`
    "<!doctype html>
    <html lang="en">
    <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Title</title>
    </head>
    <body style="margin:0;padding:24px;background:#fef7ff;color:#1f1929;font-family:'Nunito Sans',system-ui,sans-serif;font-size:16px;line-height:1.5">
    <div style="max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border-radius:24px;overflow-wrap:anywhere">
    <p style="margin:0 0 16px;color:#6647b5;font-size:20px;font-weight:800">Mochi</p>
    <h1 style="margin:0 0 16px;font-size:20px">Title</h1>
    <p style="margin:0 0 16px;">One</p>
    <p style="margin:0 0 16px;">Two</p>
    <h2 style="margin:16px 0 4px;font-size:16px">Heading</h2>
    <ul style="margin:0 0 16px;padding-left:20px">
    <li>a</li>
    <li>b</li>
    </ul>
    <p style="margin:24px 0">
    <a data-mt-no-track href="https://app.test/" style="display:inline-block;padding:12px 24px;border-radius:32px;background:#6647b5;color:#ffffff;font-weight:700;text-decoration:none">Open</a>
    </p>
    <p style="margin:0 0 16px;color:#494552;font-size:14px">Footer</p>
    </div>
    </body>
    </html>"
  `);
  expect(lines(mailHtml({ lang: "en", title: "Title", paragraphs: [] }))).toMatchInlineSnapshot(`
    "<!doctype html>
    <html lang="en">
    <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Title</title>
    </head>
    <body style="margin:0;padding:24px;background:#fef7ff;color:#1f1929;font-family:'Nunito Sans',system-ui,sans-serif;font-size:16px;line-height:1.5">
    <div style="max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border-radius:24px;overflow-wrap:anywhere">
    <p style="margin:0 0 16px;color:#6647b5;font-size:20px;font-weight:800">Mochi</p>
    <h1 style="margin:0 0 16px;font-size:20px">Title</h1>
    </div>
    </body>
    </html>"
  `);
});
