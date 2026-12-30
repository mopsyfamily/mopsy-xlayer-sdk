// Lists MOPSY launches with their mode, fees, and bonding progress or pool price. Read-only.
//   node examples/discover.ts            (Node 22.18+ runs TypeScript directly)
import { createPublicClient, http } from "viem";
import { xlayer, getBondingProgress, getPoolPrice, listLaunches, explorerUrl, venueOf } from "../src/index.ts";

const client = createPublicClient({ chain: xlayer, transport: http() });
const launches = await listLaunches(client);
if (!launches.length) console.log("No launches yet.");

for (const l of launches) {
  const venue = await venueOf(client, l);
  const where =
    venue === "curve"
      ? `curve, ${((await getBondingProgress(client, l.token)).progress * 100).toFixed(2)}% to graduation`
      : `pool, ${(await getPoolPrice(client, l)).toExponential(4)} WOKB per token`;
  console.log(`#${l.id} ${l.symbol} (${l.mode}) fees ${l.buyFeeBps / 100}% buy / ${l.sellFeeBps / 100}% sell, ${where}`);
  console.log(`   ${explorerUrl("token", l.token)}`);
}
