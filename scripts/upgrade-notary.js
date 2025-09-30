const hre = require("hardhat");
const { ethers: e, upgrades: u, run: run, network: net } = hre;
const {
  getImplementationAddress: getImpl,
} = require("@openzeppelin/upgrades-core");
const { waitBlocks: waitBlocks } = require("../utils/blockWaiter");
const { verifyIfPossible } = require("../utils");

function getArg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const proxy = process.env.PROXY || getArg("proxy");
  if (!proxy)
    throw new Error("Missing proxy address. Use env PROXY or --proxy 0x...");

  const WAIT = Number(process.env.WAIT_BLOCKS || 5);
  const fqName = "contracts/ChainDocNotary.sol:ChainDocNotary";

  console.log("🚀 Upgrading ChainDocNotary (UUPS)");
  console.log("  network:", net.name);
  console.log("  proxy  :", proxy);

  const Factory = await e.getContractFactory("ChainDocNotary");
  const upgraded = await u.upgradeProxy(proxy, Factory);
  await upgraded.deployed();
  console.log("✅ Upgrade tx mined for proxy:", upgraded.address);

  if (net.name !== "hardhat" && net.name !== "localhost") {
    if (upgraded.deployTransaction?.wait) {
      await upgraded.deployTransaction.wait(WAIT);
    } else {
      await waitBlocks(WAIT);
    }
  }

  const impl = await getImpl(e.provider, upgraded.address);
  console.log("📦 New implementation:", impl);

  const shouldVerify =
    process.env.VERIFY !== "0" &&
    net.name !== "hardhat" &&
    net.name !== "localhost";
  if (shouldVerify) {
    console.log("🔍 Verifying new implementation…");
    await verifyIfPossible(impl, fqName);
  }

  console.log("\n✨ UPGRADE DONE");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
