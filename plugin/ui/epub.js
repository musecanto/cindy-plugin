import { Unzip, UnzipInflate, unzipSync } from "fflate";
import { t } from "../../i18n/runtime.js";

const MiB = 1024 * 1024;
const decoder = new TextDecoder();
const all = (root, tag) => Array.from(root.getElementsByTagNameNS("*", tag));
const attr = (el, name) => el?.getAttribute(name) || "";
const label = (el) => el?.textContent.replace(/\s+/g, " ").trim().slice(0, 300) || "";
const invalid = () =>
  new Error(t("Could not read this EPUB. Choose an unencrypted, reflowable book."));

// Resolve paths only inside the ZIP, never against the host page.
function resolve(base, href) {
  if (!href || /^(?:[a-z][\w+.-]*:|\/)|\\/i.test(href.trim())) return null;
  const [raw, hash] = href.split("#");
  try {
    const stack = base.split("/");
    if (raw) {
      stack.pop();
      for (const part of decodeURIComponent(raw.split("?")[0]).split("/")) {
        if (part === "..") {
          if (!stack.length) return null;
          stack.pop();
        } else if (part && part !== ".") stack.push(part);
      }
    }
    return { path: stack.join("/"), anchor: decodeURIComponent(hash || "") };
  } catch {
    return null;
  }
}
function readXml(bytes) {
  if (!bytes || bytes.length > 6 * MiB) throw invalid();
  const src = decoder.decode(bytes);
  if (/<!ENTITY/i.test(src)) throw invalid();
  const doc = new DOMParser().parseFromString(
    src.replace(/&nbsp;/g, "&#160;"),
    "application/xml",
  );
  if (doc.querySelector("parsererror")) throw invalid();
  return doc;
}

function picture(path, data) {
  const type = path?.match(/\.(png|jpe?g|gif|webp|avif)$/i)?.[1].toLowerCase();
  if (!type || !data?.length) return null;
  let raw = "";
  for (let i = 0; i < data.length; i += 16384)
    raw += String.fromCharCode(...data.subarray(i, i + 16384));
  return "data:image/" + (type === "jpg" ? "jpeg" : type) + ";base64," + btoa(raw);
}

// EPUB 3 declares a cover-image property. EPUB 2 points to a manifest ID
// or a guide page containing the image. Never render the page itself.
function coverPath(opf, pkg) {
  const items = all(pkg, "item");
  const id = attr(all(pkg, "meta").find((el) => attr(el, "name") === "cover"), "content");
  const entry = items.find((el) => attr(el, "properties").split(/\s+/).includes("cover-image")) ||
    (id && items.find((el) => attr(el, "id") === id)) ||
    all(pkg, "reference").find((el) => attr(el, "type") === "cover");
  return resolve(opf, attr(entry, "href"))?.path;
}

function coverPageImage(path, bytes) {
  const doc = readXml(bytes);
  const image = all(doc, "img")[0] || all(doc, "image")[0];
  return resolve(path, attr(image, "src") || attr(image, "href") || attr(image, "xlink:href"))?.path;
}

const isCoverPage = (path) => /\.(x?html?|svg)$/i.test(path);

// Inspect only declared entries as their bytes arrive. Out-of-order archives
// and entries without size headers fall back to the complete book below.
export function coverPreview(show) {
  let wanted = "META-INF/container.xml", opf, pageRead = false;
  const visited = new Set();
  const stream = new Unzip((file) => {
    if (!wanted || file.name !== wanted) return;
    const path = wanted;
    const size = file.originalSize;
    if (visited.has(path) || !size || size > 6 * MiB) throw invalid();
    visited.add(path);
    const bytes = new Uint8Array(size);
    let offset = 0;
    file.ondata = (error, part, final) => {
      if (error || offset + part.length > size) throw invalid();
      bytes.set(part, offset);
      offset += part.length;
      if (!final) return;
      if (offset !== size) throw invalid();
      if (!opf) {
        opf = attr(all(readXml(bytes), "rootfile")[0], "full-path");
        wanted = opf;
      } else if (path === opf) {
        wanted = coverPath(opf, readXml(bytes));
      } else if (!pageRead && isCoverPage(path)) {
        pageRead = true;
        wanted = coverPageImage(path, bytes);
      } else {
        wanted = null;
        show(picture(path, bytes));
      }
    };
    file.start();
  });
  stream.register(UnzipInflate);
  return (chunk) => {
    try {
      for (let i = 0; wanted && i < chunk.length; i += 16384)
        stream.push(chunk.subarray(i, i + 16384));
    } catch {
      wanted = null; // A broken optional cover must not interrupt reading.
    }
  };
}

