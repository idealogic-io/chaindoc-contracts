const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");

// ----- helpers: ethers v5/v6 compatibility -----
const waitDeployed = async (c) => {
  if (typeof c.waitForDeployment === "function") return c.waitForDeployment();
  if (typeof c.deployed === "function") return c.deployed();
};
const addrOf = async (c) => {
  if (typeof c.getAddress === "function") return c.getAddress(); // v6
  return c.address; // v5
};

describe("ChainDocNotary", function () {
  let registry;
  let deployer, admin, backend, upgrader, alice, bob;

  const bn = (v) => BigInt(v);
  const numSort = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  const makeProof = (i) => ({
    messageHash: `mh-${i}`,
    signedMessage: `sm-${i}`,
    signatureImageHash: `sh-${i}`,
  });

  beforeEach(async function () {
    [deployer, admin, backend, upgrader, alice, bob] =
      await ethers.getSigners();
    const Factory = await ethers.getContractFactory("ChainDocNotary", deployer);
    registry = await upgrades.deployProxy(
      Factory,
      [admin.address, backend.address, upgrader.address],
      { kind: "uups" }
    );
    await waitDeployed(registry);
  });

  it("assigns roles on initialize", async function () {
    const DEFAULT_ADMIN_ROLE = await registry.DEFAULT_ADMIN_ROLE();
    const BACKEND_ROLE = await registry.BACKEND_ROLE();
    const UPGRADER_ROLE = await registry.UPGRADER_ROLE();

    expect(await registry.hasRole(DEFAULT_ADMIN_ROLE, admin.address)).to.eq(
      true
    );
    expect(await registry.hasRole(BACKEND_ROLE, backend.address)).to.eq(true);
    expect(await registry.hasRole(UPGRADER_ROLE, upgrader.address)).to.eq(true);
  });

  describe("access control", function () {
    it("only backend can publish/verify", async function () {
      const BACKEND_ROLE = await registry.BACKEND_ROLE();

      await expect(
        registry.connect(alice).publish(1, 1001, "v1", "docHash1")
      ).to.be.revertedWithCustomError(
        registry,
        "AccessControlUnauthorizedAccount"
      );

      await expect(
        registry.connect(alice).verifyVersion(1001, [])
      ).to.be.revertedWithCustomError(
        registry,
        "AccessControlUnauthorizedAccount"
      );

      // admin grants role to alice
      await registry.connect(admin).grantRole(BACKEND_ROLE, alice.address);
      await expect(
        registry.connect(alice).publish(2, 2001, "v1", "docHash2")
      ).to.emit(registry, "VersionPublished");

      // revoke back
      await registry.connect(admin).revokeRole(BACKEND_ROLE, alice.address);
      await expect(
        registry.connect(alice).publish(3, 3001, "v1", "docHash3")
      ).to.be.revertedWithCustomError(
        registry,
        "AccessControlUnauthorizedAccount"
      );
    });
  });

  describe("publish()", function () {
    it("publishes a new version and indexes it", async function () {
      const tx = registry
        .connect(backend)
        .publish(111, 1001, "1.0.0", "hash-1");
      await expect(tx)
        .to.emit(registry, "VersionPublished")
        .withArgs(111, 1001, "1.0.0", "hash-1", anyValue);

      const meta = await registry.getVersionMeta(1001);
      expect(meta.documentId).to.eq(bn(111));
      expect(meta.versionId).to.eq(bn(1001));
      expect(meta.versionLabel).to.eq("1.0.0");
      expect(meta.documentHash).to.eq("hash-1");
      expect(meta.status).to.eq(1n); // Published
      expect(meta.publishedAt).to.gt(0n);
      expect(meta.verifiedAt).to.eq(0n);
      expect(meta.proofsCount).to.eq(0n);

      expect(await registry.exists(1001)).to.eq(true);

      // by document
      expect(await registry.getDocumentVersionsCount(111)).to.eq(1n);
      const byDoc = await registry.getDocumentVersions(111, 0, 10);
      expect(byDoc.map((x) => x)).to.deep.eq([bn(1001)]);

      // by status
      expect(await registry.getPublishedCount()).to.eq(1n);
      const pub = await registry.getPublishedVersions(0, 10);
      expect(pub.map((x) => x)).to.deep.eq([bn(1001)]);
    });

    it("reverts on duplicate versionId", async function () {
      await registry.connect(backend).publish(111, 1001, "v1", "h1");
      await expect(registry.connect(backend).publish(111, 1001, "v1", "h1"))
        .to.be.revertedWithCustomError(registry, "VersionAlreadyExists")
        .withArgs(1001);
    });
  });

  describe("verifyVersion()", function () {
    beforeEach(async function () {
      await registry.connect(backend).publish(111, 1001, "1.0.0", "hash-1");
    });

    it("finalizes with 0..50 proofs, moves status and indices", async function () {
      const proofs = [makeProof(1), makeProof(2), makeProof(3)];

      const tx = registry.connect(backend).verifyVersion(1001, proofs);
      await expect(tx)
        .to.emit(registry, "VersionVerified")
        .withArgs(1001, proofs.length, anyValue);

      const meta = await registry.getVersionMeta(1001);
      expect(meta.status).to.eq(2n); // Verified
      expect(meta.verifiedAt).to.gt(0n);
      expect(meta.proofsCount).to.eq(bn(proofs.length));

      // proofs slice
      const slice = await registry.getProofs(1001, 1, 1);
      expect(slice.length).to.eq(1);
      expect(slice[0].messageHash).to.eq("mh-2");
      expect(slice[0].signedMessage).to.eq("sm-2");
      expect(slice[0].signatureImageHash).to.eq("sh-2");

      // full
      const [fullMeta, fullProofs] = await registry.getVersionFull(1001);
      expect(fullMeta.versionId).to.eq(bn(1001));
      expect(fullProofs.length).to.eq(proofs.length);

      // status indices
      expect(await registry.getPublishedCount()).to.eq(0n);
      expect(await registry.getVerifiedCount()).to.eq(1n);
      const ver = await registry.getVerifiedVersions(0, 10);
      expect(ver.map((x) => x)).to.deep.eq([bn(1001)]);

      // second verify forbidden
      await expect(
        registry.connect(backend).verifyVersion(1001, [])
      ).to.be.revertedWithCustomError(registry, "InvalidStatus");
    });

    it("reverts if version not found", async function () {
      await expect(registry.connect(backend).verifyVersion(9999, []))
        .to.be.revertedWithCustomError(registry, "VersionNotFound")
        .withArgs(9999);
    });

    it("reverts if > MAX_PROOFS", async function () {
      const MAX = Number(await registry.MAX_PROOFS());
      const big = Array.from({ length: MAX + 1 }, (_, i) => makeProof(i));
      await expect(registry.connect(backend).verifyVersion(1001, big))
        .to.be.revertedWithCustomError(registry, "TooManyProofs")
        .withArgs(bn(MAX + 1), bn(MAX));
    });

    it("getProof bounds", async function () {
      const proofs = [makeProof(0)];
      await registry.connect(backend).verifyVersion(1001, proofs);
      await expect(registry.getProof(1001, 1)).to.be.revertedWith(
        "index out of bounds"
      );
    });
  });

  describe("document & status listings, pagination", function () {
    beforeEach(async function () {
      // doc 111: versions 1001 (Published), 1002 (Verified)
      await registry.connect(backend).publish(111, 1001, "A", "H-A");
      await registry.connect(backend).publish(111, 1002, "B", "H-B");
      await registry.connect(backend).verifyVersion(1002, [makeProof(1)]);

      // doc 222: version 2001 (Published)
      await registry.connect(backend).publish(222, 2001, "C", "H-C");
    });

    it("lists by document", async function () {
      const cnt111 = await registry.getDocumentVersionsCount(111);
      expect(cnt111).to.eq(2n);

      const list111 = await registry.getDocumentVersions(111, 0, 10);
      const ids = list111.map((x) => x).sort(numSort);
      expect(ids).to.deep.eq([bn(1001), bn(1002)].sort(numSort));

      const page1 = await registry.getDocumentVersions(111, 0, 1);
      expect(page1.length).to.eq(1);
      const page2 = await registry.getDocumentVersions(111, 1, 1);
      expect(page2.length).to.eq(1);
    });

    it("lists by status", async function () {
      const pubs = await registry.getPublishedVersions(0, 10);
      const pubsSorted = pubs.map((x) => x).sort(numSort);
      expect(pubsSorted).to.deep.eq([bn(1001), bn(2001)].sort(numSort));

      const vers = await registry.getVerifiedVersions(0, 10);
      expect(vers.map((x) => x)).to.deep.eq([bn(1002)]);

      expect(await registry.getPublishedCount()).to.eq(2n);
      expect(await registry.getVerifiedCount()).to.eq(1n);

      // pagination (limit=0 => to end)
      const pubsFrom1 = await registry.getPublishedVersions(1, 0);
      expect(pubsFrom1.length).to.eq(1);
    });

    it("batch meta", async function () {
      const metas = await registry.getVersionsMetaBatch([1001, 1002, 2001]);
      expect(metas.length).to.eq(3);
      const ids = metas.map((m) => m.versionId).sort(numSort);
      expect(ids).to.deep.eq([bn(1001), bn(1002), bn(2001)].sort(numSort));
    });

    it("status getters revert for missing", async function () {
      await expect(registry.getStatus(9999))
        .to.be.revertedWithCustomError(registry, "VersionNotFound")
        .withArgs(9999);
      await expect(registry.getVersionMeta(9999))
        .to.be.revertedWithCustomError(registry, "VersionNotFound")
        .withArgs(9999);
      await expect(registry.getVersionFull(9999))
        .to.be.revertedWithCustomError(registry, "VersionNotFound")
        .withArgs(9999);
      await expect(registry.getProofs(9999, 0, 1))
        .to.be.revertedWithCustomError(registry, "VersionNotFound")
        .withArgs(9999);
    });
  });

  describe("UUPS upgrade guard (UPGRADER_ROLE only)", function () {
    it("blocks upgrade from non-upgrader and allows from upgrader", async function () {
      const proxyAddr = await addrOf(registry);

      const MockFactory = await ethers.getContractFactory(
        "ChainDocNotaryMock",
        deployer
      );
      const mockImpl = await MockFactory.deploy();
      await waitDeployed(mockImpl);
      const mockImplAddr = await addrOf(mockImpl);

      const proxyAsUUPS = await ethers.getContractAt(
        "UUPSUpgradeable",
        proxyAddr
      );

      await expect(
        proxyAsUUPS.connect(alice).upgradeToAndCall(mockImplAddr, [])
      )
        .to.be.revertedWithCustomError(
          registry,
          "AccessControlUnauthorizedAccount"
        )
        .withArgs(alice.address, await registry.UPGRADER_ROLE());

      await expect(
        proxyAsUUPS.connect(upgrader).upgradeToAndCall(mockImplAddr, [])
      ).to.emit(registry, "Upgraded");

      const proxyAsMock = await ethers.getContractAt(
        "ChainDocNotaryMock",
        proxyAddr
      );
      expect(await proxyAsMock.testVersion()).to.eq(21n);

      const IMPL_SLOT =
        "0x360894A13BA1A3210667C828492DB98DCA3E2076CC3735A920A3CA505D382BBC";
      const newImplStorage = await ethers.provider.getStorageAt(
        proxyAddr,
        IMPL_SLOT
      );
      expect(ethers.utils.getAddress(newImplStorage.slice(-40))).to.eq(
        mockImplAddr
      );
    });
  });
});
