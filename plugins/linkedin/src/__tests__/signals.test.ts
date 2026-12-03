import { expect, it } from "vitest";
import manifest from "../../assets/manifest.json";
import recordings from "../../assets/recordings.json";

const { signals } = manifest.contributes.channel.syndication;

/** A word nobody has seen LinkedIn answer, or a press nobody has recorded, could make moss write into a live article or record a post that isn't there. */
it("declares the editor's load alone, in the words that were measured", () => {
  expect(signals.answers.map((a) => a.on)).toEqual(["load"]);
  expect(signals.states).toEqual({ draft: ["DRAFT", "AUTOSAVED"], published: ["PUBLISHED"], scheduled: ["SCHEDULED"] });
});

it("keeps made-up recordings that say so, of one article before and after it is published", () => {
  expect(Object.keys(recordings)).toEqual(["id", "draft_load", "published_load"]);
  const urn = signals.answers[0].id_as.replace("{id}", recordings.id);
  const [draft, live] = [recordings.draft_load, recordings.published_load];
  expect(draft).toEqual([{ source: expect.stringContaining("not recorded by us"), method: "GET", path: signals.answers[0].path, status: 200, id: urn, state: "DRAFT" }]);
  expect(live).toEqual([{ source: expect.any(String), method: "GET", path: signals.answers[0].path, status: 200, id: urn, state: "PUBLISHED", url: "an-article-abcde" }]);
});
