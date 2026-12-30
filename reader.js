"use strict";

const notebook = window.noteBook;
const elements = Object.fromEntries(
  Array.from(document.querySelectorAll("[id]"), (element) => [element.id, element])
);
let currentPage = 1;
let currentTopic = null;

function pageLink(page, topic) {
  const url = new URL(location.href);
  url.hash = "";
  url.search = "";
  url.searchParams.set("page", page);
  if (topic) url.searchParams.set("section", topic);
  return url;
}

function createPageLink(label, page, topic) {
  const link = document.createElement("a");
  link.textContent = label;
  link.href = pageLink(page, topic);
  link.dataset.pageLink = "";
  return link;
}

function makeContents() {
  const root = document.createElement("ul");
  const lists = [root];
  const lastItems = [];

  for (const item of notebook.contents) {
    if (!lists[item.depth]) {
      const list = document.createElement("ul");
      lastItems[item.depth - 1].append(list);
      lists[item.depth] = list;
    }
    const entry = document.createElement("li");
    const link = createPageLink(item.title, item.page, item.id);
    link.dataset.topic = item.id;
    entry.append(link);
    lists[item.depth].append(entry);
    lastItems[item.depth] = entry;
    lists.length = item.depth + 1;
  }

  elements.contents.replaceChildren(root);
}

function renderText(parent, blocks) {
  const fragment = document.createDocumentFragment();
  for (const block of blocks) {
    let element;
    if (block.image) {
      element = document.createElement("figure");
      const link = document.createElement("a");
      link.href = block.image;
      link.dataset.figureTitle = block.title;
      link.className = "image-link";
      const image = document.createElement("img");
      image.src = block.image;
      image.alt = block.title;
      image.loading = "lazy";
      image.decoding = "async";
      [image.width, image.height] = block.size;
      const caption = document.createElement("figcaption");
      caption.textContent = block.title;
      link.append(image);
      element.append(link, caption);
    } else if (block.columns) {
      element = document.createElement("div");
      element.className = block.comparison ? "comparison columns" : "columns";
      for (const column of block.columns) {
        const section = document.createElement("section");
        const heading = document.createElement("h3");
        const content = document.createElement("div");
        heading.textContent = column.title;
        renderText(content, column.body);
        section.append(heading, content);
        element.append(section);
      }
    } else {
      element = document.createElement(block.heading ? "h3" : "p");
      element.textContent = block.text;
    }
    fragment.append(element);
  }
  parent.replaceChildren(fragment);
}

function headingForTopic(topic) {
  if (!topic) return null;
  const title = compact(topic.title).replace(/[：:、＝=《》]/g, "");
  return Array.from(elements["body-text"].querySelectorAll("h3")).find((heading) => {
    const text = compact(heading.textContent).replace(/[：:、＝=《》]/g, "");
    return text.startsWith(title);
  });
}

function asset(page, suffix = "") {
  return `pages/${String(page).padStart(2, "0")}${suffix}.webp`;
}

function openImage(title, source) {
  elements["source-title"].textContent = title;
  elements["source-image"].alt = title;
  elements["source-image"].src = source;
  elements["source-link"].href = source;
  elements["source-dialog"].showModal();
  elements["source-dialog"].scrollTop = 0;
}

function showSource(side = "") {
  const labels = { left: "左侧批注", right: "右侧批注", body: "正文原图" };
  const title = `第 ${currentPage} 页 · ${labels[side] ?? "原页"}`;
  openImage(title, asset(currentPage, side ? `-${side}` : ""));
}

function showNotes(side, page, notes, size, reviewed) {
  const label = side === "left" ? "左侧批注" : "右侧批注";
  const parent = elements[`${side}-notes`];
  const imageLink = document.createElement("a");
  const image = document.createElement("img");
  imageLink.href = asset(page, `-${side}`);
  imageLink.className = "image-link";
  imageLink.dataset.sourceSide = side;
  imageLink.setAttribute("aria-label", `放大第 ${page} 页${label}`);
  image.src = imageLink.href;
  image.alt = `第 ${page} 页${label}原图`;
  image.decoding = "async";
  [image.width, image.height] = size;
  imageLink.append(image);

  const text = document.createElement("div");
  text.className = "transcript";
  renderText(text, notes);

  if (reviewed && notes.length) {
    parent.replaceChildren(text, imageLink);
    return;
  }
  if (notes.length) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "展开手写识别稿";
    const hint = document.createElement("p");
    hint.className = "muted";
    hint.textContent = "手写、箭头和圈画请对照上方原图。";
    details.append(summary, hint, text);
    parent.replaceChildren(imageLink, details);
    return;
  }
  parent.replaceChildren(imageLink);
}

function setContentsOpen(open) {
  elements.sidebar.classList.toggle("open", open);
  elements["toggle-contents"].setAttribute("aria-expanded", String(open));
}

