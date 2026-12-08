/**
 * FI3-19 / F-84: a gone share link (and a share link that redirects a
 * signed-in viewer) is built on the client from Next's error document, where
 * the pre-paint theme script never runs. The share layout applies the theme
 * itself then; and a list's gone link names the list (LST-68).
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (typeof window === "undefined") {
  GlobalRegistrator.register({ url: "http://localhost/tier-lists/x" });
}

const { applyMissingTheme } = await import("./ThemeFallback");
const { sharedNounOf } = await import("./SharedNotFound");

const fresh = () => document.createElement("html");

describe("FI3-19: the share pages follow the theme", () => {
  test("no data-theme (client-built <html>): Phone resolves the OS's light", () => {
    const html = fresh();
    assert.equal(applyMissingTheme(html, "", true), true);
    assert.equal(html.getAttribute("data-theme"), "light");
    assert.equal(html.getAttribute("data-theme-choice"), "phone");
  });

  test("the theme cookie wins over the OS", () => {
    const html = fresh();
    applyMissingTheme(html, "a=1; theme=light; b=2", false);
    assert.equal(html.getAttribute("data-theme"), "light");
    const dark = fresh();
    applyMissingTheme(dark, "theme=dark", true);
    assert.equal(dark.getAttribute("data-theme"), "dark");
  });

  test("a page the script reached is left alone", () => {
    const html = fresh();
    html.setAttribute("data-theme", "dark");
    assert.equal(applyMissingTheme(html, "theme=light", true), false);
    assert.equal(html.getAttribute("data-theme"), "dark");
  });
});

describe("LST-68: a list's gone link says list", () => {
  test("canonical and public list paths name the list; others the page", () => {
    assert.equal(sharedNounOf("/tier-lists/abc"), "list");
    assert.equal(sharedNounOf("/share/tier-lists/abc"), "list");
    assert.equal(sharedNounOf("/recipes/abc"), "page");
    assert.equal(sharedNounOf("/share/unavailable"), "page");
  });
});
