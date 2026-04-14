import { Hysp, EthTransaction } from "@everstake/wallet-sdk-hysp";
import {
  getAddress,
  JsonRpcProvider,
  parseUnits,
  Transaction,
} from "ethers";
import * as readline from "readline";

// CONSTANTS — edit these if needed
const WALLET_ADDRESS = getAddress("");
const USDC_ADDRESS = getAddress("0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48");
const REFERRER_ID = "SDK:cypherockwallet:prod:v1";
const DEPOSIT_AMOUNT_USDC = 1;
const REDEEM_AMOUNT_MEVUSD = 0.96;
const CHAIN_ID = 1; // Ethereum mainnet
const RPC_URL = "https://ethereum.publicnode.com";

// PROVIDER
const provider = new JsonRpcProvider(RPC_URL);

// HELPERS
const sep = (title: string) => {
  console.log("\n" + "=".repeat(60));
  console.log(`  ${title}`);
  console.log("=".repeat(60));
};

const log = (label: string, value: unknown) => {
  console.log(`  ${label.padEnd(35)} ${value}`);
};

const printTx = (label: string, tx: EthTransaction) => {
  console.log(`\n  Raw tx object — ${label}`);
  console.log("  " + "-".repeat(56));
  console.log(`  from      : ${tx.from}`);
  console.log(`  to        : ${tx.to}`);
  console.log(`  value     : ${tx.value}`);
  console.log(`  gasLimit  : ${tx.gasLimit}`);
  console.log(`  data      : ${tx.data.slice(0, 66)}...`);
};

const printSerializedTx = (unsignedSerialized: string) => {
  console.log(`\n Serialized unsigned tx (feed this to signTxn):`);
  console.log(`  ${unsignedSerialized}`);
};

/**
 * Serializes a raw HYSP EthTransaction into unsignedSerialized hex.
 * Mirrors prepareUnsignedTxn from your desktop app's signTransaction.
 * Uses type:0 (EIP-155 legacy) — same as your existing EVM signing flow.
 */
const serializeTx = async (tx: EthTransaction): Promise<string> => {
  const nonce = await provider.getTransactionCount(WALLET_ADDRESS, "pending");
  const feeData = await provider.getFeeData();

  const ethTx = Transaction.from({
    nonce,
    to: tx.to,
    data: tx.data,
    gasLimit: tx.gasLimit,
    gasPrice: feeData.gasPrice ? (feeData.gasPrice * BigInt(150) / BigInt(100)) : parseUnits("20", "gwei"),
    value: tx.value,
    chainId: CHAIN_ID,
    type: 0, // EIP-155 legacy — firmware supports this
  });

  if (!ethTx.unsignedSerialized) {
    throw new Error("Failed to serialize transaction");
  }

  return ethTx.unsignedSerialized;
};

