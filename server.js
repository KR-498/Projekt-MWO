import express from "express";
import pg from "pg";
import cors from "cors";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || "domyslny_sekretny_klucz_dev";
const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: "10mb" }));

// Połączenie z bazą danych na Neon.tech
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

async function ensureDishImagesTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS dish_images (
                                               id SERIAL PRIMARY KEY,
                                               file_name VARCHAR(150),
        mime_type VARCHAR(50) NOT NULL,
        image_data BYTEA NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);
  } catch (err) {
    console.error("Błąd weryfikacji tabeli dish_images:", err.message);
  }
}

ensureDishImagesTable();

// --- NOWY KOD START: Tabela kodów rabatowych i kolumny w orders ---
async function ensurePromoAndLoyaltySchema() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS promo_codes (
        id SERIAL PRIMARY KEY,
        code VARCHAR(40) UNIQUE NOT NULL,
        discount_type VARCHAR(20) NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
        discount_value NUMERIC(10, 2) NOT NULL CHECK (discount_value > 0),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await pool.query(`
      ALTER TABLE orders
        ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) DEFAULT 0,
        ADD COLUMN IF NOT EXISTS discount_source VARCHAR(100) DEFAULT NULL;
    `);
  } catch (err) {
    console.error("Błąd weryfikacji schematu kodów rabatowych:", err.message);
  }
}

ensurePromoAndLoyaltySchema();

// Konfiguracja progów dla stałych klientów (na podstawie łącznej wydanej kwoty)
const LOYALTY_TIERS = [
  { minSpent: 1000, percent: 15, label: "Stały Klient VIP (-15%)" },
  { minSpent: 600, percent: 10, label: "Stały Klient Złoty (-10%)" },
  { minSpent: 300, percent: 5, label: "Stały Klient (-5%)" },
];

async function getUserLoyaltyStatus(userId) {
  if (!userId) {
    return { totalSpent: 0, discountPercent: 0, label: null, nextTier: LOYALTY_TIERS[LOYALTY_TIERS.length - 1] };
  }

  const res = await pool.query(
    `SELECT COALESCE(SUM(total_price), 0)::float AS total_spent
     FROM orders
     WHERE user_id = $1 AND LOWER(COALESCE(status, '')) = 'completed'`,
    [userId]
  );


  const totalSpent = Number(res.rows[0]?.total_spent || 0);
  const currentTier = LOYALTY_TIERS.find((t) => totalSpent >= t.minSpent) || null;
  const nextTier = [...LOYALTY_TIERS].reverse().find((t) => totalSpent < t.minSpent) || null;

  return {
    totalSpent: Number(totalSpent.toFixed(2)),
    discountPercent: currentTier ? currentTier.percent : 0,
    label: currentTier ? currentTier.label : null,
    nextTier: nextTier
      ? {
          minSpent: nextTier.minSpent,
          percent: nextTier.percent,
          remaining: Number((nextTier.minSpent - totalSpent).toFixed(2)),
        }
      : null,
  };
}

function calculateBestDiscount(subtotal, loyaltyStatus, promoRow) {
  let loyaltyDiscount = 0;
  if (loyaltyStatus && loyaltyStatus.discountPercent > 0) {
    loyaltyDiscount = Number(((subtotal * loyaltyStatus.discountPercent) / 100).toFixed(2));
  }

  let promoDiscount = 0;
  if (promoRow && promoRow.is_active) {
    const val = Number(promoRow.discount_value);
    if (promoRow.discount_type === "percent") {
      promoDiscount = Number(((subtotal * val) / 100).toFixed(2));
    } else {
      promoDiscount = Number(Math.min(subtotal, val).toFixed(2));
    }
  }

  if (promoDiscount > loyaltyDiscount && promoDiscount > 0) {
    return {
      discountAmount: promoDiscount,
      appliedType: "promo_code",
      appliedLabel: `Kod ${promoRow.code} (${
        promoRow.discount_type === "percent"
          ? `-${Number(promoRow.discount_value)}%`
          : `-${Number(promoRow.discount_value).toFixed(2)} zł`
      })`,
    };
  }

  if (loyaltyDiscount > 0) {
    return {
      discountAmount: loyaltyDiscount,
      appliedType: "loyalty",
      appliedLabel: loyaltyStatus.label,
    };
  }

  return {
    discountAmount: 0,
    appliedType: null,
    appliedLabel: null,
  };
}
// --- NOWY KOD KONIEC ---


function resolveDishImageUrl(req, rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return rawUrl;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/api/dish-images/")) {
    return `${req.protocol}://${req.get("host")}${trimmed}`;
  }
  return trimmed;
}

const VALID_AVAILABILITY_STATUSES = new Set([
  "available",
  "sold_out",
  "out_of_stock",
]);

function normalizeAvailabilityStatus(rawStatus, isAvailableFallback = true) {
  const cleaned = String(rawStatus || "").trim().toLowerCase();
  if (VALID_AVAILABILITY_STATUSES.has(cleaned)) {
    return cleaned;
  }
  return isAvailableFallback === false ? "sold_out" : "available";
}

function formatDishRow(req, row) {
  if (!row) return row;
  const availabilityStatus = normalizeAvailabilityStatus(
      row.availability_status,
      row.is_available,
  );
  return {
    ...row,
    image_url: resolveDishImageUrl(req, row.image_url),
    availability_status: availabilityStatus,
    is_available:
        row.is_available === false ? false : availabilityStatus === "available",
  };
}

// Serwowanie zdjęć posiłków bezpośrednio z tabeli dish_images w bazie Neon PostgreSQL
app.get("/api/dish-images/:id", async (req, res) => {
  const imageId = Number(req.params.id);
  if (!Number.isInteger(imageId) || imageId <= 0) {
    return res.status(400).send("Nieprawidłowe ID zdjęcia.");
  }

  try {
    const result = await pool.query(
        "SELECT mime_type, image_data FROM dish_images WHERE id = $1",
        [imageId],
    );
    const row = result.rows.at(0);
    if (!row || !row.image_data) {
      return res.status(404).send("Nie znaleziono zdjęcia.");
    }

    res.setHeader("Content-Type", row.mime_type || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("Content-Length", row.image_data.length);
    return res.send(row.image_data);
  } catch (err) {
    console.error("Błąd pobierania zdjęcia z bazy:", err.message);
    return res.status(500).send("Błąd serwera podczas pobierania zdjęcia.");
  }
});

const translationMemoryCache = new Map();

// Endpoint wspierający i18next dla dynamicznych nazw, opisów i tagów dań dodanych w panelu admina
app.post("/api/i18n/translate", async (req, res) => {
  const { texts, source = "pl", target = "en" } = req.body || {};
  if (!Array.isArray(texts) || texts.length === 0) {
    return res.json({ translations: {} });
  }

  const uniqueTexts = Array.from(
      new Set(
          texts
              .filter((item) => typeof item === "string")
              .map((item) => item.replace(/\s+/g, " ").trim())
              .filter((item) => item.length > 0 && item.length <= 600),
      ),
  ).slice(0, 40);

  const translations = {};

  await Promise.all(
      uniqueTexts.map(async (txt) => {
        const cacheKey = `${source}->${target}:${txt}`;
        if (translationMemoryCache.has(cacheKey)) {
          translations[txt] = translationMemoryCache.get(cacheKey);
          return;
        }

        try {
          const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
              source,
          )}&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(txt)}`;
          const apiRes = await fetch(url);
          if (!apiRes.ok) return;
          const payload = await apiRes.json();
          if (!Array.isArray(payload?.[0])) return;

          const translated = payload[0]
              .map((seg) => (Array.isArray(seg) ? seg[0] : ""))
              .join("")
              .trim();

          if (translated) {
            translationMemoryCache.set(cacheKey, translated);
            translations[txt] = translated;
          }
        } catch {
          // W razie braku połączenia pomijamy dany wpis, frontend zachowa oryginał
        }
      }),
  );

  res.json({ translations });
});

app.get("/api/dishes", async (req, res) => {
  try {
    const query = `
      SELECT
        d.id,
        d.category_id,
        d.name,
        d.description,
        d.price,
        CASE
          WHEN d.promo_expires_at IS NULL OR d.promo_expires_at > NOW() THEN d.promo_price
          ELSE NULL
          END AS promo_price,
        CASE
          WHEN d.promo_expires_at IS NULL OR d.promo_expires_at > NOW() THEN d.promo_expires_at
          ELSE NULL
          END AS promo_expires_at,
        d.tag,
        d.is_available,
        d.availability_status,
        d.image_url,
        c.name AS category_name,
        c.display_order
      FROM dishes d
             JOIN categories c ON d.category_id = c.id
      WHERE (d.is_available = TRUE OR d.availability_status IN ('sold_out', 'out_of_stock'))
      ORDER BY c.display_order, d.id;
    `;
    const result = await pool.query(query);
    res.json(result.rows.map((row) => formatDishRow(req, row)));
  } catch (err) {
    console.error("Błąd połączenia z bazą w chmurze:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas pobierania menu" });
  }
});

// Pobieranie kategorii dań z bazy danych
app.get("/api/categories", async (req, res) => {
  try {
    const result = await pool.query(
        "SELECT id, name, display_order FROM categories ORDER BY display_order, id;",
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Błąd podczas pobierania kategorii:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas pobierania kategorii" });
  }
});

// Pobieranie kategorii dań dziecięcych z bazy danych
app.get("/api/child-categories", async (req, res) => {
  try {
    const result = await pool.query(
        "SELECT id, name, display_order FROM child_dishes_categories ORDER BY display_order, id;",
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Błąd podczas pobierania kategorii dziecięcych:", err.message);
    res
        .status(500)
        .json({ error: "Błąd serwera podczas pobierania kategorii dziecięcych" });
  }
});

// Pobieranie dań dziecięcych z tabel child_dishes oraz child_dishes_categories
app.get("/api/child-dishes", async (req, res) => {
  try {
    const query = `
      SELECT
        cd.id,
        cd.category_id,
        cd.name,
        cd.description,
        cd.price,
        CASE
          WHEN cd.promo_expires_at IS NULL OR cd.promo_expires_at > NOW() THEN cd.promo_price
          ELSE NULL
          END AS promo_price,
        CASE
          WHEN cd.promo_expires_at IS NULL OR cd.promo_expires_at > NOW() THEN cd.promo_expires_at
          ELSE NULL
          END AS promo_expires_at,
        cd.tag,
        cd.is_available,
        cd.availability_status,
        cd.image_url,
        cdc.name AS category_name,
        cdc.display_order
      FROM child_dishes cd
             JOIN child_dishes_categories cdc ON cd.category_id = cdc.id
      WHERE (cd.is_available = TRUE OR cd.availability_status IN ('sold_out', 'out_of_stock'))
      ORDER BY cdc.display_order, cd.id;
    `;
    const result = await pool.query(query);
    res.json(result.rows.map((row) => formatDishRow(req, row)));
  } catch (err) {
    console.error("Błąd pobierania menu dziecięcego:", err.message);
    res
        .status(500)
        .json({ error: "Błąd serwera podczas pobierania menu dziecięcego" });
  }
});

// Pobieranie godzin otwarcia z bazy danych
app.get("/api/opening-hours", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, days_label, open_time, close_time, display_order
      FROM opening_hours
      ORDER BY display_order, id;
    `);
    res.json(result.rows);
  } catch (err) {
    console.error("Błąd podczas pobierania godzin otwarcia:", err.message);
    res
        .status(500)
        .json({ error: "Błąd serwera podczas pobierania godzin otwarcia" });
  }
});

// Pobieranie godzin pracy kuchni dla konkretnej daty (podpowiedź w koszyku)
app.get("/api/kitchen-hours", async (req, res) => {
  const { date } = req.query;
  if (!date) {
    return res.status(400).json({ error: "Brak parametru date." });
  }

  try {
    const hours = await getOpeningHours(date);
    if (!hours) {
      return res.json({ isClosed: true });
    }

    const closeMinutes = timeToMinutes(hours.close) - 30;
    const lastOrderHour = `${String(Math.floor(closeMinutes / 60)).padStart(2, "0")}:${String(closeMinutes % 60).padStart(2, "0")}`;

    res.json({
      isClosed: false,
      open: hours.open,
      close: hours.close,
      lastOrder: lastOrderHour,
    });
  } catch (err) {
    console.error("Błąd pobierania godzin otwarcia:", err.message);
    res.status(500).json({ error: "Błąd serwera" });
  }
});

// Middleware: opcjonalne rozpoznanie zalogowanego użytkownika (nie blokuje gości)
function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.split(" ").at(1);
    try {
      req.user = jwt.verify(token, JWT_SECRET);
    } catch {
      req.user = null;
    }
  } else {
    req.user = null;
  }
  next();
}

// Middleware: wymaga zalogowania (historia zamówień i oceny posiłków)
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Wymagane zalogowanie." });
  }
  try {
    req.user = jwt.verify(authHeader.split(" ").at(1), JWT_SECRET);
    next();
  } catch {
    return res
        .status(401)
        .json({ error: "Sesja wygasła lub nieprawidłowy token." });
  }
}

// Middleware: wymaga roli administratora (konto admin@admin.com)
function requireAdmin(req, res, next) {
  if (
      !req.user ||
      req.user.role !== "admin" ||
      String(req.user.email || "").toLowerCase() !== "admin@admin.com"
  ) {
    return res.status(403).json({ error: "Brak uprawnień administratora." });
  }
  next();
}