function readLocation({ focus = false } = {}) {
  const params = new URL(location.href).searchParams;
  const requested = Number(params.get("page"));
  currentPage = Number.isInteger(requested) && requested >= 1 && requested <= notebook.pages.length ? requested : 1;
  const exactTopic = notebook.contents.find((item) => item.id === params.get("section") && item.page === currentPage);
  currentTopic = exactTopic ?? notebook.contents.findLast((item) => item.depth === 0 && item.page <= currentPage);
  const page = notebook.pages[currentPage - 1];
  const label = currentTopic?.title ?? "公安机关办理行政案件能力";
  elements.reader.classList.toggle("has-comparison", page.body.some((block) => block.comparison));

  document.title = `${label} · 公安行政案件笔记`;
  elements["page-number"].textContent = `第 ${currentPage} 页 / 共 ${notebook.pages.length} 页`;
  elements["page-title"].textContent = label;
  elements["body-status"].textContent = page.bodyReviewed || page.reviewed
    ? "已对照原页整理"
    : "已按版面整理识别稿，点图可放大。";
  elements["page-input"].value = currentPage;
  elements.previous.disabled = currentPage === 1;
  elements.next.disabled = currentPage === notebook.pages.length;

  for (const link of elements.contents.querySelectorAll("a[data-topic]")) {
    if (link.dataset.topic === currentTopic?.id) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }

  renderText(elements["body-text"], page.body);
  showNotes("left", currentPage, page.left, page.sizes.left, page.reviewed);
  showNotes("right", currentPage, page.right, page.sizes.right, page.reviewed);
  elements["search-panel"].hidden = true;
  elements.reader.hidden = false;
  if (focus) {
    setContentsOpen(false);
    window.scrollTo(0, 0);
    const heading = headingForTopic(exactTopic);
    if (heading && heading !== elements["body-text"].firstElementChild) {
      heading.tabIndex = -1;
      heading.scrollIntoView({ block: "start" });
      heading.focus({ preventScroll: true });
    } else {
      elements["page-title"].focus({ preventScroll: true });
    }
  }
}

function goTo(url) {
  if (String(url) !== location.href) history.pushState(null, "", url);
  readLocation({ focus: true });
}

function compact(text) {
  return text.normalize("NFKC").replace(/\s/g, "").toLowerCase();
}

function searchableText(blocks) {
  return blocks.flatMap((block) => {
    if (block.columns) {
      return block.columns.flatMap((column) => [column.title, ...searchableText(column.body)]);
    }
    return [block.text ?? block.title ?? ""];
  });
}

function runSearch() {
  const query = compact(elements.search.value);
  const results = document.createDocumentFragment();
  if (!query) return;

  for (const item of notebook.contents) {
    if (compact(item.title).includes(query)) {
      const result = document.createElement("li");
      result.append(createPageLink(`${item.title} · 第 ${item.page} 页`, item.page, item.id));
      results.append(result);
    }
  }

  notebook.pages.forEach((page, index) => {
    const pageNumber = index + 1;
    const regions = [["正文", page.body], ["左侧批注", page.left], ["右侧批注", page.right]];
    const result = document.createElement("li");
    for (const [name, blocks] of regions) {
      const match = searchableText(blocks).find((text) => compact(text).includes(query));
      if (!match) continue;
      const line = document.createElement("p");
      const matchOffset = Math.max(0, match.toLowerCase().indexOf(query) - 30);
      line.textContent = `${name} · ${matchOffset ? "…" : ""}${match.slice(matchOffset, matchOffset + 145)}`;
      result.append(line);
    }
    if (result.childElementCount) {
      result.prepend(createPageLink(`第 ${pageNumber} 页`, pageNumber));
      results.append(result);
    }
  });

  if (!results.childElementCount) {
    const empty = document.createElement("li");
    empty.textContent = "没有找到匹配的目录或识别文字。";
    results.append(empty);
  }
  elements["search-results"].replaceChildren(results);
  elements.reader.hidden = true;
  elements["search-panel"].hidden = false;
  window.scrollTo(0, 0);
  elements["search-heading"].focus({ preventScroll: true });
}

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target.closest("a");
  if (target?.hasAttribute("data-page-link")) {
    event.preventDefault();
    goTo(target.href);
  }
  if (target?.hasAttribute("data-source-side")) {
    event.preventDefault();
    showSource(target.dataset.sourceSide);
  }
  if (target?.hasAttribute("data-figure-title")) {
    event.preventDefault();
    openImage(`第 ${currentPage} 页 · ${target.dataset.figureTitle}`, target.href);
  }
});

elements["toggle-contents"].addEventListener("click", () => setContentsOpen(!elements.sidebar.classList.contains("open")));
elements["show-original"].addEventListener("click", () => showSource());
elements["show-body-source"].addEventListener("click", () => showSource("body"));
elements.previous.addEventListener("click", () => goTo(pageLink(currentPage - 1)));
elements.next.addEventListener("click", () => goTo(pageLink(currentPage + 1)));
elements["page-form"].addEventListener("submit", (event) => {
  event.preventDefault();
  goTo(pageLink(elements["page-input"].value));
});
elements["search-form"].addEventListener("submit", (event) => {
  event.preventDefault();
  runSearch();
});
elements["close-search"].addEventListener("click", () => readLocation({ focus: true }));
window.addEventListener("popstate", () => readLocation({ focus: true }));

elements["page-input"].max = notebook.pages.length;
elements["total-pages"].textContent = `/ ${notebook.pages.length}`;
makeContents();
readLocation();
