import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../../assets/manifest.json", import.meta.url), "utf8"));
const hosts: string[] = manifest.network.hosts;

describe("network hosts", () => {
  // A loopback host with no port reaches every service on the person's computer.
  it("lists the local node only with its ports", () => {
    expect(hosts).not.toContain("127.0.0.1");
    expect(hosts).not.toContain("localhost");
    expect(hosts).toEqual(expect.arrayContaining(["127.0.0.1:5001", "localhost:5001", "*.ipfs.localhost:8080"]));
  });
});
