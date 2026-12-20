# Mesh Multisig Setup Guide (Preprod → Mainnet)

Step-by-step guide to deploying and verifying a Cardano Layer-1 `M-of-N` native-script multisig wallet on [multisig.meshjs.dev](https://multisig.meshjs.dev/) for CIP-1694 treasury withdrawals.

## Before You Start: 3 Real Mesh Multisig Gotchas

1. **The `Staking` tab is hidden by default unless stake keys are present.** Every signer must provide a full Cardano **base address** (`addr1...` / `addr_test1...` with a stake key) — never a payment-only enterprise address — or set an explicit credential under **Advanced → Stake Credential**.
2. **The `RegisterAndDelegate` button stays hidden until you pick a pool.** On `/wallets/[wallet]/staking`, select a pool under **Select Stake Pool** (or paste a Pool ID into **Manually Enter Pool ID:**) before **Staking Actions** appears.
3. **Test hardware wallets on Preprod first.** Mesh's wallet login uses CIP-8 `signData`, where standalone Ledger and Trezor support is limited. Confirm every signer can connect and sign via Eternl, Lace, or Typhon on Preprod before touching Mainnet.

---

## Phase 1 — Quorum & Signer Preparation (~15 min)

- Choose a resilient `M-of-N` threshold (`M >= 2` and `M < N`): **2-of-3** for smaller grants, **3-of-5** for `$500k+` treasuries.
- Collect from every signer: name, role, email (for signature notifications), browser wallet extension, Preprod base address (`addr_test1...`), and Mainnet base address (`addr1...`).

## Phase 2 — Mandatory Preprod Dress Rehearsal (~20 min)

*Creation in Mesh is final — signers and rules cannot be edited afterward. Always run Preprod first.*

1. Switch browser wallets to **Preprod** (`networkId = 0`).
2. Open `https://multisig.meshjs.dev/` → **Connect Wallet** → **Wallets** → **New Wallet**.
3. **Step 1 (`Save`):** Enter wallet name, description, and your signer name → **Save & Continue**.
4. **Step 2 (`Create`):** Click **Add signer** for each signer and paste their `addr_test1...` base address (verify **Stake Key** auto-populates). Set **Signature Rule** (`Required = M`), confirm **Advanced → Script Type** is `At Least — N of M must sign`, then click **Create**.
5. Confirm **Staking** appears in the left sidebar. Fund the multisig address with **50 tADA** from the Preprod faucet.
6. Open **Staking** → pick a pool → set **Governance vote delegation (DRep)** to **`Auto-Abstain`** → click **`RegisterAndDelegate`** → collect `M` signatures in **Transactions** and submit.
7. Send a **5 tADA** test payout via **Build** and test exporting/re-importing the wallet JSON via **Overview → Download backup** and **Import Wallet → Upload JSON**.

## Phase 3 — Mainnet Deployment (~30 min)

1. Switch browser wallets to **Mainnet** (`networkId = 1`).
2. Repeat **New Wallet** with verified Mainnet `addr1...` base addresses and exact `M-of-N` **At Least** rule. Verify the **Native Script** preview before clicking **Create**.
3. Fund with **20 ADA** (covers the 2 ADA refundable stake deposit, tx fees, and min-UTxO).
4. Open **Staking** → select a pool → set DRep to **`Auto-Abstain`** → click **`RegisterAndDelegate`** → collect `M` signatures in **Transactions** and submit.
5. Have every signer enable **Email Notifications** on Wallet **Overview** (and optionally link **Discord** under `/user`).

## Phase 4 — Live On-Chain Verification & Handoff (~15 min)

1. Verify the Mainnet `stake1...` address using the web Verifier (`web/index.html`) or CLI (`node verify-multisig.mjs --stake stake1... --script ./wallet-backup.json --cert ./readiness-certificate.html`).
2. Confirm zero `FAIL` gates (especially Gate 3: **Stake Registration = REGISTERED**).
3. Export the **PDF Readiness Certificate**, copy the **live verification link**, and distribute encrypted copies of the **Mesh JSON backup + Native Script JSON/CBOR** to all signers for offline recovery (Eternl, BroClan, or `cardano-cli`).
4. Paste the verified `stake1...` reward address into the Ekklesia / GovTool Treasury Withdrawal payload. After enactment, claim incoming funds via **Staking → Withdrawal**.
