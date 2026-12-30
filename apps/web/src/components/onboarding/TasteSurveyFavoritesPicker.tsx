"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { IconCheck, IconRefresh } from "@/components/Icons";
import { FALLBACK_FAVORITES, fetchTitleSearch, type TitleSearchFailure } from "@neq/core";
import { Button } from "@neq/design";
import { track } from "@/lib/analytics";

/**
 * Persona v2 — 작품 swipe step (design doc step 5).
 *
 * v2 흐름: 컨텍스트 → step 1·2·[3] → favorites_pick (본 컴포넌트) → summarize.
 * 디자인 doc 130: "기존 작품 픽 UX 그대로 — favorites 배열로 LLM seed".
 * NewPersonaSheet 의 mini search + suggestion grid 패턴 재사용 (단순 인라인).
 *
 * 차이:
 * - 이름 입력 X (controller 의 autoName 또는 사용자 입력은 prior step).
 * - 권장 3개 (NewPersonaSheet 정합) + 건너뛰기 옵션 (v2 마찰 최소).
 * - 0~5개 자유 선택 — summarize endpoint 가 0 favorites 도 지원.
 */

export interface FavoritePickItem {
  id: number;
  title: string;
  posterUrl: string | null;
  year: string;
}

interface Props {
  onNext: (items: FavoritePickItem[]) => void;
  onSkip: () => void;
  /** 온보딩 안에서 열렸을 때만 true — 프로필 재설문이 onboarding_* 지표에 섞이지 않게. */
  isOnboarding?: boolean;
}

const MINI_FALLBACK: FavoritePickItem[] = FALLBACK_FAVORITES.slice(0, 8);

const MAX_SELECT = 5;
const RECOMMENDED_SELECT = 3;

