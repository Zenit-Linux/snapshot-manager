"use strict";
// Wszystkie dane z API trafiają do DOM wyłącznie przez textContent (opisy snapshotów to dane użytkownika).
const $ = (id) => document.getElementById(id);
let csrf = "";
let snapshots = [];
let busy = false;

async function api(path, body) {
  const opt = body === undefined
    ? { credentials: "same-origin" }
    : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-SM-CSRF": csrf }, body: JSON.stringify(body) };
  const r = await fetch(path, opt);
  if (r.status === 403) throw new Error("Sesja wygasła — uruchom ponownie GUI w terminalu.");
  const j = await r.json();
  if (j.ok === false) throw new Error(j.error || "Błąd");
  return j;
}

function toast(msg, err) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "show" + (err ? " err" : "");
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (t.className = ""), err ? 6000 : 2800);
}

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

function cfgName() { return $("config").value; }

async function run(label, fn) {
  if (busy) return;
  busy = true;
  document.body.style.cursor = "progress";
  try { return await fn(); }
  catch (e) { toast(label + ": " + e.message, true); }
  finally { busy = false; document.body.style.cursor = ""; }
}

async function loadConfigs() {
  const j = await api("/api/configs", {});
  $("ver").textContent = "v" + j.version;
  const sel = $("config");
  const prev = sel.value;
  sel.replaceChildren();
  j.configs.forEach((c) => {
    const o = el("option", c.name + "  (" + c.subvolume + ")");
    o.value = c.name;
    sel.appendChild(o);
  });
  if (prev) sel.value = prev;
  window.__cfgs = j.configs;
  renderSpace();
}

function renderSpace() {
  const c = (window.__cfgs || []).find((x) => x.name === cfgName());
  if (!c) { $("space-text").textContent = "Brak konfiguracji — utwórz: snapshot-manager create-config root /"; return; }
  const used = 100 - c.free_percent;
  const f = $("bar-fill");
  f.style.width = used + "%";
  f.className = c.free_percent < 10 ? "crit" : c.free_percent < 25 ? "low" : "";
  $("space-text").textContent = "Wolne: " + c.free_percent + "% (" + c.free_text + ")" + (c.ready ? "" : " — brak katalogu snapshotów");
}

function render() {
  const body = $("rows");
  body.replaceChildren();
  $("empty").hidden = snapshots.length > 0;
  $("tbl").hidden = snapshots.length === 0;
  [...snapshots].reverse().forEach((s) => {
    const tr = el("tr");
    const cb = el("input"); cb.type = "checkbox"; cb.dataset.num = s.num; cb.disabled = s.active;
    cb.setAttribute("aria-label", "Zaznacz snapshot " + s.num);
    cb.addEventListener("change", updateDelete);
    const td0 = el("td"); td0.appendChild(cb); tr.appendChild(td0);
    const tdn = el("td", String(s.num), "num");
    if (s.active) tdn.appendChild(el("span", "aktywny", "tag active"));
    if (s.important) tdn.appendChild(el("span", "ważny", "tag imp"));
    tr.appendChild(tdn);
    tr.appendChild(el("td", s.type + (s.pre_num ? " (pre #" + s.pre_num + ")" : "")));
    tr.appendChild(el("td", s.date_text));
    tr.appendChild(el("td", s.cleanup || "—"));
    tr.appendChild(el("td", s.description || "—", "desc"));
    const act = el("td", undefined, "actions");
    const bRb = el("button", "Przywróć", "small"); bRb.disabled = s.active; bRb.addEventListener("click", () => rollbackDialog(s));
    const bEd = el("button", "Edytuj", "small"); bEd.addEventListener("click", () => editDialog(s));
    const bDel = el("button", "Usuń", "small danger"); bDel.disabled = s.active; bDel.addEventListener("click", () => del([s.num]));
    [bRb, bEd, bDel].forEach((b) => { act.appendChild(b); act.appendChild(document.createTextNode(" ")); });
    tr.appendChild(act);
    body.appendChild(tr);
  });
  $("all").checked = false;
  updateDelete();
}

function selected() { return [...document.querySelectorAll("#rows input[type=checkbox]:checked")].map((c) => Number(c.dataset.num)); }
function updateDelete() { $("btn-delete").disabled = selected().length === 0; }

