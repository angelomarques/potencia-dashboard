import axios from "axios";

type CaptureProperties = Record<string, string | number | boolean>;

export function captureServerEvent(
  event: string,
  distinctId: string,
  properties: CaptureProperties = {},
): void {
  const apiKey = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
  if (!apiKey || !distinctId) return;
  const host = (
    process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com"
  ).replace(/\/$/, "");
  const send = async () => {
    try {
      await axios.post(
        `${host}/capture/`,
        {
          api_key: apiKey,
          event,
          distinct_id: distinctId,
          properties,
        },
        {
          timeout: 4000,
          headers: { "Content-Type": "application/json" },
        },
      );
    } catch {
      // Analytics must not change the finance result.
    }
  };
  void import("next/server")
    .then((mod) => {
      try {
        mod.after(() => {
          void send();
        });
      } catch {
        void send();
      }
    })
    .catch(() => {
      void send();
    });
}
