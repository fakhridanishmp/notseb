// Catch seb:// / sebs:// link clicks (including button-styled links) before browser handles them.
function findSebUrl(value) {
  if (!value || typeof value !== "string") return null;
  const v = value.trim();
  if (v.startsWith("seb://") || v.startsWith("sebs://")) return v;
  return null;
}

function extractSebUrlFromElement(el) {
  if (!el) return null;
  const a = el.closest?.("a[href]");
  if (a) {
    const href = a.getAttribute("href") || "";
    const abs = a.href || "";
    return findSebUrl(href) || findSebUrl(abs);
  }
  // Some pages put URL on data attributes / buttons.
  const btn = el.closest?.("[data-href],[data-url],[data-link]");
  if (btn) {
    return (
      findSebUrl(btn.getAttribute("data-href")) ||
      findSebUrl(btn.getAttribute("data-url")) ||
      findSebUrl(btn.getAttribute("data-link"))
    );
  }
  return null;
}

document.addEventListener(
  "click",
  (e) => {
    const url = extractSebUrlFromElement(e.target);
    if (!url) return;
    e.preventDefault();
    e.stopPropagation();
    chrome.runtime.sendMessage({ type: "notseb-handle-seb-url", url }).catch(() => {});
  },
  true
);
