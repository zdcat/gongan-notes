const parts = await import("./parts.js?v=12");
const part = parts.catalog.find(({ id }) => id === new URL(location.href).searchParams.get("part"))
  ?? parts.catalog[0];
const picker = document.getElementById("part");

for (const { id, title } of parts.catalog) {
  picker.add(new Option(title, id, false, part.id === id));
}

picker.addEventListener("change", () => {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  if (picker.value !== "1") url.searchParams.set("part", picker.value);
  location.assign(url);
});

window.activePart = part;
document.getElementById("page-title").textContent = part.title;
try {
  await import(part.id === "1" ? "./notes.js?v=10" : `./volumes/${part.id}/notes.js?v=12`);
  await import("./reader.js?v=11");
} catch (error) {
  document.getElementById("original-reader").hidden = true;
  document.getElementById("text-reader").hidden = false;
  const body = document.getElementById("body-text");
  body.setAttribute("aria-busy", "false");
  body.textContent = "分册加载失败，请刷新页面后重试。";
  console.error(error);
}