const ISO_DAYS_META = [
  { iso: 1, label: "Poniedziałek", rangeEnd: "poniedziałek" },
  { iso: 2, label: "Wtorek", rangeEnd: "wtorek" },
  { iso: 3, label: "Środa", rangeEnd: "środa" },
  { iso: 4, label: "Czwartek", rangeEnd: "czwartek" },
  { iso: 5, label: "Piątek", rangeEnd: "piątek" },
  { iso: 6, label: "Sobota", rangeEnd: "sobota" },
  { iso: 7, label: "Niedziela", rangeEnd: "niedziela" },
];

// Aktualizacja godzin otwarcia w bazie danych (tylko admin@admin.com)
app.put("/api/opening-hours", requireAuth, requireAdmin, async (req, res) => {
  const { schedule } = req.body;
  if (!Array.isArray(schedule) || schedule.length !== 7) {
    return res.status(400).json({
      error: "Nieprawidłowy format harmonogramu tygodnia.",
    });
  }

  const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
  const normalizedDays = [];

  for (const meta of ISO_DAYS_META) {
    const entry = schedule.find((d) => Number(d.isoDay) === meta.iso);
    if (!entry || !entry.isOpen) {
      normalizedDays.push({
        ...meta,
        isOpen: false,
        openTime: null,
        closeTime: null,
      });
      continue;
    }

    const openTime = String(entry.openTime || "").slice(0, 5);
    const closeTime = String(entry.closeTime || "").slice(0, 5);

    if (!timeRegex.test(openTime) || !timeRegex.test(closeTime)) {
      return res.status(400).json({
        error: `Podaj poprawne godziny w formacie HH:MM dla dnia: ${meta.label}.`,
      });
    }

    if (timeToMinutes(openTime) >= timeToMinutes(closeTime)) {
      return res.status(400).json({
        error: `Godzina zamknięcia musi być późniejsza niż otwarcia (${meta.label}).`,
      });
    }

    normalizedDays.push({ ...meta, isOpen: true, openTime, closeTime });
  }

  const groupedRows = [];
  for (const day of normalizedDays) {
    if (!day.isOpen) continue;
    const prev = groupedRows.at(-1);
    if (
        prev &&
        prev.endIso === day.iso - 1 &&
        prev.openTime === day.openTime &&
        prev.closeTime === day.closeTime
    ) {
      prev.endIso = day.iso;
      prev.endLabel = day.rangeEnd;
    } else {
      groupedRows.push({
        startIso: day.iso,
        endIso: day.iso,
        startLabel: day.label,
        endLabel: day.rangeEnd,
        openTime: day.openTime,
        closeTime: day.closeTime,
      });
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM opening_hours");

    const insertedRows = [];
    for (let i = 0; i < groupedRows.length; i++) {
      const g = groupedRows[i];
      const daysLabel =
          g.startIso === g.endIso ? g.startLabel : `${g.startLabel}–${g.endLabel}`;
      const insertRes = await client.query(
          `INSERT INTO opening_hours (days_label, open_time, close_time, display_order)
           VALUES ($1, $2, $3, $4)
             RETURNING id, days_label, open_time, close_time, display_order`,
          [daysLabel, g.openTime, g.closeTime, i + 1],
      );
      insertedRows.push(insertRes.rows[0]);
    }

    await client.query("COMMIT");
    res.json({
      success: true,
      message: "Godziny otwarcia zostały zaktualizowane w bazie danych.",
      rows: insertedRows,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Błąd aktualizacji godzin otwarcia:", err.message);
    res.status(500).json({
      error: "Błąd serwera podczas zapisywania godzin otwarcia.",
    });
  } finally {
    client.release();
  }
});

// Masowe ustawianie promocji dla dań głównych (ID > 0) oraz dziecięcych (ID < 0)
app.put(
    "/api/admin/dishes/bulk-discount",
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const { dishIds, discountType, discountValue, expiresAt } = req.body;

      if (!Array.isArray(dishIds) || dishIds.length === 0) {
        return res
            .status(400)
            .json({ error: "Zaznacz przynajmniej jedną potrawę z listy." });
      }

      const numericIds = dishIds
          .map(Number)
          .filter((id) => Number.isInteger(id) && id !== 0);

      if (numericIds.length === 0) {
        return res
            .status(400)
            .json({ error: "Nieprawidłowe identyfikatory potraw." });
      }

      const mainIds = numericIds.filter((id) => id > 0);
      const childIds = numericIds
          .filter((id) => id < 0)
          .map((id) => Math.abs(id));

      const val = Number(String(discountValue).replace(",", "."));
      if (Number.isNaN(val) || val <= 0) {
        return res
            .status(400)
            .json({ error: "Podaj poprawną wartość zniżki większą od 0." });
      }
      if (discountType === "percent" && val >= 100) {
        return res
            .status(400)
            .json({ error: "Rabat procentowy musi być mniejszy niż 100%." });
      }

      let parsedExpiresAt = null;
      if (expiresAt) {
        const expDate = new Date(expiresAt);
        if (Number.isNaN(expDate.getTime()) || expDate <= new Date()) {
          return res.status(400).json({
            error: "Data wygaśnięcia promocji musi być w przyszłości.",
          });
        }
        parsedExpiresAt = expDate.toISOString();
      }

      try {
        const targets = [];

        if (mainIds.length > 0) {
          const mainRes = await pool.query(
              "SELECT id, name, price FROM dishes WHERE id = ANY($1::int[]);",
              [mainIds],
          );
          for (const r of mainRes.rows) {
            targets.push({
              table: "dishes",
              id: r.id,
              name: r.name,
              price: Number(r.price),
            });
          }
        }

        if (childIds.length > 0) {
          const childRes = await pool.query(
              "SELECT id, name, price FROM child_dishes WHERE id = ANY($1::int[]);",
              [childIds],
          );
          for (const r of childRes.rows) {
            targets.push({
              table: "child_dishes",
              id: r.id,
              name: r.name,
              price: Number(r.price),
            });
          }
        }

        if (targets.length === 0) {
          return res
              .status(404)
              .json({ error: "Nie znaleziono wybranych potraw." });
        }

        for (const item of targets) {
          const newPromoPrice =
              discountType === "percent"
                  ? Number((item.price * (1 - val / 100)).toFixed(2))
                  : Number(val.toFixed(2));

          if (newPromoPrice <= 0 || newPromoPrice >= item.price) {
            return res.status(400).json({
              error: `Cena po rabacie dla dania „${item.name}” (${newPromoPrice.toFixed(2)} zł) musi być niższa niż regularna (${item.price.toFixed(2)} zł).`,
            });
          }
        }

        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          for (const item of targets) {
            const newPromoPrice =
                discountType === "percent"
                    ? Number((item.price * (1 - val / 100)).toFixed(2))
                    : Number(val.toFixed(2));

            await client.query(
                `UPDATE ${item.table} SET promo_price = $1, promo_expires_at = $2 WHERE id = $3;`,
                [newPromoPrice, parsedExpiresAt, item.id],
            );
          }
          await client.query("COMMIT");
        } catch (dbErr) {
          await client.query("ROLLBACK");
          throw dbErr;
        } finally {
          client.release();
        }

        res.json({
          success: true,
          message: `Aktywowano promocję dla ${targets.length} potraw!`,
        });
      } catch (err) {
        console.error("Błąd masowej aktualizacji zniżek:", err.message);
        res
            .status(500)
            .json({ error: "Błąd serwera podczas zapisywania promocji." });
      }
    },
);

// Usuwanie pojedynczej promocji (ID > 0 -> dishes, ID < 0 -> child_dishes)
app.delete(
    "/api/admin/dishes/:id/discount",
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const rawId = Number(req.params.id);
      if (!Number.isInteger(rawId) || rawId === 0) {
        return res
            .status(400)
            .json({ error: "Nieprawidłowy identyfikator potrawy." });
      }

      const table = rawId < 0 ? "child_dishes" : "dishes";
      const dbId = Math.abs(rawId);

      try {
        await pool.query(
            `UPDATE ${table} SET promo_price = NULL, promo_expires_at = NULL WHERE id = $1;`,
            [dbId],
        );
        res.json({ success: true, message: "Promocja została usunięta." });
      } catch (err) {
        console.error("Błąd usuwania promocji:", err.message);
        res
            .status(500)
            .json({ error: "Błąd serwera podczas usuwania promocji." });
      }
    },
);

// Szybka zmiana statusu dostępności dania (ID > 0 -> dishes, ID < 0 -> child_dishes)
app.patch(
    "/api/admin/dishes/:id/availability",
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const rawId = Number(req.params.id);
      if (!Number.isInteger(rawId) || rawId === 0) {
        return res
            .status(400)
            .json({ error: "Nieprawidłowy identyfikator potrawy." });
      }

      const requestedStatus = String(req.body?.availability_status || "")
          .trim()
          .toLowerCase();
      if (!VALID_AVAILABILITY_STATUSES.has(requestedStatus)) {
        return res.status(400).json({
          error:
              "Nieprawidłowy status dostępności. Dozwolone: available, sold_out, out_of_stock.",
        });
      }

      const isKidsDish = rawId < 0;
      const table = isKidsDish ? "child_dishes" : "dishes";
      const catTable = isKidsDish ? "child_dishes_categories" : "categories";
      const dbId = Math.abs(rawId);
      const isAvailable = requestedStatus === "available";

      try {
        const updateRes = await pool.query(
            `UPDATE ${table} AS d
         SET availability_status = $1,
             is_available = $2
         FROM ${catTable} AS c
         WHERE d.id = $3 AND d.category_id = c.id
         RETURNING
           d.id,
           d.category_id,
           d.name,
           d.description,
           d.price,
           CASE
             WHEN d.promo_expires_at IS NULL OR d.promo_expires_at > NOW() THEN d.promo_price
             ELSE NULL
           END AS promo_price,
           CASE
             WHEN d.promo_expires_at IS NULL OR d.promo_expires_at > NOW() THEN d.promo_expires_at
             ELSE NULL
           END AS promo_expires_at,
           d.tag,
           d.is_available,
           d.availability_status,
           d.image_url,
           c.name AS category_name,
           c.display_order;`,
            [requestedStatus, isAvailable, dbId],
        );

        if (updateRes.rows.length === 0) {
          return res
              .status(404)
              .json({ error: "Nie znaleziono wybranej potrawy." });
        }

        const statusLabels = {
          available: "Dostępne",
          sold_out: "Wyprzedane",
          out_of_stock: "Brak w magazynie",
        };

        res.json({
          success: true,
          message: `Zmieniono status dania „${updateRes.rows[0].name}” na: ${statusLabels[requestedStatus]}.`,
          dish: formatDishRow(req, {
            ...updateRes.rows[0],
            is_kids_dish: isKidsDish,
          }),
        });
      } catch (err) {
        console.error("Błąd zmiany statusu dostępności:", err.message);
        res.status(500).json({
          error: "Błąd serwera podczas zmiany statusu dostępności.",
        });
      }
    },
);

// ==========================================
// ZARZĄDZANIE POSIŁKAMI PRZEZ ADMINA (dishes & child_dishes)
// ==========================================

// --- NOWY KOD START: Endpointy kodów rabatowych i programu lojalnościowego ---

// Pobieranie listy wszystkich kodów rabatowych (tylko admin)
app.get("/api/admin/promo-codes", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const result = await pool.query(
      "SELECT id, code, discount_type, discount_value, is_active, created_at FROM promo_codes ORDER BY created_at DESC, id DESC;"
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Błąd pobierania kodów rabatowych:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas pobierania kodów rabatowych." });
  }
});

// Dodawanie nowego kodu rabatowego (tylko admin)
app.post("/api/admin/promo-codes", requireAuth, requireAdmin, async (req, res) => {
  const rawCode = String(req.body?.code || "").trim().toUpperCase();
  const discountType = String(req.body?.discountType || "").trim().toLowerCase();
  const discountValue = Number(String(req.body?.discountValue || "").replace(",", "."));

  if (!/^[A-Z0-9_-]{3,30}$/.test(rawCode)) {
    return res.status(400).json({
      error: "Kod musi mieć od 3 do 30 znaków (tylko wielkie litery, cyfry, - lub _).",
    });
  }

  if (discountType !== "percent" && discountType !== "fixed") {
    return res.status(400).json({ error: "Nieprawidłowy typ rabatu." });
  }

  if (!Number.isFinite(discountValue) || discountValue <= 0) {
    return res.status(400).json({ error: "Wartość rabatu musi być większa od 0." });
  }

  if (discountType === "percent" && discountValue > 90) {
    return res.status(400).json({ error: "Rabat procentowy nie może przekraczać 90%." });
  }

  try {
    const insertRes = await pool.query(
      `INSERT INTO promo_codes (code, discount_type, discount_value, is_active)
       VALUES ($1, $2, $3, TRUE)
       RETURNING id, code, discount_type, discount_value, is_active, created_at;`,
      [rawCode, discountType, discountValue.toFixed(2)]
    );

    res.status(201).json({
      success: true,
      message: `Dodano kod rabatowy „${rawCode}”.`,
      promoCode: insertRes.rows[0],
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: `Kod „${rawCode}” już istnieje w bazie.` });
    }
    console.error("Błąd dodawania kodu rabatowego:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas dodawania kodu rabatowego." });
  }
});

