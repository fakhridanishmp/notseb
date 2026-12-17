import { computeConfigKeyHash, normalizeSebUrl } from "./config.js";

const RULE_ID_BASE = 1000;

// Headers that Safe Exam Browser attaches to every request sent to the exam host.
const SEB_IDENTITY_HEADERS = [
  {
    header: "User-Agent",
    operation: "set",
    value: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 SEB/3.7.0",
  },
  {
    header: "Accept",
    operation: "set",
    value: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  },
  {
    header: "Accept-Language",
    operation: "set",
    value: "en-US,en;q=0.5",
  },
];

async function getNextRuleId() {
  const { nextRuleId = RULE_ID_BASE } = await chrome.storage.local.get("nextRuleId");
  await chrome.storage.local.set({ nextRuleId: nextRuleId + 1 });
  return nextRuleId;
}

async function upsertHeaderRule(startURL, headerHash) {
  const url = new URL(startURL);
  // Apply to the exam origin (broad enough for assets/ajax on same host).
  const urlFilter = `||${url.host}/`;

  // SEB identity headers are always sent; the config key hash is added when available.
  const requestHeaders = [...SEB_IDENTITY_HEADERS];
  if (headerHash) {
    requestHeaders.push({
      header: "X-SafeExamBrowser-ConfigKeyHash",
      operation: "set",
      value: headerHash,
    });
  }

  // Remove previous rules for same host to avoid duplicates.
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing
    .filter((r) => r.condition && r.condition.urlFilter === urlFilter)
    .map((r) => r.id);

  const id = await getNextRuleId();
  const rule = {
    id,
    priority: 1,
    action: {
      type: "modifyHeaders",
      requestHeaders,
    },
    condition: {
      urlFilter,
      resourceTypes: [
        "main_frame",
        "sub_frame",
        "xmlhttprequest",
        "script",
        "stylesheet",
        "image",
        "font",
        "media",
        "other",
        "ping",
        "websocket",
      ],
    },
  };

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules: [rule],
  });

  return { ruleId: id, urlFilter };
}

function waitForPassword(requestId) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.runtime.onMessage.removeListener(handler);
      reject(new Error("Password prompt timed out"));
    }, 5 * 60 * 1000);

    function handler(msg) {
      if (msg && msg.type === "notseb-password-response" && msg.requestId === requestId) {
        clearTimeout(timeout);
        chrome.runtime.onMessage.removeListener(handler);
        resolve(msg.password || "");
      }
    }
    chrome.runtime.onMessage.addListener(handler);
  });
}

async function promptForPassword(requestId, sourceUrl) {
  const promptUrl = chrome.runtime.getURL(`prompt.html?requestId=${encodeURIComponent(requestId)}&source=${encodeURIComponent(sourceUrl)}`);
  await chrome.windows.create({
    url: promptUrl,
    type: "popup",
    width: 420,
    height: 260,
  });
  return await waitForPassword(requestId);
}

