import { expect, it } from "vitest";
import manifest from "../../assets/manifest.json";

it("takes a link post last: a page no other form takes goes as its title, description and link", () => {
  expect(manifest.contributes.channel.syndication.forms).toEqual(["short", "thread", "long", "teaser"]);
});