const askForSignedTx = (label: string): Promise<string> => {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    console.log(`\n Pass the serialized tx above to your HW wallet SDK:`);
    console.log(`     EvmApp.signTxn({ txn: "<serialized>", serializeTxn: true, ... })`);
    rl.question(` Paste serializedTxn for [${label}] and press Enter (skip = just Enter): `, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
};

const broadcast = async (signedTx: string, label: string) => {
  if (!signedTx) {
    console.log(`Skipped broadcast for [${label}]`);
    return;
  }
  try {
    console.log(`\n Broadcasting [${label}]...`);
    const tx = await provider.broadcastTransaction(signedTx);
    console.log(`Broadcast successful!`);
    console.log(`Tx hash  : ${tx.hash}`);
    console.log(`Etherscan: https://etherscan.io/tx/${tx.hash}`);
    console.log(`Waiting for confirmation...`);
    const receipt = await tx.wait();
    console.log(`Confirmed in block ${receipt?.blockNumber}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`Broadcast failed: ${msg}`);
  }
};

// MAIN
async function main() {
  console.log("\n HYSP VAULT — POC SCRIPT");
  console.log("   Cypherock x Everstake Integration");
  console.log(`   Wallet : ${WALLET_ADDRESS}`);
  console.log(`   Network: Ethereum Mainnet (chainId: ${CHAIN_ID})`);

  // SDK INIT
  sep("1. SDK INIT");
  const hysp = new Hysp();
  try {
    await hysp.init("eth_mainnet");
    console.log("SDK initialized on eth_mainnet");
    console.log(`  Supported deposit tokens : ${hysp.supportedIssuanceTokensAddresses.join(", ")}`);
    console.log(`  Supported redeem tokens  : ${hysp.supportedRedemptionTokensAddresses.join(", ")}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`  ❌ SDK init failed: ${msg}`);
    process.exit(1);
  }

  // READ CALLS
  sep("2. READ CALLS");

  let price = 0;
  let instantLiquidity = 0;
  let minRedeem = 1000;
  let mevUsdBalance = 0;

  try {
    const apy = await hysp.getAPY();
    log("APY:", `${(apy * 100).toFixed(2)}%`);
  } catch (e) { log("APY:", `error — ${e}`); }

  try {
    const priceRaw = await hysp.getPrice();
    price = parseFloat(priceRaw.toString());
    log("mevUSD price:", `$${priceRaw.toFixed(6)}`);
  } catch (e) { log("mevUSD price:", `error — ${e}`); }

  try {
    const depositFee = await hysp.getInstantDepositFee();
    log("Instant deposit fee:", `${depositFee}%`);
  } catch (e) { log("Instant deposit fee:", `error — ${e}`); }

  try {
    const redeemFee = await hysp.getInstantRedeemFee();
    log("Instant redeem fee:", `${redeemFee}%`);
  } catch (e) { log("Instant redeem fee:", `error — ${e}`); }

  try{
    const minAmount = await hysp.minRedeemAmount(USDC_ADDRESS);
    console.log("Minimum redeem amount:", minAmount.toString())
  } catch (e) { log("Instant minRedeemAmount:", `error — ${e}`); }

  try {
    const liq = await hysp.getInstantRedeemLiquidityAmount(USDC_ADDRESS);
    instantLiquidity = parseFloat(liq.toString());
    log("Instant redeem liquidity:", `$${liq.toFixed(2)}`);
  } catch (e) { log("Instant redeem liquidity:", `error — ${e}`); }

  try {
    const usdcBal = await hysp.balanceOf(WALLET_ADDRESS, USDC_ADDRESS);
    log("Your USDC balance:", `${usdcBal.toFixed(2)} USDC`);
  } catch (e) { log("Your USDC balance:", `error — ${e}`); }

  try {
    const mevBal = await hysp.balanceOf(WALLET_ADDRESS);
    mevUsdBalance = parseFloat(mevBal.toString());
    const usdValue = price > 0 ? (mevUsdBalance * price).toFixed(2) : "unknown";
    log("Your mevUSD balance:", `${mevBal.toFixed(6)} mevUSD (~$${usdValue})`);
  } catch (e) { log("Your mevUSD balance:", `error — ${e}`); }

  try {
    const requests = await hysp.getRedeemRequests(WALLET_ADDRESS);
    log("Your redeem requests:", requests.length === 0 ? "none" : `${requests.length} found`);
    if (requests.length > 0) {
      requests.forEach((r, i) => {
        console.log(`    [${i + 1}] requestId: ${r.requestId} | amount: ${r.amountMToken} | status: ${r.status}`);
      });
    }
  } catch (e) { log("Your redeem requests:", `error — ${e}`); }

  // routing decision
  console.log("\n  --- ROUTING DECISION ---");
  if (instantLiquidity >= REDEEM_AMOUNT_MEVUSD) {
    console.log(`Instant redeem AVAILABLE (liquidity $${instantLiquidity.toFixed(2)} >= redeem amount ${REDEEM_AMOUNT_MEVUSD})`);
  } else {
    console.log(`Instant redeem NOT available — would route to queue`);
    if (REDEEM_AMOUNT_MEVUSD < minRedeem) {
      console.log(`  ❌ Also below min queue amount ($${minRedeem}) — user would be stuck`);
    }
  }

  //  APPROVE USDC 
  sep("3. Approve USDC for deposit");
  console.log(`  Approving ${DEPOSIT_AMOUNT_USDC} USDC for issuance vault`);
  try {
    const approveTx = await hysp.approveToIssuanceVault(
      WALLET_ADDRESS,
      USDC_ADDRESS,
      DEPOSIT_AMOUNT_USDC.toString()
    );
    printTx("approveToIssuanceVault", approveTx);
    const serialized = await serializeTx(approveTx);
    printSerializedTx(serialized);
    const signed = await askForSignedTx("Approve USDC");
    await broadcast(signed, "Approve USDC");
  } catch (e) {
    console.log(`  ❌ Failed: ${e}`);
  }

  // DEPOSIT ───────────────────────────────────────────────
  sep("4. Deposit USDC to mevUSD");
  console.log(`  Depositing ${DEPOSIT_AMOUNT_USDC} USDC`);
  console.log(`  referrerId: ${REFERRER_ID}`);
  try {
    const minReceive = price > 0
      ? (DEPOSIT_AMOUNT_USDC / price) * 0.99
      : 0;
    const depositTx = await hysp.depositInstant(
      WALLET_ADDRESS,
      USDC_ADDRESS,
      DEPOSIT_AMOUNT_USDC,
      minReceive,
      REFERRER_ID
    );
    printTx("depositInstant", depositTx);
    const serialized = await serializeTx(depositTx);
    printSerializedTx(serialized);
    const signed = await askForSignedTx("Deposit 10 USDC");
    await broadcast(signed, "Deposit 10 USDC");
  } catch (e) {
    console.log(`  ❌ Failed: ${e}`);
  }

  //  ── APPROVE MEVUSD ────────────────────────────────────────
  sep("5. Approve mevUSD for redemption");
  console.log(`  Approving ${REDEEM_AMOUNT_MEVUSD} mevUSD for redemption vault`);
  try {
    const approveTx = await hysp.approveToRedemptionVault(
      WALLET_ADDRESS,
      REDEEM_AMOUNT_MEVUSD
    );
    printTx("approveToRedemptionVault", approveTx);
    const serialized = await serializeTx(approveTx);
    printSerializedTx(serialized);
    const signed = await askForSignedTx("Approve mevUSD");
    await broadcast(signed, "Approve mevUSD");
  } catch (e) {
    console.log(`  ❌ Failed: ${e}`);
  }

  // ── INSTANT REDEEM ────────────────────────────────────────
  sep("6. Instant redeem mevUSD to USDC");
  console.log(`  Redeeming ${REDEEM_AMOUNT_MEVUSD} mevUSD (0.50% fee)`);
  try {
    const minReceive = 0
    const redeemTx = await hysp.redeemInstant(
      WALLET_ADDRESS,
      USDC_ADDRESS,
      REDEEM_AMOUNT_MEVUSD,
      minReceive
    );
    printTx("redeemInstant", redeemTx);
    const serialized = await serializeTx(redeemTx);
    printSerializedTx(serialized);
    const signed = await askForSignedTx("Instant redeem mevUSD");
    await broadcast(signed, "Instant redeem mevUSD");
  } catch (e: any) {
    console.log(`  Failed: ${e?.message}`);
    console.log(`  Reason: ${e?.reason ?? e?.data ?? JSON.stringify(e)}`);
  }

  // ── QUEUE REDEEM (structure only) ─────────────────────────
  sep("7. Queue redeem (structure only — not broadcasting)");
  console.log(`  Min $${minRedeem} required — showing structure only`);
  try {
    const queueAmount = parseUnits("1000", 18);
    const queueTx = await hysp.redeemRequest(
      WALLET_ADDRESS,
      USDC_ADDRESS,
      queueAmount
    );
    printTx("redeemRequest", queueTx);
    const serialized = await serializeTx(queueTx);
    printSerializedTx(serialized);
    console.log("\n  Not broadcasting — need $1,000 min + Everstake test wallet.");
  } catch (e) {
    console.log(`  ❌ Failed: ${e}`);
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});