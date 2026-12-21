# Cardano Treasury Multisig Toolkit

[Open the toolkit](https://multisig.cardanodefi.io/) to check a public Cardano treasury address, prepare a native multisig script or follow the setup checklist. The toolkit runs without a connected wallet and cannot sign or submit transactions.

## Workflows

- **[Verify](https://multisig.cardanodefi.io/#verify)** checks public mainnet or preprod address data through Koios. Supply a native script or supported backup to include a quorum check. Review the results before sharing a link or printing a report.
- **[Script builder](https://multisig.cardanodefi.io/#script)** creates an M-of-N native script from public signer information. Review the threshold and export the recovery kit for offline storage.
- **[Setup guide](https://multisig.cardanodefi.io/#guide)** walks through preprod testing and mainnet setup. A [standalone guide](docs/setup-guide.md) is also available.
- **[Documentation](https://multisig.cardanodefi.io/#docs)** covers stake registration, native scripts, recovery and verification.

## Data handling

The hosted verifier sends public address queries through the [read-only proxy](web/api/koios.js) to Koios. The command-line verifier contacts Koios directly. The browser parses script files and generates recovery kits locally.

Never enter seed phrases or private keys. Shared verification links can reveal a stake address and network. Keep wallet backups, recovery files and reports out of Git.

## Run locally

Serve the web interface with Python 3 from the repository root.

```sh
python3 -m http.server 8001 --bind 127.0.0.1 --directory web
```

Open [127.0.0.1:8001](http://127.0.0.1:8001/). The static server supports the builder and guides. Live verification requires the hosted app or a deployment that routes `/api/koios` to `web/api/koios.js`. For Vercel, set the project root to `web` and leave the build command empty.

## Command-line verification

Use Node.js 18 or later. No package installation is required.

```sh
node verify-multisig.mjs --help
```

Set `STAKE_ADDRESS` to the public stake address you want to check. To include a local script and write a printable report, run the following from the repository root. This example keeps both files in the parent directory.

```sh
node verify-multisig.mjs --stake "$STAKE_ADDRESS" \
  --script ../native-script.json --cert ../readiness-report.html
```

Omit `--script` to skip quorum analysis. Omit `--cert` for terminal output only.

## License

Project code is available under the [MIT License](LICENSE). See the bundled [Inter](web/assets/fonts/inter-LICENSE.txt) and [Geist Mono](web/assets/fonts/geist-mono-LICENSE.txt) licenses for font terms.
