import {
  blank,
  project,
  sampleOrigin,
  schema,
  pageSchema,
  type Site,
  type Page,
} from "./model.ts";
export function sample() {
  const pages = [
    "Welcome to Harbor House",
    "Our programs",
    "Volunteer with us",
    "Spring at the garden",
    "Summer reading club",
    "After-school tutoring",
  ].map((h1, i) => ({
    ...blank(
      ["/", "/programs", "/volunteer", "/news/spring", "/reading", "/tutoring"][
        i
      ],
    ),
    h1,
    title: h1,
    post: i === 3,
    body: [
      "A place to learn, grow and belong. We bring neighbors together through free programs for children and families on the Lower East Side.",
      "From after-school tutoring to weekend gardening, every program is free and open to neighborhood families.",
      "Share your time with our community. Our tutors and garden helpers meet on Saturdays at 10 am.",
      "Neighbors planted our first tomato seedlings on Saturday. Come back in June for a family picnic.",
      "Meet on the library steps on Thursdays at 4 pm. Bring a book or borrow one from our shelf.",
      "Our tutors work one-on-one with young readers every Tuesday at 3 pm.",
    ][i],
  }));
  const canvas = document.createElement("canvas");
  canvas.width = 1000;
  canvas.height = 440;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#f4e3c4";
  c.fillRect(0, 0, 1000, 440);
  c.fillStyle = "#ffa559";
  c.beginPath();
  c.arc(660, 150, 90, 0, Math.PI * 2);
  c.fill();
  for (let i = 0; i < 11; i++) {
    const x = i * 100,
      y = 105 + ((i * 73) % 150);
    c.fillStyle = ["#366058", "#bd6040", "#f3b865", "#608578"][i % 4];
    c.fillRect(x, y, 98, 340);
    for (let j = 0; j < 8; j++) {
      c.fillStyle = j % 3 ? "#f8e9c3" : "#213f41";
      c.fillRect(
        x + 16 + 42 * (j % 2),
        y + 17 + 58 * Math.floor(j / 2),
        23,
        33,
      );
    }
  }
  for (let i = 0; i < 19; i++) {
    c.fillStyle = ["#77a071", "#254c40", "#457563"][i % 3];
    c.beginPath();
    c.arc(i * 60, 438 - ((i * 33) % 65), 78, 0, Math.PI * 2);
    c.fill();
  }
  pages[0].images.push({ src: canvas.toDataURL(), alt: "" });
  pages[0].links = pages
    .slice(1)
    .map((p) => ({ label: p.h1, url: sampleOrigin + p.path }));
  pages[0].links.push({
    label: "Donate",
    url: "https://giving.example/harbor-house",
  });
  const site = project(sampleOrigin, [
    ...pages,
    { ...blank("/classes"), strategy: "redirect", destination: "/programs" },
  ]);
  return { ...site, name: "Harbor House", color: "#206252", serif: true };
}
export function download(data: Blob, name: string) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(data);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
export async function photo(file: Blob) {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1440 / Math.max(bmp.width, bmp.height));
  canvas.width = bmp.width * scale;
  canvas.height = bmp.height * scale;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const result = canvas.toDataURL("image/webp", 0.8);
  if (result.length > 2500000) throw Error("Please try a smaller image.");
  return result;
}
export async function call(
  path: string,
  data: unknown,
  onProgress?: (s: string) => void,
  signal?: AbortSignal,
  onPage?: (page: Page, origin: string, styles?: string[]) => void,
) {
  if (import.meta.env.MODE === "pages") {
    const { hosted } = await import("./hosted.ts");
    return hosted(path, data, onProgress, signal, onPage);
  }
  const res = await fetch("/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal,
  });
  if (res.headers.get("content-type") === "application/zip")
    return { file: await res.blob() };
  if (!res.ok || !res.body)
    throw Error("The importer is unavailable. Reopen Site Move Kit.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const pending: string[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = value.split("\n");
    for (const [i, line] of lines.entries()) {
      pending.push(line);
      if (i === lines.length - 1) break;
      const result = JSON.parse(pending.join(""));
      pending.length = 0;
      if (result.page)
        onPage?.(pageSchema.parse(result.page), result.origin, result.styles);
      if (result.error) throw Error(result.error);
      if (result.message) onProgress?.(result.message);
      if (result.site) return { site: schema.parse(result.site) };
      if (result.token) return { token: String(result.token) };
    }
  }
  throw Error("Could not finish. Please try again.");
}
export function save(site: Site) {
  const file = new Blob([JSON.stringify(site)], { type: "application/json" });
  if (!schema.safeParse(site).success || file.size > 55000000) {
    alert(
      "This draft cannot be reopened yet. Check unfinished links and reduce large photos before saving.",
    );
    return false;
  }
  download(file, "website.move.json");
  return true;
}
