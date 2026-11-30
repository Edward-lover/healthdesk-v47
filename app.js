"use strict";

const byId = (id) => document.getElementById(id);
const connectionKey = "healthdesk.appwrite";
const demoKey = "healthdesk.demo.v1";
const demoModeKey = "healthdesk.preview";
const appointmentDialog = byId("appointment-dialog");
const appointmentForm = byId("appointment-form");
const connectionDialog = byId("connection-dialog");
const connectionForm = byId("connection-form");
const authDialog = byId("auth-dialog");
const authForm = byId("auth-form");
const accountButton = byId("account-button");
const signupButton = byId("signup-button");
const adminLabel = "clinic-admin";
const existingProject = {
  endpoint: "https://sgp.cloud.appwrite.io/v1",
  projectId: "6b0c425e0008e0c678ae",
  databaseId: "6b0c4cbf0015c63db588",
  tableId: "6b0c51d30024ccca011e",
  recordsTableId: "6b0db1ac00073f918bc9",
  functionId: "healthdesk-appointments",
};
const statuses = {
  requested: { label: "Requested", style: "mint" },
  scheduled: { label: "Confirmed", style: "lavender" },
  completed: { label: "Completed", style: "mint" },
  cancelled: { label: "Cancelled", style: "rose" },
  rejected: { label: "Rejected", style: "rose" },
};

const previewRequested = readStorage(demoModeKey) === true;
const config = readStorage(connectionKey) ??
  (!previewRequested && window.location.hostname === "healthdesk-v36.vercel.app" ? existingProject : null);
const demo = !config && previewRequested;
let account;
let tables;
let functions;
let user;
let rows = [];
let view = "overview";
let loading = false;
let loadFailed = false;
let authMode = "login";
let pendingView;
let editingRow = null;
let bookingId;
let updating = false;

function readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function localDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return [date.getFullYear(), month, day].join("-");
}

function notice(message = "") {
  const element = byId("notice");
  element.textContent = message;
  element.hidden = !message;
}

function formError(form, message = "") {
  const element = form.querySelector(".form-error");
  element.textContent = message;
  element.hidden = !message;
}

function errorMessage(error) {
  return error instanceof Error ? error.message : "Please try again.";
}

function setBusy(form, busy) {
  for (const button of form.querySelectorAll("button")) button.disabled = busy;
}

function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function renderRow(row, admin = false) {
  const date = new Date(`${row.date}T${row.time}`);
  const validDate = !Number.isNaN(date.valueOf());
  const card = makeElement("article", "", "appointment");
  const tile = makeElement("div", "", "date-tile");
  tile.setAttribute("aria-hidden", "true");
  tile.append(
    makeElement("span", validDate ? date.toLocaleDateString(undefined, { month: "short" }).toUpperCase() : "DATE"),
    makeElement("strong", validDate ? String(date.getDate()) : "—"),
  );
  const details = makeElement("div", "", "appointment-details");
  const caption = validDate
    ? date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "Date unavailable";
  details.append(makeElement("h3", row.title), makeElement("p", [caption, row.location].filter(Boolean).join(" · ")));
  if (row.reason) details.append(makeElement("p", row.reason, "appointment-reason"));
  const status = Object.hasOwn(statuses, row.status) ? statuses[row.status] : { label: "Unknown", style: "lavender" };
  card.append(tile, details, makeElement("span", status.label, `status ${status.style}`));
  const actions = makeElement("div", "", "appointment-actions");
  if (row.status === "requested") {
    if (admin) actions.append(appointmentAction("Confirm", () => changeStatus(row, "confirm")));
    else actions.append(appointmentAction("Edit", () => openAppointment(row)));
  }
  if (row.status === "scheduled" && admin) {
    actions.append(appointmentAction("Complete", () => changeStatus(row, "complete")));
  }
  if (["requested", "scheduled"].includes(row.status)) {
    actions.append(appointmentAction("Cancel", () => changeStatus(row, "cancel"), "danger"));
  }
  if (actions.childElementCount) card.append(actions);
  return card;
}

function appointmentAction(label, onClick, style = "secondary") {
  const button = makeElement("button", label, style);
  button.type = "button";
  button.disabled = updating;
  button.addEventListener("click", onClick);
  return button;
}

function isAdmin() {
  return user?.labels?.includes(adminLabel) === true;
}