// Aktywacja / dezaktywacja kodu rabatowego (tylko admin)
// --- NOWY KOD START: Usuwanie nieaktywnego kodu rabatowego (tylko admin) ---
app.patch("/api/admin/promo-codes/:id/toggle", requireAuth, requireAdmin, async (req, res) => {
  const promoId = Number(req.params.id);
  if (!Number.isInteger(promoId) || promoId <= 0) {
    return res.status(400).json({ error: "Nieprawidłowe ID kodu." });
  }

  try {
    const updateRes = await pool.query(
      `UPDATE promo_codes
       SET is_active = NOT is_active
       WHERE id = $1
       RETURNING id, code, discount_type, discount_value, is_active, created_at;`,
      [promoId]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: "Nie znaleziono takiego kodu rabatowego." });
    }

    const updated = updateRes.rows[0];
    res.json({
      success: true,
      message: `Kod „${updated.code}” został ${updated.is_active ? "aktywowany" : "dezaktywowany"}.`,
      promoCode: updated,
    });
  } catch (err) {
    console.error("Błąd zmiany statusu kodu:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas aktualizacji kodu." });
  }
});

app.delete("/api/admin/promo-codes/:id", requireAuth, requireAdmin, async (req, res) => {
  const promoId = Number(req.params.id);
  if (!Number.isInteger(promoId) || promoId <= 0) {
    return res.status(400).json({ error: "Nieprawidłowe ID kodu." });
  }

  try {
    const checkRes = await pool.query(
      "SELECT id, code, is_active FROM promo_codes WHERE id = $1 LIMIT 1;",
      [promoId]
    );
    const promo = checkRes.rows.at(0);

    if (!promo) {
      return res.status(404).json({ error: "Nie znaleziono takiego kodu rabatowego." });
    }

    if (promo.is_active) {
      return res.status(400).json({
        error: "Możesz usunąć tylko nieaktywny kod. Najpierw go dezaktywuj.",
      });
    }

    await pool.query("DELETE FROM promo_codes WHERE id = $1;", [promoId]);

    res.json({
      success: true,
      message: `Usunięto nieaktywny kod „${promo.code}”.`,
      deletedId: promoId,
    });
  } catch (err) {
    console.error("Błąd usuwania kodu rabatowego:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas usuwania kodu." });
  }
});
// --- NOWY KOD KONIEC ---


// Status lojalnościowy zalogowanego klienta (do wyświetlenia w koszyku/profilu)
app.get("/api/loyalty/status", optionalAuth, async (req, res) => {
  try {
    const status = await getUserLoyaltyStatus(req.user?.id || null);
    res.json(status);
  } catch (err) {
    console.error("Błąd sprawdzania statusu stałego klienta:", err.message);
    res.status(500).json({ error: "Błąd serwera." });
  }
});

// Walidacja kodu rabatowego wpisanej przez klienta w koszyku
app.post("/api/promo-codes/validate", optionalAuth, async (req, res) => {
  const code = String(req.body?.code || "").trim().toUpperCase();
  if (!code) {
    return res.status(400).json({ error: "Wpisz kod rabatowy." });
  }

  try {
    const result = await pool.query(
      "SELECT id, code, discount_type, discount_value, is_active FROM promo_codes WHERE UPPER(code) = $1 LIMIT 1;",
      [code]
    );
    const promo = result.rows.at(0);

    if (!promo || !promo.is_active) {
      return res.status(404).json({ error: "Podany kod rabatowy jest nieprawidłowy lub nieaktywny." });
    }

    res.json({
      valid: true,
      promoCode: {
        code: promo.code,
        discountType: promo.discount_type,
        discountValue: Number(promo.discount_value),
      },
    });
  } catch (err) {
    console.error("Błąd walidacji kodu rabatowego:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas sprawdzania kodu." });
  }
});
// --- NOWY KOD KONIEC ---




const IMAGE_MIME_TO_EXT = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/avif": ".avif",
};

function slugifyDishName(name) {
  const polishMap = {
    ą: "a",
    ć: "c",
    ę: "e",
    ł: "l",
    ń: "n",
    ó: "o",
    ś: "s",
    ź: "z",
    ż: "z",
  };
  return (
      String(name || "")
          .toLowerCase()
          .replace(/[ąćęłńóśźż]/g, (ch) => polishMap[ch] || ch)
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 40) || "posilek"
  );
}

async function saveUploadedDishImage(imageData, dishName, dbQueryable = pool) {
  const match = imageData.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    const err = new Error("Nieprawidłowy format przesłanego pliku graficznego.");
    err.statusCode = 400;
    throw err;
  }

  const rawMime = match[1].toLowerCase();
  const ext = IMAGE_MIME_TO_EXT[rawMime];
  if (!ext) {
    const err = new Error("Dozwolone formaty zdjęć to: JPG, PNG, WEBP oraz AVIF.");
    err.statusCode = 400;
    throw err;
  }

  const normalizedMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length === 0 || buffer.length > 6 * 1024 * 1024) {
    const err = new Error("Rozmiar zdjęcia nie może przekraczać 6 MB.");
    err.statusCode = 400;
    throw err;
  }

  const fileName = `${slugifyDishName(dishName)}-${Date.now()}${ext}`;
  const insertImg = await dbQueryable.query(
      `INSERT INTO dish_images (file_name, mime_type, image_data)
       VALUES ($1, $2, $3)
         RETURNING id`,
      [fileName, normalizedMime, buffer],
  );
  return `/api/dish-images/${insertImg.rows[0].id}`;
}

