/* Core math library for Code Calculator */

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

export const BASES = [
  { key: "dec", name: "Decimal", radix: 10, prefix: "" },
  { key: "bin", name: "Binary", radix: 2, prefix: "0b" },
  { key: "oct", name: "Octal", radix: 8, prefix: "0o" },
  { key: "hex", name: "Hexadecimal", radix: 16, prefix: "0x" },
];

export const BIT_WIDTHS = [4, 8, 16, 32, 64, 128];

const validateForBase = (clean, baseKey) => {
  if (clean.length === 0) return false;
  if (baseKey === "bin") return /^[01]+$/.test(clean);
  if (baseKey === "oct") return /^[0-7]+$/.test(clean);
  if (baseKey === "hex") return /^[0-9a-fA-F]+$/.test(clean);
  if (baseKey === "dec") return /^[0-9]+$/.test(clean) || /^[0-9]*\.?[0-9]+([eE][+-]?[0-9]+)?$/.test(clean);
  return false;
};

const bigIntToBase = (big, baseKey) => {
  const radix = baseKey === "bin" ? 2 : baseKey === "oct" ? 8 : baseKey === "hex" ? 16 : 10;
  return big.toString(radix).toUpperCase();
};

export const parseValue = (input, baseKey) => {
  const clean = input.trim().replace(/[_\s]/g, "").replace(/^0[bBoOxX]/, "");
  if (clean === "") return { error: "empty" };

  const negative = clean.startsWith("-");
  const body = negative ? clean.slice(1) : clean;

  if (!validateForBase(body, baseKey)) {
    return { error: `Invalid ${baseKey.toUpperCase()} value` };
  }

  if (baseKey === "dec" && (body.includes(".") || /[eE]/.test(body))) {
    const num = Number((negative ? "-" : "") + body);
    if (!Number.isFinite(num)) return { error: "Number out of range" };
    return { number: num, isFloat: true, negative };
  }

  try {
    const prefix = baseKey === "bin" ? "0b" : baseKey === "oct" ? "0o" : baseKey === "hex" ? "0x" : "";
    const big = BigInt(prefix + body) * (negative ? -1n : 1n);
    return { big, isFloat: false, negative };
  } catch (e) {
    return { error: "Parse failed" };
  }
};

export const convertValue = (parsed, outBase) => {
  if (!parsed || parsed.error) return "";
  if (parsed.isFloat) {
    const n = parsed.number;
    const intPart = Math.trunc(n);
    const frac = Math.abs(n - intPart);
    const radix = outBase === "bin" ? 2 : outBase === "oct" ? 8 : outBase === "hex" ? 16 : 10;
    if (outBase === "dec") return String(n);
    if (outBase === "hex") return intPart.toString(16).toUpperCase() + (frac ? "." + fracToBase(frac, 16, 12) : "");
    if (outBase === "oct") return intPart.toString(8) + (frac ? "." + fracToBase(frac, 8, 12) : "");
    if (outBase === "bin") return intPart.toString(2) + (frac ? "." + fracToBase(frac, 2, 20) : "");
    return String(n);
  }
  return bigIntToBase(parsed.big, outBase);
};

const fracToBase = (frac, radix, maxDigits) => {
  let out = "";
  let f = frac;
  for (let i = 0; i < maxDigits && f > 0; ++i) {
    f *= radix;
    const d = Math.floor(f);
    out += DIGITS[d];
    f -= d;
  }
  return out;
};

export const toScientific = (parsed) => {
  if (!parsed || parsed.error) return "";
  const n = parsed.isFloat ? parsed.number : Number(parsed.big);
  if (!Number.isFinite(n)) return "∞";
  return n.toExponential(6);
};

const ONES = ["zero","one","two","three","four","five","six","seven","eight","nine","ten",
  "eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", "thousand", "million", "billion", "trillion", "quadrillion"];

const intToWords = (n) => {
  if (n === 0) return "zero";
  if (n < 20) return ONES[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const r = n % 10;
    return TENS[t] + (r ? " " + ONES[r] : "");
  }
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const r = n % 100;
    return ONES[h] + " hundred" + (r ? " " + intToWords(r) : "");
  }
  let scaleIdx = 0;
  let tmp = n;
  const parts = [];
  while (tmp > 0 && scaleIdx < SCALES.length) {
    const chunk = tmp % 1000;
    if (chunk > 0) {
      parts.unshift(intToWords(chunk) + (SCALES[scaleIdx] ? " " + SCALES[scaleIdx] : ""));
    }
    tmp = Math.floor(tmp / 1000);
    scaleIdx += 1;
  }
  return parts.join(" ");
};

