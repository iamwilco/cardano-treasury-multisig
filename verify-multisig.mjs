#!/usr/bin/env node
/**
 * Cardano Treasury Multisig Readiness Verifier (Zero-Dependency Node 18+ CLI)
 *
 * Audits any Cardano Mainnet or Preprod multisig wallet against live Koios REST API
 * for CIP-1694 Treasury Withdrawal readiness + optional Native Script / Mesh backup audit.
 *
 * Usage:
 *   node verify-multisig.mjs --stake stake1... [--addr addr1...] [--network mainnet|preprod]
 *                            [--script ./backup.json] [--client "2027 Core Treasury Proposal"]
 *                            [--cert ./readiness-certificate.html] [--json]
 */

import fs from "node:fs";
import path from "node:path";

const KOIOS = {
  mainnet: "https://api.koios.rest/api/v1",
  preprod: "https://preprod.koios.rest/api/v1",
};

const MIN_RECOMMENDED_ADA = 15;

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--help" || token === "-h") {
      args.help = true;
    } else if (token === "--json") {
      args.json = true;
    } else if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

function printHelp() {
  console.log(`
Cardano Treasury Multisig Readiness Verifier (Koios API — Zero Dependencies)

Usage:
  node verify-multisig.mjs --stake <stake1...|stake_test1...> [options]
  node verify-multisig.mjs --addr  <addr1...|addr_test1...>   [options]

Options:
  --stake <bech32>     Stake / reward address (mandatory target for CIP-1694 treasury payouts)
  --addr <bech32>      Payment / base address (optional; auto-resolves stake address if base addr)
  --network <net>      mainnet | preprod (auto-detected from address prefix if omitted)
  --script <file>      Optional Mesh backup JSON or Cardano native script JSON to audit quorum
  --client <name>      Client / proposal label for the report & certificate
  --cert <file.html>   Write a printable HTML Treasury-Ready Certificate (Print -> Save as PDF)
  --json               Output machine-readable JSON audit result
  --help, -h           Show this help message

Examples:
  node verify-multisig.mjs --stake stake1u... --client "2027 Core Treasury Proposal" --cert readiness-cert.html
  node verify-multisig.mjs --addr addr_test1... --network preprod
`);
}

function detectNetwork(stake, addr) {
  const sample = stake || addr || "";
  if (sample.startsWith("stake_test1") || sample.startsWith("addr_test1")) return "preprod";
  if (sample.startsWith("stake1") || sample.startsWith("addr1")) return "mainnet";
  return null;
}

function validateBech32Prefix(value, expectedNetwork, kind) {
  if (!value) return { ok: true, skipped: true };
  const expectedPrefix =
    kind === "stake"
      ? expectedNetwork === "mainnet"
        ? "stake1"
        : "stake_test1"
      : expectedNetwork === "mainnet"
      ? "addr1"
      : "addr_test1";
  if (!value.startsWith(expectedPrefix)) {
    return {
      ok: false,
      detail: `Expected prefix "${expectedPrefix}" for ${expectedNetwork}, got "${value.slice(0, 14)}..."`,
    };
  }
  if (!/^[a-z0-9_]+$/.test(value) || value.length < 40) {
    return { ok: false, detail: `Malformed Bech32 ${kind} address length or characters.` };
  }
  return { ok: true, detail: `Valid ${expectedNetwork} ${kind} prefix (${expectedPrefix}...)` };
}

