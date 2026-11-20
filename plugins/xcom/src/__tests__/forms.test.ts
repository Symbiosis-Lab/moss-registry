import { expect, it } from "vitest";
import manifest from "../../assets/manifest.json";

it("declares no teaser: a page that fits none of these forms is refused, not sent as an opening and a link", () => {
  expect(manifest.contributes.channel.syndication.forms).toEqual(["short", "thread", "long"]);
});
