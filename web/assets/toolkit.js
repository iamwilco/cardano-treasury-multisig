(function () {
  const KOIOS = {
    mainnet: "https://api.koios.rest/api/v1",
    preprod: "https://preprod.koios.rest/api/v1"
  };

  async function queryKoios(net, ep, bodyObj) {
    const isHttp = window.location.protocol === "http:" || window.location.protocol === "https:";
    const url = isHttp
      ? `/api/koios?net=${encodeURIComponent(net)}&ep=${encodeURIComponent(ep)}`
      : `${KOIOS[net]}/${ep}${ep === "account_list" ? "?limit=3" : ""}`;
    const opts = bodyObj
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(bodyObj)
        }
      : { method: "GET", headers: { Accept: "application/json" } };
    const res = await fetch(url, opts);
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Koios /${ep} HTTP ${res.status}${detail ? ": " + detail.slice(0, 120) : ""}`);
    }
    return res.json();
  }

  const phone = window.matchMedia("(max-width: 720px)");
  const themeButton = document.getElementById("btn-theme");
  function setTheme(dark) {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    themeButton.setAttribute("aria-pressed", String(dark));
    themeButton.title = dark ? "Light theme" : "Dark theme";
  }
  setTheme(document.documentElement.dataset.theme === "dark");
  themeButton.addEventListener("click", () => {
    setTheme(document.documentElement.dataset.theme !== "dark");
    try { localStorage.setItem("cdf-theme", document.documentElement.dataset.theme); } catch {}
  });

  // Keep existing deep links and support anchors inside the guide and docs.
  function navigate() {
    const hash = location.hash.slice(1);
    const anchor = document.getElementById(hash === "report" ? "v-report" : hash);
    const section = anchor?.closest(".view") ||
      document.getElementById("view-" + hash) || document.getElementById("view-verify");
    document.querySelectorAll(".view").forEach(view => view.classList.toggle("active", view === section));
    document.querySelectorAll("nav a[data-view],.index a").forEach(link => {
      const active = link.dataset.view ? section.id === "view-" + link.dataset.view : link.hash === location.hash;
      if (active) link.setAttribute("aria-current", link.dataset.view ? "page" : "location");
      else link.removeAttribute("aria-current");
    });
    if (anchor && section.contains(anchor) && !anchor.hidden) anchor.scrollIntoView();
    else window.scrollTo(0,0);
  }

  // ---------------- PURE-JS BECH32 & CIP-19 CARDANO ADDRESS DECODER ----------------
  const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

  function bech32Polymod(values) {
    let chk = 1;
    for (const v of values) {
      const b = chk >>> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ v;
      for (let i = 0; i < 5; i++) {
        if ((b >>> i) & 1) chk ^= BECH32_GEN[i];
      }
    }
    return chk;
  }

  function bech32HrpExpand(hrp) {
    const out = [];
    for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >>> 5);
    out.push(0);
    for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
    return out;
  }

  function bech32Decode(str) {
    const clean = str.trim();
    if (clean.length < 8 || clean.length > 200) return { error: "Invalid Bech32 length" };
    if (clean !== clean.toLowerCase() && clean !== clean.toUpperCase()) return { error: "Mixed case in Bech32" };
    const lower = clean.toLowerCase();
    const pos = lower.lastIndexOf("1");
    if (pos < 1 || pos + 7 > lower.length) return { error: "Missing Bech32 separator" };
    const hrp = lower.slice(0, pos);
    const data = [];
    for (let i = pos + 1; i < lower.length; i++) {
      const d = BECH32_CHARSET.indexOf(lower[i]);
      if (d === -1) return { error: "Invalid Bech32 character" };
      data.push(d);
    }
    if (bech32Polymod(bech32HrpExpand(hrp).concat(data)) !== 1) {
      return { error: "Invalid Bech32 checksum" };
    }
    const words = data.slice(0, -6);
    // Convert 5-bit words to 8-bit bytes
    let acc = 0, bits = 0;
    const bytes = [];
    for (const w of words) {
      acc = (acc << 5) | w;
      bits += 5;
      while (bits >= 8) {
        bits -= 8;
        bytes.push((acc >>> bits) & 0xff);
      }
    }
    if (bits >= 5 || ((acc << (8 - bits)) & 0xff) !== 0) {
      return { error: "Invalid Bech32 padding" };
    }
    return { hrp, bytes };
  }

  function bytesToHex(arr) {
    return Array.from(arr, b => b.toString(16).padStart(2, "0")).join("");
  }

  function decodeSignerInput(raw) {
    const val = (raw || "").trim();
    if (!val) return { kind: "empty" };
    if (/^[0-9a-fA-F]{56}$/.test(val)) {
      const hex = val.toLowerCase();
      return { kind: "hex", paymentHash: hex, stakeHash: hex, network: null, label: "56-char hex keyHash" };
    }
    if (/^(addr|addr_test|stake|stake_test)1/i.test(val)) {
      const dec = bech32Decode(val);
      if (dec.error) return { kind: "error", error: dec.error };
      const { hrp, bytes } = dec;
      const header = bytes[0];
      const addrType = (header >>> 4) & 0x0f;
      const netId = header & 0x0f;
      const network = netId === 1 ? "mainnet" : "preprod";

      // CIP-19 Base Address (types 0..3): 1 header + 28 payment + 28 stake = 57 bytes
      if (addrType <= 3 && bytes.length === 57) {
        return {
          kind: "base",
          network,
          hrp,
          paymentHash: bytesToHex(bytes.slice(1, 29)),
          stakeHash: bytesToHex(bytes.slice(29, 57)),
          paymentIsScript: addrType === 1 || addrType === 3,
          stakeIsScript: addrType === 2 || addrType === 3
        };
      }
      // CIP-19 Enterprise Address (types 6..7): 1 header + 28 payment = 29 bytes (NO STAKE KEY)
      if ((addrType === 6 || addrType === 7) && bytes.length === 29) {
        return {
          kind: "enterprise",
          network,
          hrp,
          paymentHash: bytesToHex(bytes.slice(1, 29)),
          stakeHash: null
        };
      }
      // CIP-19 Reward / Stake Address (types 14..15): 1 header + 28 stake = 29 bytes
      if ((addrType === 14 || addrType === 15) && bytes.length === 29) {
        return {
          kind: "stake",
          network,
          hrp,
          paymentHash: null,
          stakeHash: bytesToHex(bytes.slice(1, 29))
        };
      }
      return { kind: "error", error: `Unsupported Cardano address type (${addrType}, ${bytes.length} bytes)` };
    }
    return { kind: "error", error: "Paste addr1..., addr_test1..., stake1..., or 56-char hex keyHash" };
  }

  // Only read on an explicit Paste press. Leave native paste available everywhere.
  function addressField(input) {
    input.setAttribute("autocorrect", "off");
    input.enterKeyHint = "done";
    if (!navigator.clipboard?.readText) return;
    const wrap = document.createElement("div");
    wrap.className = "address-field";
    const action = document.createElement("button");
    action.type = "button";
    action.className = "phone-only text-btn";
    const note = document.createElement("small");
    note.setAttribute("role", "status");
    input.replaceWith(wrap);
    wrap.append(input, action, note);
    const label = input.getAttribute("aria-label") || input.labels[0].textContent;
    action.setAttribute("aria-label", "Paste into " + label);
    action.textContent = "Paste";
    input.addEventListener("input", () => { note.textContent = ""; });
    action.addEventListener("click", async () => {
      const previous = input.value;
      let text;
      try {
        text = (await navigator.clipboard.readText()).trim();
      } catch {
        note.textContent = "Touch and hold the field to paste.";
        input.focus();
        return;
      }
      if (!input.isConnected || input.disabled || input.value !== previous) return;
      const stake = /^stake(?:_test)?1[a-z0-9]+$/i.test(text);
      const addr = /^addr(?:_test)?1[a-z0-9]+$/i.test(text);
      const allowed = input.id === "v-stake" ? stake : input.id === "v-addr" ? addr :
        stake || addr || /^[0-9a-f]{56}$/i.test(text);
      if (!allowed) {
        note.textContent = input.dataset.k ? "Copy a public address or a key hash." :
          input.id === "v-stake" ? "Copy a stake address first." : "Copy a payment address first.";
        return;
      }
      input.value = text;
      input.dispatchEvent(new Event("input", {bubbles:true}));
    });
  }

  // ---------------- VERIFIER ----------------
  const elStake = document.getElementById("v-stake");
  const elAddr = document.getElementById("v-addr");
  const elNet = document.getElementById("v-network");
  const elLabel = document.getElementById("v-label");
  const elScript = document.getElementById("v-script");
  const elStatus = document.getElementById("v-status");
  const btnShareRes = document.getElementById("btn-share-result");
  const btnPrint = document.getElementById("btn-print");
  let uploadedScript = null;
  let lastVerifiedContext = null;

  function autoDetectNet() {
    const sample = (elStake.value.trim() || elAddr.value.trim());
    if (sample.startsWith("stake_test1") || sample.startsWith("addr_test1")) elNet.value = "preprod";
    else if (sample.startsWith("stake1") || sample.startsWith("addr1")) elNet.value = "mainnet";
  }
  addressField(elStake);
  addressField(elAddr);
  elStake.addEventListener("input", autoDetectNet);
  elAddr.addEventListener("input", autoDetectNet);

  const form = document.getElementById("verify-form");
  const report = document.getElementById("v-report");
  const jump = document.querySelector(".report-jump");
  const example = document.getElementById("btn-example");
  const removeFile = document.getElementById("remove-file");
  const filename = document.getElementById("filename");
  const gates = ["Network and checksum", "Native script quorum", "Stake registration",
    "DRep delegation", "Stake pool delegation", "Fee balance", "Reward account"];
  const statuses = { PASS:"Pass", FAIL:"Fail", WARN:"Review", INFO:"Info" };

  function readiness(checks = []) {
    document.getElementById("check-count").textContent = checks.length + " / " + gates.length;
    document.getElementById("check-list").innerHTML = gates.map((name, index) => {
      const status = checks[index]?.status;
      const label = status ? statuses[status] : checks.length ? "Skipped" : "—";
      return `<li>${name}<span class="tag tag-${status || 'empty'}">${label}</span></li>`;
    }).join("");
    document.getElementById("check-note").hidden = checks.length > 0;
    jump.hidden = checks.length === 0;
  }
  function clearReport() {
    if (!report.hidden) readiness();
    report.hidden = true;
    lastVerifiedContext = null;
    elStatus.textContent = "";
    elStatus.classList.remove("error");
    if (location.hash === "#report") history.replaceState(null, "", location.pathname + location.search + "#verify");
  }
  function busy(active) {
    form.querySelectorAll("button, input, select").forEach(control => control.disabled = active);
    form.setAttribute("aria-busy",String(active));
  }
  readiness();
  form.addEventListener("input",clearReport);
  function discardFile() {
    elScript.value = "";
    filename.textContent = "Choose a JSON file";
    removeFile.hidden = true;
    uploadedScript = null;
    clearReport();
  }
  removeFile.addEventListener("click", discardFile);
  elScript.addEventListener("change", async () => {
    const file = elScript.files[0];
    if (!file) return discardFile();
    busy(true);
    try {
      uploadedScript = JSON.parse(await file.text());
      filename.textContent = file.name;
      removeFile.hidden = false;
    } catch {
      discardFile();
      elStatus.classList.add("error");
      elStatus.textContent = "Could not read the JSON file. Select a valid script or Mesh backup.";
    } finally {
      busy(false);
    }
  });

  function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function fmtAda(lovelace) {
    return (Number(lovelace || 0) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function auditNativeScript(raw) {
    const payload = raw.payload || raw;
    const ns = payload.nativeScript || payload.paymentScript || (payload.type && payload.scripts ? payload : null);
    let type = "atLeast", req = 0, total = 0, label = "Native Script JSON";
    if (ns) {
      type = ns.type;
      const sc = Array.isArray(ns.scripts) ? ns.scripts : [];
      total = sc.filter(s => s.type === "sig").length || sc.length;
      req = type === "all" ? total : type === "any" ? 1 : Number(ns.required || 0);
    } else if (Array.isArray(payload.signersAddresses) || Array.isArray(payload.signers)) {
      label = "Mesh Backup JSON";
      total = (payload.signersAddresses || payload.signers).length;
      req = Number(payload.numRequiredSigners || payload.required || 0);
    } else {
      return { status: "WARN", summary: "JSON loaded, no standard nativeScript or signers array found.", details: "Export a Mesh wallet backup JSON or standard Cardano Native Script." };
    }
    if (total < 2 || req <= 1) return { status: "FAIL", summary: `${label}: ${req}-of-${total} (${type}) — single point of failure.`, details: "Any single key can move funds. Require at least 2-of-3 or 3-of-5." };
    if (req > total) return { status: "FAIL", summary: `${label}: invalid quorum (${req} > ${total}).`, details: "Unspendable script." };
    if (req === total) return { status: "WARN", summary: `${label}: ${req}-of-${total} (${type}) — zero backup key.`, details: "If any 1 signer loses access, treasury funds are locked. Prefer M < N." };
    return { status: "PASS", summary: `${label}: ${req}-of-${total} (${type}) — resilient quorum.`, details: `Requires ${req} approvals; tolerates ${total - req} unavailable signer(s).` };
  }

  async function runVerification() {
    clearReport();
    let stake = elStake.value.trim();
    const addr = elAddr.value.trim();
    const net = elNet.value;
    const label = elLabel.value.trim() || "Cardano Treasury Proposal Multisig";

    if (!stake && !addr) {
      elStake.focus();
      elStatus.classList.add("error");
      elStatus.textContent = "Enter a stake address (stake1...) or payment address (addr1...).";
      return;
    }

    busy(true);
    elStatus.textContent = "Querying Koios " + net + "...";

    const checks = [];
    const expStake = net === "mainnet" ? "stake1" : "stake_test1";
    const expAddr = net === "mainnet" ? "addr1" : "addr_test1";

    // Validate Bech32 checksum + prefix
    const stakeDec = stake ? bech32Decode(stake) : null;
    const addrDec = addr ? bech32Decode(addr) : null;
    const stakeOk = !stake || (!stakeDec.error && stake.startsWith(expStake));
    const addrOk = !addr || (!addrDec.error && addr.startsWith(expAddr));

    checks.push({
      gate: "1. Network & Bech32 Checksum",
      status: stakeOk && addrOk ? "PASS" : "FAIL",
      summary: stakeOk && addrOk ? `Valid ${net.toUpperCase()} Bech32 address & checksum.` : `Address prefix or checksum invalid for ${net.toUpperCase()}.`,
      details: stakeOk && addrOk
        ? "Prevents typos or submitting a testnet address in a mainnet governance action."
        : [stakeDec && stakeDec.error, addrDec && addrDec.error, `Expected ${expStake}... / ${expAddr}...`].filter(Boolean).join(" · ")
    });

    if (uploadedScript) {
      checks.push({ gate: "2. Native Script Quorum", ...auditNativeScript(uploadedScript) });
    } else {
      checks.push({
        gate: "2. Native Script Quorum",
        status: "INFO",
        summary: "No script JSON provided (optional).",
        details: "Upload a Mesh backup JSON or Cardano Native Script to verify M-of-N safety."
      });
    }

    try {
      let paymentAda = null;
      if (addr && addrOk) {
        const aData = await queryKoios(net, "address_info", { _addresses: [addr] });
        if (aData && aData[0]) {
          paymentAda = Number(aData[0].balance || 0) / 1e6;
          if (!stake && aData[0].stake_address) {
            stake = aData[0].stake_address;
            elStake.value = stake;
          }
        }
      }

      let acc = null;
      if (stake && stake.startsWith(expStake) && !bech32Decode(stake).error) {
        const data = await queryKoios(net, "account_info", { _stake_addresses: [stake] });
        acc = data && data[0] ? data[0] : null;
      }

      if (!stake) {
        checks.push({
          gate: "3. Stake Registration (CIP-1694)",
          status: "FAIL",
          summary: "No stake address resolved (enterprise / payment-only address).",
          details: "CIP-1694 Treasury Withdrawals pay to a registered stake credential (stake1...). Rebuild with stake keys enabled."
        });
      } else if (!acc) {
        checks.push({
          gate: "3. Stake Registration (CIP-1694)",
          status: "FAIL",
          summary: "Stake credential not registered on-chain.",
          details: "Fund wallet with 20 ADA → Mesh Staking → pick a Pool → Auto-Abstain → RegisterAndDelegate."
        });
      } else {
        const reg = acc.status === "registered";
        checks.push({
          gate: "3. Stake Registration (CIP-1694)",
          status: reg ? "PASS" : "FAIL",
          summary: reg ? `Registered on ${net} (${fmtAda(acc.deposit)} ADA deposit).` : `Status: ${acc.status} (not registered).`,
          details: reg ? "Eligible payout target for CIP-1694 Treasury Withdrawal governance actions." : "Register stake certificate before governance submission."
        });
        checks.push({
          gate: "4. DRep Governance Delegation",
          status: acc.delegated_drep ? "PASS" : "WARN",
          summary: acc.delegated_drep ? `Delegated to ${acc.delegated_drep}` : "No DRep delegation recorded.",
          details: acc.delegated_drep
            ? "Explicit governance posture recorded on-chain."
            : "CIP-0181 allows withdrawals without DRep delegation, but Auto-Abstain is recommended for treasury neutrality."
        });
        checks.push({
          gate: "5. Stake Pool (SPO) Delegation",
          status: acc.delegated_pool ? "PASS" : "WARN",
          summary: acc.delegated_pool ? `Delegated to ${acc.delegated_pool}` : "Not delegated to a stake pool.",
          details: acc.delegated_pool
            ? "Idle ADA earns staking rewards while awaiting milestone payouts."
            : "Optional — selecting a pool in Mesh Staking unlocks RegisterAndDelegate and earns rewards on idle ADA."
        });
        const bal = paymentAda !== null ? paymentAda : Number(acc.total_balance || 0) / 1e6;
        checks.push({
          gate: "6. Operational Fee Buffer",
          status: bal >= 15 ? "PASS" : "WARN",
          summary: `${bal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ADA available.`,
          details: bal >= 15
            ? "Meets >= 15 ADA buffer for co-signing fees, stake updates, and min-UTxO."
            : "Fund with at least 15–20 ADA before running staking, withdrawal, or conversion transactions."
        });
        checks.push({
          gate: "7. Reward Account Snapshot",
          status: "INFO",
          summary: `Rewards available: ${fmtAda(acc.rewards_available)} ADA · Withdrawn: ${fmtAda(acc.withdrawals)} ADA`,
          details: `Total controlled balance across stake credential: ${fmtAda(acc.total_balance)} ADA.`
        });
      }

      const hasFail = checks.some(c => c.status === "FAIL");
      const hasWarn = checks.some(c => c.status === "WARN");
      const verdictText = hasFail ? "Not ready" : hasWarn ? "Ready with warnings" : "Treasury-ready";
      const verdictTag = hasFail ? "FAIL" : hasWarn ? "WARN" : "PASS";
      const verifiedAt = new Date().toISOString().slice(0,19).replace("T"," ") + " UTC";
      document.getElementById("r-meta").textContent = `${label} · ${net} · ${verifiedAt}`;
      document.getElementById("r-verdict").innerHTML = `<span class="tag tag-${verdictTag}">${verdictText}</span>`;
      const balance = acc ? "₳"+fmtAda(acc.total_balance) : paymentAda !== null ? "₳"+paymentAda.toFixed(2) : "—";
      document.getElementById("r-metrics").innerHTML = `
        <div><div class="k">Stake address</div><div class="v-mono">${esc(stake || "Not resolved")}</div></div>
        <div><div class="k">${!acc && paymentAda !== null ? "Payment" : "Controlled"} balance</div><div class="v">${balance}</div></div>
        <div><div class="k">Rewards available</div><div class="v">${acc ? "₳"+fmtAda(acc.rewards_available) : "—"}</div></div>
      `;
      document.getElementById("r-tbody").innerHTML = checks.map((c,index) => `
        <tr>
          <td><strong>${gates[index]}</strong></td>
          <td><span class="tag tag-${c.status}">${statuses[c.status]}</span></td>
          <td><strong>${esc(c.summary)}</strong><span class="cell-detail">${esc(c.details)}</span></td>
        </tr>
      `).join("");
      document.getElementById("r-source").textContent = "Koios · " + KOIOS[net];
      lastVerifiedContext = stake ? { stake, net, label, verdict: verdictText } : null;
      readiness(checks);
      report.hidden = false;
      btnShareRes.hidden = !stake;
      elStatus.textContent = "Verification complete.";
      if (document.getElementById("view-verify").classList.contains("active")) {
        report.scrollIntoView();
        document.getElementById("report-title").focus({preventScroll:true});
      }
    } catch (err) {
      elStatus.classList.add("error");
      const hint = window.location.protocol === "file:"
        ? " (Opened via file:// — Koios blocks browser POST CORS locally; use the hosted site or `node verify-multisig.mjs`.)"
        : "";
      elStatus.textContent = "Koios request failed: " + err.message + hint;
    } finally {
      busy(false);
    }
  }

  form.addEventListener("submit", event => { event.preventDefault(); runVerification(); });
  btnPrint.addEventListener("click", () => window.print());
  btnShareRes.addEventListener("click", () => openShareModal(true));

  example.addEventListener("click", async () => {
    clearReport();
    busy(true);
    elStatus.textContent = "Fetching a live registered Mainnet stake address from Koios...";
    try {
      const data = await queryKoios("mainnet", "account_list", null);
      if (data && data[0] && data[0].stake_address) {
        discardFile();
        elNet.value = "mainnet";
        elStake.value = data[0].stake_address;
        elAddr.value = "";
        elLabel.value = "Mainnet Registered Stake Example";
        await runVerification();
      } else {
        elStatus.textContent = "No example address was returned. Try again later.";
      }
    } catch (err) {
      elStatus.classList.add("error");
      elStatus.textContent = "Could not fetch example: " + err.message;
    } finally {
      busy(false);
    }
  });

  // ---------------- NATIVE SCRIPT & BECH32 RECOVERY BUILDER ----------------
  let signers = [
    { name: "Signer 1", role: "Proposer", raw: "" },
    { name: "Signer 2", role: "Proposer", raw: "" },
    { name: "Signer 3", role: "Admin", raw: "" },
    { name: "Signer 4", role: "Admin", raw: "" },
    { name: "Signer 5", role: "Backup", raw: "" }
  ];
  let activeScriptTab = "payment";

  const elSigners = document.getElementById("signers-container");
  const elSName = document.getElementById("s-name");
  const elSNet = document.getElementById("s-net");
  const elSReq = document.getElementById("s-req");
  const elQNotice = document.getElementById("quorum-notice");
  const elScriptOut = document.getElementById("script-output");
  const elSStatus = document.getElementById("s-status");

  document.querySelectorAll("[data-script-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      activeScriptTab = btn.dataset.scriptTab;
      document.querySelectorAll("[data-script-tab]").forEach(b => {
        const on = b.dataset.scriptTab === activeScriptTab;
        b.classList.toggle("active", on);
        b.setAttribute("aria-pressed", on ? "true" : "false");
      });
      updateScript();
    });
  });

  function renderDecodedLine(dec, targetNet) {
    if (dec.kind === "empty") return "";
    if (dec.kind === "error") return `<span class="tag tag-FAIL">Invalid</span><span>${esc(dec.error)}</span>`;
    const netMismatch = dec.network && dec.network !== targetNet;
    if (dec.kind === "enterprise") {
      return `<span class="tag tag-WARN">No stake key</span><span>pay: ${dec.paymentHash.slice(0, 14)}…</span><span style="color:var(--warn);">Mesh Staking tab stays hidden without a stake key — use a base address.</span>`;
    }
    if (dec.kind === "stake") {
      return `<span class="tag tag-INFO">Stake only</span>${netMismatch ? `<span class="tag tag-FAIL">Wrong network (${dec.network})</span>` : ""}<span>stake: ${dec.stakeHash.slice(0, 16)}…</span>`;
    }
    if (dec.kind === "hex") {
      return `<span class="tag tag-PASS">Key hash</span><span>${dec.paymentHash.slice(0, 20)}…</span>`;
    }
    return `<span class="tag tag-PASS">Base address</span>${netMismatch ? `<span class="tag tag-FAIL">Wrong network (${dec.network})</span>` : ""}<span>pay: ${dec.paymentHash.slice(0, 14)}…</span><span>stake: ${dec.stakeHash.slice(0, 14)}…</span>`;
  }

  function renderSigners() {
    const targetNet = elSNet.value;
    document.getElementById("signer-count").textContent = signers.length;
    elSigners.innerHTML = signers.map((s, i) => {
      const dec = decodeSignerInput(s.raw);
      return `<div class="signer-row">
        <div class="signer-grid">
          <input type="text" aria-label="Signer ${i+1} name" placeholder="Name" value="${esc(s.name)}" data-i="${i}" data-k="name">
          <select aria-label="Signer ${i+1} role" data-i="${i}" data-k="role">
            ${["Proposer", "Admin", "Backup", "Observer"].map(r => `<option ${s.role === r ? "selected" : ""}>${r}</option>`).join("")}
          </select>
          <input type="text" class="mono" aria-label="Signer ${i+1} address or key hash" placeholder="Address or key hash" autocomplete="off" autocapitalize="off" value="${esc(s.raw)}" data-i="${i}" data-k="raw" spellcheck="false">
          <button class="rm-btn" aria-label="Remove signer ${i+1}" ${signers.length <= 2 ? "disabled" : ""} title="Remove signer" data-rm="${i}">×</button>
        </div>
        <div class="signer-decoded" id="sdec-${i}">${renderDecodedLine(dec, targetNet)}</div>
      </div>`;
    }).join("");

    elSigners.querySelectorAll("[data-k=raw]").forEach(addressField);
    elSigners.querySelectorAll("input,select").forEach(el => {
      el.addEventListener("input", (e) => {
        const idx = Number(e.target.dataset.i);
        signers[idx][e.target.dataset.k] = e.target.value;
        const dec = decodeSignerInput(signers[idx].raw);
        document.getElementById("sdec-" + idx).innerHTML = renderDecodedLine(dec, elSNet.value);
        updateScript();
      });
    });
    elSigners.querySelectorAll("[data-rm]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (signers.length <= 2) return;
        const index = Number(btn.dataset.rm);
        if (phone.matches && signers[index].raw.trim() && !window.confirm("Remove this signer and their entered address or key hash?")) return;
        signers.splice(index, 1);
        renderSigners();
      });
    });
    updateScript();
  }

  function buildBundle() {
    const name = elSName.value.trim() || "Cardano Treasury Multisig";
    const net = elSNet.value;
    const req = Math.max(1, Number(elSReq.value || 1));
    const total = signers.length;
    const type = req === total ? "all" : req === 1 ? "any" : "atLeast";

    const decodedList = signers.map((s, idx) => ({
      slot: idx + 1,
      name: s.name.trim() || `Signer ${idx + 1}`,
      role: s.role,
      input: s.raw.trim() || null,
      decoded: decodeSignerInput(s.raw)
    }));

    const paymentScript = {
      type,
      ...(type === "atLeast" ? { required: req } : {}),
      scripts: decodedList.map(d => ({
        type: "sig",
        keyHash: d.decoded.paymentHash || `<SIGNER_${d.slot}_PAYMENT_KEYHASH>`
      }))
    };

    const stakeScript = {
      type,
      ...(type === "atLeast" ? { required: req } : {}),
      scripts: decodedList.map(d => ({
        type: "sig",
        keyHash: d.decoded.stakeHash || `<SIGNER_${d.slot}_STAKE_KEYHASH>`
      }))
    };

    return {
      schema: "cardano-treasury-multisig-recovery/v2",
      exportedAt: new Date().toISOString(),
      walletName: name,
      network: net,
      quorum: { required: req, total, rule: `${req}-of-${total}` },
      signers: decodedList.map(d => ({
        slot: d.slot,
        name: d.name,
        role: d.role,
        addressOrInput: d.input || "PENDING",
        paymentKeyHash: d.decoded.paymentHash || null,
        stakeKeyHash: d.decoded.stakeHash || null
      })),
      paymentScript,
      stakeScript,
      decodedMeta: decodedList
    };
  }

  function updateScript() {
    const b = buildBundle();
    const { required: m, total: n } = b.quorum;
    const targetNet = elSNet.value;

    const enterpriseCount = b.decodedMeta.filter(d => d.decoded.kind === "enterprise").length;
    const netMismatchCount = b.decodedMeta.filter(d => d.decoded.network && d.decoded.network !== targetNet).length;
    const errorCount = b.decodedMeta.filter(d => d.decoded.kind === "error").length;

    let notices = [];
    if (m <= 1) notices.push(`<div class="notice notice-fail"><strong>Unsafe quorum (${m}-of-${n}):</strong> Any single key can drain funds. Require M &gt;= 2.</div>`);
    else if (m > n) notices.push(`<div class="notice notice-fail"><strong>Invalid quorum (${m}-of-${n}):</strong> Required signatures exceed signers.</div>`);
    else if (m === n) notices.push(`<div class="notice notice-warn"><strong>Lockout risk (${m}-of-${n}):</strong> Zero redundancy — 1 lost key freezes funds. Prefer M &lt; N.</div>`);
    else notices.push(`<div class="notice notice-pass"><strong>Resilient quorum (${m}-of-${n}):</strong> ${m} approvals required. ${n - m} ${n - m === 1 ? "signer can" : "signers can"} be unavailable.</div>`);

    if (enterpriseCount > 0) notices.push(`<div class="notice notice-warn"><strong>${enterpriseCount} enterprise address(es) detected:</strong> Missing stake key — Mesh's Staking tab will stay hidden until replaced with full base addresses.</div>`);
    if (netMismatchCount > 0) notices.push(`<div class="notice notice-fail"><strong>${netMismatchCount} signer address(es) do not match ${targetNet.toUpperCase()}.</strong></div>`);
    if (errorCount > 0) notices.push(`<div class="notice notice-fail"><strong>${errorCount} signer input(s) failed Bech32 checksum validation.</strong></div>`);

    elQNotice.innerHTML = notices.join("");
    const activeObj = activeScriptTab === "stake" ? b.stakeScript : b.paymentScript;
    elScriptOut.textContent = JSON.stringify(activeObj, null, 2);
    if (activeObj.scripts.some(entry => entry.keyHash.startsWith("<SIGNER_"))) {
      elQNotice.insertAdjacentHTML("beforeend", '<span class="draft-note">Draft · The preview contains placeholders for missing keys.</span>');
    }
  }

  document.getElementById("btn-preview").addEventListener("click", () => {
    document.querySelector(".preview").scrollIntoView();
  });
  document.getElementById("btn-add-signer").addEventListener("click", () => {
    signers.push({ name: `Signer ${signers.length + 1}`, role: "Backup", raw: "" });
    renderSigners();
    if (phone.matches) {
      const added = elSigners.lastElementChild;
      const name = added.querySelector("[data-k=name]");
      name.focus({preventScroll:true});
      name.select();
      added.scrollIntoView({block:"center"});
    }
  });
  elSName.addEventListener("input", updateScript);
  elSReq.addEventListener("input", updateScript);
  elSNet.addEventListener("change", renderSigners);

  document.getElementById("btn-copy-json").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(elScriptOut.textContent);
      elSStatus.textContent = "Copied the " + activeScriptTab + " script.";
    } catch {
      window.getSelection().selectAllChildren(elScriptOut);
      elSStatus.textContent = "Script selected. Use your device’s copy command.";
    }
    setTimeout(() => { elSStatus.textContent = ""; }, 2200);
  });

  document.getElementById("btn-dl-bundle").addEventListener("click", () => {
    const b = buildBundle();
    const { decodedMeta, ...cleanBundle } = b;
    const blob = new Blob([JSON.stringify(cleanBundle, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${b.walletName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-recovery-kit.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    elSStatus.textContent = "Recovery kit downloaded (includes both paymentScript & stakeScript).";
    setTimeout(() => { elSStatus.textContent = ""; }, 2600);
  });

  renderSigners();

  // ---------------- HOW-TO GUIDE CHECKLIST ----------------
  const PHASES = [
    {
      title: "Phase 1 · Signers and quorum",
      time: "~15 min",
      steps: [
        { id: "p1_1", text: "Choose a resilient M-of-N quorum (2-of-3 under $500k; 3-of-5 for $500k+)", note: "Never use 1-of-N or N-of-N." },
        { id: "p1_2", text: "Verify every signer's browser wallet (Eternl / Lace / Typhon) passes Mesh CIP-8 sign-in on Preprod", note: "Ledger/Trezor CIP-8 login is limited in Mesh — confirm before Mainnet." },
        { id: "p1_3", text: "Collect full Cardano base addresses (addr1... WITH stake key) and validate them in the script builder", note: "Reject payment-only enterprise addresses — they hide the Staking tab." }
      ]
    },
    {
      title: "Phase 2 · Preprod rehearsal",
      time: "~20 min",
      steps: [
        { id: "p2_1", text: "Switch wallets to Preprod → multisig.meshjs.dev → New Wallet → Save → Add signers → Signature Rule → Create", note: "Confirm every signer's Stake Key auto-populates in Step 2." },
        { id: "p2_2", text: "Confirm Staking appears in the sidebar and fund with 50 tADA from the Preprod faucet", note: "If Staking is missing, a signer provided an enterprise address." },
        { id: "p2_3", text: "Open Staking → select a Pool → select Auto-Abstain DRep → click RegisterAndDelegate → M-of-N sign & submit", note: "Staking Actions stays hidden until a Pool ID is selected first." },
        { id: "p2_4", text: "Send a 5 tADA test payout via Build and test Import Wallet → Upload JSON", note: "Confirm that each signer can co-sign and recover the wallet." }
      ]
    },
    {
      title: "Phase 3 · Mainnet deployment",
      time: "~30 min",
      steps: [
        { id: "p3_1", text: "Switch wallets to Mainnet → create final wallet with verified addr1... base addresses and At Least rule", note: "Creation is permanent — double-check every signer before clicking Create." },
        { id: "p3_2", text: "Fund the Mainnet multisig with 20 ADA operational buffer", note: "Covers 2 ADA refundable stake deposit, tx fees, and min-UTxO." },
        { id: "p3_3", text: "Open Staking → select Pool → Auto-Abstain DRep → RegisterAndDelegate → M-of-N sign & submit", note: "Registers the stake1... reward credential required for CIP-1694 payouts." },
        { id: "p3_4", text: "Enable Email Notifications on Wallet Overview (and optionally link Discord in /user) for all signers", note: "Prevents missed signature windows on milestone payouts." }
      ]
    },
    {
      title: "Phase 4 · Verification and handoff",
      time: "~15 min",
      steps: [
        { id: "p4_1", text: "Run Verify on your Mainnet stake1... address and confirm zero FAIL gates", note: "Export the PDF Readiness Certificate and copy the live share link." },
        { id: "p4_2", text: "Download Mesh backup JSON + Native Script CBOR + the recovery kit and distribute encrypted copies to signers", note: "Portable to Eternl, BroClan, or cardano-cli." },
        { id: "p4_3", text: "Paste the verified stake1... reward address and live verification link into Ekklesia / GovTool", note: "After enactment, claim treasury funds via Staking → Withdrawal." }
      ]
    }
  ];

  const GUIDE_KEY = "cardanodefi_multisig_guide_v1";
  let guideDone = {};
  try { guideDone = JSON.parse(localStorage.getItem(GUIDE_KEY)) || {}; } catch {}
  document.getElementById("phase-links").innerHTML = PHASES.map((p,i) =>
    `<a href="#phase-${i+1}">${esc(p.title)}</a>`).join("") + '<a href="#screens">Mesh screen reference</a>';

  const chooser = document.getElementById("choose-phase");
  const nextStep = document.getElementById("next-step");
  chooser.innerHTML = '<option value="" disabled selected>Jump to phase</option>' +
    PHASES.map((phase,i) => `<option value="phase-${i+1}">${esc(phase.title)}</option>`).join("") +
    '<option value="screens">Mesh screen reference</option>';
  chooser.addEventListener("change", () => {
    document.getElementById(chooser.value).scrollIntoView();
    chooser.value = "";
  });
  nextStep.addEventListener("click", () => {
    const next = document.querySelector("[data-sid]:not(:checked)");
    if (!next) return;
    next.focus({preventScroll:true});
    next.closest(".step-row").scrollIntoView({block:"center"});
  });
  function renderGuide() {
    const all = PHASES.flatMap(p => p.steps);
    const done = all.filter(s => guideDone[s.id]).length;
    chooser.options[0].textContent = `Phases · ${done}/${all.length}`;
    nextStep.disabled = done === all.length;
    nextStep.textContent = nextStep.disabled ? "Complete" : "Next step →";
    document.getElementById("g-fill").style.width = Math.round((done / all.length) * 100) + "%";
    document.getElementById("g-text").textContent = `${done} / ${all.length}`;

    document.getElementById("guide-phases").innerHTML = PHASES.map((p,i) => `
      <div class="phase-bar" id="phase-${i+1}"><h2>${esc(p.title)}</h2><span>${esc(p.time)}</span></div>
      <div>
        ${p.steps.map(s => `
          <label class="step-row ${guideDone[s.id] ? "done" : ""}">
            <input type="checkbox" ${guideDone[s.id] ? "checked" : ""} data-sid="${s.id}">
            <div>
              <div class="step-title">${esc(s.text)}</div>
              <div class="step-note">${esc(s.note)}</div>
            </div>
          </label>
        `).join("")}
      </div>
    `).join("");

    document.querySelectorAll("[data-sid]").forEach(cb => {
      cb.addEventListener("change", (e) => {
        guideDone[e.target.dataset.sid] = e.target.checked;
        try { localStorage.setItem(GUIDE_KEY, JSON.stringify(guideDone)); } catch {}
        const id = e.target.dataset.sid;
        renderGuide();
        document.querySelector(`[data-sid="${id}"]`).focus({preventScroll:true});
      });
    });
  }
  document.getElementById("btn-reset-guide").addEventListener("click", () => {
    if (phone.matches && Object.values(guideDone).some(Boolean) && !window.confirm("Clear all completed steps on this device?")) return;
    guideDone = {};
    try { localStorage.setItem(GUIDE_KEY, "{}"); } catch {}
    renderGuide();
  });
  renderGuide();

  // ---------------- SHARE MODAL ----------------
  const modal = document.getElementById("share-modal");
  const shareUrlInput = document.getElementById("share-url-input");
  const shareTitleEl = document.getElementById("share-card-title");
  const shareStatus = document.getElementById("share-status");
  const btnShareX = document.getElementById("btn-share-x");
  const btnShareTg = document.getElementById("btn-share-tg");
  const btnShareNative = document.getElementById("btn-share-native");

  function openShareModal(useVerified) {
    const base = window.location.protocol.startsWith("http")
      ? `${window.location.origin}${window.location.pathname}`
      : "https://multisig.cardanodefi.io/";

    let shareUrl = base + (location.hash === "#report" ? "#verify" : location.hash);
    let shareText = "Cardano DeFi treasury multisig toolkit";
    let cardTitle = "Treasury multisig · Cardano DeFi";

    if (useVerified && lastVerifiedContext) {
      const p = new URLSearchParams();
      p.set("stake", lastVerifiedContext.stake);
      p.set("net", lastVerifiedContext.net);
      if (lastVerifiedContext.label) p.set("label", lastVerifiedContext.label);
      shareUrl = `${base}?${p.toString()}#verify`;
      shareText = `CIP-1694 verification for ${lastVerifiedContext.label} · ${lastVerifiedContext.verdict}`;
      cardTitle = `${lastVerifiedContext.label} · ${lastVerifiedContext.verdict}`;
    }

    shareUrlInput.value = shareUrl;
    shareTitleEl.textContent = cardTitle;
    btnShareX.href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`;
    btnShareTg.href = `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`;
    btnShareNative.hidden = !navigator.share;
    document.getElementById("share-note").textContent = useVerified && lastVerifiedContext
      ? "The link includes the stake address, network and label. It reruns the lookup without the payment address or script file."
      : "Share the toolkit without including form entries.";
    shareStatus.textContent = "";
    modal.showModal();
  }

  document.getElementById("btn-open-share").addEventListener("click", () => openShareModal(!!lastVerifiedContext && document.getElementById("view-verify").classList.contains("active")));
  document.getElementById("btn-close-share").addEventListener("click", () => modal.close());
  modal.addEventListener("click", event => {
    if (event.target !== modal) return;
    const r = modal.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) modal.close();
  });


  document.getElementById("btn-copy-share").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(shareUrlInput.value);
      shareStatus.textContent = "Copied.";
    } catch {
      shareUrlInput.select();
      shareStatus.textContent = "Link selected. Use your device’s copy command.";
    }
  });
  btnShareNative.addEventListener("click", async () => {
    try {
      await navigator.share({ title: shareTitleEl.textContent, url: shareUrlInput.value });
    } catch {}
  });
  window.addEventListener("hashchange", navigate);
  navigate();
  // Auto-run if loaded via ?stake=... link
  const qs = new URLSearchParams(window.location.search);
  if (qs.get("stake") || qs.get("addr")) {
    if (qs.get("stake")) elStake.value = qs.get("stake");
    if (qs.get("addr")) elAddr.value = qs.get("addr");
    if (qs.get("net") === "preprod" || qs.get("net") === "mainnet") elNet.value = qs.get("net");
    else autoDetectNet();
    if (qs.get("label")) elLabel.value = qs.get("label");
    runVerification();
  }
})();
