const hre = require("hardhat");
const { ethers, upgrades, run, network } = hre;
const { getImplementationAddress } = require("@openzeppelin/upgrades-core");
const { waitBlocks } = require("../utils/blockWaiter");
const { verifyIfPossible } = require("../utils");

// Amoy 0x52611cb86cD388615F47aaeE5856caa1645dF5D7 => 0x5c38dC6D67f663d5e434C5ba1175929e6BBE30c6

async function main() {
  const [deployer] = await ethers.getSigners();
  const admin = process.env.ADMIN || deployer.address;
  const backend = process.env.BACKEND || deployer.address;
  const upgrader = process.env.UPGRADER || admin;
  const WAIT = Number(process.env.WAIT_BLOCKS || 5);
  const fqName = "contracts/ChainDocNotary.sol:ChainDocNotary";

  console.log("🚀 Deploying ChainDocNotary (UUPS)");
  console.log("  network :", network.name);
  console.log("  deployer:", deployer.address);
  console.log("  admin   :", admin);
  console.log("  backend :", backend);
  console.log("  upgrader:", upgrader);

  const Factory = await ethers.getContractFactory("ChainDocNotary");
  const proxy = await upgrades.deployProxy(
    Factory,
    [admin, backend, upgrader],
    {
      initializer: "initialize",
      kind: "uups",
      // timeout: 0, // uncomment if your RPC is flaky
    }
  );
  await proxy.deployed();
  console.log("✅ Proxy:", proxy.address);

  // Wait for confirmations on live networks
  if (network.name !== "hardhat" && network.name !== "localhost") {
    if (proxy.deployTransaction?.wait) {
      await proxy.deployTransaction.wait(WAIT);
    } else {
      await waitBlocks(WAIT);
    }
  }

  const impl = await getImplementationAddress(ethers.provider, proxy.address);
  console.log("📦 Implementation:", impl);

  const shouldVerify =
    process.env.VERIFY !== "0" &&
    network.name !== "hardhat" &&
    network.name !== "localhost" &&
    network.name !== "kaleido";
  if (shouldVerify) {
    console.log("🔍 Verifying implementation…");
    await verifyIfPossible(impl, fqName);
  }

  // Sanity checks for roles (initialize should set these, but we assert and fix if needed)
  const BACKEND_ROLE = await proxy.BACKEND_ROLE();
  const DEFAULT_ADMIN_ROLE = await proxy.DEFAULT_ADMIN_ROLE();
  const UPGRADER_ROLE = await proxy.UPGRADER_ROLE();

  if (!(await proxy.hasRole(BACKEND_ROLE, backend))) {
    console.log("⚠️ BACKEND_ROLE not set → granting…");
    await (await proxy.grantRole(BACKEND_ROLE, backend)).wait();
  }
  if (!(await proxy.hasRole(DEFAULT_ADMIN_ROLE, admin))) {
    console.log("⚠️ DEFAULT_ADMIN_ROLE not set → granting…");
    await (await proxy.grantRole(DEFAULT_ADMIN_ROLE, admin)).wait();
  }

  if (!(await proxy.hasRole(UPGRADER_ROLE, upgrader))) {
    console.log("⚠️ UPGRADER_ROLE not set for upgrader → granting…");
    await (await proxy.grantRole(UPGRADER_ROLE, upgrader)).wait();
  }

  console.log("\n✨ DONE");
  console.log(`Proxy:          ${proxy.address}`);
  console.log(`Implementation: ${impl}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
