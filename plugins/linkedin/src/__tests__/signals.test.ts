import { expect, it } from "vitest";
import manifest from "../../assets/manifest.json";
import recordings from "../../assets/recordings.json";

const { signals } = manifest.contributes.channel.syndication;

/** A word nobody has seen LinkedIn answer, or a press nobody has recorded, could make moss write into a live article or record a post that isn't there. */
it("declares the editor's load and the publish request, in the words that were measured", () => {
  expect(signals.answers.map((a) => a.on)).toEqual(["load", "publish"]);
  expect(signals.answers[1]).toEqual({ on: "publish", method: "POST", path: "/voyager/api/graphql", request: true, state: "PUBLISHED" });
  expect(signals.states).toEqual({ draft: ["DRAFT", "AUTOSAVED"], published: ["PUBLISHED"], scheduled: ["SCHEDULED"] });
});

it("keeps made-up recordings that say so, of one article before and after it is published", () => {
  expect(Object.keys(recordings)).toEqual(["id", "draft_load", "published_load", "publish"]);
  const urn = signals.answers[0].id_as.replace("{id}", recordings.id);
  const [draft, live] = [recordings.draft_load, recordings.published_load];
  expect(draft).toEqual([{ source: expect.stringContaining("not recorded by us"), method: "GET", path: signals.answers[0].path, status: 200, id: urn, state: "DRAFT" }]);
  expect(live).toEqual([{ source: expect.any(String), method: "GET", path: signals.answers[0].path, status: 200, id: urn, state: "PUBLISHED", url: "an-article-abcde" }]);
});

it("keeps the press as the editor showed it, a 200 on the draft with the editor's address", () => {
  expect(recordings.publish).toEqual([{ source: expect.stringContaining("real press"), method: "POST", path: signals.answers[1].path, status: 200, draft: recordings.id, state: "PUBLISHED", url: `https://www.linkedin.com/article/edit/${recordings.id}/` }]);
});
