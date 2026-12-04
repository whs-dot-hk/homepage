+++
title = "Google Antigravity Now Officially Supports Hong Kong"
description = "Google has updated its Antigravity FAQ to include Hong Kong and Macau, ending the HKD billing mismatch and opening direct access to Gemini 4 Hydrogen, Neon, and Carbon."
date = 2026-12-04T05:30:00Z
updated = 2026-12-04T05:30:00Z
template = "article.html"

[taxonomies]
collections = ["Article"]

[extra]
category = "AI"
category_slug = "ai"
poster = "/media/google-antigravity-hong-kong/hero-hk-antigravity.png"
+++

![Google Antigravity is now officially available in Hong Kong](/media/google-antigravity-hong-kong/hero-hk-antigravity.png)

On **December 3, 2026**, Google updated its official **Google Antigravity** FAQ and regional availability documentation to formally add **Hong Kong** and **Macau** to the platform's list of supported territories.

For developers in Hong Kong, the update removes a long-standing friction point: local users can now connect directly from Hong Kong networks with a Hong Kong Google Account—no region switching or proxy workarounds required.

## Ending the HKD Billing & "Starter Quota" Mismatch

Before this update, Hong Kong developers faced an awkward split between Google's consumer AI subscriptions and its agentic development environment:

- **Google One AI plans were already sold in Hong Kong**, billed in Hong Kong dollars (HKD) and working normally on the standard Gemini web interface.
- **Google Antigravity excluded Hong Kong** in its own regional eligibility checks. Signing in with a Hong Kong Terms of Service (ToS) country or an HKD Google Payments profile triggered `ineligible` errors (`loadCodeAssist` failures) or locked paid subscribers onto the **Antigravity Starter Quota** with higher-tier models greyed out.
- Users who had prepaid for annual plans in HKD and tried to migrate their account region elsewhere frequently ran into entitlement desyncs between their billing profile and Antigravity.

With Hong Kong now listed as an officially supported region, both direct local access and HKD-billed Google AI plan entitlements align cleanly.

## Account & Eligibility Requirements

Even with regional support live, Antigravity still enforces a few baseline account checks:

1. **Personal Google Account**: You must sign in with a personal `@gmail.com` account; Google Workspace (enterprise or education) accounts are not covered under the consumer tier.
2. **Age Verification (18+)**: Your Google Account must belong to a user aged 18 or older and have completed age verification where prompted.
3. **Aligned Account Country**: Both your Google Terms of Service country and your active Google Payments profile must be set to a supported region (which now includes Hong Kong). If your account is still registered to an unsupported region, Google provides the [Country Association Form](https://policies.google.com/country-association-form) to request an update.

## Hong Kong Plans, Pricing, and Model Access

While Antigravity can be used for free at entry level, available models and rate limits scale with your **Google AI** subscription tier in Hong Kong:

| Plan | HK Monthly Price | Cloud Storage | Antigravity & Model Access |
| :--- | :--- | :--- | :--- |
| **Free / Starter** | HK$0 | Standard | Basic quota with **Gemini 4 Hydrogen** |
| **Google AI Plus** | **HK$38 / mo** | 400 GB | 2x Gemini limits (**Gemini 4 Hydrogen**), expanded Google Flow, basic integrations |
| **Google AI Pro** | **HK$158 / mo** | 5 TB | 4x Gemini limits, Deep Research, YouTube Premium Lite, 200 Colab compute units/mo, expanded Antigravity rate limits with **Gemini 4 Neon** |
| **Google AI Ultra** | **From HK$799 / mo** | 20 TB–30 TB | 5x–20x Pro limits, YouTube Premium Family, 2,000 Colab compute units/mo, Project Genie, highest Antigravity rate limits with **Gemini 4 Carbon** and **Gemini 4 Neon** |

## A Note on Third-Party Models

While Google's own Gemini 4 model family is governed by Antigravity's updated regional rollout, **third-party models** integrated into the ecosystem (such as Anthropic's **Claude** series) remain subject to their respective providers' regional policies. Availability of those models on a Hong Kong account depends on the individual model authorization shown inside your Antigravity settings.
