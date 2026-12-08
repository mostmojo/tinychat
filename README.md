<div align="center">

# TinyChat

**Comment a keyword. Get the DM.**

Open-source Instagram keyword automation you own outright.<br>
One Cloudflare Worker, one D1 database and about 400 lines of TypeScript. No per-contact pricing.

[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com)
[![D1](https://img.shields.io/badge/Storage-D1-F38020?logo=sqlite&logoColor=white)](https://developers.cloudflare.com/d1/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![Instagram API](https://img.shields.io/badge/Instagram-Graph%20API-E4405F?logo=instagram&logoColor=white)](https://developers.facebook.com/docs/instagram-platform)
[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](LICENSE)
[![Sponsored by Swipefast](https://img.shields.io/badge/Sponsored%20by-Swipefast-FC176F)](https://swipefast.io)

**100% free and open source.** [Sponsored by Swipefast](https://swipefast.io), the checkout for creators.

<img src="docs/demo.gif" width="320" alt="Someone comments SWIPE on a post, TinyChat matches the keyword and instantly sends them a DM with the link">

</div>

---

> [!IMPORTANT]
> **TinyChat works on posts and Reels straight away. Stories need Meta's approval.**
> A reply to a story reaches you as a DM, and Meta only lets apps answer DMs from the public after it approves them through [App Review](https://developers.facebook.com/docs/instagram-platform/app-review) (Advanced Access). Until then, keyword DMs and story replies only work from accounts you add as testers on your Meta app. [More detail below](#standard-vs-advanced-access).

## Why TinyChat

You post *"Comment SWIPE and I'll send you the link."* A few hundred people comment. Then you either reply by hand all evening or pay a SaaS tool by the contact.

TinyChat is the third option. It's a small, readable app that runs on **your** Cloudflare account and uses **your** Meta app. Rules, delivery history and access tokens never leave your infrastructure.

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
    participant W as TinyChat Worker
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

## Install (no coding, about 20 minutes)

> TinyChat is free, sponsored by [**Swipefast**](https://swipefast.io). Need somewhere to send people once they comment? Swipefast gives you a checkout, upsells and delivery in minutes.

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up), a free [GitHub account](https://github.com/signup) and an Instagram **Business** or **Creator** account.

**1. Deploy.** Click the button and follow Cloudflare's screens. It copies TinyChat into your GitHub account and creates its database for you.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/mostmojo/tinychat)

When it asks for `ADMIN_TOKEN`, make up a long password and save it in your password manager. That's your dashboard login.

**2. Open your dashboard.** Cloudflare shows your new address when it finishes, something like `https://tinychat.your-name.workers.dev`. Open it and log in with your password.

**3. Follow the Setup page.** It walks you through creating your Meta app, connecting Instagram and pointing Meta's webhook at TinyChat. Each step ticks itself off when TinyChat detects it, and the last one is a real test comment.

That's it. Your Instagram token renews itself every week, so you don't need to come back and reconnect.

Your automations reply to comments on **posts and Reels** right away. Replies to **stories** and keyword **DMs** need Meta's App Review first. See [Standard vs Advanced access](#standard-vs-advanced-access).

## Install from the terminal (developers)

**You need** Node.js 20+ and a Cloudflare account.

```bash
git clone https://github.com/mostmojo/tinychat.git
cd tinychat
npm install
cp .dev.vars.example .dev.vars        # then set ADMIN_TOKEN to anything long and random
npx wrangler d1 migrations apply DB --local
npm run dev
```

Open <http://localhost:8787> and unlock the dashboard with your `ADMIN_TOKEN`. The migrations seed three example rules (`brain`, `swipe`, `micro`) so you can try the **dry-run matcher** straight away.

To deploy:

```bash
npx wrangler login
npx wrangler d1 create tinychat           # paste the printed database_id into wrangler.jsonc
npx wrangler secret put ADMIN_TOKEN
npm run deploy                            # applies migrations, then deploys
```

Then open your Worker URL and follow the **Setup** page. If you'd rather keep Meta credentials as Worker secrets, set `META_ACCESS_TOKEN`, `META_APP_SECRET`, `INSTAGRAM_USER_ID` and `META_VERIFY_TOKEN` with `wrangler secret put`. Secrets always take precedence over values saved in the dashboard, and the Setup page shows them as "Set by Worker secret". Tokens kept as secrets aren't renewed automatically.

## What the Setup page covers

Meta offers two ways to connect, and which one you get depends on when your app was made. In your app, open **Use cases → Customize**:

- **API setup with Unified login.** All apps created since late 2026 get this, and only this. It needs a business portfolio that owns both the app and your Instagram account.
- **API setup with Instagram login.** Older apps still show this page. It keeps working.

TinyChat supports both and works out which one you're using from the token: Unified login tokens start with `EAA`, Instagram login tokens start with `IG`.

The Setup page has you:

1. Create a Meta app with the use case *Manage messaging & content on Instagram*.
2. Generate an access token and paste it into TinyChat. TinyChat looks up your account ID and username from it.
   - **Unified login:** in Business settings, add your Instagram account to the portfolio, create a system user, assign it the app and the Instagram account (and the linked Facebook Page, if there is one), then generate a token with expiry **Never** and `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages` (plus `pages_show_list`, `pages_manage_metadata`, `pages_messaging` if you assigned a Page). If the token reaches more than one Instagram account, TinyChat asks for the account ID.
   - **Instagram login:** on **API setup with Instagram login**, click **Add account**, log in to Instagram and click **Generate token**.
3. Paste your app secret. On Unified login that's **App settings → Basic → App secret**. On Instagram login it's the **Instagram app secret** on the API setup page. TinyChat checks it belongs to the same app as the token and uses it to verify every webhook.
4. Under **Configure webhooks**, paste TinyChat's callback URL and verify token, then subscribe to **`comments`** and **`messages`**. On Unified login, also switch on **Webhook subscription** next to your Instagram account.
5. In the Instagram app, turn on **Settings → Messages and story replies → Message controls → Connected tools → Allow access to messages**.
6. Comment your keyword on one of your posts from another account.

On Instagram login, the app needs `instagram_business_basic`, `instagram_business_manage_comments` and `instagram_business_manage_messages`, which come with that use case. On Unified login, the token carries the permissions you tick when you generate it.

### Standard vs Advanced access

This is the thing most likely to confuse you, so it's covered up front:

| | Standard access (default) | Advanced access (App Review) |
|---|---|---|
| Keyword **comments** on posts and Reels → DM | ✅ Everyone | ✅ Everyone |
| Keyword **DMs** and **story replies** | ⚠️ Only from accounts with a role on your app | ✅ Everyone |

Instagram stories have no comment section: a reply to a story arrives as a **DM**. Under Standard access Meta silently drops DMs from anyone who isn't an app tester, so story keywords look "broken" while post comments work fine. To fix it, either add the sender as an **Instagram Tester** (App roles → Add People) for testing, or request **Advanced Access** for `instagram_business_manage_messages`. Meta asks you to complete Tech Provider onboarding, Business Verification and App Review first.

## Configuration

The only required setting is `ADMIN_TOKEN`. The Setup page saves everything else in your D1 database. Developers can set any of these as Worker secrets instead, and a secret always wins over a saved value.

| Variable | Where | Purpose |
|---|---|---|
| `ADMIN_TOKEN` | secret (required) | Password for the dashboard and every `/api/*` route |
| `META_ACCESS_TOKEN` | Setup page or secret | Access token used to send replies: a Unified login token (`EAA…`) or an Instagram login token (`IG…`). Instagram login tokens saved from the Setup page are renewed weekly |
| `META_APP_SECRET` | Setup page or secret | Verifies the `X-Hub-Signature-256` header on incoming webhooks. The main app secret on Unified login, the Instagram app secret on Instagram login |
| `INSTAGRAM_USER_ID` | Setup page or secret | The Instagram professional account that sends the DMs. Filled in automatically from the token |
| `META_VERIFY_TOKEN` | Setup page or secret | Meta echoes it back when you register the webhook. Generated for you |
| `META_GRAPH_HOST` | `wrangler.jsonc` | Graph API host. Default `https://graph.facebook.com` |
| `META_API_VERSION` | `wrangler.jsonc` | Graph API version. Default `v27.0` |

A daily cron trigger (`17 4 * * *`) renews a dashboard-saved Instagram login token once it's a week old. Those tokens otherwise expire after 60 days. Unified login tokens aren't renewed: a system-user token set to **Never** doesn't expire, and the Setup page shows the expiry date of any token that does.

## Matching

Incoming text and keywords are Unicode-normalized (NFKC), trimmed and lower-cased before comparing.

| Mode | Keyword `swipe` matches | Doesn't match |
|---|---|---|
| **Whole word** (default) | `Swipe`, `swipe please!`, `🔥 SWIPE 🔥` | `swiped`, `swipes` |
| **Contains** | all of the above, plus `swiped`, `swipes` | `swp` |
| **Exact** | `swipe`, `  SWIPE  ` | `swipe please` |

Each rule also chooses which sources it listens to: **comments**, **DMs**, or both.

## Dashboard

- **Home:** DMs sent, contacts reached, live automations and failed sends, a 14-day chart and a recent activity feed.
- **Automation:** every keyword rule with its run count, failures and last run. Switch rules on or off right from the list.
- **Flow builder:** each automation opens as a visual flow (**When…** → **Send Message** → **Reply to comment**) with a live phone preview of what your follower sees. Save with `⌘S`.
- **Contacts:** everyone who has commented or DMed a keyword, with their last message and how many DMs they've received.
- **Activity:** the last 100 webhook events, filterable by sent, no match or failed, with Meta's error message when a send fails.
- **Setup:** a step-by-step checklist that connects your Instagram account and ticks each step off as TinyChat detects it.
- **Settings:** connection status, your webhook URL with one-click copy, the shared public comment reply and a dry-run box that shows which rule *would* fire without sending anything.

## API

Every `/api/*` route requires `Authorization: Bearer <ADMIN_TOKEN>`.

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/health` | Public. Whether `ADMIN_TOKEN` is set, so the login screen can explain what to do |
| `GET` | `/webhook` | Meta webhook verification handshake |
| `POST` | `/webhook` | Signed Meta webhook receiver |
| `GET` | `/api/status` | Connection status (the account ID comes back masked) |
| `GET` `POST` | `/api/rules` | List rules (with run counts) or create one |
| `PUT` `DELETE` | `/api/rules/:id` | Update or delete a rule |
| `GET` `PUT` | `/api/settings/comment-reply` | Read or update the public comment reply |
| `GET` | `/api/logs` | Last 100 delivery events |
| `GET` | `/api/overview` | Totals plus DMs sent per day for the last 14 days |
| `GET` | `/api/contacts` | People who have triggered an automation |
| `GET` | `/api/setup` | Setup progress (credentials are never returned) |
| `PUT` `DELETE` | `/api/setup/instagram` | Connect or disconnect an Instagram token |
| `PUT` | `/api/setup/app-secret` | Save the app secret |
| `POST` | `/api/test-match` | Dry run: `{ "text": "swipe pls", "source": "comment" }` |

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Meta says "API setup with Instagram login is not available for newer apps" | Your app uses Unified login. Pick **Unified login** on step 2 of the Setup page and follow those steps |
| Post comments work, but story replies and DMs do nothing | Standard access. See [Standard vs Advanced access](#standard-vs-advanced-access) |
| Nothing shows up in **Activity** at all | Check step 4 on the Setup page: the webhook isn't verified or subscribed, or the app secret doesn't match (the signature check returns `401`) |
| Activity shows `failed` | The error column has Meta's message. Usually an expired token (connect it again on the Setup page) or a missing permission |
| A comment was `ignored` | No enabled rule matched. Paste the text into the dry-run box in **Settings** to see why |
| Your own "Sent! Check your DMs" replies appear as `ignored` | Expected. Meta sends a webhook for your own comments too. Keep your public reply text free of keywords |

To see exactly what Meta sends, run `npx wrangler tail`. Every webhook logs a content-free outline of its payload (`webhook_received`).

## Project structure

```
src/
  index.ts      Worker entry: webhook handler, delivery pipeline, admin and setup API, token-refresh cron
  config.ts     Resolves credentials: Worker secrets first, then values saved by the Setup page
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
- Meta credentials live in Worker secrets or your own D1 database. The API never sends them back to the browser, only masked IDs.
- Deliveries are recorded under Meta's event ID with a unique constraint, so retried webhooks are skipped instead of re-sent.

Found a vulnerability? Please open a private security advisory rather than a public issue.

## Contributing

Issues and pull requests are welcome. Keep changes small, add a test for any behavior change, and run `npm run check` before opening a PR.

## Support TinyChat

TinyChat is free and always will be. If it saves you an evening of copy-pasting links, you can chip in to keep it that way.

<a href="https://jacobpegs.swipefast.io/tinychat"><img src="https://img.shields.io/badge/Donate-%245-FC176F?style=for-the-badge" alt="Donate $5 to TinyChat"></a>

Checkout by [Swipefast](https://swipefast.io).

## License

[MIT](LICENSE). Do what you like with it; attribution is appreciated.

<div align="center">
<br>
<sub>Built for people building tiny empires. If TinyChat saves you an evening of copy-pasting links, give it a ⭐</sub>
</div>
