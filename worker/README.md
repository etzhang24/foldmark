# Approved workspaces

Run `node worker/build-access.mjs` and deploy the two generated Worker modules. Use a dedicated D1 database for these two Workers only. Tables use the fmorg_ prefix and are created when needed.

- Deploy `foldmark-login.mjs` to foldmark-login with the database bound as WORKSPACES. Protect this entire Worker with a dedicated Cloudflare Access policy allowing One-time PIN only. The callback uses the verified identity supplied by the Workers runtime. Do not add a public bypass or accept asserted email headers. This Worker has no static asset binding. The sign-in hostname and callback origin are fixed in signin.mjs.
- Deploy `foldmark-reader.mjs` to foldmark-reader with the same WORKSPACES binding. Set FOLDMARK_REVIEWERS to a comma-separated list of exact verified reviewer emails. No reviewers are eligible if this variable is unset. Bind BROWSER for optional dynamic page capture. Keep deployed Workers’ outbound IP checks enabled. Do not expose the reader on localhost. The preflight endpoint is public. The service authenticates browser-bound ticket exchange and checks membership at read, load and save. Do not deploy the internal reader.mjs by itself.
- Use `node build.mjs --pages` and upload pages-dist/index.html to foldmark. Hosts are pinned in studio/workspace.js, worker/signin.mjs and worker/workspace.mjs. The old builder's import endpoint requires the existing team code. Keep that secret separate from staff access.
- One-use tickets last 90 seconds. Bearer sessions expire after four hours, stay in tab session storage and can be revoked on sign-out. Browser verification is separate from permission to use a site. Suspending a grant blocks future server requests under that grant. Downloaded files cannot be recalled. Staff can opt in to sharing, subject to reviewer confirmation. Retain only operationally necessary application information.
- Run `node --test tests/*.test.mjs` for local checks. The access tests use simulated identity callbacks, SQLite transactions, and mocked site fetches.

## Test the complete workflow locally

Use Node 24 or newer and the project dependencies. Install the optional test runner with `npm install --no-save --ignore-scripts jsdom@26.1.0`. Run `node worker/build-access.mjs`, `npm run build:pages` and `node tests/onboarding.cjs`. This exercises the compiled editor and reader, the standalone site Worker, and two independent SQLite databases. The sign-in identity, network, DNS and host provisioning are simulated. The test does not contact production or use real credentials.

## Private staging

Build with `node build-preview.mjs` and deploy only the contents of `preview-dist` as static assets to the separate `foldmark-preview` Worker. It has no database binding, login cookies or API keys. Deploy `worker/foldmark-reader.mjs` (rebuilt with `node worker/build-access.mjs`) to the existing reader, retaining its bindings and reviewer variable. Then deploy the updated editor. The login Worker is unchanged.

The editor manages snapshots via authenticated /api/org actions. The viewer only calls /api/preview, which checks the read-only credential and the current membership of its issuer. Private passes also require an active underlying session. Guest credentials last at most seven days and apply to a single staged version. The read API accepts credentials only in the request body and returns no-store responses. The viewer clears tokens from the URL and checks access on focus or every 30 seconds while visible. Each imported page is sanitized again and sandboxed without scripts or forms. Avoid logging payloads, tokens or URLs with fragments.

Stage tables are created on demand in the existing WORKSPACES database. Files are copied in the same D1 transaction as the version check. Only the last five staged versions per site are retained, including when staging is off. Neither restoring a snapshot nor disabling the viewer overwrites a shared draft. To roll back a release, restore the prior editor and reader deployments and disable the viewer. Keep all draft and snapshot tables intact.

## Nonprofit-owned production

The guided setup uses the [standalone Worker](../launch/README.md) in the nonprofit’s own account. Cloudflare copies the launch directory into their Git account, asks for FOLDMARK_CODE and provisions a new D1 database. The owner confirms the workers.dev host after signed discovery or manual entry. The pairing window lasts an hour. Pairing requires a named applicant. The guided path needs no account tokens or DNS privileges.

