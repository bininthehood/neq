import { strict as assert } from "node:assert";
import { checkHostedUrl, diffRows, keyValues, parseRows, positiveNumber } from "./hosted-sync";

const r = (key: string, value: string) => ({ key, value, bytes: 1 });
const { fresh, changed } = diffRows(
  [r("1:movie", "a"), r("2:tv", "b"), r("3:movie", "c")],
  new Map([["2:tv", "b"], ["3:movie", "x"]]),
);
assert.deepEqual(fresh.map((x) => x.key), ["1:movie"]);
assert.deepEqual(changed.map((x) => x.key), ["3:movie"]);

assert.equal(keyValues(["7:tv", "8:movie"]), "(7::bigint, 'tv'),(8::bigint, 'movie')");
assert.throws(() => keyValues(["1;drop:tv"]), /bad key/);
assert.throws(() => keyValues(["12"]), /bad key/);
assert.throws(() => keyValues([]), /empty/);

assert.deepEqual(parseRows("1:tv\t봉준호\t10\n\n", 3), [["1:tv", "봉준호", "10"]]);
assert.deepEqual(parseRows("1:tv\t\t5\n", 3), [["1:tv", "", "5"]]);
assert.throws(() => parseRows("1:tv\ta\tb\t5\n", 3), /4 fields/);

assert.equal(positiveNumber("X", undefined, 460), 460);
assert.equal(positiveNumber("X", "470", 460), 470);
assert.throws(() => positiveNumber("X", "460MB", 460), /positive/);
assert.throws(() => positiveNumber("X", "0", 1000), /positive/);

const api = "https://main.supabase.co";
assert.doesNotThrow(() => checkHostedUrl("postgresql://postgres.main:x@aws-0.pooler.supabase.com:5432/postgres", api));
assert.doesNotThrow(() => checkHostedUrl("postgresql://postgres:x@db.main.supabase.co:5432/postgres", api));
assert.throws(() => checkHostedUrl("postgresql://postgres.other:x@aws-0.pooler.supabase.com:5432/postgres", api), /main project/);
assert.throws(() => checkHostedUrl("postgresql://postgres:x@db.other.supabase.co/postgres", api), /main project/);
assert.throws(() => checkHostedUrl("postgresql://postgres.main:x@aws-0.pooler.supabase.com:6543/postgres", api), /session mode/);
assert.throws(() => checkHostedUrl("postgresql://postgres.main:x@aws-0.pooler.supabase.com:5432/postgres", undefined), /cannot verify/);
assert.throws(() => checkHostedUrl("postgresql://postgres@127.0.0.1:54322/postgres", api), /hosted/);
console.log("hosted-sync selfcheck passed");
