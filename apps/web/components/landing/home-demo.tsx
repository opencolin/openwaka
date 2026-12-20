"use client";

import * as React from "react";
import { Pause, Play } from "lucide-react";
import { ChannelLogo } from "@/components/brand-icons";
import { DEMO_APPS, type DemoApp, type LandingCopy } from "@/components/landing/copy";
import { TelegramSkin, WhatsappSkin } from "@/components/landing/demo-messengers";
import type { SkinProps } from "@/components/landing/demo-parts";
import type { Locale } from "@/lib/locale";
import { SlackSkin } from "@/components/landing/demo-slack";

/** Delays: before the first message, between messages, the hold at the end. */
const FIRST_MS = 300;
const STEP_MS = 900;
const HOLD_MS = 3000;
/** Share of the sample that must be on screen before it starts playing. */
const START_RATIO = 0.35;

type Copy = LandingCopy["demo"];

/** `#demo-slack` and the like open the demo on that app: the homepage's chat-app cards and the product overview link here. */
const HASH = /^#demo-(slack|whatsapp|telegram)$/;

/**
 * The homepage demo: one app window with a tab per chat app (Slack, WhatsApp, Telegram) that re-skins it as
 * that app, each with its own chats in the sidebar. The server renders every app and scene in full; once the demo
 * scrolls into view it replays the selected chat message by message, then moves to the app's next chat. All apps share
 * one grid cell, and so do an app's scenes (others only hidden), so the window keeps the height of its tallest scene.
 * Reduced motion keeps every message still; the tabs, the chat list and the pause button stay usable.
 */
