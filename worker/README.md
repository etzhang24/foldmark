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

- `OPENAI_API_KEY` is a project key authorized to call Chat Completions with `gpt-6.2-sol`. Keep this key in Cloudflare.
- `FOLDMARK_TEAM_CODE` is a separate random code for the leadership demo. Use 24 or more random letters and digits. The Worker accepts 8 to 128 printable ASCII characters without spaces. Share the team code privately and rotate it after the demonstration.

Do not place secrets in HTML, URLs, version control, screenshots, logs or the OpenAI request body. People who know the team code can use the project’s API credits. For a larger pilot, switch to individual user authentication and configure a spending control appropriate for the project.

## Behavior and checks

- `GET /api/status` reports the configured model and whether both secret bindings are present. It cannot verify the OpenAI project’s access or available credits.
- `POST /api/plan` receives the team code in the `X-Team-Code` header. Text-only requests send the prompt, selected content and a filtered site outline to OpenAI. The Worker returns validated operations. Builder can only apply a proposal to the draft after the editor chooses **Apply changes**.
- **Review desktop and phone previews** is enabled by default in Team AI. Each visual request also sends two JPEG images of the visitor-facing draft, layout measurements and a summary of attempted edits to OpenAI. Visible names, unpublished copy and photos can appear in these images. Use only material approved for sharing. Clear the checkbox before sending a text-only request. **Builder → Check layout** runs entirely in the browser.
- The browser coordinates up to three model calls per visual request. It renders the candidate after each edit so Sol can inspect both sizes again. Each call returns a short observation and a list of changes, which can be empty. The third pass is read-only. The Worker rejects operations on a final pass. The editor keeps draft and candidate separate until the user applies the proposal.
- Each call uses low reasoning effort, a 4,096-token completion limit including reasoning, a 45-second request timeout and `store: false`. Each image data URL is limited to 620,000 characters. Local throttles limit planning to 10 calls per minute per IP and 40 per minute per Worker isolate. These throttles reset across isolates and deployments. An optional Cloudflare rate limiter binding named `FOLDMARK_RATE_LIMIT` adds a per-IP check.
- To verify the setup with a real model call, select a sample heading, enable Team AI and request “Make this heading easier to read on a phone. Keep the wording and desktop layout.” Inspect both previews, check the observations, then discard the proposal and confirm the original draft is unchanged. Repeat with visual review off for a text-only change. An invalid code should fail before model access. The local controls still work without OpenAI.

## CSS workspace

Run `node worker/build.mjs --release` to regenerate the deployable module `worker/foldmark-worker.mjs`. Keep this module in sync with the source. The static Worker receives only the generated `pages-dist/index.html`. The separate foldmark-builder Worker receives the ES module and keeps its existing server-side secrets. Bind the dedicated D1 database as `FOLDMARK_DB` on that Worker. Tables are created on first use. No cloud access is required for local editing or on-device practice.

- POST `/api/cloud` requires the team code and a random project key. Save, share, publish, restore, revoke, unpublish and delete use the last seen version to reject conflicting writes. A key cannot be recovered by listing other people's projects.
- POST `/api/view` accepts a revocable review or live token. POST `/api/feedback` accepts a review token. Link access is not identity verification. Pending reviews have a maximum of 50 comments. A decision locks feedback. Replacing a review discards its comments, and publishing retires the review link.
- Storage holds one saved private draft, the current review, and at most two releases per workspace. The demo is capped at 256 workspaces, 350 MB of document payloads and 6 MB per upload. A team code and workspace key together authorize deletion. The demo has no per-user roles.
- POST `/api/import` accepts public HTTPS HTML from the CSS website and any exact hostnames listed in the optional comma-separated `FOLDMARK_IMPORT_HOSTS` variable. Only add approved public hosts. When photo copying is on, the editor may ask for up to ten image files per request from the exact same approved origin. Only static JPEG, PNG and WebP paths are accepted. No cookies, query strings or redirects are used for these requests. Each batch stops after eight seconds or 4 MB of image bytes. Saved HTML and local media can be imported without a relay.