async function handleSebUrl(tabId, sebUrl) {
  const configUrl = normalizeSebUrl(sebUrl);
  const statusKey = `status:${tabId}`;
  await chrome.storage.local.set({ [statusKey]: { state: "fetching", configUrl } });

  let headerHash = null;
  let startURL = configUrl;
  let note = null;

  try {
    const resp = await fetch(configUrl, { credentials: "include" });
    if (!resp.ok) throw new Error(`Failed to fetch config: ${resp.status} ${resp.statusText}`);
    const buf = new Uint8Array(await resp.arrayBuffer());

    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const passwordProvider = async () => {
      await chrome.storage.local.set({ [statusKey]: { state: "password_required", configUrl } });
      return await promptForPassword(requestId, configUrl);
    };

    const result = await computeConfigKeyHash(buf, passwordProvider);
    headerHash = result.headerHash;
    startURL = result.startURL;
  } catch (e) {
    // If config fetch/parse fails (including unsupported/BEK/ABEK/ASK/SEK cases),
    // continue to the target URL anyway.
    note = e && e.message ? e.message : String(e);
    console.warn("notSEB: continuing without full config processing:", note);
  }

  try {
    await upsertHeaderRule(startURL, headerHash);
  } catch (e) {
    console.warn("notSEB: failed to attach header rule:", e);
    note = note || (e && e.message ? e.message : String(e));
  }

  await chrome.storage.local.set({
    [statusKey]: { state: "ready", configUrl, startURL, headerHash, note },
    lastResult: { startURL, headerHash, configUrl, note, at: new Date().toISOString() },
  });

  // Continue to the page. Avoid looping back to a .seb download URL.
  const isSebFile = isSebConfigUrl(configUrl);
  const target = (startURL && startURL !== configUrl)
    ? startURL
    : (!isSebFile ? configUrl : null);

  if (target) {
    await chrome.tabs.update(tabId, { url: target });
  } else {
    // It's a .seb file but we couldn't extract a usable startURL; show error instead of re-downloading.
    const msg = note
      ? `Could not process .seb config: ${note}`
      : "Could not process .seb config (no startURL found).";
    const errorUrl = chrome.runtime.getURL(`error.html?message=${encodeURIComponent(msg)}&source=${encodeURIComponent(configUrl)}`);
    await chrome.tabs.update(tabId, { url: errorUrl });
  }
}

function isSebConfigUrl(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    return /\.seb$/i.test(u.pathname);
  } catch (_) {
    return /\.seb(\?|#|$)/i.test(url);
  }
}

chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0) return;
  const url = details.url || "";
  if (!url.startsWith("seb://") && !url.startsWith("sebs://")) return;

  try {
    await handleSebUrl(details.tabId, url);
  } catch (err) {
    console.error("notSEB error:", err);
    const msg = err && err.message ? err.message : String(err);
    // Show error in an extension page.
    const errorUrl = chrome.runtime.getURL(`error.html?message=${encodeURIComponent(msg)}&source=${encodeURIComponent(url)}`);
    try {
      await chrome.tabs.update(details.tabId, { url: errorUrl });
    } catch (_) {
      // tab may be gone
    }
  }
});

// Fallback: if browser starts downloading a .seb config, intercept and process it.
chrome.downloads.onCreated.addListener(async (item) => {
  const url = item.finalUrl || item.url || "";
  if (!isSebConfigUrl(url)) return;

  const tabId = typeof item.tabId === "number" && item.tabId >= 0 ? item.tabId : null;
  try { await chrome.downloads.cancel(item.id); } catch (_) {}
  try { await chrome.downloads.erase({ id: item.id }); } catch (_) {}

  const targetTabId = tabId ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  if (!targetTabId) return;

  try {
    await handleSebUrl(targetTabId, url);
  } catch (err) {
    console.error("notSEB download-intercept error:", err);
  }
});

async function handleSebUrlFromMessage(tabId, sebUrl) {
  if (!tabId) throw new Error("No tab id for seb URL handling");
  await handleSebUrl(tabId, sebUrl);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === "notseb-get-last-result") {
    chrome.storage.local.get("lastResult").then((v) => sendResponse(v.lastResult || null));
    return true;
  }
  if (msg && msg.type === "notseb-handle-seb-url" && msg.url) {
    const tabId = sender?.tab?.id;
    handleSebUrlFromMessage(tabId, msg.url).catch(async (err) => {
      console.error("notSEB error:", err);
      const m = err && err.message ? err.message : String(err);
      const errorUrl = chrome.runtime.getURL(`error.html?message=${encodeURIComponent(m)}&source=${encodeURIComponent(msg.url)}`);
      if (tabId) {
        try { await chrome.tabs.update(tabId, { url: errorUrl }); } catch (_) {}
      }
    });
    sendResponse({ ok: true });
    return false;
  }
  return false;
});
