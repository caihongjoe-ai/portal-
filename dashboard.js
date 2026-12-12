import { firebaseConfig } from "./firebase-config.js";
import { APP_ROLES, toLoginEmail } from "./access.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signOut, createUserWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, collection, addDoc, updateDoc, deleteDoc,
  onSnapshot, serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
// Second app instance: creates team accounts without signing the CEO out
const adminApp = initializeApp(firebaseConfig, "team-admin");
const adminAuth = getAuth(adminApp);

const ROLE_OPTIONS = ["ceo", "co_founder", "management", "admin", "employee", "pending", "disabled"];
const TEAM_ROLES = ["co_founder", "management", "admin", "employee"];

let USER = null;
let ROLE = null;
let CAN = { ceo: false, exec: false, stock: false, finance: false };
let started = false;

const S = {
  employees: [], salaries: [], expenses: [], inventory: [], tasks: [],
  members: [], investments: [], incomes: [], users: []
};

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const taka = (n) => "৳" + Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => today().slice(0, 7);
const sum = (arr, f) => arr.reduce((t, x) => t + (Number(f(x)) || 0), 0);
const newest = (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);
const roleLabel = (r) => ({ ceo: "CEO", co_founder: "Co-Founder", management: "Management", admin: "Admin", employee: "Employee", pending: "Pending", disabled: "Disabled" }[r] || r);

function setMsg(id, text, ok = false) {
  const el = $(id);
  el.className = ok ? "ok" : "err";
  el.textContent = text;
  if (text) setTimeout(() => { if (el.textContent === text) el.textContent = ""; }, 4000);
}

function friendlyError(err) {
  const map = {
    "permission-denied": "You do not have permission for this action.",
    "auth/email-already-in-use": "This Login ID already exists.",
    "auth/weak-password": "Password must be at least 6 characters.",
    "auth/invalid-email": "Login ID contains invalid characters."
  };
  return map[err.code] || err.message;
}

async function audit(action, detail) {
  try {
    await addDoc(collection(db, "auditLogs"), {
      action, detail: String(detail).slice(0, 300), by: USER.email, uid: USER.uid, at: serverTimestamp()
    });
  } catch (e) {
    console.warn("audit log failed:", e.code);
  }
}

// Form submit wrapper: fn throws an Error for validation problems, returns true on success
function bind(formId, msgId, fn) {
  $(formId).addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const ok = await fn();
      if (ok) {
        e.target.reset();
        $("salMonth").value = thisMonth();
        setMsg(msgId, "Saved successfully.", true);
      }
    } catch (err) {
      setMsg(msgId, friendlyError(err));
    }
  });
}

// ---------- role gates ----------
function computeCan(role) {
  return {
    ceo: role === "ceo",
    exec: ["ceo", "co_founder"].includes(role),
    stock: ["ceo", "co_founder", "admin"].includes(role),
    finance: ["ceo", "co_founder", "management"].includes(role)
  };
}

function applyGates() {
  document.querySelectorAll("[data-gate]").forEach((el) => {
    el.classList.toggle("gate-off", !CAN[el.dataset.gate]);
  });
}

// ---------- auth guard ----------
onAuthStateChanged(auth, async (user) => {
  if (!user) { location.replace("login.html"); return; }
  const snap = await getDoc(doc(db, "users", user.uid)).catch(() => null);
  const role = snap?.exists() ? snap.data().role : null;
  if (!APP_ROLES.includes(role)) {
    await signOut(auth);
    const reason = role === "pending" || role === "disabled" ? role : "denied";
    location.replace(`login.html?msg=${reason}`);
    return;
  }
  USER = { uid: user.uid, email: user.email || snap.data().email || "" };
  ROLE = role;
  CAN = computeCan(role);
  document.body.dataset.role = role;
  $("userName").textContent = snap.data().name || USER.email;
  $("userRoleBadge").textContent = roleLabel(role);
  $("salMonth").value = thisMonth();
  $("empJoin").value = today();
  $("taskDeadline").value = today();
  applyGates();
  if (!started) { started = true; startListeners(); }
});

