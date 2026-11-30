const adminLabel = "clinic-admin";
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/;
const names = { public: "Public", private: "Private" };
const clinicStatuses = {
  requested: "Pending",
  scheduled: "Approved",
  completed: "Completed",
  cancelled: "Cancelled",
};

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function appointmentFields({ type, date, time, reason }) {
  if (!Object.hasOwn(names, type) || typeof date !== "string" || typeof time !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
    throw new RequestError(400, "Select an appointment type, date, and time.");
  }
  const calendarDate = new Date(`${date}T00:00:00Z`);
  const appointment = new Date(`${date}T${time}:00+08:00`);
  if (Number.isNaN(calendarDate.valueOf()) || calendarDate.toISOString().slice(0, 10) !== date ||
      Number.isNaN(appointment.valueOf()) || appointment <= new Date()) {
    throw new RequestError(400, "Choose a valid date and time in the future (Philippine time).");
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
    throw new RequestError(400, "Enter an appointment reason of up to 500 characters.");
  }
  return { type, date, time, reason: reason.trim() };
}

function nextStatus(action, current, owner, admin) {
  if (action === "edit" && owner && current === "requested") return current;
  if (action === "confirm" && admin && current === "requested") return "scheduled";
  if (action === "complete" && admin && current === "scheduled") return "completed";
  if (action === "cancel" && (owner || admin) &&
      ["requested", "scheduled", "cancelled"].includes(current)) return "cancelled";
  if ((action === "edit" && !owner) || (["confirm", "complete"].includes(action) && !admin)) {
    throw new RequestError(403, "You do not have permission for this action.");
  }
  throw new RequestError(409, "This action is unavailable for the current appointment status.");
}

export default async function appointments({ req, res, error: logError }) {
  const endpoint = process.env.APPWRITE_FUNCTION_API_ENDPOINT;
  const project = process.env.APPWRITE_FUNCTION_PROJECT_ID;
  const database = process.env.HEALTHDESK_DATABASE_ID;
  const table = process.env.HEALTHDESK_APPOINTMENTS_TABLE_ID;
  const clinic = process.env.HEALTHDESK_APPOINTMENT_FORMAT === "clinic";
  const key = req.headers["x-appwrite-key"];
  const jwt = req.headers["x-appwrite-user-jwt"];
  const invokingUser = req.headers["x-appwrite-user-id"];
  const rowsPath = `/tablesdb/${database}/tables/${table}/rows`;
  const txPath = "/tablesdb/transactions";

  async function api(path, { method = "GET", body, asUser = false } = {}) {
    const headers = { "X-Appwrite-Project": project, "Content-Type": "application/json" };
    if (asUser) headers["X-Appwrite-JWT"] = jwt;
    else headers["X-Appwrite-Key"] = key;
    const response = await fetch(endpoint.replace(/\/$/, "") + path, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      const error = new Error("Appwrite request failed");
      error.apiStatus = response.status;
      throw error;
    }
    return response.status === 204 ? undefined : response.json();
  }

  function storedFields(fields) {
    const { type, date, time, reason } = fields;
    return clinic
      ? { appointmentType: names[type], appointmentDate: `${date}T00:00:00.000Z`, appointmentTime: time, reason }
      : { title: `${names[type]} Appointment`, type, date, time, reason };
  }

  function isOwner(row, actor) {
    return row.$permissions?.includes(`read("user:${actor.$id}")`) &&
      (!clinic || row.userId === actor.$id);
  }

  try {
    if (req.method !== "POST") throw new RequestError(405, "Use POST for appointment requests.");
    if (!jwt || !invokingUser) throw new RequestError(401, "Log in to continue.");
    if (!endpoint || !project || !key || !idPattern.test(database ?? "") || !idPattern.test(table ?? "")) {
      throw new RequestError(503, "The appointment service needs Appwrite setup.");
    }
    const actor = await api("/account", { asUser: true });
    if (actor.$id !== invokingUser) throw new RequestError(401, "Log in to continue.");
    let body;
    try {
      body = req.bodyJson;
    } catch {
      throw new RequestError(400, "Invalid appointment request.");
    }
    const { action, id } = body ?? {};
    if (!["book", "edit", "confirm", "complete", "cancel"].includes(action) ||
        typeof id !== "string" || !idPattern.test(id)) {
      throw new RequestError(400, "Invalid appointment request.");
    }

    const rowPath = `${rowsPath}/${id}`;
    const now = new Date().toISOString();
    if (action === "book") {
      const fields = storedFields(appointmentFields(body));
      const data = clinic
        ? { ...fields, appointmentId: id, userId: actor.$id, status: "Pending", createdAt: now, updatedAt: now }
        : { ...fields, location: "School Clinic", status: "requested" };
      try {
        await api(rowsPath, {
          method: "POST",
          body: { rowId: id, data, permissions: [`read("user:${actor.$id}")`] },
        });
      } catch (error) {
        if (error.apiStatus !== 409 || !isOwner(await api(rowPath), actor)) throw error;
      }
      return res.json({ ok: true });
    }

    const row = await api(rowPath);
    const owner = isOwner(row, actor);
    const admin = actor.labels?.includes(adminLabel) === true;
    if (!owner && !admin) throw new RequestError(404, "Appointment not found.");
    const current = clinic ? Object.keys(clinicStatuses).find((status) => clinicStatuses[status] === row.status) : row.status;
    const next = nextStatus(action, current, owner, admin);
    if (action === "cancel" && next === current) return res.json({ ok: true });
    const data = action === "edit"
      ? storedFields(appointmentFields(body))
      : { status: clinic ? clinicStatuses[next] : next };
    if (clinic) data.updatedAt = now;

    const transaction = await api(txPath, { method: "POST", body: { ttl: 60 } });
    const tx = `${txPath}/${transaction.$id}`;
    try {
      await api(rowPath, { method: "PATCH", body: { data, transactionId: transaction.$id } });
      const latest = await api(rowPath);
      if (latest.$updatedAt !== row.$updatedAt || latest.status !== row.status) {
        throw new RequestError(409, "This appointment changed. Refresh and try again.");
      }
      await api(tx, { method: "PATCH", body: { commit: true } });
    } catch (error) {
      await api(tx, { method: "PATCH", body: { rollback: true } }).catch(() => {});
      throw error;
    }
    return res.json({ ok: true });
  } catch (error) {
    if (error instanceof RequestError) return res.json({ message: error.message }, error.status);
    if (error.apiStatus === 401) return res.json({ message: "Your session expired. Log in again." }, 401);
    if (error.apiStatus === 404) return res.json({ message: "The appointment or its Appwrite table could not be found." }, 404);
    if (error.apiStatus === 409) return res.json({ message: "This appointment changed. Refresh and try again." }, 409);
    logError(`Appointment service error (Appwrite status ${error.apiStatus ?? "unknown"}).`);
    return res.json({ message: "The clinic appointment could not be saved. Check the Appwrite table and function settings." }, 502);
  }
}
