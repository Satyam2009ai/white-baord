/* ============================================================================
   NoteBoard Pro — Full LOFT Note 3 Web Engine + Real-Time 4-Digit PIN Sync
   + Universal Import/Export + Hidden Secure Admin Live Monitor
   ============================================================================ */

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

const socket = io({ transports: ["websocket", "polling"] });

// Global App State
const APP = {
  pin: null,
  role: "host",
  isAdmin: false,
  adminToken: null,
  teacherName: "Teacher Board",
  locked: false,
  pages: [],
  currentPage: 0,
  undoStack: [],
  redoStack: [],
  tool: "pen",
  penStyle: "marker",
  penSize: 4,
  penColor: "#111827",
  eraserMode: "stroke",
  shapeType: "smart",
  textSubMode: "box",
  textFmt: { bold: false, italic: false },
  subjectMode: "standard",
  appMode: "presenting", // presenting | preparation
  zoom: 1,
  panX: 0,
  panY: 0,
  selectedId: null,
  selectedIds: [],
  dragState: null,
  drawing: false,
  currentPoints: [],
  laserStrokes: [],
  pmView: "grid",
  splitSlides: [],
  splitIdx: 0,
  mediaRecorder: null,
  recordedChunks: [],
  readSpeed: 1.0,
  clipboard: null,
  desktopStream: null,
  resources: ["⭐", "🔥", "✅", "❌", "💡", "📌", "📐", "🧪", "⚡", "🌍", "🧠", "🏆"],
  myColor: ["#00f0ff", "#f43f5e", "#22c55e", "#f59e0b", "#a855f7"][Math.floor(Math.random() * 5)],
};

const PALETTE = [
  "#111827", "#ffffff", "#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4",
  "#3b82f6", "#6366f1", "#a855f7", "#ec4899", "#78350f", "#64748b", "#00f0ff",
];

const mainCanvas = document.getElementById("mainCanvas");
const ctx = mainCanvas.getContext("2d");
const overlayCanvas = document.getElementById("overlayCanvas");
const octx = overlayCanvas.getContext("2d");

/* ============================================================================
   1. LANDING NEURON BACKGROUND & HIDDEN ADMIN TRIGGER
   ============================================================================ */
(function initNeuronBg() {
  const c = document.getElementById("bgNeuronCanvas");
  const g = c.getContext("2d");
  let pts = [];
  function resize() {
    c.width = window.innerWidth;
    c.height = window.innerHeight;
    pts = Array.from({ length: 48 }, () => ({
      x: Math.random() * c.width,
      y: Math.random() * c.height,
      vx: (Math.random() - 0.5) * 0.6,
      vy: (Math.random() - 0.5) * 0.6,
    }));
  }
  resize();
  window.addEventListener("resize", resize);
  function loop() {
    if (!document.getElementById("landingScreen").classList.contains("hidden")) {
      g.clearRect(0, 0, c.width, c.height);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > c.width) p.vx *= -1;
        if (p.y < 0 || p.y > c.height) p.vy *= -1;
        g.fillStyle = "rgba(0,240,255,0.65)";
        g.beginPath(); g.arc(p.x, p.y, 2, 0, Math.PI * 2); g.fill();
        for (let j = i + 1; j < pts.length; j++) {
          const q = pts[j];
          const d = Math.hypot(p.x - q.x, p.y - q.y);
          if (d < 130) {
            g.strokeStyle = `rgba(0,240,255,${(1 - d / 130) * 0.25})`;
            g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
          }
        }
      }
    }
    requestAnimationFrame(loop);
  }
  loop();
})();

// Hidden Admin Trigger: Triple-Click corner dot OR Ctrl+Shift+A
let adminTapCount = 0;
let adminTapTimer = null;
document.getElementById("hiddenAdminDot").addEventListener("click", () => {
  adminTapCount++;
  clearTimeout(adminTapTimer);
  adminTapTimer = setTimeout(() => (adminTapCount = 0), 900);
  if (adminTapCount >= 3) {
    adminTapCount = 0;
    openAdminAccess();
  }
});

window.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "a") {
    e.preventDefault();
    openAdminAccess();
  }
});

function openAdminAccess() {
  if (APP.adminToken) {
    showAdminDashboard();
  } else {
    document.getElementById("adminPassInput").value = "";
    document.getElementById("adminLoginErr").textContent = "";
    document.getElementById("adminLoginModal").classList.remove("hidden");
    document.getElementById("adminPassInput").focus();
  }
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

document.getElementById("btnAdminLoginSubmit").addEventListener("click", submitAdminLogin);
document.getElementById("adminPassInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitAdminLogin();
});

async function submitAdminLogin() {
  const password = document.getElementById("adminPassInput").value;
  const res = await fetch("/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const data = await res.json();
  if (!data.ok) {
    document.getElementById("adminLoginErr").textContent = data.error || "Access denied";
    return;
  }
  APP.adminToken = data.token;
  closeModal("adminLoginModal");
  socket.emit("admin_subscribe", { token: APP.adminToken });
  renderAdminRooms(data.rooms || []);
  showAdminDashboard();
}

function showAdminDashboard() {
  document.getElementById("adminDashboard").classList.remove("hidden");
  fetch("/api/admin/rooms", { headers: { "X-Admin-Token": APP.adminToken } })
    .then((r) => r.json())
    .then((d) => d.ok && renderAdminRooms(d.rooms));
}

document.getElementById("btnAdminLogout").addEventListener("click", () => {
  document.getElementById("adminDashboard").classList.add("hidden");
});

socket.on("admin_rooms_update", (data) => {
  if (APP.adminToken) renderAdminRooms(data.rooms || []);
});

function renderAdminRooms(rooms) {
  document.getElementById("statRooms").textContent = rooms.length;
  const totalDevices = rooms.reduce((sum, r) => sum + r.active_users, 0);
  document.getElementById("statDevices").textContent = totalDevices;

  const list = document.getElementById("adminRoomList");
  if (!rooms.length) {
    list.innerHTML = `<div class="empty-state">No active teacher rooms right now. Waiting for live sessions...</div>`;
    return;
  }
  list.innerHTML = rooms
    .map(
      (r) => `
    <div class="admin-room-card" onclick="adminEnterRoom('${r.pin}')">
      <div class="room-left">
        <h4><span class="live-dot"></span> ${escapeHtml(r.teacher_name)}</h4>
        <div class="room-meta">
          Devices: <b>${r.active_users}</b> (${escapeHtml(r.user_names.join(", ") || "Idle")}) •
          Pages: <b>${r.current_page}/${r.pages}</b> •
          Uptime: <b>${r.uptime_min}m</b> •
          ${r.locked ? "🔒 Locked" : "🔓 Open"}
        </div>
      </div>
      <div class="room-right">
        <div class="room-pin-display">${r.pin}</div>
        <button class="btn-primary" onclick="event.stopPropagation(); adminEnterRoom('${r.pin}')">Enter Board →</button>
      </div>
    </div>`
    )
    .join("");
}

function adminEnterRoom(pin) {
  document.getElementById("adminDashboard").classList.add("hidden");
  socket.emit("join_room_pin", { pin, admin_token: APP.adminToken });
}

function exitToAdminDashboard() {
  if (APP.pin) socket.emit("leave_room_pin", { pin: APP.pin });
  APP.pin = null;
  document.getElementById("boardApp").classList.add("hidden");
  document.getElementById("adminRoomBar").classList.add("hidden");
  document.getElementById("landingScreen").classList.remove("hidden");
  showAdminDashboard();
}

/* ============================================================================
   2. ROOM CREATION, 4-DIGIT PIN JOIN & QR SYNC
   ============================================================================ */
document.getElementById("btnLetsStart").addEventListener("click", () => {
  const name = document.getElementById("teacherNameInput").value.trim();
  socket.emit("create_room", { name });
});

document.getElementById("btnJoinPin").addEventListener("click", () => {
  const pin = document.getElementById("joinPinInput").value.trim();
  if (pin.length < 4) {
    document.getElementById("landingError").textContent = "Please enter a valid 4-digit PIN.";
    return;
  }
  const name = document.getElementById("teacherNameInput").value.trim() || "Phone / Co-Teacher";
  socket.emit("join_room_pin", { pin, name });
});

// Auto-join from QR URL (?pin=4829)
window.addEventListener("DOMContentLoaded", () => {
  buildPalette();
  buildResourceDrawer();
  showMenuTab("file");
  showChestTab("bg");
  startClock();
  const params = new URLSearchParams(window.location.search);
  const urlPin = params.get("pin");
  if (urlPin) {
    document.getElementById("joinPinInput").value = urlPin;
    socket.emit("join_room_pin", { pin: urlPin, name: "Phone Connected" });
  }
});

socket.on("join_error", (d) => {
  document.getElementById("landingError").textContent = d.error;
  showToast(d.error);
});

socket.on("room_joined", (data) => {
  APP.pin = data.pin;
  APP.role = data.role;
  APP.isAdmin = data.is_admin;
  APP.teacherName = data.teacher_name;
  APP.locked = data.locked;
  APP.pages = data.pages;
  APP.currentPage = data.current_page || 0;
  APP.undoStack = [];
  APP.redoStack = [];
  APP.selectedId = null;

  document.getElementById("landingScreen").classList.add("hidden");
  document.getElementById("boardApp").classList.remove("hidden");
  document.getElementById("displayPin").textContent = APP.pin;
  document.getElementById("popBigPin").textContent = APP.pin;
  document.getElementById("popTeacherName").textContent = APP.teacherName;
  updateUsersUI(data.users || []);
  updateLockUI();

  if (APP.isAdmin) {
    document.getElementById("adminRoomBar").classList.remove("hidden");
    document.getElementById("adminWatchingPin").textContent = APP.pin;
  } else {
    document.getElementById("adminRoomBar").classList.add("hidden");
  }

  // Generate QR Code for 1-scan phone join
  const qrBox = document.getElementById("qrBox");
  qrBox.innerHTML = "";
  const joinUrl = `${window.location.origin}/?pin=${APP.pin}`;
  if (window.QRCode) {
    new QRCode(qrBox, { text: joinUrl, width: 140, height: 140 });
  }

  updatePageCounter();
  render();
  showToast(`Connected to Board PIN ${APP.pin}`);
});

socket.on("users_update", (d) => updateUsersUI(d.users || []));
socket.on("toast", (d) => showToast(d.msg));
socket.on("room_closed_by_admin", () => {
  showToast("Session closed by administrator.");
  exitBoard();
});

function updateUsersUI(users) {
  document.getElementById("userCountBadge").textContent = users.length;
  document.getElementById("connectedUsersList").innerHTML =
    `<b>Connected (${users.length}):</b> ${users.map(escapeHtml).join(", ")}`;
}

document.getElementById("pinBadge").addEventListener("click", () => {
  togglePinPopover();
});

function togglePinPopover(force) {
  const el = document.getElementById("pinPopover");
  if (typeof force === "boolean") el.classList.toggle("hidden", !force);
  else el.classList.toggle("hidden");
}

function copyRoomLink() {
  const url = `${window.location.origin}/?pin=${APP.pin}`;
  navigator.clipboard?.writeText(url);
  showToast("Board join link copied!");
}

function toggleHostLock() {
  if (APP.role === "guest") return showToast("Only Host or Admin can lock the board.");
  APP.locked = !APP.locked;
  updateLockUI();
  emitBoard("toggle_lock", { locked: APP.locked });
}

function updateLockUI() {
  document.getElementById("btnHostLock").textContent = APP.locked
    ? "🔒 View-Only Mode (Locked)"
    : "🔓 Everyone Can Draw";
}

function snapPhonePhoto(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    addImageObject(reader.result, 240, 120, 720, 520);
    togglePinPopover(false);
    showToast("Photo snapped straight to board!");
  };
  reader.readAsDataURL(file);
  e.target.value = "";
}