export const numberToWords = (parsed) => {
  if (!parsed || parsed.error) return "";
  if (!parsed.isFloat) {
    const n = Number(parsed.big);
    if (!Number.isFinite(n) || Math.abs(n) > 4.5e15) {
      return "approximately " + toScientific(parsed) + " (too large for exact words)";
    }
    const neg = parsed.big < 0n;
    const words = intToWords(Math.abs(n));
    return (neg ? "negative " : "") + words;
  }
  const n = parsed.number;
  const neg = n < 0;
  const abs = Math.abs(n);
  const intPart = Math.floor(abs);
  const fracStr = abs.toString().split(".")[1] || "";
  if (intPart > 4.5e15) {
    return "approximately " + toScientific(parsed);
  }
  let words = intToWords(intPart);
  if (fracStr.length > 0) {
    const fracWords = fracStr.split("").map((d) => ONES[Number(d)]).join(" ");
    words += " point " + fracWords;
  }
  return (neg ? "negative " : "") + words;
};

export const buildSteps = (input, inBase, outBase) => {
  const clean = input.trim().replace(/[_\s]/g, "").replace(/^0[bBoOxX]/, "");
  const parsed = parseValue(input, inBase);
  if (parsed.error) return [{ text: "Fix input first: " + parsed.error }];
  const steps = [];

  const inName = BASES.find((b) => b.key === inBase)?.name || inBase;
  const outName = BASES.find((b) => b.key === outBase)?.name || outBase;

  if (inBase === outBase) {
    steps.push({ text: `Input already in ${inName}. Nothing to convert.` });
    return steps;
  }

  if (parsed.isFloat) {
    steps.push({ text: `Float value in ${inName}: ${clean}` });
    steps.push({ text: `Integer part = ${Math.trunc(parsed.number)}, fractional part = ${Math.abs(parsed.number - Math.trunc(parsed.number))}` });
    steps.push({ text: `Convert integer part by repeated division, fractional part by repeated multiplication.` });
    steps.push({ text: `Result in ${outName}: ${convertValue(parsed, outBase)}` });
    return steps;
  }

  const big = parsed.big;
  const radixIn = inBase === "bin" ? 2 : inBase === "oct" ? 8 : inBase === "hex" ? 16 : 10;
  const radixOut = outBase === "bin" ? 2 : outBase === "oct" ? 8 : outBase === "hex" ? 16 : 10;
  const neg = big < 0n;
  const abs = neg ? -big : big;

  if (inBase !== "dec") {
    const digits = bigIntToBase(abs, inBase);
    steps.push({ text: `Step 1: Expand digits in ${inName}.` });
    const terms = [];
    for (let i = 0; i < digits.length; ++i) {
      const d = parseInt(digits[i], radixIn);
      const exp = digits.length - 1 - i;
      terms.push(`${d} × ${radixIn}^${exp}`);
    }
    steps.push({ text: `Decimal = ${terms.join(" + ")}` });
    steps.push({ text: `Decimal = ${bigIntToBase(big, "dec")}` });
  } else {
    steps.push({ text: `Step 1: Decimal value is ${bigIntToBase(big, "dec")}` });
  }

  if (outBase !== "dec") {
    steps.push({ text: `Step ${steps.length + 1}: Divide by ${radixOut} repeatedly, collect remainders.` });
    let n = abs;
    let lines = [];
    let guard = 0;
    while (n > 0n && guard < 128) {
      const q = n / BigInt(radixOut);
      const r = n % BigInt(radixOut);
      lines.push(`${n} ÷ ${radixOut} = ${q} remainder ${r}`);
      n = q;
      guard += 1;
    }
    steps.push({ text: lines.join("; ") || "0" });
    steps.push({ text: `Read remainders bottom-up → ${bigIntToBase(abs, outBase)}${neg ? " (negative)" : ""}` });
  }

  steps.push({ text: `Answer: ${bigIntToBase(big, outBase)}` });
  return steps;
};

export const getIntRanges = (bits) => {
  const b = BigInt(bits);
  const signedMin = -(1n << (b - 1n));
  const signedMax = (1n << (b - 1n)) - 1n;
  const unsignedMax = (1n << b) - 1n;
  return {
    signedMin: signedMin.toString(),
    signedMax: signedMax.toString(),
    unsignedMax: unsignedMax.toString(),
  };
};

