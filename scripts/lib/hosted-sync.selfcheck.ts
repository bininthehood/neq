import { strict as assert } from "node:assert";
import { diffRows, keyValues, parseRows } from "./hosted-sync";

const r = (key: string, value: string) => ({ key, value, bytes: 1 });
const { fresh, changed } = diffRows(
  [r("1:movie", "a"), r("2:tv", "b"), r("3:movie", "c")],
  new Map([["2:tv", "b"], ["3:movie", "x"]]),
);
assert.deepEqual(fresh.map((x) => x.key), ["1:movie"]);
assert.deepEqual(changed.map((x) => x.key), ["3:movie"]);
assert.equal(keyValues(["7:tv", "8:mo'vie"]), "(7::bigint, 'tv'),(8::bigint, 'mo''vie')");
assert.throws(() => keyValues(["1;drop:tv"]), /bad key/);
assert.deepEqual(parseRows("1:tv\t봉준호\t10\n\n"), [["1:tv", "봉준호", "10"]]);
console.log("hosted-sync selfcheck passed");