async function deleteStoredDishImageIfUnused(imageUrl, dbQueryable = pool) {
  if (!imageUrl || typeof imageUrl !== "string") return;

  const cleanUrl = imageUrl.trim().split(/[?#]/)[0];
  const match = cleanUrl.match(/\/api\/dish-images\/(\d+)$/);
  if (!match) return;

  const imageId = Number(match[1]);
  if (!Number.isInteger(imageId) || imageId <= 0) return;

  const relPath = `/api/dish-images/${imageId}`;
  const absPattern = `%://%/api/dish-images/${imageId}`;

  try {
    const usageDishes = await dbQueryable.query(
        `SELECT COUNT(*)::int AS cnt
         FROM dishes
         WHERE (is_available = TRUE OR availability_status IN ('sold_out', 'out_of_stock'))
           AND (image_url = $1 OR image_url LIKE $2)`,
        [relPath, absPattern],
    );
    if ((usageDishes.rows[0]?.cnt ?? 0) > 0) {
      return;
    }

    try {
      const usageChild = await dbQueryable.query(
          `SELECT COUNT(*)::int AS cnt
           FROM child_dishes
           WHERE (is_available = TRUE OR availability_status IN ('sold_out', 'out_of_stock'))
             AND (image_url = $1 OR image_url LIKE $2)`,
          [relPath, absPattern],
      );
      if ((usageChild.rows[0]?.cnt ?? 0) > 0) {
        return;
      }
    } catch {
      // Ignorujemy, jeśli tabela child_dishes jeszcze nie istnieje
    }

    await dbQueryable.query("DELETE FROM dish_images WHERE id = $1", [imageId]);
  } catch (err) {
    console.error(
        `Nie udało się usunąć zdjęcia #${imageId} z tabeli dish_images:`,
        err.message,
    );
  }
}

// Dodawanie nowego posiłku do bazy danych wraz z zapisem zdjęcia w tabeli dish_images (tylko admin@admin.com)
app.post("/api/dishes", requireAuth, requireAdmin, async (req, res) => {
  const {
    category_id,
    name,
    description,
    price,
    tag,
    image_data,
    availability_status,
  } = req.body;

  const trimmedName = String(name || "").trim();
  const categoryIdNum = Number(category_id);
  const rawPriceStr = String(price ?? "").trim();
  const parsedPrice = Number(rawPriceStr.replace(",", "."));

  if (!trimmedName || trimmedName.length > 100) {
    return res.status(400).json({
      error: "Podaj nazwę posiłku (maksymalnie 100 znaków).",
    });
  }

  if (!Number.isInteger(categoryIdNum) || categoryIdNum <= 0) {
    return res.status(400).json({ error: "Wybierz poprawną kategorię dania." });
  }

  if (!/^\d+[.,]\d{2}$/.test(rawPriceStr)) {
    return res.status(400).json({
      error: "Cena musi mieć dokładnie 2 cyfry po przecinku (np. 39,00).",
    });
  }

  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > 999999.99) {
    return res.status(400).json({ error: "Podaj poprawną cenę większą od 0." });
  }

  const cleanDesc = description ? String(description).trim() : "";
  const cleanTag = tag ? String(tag).trim().slice(0, 30) : null;

  if (!cleanDesc) {
    return res.status(400).json({ error: "Podaj opis posiłku." });
  }

  if (!image_data || typeof image_data !== "string") {
    return res
        .status(400)
        .json({ error: "Wybierz zdjęcie posiłku z komputera." });
  }

  const nextAvailabilityStatus =
      availability_status !== undefined
          ? String(availability_status || "").trim().toLowerCase()
          : "available";
  if (!VALID_AVAILABILITY_STATUSES.has(nextAvailabilityStatus)) {
    return res.status(400).json({ error: "Nieprawidłowy status dostępności." });
  }
  const isAvailable = nextAvailabilityStatus === "available";

  try {
    const catCheck = await pool.query(
        "SELECT id, name, display_order FROM categories WHERE id = $1",
        [categoryIdNum],
    );
    if (catCheck.rows.length === 0) {
      return res.status(404).json({ error: "Wybrana kategoria nie istnieje." });
    }

    const savedImagePath = await saveUploadedDishImage(image_data, trimmedName);

    const insertRes = await pool.query(
        `INSERT INTO dishes (category_id, name, description, price, tag, is_available, availability_status, image_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, category_id, name, description, price, tag, is_available, availability_status, image_url;`,
        [
          categoryIdNum,
          trimmedName,
          cleanDesc,
          parsedPrice.toFixed(2),
          cleanTag,
          isAvailable,
          nextAvailabilityStatus,
          savedImagePath,
        ],
    );

    const createdDish = formatDishRow(req, {
      ...insertRes.rows[0],
      category_name: catCheck.rows[0].name,
      display_order: catCheck.rows[0].display_order,
    });

    res.status(201).json({
      success: true,
      message: `Dodano posiłek „${trimmedName}”.`,
      dish: createdDish,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error("Błąd dodawania posiłku:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas dodawania posiłku." });
  }
});

// Pełna edycja posiłku w bazie danych (nazwa, kategoria, cena, opis, tag, status, zdjęcie — tylko admin@admin.com)
app.patch("/api/dishes/:id", requireAuth, requireAdmin, async (req, res) => {
  const dishId = Number(req.params.id);
  if (!Number.isInteger(dishId) || dishId <= 0) {
    return res.status(400).json({ error: "Nieprawidłowe ID posiłku." });
  }

  try {
    const existingRes = await pool.query(
        "SELECT id, category_id, name, description, price, promo_price, promo_expires_at, tag, is_available, availability_status, image_url FROM dishes WHERE id = $1",
        [dishId],
    );

    if (existingRes.rows.length === 0) {
      return res.status(404).json({ error: "Nie znaleziono takiego posiłku." });
    }
    const existing = existingRes.rows[0];

    const {
      category_id,
      name,
      description,
      price,
      tag,
      image_data,
      availability_status,
    } = req.body;

    const trimmedName =
        name !== undefined
            ? String(name || "").trim()
            : String(existing.name || "").trim();
    if (!trimmedName || trimmedName.length > 100) {
      return res.status(400).json({
        error: "Podaj nazwę posiłku (maksymalnie 100 znaków).",
      });
    }

    const categoryIdNum =
        category_id !== undefined
            ? Number(category_id)
            : Number(existing.category_id);
    if (!Number.isInteger(categoryIdNum) || categoryIdNum <= 0) {
      return res.status(400).json({ error: "Wybierz poprawną kategorię dania." });
    }

    const rawPriceStr =
        price !== undefined
            ? String(price ?? "").trim()
            : Number(existing.price).toFixed(2);
    if (!/^\d+[.,]\d{2}$/.test(rawPriceStr)) {
      return res.status(400).json({
        error: "Cena musi mieć dokładnie 2 cyfry po przecinku (np. 39,00).",
      });
    }

    const parsedPrice = Number(rawPriceStr.replace(",", "."));
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > 999999.99) {
      return res.status(400).json({ error: "Podaj poprawną cenę większą od 0." });
    }

    const cleanDesc =
        description !== undefined
            ? String(description || "").trim()
            : String(existing.description || "").trim();
    if (!cleanDesc) {
      return res.status(400).json({ error: "Podaj opis posiłku." });
    }

    const cleanTag =
        tag !== undefined
            ? String(tag || "").trim().slice(0, 30) || null
            : existing.tag;

    const hasStatusInBody = availability_status !== undefined;
    let nextAvailabilityStatus = normalizeAvailabilityStatus(
        existing.availability_status,
        existing.is_available,
    );
    if (hasStatusInBody) {
      const requested = String(availability_status || "").trim().toLowerCase();
      if (!VALID_AVAILABILITY_STATUSES.has(requested)) {
        return res.status(400).json({
          error: "Nieprawidłowy status dostępności.",
        });
      }
      nextAvailabilityStatus = requested;
    }
    const nextIsAvailable = hasStatusInBody
        ? nextAvailabilityStatus === "available"
        : existing.is_available;

    const catCheck = await pool.query(
        "SELECT id, name, display_order FROM categories WHERE id = $1",
        [categoryIdNum],
    );
    if (catCheck.rows.length === 0) {
      return res.status(404).json({ error: "Wybrana kategoria nie istnieje." });
    }

    let nextImageUrl = existing.image_url;
    if (image_data && typeof image_data === "string") {
      nextImageUrl = await saveUploadedDishImage(image_data, trimmedName);
    }

    if (!nextImageUrl) {
      return res.status(400).json({ error: "Wybierz zdjęcie posiłku z komputera." });
    }

    let nextPromoPrice = existing.promo_price;
    let nextPromoExpiresAt = existing.promo_expires_at;
    const isPromoActive =
        existing.promo_price !== null &&
        (!existing.promo_expires_at ||
            new Date(existing.promo_expires_at) > new Date());

    if (isPromoActive) {
      const oldPrice = Number(existing.price);
      const oldPromo = Number(existing.promo_price);

      if (parsedPrice <= oldPromo) {
        // Nowa cena bazowa jest niższa lub równa cenie promocyjnej — zdejmujemy promocję
        nextPromoPrice = null;
        nextPromoExpiresAt = null;
      } else if (oldPrice > 0 && oldPromo > 0 && oldPromo < oldPrice) {
        const discountPercent =
            Math.round((1 - oldPromo / oldPrice) * 10000) / 100;
        nextPromoPrice = Number(
            (parsedPrice * (1 - discountPercent / 100)).toFixed(2),
        );
        if (nextPromoPrice <= 0 || nextPromoPrice >= parsedPrice) {
          nextPromoPrice = null;
          nextPromoExpiresAt = null;
        }
      }
    }

    const updateRes = await pool.query(
        `UPDATE dishes
         SET category_id = $1,
             name = $2,
             description = $3,
             price = $4,
             promo_price = $5,
             promo_expires_at = $6,
             tag = $7,
             is_available = $8,
             availability_status = $9,
             image_url = $10
         WHERE id = $11
           RETURNING id, category_id, name, description, price, promo_price, promo_expires_at, tag, is_available, availability_status, image_url;`,
        [
          categoryIdNum,
          trimmedName,
          cleanDesc,
          parsedPrice.toFixed(2),
          nextPromoPrice,
          nextPromoExpiresAt,
          cleanTag,
          nextIsAvailable,
          nextAvailabilityStatus,
          nextImageUrl,
          dishId,
        ],
    );

    if (trimmedName !== existing.name) {
      try {
        await pool.query(
            "UPDATE dish_reviews SET dish_name = $1 WHERE dish_id = $2",
            [trimmedName, dishId],
        );
      } catch {
        // Ignorujemy jeśli tabela opinii nie wymaga aktualizacji
      }
    }

    if (nextImageUrl !== existing.image_url) {
      await deleteStoredDishImageIfUnused(existing.image_url, pool);
    }

    const updatedDish = formatDishRow(req, {
      ...updateRes.rows[0],
      category_name: catCheck.rows[0].name,
      display_order: catCheck.rows[0].display_order,
    });

    res.json({
      success: true,
      message: `Zaktualizowano posiłek „${updatedDish.name}”.`,
      dish: updatedDish,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error("Błąd aktualizacji posiłku:", err.message);
    res
        .status(500)
        .json({ error: "Błąd serwera podczas zapisywania zmian posiłku." });
  }
});

// Usuwanie posiłku z bazy danych wraz z plikiem zdjęcia w tabeli dish_images (tylko admin@admin.com)
app.delete("/api/dishes/:id", requireAuth, requireAdmin, async (req, res) => {
  const dishId = Number(req.params.id);
  if (!Number.isInteger(dishId) || dishId <= 0) {
    return res.status(400).json({ error: "Nieprawidłowe ID posiłku." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    await client.query("SAVEPOINT sp_reviews");
    try {
      await client.query("DELETE FROM dish_reviews WHERE dish_id = $1", [dishId]);
    } catch {
      await client.query("ROLLBACK TO SAVEPOINT sp_reviews");
    }

    let deletedRow = null;
    await client.query("SAVEPOINT sp_delete_dish");
    try {
      const delRes = await client.query(
          "DELETE FROM dishes WHERE id = $1 RETURNING id, name, image_url",
          [dishId],
      );
      deletedRow = delRes.rows[0] || null;
    } catch (delErr) {
      await client.query("ROLLBACK TO SAVEPOINT sp_delete_dish");
      if (delErr.code === "23503") {
        const hideRes = await client.query(
            "UPDATE dishes SET is_available = FALSE, availability_status = 'available' WHERE id = $1 RETURNING id, name, image_url",
            [dishId],
        );
        deletedRow = hideRes.rows[0] || null;
      } else {
        throw delErr;
      }
    }

    if (!deletedRow) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Nie znaleziono takiego posiłku." });
    }

    await client.query("COMMIT");
    await deleteStoredDishImageIfUnused(deletedRow.image_url, client);

    res.json({
      success: true,
      message: `Usunięto posiłek „${deletedRow.name}”.`,
      deletedId: deletedRow.id,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Błąd usuwania posiłku:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas usuwania posiłku." });
  } finally {
    client.release();
  }
});

// ==========================================
// ZARZĄDZANIE POSIŁKAMI DZIECIĘCYMI PRZEZ ADMINA (child_dishes)
// ==========================================

app.post("/api/child-dishes", requireAuth, requireAdmin, async (req, res) => {
  const {
    category_id,
    name,
    description,
    price,
    tag,
    image_data,
    availability_status,
  } = req.body;

  const trimmedName = String(name || "").trim();
  const categoryIdNum = Number(category_id);
  const rawPriceStr = String(price ?? "").trim();
  const parsedPrice = Number(rawPriceStr.replace(",", "."));

  if (!trimmedName || trimmedName.length > 100) {
    return res.status(400).json({
      error: "Podaj nazwę posiłku (maksymalnie 100 znaków).",
    });
  }

  if (!Number.isInteger(categoryIdNum) || categoryIdNum <= 0) {
    return res.status(400).json({ error: "Wybierz poprawną kategorię dania." });
  }

  if (!/^\d+[.,]\d{2}$/.test(rawPriceStr)) {
    return res.status(400).json({
      error: "Cena musi mieć dokładnie 2 cyfry po przecinku (np. 24,00).",
    });
  }

  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0 || parsedPrice > 999999.99) {
    return res.status(400).json({ error: "Podaj poprawną cenę większą od 0." });
  }

  const cleanDesc = description ? String(description).trim() : "";
  const cleanTag = tag ? String(tag).trim().slice(0, 30) : null;

  if (!cleanDesc) {
    return res.status(400).json({ error: "Podaj opis posiłku." });
  }

  if (!image_data || typeof image_data !== "string") {
    return res
        .status(400)
        .json({ error: "Wybierz zdjęcie posiłku z komputera." });
  }

  const nextAvailabilityStatus =
      availability_status !== undefined
          ? String(availability_status || "").trim().toLowerCase()
          : "available";
  if (!VALID_AVAILABILITY_STATUSES.has(nextAvailabilityStatus)) {
    return res.status(400).json({ error: "Nieprawidłowy status dostępności." });
  }
  const isAvailable = nextAvailabilityStatus === "available";

  try {
    const catCheck = await pool.query(
        "SELECT id, name, display_order FROM child_dishes_categories WHERE id = $1",
        [categoryIdNum],
    );
    if (catCheck.rows.length === 0) {
      return res.status(404).json({ error: "Wybrana kategoria nie istnieje." });
    }

    const savedImagePath = await saveUploadedDishImage(image_data, trimmedName);

    const insertRes = await pool.query(
        `INSERT INTO child_dishes (category_id, name, description, price, tag, is_available, availability_status, image_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id, category_id, name, description, price, tag, is_available, availability_status, image_url;`,
        [
          categoryIdNum,
          trimmedName,
          cleanDesc,
          parsedPrice.toFixed(2),
          cleanTag,
          isAvailable,
          nextAvailabilityStatus,
          savedImagePath,
        ],
    );

    const createdDish = formatDishRow(req, {
      ...insertRes.rows[0],
      category_name: catCheck.rows[0].name,
      display_order: catCheck.rows[0].display_order,
      is_kids_dish: true,
    });

    res.status(201).json({
      success: true,
      message: `Dodano posiłek dziecięcy „${trimmedName}”.`,
      dish: createdDish,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error("Błąd dodawania posiłku dziecięcego:", err.message);
    res
        .status(500)
        .json({ error: "Błąd serwera podczas dodawania posiłku dziecięcego." });
  }
});

app.patch(
    "/api/child-dishes/:id",
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const dishId = Number(req.params.id);
      if (!Number.isInteger(dishId) || dishId <= 0) {
        return res.status(400).json({ error: "Nieprawidłowe ID posiłku." });
      }

      try {
        const existingRes = await pool.query(
            "SELECT id, category_id, name, description, price, promo_price, promo_expires_at, tag, is_available, availability_status, image_url FROM child_dishes WHERE id = $1",
            [dishId],
        );

        if (existingRes.rows.length === 0) {
          return res
              .status(404)
              .json({ error: "Nie znaleziono takiego posiłku." });
        }
        const existing = existingRes.rows[0];

        const {
          category_id,
          name,
          description,
          price,
          tag,
          image_data,
          availability_status,
        } = req.body;

        const trimmedName =
            name !== undefined
                ? String(name || "").trim()
                : String(existing.name || "").trim();
        if (!trimmedName || trimmedName.length > 100) {
          return res.status(400).json({
            error: "Podaj nazwę posiłku (maksymalnie 100 znaków).",
          });
        }

        const categoryIdNum =
            category_id !== undefined
                ? Number(category_id)
                : Number(existing.category_id);
        if (!Number.isInteger(categoryIdNum) || categoryIdNum <= 0) {
          return res
              .status(400)
              .json({ error: "Wybierz poprawną kategorię dania." });
        }

        const rawPriceStr =
            price !== undefined
                ? String(price ?? "").trim()
                : Number(existing.price).toFixed(2);
        if (!/^\d+[.,]\d{2}$/.test(rawPriceStr)) {
          return res.status(400).json({
            error: "Cena musi mieć dokładnie 2 cyfry po przecinku (np. 24,00).",
          });
        }

        const parsedPrice = Number(rawPriceStr.replace(",", "."));
        if (
            !Number.isFinite(parsedPrice) ||
            parsedPrice <= 0 ||
            parsedPrice > 999999.99
        ) {
          return res
              .status(400)
              .json({ error: "Podaj poprawną cenę większą od 0." });
        }

        const cleanDesc =
            description !== undefined
                ? String(description || "").trim()
                : String(existing.description || "").trim();
        if (!cleanDesc) {
          return res.status(400).json({ error: "Podaj opis posiłku." });
        }

        const cleanTag =
            tag !== undefined
                ? String(tag || "").trim().slice(0, 30) || null
                : existing.tag;

        const hasStatusInBody = availability_status !== undefined;
        let nextAvailabilityStatus = normalizeAvailabilityStatus(
            existing.availability_status,
            existing.is_available,
        );
        if (hasStatusInBody) {
          const requested = String(availability_status || "").trim().toLowerCase();
          if (!VALID_AVAILABILITY_STATUSES.has(requested)) {
            return res.status(400).json({
              error: "Nieprawidłowy status dostępności.",
            });
          }
          nextAvailabilityStatus = requested;
        }
        const nextIsAvailable = hasStatusInBody
            ? nextAvailabilityStatus === "available"
            : existing.is_available;

        const catCheck = await pool.query(
            "SELECT id, name, display_order FROM child_dishes_categories WHERE id = $1",
            [categoryIdNum],
        );
        if (catCheck.rows.length === 0) {
          return res
              .status(404)
              .json({ error: "Wybrana kategoria nie istnieje." });
        }

        let nextImageUrl = existing.image_url;
        if (image_data && typeof image_data === "string") {
          nextImageUrl = await saveUploadedDishImage(image_data, trimmedName);
        }

        if (!nextImageUrl) {
          return res
              .status(400)
              .json({ error: "Wybierz zdjęcie posiłku z komputera." });
        }

        let nextPromoPrice = existing.promo_price;
        let nextPromoExpiresAt = existing.promo_expires_at;
        const isPromoActive =
            existing.promo_price !== null &&
            (!existing.promo_expires_at ||
                new Date(existing.promo_expires_at) > new Date());

        if (isPromoActive) {
          const oldPrice = Number(existing.price);
          const oldPromo = Number(existing.promo_price);

          if (parsedPrice <= oldPromo) {
            // Nowa cena bazowa jest niższa lub równa cenie promocyjnej — zdejmujemy promocję
            nextPromoPrice = null;
            nextPromoExpiresAt = null;
          } else if (oldPrice > 0 && oldPromo > 0 && oldPromo < oldPrice) {
            const discountPercent =
                Math.round((1 - oldPromo / oldPrice) * 10000) / 100;
            nextPromoPrice = Number(
                (parsedPrice * (1 - discountPercent / 100)).toFixed(2),
            );
            if (nextPromoPrice <= 0 || nextPromoPrice >= parsedPrice) {
              nextPromoPrice = null;
              nextPromoExpiresAt = null;
            }
          }
        }

        const updateRes = await pool.query(
            `UPDATE child_dishes
             SET category_id = $1,
                 name = $2,
                 description = $3,
                 price = $4,
                 promo_price = $5,
                 promo_expires_at = $6,
                 tag = $7,
                 is_available = $8,
                 availability_status = $9,
                 image_url = $10
             WHERE id = $11
               RETURNING id, category_id, name, description, price, promo_price, promo_expires_at, tag, is_available, availability_status, image_url;`,
            [
              categoryIdNum,
              trimmedName,
              cleanDesc,
              parsedPrice.toFixed(2),
              nextPromoPrice,
              nextPromoExpiresAt,
              cleanTag,
              nextIsAvailable,
              nextAvailabilityStatus,
              nextImageUrl,
              dishId,
            ],
        );

        if (trimmedName !== existing.name) {
          try {
            await pool.query(
                "UPDATE dish_reviews SET dish_name = $1 WHERE dish_id = $2",
                [trimmedName, -Math.abs(dishId)],
            );
          } catch {
            // Ignorujemy jeśli tabela opinii nie wymaga aktualizacji
          }
        }

        if (nextImageUrl !== existing.image_url) {
          await deleteStoredDishImageIfUnused(existing.image_url, pool);
        }

        const updatedDish = formatDishRow(req, {
          ...updateRes.rows[0],
          category_name: catCheck.rows[0].name,
          display_order: catCheck.rows[0].display_order,
          is_kids_dish: true,
        });

        res.json({
          success: true,
          message: `Zaktualizowano posiłek dziecięcy „${updatedDish.name}”.`,
          dish: updatedDish,
        });
      } catch (err) {
        if (err.statusCode) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        console.error("Błąd aktualizacji posiłku dziecięcego:", err.message);
        res
            .status(500)
            .json({ error: "Błąd serwera podczas zapisywania zmian posiłku." });
      }
    },
);

app.delete(
    "/api/child-dishes/:id",
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const dishId = Number(req.params.id);
      if (!Number.isInteger(dishId) || dishId <= 0) {
        return res.status(400).json({ error: "Nieprawidłowe ID posiłku." });
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        await client.query("SAVEPOINT sp_reviews");
        try {
          await client.query("DELETE FROM dish_reviews WHERE dish_id = $1", [
            -Math.abs(dishId),
          ]);
        } catch {
          await client.query("ROLLBACK TO SAVEPOINT sp_reviews");
        }

        let deletedRow = null;
        await client.query("SAVEPOINT sp_delete_child_dish");
        try {
          const delRes = await client.query(
              "DELETE FROM child_dishes WHERE id = $1 RETURNING id, name, image_url",
              [dishId],
          );
          deletedRow = delRes.rows[0] || null;
        } catch (delErr) {
          await client.query("ROLLBACK TO SAVEPOINT sp_delete_child_dish");
          if (delErr.code === "23503") {
            const hideRes = await client.query(
                "UPDATE child_dishes SET is_available = FALSE, availability_status = 'available' WHERE id = $1 RETURNING id, name, image_url",
                [dishId],
            );
            deletedRow = hideRes.rows[0] || null;
          } else {
            throw delErr;
          }
        }

        if (!deletedRow) {
          await client.query("ROLLBACK");
          return res
              .status(404)
              .json({ error: "Nie znaleziono takiego posiłku." });
        }

        await client.query("COMMIT");
        await deleteStoredDishImageIfUnused(deletedRow.image_url, client);

        res.json({
          success: true,
          message: `Usunięto posiłek dziecięcy „${deletedRow.name}”.`,
          deletedId: deletedRow.id,
        });
      } catch (err) {
        await client.query("ROLLBACK");
        console.error("Błąd usuwania posiłku dziecięcego:", err.message);
        res
            .status(500)
            .json({ error: "Błąd serwera podczas usuwania posiłku dziecięcego." });
      } finally {
        client.release();
      }
    },
);

// ==========================================
// AUTORYZACJA UŻYTKOWNIKÓW (users) + CAPTCHA
// ==========================================

const CAPTCHA_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CAPTCHA_TTL_MS = 5 * 60 * 1000; // 5 minut ważności
const captchaChallenges = new Map();

function cleanupExpiredCaptchas() {
  const now = Date.now();
  for (const [id, entry] of captchaChallenges.entries()) {
    if (entry.expiresAt <= now) {
      captchaChallenges.delete(id);
    }
  }
  while (captchaChallenges.size > 2000) {
    const oldestKey = captchaChallenges.keys().next().value;
    if (!oldestKey) break;
    captchaChallenges.delete(oldestKey);
  }
}

function randomCaptchaChar() {
  return CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)];
}

/**
 * Generuje 6-znakowy kod CAPTCHA z dokładnie 21,37% szansy (2137 / 10000),
 * że w kodzie pojawi się spójny ciąg "2137".
 */
function generateCaptchaCode() {
  const include2137 = crypto.randomInt(0, 10000) < 2137;

  if (include2137) {
    const insertPos = crypto.randomInt(0, 3); // indeks 0, 1 lub 2 w 6-znakowym ciągu
    const chars = [];
    for (let i = 0; i < insertPos; i += 1) {
      chars.push(randomCaptchaChar());
    }
    chars.push("2", "1", "3", "7");
    while (chars.length < 6) {
      chars.push(randomCaptchaChar());
    }
    return chars.join("");
  }

  let code = "";
  do {
    let candidate = "";
    for (let i = 0; i < 6; i += 1) {
      candidate += randomCaptchaChar();
    }
    code = candidate;
  } while (code.includes("2137"));

  return code;
}

function buildCaptchaSvgDataUrl(code) {
  const width = 220;
  const height = 64;
  const palette = ["#6e1e2b", "#24201c", "#4f5436", "#511620", "#7a2332"];

  let noiseLines = "";
  for (let i = 0; i < 5; i += 1) {
    const x1 = crypto.randomInt(4, 40);
    const y1 = crypto.randomInt(8, height - 8);
    const cx = crypto.randomInt(70, 150);
    const cy = crypto.randomInt(4, height - 4);
    const x2 = crypto.randomInt(width - 40, width - 4);
    const y2 = crypto.randomInt(8, height - 8);
    const stroke = palette[i % palette.length];
    noiseLines += `<path d="M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-opacity="0.32" />`;
  }

  let noiseDots = "";
  for (let i = 0; i < 28; i += 1) {
    const cx = crypto.randomInt(6, width - 6);
    const cy = crypto.randomInt(6, height - 6);
    const r = (crypto.randomInt(10, 24) / 10).toFixed(1);
    const fill = palette[i % palette.length];
    noiseDots += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" fill-opacity="0.24" />`;
  }

  const lettersSvg = Array.from(code)
      .map((ch, idx) => {
        const x = 25 + idx * 31 + crypto.randomInt(-2, 3);
        const y = 42 + crypto.randomInt(-4, 5);
        const angle = crypto.randomInt(-16, 17);
        const color = palette[(idx + crypto.randomInt(0, 2)) % palette.length];
        return `<text x="${x}" y="${y}" fill="${color}" font-family="'Courier New', Georgia, monospace" font-size="29" font-weight="700" text-anchor="middle" transform="rotate(${angle} ${x} ${y - 8})">${ch}</text>`;
      })
      .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" rx="6" fill="#f3efe7" stroke="#d8cfc0" stroke-width="1.5" />
    ${noiseDots}
    ${noiseLines}
    ${lettersSvg}
  </svg>`;

  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

// Pobranie nowego wyzwania CAPTCHA do rejestracji
app.get("/api/auth/captcha", (_req, res) => {
  cleanupExpiredCaptchas();
  const code = generateCaptchaCode();
  const captchaId = crypto.randomUUID();

  captchaChallenges.set(captchaId, {
    code,
    expiresAt: Date.now() + CAPTCHA_TTL_MS,
  });

  res.setHeader("Cache-Control", "no-store");
  res.json({
    captchaId,
    image: buildCaptchaSvgDataUrl(code),
  });
});

const PASSWORD_RULES = [
  { id: "len", label: "minimum 8 znaków", test: (pwd) => pwd.length >= 8 },
  {
    id: "upper",
    label: "przynajmniej jedna wielka litera",
    test: (pwd) => /[A-ZĄĆĘŁŃÓŚŹŻ]/.test(pwd),
  },
  {
    id: "lower",
    label: "przynajmniej jedna mała litera",
    test: (pwd) => /[a-ząćęłńóśźż]/.test(pwd),
  },
  { id: "digit", label: "przynajmniej jedna cyfra", test: (pwd) => /\d/.test(pwd) },
  {
    id: "special",
    label: "przynajmniej jeden znak specjalny (!@#$...)",
    test: (pwd) => /[^A-Za-z0-9ĄĆĘŁŃÓŚŹŻąćęłńóśźż\s]/.test(pwd),
  },
];

function validatePasswordStrength(password) {
  const failedRule = PASSWORD_RULES.find(
      (rule) => !rule.test(String(password || "")),
  );
  return failedRule ? `Hasło nie spełnia wymagań: ${failedRule.label}.` : null;
}

// REJESTRACJA NOWEGO UŻYTKOWNIKA (z weryfikacją 6-znakowej CAPTCHY)
app.post("/api/auth/register", async (req, res) => {
  const { name, email, phone, password, captchaId, captchaCode } = req.body;

  if (!name?.trim() || !email?.trim() || !password) {
    return res.status(400).json({
      error: "Podaj imię, poprawny e-mail oraz hasło.",
    });
  }

  cleanupExpiredCaptchas();
  const normalizedCaptchaInput = String(captchaCode || "").trim().toUpperCase();
  if (!captchaId || normalizedCaptchaInput.length !== 6) {
    return res.status(400).json({
      error: "Przepisz 6-znakowy kod CAPTCHA z obrazka.",
    });
  }

  const storedChallenge = captchaChallenges.get(String(captchaId));
  // Jednorazowe zużycie tokenu CAPTCHA (ochrona przed atakiem replay)
  captchaChallenges.delete(String(captchaId));

  if (
      !storedChallenge ||
      storedChallenge.expiresAt <= Date.now() ||
      storedChallenge.code.toUpperCase() !== normalizedCaptchaInput
  ) {
    return res.status(400).json({
      error: "Nieprawidłowy lub wygasły kod CAPTCHA. Spróbuj ponownie.",
    });
  }

  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    return res.status(400).json({ error: passwordError });
  }

  try {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await pool.query("SELECT id FROM users WHERE email = $1", [
      normalizedEmail,
    ]);
    if (existing.rows.length > 0) {
      return res
          .status(409)
          .json({ error: "Konto z tym adresem e-mail już istnieje." });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await pool.query(
        `INSERT INTO users (name, email, phone, password_hash, role)
         VALUES ($1, $2, $3, $4, 'customer')
           RETURNING id, name, email, phone, role, default_street, default_city`,
        [name.trim(), normalizedEmail, phone ? phone.trim() : null, passwordHash],
    );

    const user = result.rows.at(0);
    const token = jwt.sign(
        { id: user.id, email: user.email, role: user.role },
        JWT_SECRET,
        {
          expiresIn: "7d",
        },
    );

    res.status(201).json({ token, user });
  } catch (err) {
    console.error("Błąd rejestracji:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas rejestracji." });
  }
});

// LOGOWANIE UŻYTKOWNIKA
app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;

  if (!email?.trim() || !password) {
    return res.status(400).json({ error: "Podaj adres e-mail oraz hasło." });
  }

  try {
    const normalizedEmail = email.trim().toLowerCase();
    const result = await pool.query("SELECT * FROM users WHERE email = $1", [
      normalizedEmail,
    ]);
    const userRow = result.rows.at(0);

    if (!userRow) {
      return res.status(401).json({ error: "Nieprawidłowy e-mail lub hasło." });
    }

    const isPasswordValid = await bcrypt.compare(
        password,
        userRow.password_hash,
    );
    if (!isPasswordValid) {
      return res.status(401).json({ error: "Nieprawidłowy e-mail lub hasło." });
    }

    const user = {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      phone: userRow.phone,
      role: userRow.role,
      default_street: userRow.default_street,
      default_city: userRow.default_city,
    };

    const token = jwt.sign(
        { id: user.id, email: user.email, role: user.role },
        JWT_SECRET,
        {
          expiresIn: "7d",
        },
    );

    res.json({ token, user });
  } catch (err) {
    console.error("Błąd logowania:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas logowania." });
  }
});

// POST /api/auth/reset-password - zmiana hasła po adresie e-mail z walidacją siły i blokadą powtórzenia obecnego hasła
app.post("/api/auth/reset-password", async (req, res) => {
  try {
    const email = String(req.body.email || "")
        .trim()
        .toLowerCase();
    const newPassword = String(req.body.newPassword || "");

    if (!email || !newPassword) {
      return res
          .status(400)
          .json({ error: "Podaj adres e-mail oraz nowe hasło." });
    }

    const passwordError = validatePasswordStrength(newPassword);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }

    const userCheck = await pool.query(
        "SELECT id, password_hash FROM users WHERE LOWER(email) = $1",
        [email],
    );

    if (userCheck.rows.length === 0) {
      return res.status(400).json({
        error: "Nie znaleziono konta powiązanego z tym adresem e-mail.",
      });
    }

    const user = userCheck.rows[0];

    if (user.password_hash) {
      const isSamePassword = await bcrypt.compare(
          newPassword,
          user.password_hash,
      );
      if (isSamePassword) {
        return res.status(400).json({
          code: "SAME_PASSWORD",
          error:
              "Podane nowe hasło jest takie samo jak obecne hasło w bazie. Wpisz inne hasło.",
        });
      }
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
      hashedPassword,
      user.id,
    ]);

    res.json({
      message: "Hasło zostało pomyślnie zmienione. Możesz się teraz zalogować.",
    });
  } catch (err) {
    console.error("Błąd podczas zmiany hasła:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas zmiany hasła." });
  }
});

// POBIERANIE AKTUALNYCH DANYCH ZALOGOWANEGO UŻYTKOWNIKA
app.get("/api/auth/me", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
        "SELECT id, name, email, phone, role, default_street, default_city FROM users WHERE id = $1",
        [req.user.id],
    );
    const user = result.rows.at(0);
    if (!user)
      return res.status(404).json({ error: "Użytkownik nie istnieje." });
    res.json({ user });
  } catch {
    res.status(500).json({ error: "Błąd serwera." });
  }
});

// ==========================================
// OCENY I OPINIE POSIŁKÓW (dish_reviews)
// ==========================================

// Pobieranie ocen oraz średniej dla konkretnego dania (dodatnie ID = dishes, ujemne ID = child_dishes)
app.get("/api/dishes/:dishId/reviews", async (req, res) => {
  const dishId = Number(req.params.dishId);
  if (!Number.isInteger(dishId) || dishId === 0) {
    return res.status(400).json({ error: "Nieprawidłowe ID dania." });
  }

  try {
    const reviewsResult = await pool.query(
        `SELECT id, dish_id, dish_name, user_id, user_name, user_email, rating, comment, created_at
         FROM dish_reviews
         WHERE dish_id = $1
         ORDER BY created_at DESC;`,
        [dishId],
    );

    const statsResult = await pool.query(
        `SELECT
           COUNT(*)::int AS reviews_count,
           COALESCE(ROUND(AVG(rating)::numeric, 1), 0)::float AS average_rating
         FROM dish_reviews
         WHERE dish_id = $1;`,
        [dishId],
    );

    res.json({
      dishId,
      averageRating: statsResult.rows[0].average_rating,
      reviewsCount: statsResult.rows[0].reviews_count,
      reviews: reviewsResult.rows,
    });
  } catch (err) {
    console.error("Błąd pobierania ocen dania:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas pobierania ocen." });
  }
});

// Pobieranie wszystkich ostatnich opinii
app.get("/api/reviews", async (req, res) => {
  try {
    const result = await pool.query(
        `SELECT id, dish_id, dish_name, user_id, user_name, user_email, rating, comment, created_at
         FROM dish_reviews
         ORDER BY created_at DESC;`,
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Błąd pobierania wszystkich ocen:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas pobierania opinii." });
  }
});

// Ranking potraw na podstawie ocen użytkowników (obejmuje dishes oraz child_dishes)
app.get("/api/dishes/ranking", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT *
      FROM (
             SELECT
               d.id AS id,
               FALSE AS is_kids_dish,
               d.name,
               d.description,
               d.price,
               CASE
                 WHEN d.promo_expires_at IS NULL OR d.promo_expires_at > NOW() THEN d.promo_price
                 ELSE NULL
                 END AS promo_price,
               CASE
                 WHEN d.promo_expires_at IS NULL OR d.promo_expires_at > NOW() THEN d.promo_expires_at
                 ELSE NULL
                 END AS promo_expires_at,
               d.tag,
               d.is_available,
               d.availability_status,
               d.image_url,
               c.name AS category_name,
               COUNT(r.id)::int AS reviews_count,
               COALESCE(ROUND(AVG(r.rating)::numeric, 1), 0)::float AS average_rating
             FROM dishes d
                    JOIN categories c ON d.category_id = c.id
                    LEFT JOIN dish_reviews r ON r.dish_id = d.id
             WHERE (d.is_available = TRUE OR d.availability_status IN ('sold_out', 'out_of_stock'))
             GROUP BY d.id, d.name, d.description, d.price, d.promo_price, d.promo_expires_at, d.tag, d.is_available, d.availability_status, d.image_url, c.name

             UNION ALL

             SELECT
               (-d.id)::int AS id,
               TRUE AS is_kids_dish,
               d.name,
               d.description,
               d.price,
               CASE
                 WHEN d.promo_expires_at IS NULL OR d.promo_expires_at > NOW() THEN d.promo_price
                 ELSE NULL
                 END AS promo_price,
               CASE
                 WHEN d.promo_expires_at IS NULL OR d.promo_expires_at > NOW() THEN d.promo_expires_at
                 ELSE NULL
                 END AS promo_expires_at,
               d.tag,
               d.is_available,
               d.availability_status,
               d.image_url,
               c.name AS category_name,
               COUNT(r.id)::int AS reviews_count,
               COALESCE(ROUND(AVG(r.rating)::numeric, 1), 0)::float AS average_rating
             FROM child_dishes d
                    JOIN child_dishes_categories c ON d.category_id = c.id
                    LEFT JOIN dish_reviews r ON r.dish_id = -d.id
             WHERE (d.is_available = TRUE OR d.availability_status IN ('sold_out', 'out_of_stock'))
             GROUP BY d.id, d.name, d.description, d.price, d.promo_price, d.promo_expires_at, d.tag, d.is_available, d.availability_status, d.image_url, c.name
           ) combined_ranking
      ORDER BY
        CASE WHEN reviews_count > 0 THEN 0 ELSE 1 END,
        average_rating DESC,
        reviews_count DESC,
        ABS(id) ASC,
        is_kids_dish ASC;
    `);
    res.json(result.rows.map((row) => formatDishRow(req, row)));
  } catch (err) {
    console.error("Błąd pobierania rankingu potraw:", err.message);
    res
        .status(500)
        .json({ error: "Błąd serwera podczas pobierania rankingu." });
  }
});