function render() {
  for (const section of ["overview", "appointments", "records", "administration"]) {
    byId(section).hidden = view !== section;
  }
  for (const button of document.querySelectorAll("nav [data-view]")) {
    const active = button.dataset.view === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }

  const filter = byId("filter").value;
  const orderedRows = [...rows].sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
  const ownerRead = user && window.Appwrite.Permission.read(window.Appwrite.Role.user(user.$id));
  const visibleRows = orderedRows.filter((row) => (
    (filter === "all" || row.status === filter) && (!user || row.$permissions?.includes(ownerRead))
  ));
  if (isAdmin()) {
    const adminList = byId("admin-list");
    const adminMessage = loading ? "Loading appointment requests…" :
      loadFailed ? "Appointment requests could not be loaded." : "There are no appointment requests yet.";
    adminList.replaceChildren(...(orderedRows.length && !loading
      ? orderedRows.map((row) => renderRow(row, true))
      : [makeElement("p", adminMessage, "empty")]));
  }
  const list = byId("appointment-list");
  list.replaceChildren();
  if (visibleRows.length && !loading && !loadFailed) {
    list.append(...visibleRows.map(renderRow));
    return;
  }
  let message = filter === "all" ? "You don’t have any appointments yet." : "No appointments match this status.";
  if (loadFailed) message = "Appointments could not be loaded.";
  if (loading) message = "Loading appointments…";
  list.append(makeElement("p", message, "empty"));
}

function renderAccount() {
  accountButton.textContent = user ? "Log Out" : "Log In";
  signupButton.hidden = Boolean(user);
  byId("admin-nav").hidden = !isAdmin();
  byId("mode-label").hidden = !demo;
  byId("mode-label").textContent = "Demo · Saved in this browser";
}

async function listRows(tableId, filters = []) {
  const { Query } = window.Appwrite;
  const found = [];
  let cursor;
  while (true) {
    const queries = [...filters, Query.orderAsc("$id"), Query.limit(100)];
    if (cursor) queries.push(Query.cursorAfter(cursor));
    const page = await tables.listRows({ databaseId: config.databaseId, tableId, queries, total: false, ttl: 0 });
    found.push(...page.rows);
    if (page.rows.length < 100) return found;
    cursor = page.rows.at(-1).$id;
  }
}

async function refreshRows() {
  loading = true;
  loadFailed = false;
  render();
  try {
    rows = (await listRows(config.tableId)).map((row) => {
      if (!row.appointmentType) return row;
      return {
        ...row,
        title: `${row.appointmentType} Appointment`,
        type: row.appointmentType.toLowerCase(),
        date: row.appointmentDate?.slice(0, 10),
        time: row.appointmentTime,
        status: { Pending: "requested", Approved: "scheduled", Completed: "completed", Cancelled: "cancelled", Rejected: "rejected" }[row.status] ?? row.status,
      };
    });
  } catch (error) {
    rows = [];
    loadFailed = true;
    notice(`Couldn’t load appointments. ${errorMessage(error)}`);
  } finally {
    loading = false;
    render();
  }
}

async function refreshRecords() {
  const list = byId("records-list");
  if (!config?.recordsTableId) {
    list.replaceChildren(makeElement("p", demo
      ? "Your clinic records will appear here when the school clinic shares them."
      : "Connect the clinic’s Appwrite Medical Records table to view your records.", "empty"));
    if (!demo) list.append(appointmentAction("Appwrite Setup", () => byId("connection-button").click()));
    return;
  }
  if (!user) {
    list.replaceChildren(
      makeElement("p", "Log in to see the records your school clinic has shared with you.", "empty"),
      appointmentAction("Log In", () => openAuth("login", "records")),
    );
    return;
  }
  const session = user;
  list.replaceChildren(makeElement("p", "Loading medical records…", "empty"));
  try {
    const { Query } = window.Appwrite;
    const records = await listRows(config.recordsTableId, [Query.equal("userId", [session.$id])]);
    if (user !== session) return;
    const entries = records.filter((record) => record.userId === session.$id)
      .sort((a, b) => String(b.recordDate ?? b.date ?? b.$createdAt)
        .localeCompare(String(a.recordDate ?? a.date ?? a.$createdAt)));
    list.replaceChildren(...(entries.length ? entries.map((record) => {
      const card = makeElement("article", "", "record");
      card.append(makeElement("h2", record.recordType || record.title || "Clinic visit"));
      const recordDate = record.recordDate || record.date;
      if (recordDate) {
        const date = new Date(recordDate.length === 10 ? recordDate + "T12:00:00" : recordDate);
        if (!Number.isNaN(date.valueOf())) card.append(makeElement("p", date.toLocaleDateString()));
      }
      if (record.description || record.summary) {
        card.append(makeElement("p", record.description || record.summary, "appointment-reason"));
      }
      return card;
    }) : [makeElement("p", "Your clinic records will appear here when the school clinic shares them.", "empty")]));
  } catch {
    if (user !== session) return;
    list.replaceChildren(
      makeElement("p", "Medical records could not be loaded.", "empty"),
      appointmentAction("Try Again", refreshRecords),
    );
  }
}

