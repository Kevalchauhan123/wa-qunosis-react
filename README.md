# Qunosis Connect — web app

The browser app for Qunosis Connect: chats, templates, flows, bots, campaigns, contacts and team settings.
It is plain JavaScript (ES modules, no bundler and no framework). All data comes from the
Qunosis API ([wa-qunosis-api](https://github.com/Kevalchauhan123/wa-qunosis-api)).

## Requirements

- Node.js 22.9 or newer
- The Qunosis API running somewhere the browser can reach

## Run locally

```bash
npm install                 # also copies the table library into public/vendor
cp .env.example .env        # set API_BASE_URL, e.g. http://localhost:8080/v1
npm run dev                 # serves public/ on http://localhost:3100
```

In the API's `.env`, `CORS_ORIGINS` must include this app's address (e.g. `http://localhost:3100`).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Serves `public/` as is (no build) |
| `npm run build` | Copies `public/` to `dist/` and writes `dist/env.js` with `API_BASE_URL` |
| `npm start` | Serves `dist/` (production). If `API_BASE_URL` is set, `/env.js` follows it without a rebuild |
| `npm run lint` | Syntax-checks every file and checks that every `import` path exists |
| `npm run check` | Checks the built-in WhatsApp Flow samples |
| `npm test` | `lint` + `check` |

## Settings (`.env`)

| Name | Meaning |
|---|---|
| `API_BASE_URL` | API address including `/v1`, no trailing slash. Must be https in production |
| `HOST`, `PORT` | Where `npm start` / `npm run dev` listen (default `0.0.0.0:3100`) |
| `STATIC_DIR` | Folder `npm start` serves (default `dist`) |

## Deploy

Run `npm ci && npm run build`, then serve `dist/` with any static host.
`deploy/nginx.conf` is a ready nginx example. You can also run `npm start` behind a proxy.

Pages: `/` (the app, routes with `#/…`), `/login`, `/terms`, `/privacy`, `/data-deletion`.
For Meta's Embedded Signup, add this site's domain in the Meta app, under
Facebook Login for Business → Settings (allowed domains and redirect URIs).