// Pobieranie zdjęcia dania z menu dziecięcego z bazy danych
app.get("/api/child-dish-images/:id", async (req, res) => {
  const imageId = Number(req.params.id);
  if (!Number.isInteger(imageId) || imageId <= 0) {
    return res
        .status(400)
        .json({ error: "Nieprawidłowy identyfikator zdjęcia." });
  }

  try {
    const result = await pool.query(
        "SELECT mime_type, image_data FROM child_dish_images WHERE id = $1;",
        [imageId],
    );
    const row = result.rows.at(0);

    if (!row || !row.image_data) {
      return res.status(404).json({ error: "Nie znaleziono zdjęcia." });
    }

    res.setHeader("Content-Type", row.mime_type || "image/jpeg");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(row.image_data);
  } catch (err) {
    console.error(
        "Błąd pobierania zdjęcia dania dziecięcego z bazy:",
        err.message,
    );
    res.status(500).json({ error: "Błąd serwera podczas pobierania zdjęcia." });
  }
});

// Dodawanie oceny do konkretnego dania (dodatnie dishId -> dishes, ujemne dishId -> child_dishes)
app.post("/api/dishes/:dishId/reviews", requireAuth, async (req, res) => {
  const dishId = Number(req.params.dishId);
  const rating = Number(req.body.rating);
  const comment = req.body.comment ? String(req.body.comment).trim() : null;

  if (!Number.isInteger(dishId) || dishId === 0) {
    return res.status(400).json({ error: "Nieprawidłowe ID dania." });
  }

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res
        .status(400)
        .json({ error: "Ocena musi być liczbą całkowitą od 1 do 5." });
  }

  try {
    const isKidsDish = dishId < 0;
    const rawDishId = Math.abs(dishId);

    const dishResult = isKidsDish
        ? await pool.query(
            "SELECT id, name FROM child_dishes WHERE id = $1 AND (is_available = TRUE OR availability_status IN ('sold_out', 'out_of_stock'))",
            [rawDishId],
        )
        : await pool.query(
            "SELECT id, name FROM dishes WHERE id = $1 AND (is_available = TRUE OR availability_status IN ('sold_out', 'out_of_stock'))",
            [rawDishId],
        );

    const dish = dishResult.rows.at(0);
    if (!dish) {
      return res.status(404).json({ error: "Wybrane danie nie istnieje." });
    }

    const userResult = await pool.query(
        "SELECT id, name, email FROM users WHERE id = $1",
        [req.user.id],
    );
    const user = userResult.rows.at(0);
    if (!user) {
      return res
          .status(404)
          .json({ error: "Nie znaleziono konta użytkownika." });
    }

    // Sprawdzenie, czy użytkownik już ocenił to konkretne danie
    const existingReview = await pool.query(
        "SELECT id FROM dish_reviews WHERE dish_id = $1 AND user_id = $2 LIMIT 1",
        [dishId, user.id],
    );
    if (existingReview.rows.length > 0) {
      return res.status(409).json({
        error: "Możesz wystawić tylko jedną ocenę dla tego dania.",
      });
    }

    const insertResult = await pool.query(
        `INSERT INTO dish_reviews (dish_id, dish_name, user_id, user_name, user_email, rating, comment)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id, dish_id, dish_name, user_id, user_name, user_email, rating, comment, created_at;`,
        [dishId, dish.name, user.id, user.name, user.email, rating, comment || null],
    );

    res.status(201).json({
      success: true,
      message: "Dziękujemy za wystawienie oceny!",
      review: insertResult.rows[0],
    });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({
        error: "Możesz wystawić tylko jedną ocenę dla tego dania.",
      });
    }
    if (err.code === "23503") {
      return res.status(400).json({
        error:
            "Tabela dish_reviews w bazie ma klucz obcy na dishes(id) — uruchom w Neon zapytanie DROP CONSTRAINT dish_reviews_dish_id_fkey.",
      });
    }
    console.error("Błąd podczas zapisywania oceny:", err.message);
    res
        .status(500)
        .json({ error: "Błąd serwera podczas zapisywania oceny dania." });
  }
});

