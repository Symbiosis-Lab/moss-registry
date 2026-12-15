import { expect, it } from "vitest";
import { openBrowser } from "@symbiosis-lab/moss-api";
import { invokesOnArticleHandoff } from "../../../reveal-contract";

it("the bundled moss-api sends the app the after-fill reveal the hand-off asks for", async () => {
  const panel = (await invokesOnArticleHandoff(openBrowser)).find((c) => c.command === "open_action_panel");
  expect(panel?.args).toMatchObject({ reveal: "after-fill" });
});
