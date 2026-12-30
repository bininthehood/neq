import { strict as assert } from "node:assert";
import { parseVibeLine } from "./tmdb-vibe-sync";

assert.deepEqual(parseVibeLine('{"id":155,"v":[1,2,2,-1,1,1],"c":[3,3,3,2,2,2],"why":" 어두운 범죄극 "}'), { id: 155, v: [1, 2, 2, -1, 1, 1], c: [3, 3, 3, 2, 2, 2], why: "어두운 범죄극" });
assert.equal(parseVibeLine("not json"), "JSON 아님");
assert.equal(parseVibeLine('{"id":1,"v":[1,2,3,0,0,0],"c":[1,1,1,1,1,1]}'), "v");
assert.equal(parseVibeLine('{"id":1,"v":[1,2,0,0,0],"c":[1,1,1,1,1,1]}'), "v");
assert.equal(parseVibeLine('{"id":1,"v":[0,0,0,0,0,0],"c":[0,1,1,1,1,1]}'), "c");
assert.equal(parseVibeLine('{"id":0,"v":[0,0,0,0,0,0],"c":[1,1,1,1,1,1]}'), "id");
assert.equal(parseVibeLine('{"id":2,"v":[0.5,0,0,0,0,0],"c":[1,1,1,1,1,1]}'), "v");
console.log("tmdb-vibe-sync selfcheck ok");
