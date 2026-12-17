const params = new URLSearchParams(location.search);
const requestId = params.get("requestId") || "";
const source = params.get("source") || "";

document.getElementById("source").textContent = source ? `Config: ${source}` : "";

async function send(password) {
  await chrome.runtime.sendMessage({
    type: "notseb-password-response",
    requestId,
    password,
  });
  window.close();
}

document.getElementById("ok").addEventListener("click", () => {
  send(document.getElementById("password").value);
});

document.getElementById("cancel").addEventListener("click", () => {
  send("");
});

document.getElementById("password").addEventListener("keydown", (e) => {
  if (e.key === "Enter") send(e.target.value);
  if (e.key === "Escape") send("");
});
