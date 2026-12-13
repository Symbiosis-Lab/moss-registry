/**
 * E2E Tests for Matters Plugin using moss CLI
 *
 * These tests verify the Matters plugin works correctly when invoked through
 * the moss CLI, testing real-world scenarios.
 *
 * The Matters plugin has capabilities:
 * - process: Syncs articles from Matters.town during build
 * - publish_copy: posts copies of the site's posts to Matters after a publish
 *
 * Requirements:
 * - moss binary (MOSS_BINARY, else `moss` on PATH)
 * - Plugin built (npm run build)
 * - Display server available (xvfb-run on Linux CI)
 *
 * Note: Tests verify graceful handling when not authenticated.
 * Full integration tests with real Matters API require authentication.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execSync, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";

// Path to the moss binary: the MOSS_BINARY env var, else `moss` on PATH
const MOSS_BINARY = process.env.MOSS_BINARY || "moss";

// Path to plugin dist
const PLUGIN_DIST = path.join(__dirname, "../dist");

// Test fixture directory
let testDir: string;
let fixtureCounter = 0;

/**
 * Create a test fixture directory with optional configuration
 */
function createFixture(options: {
  withGit?: boolean;
  withRemote?: string;
  withPlugin?: boolean;
  withMattersConfig?: Record<string, unknown>;
  content?: Record<string, string>;
}): string {
  const fixtureName = `moss-matters-e2e-${Date.now()}-${fixtureCounter++}`;
  const fixturePath = path.join(testDir, fixtureName);
  fs.mkdirSync(fixturePath, { recursive: true });

  // Create content files
  const defaultContent = {
    "index.md": "# Hello World\n\nThis is a test site.",
    "posts/article1.md": `---
title: Test Article
date: 2024-01-01
tags:
  - test
---

# Test Article

This is a test article for Matters plugin testing.
`,
  };

  const content = options.content || defaultContent;
  for (const [filename, fileContent] of Object.entries(content)) {
    const filePath = path.join(fixturePath, filename);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, fileContent);
  }

  // Initialize git if requested
  if (options.withGit) {
    execSync("git init", { cwd: fixturePath, stdio: "pipe" });
    execSync("git config user.email 'test@example.com'", {
      cwd: fixturePath,
      stdio: "pipe",
    });
    execSync("git config user.name 'Test User'", {
      cwd: fixturePath,
      stdio: "pipe",
    });
    execSync("git add .", { cwd: fixturePath, stdio: "pipe" });
    execSync('git commit -m "Initial commit"', {
      cwd: fixturePath,
      stdio: "pipe",
    });

    if (options.withRemote) {
      execSync(`git remote add origin ${options.withRemote}`, {
        cwd: fixturePath,
        stdio: "pipe",
      });
    }
  }

  // Install plugin if requested
  if (options.withPlugin) {
    const mossDir = path.join(fixturePath, ".moss");
    const pluginsDir = path.join(mossDir, "plugins");
    const mattersPluginDir = path.join(pluginsDir, "matters");

    fs.mkdirSync(mattersPluginDir, { recursive: true });

    // Copy plugin files
    const pluginFiles = ["main.bundle.js", "manifest.json", "icon.svg"];
    for (const file of pluginFiles) {
      const src = path.join(PLUGIN_DIST, file);
      const dest = path.join(mattersPluginDir, file);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dest);
      }
    }

    // Write plugin config if provided
    if (options.withMattersConfig) {
      const configPath = path.join(mattersPluginDir, "config.json");
      fs.writeFileSync(
        configPath,
        JSON.stringify(options.withMattersConfig, null, 2)
      );
    }
  }

  return fixturePath;
}

/**
 * Run moss CLI and return stdout/stderr
 */
function runMoss(
  args: string[],
  options?: { cwd?: string; timeout?: number }
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve) => {
    const proc = spawn(MOSS_BINARY, args, {
      cwd: options?.cwd || testDir,
      timeout: options?.timeout || 30000,
      env: {
        ...process.env,
        CI: "true",
      },
    });

    let stdout = "";
    let stderr = "";

    proc.stdout?.on("data", (data) => {
      stdout += data.toString();
    });

    proc.stderr?.on("data", (data) => {
      stderr += data.toString();
    });

    proc.on("close", (code) => {
      resolve({ stdout, stderr, code: code ?? 1 });
    });

    proc.on("error", (err) => {
      stderr += err.message;
      resolve({ stdout, stderr, code: 1 });
    });
  });
}

