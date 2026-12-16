# CSS team Builder

This module turns a team member’s request into a proposed Foldmark edit. The editor still validates and previews the proposal. Only the person in the editor can apply it. The Worker cannot publish or change a site by itself.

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
