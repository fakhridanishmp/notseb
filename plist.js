const ENTITIES = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

function decodeEntities(str = "") {
  return str.replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

// Simple flat SEB plist parser.
// Works for the top-level <dict> key/value pairs SEB uses.
// (Nested dicts/arrays are not fully parsed; see README > Credits.)
export function parseSebPlistXml(xmlText) {
  const data = {};
  // Match <key>...</key> and the next value tag.
  const re = /<key>\s*([\s\S]*?)\s*<\/key>\s*<(true|false|array|string|integer|dict|data|real|date)(?:\s*\/>|>([\s\S]*?)<\/\2>)/gi;
  let m;
  while ((m = re.exec(xmlText)) !== null) {
    const key = decodeEntities(m[1].trim());
    const tag = m[2].toLowerCase();
    const inner = m[3];

    switch (tag) {
      case "true":
        data[key] = true;
        break;
      case "false":
        data[key] = false;
        break;
      case "array":
        data[key] = [];
        break;
      case "string":
        data[key] = inner === undefined ? "" : decodeEntities(inner);
        break;
      case "integer":
        data[key] = parseInt((inner ?? "0").trim(), 10);
        break;
      default:
        // dict/data/real/date not supported by this flat parser
        break;
    }
  }
  return data;
}
