# Cardano Treasury Multisig Toolkit

Open-source, zero-custody CIP-1694 verification tool, portable native-script builder, and step-by-step setup guide for Cardano treasury multisig wallets.

Designed for **Cardano treasury proposers, delivery administrators, and DReps** to verify on-chain payout readiness before governance submission — without connecting a wallet.

## What's Included

- **Web App (`web/index.html`):** Zero-build interface with local fonts, styles and JavaScript in `web/assets/`. Live address lookups use the read-only Koios proxy in `web/api/koios.js`.
  - **Verify:** Live read-only Koios audit across 7 CIP-1694 gates (network/prefix match, native-script quorum safety, on-chain stake registration, DRep delegation, SPO delegation, operational ADA buffer, reward account snapshot), shareable DRep verification URLs (`?stake=stake1...&net=mainnet`), and printable PDF Readiness Certificates.
  - **Script builder:** Builds standard Cardano Layer-1 `M-of-N` native scripts with quorum safety checks (`1-of-N` and `N-of-N` guardrails) and downloadable offline recovery kits compatible with Mesh Multisig, Eternl, BroClan, and `cardano-cli`.
  - **Setup guide:** Interactive Preprod → Mainnet checklist for Mesh Multisig (`multisig.meshjs.dev`), documenting exact UI steps and known gotchas.
  - **Docs:** Stake registration, native scripts, recovery, privacy and CLI verification.
- **CLI Verifier (`verify-multisig.mjs`):** Zero-dependency Node.js 18+ CLI running the same 7 live Koios checks and exporting printable HTML/PDF Readiness Certificates.
- **Public Setup Guide (`docs/setup-guide.md`):** Standalone Markdown version of the Preprod → Mainnet runbook.

## Quick Start

### Run the Web App Locally
For a static preview of the interface, script builder and guide, serve the web directory:
```sh
python3 -m http.server 8001 --directory web
```

Open [localhost:8001](http://localhost:8001/). A static server does not run the API. For live checks, use the [hosted toolkit](https://multisig.cardanodefi.io/) or run a local server that routes `/api/koios` to `web/api/koios.js`.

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

- **Address lookups:** The hosted app sends public addresses to Koios through the read-only proxy. Script parsing and recovery kit generation run locally. The CLI queries Koios directly.
- **Zero custody:** Never connects a wallet, never handles seed phrases or private keys, and never submits transactions.
- **No tracking:** Zero analytics, zero cookies, zero server storage.

## License

MIT — see [LICENSE](./LICENSE). Source: [github.com/iamwilco/cardano-treasury-multisig](https://github.com/iamwilco/cardano-treasury-multisig).