function exitBoard() {
  if (APP.isAdmin) return exitToAdminDashboard();
  if (APP.pin) socket.emit("leave_room_pin", { pin: APP.pin });
  APP.pin = null;
  document.getElementById("boardApp").classList.add("hidden");
  document.getElementById("landingScreen").classList.remove("hidden");
}

/* ============================================================================
   3. REAL-TIME BOARD SYNC & REMOTE CURSORS
   ============================================================================ */
function emitBoard(type, payload) {
  if (!APP.pin) return;
  saveLocalRecovery();
  socket.emit("board_event", { pin: APP.pin, type, payload });
}

socket.on("board_event", (data) => {
  const { type, payload } = data;
  if (type === "add_object") {
    const p = APP.pages[payload.pageIndex];
    if (p) p.objects.push(payload.obj);
  } else if (type === "update_page_objects") {
    const p = APP.pages[payload.pageIndex];
    if (p) p.objects = payload.objects;
  } else if (type === "page_bg") {
    const p = APP.pages[payload.pageIndex];
    if (p) { p.bgType = payload.bgType; p.bgValue = payload.bgValue; }
  } else if (type === "clear_page") {
    const p = APP.pages[payload.pageIndex];
    if (p) p.objects = p.objects.filter((o) => o.locked);
  } else if (type === "add_page") {
    APP.pages.splice(payload.index, 0, payload.page);
    APP.currentPage = payload.index;
  } else if (type === "delete_page") {
    if (APP.pages.length > 1) {
      APP.pages.splice(payload.pageIndex, 1);
      APP.currentPage = Math.max(0, Math.min(APP.currentPage, APP.pages.length - 1));
    }
  } else if (type === "switch_page") {
    APP.currentPage = payload.pageIndex;
  } else if (type === "replace_all_pages") {
    APP.pages = payload.pages;
    APP.currentPage = payload.current_page || 0;
  } else if (type === "toggle_lock") {
    APP.locked = payload.locked;
    updateLockUI();
    showToast(APP.locked ? "Host enabled View-Only mode." : "Host unlocked drawing.");
  }
  updatePageCounter();
  render();
});

const remoteCursors = {};
socket.on("cursor_move", (c) => {
  const layer = document.getElementById("cursorsLayer");
  let el = remoteCursors[c.sid];
  if (!el) {
    el = document.createElement("div");
    el.className = "remote-cursor";
    layer.appendChild(el);
    remoteCursors[c.sid] = el;
  }
  el.style.left = `${(c.x / 1600) * 100}%`;
  el.style.top = `${(c.y / 900) * 100}%`;
  el.style.background = c.color;
  el.textContent = c.name;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.remove(); delete remoteCursors[c.sid]; }, 3500);
});

/* ============================================================================
   4. VECTOR RENDERING ENGINE (BACKGROUNDS, 7 PENS, 2D/3D SHAPES, TEXT, MEDIA)
   ============================================================================ */
const imageCache = {};
function getCachedImg(src) {
  if (!imageCache[src]) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => render();
    img.src = src;
    imageCache[src] = img;
  }
  return imageCache[src];
}

function pageNow() {
  return APP.pages[APP.currentPage] || { bgType: "solid", bgValue: "#86b94c", objects: [] };
}

function render() {
  const page = pageNow();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, 1600, 900);

  // If Desktop Mode screen-share is active, keep canvas transparent
  if (!APP.desktopStream) {
    drawBackground(ctx, page);
  }

  // Apply Pan/Zoom Roaming transform
  ctx.translate(800 + APP.panX, 450 + APP.panY);
  ctx.scale(APP.zoom, APP.zoom);
  ctx.translate(-800, -450);

  for (const obj of page.objects) {
    drawObject(ctx, obj);
  }

  // Draw selection bounding box
  const sel = page.objects.find((o) => o.id === APP.selectedId);
  if (sel && APP.tool === "select") {
    const b = getBounds(sel);
    ctx.save();
    ctx.strokeStyle = "#00f0ff";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
    // Resize handle bottom-right
    ctx.setLineDash([]);
    ctx.fillStyle = "#00f0ff";
    ctx.fillRect(b.x + b.w + 1, b.y + b.h + 1, 12, 12);
    ctx.restore();
    positionSelectBar(b);
  } else {
    document.getElementById("selectBar").classList.add("hidden");
  }

  ctx.restore();
}

function drawBackground(g, page) {
  if (page.bgType === "image") {
    const img = getCachedImg(page.bgValue);
    if (img.complete) g.drawImage(img, 0, 0, 1600, 900);
    else { g.fillStyle = "#1e293b"; g.fillRect(0, 0, 1600, 900); }
    return;
  }
  if (page.bgType === "solid") {
    g.fillStyle = page.bgValue || "#86b94c";
    g.fillRect(0, 0, 1600, 900);
    return;
  }
  // Subject Patterns
  g.fillStyle = page.bgValue === "darkgrid" ? "#0f172a" : "#ffffff";
  g.fillRect(0, 0, 1600, 900);
  g.strokeStyle = page.bgValue === "darkgrid" ? "rgba(0,240,255,0.16)" : "#cbd5e1";
  g.lineWidth = 1;

  if (page.bgValue === "grid" || page.bgValue === "darkgrid") {
    for (let x = 0; x <= 1600; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 900); g.stroke(); }
    for (let y = 0; y <= 900; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(1600, y); g.stroke(); }
  } else if (page.bgValue === "lined") {
    for (let y = 80; y < 900; y += 46) { g.beginPath(); g.moveTo(0, y); g.lineTo(1600, y); g.stroke(); }
    g.strokeStyle = "#f87171"; g.beginPath(); g.moveTo(140, 0); g.lineTo(140, 900); g.stroke();
  } else if (page.bgValue === "english4") {
    for (let y = 80; y < 860; y += 110) {
      ["#ef4444", "#3b82f6", "#3b82f6", "#ef4444"].forEach((col, i) => {
        g.strokeStyle = col; g.beginPath(); g.moveTo(40, y + i * 22); g.lineTo(1560, y + i * 22); g.stroke();
      });
    }
  } else if (page.bgValue === "stave") {
    g.strokeStyle = "#334155";
    for (let y = 100; y < 850; y += 140) {
      for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(60, y + i * 16); g.lineTo(1540, y + i * 16); g.stroke(); }
    }
  } else if (page.bgValue === "chess") {
    const s = 90; const ox = 440; const oy = 90;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      g.fillStyle = (r + c) % 2 === 0 ? "#fde68a" : "#92400e";
      g.fillRect(ox + c * s, oy + r * s, s, s);
    }
  } else if (page.bgValue === "pitch") {
    g.fillStyle = "#15803d"; g.fillRect(0, 0, 1600, 900);
    g.strokeStyle = "#fff"; g.lineWidth = 4;
    g.strokeRect(80, 60, 1440, 780);
    g.beginPath(); g.moveTo(800, 60); g.lineTo(800, 840); g.stroke();
    g.beginPath(); g.arc(800, 450, 110, 0, Math.PI * 2); g.stroke();
  }
}

function drawObject(g, o) {
  g.save();
  if (o.mirrorX || o.flipY) {
    const b = getBounds(o);
    const cx = b.x + b.w / 2; const cy = b.y + b.h / 2;
    g.translate(cx, cy);
    g.scale(o.mirrorX ? -1 : 1, o.flipY ? -1 : 1);
    g.translate(-cx, -cy);
  }

  if (o.kind === "stroke") {
    drawStroke(g, o);
  } else if (o.kind === "shape") {
    drawShape(g, o);
  } else if (o.kind === "text") {
    g.font = `${o.italic ? "italic " : ""}${o.bold ? "bold " : ""}${o.size || 36}px ${o.font || "Arial"}`;
    if (o.banner) {
      const m = g.measureText(o.text);
      g.fillStyle = "#2563eb";
      g.fillRect(o.x - 16, o.y - (o.size || 36), m.width + 32, (o.size || 36) + 20);
      g.fillStyle = "#ffffff";
    } else {
      g.fillStyle = o.color || "#111827";
    }
    const lines = String(o.text || "").split("\n");
    lines.forEach((ln, idx) => g.fillText(ln, o.x, o.y + idx * ((o.size || 36) * 1.25)));
  } else if (o.kind === "image") {
    const img = getCachedImg(o.src);
    if (img.complete) g.drawImage(img, o.x, o.y, o.w, o.h);
  }

  if (o.hyperlink) {
    const b = getBounds(o);
    g.fillStyle = "#00f0ff";
    g.font = "16px Arial";
    g.fillText("🔗", b.x + b.w - 10, b.y + b.h + 14);
  }
  g.restore();
}

function drawStroke(g, o) {
  const pts = o.points || [];
  if (!pts.length) return;
  if (o.penStyle === "stamp") {
    g.font = `${Math.max(20, o.size * 5)}px Arial`;
    pts.forEach((p, i) => { if (i % 4 === 0) g.fillText("⭐", p.x - 12, p.y + 12); });
    return;
  }
  g.lineCap = "round";
  g.lineJoin = "round";
  g.globalAlpha = o.penStyle === "highlighter" ? 0.36 : 1;

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    if (o.penStyle === "pattern") {
      g.strokeStyle = `hsl(${(i * 10) % 360}, 95%, 55%)`;
      g.lineWidth = o.size + 2;
    } else if (o.penStyle === "calligraphy") {
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      g.strokeStyle = o.color;
      g.lineWidth = Math.max(1.5, o.size * 1.8 - dist * 0.14);
    } else if (o.penStyle === "highlighter") {
      g.strokeStyle = o.color;
      g.lineWidth = Math.max(18, o.size * 3.5);
    } else if (o.penStyle === "brush") {
      g.strokeStyle = o.color;
      g.shadowColor = o.color;
      g.shadowBlur = 6;
      g.lineWidth = o.size * 1.6;
    } else {
      g.strokeStyle = o.color;
      g.lineWidth = o.size;
    }
    g.stroke();
  }
}

