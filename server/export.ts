import { readFileSync } from "node:fs";
import { bundle as assemble } from "../shared/bundle.ts";
import type { Site } from "../src/model.ts";

export function bundle(site: Site) {
  const templates = Object.fromEntries(
    ["render.ts", "worker.mjs", "build.mjs", "verify.mjs", "preview.mjs"].map(
      (name) => [
        name,
        readFileSync(new URL("../kit/" + name, import.meta.url), "utf8"),
      ],
    ),
  );
  return assemble(site, templates);
}
