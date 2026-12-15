import { writeArticle, type PanelApi } from "./article-handoff";

/**
 * Hands an article to an editor through the plugin's own bundled moss-api
 * `openBrowser`, with only moss's `invoke` stubbed, and answers what reached
 * moss. A test that mocks moss-api itself cannot see an `openBrowser` that
 * drops its options.
 */
export async function invokesOnArticleHandoff(openBrowser: PanelApi["openBrowser"]): Promise<{ command: string; args: Record<string, unknown> }[]> {
  const calls: { command: string; args: Record<string, unknown> }[] = [];
  const g = globalThis as unknown as { window?: unknown };
  const before = g.window;
  g.window = {
    __TAURI__: {
      core: { invoke: async (command: string, args: Record<string, unknown>) => void calls.push({ command, args }) },
      event: { // The author closes the panel at once, so the hand-off ends.
      listen: async (_: string, handler: (e: { payload: unknown }) => void) => (handler({ payload: { reason: "user" } }), () => {}), emit: async () => {} },
    },
  };
  try {
    await writeArticle(
      {
        openBrowser,
        openBrowserWithHtml: async () => {},
        onEvent: async () => () => {},
        fillEditor: async () => ({ result: "filled", placed: 0, missing: [], url: "https://network.example/new" }),
        startTask: async () => ({ awaiting: async () => {}, succeeded: async () => {}, cancelled: async () => {} }),
      },
      { title: "T", html: "<p>b</p>" } as never,
      { name: "Network", url: "https://network.example/new", fill: { editor: { body: "div" }, pictures: "inline" } },
    );
  } finally {
    g.window = before;
  }
  return calls;
}
