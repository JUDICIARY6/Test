"use strict";

// ─── Dependencies ───────────────────────────────────────────────────────────
const express  = require("express");
const cors     = require("cors");
const bcrypt   = require("bcryptjs");
const { Pool } = require("pg");
const path     = require("path");
const fs       = require("fs");

// ─── App & DB Setup ─────────────────────────────────────────────────────────
const app  = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ─── DB Init (auto-creates tables on first run) ──────────────────────────────
async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id           SERIAL PRIMARY KEY,
      name         TEXT NOT NULL,
      email        TEXT NOT NULL UNIQUE,
      phone        TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at   TIMESTAMPTZ DEFAULT NOW() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS drivers (
      id            SERIAL PRIMARY KEY,
      name          TEXT NOT NULL,
      email         TEXT NOT NULL UNIQUE,
      phone         TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      vehicle_type  TEXT NOT NULL,
      vehicle_plate TEXT NOT NULL,
      is_online     BOOLEAN DEFAULT FALSE NOT NULL,
      rating        REAL,
      current_lat   REAL,
      current_lng   REAL,
      created_at    TIMESTAMPTZ DEFAULT NOW() NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trips (
      id              SERIAL PRIMARY KEY,
      user_id         INTEGER NOT NULL REFERENCES users(id),
      driver_id       INTEGER REFERENCES drivers(id),
      status          TEXT DEFAULT 'pending' NOT NULL
                        CHECK (status IN ('pending','accepted','in_progress','completed','cancelled')),
      pickup_address  TEXT NOT NULL,
      dropoff_address TEXT NOT NULL,
      pickup_lat      REAL NOT NULL,
      pickup_lng      REAL NOT NULL,
      dropoff_lat     REAL NOT NULL,
      dropoff_lng     REAL NOT NULL,
      estimated_price REAL NOT NULL,
      distance_km     REAL NOT NULL,
      actual_price    REAL,
      created_at      TIMESTAMPTZ DEFAULT NOW() NOT NULL,
      accepted_at     TIMESTAMPTZ,
      completed_at    TIMESTAMPTZ
    );
  `);
  console.log("✅ Database tables ready");
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calcPrice(km) {
  return Math.round((2.5 + 1.8 * km) * 100) / 100;
}

function fmtUser(r) {
  return { id: r.id, name: r.name, email: r.email, phone: r.phone, createdAt: r.created_at };
}

function fmtDriver(r) {
  return {
    id: r.id, name: r.name, email: r.email, phone: r.phone,
    vehicleType: r.vehicle_type, vehiclePlate: r.vehicle_plate,
    isOnline: r.is_online, rating: r.rating ?? null,
    currentLat: r.current_lat ?? null, currentLng: r.current_lng ?? null,
    createdAt: r.created_at,
  };
}

function fmtTrip(t, d) {
  return {
    id: t.id, userId: t.user_id, driverId: t.driver_id ?? null,
    status: t.status,
    pickupAddress: t.pickup_address, dropoffAddress: t.dropoff_address,
    pickupLat: t.pickup_lat, pickupLng: t.pickup_lng,
    dropoffLat: t.dropoff_lat, dropoffLng: t.dropoff_lng,
    estimatedPrice: t.estimated_price, distanceKm: t.distance_km,
    actualPrice: t.actual_price ?? null,
    driverName: d?.name ?? null, driverPhone: d?.phone ?? null,
    driverVehicle: d?.vehicle_type ?? null, driverPlate: d?.vehicle_plate ?? null,
    driverRating: d?.rating ?? null,
    createdAt: t.created_at, acceptedAt: t.accepted_at ?? null,
    completedAt: t.completed_at ?? null,
  };
}

// ─── Health ───────────────────────────────────────────────────────────────────
app.get("/api/healthz", (req, res) => res.json({ status: "ok" }));

// ═══════════════════════════════════════════════════════════════════════════════
// USERS
// ═══════════════════════════════════════════════════════════════════════════════

app.post("/api/users/register", async (req, res) => {
  try {
    const { name, email, phone, password } = req.body;
    if (!name || !email || !phone || !password)
      return res.status(400).json({ error: "All fields required" });

    const exists = await pool.query("SELECT id FROM users WHERE email=$1", [email]);
    if (exists.rows.length) return res.status(400).json({ error: "Email already registered" });

    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      "INSERT INTO users (name,email,phone,password_hash) VALUES ($1,$2,$3,$4) RETURNING *",
      [name, email, phone, hash]
    );
    return res.status(201).json(fmtUser(rows[0]));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.post("/api/users/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const { rows } = await pool.query("SELECT * FROM users WHERE email=$1", [email]);
    if (!rows.length) return res.status(401).json({ error: "Invalid credentials" });
    const ok = await bcrypt.compare(password, rows[0].password_hash);
    if (!ok) return res.status(401).json({ error: "Invalid credentials" });
    return res.json({ token: `user-token-${rows[0].id}`, userId: rows[0].id, role: "user" });
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.get("/api/users/:id", async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM users WHERE id=$1", [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    return res.json(fmtUser(rows[0]));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.get("/api/users/:id/trip-history", async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT t.*, d.name as d_name, d.phone as d_phone, d.vehicle_type, d.vehicle_plate, d.rating as d_rating FROM trips t LEFT JOIN drivers d ON d.id=t.driver_id WHERE t.user_id=$1 ORDER BY t.created_at DESC",
      [req.params.id]
    );
    return res.json(rows.map(t => fmtTrip(t, t.driver_id ? { name: t.d_name, phone: t.d_phone, vehicle_type: t.vehicle_type, vehicle_plate: t.vehicle_plate, rating: t.d_rating } : null)));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════════════════════
// DRIVERS
// ═══════════════════════════════════════════════════════════════════════════════

app.post("/api/drivers/register", async (req, res) => {
  try {
    const { name, email, phone, password, vehicleType, vehiclePlate } = req.body;
    if (!name || !email || !phone || !password || !vehicleType || !vehiclePlate)
      return res.status(400).json({ error: "All fields required" });

    const exists = await pool.query("SELECT id FROM drivers WHERE email=$1", [email]);
    if (exists.rows.length) return res.status(400).json({ error: "Email already registered" });

    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      "INSERT INTO drivers (name,email,phone,password_hash,vehicle_type,vehicle_plate) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
      [name, email, phone, hash, vehicleType, vehiclePlate]
    );
    return res.status(201).json(fmtDriver(rows[0]));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.post("/api/drivers/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const { rows } = await pool.query("SELECT * FROM drivers WHERE email=$1", [email]);
    if (!rows.length) return res.status(401).json({ error: "Invalid credentials" });
    const ok = await bcrypt.compare(password, rows[0].password_hash);
    if (!ok) return res.status(401).json({ error: "Invalid credentials" });
    return res.json({ token: `driver-token-${rows[0].id}`, userId: rows[0].id, role: "driver" });
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.get("/api/drivers/nearby", async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    const radius = parseFloat(req.query.radiusKm) || 10;
    if (isNaN(lat) || isNaN(lng)) return res.status(400).json({ error: "lat/lng required" });
    const { rows } = await pool.query("SELECT * FROM drivers WHERE is_online=TRUE");
    const nearby = rows.filter(d => {
      if (!d.current_lat || !d.current_lng) return true;
      return haversineKm(lat, lng, d.current_lat, d.current_lng) <= radius;
    });
    return res.json(nearby.map(fmtDriver));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.get("/api/drivers/:id/pending-trip", async (req, res) => {
  try {
    const { rows } = await pool.query(
      "SELECT t.*, d.name as d_name, d.phone as d_phone, d.vehicle_type, d.vehicle_plate, d.rating as d_rating FROM trips t LEFT JOIN drivers d ON d.id=t.driver_id WHERE t.driver_id=$1 AND t.status='accepted' LIMIT 1",
      [req.params.id]
    );
    if (!rows.length) return res.json({ trip: null });
    const t = rows[0];
    return res.json({ trip: fmtTrip(t, { name: t.d_name, phone: t.d_phone, vehicle_type: t.vehicle_type, vehicle_plate: t.vehicle_plate, rating: t.d_rating }) });
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.get("/api/drivers/:id", async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM drivers WHERE id=$1", [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    return res.json(fmtDriver(rows[0]));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.patch("/api/drivers/:id/status", async (req, res) => {
  try {
    const { isOnline } = req.body;
    const { rows } = await pool.query(
      "UPDATE drivers SET is_online=$1 WHERE id=$2 RETURNING *",
      [isOnline, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    return res.json(fmtDriver(rows[0]));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.patch("/api/drivers/:id/location", async (req, res) => {
  try {
    const { lat, lng } = req.body;
    const { rows } = await pool.query(
      "UPDATE drivers SET current_lat=$1, current_lng=$2 WHERE id=$3 RETURNING *",
      [lat, lng, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    return res.json(fmtDriver(rows[0]));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════════════════════
// TRIPS
// ═══════════════════════════════════════════════════════════════════════════════

app.post("/api/trips/estimate", async (req, res) => {
  try {
    const { pickupLat, pickupLng, dropoffLat, dropoffLng } = req.body;
    const distanceKm = haversineKm(pickupLat, pickupLng, dropoffLat, dropoffLng);
    return res.json({
      distanceKm: Math.round(distanceKm * 100) / 100,
      estimatedPrice: calcPrice(distanceKm),
      estimatedMinutes: Math.ceil((distanceKm / 30) * 60),
    });
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.get("/api/trips/stats/summary", async (req, res) => {
  try {
    const [total, completed, active, pending, online, revenue] = await Promise.all([
      pool.query("SELECT COUNT(*) FROM trips"),
      pool.query("SELECT COUNT(*) FROM trips WHERE status='completed'"),
      pool.query("SELECT COUNT(*) FROM trips WHERE status='in_progress'"),
      pool.query("SELECT COUNT(*) FROM trips WHERE status='pending'"),
      pool.query("SELECT COUNT(*) FROM drivers WHERE is_online=TRUE"),
      pool.query("SELECT COALESCE(SUM(actual_price),0) FROM trips WHERE status='completed'"),
    ]);
    return res.json({
      totalTrips: parseInt(total.rows[0].count),
      completedTrips: parseInt(completed.rows[0].count),
      activeTrips: parseInt(active.rows[0].count),
      pendingTrips: parseInt(pending.rows[0].count),
      onlineDrivers: parseInt(online.rows[0].count),
      totalRevenue: parseFloat(revenue.rows[0].coalesce),
    });
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.post("/api/trips", async (req, res) => {
  try {
    const { userId, pickupAddress, dropoffAddress, pickupLat, pickupLng, dropoffLat, dropoffLng, estimatedPrice, distanceKm } = req.body;

    // Find nearest online driver
    const { rows: online } = await pool.query("SELECT * FROM drivers WHERE is_online=TRUE");
    let assignedDriverId = null;
    let minDist = Infinity;
    for (const d of online) {
      if (!d.current_lat || !d.current_lng) { if (!assignedDriverId) assignedDriverId = d.id; continue; }
      const dist = haversineKm(pickupLat, pickupLng, d.current_lat, d.current_lng);
      if (dist < minDist) { minDist = dist; assignedDriverId = d.id; }
    }

    const status = assignedDriverId ? "accepted" : "pending";
    const acceptedAt = assignedDriverId ? new Date() : null;

    const { rows } = await pool.query(
      `INSERT INTO trips (user_id,driver_id,status,pickup_address,dropoff_address,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,estimated_price,distance_km,accepted_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [userId, assignedDriverId, status, pickupAddress, dropoffAddress, pickupLat, pickupLng, dropoffLat, dropoffLng, estimatedPrice, distanceKm, acceptedAt]
    );

    let driver = null;
    if (rows[0].driver_id) {
      const dr = await pool.query("SELECT * FROM drivers WHERE id=$1", [rows[0].driver_id]);
      driver = dr.rows[0];
    }
    return res.status(201).json(fmtTrip(rows[0], driver));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.get("/api/trips/:id", async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM trips WHERE id=$1", [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    let driver = null;
    if (rows[0].driver_id) {
      const dr = await pool.query("SELECT * FROM drivers WHERE id=$1", [rows[0].driver_id]);
      driver = dr.rows[0];
    }
    return res.json(fmtTrip(rows[0], driver));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.patch("/api/trips/:id/status", async (req, res) => {
  try {
    const { status, driverId } = req.body;
    const sets = ["status=$1"];
    const vals = [status, req.params.id];
    let idx = 3;

    if (status === "accepted")   { sets.push(`accepted_at=NOW()`);   if (driverId) { sets.push(`driver_id=$${idx++}`); vals.splice(idx - 2, 0, driverId); } }
    if (status === "completed")  { sets.push(`completed_at=NOW()`);
      const old = await pool.query("SELECT estimated_price FROM trips WHERE id=$1", [req.params.id]);
      if (old.rows.length) { sets.push(`actual_price=$${idx++}`); vals.splice(idx - 2, 0, old.rows[0].estimated_price); }
    }
    if (status === "cancelled")  { sets.push(`completed_at=NOW()`); }

    const { rows } = await pool.query(
      `UPDATE trips SET ${sets.join(",")} WHERE id=$2 RETURNING *`,
      vals
    );
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    let driver = null;
    if (rows[0].driver_id) {
      const dr = await pool.query("SELECT * FROM drivers WHERE id=$1", [rows[0].driver_id]);
      driver = dr.rows[0];
    }
    return res.json(fmtTrip(rows[0], driver));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════════════════════
// ADMIN
// ═══════════════════════════════════════════════════════════════════════════════

app.get("/api/admin/users", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT u.*, COUNT(t.id)::int as trip_count
      FROM users u LEFT JOIN trips t ON t.user_id=u.id
      GROUP BY u.id ORDER BY u.created_at DESC
    `);
    return res.json(rows.map(r => ({ id: r.id, name: r.name, email: r.email, phone: r.phone, tripCount: r.trip_count, createdAt: r.created_at })));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.delete("/api/admin/users/:id", async (req, res) => {
  try {
    await pool.query("DELETE FROM trips WHERE user_id=$1", [req.params.id]);
    await pool.query("DELETE FROM users WHERE id=$1", [req.params.id]);
    return res.json({ success: true });
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.get("/api/admin/drivers", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT d.*,
        COUNT(t.id)::int as trip_count,
        COUNT(CASE WHEN t.status='completed' THEN 1 END)::int as completed_trips
      FROM drivers d LEFT JOIN trips t ON t.driver_id=d.id
      GROUP BY d.id ORDER BY d.created_at DESC
    `);
    return res.json(rows.map(r => ({
      id: r.id, name: r.name, email: r.email, phone: r.phone,
      vehicleType: r.vehicle_type, vehiclePlate: r.vehicle_plate,
      isOnline: r.is_online, rating: r.rating ?? null,
      currentLat: r.current_lat ?? null, currentLng: r.current_lng ?? null,
      tripCount: r.trip_count, completedTrips: r.completed_trips,
      createdAt: r.created_at,
    })));
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.delete("/api/admin/drivers/:id", async (req, res) => {
  try {
    await pool.query("UPDATE trips SET driver_id=NULL WHERE driver_id=$1", [req.params.id]);
    await pool.query("DELETE FROM drivers WHERE id=$1", [req.params.id]);
    return res.json({ success: true });
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

app.patch("/api/admin/drivers/:id/toggle-status", async (req, res) => {
  try {
    const current = await pool.query("SELECT is_online FROM drivers WHERE id=$1", [req.params.id]);
    if (!current.rows.length) return res.status(404).json({ error: "Not found" });
    const { rows } = await pool.query(
      "UPDATE drivers SET is_online=$1 WHERE id=$2 RETURNING *",
      [!current.rows[0].is_online, req.params.id]
    );
    const stats = await pool.query(
      "SELECT COUNT(*)::int as tc, COUNT(CASE WHEN status='completed' THEN 1 END)::int as cc FROM trips WHERE driver_id=$1",
      [req.params.id]
    );
    const d = rows[0]; const s = stats.rows[0];
    return res.json({ ...fmtDriver(d), tripCount: s.tc, completedTrips: s.cc });
  } catch (e) { return res.status(500).json({ error: e.message }); }
});

// ═══════════════════════════════════════════════════════════════════════════════
// STATIC FRONTEND — serves the built React app
// ═══════════════════════════════════════════════════════════════════════════════

const publicDir = path.join(__dirname, "public");
app.use(express.static(publicDir));

// SPA fallback — any non-API route returns index.html
app.get("*", (req, res) => {
  const indexFile = path.join(publicDir, "index.html");
  if (fs.existsSync(indexFile)) {
    return res.sendFile(indexFile);
  }
  return res.status(404).send("Frontend build not found. Run the build first.");
});

// ─── Start ────────────────────────────────────────────────────────────────────
initDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`🚀 RideHail server running on http://localhost:${PORT}`);
      console.log(`   API:     http://localhost:${PORT}/api/healthz`);
      console.log(`   Admin:   http://localhost:${PORT}/admin`);
    });
  })
  .catch((err) => {
    console.error("❌ Failed to init database:", err.message);
    process.exit(1);
  });
