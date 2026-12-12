# Offline asset catalog

The seed contains public candidate records from [OpenFIGI (Bloomberg), v3 mapping](https://api.openfigi.com/v3/mapping).
Each record keeps the provider's name, codes, FIGI levels and UTC retrieval time. Keep this attribution with the seed.
The snapshot spans 2026-12-12T05:44:25Z through 2026-12-12T05:46:33Z.

This is a curated sample of listed instruments in Korea, the US, Japan, Hong Kong and selected
other markets, plus five underlying crypto assets. The public ticker mappings cover examples of
share classes, depositary receipts, funds and instruments with the same ticker across markets.
Only the fixed mapping requests supply data. Search pages, filter totals and other providers' codes
are outside this sample. The archive contains no redistribution clearance. Review the applicable
provider terms and required notices before publishing or widening distribution.

## Reproduce the seed

Use Node.js from the repository root. Supply the reviewed `batches.json` archive as a local file.
The archive and original HTTP responses stay outside the repository. Both commands run offline.

```sh
node config/scripts/development/asset-catalog/generate.mjs batches.json
node config/scripts/development/asset-catalog/generate.mjs batches.json --check
```

The first command writes and verifies a temporary file beside the previous seed, then renames it
to `src/shared/asset-catalog/seed.generated.ts`. A failed validation or incomplete write leaves the
previous seed in place. The second command compares its bytes without writing.

| File                | SHA-256                                                            |
| ------------------- | ------------------------------------------------------------------ |
| `batches.json`      | `3625a531e76209cf9e1c30ad333ec4318a43e755e59cdefc6bd6261d6262f9ed` |
| `seed.generated.ts` | `f3ca0c3b444bfae549370b1764be62c045fd1bc81e3d94994c8e0406fce519ae` |

`recipe.mjs` lists the 260 ordered jobs and expected instrument types. Each consecutive group of five
`request` objects forms one JSON POST body. The archive is an ordered array of 52 receipts containing
`url`, `retrievedAt`, `request`, `response`, `requestSha256` and `responseSha256`. In this snapshot compact
UTF-8 JSON serialization of each request and response matches the original bytes. A new snapshot
requires separate review of the evidence, fingerprint, exceptions and alias bindings.

Generation requires a single result per job, exact ticker, market, sector and expected instrument
type, valid FIGI checksums at every supplied level, unique requests and unique primary FIGIs.
Batch 49 job 1 requested `2330` on `TT` and returned `TT (Taiwan Stock Exchange)`. This row is
excluded. Any other discrepancy stops generation. The 259 accepted candidates comprise 186 common
stocks, 2 preference shares, 7 ADRs, 1 NY registered share, 58 ETPs and 5 underlying crypto assets.

## Review a refresh

Keep each snapshot in a separate private directory outside the checkout. The following commands
only emit public request bodies and validate saved evidence. Neither command contacts OpenFIGI.

```sh
node config/scripts/development/asset-catalog/generate.mjs --requests
node config/scripts/development/asset-catalog/generate.mjs archive --review
```

1. Reuse the existing receipts for a rebuild. For a separately authorized refresh, review the
   ticker list and expected types first. Each output line of `--requests` is one exact UTF-8
   request body without the line ending. Use only those public inputs. Keep user searches,
   holdings, accounts, credentials and local identifiers out of collection.
2. The original collector specifies anonymous HTTPS POST to the mapping URL above with JSON content
   and accept headers. For a new collection, process batches serially, respecting the provider's
   limits and retry instructions. Resume by checking each saved request and response hash first.
   Skip verified successes. Stop on a mismatched receipt. Bound retries for transient errors
   and keep failed attempts separate. Treat partial, paginated, ambiguous or failed jobs as
   unresolved even with HTTP 200. Never select the first of several results.
3. Save untouched response bytes as `archive/batches/001.raw` and the corresponding receipt as
   `archive/batches/001.json`, continuing in request order. Use UTC seconds with a trailing `Z`,
   the ordered fields above, parsed JSON arrays, and lowercase SHA-256 of each original body.
   Write complete files before marking a batch collected. Preserve the original bytes if provider
   serialization changes and review the parser before proceeding.
4. Run `--review` against the directory. It verifies the pairs, reconstructs the compact archive
   in memory, checks any existing `archive/batches.json`, and prints the digest without replacing
   the seed. Investigate every new discrepancy, including any change in the Taiwan response.
   Keep the previous seed until the new evidence and any explicit exclusions have been reviewed.
5. Compare the names, FIGIs, levels, types and market codes against the previous snapshot.
   Recheck the six alias bindings. After review, update the pinned fingerprint in `generate.mjs`.
   Run both reproduction commands with the archive directory in place of `batches.json`, inspect
   the generated diff, run the focused catalog tests and update the hashes, dates and counts here.

## Search

`searchAssetCatalog(query, limit)` searches the bundled data synchronously. Exact primary, composite
and share-class FIGIs, tickers and `ticker market` queries (for example `SHOP CN`) return all matching
records up to the limit. Otherwise exact names and Korean aliases rank ahead of prefixes and then
name or alias substrings. Ties retain request order. The default limit is 20 and the maximum is 50.

The six Korean aliases are local search hints keyed by primary FIGI. Names may be abbreviated.
Multiple markets can share a ticker, name or share class. A candidate alone establishes no ownership,
local identity, venue, quote or trading status. Crypto rows identify underlying assets only. A miss
means the sample has no match.
