/**
 * Tests for GitHub Deployment Module
 *
 * verifyRepoExists, getOriginOwnerRepo and deployViaGitPush's file-size limit. The publish
 * itself runs against real git in github-deploy-site-copy.test.ts.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock fetch globally
const mockFetch = vi.fn();
global.fetch = mockFetch;

// Mock utils
vi.mock("../utils", () => ({
  resolveGitPath: vi.fn().mockResolvedValue("git"),
}));

// Mock @symbiosis-lab/moss-api for executeBinary and listSiteFilesWithSizes
vi.mock("@symbiosis-lab/moss-api", () => ({
  executeBinary: vi.fn(),
  listSiteFilesWithSizes: vi.fn().mockResolvedValue([]),
}));

import { executeBinary, listSiteFilesWithSizes } from "@symbiosis-lab/moss-api";
import type { ExecuteResult } from "@symbiosis-lab/moss-api";

import {
  deployViaGitPush,
  verifyRepoExists,
  getOriginOwnerRepo,
} from "../github-deploy";

// ============================================================================
// Test Constants
// ============================================================================

const TOKEN = "ghp_test-token-123";
const OWNER = "testuser";
const REPO = "my-site";

const COPY = { siteFiles: ["index.html"], siteDir: "/deploy/gen-1", indexFile: "/deploy/gen-1.index" };

/**
 * Helper to create a mock Response for fetch
 */
