require("@nomicfoundation/hardhat-toolbox");
require("@nomiclabs/hardhat-ethers");
require("@openzeppelin/hardhat-upgrades");
require("@nomicfoundation/hardhat-network-helpers");
require("hardhat-gas-reporter");
require("hardhat-tracer");
require("dotenv").config({ path: __dirname + "/.env" });

const KALEIDO_HOST = process.env.KALEIDO_HOST || "";
const KALEIDO_ID = process.env.KALEIDO_ID || "";
const KALEIDO_PASSWORD = process.env.KALEIDO_PASSWORD || "";

const KALEIDO_RPC_URL =
  process.env.KALEIDO_RPC_URL ||
  (KALEIDO_ID && KALEIDO_PASSWORD && KALEIDO_HOST
    ? `https://${KALEIDO_ID}:${encodeURIComponent(
        KALEIDO_PASSWORD
      )}@${KALEIDO_HOST}/`
    : "");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    compilers: [
      {
        version: "0.8.24",
        settings: { optimizer: { enabled: true, runs: 800 } },
      },
      {
        version: "0.8.21",
        settings: { optimizer: { enabled: true, runs: 800 } },
      },
      {
        version: "0.8.22",
        settings: { optimizer: { enabled: true, runs: 800 } },
      },
    ],
  },
  networks: {
    baseSepolia: {
      url: process.env.BASE_SEPOLIA_RPC_URL || "",
      accounts:
        process.env.PRIVATE_KEY !== undefined ? [process.env.PRIVATE_KEY] : [],
    },
    baseMainnet: {
      url: process.env.BASE_MAINNET_RPC_URL || "",
      accounts:
        process.env.PROD_PRIVATE_KEY !== undefined
          ? [process.env.PROD_PRIVATE_KEY]
          : [],
    },
    amoy: {
      url: process.env.AMM_FORK_URL,
      accounts: [process.env.DEPLOYER_PRIVATE_KEY],
      chainId: 80002,
    },
    kaleido: {
      url: KALEIDO_RPC_URL,
      accounts: process.env.DEPLOYER_PRIVATE_KEY
        ? [process.env.DEPLOYER_PRIVATE_KEY]
        : [],
      chainId: Number(process.env.KALEIDO_CHAIN_ID || 1337),
      gasPrice: 0,
    },
    skale_testnet: {
      url: "https://testnet.skalenodes.com/v1/giant-half-dual-testnet",
      accounts: [process.env.DEPLOYER_PRIVATE_KEY],
      chainId: 974399131,
    },
  },
  etherscan: {
    apiKey: process.env.POL_ETHERSCAN_API_KEY || "",
    customChains: [
      {
        network: "baseSepolia",
        chainId: 84532,
        urls: {
          apiURL: "https://api-sepolia.basescan.org/api",
          browserURL: "https://sepolia.basescan.org",
        },
      },
      {
        network: "baseMainnet",
        chainId: 8453,
        urls: {
          apiURL: "https://api.basescan.org/api",
          browserURL: "https://basescan.org",
        },
      },
      {
        network: "amoy",
        chainId: 80002,
        urls: {
          apiURL: "https://api-amoy.polygonscan.com/api",
          browserURL: "https://amoy.polygonscan.com",
        },
      },
      {
        network: "skale_testnet",
        chainId: 974399131,
        urls: {
          apiURL:
            "https://giant-half-dual-testnet.explorer.testnet.skalenodes.com/api",
          browserURL:
            "https://giant-half-dual-testnet.explorer.testnet.skalenodes.com/",
          // apiURL: "https://staging-explorer.skale.network/juicy-low-small/api",
          // browserURL: "https://staging-explorer.skale.network/juicy-low-small",
        },
      },
    ],
  },
};
