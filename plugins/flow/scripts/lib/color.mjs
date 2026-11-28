// Cores CSS em sRGB e as fórmulas de contraste, sem dependência (usado por contrast.mjs).
// WCAG 2.x: luminância relativa e razão de contraste (limiar 0,04045, sem arredondar).
// OKLCH → OKLab → LMS → XYZ (D65) → sRGB linear → sRGB pelas matrizes do conversions.js da CSS Color 4;
// color-mix() pela CSS Color 5 (interpolação com alpha pré-multiplicado).

/** Cor em sRGB codificado (0–1 por canal) com alpha (0–1). */
export const rgba = (r, g, b, a = 1) => ({ r, g, b, a });
export const clamp01 = (n) => Math.min(1, Math.max(0, n));
const NAMED = { transparent: rgba(0, 0, 0, 0), white: rgba(1, 1, 1), black: rgba(0, 0, 0) };

// ---------- conversões (CSS Color 4, conversions.js) ----------

const mul = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const OKLAB_TO_LMS = [
  [1, 0.3963377773761749, 0.2158037573099136],
  [1, -0.1055613458156586, -0.0638541728258133],
  [1, -0.0894841775298119, -1.2914855480194092],
];
const LMS_TO_XYZ = [
  [1.2268798758459243, -0.5578149944602171, 0.2813910456659647],
  [-0.0405757452148008, 1.112286803280317, -0.0717110580655164],
  [-0.0763729366746601, -0.4214933324022432, 1.5869240198367816],
];
const XYZ_TO_LIN_SRGB = [
  [12831 / 3959, -329 / 214, -1974 / 3959],
  [-851781 / 878810, 1648619 / 878810, 36519 / 878810],
  [705 / 12673, -2585 / 12673, 705 / 667],
];
const LIN_SRGB_TO_XYZ = [
  [506752 / 1228815, 87881 / 245763, 12673 / 70218],
  [87098 / 409605, 175762 / 245763, 12673 / 175545],
  [7918 / 409605, 87881 / 737289, 1001167 / 1053270],
];
const XYZ_TO_LMS = [
  [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
  [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
  [0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
];
const LMS_TO_OKLAB = [
  [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
  [1.9779985324311684, -2.42859224204858, 0.450593709617411],
  [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
];

/** sRGB codificado → linear (o mesmo limiar 0,04045 da WCAG 2.x). */
export const toLinear = (c) => {
  const s = Math.sign(c);
  const a = Math.abs(c);
  return a <= 0.04045 ? c / 12.92 : s * ((a + 0.055) / 1.055) ** 2.4;
};
const toGamma = (c) => {
  const s = Math.sign(c);
  const a = Math.abs(c);
  return a > 0.0031308 ? s * (1.055 * a ** (1 / 2.4) - 0.055) : 12.92 * c;
};

/** OKLab → sRGB codificado. Fora do gamut, corta por canal (o que os navegadores fazem na prática). */
export function oklabToRgb(l, a, b) {
  const lms = mul(OKLAB_TO_LMS, [l, a, b]).map((x) => x ** 3);
  const [r, g, bl] = mul(XYZ_TO_LIN_SRGB, mul(LMS_TO_XYZ, lms)).map((x) => toGamma(clamp01(x)));
  return { r, g, b: bl };
}

/** sRGB codificado → OKLab. */
export function rgbToOklab({ r, g, b }) {
  const lms = mul(XYZ_TO_LMS, mul(LIN_SRGB_TO_XYZ, [r, g, b].map(toLinear))).map(Math.cbrt);
  const [l, a, bb] = mul(LMS_TO_OKLAB, lms);
  return { l, a, b: bb };
}

function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const k = (n) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return { r: f(0), g: f(8), b: f(4) };
}

// ---------- leitura de cor ----------

/** Componente: número, porcentagem (relativa a `percentOf`) ou `none` (0). */
function component(raw, percentOf) {
  if (raw === "none") return 0;
  if (raw.endsWith("%")) return (Number.parseFloat(raw) / 100) * percentOf;
  const n = Number(raw);
  if (Number.isNaN(n)) throw new Error(`componente inválido: ${raw}`);
  return n;
}

function hue(raw) {
  if (raw === "none") return 0;
  const n = Number.parseFloat(raw);
  if (Number.isNaN(n)) throw new Error(`matiz inválido: ${raw}`);
  if (raw.endsWith("turn")) return n * 360;
  if (raw.endsWith("grad")) return n * 0.9;
  if (raw.endsWith("rad")) return (n * 180) / Math.PI;
  return n;
}

/** `a b c / d` ou `a, b, c, d` → canais e alpha. */
function splitArgs(inner) {
  const [main = "", alpha] = inner.split("/").map((s) => s.trim());
  const channels = main.split(/[\s,]+/).filter(Boolean);
  if (alpha === undefined && channels.length === 4) return { channels: channels.slice(0, 3), alpha: channels[3] };
  return { channels, alpha };
}

function parseHex(hex) {
  let h = hex.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) throw new Error(`hex inválido: ${hex}`);
  const byte = (i) => Number.parseInt(h.slice(i, i + 2), 16) / 255;
  return rgba(byte(0), byte(2), byte(4), h.length === 8 ? byte(6) : 1);
}

const FUNCTIONS = {
  rgb: (c) => ({ r: component(c[0], 255) / 255, g: component(c[1], 255) / 255, b: component(c[2], 255) / 255 }),
  hsl: (c) => hslToRgb(hue(c[0]), component(c[1], 100) / 100, component(c[2], 100) / 100),
  oklab: (c) => oklabToRgb(component(c[0], 1), component(c[1], 0.4), component(c[2], 0.4)),
  oklch: (c) => {
    const ch = component(c[1], 0.4);
    const h = (hue(c[2]) * Math.PI) / 180;
    return oklabToRgb(component(c[0], 1), ch * Math.cos(h), ch * Math.sin(h));
  },
};

/** Separa por `sep` no nível de cima: fora de parênteses, colchetes e aspas (`:is(a, b)`, `[x="a,b"]`). */
export function topLevelSplit(text, sep = ",") {
  const out = [];
  let depth = 0;
  let quote = null;
  let buf = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") {
        buf += ch + (text[++i] ?? "");
        continue;
      }
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (ch === sep && depth === 0 && !quote) {
      out.push(buf.trim());
      buf = "";
    } else buf += ch;
  }
  out.push(buf.trim());
  return out;
}

/** `color-mix(in <espaço>, A [p%], B [q%])` (CSS Color 5): srgb, srgb-linear ou oklab, alpha pré-multiplicado. */
function parseColorMix(inner, input) {
  const [space, ...colors] = topLevelSplit(inner);
  const m = /^in\s+(srgb-linear|srgb|oklab)$/.exec(space);
  if (!m || colors.length !== 2) throw new Error(`color-mix não suportado (use in oklab, srgb ou srgb-linear): ${input}`);
  const parts = colors.map((c) => {
    const pm = /^(.*?)\s+([\d.]+)%$|^([\d.]+)%\s+(.*)$/.exec(c);
    if (!pm) return { color: parseColor(c), p: undefined };
    return pm[1] !== undefined ? { color: parseColor(pm[1]), p: Number(pm[2]) / 100 } : { color: parseColor(pm[4]), p: Number(pm[3]) / 100 };
  });
  let [p1, p2] = parts.map((x) => x.p);
  if (p1 === undefined && p2 === undefined) p1 = p2 = 0.5;
  else if (p1 === undefined) p1 = 1 - p2;
  else if (p2 === undefined) p2 = 1 - p1;
  const sum = p1 + p2;
  if (sum <= 0) throw new Error(`color-mix com porcentagens somando 0: ${input}`);
  const alphaMult = sum < 1 ? sum : 1;
  [p1, p2] = [p1 / sum, p2 / sum];
  const to = {
    srgb: (c) => [c.r, c.g, c.b],
    "srgb-linear": (c) => [c.r, c.g, c.b].map(toLinear),
    oklab: (c) => Object.values(rgbToOklab(c)),
  }[m[1]];
  const from = {
    srgb: ([r, g, b]) => ({ r, g, b }),
    "srgb-linear": (v) => {
      const [r, g, b] = v.map((x) => toGamma(clamp01(x)));
      return { r, g, b };
    },
    oklab: ([l, a, b]) => oklabToRgb(l, a, b),
  }[m[1]];
  const [c1, c2] = parts.map((x) => x.color);
  const a = c1.a * p1 + c2.a * p2;
  if (a === 0) return rgba(0, 0, 0, 0);
  const v1 = to(c1);
  const v2 = to(c2);
  const mixed = v1.map((x, i) => (x * c1.a * p1 + v2[i] * c2.a * p2) / a);
  const out = from(mixed);
  return rgba(clamp01(out.r), clamp01(out.g), clamp01(out.b), clamp01(a * alphaMult));
}

/**
 * Converte uma cor CSS para sRGB codificado. Aceita hex, `rgb()`/`rgba()`, `hsl()`/`hsla()`, `oklab()`,
 * `oklch()`, `color-mix(in oklab|srgb|srgb-linear, …)` e `transparent`/`white`/`black`. Lança para o resto
 * (outros nomes de cor, `currentColor`, `var()` não resolvido): o par vira erro, nunca passa por omissão.
 */
export function parseColor(input) {
  const value = String(input).trim().toLowerCase();
  if (NAMED[value]) return { ...NAMED[value] };
  if (value.startsWith("#")) return parseHex(value);
  const match = /^([a-z-]+)\((.*)\)$/s.exec(value);
  if (match?.[1] === "color-mix") return parseColorMix(match[2], input);
  const fn = FUNCTIONS[match?.[1]?.replace(/a$/, "") ?? ""];
  if (!match || !fn) throw new Error(`cor não suportada: ${input}`);
  const { channels, alpha } = splitArgs(match[2]);
  if (channels.length !== 3) throw new Error(`cor não suportada: ${input}`);
  const c = fn(channels);
  return rgba(clamp01(c.r), clamp01(c.g), clamp01(c.b), alpha === undefined ? 1 : clamp01(component(alpha, 1)));
}

/** Compõe `top` (alpha dele vezes `opacity`) sobre `bottom`, em sRGB codificado, como o navegador. */
export function composite(top, bottom, opacity = 1) {
  const a = top.a * opacity;
  const outA = a + bottom.a * (1 - a);
  if (outA === 0) return rgba(0, 0, 0, 0);
  const mix = (t, b) => (t * a + b * bottom.a * (1 - a)) / outA;
  return rgba(mix(top.r, bottom.r), mix(top.g, bottom.g), mix(top.b, bottom.b), outA);
}

/** Luminância relativa da WCAG 2.x (ignora alpha: componha antes). */
export const luminance = ({ r, g, b }) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

/** Razão de contraste WCAG entre duas cores opacas (1 a 21), sem arredondar. */
export function contrastRatio(x, y) {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}