function unpack(bytes) {
  let inflated = 0,
    count = 0;
  const names = new Set();
  return unzipSync(bytes, {
    filter({ name, originalSize, size, compression }) {
      const length = compression ? originalSize : size;
      inflated += length;
      if (++count > 10000 || inflated > 192 * MiB || length > 24 * MiB || names.has(name))
        throw invalid();
      names.add(name);
      return !name.endsWith("/") && !/\.(woff2?|otf|ttf|mp[34]|css|js)$/i.test(name);
    },
  });
}
export async function parseBook(file) {
  if (!file || !/\.epub$/i.test(file.name) || !file.size || file.size > 50 * MiB)
    throw new Error(t("Choose an EPUB up to 50 MiB."));
  const bytes = new Uint8Array(await file.arrayBuffer());
  let files;
  try {
    files = unpack(bytes);
  } catch {
    throw invalid();
  }
  if (decoder.decode(files.mimetype).trim() !== "application/epub+zip") throw invalid();
  const xml = (path) => readXml(files[path]);
  const opf = attr(all(xml("META-INF/container.xml"), "rootfile")[0], "full-path");
  const pkg = xml(opf);
  const items = all(pkg, "item");
  const manifest = new Map(
    items.map((el) => [attr(el, "id"), resolve(opf, attr(el, "href"))?.path]),
  );
  const paths = all(pkg, "itemref")
    .map((el) => manifest.get(attr(el, "idref")))
    .filter((path) => path && files[path]);
  if (!paths.length || paths.length > 10000) throw invalid();
  const indexes = new Map(paths.map((path, index) => [path, index]));
  const destination = (base, href) => {
    const ref = resolve(base, href);
    if (ref && indexes.has(ref.path)) return { index: indexes.get(ref.path), anchor: ref.anchor };
  };
  const property = (value) =>
    attr(
      items.find((el) => attr(el, "properties").split(/\s+/).includes(value)),
      "id",
    );
  const nav = manifest.get(property("nav"));
  const ncx = manifest.get(
    attr(all(pkg, "spine")[0], "toc") ||
      attr(
        items.find((el) => attr(el, "media-type") === "application/x-dtbncx+xml"),
        "id",
      ),
  );
  const toc = [];
  function add(el, base, href, title, tag) {
    const target = destination(base, href);
    if (!target || !title) return;
    let depth = 0;
    for (let p = el.parentElement; p; p = p.parentElement) if (p.localName === tag) depth++;
    toc.push({ ...target, title, depth: Math.min(3, depth) });
  }
  try {
    if (nav) {
      const sections = all(xml(nav), "nav");
      const section =
        sections.find(
          (el) =>
            attr(el, "epub:type").split(/\s+/).includes("toc") || attr(el, "role") === "doc-toc",
        ) || sections[0];
      if (section)
        for (const el of all(section, "a")) add(el, nav, attr(el, "href"), label(el), "li");
      for (const entry of toc) entry.depth = Math.max(0, entry.depth - 1);
    }
    if (!toc.length && ncx)
      for (const point of all(xml(ncx), "navPoint")) {
        add(
          point,
          ncx,
          attr(all(point, "content")[0], "src"),
          label(all(point, "navLabel")[0]),
          "navPoint",
        );
      }
  } catch {
    /* A malformed optional navigation document can still have a usable spine. */
  }
  if (!toc.length)
    paths.forEach((path, index) =>
      toc.push({
        index,
        depth: 0,
        title: path
          .split("/")
          .pop()
          .replace(/\.[^.]+$/, ""),
      }),
    );
  function cover() {
    try {
      let path = coverPath(opf, pkg);
      if (isCoverPage(path)) path = coverPageImage(path, files[path]);
      if (path && files[path]?.length <= 6 * MiB) return picture(path, files[path]);
    } catch {
      // The reading order remains usable without a valid cover.
    }
    return null;
  }
  const metadata = {
    title: label(all(pkg, "title")[0]) || file.name.replace(/\.epub$/i, ""),
    author: all(pkg, "creator").map(label).filter(Boolean).join(" · "),
    count: paths.length,
  };
  let total = 0;
  const offsets = paths.map((path) => {
    const start = total;
    total += files[path].length;
    return start;
  });
  const progress = (index, ratio) =>
    Math.min(
      100,
      Math.round((1000 * (offsets[index] + files[paths[index]].length * ratio)) / total) / 10,
    );
  function chapter(index, textOnly = false) {
    const path = paths[index];
    const doc = xml(path);
    const body = all(doc, "body")[0];
    if (!body) throw invalid();
    const content = document.createDocumentFragment();
    const anchors = new Map();
    const images = new Map();
    // Build new elements and copy no arbitrary attributes, styles, URLs or HTML.
    function append(node, parent, depth) {
      if (node.nodeType === 3 || node.nodeType === 4) {
        parent.append(node.nodeValue);
        return;
      }
      if (node.nodeType !== 1 || depth > 100) return;
      const tag = node.localName.toLowerCase();
      if (
        /^(script|style|link|iframe|object|embed|audio|video|template|form|noscript|foreignobject)$/.test(
          tag,
        )
      )
        return;
      let el;
      if (tag === "img" || tag === "image") {
        if (textOnly) return;
        const src = resolve(
          path,
          attr(node, "src") || attr(node, "href") || attr(node, "xlink:href"),
        )?.path;
        if (!src) return;
        if (!images.has(src)) images.set(src, picture(src, files[src]));
        if (!images.get(src)) return;
        el = document.createElement("img");
        el.alt = attr(node, "alt");
        el.src = images.get(src);
      } else if (tag === "a") {
        const target = destination(path, attr(node, "href"));
        el = document.createElement(target ? "a" : "span");
        if (target) {
          el.href = "#";
          el.dataset.index = String(target.index);
          el.dataset.anchor = target.anchor;
        }
      } else {
        el = document.createElement(
          /^(h[1-6]|p|br|hr|em|i|b|strong|u|s|sup|sub|div|span|section|aside|figure|figcaption|blockquote|pre|code|ol|ul|li|table|thead|tbody|tr|th|td|ruby|rt|rp)$/.test(
            tag,
          )
            ? tag
            : "span",
        );
      }
      const id = attr(node, "id") || attr(node, "name");
      if (id) anchors.set(id, el);
      parent.append(el);
      for (const child of node.childNodes) append(child, el, depth + 1);
    }
    for (const child of body.childNodes) append(child, content, 0);
    return { content, anchors, title: label(all(body, "h1")[0]) || label(all(doc, "title")[0]) };
  }
  // Search the same text nodes used by the reader. Do not decode images or retain an index.
  function searchSection(index, query, results, limit) {
    if (!query) return;
    let section;
    try {
      section = chapter(index, true);
    } catch {
      return;
    }
    const headings = toc.filter((entry) => entry.index === index);
    const walker = document.createTreeWalker(section.content, NodeFilter.SHOW_TEXT);
    let node,
      number = 0;
    while ((node = walker.nextNode()) && results.length < limit) {
      const raw = node.data;
      const lower = raw.toLowerCase();
      let start = lower.indexOf(query);
      while (start !== -1 && results.length < limit) {
        const heading =
          headings.findLast((entry) => {
            const target = section.anchors.get(entry.anchor);
            return (
              !entry.anchor ||
              (target && target.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
            );
          }) || headings[0];
        const title =
          heading?.title ||
          (section.title !== "Unknown" && section.title) ||
          t("Section {number}", { number: index + 1 });
        results.push({
          index,
          title,
          match: { number, start, length: query.length },
          before: raw.slice(Math.max(0, start - 28), start),
          hit: raw.slice(start, start + query.length),
          after: raw.slice(start + query.length, start + query.length + 32),
        });
        start = lower.indexOf(query, start + query.length);
      }
      number++;
    }
  }
  return { metadata, toc, chapter, progress, searchSection, cover };
}