function startListeners() {
  const watch = (key) => onSnapshot(
    collection(db, key),
    (snap) => { S[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() })); renderAll(); },
    (err) => console.error(key, err.code)
  );
  // Everyone approved
  ["expenses", "inventory", "tasks"].forEach(watch);
  // Finance view (CEO, co-founder, management)
  if (CAN.finance) ["members", "investments", "incomes"].forEach(watch);
  // CEO / co-founder only
  if (CAN.exec) ["employees", "salaries"].forEach(watch);
  // CEO only
  if (CAN.ceo) {
    onSnapshot(collection(db, "users"),
      (snap) => { S.users = snap.docs.map((d) => ({ id: d.id, ...d.data() })); renderAll(); },
      (err) => console.error("users", err.code));
  }
}

// ---------- navigation ----------
function showTab(name) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab-section").forEach((s) => s.classList.toggle("hidden", s.id !== `tab-${name}`));
  $("activeTabLabel").textContent = document.querySelector(`.nav-btn[data-tab="${name}"]`)?.textContent || name;
  $("sidebar").classList.remove("open");
}
document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => showTab(b.dataset.tab)));
$("menuToggleBtn").addEventListener("click", () => $("sidebar").classList.toggle("open"));
$("logoutBtn").addEventListener("click", async () => { await signOut(auth); location.replace("login.html"); });

// ---------- render ----------
function renderAll() {
  renderOverview();
  renderEmployees();
  renderInventory();
  renderExpenses();
  renderTasks();
  renderEquity();
  renderTeam();
}

function financials() {
  const approved = sum(S.expenses.filter((e) => e.status === "approved"), (e) => e.amount);
  const income = sum(S.incomes, (i) => i.amount);
  return { approved, income, net: income - approved };
}

function renderOverview() {
  const { approved, income, net } = financials();
  const low = S.inventory.filter((i) => Number(i.stock) <= Number(i.minAlert));
  const pending = S.expenses.filter((e) => e.status === "pending");
  const invest = sum(S.investments, (i) => i.amount) + sum(S.members, (m) => m.initialInvestment);

  $("ovExpense").textContent = taka(sum(S.expenses.filter((e) => e.status !== "rejected"), (e) => e.amount));
  $("ovApproved").textContent = "Approved: " + taka(approved);
  $("ovPending").textContent = pending.length;
  $("ovTasks").textContent = S.tasks.length;
  $("ovLow").textContent = low.length;
  $("ovInvest").textContent = taka(invest);
  $("ovIncome").textContent = taka(income);
  $("ovNet").textContent = (net >= 0 ? "Profit " : "Loss ") + taka(Math.abs(net));
  $("ovNetCard").className = "stat-card " + (net >= 0 ? "info" : "danger") + (CAN.finance ? "" : " gate-off");
  $("ovSalaryDue").textContent = taka(sum(S.salaries.filter((s) => s.month === thisMonth() && s.status !== "paid"), (s) => s.net));

  const banner = $("lowStockBanner");
  if (low.length) {
    banner.classList.remove("hidden");
    banner.textContent = "⚠ Low stock: " + low.map((i) => `${i.name} (${i.stock} pcs)`).join(", ");
  } else {
    banner.classList.add("hidden");
  }
}

