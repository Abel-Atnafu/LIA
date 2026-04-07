const tokenKey = "carnival_token";
const userKey = "carnival_user";
let config = { ticketPrice: 0, currency: "ETB", telebirrAccount: "", cbeAccount: "" };

function setMessage(msg) {
  if (msg) alert(msg);
}

function getToken() {
  return localStorage.getItem(tokenKey);
}

function setSession(token, user) {
  localStorage.setItem(tokenKey, token);
  localStorage.setItem(userKey, JSON.stringify(user));
}

function clearSession() {
  localStorage.removeItem(tokenKey);
  localStorage.removeItem(userKey);
}

async function api(path, options = {}) {
  const headers = options.headers || {};
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = headers["Content-Type"] || "application/json";
  }
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || data.message || "Request failed");
  return data;
}

async function loadConfig() {
  config = await api("/api/config");
  document.getElementById("schoolName").textContent = `${config.schoolName} Carnival Ticket Portal`;
  document.getElementById("schoolTagline").innerHTML = `<b>${config.schoolTagline}</b>`;
  const schoolWebsiteEl = document.getElementById("schoolWebsite");
  schoolWebsiteEl.href = config.schoolWebsite;
  schoolWebsiteEl.textContent = config.schoolWebsite;
  document.getElementById("ticketPrice").textContent = `${config.ticketPrice} ${config.currency}`;
  document.getElementById("telebirrAccount").textContent = config.telebirrAccount || "Set in .env";
  document.getElementById("cbeAccount").textContent = config.cbeAccount || "Set in .env";
}

function orderCard(order) {
  const proofHtml = order.proof
    ? `<a href="${order.proof.imagePath}" target="_blank">View uploaded screenshot</a>`
    : "<span class='small'>No screenshot uploaded yet</span>";

  const uploadHtml =
    order.status === "pending"
      ? `
      <label>Upload payment screenshot</label>
      <input type="file" id="proof-${order.id}" accept="image/png,image/jpeg,image/jpg,image/webp" />
      <button onclick="uploadProof('${order.id}')">Submit screenshot</button>
    `
      : "";

  const ticketsHtml =
    order.tickets && order.tickets.length
      ? `
      <div class="ticket-grid">
        ${order.tickets
          .map(
            (t) => `
          <div class="card">
            <p><b>Code:</b> ${t.shortCode}</p>
            <p><span class="status ${t.status}">${t.status}</span></p>
            <img src="${t.qrDataUrl}" alt="Ticket QR" style="width: 180px; height: 180px" />
            <p><a href="/api/tickets/${t.id}/pdf" target="_blank">Download PDF ticket</a></p>
          </div>`
          )
          .join("")}
      </div>
    `
      : "";

  return `
    <div class="card">
      <p><b>Order:</b> ${order.id}</p>
      <p><b>Quantity:</b> ${order.quantity} | <b>Total:</b> ${order.totalAmount} ${config.currency}</p>
      <p><b>Status:</b> <span class="status ${order.status}">${order.status}</span></p>
      ${order.adminNote ? `<p><b>Admin note:</b> ${order.adminNote}</p>` : ""}
      <p>${proofHtml}</p>
      ${uploadHtml}
      ${ticketsHtml}
    </div>
  `;
}

async function loadOrders() {
  const orders = await api("/api/orders/my");
  document.getElementById("ordersCard").style.display = "block";
  const list = document.getElementById("ordersList");
  list.innerHTML = orders.length ? orders.map(orderCard).join("") : "<p>No orders yet.</p>";
}

async function uploadProof(orderId) {
  try {
    const input = document.getElementById(`proof-${orderId}`);
    if (!input.files?.length) return setMessage("Choose a screenshot first.");
    const form = new FormData();
    form.append("screenshot", input.files[0]);
    await api(`/api/orders/${orderId}/proof`, { method: "POST", body: form });
    setMessage("Screenshot uploaded and sent to admin queue.");
    await loadOrders();
  } catch (err) {
    setMessage(err.message);
  }
}
window.uploadProof = uploadProof;

async function refreshSessionUI() {
  const token = getToken();
  if (!token) {
    document.getElementById("authCard").style.display = "block";
    document.getElementById("buyerCard").style.display = "none";
    document.getElementById("ordersCard").style.display = "none";
    return;
  }

  try {
    const me = await api("/api/me");
    if (me.role !== "buyer") {
      setMessage("This page is for buyers. Use admin/gate pages for staff.");
      clearSession();
      location.reload();
      return;
    }
    document.getElementById("authCard").style.display = "none";
    document.getElementById("buyerCard").style.display = "block";
    await loadOrders();
  } catch (_err) {
    clearSession();
    location.reload();
  }
}

document.getElementById("registerBtn").addEventListener("click", async () => {
  try {
    const payload = {
      name: document.getElementById("regName").value.trim(),
      email: document.getElementById("regEmail").value.trim(),
      password: document.getElementById("regPassword").value,
    };
    const result = await api("/api/auth/register", { method: "POST", body: JSON.stringify(payload) });
    setSession(result.token, result.user);
    await refreshSessionUI();
  } catch (err) {
    setMessage(err.message);
  }
});

document.getElementById("loginBtn").addEventListener("click", async () => {
  try {
    const payload = {
      email: document.getElementById("loginEmail").value.trim(),
      password: document.getElementById("loginPassword").value,
    };
    const result = await api("/api/auth/login", { method: "POST", body: JSON.stringify(payload) });
    setSession(result.token, result.user);
    await refreshSessionUI();
  } catch (err) {
    setMessage(err.message);
  }
});

document.getElementById("createOrderBtn").addEventListener("click", async () => {
  try {
    const quantity = Number(document.getElementById("quantity").value);
    await api("/api/orders", { method: "POST", body: JSON.stringify({ quantity }) });
    setMessage("Order created. Please pay and upload screenshot.");
    await loadOrders();
  } catch (err) {
    setMessage(err.message);
  }
});

document.getElementById("logoutBtn").addEventListener("click", () => {
  clearSession();
  location.reload();
});

loadConfig()
  .then(refreshSessionUI)
  .catch((err) => setMessage(err.message));
