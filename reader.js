"use strict";

const notebook = window.noteBook;
const part = window.activePart;
const pagesDirectory = part.id === "1" ? "pages/" : `volumes/${part.id}/pages/`;
const topics = new Map(notebook.contents.map((item) => [item.id, item]));
history.scrollRestoration = "manual";
const elements = Object.fromEntries(
  Array.from(document.querySelectorAll("[id]"), (element) => [element.id, element])
);
const contentsLinks = new Map();
let currentPage = 1;
let currentTopic = null;
let currentView = "text";
let sourceWidth = null;
let renderVersion = 0;
let noteReferenceCount = 0;
const pageScripts = new Map();
window.verbatimPages = {};
const originalWidth = Number(elements["original-page"].getAttribute("width"));
const originalHeight = Number(elements["original-page"].getAttribute("height"));
const originalBody = { left: 804, width: 1247 };

function pageLink(page, topic, view = currentView) {
  const url = new URL(location.href);
  url.hash = "";
  url.search = "";
  if (part.id !== "1") url.searchParams.set("part", part.id);
  url.searchParams.set("page", page);
  if (topic) url.searchParams.set("section", topic);
  if (view === "text") url.searchParams.set("view", "text");
  if (view === "original") url.searchParams.set("view", "original");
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
  const branches = [];

  for (const item of notebook.contents) {
    if (!lists[item.depth]) {
      const list = document.createElement("ul");
      const { entry, row, topic } = branches[item.depth - 1];
      list.id = `contents-${topic.id}`;
      list.hidden = true;
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "contents-toggle";
      toggle.setAttribute("aria-controls", list.id);
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", `${topic.title}的子目录`);
      toggle.addEventListener("click", () => setBranchOpen(list, list.hidden));
      row.prepend(toggle);
      entry.append(list);
      lists[item.depth] = list;
    }
    const entry = document.createElement("li");
    const row = document.createElement("div");
    row.className = "contents-row";
    const link = createPageLink(item.title, item.page, item.id);
    contentsLinks.set(item.id, link);
    row.append(link);
    entry.append(row);
    lists[item.depth].append(entry);
    branches[item.depth] = { entry, row, topic: item };
    lists.length = item.depth + 1;
  }

  elements.contents.replaceChildren(root);
}

function setBranchOpen(list, open) {
  list.hidden = !open;
  list.previousElementSibling.querySelector("button").setAttribute("aria-expanded", String(open));
}

function revealContentsTopic() {
  const link = contentsLinks.get(currentTopic?.id);
  if (!link) return;
  const children = document.getElementById(`contents-${currentTopic.id}`);
  if (children) setBranchOpen(children, true);
  for (let list = link.closest("ul[id]"); list; list = list.parentElement.closest("ul[id]")) {
    setBranchOpen(list, true);
  }
}

function topicHeading(topic, title = topic.title) {
  const heading = document.createElement(`h${Math.min(6, topic.depth + 2)}`);
  heading.id = topic.id;
  heading.className = `section-heading section-depth-${topic.depth}`;
  heading.textContent = title;
  heading.tabIndex = -1;
  return heading;
}

function renderFigure(block) {
  const figure = document.createElement("figure");
  const link = document.createElement("a");
  const title = block.title ?? "原文对照";
  link.href = block.image;
  link.dataset.figureTitle = title;
  link.setAttribute("aria-label", `放大${title}`);
  link.className = "image-link";
  const image = document.createElement("img");
  image.src = block.image;
  image.alt = title;
  image.loading = "lazy";
  image.decoding = "async";
  [image.width, image.height] = block.size;
  link.append(image);
  figure.append(link);
  const caption = document.createElement("figcaption");
  caption.textContent = title;
  figure.append(caption);
  return figure;
}