function drawShape(g, o) {
  const { x, y, w, h, shapeType, color, size, fill } = o;
  g.strokeStyle = color || "#111827";
  g.lineWidth = size || 3;
  g.fillStyle = fill || "transparent";

  g.beginPath();
  if (shapeType === "rect") {
    if (fill) g.fillRect(x, y, w, h);
    g.strokeRect(x, y, w, h);
  } else if (shapeType === "circle") {
    const r = Math.min(Math.abs(w), Math.abs(h)) / 2;
    const cx = x + w / 2, cy = y + h / 2;
    g.arc(cx, cy, Math.max(2, r), 0, Math.PI * 2);
    if (fill) g.fill();
    g.stroke();
    if (o.extra === "center" || o.extra === "radius") {
      g.fillStyle = "#ef4444"; g.beginPath(); g.arc(cx, cy, 4, 0, Math.PI * 2); g.fill();
    }
    if (o.extra === "radius") {
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + r, cy); g.stroke();
    }
  } else if (shapeType === "ellipse") {
    g.ellipse(x + w / 2, y + h / 2, Math.max(2, Math.abs(w) / 2), Math.max(2, Math.abs(h) / 2), 0, 0, Math.PI * 2);
    if (fill) g.fill(); g.stroke();
  } else if (shapeType === "triangle") {
    g.moveTo(x + w / 2, y); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath();
    if (fill) g.fill(); g.stroke();
  } else if (shapeType === "rightTri") {
    g.moveTo(x, y); g.lineTo(x, y + h); g.lineTo(x + w, y + h); g.closePath();
    if (fill) g.fill(); g.stroke();
  } else if (shapeType === "parallelogram") {
    const off = w * 0.22;
    g.moveTo(x + off, y); g.lineTo(x + w, y); g.lineTo(x + w - off, y + h); g.lineTo(x, y + h); g.closePath();
    if (fill) g.fill(); g.stroke();
  } else if (shapeType === "trapezoid") {
    const off = w * 0.2;
    g.moveTo(x + off, y); g.lineTo(x + w - off, y); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath();
    if (fill) g.fill(); g.stroke();
  } else if (shapeType === "line" || shapeType === "dotted") {
    if (shapeType === "dotted") g.setLineDash([10, 8]);
    g.moveTo(x, y); g.lineTo(x + w, y + h); g.stroke();
  } else if (shapeType === "arrow") {
    const x2 = x + w, y2 = y + h;
    const ang = Math.atan2(y2 - y, x2 - x);
    g.moveTo(x, y); g.lineTo(x2, y2);
    g.lineTo(x2 - 18 * Math.cos(ang - 0.45), y2 - 18 * Math.sin(ang - 0.45));
    g.moveTo(x2, y2);
    g.lineTo(x2 - 18 * Math.cos(ang + 0.45), y2 - 18 * Math.sin(ang + 0.45));
    g.stroke();
  } else if (shapeType === "wave") {
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const px = x + (w * i) / steps;
      const py = y + h / 2 + Math.sin(i * 0.9) * (Math.abs(h) / 3 || 16);
      i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.stroke();
  } else if (shapeType === "cuboid") {
    const d = Math.min(Math.abs(w), Math.abs(h)) * 0.28;
    g.strokeRect(x, y + d, w - d, h - d);
    g.strokeRect(x + d, y, w - d, h - d);
    [[x, y + d, x + d, y], [x + w - d, y + d, x + w, y], [x, y + h, x + d, y + h - d], [x + w - d, y + h, x + w, y + h - d]].forEach(([a, b, c, e]) => {
      g.beginPath(); g.moveTo(a, b); g.lineTo(c, e); g.stroke();
    });
  } else if (shapeType === "cylinder") {
    const rx = Math.abs(w) / 2, ry = Math.max(8, Math.abs(h) * 0.14);
    const cx = x + w / 2;
    g.ellipse(cx, y + ry, rx, ry, 0, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(x, y + ry); g.lineTo(x, y + h - ry); g.moveTo(x + w, y + ry); g.lineTo(x + w, y + h - ry); g.stroke();
    g.beginPath(); g.ellipse(cx, y + h - ry, rx, ry, 0, 0, Math.PI); g.stroke();
    g.save(); g.setLineDash([5, 5]); g.beginPath(); g.ellipse(cx, y + h - ry, rx, ry, 0, Math.PI, Math.PI * 2); g.stroke(); g.restore();
  } else if (shapeType === "cone") {
    const rx = Math.abs(w) / 2, ry = Math.max(8, Math.abs(h) * 0.14);
    const cx = x + w / 2;
    g.moveTo(cx, y); g.lineTo(x, y + h - ry); g.moveTo(cx, y); g.lineTo(x + w, y + h - ry); g.stroke();
    g.beginPath(); g.ellipse(cx, y + h - ry, rx, ry, 0, 0, Math.PI * 2); g.stroke();
  } else if (shapeType === "sphere") {
    const r = Math.min(Math.abs(w), Math.abs(h)) / 2;
    const cx = x + w / 2, cy = y + h / 2;
    g.arc(cx, cy, Math.max(4, r), 0, Math.PI * 2); g.stroke();
    g.save(); g.setLineDash([5, 5]); g.beginPath(); g.ellipse(cx, cy, r, r * 0.35, 0, 0, Math.PI * 2); g.stroke(); g.restore();
  } else if (shapeType === "pyramid") {
    const ax = x + w / 2, ay = y;
    g.moveTo(ax, ay); g.lineTo(x, y + h); g.lineTo(x + w * 0.7, y + h); g.lineTo(x + w, y + h * 0.75); g.closePath();
    g.moveTo(ax, ay); g.lineTo(x + w * 0.7, y + h); g.stroke();
  }

  // Planar Incircle / Circumcircle Extras (LOFT 3.1.6.3)
  if (o.extra === "incircle" && (shapeType === "rect" || shapeType === "triangle")) {
    const r = Math.min(Math.abs(w), Math.abs(h)) * (shapeType === "rect" ? 0.5 : 0.28);
    g.beginPath(); g.arc(x + w / 2, y + h * (shapeType === "rect" ? 0.5 : 0.68), Math.max(4, r), 0, Math.PI * 2); g.stroke();
  } else if (o.extra === "circumcircle") {
    const r = Math.hypot(w, h) / 2;
    g.beginPath(); g.arc(x + w / 2, y + h / 2, r, 0, Math.PI * 2); g.stroke();
  }
}

/* ============================================================================
   5. POINTER / TOUCH INTERACTION, SMART SHAPE RECOGNIZER & GESTURE ERASING
   ============================================================================ */
function getCanvasCoords(e) {
  const rect = mainCanvas.getBoundingClientRect();
  const sx = ((e.clientX - rect.left) / rect.width) * 1600;
  const sy = ((e.clientY - rect.top) / rect.height) * 900;
  return {
    x: (sx - 800 - APP.panX) / APP.zoom + 800,
    y: (sy - 450 - APP.panY) / APP.zoom + 450,
  };
}

let activeTouches = new Set();
mainCanvas.addEventListener("pointerdown", (e) => {
  closePopups();
  togglePinPopover(false);
  activeTouches.add(e.pointerId);

  // 3-Finger Gesture Erase (LOFT 3.1.8)
  if (activeTouches.size >= 3) {
    APP.tool = "eraser";
    showToast("3-Finger Gesture Eraser Active");
  }

  const pt = getCanvasCoords(e);
  if (APP.tool === "roam") {
    APP.dragState = { mode: "pan", sx: e.clientX, sy: e.clientY, px: APP.panX, py: APP.panY };
    return;
  }

  if (APP.tool === "select") {
    const page = pageNow();
    // Check resize handle of current selected
    if (APP.selectedId) {
      const sel = page.objects.find((o) => o.id === APP.selectedId);
      if (sel && !sel.locked) {
        const b = getBounds(sel);
        if (Math.hypot(pt.x - (b.x + b.w + 6), pt.y - (b.y + b.h + 6)) < 22) {
          pushUndo();
          APP.dragState = { mode: "resize", obj: sel, ox: pt.x, oy: pt.y, orig: JSON.parse(JSON.stringify(sel)) };
          return;
        }
      }
    }
    // Hit test top-most object
    let hit = null;
    for (let i = page.objects.length - 1; i >= 0; i--) {
      const b = getBounds(page.objects[i]);
      if (pt.x >= b.x - 10 && pt.x <= b.x + b.w + 10 && pt.y >= b.y - 10 && pt.y <= b.y + b.h + 10) {
        hit = page.objects[i]; break;
      }
    }
    APP.selectedId = hit ? hit.id : null;
    if (hit && hit.hyperlink && e.detail === 2) {
      window.open(hit.hyperlink, "_blank");
    } else if (hit && !hit.locked) {
      pushUndo();
      APP.dragState = { mode: "move", obj: hit, sx: pt.x, sy: pt.y };
    }
    render();
    return;
  }

  if (APP.tool === "text") {
    if (APP.textSubMode === "handwrite") {
      APP.drawing = true;
      APP.currentPoints = [pt];
      return;
    }
    const val = prompt(APP.textSubMode === "banner" ? "Enter Chapter Banner Title:" : "Enter Text:");
    if (val) {
      pushUndo();
      const obj = {
        id: uid(), kind: "text", x: pt.x, y: pt.y, text: val,
        font: document.getElementById("textFontSel").value,
        size: Number(document.getElementById("textSizeInput").value) || 36,
        color: APP.penColor, bold: APP.textFmt.bold, italic: APP.textFmt.italic,
        banner: APP.textSubMode === "banner",
      };
      pageNow().objects.push(obj);
      emitBoard("add_object", { pageIndex: APP.currentPage, obj });
      render();
    }
    return;
  }

  if (APP.tool === "pen" || APP.tool === "eraser" || APP.tool === "shape") {
    APP.drawing = true;
    APP.currentPoints = [pt];
  }
});

let lastCursorEmit = 0;
mainCanvas.addEventListener("pointermove", (e) => {
  const pt = getCanvasCoords(e);
  if (Date.now() - lastCursorEmit > 45 && APP.pin) {
    lastCursorEmit = Date.now();
    socket.emit("cursor_move", { x: pt.x, y: pt.y, color: APP.myColor });
  }

  if (APP.dragState) {
    if (APP.dragState.mode === "pan") {
      APP.panX = APP.dragState.px + (e.clientX - APP.dragState.sx);
      APP.panY = APP.dragState.py + (e.clientY - APP.dragState.sy);
      render();
    } else if (APP.dragState.mode === "move") {
      const dx = pt.x - APP.dragState.sx;
      const dy = pt.y - APP.dragState.sy;
      APP.dragState.sx = pt.x; APP.dragState.sy = pt.y;
      shiftObject(APP.dragState.obj, dx, dy);
      drawAlignGuides(APP.dragState.obj);
      render();
    } else if (APP.dragState.mode === "resize") {
      const o = APP.dragState.obj;
      const dx = pt.x - APP.dragState.ox;
      const dy = pt.y - APP.dragState.oy;
      if (o.kind === "shape" || o.kind === "image") {
        o.w = Math.max(20, APP.dragState.orig.w + dx);
        o.h = Math.max(20, APP.dragState.orig.h + dy);
      } else if (o.kind === "text") {
        o.size = Math.max(14, (APP.dragState.orig.size || 36) + dy * 0.4);
      }
      render();
    }
    return;
  }

  if (!APP.drawing) return;
  APP.currentPoints.push(pt);

  if (APP.tool === "eraser" && APP.eraserMode === "stroke") {
    eraseAtPoint(pt);
    return;
  }

  // Live Overlay Preview
  octx.clearRect(0, 0, 1600, 900);
  octx.save();
  octx.translate(800 + APP.panX, 450 + APP.panY);
  octx.scale(APP.zoom, APP.zoom);
  octx.translate(-800, -450);

  if (APP.tool === "pen" || (APP.tool === "text" && APP.textSubMode === "handwrite")) {
    drawStroke(octx, {
      penStyle: APP.penStyle === "laser" ? "marker" : APP.penStyle,
      color: APP.penStyle === "laser" ? "#ff2a6d" : APP.penColor,
      size: APP.penSize,
      points: APP.currentPoints,
    });
  } else if (APP.tool === "shape") {
    if (APP.shapeType === "smart") {
      drawStroke(octx, { penStyle: "marker", color: APP.penColor, size: APP.penSize, points: APP.currentPoints });
    } else {
      const s = APP.currentPoints[0];
      drawShape(octx, {
        shapeType: APP.shapeType, x: s.x, y: s.y, w: pt.x - s.x, h: pt.y - s.y,
        color: APP.penColor, size: APP.penSize,
        fill: document.getElementById("shapeFillToggle").checked ? document.getElementById("shapeFillColor").value : "",
      });
    }
  } else if (APP.tool === "eraser" && APP.eraserMode === "area") {
    const s = APP.currentPoints[0];
    octx.strokeStyle = "#ef4444"; octx.setLineDash([6, 4]);
    octx.strokeRect(s.x, s.y, pt.x - s.x, pt.y - s.y);
  }
  octx.restore();
});