function openAuth(mode = "login", destination) {
  authForm.reset();
  pendingView = destination;
  setAuthMode(mode);
  authDialog.showModal();
}

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === "signup";
  const admin = mode === "admin";
  byId("auth-title").textContent = admin ? "Admin Login" : registering ? "Create your Account" : "Welcome to HealthDesk";
  byId("auth-description").textContent = admin ? "Clinic Administrator" : registering ? "Register for HealthDesk" : "School Clinic Appointment System";
  byId("auth-submit").textContent = admin ? "Admin Login" : registering ? "Create Account" : "Login";
  byId("auth-toggle").textContent = registering ? "Log in" : "Create an account";
  byId("auth-toggle-prompt").textContent = registering ? "Already have an account?" : "Don't have an account?";
  byId("auth-toggle-row").hidden = admin;
  byId("admin-login-prompt").textContent = admin ? "Are you a student?" : "Clinic Administrator?";
  byId("admin-login").textContent = admin ? "Student Login" : "Admin Login";
  byId("signup-fields").hidden = !registering;
  byId("confirm-password-label").hidden = !registering;
  for (const key of ["name", "username", "studentId", "confirmPassword"]) {
    authForm.elements[key].required = registering;
    authForm.elements[key].disabled = !registering;
  }
  authForm.elements.password.autocomplete = registering ? "new-password" : "current-password";
  authForm.elements.password.minLength = registering ? 8 : 0;
  formError(authForm);
}

function openAppointment(row) {
  if (loading || updating) return;
  appointmentForm.reset();
  formError(appointmentForm);
  editingRow = row ?? null;
  bookingId = crypto.randomUUID();
  byId("appointment-dialog-title").textContent = row ? "Edit Appointment" : "Book an Appointment";
  byId("appointment-description").hidden = Boolean(row);
  byId("send-appointment").textContent = row ? "Save Changes" : "Send Appointment";
  const today = localDate(new Date());
  appointmentForm.elements.date.min = row ? "" : today;
  const defaults = row || { date: today };
  for (const key of ["type", "date", "time", "reason"]) {
    appointmentForm.elements[key].value = defaults[key] ?? "";
  }
  appointmentDialog.showModal();
}

function saveDemo(nextRows) {
  localStorage.setItem(demoKey, JSON.stringify(nextRows));
  rows = nextRows;
}

async function saveAppointment(data) {
  const editingId = editingRow?.$id;
  if (!config) {
    if (editingId) saveDemo(rows.map((row) => row.$id === editingId ? { ...row, ...data } : row));
    else saveDemo([...rows, { $id: bookingId, ...data }]);
    return;
  }

  const { type, date, time, reason } = data;
  await executeAppointment({ action: editingId ? "edit" : "book", id: editingId || bookingId, type, date, time, reason });
}

async function executeAppointment(body) {
  if (!config.functionId) throw new Error("Add the appointment function ID in Appwrite Setup.");
  const execution = await functions.createExecution({
    functionId: config.functionId,
    body: JSON.stringify(body),
    async: false,
    method: window.Appwrite.ExecutionMethod.POST,
    headers: { "content-type": "application/json" },
  });
  const response = JSON.parse(execution.responseBody || "{}");
  if (response.ok !== true) throw new Error(response.message || "The appointment service did not complete the request.");
}

async function changeStatus(row, action) {
  if (loading || updating) return;
  if (action === "cancel" && !window.confirm("Cancel this appointment?")) return;
  updating = true;
  accountButton.disabled = true;
  render();
  try {
    if (demo) saveDemo(rows.map((item) => item.$id === row.$id ? { ...item, status: "cancelled" } : item));
    else {
      await executeAppointment({ action, id: row.$id });
      await refreshRows();
    }
    if (!loadFailed) notice({ confirm: "Appointment confirmed.", cancel: "Appointment cancelled.", complete: "Appointment completed." }[action]);
  } catch (error) {
    notice(errorMessage(error));
  } finally {
    updating = false;
    accountButton.disabled = false;
    render();
  }
}

