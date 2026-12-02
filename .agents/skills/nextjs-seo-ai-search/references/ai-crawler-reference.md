# AI crawler reference

Use when editing `robots.ts`, choosing a crawler policy, reading server logs for AI traffic, or answering "should we block X". Never change crawler policy unless asked. Search discovery and model training are separate owner decisions.

Tokens change. Recheck the vendor page before editing rules. Tags: `[doc]` the vendor's own page, `secondary` reported elsewhere, `[unverified]` no reachable source. Checked 2026-12-02.

## Every vendor splits three jobs

| Job | What it does | Robots.txt |
| --- | --- | --- |
| Training | Collects data for model training | Honored |
| Search index | Builds the index an answer engine cites | Honored |
| User-initiated fetch | Fetches a page because a person asked | Often ignored |

Only Anthropic states that its user-fetch bot obeys robots.txt. OpenAI, Google, Perplexity, Meta, and Amazon say theirs may or do ignore it. To restrict user-initiated traffic, use WAF rules, signature verification, or IP lists. Robots.txt cannot do it.

## Tokens

| Vendor | Token | Job | Honors robots.txt | Tag |
| --- | --- | --- | --- | --- |
| Google | `Googlebot` | Search index. AI Overviews and AI Mode retrieve from it. | Yes | doc |
| Google | `Google-Extended` | Robots-only token for Gemini Apps and Vertex training and grounding. No effect on Search. | Yes | doc |
| Google | `GoogleOther`, `Google-CloudVertexBot` | Research, and Vertex agents requested by a site owner | Yes | doc |
| Google | `Google-Agent` | User-requested agent actions | Generally ignores | doc |
| OpenAI | `OAI-SearchBot` | ChatGPT search index. Applies in about 24 hours. | Yes | doc |
| OpenAI | `GPTBot` | Training | Yes | doc |
| OpenAI | `ChatGPT-User` | User-initiated fetch | "May not apply" | doc |
| OpenAI | `OAI-AdsBot` | Ad landing-page safety, no training | Not stated | doc |
| OpenAI | ChatGPT agent | Signed requests (Web Bot Auth) | Unknown | secondary |
| Anthropic | `ClaudeBot` | Training. Supports `Crawl-delay`. | Yes | doc |
| Anthropic | `Claude-SearchBot` | Search result quality | Yes | doc |
| Anthropic | `Claude-User` | User-initiated retrieval | Yes, stated for all its bots | doc |
| Anthropic | `Claude-Agent` | Anthropic-hosted browsers acting for a user. Token is added to a browser user-agent. Verify against `claude.com/.well-known/sail`. | Not stated | doc |
| Perplexity | `PerplexityBot` | Search index, not model training | Yes | doc |
| Perplexity | `Perplexity-User` | User-initiated fetch | Generally ignores | doc |
| Microsoft | `bingbot` | Bing index. Copilot grounds on it. No separate AI crawler. Page-level `ai-training` and `ai-grounding` preferences from 2027-02-01. | Yes | doc |
| Apple | `Applebot` | Siri, Spotlight, Safari search. May feed Apple models unless `Applebot-Extended` is disallowed. | Yes | doc |
| Apple | `Applebot-Extended` | Robots-only opt-out of model training. Pages stay searchable. | Yes | doc |
| Meta | `Meta-ExternalAgent` | Training and indexing | Yes | doc |
| Meta | `Meta-WebIndexer` | Meta AI search quality | Yes | doc |
| Meta | `Meta-ExternalFetcher` | User-requested fetch | "May bypass" | doc |
| Meta | `Meta-ExternalAds` | Advertising and business products | Yes | doc |
| Amazon | `Amazonbot` | Product improvement. May train models. | Yes | doc |
| Amazon | `Amzn-SearchBot`, `Amzn-User` | Alexa and Amazon search, and user fetch. No training. | Yes, and may not | doc |
| Mistral | `MistralAI-Training`, `MistralAI-Index`, `MistralAI-User` | Training, search index, user fetch | Yes, yes, controls access | doc |
| Common Crawl | `CCBot` | Open corpus widely used for training | Yes | doc |
| DuckDuckGo | `DuckDuckBot`, `DuckAssistBot` | Search, and AI answers with citations. No training. | Yes | doc |
| You.com, Kagi | `YouBot`, `Kagibot` | Search | Yes | doc |
| Brave | none | Search. Robots.txt does not prevent indexing. Use `noindex`. | Partial | doc |
| Cohere | none active | Says no crawler is used for training. `Coherebot` is reserved. | n/a | doc |
| ByteDance | `Bytespider` | No reachable official doc. Third parties report violations. | Unverified | unverified |

