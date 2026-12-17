// Core SEB config-key logic in JavaScript (CK/PLND/PSWD).
// Flat plist parsing; no PKHS/PHSK/SEK/BEK/ABEK/ASK support.
// See README > Credits for the origin of this approach.
import { parseSebPlistXml } from "./plist.js";

const GZIP_MAGIC_0 = 0x1f;
const GZIP_MAGIC_1 = 0x8b;

function bytesToString(bytes) {
  return new TextDecoder("utf-8").decode(bytes);
}

function stringToBytes(str) {
  return new TextEncoder().encode(str);
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return bytesToHex(new Uint8Array(hash));
}

async function gunzip(data) {
  const ds = new DecompressionStream("gzip");
  const stream = new Blob([data]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

function isGzip(data) {
  return data.length >= 2 && data[0] === GZIP_MAGIC_0 && data[1] === GZIP_MAGIC_1;
}

async function decryptPassword(cipheredData, password) {
  // Layout (RNCryptor-like, as used by SEB): 
  // [0]=version [1]=options [2..10]=salt [10..18]=hmacSalt [18..34]=iv [34..-32]=encData [-32..]=hmac
  if (cipheredData.length < 66) throw new Error("Encrypted config is too short");
  const salt = cipheredData.slice(2, 10);
  const iv = cipheredData.slice(18, 34);
  const hmacLen = 32;
  const encData = cipheredData.slice(34, cipheredData.length - hmacLen);

  const passphrase = stringToBytes(password);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    passphrase,
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: 10000,
      hash: "SHA-1",
    },
    keyMaterial,
    { name: "AES-CBC", length: 256 },
    false,
    ["decrypt"]
  );

  let decGz;
  try {
    const plainBuf = await crypto.subtle.decrypt({ name: "AES-CBC", iv }, key, encData);
    decGz = new Uint8Array(plainBuf);
  } catch (e) {
    throw new Error("Wrong password or corrupted encrypted config");
  }

  return await gunzip(decGz);
}

async function getConfigFromGzip(compressedContent, passwordProvider) {
  const plainContent = await gunzip(compressedContent);
  const prefix = bytesToString(plainContent.slice(0, 4));
  const cipheredData = plainContent.slice(4);

  if (prefix === "plnd") {
    return await gunzip(cipheredData);
  }
  if (prefix === "pswd") {
    const password = await passwordProvider();
    if (!password) throw new Error("Password required for pswd-encrypted config");
    return await decryptPassword(cipheredData, password);
  }
  if (prefix === "pwcc") {
    throw new Error("PWCC config detected (SEB client config, not exam config). Not supported for exam hash generation.");
  }
  if (prefix === "pkhs" || prefix === "phsk") {
    throw new Error(`Unsupported encrypted config type: ${prefix} (public-key encryption requires private key)`);
  }
  throw new Error(`Unsupported config prefix: ${prefix}`);
}

async function getPlainConfigBytes(fileBytes, passwordProvider) {
  if (isGzip(fileBytes)) {
    return await getConfigFromGzip(fileBytes, passwordProvider);
  }
  return fileBytes;
}



function sortElementsCaseInsensitive(obj) {
  const keys = Object.keys(obj).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const out = {};
  for (const k of keys) out[k] = obj[k];
  return out;
}

// Whitespace-free JSON serialization, matching the reference approach.
function jsonDumpsWithoutWhitespace(obj) {
  return JSON.stringify(obj).replace(/ /g, "").replace(/\n/g, "");
}

function extractStartUrlFallback(xmlText) {
  // Fallback for configs where the flat parser misses startURL.
  const m = xmlText.match(/<key>\s*startURL\s*<\/key>\s*<string>([\s\S]*?)<\/string>/i);
  if (!m) return null;
  return decodeXmlEntities(m[1]);
}

export async function computeConfigKeyHash(fileBytes, passwordProvider) {
  const plainBytes = await getPlainConfigBytes(fileBytes, passwordProvider);
  const xmlText = bytesToString(plainBytes);
  const data = parseSebPlistXml(xmlText);
  const ordered = sortElementsCaseInsensitive(data);

  const jsonStr = jsonDumpsWithoutWhitespace(ordered);
  const configHash = await sha256Hex(stringToBytes(jsonStr));

  let startURL = ordered["startURL"] || data["startURL"] || extractStartUrlFallback(xmlText);
  if (!startURL) {
    // Case-insensitive fallback
    const key = Object.keys(ordered).find((k) => k.toLowerCase() === "starturl");
    if (key) startURL = ordered[key];
  }
  if (!startURL || typeof startURL !== "string") {
    throw new Error("startURL not found in config");
  }

  const headerHash = await sha256Hex(stringToBytes(startURL + configHash));
  return { headerHash, startURL, configHash, ordered };
}

export function normalizeSebUrl(url) {
  // Common SEB link forms:
  // seb://example.com/path -> https://example.com/path
  // sebs://example.com/path -> https://example.com/path
  // seb://https://example.com/path -> https://example.com/path
  let out = url;
  if (out.startsWith("sebs://")) out = out.slice("sebs://".length);
  else if (out.startsWith("seb://")) out = out.slice("seb://".length);
  else return url;

  if (out.startsWith("https://") || out.startsWith("http://")) return out;
  // Some links may be URL-encoded.
  try {
    const decoded = decodeURIComponent(out);
    if (decoded.startsWith("https://") || decoded.startsWith("http://")) return decoded;
  } catch (_) {}
  return "https://" + out;
}
