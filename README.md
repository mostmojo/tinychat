<div align="center">

# MakerChat

**Comment a keyword. Get the DM.**

Open-source Instagram keyword automation you own outright.<br>
One Cloudflare Worker, one D1 database and about 400 lines of TypeScript. No per-contact pricing.

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com)
[![D1](https://img.shields.io/badge/Storage-D1-F38020?logo=sqlite&logoColor=white)](https://developers.cloudflare.com/d1/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![Instagram API](https://img.shields.io/badge/Instagram-Graph%20API-E4405F?logo=instagram&logoColor=white)](https://developers.facebook.com/docs/instagram-platform)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)

<img src="docs/demo.gif" width="320" alt="Someone comments SWIPE on a post, MakerChat matches the keyword and instantly sends them a DM with the link">

</div>

---

## Why MakerChat

You post *"Comment SWIPE and I'll send you the link."* A few hundred people comment. Then you either reply by hand all evening or pay a SaaS tool by the contact.

MakerChat is the third option. It's a small, readable app that runs on **your** Cloudflare account and uses **your** Meta app. Rules, delivery history and access tokens never leave your infrastructure.

- **Owned, not rented.** Your rules and history live in your own D1 database. There's no vendor lock-in and nobody can change your pricing.
- **Small enough to read.** The whole backend is four TypeScript files. You can audit it in one sitting.
- **Built for the real Meta API.** Signed webhooks, deduplicated deliveries and private replies that follow Meta's rules.
- **Cheap to run.** One Worker plus D1. Most creators fit inside Cloudflare's free tier.

## Features

| | |
|---|---|
| 🎯 **Keyword rules** | Whole-word, contains or exact matching, Unicode-aware and case-insensitive |
| 💬 **Comments → DM** | Sends a [private reply](https://developers.facebook.com/docs/instagram-platform/private-replies/) to anyone who comments your keyword on a post or Reel |
| ↩️ **Public follow-up** | Optionally replies under the comment too (*"Sent! Check your DMs"*), so people know to look |
| 📥 **DMs → reply** | Answers keyword DMs and story replies. These need [Advanced Access](#standard-vs-advanced-access) |
| 🔒 **Verified webhooks** | Every request is checked against Meta's `X-Hub-Signature-256` HMAC before anything runs |
| 🧾 **Duplicate-safe** | Meta retries webhooks; a unique event ledger in D1 skips events that were already handled |
| ⚡ **Fast acknowledgement** | Returns `200` immediately and sends replies in `waitUntil()`, so Meta never times out |
| 🖥️ **Dashboard** | A password-protected UI to manage rules, watch live activity and dry-run matches |
| 🧪 **Tested** | Vitest suites for keyword matching, webhook parsing and the comment reply call |

## How it works

```mermaid
sequenceDiagram
    autonumber
    participant F as Follower
    participant IG as Instagram
    participant W as MakerChat Worker
    participant DB as D1
    F->>IG: Comments "Swipe" on your post
    IG->>W: POST /webhook (signed)
    W->>W: Verify HMAC signature
    W-->>IG: 200 EVENT_RECEIVED (immediately)
    W->>DB: Already handled this event?
    W->>DB: Load enabled rules, find first match
    W->>IG: Private reply DM to the commenter
    W->>IG: Public reply "Sent! Check your DMs"
    W->>DB: Record delivery (sent / ignored / failed)
    IG->>F: 📩 DM with your link
```

Rules are checked in the order they were created. The first match wins.

## Quick start (local)

**You need** Node.js 20+ and a Cloudflare account. You don't need a Meta app to explore the dashboard locally.

```bash
git clone https://github.com/mostmojo/makerchat.git
cd makerchat
npm install
cp .dev.vars.example .dev.vars        # then set ADMIN_TOKEN to anything long and random
npx wrangler d1 migrations apply DB --local
npm run dev
```

Open <http://localhost:8787> and unlock the dashboard with your `ADMIN_TOKEN`. The migrations seed three example rules (`brain`, `swipe`, `micro`) so you can try the **dry-run matcher** straight away.

## Deploy to Cloudflare

**1. Create your database**

```bash
npx wrangler login
npx wrangler d1 create makerchat
```

In [`wrangler.jsonc`](wrangler.jsonc), replace `REPLACE_WITH_YOUR_DATABASE_ID` with the `database_id` that command prints.

**2. Add your secrets.** They live in Cloudflare and never in the repo or the browser.

```bash
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put META_VERIFY_TOKEN
npx wrangler secret put META_APP_SECRET
npx wrangler secret put META_ACCESS_TOKEN
npx wrangler secret put INSTAGRAM_USER_ID
```

**3. Migrate and ship**

```bash
npx wrangler d1 migrations apply DB --remote
npm run deploy
```

Wrangler prints your URL, for example `https://makerchat.YOUR-SUBDOMAIN.workers.dev`. That's your dashboard, and `/webhook` on that URL is your webhook callback.

## Connect Instagram

MakerChat uses the **Instagram API with Instagram Login**. Your Instagram account must be a **Professional** account (Business or Creator).

1. In [Meta for Developers](https://developers.facebook.com/apps/), create an app. Under **Use cases**, add *Manage messaging & content on Instagram*, then click **Customize**.
2. Open **API setup with Instagram login**:
   - **Generate access tokens.** Add your Instagram account and copy its token into `META_ACCESS_TOKEN` and its user ID into `INSTAGRAM_USER_ID`.
   - **Configure webhooks.** Set the callback URL to `https://YOUR-WORKER.workers.dev/webhook` and the verify token to your `META_VERIFY_TOKEN`. Then subscribe to **`comments`** and **`messages`**.
3. Copy the **Instagram app secret** into `META_APP_SECRET`. MakerChat uses it to verify every webhook.
4. Make sure the app has these permissions:
   - `instagram_business_basic`
   - `instagram_business_manage_comments`
   - `instagram_business_manage_messages`
5. In the Instagram app, turn on **Settings → Messages and story replies → Message controls → Connected tools → Allow access to messages**.

Comment `swipe` on one of your posts from another account. A DM should arrive within a couple of seconds, and the event shows up on the dashboard's **Activity** tab.

### Standard vs Advanced access

This is the thing most likely to confuse you, so it's covered up front:

| | Standard access (default) | Advanced access (App Review) |
|---|---|---|
| Keyword **comments** on posts and Reels → DM | ✅ Everyone | ✅ Everyone |
| Keyword **DMs** and **story replies** | ⚠️ Only from accounts with a role on your app | ✅ Everyone |

Instagram stories have no comment section: a reply to a story arrives as a **DM**. Under Standard access Meta silently drops DMs from anyone who isn't an app tester, so story keywords look "broken" while post comments work fine. To fix it, either add the sender as an **Instagram Tester** (App roles → Add People) for testing, or request **Advanced Access** for `instagram_business_manage_messages`. Meta asks you to complete Tech Provider onboarding, Business Verification and App Review first.

## Configuration

| Variable | Where | Purpose |
|---|---|---|
| `ADMIN_TOKEN` | secret | Password for the dashboard and every `/api/*` route |
| `META_VERIFY_TOKEN` | secret | Any random string. Meta echoes it back when you register the webhook |
| `META_APP_SECRET` | secret | Verifies the `X-Hub-Signature-256` header on incoming webhooks |
| `META_ACCESS_TOKEN` | secret | Instagram user access token used to send replies |
| `INSTAGRAM_USER_ID` | secret | The Instagram professional account that sends the DMs |
| `META_GRAPH_HOST` | `wrangler.jsonc` | Graph API host. Default `https://graph.facebook.com` |
| `META_API_VERSION` | `wrangler.jsonc` | Graph API version. Default `v27.0` |

## Matching

Incoming text and keywords are Unicode-normalized (NFKC), trimmed and lower-cased before comparing.

| Mode | Keyword `swipe` matches | Doesn't match |
|---|---|---|
| **Whole word** (default) | `Swipe`, `swipe please!`, `🔥 SWIPE 🔥` | `swiped`, `swipes` |
| **Contains** | all of the above, plus `swiped`, `swipes` | `swp` |
| **Exact** | `swipe`, `  SWIPE  ` | `swipe please` |

Each rule also chooses which sources it listens to: **comments**, **DMs**, or both.

## Dashboard

- **Automations:** create, edit, enable or disable keyword rules, and see counts of active rules, sent replies and failures.
- **Public comment reply:** one setting for all comment rules. It's the public reply posted under a matched comment after the DM goes out.
- **Activity:** the last 100 webhook events, each with the keyword it matched, its source and a status of `sent`, `ignored` or `failed`, plus Meta's error message if it failed.
- **Setup:** a setup checklist, your webhook URL with one-click copy, and a dry-run box that shows which rule *would* fire, without sending anything.

## API

Every `/api/*` route requires `Authorization: Bearer <ADMIN_TOKEN>`.

| Method | Route | Description |
|---|---|---|
| `GET` | `/webhook` | Meta webhook verification handshake |
| `POST` | `/webhook` | Signed Meta webhook receiver |
| `GET` | `/api/status` | Connection status (the account ID comes back masked) |
| `GET` `POST` | `/api/rules` | List or create rules |
| `PUT` `DELETE` | `/api/rules/:id` | Update or delete a rule |
| `GET` `PUT` | `/api/settings/comment-reply` | Read or update the public comment reply |
| `GET` | `/api/logs` | Last 100 delivery events |
| `POST` | `/api/test-match` | Dry run: `{ "text": "swipe pls", "source": "comment" }` |

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Post comments work, but story replies and DMs do nothing | Standard access. See [Standard vs Advanced access](#standard-vs-advanced-access) |
| Nothing shows up in **Activity** at all | Webhook not subscribed, a wrong callback URL, or `META_APP_SECRET` doesn't match (the signature check returns `401`) |
| Activity shows `failed` | The error column has Meta's message. Usually an expired `META_ACCESS_TOKEN` or a missing permission |
| A comment was `ignored` | No enabled rule matched. Paste the text into the dry-run box to see why |
| Your own "Sent! Check your DMs" replies appear as `ignored` | Expected. Meta sends a webhook for your own comments too. Keep your public reply text free of keywords |

To see exactly what Meta sends, run `npx wrangler tail`. Every webhook logs a content-free outline of its payload (`webhook_received`).

## Project structure

```
src/
  index.ts      Worker entry: webhook handler, delivery pipeline, admin API
  meta.ts       Signature verification, payload normalization, Graph API calls
  matching.ts   Keyword matching (word / contains / exact)
  types.ts      Shared types
public/         Dashboard (plain HTML, CSS and JS, no build step)
migrations/     D1 schema and seed rules
test/           Vitest suites
```

## Development

```bash
npm test            # unit tests
npm run typecheck   # strict TypeScript
npm run check       # typecheck + tests + deploy dry run
```

## Security

- Webhooks are rejected unless their HMAC-SHA256 signature matches your app secret.
- Admin tokens and verify tokens are compared in constant time.
- Meta credentials exist only as Worker secrets. The dashboard never receives them.
- Deliveries are recorded under Meta's event ID with a unique constraint, so retried webhooks are skipped instead of re-sent.

Found a vulnerability? Please open a private security advisory rather than a public issue.

## Contributing

Issues and pull requests are welcome. Keep changes small, add a test for any behavior change, and run `npm run check` before opening a PR.

## License

[MIT](LICENSE). Do what you like with it; attribution is appreciated.

<div align="center">
<br>
<sub>Built by a maker, for makers. If MakerChat saves you an evening of copy-pasting links, give it a ⭐</sub>
</div>
