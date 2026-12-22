/** RESILIENCE-10: a save refused because the session ended offers Sign in. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { failureFromTransport, SIGNED_OUT_MESSAGE } from "@/lib/api/result";
import { ApiError } from "./ApiError";

const html = (message: string) =>
  renderToStaticMarkup(<ApiError error={failureFromTransport({ message })} />);

test("signed out offers Sign in, in ink; any other failure does not", () => {
  assert.match(html(SIGNED_OUT_MESSAGE), /data-tone="warning"/);
  assert.match(html(SIGNED_OUT_MESSAGE), />Sign in<\/button>/);
  assert.doesNotMatch(html("That didn’t go through."), /<button/);
});
