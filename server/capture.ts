import sharp from "sharp";
import { reader } from "./network.ts";
import { crawl } from "../shared/capture.ts";
import type { Page } from "../src/model.ts";
export { extract, wordpress } from "../shared/capture.ts";

async function convert(data: Uint8Array) {
  const out = await sharp(data, { limitInputPixels: 50000000 })
    .rotate()
    .resize({
      width: 1920,
      height: 1920,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 78 })
    .toBuffer();
  return "data:image/webp;base64," + out.toString("base64");
}
export async function capture(
  value: string,
  signal: AbortSignal,
  progress: (msg: string) => void,
  limit = 50,
  client = reader(signal),
  onPage?: (page: Page, origin: string, styles?: string[]) => void,
) {
  return crawl(value, signal, progress, limit, client, convert, onPage);
}
