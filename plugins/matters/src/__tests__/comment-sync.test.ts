/**
 * A build's run of the process hook brings back the comments on the Matters
 * copies of the site's pages, and writes nothing but the comment file and the
 * plugin's own storage.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { setupMockTauri, type MockTauriContext } from "@symbiosis-lab/moss-api/testing";

const mockFetchCounts = vi.fn();
const mockFetchComments = vi.fn();

vi.mock("@symbiosis-lab/moss-api", async () => {
  const actual = await vi.importActual<typeof import("@symbiosis-lab/moss-api")>("@symbiosis-lab/moss-api");
  return {
    ...actual,
    startTask: vi.fn().mockResolvedValue({
      id: "0",
      progress: vi.fn().mockResolvedValue(undefined),
      awaiting: vi.fn().mockResolvedValue(undefined),
      succeeded: vi.fn().mockResolvedValue(undefined),
      failed: vi.fn().mockResolvedValue(undefined),
      cancelled: vi.fn().mockResolvedValue(undefined),
    }),
  };
});

vi.mock("../credential", () => ({
  clearTokenCache: vi.fn(),
  bindStoredToken: vi.fn().mockResolvedValue(undefined),
  getSessionState: vi.fn().mockResolvedValue("valid"),
  shouldNudgeSessionExpired: vi.fn().mockResolvedValue(false),
  captureLogin: vi.fn(),
  beginFreshLogin: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    fetchAllArticleCommentCounts: (...args: unknown[]) => mockFetchCounts(...args),
    fetchArticleComments: (...args: unknown[]) => mockFetchComments(...args),
  };
});

import { process as processHook } from "../main";
import { MattersAuthError } from "../api";

const PROJECT = "/site";
const SOCIAL = `${PROJECT}/.moss/data/social/matters.json`;

// The page as moss leaves it after posting its Matters copy.
const POSTED = `---
title: Spring notes
uid: page-uid-1
syndicated:
  - https://matters.town/@alice/spring-notes-bafyabc123
---
Body.
`;

const comment = {
  id: "c1",
  content: "Lovely piece",
  createdAt: "2026-11-20T10:00:00.000Z",
  author: { id: "u1", userName: "reader", displayName: "Reader" },
};

function background() {
  return { trigger: "background", project_info: { folder_name: "site", homepage_file: null, lang: "en" } } as never;
}

describe("comment sync-back in a build's run", () => {
  let ctx: MockTauriContext;

  beforeEach(async () => {
    ctx = setupMockTauri({ projectPath: PROJECT, pluginName: "matters" });
    ctx.filesystem.setFile(`${PROJECT}/posts/spring.md`, POSTED);
    ctx.filesystem.setFile(`${PROJECT}/posts/plain.md`, "---\ntitle: Plain\n---\nNo copy.\n");
    ctx.filesystem.setFile(`${PROJECT}/.moss/plugins/matters/config.json`, JSON.stringify({ boundUserName: "alice", userName: "alice" }));
    mockFetchCounts.mockReset().mockResolvedValue(new Map([["bafyabc123", 1]]));
    mockFetchComments.mockReset().mockResolvedValue([comment]);
  });

  afterEach(() => ctx.cleanup());

  it("saves the comments on a page's Matters copy and writes no page", async () => {
    const pagesBefore = new Map([...ctx.filesystem.files].map(([p, f]) => [p, JSON.stringify(f)]));

    const result = await processHook(background());

    expect(result.success).toBe(true);
    expect(mockFetchComments).toHaveBeenCalledTimes(1);
    expect(mockFetchComments.mock.calls[0][0]).toBe("bafyabc123");
    const social = JSON.parse(ctx.filesystem.getFile(SOCIAL)!.content);
    expect(social.articles["page-uid-1"].comments.map((c: { id: string }) => c.id)).toEqual(["c1"]);

    const written = [...ctx.filesystem.files]
      .filter(([p, f]) => pagesBefore.get(p) !== JSON.stringify(f))
      .map(([p]) => p)
      .filter((p) => p !== SOCIAL && !p.startsWith(`${PROJECT}/.moss/plugins/matters/`));
    expect(written).toEqual([]);
  });

  it("a run that finds nothing new leaves the comment file alone, so it starts no rebuild", async () => {
    mockFetchCounts.mockRejectedValue(new Error("offline"));
    mockFetchComments.mockResolvedValue([]);

    const result = await processHook(background());

    expect(result.success).toBe(true);
    expect(mockFetchComments).toHaveBeenCalledTimes(1);
    expect(ctx.filesystem.getFile(SOCIAL)).toBeUndefined();
  });

  it("a rejected session stops the run as expired", async () => {
    mockFetchComments.mockRejectedValue(new MattersAuthError("TOKEN_INVALID", "Matters rejected the session"));

    const result = await processHook(background());

    expect(result.success).toBe(false);
    expect(result.message).toBe("Matters session expired");
    expect(ctx.filesystem.getFile(SOCIAL)).toBeUndefined();
  });
});
