/**
 * Content Editor — Phase 6.1 dev tool
 *
 * Accessible only in dev mode (behind import.meta.env.DEV gate).
 * Paste a content JSON definition, get live Effect Schema validation.
 * Code-split via lazy import in the route; has no prod bundle impact.
 */

import { useCallback, useState } from "react";

import {
  type ContentLoadError,
  type ContentSchemaType,
  formatJson,
  parseContentJson,
  SCHEMA_LABELS,
  SCHEMA_TYPES,
} from "../content/validate";
import { t } from "../i18n";

interface ContentEditorProps {
  /** Optional: inject validated content ephemerally into the session. */
  readonly onInject?: (schemaType: ContentSchemaType, value: unknown) => void;
}

interface ValidationResult {
  readonly ok: boolean;
  readonly errors: ContentLoadError[];
  readonly parseError?: string | undefined;
}

export function ContentEditor({ onInject }: ContentEditorProps) {
  const [schemaType, setSchemaType] = useState<ContentSchemaType>("building");
  const [jsonText, setJsonText] = useState("");
  const [result, setResult] = useState<ValidationResult | null>(null);

  const handleValidate = useCallback(() => {
    if (!jsonText.trim()) {
      setResult(null);
      return;
    }
    const res = parseContentJson(schemaType, jsonText);
    if (res.ok) {
      setResult({ ok: true, errors: [] });
    } else {
      setResult({ ok: false, errors: res.errors, parseError: res.parseError });
    }
  }, [schemaType, jsonText]);

  const handleFormat = useCallback(() => {
    const formatted = formatJson(jsonText);
    setJsonText(formatted);
  }, [jsonText]);

  const handleTryInGame = useCallback(() => {
    if (!onInject) return;
    const res = parseContentJson(schemaType, jsonText);
    if (res.ok) {
      onInject(schemaType, res.value);
    }
  }, [onInject, schemaType, jsonText]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      // Ctrl+Enter → validate
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        handleValidate();
      }
    },
    [handleValidate],
  );

  return (
    <div className="content-editor" role="main" aria-label={t("dev.validator.title")}>
      <header className="content-editor__head">
        <h1>{t("dev.validator.title")}</h1>
        <p className="content-editor__hint">
          {t("dev.validator.selectSchema")}
        </p>
      </header>

      <div className="content-editor__controls">
        <label htmlFor="content-editor-schema" className="content-editor__label">
          {t("dev.validator.selectSchema")}
        </label>
        <select
          id="content-editor-schema"
          className="content-editor__select"
          value={schemaType}
          onChange={(event) => {
            setSchemaType(event.target.value as ContentSchemaType);
            setResult(null);
          }}
        >
          {SCHEMA_TYPES.map((type) => (
            <option key={type} value={type}>
              {SCHEMA_LABELS[type]}
            </option>
          ))}
        </select>
      </div>

      <div className="content-editor__body">
        <div className="content-editor__input-pane">
          <label htmlFor="content-editor-json" className="content-editor__label">
            JSON
          </label>
          <textarea
            id="content-editor-json"
            className="content-editor__textarea"
            value={jsonText}
            onChange={(event) => setJsonText(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("dev.validator.paste")}
            spellCheck={false}
            aria-label={t("dev.validator.paste")}
            rows={20}
          />
          <div className="content-editor__textarea-actions">
            <button
              type="button"
              className="content-editor__btn"
              onClick={handleFormat}
              disabled={!jsonText.trim()}
            >
              {t("dev.validator.format")}
            </button>
            <button
              type="button"
              className="content-editor__btn content-editor__btn--primary"
              onClick={handleValidate}
              disabled={!jsonText.trim()}
            >
              {t("dev.validator.validate")}
            </button>
            {onInject && (
              <button
                type="button"
                className="content-editor__btn"
                onClick={handleTryInGame}
                disabled={!result?.ok}
                title={t("dev.validator.tryInGame")}
              >
                {t("dev.validator.tryInGame")}
              </button>
            )}
          </div>
        </div>

        <div
          className="content-editor__result-pane"
          role="status"
          aria-live="polite"
          aria-label={t("dev.validator.errors")}
        >
          {result === null && (
            <p className="content-editor__idle">
              {t("dev.validator.paste")}
            </p>
          )}
          {result?.ok && (
            <div className="content-editor__valid">
              <span className="content-editor__valid-icon" aria-hidden="true">✓</span>
              <strong>{t("dev.validator.valid")}</strong>
            </div>
          )}
          {result && !result.ok && (
            <div className="content-editor__errors">
              <strong>{t("dev.validator.invalid")}</strong>
              {result.parseError && (
                <p className="content-editor__parse-error">
                  <span className="content-editor__error-label" aria-hidden="true">⚠</span>
                  JSON parse error: {result.parseError}
                </p>
              )}
              {result.errors.length > 0 && (
                <ul className="content-editor__error-list" aria-label={t("dev.validator.errors")}>
                  {result.errors.map((error, i) => (
                     
                    <li key={i} className="content-editor__error-item">
                      <code className="content-editor__error-path">{error.path}</code>
                      <span className="content-editor__error-msg">{error.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