function markNoteReference(element, phrase) {
  if (!element) return null;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const start = node.data.indexOf(phrase);
    if (start < 0) continue;
    const marked = node.parentElement.closest(".note-reference-target");
    if (marked) return marked;
    const match = node.splitText(start);
    match.splitText(phrase.length);
    const mark = document.createElement("mark");
    mark.className = "note-reference-target";
    mark.id = `note-reference-${++noteReferenceCount}`;
    mark.tabIndex = -1;
    match.replaceWith(mark);
    mark.append(match);
    return mark;
  }
  return null;
}

function renderNotes(notes, fragment, headingLevel, passage) {
  for (const note of notes) {
    const aside = document.createElement("aside");
    aside.className = "margin-note";
    const heading = document.createElement(`h${headingLevel}`);
    heading.className = "margin-note-heading";
    const label = document.createElement("span");
    label.className = "margin-note-label";
    label.textContent = "原版批注";
    const title = document.createElement("span");
    title.textContent = note.title;
    heading.append(label, title);
    if (note.pending) {
      const status = createPageLink("转写待校", currentPage, null, "original");
      status.className = "margin-note-status";
      status.setAttribute("aria-label", "转写待校，查看 PDF 原页");
      heading.append(status);
    }
    const content = document.createElement("div");
    content.className = "margin-note-content";
    renderText(content, note.body, Math.min(6, headingLevel + 1));
    aside.append(heading);
    if (note.reference) {
      const reference = document.createElement("div");
      reference.className = "note-reference";
      const target = markNoteReference(passage, note.reference);
      const quote = document.createElement(target ? "a" : "span");
      quote.textContent = note.reference;
      if (target) {
        quote.href = `#${target.id}`;
        quote.addEventListener("click", (event) => {
          event.preventDefault();
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: "center" });
        });
      }
      reference.append(quote);
      aside.append(reference);
    }
    aside.append(content);
    fragment.append(aside);
  }
}

