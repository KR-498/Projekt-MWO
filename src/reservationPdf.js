import logoUrl from "./assets/logo.png";

const A4_PT_WIDTH = 595.28;
const A4_PT_HEIGHT = 841.89;
const CANVAS_WIDTH = 1240;
const CANVAS_HEIGHT = 1754;

/**
 * Opakowuje strumień obrazu JPEG (RGB) w pełnoprawny, zgodny ze standardem ISO 32000-1
 * jednostronicowy dokument PDF 1.4 o wymiarach A4 (595.28 x 841.89 pt).
 */
export function buildPdfFromJpegBytes(jpegBytes, imgWidth, imgHeight) {
  const encoder = new TextEncoder();
  const chunks = [];
  let offset = 0;

  const pushBytes = (uint8) => {
    chunks.push(uint8);
    offset += uint8.byteLength;
  };

  const pushAscii = (str) => {
    pushBytes(encoder.encode(str));
  };

  // Nagłówek PDF 1.4 + komentarz binarny (%âãÏÓ) wymagany dla strumieni binarnych
  pushBytes(
    new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3,
      0xcf, 0xd3, 0x0a,
    ]),
  );

  const objectOffsets = [0];

  // 1 0 obj — Catalog
  objectOffsets[1] = offset;
  pushAscii("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2 0 obj — Pages
  objectOffsets[2] = offset;
  pushAscii("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // 3 0 obj — Page (A4)
  objectOffsets[3] = offset;
  pushAscii(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_PT_WIDTH} ${A4_PT_HEIGHT}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  // 4 0 obj — Image XObject (/DCTDecode JPEG)
  objectOffsets[4] = offset;
  pushAscii(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushAscii("\nendstream\nendobj\n");

  // 5 0 obj — Page content stream rysujący obraz na całej stronie A4
  const contentStream = `q\n${A4_PT_WIDTH} 0 0 ${A4_PT_HEIGHT} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = encoder.encode(contentStream);
  objectOffsets[5] = offset;
  pushAscii(`5 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`);
  pushBytes(contentBytes);
  pushAscii("\nendstream\nendobj\n");

  // Tablica xref (każdy wiersz dokładnie 20 bajtów zgodnie ze specyfikacją PDF)
  const xrefOffset = offset;
  pushAscii("xref\n0 6\n");
  pushAscii("0000000000 65535 f \n");
  for (let i = 1; i <= 5; i += 1) {
    const padded = String(objectOffsets[i]).padStart(10, "0");
    pushAscii(`${padded} 00000 n \n`);
  }

  // Trailer
  pushAscii(
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const output = new Uint8Array(offset);
  let cursor = 0;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return output;
}

function dataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(",")[1] || "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function loadImageSafe(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text || "").split(/\s+/);
  let line = "";
  let currentY = y;

  for (let i = 0; i < words.length; i += 1) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = words[i];
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

function fitSingleLineText(ctx, text, maxWidth) {
  const str = String(text || "");
  if (ctx.measureText(str).width <= maxWidth) return str;
  let trimmed = str;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function formatVisitDate(dateStr, lang) {
  const parts = String(dateStr || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return String(dateStr || "—");
  }
  const [year, month, day] = parts;
  const dateObj = new Date(year, month - 1, day);
  const locale = lang === "en" ? "en-GB" : "pl-PL";
  try {
    return dateObj.toLocaleDateString(locale, {
      weekday: "long",
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

function formatGuestsText(guests, t) {
  const count = Number(guests) || 1;
  if (count >= 1 && count <= 6) {
    return t(`reservation.guest${count}`);
  }
  return `${count}`;
}

export async function downloadReservationPdf(reservation, t, lang = "pl") {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((res) => setTimeout(res, 400)),
      ]);
    } catch {
      // Kontynuujemy z fontami systemowymi
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext("2d");

  const serifFont = '"Playfair Display", Georgia, "Times New Roman", serif';
  const sansFont = '"DM Sans", "Segoe UI", Arial, sans-serif';

  // Tło całej strony A4 (ciepły krem restauracji)
  ctx.fillStyle = "#fbf8f2";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Podwójna elegancka ramka (burgund + złoto)
  ctx.strokeStyle = "#6e1e2b";
  ctx.lineWidth = 3;
  ctx.strokeRect(46, 46, CANVAS_WIDTH - 92, CANVAS_HEIGHT - 92);

  ctx.strokeStyle = "#c5a059";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(60, 60, CANVAS_WIDTH - 120, CANVAS_HEIGHT - 120);

  // Narożne ozdobniki
  const corners = [
    [60, 60, 1, 1],
    [CANVAS_WIDTH - 60, 60, -1, 1],
    [60, CANVAS_HEIGHT - 60, 1, -1],
    [CANVAS_WIDTH - 60, CANVAS_HEIGHT - 60, -1, -1],
  ];
  ctx.strokeStyle = "#6e1e2b";
  ctx.lineWidth = 2;
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 22, cy + dy * 8);
    ctx.lineTo(cx + dx * 8, cy + dy * 8);
    ctx.lineTo(cx + dx * 8, cy + dy * 22);
    ctx.stroke();
  }

  const centerX = CANVAS_WIDTH / 2;

  // Logo restauracji (okrągły medalion)
  const logoImg = await loadImageSafe(logoUrl);
  const logoY = 152;
  const logoRadius = 48;

  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, logoY, logoRadius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(
      logoImg,
      centerX - logoRadius * 1.25,
      logoY - logoRadius,
      logoRadius * 2.5,
      logoRadius * 2,
    );
    ctx.restore();

    ctx.beginPath();
    ctx.arc(centerX, logoY, logoRadius + 3, 0, Math.PI * 2);
    ctx.strokeStyle = "#c5a059";
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(centerX, logoY, logoRadius, 0, Math.PI * 2);
    ctx.fillStyle = "#6e1e2b";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `italic 600 36px ${serifFont}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("S&A", centerX, logoY);
  }

  // Nazwa restauracji
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#24201c";
  ctx.font = `600 34px ${serifFont}`;
  ctx.fillText("SAPORE & AMORE", centerX, 248);

  ctx.fillStyle = "#6b635a";
  ctx.font = `500 14px ${sansFont}`;
  ctx.fillText("R I S T O R A N T E   I T A L I A N O", centerX, 274);

  // Plakietka statusu
  const badgeText = t("reservation.pdfBadge");
  ctx.font = `700 14px ${sansFont}`;
  const badgeWidth = Math.max(300, ctx.measureText(badgeText).width + 56);
  const badgeX = centerX - badgeWidth / 2;
  const badgeY = 298;
  drawRoundedRect(ctx, badgeX, badgeY, badgeWidth, 40, 20);
  ctx.fillStyle = "#6e1e2b";
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.fillText(badgeText, centerX, badgeY + 25);

  // Tytuł główny i podtytuł
  ctx.fillStyle = "#24201c";
  ctx.font = `400 40px ${serifFont}`;
  ctx.fillText(t("reservation.pdfTitle"), centerX, 396);

  ctx.fillStyle = "#6b635a";
  ctx.font = `400 18px ${sansFont}`;
  ctx.fillText(t("reservation.pdfSubtitle"), centerX, 434);

  // Pasek metadanych (numer rezerwacji + czas wygenerowania)
  const marginX = 110;
  const contentWidth = CANVAS_WIDTH - marginX * 2;
  const locale = lang === "en" ? "en-GB" : "pl-PL";
  const issuedDateStr = new Date(
    reservation.createdAt || Date.now(),
  ).toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });

  ctx.strokeStyle = "#e0d9cc";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(marginX, 468);
  ctx.lineTo(marginX + contentWidth, 468);
  ctx.stroke();

  ctx.font = `500 16px ${sansFont}`;
  ctx.fillStyle = "#6b635a";
  if (reservation.id) {
    ctx.textAlign = "left";
    ctx.fillText(
      `${t("reservation.pdfReservationId")}: #${reservation.id}`,
      marginX,
      499,
    );
    ctx.textAlign = "right";
    ctx.fillText(
      `${t("reservation.pdfIssuedAt")}: ${issuedDateStr}`,
      marginX + contentWidth,
      499,
    );
  } else {
    ctx.textAlign = "center";
    ctx.fillText(
      `${t("reservation.pdfIssuedAt")}: ${issuedDateStr}`,
      centerX,
      499,
    );
  }

  ctx.beginPath();
  ctx.moveTo(marginX, 518);
  ctx.lineTo(marginX + contentWidth, 518);
  ctx.stroke();

  // Karta głównych szczegółów wizyty (2x2: Data, Godzina, Liczba gości, Stolik)
  const cardY = 552;
  const cardH = 276;
  drawRoundedRect(ctx, marginX, cardY, contentWidth, cardH, 10);
  ctx.fillStyle = "#f3efe7";
  ctx.fill();
  ctx.strokeStyle = "#e0d9cc";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Górny akcent burgundowy na karcie
  ctx.fillStyle = "#6e1e2b";
  ctx.fillRect(marginX + 1, cardY + 1, contentWidth - 2, 6);

  // Linie podziału wewnątrz karty 2x2
  const midX = marginX + contentWidth / 2;
  const midY = cardY + cardH / 2;
  ctx.strokeStyle = "#dfd7c8";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(midX, cardY + 24);
  ctx.lineTo(midX, cardY + cardH - 24);
  ctx.moveTo(marginX + 28, midY);
  ctx.lineTo(marginX + contentWidth - 28, midY);
  ctx.stroke();

  const col1X = marginX + 36;
  const col2X = midX + 36;
  const colMaxW = contentWidth / 2 - 64;

  // Komórka 1: Data wizyty
  ctx.textAlign = "left";
  ctx.fillStyle = "#6b635a";
  ctx.font = `700 13px ${sansFont}`;
  ctx.fillText(t("reservation.pdfDate").toUpperCase(), col1X, cardY + 48);

  ctx.fillStyle = "#24201c";
  ctx.font = `600 23px ${serifFont}`;
  ctx.fillText(
    fitSingleLineText(ctx, formatVisitDate(reservation.date, lang), colMaxW),
    col1X,
    cardY + 92,
  );

  // Komórka 2: Godzina
  ctx.fillStyle = "#6b635a";
  ctx.font = `700 13px ${sansFont}`;
  ctx.fillText(t("reservation.pdfTime").toUpperCase(), col2X, cardY + 48);

  ctx.fillStyle = "#24201c";
  ctx.font = `600 30px ${serifFont}`;
  ctx.fillText(String(reservation.time || "—").slice(0, 5), col2X, cardY + 95);

  // Komórka 3: Liczba gości
  ctx.fillStyle = "#6b635a";
  ctx.font = `700 13px ${sansFont}`;
  ctx.fillText(t("reservation.pdfGuests").toUpperCase(), col1X, midY + 44);

  ctx.fillStyle = "#24201c";
  ctx.font = `600 25px ${serifFont}`;
  ctx.fillText(
    formatGuestsText(reservation.guests, t),
    col1X,
    midY + 90,
  );

  // Komórka 4: Przypisany stolik (wyróżniony burgundem)
  ctx.fillStyle = "#6b635a";
  ctx.font = `700 13px ${sansFont}`;
  ctx.fillText(t("reservation.pdfTable").toUpperCase(), col2X, midY + 44);

  ctx.fillStyle = "#6e1e2b";
  ctx.font = `700 30px ${serifFont}`;
  const tableLabel = reservation.tableNumber
    ? t("reservation.pdfTableValue", { table: reservation.tableNumber })
    : t("reservation.pdfTablePending");
  ctx.fillText(fitSingleLineText(ctx, tableLabel, colMaxW), col2X, midY + 92);

  // Sekcja danych kontaktowych gościa
  const guestHeaderY = 886;
  ctx.fillStyle = "#6e1e2b";
  ctx.font = `700 15px ${sansFont}`;
  ctx.fillText(
    t("reservation.pdfGuestSection").toUpperCase(),
    marginX,
    guestHeaderY,
  );

  const guestBoxY = 906;
  const rowH = 82;
  const guestRows = [
    { label: t("reservation.pdfGuestName"), value: reservation.name || "—" },
    { label: t("reservation.pdfGuestEmail"), value: reservation.email || "—" },
    { label: t("reservation.pdfGuestPhone"), value: reservation.phone || "—" },
  ];
  const guestBoxH = rowH * guestRows.length;

  drawRoundedRect(ctx, marginX, guestBoxY, contentWidth, guestBoxH, 10);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#e0d9cc";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  guestRows.forEach((row, idx) => {
    const ry = guestBoxY + idx * rowH;
    if (idx > 0) {
      ctx.strokeStyle = "#ede6da";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(marginX + 24, ry);
      ctx.lineTo(marginX + contentWidth - 24, ry);
      ctx.stroke();
    }

    ctx.textAlign = "left";
    ctx.fillStyle = "#6b635a";
    ctx.font = `600 16px ${sansFont}`;
    ctx.fillText(row.label, marginX + 32, ry + 48);

    ctx.textAlign = "right";
    ctx.fillStyle = "#24201c";
    ctx.font = `600 19px ${sansFont}`;
    ctx.fillText(
      fitSingleLineText(ctx, row.value, contentWidth - 320),
      marginX + contentWidth - 32,
      ry + 48,
    );
  });

  // Ramka z ważnymi wskazówkami dla gościa
  const noteY = 1210;
  const noteH = 175;
  drawRoundedRect(ctx, marginX, noteY, contentWidth, noteH, 8);
  ctx.fillStyle = "#f3efe7";
  ctx.fill();
  ctx.strokeStyle = "#e0d9cc";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Oliwkowy pasek boczny
  ctx.fillStyle = "#5b5f3f";
  ctx.fillRect(marginX, noteY, 6, noteH);

  ctx.textAlign = "left";
  ctx.fillStyle = "#24201c";
  ctx.font = `700 16px ${sansFont}`;
  ctx.fillText(t("reservation.pdfNoteTitle"), marginX + 30, noteY + 40);

  ctx.fillStyle = "#524b43";
  ctx.font = `400 16px ${sansFont}`;
  const nextLineY = drawWrappedText(
    ctx,
    t("reservation.pdfNoteLine1"),
    marginX + 30,
    noteY + 78,
    contentWidth - 60,
    26,
  );
  drawWrappedText(
    ctx,
    t("reservation.pdfNoteLine2"),
    marginX + 30,
    nextLineY + 6,
    contentWidth - 60,
    26,
  );

  // Stopka dokumentu
  ctx.strokeStyle = "#c5a059";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(centerX - 180, 1525);
  ctx.lineTo(centerX + 180, 1525);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#24201c";
  ctx.font = `italic 400 21px ${serifFont}`;
  ctx.fillText(t("reservation.pdfFooter"), centerX, 1572);

  ctx.fillStyle = "#6b635a";
  ctx.font = `500 14px ${sansFont}`;
  ctx.fillText(
    "SAPORE & AMORE · Ristorante Italiano · ul. Smakowita 12, 31-001 Kraków",
    centerX,
    1612,
  );

  // Eksport Canvas -> JPEG -> PDF 1.4 -> pobieranie pliku
  const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.94);
  const jpegBytes = dataUrlToUint8Array(jpegDataUrl);
  const pdfBytes = buildPdfFromJpegBytes(
    jpegBytes,
    CANVAS_WIDTH,
    CANVAS_HEIGHT,
  );

  const blob = new Blob([pdfBytes], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);

  const filePrefix = t("reservation.pdfFilePrefix");
  const suffix = reservation.id
    ? `nr-${reservation.id}`
    : String(reservation.date || "sapore").replace(/[^0-9a-zA-Z-]/g, "");
  const fileName = `${filePrefix}-${suffix}.pdf`;

  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}
