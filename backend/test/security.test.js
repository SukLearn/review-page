import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  cleanText,
  rich,
  safeFileName,
  stripControlChars,
} from "../src/utils.js";
import { sniffImageFormat } from "../src/services/images.js";

test("control characters are stripped, line breaks and tabs kept", () => {
  assert.equal(
    stripControlChars("a\u0000b\u0007c\u001b[31md\u007f"),
    "abc[31md",
  );
  assert.equal(
    stripControlChars("line 1\nline 2\r\n\tindented"),
    "line 1\nline 2\r\n\tindented",
  );
  assert.equal(cleanText("  nul\u0000byte  "), "nulbyte");
  assert.equal(rich("<p>x\u0000y</p>"), "<p>xy</p>");
});

test("uploaded file names are reduced to a safe display name", () => {
  assert.equal(safeFileName("../../../../tmp/evil.php.png"), "evil.php.png");
  assert.equal(safeFileName("..\\..\\..\\evil.png"), "evil.png");
  assert.equal(
    safeFileName("evil\r\nX-Injected: 1.png"),
    "evilX-Injected: 1.png",
  );
  // Right-to-left override would display "photo\u202egnp.exe" as "photoexe.png".
  assert.equal(safeFileName("photo\u202egnp.exe"), "photognp.exe");
  assert.equal(safeFileName("a\u0001\u0007\u001b[31mred.png"), "a[31mred.png");
  assert.equal(safeFileName("zero\u200bwidth\ufeff.jpg"), "zerowidth.jpg");
  assert.equal(safeFileName("სურათი.png"), "სურათი.png");
  const long = safeFileName(`${"a".repeat(400)}.jpeg`);
  assert.equal(long.length, 120);
  assert.ok(long.endsWith(".jpeg"));
  assert.equal(safeFileName(""), "image");
  assert.equal(safeFileName("../"), "image");
});

test("image formats are identified by magic bytes, not by name or MIME type", async () => {
  const make = (format) =>
    sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } })
      [format]()
      .toBuffer();
  assert.equal(sniffImageFormat(await make("jpeg")), "jpeg");
  assert.equal(sniffImageFormat(await make("png")), "png");
  assert.equal(sniffImageFormat(await make("webp")), "webp");
  assert.equal(
    sniffImageFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    null,
  );
  assert.equal(sniffImageFormat(Buffer.from("GIF89a<html><script>")), null);
  assert.equal(
    sniffImageFormat(Buffer.from("<?php system($_GET['c']); ?>")),
    null,
  );
  assert.equal(sniffImageFormat(Buffer.from([0xff, 0xd8])), null); // too short
});

test("disallowed image decoders are blocked process-wide", async () => {
  // Importing images.js above applied sharp.block(); TIFF must no longer decode.
  const tiff = await sharp({
    create: { width: 4, height: 4, channels: 3, background: "#000" },
  })
    .tiff()
    .toBuffer();
  await assert.rejects(sharp(tiff).metadata(), /unsupported image format/i);
});
