import { describe, expect, it, vi } from "vitest";
import { fitWithin, SHRINK_MAX_PX, SHRINK_OVER_BYTES, shrinkPhoto } from "./shrink-photo";

const photo = (size: number, name = "IMG_1.jpeg", type = "image/jpeg") =>
  new File([new Uint8Array(size)], name, { type });
const jpeg = (size: number) => new Blob([new Uint8Array(size)], { type: "image/jpeg" });
const LARGE = SHRINK_OVER_BYTES + 1;

describe("fitWithin", () => {
  it("scales the longest side down and keeps the shape", () => {
    expect(fitWithin(6048, 8064, SHRINK_MAX_PX)).toEqual({ width: 1920, height: 2560 });
    expect(fitWithin(8064, 6048, SHRINK_MAX_PX)).toEqual({ width: 2560, height: 1920 });
  });
  it("never enlarges, and never rounds a side to zero", () => {
    expect(fitWithin(800, 600, SHRINK_MAX_PX)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1, 10_000, 100)).toEqual({ width: 1, height: 100 });
  });
});

describe("shrinkPhoto", () => {
  it("leaves small accepted photos alone", async () => {
    const encode = vi.fn();
    const file = photo(SHRINK_OVER_BYTES);
    expect(await shrinkPhoto(file, { accepted: true, encode })).toBe(file);
    expect(encode).not.toHaveBeenCalled();
  });

  it("replaces a large photo with the smaller JPEG", async () => {
    const out = await shrinkPhoto(photo(LARGE, "scan.v2.png", "image/png"), {
      accepted: true,
      encode: async () => jpeg(1000),
    });
    expect(out).toMatchObject({ name: "scan.v2.jpg", type: "image/jpeg", size: 1000 });
  });

  it("converts an unaccepted photo even when it is small or has no type", async () => {
    for (const type of ["image/heic", ""]) {
      const out = await shrinkPhoto(photo(10, "IMG_2.HEIC", type), {
        accepted: false,
        encode: async () => jpeg(50),
      });
      expect(out).toMatchObject({ name: "IMG_2.jpg", type: "image/jpeg", size: 50 });
    }
  });

  it("keeps the original when it cannot be decoded or would not get smaller", async () => {
    const file = photo(LARGE);
    const fail = async () => {
      throw new Error("cannot decode");
    };
    expect(await shrinkPhoto(file, { accepted: true, encode: fail })).toBe(file);
    expect(await shrinkPhoto(file, { accepted: true, encode: async () => null })).toBe(file);
    expect(await shrinkPhoto(file, { accepted: true, encode: async () => jpeg(LARGE) })).toBe(file);
  });

  it("does not try to decode empty files or files that are not images", async () => {
    const encode = vi.fn();
    const pdf = photo(10, "bill.pdf", "application/pdf");
    const empty = photo(0);
    expect(await shrinkPhoto(pdf, { accepted: false, encode })).toBe(pdf);
    expect(await shrinkPhoto(empty, { accepted: true, encode })).toBe(empty);
    expect(encode).not.toHaveBeenCalled();
  });
});
