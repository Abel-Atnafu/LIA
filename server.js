const express = require("express");
const dotenv = require("dotenv");
const fs = require("fs");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const { nanoid } = require("nanoid");
const QRCode = require("qrcode");
const PDFDocument = require("pdfkit");
const { Pool } = require("pg");
const cloudinary = require("cloudinary").v2;

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret";
const TICKET_PRICE = Number(process.env.TICKET_PRICE || 150);
const CURRENCY = process.env.CURRENCY || "ETB";
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const DATABASE_PROVIDER = process.env.DATABASE_PROVIDER || "json";
const STORAGE_PROVIDER = process.env.STORAGE_PROVIDER || "local";

const dbPath = path.join(__dirname, "data.json");
const uploadsDir = path.join(__dirname, "uploads");

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

if (!fs.existsSync(dbPath)) {
  const initDb = {
    users: [],
    orders: [],
    paymentProofs: [],
    tickets: [],
    ticketScans: [],
  };
  fs.writeFileSync(dbPath, JSON.stringify(initDb, null, 2), "utf8");
}

function loadDb() {
  return JSON.parse(fs.readFileSync(dbPath, "utf8"));
}

function saveDb(db) {
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), "utf8");
}

let pgPool = null;
if (DATABASE_PROVIDER === "postgres" && process.env.DATABASE_URL) {
  pgPool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
}

if (STORAGE_PROVIDER === "cloudinary" && process.env.CLOUDINARY_URL) {
  cloudinary.config({ secure: true });
}

function nowIso() {
  return new Date().toISOString();
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: "24h" }
  );
}

function auth(requiredRoles = []) {
  return (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      req.user = payload;
      if (requiredRoles.length && !requiredRoles.includes(payload.role)) {
        return res.status(403).json({ error: "Forbidden" });
      }
      next();
    } catch (err) {
      return res.status(401).json({ error: "Invalid token" });
    }
  };
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

async function queryPg(sql, params = []) {
  if (!pgPool) throw new Error("Postgres provider not configured");
  const result = await pgPool.query(sql, params);
  return result.rows;
}

async function fetchData(table) {
  if (DATABASE_PROVIDER === "postgres" && pgPool) {
    if (table === "users") return queryPg("SELECT * FROM users");
    if (table === "orders") return queryPg("SELECT * FROM orders");
    if (table === "paymentProofs") return queryPg("SELECT * FROM payment_proofs");
    if (table === "tickets") return queryPg("SELECT * FROM tickets");
    if (table === "ticketScans") return queryPg("SELECT * FROM ticket_scans");
  }
  const db = loadDb();
  return db[table];
}

