"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CrossmintEmbeddedCheckout,
  useCrossmintCheckout,
} from "@crossmint/client-sdk-react-ui";
import { createOrder } from "./actions";

const PRESETS = ["5", "10", "25", "50"];
const NUMPAD = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"];

const MIN_AMOUNT = 1;

// How long the iframe height must stay unchanged before the checkout is
// considered fully rendered. Each load emits a burst of height events a few
// hundred ms apart; 600ms of quiet reliably means the pay button is in.
const HEIGHT_SETTLE_MS = 600;
// Reserve the checkout's final footprint (pay button + terms) so the page
// layout doesn't shift when the skeleton swaps out.
const CHECKOUT_RESERVED_HEIGHT = 92;
// Safety valve: reveal the checkout area even if no height event ever
// arrives (iframe blocked, order failed), so the skeleton can't pulse forever.
const REVEAL_MAX_WAIT_MS = 10000;

export default function Home() {
  const [amount, setAmount] = useState("1");
  const [debouncedAmount, setDebouncedAmount] = useState("1");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [checkoutReady, setCheckoutReady] = useState(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxWaitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { order } = useCrossmintCheckout();

  console.log("[order] phase:", order?.phase, order);

  // Puts the skeleton back for a new order. Clears any pending reveal timer
  // from the previous checkout so it can't uncover the new one prematurely,
  // and re-arms the max-wait fallback.
  const resetCheckoutReady = useCallback(() => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (maxWaitTimerRef.current) clearTimeout(maxWaitTimerRef.current);
    maxWaitTimerRef.current = setTimeout(
      () => setCheckoutReady(true),
      REVEAL_MAX_WAIT_MS
    );
    setCheckoutReady(false);
  }, []);

  // The checkout iframe emits `ui:height.changed` several times while it
  // loads (terms line first, then the pay button once the PSP initializes),
  // which is what causes the visible "bump". Instead of revealing on the
  // first event, keep the skeleton up until the height has been stable for
  // HEIGHT_SETTLE_MS — i.e. the last piece of UI has rendered.
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      const msg = e.data;
      if (typeof msg !== "object" || msg == null) return;
      if (msg.event === "ui:height.changed") {
        if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
        settleTimerRef.current = setTimeout(
          () => setCheckoutReady(true),
          HEIGHT_SETTLE_MS
        );
      }
    };
    window.addEventListener("message", handler);
    maxWaitTimerRef.current = setTimeout(
      () => setCheckoutReady(true),
      REVEAL_MAX_WAIT_MS
    );
    return () => {
      window.removeEventListener("message", handler);
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      if (maxWaitTimerRef.current) clearTimeout(maxWaitTimerRef.current);
    };
  }, []);

  const scheduleDebounce = useCallback((next: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const parsed = Number.parseFloat(next);
    if (!Number.isNaN(parsed) && parsed >= MIN_AMOUNT) {
      timerRef.current = setTimeout(() => {
        setDebouncedAmount(next);
        resetCheckoutReady();
      }, 500);
    }
  }, [resetCheckoutReady]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleNumpad = (key: string) => {
    setAmount((prev) => {
      let next: string;
      if (key === "⌫") {
        next = prev.length > 1 ? prev.slice(0, -1) : "1";
      } else if (key === ".") {
        next = prev.includes(".") ? prev : `${prev}.`;
      } else {
        next = prev === "0" ? key : prev + key;
      }
      scheduleDebounce(next);
      return next;
    });
  };

  const handlePreset = (value: string) => {
    setAmount(value);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setDebouncedAmount(value);
      resetCheckoutReady();
    }, 500);
  };

  const { data } = useQuery({
    queryKey: ["order", debouncedAmount],
    queryFn: () => {
      console.log("[order] creating order for", debouncedAmount);
      return createOrder(
        debouncedAmount,
        "test@crossmint.com",
        "0xa064b2E2B6f9CEaC2c60a81369aeC35C0FBe467F"
      );
    },
    staleTime: Number.POSITIVE_INFINITY,
  });

  return (
    <div className="flex flex-col items-center justify-between min-h-screen max-w-md mx-auto px-4 py-8">
      {/* Amount display */}
      <div className="flex flex-col items-center gap-1 pt-8">
        <span className="text-6xl font-bold tracking-tight">
          {`$${amount}`}
        </span>
      </div>

      {/* Preset buttons */}
      <div className="flex gap-3 w-full justify-center">
        {PRESETS.map((p) => (
          <button
            type="button"
            key={p}
            onClick={() => handlePreset(p)}
            className={`px-5 py-2 rounded-full text-sm font-medium transition-colors ${amount === p
              ? "bg-white text-black"
              : "bg-neutral-800 text-white hover:bg-neutral-700"
              }`}
          >
            {`$${p}`}
          </button>
        ))}
      </div>

      {/* Numpad */}
      <div className="grid grid-cols-3 gap-3 w-full max-w-xs">
        {NUMPAD.map((key) => (
          <button
            type="button"
            key={key}
            onClick={() => handleNumpad(key)}
            className="text-2xl font-medium py-4 rounded-xl active:bg-neutral-800 transition-colors"
          >
            {key}
          </button>
        ))}
      </div>

      {/* Checkout */}
      <div
        className="w-full relative"
        style={{ minHeight: CHECKOUT_RESERVED_HEIGHT }}
      >
        {/* Skeleton: mimics the pay button + terms line footprint and
            cross-fades out once the checkout height has settled. */}
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 flex flex-col items-center gap-2 transition-opacity duration-300"
          style={{
            opacity: checkoutReady ? 0 : 1,
            pointerEvents: "none",
          }}
        >
          <div className="h-[48px] w-full rounded-md bg-neutral-800 animate-pulse" />
          <div className="h-[10px] w-3/4 rounded bg-neutral-800 animate-pulse" />
        </div>
        {/* While hidden, keep the checkout out of the layout flow (absolute)
            so intermediate iframe heights during load can't reflow the page. */}
        <div
          className="transition-opacity duration-300"
          style={{
            opacity: checkoutReady ? 1 : 0,
            pointerEvents: checkoutReady ? "auto" : "none",
            position: checkoutReady ? "relative" : "absolute",
            insetInline: checkoutReady ? undefined : 0,
            top: checkoutReady ? undefined : 0,
          }}
        >
          {data && (
            <CrossmintEmbeddedCheckout
              key={data.orderId}
              orderId={data.orderId}
              clientSecret={data.clientSecret}
              payment={{
                crypto: { enabled: false },
                fiat: {
                  enabled: true,
                  allowedMethods: {
                    applePay: true,
                    card: false,
                    googlePay: false,
                  },
                },
              }}
              appearance={{
                variables: {
                  colors: {
                    backgroundPrimary: "#000000",
                  },
                },
                rules: {
                  DestinationInput: { display: "hidden" },
                  ReceiptEmailInput: { display: "hidden" },
                },
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
