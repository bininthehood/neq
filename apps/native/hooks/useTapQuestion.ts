import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Vibe } from '@neq/core';
import { track } from '../lib/analytics';
import { localDayIndex } from '../lib/mix-themes';
import type { AxisState } from '../lib/taste-pool';
import {
  newSession,
  pickQuestion,
  SAVED_RECENT_CARDS,
  shouldAsk,
  type Question,
  type SessionState,
} from '../lib/tap-question';
import type { Recommendation } from '../lib/types';

/** 세션 수 — 0 이면 첫 세션(첫 저장 뒤 1번만 묻는다). */
const SESSIONS_KEY = 'neq_tq_sessions';
/** 이만큼 백그라운드에 있다 돌아오면 새 세션. */
const SESSION_GAP_MS = 30 * 60_000;
/** 답한 뒤 반응 한 줄이 떠 있는 시간. */
const REACTION_MS = 800;

export type TapQuestion = Question<Recommendation>;

/** 오늘 물은 수 — 하루 상한(MAX_PER_DAY)용. 날짜가 바뀌면 0부터. */
const DAILY_KEY = 'neq_tq_daily';
let daily = { day: -1, n: 0 };
const today = () => localDayIndex();
async function loadDaily(): Promise<void> {
  try {
    const d = JSON.parse((await AsyncStorage.getItem(DAILY_KEY)) ?? 'null') as typeof daily | null;
    daily = d && d.day === today() ? d : { day: today(), n: 0 };
  } catch {
    daily = { day: today(), n: 0 };
  }
}
function countAskToday(): void {
  daily = daily.day === today() ? { day: daily.day, n: daily.n + 1 } : { day: today(), n: 1 };
  void AsyncStorage.setItem(DAILY_KEY, JSON.stringify(daily)).catch(() => {});
}

/** 세션 하나를 센다 → 첫 세션인지. 화면 재마운트로 다시 세지 않게 JS 런타임당 하나를 공유한다. */
let runtimeSession: Promise<boolean> | null = null;
async function countSession(): Promise<boolean> {
  try {
    const n = Number(await AsyncStorage.getItem(SESSIONS_KEY)) || 0;
    await AsyncStorage.setItem(SESSIONS_KEY, String(n + 1));
    return n === 0;
  } catch {
    return false;
  }
}

interface Args {
  /** 이번 화면에서 본 카드 수 (card_viewed 마다 +1) */
  cardsSeen: number;
  /** 시트·메뉴·힌트·로딩 등 — 지금 끼어들면 안 되는 상태 */
  blocked: boolean;
  inMix: boolean;
  states: () => AxisState[];
  /** 아직 안 본 카드 중 결을 아는 영화 (pair 질문 후보) */
  candidates: () => { item: Recommendation; vibe: Vibe }[];
  onAnswer: (axis: number, target: number) => void;
}

/**
 * 한 번 탭 질문 — 언제 띄우고 답·건너뛰기를 어떻게 처리할지 (항목 258 D). 판단은 lib/tap-question 순수 함수.
 * 카드를 넘긴 순간(cardsSeen 증가)에만 묻는다 → 질문이 피드의 한 장처럼 끼어든다.
 */
export function useTapQuestion({ cardsSeen, blocked, inMix, states, candidates, onAnswer }: Args) {
  const [question, setQuestion] = useState<TapQuestion | null>(null);
  const [reaction, setReaction] = useState<{ axis: number; target: number } | null>(null);
  const sessionRef = useRef<SessionState | null>(null);
  const startRef = useRef(0);
  const lastSaveRef = useRef<{ title: string; card: number } | null>(null);
  const cardsRef = useRef(cardsSeen);
  useEffect(() => {
    cardsRef.current = cardsSeen;
  }, [cardsSeen]);

  const beginSession = useCallback((fresh: boolean) => {
    if (fresh || !runtimeSession) runtimeSession = countSession();
    void Promise.all([runtimeSession, loadDaily()]).then(([first]) => {
      sessionRef.current = newSession(first);
      startRef.current = cardsRef.current;
      lastSaveRef.current = null;
    });
  }, []);

  useEffect(() => {
    beginSession(false);
    let bgAt = 0;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') bgAt = Date.now();
      else if (s === 'active' && bgAt && Date.now() - bgAt >= SESSION_GAP_MS) beginSession(true);
    });
    return () => sub.remove();
  }, [beginSession]);

  useEffect(() => {
    const s = sessionRef.current;
    if (!s || question || reaction || blocked) return;
    const seen = cardsSeen - startRef.current;
    if (!shouldAsk(s, seen, inMix, daily.day === today() ? daily.n : 0)) return;
    const save = lastSaveRef.current;
    const recentTitle = save && seen - save.card <= SAVED_RECENT_CARDS ? save.title : null;
    const q = pickQuestion(s, states(), recentTitle, candidates());
    if (!q) return;
    s.asked += 1;
    countAskToday();
    s.lastAskCard = seen;
    s.lastType = q.type;
    setQuestion(q);
    track('tap_question_shown', { type: q.type, axis: q.axis, first_session: s.firstSession, cards_seen: seen });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardsSeen]);

  /** 저장 성공 시 — 첫 세션 질문 조건 + '방금 저장한 이유' 질문 재료. */
  const noteSave = useCallback((title: string) => {
    const s = sessionRef.current;
    if (!s) return;
    s.savedInSession = true;
    lastSaveRef.current = { title, card: cardsRef.current - startRef.current };
  }, []);

  const answer = useCallback(
    (target: number) => {
      const q = question;
      const s = sessionRef.current;
      if (!q) return;
      if (s) s.skipsInRow = 0;
      track('tap_question_answered', { type: q.type, axis: q.axis, target });
      onAnswer(q.axis, target);
      setQuestion(null);
      setReaction({ axis: q.axis, target });
      setTimeout(() => setReaction(null), REACTION_MS);
    },
    [question, onAnswer],
  );

  const skip = useCallback(
    (method: 'swipe' | 'button') => {
      const q = question;
      const s = sessionRef.current;
      if (!q) return;
      if (s) s.skipsInRow += 1;
      track('tap_question_skipped', { type: q.type, axis: q.axis, method });
      setQuestion(null);
    },
    [question],
  );

  return { question, reaction, noteSave, answer, skip };
}
