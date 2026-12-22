import { describe, expect, it } from "vitest";
import { VersionTracker } from "../src/services/version-tracker";

describe("VersionTracker", () => {
  let mtime = 1;
  const tracker = new VersionTracker(async () => mtime);

  it("marks a tab stale once another one writes the file", async () => {
    await tracker.record("a", "C:/x.md");
    await tracker.record("b", "C:/x.md");
    expect(await tracker.isStale("a", "C:/x.md")).toBe(false);
    mtime = 2;
    await tracker.record("b", "C:/x.md");
    expect(await tracker.isStale("a", "C:/x.md")).toBe(true);
    expect(await tracker.isStale("b", "C:/x.md")).toBe(false);
  });

  it("lists other tabs of the same file and forgets closed ones", () => {
    expect(tracker.others("b", "c:\\x.md")).toEqual(["a"]);
    tracker.forget("a");
    expect(tracker.others("b", "C:/x.md")).toEqual([]);
  });
});
