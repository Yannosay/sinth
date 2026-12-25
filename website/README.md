# Sinth website

The source of [sinth.yannosay.com](https://sinth.yannosay.com): the home page, the documentation, the component gallery and the playground. It is written in Sinth and built by the compiler in this repository.

- The documentation is read from [`../docs`](../docs) while building, so the site always matches the compiler.
- The outputs on the home page are not typed by hand: the build runs the real commands on the projects in `samples/`.
- The playground runs the browser build of the compiler (`../dist/browser/sinth.js`) in a Web Worker and shows pages in a sandboxed iframe with the real runtime.
- `/llms.txt`, `/llms-full.txt`, `/agents.md` and `/skills/sinth` serve language models and coding agents.

## Commands

```bash
npm install
npm run dev        # http://localhost:3000 (run `npm run build` in the repository root once first)
npm run check      # types, links and accessibility of every page
npm run build      # builds the compiler, then the site into dist/
npm run deploy     # builds and deploys to Cloudflare Pages (project "sinth")
```

## Structure

```
pages/        the pages, and files such as llms.txt.ts that are generated while building
components/   parts of the pages; home/ has the sections of the home page, gallery/ the examples of /components
content/      runs while building: Markdown, highlighting, navigation and recorded outputs
lib/          code for the browser: compiler worker, editor, share links, embedding
styles/       design tokens and global styles
samples/      projects whose code and output are shown on the home page
demo/         the project behind the map on the home page, built into public/demo
public/       files served as they are, such as embed.js behind <sinth-embed>
```
