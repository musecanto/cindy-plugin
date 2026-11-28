// Select-only combobox. The list expands in the document so the host can resize its webview.
function choiceField(parent, { id, label, options, value, placeholder, choose }) {
  const group = document.createElement("div");
  group.className = "choice";
  const caption = document.createElement("label");
  caption.htmlFor = id;
  caption.textContent = label;
  const trigger = document.createElement("button");
  trigger.id = id;
  trigger.type = "button";
  trigger.className = "choice-trigger";
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-expanded", "false");
  const list = document.createElement("div");
  list.id = id + "-options";
  list.className = "choice-list";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", label);
  list.hidden = true;
  trigger.setAttribute("aria-controls", list.id);
  group.append(caption, trigger, list);
  parent.append(group);
  let selected = options.findIndex((option) => option.value === value);
  let active = -1;
  let search = "",
    typedAt = 0;
  const rows = options.map((option, index) => {
    const row = document.createElement("div");
    row.id = list.id + "-" + index;
    row.className = "choice-option";
    row.setAttribute("role", "option");
    const title = document.createElement("span");
    title.textContent = option.label;
    row.append(title);
    if (option.detail) {
      const detail = document.createElement("small");
      detail.textContent = option.detail;
      row.append(detail);
    }
    row.onmousedown = (event) => event.preventDefault();
    row.onclick = () => commit(index);
    list.append(row);
    return row;
  });
  function showSelection() {
    trigger.textContent = options[selected]?.label ?? placeholder;
    rows.forEach((row, index) => row.setAttribute("aria-selected", String(index === selected)));
  }
  function highlight(index) {
    if (!rows[index]) return;
    rows[active]?.classList.remove("active");
    active = index;
    rows[active].classList.add("active");
    trigger.setAttribute("aria-activedescendant", rows[active].id);
    rows[active].scrollIntoView({ block: "nearest" });
  }
  function close() {
    list.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-activedescendant");
    search = "";
  }
  function open() {
    list.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    highlight(Math.max(0, selected));
  }
  function commit(index) {
    close();
    trigger.focus({ preventScroll: true });
    if (index === selected || !options[index]) return;
    // Browse requests replace the view on success. Keep the old selection on failure.
    if (choose(options[index].value) === true) {
      selected = index;
      showSelection();
    }
  }
  trigger.onclick = () => (list.hidden ? open() : close());
  trigger.onblur = close;
  trigger.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.isComposing) return;
    const wasOpen = !list.hidden;
    if (event.key === "Escape" && wasOpen) {
      event.stopPropagation();
      close();
    } else if (["Enter", " "].includes(event.key)) {
      if (wasOpen) commit(active);
      else open();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      if (!wasOpen) open();
      if (event.key === "Home") highlight(0);
      if (event.key === "End") highlight(options.length - 1);
      if (wasOpen && event.key === "ArrowDown") highlight(Math.min(options.length - 1, active + 1));
      if (wasOpen && event.key === "ArrowUp") highlight(Math.max(0, active - 1));
    } else if (event.key.length === 1 && !event.altKey) {
      if (!wasOpen) open();
      const now = Date.now();
      search = (now - typedAt < 700 ? search : "") + event.key.toLocaleLowerCase();
      typedAt = now;
      const found = options.findIndex((option) =>
        [option.label, option.value].some((text) => text.toLocaleLowerCase().startsWith(search)),
      );
      if (found >= 0) highlight(found);
    } else return;
    event.preventDefault();
  };
  showSelection();
}