function renderEmployees() {
  if (!CAN.exec) return;
  const emps = [...S.employees].sort(newest);
  $("empList").innerHTML = emps.length ? emps.map((e) => `
    <div class="list-item">
      <div>
        <strong>${esc(e.name)}</strong>
        <span class="pill">${esc(e.jobTitle)}</span>
        <span class="pill ${e.status === "active" ? "status-done" : ""}">${esc(e.status)}</span>
        <div class="muted">${esc(e.department)} · ${esc(e.phone)} · ${esc(e.email)} · Joined: ${esc(e.joinDate)}</div>
      </div>
      <div>
        <button class="btn-qty" data-act="emp-toggle" data-id="${esc(e.id)}">${e.status === "active" ? "Deactivate" : "Activate"}</button>
        <button class="btn-del" data-act="emp-del" data-id="${esc(e.id)}">Delete</button>
      </div>
    </div>`).join("") : "No employees yet.";

  const active = emps.filter((e) => e.status === "active");
  const cur = $("salEmployee").value;
  $("salEmployee").innerHTML = '<option value="">-- Select employee --</option>' +
    active.map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join("");
  $("salEmployee").value = cur;

  const sals = [...S.salaries].sort(newest);
  $("salList").innerHTML = sals.length ? sals.map((s) => `
    <div class="list-item">
      <div>
        <strong>${esc(s.employeeName)}</strong>
        <span class="pill">${esc(s.month)}</span>
        <span class="pill ${s.status === "paid" ? "status-done" : "status-progress"}">${esc(s.status)}</span>
        <div class="muted">Base ${taka(s.base)} + Bonus ${taka(s.bonus)} − Deduction ${taka(s.deduction)} = <strong>${taka(s.net)}</strong></div>
      </div>
      <div>
        ${s.status !== "paid" ? `<button class="btn-approve" data-act="sal-pay" data-id="${esc(s.id)}">Mark Paid</button>` : ""}
        <button class="btn-del" data-act="sal-del" data-id="${esc(s.id)}">Delete</button>
      </div>
    </div>`).join("") : "No salary records yet.";
}

function renderInventory() {
  const items = [...S.inventory].sort(newest);
  $("inventoryList").innerHTML = items.length ? items.map((i) => {
    const low = Number(i.stock) <= Number(i.minAlert);
    return `
    <div class="list-item">
      <div>
        <strong>${esc(i.name)}</strong>
        <span class="pill">${esc(i.category)}</span>
        ${low ? '<span class="pill status-low">LOW STOCK</span>' : ""}
        <div class="muted">Stock: <strong>${Number(i.stock)}</strong> pcs · Minimum: ${Number(i.minAlert)}</div>
      </div>
      <div class="${CAN.stock ? "" : "gate-off"}">
        <button class="btn-qty" data-act="inv-dec" data-id="${esc(i.id)}" ${Number(i.stock) <= 0 ? "disabled" : ""}>−1</button>
        <button class="btn-qty" data-act="inv-inc" data-id="${esc(i.id)}">+1</button>
        <button class="btn-del" data-act="inv-del" data-id="${esc(i.id)}">Delete</button>
      </div>
    </div>`;
  }).join("") : "No stock items yet.";
}

function renderExpenses() {
  const list = [...S.expenses].sort(newest);
  $("expenseList").innerHTML = list.length ? list.map((e) => `
    <div class="list-item">
      <div>
        <strong>${esc(e.title)}</strong> <span class="pill">${taka(e.amount)}</span>
        <span class="pill ${e.status === "approved" ? "status-done" : e.status === "rejected" ? "status-rejected" : "status-pending"}">${esc(e.status)}</span>
        <div class="muted">${esc(e.category)} · Submitted by: ${esc(e.submittedByName || "—")}${e.note ? " · " + esc(e.note) : ""}${e.rejectReason ? " · Rejected: " + esc(e.rejectReason) : ""}</div>
      </div>
      <div class="${CAN.exec ? "" : "gate-off"}">
        ${e.status === "pending" ? `
          <button class="btn-approve" data-act="exp-approve" data-id="${esc(e.id)}">Approve</button>
          <button class="btn-reject" data-act="exp-reject" data-id="${esc(e.id)}">Reject</button>` : ""}
        <button class="btn-del" data-act="exp-del" data-id="${esc(e.id)}">Delete</button>
      </div>
    </div>`).join("") : "No expenses yet.";
}

function renderTasks() {
  const list = [...S.tasks].sort(newest);
  const label = { todo: "To Do", progress: "In Progress", done: "Done" };
  $("taskList").innerHTML = list.length ? list.map((t) => `
    <div class="list-item">
      <div>
        <strong>${esc(t.title)}</strong>
        <span class="pill ${t.status === "done" ? "status-done" : t.status === "progress" ? "status-progress" : ""}">${label[t.status] || "To Do"}</span>
        <div class="muted">Assigned to: ${esc(t.assignee)} · ${esc(t.priority)} priority · Deadline: ${esc(t.deadline)}</div>
      </div>
      <div>
        <button class="btn-progress" data-act="task-next" data-id="${esc(t.id)}">Next Status</button>
        <button class="btn-del ${CAN.stock ? "" : "gate-off"}" data-act="task-del" data-id="${esc(t.id)}">Delete</button>
      </div>
    </div>`).join("") : "No tasks yet.";
}