// Usuwanie oceny przez administratora (moderacja)
app.delete("/api/reviews/:id", requireAuth, requireAdmin, async (req, res) => {
  const reviewId = Number(req.params.id);
  if (!Number.isInteger(reviewId) || reviewId <= 0) {
    return res.status(400).json({ error: "Nieprawidłowe ID opinii." });
  }

  try {
    const deleteResult = await pool.query(
        "DELETE FROM dish_reviews WHERE id = $1 RETURNING id",
        [reviewId],
    );
    if (deleteResult.rows.length === 0) {
      return res.status(404).json({ error: "Nie znaleziono takiej opinii." });
    }
    res.json({ success: true, message: "Opinia została usunięta." });
  } catch (err) {
    console.error("Błąd usuwania opinii:", err.message);
    res.status(500).json({ error: "Błąd serwera podczas usuwania opinii." });
  }
});

// Oblicza wymagany czas wyprzedzenia (w minutach) w zależności od liczby porcji
function getRequiredPrepMinutes(totalPortions) {
  if (totalPortions <= 4) return 45;
  if (totalPortions <= 15) {
    const extraGroups = Math.ceil((totalPortions - 4) / 3);
    return 45 + extraGroups * 15; // od 60 min do 105 min (1h 45m)
  }
  return 24 * 60; // Katering (16+ porcji) -> minimum 24 godziny
}

