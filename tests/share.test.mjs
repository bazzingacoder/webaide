import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { postText, postTextForX, shareOnFacebook, shareOnLinkedIn, shareOnX, shorten, xLength } from "../lib/share.mjs";

const resources = JSON.parse(fs.readFileSync(new URL("../resources.json", import.meta.url), "utf8"));
const example = { "Resource Text": "Title & more", URL: "https://example.com/?a=1&b=2", Description: "One\nline." };

test("a post holds the title, description, link and where it was found", () => {
  assert.equal(postText(example), "Title & more\n\nOne line.\n\nhttps://example.com/?a=1&b=2\n\nFound on Webaide: https://webaide.in");
  assert.equal(postText({ ...example, Description: "" }).split("\n\n").length, 3);
});

test("every listed resource fits on X with its link intact", () => {
  for (const resource of resources) {
    const text = postTextForX(resource);
    assert.ok(xLength(text) <= 280, resource["Resource Text"]);
    assert.ok(text.includes(`\n${resource.URL}\n`), resource["Resource Text"]);
  }
});

test("long text is cut at a word, and other scripts count double", () => {
  assert.equal(shorten("short", 10), "short");
  assert.equal(shorten("alpha beta, gamma delta", 14), "alpha beta…");
  assert.ok(xLength(postTextForX({ ...example, "Resource Text": "漢".repeat(200), Description: "字".repeat(400) })) <= 280);
});

test("share links carry the whole text safely", () => {
  const text = postText(example);
  assert.equal(new URL(shareOnX(text)).searchParams.get("text"), text);
  assert.equal(new URL(shareOnLinkedIn(text, example.URL, false)).searchParams.get("text"), text);
  assert.equal(new URL(shareOnLinkedIn(text, example.URL, true)).searchParams.get("url"), example.URL);
  assert.equal(new URL(shareOnFacebook(example.URL)).searchParams.get("u"), example.URL);
});