function renderEquity() {
  if (!CAN.finance) return;
  const { approved, income, net } = financials();
  const invested = (m) => sum(S.investments.filter((i) => i.memberId === m.id), (i) => i.amount) + Number(m.initialInvestment || 0);
  const totalShare = sum(S.members, (m) => m.sharePct);
  const totalInvest = sum(S.investments, (i) => i.amount) + sum(S.members, (m) => m.initialInvestment);

  $("shareBanner").textContent = `Total share: ${totalShare}% ${totalShare === 100 ? "✓" : "— total must equal 100%"}`;
  $("shareBanner").className = totalShare === 100 ? "info-banner" : "warn-banner";
  $("eqInvest").textContent = taka(totalInvest);
  $("eqIncome").textContent = taka(income);
  $("eqExpense").textContent = taka(approved);
  $("eqNet").textContent = (net >= 0 ? "Profit " : "Loss ") + taka(Math.abs(net));
  $("eqNetCard").className = "stat-card " + (net >= 0 ? "info" : "danger");

  $("eqBreakdown").innerHTML = S.members.length ? S.members.map((m) => {
    const share = Number(m.sharePct) || 0;
    const profit = net > 0 ? (net * share) / 100 : 0;
    const loss = net < 0 ? (-net * share) / 100 : 0;
    return `
    <div class="list-item">
      <div>
        <strong>${esc(m.name)}</strong> <span class="pill">${esc(m.role)}</span> <span class="pill">${share}%</span>
        <div class="muted">Total invested: ${taka(invested(m))}</div>
      </div>
      <div>
        ${net >= 0 ? `<span class="status-profit">Profit ${taka(profit)}</span>` : `<span class="status-loss">Loss ${taka(loss)}</span>`}
        <button class="btn-del ${CAN.exec ? "" : "gate-off"}" data-act="mem-del" data-id="${esc(m.id)}">Delete</button>
      </div>
    </div>`;
  }).join("") : "No partners added yet.";

  const memberName = (id) => S.members.find((m) => m.id === id)?.name || "—";
  const invs = [...S.investments].sort(newest);
  $("invHistory").innerHTML = invs.length ? invs.map((i) => `
    <div class="list-item">
      <div><strong>${esc(memberName(i.memberId))}</strong> <span class="pill">${taka(i.amount)}</span>
        <div class="muted">${esc(i.purpose || "—")} · ${esc(i.date)}</div></div>
      <div><button class="btn-del ${CAN.exec ? "" : "gate-off"}" data-act="invst-del" data-id="${esc(i.id)}">Delete</button></div>
    </div>`).join("") : "No investments yet.";

  const incs = [...S.incomes].sort(newest);
  $("incHistory").innerHTML = incs.length ? incs.map((i) => `
    <div class="list-item">
      <div><strong>${esc(i.source)}</strong> <span class="pill">${taka(i.amount)}</span>
        <div class="muted">${esc(i.note || "—")} · ${esc(i.date)}</div></div>
      <div><button class="btn-del ${CAN.exec ? "" : "gate-off"}" data-act="inc-del" data-id="${esc(i.id)}">Delete</button></div>
    </div>`).join("") : "No income yet.";

  const cur = $("invMember").value;
  $("invMember").innerHTML = '<option value="">-- Select partner --</option>' +
    S.members.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join("");
  $("invMember").value = cur;
}