function formatPrepTimeLabel(minutes) {
  if (minutes >= 1440) {
    const hours = Math.round(minutes / 60);
    return `${hours} godz.`;
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} godz.` : `${h} godz. ${m} min`;
}

// Przyjmowanie zamówień i zapis w bazie danych (z planowaniem dostawy i walidacją godzin)
app.post("/api/orders", optionalAuth, async (req, res) => {
  const {
    items,
    customerName,
    customerEmail,
    customerPhone,
    deliveryType,
    deliveryStreet,
    deliveryCity,
    deliveryNotes,
    scheduledDate,
    scheduledTime,
    companyNip,
  } = req.body;

  // 1. Walidacja koszyka i liczby porcji (katering vs standard)
  if (!items || items.length === 0) {
    return res.status(400).json({ error: "Koszyk nie może być pusty." });
  }

  const totalPortions = items.reduce(
      (sum, item) => sum + (Number(item.quantity) || 1),
      0,
  );

  if (totalPortions > 100) {
    return res.status(400).json({
      error:
          "Zamówienia powyżej 100 porcji realizujemy wyłącznie po kontakcie telefonicznym z restauracją.",
    });
  }

  const isCatering = totalPortions >= 16;

  // Katering dostępny wyłącznie dla zalogowanych klientów
  if (isCatering && !req.user) {
    return res.status(401).json({
      error:
          "Zamówienia kateringowe (od 16 porcji) są dostępne wyłącznie dla zalogowanych klientów. Zaloguj się lub załóż konto.",
    });
  }

  if (!customerName || !customerPhone || !scheduledDate || !scheduledTime) {
    return res
        .status(400)
        .json({ error: "Uzupełnij imię, telefon, datę oraz godzinę." });
  }
  if (
      deliveryType === "delivery" &&
      (!deliveryStreet?.trim() || !deliveryCity?.trim())
  ) {
    return res
        .status(400)
        .json({ error: "Podaj pełny adres dostawy (ulica i miasto)." });
  }

  // 2. Dynamiczna walidacja czasu wyprzedzenia (skalowana do liczby porcji)
  if (isDateTimeInPast(scheduledDate, scheduledTime)) {
    return res.status(400).json({ error: "Wybrany termin już minął." });
  }

  const requiredPrepMinutes = getRequiredPrepMinutes(totalPortions);
  const [year, month, day] = String(scheduledDate).split("-").map(Number);
  const [hours, minutes] = String(scheduledTime).split(":").map(Number);
  const targetDateTime = new Date(year, month - 1, day, hours, minutes, 0);
  const minPreparationTime = new Date(
      Date.now() + requiredPrepMinutes * 60 * 1000,
  );

  if (targetDateTime < minPreparationTime) {
    return res.status(400).json({
      error: `Dla ${totalPortions} porcji wymagamy minimum ${formatPrepTimeLabel(
          requiredPrepMinutes,
      )} wyprzedzenia. Wybierz późniejszy termin.`,
    });
  }

  try {
    // 3. Walidacja godzin otwarcia z bazy danych
    const openingHours = await getOpeningHours(scheduledDate);

    if (!openingHours) {
      return res.status(400).json({
        error:
            "W wybranym dniu restauracja jest zamknięta. Wybierz inny termin.",
      });
    }

    const requestedMinutes = timeToMinutes(scheduledTime);
    const openMinutes = timeToMinutes(openingHours.open);
    const closeMinutes = timeToMinutes(openingHours.close) - 30;

    if (requestedMinutes < openMinutes || requestedMinutes > closeMinutes) {
      const lastOrderHour = `${String(Math.floor(closeMinutes / 60)).padStart(
          2,
          "0",
      )}:${String(closeMinutes % 60).padStart(2, "0")}`;
      return res.status(400).json({
        error: `W wybranym dniu zamówienia realizujemy w godzinach ${openingHours.open}–${lastOrderHour}.`,
      });
    }

    // 3b. Walidacja aktualnej dostępności potraw w bazie danych
    const unavailableStatusLabels = {
      sold_out: "Wyprzedane",
      out_of_stock: "Brak w magazynie",
    };

    for (const item of items) {
      const rawId = Number(item.dish_id ?? item.id);
      const hasNumericId = Number.isInteger(rawId) && rawId !== 0;
      const isKidsItem =
          Boolean(item.is_kids_dish) || (hasNumericId && rawId < 0);
      const dishLabel = item.dish_name || item.name || "wybrane danie";
      const tableName = isKidsItem ? "child_dishes" : "dishes";

      const dishCheckRes = hasNumericId
          ? await pool.query(
              `SELECT id, name, is_available, availability_status FROM ${tableName} WHERE id = $1 LIMIT 1`,
              [Math.abs(rawId)],
          )
          : await pool.query(
              `SELECT id, name, is_available, availability_status FROM ${tableName} WHERE LOWER(name) = LOWER($1) LIMIT 1`,
              [String(dishLabel).trim()],
          );

      const dbDish = dishCheckRes.rows.at(0);
      if (!dbDish) {
        return res.status(409).json({
          error: `Pozycja „${dishLabel}” nie jest już dostępna w menu. Usuń ją z koszyka, aby złożyć zamówienie.`,
        });
      }

      const currentStatus = normalizeAvailabilityStatus(
          dbDish.availability_status,
          dbDish.is_available,
      );

      if (dbDish.is_available === false && currentStatus === "available") {
        return res.status(409).json({
          error: `Pozycja „${dbDish.name}” nie jest już dostępna w menu. Usuń ją z koszyka, aby złożyć zamówienie.`,
        });
      }

      if (currentStatus !== "available") {
        const reason = unavailableStatusLabels[currentStatus] || "Niedostępne";
        return res.status(409).json({
          error: `Pozycja „${dbDish.name}” jest obecnie niedostępna (${reason}). Usuń ją z koszyka, aby złożyć zamówienie.`,
        });
      }
    }

    // 4. Bezpieczne przeliczenie kwoty i darmowa dostawa dla kateringu
    const parseSafeNumber = (val) => {
      if (typeof val === "number" && !Number.isNaN(val)) return val;
      if (typeof val === "string") {
        const cleaned = val.replace(",", ".").replace(/[^\d.-]/g, "");
        const parsed = parseFloat(cleaned);
        return Number.isNaN(parsed) ? 0 : parsed;
      }
      return 0;
    };

    const itemsSubtotal = items.reduce((sum, item) => {
      const unitPrice = parseSafeNumber(
          item.price ??
          item.unit_price ??
          item.total_price / (item.quantity || 1),
      );
      const qty = parseSafeNumber(item.quantity) || 1;
      return sum + unitPrice * qty;
    }, 0);

    // --- NOWY KOD START: Obliczenie wyższego rabatu (stały klient vs kod rabatowy) ---
    const loyaltyStatus = await getUserLoyaltyStatus(req.user?.id || null);
    let validPromoRow = null;
    const submittedPromoCode = String(req.body?.promoCode || "").trim().toUpperCase();

    if (submittedPromoCode) {
      const promoCheck = await pool.query(
        "SELECT id, code, discount_type, discount_value, is_active FROM promo_codes WHERE UPPER(code) = $1 LIMIT 1;",
        [submittedPromoCode]
      );
      const foundPromo = promoCheck.rows.at(0);
      if (!foundPromo || !foundPromo.is_active) {
        return res.status(400).json({
          error: `Kod rabatowy „${submittedPromoCode}” jest nieprawidłowy lub wygasł.`,
        });
      }
      validPromoRow = foundPromo;
    }

    const bestDiscount = calculateBestDiscount(itemsSubtotal, loyaltyStatus, validPromoRow);
    const discountedItemsTotal = Math.max(0, Number((itemsSubtotal - bestDiscount.discountAmount).toFixed(2)));

    const deliveryFee =
        deliveryType === "delivery" && !isCatering && discountedItemsTotal < 150
            ? 15.0
            : 0.0;
    const finalTotalPrice = Number((discountedItemsTotal + deliveryFee).toFixed(2));
    // --- NOWY KOD KONIEC ---

    // 5. Zapis w transakcji SQL
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const orderQuery = `
        INSERT INTO orders (
          total_price, delivery_fee, customer_name, customer_email, customer_phone,
          delivery_type, delivery_street, delivery_city, delivery_notes,
          scheduled_date, scheduled_time, user_id, is_catering, company_nip,
          discount_amount, discount_source
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
          RETURNING id;
      `;

      const orderValues = [
        finalTotalPrice,
        deliveryFee,
        customerName.trim(),
        customerEmail ? customerEmail.trim() : null,
        customerPhone.trim(),
        deliveryType,
        deliveryType === "delivery" ? deliveryStreet.trim() : null,
        deliveryType === "delivery" ? deliveryCity.trim() : null,
        deliveryType === "delivery" && deliveryNotes
            ? deliveryNotes.trim()
            : null,
        scheduledDate,
        scheduledTime,
        req.user ? req.user.id : null,
        isCatering,
        isCatering && companyNip ? companyNip.trim() : null,
        bestDiscount.discountAmount,
        bestDiscount.appliedLabel,
      ];


      const orderResult = await client.query(orderQuery, orderValues);
      const orderId = orderResult.rows.at(0).id;

      const itemQuery = `
        INSERT INTO order_items (order_id, dish_id, dish_name, quantity, price, special_notes)
        VALUES ($1, $2, $3, $4, $5, $6);
      `;

      for (const item of items) {
        const rawOrderDishId = Number(item.dish_id ?? item.id);
        const orderItemDishId =
            item.is_kids_dish ||
            (Number.isInteger(rawOrderDishId) && rawOrderDishId < 0)
                ? null
                : item.dish_id || item.id;
        await client.query(itemQuery, [
          orderId,
          orderItemDishId,
          item.dish_name || item.name,
          item.quantity,
          parseSafeNumber(item.price),
          item.special_notes || item.notes || null,
        ]);
      }

      await client.query("COMMIT");

      if (customerEmail && customerEmail.trim()) {
        try {
          await sendOrderEmail({
            orderId,
            customerName: customerName.trim(),
            customerEmail: customerEmail.trim(),
            customerPhone: customerPhone.trim(),
            deliveryType,
            deliveryStreet: deliveryStreet ? deliveryStreet.trim() : null,
            deliveryCity: deliveryCity ? deliveryCity.trim() : null,
            deliveryNotes: deliveryNotes ? deliveryNotes.trim() : null,
            deliveryFee,
            scheduledDate,
            scheduledTime,
            items,
            finalTotalPrice,
            isCatering,
            companyNip: isCatering && companyNip ? companyNip.trim() : null,
          });
        } catch (emailErr) {
          console.error(
              "Błąd podczas wysyłania e-maila z zamówieniem:",
              emailErr.message,
          );
        }
      }

      res.status(201).json({
        success: true,
        message: isCatering
            ? "Zamówienie kateringowe zostało pomyślnie przyjęte!"
            : "Zamówienie zostało pomyślnie zapisane!",
        orderId,
        finalTotal: finalTotalPrice,
        isCatering,
      });
    } catch (dbErr) {
      await client.query("ROLLBACK");
      throw dbErr;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("Błąd podczas zapisywania zamówienia:", err.message);
    res
        .status(500)
        .json({ error: "Wystąpił błąd serwera podczas składania zamówienia." });
  }
});

// Pobieranie zamówień zalogowanego użytkownika (trwających i historycznych)
app.get("/api/orders/my", requireAuth, async (req, res) => {
  try {
    const ordersRes = await pool.query(
        `SELECT
           id,
           total_price,
           delivery_fee,
           delivery_type,
           delivery_street,
           delivery_city,
           delivery_notes,
           TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
           TO_CHAR(scheduled_time, 'HH24:MI') AS scheduled_time,
           status,
           is_catering,
           company_nip,
           created_at
         FROM orders
         WHERE user_id = $1
         ORDER BY scheduled_date DESC, scheduled_time DESC, id DESC;`,
        [req.user.id],
    );

    const orders = ordersRes.rows;
    if (orders.length === 0) {
      return res.json([]);
    }

    const orderIds = orders.map((o) => o.id);
    const itemsRes = await pool.query(
        `SELECT id, order_id, dish_id, dish_name, quantity, price, special_notes
         FROM order_items
         WHERE order_id = ANY($1::int[])
         ORDER BY id ASC;`,
        [orderIds],
    );

    const itemsByOrder = new Map();
    for (const item of itemsRes.rows) {
      if (!itemsByOrder.has(item.order_id)) {
        itemsByOrder.set(item.order_id, []);
      }
      itemsByOrder.get(item.order_id).push(item);
    }

    const enrichedOrders = orders.map((order) => {
      const orderItems = itemsByOrder.get(order.id) || [];
      const totalPortions = orderItems.reduce(
          (sum, it) => sum + (Number(it.quantity) || 1),
          0,
      );
      const requiredCancelMinutes = getRequiredPrepMinutes(totalPortions);

      const [year, month, day] = String(order.scheduled_date)
          .split("-")
          .map(Number);
      const [hours, minutes] = String(order.scheduled_time)
          .split(":")
          .map(Number);
      const targetDateTime = new Date(year, month - 1, day, hours, minutes, 0);
      const cancelDeadline = new Date(
          targetDateTime.getTime() - requiredCancelMinutes * 60 * 1000,
      );

      const isActiveStatus = ["pending", "confirmed"].includes(
          String(order.status || "pending").toLowerCase(),
      );
      const canCancel = isActiveStatus && new Date() <= cancelDeadline;

      return {
        ...order,
        items: orderItems,
        totalPortions,
        requiredCancelMinutes,
        requiredCancelLabel: formatPrepTimeLabel(requiredCancelMinutes),
        canCancel,
      };
    });

    res.json(enrichedOrders);
  } catch (err) {
    console.error("Błąd podczas pobierania zamówień użytkownika:", err.message);
    res
        .status(500)
        .json({ error: "Błąd serwera podczas pobierania Twoich zamówień." });
  }
});

// Odwołanie zamówienia przez zalogowanego klienta
app.patch("/api/orders/:id/cancel", requireAuth, async (req, res) => {
  const orderId = Number(req.params.id);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return res.status(400).json({ error: "Nieprawidłowy numer zamówienia." });
  }

  try {
    const orderRes = await pool.query(
        `SELECT
           id,
           user_id,
           status,
           TO_CHAR(scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
           TO_CHAR(scheduled_time, 'HH24:MI') AS scheduled_time
         FROM orders
         WHERE id = $1;`,
        [orderId],
    );

    const order = orderRes.rows.at(0);
    if (!order) {
      return res
          .status(404)
          .json({ error: "Nie znaleziono takiego zamówienia." });
    }

    if (Number(order.user_id) !== Number(req.user.id)) {
      return res
          .status(403)
          .json({ error: "Nie masz uprawnień do anulowania tego zamówienia." });
    }

    const currentStatus = String(order.status || "pending").toLowerCase();
    if (currentStatus === "cancelled") {
      return res
          .status(400)
          .json({ error: "To zamówienie zostało już wcześniej anulowane." });
    }
    if (!["pending", "confirmed"].includes(currentStatus)) {
      return res.status(400).json({
        error:
            "Nie można anulować zamówienia, które jest już w trakcie wydawania lub zakończone.",
      });
    }

    const itemsRes = await pool.query(
        "SELECT quantity FROM order_items WHERE order_id = $1;",
        [orderId],
    );
    const totalPortions = itemsRes.rows.reduce(
        (sum, it) => sum + (Number(it.quantity) || 1),
        0,
    );
    const requiredCancelMinutes = getRequiredPrepMinutes(totalPortions);

    const [year, month, day] = String(order.scheduled_date)
        .split("-")
        .map(Number);
    const [hours, minutes] = String(order.scheduled_time)
        .split(":")
        .map(Number);
    const targetDateTime = new Date(year, month - 1, day, hours, minutes, 0);
    const cancelDeadline = new Date(
        targetDateTime.getTime() - requiredCancelMinutes * 60 * 1000,
    );

    if (new Date() > cancelDeadline) {
      return res.status(400).json({
        error: `Minął czas na bezpłatne odwołanie (wymagane min. ${formatPrepTimeLabel(
            requiredCancelMinutes,
        )} przed godziną realizacji). Skontaktuj się telefonicznie z restauracją.`,
      });
    }

    await pool.query("UPDATE orders SET status = 'cancelled' WHERE id = $1;", [
      orderId,
    ]);

    res.json({
      success: true,
      message: `Zamówienie nr #${orderId} zostało pomyślnie odwołane.`,
    });
  } catch (err) {
    console.error("Błąd podczas odwoływania zamówienia:", err.message);
    res
        .status(500)
        .json({ error: "Błąd serwera podczas anulowania zamówienia." });
  }
});

