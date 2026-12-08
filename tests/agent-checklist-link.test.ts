/**
 * With the SDK installed, a coding agent reads the SDK instead of the docs.
 * The README and the comment of the package entry point are what it opens
 * first, so both link to the docs page that lists the questions to ask the
 * business whose tours you plan. They link to the `.md` address, which
 * returns the full page.
 */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const CHECKLIST = "https://developers.kardinal.ai/getting-started/agent-modeling-checklist.md";

function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf-8");
}

it("the README links to the agent checklist", () => {
  expect(read("README.md")).toContain(CHECKLIST);
});

it("the entry point comment links to the agent checklist", () => {
  const header = read("src/index.ts").split("*/")[0];
  expect(header).toContain(CHECKLIST);
});