window.addEventListener("pointerup", (e) => {
  activeTouches.delete(e.pointerId);
  octx.clearRect(0, 0, 1600, 900);

  if (APP.dragState) {
    if (APP.dragState.mode === "move" || APP.dragState.mode === "resize") {
      emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: pageNow().objects });
    }
    APP.dragState = null;
    return;
  }

  if (!APP.drawing) return;
  APP.drawing = false;
  const pts = APP.currentPoints;
  APP.currentPoints = [];
  if (pts.length < 2) return;

  if (APP.tool === "pen") {
    if (APP.penStyle === "laser") {
      APP.laserStrokes.push({ points: pts, alpha: 1 });
      return;
    }
    pushUndo();
    const obj = { id: uid(), kind: "stroke", penStyle: APP.penStyle, color: APP.penColor, size: APP.penSize, points: pts };
    pageNow().objects.push(obj);
    emitBoard("add_object", { pageIndex: APP.currentPage, obj });
    render();
  } else if (APP.tool === "shape") {
    pushUndo();
    let obj;
    if (APP.shapeType === "smart") {
      obj = recognizeSmartShape(pts);
      showToast(`Smart Shape: ${obj.shapeType}`);
    } else {
      const s = pts[0], f = pts[pts.length - 1];
      obj = {
        id: uid(), kind: "shape", shapeType: APP.shapeType,
        x: s.x, y: s.y, w: f.x - s.x, h: f.y - s.y,
        color: APP.penColor, size: APP.penSize,
        fill: document.getElementById("shapeFillToggle").checked ? document.getElementById("shapeFillColor").value : "",
      };
    }
    pageNow().objects.push(obj);
    emitBoard("add_object", { pageIndex: APP.currentPage, obj });
    render();
  } else if (APP.tool === "eraser" && APP.eraserMode === "area") {
    const s = pts[0], f = pts[pts.length - 1];
    const rx = Math.min(s.x, f.x), ry = Math.min(s.y, f.y);
    const rw = Math.abs(f.x - s.x), rh = Math.abs(f.y - s.y);
    pushUndo();
    const page = pageNow();
    page.objects = page.objects.filter((o) => {
      if (o.locked) return true;
      const b = getBounds(o);
      return !(b.x < rx + rw && b.x + b.w > rx && b.y < ry + rh && b.y + b.h > ry);
    });
    emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: page.objects });
    render();
  } else if (APP.tool === "text" && APP.textSubMode === "handwrite") {
    const recognized = prompt("Handwriting Recognized — Confirm or edit text:", "");
    if (recognized) {
      pushUndo();
      const obj = { id: uid(), kind: "text", x: pts[0].x, y: pts[0].y, text: recognized, size: 42, color: APP.penColor, font: "Arial" };
      pageNow().objects.push(obj);
      emitBoard("add_object", { pageIndex: APP.currentPage, obj });
      render();
    }
  }
});

// Laser Pointer Fade Loop
setInterval(() => {
  if (!APP.laserStrokes.length) return;
  octx.clearRect(0, 0, 1600, 900);
  APP.laserStrokes = APP.laserStrokes.filter((l) => {
    l.alpha -= 0.06;
    if (l.alpha <= 0) return false;
    octx.save();
    octx.globalAlpha = l.alpha;
    octx.strokeStyle = "#ff2a6d";
    octx.shadowColor = "#ff2a6d";
    octx.shadowBlur = 14;
    octx.lineWidth = 6;
    octx.beginPath();
    l.points.forEach((p, i) => (i === 0 ? octx.moveTo(p.x, p.y) : octx.lineTo(p.x, p.y)));
    octx.stroke();
    octx.restore();
    return true;
  });
}, 40);

// Auto Smart Shape Recognizer (Line, Circle, Ellipse, Triangle, Rectangle)
function recognizeSmartShape(pts) {
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, pathLen = 0;
  for (let i = 0; i < pts.length; i++) {
    minX = Math.min(minX, pts[i].x); minY = Math.min(minY, pts[i].y);
    maxX = Math.max(maxX, pts[i].x); maxY = Math.max(maxY, pts[i].y);
    if (i > 0) pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  const s = pts[0], f = pts[pts.length - 1];
  const endDist = Math.hypot(f.x - s.x, f.y - s.y);
  const w = maxX - minX, h = maxY - minY;
  const fill = document.getElementById("shapeFillToggle").checked ? document.getElementById("shapeFillColor").value : "";

  if (endDist > pathLen * 0.82) {
    return { id: uid(), kind: "shape", shapeType: "line", x: s.x, y: s.y, w: f.x - s.x, h: f.y - s.y, color: APP.penColor, size: APP.penSize };
  }
  const cx = minX + w / 2, cy = minY + h / 2;
  const avgR = pts.reduce((a, p) => a + Math.hypot(p.x - cx, p.y - cy), 0) / pts.length;
  const variance = pts.reduce((a, p) => a + Math.abs(Math.hypot(p.x - cx, p.y - cy) - avgR), 0) / pts.length;
  if (variance / (avgR || 1) < 0.17) {
    const type = Math.abs(w - h) < Math.max(w, h) * 0.25 ? "circle" : "ellipse";
    return { id: uid(), kind: "shape", shapeType: type, x: minX, y: minY, w, h, color: APP.penColor, size: APP.penSize, fill };
  }
  // Check corners count heuristic for triangle vs rectangle
  const corners = pts.filter((p) => (Math.abs(p.x - minX) < w * 0.15 || Math.abs(p.x - maxX) < w * 0.15) && (Math.abs(p.y - minY) < h * 0.15 || Math.abs(p.y - maxY) < h * 0.15));
  const shapeType = corners.length < pts.length * 0.18 ? "triangle" : "rect";
  return { id: uid(), kind: "shape", shapeType, x: minX, y: minY, w, h, color: APP.penColor, size: APP.penSize, fill };
}

function eraseAtPoint(pt) {
  const page = pageNow();
  const before = page.objects.length;
  page.objects = page.objects.filter((o) => {
    if (o.locked) return true;
    if (o.kind === "stroke") return !o.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 18);
    const b = getBounds(o);
    return !(pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h);
  });
  if (page.objects.length !== before) {
    emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: page.objects });
    render();
  }
}

function drawAlignGuides(obj) {
  const b = getBounds(obj);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  octx.clearRect(0, 0, 1600, 900);
  octx.strokeStyle = "#f59e0b"; octx.setLineDash([5, 5]);
  if (Math.abs(cx - 800) < 18) { octx.beginPath(); octx.moveTo(800, 0); octx.lineTo(800, 900); octx.stroke(); }
  if (Math.abs(cy - 450) < 18) { octx.beginPath(); octx.moveTo(0, 450); octx.lineTo(1600, 450); octx.stroke(); }
}

/* ============================================================================
   6. OBJECT ACTIONS, UNDO/REDO & SELECTION CONTEXT BAR
   ============================================================================ */
function getBounds(o) {
  if (o.kind === "stroke") {
    let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
    o.points.forEach((p) => { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); });
    return { x: x1, y: y1, w: Math.max(10, x2 - x1), h: Math.max(10, y2 - y1) };
  }
  if (o.kind === "text") {
    const lines = String(o.text || "").split("\n");
    const maxC = Math.max(...lines.map((l) => l.length), 1);
    const sz = o.size || 36;
    return { x: o.x, y: o.y - sz, w: maxC * sz * 0.6, h: lines.length * sz * 1.25 };
  }
  return { x: Math.min(o.x, o.x + o.w), y: Math.min(o.y, o.y + o.h), w: Math.abs(o.w), h: Math.abs(o.h) };
}

function shiftObject(o, dx, dy) {
  if (o.kind === "stroke") o.points.forEach((p) => { p.x += dx; p.y += dy; });
  else { o.x += dx; o.y += dy; }
}

function positionSelectBar(b) {
  const bar = document.getElementById("selectBar");
  bar.classList.remove("hidden");
  const rect = mainCanvas.getBoundingClientRect();
  const px = ((b.x / 1600) * rect.width);
  const py = Math.max(60, ((b.y / 900) * rect.height) - 44);
  bar.style.left = `${Math.min(rect.width - 360, Math.max(10, px))}px`;
  bar.style.top = `${py}px`;
}

function objAction(act) {
  const page = pageNow();
  const idx = page.objects.findIndex((o) => o.id === APP.selectedId);
  if (idx < 0) return;
  const o = page.objects[idx];
  pushUndo();

  if (act === "delete") {
    if (o.locked) return showToast("Unlock object first.");
    page.objects.splice(idx, 1);
    APP.selectedId = null;
  } else if (act === "clone") {
    const copy = JSON.parse(JSON.stringify(o));
    copy.id = uid(); shiftObject(copy, 30, 30);
    page.objects.push(copy); APP.selectedId = copy.id;
  } else if (act === "front") {
    page.objects.push(page.objects.splice(idx, 1)[0]);
  } else if (act === "back") {
    page.objects.unshift(page.objects.splice(idx, 1)[0]);
  } else if (act === "mirror") {
    o.mirrorX = !o.mirrorX;
  } else if (act === "flip") {
    o.flipY = !o.flipY;
  } else if (act === "lock") {
    o.locked = !o.locked;
    showToast(o.locked ? "Object Locked" : "Object Unlocked");
  } else if (act === "read") {
    if (o.kind === "text" && window.speechSynthesis) {
      const u = new SpeechSynthesisUtterance(o.text);
      u.rate = APP.readSpeed;
      speechSynthesis.speak(u);
    } else showToast("Select a text box to Read Aloud.");
  } else if (act === "link") {
    const url = prompt("Attach Hyperlink URL (https://...):", o.hyperlink || "https://");
    if (url !== null) o.hyperlink = url.trim();
  } else if (act === "animate") {
    o.animated = !o.animated;
    showToast("Entry pulse preview triggered!");
  } else if (act === "setBg" && o.kind === "image") {
    setPageBackground("image", o.src);
  } else if (act === "circleExtra" && o.kind === "shape") {
    const cycle = o.shapeType === "circle" ? [null, "center", "radius"] : [null, "incircle", "circumcircle"];
    o.extra = cycle[(cycle.indexOf(o.extra || null) + 1) % cycle.length];
  }

  emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: page.objects });
  render();
}

function pushUndo() {
  APP.undoStack.push(JSON.stringify(pageNow().objects));
  if (APP.undoStack.length > 40) APP.undoStack.shift();
  APP.redoStack = [];
}
function undo() {
  if (!APP.undoStack.length) return;
  APP.redoStack.push(JSON.stringify(pageNow().objects));
  pageNow().objects = JSON.parse(APP.undoStack.pop());
  emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: pageNow().objects });
  render();
}
function redo() {
  if (!APP.redoStack.length) return;
  APP.undoStack.push(JSON.stringify(pageNow().objects));
  pageNow().objects = JSON.parse(APP.redoStack.pop());
  emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: pageNow().objects });
  render();
}

/* ============================================================================
   7. TOOLBAR CONTROLS, MENUS, TREASURE CHEST & SUBJECT MODES
   ============================================================================ */
function setTool(t) {
  APP.tool = t;
  document.querySelectorAll(".dock-center .dock-btn").forEach((b) => b.classList.toggle("active", b.dataset.tool === t));
  toggleRoamMap(t === "roam");
  render();
}
function onPenBtnClick() { setTool("pen"); togglePopup("penPanel"); }
function onEraserBtnClick() { setTool("eraser"); togglePopup("eraserPanel"); }
function onShapeBtnClick() { setTool("shape"); togglePopup("shapePanel"); }
function onTextBtnClick() { setTool("text"); togglePopup("textPanel"); }

function setPenStyle(s) {
  APP.penStyle = s;
  document.querySelectorAll("[data-pen]").forEach((b) => b.classList.toggle("active", b.dataset.pen === s));
}
function setPenSize(v) { APP.penSize = Number(v); document.getElementById("penSizeLbl").textContent = v; }
function setEraserMode(m) {
  APP.eraserMode = m;
  document.querySelectorAll("[data-er]").forEach((b) => b.classList.toggle("active", b.dataset.er === m));
}
function setShapeType(s) {
  APP.shapeType = s;
  document.querySelectorAll("[data-sh]").forEach((b) => b.classList.toggle("active", b.dataset.sh === s));
}
function setTextSubMode(m) { APP.textSubMode = m; closePopups(); showToast(`Text Mode: ${m}`); }
function toggleTextFmt(k) { APP.textFmt[k] = !APP.textFmt[k]; }

