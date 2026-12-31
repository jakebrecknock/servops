// Address of the ServOps API (the Cloudflare Worker in ../worker). No trailing slash.
// On localhost the page talks to `wrangler dev`; anywhere else, to the deployed Worker.
const local = ["localhost", "127.0.0.1"].includes(location.hostname);
export const API_BASE = window.SERVOPS_API || (local ? "http://localhost:8787" : "https://servops-api.jakebrecknock.workers.dev");