async function refresh() {
  await run("Odświeżanie", async () => {
    await loadConfigs();
    if (!cfgName()) { snapshots = []; render(); return; }
    const j = await api("/api/snapshots", { config: cfgName() });
    snapshots = j.snapshots;
    render();
  });
}

async function del(nums) {
  if (!confirm("Usunąć snapshot(y): " + nums.map((n) => "#" + n).join(", ") + "?")) return;
  await run("Usuwanie", async () => {
    const j = await api("/api/delete", { config: cfgName(), nums });
    toast("Usunięto: " + j.deleted.length);
  });
  await refresh();
}

function openDialog(id) { const d = $(id); if (!d.open) d.showModal(); return d; }
function closeOn(id) { $(id).querySelectorAll(".cancel").forEach((b) => b.addEventListener("click", () => $(id).close())); }
["dlg-create", "dlg-edit", "dlg-rollback"].forEach(closeOn);

function editDialog(s) {
  $("e-num").textContent = "#" + s.num;
  $("e-desc").value = s.description;
  $("e-cleanup").value = s.cleanup || "none";
  $("e-important").checked = s.important;
  $("form-edit").onsubmit = async (ev) => {
    ev.preventDefault();
    $("dlg-edit").close();
    await run("Zapis", async () => {
      await api("/api/modify", { config: cfgName(), num: s.num, description: $("e-desc").value, cleanup: $("e-cleanup").value, important: $("e-important").checked });
      toast("Zapisano");
    });
    await refresh();
  };
  openDialog("dlg-edit");
}

async function rollbackDialog(s) {
  await run("Plan rollbacku", async () => {
    const p = await api("/api/rollback/plan", { config: cfgName(), num: s.num });
    $("r-num").textContent = "#" + s.num;
    $("r-info").textContent = s.date_text + (s.description ? " — " + s.description : "");
    $("r-mode").textContent = p.mode;
    $("r-steps").replaceChildren(...p.steps.map((x) => el("li", x)));
    $("r-warn").replaceChildren(...p.warnings.map((x) => el("li", x)));
    $("form-rollback").onsubmit = async (ev) => {
      ev.preventDefault();
      $("dlg-rollback").close();
      await run("Rollback", async () => {
        const r = await api("/api/rollback", { config: cfgName(), num: s.num, confirm: true });
        $("m-title").textContent = "Gotowe";
        $("m-text").textContent = r.message + " (snapshot bezpieczeństwa: #" + r.safety + ")";
        openDialog("dlg-msg");
      });
      await refresh();
    };
    openDialog("dlg-rollback");
  });
}

$("btn-create").addEventListener("click", () => { $("c-desc").value = ""; $("c-cleanup").value = "none"; $("c-important").checked = false; openDialog("dlg-create"); $("c-desc").focus(); });
$("form-create").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("dlg-create").close();
  await run("Tworzenie", async () => {
    const j = await api("/api/create", { config: cfgName(), description: $("c-desc").value, cleanup: $("c-cleanup").value, important: $("c-important").checked });
    toast("Utworzono snapshot #" + j.num);
  });
  await refresh();
});
$("btn-refresh").addEventListener("click", refresh);
$("btn-delete").addEventListener("click", () => del(selected()));
$("btn-cleanup").addEventListener("click", async () => {
  await run("Cleanup", async () => {
    const j = await api("/api/cleanup", { config: cfgName() });
    toast("Cleanup: usunięto " + (j.deleted.length + j.purged.length) + " element(ów)");
  });
  await refresh();
});
$("all").addEventListener("change", (e) => document.querySelectorAll("#rows input[type=checkbox]:not(:disabled)").forEach((c) => (c.checked = e.target.checked)) || updateDelete());
$("config").addEventListener("change", refresh);
$("quit").addEventListener("click", async () => {
  if (!confirm("Zamknąć serwer GUI?")) return;
  try { await api("/api/quit", {}); } catch (e) { /* serwer się zamyka */ }
  document.body.replaceChildren(el("p", "Serwer GUI zamknięty. Możesz zamknąć tę kartę."));
});

(async () => {
  try { csrf = (await api("/api/session")).csrf; } catch (e) { toast(e.message, true); return; }
  await refresh();
})();