function mockResponse(body: unknown, status = 200, ok = true): Partial<Response> {
  return {
    ok,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

function mockErrorResponse(status: number, message: string): Partial<Response> {
  return {
    ok: false,
    status,
    json: () => Promise.resolve({ message }),
    text: () => Promise.resolve(JSON.stringify({ message })),
  };
}

// ============================================================================
// Tests
// ============================================================================

describe("github-deploy", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  // ==========================================================================
  // verifyRepoExists
  // ==========================================================================
  describe("verifyRepoExists", () => {
    it("succeeds silently when repo exists (200)", async () => {
      mockFetch.mockResolvedValueOnce(mockResponse({ id: 123, name: "my-site" }));

      await expect(verifyRepoExists(OWNER, REPO, TOKEN)).resolves.toBeUndefined();

      expect(mockFetch).toHaveBeenCalledWith(
        "https://api.github.com/repos/testuser/my-site",
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: "Bearer ghp_test-token-123",
          }),
        })
      );
    });

    it("throws repo-not-found error when 404 and owner exists", async () => {
      // First call: GET /repos/{owner}/{repo} → 404
      mockFetch.mockResolvedValueOnce(mockErrorResponse(404, "Not Found"));
      // Second call: GET /users/{owner} → 200 (owner exists)
      mockFetch.mockResolvedValueOnce(mockResponse({ login: OWNER }));

      await expect(verifyRepoExists(OWNER, REPO, TOKEN)).rejects.toThrow(
        `Repository "${OWNER}/${REPO}" not found`
      );
      // Should have made the disambiguation call
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        `https://api.github.com/users/${OWNER}`,
        expect.objectContaining({
          headers: expect.not.objectContaining({ Authorization: expect.anything() }),
        })
      );
    });

    it("throws owner-not-found error when 404 and owner does not exist", async () => {
      // First call: GET /repos/{owner}/{repo} → 404
      mockFetch.mockResolvedValueOnce(mockErrorResponse(404, "Not Found"));
      // Second call: GET /users/{owner} → 404 (owner doesn't exist)
      mockFetch.mockResolvedValueOnce(mockErrorResponse(404, "Not Found"));

      await expect(verifyRepoExists(OWNER, REPO, TOKEN)).rejects.toThrow(
        `GitHub user or organization "${OWNER}" not found`
      );
    });

    it("throws invalid token error on 401", async () => {
      mockFetch.mockResolvedValueOnce(mockErrorResponse(401, "Unauthorized"));

      await expect(verifyRepoExists(OWNER, REPO, TOKEN)).rejects.toThrow(
        "GitHub token is invalid or expired"
      );
    });

    it("throws access denied error on 403", async () => {
      mockFetch.mockResolvedValueOnce(mockErrorResponse(403, "Forbidden"));

      await expect(verifyRepoExists(OWNER, REPO, TOKEN)).rejects.toThrow(
        `Access denied to "${OWNER}/${REPO}"`
      );
    });

  });

  // ==========================================================================
  // getOriginOwnerRepo
  // ==========================================================================
  describe("getOriginOwnerRepo", () => {
    const mockExecuteBinary = vi.mocked(executeBinary);

    function gitResult(success: boolean, stdout = "", stderr = ""): { success: boolean; exitCode: number; stdout: string; stderr: string } {
      return { success, exitCode: success ? 0 : 1, stdout, stderr };
    }

    beforeEach(() => {
      mockExecuteBinary.mockReset();
    });

    it("returns owner/repo from HTTPS origin", async () => {
      mockExecuteBinary.mockResolvedValueOnce(
        gitResult(true, "https://github.com/testuser/my-site.git\n")
      );

      const result = await getOriginOwnerRepo();

      expect(result).toEqual({ owner: "testuser", repo: "my-site" });
      expect(mockExecuteBinary).toHaveBeenCalledWith(
        expect.objectContaining({
          binaryPath: "git",
          args: ["remote", "get-url", "origin"],
        })
      );
    });

    it("returns owner/repo from SSH origin", async () => {
      mockExecuteBinary.mockResolvedValueOnce(
        gitResult(true, "git@github.com:testuser/my-site.git\n")
      );

      const result = await getOriginOwnerRepo();
      expect(result).toEqual({ owner: "testuser", repo: "my-site" });
    });

    it("handles dotted repo names (username.github.io)", async () => {
      mockExecuteBinary.mockResolvedValueOnce(
        gitResult(true, "https://github.com/guoliu/guoliu.github.io.git\n")
      );

      const result = await getOriginOwnerRepo();
      expect(result).toEqual({ owner: "guoliu", repo: "guoliu.github.io" });
    });

    it("returns null when no .git directory (command fails)", async () => {
      mockExecuteBinary.mockResolvedValueOnce(
        gitResult(false, "", "fatal: not a git repository")
      );

      const result = await getOriginOwnerRepo();
      expect(result).toBeNull();
    });

    it("returns null when origin is not a GitHub URL", async () => {
      mockExecuteBinary.mockResolvedValueOnce(
        gitResult(true, "https://gitlab.com/user/repo.git\n")
      );

      const result = await getOriginOwnerRepo();
      expect(result).toBeNull();
    });

    it("returns null when origin remote does not exist", async () => {
      mockExecuteBinary.mockResolvedValueOnce(
        gitResult(false, "", "fatal: No such remote 'origin'")
      );

      const result = await getOriginOwnerRepo();
      expect(result).toBeNull();
    });
  });

  describe("deployViaGitPush", () => {
    const mockExecuteBinary = vi.mocked(executeBinary);
    const mockListSiteFilesWithSizes = vi.mocked(listSiteFilesWithSizes);

    beforeEach(() => {
      mockExecuteBinary.mockReset();
      mockListSiteFilesWithSizes.mockReset();
    });

    describe("100MB site file limit", () => {
      it("throws when a site file exceeds 100MB", async () => {
        const HUNDRED_MB = 100 * 1024 * 1024;
        mockListSiteFilesWithSizes.mockResolvedValue([
          { path: "index.html", size: 1024 },
          { path: "assets/huge-video.mp4", size: HUNDRED_MB + 1 },
        ]);

        const onProgress = vi.fn();

        await expect(
          deployViaGitPush({ owner: OWNER, repo: REPO, token: TOKEN, onProgress, gitPath: "git", ...COPY })
        ).rejects.toThrow("assets/huge-video.mp4");
      });

      it("includes file size in the error message", async () => {
        const HUNDRED_MB = 100 * 1024 * 1024;
        mockListSiteFilesWithSizes.mockResolvedValue([
          { path: "assets/huge-video.mp4", size: HUNDRED_MB + 500 },
        ]);

        const onProgress = vi.fn();

        await expect(
          deployViaGitPush({ owner: OWNER, repo: REPO, token: TOKEN, onProgress, gitPath: "git", ...COPY })
        ).rejects.toThrow("100");
      });

      it("lists multiple oversized files in error", async () => {
        const HUNDRED_MB = 100 * 1024 * 1024;
        mockListSiteFilesWithSizes.mockResolvedValue([
          { path: "video1.mp4", size: HUNDRED_MB + 1 },
          { path: "video2.mp4", size: HUNDRED_MB * 2 },
          { path: "small.html", size: 500 },
        ]);

        const onProgress = vi.fn();

        try {
          await deployViaGitPush({ owner: OWNER, repo: REPO, token: TOKEN, onProgress, gitPath: "git", ...COPY });
          expect.fail("Expected to throw");
        } catch (err: unknown) {
          const error = err as Error;
          expect(error.message).toContain("video1.mp4");
          expect(error.message).toContain("video2.mp4");
          expect(error.message).not.toContain("small.html");
        }
      });

      it("aborts before any git operations when site files exceed limit", async () => {
        const HUNDRED_MB = 100 * 1024 * 1024;
        mockListSiteFilesWithSizes.mockResolvedValue([
          { path: "huge.bin", size: HUNDRED_MB + 1 },
        ]);

        const onProgress = vi.fn();

        try {
          await deployViaGitPush({ owner: OWNER, repo: REPO, token: TOKEN, onProgress, gitPath: "git", ...COPY });
        } catch {
          // Expected
        }

        // No git commands should have been called
        expect(mockExecuteBinary).not.toHaveBeenCalled();
      });
    });
  });
});