async function begin() {
  const sdk = window.Appwrite;
  renderAccount();
  if (!config) {
    rows = demo ? readStorage(demoKey) ?? [] : [];
    render();
    return;
  }

  loading = true;
  render();
  accountButton.disabled = true;
  signupButton.disabled = true;
  try {
    if (!sdk) throw new Error("The Appwrite SDK could not load.");
    const client = new sdk.Client().setEndpoint(config.endpoint).setProject(config.projectId);
    account = new sdk.Account(client);
    tables = new sdk.TablesDB(client);
    functions = new sdk.Functions(client);
    user = await account.get();
    await refreshRows();
  } catch (error) {
    if (error.code !== 401) notice(`Couldn’t connect to Appwrite. ${errorMessage(error)}`);
  } finally {
    accountButton.disabled = false;
    signupButton.disabled = false;
    loading = false;
    renderAccount();
    render();
  }
}

function showView(nextView) {
  view = nextView;
  render();
  byId(`${nextView}-title`).focus();
  if (view === "records") void refreshRecords();
}

byId("filter").addEventListener("change", render);

for (const button of document.querySelectorAll("[data-view]")) {
  button.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (loading && !user) return;
    const nextView = button.dataset.view;
    if (nextView === "administration" && !isAdmin()) return;
    if (nextView === "appointments" && !demo && !user) {
      openAuth("login", nextView);
      return;
    }
    showView(nextView);
  });
}
for (const button of document.querySelectorAll("[data-add]")) {
  button.addEventListener("click", () => openAppointment());
}
for (const button of document.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => button.closest("dialog").close());
}
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("cancel", (event) => {
    if (dialog.querySelector("button[type=submit]:disabled")) event.preventDefault();
  });
}

byId("connection-button").addEventListener("click", () => {
  const settings = !config || config.projectId === existingProject.projectId
    ? { ...existingProject, ...config }
    : config;
  for (const key of ["endpoint", "projectId", "databaseId", "tableId", "recordsTableId", "functionId"]) {
    connectionForm.elements[key].value = settings[key] ?? "";
  }
  formError(connectionForm);
  connectionDialog.showModal();
});

connectionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  formError(connectionForm);
  const values = Object.fromEntries(new FormData(connectionForm));
  try {
    const url = new URL(values.endpoint);
    if (url.username || url.password || url.search || url.hash ||
        (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) ||
        !/^\/v1\/?$/.test(url.pathname)) {
      throw new Error("Enter an Appwrite API endpoint ending in /v1. Use HTTPS for hosted projects.");
    }
    const saved = { endpoint: url.href.replace(/\/$/, "") };
    for (const key of ["projectId", "databaseId", "tableId", "recordsTableId", "functionId"]) {
      saved[key] = values[key].trim();
      if (["recordsTableId", "functionId"].includes(key) && !saved[key]) continue;
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/.test(saved[key])) {
        throw new Error("Enter valid Appwrite project, database, and table IDs.");
      }
    }
    localStorage.setItem(connectionKey, JSON.stringify(saved));
    localStorage.removeItem(demoModeKey);
    window.location.reload();
  } catch (error) {
    formError(connectionForm, errorMessage(error));
  }
});

byId("demo-button").addEventListener("click", async () => {
  setBusy(connectionForm, true);
  try {
    if (user) await account.deleteSession({ sessionId: "current" });
    localStorage.removeItem(connectionKey);
    localStorage.setItem(demoModeKey, "true");
    window.location.reload();
  } catch (error) {
    formError(connectionForm, errorMessage(error));
    setBusy(connectionForm, false);
  }
});

accountButton.addEventListener("click", async () => {
  if (loading) return;
  if (!user) {
    openAuth();
    return;
  }
  accountButton.disabled = true;
  try {
    await account.deleteSession({ sessionId: "current" });
    user = null;
    rows = [];
    byId("records-list").replaceChildren();
    byId("admin-list").replaceChildren();
    loadFailed = false;
    view = "overview";
    notice("Logged out.");
    renderAccount();
    render();
  } catch (error) {
    notice(`Couldn’t sign out. ${errorMessage(error)}`);
  } finally {
    accountButton.disabled = false;
  }
});

