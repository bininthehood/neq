/** 로컬 → 호스팅 소량 동기화의 순수 계산부 (DB 접근 없음). */

export type Row = { key: string; value: string; bytes: number };

/** 로컬 행 중 호스팅에 없거나(new) 값이 다른(changed) 것만 고른다. */
export function diffRows(local: Row[], hosted: Map<string, string>): { fresh: Row[]; changed: Row[] } {
  const fresh: Row[] = [];
  const changed: Row[] = [];
  for (const r of local) {
    const h = hosted.get(r.key);
    if (h === undefined) fresh.push(r);
    else if (h !== r.value) changed.push(r);
  }
  return { fresh, changed };
}

/** psql -At -F tab 출력 → 행. 값에 탭·개행이 섞여 칸 수가 어긋나면 조용히 잘리지 않게 멈춘다. */
export function parseRows(out: string, cols: number): string[][] {
  return out.split("\n").filter(Boolean).map((l) => {
    const f = l.split("\t");
    if (f.length !== cols) throw new Error(`psql row has ${f.length} fields, expected ${cols}: ${l.slice(0, 80)}`);
    return f;
  });
}

export const sqlText = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** (tmdb_id, media_type) 키 목록 → SQL VALUES. */
export function keyValues(keys: string[]): string {
  if (keys.length === 0) throw new Error("empty key list");
  return keys
    .map((k) => {
      const [id, type] = k.split(":");
      if (!/^\d+$/.test(id ?? "") || !/^(movie|tv)$/.test(type ?? "")) throw new Error(`bad key ${k}`);
      return `(${id}::bigint, '${type}')`;
    })
    .join(",");
}

/** 양의 유한수 env. 오타로 NaN 이 되면 상한 비교가 늘 false 라 가드가 꺼진다. */
export function positiveNumber(name: string, raw: string | undefined, fallback: number): number {
  const n = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number`);
  return n;
}

/**
 * 호스팅 접속 문자열이 메인 프로젝트(apiUrl 의 ref)인지 확인한다.
 * 풀러(postgres.<ref>@*.pooler.supabase.com)·직접(db.<ref>.supabase.co) 둘 다 ref 를 뽑고,
 * 못 뽑으면 멈춘다. temp table 을 배치 트랜잭션 밖에서도 쓰므로 트랜잭션 풀러(6543)는 거부.
 */
export function checkHostedUrl(dbUrl: string, apiUrl: string | undefined): void {
  const u = new URL(dbUrl);
  if (["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) throw new Error("SUPABASE_DB_URL must be hosted");
  if (u.port === "6543") throw new Error("SUPABASE_DB_URL must use session mode (5432), not the transaction pooler");
  const ref = u.username.split(".")[1] ?? u.hostname.match(/^db\.([^.]+)\.supabase\.co$/)?.[1];
  if (!ref || !apiUrl) throw new Error("cannot verify SUPABASE_DB_URL project (need NEXT_PUBLIC_SUPABASE_URL)");
  if (new URL(apiUrl).hostname.split(".")[0] !== ref) throw new Error("SUPABASE_DB_URL does not point at the main project");
}
