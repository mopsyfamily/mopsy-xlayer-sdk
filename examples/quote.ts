// Quotes a 0.1 OKB buy of a MOPSY token and prints the transaction that would execute it. Sends nothing.
//   node examples/quote.ts <token address>
import { createPublicClient, formatEther, http, isAddress, parseEther } from "viem";
import { curveBuy, xlayer, getLaunchByToken, minOut, poolBuyNative, quoteBuy } from "../src/index.ts";

const token = process.argv[2] ?? "";
if (!isAddress(token)) throw new Error("usage: node examples/quote.ts <token address>");
const client = createPublicClient({ chain: xlayer, transport: http() });

const launch = await getLaunchByToken(client, token);
if (!launch) throw new Error(`${token} is not a MOPSY launch`);
const amountIn = parseEther("0.1");
const q = await quoteBuy(client, launch, amountIn);
const deadline = (await client.getBlock()).timestamp + 600n;
const floor = minOut(q.amountOut, 100); // 1% slippage
const tx = q.venue === "curve"
  ? curveBuy({ token, amountIn, minOut: floor, deadline })
  : poolBuyNative(launch, { amountIn, minOut: floor, deadline });

console.log(`0.1 OKB buys ${formatEther(q.amountOut)} tokens on the ${q.venue}${q.graduates ? " (and graduates it)" : ""}`);
console.log({ to: tx.to, value: formatEther(tx.value), data: `${tx.data.slice(0, 74)}… (${(tx.data.length - 2) / 2} bytes)` });
