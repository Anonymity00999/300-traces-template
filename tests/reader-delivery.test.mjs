import assert from "node:assert/strict";
import test from "node:test";
import { constrainedLink } from "../app/reader-delivery.ts";

test("photographs wait on a long route or a metered link without assuming a country", () => {
  assert.equal(constrainedLink(), false);
  assert.equal(constrainedLink({effectiveType: "4g", rtt: 150}, 500), false);
  for (const hint of [{saveData: true}, {effectiveType: "slow-2g"}, {effectiveType: "2g"}, {rtt: 400}]) {
    assert.equal(constrainedLink(hint), true);
  }
  assert.equal(constrainedLink(undefined, 1500), true);
});
