import { Check, Minus, Plus, RotateCcw, Settings2, X } from "lucide-react";
import { Dialog, Popover, Slider } from "radix-ui";
import { useEffect, useState } from "react";

import { t } from "../../i18n/runtime.js";
import { IconButton } from "./common";

const storageKey = "musecanto.typography";
const defaults = {
  size: 19,
  width: 36,
  spacing: 1.95,
  tone: "auto",
  font: "serif",
};
const fields = [
  { key: "size", min: 15, max: 30, step: 1, unit: " px" },
  { key: "width", min: 26, max: 55, step: 1, unit: " em" },
  { key: "spacing", min: 1.4, max: 2.6, step: 0.05, unit: "" },
];
function loadPreferences() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (!stored) return defaults;
    const prefs = { ...defaults };
    for (const { key, min, max } of fields) {
      if (
        Number.isFinite(stored[key]) &&
        stored[key] >= min &&
        stored[key] <= max
      )
        prefs[key] = stored[key];
    }
    if (["auto", "parchment", "night"].includes(stored.tone))
      prefs.tone = stored.tone;
    if (stored.font === "sans") prefs.font = "sans";
    return prefs;
  } catch {
    return defaults;
  }
}
export function useReaderPreferences() {
  const [prefs, setPrefs] = useState(loadPreferences);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch {
      /* Continue reading when storage is unavailable. */
    }
  }, [prefs]);
  function change(patch) {
    setPrefs((previous) => ({ ...previous, ...patch }));
  }
  return { prefs, change };
}

export function createReaderDisplay(read, write) {
  let queue = Promise.resolve();
  let saved = {};
  let unsaved = {};
  let saveError = null;
  function enqueue(work) {
    const job = queue.then(work);
    queue = job.catch(() => {});
    return job;
  }
  return {
    read: () => enqueue(async () => {
      try {
        saved = await read();
      } catch {
        // Keep the reader usable while the account's preferences are unavailable.
      }
      return { prefs: { ...saved, ...unsaved }, saveError };
    }),
    write: (patch) => enqueue(async () => {
      unsaved = { ...unsaved, ...patch };
      if (!Object.keys(unsaved).length) return;
      try {
        saved = await write(unsaved);
        unsaved = {};
        saveError = null;
      } catch (error) {
        saveError = error;
        throw error;
      }
    }),
  };
}
export function ReaderTitle({ title, chapter, mode, theme }) {
  return (
    <div className="reading-titleSpace">
      {mode !== "hidden" && (
        <Popover.Root>
          <Popover.Trigger
            className="reading-titleButton"
            aria-label={t("Show full title and chapter")}
          >
            <strong>{mode === "chapter" ? chapter : title}</strong>
            {mode === "both" && chapter && chapter !== title && (
              <small>{chapter}</small>
            )}
          </Popover.Trigger>
          <Popover.Content
            className="reading-fullTitle"
            data-theme={theme}
            sideOffset={10}
            aria-label={t("Show full title and chapter")}
          >
            <h2>{title}</h2>
            {chapter && chapter !== title && <p>{chapter}</p>}
          </Popover.Content>
        </Popover.Root>
      )}
    </div>
  );
}
export function ReadingSettings({ prefs, change }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <IconButton label={t("Reading preferences")}>
          <Settings2 />
        </IconButton>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="reading-overlay" />
        <Dialog.Content
          className="reading-preferences"
          data-theme={prefs.tone}
          aria-describedby={undefined}
        >
          <div className="reading-heading">
            <Dialog.Title className="reading-name">
              {t("Reading preferences")}
            </Dialog.Title>
            <Dialog.Close aria-label={t("Close")} className="reading-dismiss">
              <X />
            </Dialog.Close>
          </div>
          <div className="reading-section">
            <span>{t("Theme")}</span>
            <div
              className="reading-swatches"
              role="group"
              aria-label={t("Theme")}
            >
              {[
                ["auto", t("System")],
                ["parchment", t("Parchment")],
                ["night", t("Night")],
              ].map(([theme, label]) => (
                <button
                  key={theme}
                  type="button"
                  aria-label={label}
                  aria-pressed={prefs.tone === theme}
                  onClick={() => change({ tone: theme })}
                >
                  <span data-tone={theme} aria-hidden="true">
                    Aa{prefs.tone === theme && <Check />}
                  </span>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="reading-section">
            <div className="reading-fontRow">
              <span>{t("Typeface")}</span>
              <div
                className="reading-choices"
                role="group"
                aria-label={t("Typeface")}
              >
                {[
                  ["serif", t("Serif")],
                  ["sans", t("Sans serif")],
                ].map(([font, label]) => (
                  <button
                    key={font}
                    type="button"
                    data-font={font}
                    aria-pressed={prefs.font === font}
                    onClick={() => change({ font })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {fields.map(({ key, min, max, step, unit }) => {
              const value = prefs[key];
              const label = {
                size: t("Font size"),
                width: t("Column width"),
                spacing: t("Line height"),
              }[key];
              function adjust(next) {
                change({
                  [key]: Math.min(max, Math.max(min, Number(next.toFixed(2)))),
                });
              }
              return (
                <div key={key} className="reading-control">
                  <span id={"reading-pref-" + key}>{label}</span>
                  <button
                    type="button"
                    aria-label={t("Decrease") + " · " + label}
                    onClick={() => adjust(value - step)}
                    disabled={value <= min}
                  >
                    <Minus />
                  </button>
                  <Slider.Root
                    className="reading-slider"
                    min={min}
                    max={max}
                    step={step}
                    value={[value]}
                    onValueChange={([n]) => adjust(n)}
                  >
                    <Slider.Track data-slot="slider-track">
                      <Slider.Range data-slot="slider-range" />
                    </Slider.Track>
                    <Slider.Thumb
                      data-slot="slider-thumb"
                      aria-labelledby={"reading-pref-" + key}
                    />
                  </Slider.Root>
                  <button
                    type="button"
                    aria-label={t("Increase") + " · " + label}
                    onClick={() => adjust(value + step)}
                    disabled={value >= max}
                  >
                    <Plus />
                  </button>
                  <span className="reading-amount">
                    {key === "spacing" ? value.toFixed(2) : value}
                    {unit}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="reading-section">
            <span>{t("Header")}</span>
            <div
              className="reading-choices"
              role="group"
              aria-label={t("Header")}
            >
              {[
                ["both", t("Book & chapter")],
                ["chapter", t("Chapter")],
                ["hidden", t("Hidden")],
              ].map(([header, label]) => (
                <button
                  key={header}
                  type="button"
                  aria-pressed={prefs.header === header}
                  onClick={() => change({ header })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="reading-actions">
            <button
              type="button"
              className="reading-reset"
              onClick={() => change({ ...defaults, header: "both" })}
            >
              <RotateCcw />
              {t("Reset defaults")}
            </button>
            <Dialog.Close className="reading-done">{t("Done")}</Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