/** The folder `moss build --json` reports it built into. */
function builtSite(stdout: string): string {
  const line = stdout.split("\n").find((l) => l.startsWith('{"output"'));
  if (!line) throw new Error(`moss build --json printed no output line:\n${stdout}`);
  return JSON.parse(line).output;
}

describe("Matters Plugin E2E Tests", () => {
  beforeAll(async () => {
    // Verify moss binary exists
    const found = MOSS_BINARY.includes(path.sep)
      ? fs.existsSync(MOSS_BINARY)
      : (() => {
          try {
            execSync(`command -v ${MOSS_BINARY}`, { stdio: "pipe" });
            return true;
          } catch {
            return false;
          }
        })();
    if (!found) {
      throw new Error(
        `moss binary not found at ${MOSS_BINARY}. ` +
          `Set the MOSS_BINARY environment variable or install moss.`
      );
    }

    // Verify plugin dist exists
    if (!fs.existsSync(PLUGIN_DIST)) {
      throw new Error(
        `Plugin dist not found at ${PLUGIN_DIST}. Run 'npm run build' first.`
      );
    }

    // Create temp directory
    testDir = fs.mkdtempSync(path.join(os.tmpdir(), "moss-matters-e2e-"));
  });

  afterAll(() => {
    if (testDir && fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  describe("Plugin discovery", () => {
    it("has correct manifest structure", () => {
      const fixture = createFixture({ withPlugin: true });

      const manifestPath = path.join(
        fixture,
        ".moss",
        "plugins",
        "matters",
        "manifest.json"
      );
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));

      expect(manifest.name).toBe("matters");
      expect(manifest.capabilities).toContain("process");
      expect(manifest.contributes.channel.syndication.forms).toEqual(["short", "long"]);
      expect(manifest.domain).toBe("matters.town");
      expect(manifest.entry).toBe("main.bundle.js");
    });

    it("plugin files are copied correctly", () => {
      const fixture = createFixture({ withPlugin: true });

      const pluginDir = path.join(fixture, ".moss", "plugins", "matters");
      expect(fs.existsSync(path.join(pluginDir, "manifest.json"))).toBe(true);
      expect(fs.existsSync(path.join(pluginDir, "main.bundle.js"))).toBe(true);
    });
  });

  /**
   * Process Hook Tests
   *
   * The process hook syncs articles from Matters.town.
   * Without authentication, it should gracefully handle the missing auth
   * and continue with the build (or show auth prompt).
   */
  describe("Process hook (with --wait-plugins)", () => {
    it(
      "builds with matters plugin - handles missing auth gracefully",
      async () => {
        const fixture = createFixture({
          withPlugin: true,
          content: {
            "index.md": "# My Blog\n\nWelcome!",
            "posts/hello.md": `---
title: Hello World
date: 2024-01-01
---

Hello from my blog!
`,
          },
        });

        // Build with plugins - process hook will run
        const { stdout, stderr, code } = await runMoss(
          ["build", fixture, "--wait-plugins", "--allow-plugins", "--json"],
          { timeout: 60000 }
        );

        const output = stdout + stderr;

        // Compilation should succeed (plugin handles auth gracefully)
        // The site should be generated regardless of Matters sync status
        expect(code).toBe(0);

        expect(fs.existsSync(path.join(builtSite(stdout), "index.html"))).toBe(true);

        // The plugin's process hook ran and ended without an account
        expect(output).toContain("[plugin matters] process done");
      }
    );

    it(
      "shows waiting messages for process hook",
      async () => {
        const fixture = createFixture({
          withPlugin: true,
          content: {
            "index.md": "# Test\n\nContent",
          },
        });

        const { stdout, stderr, code } = await runMoss(
          ["build", fixture, "--wait-plugins", "--allow-plugins", "--json"],
          { timeout: 60000 }
        );

        const output = stdout + stderr;

        expect(code).toBe(0);
        expect(output).toContain("Waiting for plugin process hooks");
      }
    );
  });

  /**
   * Build Integration Tests
   *
   * Tests that the plugin doesn't break normal build flow.
   */
  describe("Build integration", () => {
    it(
      "build completes when the Matters plugin has no account",
      async () => {
        const fixture = createFixture({
          withPlugin: true,
          withMattersConfig: {},
          content: {
            "index.md": "# Blog\n\nWelcome to my blog.",
          },
        });

        const { stdout, stderr, code } = await runMoss(
          ["build", fixture, "--wait-plugins", "--allow-plugins", "--json"],
          { timeout: 60000 }
        );

        // Build should still complete successfully
        expect(code).toBe(0);

        expect(fs.existsSync(path.join(builtSite(stdout), "index.html"))).toBe(true);
      }
    );
  });
});