function handleSlideClear(el) {
  if (Number(el.value) >= 95) {
    pushUndo();
    pageNow().objects = pageNow().objects.filter((o) => o.locked);
    emitBoard("clear_page", { pageIndex: APP.currentPage });
    el.value = 0;
    closePopups();
    render();
    showToast("Page cleared!");
  }
}

function buildPalette() {
  const box = document.getElementById("penPalette");
  box.innerHTML = PALETTE.map(
    (c) => `<div class="swatch ${c === APP.penColor ? "active" : ""}" style="background:${c}" onclick="pickColor('${c}', this)"></div>`
  ).join("") + `<input type="color" value="${APP.penColor}" onchange="pickColor(this.value)" title="Custom Color" />`;
}
function pickColor(c, el) {
  APP.penColor = c;
  document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
  if (el) el.classList.add("active");
}

function togglePopup(id) {
  const target = document.getElementById(id);
  const wasHidden = target.classList.contains("hidden");
  closePopups();
  if (wasHidden) target.classList.remove("hidden");
}
function closePopups() {
  ["startMenu", "penPanel", "eraserPanel", "shapePanel", "textPanel", "treasureChest", "resourceDrawer"].forEach((id) =>
    document.getElementById(id).classList.add("hidden")
  );
}

// Start Menu Tabs (LOFT 3.1.1)
function showMenuTab(tab) {
  const c = document.getElementById("menuTabContent");
  if (tab === "file") {
    c.innerHTML = `
      <button class="menu-action" onclick="newBlankBoard()">📄 New Blank Board</button>
      <button class="menu-action" onclick="document.getElementById('openProjectInput').click()">📂 Open Project (.enb.json)</button>
      <button class="menu-action" onclick="saveProjectFile()">💾 Save Project (.enb.json)</button>
      <button class="menu-action" onclick="restoreLocalRecovery()">♻️ Recover Last Auto-Save</button>`;
  } else if (tab === "import") {
    c.innerHTML = `
      <button class="menu-action" onclick="document.getElementById('universalFileInput').click()">📑 Import PDF / PPTX / DOCX / TXT / Image / Media</button>
      <button class="menu-action" onclick="document.getElementById('bgImageInput').click()">🖼 Set Local Image as Background</button>
      <button class="menu-action" onclick="setTextSubMode('banner'); closePopups()">🏷 Insert Chapter Banner Material</button>`;
  } else if (tab === "export") {
    c.innerHTML = `
      <button class="menu-action" onclick="exportAllPDF()">📕 Export All Pages as PDF</button>
      <button class="menu-action" onclick="exportCurrentPNG()">🖼 Export Current Page as PNG</button>
      <button class="menu-action" onclick="exportOffice('pptx')">📊 Export All Pages as PowerPoint (.pptx)</button>
      <button class="menu-action" onclick="exportOffice('docx')">📘 Export All Pages as Word (.docx)</button>`;
  } else if (tab === "settings") {
    c.innerHTML = `
      <label class="slider-row">Read-Aloud Speed <input type="range" min="0.5" max="2" step="0.1" value="${APP.readSpeed}" oninput="APP.readSpeed=Number(this.value)" /></label>
      <button class="menu-action" onclick="setPageBackground('solid','#86b94c')">Green Board Theme (LOFT Classic)</button>
      <button class="menu-action" onclick="setPageBackground('solid','#ffffff')">Clean White Board</button>
      <button class="menu-action" onclick="setPageBackground('solid','#0f172a')">Dark Eye-Care Board</button>`;
  } else if (tab === "mode") {
    c.innerHTML = `
      <button class="menu-action" onclick="APP.appMode='presenting'; closePopups(); showToast('Presenting Mode')">📺 Presenting Mode</button>
      <button class="menu-action" onclick="APP.appMode='preparation'; closePopups(); showToast('Preparation Mode')">🛠 Preparation Mode</button>
      <button class="menu-action" onclick="toggleDesktopMode(); closePopups()">🖥 Web Desktop Screen Mode</button>`;
  } else if (tab === "help") {
    c.innerHTML = `<div style="font-size:12px;line-height:1.7;color:#cbd5e1">
      <b>Ctrl+Z / Ctrl+Y:</b> Undo / Redo<br>
      <b>Alt+P / Alt+E / Alt+S / Alt+M:</b> Pen / Eraser / Select / Roam<br>
      <b>Arrow Left / Right:</b> Prev / Next Slide<br>
      <b>Delete:</b> Delete Selected Object<br>
      <b>3-Finger Touch:</b> Gesture Eraser</div>`;
  }
}

// Treasure Chest Tabs
function showChestTab(tab, btn) {
  if (btn) {
    document.querySelectorAll(".chest-tabs button").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  }
  const body = document.getElementById("chestBody");
  if (tab === "bg") {
    body.innerHTML = `<div class="chest-grid">
      <button class="chest-item" onclick="setPageBackground('solid','#86b94c')">🟩 LOFT Green</button>
      <button class="chest-item" onclick="setPageBackground('solid','#ffffff')">⬜ White</button>
      <button class="chest-item" onclick="setPageBackground('solid','#111827')">⬛ Blackboard</button>
      <button class="chest-item" onclick="setPageBackground('pattern','grid')"># Math Grid</button>
      <button class="chest-item" onclick="setPageBackground('pattern','darkgrid')">🌌 Neon Grid</button>
      <button class="chest-item" onclick="setPageBackground('pattern','lined')">📝 Lined</button>
      <button class="chest-item" onclick="setPageBackground('pattern','english4')">Aa 4-Line</button>
      <button class="chest-item" onclick="setPageBackground('pattern','stave')">🎵 Music Stave</button>
      <button class="chest-item" onclick="setPageBackground('pattern','chess')">♟ Chessboard</button>
      <button class="chest-item" onclick="setPageBackground('pattern','pitch')">⚽ Field</button>
      <button class="chest-item" onclick="document.getElementById('bgImageInput').click()">🖼 Custom Img</button>
    </div>`;
  } else if (tab === "tools") {
    body.innerHTML = `<div class="chest-grid">
      <button class="chest-item" onclick="spawnWidget('spotlight')">🔦 Spotlight</button>
      <button class="chest-item" onclick="spawnWidget('curtain')">🎭 Screen Wrap</button>
      <button class="chest-item" onclick="spawnWidget('magnifier')">🔍 Magnifier</button>
      <button class="chest-item" onclick="spawnWidget('timer')">⏱ Timer</button>
      <button class="chest-item" onclick="spawnWidget('clock')">🕒 Clock</button>
      <button class="chest-item" onclick="spawnWidget('calendar')">📅 Calendar</button>
      <button class="chest-item" onclick="spawnWidget('scratchpad')">📝 Scratchpad</button>
      <button class="chest-item" onclick="spawnWidget('doccam')">📷 Doc Camera</button>
      <button class="chest-item" onclick="spawnWidget('mindmap')">🧠 Mind Map</button>
      <button class="chest-item" onclick="captureBoardSnip()">✂️ Screenshot</button>
    </div>`;
  } else if (tab === "subjects") {
    body.innerHTML = `
      <div class="sub-label">Math Tools</div>
      <div class="chest-grid">
        <button class="chest-item" onclick="spawnWidget('ruler')">📏 Ruler</button>
        <button class="chest-item" onclick="spawnWidget('protractor')">📐 Protractor</button>
        <button class="chest-item" onclick="spawnWidget('compass')">🧭 Compass</button>
        <button class="chest-item" onclick="spawnWidget('grapher')">📈 Function Plot</button>
        <button class="chest-item" onclick="spawnWidget('calc')">🧮 Calculator</button>
        <button class="chest-item" onclick="spawnWidget('formula')">∑ Formula</button>
      </div>
      <div class="sub-label">Physics & Chemistry Lab</div>
      <div class="chest-grid">
        <button class="chest-item" onclick="spawnWidget('circuit')">⚡ Circuit Lab</button>
        <button class="chest-item" onclick="spawnWidget('vectors')">➡️ Force Vector</button>
        <button class="chest-item" onclick="spawnWidget('periodic')">⚛ Periodic Table</button>
        <button class="chest-item" onclick="spawnWidget('atom')">🔬 Atom Bohr</button>
        <button class="chest-item" onclick="spawnWidget('chemlab')">⚗ Pour Beaker</button>
      </div>`;
  }
}

function setSubjectMode(mode) {
  APP.subjectMode = mode;
  document.querySelectorAll(".subj-btn").forEach((b) => b.classList.toggle("active", b.dataset.subj === mode));
  if (mode === "english") {
    setPageBackground("pattern", "english4");
    showToast("English Mode: 4-Line Ruled Paper Ready");
  } else if (mode === "math") {
    setPageBackground("pattern", "grid");
    showChestTab("subjects"); togglePopup("treasureChest");
  } else if (mode === "physics") {
    spawnWidget("circuit");
  } else if (mode === "chemistry") {
    spawnWidget("chemlab");
  } else {
    setPageBackground("solid", "#86b94c");
  }
}

function setPageBackground(bgType, bgValue) {
  const p = pageNow();
  p.bgType = bgType; p.bgValue = bgValue;
  emitBoard("page_bg", { pageIndex: APP.currentPage, bgType, bgValue });
  render();
}

function handleCustomBgUpload(e) {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => setPageBackground("image", r.result);
  r.readAsDataURL(f);
}

function buildResourceDrawer() {
  document.getElementById("resourceGrid").innerHTML = APP.resources
    .map((em) => `<button class="chest-item" style="font-size:24px" onclick="insertSticker('${em}')">${em}</button>`)
    .join("");
}
function insertSticker(em) {
  pushUndo();
  const obj = { id: uid(), kind: "text", x: 760, y: 460, text: em, size: 78, color: "#fff" };
  pageNow().objects.push(obj);
  emitBoard("add_object", { pageIndex: APP.currentPage, obj });
  closePopups(); render();
}
function openWebImageSearch() {
  const q = prompt("Search images / Wikipedia reference (opens in new tab):");
  if (q) window.open(`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`, "_blank");
}

/* ============================================================================
   8. INTERACTIVE WIDGETS & SUBJECT SIMULATORS (SPOTLIGHT, MATH, PHYSICS, CHEM)
   ============================================================================ */
