// Seletor de mês com visual próprio.
// Só cuida da aparência: o <select> original continua no lugar (escondido) e
// segue sendo a fonte do mês. Ao escolher um mês aqui, o valor é posto no
// <select> e é disparado o mesmo evento "change" de antes.

const MONTHS_SHORT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const valueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(key, delta) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function enhance(select) {
  if (select.dataset.monthPicker) return;
  select.dataset.monthPicker = "1";
  const pill = select.closest(".month-pill");
  if (!pill) return;
  pill.classList.add("is-enhanced");
  select.classList.add("mp-native");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");

  const label = select.getAttribute("aria-label") || "Mês";
  const root = document.createElement("div");
  root.className = "mp";
  root.innerHTML = `
    <button type="button" class="mp-step" data-step="-1" aria-label="Mês anterior">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <button type="button" class="mp-current" aria-haspopup="dialog" aria-expanded="false" title="Escolher mês"></button>
    <button type="button" class="mp-step" data-step="1" aria-label="Próximo mês">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <div class="mp-pop" role="dialog" aria-label="${label}" hidden>
      <div class="mp-year">
        <button type="button" class="mp-year-step" data-year="-1" aria-label="Ano anterior">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <strong class="mp-year-label"></strong>
        <button type="button" class="mp-year-step" data-year="1" aria-label="Próximo ano">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
      <div class="mp-grid"></div>
      <button type="button" class="mp-today">Ir para o mês atual</button>
    </div>`;
  pill.appendChild(root);

  const current = root.querySelector(".mp-current");
  const pop = root.querySelector(".mp-pop");
  const grid = root.querySelector(".mp-grid");
  const yearLabel = root.querySelector(".mp-year-label");
  const todayBtn = root.querySelector(".mp-today");
  let viewYear = new Date().getFullYear();

  const available = () => new Set([...select.options].map((o) => o.value));
  const years = () => [...available()].map((v) => Number(v.slice(0, 4))).filter(Boolean);

  function choose(value) {
    if (!available().has(value) || value === select.value) return;
    valueDesc.set.call(select, value);
    render();
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function renderGrid() {
    const avail = available();
    const ys = years();
    const selected = select.value;
    const today = todayKey();
    yearLabel.textContent = viewYear;
    root.querySelector('[data-year="-1"]').disabled = !ys.some((y) => y < viewYear);
    root.querySelector('[data-year="1"]').disabled = !ys.some((y) => y > viewYear);
    grid.innerHTML = MONTHS_SHORT.map((name, i) => {
      const value = `${viewYear}-${String(i + 1).padStart(2, "0")}`;
      const cls = ["mp-month"];
      if (value === selected) cls.push("is-selected");
      if (value === today) cls.push("is-today");
      return `<button type="button" class="${cls.join(" ")}" data-value="${value}"${avail.has(value) ? "" : " disabled"}${value === selected ? ' aria-current="true"' : ""}>${name}</button>`;
    }).join("");
    todayBtn.hidden = !avail.has(today) || today === selected;
  }

  function render() {
    const opt = select.selectedOptions[0];
    current.textContent = opt ? opt.textContent : "Escolher mês";
    const value = select.value;
    const avail = available();
    root.querySelector('[data-step="-1"]').disabled = !value || !avail.has(shiftMonth(value, -1));
    root.querySelector('[data-step="1"]').disabled = !value || !avail.has(shiftMonth(value, 1));
    if (!pop.hidden) renderGrid();
  }

  function open() {
    viewYear = Number((select.value || todayKey()).slice(0, 4));
    pop.hidden = false;
    current.setAttribute("aria-expanded", "true");
    renderGrid();
    (grid.querySelector(".is-selected") || grid.querySelector("button:not([disabled])"))?.focus();
  }

  function close(returnFocus) {
    if (pop.hidden) return;
    pop.hidden = true;
    current.setAttribute("aria-expanded", "false");
    if (returnFocus) current.focus();
  }

  current.addEventListener("click", () => (pop.hidden ? open() : close()));
  root.querySelectorAll(".mp-step").forEach((btn) =>
    btn.addEventListener("click", () => choose(shiftMonth(select.value, Number(btn.dataset.step))))
  );
  root.querySelectorAll(".mp-year-step").forEach((btn) =>
    btn.addEventListener("click", () => {
      viewYear += Number(btn.dataset.year);
      renderGrid();
    })
  );
  grid.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-value]");
    if (!btn || btn.disabled) return;
    choose(btn.dataset.value);
    close(true);
  });
  grid.addEventListener("keydown", (event) => {
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
    if (!(event.key in moves)) return;
    const buttons = [...grid.querySelectorAll("button")];
    let i = buttons.indexOf(document.activeElement);
    if (i < 0) return;
    event.preventDefault();
    do { i += moves[event.key]; } while (buttons[i] && buttons[i].disabled);
    buttons[i]?.focus();
  });
  todayBtn.addEventListener("click", () => {
    choose(todayKey());
    close(true);
  });
  document.addEventListener("click", (event) => {
    if (!root.contains(event.target)) close(false);
  });
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !pop.hidden) {
      event.stopPropagation();
      close(true);
    }
  });

  // O app às vezes muda o mês direto no <select> (sem evento): acompanha isso.
  Object.defineProperty(select, "value", {
    configurable: true,
    get() { return valueDesc.get.call(this); },
    set(v) { valueDesc.set.call(this, v); render(); },
  });
  select.addEventListener("change", render);
  new MutationObserver(render).observe(select, { childList: true, subtree: true });
  render();
}

document.querySelectorAll("select.month-select").forEach(enhance);
