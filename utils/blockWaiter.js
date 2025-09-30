const { ethers } = require("hardhat");

async function waitBlocks(n) {
  if (!n || n <= 0) return;
  const start = await ethers.provider.getBlockNumber();
  const target = start + Number(n);
  console.log(`⏳ Waiting for ~${n} blocks (from ${start} to ${target})…`);
  while (true) {
    const now = await ethers.provider.getBlockNumber();
    if (now >= target) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

module.exports = { waitBlocks };
