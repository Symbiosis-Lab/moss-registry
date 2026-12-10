import { expect, it } from "vitest";
import manifest from "../../assets/manifest.json";
import recordings from "../../assets/recordings.json";

const { signals } = manifest.contributes.channel.syndication;
const [load, press] = signals.answers;

/** A word nobody has seen LinkedIn answer, or a press nobody has recorded, could make moss write into a live article or record a post that isn't there. */
it("declares the editor's load and the read after a press, in the words that were measured", () => {
  expect(signals.answers.map((a) => a.on)).toEqual(["load", "publish"]);
  expect({ ...press, on: "load" }).toEqual(load);
  expect(signals.states).toEqual({ draft: ["DRAFT", "AUTOSAVED"], published: ["PUBLISHED"], scheduled: ["SCHEDULED"] });
});

it("keeps made-up recordings that say so, of one article before and after it is published", () => {
  expect(Object.keys(recordings)).toEqual(["id", "draft_load", "published_load", "publish", "schedule", "refused"]);
  const urn = load.id_as.replace("{id}", recordings.id);
  const read = { method: "GET", path: load.path, status: 200, id: urn };
  expect(recordings.draft_load).toEqual([{ source: expect.stringContaining("not recorded by us"), ...read, state: "DRAFT" }]);
  expect(recordings.published_load).toEqual([{ source: expect.any(String), ...read, state: "PUBLISHED", url: "an-article-abcde" }]);
  const derived = expect.stringContaining("Derived from public code");
  expect(recordings.publish).toEqual([{ source: derived, ...read, state: "PUBLISHED", url: "an-article-abcde" }]);
  expect(recordings.schedule).toEqual([{ source: derived, ...read, state: "SCHEDULED" }]);
  expect(recordings.refused).toEqual([{ source: derived, method: "POST", path: "/voyager/api/graphql", status: 403 }]);
});