Vendor IP lists exist for most of these. Use them, or reverse DNS, to verify a request. A user-agent alone is spoofable. Vendor pages: [Google](https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers), [OpenAI](https://developers.openai.com/api/docs/bots), [Anthropic](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler), [Anthropic browsers](https://support.claude.com/en/articles/18234133), [Microsoft](https://blogs.bing.com/search/2026/10/your-content-your-choice-clearer-preferences-for-training-and-grounding/), [Perplexity](https://docs.perplexity.ai/docs/resources/perplexity-crawlers), [Apple](https://support.apple.com/en-us/119829), [Meta](https://developers.facebook.com/docs/sharing/webmasters/web-crawlers), [Amazon](https://developer.amazon.com/amazonbot), [Mistral](https://docs.mistral.ai/robots), [Common Crawl](https://commoncrawl.org/ccbot), [DuckDuckGo](https://duckduckgo.com/duckduckgo-help-pages/results/duckassistbot), [Kagi](https://kagi.com/bot).

## Shared training signal

A robots.txt group for the policy token `__usage_ai-training` states one training preference to every vendor that reads it. `Disallow` means no training. It is not a crawl rule, and a `*` group does not match it. [doc]

| Vendor | Status |
| --- | --- |
| Anthropic | Recognized since 2026-10-30. A `ClaudeBot` group wins over it. |
| Microsoft | Honored from 2027-02-01. A page-level Bingbot `ai-training` setting overrides it. |
| Google | Intends support in early 2027 |
| OpenAI | Aims to implement "in the coming months". Keep `GPTBot` rules. |

It is an individual IETF draft, not a standard. Add it alongside the vendor tokens, never instead of them, until each vendor confirms support.

## Policy options

| Policy | Effect | Cost |
| --- | --- | --- |
| A. Allow search, block training | Keeps ChatGPT search, Claude, Perplexity, Meta AI, Alexa, Copilot, and Google AI features. Recommended default for a public content site. | User-fetch bots still arrive. Bing's training control is the shared signal or a page-level preference, and Google's is `Google-Extended`. Amazon and Apple tokens may double as search. |
| B. Allow all | Maximum reach and the simplest file | Every vendor may train on the content, including through Common Crawl derivatives |
| C. Block AI | Disallow every AI token | You lose citations and referrals. User-fetch and agent bots still arrive. You cannot remove Google or Bing AI features through robots.txt without leaving their search index. |

Under C, use the Search Console "Search generative AI" control or `nosnippet` for Google. For Bing, publish `<meta name="Bingbot" content="ai-grounding:disallow">` or the same `X-Robots-Tag`, honored from 2027-02-01. Bing stops reading `noarchive` and `nocache` as AI preferences after 2027-03-01. [doc]

This template's `robots.ts` currently allows every crawler and lists the sitemap, which is policy B by default. Changing it is an owner decision.

## `robots.ts` sketch for policy A

A sketch, cross-checked against vendor pages. Do not ship without owner sign-off.

```ts
import type { MetadataRoute } from "next";
import { siteConfig } from "@/lib/site";

// Training and bulk-corpus crawlers only. Search and user-fetch bots are not
// listed, so they fall under the "*" group and stay allowed.
const TRAINING = [
  "GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended",
  "Meta-ExternalAgent", "CCBot", "MistralAI-Training",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/" },
      { userAgent: TRAINING, disallow: "/" },
      // Shared training preference. Not a crawler, so it needs its own group.
      { userAgent: "__usage_ai-training", disallow: "/" },
    ],
    sitemap: `${siteConfig.url}/sitemap.xml`,
  };
}
```

Decisions this sketch leaves to the owner:

- `Amazonbot` may train models and also feeds Alexa and Amazon search. It is omitted so the site keeps that reach. Add it to `TRAINING` only when blocking training outranks Amazon reach.
- `Content-Signal` is optional. It is a preference no vendor documents honoring. Prefer the `__usage_ai-training` group for a vendor-neutral training preference. Next.js 16.3 added an `other` field on a rule that can emit it, so check `next` in `package.json` first. Add `other: { "Content-Signal": "search=yes, ai-input=yes, ai-train=no" }` to the `*` rule only when the owner wants the declaration.
- The `sitemap` line is a global directive and applies to every group.

Two traps. A crawler that matches a specific group ignores the `*` group, so any rule you want it to obey must be inside its group. And blocking `Applebot-Extended` (or `Amazonbot`) changes reach if a vendor later reuses the token for search. Propagation takes about 24 hours for OpenAI and Amazon, 72 hours for DuckAssistBot, and 30 minutes for YouBot.

Hidden layer: check the CDN. From 2026-09-15, Cloudflare blocks Training and Agent crawlers by default on pages that display ads, for new domains, and keeps Search allowed. A site that blocks Training there also blocks multi-purpose crawlers such as Googlebot, Applebot, and Bingbot. [doc] Read the host's own settings before advising.

## Read logs

1. Match the tokens above, then verify with IP lists or reverse DNS.
2. Bucket training, search, and user-fetch separately.
3. Count `robots.txt` fetches. A bot that never fetches it is a signal.
4. Do not treat crawl counts as visibility. Crawl-to-referral ratios run from 118 to 1 up to 50,000 to 1. [unverified]
