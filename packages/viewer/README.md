# drillgram-viewer

Show Drillgram diagrams read-only in a static page of your own (GitLab Pages, GitHub Pages, any
web server). You can search, open boxes, follow the breadcrumb, focus a card, use the minimap and
export (also as Markdown for an LLM: **Export**, then **LLM**), but not change anything.

## Use it

1. In Drillgram: **Export**, then **Viewer**. This saves `<diagram>.json`.
2. Copy the viewer into your site:
   ```sh
   npx drillgram-viewer public/drillgram
   ```
3. Put the JSON file in the site and add this to a page:
   ```html
   <script src="drillgram/embed.js"></script>
   <div data-drillgram="architecture.json" style="height: 600px"></div>
   ```

- Each `data-drillgram` element gets the viewer in an iframe of its size, so the page's styles and
  the viewer's stay apart. `data-title` names the frame. Without it, the frame takes the
  workspace's name.
- Full page: `drillgram/viewer.html?src=../architecture.json`. The address after `#` names the open
  diagram, so links into a view keep working.
- The JSON is read by the browser. From another site it needs that site's CORS headers.
- Every path in the viewer is relative, so it works under any folder.
- A diagram is one picture the page paints itself (SVG), whose cards, lines and frames a keyboard and a
  screen reader find.
- A diagram's own icons (custom icon sets) are drawn from `data:` URLs. A site with a Content
  Security Policy allows them with `img-src 'self' data:`.

## Build

From the repository: `pnpm --filter drillgram-viewer build:package` (`npm pack` runs it too).
Releases: after every green CI on main whose commits since the last `viewer-v` tag bring the viewer
a feature or a fix, `.github/workflows/viewer.yml` stages the next version on npm and tags it. A
`viewer-v<version>` tag pushed by hand releases that version.
Licences of the bundled fonts and icons: `dist/NOTICE`, `dist/tech-icons/NOTICE.txt`.
