# Hosting Packshot

Packshot is a folder of static files without a backend. `npm run build` writes it to `apps/studio/dist`: about 1,200 files and less than 100 MB, most of it sample films and pictures. No file is larger than 5 MB. Every page finds its files by itself, so the folder works at the top of a domain and in any folder below it. The address of a page ends in a slash, as in `your.address/packshot/`. Most hosts add it where somebody leaves it out. `npx serve` does not, and then no picture or script is found.

## GitHub Pages

The workflow in `.github/workflows/pages.yml` works for a fork with any name.

1. In the settings of your repository, under Pages, choose **GitHub Actions** as the source.
2. Under Actions, open **Deploy to GitHub Pages** and choose **Run workflow**.

Everything published under the same `github.io` name is one place to the browser, so a page of another project there can read what the editor has stored. Publish only code you trust under it, or give Packshot a domain of its own.

The workflow only runs by hand. If every push to `main` should go live, add a repository variable named `PUBLISH_MAIN` with the value `true`.

## Other hosts

| Setting | Value |
| --- | --- |
| Build command | `npm run build -w @packshot/studio` |
| Folder to publish | `apps/studio/dist` |
| Node | 22 |

- **Do not call `vite build` directly.** Two steps follow it. One writes the content security policy into the pages, the other prepares the editor for work without a connection.
- **Use https.** On a plain http address, other than one of your own computer, browsers hide their video encoders, the clipboard and screen recording. The editor opens and writes pictures and GIFs, but no MP4 or WebM.
- **Caching.** Files in `assets` change their name with their content and can be kept forever. Everything else should be checked again after a short time. `_headers` says so to Cloudflare Pages and Netlify.
- **Compression.** Turn on gzip or Brotli for HTML, CSS and JavaScript. It takes the scripts from 5.4 to 1.8 MB.
- **Pages that do not exist.** `404.html` expects to be at the top of a domain. If Packshot is in a folder, put the folder in front of its links, as `pages.yml` does.

To use an AI tool with your own copy, tell the MCP server where it is: `PACKSHOT_EDITOR=https://your.address/editor/`.

## Your own address

This repository names its own website, <https://michaell14.github.io/packshot/>. In a copy at another address, a link that somebody shares shows that one, and the browser extension and the AI tools open its editor. If you have an address to keep, write it down before you build:

| File | |
| --- | --- |
| `packages/core/src/links.ts` | `studio` is the address of the website, with a slash at the end. `repository` is where your code is. With it the website and the editor link to the source, the guide and the place to report problems |
| `apps/extension/shared.js` | `web` is the address of the editor, which is `studio` with `editor/` behind it |
| `packages/mcp/README.md` | The default of `PACKSHOT_EDITOR`, which is the address of the editor |
| `README.md`, `CONTRIBUTING.md`, `docs/GUIDE.md` and the READMEs of the server and the extension | They name the website and the repository in their text. Search for `michaell14` in any case, because no test looks at it |
| `package.json` and `packages/mcp/package.json` | `repository` as npm writes it: `{ "type": "git", "url": "git+https://your.repository.git" }` |

If `studio` and `web` are empty, everything keeps to the editor that `npm run dev` starts. `npm test` fails as long as the files do not agree. Build the MCP server and load the extension again afterwards.

## A copy without the internet

`npm run build` and then `npm run pack` put it into `release` as a zip file. Unpack it, open a terminal in the folder and type `python3 -m http.server`, or `npx serve`, which npm downloads the first time. Opening `index.html` with a double click does not work, because browsers do not run an app from a file.

## Without a connection

After the first picture the browser fetches the rest of the editor in the background, about 12 MB with compression. From then on the editor opens without a connection. The website, films, and samples you have not used before still need one. This does not happen on `localhost`, for people who save data, or in private windows that do not allow it.

It cannot hold an update back. With a connection, the page and everything it names come from the server. Without one, the newest release opens that arrived completely. The rules are at the top of `apps/studio/offline/worker.js`. If you do not want any of this, delete `sw.js` from the build.

## Releases

Pushing a tag such as `v0.2.0` runs `.github/workflows/release.yml`. It checks that every version number agrees with the tag, runs the tests, and keeps three files with the run for 90 days: the studio as a zip, the browser extension as a zip, and the package of the MCP server. It publishes nothing.

The package works without npm. Whoever has the file installs it once, and then `packshot-mcp` starts the server. The address is the one their editor has:

```sh
npm install -g ./packshot-mcp-0.2.0.tgz
claude mcp add --scope user packshot -e PACKSHOT_EDITOR=http://localhost:3000/editor/ -- packshot-mcp
```

Once you have put the package on npm yourself, set `mcpPublished` in `packages/core/src/links.ts`, and the website and the editor show the shorter command.