async function koiosPost(network, endpoint, body) {
  const url = `${KOIOS[network]}${endpoint}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Koios ${endpoint} HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

function formatAda(lovelace) {
  const n = Number(lovelace || 0) / 1_000_000;
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function inspectNativeScript(filePath) {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  // Support both Mesh backup JSON ({ payload: { ... } }) and raw Cardano NativeScript JSON
  const payload = raw.payload || raw;
  const nativeScript =
    payload.nativeScript ||
    payload.paymentScript ||
    (payload.type && payload.scripts ? payload : null);

  if (!nativeScript) {
    // Check Mesh backup fields if script is stored as CBOR or signers array
    if (Array.isArray(payload.signersAddresses) || Array.isArray(payload.signers)) {
      const signers = payload.signersAddresses || payload.signers;
      const req = Number(payload.numRequiredSigners || payload.required || 0);
      return evaluateQuorum(payload.type || "atLeast", req, signers.length, "Mesh Backup JSON");
    }
    return {
      status: "WARN",
      summary: "JSON loaded, but no standard nativeScript or signers array detected.",
      details: "Verify this is a Cardano Native Script or Mesh wallet backup export.",
    };
  }

  const sType = nativeScript.type;
  const scripts = Array.isArray(nativeScript.scripts) ? nativeScript.scripts : [];
  const keyCount = scripts.filter((s) => s.type === "sig").length || scripts.length;
  const required =
    sType === "all" ? keyCount : sType === "any" ? 1 : Number(nativeScript.required || 0);

  return evaluateQuorum(sType, required, keyCount, "Native Script JSON");
}

function evaluateQuorum(type, required, total, sourceLabel) {
  if (total < 2) {
    return {
      status: "FAIL",
      summary: `${sourceLabel}: only ${total} signer key(s) found — not a true multisig.`,
      details: "Treasury proposals require M-of-N keys (recommended 2-of-3 or 3-of-5).",
      meta: { type, required, total },
    };
  }
  if (required <= 1) {
    return {
      status: "FAIL",
      summary: `${sourceLabel}: ${required}-of-${total} (${type}) — SINGLE POINT OF FAILURE.`,
      details: "Any single compromised key can drain treasury funds. Require at least 2 signers.",
      meta: { type, required, total },
    };
  }
  if (required === total) {
    return {
      status: "WARN",
      summary: `${sourceLabel}: ${required}-of-${total} (${type}) — ZERO BACKUP KEY (lockout risk).`,
      details: "If any 1 signer loses a key or is unavailable, treasury funds are permanently locked. Prefer M < N (e.g., 2-of-3 or 3-of-5).",
      meta: { type, required, total },
    };
  }
  if (required > total) {
    return {
      status: "FAIL",
      summary: `${sourceLabel}: invalid quorum (${required} required > ${total} signers).`,
      details: "Unspendable script — required signatures exceed signer count.",
      meta: { type, required, total },
    };
  }
  return {
    status: "PASS",
    summary: `${sourceLabel}: ${required}-of-${total} (${type}) — resilient quorum.`,
    details: `Requires ${required} approvals; tolerates ${total - required} lost/unavailable key(s).`,
    meta: { type, required, total },
  };
}

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderCertificateHtml(report) {
  const badgeColor =
    report.overall === "READY"
      ? "#047857"
      : report.overall === "READY_WITH_WARNINGS"
      ? "#b45309"
      : "#b91c1c";
  const badgeLabel =
    report.overall === "READY"
      ? "TREASURY-READY (PASS)"
      : report.overall === "READY_WITH_WARNINGS"
      ? "READY WITH WARNINGS"
      : "NOT READY — ACTION REQUIRED";

  const rowsHtml = report.checks
    .map((c) => {
      const col =
        c.status === "PASS" ? "#047857" : c.status === "WARN" ? "#b45309" : c.status === "INFO" ? "#1e3a5f" : "#b91c1c";
      const bg =
        c.status === "PASS" ? "#ecfdf5" : c.status === "WARN" ? "#fffbeb" : c.status === "INFO" ? "#eff6ff" : "#fef2f2";
      return `<tr>
        <td><strong>${escHtml(c.gate)}</strong></td>
        <td><span style="display:inline-block;padding:2px 8px;border-radius:4px;font-weight:700;font-size:11px;color:${col};background:${bg};border:1px solid ${col}33;">${escHtml(c.status)}</span></td>
        <td><strong>${escHtml(c.summary)}</strong><br><span style="color:#475569;font-size:12px;">${escHtml(c.details)}</span></td>
      </tr>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Cardano Treasury Multisig Readiness Certificate — ${escHtml(report.client)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #0f172a; margin: 0; padding: 28px; background: #ffffff; }
  .sheet { max-width: 820px; margin: 0 auto; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 18px; }
  h1 { margin: 0 0 4px 0; font-size: 20px; letter-spacing: -0.01em; }
  .sub { margin: 0; color: #475569; font-size: 13px; }
  .verdict { padding: 8px 14px; border-radius: 6px; color: #fff; font-weight: 700; font-size: 12px; letter-spacing: 0.04em; background: ${badgeColor}; white-space: nowrap; }
  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 20px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; margin-bottom: 18px; font-size: 12.5px; }
  .meta-label { color: #64748b; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; word-break: break-all; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
  th { text-align: left; background: #0f172a; color: #fff; padding: 8px 10px; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; }
  td { padding: 9px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  .footer { margin-top: 22px; padding-top: 12px; border-top: 1px solid #cbd5e1; font-size: 11.5px; color: #475569; display: flex; justify-content: space-between; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
<div class="sheet">
  <div class="header">
    <div>
      <h1>Cardano Treasury Multisig Readiness Certificate</h1>
      <p class="sub">Live On-Chain CIP-1694 Verification Report &nbsp;·&nbsp; ${escHtml(report.client)}</p>
    </div>
    <div class="verdict">${badgeLabel}</div>
  </div>

  <div class="meta-grid">
    <div><div class="meta-label">Network</div><div><strong>${escHtml(report.network.toUpperCase())}</strong></div></div>
    <div><div class="meta-label">Verified At (UTC)</div><div><strong>${escHtml(report.verifiedAt)}</strong></div></div>
    <div style="grid-column: 1 / -1;"><div class="meta-label">Reward / Stake Address (CIP-1694 Payout Target)</div><div class="mono">${escHtml(report.stakeAddress || "Not resolved")}</div></div>
    ${report.paymentAddress ? `<div style="grid-column: 1 / -1;"><div class="meta-label">Payment / Base Address</div><div class="mono">${escHtml(report.paymentAddress)}</div></div>` : ""}
    <div><div class="meta-label">Controlled Balance</div><div><strong>${escHtml(report.metrics.totalAda)} ADA</strong> (${escHtml(report.metrics.utxoCount ?? "n/a")} UTxOs)</div></div>
    <div><div class="meta-label">Rewards Available / Withdrawn</div><div><strong>${escHtml(report.metrics.rewardsAda)} ADA</strong> / ${escHtml(report.metrics.withdrawnAda)} ADA</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width: 24%;">Verification Gate</th>
        <th style="width: 14%;">Status</th>
        <th>Finding &amp; Operational Impact</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="footer">
    <div>Data source: Live Koios REST API (${escHtml(KOIOS[report.network])})</div>
    <div>Prepared via Cardano Treasury Multisig Readiness Kit</div>
  </div>
</div>
</body>
</html>`;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help || (!args.stake && !args.addr)) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  let stakeAddress = args.stake || null;
  const paymentAddress = args.addr || null;
  const network = (args.network || detectNetwork(stakeAddress, paymentAddress) || "").toLowerCase();

  if (!KOIOS[network]) {
    console.error("ERROR: Could not determine network. Pass --network mainnet or --network preprod.");
    process.exit(1);
  }

  const checks = [];

  // Gate 1: Prefix & Network Hygiene
  const stakePref = validateBech32Prefix(stakeAddress, network, "stake");
  const addrPref = validateBech32Prefix(paymentAddress, network, "addr");
  if (!stakePref.ok || !addrPref.ok) {
    checks.push({
      gate: "1. Network & Prefix Match",
      status: "FAIL",
      summary: "Address prefix does not match target network.",
      details: [stakePref.detail, addrPref.detail].filter(Boolean).join(" | "),
    });
  } else {
    checks.push({
      gate: "1. Network & Prefix Match",
      status: "PASS",
      summary: `Confirmed ${network.toUpperCase()} Bech32 prefixes.`,
      details: "Prevents submitting a testnet address in a mainnet governance action.",
    });
  }

  // Gate 2: Optional Native Script / Mesh Backup Quorum Audit
  if (args.script) {
    try {
      const sc = inspectNativeScript(args.script);
      checks.push({ gate: "2. Native Script Quorum", ...sc });
    } catch (err) {
      checks.push({
        gate: "2. Native Script Quorum",
        status: "FAIL",
        summary: `Failed to parse script file: ${args.script}`,
        details: err.message,
      });
    }
  } else {
    checks.push({
      gate: "2. Native Script Quorum",
      status: "INFO",
      summary: "No --script JSON supplied (skipped offline quorum check).",
      details: "Pass --script <wallet-backup.json> to verify M-of-N threshold & backup safety.",
    });
  }

  // Query Payment Address (if provided) to resolve stake_address & UTxO count
  let addrInfo = null;
  let utxoCount = null;
  let paymentAdaNum = null;
  if (paymentAddress && addrPref.ok) {
    const infoRes = await koiosPost(network, "/address_info", { _addresses: [paymentAddress] });
    addrInfo = infoRes?.[0] || null;
    if (addrInfo) {
      paymentAdaNum = Number(addrInfo.balance || 0) / 1_000_000;
      utxoCount = Array.isArray(addrInfo.utxo_set) ? addrInfo.utxo_set.length : 0;
      if (!stakeAddress && addrInfo.stake_address) {
        stakeAddress = addrInfo.stake_address;
      }
    }
  }

  // Gate 3, 4, 5, 6, 7: Stake Account Live Audit via Koios /account_info
  let accountInfo = null;
  if (stakeAddress && validateBech32Prefix(stakeAddress, network, "stake").ok) {
    const accRes = await koiosPost(network, "/account_info", { _stake_addresses: [stakeAddress] });
    accountInfo = accRes?.[0] || null;
  }

  if (!stakeAddress) {
    checks.push({
      gate: "3. Stake Registration (CIP-1694)",
      status: "FAIL",
      summary: "No stake address found (payment-only / enterprise address).",
      details: "Cardano CIP-1694 Treasury Withdrawals pay to a registered stake credential (stake1...). Rebuild multisig with stake keys enabled.",
    });
  } else if (!accountInfo) {
    checks.push({
      gate: "3. Stake Registration (CIP-1694)",
      status: "FAIL",
      summary: "Stake address NOT found or NOT registered on-chain.",
      details: "In Mesh Multisig: open Staking -> select a Pool -> select Auto-Abstain DRep -> click RegisterAndDelegate (requires ~15-20 ADA funded first).",
    });
  } else {
    const isRegistered = accountInfo.status === "registered";
    checks.push({
      gate: "3. Stake Registration (CIP-1694)",
      status: isRegistered ? "PASS" : "FAIL",
      summary: isRegistered
        ? `Stake credential is REGISTERED on ${network}.`
        : `Stake credential status is "${accountInfo.status}" (NOT registered).`,
      details: isRegistered
        ? `Deposit: ${formatAda(accountInfo.deposit)} ADA. Eligible to receive CIP-1694 Treasury Withdrawal payouts.`
        : "Must submit a Stake Registration certificate with M-of-N signatures before referencing this address in a governance action.",
    });

    // Gate 4: DRep Governance Delegation
    const drep = accountInfo.delegated_drep;
    if (drep) {
      const isAbstain = String(drep).toLowerCase().includes("abstain");
      checks.push({
        gate: "4. DRep Delegation",
        status: "PASS",
        summary: isAbstain ? `Delegated to ${drep} (recommended neutral posture).` : `Delegated to DRep: ${drep}`,
        details: "Clean Conway governance state (CIP-0181 decouples reward withdrawals, but explicit Auto-Abstain keeps treasury voting neutral).",
      });
    } else {
      checks.push({
        gate: "4. DRep Delegation",
        status: "WARN",
        summary: "No DRep delegation recorded.",
        details: "CIP-0181 allows withdrawals without DRep delegation, but setting Auto-Abstain via Mesh Staking -> RegisterAndDelegate is best practice for treasury wallets.",
      });
    }

    // Gate 5: SPO Pool Delegation
    const pool = accountInfo.delegated_pool;
    checks.push({
      gate: "5. Stake Pool (SPO) Delegation",
      status: pool ? "PASS" : "WARN",
      summary: pool ? `Delegated to SPO: ${pool}` : "Not delegated to a Stake Pool.",
      details: pool
        ? "Idle ADA in the multisig earns staking rewards while awaiting milestone disbursements."
        : "Optional, but delegating to a pool in Mesh Staking unlocks the RegisterAndDelegate workflow and earns ADA rewards on idle funds.",
    });

    // Gate 6: Operational ADA & Fee Buffer
    const controlledAda = Number(accountInfo.total_balance || 0) / 1_000_000;
    const effectiveAda = paymentAdaNum !== null ? paymentAdaNum : controlledAda;
    checks.push({
      gate: "6. Operational Fee Buffer",
      status: effectiveAda >= MIN_RECOMMENDED_ADA ? "PASS" : "WARN",
      summary: `${effectiveAda.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ADA available.`,
      details:
        effectiveAda >= MIN_RECOMMENDED_ADA
          ? `Meets >= ${MIN_RECOMMENDED_ADA} ADA operational buffer for co-signing fees, stake/DRep updates, and min-UTxO collateral.`
          : `Fund with at least ${MIN_RECOMMENDED_ADA}-20 ADA before running staking, test withdrawal, or stablecoin conversion transactions.`,
    });

    // Gate 7: Rewards & Withdrawal History
    checks.push({
      gate: "7. Reward Account Snapshot",
      status: "INFO",
      summary: `Rewards available: ${formatAda(accountInfo.rewards_available)} ADA | Total withdrawn: ${formatAda(accountInfo.withdrawals)} ADA`,
      details: `Total controlled balance across stake credential: ${formatAda(accountInfo.total_balance)} ADA.`,
    });
  }

  const hasFail = checks.some((c) => c.status === "FAIL");
  const hasWarn = checks.some((c) => c.status === "WARN");
  const overall = hasFail ? "NOT_READY" : hasWarn ? "READY_WITH_WARNINGS" : "READY";

  const report = {
    client: args.client || "Cardano Treasury Proposal Multisig",
    network,
    verifiedAt: new Date().toISOString(),
    stakeAddress,
    paymentAddress,
    overall,
    metrics: {
      totalAda: accountInfo ? formatAda(accountInfo.total_balance) : paymentAdaNum !== null ? paymentAdaNum.toFixed(2) : "0.00",
      rewardsAda: accountInfo ? formatAda(accountInfo.rewards_available) : "0.00",
      withdrawnAda: accountInfo ? formatAda(accountInfo.withdrawals) : "0.00",
      utxoCount,
    },
    checks,
  };

  if (args.cert) {
    const outPath = path.resolve(args.cert);
    fs.writeFileSync(outPath, renderCertificateHtml(report), "utf8");
  }

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const C = {
      reset: "\x1b[0m",
      bold: "\x1b[1m",
      green: "\x1b[32m",
      yellow: "\x1b[33m",
      red: "\x1b[31m",
      cyan: "\x1b[36m",
      dim: "\x1b[2m",
    };
    const verdictColor = overall === "READY" ? C.green : overall === "READY_WITH_WARNINGS" ? C.yellow : C.red;
    console.log(`\n${C.bold}=== CARDANO TREASURY MULTISIG READINESS AUDIT ===${C.reset}`);
    console.log(`Client:   ${report.client}`);
    console.log(`Network:  ${network.toUpperCase()}  |  Verified: ${report.verifiedAt}`);
    console.log(`Stake:    ${stakeAddress || "N/A"}`);
    if (paymentAddress) console.log(`Payment:  ${paymentAddress}`);
    console.log(`Verdict:  ${verdictColor}${C.bold}${overall}${C.reset}\n`);

    for (const c of checks) {
      const sc =
        c.status === "PASS" ? C.green : c.status === "WARN" ? C.yellow : c.status === "INFO" ? C.cyan : C.red;
      console.log(`${sc}[${c.status.padEnd(4)}]${C.reset} ${C.bold}${c.gate}${C.reset} — ${c.summary}`);
      console.log(`       ${C.dim}${c.details}${C.reset}`);
    }
    if (args.cert) {
      console.log(`\n${C.green}Certificate written:${C.reset} ${path.resolve(args.cert)}`);
    }
    console.log("");
  }

  process.exit(hasFail ? 2 : 0);
}

main().catch((err) => {
  console.error("FATAL:", err.message);
  process.exit(1);
});