function spawnWidget(type) {
  closePopups();
  const layer = document.getElementById("widgetsLayer");

  if (type === "spotlight") {
    const sp = document.createElement("div");
    sp.className = "spotlight-overlay";
    let cx = window.innerWidth / 2, cy = window.innerHeight / 2, rad = 140;
    const paint = () => {
      sp.style.background = `radial-gradient(circle ${rad}px at ${cx}px ${cy}px, transparent 98%, rgba(0,0,0,0.82) 100%)`;
    };
    paint();
    sp.innerHTML = `<div style="position:fixed;top:70px;left:50%;transform:translateX(-50%);background:#0f172a;padding:6px 12px;border-radius:99px;border:1px solid #00f0ff;display:flex;gap:8px">
      <span>🔦 Drag to move spotlight</span>
      <input type="range" min="70" max="320" value="140" oninput="this.parentElement.parentElement._setR(this.value)" />
      <button onclick="this.parentElement.parentElement.remove()" style="background:#ef4444;color:#fff;border:none;border-radius:6px;padding:2px 8px;cursor:pointer">✕</button></div>`;
    sp._setR = (v) => { rad = v; paint(); };
    sp.addEventListener("pointermove", (e) => { if (e.buttons === 1) { cx = e.clientX; cy = e.clientY; paint(); } });
    layer.appendChild(sp);
    return;
  }

  if (type === "curtain") {
    const cur = document.createElement("div");
    cur.className = "curtain-overlay";
    cur.innerHTML = `<div class="curtain-handle">↕ Drag Curtain Up/Down <button onclick="this.parentElement.parentElement.remove()" style="margin-left:8px;border:none;background:#000;color:#fff;border-radius:50%;width:20px;height:20px;cursor:pointer">✕</button></div>`;
    cur.addEventListener("pointermove", (e) => { if (e.buttons === 1) cur.style.height = `${Math.max(48, Math.min(window.innerHeight - 60, e.clientY))}px`; });
    layer.appendChild(cur);
    return;
  }

  const w = document.createElement("div");
  w.className = "widget-box";
  w.style.left = "140px"; w.style.top = "100px";

  const templates = {
    timer: [`⏱ Countdown / Stopwatch`, `<div id="tDisp" style="font-size:32px;font-weight:900;text-align:center;color:#00f0ff">00:00</div>
      <div style="display:flex;gap:6px;margin-top:8px">
        <button class="chip" onclick="startWStopwatch(this)">▶ Start</button>
        <button class="chip" onclick="setWCountdown(this,300)">5m</button>
        <button class="chip" onclick="resetWTimer(this)">↺ Reset</button></div>`],
    clock: [`🕒 Classroom Clock`, `<canvas width="180" height="180" class="analog-clk"></canvas>`],
    calendar: [`📅 Calendar`, `<div style="text-align:center;font-size:18px;font-weight:800;color:#00f0ff">${new Date().toDateString()}</div>`],
    magnifier: [`🔍 Zoom Lens`, `<div class="muted">Click "Stamp Zoomed" or use Roam slider for 300% zoom.</div><button class="chip" onclick="setZoom(180)">Zoom 180%</button> <button class="chip" onclick="resetView()">100%</button>`],
    scratchpad: [`📝 Pull-Down Scratchpad`, `<canvas width="300" height="180" style="background:#fff;border-radius:8px;cursor:crosshair" class="mini-pad"></canvas><br><button class="chip" onclick="stampMiniCanvas(this)">Insert to Board</button>`],
    doccam: [`📷 Live Document Camera`, `<video autoplay playsinline style="width:320px;border-radius:8px;background:#000" class="cam-vid"></video><div style="margin-top:6px;display:flex;gap:6px"><button class="chip" onclick="rotateCam(this)">↻ 90°</button><button class="chip" onclick="snapCamToBoard(this)">📸 Snap to Board</button></div>`],
    mindmap: [`🧠 Mind Map Axis`, `<input class="clean-input" placeholder="Node title (e.g. Chapter 1)" /><button class="chip" onclick="addMindNode(this)">+ Add Node to Board</button>`],
    ruler: [`📏 Rectilinear Scale`, `<div style="width:340px;height:52px;background:rgba(253,224,71,0.9);color:#000;border-radius:6px;display:flex;align-items:flex-end;justify-content:space-between;padding:4px 8px;font-weight:700">${Array.from({length:11},(_,i)=>`<span>${i}cm</span>`).join("")}</div><button class="chip" style="margin-top:6px" onclick="stampMathLine(300)">Draw Straight Line</button>`],
    protractor: [`📐 Protractor`, `<div style="text-align:center"><input type="range" min="10" max="180" value="60" oninput="this.nextElementSibling.textContent=this.value+'°'" /><div style="font-size:24px;font-weight:900;color:#00f0ff">60°</div><button class="chip" onclick="stampAngle(this)">Stamp Angle on Board</button></div>`],
    compass: [`🧭 Geometry Compass`, `<label>Radius (px): <input type="range" min="40" max="240" value="110" oninput="this.nextElementSibling.textContent=this.value" /><span>110</span></label><br><button class="chip" onclick="stampCompassCircle(this,360)">Draw Circle</button> <button class="chip" onclick="stampCompassCircle(this,120)">Draw Arc</button>`],
    grapher: [`📈 Math Function Grapher`, `<input class="clean-input" value="Math.sin(x)*80" placeholder="JS expr e.g. x*x*0.05" /><button class="chip" onclick="plotMathFunc(this)">Plot on Board</button>`],
    calc: [`🧮 Scientific Calculator`, `<input class="clean-input" id="calcIn" placeholder="e.g. (25*4)+Math.sqrt(81)" /><button class="chip" onclick="runCalc(this)">= Calculate & Stamp</button><div class="calc-out" style="margin-top:6px;color:#00f0ff;font-weight:800"></div>`],
    formula: [`∑ Math Formula Editor`, `<input class="clean-input" value="x² + y² = r²  |  E = mc²" /><button class="chip" onclick="stampFormula(this)">Insert Formula</button>`],
    circuit: [`⚡ Physics Electricity Simulator`, `<div style="width:270px"><label>Voltage (V): <input type="range" min="1" max="24" value="12" oninput="updateCircuit(this)" class="c-v" /></label><br><label>Rheostat (Ω): <input type="range" min="2" max="50" value="10" oninput="updateCircuit(this)" class="c-r" /></label><br><label><input type="checkbox" checked onchange="updateCircuit(this)" class="c-sw" /> Power Switch ON</label><div class="c-bulb" style="text-align:center;font-size:44px;margin:8px 0">💡</div><div class="c-read" style="color:#00f0ff;font-weight:700;text-align:center">12V | 10Ω | I = 1.20 A</div></div>`],
    vectors: [`➡️ Physics Force Vector Composer`, `F1 (X,Y): <input value="140,-40" class="clean-input v1" /> F2 (X,Y): <input value="60,120" class="clean-input v2" /><button class="chip" onclick="drawResultantForce(this)">Compose Resultant Vector</button>`],
    periodic: [`⚛ Periodic Table`, `<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:4px;width:300px">${["H","He","Li","Be","B","C","N","O","F","Ne","Na","Mg","Al","Si","P","S","Cl","Ar","K","Ca","Fe","Cu","Zn","Ag"].map((el,i)=>`<button class="chip" onclick="stampElement('${el}',${i+1})">${el}</button>`).join("")}</div>`],
    atom: [`🔬 Bohr Atomic Structure`, `<select class="clean-input" onchange="drawBohr(this)"><option value="1,H">Hydrogen (1)</option><option value="6,C">Carbon (6)</option><option value="8,O">Oxygen (8)</option><option value="11,Na">Sodium (11)</option><option value="20,Ca" selected>Calcium (20)</option></select><canvas width="200" height="200" class="bohr-c"></canvas><br><button class="chip" onclick="stampMiniCanvas(this)">Clone Atom to Board</button>`],
    chemlab: [`⚗ Virtual Beaker & Alcohol Lamp`, `<div style="width:240px;text-align:center"><canvas width="200" height="170" class="chem-c"></canvas><br>Tilt: <input type="range" min="0" max="75" value="0" oninput="renderChemLab(this)" class="ch-tilt" /><br>Level: <input type="range" min="10" max="90" value="65" oninput="renderChemLab(this)" class="ch-lvl" /><br><input type="color" value="#38bdf8" oninput="renderChemLab(this)" class="ch-col" /> <button class="chip" onclick="toggleFlame(this)">🔥 Lamp</button></div>`],
  };

  const [title, html] = templates[type] || ["Widget", ""];
  w.innerHTML = `<div class="widget-head"><span>${title}</span><button onclick="closeWidget(this)">✕</button></div><div class="widget-body">${html}</div>`;
  makeDraggable(w);
  layer.appendChild(w);

  // Initialize specialized widget canvases/streams
  if (type === "clock") initAnalogClock(w.querySelector(".analog-clk"));
  if (type === "scratchpad") initMiniPad(w.querySelector(".mini-pad"));
  if (type === "doccam") initDocCam(w.querySelector(".cam-vid"));
  if (type === "atom") drawBohr(w.querySelector("select"));
  if (type === "chemlab") renderChemLab(w.querySelector(".ch-tilt"));
}

function closeWidget(btn) {
  const box = btn.closest(".widget-box");
  const vid = box.querySelector("video");
  if (vid && vid.srcObject) vid.srcObject.getTracks().forEach((t) => t.stop());
  box.remove();
}