export default function TasteSurveyFavoritesPicker({ onNext, onSkip, isOnboarding = false }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FavoritePickItem[]>([]);
  const [selected, setSelected] = useState<FavoritePickItem[]>([]);
  const [suggestions, setSuggestions] = useState<FavoritePickItem[]>(MINI_FALLBACK);
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState<TitleSearchFailure | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchTrending = useCallback(async () => {
    setLoadingSuggestions(true);
    try {
      const res = await fetch("/api/trending");
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) setSuggestions(data);
    } catch { /* fallback 유지 */ }
    setLoadingSuggestions(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) void fetchTrending();
    });
    return () => { cancelled = true; };
  }, [fetchTrending]);

  const runSearch = async (q: string) => {
    const ac = new AbortController();
    searchAbortRef.current = ac;
    setSearching(true);
    setFailure(null);
    const res = await fetchTitleSearch<FavoritePickItem>("", q, ac);
    if (searchAbortRef.current !== ac) return; // 새 입력·화면 이탈로 버린 요청
    setResults(res.items ?? []);
    setFailure(res.failure);
    if (res.failure && isOnboarding) track("onboarding_search_failed", res.failure);
    setSearching(false);
  };

  const cancelSearch = () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
  };
  useEffect(() => cancelSearch, []);

  const handleInput = (value: string) => {
    setQuery(value);
    cancelSearch();
    setFailure(null);
    setResults([]);
    const hasQuery = value.trim().length > 0;
    setSearching(hasQuery);
    if (hasQuery) debounceRef.current = setTimeout(() => runSearch(value), 300);
  };

  const toggleSelect = (item: FavoritePickItem) => {
    if (selected.some((s) => s.id === item.id)) {
      setSelected(selected.filter((s) => s.id !== item.id));
    } else if (selected.length < MAX_SELECT) {
      setSelected([...selected, item]);
    }
  };

  const reachedMin = selected.length >= RECOMMENDED_SELECT;
  const canNext = selected.length > 0; // 1개 이상이면 진행 가능
  const showSearch = query.trim().length > 0;

  return (
    <div className="flex-1 flex flex-col">
      <div className="px-7 pt-8 shrink-0">
        <p
          className="font-display italic text-[26px] leading-[1.2] mb-2"
          style={{ color: "var(--text-primary)", letterSpacing: "-0.02em" }}
        >
          좋아하는 작품도 알려주세요
        </p>
        <p className="text-sm" style={{ color: "var(--text-secondary)", lineHeight: 1.55 }}>
          {RECOMMENDED_SELECT}개 이상 권장 · 최대 {MAX_SELECT}개
        </p>

        {selected.length > 0 && (
          <div className="flex gap-2 mt-4 overflow-x-auto pb-1">
            {selected.map((item) => (
              <button
                key={item.id}
                onClick={() => toggleSelect(item)}
                className="flex-shrink-0 relative"
                aria-label={`${item.title} 선택 해제`}
              >
                {item.posterUrl ? (
                  <Image src={item.posterUrl} alt={item.title} width={44} height={64} className="object-cover rounded-md" sizes="44px" />
                ) : (
                  <div className="w-11 h-16 flex items-center justify-center text-xs rounded-md" style={{ background: "var(--surface)", color: "var(--text-muted)" }}>
                    {item.title.slice(0, 2)}
                  </div>
                )}
                <div className="absolute -top-1 -right-1 w-4 h-4 flex items-center justify-center rounded-full" style={{ background: "var(--danger, #d54e4e)" }}>
                  <span style={{ fontSize: 10, color: "var(--text-primary)" }}>✕</span>
                </div>
              </button>
            ))}
          </div>
        )}

        <input
          type="text"
          value={query}
          onChange={(e) => handleInput(e.target.value)}
          placeholder="작품을 검색하세요"
          className="w-full px-4 py-3 mt-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] transition-colors rounded-lg text-sm"
          style={{
            background: "var(--surface-sunken)",
            border: "1px solid var(--border)",
            color: "var(--text-primary)",
          }}
        />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-7 pt-3 pb-3">
        {searching && (
          <div className="text-center py-4 text-sm" style={{ color: "var(--text-muted)" }}>검색 중...</div>
        )}
        {showSearch && !searching && failure && (
          <div role="alert" className="flex flex-col items-center text-center py-8 max-w-[260px] mx-auto">
            <IconRefresh size={48} color="var(--danger)" />
            <p className="text-sm font-semibold mt-4" style={{ color: "var(--text-primary)" }}>검색이 안 됐어요</p>
            <p className="text-sm mt-1 mb-4" style={{ color: "var(--text-secondary)" }}>
              {failure.reason === "http_error"
                ? "잠시 후 다시 시도해 주세요"
                : "인터넷 연결을 확인하고 다시 시도해 주세요"}
            </p>
            <Button variant="secondary" size="md" className="min-h-[44px]" onClick={() => runSearch(query)}>
              다시 시도
            </Button>
          </div>
        )}
        {showSearch && !searching && !failure && results.length === 0 && (
          <p className="text-center py-8 text-sm" style={{ color: "var(--text-secondary)" }}>찾는 작품이 없어요</p>
        )}
        {!showSearch && (
          <div>
            <p className="text-xs mb-2" style={{ color: "var(--text-muted)" }}>이런 작품은 어때요?</p>
            <div className="grid grid-cols-2 gap-2" style={{ gridAutoRows: "auto" }}>
              {suggestions.slice(0, 8).map((item, i) => {
                const isSelected = selected.some((s) => s.id === item.id);
                const isLarge = i % 3 === 0;
                return (
                  <button
                    key={item.id}
                    onClick={() => toggleSelect(item)}
                    className={`relative overflow-hidden transition-all active:scale-95 rounded-md${isLarge ? " col-span-2" : ""}`}
                    style={{
                      outline: isSelected ? "2px solid var(--accent)" : "none",
                      outlineOffset: "-2px",
                      aspectRatio: isLarge ? "4/3" : "2/3",
                    }}
                    aria-label={`${item.title} ${isSelected ? "선택 해제" : "선택"}`}
                  >
                    {item.posterUrl ? (
                      <Image src={item.posterUrl} alt={item.title} fill className="object-cover" sizes="(max-width: 480px) 33vw, 120px" />
                    ) : (
                      <div className="w-full h-full" style={{ background: "var(--surface)" }} />
                    )}
                    <div className="absolute bottom-0 left-0 right-0 p-1" style={{ background: "linear-gradient(transparent, var(--bg-overlay-heavy))" }}>
                      <div className="text-xs truncate" style={{ color: "var(--text-primary)" }}>{item.title}</div>
                    </div>
                    {isSelected && (
                      <div className="absolute top-1 right-1 w-4 h-4 flex items-center justify-center rounded-full" style={{ background: "var(--accent)" }}>
                        <IconCheck size={10} color="var(--bg)" />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
            <button
              onClick={fetchTrending}
              disabled={loadingSuggestions}
              className="w-full mt-3 py-2 min-h-[44px] text-xs font-medium transition-colors disabled:opacity-30 active:scale-[0.98]"
              style={{ color: "var(--text-muted)" }}
            >
              {loadingSuggestions ? "로딩..." : "다른 작품 보기"}
            </button>
          </div>
        )}
        {results.map((item) => {
          const isSelected = selected.some((s) => s.id === item.id);
          return (
            <button
              key={item.id}
              onClick={() => toggleSelect(item)}
              className="w-full flex items-center gap-3 p-2.5 transition-colors rounded-lg"
              style={{
                background: isSelected ? "var(--accent-dim)" : "transparent",
              }}
              aria-label={`${item.title} ${isSelected ? "선택 해제" : "선택"}`}
            >
              {item.posterUrl ? (
                <Image src={item.posterUrl} alt={item.title} width={36} height={54} className="object-cover rounded-md flex-shrink-0" sizes="36px" />
              ) : (
                <div className="w-9 h-[54px] flex items-center justify-center text-xs rounded-md flex-shrink-0" style={{ background: "var(--surface)", color: "var(--text-muted)" }}>
                  {item.title.slice(0, 2)}
                </div>
              )}
              <div className="flex-1 text-left min-w-0">
                <div className="text-sm truncate" style={{ color: "var(--text-primary)" }}>{item.title}</div>
                {item.year && (
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>{item.year}</div>
                )}
              </div>
              {isSelected && (
                <div className="w-5 h-5 flex items-center justify-center rounded-full flex-shrink-0" style={{ background: "var(--accent)" }}>
                  <IconCheck size={12} color="var(--bg)" />
                </div>
              )}
            </button>
          );
        })}
      </div>

      <div className="px-6 pb-8 pt-3 flex flex-col gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onNext(selected)}
          disabled={!canNext}
          aria-disabled={!canNext}
          className="w-full py-4 text-base font-semibold rounded-lg transition-transform active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-2"
          style={{
            background: canNext ? "var(--accent)" : "var(--surface-raised)",
            color: canNext ? "var(--bg)" : "var(--text-muted)",
            cursor: canNext ? "pointer" : "default",
          }}
        >
          {reachedMin ? "다음" : `${RECOMMENDED_SELECT - selected.length}개 더 권장`}
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="w-full py-3 text-sm rounded-md transition-transform active:scale-[0.99]"
          style={{
            color: "var(--text-secondary)",
            background: "transparent",
            border: "1px solid var(--border)",
          }}
        >
          건너뛰기
        </button>
      </div>
    </div>
  );
}
