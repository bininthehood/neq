import { strict as assert } from "node:assert";
import { RateLimiter, TmdbNotFoundError, localizeCredits, tmdbGet } from "./tmdb-fetch";

let calls = 0;
const urls: string[] = [];
globalThis.fetch = (async () => {
  calls++;
  return new Response("{}", { status: 404 });
}) as typeof fetch;

void (async () => {
  await assert.rejects(
  tmdbGet({ tmdb_id: 1, media_type: "movie" }, "", new RateLimiter(1000), "k"),
  TmdbNotFoundError,
  );
  assert.equal(calls, 1, "404 must not be retried");

  // 원문 표기(한자) 인물만 person 조회 → en 번역으로 교체, 한글 이름은 호출 0.
  globalThis.fetch = (async (url: string) => {
    urls.push(url);
    return new Response(
      JSON.stringify({ name: "坂本浩一", translations: { translations: [{ iso_639_1: "en", data: { name: "Koichi Sakamoto" } }] } }),
    );
  }) as typeof fetch;
  const out = await localizeCredits(
    { crew: [{ id: 7, job: "Director", name: "坂本浩一" }], cast: [{ id: 8, name: "박찬욱" }] },
    new RateLimiter(1000),
    "k",
  );
  assert.equal((out.crew as { name: string }[])[0].name, "Koichi Sakamoto");
  assert.equal((out.cast as { name: string }[])[0].name, "박찬욱");
  assert.equal(urls.length, 1);
  assert.match(urls[0], /\/person\/7\?.*append_to_response=translations/);

  // person 조회 실패(500 재시도 후에도) → 원래 이름 유지, 크롤은 실패하지 않음.
  globalThis.fetch = (async () => new Response("{}", { status: 500 })) as typeof fetch;
  const failed = await localizeCredits(
    { crew: [{ id: 7, job: "Director", name: "坂本浩一" }], cast: [] },
    new RateLimiter(1000),
    "k",
  );
  assert.equal((failed.crew as { name: string }[])[0].name, "坂本浩一");
  console.log("tmdb-fetch selfcheck passed");
})();
