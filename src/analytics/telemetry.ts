import posthog from 'posthog-js';

export type DeviceClass = 'ipad' | 'iphone' | 'android' | 'desktop';

const DEFAULT_HOST = 'https://us.i.posthog.com';
const APP_VERSION = '1.4.0';

let initialized = false;
let enabled = false;

export function detectStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const nav = navigator as Navigator & { standalone?: boolean };
    return nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

export function detectDeviceClass(): DeviceClass {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  const maxTouch = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
  // Modern iPadOS reports "Macintosh" in UA with multi-touch support.
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && maxTouch > 1)) return 'ipad';
  if (/iPhone|iPod/i.test(ua)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export interface InitTelemetryOptions {
  analyticsEnabled: boolean;
}

/**
 * Initialize cookie-free PostHog analytics if VITE_POSTHOG_KEY is present.
 * Safe no-op in Vitest, SSR, or builds without a configured project key.
 */
export function initTelemetry({ analyticsEnabled }: InitTelemetryOptions): void {
  if (initialized || typeof window === 'undefined') return;
  const key = (import.meta.env.VITE_POSTHOG_KEY as string | undefined)?.trim();
  const host = (import.meta.env.VITE_POSTHOG_HOST as string | undefined)?.trim() || DEFAULT_HOST;
  if (!key) return;

  try {
    posthog.init(key, {
      api_host: host,
      persistence: 'localStorage',
      person_profiles: 'identified_only',
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: true,
      disable_session_recording: true,
      capture_exceptions: true,
      respect_dnt: false,
      opt_out_capturing_by_default: !analyticsEnabled,
      loaded: (ph) => {
        try {
          ph.register({
            app_name: 'sugar-snap',
            app_version: APP_VERSION,
            standalone_pwa: detectStandalonePwa(),
            device_class: detectDeviceClass(),
          });
        } catch {
          // Ignore telemetry registration failures
        }
      },
    });
    initialized = true;
    enabled = analyticsEnabled;
  } catch {
    initialized = false;
    enabled = false;
  }
}

export function setTelemetryEnabled(next: boolean): void {
  enabled = next;
  if (!initialized) {
    if (next) initTelemetry({ analyticsEnabled: true });
    return;
  }
  try {
    if (next) posthog.opt_in_capturing();
    else posthog.opt_out_capturing();
  } catch {
    // Never let analytics disrupt gameplay
  }
}

export function trackEvent(event: string, properties?: Record<string, unknown>): void {
  if (!initialized || !enabled) return;
  try {
    posthog.capture(event, properties);
  } catch {
    // Never let analytics disrupt gameplay
  }
}

export function isTelemetryActive(): boolean {
  return initialized && enabled;
}
