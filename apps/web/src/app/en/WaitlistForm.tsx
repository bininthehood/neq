"use client";

import { useEffect, useState } from "react";
import posthog from "posthog-js";
import { track } from "@/lib/analytics";
import { COUNTRY_IDS, EXCLUDED_REGION_NOTE, WAITLIST_COUNTRIES, WAITLIST_SERVICES, parseCt } from "@/lib/waitlist";
import s from "./en.module.css";

/** 브라우저 언어의 지역(en-PH → PH)이 목록에 있으면 미리 고른다. */
function guessCountry(): string {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    return region && region !== "OTHER" && COUNTRY_IDS.has(region) ? region : "";
  } catch {
    return "";
  }
}

type Status = "idle" | "sending" | "done" | "error" | "limited";

export default function WaitlistForm() {
  const [country, setCountry] = useState("");
  const [status, setStatus] = useState<Status>("idle");

  useEffect(() => {
    // 루트 레이아웃 <html lang="ko"> 는 국내 화면 공용이라 이 페이지에서만 바꾼다.
    const prev = document.documentElement.lang;
    document.documentElement.lang = "en";
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- navigator 는 mount 후에만 읽을 수 있다 */
    setCountry((c) => c || guessCountry());
    return () => {
      document.documentElement.lang = prev;
    };
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const services = fd.getAll("services").map(String);
    const ct = parseCt(new URLSearchParams(window.location.search).get("ct"));
    setStatus("sending");
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: fd.get("email"), country, services, ct, hp_check: fd.get("hp_check") }),
      });
      if (res.status === 429) return setStatus("limited");
      if (!res.ok) return setStatus("error");
      // 이메일은 싣지 않는다. is_internal 은 ?internal=1 로 등록된 슈퍼 속성(PostHogProvider)과 같은 값.
      track("waitlist_joined", {
        country,
        services: services.join(","),
        ct,
        is_internal: posthog.__loaded ? posthog.get_property("is_internal") === true : false,
      });
      setStatus("done");
    } catch {
      setStatus("error");
    }
  }

  if (status === "done") {
    return (
      <div className={s.done} role="status">
        <p className={s.doneTitle}>You&rsquo;re on the list.</p>
        <p className={s.note}>We&rsquo;ll email you once, when neq, opens in your country.</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className={s.formInner}>
      <label className={s.field}>
        <span className={s.label}>Where do you watch from?</span>
        <select required value={country} onChange={(e) => setCountry(e.target.value)} className={s.input}>
          <option value="" disabled>
            Choose your country
          </option>
          {WAITLIST_COUNTRIES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
          <option value="OTHER">Somewhere else</option>
        </select>
        <span className={s.note}>{EXCLUDED_REGION_NOTE}</span>
      </label>

      <fieldset className={s.field}>
        <legend className={s.label}>Which services do you use?</legend>
        <div className={s.checks}>
          {WAITLIST_SERVICES.map((svc) => (
            <label key={svc.id} className={s.check}>
              <input type="checkbox" name="services" value={svc.id} />
              <span>{svc.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className={s.field}>
        <span className={s.label}>Email</span>
        <input
          type="email"
          name="email"
          required
          maxLength={254}
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          className={s.input}
        />
      </label>

      {/* 봇 거르기 — 사람에게는 안 보인다 */}
      <input type="text" name="hp_check" tabIndex={-1} autoComplete="off" className={s.trap} aria-hidden="true" />

      <button type="submit" disabled={status === "sending"} className={s.cta}>
        {status === "sending" ? "Joining…" : "Join the waitlist"}
      </button>

      {status === "error" && (
        <p className={s.error} role="alert">
          Something went wrong. Please try again in a moment.
        </p>
      )}
      {status === "limited" && (
        <p className={s.error} role="alert">
          Too many tries. Please wait a few minutes.
        </p>
      )}

      <p className={s.note}>
        We&rsquo;ll only use your email to tell you when neq, launches. Want it deleted? Email{" "}
        <a href="mailto:dusgod30@gmail.com?subject=Delete%20my%20waitlist%20email">dusgod30@gmail.com</a> anytime.
      </p>
    </form>
  );
}
