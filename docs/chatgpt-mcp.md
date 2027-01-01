# MTG Hub — modern ChatGPT plugin connection

The read-only MCP endpoint is https://mtg-cards-56fbc.web.app/mtg-mcp. It reads the
live Firestore collection, saved ManaBox decks, and legacy Moxfield imports.
MTG Hub Settings shows the MCP setup and the legacy REST Action schema.

## Connect

In [ChatGPT Plugins](https://chatgpt.com/plugins) choose **+ → Add custom MCP
server**, enter the MCP server URL, and select **OAuth** (CIMD, public client/PKCE,
or DCR where available). Create it as a plugin. During connection, the MTG Hub
authorization page asks for the **ChatGPT Access Token** from MTG Hub Settings.
Use an existing saved token, or regenerate one in Settings if you no longer
have it. Enter it only on the MTG Hub authorization page.

Install the connected plugin and select it with **@** in a new chat. To use
live data from a skills-only plugin, include the connected MCP app in that
plugin.

The user authorizes only the read-only collection scope. The server exchanges
a short-lived single-use authorization code for expiring, scoped opaque OAuth
tokens. Only hashes are stored. Revoking or regenerating the original MTG
token immediately invalidates the linked grants. Refresh tokens rotate.

Tools: search_collection (filter, totals, pagination), list_decks, and get_deck
(complete saved deck). Data stays scoped to the Firebase
user associated with the token. No tool changes cards or decks.
For unfiltered browsing, pass `nextCursor` as `cursor` on the next call.
For a filtered search, repeat the search with `nextOffset` as `offset`.

## Deployment and validation

The deploy workflow must run the existing build and deploy the new function
before Hosting rewrites point to it. It targets only functions:chatgptMcp and
hosting. The existing CI Firebase service account needs authority to deploy
Cloud Functions and use the function runtime service account; if the Firebase
deploy fails on IAM, use your normal Firebase deployment account. Do not add
credentials to the repo.

Run `cd functions && npm ci && npm run build && node --experimental-strip-types --test test/mtgMcp.test.mjs`
(Node 22 or newer). The tests use synthetic tokens and data, not live secrets.
After deployment check the OAuth metadata endpoints and unauthenticated tool
discovery; verify that an actual ChatGPT account connection can return Edgar
Markov from the current data. Configure Firestore TTL on the
`chatgptMcpRecords.cleanupAt` timestamp to clean up expired ephemeral grants.
Before deploying, verify the live Firestore Security Rules make both
`chatgptTokens/{tokenHash}` and `chatgptMcpRecords/{recordId}` server-only.
The Firebase Admin SDK bypasses client rules. A deny statement does not
override an overlapping allow rule, so audit all recursive wildcard matches.
Do not replace existing user's collection access rules blindly. If broad client
access exists, narrow it to the intended `users/{uid}/...` paths first.

Rollback: restore the preceding Hosting rewrite configuration and deploy Hosting.
Revoking the access token blocks access immediately, including active MCP grants.
