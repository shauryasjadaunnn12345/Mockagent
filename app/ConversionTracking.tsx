"use client";

import { useEffect, useRef } from "react";
import { loadConfirmedPurchaseConversion } from "@/app/actions/billing";
import { trackRedditEvent } from "@/app/RedditPixel";

type DataLayerEvent = {
  event: string;
  [key: string]: string | number | undefined;
};

declare global {
  interface Window {
    dataLayer?: DataLayerEvent[];
  }
}

function pushDataLayerEvent(payload: DataLayerEvent) {
  window.dataLayer = window.dataLayer ?? [];
  window.dataLayer.push(payload);
}

export function LandingPageTracker() {
  const pageViewTracked = useRef(false);

  useEffect(() => {
    if (!pageViewTracked.current) {
      pageViewTracked.current = true;
      pushDataLayerEvent({
        event: "landing_page_view",
        page_path: window.location.pathname,
      });
    }

    function trackCtaClick(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const cta = event.target.closest<HTMLElement>("[data-track-cta]");
      if (!cta) return;

      pushDataLayerEvent({
        event: "cta_click",
        cta_location: cta.dataset.ctaLocation ?? "unknown",
        cta_label: (cta.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 100),
        cta_destination: cta.getAttribute("href")?.split("?")[0] ?? "",
      });
    }

    document.addEventListener("click", trackCtaClick);
    return () => document.removeEventListener("click", trackCtaClick);
  }, []);

  return null;
}

export function SignupInitiationTracker({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (!enabled) return;

    const trackedForms = new WeakSet<HTMLFormElement>();
    function trackSignupSubmit(event: Event) {
      if (!(event.target instanceof HTMLFormElement)) return;
      const provider = event.target.dataset.signupProvider;
      if (!provider || trackedForms.has(event.target)) return;

      trackedForms.add(event.target);
      pushDataLayerEvent({
        event: "sign_up_initiated",
        method: provider,
      });
    }

    document.addEventListener("submit", trackSignupSubmit, true);
    return () => document.removeEventListener("submit", trackSignupSubmit, true);
  }, [enabled]);

  return null;
}

export function ConversionSuccessTracker({
  conversionId,
}: {
  conversionId: string;
}) {
  const tracked = useRef(false);

  useEffect(() => {
    if (tracked.current || !conversionId) return;
    tracked.current = true;

    const storageKey = `mockagent-signup-conversion:${conversionId}`;
    let alreadyTracked = false;
    try {
      alreadyTracked = window.localStorage.getItem(storageKey) === "1";
      if (!alreadyTracked) window.localStorage.setItem(storageKey, "1");
    } catch (error) {
      console.warn("MockAgent: could not persist signup conversion deduplication.", error);
    }

    if (!alreadyTracked) {
      pushDataLayerEvent({ event: "sign_up" });
      trackRedditEvent("SignUp");
    }

    const url = new URL(window.location.href);
    url.searchParams.delete("conversion");
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`
    );
  }, [conversionId]);

  return null;
}

export function PurchaseConversionTracker({
  workspaceId,
  conversionId,
}: {
  workspaceId: string;
  conversionId: string;
}) {
  const tracked = useRef(false);

  useEffect(() => {
    if (tracked.current || !workspaceId || !conversionId) return;
    tracked.current = true;

    const storageKey = `mockagent-purchase-conversion:${conversionId}`;
    let alreadyTracked = false;
    try {
      alreadyTracked = window.localStorage.getItem(storageKey) === "1";
    } catch (error) {
      console.warn("MockAgent: could not read purchase conversion deduplication.", error);
    }

    function clearBillingReturnParams() {
      const url = new URL(window.location.href);
      url.searchParams.delete("billing");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`
      );
    }

    if (alreadyTracked) {
      clearBillingReturnParams();
      return;
    }

    let active = true;
    let attempt = 0;
    let completed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function verifyPurchase() {
      attempt += 1;
      let result: Awaited<ReturnType<typeof loadConfirmedPurchaseConversion>>;
      try {
        result = await loadConfirmedPurchaseConversion(workspaceId, conversionId);
      } catch (error) {
        console.error("MockAgent: could not verify purchase conversion.", error);
        return;
      }
      if (!active) return;

      if (result.status === "confirmed") {
        completed = true;
        try {
          window.localStorage.setItem(storageKey, "1");
        } catch (error) {
          console.warn("MockAgent: could not persist purchase conversion deduplication.", error);
        }

        pushDataLayerEvent({
          event: "purchase",
          currency: "USD",
          value: result.amountUsd,
          plan: result.plan,
        });
        trackRedditEvent("Purchase", {
          currency: "USD",
          value: result.amountUsd,
        });
        clearBillingReturnParams();
        return;
      }

      if (result.status === "pending" && attempt < 20) {
        timer = setTimeout(() => void verifyPurchase(), 1500);
      } else if (result.status === "pending") {
        console.warn("MockAgent: purchase conversion is not yet confirmed by the payment webhook.");
      }
    }

    void verifyPurchase();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (!completed) tracked.current = false;
    };
  }, [conversionId, workspaceId]);

  return null;
}