function renderTeam() {
  if (!CAN.ceo) return;
  const users = [...S.users].sort((a, b) => (a.role === "pending" ? -1 : 0) - (b.role === "pending" ? -1 : 0) || String(a.name).localeCompare(String(b.name)));
  $("userList").innerHTML = users.length ? users.map((u) => {
    const isMe = u.id === USER.uid;
    return `
    <div class="list-item">
      <div>
        <strong>${esc(u.name || "—")}</strong>
        <span class="pill ${u.role === "pending" ? "status-pending" : ""}">${esc(roleLabel(u.role))}</span>
        ${isMe ? '<span class="pill">You</span>' : ""}
        <div class="muted">${esc(u.loginId || u.email || "")}</div>
      </div>
      <div>
        <select class="role-select" id="role-${esc(u.id)}" ${isMe ? "disabled" : ""}>
          ${ROLE_OPTIONS.filter((r) => r !== "ceo" || u.role === "ceo").map((r) =>
            `<option value="${r}" ${r === u.role ? "selected" : ""}>${roleLabel(r)}</option>`).join("")}
        </select>
        ${isMe ? "" : `<button class="btn-approve" data-act="user-role" data-id="${esc(u.id)}">Save</button>`}
      </div>
    </div>`;
  }).join("") : "No users yet.";
}

// ---------- forms ----------
bind("employeeForm", "empMsg", async () => {
  const name = $("empName").value.trim();
  const email = $("empEmail").value.trim();
  if (!name) throw new Error("Please enter the employee's name.");
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new Error("Please enter a valid email.");
  await addDoc(collection(db, "employees"), {
    name,
    jobTitle: $("empTitle").value.trim(),
    department: $("empDept").value.trim(),
    phone: $("empPhone").value.trim(),
    email,
    joinDate: $("empJoin").value || today(),
    status: $("empStatus").value,
    createdBy: USER.uid,
    createdAt: serverTimestamp()
  });
  await audit("employee.create", name);
  return true;
});

bind("salaryForm", "salMsg", async () => {
  const empId = $("salEmployee").value;
  const month = $("salMonth").value;
  const base = Number($("salBase").value);
  const bonus = Number($("salBonus").value || 0);
  const deduction = Number($("salDeduction").value || 0);
  if (!empId) throw new Error("Please select an employee.");
  if (!month) throw new Error("Please select a month.");
  if (base < 0 || bonus < 0 || deduction < 0) throw new Error("Amounts cannot be negative.");
  const emp = S.employees.find((e) => e.id === empId);
  const net = base + bonus - deduction;
  if (net < 0) throw new Error("Deduction cannot be larger than the total salary.");

  // ID = employeeId_month, so a duplicate entry for the same employee and month is impossible
  const id = `${empId}_${month}`;
  const ref = doc(db, "salaries", id);
  if ((await getDoc(ref)).exists()) throw new Error("A salary for this employee and month already exists.");

  await setDoc(ref, {
    employeeId: empId, employeeName: emp?.name || "—", month,
    base, bonus, deduction, net,
    status: "pending", createdBy: USER.uid, createdAt: serverTimestamp()
  });
  await audit("salary.create", `${emp?.name} ${month}`);
  return true;
});

