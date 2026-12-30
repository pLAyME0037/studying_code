// React Code Calculator
// Features: number base conversion, bit-width calculations, scientific math

import React, { useEffect, useRef, useState } from "react";
import "./App.css";
import {
  BASES,
  BIT_WIDTHS,
  parseValue,
  convertValue,
  toScientific,
  buildSteps,
  getIntRanges,
  getFloatInfo,
  evaluateExpression,
} from "./lib/math";

const OUTPUT_BASES = [...BASES, { key: "sci", name: "Scientific" }];
const BASE_LABELS = {
  dec: "DEC",
  bin: "BIN",
  oct: "OCT",
  hex: "HEX",
  sci: "SCI",
};

const SCI_FUNCS = [
  { label: "sin", token: "sin(", title: "sine" },
  { label: "cos", token: "cos(", title: "cosine" },
  { label: "tan", token: "tan(", title: "tangent" },
  { label: "ln", token: "ln(", title: "natural log" },
  { label: "log", token: "log(", title: "log base 10" },
  { label: "√", token: "sqrt(", title: "square root" },
  { label: "xʸ", token: "^", title: "power" },
  { label: "π", token: "pi", title: "pi" },
  { label: "e", token: "e", title: "Euler's number" },
  { label: "abs", token: "abs(", title: "absolute value" },
];

const CopyIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const convertForOutput = (parsed, baseKey) => {
  if (!parsed || parsed.error) return "";
  if (baseKey === "sci") return toScientific(parsed);
  return convertValue(parsed, baseKey);
};

