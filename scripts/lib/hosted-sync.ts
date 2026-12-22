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

/** psql -At -F tab 출력 → 행. 칸 순서는 호출부 쿼리가 정한다. */
export function parseRows(out: string): string[][] {
  return out.split("\n").filter(Boolean).map((l) => l.split("\t"));
}

export const sqlText = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** (tmdb_id, media_type) 키 목록 → SQL VALUES. tmdb_id 는 정수만 허용. */
export function keyValues(keys: string[]): string {
  return keys
    .map((k) => {
      const [id, type] = k.split(":");
      if (!/^\d+$/.test(id)) throw new Error(`bad key ${k}`);
      return `(${id}::bigint, ${sqlText(type)})`;
    })
    .join(",");
}
