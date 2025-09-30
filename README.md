# ChainDocNotary — On-chain Notary for Document Versions

> **Contract:** `contracts/ChainDocNotary.sol` > **Tests:** `test/ChainDocNotary.test.js` > **Deploy script (example):** `scripts/deploy-notary.js` > **Upgrade script (example):** `scripts/upgrade-notary.js`

## TL;DR

- **What it is.** A minimal on-chain registry that notarizes document **versions**. Each version goes through two on-chain steps: publication and verification.
- **Centralized writes.** Only a trusted backend (addresses with `BACKEND_ROLE`) can mutate state. End users never call write methods.
- **Lifecycle.** `Published → Verified` (one-way).
- **Data model.** Stores identifiers, labels, hashes (as strings), timestamps, status, and an array of textual proofs. Heavy data (docs, images) lives off-chain; this contract stores immutable anchors.

---

## Roles & Access

- `DEFAULT_ADMIN_ROLE` — can grant/revoke roles.
- `BACKEND_ROLE` — allowed to call `publish` and `verifyVersion`.
- `UPGRADER_ROLE` — allowed to upgrade the implementation (UUPS).

The contract uses `AccessControlUpgradeable` and the UUPS proxy pattern (`UUPSUpgradeable`). Upgrades are authorized by overriding `_authorizeUpgrade`.

---

## Version Lifecycle (FSM)

```
None --publish()--> Published --verifyVersion()--> Verified
```

1. **publish(documentId, versionId, versionLabel, documentHash)**
   Creates a new version with status `Published` and sets `publishedAt`. Reverts if `versionId` already exists.

2. **verifyVersion(versionId, Proof\[] proofs)**
   Finalizes a published version: saves the provided proofs (0..50 items), sets status to `Verified`, and stamps `verifiedAt`. Reverts if version doesn’t exist or isn’t in `Published`.

> Responsibility for any validation (signatures, identities, business logic) is fully off-chain. The contract is an append-only facts registry.

---

## Storage Layout

```solidity
enum Status { None, Published, Verified }

struct Proof {
  string messageHash;
  string signedMessage;
  string signatureImageHash;
}

struct Version {
  uint256 documentId;
  uint256 versionId;
  string  versionLabel;   // e.g. "v1.2.0"
  string  documentHash;   // anchor of the off-chain document
  Status  status;         // Published or Verified
  uint64  publishedAt;
  uint64  verifiedAt;
  Proof[] proofs;         // set once on verify (max 50)
}
```

**Indexes for convenient reads**

- `documentId → versionId[]`
- Separate arrays for `Published` and `Verified` versions (with positions for O(1) removal on status change).

---

## Public API

### Write (only `BACKEND_ROLE`)

- `publish(uint256 documentId, uint256 versionId, string versionLabel, string documentHash)`

  - Creates a new version in `Published` state.
  - Reverts with `VersionAlreadyExists(versionId)` if `versionId` is taken.
  - Emits `VersionPublished(documentId, versionId, versionLabel, documentHash, publishedAt)`.

- `verifyVersion(uint256 versionId, Proof[] proofs)`

  - Finalizes a version: moves to `Verified`, stores proofs array (`MAX_PROOFS = 50`).
  - Reverts with `VersionNotFound(versionId)` or `InvalidStatus(versionId, actual)`.
  - Reverts with `TooManyProofs(got, maxAllowed)` if `proofs.length > 50`.
  - Emits `VersionVerified(versionId, proofsCount, verifiedAt)`.

### Read (view)

- `exists(versionId) → bool`
- `getStatus(versionId) → uint8` (1 = Published, 2 = Verified)
- `getVersionMeta(versionId) → Meta`
- `getVersionFull(versionId) → (Meta, Proof[])`
- `getProofs(versionId, offset, limit) → Proof[]`
- `getProof(versionId, index) → Proof`
- `getDocumentVersionsCount(documentId) → uint256`
- `getDocumentVersions(documentId, offset, limit) → uint256[]` (versionIds)
- `getPublishedCount() / getVerifiedCount() → uint256`
- `getPublishedVersions(offset, limit) / getVerifiedVersions(offset, limit) → uint256[]`
- `getVersionsMetaBatch(uint256[] versionIds) → Meta[]`

`Meta` mirrors the essential fields of `Version` plus `proofsCount`.

---

## Events

- `VersionPublished(documentId, versionId, versionLabel, documentHash, publishedAt)`
- `VersionVerified(versionId, proofsCount, verifiedAt)`

Use these for indexing and off-chain sync.

---

## Guarantees & Notes

- **Immutability.** Once published or verified, stored fields are not edited; verification is one-shot per version.
- **No on-chain validation.** The contract doesn’t verify signatures, identities, or business rules.
- **Gas & size.** Proofs are arrays of strings; hard-capped at 50 to keep transactions reasonable (especially on L2).
- **Upgradability.** UUPS with `_authorizeUpgrade` restricting upgrades to `UPGRADER_ROLE`. Storage gap is reserved for future additions.

---

## Deployment

Example (Hardhat, UUPS):

```js
// scripts/deploy-notary.js
const hre = require("hardhat");
const { ethers, upgrades } = hre;

async function main() {
  const [deployer] = await ethers.getSigners();
  const admin = process.env.ADMIN || deployer.address;
  const backend = process.env.BACKEND || deployer.address;
  const upgrader = process.env.UPGRADER || admin;

  console.log("Deploying ChainDocNotary (UUPS)...");
  const Factory = await ethers.getContractFactory("ChainDocNotary");
  const proxy = await upgrades.deployProxy(
    Factory,
    [admin, backend, upgrader],
    {
      initializer: "initialize",
      kind: "uups",
    }
  );

  // ethers v5:
  await proxy.deployed();
  console.log("Proxy:", proxy.address);

  // Implementation address (requires @openzeppelin/hardhat-upgrades >= 1.28):
  const impl = await upgrades.erc1967.getImplementationAddress(proxy.address);
  console.log("Implementation:", impl);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

Run:

```bash
npx hardhat run scripts/deploy-notary.js --network <network>
```

---

## Upgrade

Example upgrade script:

```js
// scripts/upgrade-notary.js
const hre = require("hardhat");
const { ethers, upgrades } = hre;

const PROXY = process.env.PROXY; // address of the existing proxy

async function main() {
  if (!PROXY) throw new Error("Set PROXY=0x...");

  console.log("Upgrading ChainDocNotary at", PROXY);
  const Factory = await ethers.getContractFactory("ChainDocNotary"); // or a new impl with extra features
  const upgraded = await upgrades.upgradeProxy(PROXY, Factory); // requires UPGRADER_ROLE
  // ethers v5:
  await upgraded.deployed();
  console.log("✔ Upgrade complete");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
```

> Ensure the caller has `UPGRADER_ROLE`, otherwise the upgrade will revert.

---

## Local Dev & Tests

```bash
# compile
npx hardhat compile

# run tests
npx hardhat test
```

The test suite covers role initialization, publish → verify happy path, error handling (duplicates, invalid status, bounds), listings & pagination, and UUPS upgrade permissions.

---

## Migration Path (future)

If you later decide to store cheaper `bytes32` hashes instead of strings:

- Keep external API stable for the frontend (accept strings; hash internally), or
- Release a V2 implementation that stores `bytes32` in storage but still emits string fields in events (backend-controlled), depending on product needs.
