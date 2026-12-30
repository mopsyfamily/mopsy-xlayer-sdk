// The live and fork tests need a deployment. MOPSY is not on X Layer mainnet yet, so its addresses come from MOPSY_DEPLOYMENT:
// a JSON file in the shape of `Deployment` (startBlock as a number), for example one written after a fork rehearsal.
import { readFileSync } from "node:fs";
import { configure } from "../src/index.ts";

const path = process.env.MOPSY_DEPLOYMENT;
if (path) {
  const d = JSON.parse(readFileSync(path, "utf8"));
  configure({ ...d, startBlock: BigInt(d.startBlock) });
}
export const skip = !path && "MOPSY_DEPLOYMENT not set: MOPSY is not deployed on X Layer yet";