const CodeCalculator = () => {
  // Number base conversion state
  const [inputValue, setInputValue] = useState("255");
  const [inputBase, setInputBase] = useState("dec");
  const [targetBase, setTargetBase] = useState("hex");
  const [bitWidth, setBitWidth] = useState(32);

  // Scientific calculator state
  const [sciExpr, setSciExpr] = useState("");
  const [sciResult, setSciResult] = useState("");
  const [sciError, setSciError] = useState("");
  const [angleMode, setAngleMode] = useState("DEG");

  // History
  const [history, setHistory] = useState([]);
  const historyId = useRef(0);

  // Copy feedback
  const [copiedKey, setCopiedKey] = useState("");
  const copyTimer = useRef(null);

  useEffect(() => () => {
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
  }, []);

  const parsed = parseValue(inputValue, inputBase);
  const hasError = Boolean(parsed.error);
  const converted = convertForOutput(parsed, targetBase);
  const ranges = getIntRanges(bitWidth);
  const allBases = hasError
    ? []
    : OUTPUT_BASES.map((b) => ({
        key: b.key,
        name: b.name,
        label: BASE_LABELS[b.key],
        value: convertForOutput(parsed, b.key),
      }));
  const conversionSteps = inputValue.trim() && !hasError
    ? buildSteps(inputValue, inputBase, targetBase)
    : [];

  const copyText = async (text, key) => {
    if (!text) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        area.remove();
      }
      setCopiedKey(key);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? "" : current));
      }, 1400);
    } catch (err) {
      setCopiedKey("");
    }
  };

  const changeInputBase = (nextBase) => {
    if (nextBase === inputBase) return;
    if (!hasError && !parsed.isFloat) {
      setInputValue(convertValue(parsed, nextBase));
    }
    setInputBase(nextBase);
    setTargetBase(nextBase === "dec" ? "hex" : "dec");
  };

  const clearConversion = () => setInputValue("");

  const updateExpr = (next) => {
    setSciExpr(next);
    setSciError("");
    setSciResult("");
  };

  const appendSci = (token) => updateExpr(sciExpr + token);
  const deleteSci = () => updateExpr(sciExpr.slice(0, -1));

  const clearSci = () => {
    setSciExpr("");
    setSciResult("");
    setSciError("");
  };

  const calculateSci = () => {
    const expr = sciExpr.trim();
    if (expr.length === 0) return;
    const outcome = evaluateExpression(expr, angleMode);
    if (outcome.error) {
      setSciError(outcome.error);
      setSciResult("");
      return;
    }
    const resultText = String(outcome.value);
    setSciResult(resultText);
    setSciError("");
    historyId.current += 1;
    setHistory((prev) => [
      { id: historyId.current, expression: expr, result: resultText },
      ...prev,
    ].slice(0, 30));
  };

  const onExprKeyDown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      calculateSci();
    } else if (e.key === "Escape") {
      e.preventDefault();
      clearSci();
    }
  };

  const clearHistory = () => setHistory([]);

  const calcBtn = (label, onClick, cls = "", ariaLabel = "") => (
    <button
      key={label}
      type="button"
      className={`key ${cls}`}
      onClick={onClick}
      aria-label={ariaLabel || label}
    >
      {label}
    </button>
  );

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">{"</>"}</div>
          <div>
            <h1>Code Calculator</h1>
            <p>Base conversion, bit ranges, and scientific math for developers</p>
          </div>
        </div>
        <div className="header-badges" aria-hidden="true">
          <span>Hex</span>
          <span>Binary</span>
          <span>Decimal</span>
          <span>Scientific</span>
        </div>
      </header>

      <main className="app-main">
        {/* Number Base Converter */}
        <section className="panel converter-panel" aria-labelledby="converter-title">
          <div className="panel-head">
            <div>
              <h2 id="converter-title">Base Converter</h2>
              <p className="panel-sub">Type a value, switch base tabs, copy any representation.</p>
            </div>
            <span className={hasError ? "status-pill status-error" : "status-pill"}>
              {hasError ? "Invalid" : "Live"}
            </span>
          </div>

          <div className="segmented" role="group" aria-label="Input base">
            {BASES.map((b) => (
              <button
                key={b.key}
                type="button"
                className={inputBase === b.key ? "seg-btn active" : "seg-btn"}
                onClick={() => changeInputBase(b.key)}
                aria-pressed={inputBase === b.key}
              >
                {BASE_LABELS[b.key]}
              </button>
            ))}
          </div>

          <div className={hasError ? "input-wrap has-error" : "input-wrap"}>
            <span className="input-tag">{BASE_LABELS[inputBase]}</span>
            <input
              id="base-input-value"
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Enter a number"
              spellCheck={false}
              autoComplete="off"
              aria-label={`Input value in ${inputBase}`}
              aria-invalid={hasError}
            />
            {inputValue && (
              <button
                type="button"
                className="icon-btn"
                onClick={clearConversion}
                aria-label="Clear input"
                title="Clear input"
              >
                ×
              </button>
            )}
          </div>

          {hasError ? (
            <p className="inline-error" role="alert">
              Invalid {BASE_LABELS[inputBase]} value. Check the digits for this base.
            </p>
          ) : (
            <p className="inline-hint">
              {parsed.isFloat
                ? "Float values convert integer and fractional parts."
                : "Bit width applies to range calculations below."}
            </p>
          )}

          <div className="control-row">
            <span className="control-label">Bit width</span>
            <div className="chips" role="group" aria-label="Bit width">
              {BIT_WIDTHS.map((w) => (
                <button
                  key={w}
                  type="button"
                  className={bitWidth === w ? "chip active" : "chip"}
                  onClick={() => setBitWidth(w)}
                  aria-pressed={bitWidth === w}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>

          <div className="range-grid">
            <div className="range-card">
              <span className="range-label">Signed min</span>
              <code>{ranges.signedMin}</code>
            </div>
            <div className="range-card">
              <span className="range-label">Signed max</span>
              <code>{ranges.signedMax}</code>
            </div>
            <div className="range-card range-wide">
              <span className="range-label">Unsigned max</span>
              <code>{ranges.unsignedMax}</code>
            </div>
          </div>

          <div className="results-block">
            <div className="block-head">
              <h3>All representations</h3>
              <span className="block-meta">{inputBase.toUpperCase()} input</span>
            </div>
            {hasError ? (
              <div className="empty-state">Fix the input value to see conversions.</div>
            ) : (
              <div className="results-grid">
                {allBases.map((item) => {
                  const key = `res-${item.key}`;
                  const isCopied = copiedKey === key;
                  return (
                    <div key={item.key} className="result-card">
                      <div className="result-top">
                        <span className="result-label">{item.name}</span>
                        <button
                          type="button"
                          className={isCopied ? "copy-btn copied" : "copy-btn"}
                          onClick={() => copyText(item.value, key)}
                          aria-label={`Copy ${item.name} value`}
                          title={`Copy ${item.name}`}
                        >
                          {isCopied ? <CheckIcon /> : <CopyIcon />}
                          <span>{isCopied ? "Copied" : "Copy"}</span>
                        </button>
                      </div>
                      <code className="result-value">{item.value}</code>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Scientific Calculator */}
        <section className="panel scientific-panel" aria-labelledby="scientific-title">
          <div className="panel-head">
            <div>
              <h2 id="scientific-title">Scientific Calculator</h2>
              <p className="panel-sub">Safe expression parser. Press Enter to evaluate, Esc to clear.</p>
            </div>
            <div className="angle-toggle" role="group" aria-label="Angle mode">
              <button
                type="button"
                className={angleMode === "DEG" ? "seg-btn active" : "seg-btn"}
                onClick={() => setAngleMode("DEG")}
                aria-pressed={angleMode === "DEG"}
              >
                DEG
              </button>
              <button
                type="button"
                className={angleMode === "RAD" ? "seg-btn active" : "seg-btn"}
                onClick={() => setAngleMode("RAD")}
                aria-pressed={angleMode === "RAD"}
              >
                RAD
              </button>
            </div>
          </div>

          <div className="calc-display">
            <label className="display-label" htmlFor="sci-expression">Expression</label>
            <input
              id="sci-expression"
              className="expr-input"
              type="text"
              value={sciExpr}
              onChange={(e) => updateExpr(e.target.value)}
              onKeyDown={onExprKeyDown}
              placeholder="e.g. sin(30) + 2^3"
              spellCheck={false}
              autoComplete="off"
            />
            <div className="result-line" aria-live="polite">
              <span className="display-label">Result</span>
              <div className="result-line-right">
                <output className={sciError ? "calc-output error" : "calc-output"}>
                  {sciError || sciResult || "0"}
                </output>
                {sciResult && !sciError && (
                  <button
                    type="button"
                    className={copiedKey === "sci-result" ? "copy-btn copied" : "copy-btn"}
                    onClick={() => copyText(sciResult, "sci-result")}
                    aria-label="Copy result"
                    title="Copy result"
                  >
                    {copiedKey === "sci-result" ? <CheckIcon /> : <CopyIcon />}
                    <span>{copiedKey === "sci-result" ? "Copied" : "Copy"}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="func-grid" aria-label="Scientific functions">
            {SCI_FUNCS.map((f) => (
              <button
                key={f.label}
                type="button"
                className="key key-func"
                onClick={() => appendSci(f.token)}
                title={f.title}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="keypad">
            {calcBtn("AC", clearSci, "key-danger key-span-2")}
            {calcBtn("←", deleteSci, "key-muted", "Backspace")}
            {calcBtn("÷", () => appendSci("/"), "key-op")}
            {calcBtn("7", () => appendSci("7"))}
            {calcBtn("8", () => appendSci("8"))}
            {calcBtn("9", () => appendSci("9"))}
            {calcBtn("×", () => appendSci("*"), "key-op")}
            {calcBtn("4", () => appendSci("4"))}
            {calcBtn("5", () => appendSci("5"))}
            {calcBtn("6", () => appendSci("6"))}
            {calcBtn("−", () => appendSci("-"), "key-op")}
            {calcBtn("1", () => appendSci("1"))}
            {calcBtn("2", () => appendSci("2"))}
            {calcBtn("3", () => appendSci("3"))}
            {calcBtn("+", () => appendSci("+"), "key-op")}
            {calcBtn("(", () => appendSci("("), "key-muted")}
            {calcBtn("0", () => appendSci("0"))}
            {calcBtn(".", () => appendSci("."))}
            {calcBtn(")", () => appendSci(")"), "key-muted")}
            {calcBtn("=", calculateSci, "key-equals key-span-all", "Evaluate expression")}
          </div>
        </section>

        {/* Step-by-step + History */}
        <section className="panel steps-panel" aria-labelledby="steps-title">
          <div className="panel-head">
            <div>
              <h2 id="steps-title">Step-by-Step</h2>
              <p className="panel-sub">Conversion walkthrough and recent calculations.</p>
            </div>
            <label className="target-select">
              <span>Steps to</span>
              <select
                value={targetBase}
                onChange={(e) => setTargetBase(e.target.value)}
                aria-label="Conversion target base for steps"
              >
                {BASES.map((b) => (
                  <option key={b.key} value={b.key}>{b.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="steps-columns">
            <div className="steps-column">
              <h3>Conversion steps</h3>
              {hasError && (
                <p className="muted">Enter a valid value to generate steps.</p>
              )}
              {!hasError && conversionSteps.length === 0 && (
                <p className="muted">Enter a value to see the conversion steps.</p>
              )}
              {!hasError && conversionSteps.length > 0 && (
                <ol className="step-list">
                  {conversionSteps.map((step, i) => (
                    <li key={i}>{step.text}</li>
                  ))}
                </ol>
              )}
            </div>

            <div className="steps-column">
              <div className="column-head">
                <h3>History</h3>
                {history.length > 0 && (
                  <button type="button" className="text-btn" onClick={clearHistory}>
                    Clear
                  </button>
                )}
              </div>
              {history.length === 0 ? (
                <p className="muted">Evaluated expressions appear here. Click one to reuse it.</p>
              ) : (
                <ul className="history-list">
                  {history.map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        className="history-item"
                        onClick={() => {
                          setSciExpr(entry.expression);
                          setSciError("");
                          setSciResult("");
                          document.getElementById("sci-expression")?.focus();
                        }}
                        title="Load expression"
                      >
                        <span className="history-expr">{entry.expression}</span>
                        <span className="history-result">= {entry.result}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        {/* Bit Width Calculations */}
        <section className="panel bits-panel" aria-labelledby="bits-title">
          <div className="panel-head">
            <div>
              <h2 id="bits-title">Bit Width Reference</h2>
              <p className="panel-sub">Integer limits and IEEE-754 float info from 4 to 128 bits.</p>
            </div>
          </div>
          <div className="bit-grid">
            {BIT_WIDTHS.map((w) => {
              const r = getIntRanges(w);
              const f = getFloatInfo(w);
              return (
                <button
                  key={w}
                  type="button"
                  className={bitWidth === w ? "bit-card active" : "bit-card"}
                  onClick={() => setBitWidth(w)}
                  aria-pressed={bitWidth === w}
                  title={`Use ${w}-bit width in converter`}
                >
                  <span className="bit-card-head">
                    <strong>{w}-bit</strong>
                    {bitWidth === w && <span className="bit-active-tag">Active</span>}
                  </span>
                  <span className="bit-row">
                    <span className="bit-label">Signed</span>
                    <code>{r.signedMin} … {r.signedMax}</code>
                  </span>
                  <span className="bit-row">
                    <span className="bit-label">Unsigned</span>
                    <code>0 … {r.unsignedMax}</code>
                  </span>
                  <span className="bit-row">
                    <span className="bit-label">Float</span>
                    <code>{f.name}</code>
                  </span>
                  <span className="bit-row">
                    <span className="bit-label">Range</span>
                    <code>{f.range}</code>
                  </span>
                  <span className="bit-row">
                    <span className="bit-label">Precision</span>
                    <code>{f.precision}</code>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="app-footer">
        <span>Code Calculator</span>
        <span>Exact integer math · Responsive layout · Keyboard friendly</span>
      </footer>
    </div>
  );
};

export default CodeCalculator;
