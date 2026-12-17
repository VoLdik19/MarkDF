import { describe, expect, it } from "vitest";
import { compareCells, detectDelimiter, parseCsv } from "../src/viewers/csv/csv-parse";

describe("csv", () => {
  it("parses quotes, escapes and embedded newlines", () => {
    expect(parseCsv('a,b\n"x, y","he said ""hi"""\n"multi\nline",z')).toEqual([
      ["a", "b"],
      ["x, y", 'he said "hi"'],
      ["multi\nline", "z"],
    ]);
  });
  it("handles CRLF and trailing newline", () => {
    expect(parseCsv("a,b\r\n1,2\r\n")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsv("")).toEqual([]);
  });
  it("detects delimiters", () => {
    expect(detectDelimiter("a;b;c\n1;2;3")).toBe(";");
    expect(detectDelimiter("a\tb", "x.tsv")).toBe("\t");
    expect(detectDelimiter("plain")).toBe(",");
  });
  it("sorts numbers numerically and text naturally", () => {
    expect(["10", "9", "100"].sort(compareCells)).toEqual(["9", "10", "100"]);
    expect(["b2", "b10", "a1"].sort(compareCells)).toEqual(["a1", "b2", "b10"]);
    expect(["2,5", "1,5"].sort(compareCells)).toEqual(["1,5", "2,5"]);
  });
});