bind("inventoryForm", "invMsg", async () => {
  const name = $("invName").value.trim();
  const qty = Number($("invQty").value);
  const min = Number($("invMinAlert").value);
  if (!name) throw new Error("Please enter the component name.");
  if (!Number.isInteger(qty) || qty < 0) throw new Error("Stock must be a whole number, 0 or more.");
  if (!Number.isInteger(min) || min < 1) throw new Error("Minimum limit must be at least 1.");
  await addDoc(collection(db, "inventory"), {
    name, category: $("invCategory").value, stock: qty, minAlert: min,
    updatedBy: USER.email, createdBy: USER.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  await audit("inventory.create", name);
  return true;
});

bind("expenseForm", "expMsg", async () => {
  const title = $("expTitle").value.trim();
  const amount = Number($("expAmount").value);
  const category = $("expCategory").value;
  const note = $("expNote").value.trim();
  if (!title) throw new Error("Please enter an expense title.");
  if (!(amount > 0)) throw new Error("Amount must be greater than 0.");
  if (!category) throw new Error("Please select a category.");
  await addDoc(collection(db, "expenses"), {
    title, amount, category, note,
    status: "pending",
    submittedBy: USER.uid, submittedByName: USER.email,
    createdAt: serverTimestamp()
  });
  return true;
});

bind("taskForm", "taskMsg", async () => {
  const title = $("taskTitle").value.trim();
  const assignee = $("taskAssignee").value.trim();
  const deadline = $("taskDeadline").value;
  if (!title || !assignee || !deadline) throw new Error("Please fill in the title, assignee and deadline.");
  await addDoc(collection(db, "tasks"), {
    title, assignee, deadline,
    priority: $("taskPriority").value,
    status: "todo",
    createdBy: USER.email, createdAt: serverTimestamp()
  });
  return true;
});

bind("memberForm", "memMsg", async () => {
  const name = $("memberName").value.trim();
  const share = Number($("memberShare").value);
  const initial = Number($("memberInitial").value || 0);
  if (!name) throw new Error("Please enter a name.");
  if (!(share >= 0 && share <= 100)) throw new Error("Share must be between 0 and 100.");
  if (initial < 0) throw new Error("Initial investment cannot be negative.");
  const total = sum(S.members, (m) => m.sharePct) + share;
  if (total > 100) throw new Error(`Total share would exceed 100% (current total + new = ${total}%).`);
  await addDoc(collection(db, "members"), {
    name, role: $("memberRole").value.trim(), sharePct: share, initialInvestment: initial,
    createdBy: USER.uid, createdAt: serverTimestamp()
  });
  await audit("member.create", `${name} ${share}%`);
  return true;
});

bind("investmentForm", "invstMsg", async () => {
  const memberId = $("invMember").value;
  const amount = Number($("invAmount").value);
  if (!memberId) throw new Error("Please select a partner.");
  if (!(amount > 0)) throw new Error("Amount must be greater than 0.");
  const member = S.members.find((m) => m.id === memberId);
  await addDoc(collection(db, "investments"), {
    memberId, memberName: member?.name || "—", amount,
    purpose: $("invPurpose").value.trim(), date: today(),
    createdBy: USER.uid, createdAt: serverTimestamp()
  });
  await audit("investment.create", `${member?.name} ${amount}`);
  return true;
});

bind("incomeForm", "incMsg", async () => {
  const source = $("incSource").value.trim();
  const amount = Number($("incAmount").value);
  if (!source) throw new Error("Please enter the income source.");
  if (!(amount > 0)) throw new Error("Amount must be greater than 0.");
  await addDoc(collection(db, "incomes"), {
    source, amount, note: $("incNote").value.trim(), date: today(),
    createdBy: USER.uid, createdAt: serverTimestamp()
  });
  await audit("income.create", `${source} ${amount}`);
  return true;
});

// CEO creates a team account with a Login ID and temporary password
bind("teamForm", "teamMsg", async () => {
  if (!CAN.ceo) throw new Error("Only the CEO can create accounts.");
  const name = $("teamName").value.trim();
  const loginId = $("teamLoginId").value.trim();
  const pass = $("teamPass").value;
  const role = $("teamRole").value;
  if (!name) throw new Error("Please enter a full name.");
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(loginId)) throw new Error("Login ID: 3-30 characters, letters, numbers, . _ - only.");
  if (pass.length < 6) throw new Error("Temporary password must be at least 6 characters.");
  if (!TEAM_ROLES.includes(role)) throw new Error("Invalid role.");

  // Created on the second app instance, so the CEO stays signed in here
  const cred = await createUserWithEmailAndPassword(adminAuth, toLoginEmail(loginId), pass);
  await signOut(adminAuth);
  await setDoc(doc(db, "users", cred.user.uid), {
    name, loginId, email: toLoginEmail(loginId), role,
    createdBy: USER.uid, createdAt: serverTimestamp()
  });
  await audit("user.create", `${loginId} as ${role}`);
  return true;
});

// ---------- actions (event delegation) ----------
document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const { act, id } = btn.dataset;
  try {
    switch (act) {
      case "emp-toggle": {
        const emp = S.employees.find((x) => x.id === id);
        await updateDoc(doc(db, "employees", id), { status: emp.status === "active" ? "inactive" : "active" });
        break;
      }
      case "emp-del": {
        if (!confirm("Delete this employee profile?")) return;
        await deleteDoc(doc(db, "employees", id));
        await audit("employee.delete", id);
        break;
      }
      case "sal-pay": {
        const s = S.salaries.find((x) => x.id === id);
        await updateDoc(doc(db, "salaries", id), { status: "paid", paidAt: serverTimestamp(), paidBy: USER.email });
        // Payroll expense has no employee name, so other roles cannot see who was paid
        await setDoc(doc(db, "expenses", `payroll_${id}`), {
          title: `Payroll ${s.month}`, amount: s.net, category: "salary", status: "approved",
          note: "Auto-created from payroll", submittedBy: USER.uid, submittedByName: "Payroll",
          approvedBy: USER.email, createdAt: serverTimestamp(), approvedAt: serverTimestamp()
        });
        await audit("salary.paid", id);
        break;
      }
      case "sal-del": {
        if (!confirm("Delete this salary record?")) return;
        const s = S.salaries.find((x) => x.id === id);
        if (s?.status === "paid") await deleteDoc(doc(db, "expenses", `payroll_${id}`));
        await deleteDoc(doc(db, "salaries", id));
        await audit("salary.delete", id);
        break;
      }
      case "exp-approve":
        await updateDoc(doc(db, "expenses", id), { status: "approved", approvedBy: USER.email, approvedAt: serverTimestamp() });
        await audit("expense.approve", id);
        break;
      case "exp-reject": {
        const reason = prompt("Reason for rejecting this expense:");
        if (!reason) return;
        await updateDoc(doc(db, "expenses", id), { status: "rejected", rejectReason: reason.slice(0, 200), approvedBy: USER.email });
        await audit("expense.reject", id);
        break;
      }
      case "exp-del": {
        if (!confirm("Delete this expense?")) return;
        await deleteDoc(doc(db, "expenses", id));
        await audit("expense.delete", id);
        break;
      }
      case "inv-inc":
        await updateDoc(doc(db, "inventory", id), { stock: increment(1), updatedBy: USER.email, updatedAt: serverTimestamp() });
        break;
      case "inv-dec": {
        const it = S.inventory.find((x) => x.id === id);
        if (!it || Number(it.stock) <= 0) return;
        await updateDoc(doc(db, "inventory", id), { stock: increment(-1), updatedBy: USER.email, updatedAt: serverTimestamp() });
        break;
      }
      case "inv-del": {
        if (!confirm("Delete this component?")) return;
        await deleteDoc(doc(db, "inventory", id));
        await audit("inventory.delete", id);
        break;
      }
      case "task-next": {
        const t = S.tasks.find((x) => x.id === id);
        const next = { todo: "progress", progress: "done", done: "todo" }[t.status] || "todo";
        await updateDoc(doc(db, "tasks", id), { status: next, updatedBy: USER.email, updatedAt: serverTimestamp() });
        break;
      }
      case "task-del": {
        if (!confirm("Delete this task?")) return;
        await deleteDoc(doc(db, "tasks", id));
        break;
      }
      case "mem-del": {
        if (!confirm("Delete this partner? Their investment records will remain.")) return;
        await deleteDoc(doc(db, "members", id));
        await audit("member.delete", id);
        break;
      }
      case "invst-del": {
        if (!confirm("Delete this investment entry?")) return;
        await deleteDoc(doc(db, "investments", id));
        await audit("investment.delete", id);
        break;
      }
      case "inc-del": {
        if (!confirm("Delete this income entry?")) return;
        await deleteDoc(doc(db, "incomes", id));
        await audit("income.delete", id);
        break;
      }
      case "user-role": {
        const newRole = $(`role-${id}`).value;
        const target = S.users.find((u) => u.id === id);
        if (!target) return;
        if (newRole === target.role) return;
        if (newRole === "ceo") throw new Error("Only one CEO is allowed.");
        await updateDoc(doc(db, "users", id), { role: newRole, roleChangedBy: USER.uid, roleChangedAt: serverTimestamp() });
        await audit("user.role", `${target.loginId || target.email}: ${target.role} -> ${newRole}`);
        break;
      }
    }
  } catch (err) {
    alert("Action failed: " + friendlyError(err));
  }
});