export const getFloatInfo = (bits) => {
  // Standard IEEE-754 names/ranges for common widths
  if (bits === 16) return { name: "binary16 (half)", range: "±6.1e-5 … ±65504", precision: "~3.3 decimal digits" };
  if (bits === 32) return { name: "binary32 (single)", range: "±1.4e-45 … ±3.4e38", precision: "~7.2 decimal digits" };
  if (bits === 64) return { name: "binary64 (double)", range: "±4.9e-324 … ±1.8e308", precision: "~15.9 decimal digits" };
  if (bits === 128) return { name: "binary128 (quad)", range: "±3.4e-4932 … ±1.2e4932", precision: "~34.0 decimal digits" };
  // Non-standard widths: simple model (1 sign, 8 exponent, rest mantissa)
  const expBits = bits <= 8 ? Math.max(2, bits - 2) : 8;
  const mantBits = bits - 1 - expBits;
  if (mantBits < 1) return { name: "N/A", range: "N/A", precision: "N/A" };
  const maxExp = Math.pow(2, expBits - 1) - 1;
  const maxVal = Math.pow(2, maxExp) * (2 - Math.pow(2, -mantBits));
  return {
    name: `${bits}-bit custom`,
    range: `≈ ±${maxVal.toExponential(2)}`,
    precision: `~${Math.floor(mantBits * Math.log10(2))} decimal digits`,
  };
};

/* ---------- Safe mathematical expression evaluator ---------- */
/* Supports: + - * / ^ unary +/-, parentheses, postfix %, constants pi/e,
 * functions sin cos tan asin acos atan sqrt log ln abs, scientific notation. */

const normalize = (expr) => expr
  .replace(/×/g, "*")
  .replace(/÷/g, "/")
  .replace(/π/g, "pi")
  .replace(/√/g, "sqrt")
  .replace(/−/g, "-")
  .replace(/\s+/g, "");

export const evaluateExpression = (rawExpr, angleMode = "DEG") => {
  const src = normalize(rawExpr);
  if (src.length === 0) return { error: "Empty expression" };

  let pos = 0;
  const toRad = (v) => (angleMode === "DEG" ? (v * Math.PI) / 180 : v);
  const fromRad = (v) => (angleMode === "DEG" ? (v * 180) / Math.PI : v);

  const peek = () => src[pos];

  const parseNumber = () => {
    const m = src.slice(pos).match(/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/);
    if (!m) throw new Error("Unexpected token at " + pos);
    pos += m[0].length;
    return parseFloat(m[0]);
  };

  const parseIdent = () => {
    const m = src.slice(pos).match(/^[a-zA-Z]+/);
    if (!m) throw new Error("Expected identifier at " + pos);
    pos += m[0].length;
    return m[0];
  };

  const expect = (ch) => {
    if (src[pos] !== ch) throw new Error(`Expected '${ch}' at ${pos}`);
    pos += 1;
  };

  const parsePrimary = () => {
    const ch = peek();
    if (ch === "(") {
      pos += 1;
      const v = parseExpr();
      expect(")");
      return v;
    }
    if (ch === "." || (ch >= "0" && ch <= "9")) return parseNumber();

    if (ch >= "a" && ch <= "z") {
      const id = parseIdent();
      const constants = { pi: Math.PI, e: Math.E };
      if (id in constants) return constants[id];
      const fnMap = {
        sin: (x) => Math.sin(toRad(x)),
        cos: (x) => Math.cos(toRad(x)),
        tan: (x) => Math.tan(toRad(x)),
        asin: (x) => fromRad(Math.asin(x)),
        acos: (x) => fromRad(Math.acos(x)),
        atan: (x) => fromRad(Math.atan(x)),
        sqrt: Math.sqrt,
        log: Math.log10,
        ln: Math.log,
        abs: Math.abs,
      };
      if (id in fnMap) {
        expect("(");
        const arg = parseExpr();
        expect(")");
        return fnMap[id](arg);
      }
      throw new Error("Unknown symbol: " + id);
    }
    throw new Error("Unexpected token: " + ch);
  };

  const parsePostfix = () => {
    let v = parsePrimary();
    while (peek() === "%") {
      pos += 1;
      v = v / 100;
    }
    return v;
  };

  const parseUnary = () => {
    if (peek() === "+") { pos += 1; return parseUnary(); }
    if (peek() === "-") { pos += 1; return -parseUnary(); }
    return parsePostfix();
  };

  const parsePower = () => {
    const base = parseUnary();
    if (peek() === "^") {
      pos += 1;
      const exp = parsePower(); // right-assoc
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseTerm = () => {
    let v = parsePower();
    while (peek() === "*" || peek() === "/") {
      const op = peek();
      pos += 1;
      const rhs = parsePower();
      v = op === "*" ? v * rhs : v / rhs;
    }
    return v;
  };

  const parseExpr = () => {
    let v = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = peek();
      pos += 1;
      const rhs = parseTerm();
      v = op === "+" ? v + rhs : v - rhs;
    }
    return v;
  };

  try {
    const value = parseExpr();
    if (pos !== src.length) throw new Error("Unexpected token at " + pos);
    if (!Number.isFinite(value)) return { error: "Result is not finite" };
    return { value };
  } catch (e) {
    return { error: e.message };
  }
};