function makeDraggable(el) {
  const head = el.querySelector(".widget-head");
  head.addEventListener("pointerdown", (e) => {
    const sx = e.clientX - el.offsetLeft, sy = e.clientY - el.offsetTop;
    const move = (ev) => { el.style.left = `${ev.clientX - sx}px`; el.style.top = `${ev.clientY - sy}px`; };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
}

// Widget helper logic
function startWStopwatch(btn) {
  const box = btn.closest(".widget-box"); const disp = box.querySelector("#tDisp");
  clearInterval(box._int); box._sec = box._sec || 0;
  box._int = setInterval(() => {
    box._sec += box._down ? -1 : 1;
    if (box._sec < 0) { clearInterval(box._int); showToast("⏱ Timer Finished!"); return; }
    disp.textContent = `${String(Math.floor(box._sec / 60)).padStart(2, "0")}:${String(box._sec % 60).padStart(2, "0")}`;
  }, 1000);
}
function setWCountdown(btn, s) { const b = btn.closest(".widget-box"); b._sec = s; b._down = true; startWStopwatch(btn); }
function resetWTimer(btn) { const b = btn.closest(".widget-box"); clearInterval(b._int); b._sec = 0; b._down = false; b.querySelector("#tDisp").textContent = "00:00"; }

function initAnalogClock(c) {
  const g = c.getContext("2d");
  setInterval(() => {
    const d = new Date(); g.clearRect(0, 0, 180, 180);
    g.strokeStyle = "#00f0ff"; g.lineWidth = 4; g.beginPath(); g.arc(90, 90, 80, 0, Math.PI * 2); g.stroke();
    const drawHand = (ang, len, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(90, 90); g.lineTo(90 + Math.cos(ang) * len, 90 + Math.sin(ang) * len); g.stroke(); };
    drawHand(((d.getHours() % 12) * 30 - 90) * Math.PI / 180, 42, 5, "#fff");
    drawHand((d.getMinutes() * 6 - 90) * Math.PI / 180, 60, 3, "#00f0ff");
    drawHand((d.getSeconds() * 6 - 90) * Math.PI / 180, 68, 1.5, "#ef4444");
  }, 1000);
}
function initMiniPad(c) {
  const g = c.getContext("2d"); let down = false;
  c.addEventListener("pointerdown", (e) => { down = true; g.beginPath(); g.moveTo(e.offsetX, e.offsetY); });
  c.addEventListener("pointermove", (e) => { if (down) { g.lineWidth = 3; g.lineTo(e.offsetX, e.offsetY); g.stroke(); } });
  window.addEventListener("pointerup", () => (down = false));
}
function stampMiniCanvas(btn) {
  const c = btn.closest(".widget-box").querySelector("canvas");
  addImageObject(c.toDataURL("image/png"), 600, 240, 380, 260);
}
function initDocCam(vid) {
  navigator.mediaDevices?.getUserMedia({ video: { facingMode: "environment" } })
    .then((s) => (vid.srcObject = s))
    .catch(() => showToast("Camera permission denied or unavailable."));
}
function rotateCam(btn) {
  const v = btn.closest(".widget-box").querySelector("video");
  v._rot = ((v._rot || 0) + 90) % 360;
  v.style.transform = `rotate(${v._rot}deg)`;
}
function snapCamToBoard(btn) {
  const v = btn.closest(".widget-box").querySelector("video");
  const c = document.createElement("canvas"); c.width = v.videoWidth || 640; c.height = v.videoHeight || 480;
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  addImageObject(c.toDataURL("image/png"), 380, 140, 640, 480);
  showToast("Camera frame inserted!");
}
function addMindNode(btn) {
  const txt = btn.previousElementSibling.value.trim() || "Topic Node";
  pushUndo();
  const obj = { id: uid(), kind: "text", x: 300 + Math.random() * 600, y: 240 + Math.random() * 320, text: txt, size: 32, banner: true };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function stampMathLine(len) {
  pushUndo();
  const obj = { id: uid(), kind: "shape", shapeType: "line", x: 550, y: 450, w: len, h: 0, color: APP.penColor, size: 4 };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function stampAngle(btn) {
  const deg = Number(btn.parentElement.querySelector("input").value);
  const rad = (-deg * Math.PI) / 180;
  pushUndo();
  const l1 = { id: uid(), kind: "shape", shapeType: "line", x: 700, y: 500, w: 200, h: 0, color: APP.penColor, size: 4 };
  const l2 = { id: uid(), kind: "shape", shapeType: "line", x: 700, y: 500, w: Math.cos(rad) * 200, h: Math.sin(rad) * 200, color: APP.penColor, size: 4 };
  const lb = { id: uid(), kind: "text", x: 745, y: 482, text: `${deg}°`, size: 28, color: "#ef4444", bold: true };
  [l1, l2, lb].forEach((o) => { pageNow().objects.push(o); emitBoard("add_object", { pageIndex: APP.currentPage, obj: o }); });
  render();
}
function stampCompassCircle(btn, deg) {
  const r = Number(btn.parentElement.querySelector("input").value);
  pushUndo();
  const obj = deg === 360
    ? { id: uid(), kind: "shape", shapeType: "circle", x: 800 - r, y: 450 - r, w: r * 2, h: r * 2, color: APP.penColor, size: 3, extra: "radius" }
    : { id: uid(), kind: "stroke", penStyle: "marker", color: APP.penColor, size: 3, points: Array.from({ length: 30 }, (_, i) => ({ x: 800 + Math.cos((i / 29) * 2.1) * r, y: 450 - Math.sin((i / 29) * 2.1) * r })) };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function plotMathFunc(btn) {
  const expr = btn.previousElementSibling.value;
  try {
    const fn = new Function("x", `return ${expr};`);
    const pts = [];
    for (let x = -280; x <= 280; x += 6) {
      const y = fn(x / 30);
      if (isFinite(y)) pts.push({ x: 800 + x, y: 450 - y });
    }
    pushUndo();
    const ax1 = { id: uid(), kind: "shape", shapeType: "arrow", x: 480, y: 450, w: 640, h: 0, color: "#64748b", size: 2 };
    const ax2 = { id: uid(), kind: "shape", shapeType: "arrow", x: 800, y: 740, w: 0, h: -580, color: "#64748b", size: 2 };
    const curve = { id: uid(), kind: "stroke", penStyle: "marker", color: "#ef4444", size: 4, points: pts };
    [ax1, ax2, curve].forEach((o) => { pageNow().objects.push(o); emitBoard("add_object", { pageIndex: APP.currentPage, obj: o }); });
    render();
  } catch { showToast("Invalid math expression."); }
}
function runCalc(btn) {
  const box = btn.closest(".widget-box");
  const expr = box.querySelector("#calcIn").value;
  try {
    const ans = Function(`"use strict"; return (${expr})`)();
    box.querySelector(".calc-out").textContent = `= ${ans}`;
    const obj = { id: uid(), kind: "text", x: 640, y: 400, text: `${expr} = ${ans}`, size: 38, color: APP.penColor, bold: true };
    pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
  } catch { showToast("Check expression syntax."); }
}
function stampFormula(btn) {
  const val = btn.previousElementSibling.value;
  const obj = { id: uid(), kind: "text", x: 520, y: 380, text: val, size: 44, color: APP.penColor, font: "Georgia", italic: true };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function updateCircuit(el) {
  const b = el.closest(".widget-box");
  const V = Number(b.querySelector(".c-v").value);
  const R = Number(b.querySelector(".c-r").value);
  const on = b.querySelector(".c-sw").checked;
  const I = on ? (V / R).toFixed(2) : "0.00";
  b.querySelector(".c-read").textContent = `${V}V | ${R}Ω | I = ${I} A`;
  b.querySelector(".c-bulb").style.filter = on ? `drop-shadow(0 0 ${Math.min(28, Number(I) * 14)}px #fde047)` : "grayscale(1) opacity(0.3)";
}
function drawResultantForce(btn) {
  const b = btn.closest(".widget-box");
  const [x1, y1] = b.querySelector(".v1").value.split(",").map(Number);
  const [x2, y2] = b.querySelector(".v2").value.split(",").map(Number);
  pushUndo();
  const ox = 720, oy = 460;
  [
    { id: uid(), kind: "shape", shapeType: "arrow", x: ox, y: oy, w: x1, h: y1, color: "#3b82f6", size: 4 },
    { id: uid(), kind: "shape", shapeType: "arrow", x: ox, y: oy, w: x2, h: y2, color: "#22c55e", size: 4 },
    { id: uid(), kind: "shape", shapeType: "arrow", x: ox, y: oy, w: x1 + x2, h: y1 + y2, color: "#ef4444", size: 5 },
  ].forEach((o) => { pageNow().objects.push(o); emitBoard("add_object", { pageIndex: APP.currentPage, obj: o }); });
  render();
}
function stampElement(sym, num) {
  const obj = { id: uid(), kind: "text", x: 740, y: 420, text: `${num} ${sym}`, size: 48, banner: true };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function drawBohr(sel) {
  const [zStr, sym] = sel.value.split(","); const Z = Number(zStr);
  const c = sel.parentElement.querySelector(".bohr-c"); const g = c.getContext("2d");
  g.clearRect(0, 0, 200, 200);
  g.fillStyle = "#ef4444"; g.beginPath(); g.arc(100, 100, 18, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#fff"; g.font = "bold 13px Arial"; g.textAlign = "center"; g.fillText(`+${Z} ${sym}`, 100, 105);
  let rem = Z; const caps = [2, 8, 8, 2];
  caps.forEach((cap, idx) => {
    if (rem <= 0) return;
    const count = Math.min(rem, cap); rem -= count;
    const r = 34 + idx * 18;
    g.strokeStyle = "#38bdf8"; g.beginPath(); g.arc(100, 100, r, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      g.fillStyle = "#fde047"; g.beginPath(); g.arc(100 + Math.cos(a) * r, 100 + Math.sin(a) * r, 4, 0, Math.PI * 2); g.fill();
    }
  });
}
function toggleFlame(btn) { const b = btn.closest(".widget-box"); b._flame = !b._flame; renderChemLab(btn); }
function renderChemLab(el) {
  const b = el.closest(".widget-box");
  const c = b.querySelector(".chem-c"), g = c.getContext("2d");
  const tilt = Number(b.querySelector(".ch-tilt").value);
  const lvl = Number(b.querySelector(".ch-lvl").value);
  const col = b.querySelector(".ch-col").value;
  g.clearRect(0, 0, 200, 170);
  g.save(); g.translate(95, 95); g.rotate((tilt * Math.PI) / 180);
  g.fillStyle = col; const lh = (lvl / 100) * 68;
  g.fillRect(-26, 36 - lh, 52, lh);
  g.strokeStyle = "#e2e8f0"; g.lineWidth = 3; g.strokeRect(-28, -36, 56, 74);
  g.restore();
  if (tilt > 42) {
    g.strokeStyle = col; g.lineWidth = 6; g.beginPath(); g.moveTo(125, 70); g.quadraticCurveTo(155, 110, 160, 165); g.stroke();
  }
  if (b._flame) {
    g.fillStyle = "#f97316"; g.beginPath(); g.arc(95, 150, 10, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#fde047"; g.beginPath(); g.arc(95, 152, 5, 0, Math.PI * 2); g.fill();
  }
}
function captureBoardSnip() {
  addImageObject(mainCanvas.toDataURL("image/png"), 100, 100, 480, 270);
  showToast("Board snapshot inserted as movable image!");
}

/* ============================================================================
   9. UNIVERSAL IMPORT (PDF, PPTX, DOCX, TXT, IMAGES, AUDIO/VIDEO) & EXPORT
   ============================================================================ */
async function handleUniversalImport(e) {
  const file = e.target.files[0]; if (!file) return;
  const ext = file.name.split(".").pop().toLowerCase();
  closePopups();

  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) {
    const r = new FileReader();
    r.onload = () => {
      addImageObject(r.result, 240, 100, 900, 560);
      APP.splitSlides.push(`<img src="${r.result}" />`);
    };
    r.readAsDataURL(file);
  } else if (ext === "pdf") {
    showToast("Rendering PDF pages onto slides...");
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const maxP = Math.min(pdf.numPages, 25);
    const newPages = [];
    APP.splitSlides = [];
    for (let i = 1; i <= maxP; i++) {
      const p = await pdf.getPage(i);
      const vp = p.getViewport({ scale: 1.5 });
      const tc = document.createElement("canvas"); tc.width = vp.width; tc.height = vp.height;
      await p.render({ canvasContext: tc.getContext("2d"), viewport: vp }).promise;
      const dataUrl = tc.toDataURL("image/jpeg", 0.85);
      APP.splitSlides.push(`<img src="${dataUrl}" />`);
      newPages.push({ id: uid(), title: `${file.name} p.${i}`, group: "PDF", bgType: "image", bgValue: dataUrl, objects: [] });
    }
    APP.pages.push(...newPages);
    APP.currentPage = APP.pages.length - newPages.length;
    emitBoard("replace_all_pages", { pages: APP.pages, current_page: APP.currentPage });
    updatePageCounter(); render();
    showToast(`Imported ${newPages.length} PDF pages!`);
  } else if (ext === "pptx" || ext === "ppt") {
    showToast("Parsing PowerPoint slides...");
    const fd = new FormData(); fd.append("file", file);
    const res = await fetch("/api/parse/pptx", { method: "POST", body: fd });
    const data = await res.json();
    if (!data.ok) return showToast("PPTX parse failed: " + data.error);
    APP.splitSlides = [];
    data.slides.forEach((s) => {
      const objs = [
        { id: uid(), kind: "text", x: 100, y: 120, text: s.title, size: 46, color: "#111827", bold: true },
        { id: uid(), kind: "text", x: 100, y: 210, text: s.body, size: 28, color: "#1e293b" },
      ];
      if (s.images[0]) objs.push({ id: uid(), kind: "image", x: 940, y: 180, w: 540, h: 400, src: s.images[0] });
      APP.pages.push({ id: uid(), title: s.title.slice(0, 18), group: "PPT", bgType: "solid", bgValue: "#f8fafc", objects: objs });
      APP.splitSlides.push(`<div style="text-align:left"><h3>${escapeHtml(s.title)}</h3><pre style="white-space:pre-wrap;margin-top:10px">${escapeHtml(s.body)}</pre></div>`);
    });
    APP.currentPage = APP.pages.length - data.slides.length;
    emitBoard("replace_all_pages", { pages: APP.pages, current_page: APP.currentPage });
    document.getElementById("pptBar").classList.remove("hidden");
    updatePageCounter(); render();
    showToast(`PPT Play Mode Ready (${data.slides.length} slides)`);
  } else if (ext === "docx") {
    const fd = new FormData(); fd.append("file", file);
    const res = await fetch("/api/parse/docx", { method: "POST", body: fd });
    const data = await res.json();
    if (!data.ok) return showToast("DOCX parse failed");
    APP.splitSlides = [];
    data.pages.forEach((txt, i) => {
      APP.pages.push({
        id: uid(), title: `DOCX ${i + 1}`, group: "Word", bgType: "solid", bgValue: "#ffffff",
        objects: [{ id: uid(), kind: "text", x: 90, y: 110, text: txt, size: 26, color: "#0f172a" }],
      });
      APP.splitSlides.push(`<div style="text-align:left;white-space:pre-wrap">${escapeHtml(txt)}</div>`);
    });
    APP.currentPage = APP.pages.length - data.pages.length;
    emitBoard("replace_all_pages", { pages: APP.pages, current_page: APP.currentPage });
    updatePageCounter(); render();
    showToast(`Imported ${data.pages.length} DOCX pages!`);
  } else if (ext === "txt") {
    const txt = await file.text();
    const obj = { id: uid(), kind: "text", x: 100, y: 120, text: txt.slice(0, 1200), size: 28, color: APP.penColor };
    pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
  } else if (["mp4", "webm", "mp3", "wav"].includes(ext)) {
    const url = URL.createObjectURL(file);
    const w = document.createElement("div"); w.className = "widget-box"; w.style.left = "200px"; w.style.top = "140px";
    const isVid = ext === "mp4" || ext === "webm";
    w.innerHTML = `<div class="widget-head"><span>🎬 ${escapeHtml(file.name)}</span><button onclick="this.closest('.widget-box').remove()">✕</button></div>
      <div class="widget-body">${isVid ? `<video src="${url}" controls style="width:420px"></video>` : `<audio src="${url}" controls></audio>`}</div>`;
    makeDraggable(w); document.getElementById("widgetsLayer").appendChild(w);
  }
  e.target.value = "";
}

function addImageObject(src, x, y, w, h) {
  pushUndo();
  const obj = { id: uid(), kind: "image", src, x, y, w, h };
  pageNow().objects.push(obj);
  emitBoard("add_object", { pageIndex: APP.currentPage, obj });
  render();
}

function closePPTMode() { document.getElementById("pptBar").classList.add("hidden"); }

// Export Helpers
function renderAllPagesToDataURLs() {
  const prev = APP.currentPage;
  const imgs = [];
  for (let i = 0; i < APP.pages.length; i++) {
    APP.currentPage = i;
    render();
    imgs.push(mainCanvas.toDataURL("image/png"));
  }
  APP.currentPage = prev;
  render();
  return imgs;
}

function exportCurrentPNG() {
  const a = document.createElement("a");
  a.href = mainCanvas.toDataURL("image/png");
  a.download = `Whiteboard_Page_${APP.currentPage + 1}.png`;
  a.click();
  closePopups();
}

function exportAllPDF() {
  if (!window.jspdf) return showToast("jsPDF loading...");
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ orientation: "landscape", unit: "px", format: [1600, 900] });
  const imgs = renderAllPagesToDataURLs();
  imgs.forEach((img, idx) => {
    if (idx > 0) pdf.addPage([1600, 900], "landscape");
    pdf.addImage(img, "PNG", 0, 0, 1600, 900);
  });
  pdf.save(`NoteBoard_PIN_${APP.pin || "Notes"}.pdf`);
  closePopups();
  showToast("Multi-page PDF exported!");
}

async function exportOffice(fmt) {
  showToast(`Generating .${fmt} file...`);
  const images = renderAllPagesToDataURLs();
  const res = await fetch(`/api/export/${fmt}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ images }),
  });
  if (!res.ok) return showToast("Export failed.");
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `NoteBoard_Notes.${fmt}`;
  a.click();
  closePopups();
}

function saveProjectFile() {
  const blob = new Blob([JSON.stringify({ version: 3, pages: APP.pages })], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `Board_${APP.pin}.enb.json`; a.click();
  closePopups();
}
function handleOpenProject(e) {
  const f = e.target.files[0]; if (!f) return;
  f.text().then((t) => {
    const d = JSON.parse(t);
    if (d.pages?.length) {
      APP.pages = d.pages; APP.currentPage = 0;
      emitBoard("replace_all_pages", { pages: APP.pages, current_page: 0 });
      updatePageCounter(); render(); showToast("Project opened!");
    }
  });
}
function newBlankBoard() {
  APP.pages = [{ id: uid(), title: "Page 1", group: "Default", bgType: "solid", bgValue: "#86b94c", objects: [] }];
  APP.currentPage = 0;
  emitBoard("replace_all_pages", { pages: APP.pages, current_page: 0 });
  updatePageCounter(); render(); closePopups();
}
function saveLocalRecovery() {
  try { localStorage.setItem("noteboard_autosave", JSON.stringify(APP.pages)); } catch {}
}
function restoreLocalRecovery() {
  const raw = localStorage.getItem("noteboard_autosave");
  if (!raw) return showToast("No auto-save found.");
  APP.pages = JSON.parse(raw); APP.currentPage = 0;
  emitBoard("replace_all_pages", { pages: APP.pages, current_page: 0 });
  updatePageCounter(); render(); closePopups(); showToast("Recovered previous session!");
}

/* ============================================================================
   10. PAGE MANAGEMENT, FLIP EFFECTS, ROAMING, SPLIT-SCREEN & LECTURE RECORDER
   ============================================================================ */
function addPage() {
  const np = { id: uid(), title: `Page ${APP.pages.length + 1}`, group: pageNow().group || "Default", bgType: pageNow().bgType, bgValue: pageNow().bgValue, objects: [] };
  APP.pages.splice(APP.currentPage + 1, 0, np);
  APP.currentPage++;
  emitBoard("add_page", { index: APP.currentPage, page: np });
  updatePageCounter(); render();
}
function duplicateCurrentPage() {
  const copy = JSON.parse(JSON.stringify(pageNow()));
  copy.id = uid(); copy.title += " (Copy)";
  APP.pages.splice(APP.currentPage + 1, 0, copy);
  APP.currentPage++;
  emitBoard("add_page", { index: APP.currentPage, page: copy });
  renderPageManager(); updatePageCounter(); render();
}
function prevPage() { if (APP.currentPage > 0) switchPage(APP.currentPage - 1); }
function nextPage() { if (APP.currentPage < APP.pages.length - 1) switchPage(APP.currentPage + 1); }

function switchPage(idx) {
  APP.currentPage = idx; APP.selectedId = null;
  playFlipSound(document.getElementById("flipSoundSel").value);
  emitBoard("switch_page", { pageIndex: idx });
  updatePageCounter(); render();
}

function updatePageCounter() {
  document.getElementById("pageCounter").textContent = `${APP.currentPage + 1}/${APP.pages.length}`;
}

function togglePageManager(force) {
  const el = document.getElementById("pageManager");
  const show = typeof force === "boolean" ? force : el.classList.contains("hidden");
  el.classList.toggle("hidden", !show);
  if (show) renderPageManager();
}
function setPMView(v) { APP.pmView = v; renderPageManager(); }
function addPageGroup() {
  const g = prompt("New Group Name for current page:");
  if (g) { pageNow().group = g; renderPageManager(); }
}
function setFlipEffect() { showToast("Flip animation updated."); }
function setFlipSound(v) { playFlipSound(v); }

function playFlipSound(type) {
  if (!type || type === "none") return;
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ac.createOscillator(), gain = ac.createGain();
    osc.frequency.value = type === "bell" ? 880 : type === "chime" ? 1174 : 420;
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.2);
    osc.connect(gain); gain.connect(ac.destination); osc.start(); osc.stop(ac.currentTime + 0.22);
  } catch {}
}

function renderPageManager() {
  const list = document.getElementById("pmList");
  list.className = `pm-list ${APP.pmView}`;
  list.innerHTML = APP.pages
    .map(
      (p, i) => `
    <div class="pm-card ${i === APP.currentPage ? "active" : ""}" onclick="switchPage(${i}); togglePageManager(false)">
      <div style="font-weight:800;font-size:14px">${i + 1}. ${escapeHtml(p.title || "Page")}</div>
      <div class="muted" style="margin:4px 0">Group: ${escapeHtml(p.group || "Default")} • ${p.objects.length} items</div>
      ${APP.pages.length > 1 ? `<button class="btn-danger" style="padding:3px 8px;font-size:11px" onclick="event.stopPropagation(); deletePage(${i})">Delete</button>` : ""}
    </div>`
    )
    .join("");
}

function deletePage(i) {
  if (APP.pages.length <= 1) return;
  APP.pages.splice(i, 1);
  APP.currentPage = Math.max(0, Math.min(APP.currentPage, APP.pages.length - 1));
  emitBoard("delete_page", { pageIndex: i });
  renderPageManager(); updatePageCounter(); render();
}

// Roaming / Pan & Zoom
function toggleRoamMap(show) { document.getElementById("roamMiniMap").classList.toggle("hidden", !show); }
function setZoom(v) {
  APP.zoom = Number(v) / 100;
  document.getElementById("zoomPct").textContent = `${v}%`;
  document.getElementById("zoomSlider").value = v;
  render();
}
function resetView() { APP.panX = 0; APP.panY = 0; setZoom(100); }

// Split-Screen Dual Board
function toggleSplitScreen() {
  const pane = document.getElementById("splitLeftPane");
  pane.classList.toggle("hidden");
  updateSplitViewer();
}
function splitPrev() { if (APP.splitIdx > 0) { APP.splitIdx--; updateSplitViewer(); } }
function splitNext() { if (APP.splitIdx < APP.splitSlides.length - 1) { APP.splitIdx++; updateSplitViewer(); } }
function updateSplitViewer() {
  const v = document.getElementById("splitViewer");
  if (!APP.splitSlides.length) return;
  v.innerHTML = APP.splitSlides[APP.splitIdx];
  document.getElementById("splitCounter").textContent = `${APP.splitIdx + 1}/${APP.splitSlides.length}`;
}

// Web Desktop Screen-Share Annotate Mode
async function toggleDesktopMode() {
  const vid = document.getElementById("desktopShareVideo");
  if (APP.desktopStream) {
    APP.desktopStream.getTracks().forEach((t) => t.stop());
    APP.desktopStream = null;
    vid.classList.add("hidden");
    render();
    showToast("Returned to Whiteboard Mode");
    return;
  }
  try {
    APP.desktopStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    vid.srcObject = APP.desktopStream;
    vid.classList.remove("hidden");
    APP.desktopStream.getVideoTracks()[0].onended = () => toggleDesktopMode();
    render();
    showToast("Desktop Screen-Annotate Mode Active!");
  } catch { showToast("Screen share cancelled."); }
}

// One-Click Lecture Recorder (Canvas + Microphone -> .webm)
async function toggleLectureRecord() {
  const btn = document.getElementById("btnRecord");
  if (APP.mediaRecorder && APP.mediaRecorder.state === "recording") {
    APP.mediaRecorder.stop();
    btn.classList.remove("recording");
    btn.textContent = "⏺ Rec";
    return;
  }
  try {
    const canvasStream = mainCanvas.captureStream(30);
    let combined = canvasStream;
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
      combined = new MediaStream([...canvasStream.getVideoTracks(), ...mic.getAudioTracks()]);
    } catch {}
    APP.recordedChunks = [];
    APP.mediaRecorder = new MediaRecorder(combined, { mimeType: "video/webm" });
    APP.mediaRecorder.ondataavailable = (e) => e.data.size && APP.recordedChunks.push(e.data);
    APP.mediaRecorder.onstop = () => {
      const blob = new Blob(APP.recordedChunks, { type: "video/webm" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
      a.download = `Lecture_PIN_${APP.pin}.webm`; a.click();
      showToast("Lecture recording downloaded!");
    };
    APP.mediaRecorder.start();
    btn.classList.add("recording");
    btn.textContent = "⏹ Stop";
    showToast("Recording whiteboard + voice...");
  } catch { showToast("Recording not supported on this browser."); }
}

// Keyboard Shortcuts (LOFT 3.1.18)
window.addEventListener("keydown", (e) => {
  if (!APP.pin || ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
  if (e.ctrlKey && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
  else if (e.ctrlKey && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
  else if (e.altKey && e.key.toLowerCase() === "p") setTool("pen");
  else if (e.altKey && e.key.toLowerCase() === "e") setTool("eraser");
  else if (e.altKey && e.key.toLowerCase() === "s") setTool("select");
  else if (e.altKey && e.key.toLowerCase() === "m") setTool("roam");
  else if (e.key === "ArrowLeft") prevPage();
  else if (e.key === "ArrowRight") nextPage();
  else if (e.key === "Delete" && APP.selectedId) objAction("delete");
});

// Utilities
function uid() { return Math.random().toString(36).slice(2, 10); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m])); }
function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(t._tm); t._tm = setTimeout(() => t.classList.add("hidden"), 2800);
}
function startClock() {
  const tick = () => {
    const d = new Date();
    document.getElementById("liveClock").textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  tick(); setInterval(tick, 15000);
}