function setParagraphText(element, block) {
  const lead = !block.heading && block.text.match(/^(?:【(?:新法速递|超级重点|桐哥提示|例题\d*)】|(?:注意|口诀|拓展|口头传唤|书面传唤)：)/)?.[0];
  const phrases = [...new Set([lead, ...(block.emphasis ?? [])].filter(Boolean))];
  const pattern = phrases.length
    ? new RegExp(`(${phrases.map((phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g")
    : null;
  const starts = [0];
  for (const phrase of block.breakBefore ?? []) {
    const index = block.text.indexOf(phrase, starts.at(-1) + 1);
    if (index > 0) starts.push(index);
  }
  for (const [part, start] of starts.entries()) {
    const text = block.text.slice(start, starts[part + 1]);
    const line = starts.length === 1 ? element : document.createElement("span");
    if (line !== element) {
      line.className = "reading-clause";
      element.append(line);
    }
    const pieces = pattern ? text.split(pattern) : [text];
    pieces.forEach((piece, index) => {
      if (index % 2 === 0) {
        if (piece) line.append(piece);
        return;
      }
      const marked = document.createElement("strong");
      if (lead === piece && part === 0 && index === 1 && pieces[0] === "") marked.className = "reading-lead";
      marked.textContent = piece;
      line.append(marked);
    });
  }
}

function renderTable(block) {
  const table = document.createElement("table");
  table.className = "reading-table";
  if (block.title) table.createCaption().textContent = block.title;
  const headings = table.createTHead().insertRow();
  for (const label of block.table.headers) {
    const header = document.createElement("th");
    header.scope = "col";
    header.textContent = label;
    headings.append(header);
  }
  const body = table.createTBody();
  for (const row of block.table.rows) {
    const item = body.insertRow();
    row.forEach((value, index) => {
      const cell = item.insertCell();
      cell.dataset.label = block.table.headers[index];
      cell.textContent = value || "—";
      if (index > 0 && block.table.barScale) {
        const bar = document.createElement("span");
        bar.className = "reading-table-bar";
        bar.dataset.series = String(index);
        bar.style.width = `${Number(value) / block.table.barScale * 100}%`;
        bar.setAttribute("aria-hidden", "true");
        cell.append(bar);
      }
    });
  }
  if (block.table.layout === "grid") {
    table.classList.add("reading-table-grid");
    const scroll = document.createElement("div");
    scroll.className = "reading-table-scroll";
    scroll.tabIndex = 0;
    scroll.setAttribute("role", "region");
    scroll.setAttribute("aria-label", block.title);
    scroll.append(table);
    return scroll;
  }
  return table;
}

function renderBranches(branches, headingLevel) {
  const list = document.createElement("ul");
  list.className = "note-branches";
  list.setAttribute("role", "list");
  for (const branch of branches) {
    const item = document.createElement("li");
    const label = document.createElement(branch.branches || branch.tone ? "strong" : "span");
    label.className = "note-branch-label";
    label.textContent = branch.label;
    if (branch.tone) label.dataset.tone = branch.tone;
    item.append(label);
    if (branch.body?.length) {
      const content = document.createElement("div");
      content.className = "note-branch-body";
      renderText(content, branch.body, headingLevel);
      item.append(content);
    }
    if (branch.branches) item.append(renderBranches(branch.branches, headingLevel));
    list.append(item);
  }
  return list;
}

function renderNoteRange(range) {
  const figure = document.createElement("figure");
  figure.className = "note-range";
  const caption = document.createElement("figcaption");
  caption.textContent = range.title;
  figure.append(caption);
  for (const band of range.bands) {
    const row = document.createElement("div");
    row.className = "note-range-band";
    const label = document.createElement("div");
    label.className = "note-range-label";
    const name = document.createElement("strong");
    const amount = document.createElement("span");
    name.textContent = band.label;
    amount.textContent = band.amount;
    label.append(name, amount);
    const track = document.createElement("div");
    track.className = "note-range-track";
    track.setAttribute("aria-hidden", "true");
    const bar = document.createElement("div");
    bar.className = "note-range-bar";
    bar.style.width = `${band.to / range.max * 100}%`;
    track.append(bar);
    const description = document.createElement("span");
    description.className = "note-range-description";
    description.textContent = band.description;
    row.append(label, track, description);
    figure.append(row);
  }
  const axis = document.createElement("div");
  axis.className = "note-range-axis";
  for (const number of range.ticks) {
    const tick = document.createElement("span");
    tick.textContent = number;
    tick.style.left = `${number / range.max * 100}%`;
    axis.append(tick);
  }
  figure.append(axis);
  if (range.detail) {
    const detail = document.createElement("p");
    detail.className = "note-range-detail";
    detail.textContent = range.detail;
    figure.append(detail);
  }
  return figure;
}

function renderSteps(block, headingLevel) {
  const element = document.createElement("section");
  element.className = "reading-sequence";
  if (block.title) {
    const heading = document.createElement(`h${headingLevel}`);
    heading.textContent = block.title;
    element.append(heading);
  }
  const list = document.createElement("ol");
  list.className = block.numbered ? "numbered-steps" : "flow-steps";
  if (block.noteFlow) list.classList.add("note-flow");
  if (block.horizontal) list.classList.add("note-flow-horizontal");
  for (const step of block.steps) {
    const item = document.createElement("li");
    item.textContent = step;
    list.append(item);
  }
  element.append(list);
  return element;
}

function renderNoteTransfers(transfers) {
  const list = document.createElement("ul");
  list.className = "note-transfers";
  list.setAttribute("role", "list");
  for (const { from, to, amount, status, fulfilled } of transfers) {
    const item = document.createElement("li");
    const sender = document.createElement("span");
    const receiver = document.createElement("span");
    const arrow = document.createElement("span");
    const caption = document.createElement("strong");
    const direction = document.createElement("span");
    sender.textContent = from;
    receiver.textContent = to;
    arrow.className = "note-transfer-arrow";
    direction.className = "visually-hidden";
    direction.textContent = "支付";
    arrow.append(direction, amount);
    caption.textContent = status;
    caption.className = "note-transfer-status";
    if (!fulfilled) caption.dataset.tone = "accent";
    item.append(sender, arrow, receiver, caption);
    list.append(item);
  }
  return list;
}

function renderText(parent, blocks, headingLevel = 3) {
  const fragment = document.createDocumentFragment();
  for (const block of blocks) {
    let element;
    const detail = topics.get(block.topic);
    const detailHeadingLevel = detail ? Math.min(6, detail.depth + 3) : headingLevel;
    const useTextAsTitle = detail && block.text === detail.title;
    if (detail && !block.entry && !useTextAsTitle) fragment.append(topicHeading(detail));
    if (block.section) {
      const topic = topics.get(block.section);
      headingLevel = Math.min(6, topic.depth + 3);
      element = topicHeading(topic, block.text);
    } else if (useTextAsTitle) {
      element = topicHeading(detail);
    } else if (block.table) {
      element = renderTable(block);
    } else if (block.branches) {
      element = renderBranches(block.branches, headingLevel);
      if (block.comparison) element.classList.add("note-branches-compare");
    } else if (block.range) {
      element = renderNoteRange(block.range);
    } else if (block.transfers) {
      element = renderNoteTransfers(block.transfers);
    } else if (block.steps) {
      element = renderSteps(block, headingLevel);
    } else if (block.image) {
      element = renderFigure(block);
    } else if (block.entry !== undefined) {
      element = document.createElement("section");
      element.className = "table-entry";
      const content = document.createElement("div");
      const heading = detail ? topicHeading(detail, block.entry) : document.createElement(`h${headingLevel}`);
      if (!detail) heading.textContent = block.entry;
      if (block.entry) element.append(heading);
      renderText(content, block.body, detail ? detailHeadingLevel : Math.min(6, headingLevel + 1));
      element.append(content);
    } else if (block.cells) {
      element = document.createElement("div");
      element.className = `table-row${block.header ? " table-header" : ""}`;
      element.style.setProperty("--cell-count", block.cells.length);
      if (block.labels) element.classList.add("labeled-cells");
      for (const [index, blocks] of block.cells.entries()) {
        const cell = document.createElement("div");
        renderText(cell, blocks, headingLevel);
        if (block.labels?.[index] && index > 0) {
          const label = document.createElement("span");
          label.className = "mobile-cell-label";
          label.textContent = block.labels[index];
          cell.prepend(label);
        }
        element.append(cell);
      }
    } else if (block.columns) {
      element = document.createElement("div");
      element.className = block.comparison ? "comparison columns" : "columns";
      for (const column of block.columns) {
        if (!column.body.length) continue;
        const section = document.createElement("section");
        const heading = document.createElement(`h${headingLevel}`);
        const content = document.createElement("div");
        heading.textContent = column.title;
        heading.className = "column-heading";
        renderText(content, column.body, Math.min(6, headingLevel + 1));
        section.append(heading, content);
        element.append(section);
      }
    } else if (block.text !== undefined) {
      element = document.createElement(block.heading ? `h${headingLevel}` : "p");
      if (block.heading) element.className = "paragraph-heading";
      if (block.option) element.className = "answer-option";
      if (block.conclusion) element.classList.add("note-conclusion");
      setParagraphText(element, block);
    }
    if (element) fragment.append(element);
    if (block.sourceCheck) {
      const link = createPageLink(block.sourceLabel ?? "此处原文待校 · 对照 PDF", currentPage, null, "original");
      link.className = "reading-source-link";
      fragment.append(link);
    }
    if (block.notes) {
      renderNotes(block.notes, fragment, detail ? detailHeadingLevel : Math.min(6, headingLevel + 1), element);
    }
  }
  parent.replaceChildren(fragment);
}

function asset(page, suffix = "") {
  return `${pagesDirectory}${String(page).padStart(2, "0")}${suffix}.webp`;
}

function openImage(title, source) {
  elements["source-title"].textContent = title;
  elements["source-image"].alt = title;
  elements["source-image"].src = source;
  elements["source-link"].href = source;
  setImageZoom(false);
  elements["source-detail"].scrollTo(0, 0);
  elements["source-dialog"].showModal();
  elements["source-dialog"].scrollTop = 0;
}

function setImageZoom(enlarged) {
  elements["source-detail"].classList.toggle("enlarged", enlarged);
  elements["source-enlarge"].textContent = enlarged ? "缩小" : "放大";
  elements["source-enlarge"].setAttribute("aria-pressed", String(enlarged));
  if (!enlarged) elements["source-detail"].scrollTo(0, 0);
}

function loadScript(name) {
  if (!pageScripts.has(name)) {
    pageScripts.set(name, new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `${pagesDirectory}reading/${name}.js?v=11`;
      script.onload = resolve;
      script.onerror = () => {
        pageScripts.delete(name);
        script.remove();
        reject(new Error(`无法载入 ${name}`));
      };
      document.head.append(script);
    }));
  }
  return pageScripts.get(name);
}

function renderOriginal() {
  const image = elements["original-page"];
  image.src = asset(currentPage);
  image.alt = `第 ${currentPage} 页 PDF 原页，含正文及左右手写批注`;

  const headings = notebook.contents.filter((topic) => topic.page === currentPage).map((topic) => {
    const heading = document.createElement(`h${Math.min(6, topic.depth + 2)}`);
    heading.className = "visually-hidden source-anchor";
    heading.id = topic.id;
    heading.tabIndex = -1;
    heading.style.top = `${(topic.sourceY / originalHeight) * 100}%`;
    heading.textContent = topic.title;
    return heading;
  });
  elements["source-anchors"].replaceChildren(...headings);
}

function sizeOriginal(centerOnBody = false, sourceX) {
  const scroll = elements["source-scroll"];
  if (!scroll.clientWidth) return;

  const canvas = elements["source-canvas"];
  const viewportWidth = scroll.clientWidth;
  const bodyWidth = Math.min(680, Math.max(450, viewportWidth - 96));
  const defaultWidth = Math.round(bodyWidth * originalWidth / originalBody.width);
  const nextWidth = sourceWidth === "fit" ? viewportWidth : Math.max(viewportWidth, sourceWidth ?? defaultWidth);
  const center = centerOnBody || !canvas.offsetWidth
    ? (sourceX ?? (originalBody.left + originalBody.width / 2)) / originalWidth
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
  if (open) revealContentsTopic();
  elements.sidebar.classList.toggle("open", open);
  elements["toggle-contents"].setAttribute("aria-expanded", String(open));
  if (open) contentsLinks.get(currentTopic?.id)?.scrollIntoView({ block: "nearest" });
}

function measureTopbar() {
  document.documentElement.style.setProperty("--topbar-height", `${elements.topbar.offsetHeight}px`);
}

async function readLocation({ focus = false } = {}) {
  const version = ++renderVersion;
  const params = new URL(location.href).searchParams;
  const requested = Number(params.get("page"));
  currentPage = Number.isInteger(requested) && requested >= 1 && requested <= notebook.pageCount ? requested : 1;
  currentView = params.get("view") === "original" ? "original" : "text";
  const requestedTopic = topics.get(params.get("section"));
  const exactTopic = requestedTopic?.page === currentPage ? requestedTopic : null;
  const openingTopic = notebook.contents.find((topic) => !topic.detail && topic.page === currentPage && topic.sourceY < 205);
  const continuedTopic = notebook.contents.findLast((item) => !item.detail && item.page < currentPage);
  const firstDetail = notebook.contents.find((item) => item.detail && item.page === currentPage && item.sourceY < 205);
  currentTopic = exactTopic ?? openingTopic ?? firstDetail ?? continuedTopic;
  const label = currentTopic?.title;

  document.title = label ? `${label} · ${part.title}` : part.title;
  elements["page-number"].textContent = `第 ${currentPage} 页 / 共 ${notebook.pageCount} 页`;
  const context = exactTopic?.title ?? (continuedTopic && !openingTopic ? `接上页 · ${continuedTopic.title}` : "");
  elements["page-context"].hidden = !context;
  elements["page-context"].textContent = context;
  elements["page-input"].value = currentPage;
  elements.previous.disabled = currentPage === 1;
  elements.next.disabled = currentPage === notebook.pageCount;

  for (const [id, link] of contentsLinks) {
    const topic = topics.get(id);
    link.href = pageLink(topic.page, topic.id);
    if (id === currentTopic?.id) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }
  revealContentsTopic();

  const original = currentView === "original";
  elements["original-view"].href = pageLink(currentPage, exactTopic?.id, "original");
  elements["text-view"].href = pageLink(currentPage, exactTopic?.id, "text");
  elements["original-view"].setAttribute("aria-current", original ? "page" : "false");
  elements["text-view"].setAttribute("aria-current", original ? "false" : "page");
  elements["original-reader"].hidden = !original;
  elements["text-reader"].hidden = original;
  elements["search-panel"].hidden = true;
  elements.reader.hidden = false;
  if (focus) setContentsOpen(false);
  if (original) {
    elements["body-text"].replaceChildren();
    renderOriginal();
  } else {
    elements["source-anchors"].replaceChildren();
    const text = elements["body-text"];
    const status = elements["transcription-status"];
    const pageNumber = currentPage;
    if (!window.verbatimPages[pageNumber]) {
      status.hidden = true;
      text.textContent = "正在加载文字整理稿…";
      text.setAttribute("aria-busy", "true");
      try {
        await loadScript(String(pageNumber).padStart(2, "0"));
      } catch {
        if (version !== renderVersion) return;
        text.textContent = "文字整理稿加载失败。";
        text.append(createPageLink("查看 PDF 原页", pageNumber, exactTopic?.id, "original"));
        text.setAttribute("aria-busy", "false");
        return;
      }
    }
    if (version !== renderVersion) return;
    noteReferenceCount = 0;
    const reading = window.verbatimPages[pageNumber];
    status.hidden = !reading.transcriptionPending;
    renderText(text, reading.body, continuedTopic ? continuedTopic.depth + 3 : 3);
    text.setAttribute("aria-busy", "false");
  }
  measureTopbar();
  if (original) sizeOriginal(true, exactTopic?.sourceX);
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

async function runSearch() {
  const query = compact(elements.search.value);
  const results = document.createDocumentFragment();
  if (!query) return;
  const version = ++renderVersion;
  elements.reader.hidden = true;
  elements["search-panel"].hidden = false;
  elements["search-results"].textContent = "正在搜索…";
  try {
    await loadScript("search");
  } catch {
    if (version === renderVersion) elements["search-results"].textContent = "搜索索引加载失败，请重试。";
    return;
  }
  if (version !== renderVersion) return;

  for (const item of notebook.contents) {
    if (compact(item.title).includes(query)) {
      const result = document.createElement("li");
      result.append(createPageLink(`${item.title} · 第 ${item.page} 页`, item.page, item.id));
      results.append(result);
    }
  }

  window.verbatimSearch.forEach((page, index) => {
    const pageNumber = index + 1;
    const match = page.find((text) => compact(text).includes(query));
    if (!match) return;
    const result = document.createElement("li");
    const line = document.createElement("p");
    const matchOffset = Math.max(0, match.toLowerCase().indexOf(query) - 30);
    line.textContent = `${matchOffset ? "…" : ""}${match.slice(matchOffset, matchOffset + 145)}`;
    result.append(createPageLink(`第 ${pageNumber} 页`, pageNumber, null), line);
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
  openImage(`第 ${currentPage} 页 · PDF 原页`, asset(currentPage));
});
elements["source-enlarge"].addEventListener("click", () => {
  setImageZoom(elements["source-enlarge"].getAttribute("aria-pressed") !== "true");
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

elements["page-input"].max = notebook.pageCount;
elements["total-pages"].textContent = `/ ${notebook.pageCount}`;
makeContents();
new ResizeObserver(measureTopbar).observe(elements.topbar);
readLocation();
