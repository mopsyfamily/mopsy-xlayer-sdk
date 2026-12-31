// The live tests read X Layer mainnet. MOPSY_DEPLOYMENT names another deployment instead: a JSON file in the shape of
// `Deployment` (startBlock as a number), for example one written after a fork rehearsal.
import { readFileSync } from "node:fs";
import { configure } from "../src/index.ts";

const path = process.env.MOPSY_DEPLOYMENT;
if (path) {
  const d = JSON.parse(readFileSync(path, "utf8"));
  configure({ ...d, startBlock: BigInt(d.startBlock) });
}
/** The fork tests send transactions, so they need a deployment of their own. */
export const skipFork = !path && "MOPSY_DEPLOYMENT not set";
