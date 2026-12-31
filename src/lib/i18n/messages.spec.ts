/** Every text exists in both languages and takes the same values. */
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import sk from "../../../messages/sk.json";

interface Variants {
  declarations?: string[];
  selectors?: string[];
  match: Record<string, string>;
}
type Message = string | Variants[];

const texts = (file: object) =>
  new Map(Object.entries(file as Record<string, Message>).filter(([key]) => key !== "$schema"));
const english = texts(en);
const slovak = texts(sk);

const wordings = (message: Message): string[] =>
  typeof message === "string" ? [message] : Object.values(message[0].match);
const parameters = (message: Message) =>
  [...new Set(wordings(message).flatMap((text) => text.match(/\{\w+\}/g) ?? []))].sort();
const inputs = (message: Message) =>
  typeof message === "string" ? [] : (message[0].declarations ?? []).filter((d) => d.startsWith("input")).sort();

describe("messages", () => {
  it("has the same keys in both languages", () => {
    expect([...slovak.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it("takes the same values in both languages", () => {
    for (const [key, message] of english) {
      const other = slovak.get(key) ?? "";
      expect(parameters(other), key).toEqual(parameters(message));
      expect(inputs(other), key).toEqual(inputs(message));
    }
  });

  it("has no empty text", () => {
    for (const [key, message] of [...english, ...slovak]) {
      for (const text of wordings(message)) expect(text.trim(), key).not.toBe("");
    }
  });

  it("covers every Slovak plural form", () => {
    for (const [key, message] of slovak) {
      if (typeof message === "string" || !(message[0].declarations ?? []).some((d) => d.includes(": plural"))) continue;
      const forms = Object.keys(message[0].match).join(" ");
      for (const form of ["one", "few", "many", "other"]) expect(forms, key).toContain(`=${form}`);
    }
  });
});
