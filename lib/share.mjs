// Builds the text and links for sharing. Nothing here touches the page, so it
// can be tested on its own.
export const SITE = "https://webaide.in";
const X_LIMIT = 280;
const X_LINK_LENGTH = 23; // X counts every link as this many characters

// X counts most Latin text as one per character and other scripts and emoji as two.
const isSingle = code => code <= 4351 || (code >= 8192 && code <= 8205) || (code >= 8208 && code <= 8223) || (code >= 8242 && code <= 8247);
const weigh = text => [...text].reduce((total, char) => total + (isSingle(char.codePointAt(0)) ? 1 : 2), 0);

export const xLength = text => {
  const links = text.match(/https?:\/\/\S+/g) ?? [];
  return weigh(text.replace(/https?:\/\/\S+/g, "")) + links.length * X_LINK_LENGTH;
};

// Cut text at a whole word where possible, and mark the cut.
export function shorten(text, limit) {
  if (weigh(text) <= limit) return text;
  let cut = "";
  for (const char of text) {
    if (weigh(`${cut}${char}…`) > limit) break;
    cut += char;
  }
  const atWord = cut.replace(/\s+\S*$/, "");
  return cut ? `${(atWord.length > cut.length / 2 ? atWord : cut).replace(/[\s,.;:]+$/, "")}…` : "";
}

const compose = (title, description, url) =>
  [title, description, url, `Found on Webaide: ${SITE}`].filter(Boolean).join("\n\n");

export function postText(resource) {
  return compose(resource["Resource Text"], (resource.Description || "").replace(/\s+/g, " ").trim(), resource.URL);
}

export function postTextForX(resource) {
  const description = (resource.Description || "").replace(/\s+/g, " ").trim();
  const title = shorten(resource["Resource Text"], 120);
  const space = X_LIMIT - xLength(compose(title, "", resource.URL)) - 2; // the blank line before it
  // A few leftover words are worse than no description.
  const fitted = space >= 30 ? shorten(description, space) : "";
  return compose(title, fitted, resource.URL);
}

const link = (address, values) => `${address}?${Object.entries(values).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`;

export const shareOnX = text => link("https://x.com/intent/tweet", { text });
export const shareOnFacebook = url => link("https://www.facebook.com/sharer/sharer.php", { u: url });
// LinkedIn only fills in the post on its desktop site, through an address it
// does not document. Its official one takes just a link, and works on phones.
export const shareOnLinkedIn = (text, url, isPhone) =>
  isPhone
    ? link("https://www.linkedin.com/sharing/share-offsite/", { url })
    : link("https://www.linkedin.com/feed/", { shareActive: "true", text });
