/**
 * Read-only, zero-storage Koios REST proxy for multisig.cardanodefi.io
 *
 * Why this exists: api.koios.rest returns CORS headers on OPTIONS preflight
 * but omits Access-Control-Allow-Origin on POST responses, causing browsers
 * to reject direct client-side POST calls. This stateless pass-through allows
 * only 3 read-only Koios endpoints on mainnet/preprod with zero logging.
 */

const BASES = {
  mainnet: "https://api.koios.rest/api/v1",
  preprod: "https://preprod.koios.rest/api/v1",
};

const ALLOWED_ENDPOINTS = {
  account_info: "POST",
  address_info: "POST",
  account_list: "GET",
};

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  const net = String(req.query.net || "mainnet").toLowerCase();
  const ep = String(req.query.ep || "");
  const expectedMethod = ALLOWED_ENDPOINTS[ep];

  if (!BASES[net]) {
    return res.status(400).json({ error: "Invalid network. Use mainnet or preprod." });
  }
  if (!expectedMethod) {
    return res.status(400).json({ error: "Endpoint not allowed." });
  }

  const limit = ep === "account_list" ? "?limit=3" : "";
  const upstreamUrl = `${BASES[net]}/${ep}${limit}`;

  try {
    const fetchOpts = {
      method: expectedMethod,
      headers: { Accept: "application/json" },
    };
    if (expectedMethod === "POST") {
      fetchOpts.headers["Content-Type"] = "application/json";
      const bodyObj = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      fetchOpts.body = JSON.stringify(bodyObj);
    }

    const upstream = await fetch(upstreamUrl, fetchOpts);
    const text = await upstream.text();

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=15, stale-while-revalidate=30");
    return res.status(upstream.status).send(text);
  } catch (err) {
    return res.status(502).json({ error: "Upstream Koios request failed", detail: err.message });
  }
}
