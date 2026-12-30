"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

declare global {
  interface Window {
    rdt?: RedditPixelFunction;
  }
}

type RedditPixelFunction = {
  (
    command: string,
    eventName: string,
    data?: { currency?: string; value?: number }
  ): void;
  callQueue: unknown[][];
  sendEvent?: (...args: unknown[]) => void;
};

const pixelPagePaths = new Set(["/", "/login"]);

function initializeRedditPixel() {
  if (window.rdt) return;

  const pixel: RedditPixelFunction = (...args) => {
    if (pixel.sendEvent) {
      pixel.sendEvent(...args);
    } else {
      pixel.callQueue.push(args);
    }
  };
  pixel.callQueue = [];
  window.rdt = pixel;
  pixel("init", "a2_k9v8nz6qqv3c");

  const existingScript = document.querySelector(
    'script[src^="https://www.redditstatic.com/ads/pixel.js"]'
  );
  if (!existingScript) {
    const script = document.createElement("script");
    script.src = "https://www.redditstatic.com/ads/pixel.js?pixel_id=a2_k9v8nz6qqv3c";
    script.async = true;
    document.head.appendChild(script);
  }
}

export function trackRedditEvent(
  eventName: "PageVisit" | "SignUp" | "Purchase",
  data?: { currency?: string; value?: number }
) {
  if (typeof window === "undefined") return;
  initializeRedditPixel();
  window.rdt?.("track", eventName, data);
}

export function RedditPixelPageVisits() {
  const pathname = usePathname();
  const lastTrackedPath = useRef<string | null>(null);

  useEffect(() => {
    initializeRedditPixel();
    if (!pixelPagePaths.has(pathname) || lastTrackedPath.current === pathname) {
      return;
    }

    lastTrackedPath.current = pathname;
    trackRedditEvent("PageVisit");
  }, [pathname]);

  return null;
}