signupButton.addEventListener("click", () => openAuth("signup"));
byId("auth-toggle").addEventListener("click", () => setAuthMode(authMode === "signup" ? "login" : "signup"));
byId("admin-login").addEventListener("click", () => {
  const admin = authMode !== "admin";
  authForm.reset();
  setAuthMode(admin ? "admin" : "login");
  if (admin) authForm.elements.email.value = "admin@gmail.com";
});
authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!account) {
    formError(authForm, "Account access is temporarily unavailable. Please try again later.");
    return;
  }
  const { email, password, name, username, studentId, confirmPassword } = Object.fromEntries(new FormData(authForm));
  const registering = authMode === "signup";
  setBusy(authForm, true);
  formError(authForm);
  try {
    if (registering) {
      if (!name.trim() || !studentId.trim()) throw new Error("Enter your full name and student ID.");
      if (password !== confirmPassword) throw new Error("The passwords do not match.");
      try {
        await account.create({ userId: window.Appwrite.ID.unique(), email, password, name: name.trim() });
      } catch (error) {
        // A retry can finish saving a profile after the account was created.
        if (error.type !== "user_already_exists") throw error;
      }
    }
    await account.createEmailPasswordSession({ email, password });
    try {
      const signedIn = await account.get();
      if (authMode === "admin" && !signedIn.labels?.includes(adminLabel)) {
        throw new Error("This account does not have administration access.");
      }
      if (registering) {
        if (signedIn.prefs?.studentId) throw new Error("This account is already registered. Log in to continue.");
        await account.updatePrefs({ prefs: { ...signedIn.prefs, username: username.toLowerCase(), studentId: studentId.trim() } });
      }
      user = signedIn;
    } catch (error) {
      await account.deleteSession({ sessionId: "current" }).catch(() => {});
      throw error;
    }
    authForm.reset();
    authDialog.close();
    notice("");
    renderAccount();
    accountButton.disabled = true;
    if (authMode === "admin") showView("administration");
    else if (pendingView || view === "records") showView(pendingView || "records");
    await refreshRows();
  } catch (error) {
    formError(authForm, errorMessage(error));
  } finally {
    setBusy(authForm, false);
    accountButton.disabled = false;
  }
});

appointmentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!demo && !user) {
    openAuth();
    return;
  }
  const { type, date, time, reason } = Object.fromEntries(new FormData(appointmentForm));
  const title = { public: "Public Appointment", private: "Private Appointment" }[type];
  if (!title || !reason.trim()) {
    formError(appointmentForm, "Select an appointment type and enter a reason.");
    return;
  }
  if (new Date(`${date}T${time}:00+08:00`) <= new Date()) {
    formError(appointmentForm, "Choose a date and time in the future (Philippine time).");
    return;
  }
  const data = {
    title: editingRow && !editingRow.type ? editingRow.title : title,
    location: editingRow?.location ?? "School Clinic",
    status: editingRow?.status ?? "requested",
    type, date, time, reason: reason.trim(),
  };
  const editing = Boolean(editingRow);
  setBusy(appointmentForm, true);
  formError(appointmentForm);
  try {
    await saveAppointment(data);
    appointmentDialog.close();
    showView("appointments");
    notice(editing ? "Appointment updated." : demo ? "Demo appointment saved." : "Appointment request sent.");
    if (config) await refreshRows();
    else render();
  } catch (error) {
    formError(appointmentForm, errorMessage(error));
  } finally {
    setBusy(appointmentForm, false);
  }
});

void begin();

const installButton = byId("install-app");
const installHelp = byId("install-help");
let installPrompt;

function syncInstallButton() {
  installButton.hidden = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installHelp.hidden = true;
  installButton.setAttribute("aria-expanded", "false");
});

window.addEventListener("appinstalled", () => {
  installPrompt = undefined;
  installButton.hidden = true;
  installHelp.hidden = true;
  installButton.setAttribute("aria-expanded", "false");
});

installButton.addEventListener("click", async () => {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = undefined;
    try {
      await prompt.prompt();
      return;
    } catch {
      // The browser menu can still offer installation.
    }
  }
  installHelp.textContent = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    ? "Open Healthdesk in Safari, tap Share, then tap Add to Home Screen."
    : "Open your browser menu and choose Install Healthdesk or Add to Home Screen. On Mac Safari, choose File → Add to Dock.";
  installHelp.hidden = !installHelp.hidden;
  installButton.setAttribute("aria-expanded", String(!installHelp.hidden));
});

syncInstallButton();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js").catch(console.warn);
}
