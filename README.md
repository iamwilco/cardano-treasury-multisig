# Cardano Treasury Multisig Toolkit

Open-source, zero-custody CIP-1694 verification tool, portable native-script builder, and step-by-step setup guide for Cardano treasury multisig wallets.

Designed for **Cardano treasury proposers, delivery administrators, and DReps** to verify on-chain payout readiness before governance submission — with zero wallet connections, zero backend, and zero platform lock-in.

## What's Included

- **Web App (`web/index.html`):** Single-file, 100% client-side static site ready for Vercel, Cloudflare Pages, or GitHub Pages (e.g., `multisig.cardanodefi.io`).
  - **Verify:** Live read-only Koios audit across 7 CIP-1694 gates (network/prefix match, native-script quorum safety, on-chain stake registration, DRep delegation, SPO delegation, operational ADA buffer, reward account snapshot), shareable DRep verification URLs (`?stake=stake1...&net=mainnet`), and printable PDF Readiness Certificates.
  - **Script & Backup:** Builds standard Cardano Layer-1 `M-of-N` native scripts with quorum safety checks (`1-of-N` and `N-of-N` guardrails) and downloadable offline recovery kits compatible with Mesh Multisig, Eternl, BroClan, and `cardano-cli`.
  - **How-To Guide:** Interactive Preprod → Mainnet checklist for Mesh Multisig (`multisig.meshjs.dev`), documenting exact UI steps and known gotchas.
  - **Docs:** CIP-1694, CIP-0181, offline recovery, and privacy architecture reference.
- **CLI Verifier (`verify-multisig.mjs`):** Zero-dependency Node.js 18+ CLI running the same 7 live Koios checks and exporting printable HTML/PDF Readiness Certificates.
- **Public Setup Guide (`docs/setup-guide.md`):** Standalone Markdown version of the Preprod → Mainnet runbook.

## Quick Start

### Run the Web App Locally
Open `web/index.html` directly in any browser, or serve it locally:
```sh
npx serve web
```

### Deploy to Vercel (e.g. `multisig.cardanodefi.io`)
1. Push this repository to GitHub.
2. Import the repository in Vercel and set **Root Directory** to `web` (Framework Preset: `Other`, Build Command: empty, Output Directory: `.`).
3. Under **Project Settings → Domains**, add `multisig.cardanodefi.io` and configure the CNAME record (`multisig → cname.vercel-dns.com`) if DNS is managed externally.

### Run the CLI Verifier (Node 18+, Zero Dependencies)
```sh
node verify-multisig.mjs \
  --stake stake1u... \
  --script ./wallet-backup.json \
  --client "2027 Core Treasury Proposal" \
  --cert ./readiness-certificate.html
```

## Privacy & Security

- **100% client-side:** Queries public read-only Koios REST APIs (`api.koios.rest` / `preprod.koios.rest`) directly from the browser or terminal.
- **Zero custody:** Never connects a wallet, never handles seed phrases or private keys, and never submits transactions.
- **No tracking:** Zero analytics, zero cookies, zero server storage.

## License

MIT — see [LICENSE](./LICENSE). Source: [github.com/iamwilco/cardano-treasury-multisig](https://github.com/iamwilco/cardano-treasury-multisig).
