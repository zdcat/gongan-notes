"use strict";

const notebook = window.noteBook;
const topics = new Map(notebook.contents.map((item) => [item.id, item]));
history.scrollRestoration = "manual";
const elements = Object.fromEntries(
  Array.from(document.querySelectorAll("[id]"), (element) => [element.id, element])
);
let currentPage = 1;
let currentTopic = null;
let currentView = "original";
let sourceWidth = null;
const originalWidth = Number(elements["original-page"].getAttribute("width"));
const originalHeight = Number(elements["original-page"].getAttribute("height"));
const originalBody = { left: 804, width: 1247 };

function pageLink(page, topic, view = currentView) {
  const url = new URL(location.href);
  url.hash = "";
  url.search = "";
  url.searchParams.set("page", page);
  if (topic) url.searchParams.set("section", topic);
  if (view === "text") url.searchParams.set("view", "text");
  return url;
}

function createPageLink(label, page, topic, view) {
  const link = document.createElement("a");
  link.textContent = label;
  link.href = pageLink(page, topic, view);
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

function renderText(parent, blocks, headingLevel = 3) {
  const fragment = document.createDocumentFragment();
  for (const block of blocks) {
    let element;
    if (block.section) {
      const topic = topics.get(block.section);
      headingLevel = topic.depth + 3;
      element = document.createElement(`h${topic.depth + 2}`);
      element.id = topic.id;
      element.className = `section-heading section-depth-${topic.depth}`;
      element.textContent = topic.title;
      element.tabIndex = -1;
    } else if (block.image) {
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
        const heading = document.createElement(`h${headingLevel}`);
        const content = document.createElement("div");
        heading.textContent = column.title;
        heading.className = "column-heading";
        renderText(content, column.body, Math.min(6, headingLevel + 1));
        section.append(heading, content);
        element.append(section);
      }
    } else if (block.annotation) {
      element = document.createElement("div");
      element.className = "annotation";
      const label = document.createElement("div");
      label.className = "annotation-label";
      label.textContent = "原页批注";
      const content = document.createElement("p");
      content.textContent = block.text;
      element.append(label, content);
    } else {
      element = document.createElement(block.heading ? `h${headingLevel}` : "p");
      if (block.heading) element.className = "paragraph-heading";
      element.textContent = block.text;
    }
    fragment.append(element);
  }
  parent.replaceChildren(fragment);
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

function renderOriginal() {
  const image = elements["original-page"];
  image.src = asset(currentPage);
  image.alt = `第 ${currentPage} 页 PDF 原页，含正文及左右手写批注`;

  const headings = notebook.contents.filter((topic) => topic.page === currentPage).map((topic) => {
    const heading = document.createElement(`h${topic.depth + 2}`);
    heading.className = "visually-hidden source-anchor";
    heading.id = topic.id;
    heading.tabIndex = -1;
    heading.style.top = `${(topic.sourceY / originalHeight) * 100}%`;
    heading.textContent = topic.title;
    return heading;
  });
  elements["source-anchors"].replaceChildren(...headings);
}

function sizeOriginal(centerOnBody = false) {
  const scroll = elements["source-scroll"];
  if (!scroll.clientWidth) return;

  const canvas = elements["source-canvas"];
  const viewportWidth = scroll.clientWidth;
  const bodyWidth = Math.min(680, Math.max(450, viewportWidth - 96));
  const defaultWidth = Math.round(bodyWidth * originalWidth / originalBody.width);
  const nextWidth = sourceWidth === "fit" ? viewportWidth : Math.max(viewportWidth, sourceWidth ?? defaultWidth);
  const center = centerOnBody || !canvas.offsetWidth
    ? (originalBody.left + originalBody.width / 2) / originalWidth
    : (scroll.scrollLeft + viewportWidth / 2) / canvas.offsetWidth;

  canvas.style.width = `${nextWidth}px`;
  scroll.scrollLeft = nextWidth * center - viewportWidth / 2;
  elements["zoom-out"].disabled = nextWidth <= viewportWidth;
  elements["zoom-in"].disabled = nextWidth >= originalWidth;
  elements["fit-page"].setAttribute("aria-pressed", String(nextWidth <= viewportWidth));
}

function adjustOriginalZoom(direction) {
  const canvas = elements["source-canvas"];
  const bounds = canvas.getBoundingClientRect();
  const toolbarBottom = elements["source-toolbar"].getBoundingClientRect().bottom;
  const position = Math.max(0, (toolbarBottom - bounds.top) / bounds.height);

  sourceWidth = direction === "fit" ? "fit" : Math.min(
    originalWidth,
    Math.round(bounds.width * direction)
  );
  sizeOriginal();

  if (position > 0) {
    const resized = canvas.getBoundingClientRect();
    window.scrollBy(0, resized.top + resized.height * position - toolbarBottom);
  }
}

function setContentsOpen(open) {
  elements.sidebar.classList.toggle("open", open);
  elements["toggle-contents"].setAttribute("aria-expanded", String(open));
}

function measureTopbar() {
  document.documentElement.style.setProperty("--topbar-height", `${elements.topbar.offsetHeight}px`);
}

function readLocation({ focus = false } = {}) {
  const params = new URL(location.href).searchParams;
  const requested = Number(params.get("page"));
  currentPage = Number.isInteger(requested) && requested >= 1 && requested <= notebook.pages.length ? requested : 1;
  currentView = params.get("view") === "text" ? "text" : "original";
  const requestedTopic = topics.get(params.get("section"));
  const exactTopic = requestedTopic?.page === currentPage ? requestedTopic : null;
  const page = notebook.pages[currentPage - 1];
  const openingTopic = topics.get(page.body[0]?.section);
  const continuedTopic = notebook.contents.findLast((item) => item.page < currentPage);
  currentTopic = exactTopic ?? openingTopic ?? continuedTopic;
  const label = currentTopic?.title ?? "公安机关办理行政案件能力";

  document.title = `${label} · 公安行政案件笔记`;
  elements["page-number"].textContent = `第 ${currentPage} 页 / 共 ${notebook.pages.length} 页`;
  const context = exactTopic?.title ?? (continuedTopic && !openingTopic ? `接上页 · ${continuedTopic.title}` : "");
  elements["page-context"].hidden = !context;
  elements["page-context"].textContent = context;
  elements["page-input"].value = currentPage;
  elements.previous.disabled = currentPage === 1;
  elements.next.disabled = currentPage === notebook.pages.length;

  for (const link of elements.contents.querySelectorAll("a[data-topic]")) {
    const topic = topics.get(link.dataset.topic);
    link.href = pageLink(topic.page, topic.id);
    if (link.dataset.topic === currentTopic?.id) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }

  const original = currentView === "original";
  elements["original-view"].href = pageLink(currentPage, exactTopic?.id, "original");
  elements["text-view"].href = pageLink(currentPage, exactTopic?.id, "text");
  elements["original-view"].setAttribute("aria-current", original ? "page" : "false");
  elements["text-view"].setAttribute("aria-current", original ? "false" : "page");
  elements["original-reader"].hidden = !original;
  elements["text-reader"].hidden = original;
  if (original) {
    elements["body-text"].replaceChildren();
    renderOriginal();
  } else {
    elements["source-anchors"].replaceChildren();
    renderText(elements["body-text"], page.body, continuedTopic ? continuedTopic.depth + 3 : 3);
  }
  elements["search-panel"].hidden = true;
  elements.reader.hidden = false;
  if (focus) {
    setContentsOpen(false);
  }
  measureTopbar();
  if (original) sizeOriginal(true);
  const heading = exactTopic && document.getElementById(exactTopic.id);
  if (heading && original) {
    window.scrollTo(0, window.scrollY + heading.getBoundingClientRect().top
      - elements.topbar.offsetHeight - elements["source-toolbar"].offsetHeight - 24);
  } else if (heading) {
    heading.classList.add("section-current");
    heading.scrollIntoView({ block: "start" });
  }
  else if (focus) window.scrollTo(0, 0);
  if (focus) (heading ?? elements["page-number"]).focus({ preventScroll: true });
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
      result.append(createPageLink(`${item.title} · 第 ${item.page} 页`, item.page, item.id, "original"));
      results.append(result);
    }
  }

  notebook.pages.forEach((page, index) => {
    const pageNumber = index + 1;
    const match = searchableText(page.body).find((text) => compact(text).includes(query));
    if (!match) return;
    const result = document.createElement("li");
    const line = document.createElement("p");
    const matchOffset = Math.max(0, match.toLowerCase().indexOf(query) - 30);
    line.textContent = `${matchOffset ? "…" : ""}${match.slice(matchOffset, matchOffset + 145)}`;
    result.append(createPageLink(`第 ${pageNumber} 页`, pageNumber, null, "original"), line);
    results.append(result);
  });

  if (!results.childElementCount) {
    const empty = document.createElement("li");
    empty.textContent = "没有找到匹配的目录或整理稿文字。";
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
  if (target?.hasAttribute("data-figure-title")) {
    event.preventDefault();
    openImage(`第 ${currentPage} 页 · ${target.dataset.figureTitle}`, target.href);
  }
});

elements["toggle-contents"].addEventListener("click", () => setContentsOpen(!elements.sidebar.classList.contains("open")));
elements["show-body-source"].addEventListener("click", () => {
  openImage(`第 ${currentPage} 页 · 正文原图`, asset(currentPage, "-body"));
});
elements["zoom-out"].addEventListener("click", () => adjustOriginalZoom(1 / 1.25));
elements["zoom-in"].addEventListener("click", () => adjustOriginalZoom(1.25));
elements["fit-page"].addEventListener("click", () => adjustOriginalZoom("fit"));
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
window.addEventListener("resize", () => sizeOriginal());

elements["page-input"].max = notebook.pages.length;
elements["total-pages"].textContent = `/ ${notebook.pages.length}`;
makeContents();
new ResizeObserver(measureTopbar).observe(elements.topbar);
readLocation();