The reader signs releases with the derived credential in fmdelivery_connections. Treat that field as a secret and avoid logging bodies. Signed responses prove that the chosen host is connected. Discovery supplies a suggestion and grants no access. Signed releases expire in 90 seconds and the host checks the previously installed release in its transaction. Never disable the workers.dev address. For the CSS workers.dev subdomain, bind [the private public web Worker](../egress/README.md) as PUBLIC_WEB on foldmark-reader. It uses global_fetch_strictly_public to check each public site through its normal access controls. Other accounts use ordinary public fetch. The helper is unnecessary when the reader is itself deployed with that flag. Keep credentials and the separate hosting D1 database out of the CSS workspace.

### Advanced Pages connection

The nonprofit runs a separate Cloudflare Pages project in its account. The [hosting kit](../hosting/SETUP.md) is embedded into the editor at build time with only the site ID substituted. Configure the build key in the production build environment. Use the app’s Live site dialog for pairing with the production project. No additional CSS Worker or Pages project is required per organization.

Only a named, approved applicant may take initial ownership of the connection. They designate publishers by exact email. Publishing also requires active workspace membership. The reader checks the project’s public installation marker on the main Pages hostname before accepting a release and checks it again to report the deployed ID. A successful hook request alone does not establish deployment. Do not redirect the pages.dev address away from the marker. Test the site under its custom domain independently.

The build-only API accepts a dedicated bearer key. It can return only the current static release for one site or the initial setup response. D1 stores a digest of the key and the deploy hook URL, which is a secret. Restrict database access, avoid request-body logging and revoke the hook in Pages when retiring a connection. Keep a backup of each release under the nonprofit’s control. Disconnection deletes the integration credentials and archives in Foldmark, leaving the deployed Pages project online.

# Foldmark