function ensureSystemUsers() {
  const db = loadDb();
  const adminEmail = (process.env.ADMIN_EMAIL || "admin@school.local").toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || "Admin123!";
  const gateEmail = (process.env.GATE_EMAIL || "gate@school.local").toLowerCase();
  const gatePassword = process.env.GATE_PASSWORD || "Gate123!";

  let changed = false;
  if (!db.users.some((u) => u.email === adminEmail)) {
    db.users.push({
      id: nanoid(12),
      name: "Admin",
      email: adminEmail,
      passwordHash: bcrypt.hashSync(adminPassword, 10),
      role: "admin",
      createdAt: nowIso(),
    });
    changed = true;
  }
  if (!db.users.some((u) => u.email === gateEmail)) {
    db.users.push({
      id: nanoid(12),
      name: "Gate Staff",
      email: gateEmail,
      passwordHash: bcrypt.hashSync(gatePassword, 10),
      role: "gate_staff",
      createdAt: nowIso(),
    });
    changed = true;
  }
  if (changed) {
    saveDb(db);
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, "_");
    cb(null, `${Date.now()}-${safeName}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    cb(null, allowed.includes(file.mimetype));
  },
});

app.use(express.json());
app.use("/uploads", express.static(uploadsDir));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/config", (_req, res) => {
  res.json({
    ticketPrice: TICKET_PRICE,
    currency: CURRENCY,
    telebirrAccount: process.env.TELEBIRR_ACCOUNT || "",
    cbeAccount: process.env.CBE_ACCOUNT || "",
    schoolName: process.env.SCHOOL_NAME || "Lebawi International Academy",
    schoolWebsite: process.env.SCHOOL_WEBSITE || "https://lebawi.com/",
    schoolTagline: process.env.SCHOOL_TAGLINE || "Knowledge Acquisition & Ethio-Centric Values",
  });
});

app.post("/api/auth/register", (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: "name, email and password are required" });
  }
  const db = loadDb();
  const normalizedEmail = String(email).toLowerCase().trim();
  if (db.users.some((u) => u.email === normalizedEmail)) {
    return res.status(409).json({ error: "Email already exists" });
  }
  const user = {
    id: nanoid(12),
    name: String(name).trim(),
    email: normalizedEmail,
    passwordHash: bcrypt.hashSync(password, 10),
    role: "buyer",
    createdAt: nowIso(),
  };
  db.users.push(user);
  saveDb(db);
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {};
  const db = loadDb();
  const user = db.users.find((u) => u.email === String(email || "").toLowerCase().trim());
  if (!user || !bcrypt.compareSync(password || "", user.passwordHash)) {
    return res.status(401).json({ error: "Invalid credentials" });
  }
  res.json({ token: signToken(user), user: publicUser(user) });
});

app.get("/api/me", auth(), (req, res) => {
  const db = loadDb();
  const user = db.users.find((u) => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json(publicUser(user));
});

app.post("/api/orders", auth(["buyer"]), (req, res) => {
  const quantity = Number(req.body?.quantity || 0);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    return res.status(400).json({ error: "quantity must be between 1 and 100" });
  }
  const db = loadDb();
  const order = {
    id: nanoid(12),
    userId: req.user.id,
    quantity,
    totalAmount: quantity * TICKET_PRICE,
    status: "pending",
    adminNote: "",
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  db.orders.push(order);
  saveDb(db);
  res.status(201).json(order);
});

app.post("/api/orders/:orderId/proof", auth(["buyer"]), upload.single("screenshot"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "Screenshot is required (png/jpg/jpeg/webp)" });
  }
  const db = loadDb();
  const order = db.orders.find((o) => o.id === req.params.orderId && o.userId === req.user.id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (order.status !== "pending") {
    return res.status(400).json({ error: "Cannot upload proof for non-pending order" });
  }

  const existing = db.paymentProofs.find((p) => p.orderId === order.id);
  const localImagePath = `/uploads/${req.file.filename}`;
  let finalImagePath = localImagePath;
  if (STORAGE_PROVIDER === "cloudinary" && process.env.CLOUDINARY_URL) {
    // Keep local copy as fallback if cloud upload fails.
    cloudinary.uploader
      .upload(path.join(uploadsDir, req.file.filename), { folder: "carnival-payments" })
      .then((uploaded) => {
        const freshDb = loadDb();
        const proofToUpdate = freshDb.paymentProofs.find((p) => p.orderId === order.id);
        if (proofToUpdate) {
          proofToUpdate.imagePath = uploaded.secure_url;
          proofToUpdate.updatedAt = nowIso();
          saveDb(freshDb);
        }
      })
      .catch(() => {});
  }
  if (existing) {
    existing.imagePath = finalImagePath;
    existing.updatedAt = nowIso();
  } else {
    db.paymentProofs.push({
      id: nanoid(12),
      orderId: order.id,
      imagePath: finalImagePath,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    });
  }
  order.updatedAt = nowIso();
  saveDb(db);
  res.json({ message: "Payment proof submitted", orderId: order.id });
});

app.get("/api/orders/my", auth(["buyer"]), (req, res) => {
  const db = loadDb();
  const orders = db.orders
    .filter((o) => o.userId === req.user.id)
    .map((o) => {
      const proof = db.paymentProofs.find((p) => p.orderId === o.id);
      const tickets = db.tickets.filter((t) => t.orderId === o.id);
      return { ...o, proof, tickets };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  res.json(orders);
});

app.get("/api/admin/pending", auth(["admin"]), (req, res) => {
  const db = loadDb();
  const pending = db.orders
    .filter((o) => o.status === "pending")
    .map((o) => {
      const user = db.users.find((u) => u.id === o.userId);
      const proof = db.paymentProofs.find((p) => p.orderId === o.id);
      return { ...o, buyer: user ? publicUser(user) : null, proof };
    })
    .filter((o) => Boolean(o.proof))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  res.json(pending);
});

app.get("/api/admin/orders", auth(["admin"]), (req, res) => {
  const db = loadDb();
  const all = db.orders
    .map((o) => {
      const user = db.users.find((u) => u.id === o.userId);
      const proof = db.paymentProofs.find((p) => p.orderId === o.id);
      const ticketCount = db.tickets.filter((t) => t.orderId === o.id).length;
      return { ...o, buyer: user ? publicUser(user) : null, proof, ticketCount };
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  res.json(all);
});

async function buildTicket(orderId, userId) {
  const token = nanoid(24);
  const shortCode = nanoid(8).toUpperCase();
  const verifyPayload = `${BASE_URL}/gate.html?token=${token}`;
  const qrDataUrl = await QRCode.toDataURL(verifyPayload, { margin: 1, width: 220 });
  return {
    id: nanoid(12),
    orderId,
    userId,
    token,
    shortCode,
    qrDataUrl,
    status: "unused",
    createdAt: nowIso(),
    usedAt: null,
  };
}

app.post("/api/admin/orders/:orderId/approve", auth(["admin"]), async (req, res) => {
  const note = String(req.body?.note || "").trim();
  const db = loadDb();
  const order = db.orders.find((o) => o.id === req.params.orderId);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (order.status !== "pending") return res.status(400).json({ error: "Order is not pending" });
  const proof = db.paymentProofs.find((p) => p.orderId === order.id);
  if (!proof) return res.status(400).json({ error: "No payment proof uploaded" });

  const generated = [];
  for (let i = 0; i < order.quantity; i += 1) {
    generated.push(await buildTicket(order.id, order.userId));
  }
  db.tickets.push(...generated);
  order.status = "approved";
  order.adminNote = note;
  order.updatedAt = nowIso();
  saveDb(db);
  res.json({ message: "Order approved", ticketsCreated: generated.length });
});

app.post("/api/admin/orders/:orderId/reject", auth(["admin"]), (req, res) => {
  const note = String(req.body?.note || "").trim();
  const db = loadDb();
  const order = db.orders.find((o) => o.id === req.params.orderId);
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (order.status !== "pending") return res.status(400).json({ error: "Order is not pending" });
  order.status = "rejected";
  order.adminNote = note;
  order.updatedAt = nowIso();
  saveDb(db);
  res.json({ message: "Order rejected" });
});

app.post("/api/gate/verify", auth(["gate_staff", "admin"]), (req, res) => {
  const raw = String(req.body?.code || "").trim();
  if (!raw) return res.status(400).json({ error: "code is required" });

  const db = loadDb();
  const normalized = raw.toUpperCase();
  const ticket = db.tickets.find((t) => t.token === raw || t.shortCode === normalized);
  if (!ticket) return res.status(404).json({ valid: false, error: "Ticket not found" });

  const order = db.orders.find((o) => o.id === ticket.orderId);
  const buyer = db.users.find((u) => u.id === ticket.userId);
  if (!order || order.status !== "approved") {
    return res.status(400).json({ valid: false, error: "Ticket order is not approved" });
  }

  if (ticket.status === "used") {
    db.ticketScans.push({
      id: nanoid(12),
      ticketId: ticket.id,
      scannedBy: req.user.id,
      scannedAt: nowIso(),
      result: "duplicate",
    });
    saveDb(db);
    return res.status(409).json({
      valid: false,
      message: "Ticket already used",
      ticket: { shortCode: ticket.shortCode, usedAt: ticket.usedAt, buyerName: buyer?.name || "Unknown" },
    });
  }

  ticket.status = "used";
  ticket.usedAt = nowIso();
  db.ticketScans.push({
    id: nanoid(12),
    ticketId: ticket.id,
    scannedBy: req.user.id,
    scannedAt: nowIso(),
    result: "accepted",
  });
  saveDb(db);
  return res.json({
    valid: true,
    message: "Ticket accepted",
    ticket: {
      shortCode: ticket.shortCode,
      buyerName: buyer?.name || "Unknown",
      orderId: order.id,
      usedAt: ticket.usedAt,
    },
  });
});

app.get("/api/tickets/my", auth(["buyer"]), (req, res) => {
  const db = loadDb();
  const tickets = db.tickets
    .filter((t) => t.userId === req.user.id)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  res.json(tickets);
});

app.get("/api/tickets/:ticketId/pdf", auth(["buyer"]), (req, res) => {
  const db = loadDb();
  const ticket = db.tickets.find((t) => t.id === req.params.ticketId && t.userId === req.user.id);
  if (!ticket) return res.status(404).json({ error: "Ticket not found" });
  const user = db.users.find((u) => u.id === req.user.id);
  const order = db.orders.find((o) => o.id === ticket.orderId);

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename=ticket-${ticket.shortCode}.pdf`);

  const doc = new PDFDocument({ size: "A4", margin: 40 });
  doc.pipe(res);
  doc.fontSize(22).text(process.env.SCHOOL_NAME || "Lebawi International Academy", { align: "center" });
  doc.moveDown(0.5);
  doc.fontSize(14).text("School Carnival Entry Ticket", { align: "center" });
  doc.moveDown();
  doc.fontSize(12).text(`Ticket Code: ${ticket.shortCode}`);
  doc.text(`Ticket Status: ${ticket.status}`);
  doc.text(`Buyer Name: ${user?.name || "Unknown"}`);
  doc.text(`Buyer Email: ${user?.email || "Unknown"}`);
  doc.text(`Order ID: ${order?.id || "Unknown"}`);
  doc.text(`Amount: ${TICKET_PRICE} ${CURRENCY}`);
  doc.moveDown();
  doc.text("QR Verification", { underline: true });
  try {
    const qrBase64 = ticket.qrDataUrl.split(",")[1];
    doc.image(Buffer.from(qrBase64, "base64"), { fit: [180, 180] });
  } catch (_err) {
    doc.text("QR unavailable");
  }
  doc.moveDown();
  doc.fontSize(10).text(`Verification URL base: ${BASE_URL}/gate.html`, { align: "left" });
  doc.end();
});

app.get("/api/admin/stats", auth(["admin"]), async (_req, res) => {
  const users = await fetchData("users");
  const orders = await fetchData("orders");
  const tickets = await fetchData("tickets");
  res.json({
    users: users.length,
    orders: orders.length,
    approvedOrders: orders.filter((o) => o.status === "approved").length,
    pendingOrders: orders.filter((o) => o.status === "pending").length,
    issuedTickets: tickets.length,
    usedTickets: tickets.filter((t) => t.status === "used").length,
    provider: { database: DATABASE_PROVIDER, storage: STORAGE_PROVIDER },
  });
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, ts: nowIso() });
});

app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

ensureSystemUsers();

app.listen(PORT, () => {
  console.log(`Carnival ticket app running on ${BASE_URL}`);
});
