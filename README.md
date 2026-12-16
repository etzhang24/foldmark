# Foldmark

A visual editor for the person updating the website after the developer has left.

Edit a headline on the page, drag a photo into place or ask Builder to add headshots to a board directory. The new photo field is ready for the next board member, too.

## Test the hosted demo

[Open the Foldmark demo](https://foldmark.columbia-software-solutions.workers.dev/) hosted by Columbia Software Solutions. Each visitor gets an independent draft in their browser. Try the fictional Eastbank Garden site without signing in.

1. Choose **Start guided tour**. Click “A garden for everyone.” and type a new headline. Drag the blue grip to move it and the corner to resize it.
2. Choose **Next**, then **Preview change**. Check that the proposal adds search to Home and Programs. Choose **Apply & preview** and search for “stories”.
3. Choose **Review & save**. A handoff copy lets someone else keep editing. The public ZIP contains the website files for a host. Neither download publishes the site.

### Arrange the page yourself

Choose **Open editor** to skip the tour. Select a section, then use **Text**, **Image** or **Button** above the page to add an element.

- **Move and resize.** Select the text or image you want. Drag its blue grip within the section, or focus the grip and use the arrow keys. Drag the side handle to change width or the corner to scale text or resize an image.
- **Change sections.** Open **Style** and choose **Move to another section**. Fields belonging to a collection entry stay inside its card.
- **Check the phone layout.** Switch to **Phone** to adjust positions separately for narrow screens. The wording and images are shared. Check **Desktop** and **Preview** for overlaps, especially after changing the length of a headline. **Auto layout** restores automatic placement for that section in the current view.

Choose **Guide** to try again, or use **Import site → Try a sample import** to switch to a second fictional organization. Restore the previous draft in **History**. Use **Import site → Choose files** to reopen a downloaded editor copy.

To reproduce the demo, run `npm run build:pages`. Upload just `pages-dist/index.html` as a static asset to the Foldmark Worker. The tour is enabled on Cloudflare’s workers.dev and pages.dev domains. Use `?demo` on another host. The CSS demo uses a [separate Worker for optional Team AI](worker/README.md). A standalone copy works offline. GitHub commits and Cloudflare deployments are independent.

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
3. Try **Create a volunteer page**. Add your approved signup destination, a meeting point, and anything volunteers should bring. A button can be shared across the whole site. It can switch to a waitlist URL or show a message after a closing date.
4. Try **Add a Resources collection with Phone and Address; Make Resources searchable**. Add a second text field for a translated description. A visitor can search across the entries. For a business, try **Add a Services collection with Price and Description**.
5. In the top-left project menu, choose **Make a handoff copy**. This creates a private, standalone editor containing this draft. Changes to that copy are independent. Use **Save project file** to exchange a smaller JSON file. Import it later to keep editing.

## Bring an existing site

**Import site** accepts a Foldmark project, a Site Move Kit draft, WordPress XML, pasted HTML, or a batch of saved HTML pages and local JPEG, PNG and WebP files. Select the homepage and the other pages together. An index.html file goes first. Public HTTPS imports read one page where the original host permits cross-origin requests. For a larger capture, the original [migration tool](https://github.com/etzhang24/foldmark/tree/afef9a7c50200aad94f27bf4b0cb1d1263749712) is preserved in the fork history. Run it separately, then import its saved draft here.

The importer builds an editable interpretation. It can infer some repeated cards and directory tables, share links and flag missing media. Review the results. It doesn't copy original code, scripts, custom styling, private data stores, forms or payment processing. Use approved external services for registration, giving, appointments, videos and documents. Keep participant data and credentials out of public site content.

## Edit and release

- **Pages** contains the section order. Drag a row or use the movement buttons in its panel. Select a section on the site to change its layout, background, spacing, size and visibility dates.
- **Content** manages collections and shared buttons. An edit applies to every place that uses that record. Auto-archive uses the first date field and the visitor's local calendar. Date ranges are inclusive. Scheduled or expired sections still exist in public HTML. Hide a section explicitly to exclude it from a new build.
- **Design** sets the name, logo, palette, heading font and navigation button for the site.
- **History** holds ten local snapshots. The last draft autosaves in IndexedDB when available. Save project files as backups. A browser draft, an editor handoff, and a live release are separate.
- **Review** flags missing links, dates, image descriptions and route conflicts. Check each destination and manually test submission or payment in the provider's test environment. Upload the **contents** of the public ZIP to a static host serving the root of a domain. The ZIP includes a redirect file and route map. Configure redirects separately if the host ignores `_redirects`.
- **Review → Verify published pages** checks each page's revision marker over HTTPS. If the host blocks cross-site checks, supply HTML files saved from the deployed site. The marker identifies a project revision. It cannot confirm successful payments, form delivery, or that a host hasn't modified the HTML. Keep the previous release for rollback.

## Connect a local project to a repository

Use a dedicated Foldmark JSON file in a private checkout. Set `FOLDMARK_PROJECT` to the path of that existing file before running `npm run dev`. Use **Import site → Open connected project**. The project menu offers an explicit write back to that file with a revision check and previous-file backup. Refreshing the browser restores a local draft only. Reopen the connected project to reconnect. No Git command, push, or public deployment runs in the editor.

For a CI build with that file, run `npm run build:site -- /path/to/site.json` in a clean checkout. Publish only `public-site/`. An optional second argument names a fresh output directory. The build refuses to replace a nonempty directory. A repository can keep using its normal review and deployment process. This contract applies to Foldmark JSON, not arbitrary React components or an existing Pages CMS configuration.

## Builder

### Team AI on the CSS demo

Select the sample headline, choose **Builder → Team AI**, enter the team code privately and select **Use Team AI**. Try “Invite neighbors to plant tomatoes together in five words or fewer.” Choose **Preview changes**, read the proposal, then choose **Apply changes** or discard it. The first request checks the code. Reloading clears it.

While **OpenAI on** is displayed, submitting a request sends your prompt, selected text and a site outline through the CSS Worker to OpenAI. The outline includes page names and paths, section titles, text snippets, layout details, collection field names and button labels. Leave confidential information out of the sample and your requests. Photos and project notes are excluded. Choose **OpenAI on → Switch to local commands** to stop using OpenAI.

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