[Open Foldmark](https://foldmark.columbia-software-solutions.workers.dev/) to request a nonprofit website workspace from Columbia Software Solutions (CSS). Existing invitation links open the same sign-in process. A URL or an email address alone grants no editing privileges.

## Request access

1. Choose **Continue with email**. Verify your address with the one-time code Cloudflare sends to your inbox. Google Workspace, Microsoft and other email providers can receive the code.
2. Enter your nonprofit’s name and public homepage. You may request access for everyone on a staff-only email domain. Use individual requests for shared providers, volunteers or domains that include people outside your team.
3. CSS checks your connection to the website and reviews the request. Sign in again to check its status. No DNS change is required. This release does not send decision emails.
4. Once approved, **Open workspace** loads your team’s last save or imports your approved homepage. Staff on an approved domain automatically see their site after verifying their own email.

## Update the shared draft

Click text to type, or select a photo to replace it. Drag the blue handle to move an element and its corner to resize it. **Find** locates elements by their wording. **Add** inserts a heading, paragraph, button or photo. **Pages** imports other pages on the same approved host. The bare address and its www alias are treated as one site. Other subdomains require their own approval. Keep projects below 24 pages and 12 MB of saved data.

Choose **Save for team** to commit the draft, then **Home** to return to the workspace list. Other staff can reopen the saved version. A conflicting save is rejected. Download your local edits before reopening a newer team version. **Export** offers an editable HTML backup, a way to reopen that backup for the same website, and a static ZIP. Treat downloaded files as copies outside Foldmark’s access controls. Old browser-only drafts remain on their original device and are never auto-uploaded.

Your original website stays unchanged. Check the phone preview and **Review** before exporting. Some styles, fonts and images still depend on the original servers. Source scripts, submissions and payments are inactive. Reconnect live services on a staging host before publishing. Only upload information authorized for sharing with your organization.

## CSS review

Sign in as a designated reviewer to see pending applications. Verify that the requester is authorized for the exact address, independently of their note. Confirm that only trusted staff receive addresses on the proposed email domain before granting team access. If in doubt, limit approval to the individual. Approval for an existing site gives access to its existing shared draft. Pause or restore each grant separately. A person may still qualify through another approved grant. Review authority alone does not grant access to team drafts.

See [Worker setup](worker/README.md) for deployment and access controls.

## Earlier section editor and offline practice

The remaining instructions describe the older standalone section editor. The hosted site uses the approval workflow above. Its previous demo, section editor and direct import links no longer provide public editing access. Existing public review and live links retain their established token-based behavior.

### Run a five-minute practice review

1. Choose **Open editor**. Under **Tasks → Events & signups**, choose **Volunteer morning**. Change the date and time and set **Registration** to **Closed**. The same event changes on Home and Events. Other signups stay open.
2. Try **Preview**. Open Events, check the order, and return to the editor. For a second route, choose **Builder** and try “Move Volunteer morning to January 9 at 2 pm and close registration for that event only.” Check the proposed date and accept or discard it.
3. Choose **Review → Start practice review → Open review**. In the new tab use **Comment or approve** to leave a comment, approve, or request changes. The first decision is final. A revision with changes requested needs a new review.
4. Return to the editor, refresh the review and choose **Publish practice site**. Practice links only work in this browser. Make a second update, approve and publish again, then select **Restore previous release**. This swaps the live copy and keeps the current editing draft intact.

### Work with your team

On the CSS deployment, **Review → Use CSS workspace** accepts the team code without enabling AI. **Save cloud draft** saves the full project, including notes. Keep a copy of the private project key from **Project access & removal**. To move to another browser, use the team code and that key in **Open a draft from another device**. Local changes require another explicit save. Do not store personal or confidential records in the demo.

Use **Create review link** to create a read-only visitor preview with page comments. Anyone with the link can read it, comment or record the first decision. Share it only with the intended reviewer. Only the editor can release the approved copy to a stable public Foldmark URL. Editing the draft after approval requires another review to publish the changes. This service does not connect your custom domain, manage payments or receive form submissions. Use the existing provider's public signup or payment link. 

Private notes, hidden sections, unused records and previous comments stay off the public site. Opt in to show scheduled announcements to reviewers before they start. Published announcements, event archives and button closing dates follow the sharing editor's time zone. Other future sections require a fresh review after their start date. The ZIP uses a different schedule that includes future and expired material and runs in visitors' browsers.

**Update** keeps layout handles off the page. Use Tasks to edit hours, manage staff, check translations, schedule notices, replace photos or work with recurring events. Press **+** beside the page picker for layout choices, including a volunteer page, a searchable English and Spanish resource directory, and services with booking links. **Create a new site** offers nonprofit, business and blank starters.

### Arrange the page yourself

Choose **Open editor → Design** to arrange elements. Select a section, then use **Text**, **Image** or **Button** above the page to add an element.

- **Move and resize.** Select the text or image you want. Drag its blue grip within the section, or focus the grip and use the arrow keys. Drag the side handle to change width or the corner to scale text or resize an image.
- **Change sections.** Open **Style** and choose **Move to another section**. Fields belonging to a collection entry stay inside its card.
- **Check the phone layout.** Switch to **Phone** to adjust positions separately for narrow screens. The wording and images are shared. Check **Desktop** and **Preview** for overlaps, especially after changing the length of a headline. **Auto layout** restores automatic placement for that section in the current view.

Choose **Guide** to try again, or use **Import site → Try a sample import** to switch to a second fictional organization. Restore the previous draft in **History**. Use **Import site → Choose files** to reopen a downloaded editor copy.


## Run the editor

For a ready-to-run copy, [download the standalone editor](https://github.com/etzhang24/foldmark/raw/refs/heads/main/Foldmark.html) and open it in a current browser.

To develop locally, use Node.js 24.14+ and npm. From the root of this fork run

```sh
npm ci
npm run dev
```

Open [the local editor](http://127.0.0.1:4317). For a standalone copy, run `npm run build` and open `dist/index.html` in a current browser. The editor, fonts, example and illustrations are in one file. No account or model is required. The sample is fictional.

## Try a real handoff

1. In the sample, enter **Add photos to board members** in Builder. Review the plan, apply, and open a person's record. Upload a headshot and give it a description.
2. In **Content → Events**, edit an event. Both the homepage and Events use that record. In Preview, set a date after the event. It disappears from both pages while remaining in Content.
3. Try **Create a volunteer page**. Add your approved signup destination, a meeting point, and anything volunteers should bring. A button can be shared across the whole site. Editing one event keeps other registrations intact unless you choose to edit all placements. It can switch to a waitlist URL or show a message after a closing date.
4. Try **Add a Resources collection with Phone and Address; Make Resources searchable**. Add a second text field for a translated description. A visitor can search across the entries. For a business, try **Add a Services collection with Price and Description**.
5. In the top-left project menu, choose **Make a handoff copy**. This creates a private, standalone editor containing this draft. Changes to that copy are independent. Use **Save project file** to exchange a smaller JSON file. Import it later to keep editing.

## Bring an existing site

**Import site** accepts a Foldmark project, a Site Move Kit draft, WordPress XML, pasted HTML, or a batch of saved HTML pages and local JPEG, PNG and WebP files. Select the homepage and the other pages together. An index.html file goes first. Enter the homepage under **Website address** and choose **Read website**. Where the original host allows cross-origin requests, Foldmark reads that page and offers public top-level links from its menu. Select up to seven additional pages, then **Add selected pages** and **Open project**. Check any skipped pages. Unselected pages and some interactive tabs still point to the original website. This import builds editable sections from HTML. It does not reproduce a site's original CSS, JavaScript, backend or nested archives. On the CSS deployment, approved hosts also have a restricted server fallback.

**Copy photos from this website** tries up to 70 distinct JPEG, PNG or WebP addresses on the same origin. Multi-page sites that allow direct browser access support up to 120, using smaller images for large imports. Turn it off to skip remote photo downloads. When several photos share one link, Foldmark turns them into an editable gallery with one shared button. Foldmark saves compressed still images in the draft so it doesn't need the old site to display them. It skips external hosts, URLs with queries, redirects, files over 1.75 MB and pictures it cannot read or fit. Image files on another domain can be added manually. Animated images become stills. Check image descriptions before publishing.

Compare introductory excerpts and check the import report. In Review, replace missing forms, links, photos or widgets, or explicitly confirm omissions. For a larger capture, the original [migration tool](https://github.com/etzhang24/foldmark/tree/afef9a7c50200aad94f27bf4b0cb1d1263749712) is preserved in the fork history. Run it separately, then import its saved draft here.

The importer builds an editable interpretation. It can infer some repeated cards and directory tables, share links and flag missing media. Review the results. It doesn't copy original code, scripts, custom styling, private data stores, forms or payment processing. Use approved external services for registration, giving, appointments, videos and documents. Keep participant data and credentials out of public site content.

## Edit and release

- **Pages** contains the section order. Drag a row or use the movement buttons in its panel. Select a section on the site to change its layout, background, spacing, size and visibility dates.
- **Content** manages collections and shared buttons. In Update mode, expand the field settings to add a translation or another field. An edit applies to every place that uses that record. Auto-archive uses the first date field and the visitor's local calendar. Date ranges are inclusive. Scheduled or expired sections still exist in public HTML. Hide a section explicitly to exclude it from a new build.
- **Design → Theme** sets the name, logo, palette, heading font and navigation button for the site.
- **History** holds ten local snapshots. The last draft autosaves in IndexedDB when available. Save project files as backups. A browser draft, an editor handoff, and a live release are separate.
- **Review** flags missing links, dates, image descriptions and route conflicts. Check each destination and manually test submission or payment in the provider's test environment. Upload the **contents** of the public ZIP to a static host serving the root of a domain. The ZIP includes a redirect file and route map. Configure redirects separately if the host ignores `_redirects`.
- **Review → Verify published pages** checks each page's revision marker over HTTPS. If the host blocks cross-site checks, supply HTML files saved from the deployed site. The marker identifies a project revision. It cannot confirm successful payments, form delivery, or that a host hasn't modified the HTML. Keep the previous release for rollback.

## Connect a local project to a repository

Use a dedicated Foldmark JSON file in a private checkout. Set `FOLDMARK_PROJECT` to the path of that existing file before running `npm run dev`. Use **Import site → Open connected project**. The project menu offers an explicit write back to that file with a revision check and previous-file backup. Refreshing the browser restores a local draft only. Reopen the connected project to reconnect. No Git command, push, or public deployment runs in the editor.

For a CI build with that file, run `npm run build:site -- /path/to/site.json` in a clean checkout. Publish only `public-site/`. An optional second argument names a fresh output directory. The build refuses to replace a nonempty directory. A repository can keep using its normal review and deployment process. This contract applies to Foldmark JSON, not arbitrary React components or an existing Pages CMS configuration.

## Builder

### Check a page without sending it anywhere

Open the page you want to check and choose **Builder → Check layout**. Foldmark renders desktop and phone previews in your browser and flags possible layout problems. This check uses no team code or OpenAI credits. Inspect both previews yourself before publishing.

### Team AI on the CSS demo

1. Select the sample headline, choose **Builder → Team AI**, enter the CSS team code privately and select **Use Team AI**. The first request checks the code. Reloading clears it.
2. **Review desktop and phone previews** is on by default when you enable Team AI. Leave it on for a layout change. For a text-only request, turn it off before submitting.
3. Try “Make this headline easier to read on a phone. Keep the wording and desktop layout.” Choose **Preview changes**. GPT-6.2 Sol inspects both views, proposes edits and can check and correct the new layout within three passes. A final pass is read-only.
4. Compare the result on desktop and phone. Choose **Apply changes** to update the draft or discard the proposal. Builder cannot publish your site.

**What goes to OpenAI.** Each Team AI request sends your prompt, selected text and a site outline through the CSS Worker to OpenAI. The outline can include page names and paths, section titles, text snippets, layout details, collection field names and button labels. Visual review also sends desktop and phone images of the draft page, layout warnings and a summary of attempted changes. The images can show unpublished text, photos, names and other visible details. Only use content you have permission to share. Private project notes and the CSS team code stay out of the model request.

Turning off visual review keeps the images out of the request. Choose **OpenAI on → Switch to local commands** to work without sending requests to OpenAI.

### Local commands

By default, an offline command parser maps requests to a limited set of tools. Separate up to ten changes with semicolons. A failed step leaves the draft intact. A preview must be accepted before a change is applied.

- **Move Events above Programs**
- **Add a banner saying Registration is open until 2027-06-30**
- **Add a FAQ section; Reuse the Donate button**
- **Add a link field called Website to Board members**
- **Make Programs searchable**

For broader wording, the optional local server accepts `FOLDMARK_ENDPOINT` (a full HTTPS or loopback chat completions URL), `FOLDMARK_MODEL` and `FOLDMARK_KEY` from the environment. The provider must support JSON mode. Set these privately on the server. Choose the connected model in the expanded Builder to send a request and an outline of the site, including page and section titles, collection field names and button labels. Do not put confidential information in prompts or labels. Provider charges can apply. Both modes use the same validated actions. Neither can execute generated code or publish.

## Development

```sh
npm run check
npx playwright install chromium
npm run test:browser
```

The browser test accepts a Chromium executable via `CHROME`. For a static build use `npm run build:pages` and `PAGES_URL=build npm run test:browser`. Host only the generated editor or the published site, never the local bridge, backups, or project source.

Foldmark is an independent rebuild of [Site Move Kit](https://github.com/columbiasoftwaresolutions/site-move-kit). The active product lives in `studio/` and the root build, server and renderer. Earlier migration code remains for reference in `src/`, `kit/`, `server/` and `shared/`. To use the legacy importer, open its pinned version linked above in a separate checkout. MIT covers project code. Fonts retain their own licenses. Use only content you have permission to publish.