export function HomeDemo({ copy, names, locale }: { copy: Copy; locale: Locale; names: Record<DemoApp, string> }) {
  const [app, setApp] = React.useState<DemoApp>("slack");
  const [scene, setScene] = React.useState(0);
  const [step, setStep] = React.useState(Number.POSITIVE_INFINITY);
  const [playing, setPlaying] = React.useState(false);
  const [paused, setPaused] = React.useState(false);
  const [onScreen, setOnScreen] = React.useState(false);
  const root = React.useRef<HTMLElement>(null);
  const tabs = React.useRef<Partial<Record<DemoApp, HTMLButtonElement | null>>>({});
  const scenes = copy[app].scenes;
  const steps = scenes[scene].messages.length;
  const running = playing && !paused;

  React.useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !root.current) return;
    let started = false;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      setOnScreen(entry.isIntersecting);
      if (started || entry.intersectionRatio < START_RATIO - 0.01) return;
      started = true;
      setStep(0);
      setPlaying(true);
    }, { threshold: [0, START_RATIO] });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (!running || !onScreen) return;
    const done = step >= steps;
    const timer = window.setTimeout(() => {
      if (!done) setStep(step + 1);
      else {
        setScene((scene + 1) % scenes.length);
        setStep(0);
      }
    }, done ? HOLD_MS : step === 0 ? FIRST_MS : STEP_MS);
    return () => window.clearTimeout(timer);
  }, [running, onScreen, step, steps, scene, scenes.length]);

  const select = (next: DemoApp) => {
    setApp(next);
    setScene(0);
    setStep(running ? 0 : Number.POSITIVE_INFINITY);
  };

  // A deep link picks the tab; the browser itself scrolls to the matching anchor below. The server cannot see the hash,
  // so the first read waits a frame after hydration rather than rendering a different tab.
  const readHash = React.useEffectEvent(() => {
    const match = HASH.exec(window.location.hash);
    if (match) select(match[1] as DemoApp);
  });
  React.useEffect(() => {
    const frame = window.requestAnimationFrame(readHash);
    window.addEventListener("hashchange", readHash);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", readHash);
    };
  }, []);

  const choose = (next: DemoApp) => {
    select(next);
    // Keep a demo deep link in step with the tab, so following the same card link again changes the hash and switches back.
    if (HASH.test(window.location.hash)) window.history.replaceState(window.history.state, "", `#demo-${next}`);
  };

  const onTabKey = (event: React.KeyboardEvent) => {
    const at = DEMO_APPS.indexOf(app);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: DEMO_APPS.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = DEMO_APPS[(next + DEMO_APPS.length) % DEMO_APPS.length];
    choose(target);
    tabs.current[target]?.focus();
  };

  const pick = (next: number) => {
    setScene(next);
    setStep(running ? 0 : Number.POSITIVE_INFINITY);
  };

  // Messages 0 .. step-1 have played (all of them while the demo is not playing: step is then Infinity).
  const shown = new Set(scenes[scene].messages.map((_, index) => index).filter((index) => index < step));

  const skin = (id: DemoApp) => {
    const live = id === app;
    const props: Omit<SkinProps<unknown>, "copy"> = { scene: live ? scene : 0, live, shown, pick };
    if (id === "slack") return <SlackSkin locale={locale} copy={copy.slack} {...props} />;
    if (id === "whatsapp") return <WhatsappSkin copy={copy.whatsapp} {...props} />;
    return <TelegramSkin copy={copy.telegram} {...props} />;
  };

  return (
    <figure ref={root} aria-label={scenes[scene].label} className="relative m-0 flex min-w-0 flex-col overflow-hidden rounded-[18px] border border-[#E2E2E2] bg-white text-sm shadow-[0_24px_60px_rgba(17,17,17,0.08)]">
      {/* Targets for the deep links, offset so the window lands below the sticky header. */}
      {DEMO_APPS.map((id) => (
        <span key={id} id={`demo-${id}`} aria-hidden className="absolute top-0 scroll-mt-24" />
      ))}
      <div className="flex min-w-0 items-center gap-2 border-b border-[#E5E5E5] bg-[#F4F4F4] px-2.5 py-2 sm:gap-3 sm:px-4">
        <span aria-hidden className="hidden shrink-0 gap-1.5 sm:flex">
          <span className="size-3 rounded-full bg-[#FF5F57]" />
          <span className="size-3 rounded-full bg-[#FEBC2E]" />
          <span className="size-3 rounded-full bg-[#28C840]" />
        </span>
        <div role="tablist" aria-label={copy.apps} onKeyDown={onTabKey} className="mx-auto flex min-w-0 gap-0.5 rounded-full bg-[#E9E9E9] p-[3px]">
          {DEMO_APPS.map((id) => {
            const selected = id === app;
            return (
              <button
                key={id}
                ref={(element) => { tabs.current[id] = element; }}
                type="button"
                role="tab"
                id={`demo-tab-${id}`}
                aria-selected={selected}
                aria-controls={`demo-panel-${id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => choose(id)}
                className={`flex h-8 min-w-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] transition-colors sm:px-3 ${selected ? "bg-white font-semibold text-[#111111] shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.06)]" : "text-[#5E5E5E] hover:text-[#111111]"}`}
              >
                <ChannelLogo id={id} className="size-4 shrink-0" />
                {/* On a phone the tabs show only their logos (the name stays for screen readers), so the bar fits at 375px. */}
                <span className="sr-only sm:not-sr-only">{names[id]}</span>
              </button>
            );
          })}
        </div>
        <span className="flex shrink-0 items-center gap-2">
          <span className="rounded-full border border-[#E2E2E2] bg-white px-2 py-0.5 text-xs text-[#68645b]">{copy.sample}</span>
          {playing ? (
            <button
              type="button"
              onClick={() => {
                setPaused(!paused);
                if (paused && step >= steps) setStep(0);
              }}
              aria-label={paused ? copy.play : copy.pause}
              className="flex size-8 items-center justify-center rounded-full border border-[#E2E2E2] bg-white text-[#5E5E5E] transition-colors hover:border-[#111111] hover:text-[#111111]"
            >
              {paused ? <Play aria-hidden className="size-3.5" /> : <Pause aria-hidden className="size-3.5" />}
            </button>
          ) : null}
        </span>
      </div>
      <div className="min-w-0">
        {DEMO_APPS.map((id) => (
          <div
            key={id}
            role="tabpanel"
            id={`demo-panel-${id}`}
            aria-labelledby={`demo-tab-${id}`}
            aria-hidden={id === app ? undefined : true}
            inert={id !== app}
            className={`min-w-0 ${id === app ? "" : "hidden"}`}
          >
            {skin(id)}
          </div>
        ))}
      </div>
    </figure>
  );
}
