# CSS team Builder

This module turns a team member’s request into a proposed Foldmark edit. The editor still validates and previews the proposal. Only the person in the editor can apply it. The Builder cannot publish. A separate team workspace API releases only a reviewed revision with explicit editor approval.

## Building and deployment

Run these commands from the Foldmark folder after installing the project dependencies.

```sh
node --test tests/worker.test.mjs
node worker/build.mjs
```

The second command writes the ES module to `../work/worker.mjs`. Rebuild when changing the supported operations in `studio/planner.js`. The build extracts a strict OpenAI JSON schema and instructions from the same operation definitions used by the editor.

Deploy the module to the designated API Worker. If it also serves the site, bind the public build directory as `ASSETS`. The API accepts same-origin calls and cross-origin calls from the exact public Foldmark editor under Columbia Software Solutions. If the editor moves, update the allowed origin before rebuilding.

Set two **separate** secrets on the Worker. Standard Worker secrets and Secrets Store bindings both work.

- `OPENAI_API_KEY` is a project key authorized to call Chat Completions with `gpt-5.4-mini`. Keep this key in Cloudflare.
- `FOLDMARK_TEAM_CODE` is a separate random code for the leadership demo. Use 24 or more random letters and digits. The Worker accepts 8 to 128 printable ASCII characters without spaces. Share the team code privately and rotate it after the demonstration.

Do not place secrets in HTML, URLs, version control, screenshots, logs or the OpenAI request body. People who know the team code can use the project’s API credits. For a larger pilot, switch to individual user authentication and configure a spending control appropriate for the project.

## Behavior and checks

- `GET /api/status` reports whether both secret bindings are present. It cannot verify the OpenAI project’s access or available credits.
- The editor posts a prompt and site outline to `/api/plan`. It sends the team code only in the `X-Team-Code` header. The Worker passes the selected content and an allowlist of structural details to OpenAI. Avoid including confidential information in website copy or requests.
- Calls are capped at 1,800 completion tokens and time out after 30 seconds. Local throttles limit planning to 10 requests per minute per IP and 40 per minute per Worker isolate. These throttles reset across isolates and deployments. An optional Cloudflare rate limiter binding named `FOLDMARK_RATE_LIMIT` adds a per-IP check.
- To verify the complete setup, select a sample headline and request “Make this headline italic and move it to the right.” Confirm that the proposal affects that headline, discard it, then verify that a wrong code cannot create a plan. A status response alone does not exercise the provider.
- When access is unavailable, the editor’s local commands and visual controls still work without OpenAI.

## CSS workspace

Run `node worker/build.mjs --release` to regenerate the deployable module `worker/foldmark-worker.mjs`. Keep this module in sync with the source. The static Worker receives only the generated `pages-dist/index.html`. The separate foldmark-builder Worker receives the ES module and keeps its existing server-side secrets. Bind the dedicated D1 database as `FOLDMARK_DB` on that Worker. Tables are created on first use. No cloud access is required for local editing or on-device practice.

- POST `/api/cloud` requires the team code and a random project key. Save, share, publish, restore, revoke, unpublish and delete use the last seen version to reject conflicting writes. A key cannot be recovered by listing other people's projects.
- POST `/api/view` accepts a revocable review or live token. POST `/api/feedback` accepts a review token. Link access is not identity verification. Pending reviews have a maximum of 50 comments. A decision locks feedback. Replacing a review discards its comments, and publishing retires the review link.
- Storage holds one saved private draft, the current review, and at most two releases per workspace. The demo is capped at 256 workspaces, 350 MB of document payloads and 6 MB per upload. A team code and workspace key together authorize deletion. The demo has no per-user roles.
- POST `/api/import` accepts public HTTPS HTML from the CSS website and any exact hostnames listed in the optional comma-separated `FOLDMARK_IMPORT_HOSTS` variable. Only add approved public hosts. When photo copying is on, the editor may ask for up to ten image files per request from the exact same approved origin. Only static JPEG, PNG and WebP paths are accepted. No cookies, query strings or redirects are used for these requests. Each batch stops after eight seconds or 4 MB of image bytes. Saved HTML and local media can be imported without a relay.