function timeToMinutes(timeStr) {
  const [hours, minutes] = String(timeStr).split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

function isDateTimeInPast(dateStr, timeStr) {
  const [year, month, day] = String(dateStr).split("-").map(Number);
  const [hours, minutes] = String(timeStr || "00:00")
      .split(":")
      .map(Number);
  const target = new Date(year, month - 1, day, hours || 0, minutes || 0, 0);
  return target < new Date();
}

function parseIsoDayName(str) {
  const s = String(str || "")
      .trim()
      .toLowerCase();
  if (s.startsWith("pon")) return 1;
  if (s.startsWith("wt")) return 2;
  if (s.startsWith("śr") || s.startsWith("sr")) return 3;
  if (s.startsWith("czw")) return 4;
  if (s.startsWith("pi") || s.startsWith("pt")) return 5;
  if (s.startsWith("sob") || s.startsWith("sb")) return 6;
  if (s.startsWith("nie") || s.startsWith("nd")) return 7;
  return null;
}

function doesLabelMatchDay(daysLabel, isoDay) {
  const parts = String(daysLabel || "").split(/\s*(?:[-–—]|\bdo\b)\s*/i);
  if (parts.length >= 2) {
    const start = parseIsoDayName(parts[0]);
    const end = parseIsoDayName(parts[1]);
    if (start !== null && end !== null) {
      return start <= end
          ? isoDay >= start && isoDay <= end
          : isoDay >= start || isoDay <= end;
    }
  }
  const single = parseIsoDayName(parts[0]);
  return single !== null && isoDay === single;
}

async function getOpeningHours(dateStr) {
  const [year, month, day] = String(dateStr).split("-").map(Number);
  const jsDay = new Date(year, month - 1, day).getDay();
  const isoDay = jsDay === 0 ? 7 : jsDay;

  const result = await pool.query(
      "SELECT days_label, open_time, close_time FROM opening_hours ORDER BY display_order, id",
  );

  for (const row of result.rows) {
    if (doesLabelMatchDay(row.days_label, isoDay)) {
      if (!row.open_time || !row.close_time) {
        return null;
      }
      return {
        open: String(row.open_time).slice(0, 5),
        close: String(row.close_time).slice(0, 5),
      };
    }
  }
  return null;
}

async function sendReservationEmail({
                                      name,
                                      email,
                                      reservationDate,
                                      reservationTime,
                                      guestsCount,
                                      assignedTable,
                                    }) {
  const configResult = await pool.query(
      "SELECT email_user, email_pass, email_from FROM email_config LIMIT 1",
  );
  const config = configResult.rows[0];

  if (!config || !config.email_user || !config.email_pass) {
    console.warn(
        "Brak konfiguracji e-mail w tabeli email_config – pominięto wysyłkę maila",
    );
    return;
  }

  const transporter = nodemailer.createTransport({
    host: "smtp-relay.brevo.com",
    port: 587,
    secure: false,
    auth: {
      user: config.email_user,
      pass: config.email_pass,
    },
  });

  await transporter.sendMail({
    from: `"Restauracja" <${config.email_from || config.email_user}>`,
    to: email,
    subject: "Potwierdzenie rezerwacji",
    html: `
      <div style="font-family: Arial, sans-serif; color: #24201c; line-height: 1.6;">
        <h2>Dziękujemy za rezerwację w naszej restauracji</h2>
        <p>Cześć <strong>${name}</strong>, Twoja rezerwacja została potwierdzona.</p>
        <ul>
          <li><strong>Data:</strong> ${reservationDate}</li>
          <li><strong>Godzina:</strong> ${reservationTime}</li>
          <li><strong>Liczba osób:</strong> ${guestsCount}</li>
          <li><strong>Numer stolika:</strong> ${assignedTable}</li>
        </ul>
        <p>Do zobaczenia!</p>
      </div>
    `,
  });
}

async function sendOrderEmail({
                                orderId,
                                customerName,
                                customerEmail,
                                customerPhone,
                                deliveryType,
                                deliveryStreet,
                                deliveryCity,
                                deliveryNotes,
                                deliveryFee,
                                scheduledDate,
                                scheduledTime,
                                items,
                                finalTotalPrice,
                                isCatering = false,
                                companyNip = null,
                              }) {
  const configResult = await pool.query(
      "SELECT email_user, email_pass, email_from FROM email_config LIMIT 1",
  );
  const config = configResult.rows.at(0);

  if (!config || !config.email_user || !config.email_pass) {
    console.warn(
        "Brak konfiguracji e-mail w tabeli email_config – pominięto wysyłkę maila",
    );
    return;
  }

  const transporter = nodemailer.createTransport({
    host: ["smtp-relay", "brevo.com"].join("."),
    port: 587,
    secure: false,
    auth: {
      user: config.email_user,
      pass: config.email_pass,
    },
  });

  const itemsListHtml = items
      .map(
          (item) =>
              `<li><strong>${item.dish_name || item.name}</strong>${
                  item.is_kids_dish
                      ? ' <span style="color: #6e1e2b;">[Menu dziecięce]</span>'
                      : ""
              } × ${item.quantity} — ${(
                  Number(item.price) * Number(item.quantity)
              ).toFixed(2)} zł${
                  item.special_notes || item.notes
                      ? ` <em>(${item.special_notes || item.notes})</em>`
                      : ""
              }</li>`,
      )
      .join("");

  const cateringHtml = isCatering
      ? `<li><strong>Typ zamówienia:</strong> <span style="color: #6e1e2b; font-weight: bold;">KATERING</span></li>
       ${companyNip ? `<li><strong>Dane do faktury (Firma / NIP):</strong> ${companyNip}</li>` : ""}`
      : "";

  const deliveryDetailsHtml =
      deliveryType === "delivery"
          ? `<li><strong>Sposób realizacji:</strong> Dostawa (${deliveryStreet}, ${deliveryCity})</li>
         ${deliveryNotes ? `<li><strong>Uwagi dla kuriera:</strong> ${deliveryNotes}</li>` : ""}
         <li><strong>Koszt dostawy:</strong> ${deliveryFee === 0 ? "Gratis" : `${deliveryFee.toFixed(2)} zł`}</li>`
          : `<li><strong>Sposób realizacji:</strong> Odbiór osobisty w restauracji</li>`;

  await transporter.sendMail({
    from: `"Restauracja" <${config.email_from || config.email_user}>`,
    to: customerEmail,
    subject: `${isCatering ? "[KATERING] " : ""}Potwierdzenie zamówienia nr #${orderId}`,
    html: `
      <div style="font-family: Arial, sans-serif; color: #24201c; line-height: 1.6;">
        <h2>Dziękujemy za ${isCatering ? "zamówienie kateringowe" : "zamówienie"} w naszej restauracji</h2>
        <p>Cześć <strong>${customerName}</strong>, Twoje zamówienie <strong>#${orderId}</strong> zostało przyjęte do realizacji.</p>
        <ul>
          ${cateringHtml}
          <li><strong>Zaplanowany termin:</strong> ${scheduledDate} o godz. ${scheduledTime}</li>
          <li><strong>Telefon kontaktowy:</strong> ${customerPhone}</li>
          ${deliveryDetailsHtml}
        </ul>
        <h3>Zamówione potrawy:</h3>
        <ul>
          ${itemsListHtml}
        </ul>
        <p style="font-size: 1.1rem;"><strong>Łącznie do zapłaty: ${finalTotalPrice.toFixed(2)} zł</strong></p>
        <p>Do zobaczenia!</p>
      </div>
    `,
  });
}

// Przyjmowanie rezerwacji stolików i zapis w bazie danych (z losowaniem stolika 1-50 i min. 3h odstępu)
app.post("/api/reservations", async (req, res) => {
  const {
    name,
    email,
    phone,
    date,
    time,
    reservation_date,
    reservation_time,
    guests,
  } = req.body;

  const reservationDate = reservation_date || date;
  const reservationTime = reservation_time || time;
  const guestsCount = Number(guests);

  if (
      !name ||
      !email ||
      !phone ||
      !reservationDate ||
      !reservationTime ||
      !guestsCount
  ) {
    return res
        .status(400)
        .json({ error: "Wszystkie pola rezerwacji są wymagane." });
  }

  if (isDateTimeInPast(reservationDate, reservationTime)) {
    return res.status(400).json({
      error: "Nie można dokonać rezerwacji na termin z przeszłości.",
    });
  }

  const TOTAL_TABLES = 50;
  const MIN_DIFF_MINUTES = 180;

  try {
    const openingHours = await getOpeningHours(reservationDate);
    if (!openingHours) {
      return res.status(400).json({
        error: "W wybranym dniu restauracja jest zamknięta.",
      });
    }

    const requestedMinutes = timeToMinutes(reservationTime);
    const openMinutes = timeToMinutes(openingHours.open);
    const closeMinutes = timeToMinutes(openingHours.close);

    if (requestedMinutes < openMinutes || requestedMinutes > closeMinutes) {
      return res.status(400).json({
        error: `W wybranym dniu restauracja czynna jest w godzinach ${openingHours.open}–${openingHours.close}.`,
      });
    }

    const existingResult = await pool.query(
        `SELECT table_number, reservation_time
         FROM reservations
         WHERE reservation_date = $1
           AND table_number IS NOT NULL`,
        [reservationDate],
    );

    const reservationsByTable = new Map();
    for (const row of existingResult.rows) {
      const tableNum = Number(row.table_number);
      if (!reservationsByTable.has(tableNum)) {
        reservationsByTable.set(tableNum, []);
      }
      reservationsByTable
          .get(tableNum)
          .push(timeToMinutes(row.reservation_time));
    }

    const unusedTables = [];
    const reusableTables = [];

    for (let tableNum = 1; tableNum <= TOTAL_TABLES; tableNum++) {
      const bookedTimes = reservationsByTable.get(tableNum);

      if (!bookedTimes || bookedTimes.length === 0) {
        unusedTables.push(tableNum);
      } else {
        const hasConflict = bookedTimes.some(
            (bookedMinutes) =>
                Math.abs(bookedMinutes - requestedMinutes) < MIN_DIFF_MINUTES,
        );
        if (!hasConflict) {
          reusableTables.push(tableNum);
        }
      }
    }

    const candidateTables =
        unusedTables.length > 0 ? unusedTables : reusableTables;

    if (candidateTables.length === 0) {
      return res.status(409).json({
        error:
            "Brak wolnych stolików na wybraną godzinę (wymagany odstęp min. 3 godz.). Prosimy wybrać inną godzinę.",
      });
    }

    const randomIndex = Math.floor(Math.random() * candidateTables.length);
    const assignedTable = candidateTables[randomIndex];

    const insertQuery = `
      INSERT INTO reservations (name, email, phone, reservation_date, reservation_time, guests, table_number)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *;
    `;
    const values = [
      name,
      email,
      phone,
      reservationDate,
      reservationTime,
      guestsCount,
      assignedTable,
    ];
    const result = await pool.query(insertQuery, values);

    try {
      await sendReservationEmail({
        name,
        email,
        reservationDate,
        reservationTime,
        guestsCount,
        assignedTable,
      });
    } catch (emailErr) {
      console.error(
          "Błąd podczas wysyłania e-maila z potwierdzeniem:",
          emailErr.message,
      );
    }

    res.status(201).json({
      success: true,
      message: `Rezerwacja została pomyślnie zapisana! Przypisano stolik nr ${assignedTable}.`,
      reservation: result.rows[0],
    });
  } catch (err) {
    console.error("Błąd podczas zapisywania rezerwacji:", err.message);
    res
        .status(500)
        .json({ error: "Wystąpił błąd serwera podczas zapisywania rezerwacji." });
  }
});

app.listen(PORT, () => {
  console.log(
      `Serwer połączony z chmurą działa na porcie http://localhost:${PORT}`,
  );
});