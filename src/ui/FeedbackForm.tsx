import { type FormEvent, useCallback, useState } from "react";

import { t } from "../i18n";
import { Modal } from "./Modal";

interface FeedbackFormProps {
  readonly endpoint?: string;
  readonly fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

type FeedbackState = "idle" | "open" | "sent" | "disabled" | "error";

export function FeedbackForm({ endpoint = "", fetchImpl = globalThis.fetch?.bind(globalThis) }: FeedbackFormProps) {
  const [state, setState] = useState<FeedbackState>("idle");
  const [message, setMessage] = useState("");

  const submit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmed = message.trim();
      if (!trimmed) return;
      if (!endpoint.trim() || !fetchImpl) {
        setState("disabled");
        return;
      }
      try {
        await fetchImpl(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ message: trimmed, version: __ENGINE_VERSION__ }),
        });
        setMessage("");
        setState("sent");
      } catch {
        setState("error");
      }
    },
    [endpoint, fetchImpl, message],
  );

  return (
    <>
      <button type="button" className="start-screen__btn" onClick={() => setState("open")}>
        {t("feedback.open")}
      </button>
      {state !== "idle" && (
        <Modal title={t("feedback.title")} onClose={() => setState("idle")}>
          {state === "sent" ? (
            <p>{t("feedback.sent")}</p>
          ) : state === "disabled" ? (
            <p>{t("feedback.disabled")}</p>
          ) : (
            <form className="feedback-form" onSubmit={submit}>
              <label className="modal__field">
                <span>{t("feedback.label")}</span>
                <textarea
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  rows={5}
                />
              </label>
              {state === "error" && <p className="save-panel__error">{t("feedback.error")}</p>}
              <div className="modal__actions">
                <button type="button" onClick={() => setState("idle")}>
                  {t("tutorial.close")}
                </button>
                <button type="submit" disabled={!message.trim()}>
                  {t("feedback.send")}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
