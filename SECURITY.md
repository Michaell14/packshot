# Security

## Report a problem

Please do not open a public issue for a security problem. On GitHub, open the **Security** tab of this repository and choose **Report a vulnerability**. Only the maintainers can read what you send there, and you can follow the answer in the same place.

If that button is missing, open an issue that says only that you have found a security problem and need a private way to report it. Leave out the details.

Helpful to include:

- what an attacker could do, and what they need for it
- the steps, or a file or page that shows it
- the version or commit, the browser and the system

This is a free project without a security team. Reports are read as soon as somebody can, but there is no promised time and no bounty.

## What is supported

Fixes go into the latest version on the `main` branch. Older versions are not updated.

## What to look at

Packshot has no server and no accounts. These parts deal with things from outside, so they are the most interesting:

- **Project files and links.** Reading a `.packshot` file or a shared link must never run code, load an address from the file or use up the disk. See `apps/studio/src/lib/project-file.ts` and `project-link.ts`.
- **The MCP server.** It listens on this computer only. A web page that the person did not choose must not be able to connect, and an AI tool must not be able to read files that are not media, reach private networks or write outside the folder for exports. See `packages/mcp`.
- **The Chrome extension.** It must only see the tab it was opened on, and hand captures to the chosen editor and nobody else. See `apps/extension`.
- **Media.** Pictures, recordings and fonts are read by the browser. A file that crashes the browser itself is a problem to report to its makers.

A project that is only slow or looks wrong is not a security problem. Please open an ordinary issue for it.
