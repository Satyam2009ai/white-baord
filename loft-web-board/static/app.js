/* ============================================================================
   NoteBoard Pro v3.7 — TRUE INFINITE CANVAS + Two-Finger Pan & Pinch Zoom
   + Partial Precision Eraser + Visual SVG Tools + Scientific Calculator + Timer
   ============================================================================ */

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
}

const socket = io({ transports: ["websocket", "polling"] });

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
  baseColor: "#ffffff",
  penColor: "#ffffff",
  penOpacity: 1.0,
  penShade: 0,
  eraserMode: "precision",
  eraserSize: 26,
  shapeType: "smart",
  shapeFillColor: "#38bdf8",
  textSubMode: "box",
  textFmt: { bold: false, italic: false },
  subjectMode: "standard",
  appMode: "presenting",
  zoom: 1,
  panX: 0,
  panY: 0,
  selectedId: null,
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
  desktopStream: null,
  spaceDown: false,
  resources: ["⭐", "🔥", "✅", "❌", "💡", "📌", "📐", "🧪", "⚡", "🌍", "🧠", "🏆"],
  myColor: ["#00f0ff", "#f43f5e", "#22c55e", "#f59e0b", "#a855f7"][Math.floor(Math.random() * 5)],
};

const PALETTE = [
  "#ffffff", "#111827", "#ef4444", "#fb7185", "#f97316", "#facc15", "#a3e635",
  "#22c55e", "#14b8a6", "#06b6d4", "#38bdf8", "#3b82f6", "#6366f1", "#a855f7",
  "#ec4899", "#f43f5e", "#d97706", "#854d0e", "#94a3b8", "#00f0ff",
];

const viewportEl = document.getElementById("canvasViewport");
const mainCanvas = document.getElementById("mainCanvas");
const ctx = mainCanvas.getContext("2d");
const overlayCanvas = document.getElementById("overlayCanvas");
const octx = overlayCanvas.getContext("2d");

// Full-Viewport Offscreen Ink Layer (No 1600x900 clipping — TRUE infinite canvas!)
const inkCanvas = document.createElement("canvas");
const inkCtx = inkCanvas.getContext("2d");

let VW = window.innerWidth;
let VH = window.innerHeight;
let DPR = Math.min(window.devicePixelRatio || 1, 2);

function resizeCanvases() {
  const rect = viewportEl.getBoundingClientRect();
  VW = Math.max(1, Math.floor(rect.width || window.innerWidth));
  VH = Math.max(1, Math.floor(rect.height || window.innerHeight));
  DPR = Math.min(window.devicePixelRatio || 1, 2);

  [mainCanvas, overlayCanvas, inkCanvas].forEach((c) => {
    c.width = Math.floor(VW * DPR);
    c.height = Math.floor(VH * DPR);
  });
  if (APP.pin) render();
}
window.addEventListener("resize", resizeCanvases);

// Camera Helpers (World <-> Screen)
function applyCamera(g) {
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.translate(VW / 2 + APP.panX, VH / 2 + APP.panY);
  g.scale(APP.zoom, APP.zoom);
  g.translate(-800, -450);
}
function screenToWorld(sx, sy) {
  return {
    x: (sx - VW / 2 - APP.panX) / APP.zoom + 800,
    y: (sy - VH / 2 - APP.panY) / APP.zoom + 450,
  };
}
function worldToScreen(wx, wy) {
  return {
    x: (wx - 800) * APP.zoom + VW / 2 + APP.panX,
    y: (wy - 450) * APP.zoom + VH / 2 + APP.panY,
  };
}
function getCanvasCoords(e) {
  const rect = mainCanvas.getBoundingClientRect();
  return screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
}
function getViewportCenterWorld() {
  return screenToWorld(VW / 2, VH / 2);
}

/* ============================================================================
   1. LANDING NEURON BG & HIDDEN ADMIN MONITOR
   ============================================================================ */
(function initNeuronBg() {
  const c = document.getElementById("bgNeuronCanvas");
  const g = c.getContext("2d");
  let pts = [];
  function resize() {
    c.width = window.innerWidth; c.height = window.innerHeight;
    pts = Array.from({ length: 48 }, () => ({
      x: Math.random() * c.width, y: Math.random() * c.height,
      vx: (Math.random() - 0.5) * 0.6, vy: (Math.random() - 0.5) * 0.6,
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
          const q = pts[j], d = Math.hypot(p.x - q.x, p.y - q.y);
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

let adminTapCount = 0, adminTapTimer = null;
document.getElementById("hiddenAdminDot").addEventListener("click", () => {
  adminTapCount++;
  clearTimeout(adminTapTimer);
  adminTapTimer = setTimeout(() => (adminTapCount = 0), 900);
  if (adminTapCount >= 3) { adminTapCount = 0; openAdminAccess(); }
});
window.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "a") { e.preventDefault(); openAdminAccess(); }
});
function openAdminAccess() {
  if (APP.adminToken) showAdminDashboard();
  else {
    document.getElementById("adminPassInput").value = "";
    document.getElementById("adminLoginErr").textContent = "";
    document.getElementById("adminLoginModal").classList.remove("hidden");
    document.getElementById("adminPassInput").focus();
  }
}
function closeModal(id) { document.getElementById(id).classList.add("hidden"); }
document.getElementById("btnAdminLoginSubmit").addEventListener("click", submitAdminLogin);
document.getElementById("adminPassInput").addEventListener("keydown", (e) => e.key === "Enter" && submitAdminLogin());

async function submitAdminLogin() {
  const password = document.getElementById("adminPassInput").value;
  const res = await fetch("/api/admin/login", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
  });
  const data = await res.json();
  if (!data.ok) { document.getElementById("adminLoginErr").textContent = data.error || "Access denied"; return; }
  APP.adminToken = data.token;
  closeModal("adminLoginModal");
  socket.emit("admin_subscribe", { token: APP.adminToken });
  renderAdminRooms(data.rooms || []);
  showAdminDashboard();
}
function showAdminDashboard() {
  document.getElementById("adminDashboard").classList.remove("hidden");
  fetch("/api/admin/rooms", { headers: { "X-Admin-Token": APP.adminToken } })
    .then((r) => r.json()).then((d) => d.ok && renderAdminRooms(d.rooms));
}
document.getElementById("btnAdminLogout").addEventListener("click", () => {
  document.getElementById("adminDashboard").classList.add("hidden");
});
socket.on("admin_rooms_update", (data) => APP.adminToken && renderAdminRooms(data.rooms || []));

function renderAdminRooms(rooms) {
  document.getElementById("statRooms").textContent = rooms.length;
  document.getElementById("statDevices").textContent = rooms.reduce((s, r) => s + r.active_users, 0);
  const list = document.getElementById("adminRoomList");
  if (!rooms.length) {
    list.innerHTML = `<div class="empty-state">No active teacher rooms right now.</div>`;
    return;
  }
  list.innerHTML = rooms.map((r) => `
    <div class="admin-room-card" onclick="adminEnterRoom('${r.pin}')">
      <div class="room-left">
        <h4><span class="live-dot"></span> ${escapeHtml(r.teacher_name)}</h4>
        <div class="room-meta">Devices: <b>${r.active_users}</b> (${escapeHtml(r.user_names.join(", ") || "Idle")}) • Pages: <b>${r.current_page}/${r.pages}</b> • Uptime: <b>${r.uptime_min}m</b></div>
      </div>
      <div class="room-right">
        <div class="room-pin-display">${r.pin}</div>
        <button class="btn-primary" onclick="event.stopPropagation(); adminEnterRoom('${r.pin}')">Enter →</button>
      </div>
    </div>`).join("");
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
   2. ROOM CREATION, PIN JOIN & VISUAL UI BUILDERS
   ============================================================================ */
document.getElementById("btnLetsStart").addEventListener("click", () => {
  socket.emit("create_room", { name: document.getElementById("teacherNameInput").value.trim() });
});
document.getElementById("btnJoinPin").addEventListener("click", () => {
  const pin = document.getElementById("joinPinInput").value.trim();
  if (pin.length < 4) { document.getElementById("landingError").textContent = "Enter a valid 4-digit PIN."; return; }
  socket.emit("join_room_pin", { pin, name: document.getElementById("teacherNameInput").value.trim() || "Phone" });
});

window.addEventListener("DOMContentLoaded", () => {
  buildPenSvgGrid();
  buildPalette();
  buildShapeSvgGrids();
  buildResourceDrawer();
  showMenuTab("file");
  showChestTab("bg");
  startClock();
  const urlPin = new URLSearchParams(window.location.search).get("pin");
  if (urlPin) {
    document.getElementById("joinPinInput").value = urlPin;
    socket.emit("join_room_pin", { pin: urlPin, name: "Phone Connected" });
  }
});

socket.on("join_error", (d) => { document.getElementById("landingError").textContent = d.error; showToast(d.error); });
socket.on("room_joined", (data) => {
  APP.pin = data.pin; APP.role = data.role; APP.isAdmin = data.is_admin;
  APP.teacherName = data.teacher_name; APP.locked = data.locked;
  APP.pages = data.pages; APP.currentPage = data.current_page || 0;
  APP.undoStack = []; APP.redoStack = []; APP.selectedId = null;

  document.getElementById("landingScreen").classList.add("hidden");
  document.getElementById("boardApp").classList.remove("hidden");
  document.getElementById("displayPin").textContent = APP.pin;
  document.getElementById("popBigPin").textContent = APP.pin;
  document.getElementById("popTeacherName").textContent = APP.teacherName;
  updateUsersUI(data.users || []);
  updateLockUI();

  document.getElementById("adminRoomBar").classList.toggle("hidden", !APP.isAdmin);
  if (APP.isAdmin) document.getElementById("adminWatchingPin").textContent = APP.pin;

  const qrBox = document.getElementById("qrBox");
  qrBox.innerHTML = "";
  if (window.QRCode) new QRCode(qrBox, { text: `${window.location.origin}/?pin=${APP.pin}`, width: 140, height: 140 });

  resizeCanvases();
  resetView();
  updatePageCounter();
  showToast(`Connected to Infinite Board PIN ${APP.pin}`);
});

socket.on("users_update", (d) => updateUsersUI(d.users || []));
socket.on("toast", (d) => showToast(d.msg));
socket.on("room_closed_by_admin", () => { showToast("Session closed."); exitBoard(); });

function updateUsersUI(users) {
  document.getElementById("userCountBadge").textContent = users.length;
  document.getElementById("connectedUsersList").innerHTML = `<b>Connected (${users.length}):</b> ${users.map(escapeHtml).join(", ")}`;
}
document.getElementById("pinBadge").addEventListener("click", () => togglePinPopover());
function togglePinPopover(force) {
  const el = document.getElementById("pinPopover");
  el.classList.toggle("hidden", typeof force === "boolean" ? !force : undefined);
}
function copyRoomLink() { navigator.clipboard?.writeText(`${window.location.origin}/?pin=${APP.pin}`); showToast("Link copied!"); }
function toggleHostLock() {
  if (APP.role === "guest") return showToast("Host only.");
  APP.locked = !APP.locked; updateLockUI(); emitBoard("toggle_lock", { locked: APP.locked });
}
function updateLockUI() {
  document.getElementById("btnHostLock").textContent = APP.locked ? "🔒 View-Only (Locked)" : "🔓 Everyone Can Draw";
}
function snapPhonePhoto(e) {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const c = getViewportCenterWorld();
    addImageObject(r.result, c.x - 360, c.y - 260, 720, 520);
    togglePinPopover(false); showToast("Photo added!");
  };
  r.readAsDataURL(f); e.target.value = "";
}
function exitBoard() {
  if (APP.isAdmin) return exitToAdminDashboard();
  if (APP.pin) socket.emit("leave_room_pin", { pin: APP.pin });
  APP.pin = null;
  document.getElementById("boardApp").classList.add("hidden");
  document.getElementById("landingScreen").classList.remove("hidden");
}
function toggleLeftCircleMenu() {
  document.getElementById("leftFabDrawer").classList.toggle("hidden");
}

/* ============================================================================
   3. VISUAL SVG BUILDERS (PENS, CIRCULAR COLORS, 28 SHAPES)
   ============================================================================ */
function buildPenSvgGrid() {
  const pens = [
    { id: "marker", tip: "Marker Pen", svg: `<svg viewBox="0 0 36 44" width="26" height="36"><path d="M18 3l6 10H12z" fill="#38bdf8"/><rect x="12" y="13" width="12" height="26" rx="2" fill="#e2e8f0"/><rect x="12" y="18" width="12" height="6" fill="#38bdf8"/></svg>` },
    { id: "brush", tip: "Paint Brush", svg: `<svg viewBox="0 0 36 44" width="26" height="36"><path d="M18 3c5 4 7 9 5 14H13c-2-5 0-10 5-14z" fill="#f97316"/><rect x="13" y="17" width="10" height="5" fill="#94a3b8"/><rect x="15" y="22" width="6" height="18" rx="3" fill="#b45309"/></svg>` },
    { id: "highlighter", tip: "Chisel Highlighter", svg: `<svg viewBox="0 0 36 44" width="26" height="36"><path d="M13 7l10-3v10H13z" fill="#facc15"/><rect x="11" y="14" width="14" height="25" rx="2" fill="#fef08a"/><rect x="11" y="22" width="14" height="8" fill="#eab308"/></svg>` },
    { id: "calligraphy", tip: "Calligraphy Nib", svg: `<svg viewBox="0 0 36 44" width="26" height="36"><path d="M18 2l7 14-4 5h-6l-4-5z" fill="#e2e8f0" stroke="#94a3b8"/><circle cx="18" cy="12" r="1.5" fill="#0f172a"/><rect x="14" y="21" width="8" height="19" rx="3" fill="#6366f1"/></svg>` },
    { id: "laser", tip: "Laser Pointer", svg: `<svg viewBox="0 0 36 44" width="26" height="36"><circle cx="18" cy="7" r="4" fill="#ff2a6d"/><circle cx="18" cy="7" r="7" fill="rgba(255,42,109,0.35)"/><rect x="14" y="15" width="8" height="24" rx="3" fill="#cbd5e1"/><circle cx="18" cy="24" r="2" fill="#ef4444"/></svg>` },
    { id: "stamp", tip: "Star Stamp Pen", svg: `<svg viewBox="0 0 36 44" width="26" height="36"><polygon points="18,3 21,11 29,11 22.5,16 25,24 18,19 11,24 13.5,16 7,11 15,11" fill="#facc15"/><rect x="16" y="22" width="4" height="18" rx="2" fill="#a855f7"/></svg>` },
    { id: "pattern", tip: "Rainbow Neon Brush", svg: `<svg viewBox="0 0 36 44" width="26" height="36"><defs><linearGradient id="rb" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ef4444"/><stop offset="50%" stop-color="#22c55e"/><stop offset="100%" stop-color="#3b82f6"/></linearGradient></defs><path d="M18 3c5 5 6 10 5 15H13c-1-5 0-10 5-15z" fill="url(#rb)"/><rect x="14" y="18" width="8" height="21" rx="3" fill="#e2e8f0"/></svg>` },
  ];
  document.getElementById("penSvgGrid").innerHTML = pens.map((p) =>
    `<button class="pen-svg-btn ${p.id === APP.penStyle ? "active" : ""}" data-pen="${p.id}" onclick="setPenStyle('${p.id}')" title="${p.tip}">${p.svg}</button>`
  ).join("");
}

function buildPalette() {
  const box = document.getElementById("penPalette");
  box.innerHTML = PALETTE.map((c) =>
    `<div class="c-swatch ${c === APP.baseColor ? "active" : ""}" style="background:${c}" onclick="pickColor('${c}', this)" title="${c}"></div>`
  ).join("") + `<label class="custom-wheel-btn" title="Custom Color Picker"><input type="color" value="${APP.baseColor}" oninput="pickColor(this.value)" /></label>`;
  updatePenPreview();

  const fillBox = document.getElementById("shapeFillSwatches");
  fillBox.innerHTML = ["#38bdf8", "#22c55e", "#facc15", "#f97316", "#ec4899", "#a855f7", "#ffffff"].map((c) =>
    `<div class="c-swatch ${c === APP.shapeFillColor ? "active" : ""}" style="background:${c}" onclick="pickFillColor('${c}', this)"></div>`
  ).join("") + `<label class="custom-wheel-btn" title="Custom Fill"><input type="color" value="${APP.shapeFillColor}" oninput="pickFillColor(this.value)" /></label>`;
}

function adjustHexShade(hex, percent) {
  let num = parseInt(hex.replace("#", ""), 16);
  let r = Math.max(0, Math.min(255, (num >> 16) + Math.round(2.55 * percent)));
  let g = Math.max(0, Math.min(255, ((num >> 8) & 0x00ff) + Math.round(2.55 * percent)));
  let b = Math.max(0, Math.min(255, (num & 0x0000ff) + Math.round(2.55 * percent)));
  return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}
function pickColor(c, el) {
  APP.baseColor = c; APP.penColor = adjustHexShade(c, APP.penShade);
  document.querySelectorAll("#penPalette .c-swatch").forEach((s) => s.classList.remove("active"));
  if (el) el.classList.add("active");
  updatePenPreview();
}
function pickFillColor(c, el) {
  APP.shapeFillColor = c; document.getElementById("shapeFillToggle").checked = true;
  document.querySelectorAll("#shapeFillSwatches .c-swatch").forEach((s) => s.classList.remove("active"));
  if (el) el.classList.add("active");
}
function setPenSize(v) { APP.penSize = Number(v); document.getElementById("penSizeLbl").textContent = v; updatePenPreview(); }
function setPenOpacity(v) { APP.penOpacity = Number(v) / 100; document.getElementById("penOpacityLbl").textContent = v; updatePenPreview(); }
function setPenShade(v) {
  APP.penShade = Number(v);
  document.getElementById("penShadeLbl").textContent = v > 0 ? `+${v}` : v;
  APP.penColor = adjustHexShade(APP.baseColor, APP.penShade);
  updatePenPreview();
}
function updatePenPreview() {
  const dot = document.getElementById("penPreviewDot");
  if (!dot) return;
  const sz = Math.max(5, Math.min(26, APP.penSize + 3));
  dot.style.width = `${sz}px`; dot.style.height = `${sz}px`;
  dot.style.background = APP.penColor; dot.style.opacity = APP.penOpacity;
}

function buildShapeSvgGrids() {
  const s2d = [
    ["smart", "Smart Auto-Recognize", `<path d="M5 23L19 9M17 5v4M23 11h-4M13 5l1 2M21 15l2 1" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>`],
    ["rect", "Rectangle", `<rect x="4" y="6" width="20" height="16" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["roundRect", "Rounded Rectangle", `<rect x="4" y="6" width="20" height="16" rx="5" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["circle", "Circle", `<circle cx="14" cy="14" r="9.5" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["ellipse", "Ellipse", `<ellipse cx="14" cy="14" rx="10.5" ry="6.5" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["triangle", "Triangle", `<polygon points="14,4 24,23 4,23" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["rightTri", "Right Triangle", `<polygon points="5,4 5,23 23,23" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["diamond", "Diamond", `<polygon points="14,3 24,14 14,25 4,14" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["pentagon", "Pentagon", `<polygon points="14,3 24,10 20,23 8,23 4,10" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["hexagon", "Hexagon", `<polygon points="9,4 19,4 24,14 19,24 9,24 4,14" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["star", "Star", `<polygon points="14,3 17,10 25,10 19,15 21,23 14,18 7,23 9,15 3,10 11,10" stroke="currentColor" stroke-width="1.8" fill="none"/>`],
    ["parallelogram", "Parallelogram", `<polygon points="9,6 25,6 19,22 3,22" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["trapezoid", "Trapezoid", `<polygon points="9,6 19,6 24,22 4,22" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["plus", "Cross / Plus", `<path d="M11 4h6v7h7v6h-7v7h-6v-7H4v-6h7z" stroke="currentColor" stroke-width="1.8" fill="none"/>`],
    ["heart", "Heart", `<path d="M14 23S4 16 4 10a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 6-10 13-10 13z" stroke="currentColor" stroke-width="1.8" fill="none"/>`],
    ["callout", "Speech Bubble", `<path d="M4 6h20v12H12l-5 4v-4H4z" stroke="currentColor" stroke-width="1.8" fill="none"/>`],
  ];
  const sLine = [
    ["line", "Straight Line", `<line x1="4" y1="22" x2="24" y2="6" stroke="currentColor" stroke-width="2.2"/>`],
    ["dotted", "Dotted Line", `<line x1="4" y1="22" x2="24" y2="6" stroke="currentColor" stroke-width="2.2" stroke-dasharray="2.5 3.5"/>`],
    ["dashed", "Dashed Line", `<line x1="4" y1="22" x2="24" y2="6" stroke="currentColor" stroke-width="2.2" stroke-dasharray="6 3"/>`],
    ["arrow", "Arrow", `<path d="M4 22L23 6M15 6h8v8" stroke="currentColor" stroke-width="2.1" fill="none" stroke-linecap="round"/>`],
    ["dblArrow", "Double Arrow", `<path d="M5 22L23 6M16 6h7v7M12 22H5v-7" stroke="currentColor" stroke-width="2" fill="none"/>`],
    ["wave", "Sine Wave", `<path d="M3 14q3-8 6 0t6 0 6 0 4 0" stroke="currentColor" stroke-width="2.1" fill="none"/>`],
  ];
  const s3d = [
    ["cuboid", "Cuboid", `<rect x="4" y="10" width="14" height="14" stroke="currentColor" stroke-width="1.7" fill="none"/><rect x="10" y="4" width="14" height="14" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M4 10l6-6M18 10l6-6M4 24l6-6M18 24l6-6" stroke="currentColor" stroke-width="1.4"/>`],
    ["cylinder", "Cylinder", `<ellipse cx="14" cy="7" rx="8" ry="3.5" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M6 7v14c0 2 3.5 3.5 8 3.5s8-1.5 8-3.5V7" stroke="currentColor" stroke-width="1.8" fill="none"/>`],
    ["cone", "Cone", `<path d="M14 4L5 21M14 4l9 17" stroke="currentColor" stroke-width="1.8"/><ellipse cx="14" cy="21" rx="9" ry="3.5" stroke="currentColor" stroke-width="1.8" fill="none"/>`],
    ["frustum", "Truncated Cone", `<ellipse cx="14" cy="7" rx="5" ry="2.2" stroke="currentColor" stroke-width="1.6" fill="none"/><ellipse cx="14" cy="21" rx="9" ry="3.2" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M9 7L5 21M19 7l4 14" stroke="currentColor" stroke-width="1.6"/>`],
    ["sphere", "Sphere", `<circle cx="14" cy="14" r="9.5" stroke="currentColor" stroke-width="1.8" fill="none"/><ellipse cx="14" cy="14" rx="9.5" ry="3.5" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3 2" fill="none"/>`],
    ["pyramid", "Pyramid", `<path d="M14 4L4 21h14l6-5zM14 4l4 17" stroke="currentColor" stroke-width="1.7" fill="none"/>`],
  ];
  const renderGrid = (elId, arr) => {
    document.getElementById(elId).innerHTML = arr.map(([id, tip, svg]) =>
      `<button class="icon-card ${id === APP.shapeType ? "active" : ""}" data-sh="${id}" onclick="setShapeType('${id}')" title="${tip}"><svg viewBox="0 0 28 28" width="26" height="26">${svg}</svg></button>`
    ).join("");
  };
  renderGrid("shape2dGrid", s2d);
  renderGrid("shapeLineGrid", sLine);
  renderGrid("shape3dGrid", s3d);
}

/* ============================================================================
   4. REAL-TIME SYNC & TRUE INFINITE RENDERING ENGINE
   ============================================================================ */
function emitBoard(type, payload) {
  if (!APP.pin) return;
  saveLocalRecovery();
  socket.emit("board_event", { pin: APP.pin, type, payload });
}
socket.on("board_event", (data) => {
  const { type, payload } = data;
  if (type === "add_object") APP.pages[payload.pageIndex]?.objects.push(payload.obj);
  else if (type === "update_page_objects" && APP.pages[payload.pageIndex]) APP.pages[payload.pageIndex].objects = payload.objects;
  else if (type === "page_bg" && APP.pages[payload.pageIndex]) { APP.pages[payload.pageIndex].bgType = payload.bgType; APP.pages[payload.pageIndex].bgValue = payload.bgValue; }
  else if (type === "clear_page" && APP.pages[payload.pageIndex]) APP.pages[payload.pageIndex].objects = APP.pages[payload.pageIndex].objects.filter((o) => o.locked);
  else if (type === "add_page") { APP.pages.splice(payload.index, 0, payload.page); APP.currentPage = payload.index; }
  else if (type === "delete_page" && APP.pages.length > 1) { APP.pages.splice(payload.pageIndex, 1); APP.currentPage = Math.max(0, Math.min(APP.currentPage, APP.pages.length - 1)); }
  else if (type === "switch_page") APP.currentPage = payload.pageIndex;
  else if (type === "replace_all_pages") { APP.pages = payload.pages; APP.currentPage = payload.current_page || 0; }
  else if (type === "toggle_lock") { APP.locked = payload.locked; updateLockUI(); }
  updatePageCounter(); render();
});

const remoteCursors = {};
socket.on("cursor_move", (c) => {
  const layer = document.getElementById("cursorsLayer");
  let el = remoteCursors[c.sid];
  if (!el) { el = document.createElement("div"); el.className = "remote-cursor"; layer.appendChild(el); remoteCursors[c.sid] = el; }
  const sp = worldToScreen(c.x, c.y);
  el.style.left = `${sp.x}px`; el.style.top = `${sp.y}px`;
  el.style.background = c.color; el.textContent = c.name;
  clearTimeout(el._t); el._t = setTimeout(() => { el.remove(); delete remoteCursors[c.sid]; }, 3500);
});

const imageCache = {};
function getCachedImg(src) {
  if (!imageCache[src]) {
    const img = new Image(); img.crossOrigin = "anonymous"; img.onload = () => render(); img.src = src; imageCache[src] = img;
  }
  return imageCache[src];
}
function pageNow() { return APP.pages[APP.currentPage] || { bgType: "solid", bgValue: "#1f3d2f", objects: [] }; }

function render(liveErasePts = null) {
  const page = pageNow();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, VW, VH);

  // 1) Infinite background across entire viewport
  if (!APP.desktopStream) drawInfiniteBackground(ctx, page);

  // 2) Draw all world-space objects + precision erasures directly in viewport-sized inkCanvas (ZERO CLIPPING!)
  inkCtx.setTransform(1, 0, 0, 1, 0, 0);
  inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
  applyCamera(inkCtx);

  for (const obj of page.objects) {
    if (obj.kind === "erase") drawErasePath(inkCtx, obj);
    else drawObject(inkCtx, obj);
  }
  if (liveErasePts && liveErasePts.length > 0) {
    drawErasePath(inkCtx, { points: liveErasePts, size: APP.eraserSize / APP.zoom });
  }

  // 3) Composite viewport inkCanvas 1:1 over infinite background
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(inkCanvas, 0, 0);

  // 4) Selection box in world space
  const sel = page.objects.find((o) => o.id === APP.selectedId && o.kind !== "erase");
  if (sel && APP.tool === "select") {
    const b = getBounds(sel);
    applyCamera(ctx);
    ctx.save();
    ctx.strokeStyle = "#00f0ff"; ctx.lineWidth = 2 / APP.zoom; ctx.setLineDash([6 / APP.zoom, 4 / APP.zoom]);
    ctx.strokeRect(b.x - 6 / APP.zoom, b.y - 6 / APP.zoom, b.w + 12 / APP.zoom, b.h + 12 / APP.zoom);
    ctx.setLineDash([]); ctx.fillStyle = "#00f0ff";
    const hs = 12 / APP.zoom;
    ctx.fillRect(b.x + b.w + 1 / APP.zoom, b.y + b.h + 1 / APP.zoom, hs, hs);
    ctx.restore();
    positionSelectBar(b);
  } else {
    document.getElementById("selectBar").classList.add("hidden");
  }
}

function drawErasePath(g, o) {
  const pts = o.points || [];
  if (!pts.length) return;
  g.save();
  g.globalCompositeOperation = "destination-out";
  g.lineCap = "round"; g.lineJoin = "round";
  g.lineWidth = o.size || 26;
  g.strokeStyle = "rgba(0,0,0,1)";
  g.beginPath();
  if (pts.length === 1) {
    g.arc(pts[0].x, pts[0].y, (o.size || 26) / 2, 0, Math.PI * 2);
    g.fill();
  } else {
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.stroke();
  }
  g.restore();
}

function drawInfiniteBackground(g, page) {
  if (page.bgType === "image") {
    // Soft dark canvas around imported PDF/Image slide so you can write in infinite margins too!
    g.fillStyle = "#131c2b";
    g.fillRect(0, 0, VW, VH);
    g.save();
    applyCamera(g);
    const img = getCachedImg(page.bgValue);
    if (img.complete) {
      g.shadowColor = "rgba(0,0,0,0.45)"; g.shadowBlur = 24;
      g.drawImage(img, 0, 0, 1600, 900);
      g.shadowBlur = 0;
    }
    g.restore();
    return;
  }

  if (page.bgType === "solid") {
    const col = page.bgValue === "#86b94c" ? "#1f3d2f" : (page.bgValue || "#1f3d2f");
    g.fillStyle = col;
    g.fillRect(0, 0, VW, VH);
    if (["#1f3d2f", "#16202e", "#1a1c20", "#1e293b"].includes(col)) {
      const grad = g.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.15, VW / 2, VH / 2, Math.max(VW, VH) * 0.75);
      grad.addColorStop(0, "rgba(255,255,255,0.04)");
      grad.addColorStop(1, "rgba(0,0,0,0.28)");
      g.fillStyle = grad; g.fillRect(0, 0, VW, VH);
    }
    return;
  }

  // Infinite World-Space Patterned Backgrounds
  const p = page.bgValue;
  const darkSet = ["darkgrid", "darkdots", "polar"];
  g.fillStyle = darkSet.includes(p) ? "#131c2b" : (p === "lined" ? "#f7f3e6" : "#f8fafc");
  g.fillRect(0, 0, VW, VH);

  const tl = screenToWorld(0, 0);
  const br = screenToWorld(VW, VH);
  const wL = tl.x, wT = tl.y, wR = br.x, wB = br.y;

  g.save();
  applyCamera(g);
  g.strokeStyle = darkSet.includes(p) ? "rgba(56,189,248,0.16)" : "rgba(100,116,139,0.22)";
  g.lineWidth = 1 / APP.zoom;

  if (p === "grid" || p === "darkgrid") {
    const step = APP.zoom < 0.35 ? 160 : APP.zoom < 0.7 ? 80 : 40;
    const sx = Math.floor(wL / step) * step, sy = Math.floor(wT / step) * step;
    g.beginPath();
    for (let x = sx; x <= wR; x += step) { g.moveTo(x, wT); g.lineTo(x, wB); }
    for (let y = sy; y <= wB; y += step) { g.moveTo(wL, y); g.lineTo(wR, y); }
    g.stroke();
  } else if (p === "dots" || p === "darkdots") {
    const step = APP.zoom < 0.4 ? 120 : 40;
    const sx = Math.floor(wL / step) * step, sy = Math.floor(wT / step) * step;
    g.fillStyle = p === "darkdots" ? "rgba(148,163,184,0.38)" : "rgba(71,85,105,0.38)";
    const r = Math.max(1.4, 2 / APP.zoom);
    for (let x = sx; x <= wR; x += step) {
      for (let y = sy; y <= wB; y += step) {
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }
  } else if (p === "lined") {
    const step = 44, sy = Math.floor(wT / step) * step;
    g.beginPath();
    for (let y = sy; y <= wB; y += step) { g.moveTo(wL, y); g.lineTo(wR, y); }
    g.stroke();
    g.strokeStyle = "rgba(239,68,68,0.45)";
    g.beginPath(); g.moveTo(140, wT); g.lineTo(140, wB); g.stroke();
  } else if (p === "english4") {
    const step = 110, sy = Math.floor(wT / step) * step;
    for (let y = sy; y <= wB; y += step) {
      ["#ef4444", "#3b82f6", "#3b82f6", "#ef4444"].forEach((col, i) => {
        g.strokeStyle = col; g.beginPath(); g.moveTo(wL, y + i * 22); g.lineTo(wR, y + i * 22); g.stroke();
      });
    }
  } else if (p === "iso") {
    const step = 50, hSpan = wB - wT;
    const sx = Math.floor((wL - hSpan * 1.732) / step) * step;
    const ex = wR + hSpan * 1.732;
    g.strokeStyle = "rgba(99,102,241,0.18)";
    g.beginPath();
    for (let x = sx; x <= ex; x += step) {
      g.moveTo(x, wT); g.lineTo(x + hSpan * 1.732, wB);
      g.moveTo(x, wT); g.lineTo(x - hSpan * 1.732, wB);
    }
    const sy = Math.floor(wT / 43.3) * 43.3;
    for (let y = sy; y <= wB; y += 43.3) { g.moveTo(wL, y); g.lineTo(wR, y); }
    g.stroke();
  } else if (p === "stave") {
    const step = 140, sy = Math.floor(wT / step) * step;
    g.strokeStyle = "#334155";
    g.beginPath();
    for (let y = sy; y <= wB; y += step)
      for (let i = 0; i < 5; i++) { g.moveTo(wL, y + i * 16); g.lineTo(wR, y + i * 16); }
    g.stroke();
  } else if (p === "polar") {
    for (let r = 60; r <= 1200; r += 60) { g.beginPath(); g.arc(800, 450, r, 0, Math.PI * 2); g.stroke(); }
    for (let a = 0; a < 360; a += 30) {
      const rad = (a * Math.PI) / 180;
      g.beginPath(); g.moveTo(800, 450); g.lineTo(800 + Math.cos(rad) * 1200, 450 + Math.sin(rad) * 1200); g.stroke();
    }
  } else if (p === "chess") {
    const s = 90, ox = 440, oy = 90;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      g.fillStyle = (r + c) % 2 === 0 ? "#f3e5ab" : "#8b5a2b";
      g.fillRect(ox + c * s, oy + r * s, s, s);
    }
  } else if (p === "pitch") {
    g.fillStyle = "#166534"; g.fillRect(0, 0, 1600, 900);
    g.strokeStyle = "rgba(255,255,255,0.85)"; g.lineWidth = 4;
    g.strokeRect(80, 60, 1440, 780);
    g.beginPath(); g.moveTo(800, 60); g.lineTo(800, 840); g.stroke();
    g.beginPath(); g.arc(800, 450, 110, 0, Math.PI * 2); g.stroke();
  }
  g.restore();
}

function drawObject(g, o) {
  g.save();
  if (o.mirrorX || o.flipY) {
    const b = getBounds(o), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    g.translate(cx, cy); g.scale(o.mirrorX ? -1 : 1, o.flipY ? -1 : 1); g.translate(-cx, -cy);
  }
  if (o.kind === "stroke") drawStroke(g, o);
  else if (o.kind === "shape") drawShape(g, o);
  else if (o.kind === "text") {
    g.globalAlpha = o.opacity ?? 1;
    g.font = `${o.italic ? "italic " : ""}${o.bold ? "bold " : ""}${o.size || 36}px ${o.font || "Arial"}`;
    if (o.banner) {
      const m = g.measureText(o.text);
      g.fillStyle = "#2563eb";
      g.fillRect(o.x - 16, o.y - (o.size || 36), m.width + 32, (o.size || 36) + 20);
      g.fillStyle = "#ffffff";
    } else g.fillStyle = o.color || "#ffffff";
    String(o.text || "").split("\n").forEach((ln, idx) => g.fillText(ln, o.x, o.y + idx * ((o.size || 36) * 1.25)));
  } else if (o.kind === "image") {
    const img = getCachedImg(o.src);
    if (img.complete) g.drawImage(img, o.x, o.y, o.w, o.h);
  }
  g.restore();
}

function drawStroke(g, o) {
  const pts = o.points || [];
  if (!pts.length) return;
  if (o.penStyle === "stamp") {
    g.font = `${Math.max(20, o.size * 5)}px Arial`;
    g.globalAlpha = o.opacity ?? 1;
    pts.forEach((p, i) => i % 4 === 0 && g.fillText("⭐", p.x - 12, p.y + 12));
    return;
  }
  g.lineCap = "round"; g.lineJoin = "round";
  const baseAlpha = o.opacity ?? 1;
  g.globalAlpha = o.penStyle === "highlighter" ? Math.min(0.42, baseAlpha * 0.45) : baseAlpha;

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
    if (o.penStyle === "pattern") {
      g.strokeStyle = `hsl(${(i * 10) % 360}, 95%, 58%)`; g.lineWidth = o.size + 2;
    } else if (o.penStyle === "calligraphy") {
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      g.strokeStyle = o.color; g.lineWidth = Math.max(1.5, o.size * 1.9 - dist * 0.14);
    } else if (o.penStyle === "highlighter") {
      g.strokeStyle = o.color; g.lineWidth = Math.max(18, o.size * 3.5);
    } else if (o.penStyle === "brush") {
      g.strokeStyle = o.color; g.shadowColor = o.color; g.shadowBlur = 7; g.lineWidth = o.size * 1.65;
    } else {
      g.strokeStyle = o.color; g.lineWidth = o.size;
    }
    g.stroke();
  }
}

function drawPoly(g, cx, cy, rx, ry, sides, startAng = -Math.PI / 2) {
  for (let i = 0; i < sides; i++) {
    const a = startAng + (i * 2 * Math.PI) / sides;
    const px = cx + Math.cos(a) * rx, py = cy + Math.sin(a) * ry;
    i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
  }
  g.closePath();
}

function drawShape(g, o) {
  const { x, y, w, h, shapeType, color, size, fill } = o;
  g.globalAlpha = o.opacity ?? 1;
  g.strokeStyle = color || "#ffffff";
  g.lineWidth = size || 3;
  g.fillStyle = fill || "transparent";
  const cx = x + w / 2, cy = y + h / 2, aw = Math.abs(w), ah = Math.abs(h);

  g.beginPath();
  if (shapeType === "rect") { if (fill) g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); }
  else if (shapeType === "roundRect") {
    g.roundRect ? g.roundRect(x, y, w, h, Math.min(aw, ah) * 0.18) : g.rect(x, y, w, h);
    if (fill) g.fill(); g.stroke();
  } else if (shapeType === "circle") {
    const r = Math.max(2, Math.min(aw, ah) / 2);
    g.arc(cx, cy, r, 0, Math.PI * 2); if (fill) g.fill(); g.stroke();
    if (o.extra === "center" || o.extra === "radius") { g.fillStyle = "#ef4444"; g.beginPath(); g.arc(cx, cy, 4, 0, Math.PI * 2); g.fill(); }
    if (o.extra === "radius") { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + r, cy); g.stroke(); }
  } else if (shapeType === "ellipse") {
    g.ellipse(cx, cy, Math.max(2, aw / 2), Math.max(2, ah / 2), 0, 0, Math.PI * 2); if (fill) g.fill(); g.stroke();
  } else if (shapeType === "triangle") {
    g.moveTo(cx, y); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath(); if (fill) g.fill(); g.stroke();
  } else if (shapeType === "rightTri") {
    g.moveTo(x, y); g.lineTo(x, y + h); g.lineTo(x + w, y + h); g.closePath(); if (fill) g.fill(); g.stroke();
  } else if (shapeType === "diamond") {
    g.moveTo(cx, y); g.lineTo(x + w, cy); g.lineTo(cx, y + h); g.lineTo(x, cy); g.closePath(); if (fill) g.fill(); g.stroke();
  } else if (shapeType === "pentagon") { drawPoly(g, cx, cy, aw / 2, ah / 2, 5); if (fill) g.fill(); g.stroke(); }
  else if (shapeType === "hexagon") { drawPoly(g, cx, cy, aw / 2, ah / 2, 6, 0); if (fill) g.fill(); g.stroke(); }
  else if (shapeType === "star") {
    for (let i = 0; i < 10; i++) {
      const rX = i % 2 === 0 ? aw / 2 : aw / 5, rY = i % 2 === 0 ? ah / 2 : ah / 5;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      i === 0 ? g.moveTo(cx + Math.cos(a) * rX, cy + Math.sin(a) * rY) : g.lineTo(cx + Math.cos(a) * rX, cy + Math.sin(a) * rY);
    }
    g.closePath(); if (fill) g.fill(); g.stroke();
  } else if (shapeType === "parallelogram") {
    const off = w * 0.22;
    g.moveTo(x + off, y); g.lineTo(x + w, y); g.lineTo(x + w - off, y + h); g.lineTo(x, y + h); g.closePath(); if (fill) g.fill(); g.stroke();
  } else if (shapeType === "trapezoid") {
    const off = w * 0.2;
    g.moveTo(x + off, y); g.lineTo(x + w - off, y); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath(); if (fill) g.fill(); g.stroke();
  } else if (shapeType === "plus") {
    const tX = w / 3, tY = h / 3;
    g.moveTo(x + tX, y); g.lineTo(x + 2 * tX, y); g.lineTo(x + 2 * tX, y + tY); g.lineTo(x + w, y + tY);
    g.lineTo(x + w, y + 2 * tY); g.lineTo(x + 2 * tX, y + 2 * tY); g.lineTo(x + 2 * tX, y + h); g.lineTo(x + tX, y + h);
    g.lineTo(x + tX, y + 2 * tY); g.lineTo(x, y + 2 * tY); g.lineTo(x, y + tY); g.lineTo(x + tX, y + tY); g.closePath();
    if (fill) g.fill(); g.stroke();
  } else if (shapeType === "heart") {
    g.moveTo(cx, y + h * 0.3);
    g.bezierCurveTo(cx, y, x, y, x, y + h * 0.35);
    g.bezierCurveTo(x, y + h * 0.7, cx, y + h * 0.9, cx, y + h);
    g.bezierCurveTo(cx, y + h * 0.9, x + w, y + h * 0.7, x + w, y + h * 0.35);
    g.bezierCurveTo(x + w, y, cx, y, cx, y + h * 0.3);
    if (fill) g.fill(); g.stroke();
  } else if (shapeType === "callout") {
    g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y + h * 0.78); g.lineTo(x + w * 0.4, y + h * 0.78);
    g.lineTo(x + w * 0.2, y + h); g.lineTo(x + w * 0.2, y + h * 0.78); g.lineTo(x, y + h * 0.78); g.closePath();
    if (fill) g.fill(); g.stroke();
  } else if (shapeType === "line" || shapeType === "dotted" || shapeType === "dashed") {
    if (shapeType === "dotted") g.setLineDash([4, 7]);
    if (shapeType === "dashed") g.setLineDash([14, 8]);
    g.moveTo(x, y); g.lineTo(x + w, y + h); g.stroke();
  } else if (shapeType === "arrow" || shapeType === "dblArrow") {
    const x2 = x + w, y2 = y + h, ang = Math.atan2(y2 - y, x2 - x);
    g.moveTo(x, y); g.lineTo(x2, y2);
    g.lineTo(x2 - 18 * Math.cos(ang - 0.45), y2 - 18 * Math.sin(ang - 0.45));
    g.moveTo(x2, y2); g.lineTo(x2 - 18 * Math.cos(ang + 0.45), y2 - 18 * Math.sin(ang + 0.45));
    if (shapeType === "dblArrow") {
      g.moveTo(x, y); g.lineTo(x + 18 * Math.cos(ang - 0.45), y + 18 * Math.sin(ang - 0.45));
      g.moveTo(x, y); g.lineTo(x + 18 * Math.cos(ang + 0.45), y + 18 * Math.sin(ang + 0.45));
    }
    g.stroke();
  } else if (shapeType === "wave") {
    for (let i = 0; i <= 40; i++) {
      const px = x + (w * i) / 40, py = y + h / 2 + Math.sin(i * 0.9) * (ah / 3 || 16);
      i === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.stroke();
  } else if (shapeType === "cuboid") {
    const d = Math.min(aw, ah) * 0.28;
    g.strokeRect(x, y + d, w - d, h - d); g.strokeRect(x + d, y, w - d, h - d);
    [[x, y + d, x + d, y], [x + w - d, y + d, x + w, y], [x, y + h, x + d, y + h - d], [x + w - d, y + h, x + w, y + h - d]].forEach(([a, b, c, e]) => {
      g.beginPath(); g.moveTo(a, b); g.lineTo(c, e); g.stroke();
    });
  } else if (shapeType === "cylinder") {
    const rx = aw / 2, ry = Math.max(8, ah * 0.14);
    g.ellipse(cx, y + ry, rx, ry, 0, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(x, y + ry); g.lineTo(x, y + h - ry); g.moveTo(x + w, y + ry); g.lineTo(x + w, y + h - ry); g.stroke();
    g.beginPath(); g.ellipse(cx, y + h - ry, rx, ry, 0, 0, Math.PI); g.stroke();
    g.save(); g.setLineDash([5, 5]); g.beginPath(); g.ellipse(cx, y + h - ry, rx, ry, 0, Math.PI, Math.PI * 2); g.stroke(); g.restore();
  } else if (shapeType === "cone") {
    const rx = aw / 2, ry = Math.max(8, ah * 0.14);
    g.moveTo(cx, y); g.lineTo(x, y + h - ry); g.moveTo(cx, y); g.lineTo(x + w, y + h - ry); g.stroke();
    g.beginPath(); g.ellipse(cx, y + h - ry, rx, ry, 0, 0, Math.PI * 2); g.stroke();
  } else if (shapeType === "frustum") {
    const rx1 = aw * 0.28, rx2 = aw / 2, ry = Math.max(7, ah * 0.12);
    g.ellipse(cx, y + ry, rx1, ry, 0, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(cx - rx1, y + ry); g.lineTo(cx - rx2, y + h - ry);
    g.moveTo(cx + rx1, y + ry); g.lineTo(cx + rx2, y + h - ry); g.stroke();
    g.beginPath(); g.ellipse(cx, y + h - ry, rx2, ry, 0, 0, Math.PI * 2); g.stroke();
  } else if (shapeType === "sphere") {
    const r = Math.max(4, Math.min(aw, ah) / 2);
    g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    g.save(); g.setLineDash([5, 5]); g.beginPath(); g.ellipse(cx, cy, r, r * 0.35, 0, 0, Math.PI * 2); g.stroke(); g.restore();
  } else if (shapeType === "pyramid") {
    g.moveTo(cx, y); g.lineTo(x, y + h); g.lineTo(x + w * 0.7, y + h); g.lineTo(x + w, y + h * 0.75); g.closePath();
    g.moveTo(cx, y); g.lineTo(x + w * 0.7, y + h); g.stroke();
  }

  if (o.extra === "incircle" && (shapeType === "rect" || shapeType === "triangle")) {
    const r = Math.min(aw, ah) * (shapeType === "rect" ? 0.5 : 0.28);
    g.beginPath(); g.arc(cx, y + h * (shapeType === "rect" ? 0.5 : 0.68), Math.max(4, r), 0, Math.PI * 2); g.stroke();
  } else if (o.extra === "circumcircle") {
    g.beginPath(); g.arc(cx, cy, Math.hypot(w, h) / 2, 0, Math.PI * 2); g.stroke();
  }
}

/* ============================================================================
   5. MULTI-TOUCH TWO-FINGER DRAG & PINCH ZOOM + MOUSE WHEEL ZOOM + DRAWING
   ============================================================================ */
const activePointers = new Map(); // pointerId -> { x, y }
let pinchState = null;
let gestureLock = false; // prevents stray stroke when lifting one finger after 2-finger pan/zoom

function startTwoFingerGesture() {
  // Cancel any in-progress 1-finger stroke cleanly so 2-finger pan leaves zero marks
  APP.drawing = false;
  APP.currentPoints = [];
  APP.dragState = null;
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  const pts = Array.from(activePointers.values());
  const rect = mainCanvas.getBoundingClientRect();
  const x1 = pts[0].x - rect.left, y1 = pts[0].y - rect.top;
  const x2 = pts[1].x - rect.left, y2 = pts[1].y - rect.top;
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const dist = Math.max(10, Math.hypot(x2 - x1, y2 - y1));
  const wMid = screenToWorld(mx, my);

  pinchState = { dist, zoom: APP.zoom, worldX: wMid.x, worldY: wMid.y };
  gestureLock = true;
  render();
}

function updateTwoFingerGesture() {
  if (!pinchState || activePointers.size < 2) return;
  const pts = Array.from(activePointers.values());
  const rect = mainCanvas.getBoundingClientRect();
  const x1 = pts[0].x - rect.left, y1 = pts[0].y - rect.top;
  const x2 = pts[1].x - rect.left, y2 = pts[1].y - rect.top;
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const dist = Math.max(10, Math.hypot(x2 - x1, y2 - y1));

  const newZoom = Math.max(0.15, Math.min(5.0, pinchState.zoom * (dist / pinchState.dist)));
  APP.zoom = newZoom;
  // Keep exact world point anchored under the moving midpoint (simultaneous pan + zoom!)
  APP.panX = mx - VW / 2 - (pinchState.worldX - 800) * newZoom;
  APP.panY = my - VH / 2 - (pinchState.worldY - 450) * newZoom;
  syncZoomUI();
  render();
}

mainCanvas.addEventListener("pointerdown", (e) => {
  closePopups(); togglePinPopover(false);
  mainCanvas.setPointerCapture?.(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (activePointers.size === 2) {
    startTwoFingerGesture();
    return;
  }
  if (activePointers.size >= 3) {
    pinchState = null;
    APP.tool = "eraser"; APP.eraserMode = "precision";
    return;
  }
  if (gestureLock) return;

  // Middle click OR Space+Drag OR Roam tool -> Infinite Pan
  if (e.button === 1 || APP.spaceDown || APP.tool === "roam") {
    APP.dragState = { mode: "pan", sx: e.clientX, sy: e.clientY, px: APP.panX, py: APP.panY };
    return;
  }

  const pt = getCanvasCoords(e);
  if (APP.tool === "select") {
    const page = pageNow();
    if (APP.selectedId) {
      const sel = page.objects.find((o) => o.id === APP.selectedId);
      if (sel && !sel.locked) {
        const b = getBounds(sel);
        if (Math.hypot(pt.x - (b.x + b.w + 6 / APP.zoom), pt.y - (b.y + b.h + 6 / APP.zoom)) < 24 / APP.zoom) {
          pushUndo();
          APP.dragState = { mode: "resize", obj: sel, ox: pt.x, oy: pt.y, orig: JSON.parse(JSON.stringify(sel)) };
          return;
        }
      }
    }
    let hit = null;
    for (let i = page.objects.length - 1; i >= 0; i--) {
      const o = page.objects[i]; if (o.kind === "erase") continue;
      const b = getBounds(o);
      const pad = 12 / APP.zoom;
      if (pt.x >= b.x - pad && pt.x <= b.x + b.w + pad && pt.y >= b.y - pad && pt.y <= b.y + b.h + pad) { hit = o; break; }
    }
    APP.selectedId = hit ? hit.id : null;
    if (hit && hit.hyperlink && e.detail === 2) window.open(hit.hyperlink, "_blank");
    else if (hit && !hit.locked) { pushUndo(); APP.dragState = { mode: "move", obj: hit, sx: pt.x, sy: pt.y }; }
    render(); return;
  }

  if (APP.tool === "text") {
    if (APP.textSubMode === "handwrite") { APP.drawing = true; APP.currentPoints = [pt]; return; }
    const val = prompt(APP.textSubMode === "banner" ? "Banner Title:" : "Enter Text:");
    if (val) {
      pushUndo();
      const obj = {
        id: uid(), kind: "text", x: pt.x, y: pt.y, text: val,
        font: document.getElementById("textFontSel").value,
        size: Number(document.getElementById("textSizeInput").value) || 36,
        color: APP.penColor, opacity: APP.penOpacity,
        bold: APP.textFmt.bold, italic: APP.textFmt.italic, banner: APP.textSubMode === "banner",
      };
      pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
    }
    return;
  }

  if (APP.tool === "pen" || APP.tool === "eraser" || APP.tool === "shape") {
    APP.drawing = true;
    APP.currentPoints = [pt];
    if (APP.tool === "eraser" && APP.eraserMode === "precision") render(APP.currentPoints);
    else if (APP.tool === "eraser" && APP.eraserMode === "object") eraseWholeObjectAt(pt);
  }
});

let lastCursorEmit = 0;
mainCanvas.addEventListener("pointermove", (e) => {
  if (activePointers.has(e.pointerId)) {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  if (activePointers.size === 2 && pinchState) {
    updateTwoFingerGesture();
    return;
  }
  if (gestureLock) return;

  const pt = getCanvasCoords(e);
  if (Date.now() - lastCursorEmit > 45 && APP.pin) {
    lastCursorEmit = Date.now();
    socket.emit("cursor_move", { x: pt.x, y: pt.y, color: APP.myColor });
  }

  if (APP.tool === "eraser" && APP.eraserMode === "precision") {
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    applyCamera(octx);
    octx.strokeStyle = "#ffffff"; octx.lineWidth = 2 / APP.zoom; octx.setLineDash([4 / APP.zoom, 3 / APP.zoom]);
    octx.beginPath(); octx.arc(pt.x, pt.y, (APP.eraserSize / APP.zoom) / 2, 0, Math.PI * 2); octx.stroke();
  }

  if (APP.dragState) {
    if (APP.dragState.mode === "pan") {
      APP.panX = APP.dragState.px + (e.clientX - APP.dragState.sx);
      APP.panY = APP.dragState.py + (e.clientY - APP.dragState.sy);
      render();
    } else if (APP.dragState.mode === "move") {
      shiftObject(APP.dragState.obj, pt.x - APP.dragState.sx, pt.y - APP.dragState.sy);
      APP.dragState.sx = pt.x; APP.dragState.sy = pt.y;
      render();
    } else if (APP.dragState.mode === "resize") {
      const o = APP.dragState.obj;
      if (o.kind === "shape" || o.kind === "image") {
        o.w = Math.max(20, APP.dragState.orig.w + (pt.x - APP.dragState.ox));
        o.h = Math.max(20, APP.dragState.orig.h + (pt.y - APP.dragState.oy));
      } else if (o.kind === "text") {
        o.size = Math.max(14, (APP.dragState.orig.size || 36) + (pt.y - APP.dragState.oy) * 0.4);
      }
      render();
    }
    return;
  }

  if (!APP.drawing) return;
  APP.currentPoints.push(pt);

  if (APP.tool === "eraser" && APP.eraserMode === "precision") {
    render(APP.currentPoints);
    return;
  }
  if (APP.tool === "eraser" && APP.eraserMode === "object") {
    eraseWholeObjectAt(pt);
    return;
  }

  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  applyCamera(octx);

  if (APP.tool === "pen" || (APP.tool === "text" && APP.textSubMode === "handwrite")) {
    drawStroke(octx, {
      penStyle: APP.penStyle === "laser" ? "marker" : APP.penStyle,
      color: APP.penStyle === "laser" ? "#ff2a6d" : APP.penColor,
      opacity: APP.penOpacity, size: APP.penSize, points: APP.currentPoints,
    });
  } else if (APP.tool === "shape") {
    if (APP.shapeType === "smart") {
      drawStroke(octx, { penStyle: "marker", color: APP.penColor, opacity: APP.penOpacity, size: APP.penSize, points: APP.currentPoints });
    } else {
      const s = APP.currentPoints[0];
      drawShape(octx, {
        shapeType: APP.shapeType, x: s.x, y: s.y, w: pt.x - s.x, h: pt.y - s.y,
        color: APP.penColor, opacity: APP.penOpacity, size: APP.penSize,
        fill: document.getElementById("shapeFillToggle").checked ? APP.shapeFillColor : "",
      });
    }
  } else if (APP.tool === "eraser" && APP.eraserMode === "area") {
    const s = APP.currentPoints[0];
    octx.strokeStyle = "#ef4444"; octx.lineWidth = 2 / APP.zoom; octx.setLineDash([6 / APP.zoom, 4 / APP.zoom]);
    octx.strokeRect(s.x, s.y, pt.x - s.x, pt.y - s.y);
  }
});

function handlePointerEnd(e) {
  activePointers.delete(e.pointerId);
  if (activePointers.size < 2) pinchState = null;
  if (activePointers.size === 0) gestureLock = false;

  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  if (APP.dragState) {
    if (APP.dragState.mode !== "pan") emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: pageNow().objects });
    APP.dragState = null; return;
  }
  if (!APP.drawing) return;
  APP.drawing = false;
  const pts = APP.currentPoints;
  APP.currentPoints = [];

  if (APP.tool === "eraser" && APP.eraserMode === "precision" && pts.length >= 1) {
    pushUndo();
    const obj = { id: uid(), kind: "erase", size: APP.eraserSize / APP.zoom, points: pts };
    pageNow().objects.push(obj);
    emitBoard("add_object", { pageIndex: APP.currentPage, obj });
    render();
    return;
  }

  if (pts.length < 2) return;

  if (APP.tool === "pen") {
    if (APP.penStyle === "laser") { APP.laserStrokes.push({ points: pts, alpha: 1 }); return; }
    pushUndo();
    const obj = { id: uid(), kind: "stroke", penStyle: APP.penStyle, color: APP.penColor, opacity: APP.penOpacity, size: APP.penSize, points: pts };
    pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
  } else if (APP.tool === "shape") {
    pushUndo();
    const fill = document.getElementById("shapeFillToggle").checked ? APP.shapeFillColor : "";
    let obj = APP.shapeType === "smart" ? recognizeSmartShape(pts, fill) : {
      id: uid(), kind: "shape", shapeType: APP.shapeType,
      x: pts[0].x, y: pts[0].y, w: pts[pts.length - 1].x - pts[0].x, h: pts[pts.length - 1].y - pts[0].y,
      color: APP.penColor, opacity: APP.penOpacity, size: APP.penSize, fill,
    };
    pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
  } else if (APP.tool === "eraser" && APP.eraserMode === "area") {
    const s = pts[0], f = pts[pts.length - 1];
    const rx = Math.min(s.x, f.x), ry = Math.min(s.y, f.y), rw = Math.abs(f.x - s.x), rh = Math.abs(f.y - s.y);
    pushUndo();
    const page = pageNow();
    page.objects = page.objects.filter((o) => {
      if (o.locked || o.kind === "erase") return true;
      const b = getBounds(o);
      return !(b.x < rx + rw && b.x + b.w > rx && b.y < ry + rh && b.y + b.h > ry);
    });
    emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: page.objects }); render();
  } else if (APP.tool === "text" && APP.textSubMode === "handwrite") {
    const recognized = prompt("Handwriting Recognized — Confirm text:", "");
    if (recognized) {
      pushUndo();
      const obj = { id: uid(), kind: "text", x: pts[0].x, y: pts[0].y, text: recognized, size: 42, color: APP.penColor, opacity: APP.penOpacity, font: "Arial" };
      pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
    }
  }
}
window.addEventListener("pointerup", handlePointerEnd);
window.addEventListener("pointercancel", handlePointerEnd);

// Mouse Wheel & Laptop Trackpad Zoom / Pan
mainCanvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const rect = mainCanvas.getBoundingClientRect();
  const sx = e.clientX - rect.left, sy = e.clientY - rect.top;

  // Laptop trackpad 2-finger scroll (non-ctrl, horizontal or smooth delta) -> Pan when Shift or horizontal; Zoom on Pinch(ctrlKey) or Mouse Wheel
  if (!e.ctrlKey && Math.abs(e.deltaX) > 0) {
    APP.panX -= e.deltaX;
    APP.panY -= e.deltaY;
    render();
    return;
  }

  // Zoom anchored smoothly at cursor position
  const before = screenToWorld(sx, sy);
  const factor = e.deltaY < 0 ? 1.12 : 0.89;
  const newZoom = Math.max(0.15, Math.min(5.0, APP.zoom * factor));
  APP.zoom = newZoom;
  APP.panX = sx - VW / 2 - (before.x - 800) * newZoom;
  APP.panY = sy - VH / 2 - (before.y - 450) * newZoom;
  syncZoomUI();
  render();
}, { passive: false });

// Zoom Pill Controls
function syncZoomUI() {
  const pct = Math.round(APP.zoom * 100);
  document.getElementById("zoomPct").textContent = `${pct}%`;
  document.getElementById("zoomQuickLbl").textContent = `${pct}%`;
  document.getElementById("zoomSlider").value = Math.max(15, Math.min(500, pct));
}
function setZoom(v) {
  const newZoom = Math.max(0.15, Math.min(5.0, Number(v) / 100));
  const center = getViewportCenterWorld();
  APP.zoom = newZoom;
  APP.panX = -(center.x - 800) * newZoom;
  APP.panY = -(center.y - 450) * newZoom;
  syncZoomUI();
  render();
}
function zoomStep(delta) {
  setZoom(Math.round((APP.zoom + delta) * 100));
}
function resetView() {
  APP.panX = 0; APP.panY = 0; APP.zoom = 1;
  syncZoomUI();
  render();
}

// Laser Fade
setInterval(() => {
  if (!APP.laserStrokes.length) return;
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  applyCamera(octx);
  APP.laserStrokes = APP.laserStrokes.filter((l) => {
    l.alpha -= 0.06; if (l.alpha <= 0) return false;
    octx.save(); octx.globalAlpha = l.alpha; octx.strokeStyle = "#ff2a6d"; octx.shadowColor = "#ff2a6d"; octx.shadowBlur = 14; octx.lineWidth = 6;
    octx.beginPath(); l.points.forEach((p, i) => (i === 0 ? octx.moveTo(p.x, p.y) : octx.lineTo(p.x, p.y))); octx.stroke(); octx.restore();
    return true;
  });
}, 40);

function recognizeSmartShape(pts, fill) {
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, pathLen = 0;
  for (let i = 0; i < pts.length; i++) {
    minX = Math.min(minX, pts[i].x); minY = Math.min(minY, pts[i].y);
    maxX = Math.max(maxX, pts[i].x); maxY = Math.max(maxY, pts[i].y);
    if (i > 0) pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  const s = pts[0], f = pts[pts.length - 1], w = maxX - minX, h = maxY - minY;
  if (Math.hypot(f.x - s.x, f.y - s.y) > pathLen * 0.82) {
    return { id: uid(), kind: "shape", shapeType: "line", x: s.x, y: s.y, w: f.x - s.x, h: f.y - s.y, color: APP.penColor, opacity: APP.penOpacity, size: APP.penSize };
  }
  const cx = minX + w / 2, cy = minY + h / 2;
  const avgR = pts.reduce((a, p) => a + Math.hypot(p.x - cx, p.y - cy), 0) / pts.length;
  const variance = pts.reduce((a, p) => a + Math.abs(Math.hypot(p.x - cx, p.y - cy) - avgR), 0) / pts.length;
  if (variance / (avgR || 1) < 0.17) {
    return { id: uid(), kind: "shape", shapeType: Math.abs(w - h) < Math.max(w, h) * 0.25 ? "circle" : "ellipse", x: minX, y: minY, w, h, color: APP.penColor, opacity: APP.penOpacity, size: APP.penSize, fill };
  }
  const corners = pts.filter((p) => (Math.abs(p.x - minX) < w * 0.15 || Math.abs(p.x - maxX) < w * 0.15) && (Math.abs(p.y - minY) < h * 0.15 || Math.abs(p.y - maxY) < h * 0.15));
  return { id: uid(), kind: "shape", shapeType: corners.length < pts.length * 0.18 ? "triangle" : "rect", x: minX, y: minY, w, h, color: APP.penColor, opacity: APP.penOpacity, size: APP.penSize, fill };
}

function eraseWholeObjectAt(pt) {
  const page = pageNow();
  const before = page.objects.length;
  page.objects = page.objects.filter((o) => {
    if (o.locked || o.kind === "erase") return true;
    if (o.kind === "stroke") return !o.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 18 / APP.zoom);
    const b = getBounds(o);
    return !(pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h);
  });
  if (page.objects.length !== before) {
    emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: page.objects }); render();
  }
}

/* ============================================================================
   6. OBJECT CONTROLS, UNDO/REDO & TOOLBAR ACTIONS
   ============================================================================ */
function getBounds(o) {
  if (o.kind === "stroke" || o.kind === "erase") {
    let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
    (o.points || []).forEach((p) => { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); });
    return { x: x1, y: y1, w: Math.max(10, x2 - x1), h: Math.max(10, y2 - y1) };
  }
  if (o.kind === "text") {
    const lines = String(o.text || "").split("\n"), sz = o.size || 36;
    return { x: o.x, y: o.y - sz, w: Math.max(...lines.map((l) => l.length), 1) * sz * 0.6, h: lines.length * sz * 1.25 };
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
  const sp = worldToScreen(b.x, b.y);
  bar.style.left = `${Math.min(VW - 360, Math.max(10, sp.x))}px`;
  bar.style.top = `${Math.max(60, sp.y - 46)}px`;
}

function objAction(act) {
  const page = pageNow(), idx = page.objects.findIndex((o) => o.id === APP.selectedId);
  if (idx < 0) return;
  const o = page.objects[idx]; pushUndo();
  if (act === "delete") { if (o.locked) return showToast("Unlock first."); page.objects.splice(idx, 1); APP.selectedId = null; }
  else if (act === "clone") { const cp = JSON.parse(JSON.stringify(o)); cp.id = uid(); shiftObject(cp, 30, 30); page.objects.push(cp); APP.selectedId = cp.id; }
  else if (act === "front") page.objects.push(page.objects.splice(idx, 1)[0]);
  else if (act === "back") page.objects.unshift(page.objects.splice(idx, 1)[0]);
  else if (act === "mirror") o.mirrorX = !o.mirrorX;
  else if (act === "flip") o.flipY = !o.flipY;
  else if (act === "lock") { o.locked = !o.locked; showToast(o.locked ? "Locked" : "Unlocked"); }
  else if (act === "read" && o.kind === "text" && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(o.text); u.rate = APP.readSpeed; speechSynthesis.speak(u); }
  else if (act === "link") { const u = prompt("Hyperlink URL:", o.hyperlink || "https://"); if (u !== null) o.hyperlink = u.trim(); }
  else if (act === "setBg" && o.kind === "image") setPageBackground("image", o.src);
  else if (act === "circleExtra" && o.kind === "shape") {
    const cyc = o.shapeType === "circle" ? [null, "center", "radius"] : [null, "incircle", "circumcircle"];
    o.extra = cyc[(cyc.indexOf(o.extra || null) + 1) % cyc.length];
  }
  emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: page.objects }); render();
}

function pushUndo() { APP.undoStack.push(JSON.stringify(pageNow().objects)); if (APP.undoStack.length > 40) APP.undoStack.shift(); APP.redoStack = []; }
function undo() {
  if (!APP.undoStack.length) return;
  APP.redoStack.push(JSON.stringify(pageNow().objects));
  pageNow().objects = JSON.parse(APP.undoStack.pop());
  emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: pageNow().objects }); render();
}
function redo() {
  if (!APP.redoStack.length) return;
  APP.undoStack.push(JSON.stringify(pageNow().objects));
  pageNow().objects = JSON.parse(APP.redoStack.pop());
  emitBoard("update_page_objects", { pageIndex: APP.currentPage, objects: pageNow().objects }); render();
}

function setTool(t) {
  APP.tool = t;
  document.querySelectorAll(".dock-center .dock-btn").forEach((b) => b.classList.toggle("active", b.dataset.tool === t));
  toggleRoamMap(t === "roam");
  mainCanvas.style.cursor = t === "roam" ? "grab" : "crosshair";
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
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
function setEraserMode(m) {
  APP.eraserMode = m;
  document.querySelectorAll("[data-er]").forEach((b) => b.classList.toggle("active", b.dataset.er === m));
}
function setEraserSize(v) { APP.eraserSize = Number(v); document.getElementById("eraserSizeLbl").textContent = v; }
function setShapeType(s) {
  APP.shapeType = s;
  document.querySelectorAll("[data-sh]").forEach((b) => b.classList.toggle("active", b.dataset.sh === s));
  closePopups();
}
function setTextSubMode(m) { APP.textSubMode = m; closePopups(); }
function toggleTextFmt(k) { APP.textFmt[k] = !APP.textFmt[k]; }
function handleSlideClear(el) {
  if (Number(el.value) >= 95) {
    pushUndo(); pageNow().objects = pageNow().objects.filter((o) => o.locked);
    emitBoard("clear_page", { pageIndex: APP.currentPage }); el.value = 0; closePopups(); render(); showToast("Page cleared!");
  }
}
function togglePopup(id) {
  const target = document.getElementById(id), wasHidden = target.classList.contains("hidden");
  closePopups(); if (wasHidden) target.classList.remove("hidden");
}
function closePopups() {
  ["startMenu", "penPanel", "eraserPanel", "shapePanel", "textPanel", "treasureChest", "resourceDrawer"].forEach((id) =>
    document.getElementById(id).classList.add("hidden")
  );
}

/* ============================================================================
   7. START MENU & VISUAL TREASURE CHEST
   ============================================================================ */
function showMenuTab(tab) {
  const c = document.getElementById("menuTabContent");
  if (tab === "file") {
    c.innerHTML = `<button class="menu-action" onclick="newBlankBoard()">📄 New Blank Board</button>
      <button class="menu-action" onclick="document.getElementById('openProjectInput').click()">📂 Open Project (.enb.json)</button>
      <button class="menu-action" onclick="saveProjectFile()">💾 Save Project (.enb.json)</button>
      <button class="menu-action" onclick="restoreLocalRecovery()">♻️ Recover Auto-Save</button>`;
  } else if (tab === "import") {
    c.innerHTML = `<button class="menu-action" onclick="document.getElementById('universalFileInput').click()">📑 Import PDF / PPTX / DOCX / TXT / Image / Video</button>
      <button class="menu-action" onclick="document.getElementById('bgImageInput').click()">🖼 Set Local Image as Background</button>`;
  } else if (tab === "export") {
    c.innerHTML = `<button class="menu-action" onclick="exportAllPDF()">📕 Export All Pages as PDF</button>
      <button class="menu-action" onclick="exportCurrentPNG()">🖼 Export Current Page as PNG</button>
      <button class="menu-action" onclick="exportOffice('pptx')">📊 Export PowerPoint (.pptx)</button>
      <button class="menu-action" onclick="exportOffice('docx')">📘 Export Word (.docx)</button>`;
  } else if (tab === "settings") {
    c.innerHTML = `<label class="slider-row">Read Speed <input type="range" min="0.5" max="2" step="0.1" value="${APP.readSpeed}" oninput="APP.readSpeed=Number(this.value)" /></label>
      <button class="menu-action" onclick="setPageBackground('solid','#1f3d2f')">🌿 Eye-Care Matte Green</button>
      <button class="menu-action" onclick="setPageBackground('solid','#16202e')">🌙 Eye-Care Dark Slate</button>
      <button class="menu-action" onclick="setPageBackground('solid','#f7f3e6')">📜 Warm Cream Paper</button>`;
  } else if (tab === "mode") {
    c.innerHTML = `<button class="menu-action" onclick="APP.appMode='presenting'; closePopups()">📺 Presenting Mode</button>
      <button class="menu-action" onclick="APP.appMode='preparation'; closePopups()">🛠 Preparation Mode</button>
      <button class="menu-action" onclick="toggleDesktopMode(); closePopups()">🖥 Desktop Screen Annotate</button>`;
  } else if (tab === "help") {
    c.innerHTML = `<div style="font-size:12px;line-height:1.7;color:#cbd5e1"><b>2-Finger Drag / Pinch:</b> Infinite Pan & Zoom<br><b>Space + Drag / Mouse Wheel:</b> Pan & Zoom<br><b>Ctrl+Z / Ctrl+Y:</b> Undo / Redo<br><b>Alt+P / Alt+E / Alt+S / Alt+M:</b> Pen / Eraser / Select / Roam</div>`;
  }
}

function showChestTab(tab, btn) {
  if (btn) { document.querySelectorAll(".chest-tabs button").forEach((b) => b.classList.remove("active")); btn.classList.add("active"); }
  const body = document.getElementById("chestBody");

  if (tab === "bg") {
    const solids = [
      ["#1f3d2f", "Eye-Care Matte Green"], ["#16202e", "Eye-Care Deep Slate"], ["#1a1c20", "Charcoal Black"],
      ["#f7f3e6", "Warm Cream Paper"], ["#ecf3f9", "Soft Pastel Sky"], ["#edf7ef", "Soft Sage Mint"], ["#ffffff", "Pure Whiteboard"],
    ];
    const patterns = [
      ["darkgrid", "Infinite Dark Grid", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#131c2b"/><path d="M15 0v40M30 0v40M45 0v40M0 13h60M0 26h60" stroke="#38bdf8" stroke-opacity=".35"/></svg>`],
      ["grid", "Infinite Math Grid", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#f8fafc"/><path d="M15 0v40M30 0v40M45 0v40M0 13h60M0 26h60" stroke="#94a3b8" stroke-opacity=".5"/></svg>`],
      ["darkdots", "Infinite Dark Dots", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#131c2b"/><circle cx="15" cy="12" r="1.5" fill="#94a3b8"/><circle cx="30" cy="12" r="1.5" fill="#94a3b8"/><circle cx="45" cy="12" r="1.5" fill="#94a3b8"/><circle cx="15" cy="28" r="1.5" fill="#94a3b8"/><circle cx="30" cy="28" r="1.5" fill="#94a3b8"/><circle cx="45" cy="28" r="1.5" fill="#94a3b8"/></svg>`],
      ["dots", "Infinite Light Dots", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#f8fafc"/><circle cx="15" cy="12" r="1.5" fill="#64748b"/><circle cx="30" cy="12" r="1.5" fill="#64748b"/><circle cx="45" cy="12" r="1.5" fill="#64748b"/><circle cx="15" cy="28" r="1.5" fill="#64748b"/><circle cx="30" cy="28" r="1.5" fill="#64748b"/><circle cx="45" cy="28" r="1.5" fill="#64748b"/></svg>`],
      ["lined", "Warm Cream Lined", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#f7f3e6"/><path d="M0 10h60M0 20h60M0 30h60" stroke="#94a3b8"/><line x1="12" y1="0" x2="12" y2="40" stroke="#ef4444" stroke-opacity=".6"/></svg>`],
      ["english4", "English 4-Line", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#fff"/><path d="M0 10h60M0 30h60" stroke="#ef4444"/><path d="M0 17h60M0 23h60" stroke="#3b82f6"/></svg>`],
      ["iso", "Isometric 3D Grid", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#f8fafc"/><path d="M0 0l60 40M0 40L60 0M0 20h60" stroke="#6366f1" stroke-opacity=".4"/></svg>`],
      ["polar", "Polar Graph", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#131c2b"/><circle cx="30" cy="20" r="7" fill="none" stroke="#38bdf8" stroke-opacity=".5"/><circle cx="30" cy="20" r="14" fill="none" stroke="#38bdf8" stroke-opacity=".5"/><path d="M30 2v36M10 20h40" stroke="#38bdf8" stroke-opacity=".35"/></svg>`],
      ["stave", "Music Stave", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#fff"/><path d="M4 11h52M4 15h52M4 19h52M4 23h52M4 27h52" stroke="#334155"/></svg>`],
      ["chess", "Chessboard", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="30" height="20" fill="#f3e5ab"/><rect x="30" width="30" height="20" fill="#8b5a2b"/><rect y="20" width="30" height="20" fill="#8b5a2b"/><rect x="30" y="20" width="30" height="20" fill="#f3e5ab"/></svg>`],
      ["pitch", "Sports Field", `<svg viewBox="0 0 60 40" width="100%" height="100%"><rect width="60" height="40" fill="#166534"/><rect x="4" y="4" width="52" height="32" fill="none" stroke="#fff"/><line x1="30" y1="4" x2="30" y2="36" stroke="#fff"/><circle cx="30" cy="20" r="6" fill="none" stroke="#fff"/></svg>`],
    ];
    body.innerHTML = `<div class="bg-visual-grid">
      ${solids.map(([c, tip]) => `<button class="bg-thumb" style="background:${c}" onclick="setPageBackground('solid','${c}')" title="${tip}"></button>`).join("")}
      ${patterns.map(([id, tip, svg]) => `<button class="bg-thumb" onclick="setPageBackground('pattern','${id}')" title="${tip}">${svg}</button>`).join("")}
      <button class="bg-thumb" style="background:#162238" onclick="document.getElementById('bgImageInput').click()" title="Upload Custom Background">
        <svg viewBox="0 0 32 32" width="28" height="28" fill="none" stroke="#00f0ff" stroke-width="2"><rect x="4" y="6" width="24" height="20" rx="3"/><circle cx="11" cy="13" r="2.2"/><path d="M4 22l7-6 5 4 4-3 8 7"/></svg>
      </button>
    </div>`;
  } else if (tab === "tools") {
    const tools = [
      ["spotlight", "Spotlight", `<circle cx="18" cy="18" r="10" fill="rgba(250,204,21,0.22)" stroke="#facc15" stroke-width="2.2"/><circle cx="18" cy="18" r="4" fill="#facc15"/>`],
      ["curtain", "Screen Curtain", `<rect x="5" y="6" width="26" height="22" rx="2" fill="#991b1b" stroke="#fbbf24" stroke-width="2"/><path d="M12 6v22M18 6v22M24 6v22" stroke="#450a0a" stroke-width="1.8"/>`],
      ["magnifier", "Magnifier Zoom", `<circle cx="15" cy="15" r="8" fill="none" stroke="#38bdf8" stroke-width="2.4"/><line x1="21" y1="21" x2="29" y2="29" stroke="#38bdf8" stroke-width="3" stroke-linecap="round"/>`],
      ["timer", "Timer & Stopwatch", `<circle cx="18" cy="20" r="10" fill="none" stroke="#00f0ff" stroke-width="2.2"/><path d="M14 6h8M18 6v4M18 20v-5l4 3" stroke="#00f0ff" stroke-width="2.2" stroke-linecap="round"/>`],
      ["clock", "Analog Clock", `<circle cx="18" cy="18" r="11" fill="none" stroke="#e2e8f0" stroke-width="2"/><path d="M18 11v7l5 3" stroke="#f43f5e" stroke-width="2.2" stroke-linecap="round"/>`],
      ["calendar", "Calendar", `<rect x="6" y="8" width="24" height="22" rx="3" fill="none" stroke="#a855f7" stroke-width="2"/><path d="M6 14h24M12 5v5M24 5v5" stroke="#a855f7" stroke-width="2"/>`],
      ["scratchpad", "Scratchpad", `<rect x="6" y="6" width="24" height="18" rx="2" fill="#e2e8f0"/><path d="M11 16c3-4 6 3 10-3" stroke="#0f172a" stroke-width="2" fill="none"/><circle cx="18" cy="29" r="2.5" fill="none" stroke="#00f0ff" stroke-width="2"/>`],
      ["doccam", "Document Camera", `<rect x="5" y="11" width="26" height="17" rx="3" fill="none" stroke="#22c55e" stroke-width="2"/><circle cx="18" cy="19.5" r="4.5" fill="none" stroke="#22c55e" stroke-width="2"/><path d="M12 11l2-4h8l2 4" stroke="#22c55e" stroke-width="2" fill="none"/>`],
      ["mindmap", "Mind Map", `<circle cx="18" cy="18" r="4" fill="#00f0ff"/><circle cx="7" cy="10" r="3" fill="#6366f1"/><circle cx="29" cy="10" r="3" fill="#ec4899"/><circle cx="29" cy="27" r="3" fill="#22c55e"/><path d="M15 16L9 12M21 16l6-4M21 20l6 5" stroke="#94a3b8" stroke-width="1.8"/>`],
      ["snip", "Capture Snapshot", `<rect x="6" y="8" width="24" height="20" rx="2" fill="none" stroke="#f97316" stroke-width="2" stroke-dasharray="4 3"/><circle cx="18" cy="18" r="3" fill="#f97316"/>`],
    ];
    body.innerHTML = `<div class="tool-svg-grid">${tools.map(([id, tip, svg]) =>
      `<button class="tool-svg-card" onclick="${id === "snip" ? "captureBoardSnip(); closePopups()" : `spawnWidget('${id}')`}" title="${tip}"><svg viewBox="0 0 36 36" width="34" height="34">${svg}</svg></button>`
    ).join("")}</div>`;
  } else if (tab === "subjects") {
    const subs = [
      ["calc", "Scientific Calculator", `<rect x="7" y="4" width="22" height="28" rx="3" fill="#1e293b" stroke="#00f0ff" stroke-width="2"/><rect x="10" y="8" width="16" height="6" rx="1" fill="#00f0ff" fill-opacity=".35"/><circle cx="12" cy="19" r="1.8" fill="#fff"/><circle cx="18" cy="19" r="1.8" fill="#fff"/><circle cx="24" cy="19" r="1.8" fill="#f97316"/><circle cx="12" cy="25" r="1.8" fill="#fff"/><circle cx="18" cy="25" r="1.8" fill="#fff"/><circle cx="24" cy="25" r="1.8" fill="#22c55e"/>`],
      ["ruler", "Rectilinear Ruler", `<rect x="4" y="12" width="28" height="12" rx="2" fill="#facc15" stroke="#eab308" stroke-width="1.5"/><path d="M9 12v5M14 12v3M19 12v5M24 12v3M28 12v5" stroke="#0f172a" stroke-width="1.6"/>`],
      ["protractor", "Protractor", `<path d="M5 26a13 13 0 0 1 26 0z" fill="rgba(56,189,248,0.25)" stroke="#38bdf8" stroke-width="2"/><path d="M18 26l7-10" stroke="#f43f5e" stroke-width="2"/>`],
      ["compass", "Geometry Compass", `<path d="M18 6l-9 24M18 6l9 24M11 21h14" stroke="#e2e8f0" stroke-width="2.2" stroke-linecap="round"/><circle cx="18" cy="6" r="2.5" fill="#00f0ff"/>`],
      ["grapher", "Math Function Grapher", `<path d="M6 28V6M6 28h24" stroke="#94a3b8" stroke-width="2"/><path d="M8 24q6-18 11 0t10-12" stroke="#f43f5e" stroke-width="2.4" fill="none"/>`],
      ["formula", "Math Formula", `<text x="18" y="25" text-anchor="middle" font-size="22" font-weight="900" fill="#a855f7">∑</text>`],
      ["circuit", "Circuit Simulator", `<circle cx="18" cy="14" r="7" fill="rgba(250,204,21,0.3)" stroke="#facc15" stroke-width="2"/><path d="M15 21h6M16 25h4M6 18h5M25 18h5" stroke="#facc15" stroke-width="2" stroke-linecap="round"/>`],
      ["vectors", "Force Vectors", `<path d="M7 28L25 10M18 10h7v7" stroke="#ef4444" stroke-width="2.4" fill="none"/><path d="M7 28h18M7 28V12" stroke="#38bdf8" stroke-width="1.6" stroke-dasharray="3 2"/>`],
      ["periodic", "Periodic Table", `<rect x="5" y="7" width="8" height="8" rx="1.5" fill="#6366f1"/><rect x="14" y="15" width="8" height="8" rx="1.5" fill="#06b6d4"/><rect x="23" y="7" width="8" height="8" rx="1.5" fill="#ec4899"/><rect x="5" y="17" width="8" height="8" rx="1.5" fill="#22c55e"/><rect x="23" y="17" width="8" height="8" rx="1.5" fill="#f59e0b"/>`],
      ["atom", "Bohr Atom", `<ellipse cx="18" cy="18" rx="12" ry="5" transform="rotate(45 18 18)" fill="none" stroke="#38bdf8" stroke-width="1.6"/><ellipse cx="18" cy="18" rx="12" ry="5" transform="rotate(-45 18 18)" fill="none" stroke="#38bdf8" stroke-width="1.6"/><circle cx="18" cy="18" r="3.5" fill="#ef4444"/>`],
      ["chemlab", "Chemistry Beaker", `<path d="M12 6h12M14 6v9l-6 12a2 2 0 0 0 2 3h16a2 2 0 0 0 2-3l-6-12V6" fill="none" stroke="#e2e8f0" stroke-width="2"/><path d="M10 23h16l2 5H8z" fill="#38bdf8" fill-opacity=".6"/>`],
    ];
    body.innerHTML = `<div class="tool-svg-grid">${subs.map(([id, tip, svg]) =>
      `<button class="tool-svg-card" onclick="spawnWidget('${id}')" title="${tip}"><svg viewBox="0 0 36 36" width="34" height="34">${svg}</svg></button>`
    ).join("")}</div>`;
  }
}

function setSubjectMode(mode) {
  APP.subjectMode = mode;
  document.querySelectorAll(".fab-item").forEach((b) => b.classList.toggle("active", b.dataset.subj === mode));
  document.getElementById("leftFabDrawer").classList.add("hidden");
  if (mode === "math") {
    setPageBackground("pattern", "darkgrid");
    showChestTab("subjects"); togglePopup("treasureChest");
  } else {
    setPageBackground("solid", "#1f3d2f");
  }
}
function setPageBackground(bgType, bgValue) {
  const p = pageNow(); p.bgType = bgType; p.bgValue = bgValue;
  const darkBgs = ["#1f3d2f", "#16202e", "#1a1c20", "darkgrid", "darkdots", "polar", "pitch"];
  if (darkBgs.includes(bgValue) && APP.baseColor === "#111827") pickColor("#ffffff");
  else if (!darkBgs.includes(bgValue) && bgType !== "image" && APP.baseColor === "#ffffff") pickColor("#111827");
  emitBoard("page_bg", { pageIndex: APP.currentPage, bgType, bgValue });
  render();
}
function handleCustomBgUpload(e) {
  const f = e.target.files[0]; if (!f) return;
  const r = new FileReader(); r.onload = () => setPageBackground("image", r.result); r.readAsDataURL(f);
}
function buildResourceDrawer() {
  document.getElementById("resourceGrid").innerHTML = APP.resources.map((em) =>
    `<button class="icon-card" style="font-size:24px" onclick="insertSticker('${em}')">${em}</button>`
  ).join("");
}
function insertSticker(em) {
  const c = getViewportCenterWorld(); pushUndo();
  const obj = { id: uid(), kind: "text", x: c.x, y: c.y, text: em, size: 78, color: "#fff" };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); closePopups(); render();
}
function openWebImageSearch() {
  const q = prompt("Search images (opens in new tab):");
  if (q) window.open(`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`, "_blank");
}

/* ============================================================================
   8. WIDGETS: SCIENTIFIC CALCULATOR, PRO TIMER & LABS (STAMP AT CURRENT VIEW)
   ============================================================================ */
function spawnWidget(type) {
  closePopups();
  const layer = document.getElementById("widgetsLayer");

  if (type === "spotlight") {
    const sp = document.createElement("div"); sp.className = "spotlight-overlay";
    let cx = window.innerWidth / 2, cy = window.innerHeight / 2, rad = 140;
    const paint = () => (sp.style.background = `radial-gradient(circle ${rad}px at ${cx}px ${cy}px, transparent 98%, rgba(0,0,0,0.84) 100%)`);
    paint();
    sp.innerHTML = `<div style="position:fixed;top:70px;left:50%;transform:translateX(-50%);background:#0f172a;padding:6px 12px;border-radius:99px;border:1px solid #00f0ff;display:flex;gap:8px">
      <span>🔦 Drag spotlight</span><input type="range" min="70" max="320" value="140" oninput="this.parentElement.parentElement._setR(this.value)" />
      <button onclick="this.parentElement.parentElement.remove()" style="background:#ef4444;color:#fff;border:none;border-radius:6px;padding:2px 8px;cursor:pointer">✕</button></div>`;
    sp._setR = (v) => { rad = v; paint(); };
    sp.addEventListener("pointermove", (e) => { if (e.buttons === 1) { cx = e.clientX; cy = e.clientY; paint(); } });
    layer.appendChild(sp); return;
  }
  if (type === "curtain") {
    const cur = document.createElement("div"); cur.className = "curtain-overlay";
    cur.innerHTML = `<div class="curtain-handle">↕ Drag Curtain <button onclick="this.parentElement.parentElement.remove()" style="margin-left:8px;border:none;background:#000;color:#fff;border-radius:50%;width:20px;height:20px;cursor:pointer">✕</button></div>`;
    cur.addEventListener("pointermove", (e) => { if (e.buttons === 1) cur.style.height = `${Math.max(48, Math.min(window.innerHeight - 60, e.clientY))}px`; });
    layer.appendChild(cur); return;
  }

  const w = document.createElement("div");
  w.className = "widget-box"; w.style.left = "140px"; w.style.top = "90px";

  const templates = {
    calc: [`Scientific Calculator`, `
      <div class="sci-calc">
        <div class="sci-screen"><div class="sci-expr">0</div><div class="sci-val">0</div></div>
        <div class="sci-top-bar">
          <button class="chip" onclick="sciToggleDeg(this)">DEG</button>
          <button class="chip" onclick="sciStampToBoard(this)">📌 Stamp to Board</button>
        </div>
        <div class="sci-grid">
          <button class="c-btn fn" onclick="sciPress(this,'sin(')">sin</button>
          <button class="c-btn fn" onclick="sciPress(this,'cos(')">cos</button>
          <button class="c-btn fn" onclick="sciPress(this,'tan(')">tan</button>
          <button class="c-btn fn" onclick="sciPress(this,'log(')">log</button>
          <button class="c-btn fn" onclick="sciPress(this,'ln(')">ln</button>
          <button class="c-btn fn" onclick="sciPress(this,'√(')">√x</button>
          <button class="c-btn fn" onclick="sciPress(this,'^2')">x²</button>
          <button class="c-btn fn" onclick="sciPress(this,'^3')">x³</button>
          <button class="c-btn fn" onclick="sciPress(this,'^')">xʸ</button>
          <button class="c-btn fn" onclick="sciPress(this,'!')">n!</button>
          <button class="c-btn fn" onclick="sciPress(this,'(')">(</button>
          <button class="c-btn fn" onclick="sciPress(this,')')">)</button>
          <button class="c-btn fn" onclick="sciPress(this,'π')">π</button>
          <button class="c-btn fn" onclick="sciPress(this,'e')">e</button>
          <button class="c-btn fn" onclick="sciPress(this,'1/(')">1/x</button>
          <button class="c-btn" onclick="sciPress(this,'7')">7</button>
          <button class="c-btn" onclick="sciPress(this,'8')">8</button>
          <button class="c-btn" onclick="sciPress(this,'9')">9</button>
          <button class="c-btn ac" onclick="sciBack(this)">⌫</button>
          <button class="c-btn ac" onclick="sciClear(this)">AC</button>
          <button class="c-btn" onclick="sciPress(this,'4')">4</button>
          <button class="c-btn" onclick="sciPress(this,'5')">5</button>
          <button class="c-btn" onclick="sciPress(this,'6')">6</button>
          <button class="c-btn op" onclick="sciPress(this,'×')">×</button>
          <button class="c-btn op" onclick="sciPress(this,'÷')">÷</button>
          <button class="c-btn" onclick="sciPress(this,'1')">1</button>
          <button class="c-btn" onclick="sciPress(this,'2')">2</button>
          <button class="c-btn" onclick="sciPress(this,'3')">3</button>
          <button class="c-btn op" onclick="sciPress(this,'+')">+</button>
          <button class="c-btn op" onclick="sciPress(this,'-')">−</button>
          <button class="c-btn" onclick="sciPress(this,'0')">0</button>
          <button class="c-btn" onclick="sciPress(this,'.')">.</button>
          <button class="c-btn fn" onclick="sciPress(this,'%')">%</button>
          <button class="c-btn eq" style="grid-column:span 2" onclick="sciEval(this)">=</button>
        </div>
      </div>`],
    timer: [`Timer & Stopwatch`, `
      <div class="timer-box">
        <div class="timer-tabs">
          <button class="active" onclick="tmMode(this,'down')">Countdown</button>
          <button onclick="tmMode(this,'up')">Stopwatch</button>
        </div>
        <div class="timer-digits">05:00</div>
        <div class="timer-bar-bg"><div class="timer-bar-fill"></div></div>
        <div class="timer-inputs">
          <input type="number" class="tm-min" value="5" min="0" max="99" onchange="tmApplyInput(this)" />m :
          <input type="number" class="tm-sec" value="0" min="0" max="59" onchange="tmApplyInput(this)" />s
        </div>
        <div class="timer-controls">
          <button class="chip" onclick="tmStartPause(this)">▶ Start</button>
          <button class="chip" onclick="tmReset(this)">↺ Reset</button>
          <button class="chip" onclick="tmPreset(this,1)">1m</button>
          <button class="chip" onclick="tmPreset(this,5)">5m</button>
          <button class="chip" onclick="tmPreset(this,10)">10m</button>
        </div>
      </div>`],
    clock: [`Analog Clock`, `<canvas width="180" height="180" class="analog-clk"></canvas>`],
    calendar: [`Calendar`, `<div style="text-align:center;font-size:18px;font-weight:800;color:#00f0ff">${new Date().toDateString()}</div>`],
    magnifier: [`Quick Zoom`, `<div style="display:flex;gap:6px"><button class="chip" onclick="setZoom(160)">160%</button><button class="chip" onclick="setZoom(250)">250%</button><button class="chip" onclick="resetView()">100%</button></div>`],
    scratchpad: [`Scratchpad`, `<canvas width="300" height="180" style="background:#fff;border-radius:8px;cursor:crosshair" class="mini-pad"></canvas><br><button class="chip" style="margin-top:6px" onclick="stampMiniCanvas(this)">Insert to Board</button>`],
    doccam: [`Live Document Camera`, `<video autoplay playsinline style="width:320px;border-radius:8px;background:#000" class="cam-vid"></video><div style="margin-top:6px;display:flex;gap:6px"><button class="chip" onclick="rotateCam(this)">↻ 90°</button><button class="chip" onclick="snapCamToBoard(this)">📸 Snap</button></div>`],
    mindmap: [`Mind Map Node`, `<input class="clean-input" placeholder="Topic Name" /><button class="chip" onclick="addMindNode(this)">+ Add Node</button>`],
    ruler: [`Rectilinear Scale`, `<div style="width:340px;height:52px;background:rgba(250,204,21,0.92);color:#000;border-radius:6px;display:flex;align-items:flex-end;justify-content:space-between;padding:4px 8px;font-weight:700">${Array.from({length:11},(_,i)=>`<span>${i}</span>`).join("")}</div><button class="chip" style="margin-top:6px" onclick="stampMathLine(320)">Draw Straight Line</button>`],
    protractor: [`Protractor`, `<div style="text-align:center"><input type="range" min="10" max="180" value="60" oninput="this.nextElementSibling.textContent=this.value+'°'" /><div style="font-size:26px;font-weight:900;color:#00f0ff">60°</div><button class="chip" onclick="stampAngle(this)">Stamp Angle</button></div>`],
    compass: [`Geometry Compass`, `<label>Radius: <input type="range" min="40" max="240" value="110" oninput="this.nextElementSibling.textContent=this.value" /><span>110</span>px</label><br><button class="chip" style="margin-top:6px" onclick="stampCompassCircle(this,360)">Circle</button> <button class="chip" onclick="stampCompassCircle(this,120)">Arc</button>`],
    grapher: [`Function Grapher`, `<input class="clean-input" value="Math.sin(x)*80" /><button class="chip" onclick="plotMathFunc(this)">Plot Graph</button>`],
    formula: [`Math Formula`, `<input class="clean-input" value="x² + y² = r²" /><button class="chip" onclick="stampFormula(this)">Insert</button>`],
    circuit: [`Circuit Lab`, `<div style="width:270px"><label>Voltage (V): <input type="range" min="1" max="24" value="12" oninput="updateCircuit(this)" class="c-v" /></label><br><label>Resistance (Ω): <input type="range" min="2" max="50" value="10" oninput="updateCircuit(this)" class="c-r" /></label><br><label><input type="checkbox" checked onchange="updateCircuit(this)" class="c-sw" /> Switch ON</label><div class="c-bulb" style="text-align:center;font-size:44px;margin:8px 0">💡</div><div class="c-read" style="color:#00f0ff;font-weight:700;text-align:center">12V | 10Ω | I = 1.20 A</div></div>`],
    vectors: [`Force Vectors`, `F1: <input value="140,-40" class="clean-input v1" /> F2: <input value="60,120" class="clean-input v2" /><button class="chip" onclick="drawResultantForce(this)">Compose</button>`],
    periodic: [`Periodic Table`, `<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:4px;width:300px">${["H","He","Li","Be","B","C","N","O","F","Ne","Na","Mg","Al","Si","P","S","Cl","Ar","K","Ca","Fe","Cu","Zn","Ag"].map((el,i)=>`<button class="chip" onclick="stampElement('${el}',${i+1})">${el}</button>`).join("")}</div>`],
    atom: [`Bohr Atom`, `<select class="clean-input" onchange="drawBohr(this)"><option value="1,H">Hydrogen (1)</option><option value="6,C">Carbon (6)</option><option value="8,O">Oxygen (8)</option><option value="11,Na">Sodium (11)</option><option value="20,Ca" selected>Calcium (20)</option></select><canvas width="200" height="200" class="bohr-c"></canvas><br><button class="chip" onclick="stampMiniCanvas(this)">Insert Atom</button>`],
    chemlab: [`Chemistry Beaker`, `<div style="width:240px;text-align:center"><canvas width="200" height="170" class="chem-c"></canvas><br>Tilt: <input type="range" min="0" max="75" value="0" oninput="renderChemLab(this)" class="ch-tilt" /><br>Level: <input type="range" min="10" max="90" value="65" oninput="renderChemLab(this)" class="ch-lvl" /><br><input type="color" value="#38bdf8" oninput="renderChemLab(this)" class="ch-col" /> <button class="chip" onclick="toggleFlame(this)">🔥 Lamp</button></div>`],
  };

  const [title, html] = templates[type] || ["Tool", ""];
  w.innerHTML = `<div class="widget-head"><span>${title}</span><button onclick="closeWidget(this)">✕</button></div><div class="widget-body">${html}</div>`;
  makeDraggable(w);
  layer.appendChild(w);

  if (type === "calc") { w._expr = ""; w._deg = true; }
  if (type === "timer") { w._mode = "down"; w._total = 300; w._rem = 300; w._running = false; }
  if (type === "clock") initAnalogClock(w.querySelector(".analog-clk"));
  if (type === "scratchpad") initMiniPad(w.querySelector(".mini-pad"));
  if (type === "doccam") initDocCam(w.querySelector(".cam-vid"));
  if (type === "atom") drawBohr(w.querySelector("select"));
  if (type === "chemlab") renderChemLab(w.querySelector(".ch-tilt"));
}

function closeWidget(btn) {
  const box = btn.closest(".widget-box");
  if (box._int) clearInterval(box._int);
  const vid = box.querySelector("video");
  if (vid && vid.srcObject) vid.srcObject.getTracks().forEach((t) => t.stop());
  box.remove();
}
function makeDraggable(el) {
  el.querySelector(".widget-head").addEventListener("pointerdown", (e) => {
    const sx = e.clientX - el.offsetLeft, sy = e.clientY - el.offsetTop;
    const mv = (ev) => { el.style.left = `${ev.clientX - sx}px`; el.style.top = `${ev.clientY - sy}px`; };
    const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  });
}

// Scientific Calculator
function sciPress(btn, tok) {
  const box = btn.closest(".widget-box");
  box._expr = (box._expr || "") + tok;
  box.querySelector(".sci-expr").textContent = box._expr;
  box.querySelector(".sci-val").textContent = box._expr;
}
function sciClear(btn) { const b = btn.closest(".widget-box"); b._expr = ""; b.querySelector(".sci-expr").textContent = "0"; b.querySelector(".sci-val").textContent = "0"; }
function sciBack(btn) { const b = btn.closest(".widget-box"); b._expr = (b._expr || "").slice(0, -1); b.querySelector(".sci-expr").textContent = b._expr || "0"; b.querySelector(".sci-val").textContent = b._expr || "0"; }
function sciToggleDeg(btn) { const b = btn.closest(".widget-box"); b._deg = !b._deg; btn.textContent = b._deg ? "DEG" : "RAD"; }
function fact(n) { n = Math.floor(n); if (n < 0 || n > 170) return NaN; let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }
function sciEval(btn) {
  const box = btn.closest(".widget-box"), raw = box._expr || "";
  if (!raw) return;
  try {
    const k = box._deg ? "(Math.PI/180)*" : "";
    let js = raw.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/π/g, "Math.PI").replace(/\be\b/g, "Math.E")
      .replace(/√\(/g, "Math.sqrt(").replace(/sin\(/g, `Math.sin(${k}`).replace(/cos\(/g, `Math.cos(${k}`).replace(/tan\(/g, `Math.tan(${k}`)
      .replace(/log\(/g, "Math.log10(").replace(/ln\(/g, "Math.log(").replace(/(\d+)!/g, "fact($1)").replace(/%/g, "/100").replace(/\^/g, "**");
    const ans = Function("fact", `"use strict"; return (${js});`)(fact);
    const clean = Number.isFinite(ans) ? Number(ans.toPrecision(10)).toString() : "Error";
    box.querySelector(".sci-expr").textContent = `${raw} =`;
    box.querySelector(".sci-val").textContent = clean;
    box._lastEq = `${raw} = ${clean}`;
    box._expr = clean === "Error" ? "" : clean;
  } catch { box.querySelector(".sci-val").textContent = "Syntax Err"; }
}
function sciStampToBoard(btn) {
  const box = btn.closest(".widget-box"), c = getViewportCenterWorld();
  const text = box._lastEq || box.querySelector(".sci-val").textContent;
  pushUndo();
  const obj = { id: uid(), kind: "text", x: c.x - 100, y: c.y, text, size: 42, color: APP.penColor, bold: true };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}

// Timer
function tmRender(box) {
  const s = Math.max(0, box._rem);
  box.querySelector(".timer-digits").textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  const pct = box._mode === "down" ? (box._total > 0 ? (box._rem / box._total) * 100 : 0) : ((s % 60) / 60) * 100;
  box.querySelector(".timer-bar-fill").style.width = `${pct}%`;
}
function tmMode(btn, mode) {
  const box = btn.closest(".widget-box");
  clearInterval(box._int); box._running = false; box._mode = mode;
  box.querySelectorAll(".timer-tabs button").forEach((b) => b.classList.remove("active")); btn.classList.add("active");
  box.querySelector(".timer-inputs").classList.toggle("hidden", mode === "up");
  box._rem = mode === "down" ? box._total : 0;
  box.querySelector(".timer-controls button").textContent = "▶ Start"; tmRender(box);
}
function tmApplyInput(inp) {
  const b = inp.closest(".widget-box");
  b._total = Math.max(1, (Number(b.querySelector(".tm-min").value) || 0) * 60 + (Number(b.querySelector(".tm-sec").value) || 0));
  b._rem = b._total; tmRender(b);
}
function tmPreset(btn, mins) {
  const b = btn.closest(".widget-box"); b._mode = "down"; b._total = mins * 60; b._rem = b._total;
  b.querySelector(".tm-min").value = mins; b.querySelector(".tm-sec").value = 0; tmRender(b);
}
function tmStartPause(btn) {
  const b = btn.closest(".widget-box");
  if (b._running) { clearInterval(b._int); b._running = false; btn.textContent = "▶ Start"; return; }
  b._running = true; btn.textContent = "⏸ Pause";
  b._int = setInterval(() => {
    if (b._mode === "down") {
      b._rem--;
      if (b._rem <= 0) { b._rem = 0; clearInterval(b._int); b._running = false; btn.textContent = "▶ Start"; playFlipSound("bell"); showToast("⏱ Time is up!"); }
    } else b._rem++;
    tmRender(b);
  }, 1000);
}
function tmReset(btn) {
  const b = btn.closest(".widget-box"); clearInterval(b._int); b._running = false;
  b._rem = b._mode === "down" ? b._total : 0; b.querySelector(".timer-controls button").textContent = "▶ Start"; tmRender(b);
}

// Other Widget Helpers (all insert at current infinite viewport center!)
function initAnalogClock(c) {
  const g = c.getContext("2d");
  const tick = () => {
    const d = new Date(); g.clearRect(0, 0, 180, 180);
    g.strokeStyle = "#00f0ff"; g.lineWidth = 4; g.beginPath(); g.arc(90, 90, 80, 0, Math.PI * 2); g.stroke();
    const h = (a, l, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(90, 90); g.lineTo(90 + Math.cos(a) * l, 90 + Math.sin(a) * l); g.stroke(); };
    h(((d.getHours() % 12) * 30 - 90) * Math.PI / 180, 42, 5, "#fff");
    h((d.getMinutes() * 6 - 90) * Math.PI / 180, 60, 3, "#00f0ff");
    h((d.getSeconds() * 6 - 90) * Math.PI / 180, 68, 1.5, "#ef4444");
  };
  tick(); setInterval(tick, 1000);
}
function initMiniPad(c) {
  const g = c.getContext("2d"); let down = false;
  c.addEventListener("pointerdown", (e) => { down = true; g.beginPath(); g.moveTo(e.offsetX, e.offsetY); });
  c.addEventListener("pointermove", (e) => { if (down) { g.lineWidth = 3; g.lineTo(e.offsetX, e.offsetY); g.stroke(); } });
  window.addEventListener("pointerup", () => (down = false));
}
function stampMiniCanvas(btn) { const c = getViewportCenterWorld(); addImageObject(btn.closest(".widget-box").querySelector("canvas").toDataURL("image/png"), c.x - 190, c.y - 130, 380, 260); }
function initDocCam(vid) { navigator.mediaDevices?.getUserMedia({ video: { facingMode: "environment" } }).then((s) => (vid.srcObject = s)).catch(() => showToast("Camera unavailable.")); }
function rotateCam(btn) { const v = btn.closest(".widget-box").querySelector("video"); v._rot = ((v._rot || 0) + 90) % 360; v.style.transform = `rotate(${v._rot}deg)`; }
function snapCamToBoard(btn) {
  const v = btn.closest(".widget-box").querySelector("video"), c = document.createElement("canvas"), ctr = getViewportCenterWorld();
  c.width = v.videoWidth || 640; c.height = v.videoHeight || 480;
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); addImageObject(c.toDataURL("image/png"), ctr.x - 320, ctr.y - 240, 640, 480);
}
function addMindNode(btn) {
  const txt = btn.previousElementSibling.value.trim() || "Topic", c = getViewportCenterWorld(); pushUndo();
  const obj = { id: uid(), kind: "text", x: c.x + (Math.random() - 0.5) * 200, y: c.y + (Math.random() - 0.5) * 160, text: txt, size: 32, banner: true };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function stampMathLine(len) {
  const c = getViewportCenterWorld(); pushUndo();
  const obj = { id: uid(), kind: "shape", shapeType: "line", x: c.x - len / 2, y: c.y, w: len, h: 0, color: APP.penColor, size: 4 };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function stampAngle(btn) {
  const deg = Number(btn.parentElement.querySelector("input").value), rad = (-deg * Math.PI) / 180, c = getViewportCenterWorld(); pushUndo();
  [
    { id: uid(), kind: "shape", shapeType: "line", x: c.x - 80, y: c.y + 40, w: 200, h: 0, color: APP.penColor, size: 4 },
    { id: uid(), kind: "shape", shapeType: "line", x: c.x - 80, y: c.y + 40, w: Math.cos(rad) * 200, h: Math.sin(rad) * 200, color: APP.penColor, size: 4 },
    { id: uid(), kind: "text", x: c.x - 35, y: c.y + 22, text: `${deg}°`, size: 28, color: "#ef4444", bold: true },
  ].forEach((o) => { pageNow().objects.push(o); emitBoard("add_object", { pageIndex: APP.currentPage, obj: o }); });
  render();
}
function stampCompassCircle(btn, deg) {
  const r = Number(btn.parentElement.querySelector("input").value), c = getViewportCenterWorld(); pushUndo();
  const obj = deg === 360
    ? { id: uid(), kind: "shape", shapeType: "circle", x: c.x - r, y: c.y - r, w: r * 2, h: r * 2, color: APP.penColor, size: 3, extra: "radius" }
    : { id: uid(), kind: "stroke", penStyle: "marker", color: APP.penColor, size: 3, points: Array.from({ length: 30 }, (_, i) => ({ x: c.x + Math.cos((i / 29) * 2.1) * r, y: c.y - Math.sin((i / 29) * 2.1) * r })) };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function plotMathFunc(btn) {
  try {
    const fn = new Function("x", `return ${btn.previousElementSibling.value};`), c = getViewportCenterWorld(), pts = [];
    for (let x = -280; x <= 280; x += 6) { const y = fn(x / 30); if (isFinite(y)) pts.push({ x: c.x + x, y: c.y - y }); }
    pushUndo();
    [
      { id: uid(), kind: "shape", shapeType: "arrow", x: c.x - 320, y: c.y, w: 640, h: 0, color: "#94a3b8", size: 2 },
      { id: uid(), kind: "shape", shapeType: "arrow", x: c.x, y: c.y + 290, w: 0, h: -580, color: "#94a3b8", size: 2 },
      { id: uid(), kind: "stroke", penStyle: "marker", color: "#ef4444", size: 4, points: pts },
    ].forEach((o) => { pageNow().objects.push(o); emitBoard("add_object", { pageIndex: APP.currentPage, obj: o }); });
    render();
  } catch { showToast("Invalid math expression."); }
}
function stampFormula(btn) {
  const c = getViewportCenterWorld();
  const obj = { id: uid(), kind: "text", x: c.x - 120, y: c.y, text: btn.previousElementSibling.value, size: 44, color: APP.penColor, font: "Georgia", italic: true };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function updateCircuit(el) {
  const b = el.closest(".widget-box"), V = Number(b.querySelector(".c-v").value), R = Number(b.querySelector(".c-r").value), on = b.querySelector(".c-sw").checked;
  const I = on ? (V / R).toFixed(2) : "0.00";
  b.querySelector(".c-read").textContent = `${V}V | ${R}Ω | I = ${I} A`;
  b.querySelector(".c-bulb").style.filter = on ? `drop-shadow(0 0 ${Math.min(28, Number(I) * 14)}px #fde047)` : "grayscale(1) opacity(0.3)";
}
function drawResultantForce(btn) {
  const b = btn.closest(".widget-box"), c = getViewportCenterWorld();
  const [x1, y1] = b.querySelector(".v1").value.split(",").map(Number), [x2, y2] = b.querySelector(".v2").value.split(",").map(Number);
  pushUndo();
  [
    { id: uid(), kind: "shape", shapeType: "arrow", x: c.x, y: c.y, w: x1, h: y1, color: "#3b82f6", size: 4 },
    { id: uid(), kind: "shape", shapeType: "arrow", x: c.x, y: c.y, w: x2, h: y2, color: "#22c55e", size: 4 },
    { id: uid(), kind: "shape", shapeType: "arrow", x: c.x, y: c.y, w: x1 + x2, h: y1 + y2, color: "#ef4444", size: 5 },
  ].forEach((o) => { pageNow().objects.push(o); emitBoard("add_object", { pageIndex: APP.currentPage, obj: o }); });
  render();
}
function stampElement(sym, num) {
  const c = getViewportCenterWorld();
  const obj = { id: uid(), kind: "text", x: c.x, y: c.y, text: `${num} ${sym}`, size: 48, banner: true };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function drawBohr(sel) {
  const [zStr, sym] = sel.value.split(","), Z = Number(zStr);
  const g = sel.parentElement.querySelector(".bohr-c").getContext("2d"); g.clearRect(0, 0, 200, 200);
  g.fillStyle = "#ef4444"; g.beginPath(); g.arc(100, 100, 18, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#fff"; g.font = "bold 13px Arial"; g.textAlign = "center"; g.fillText(`+${Z} ${sym}`, 100, 105);
  let rem = Z;
  [2, 8, 8, 2].forEach((cap, idx) => {
    if (rem <= 0) return;
    const count = Math.min(rem, cap); rem -= count; const r = 34 + idx * 18;
    g.strokeStyle = "#38bdf8"; g.beginPath(); g.arc(100, 100, r, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      g.fillStyle = "#fde047"; g.beginPath(); g.arc(100 + Math.cos(a) * r, 100 + Math.sin(a) * r, 4, 0, Math.PI * 2); g.fill();
    }
  });
}
function toggleFlame(btn) { const b = btn.closest(".widget-box"); b._flame = !b._flame; renderChemLab(btn); }
function renderChemLab(el) {
  const b = el.closest(".widget-box"), g = b.querySelector(".chem-c").getContext("2d");
  const tilt = Number(b.querySelector(".ch-tilt").value), lvl = Number(b.querySelector(".ch-lvl").value), col = b.querySelector(".ch-col").value;
  g.clearRect(0, 0, 200, 170); g.save(); g.translate(95, 95); g.rotate((tilt * Math.PI) / 180);
  g.fillStyle = col; const lh = (lvl / 100) * 68; g.fillRect(-26, 36 - lh, 52, lh);
  g.strokeStyle = "#e2e8f0"; g.lineWidth = 3; g.strokeRect(-28, -36, 56, 74); g.restore();
  if (tilt > 42) { g.strokeStyle = col; g.lineWidth = 6; g.beginPath(); g.moveTo(125, 70); g.quadraticCurveTo(155, 110, 160, 165); g.stroke(); }
  if (b._flame) { g.fillStyle = "#f97316"; g.beginPath(); g.arc(95, 150, 10, 0, Math.PI * 2); g.fill(); }
}
function captureBoardSnip() {
  const c = getViewportCenterWorld();
  addImageObject(mainCanvas.toDataURL("image/png"), c.x - 240, c.y - 135, 480, 270);
  showToast("Snapshot inserted!");
}

/* ============================================================================
   9. UNIVERSAL IMPORT, AUTO-FIT INFINITE EXPORT, PAGE MANAGER & RECORDER
   ============================================================================ */
async function handleUniversalImport(e) {
  const file = e.target.files[0]; if (!file) return;
  const ext = file.name.split(".").pop().toLowerCase(); closePopups();
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) {
    const r = new FileReader();
    r.onload = () => {
      const c = getViewportCenterWorld();
      addImageObject(r.result, c.x - 450, c.y - 280, 900, 560);
      APP.splitSlides.push(`<img src="${r.result}" />`);
    };
    r.readAsDataURL(file);
  } else if (ext === "pdf") {
    showToast("Rendering PDF pages...");
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const newPages = []; APP.splitSlides = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 25); i++) {
      const p = await pdf.getPage(i), vp = p.getViewport({ scale: 1.5 });
      const tc = document.createElement("canvas"); tc.width = vp.width; tc.height = vp.height;
      await p.render({ canvasContext: tc.getContext("2d"), viewport: vp }).promise;
      const url = tc.toDataURL("image/jpeg", 0.85);
      APP.splitSlides.push(`<img src="${url}" />`);
      newPages.push({ id: uid(), title: `${file.name} p.${i}`, group: "PDF", bgType: "image", bgValue: url, objects: [] });
    }
    APP.pages.push(...newPages); APP.currentPage = APP.pages.length - newPages.length;
    emitBoard("replace_all_pages", { pages: APP.pages, current_page: APP.currentPage }); updatePageCounter(); resetView();
  } else if (ext === "pptx" || ext === "ppt") {
    const fd = new FormData(); fd.append("file", file);
    const data = await (await fetch("/api/parse/pptx", { method: "POST", body: fd })).json();
    if (!data.ok) return showToast("PPTX parse failed");
    APP.splitSlides = [];
    data.slides.forEach((s) => {
      const objs = [{ id: uid(), kind: "text", x: 100, y: 120, text: s.title, size: 46, color: "#111827", bold: true }, { id: uid(), kind: "text", x: 100, y: 210, text: s.body, size: 28, color: "#1e293b" }];
      if (s.images[0]) objs.push({ id: uid(), kind: "image", x: 940, y: 180, w: 540, h: 400, src: s.images[0] });
      APP.pages.push({ id: uid(), title: s.title.slice(0, 18), group: "PPT", bgType: "solid", bgValue: "#f8fafc", objects: objs });
      APP.splitSlides.push(`<div style="text-align:left"><h3>${escapeHtml(s.title)}</h3><pre style="white-space:pre-wrap">${escapeHtml(s.body)}</pre></div>`);
    });
    APP.currentPage = APP.pages.length - data.slides.length;
    emitBoard("replace_all_pages", { pages: APP.pages, current_page: APP.currentPage });
    document.getElementById("pptBar").classList.remove("hidden"); updatePageCounter(); resetView();
  } else if (ext === "docx") {
    const fd = new FormData(); fd.append("file", file);
    const data = await (await fetch("/api/parse/docx", { method: "POST", body: fd })).json();
    if (!data.ok) return showToast("DOCX parse failed");
    APP.splitSlides = [];
    data.pages.forEach((txt, i) => {
      APP.pages.push({ id: uid(), title: `DOCX ${i + 1}`, group: "Word", bgType: "solid", bgValue: "#f7f3e6", objects: [{ id: uid(), kind: "text", x: 90, y: 110, text: txt, size: 26, color: "#0f172a" }] });
      APP.splitSlides.push(`<div style="text-align:left;white-space:pre-wrap">${escapeHtml(txt)}</div>`);
    });
    APP.currentPage = APP.pages.length - data.pages.length;
    emitBoard("replace_all_pages", { pages: APP.pages, current_page: APP.currentPage }); updatePageCounter(); resetView();
  } else if (ext === "txt") {
    const c = getViewportCenterWorld();
    const obj = { id: uid(), kind: "text", x: c.x - 250, y: c.y - 120, text: (await file.text()).slice(0, 1200), size: 28, color: APP.penColor };
    pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
  } else if (["mp4", "webm", "mp3", "wav"].includes(ext)) {
    const url = URL.createObjectURL(file), w = document.createElement("div");
    w.className = "widget-box"; w.style.left = "200px"; w.style.top = "140px";
    w.innerHTML = `<div class="widget-head"><span>${escapeHtml(file.name)}</span><button onclick="this.closest('.widget-box').remove()">✕</button></div>
      <div class="widget-body">${ext === "mp4" || ext === "webm" ? `<video src="${url}" controls style="width:420px"></video>` : `<audio src="${url}" controls></audio>`}</div>`;
    makeDraggable(w); document.getElementById("widgetsLayer").appendChild(w);
  }
  e.target.value = "";
}
function addImageObject(src, x, y, w, h) {
  pushUndo(); const obj = { id: uid(), kind: "image", src, x, y, w, h };
  pageNow().objects.push(obj); emitBoard("add_object", { pageIndex: APP.currentPage, obj }); render();
}
function closePPTMode() { document.getElementById("pptBar").classList.add("hidden"); }

// Auto-Fit Infinite Board Snapshot per Page (captures all strokes even far outside initial view!)
function renderPageForExport(page) {
  const exp = document.createElement("canvas"); exp.width = 1600; exp.height = 900;
  const eg = exp.getContext("2d");
  const ink = document.createElement("canvas"); ink.width = 1600; ink.height = 900;
  const ig = ink.getContext("2d");

  let minX = 0, minY = 0, maxX = 1600, maxY = 900;
  page.objects.filter((o) => o.kind !== "erase").forEach((o) => {
    const b = getBounds(o);
    minX = Math.min(minX, b.x - 40); minY = Math.min(minY, b.y - 40);
    maxX = Math.max(maxX, b.x + b.w + 40); maxY = Math.max(maxY, b.y + b.h + 40);
  });
  const bw = maxX - minX, bh = maxY - minY;
  const scale = Math.min(1600 / bw, 900 / bh);
  const ox = (1600 - bw * scale) / 2 - minX * scale;
  const oy = (900 - bh * scale) / 2 - minY * scale;

  eg.fillStyle = page.bgType === "solid" ? (page.bgValue === "#86b94c" ? "#1f3d2f" : page.bgValue) : "#131c2b";
  eg.fillRect(0, 0, 1600, 900);
  if (page.bgType === "image") {
    const img = getCachedImg(page.bgValue);
    if (img.complete) eg.drawImage(img, ox, oy, 1600 * scale, 900 * scale);
  }

  ig.setTransform(scale, 0, 0, scale, ox, oy);
  page.objects.forEach((o) => (o.kind === "erase" ? drawErasePath(ig, o) : drawObject(ig, o)));
  eg.drawImage(ink, 0, 0);
  return exp.toDataURL("image/png");
}
function renderAllPagesToDataURLs() { return APP.pages.map((p) => renderPageForExport(p)); }
function exportCurrentPNG() { const a = document.createElement("a"); a.href = renderPageForExport(pageNow()); a.download = `Board_P${APP.currentPage + 1}.png`; a.click(); closePopups(); }
function exportAllPDF() {
  if (!window.jspdf) return;
  const { jsPDF } = window.jspdf, pdf = new jsPDF({ orientation: "landscape", unit: "px", format: [1600, 900] });
  renderAllPagesToDataURLs().forEach((img, i) => { if (i > 0) pdf.addPage([1600, 900], "landscape"); pdf.addImage(img, "PNG", 0, 0, 1600, 900); });
  pdf.save(`NoteBoard_${APP.pin}.pdf`); closePopups();
}
async function exportOffice(fmt) {
  showToast(`Exporting .${fmt}...`);
  const res = await fetch(`/api/export/${fmt}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ images: renderAllPagesToDataURLs() }) });
  if (!res.ok) return showToast("Export failed");
  const a = document.createElement("a"); a.href = URL.createObjectURL(await res.blob()); a.download = `NoteBoard.${fmt}`; a.click(); closePopups();
}
function saveProjectFile() { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify({ version: 3, pages: APP.pages })], { type: "application/json" })); a.download = `Board_${APP.pin}.enb.json`; a.click(); closePopups(); }
function handleOpenProject(e) {
  const f = e.target.files[0]; if (!f) return;
  f.text().then((t) => { const d = JSON.parse(t); if (d.pages?.length) { APP.pages = d.pages; APP.currentPage = 0; emitBoard("replace_all_pages", { pages: APP.pages, current_page: 0 }); updatePageCounter(); resetView(); } });
}
function newBlankBoard() { APP.pages = [{ id: uid(), title: "Page 1", group: "Default", bgType: "solid", bgValue: "#1f3d2f", objects: [] }]; APP.currentPage = 0; emitBoard("replace_all_pages", { pages: APP.pages, current_page: 0 }); updatePageCounter(); resetView(); closePopups(); }
function saveLocalRecovery() { try { localStorage.setItem("noteboard_autosave", JSON.stringify(APP.pages)); } catch {} }
function restoreLocalRecovery() { const r = localStorage.getItem("noteboard_autosave"); if (!r) return showToast("No backup found"); APP.pages = JSON.parse(r); APP.currentPage = 0; emitBoard("replace_all_pages", { pages: APP.pages, current_page: 0 }); updatePageCounter(); resetView(); closePopups(); }

function addPage() {
  const np = { id: uid(), title: `Page ${APP.pages.length + 1}`, group: pageNow().group || "Default", bgType: pageNow().bgType, bgValue: pageNow().bgValue, objects: [] };
  APP.pages.splice(APP.currentPage + 1, 0, np); APP.currentPage++; emitBoard("add_page", { index: APP.currentPage, page: np }); updatePageCounter(); resetView();
}
function duplicateCurrentPage() {
  const cp = JSON.parse(JSON.stringify(pageNow())); cp.id = uid(); cp.title += " (Copy)";
  APP.pages.splice(APP.currentPage + 1, 0, cp); APP.currentPage++; emitBoard("add_page", { index: APP.currentPage, page: cp }); renderPageManager(); updatePageCounter(); render();
}
function prevPage() { if (APP.currentPage > 0) switchPage(APP.currentPage - 1); }
function nextPage() { if (APP.currentPage < APP.pages.length - 1) switchPage(APP.currentPage + 1); }
function switchPage(i) { APP.currentPage = i; APP.selectedId = null; playFlipSound(document.getElementById("flipSoundSel").value); emitBoard("switch_page", { pageIndex: i }); updatePageCounter(); render(); }
function updatePageCounter() { document.getElementById("pageCounter").textContent = `${APP.currentPage + 1}/${APP.pages.length}`; }
function togglePageManager(force) {
  const el = document.getElementById("pageManager"), show = typeof force === "boolean" ? force : el.classList.contains("hidden");
  el.classList.toggle("hidden", !show); if (show) renderPageManager();
}
function setPMView(v) { APP.pmView = v; renderPageManager(); }
function addPageGroup() { const g = prompt("Group Name:"); if (g) { pageNow().group = g; renderPageManager(); } }
function playFlipSound(type) {
  if (!type || type === "none") return;
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)(), osc = ac.createOscillator(), g = ac.createGain();
    osc.frequency.value = type === "bell" ? 880 : type === "chime" ? 1174 : 420;
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.25);
    osc.connect(g); g.connect(ac.destination); osc.start(); osc.stop(ac.currentTime + 0.26);
  } catch {}
}
function renderPageManager() {
  const list = document.getElementById("pmList"); list.className = `pm-list ${APP.pmView}`;
  list.innerHTML = APP.pages.map((p, i) => `
    <div class="pm-card ${i === APP.currentPage ? "active" : ""}" onclick="switchPage(${i}); togglePageManager(false)">
      <div style="font-weight:800;font-size:14px">${i + 1}. ${escapeHtml(p.title || "Page")}</div>
      <div class="muted">${escapeHtml(p.group || "Default")} • ${p.objects.length} items</div>
      ${APP.pages.length > 1 ? `<button class="btn-danger" style="padding:3px 8px;font-size:11px" onclick="event.stopPropagation(); deletePage(${i})">Delete</button>` : ""}
    </div>`).join("");
}
function deletePage(i) {
  if (APP.pages.length <= 1) return;
  APP.pages.splice(i, 1); APP.currentPage = Math.max(0, Math.min(APP.currentPage, APP.pages.length - 1));
  emitBoard("delete_page", { pageIndex: i }); renderPageManager(); updatePageCounter(); render();
}

function toggleRoamMap(show) { document.getElementById("roamMiniMap").classList.toggle("hidden", !show); }
function toggleSplitScreen() {
  document.getElementById("splitLeftPane").classList.toggle("hidden");
  updateSplitViewer();
  setTimeout(resizeCanvases, 30);
}
function splitPrev() { if (APP.splitIdx > 0) { APP.splitIdx--; updateSplitViewer(); } }
function splitNext() { if (APP.splitIdx < APP.splitSlides.length - 1) { APP.splitIdx++; updateSplitViewer(); } }
function updateSplitViewer() {
  if (!APP.splitSlides.length) return;
  document.getElementById("splitViewer").innerHTML = APP.splitSlides[APP.splitIdx];
  document.getElementById("splitCounter").textContent = `${APP.splitIdx + 1}/${APP.splitSlides.length}`;
}

async function toggleDesktopMode() {
  const vid = document.getElementById("desktopShareVideo");
  if (APP.desktopStream) {
    APP.desktopStream.getTracks().forEach((t) => t.stop()); APP.desktopStream = null; vid.classList.add("hidden"); render(); return;
  }
  try {
    APP.desktopStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
    vid.srcObject = APP.desktopStream; vid.classList.remove("hidden");
    APP.desktopStream.getVideoTracks()[0].onended = () => toggleDesktopMode(); render();
  } catch { showToast("Screen share cancelled."); }
}

async function toggleLectureRecord() {
  const btn = document.getElementById("btnRecord");
  if (APP.mediaRecorder && APP.mediaRecorder.state === "recording") {
    APP.mediaRecorder.stop(); btn.classList.remove("recording"); btn.textContent = "⏺ Rec"; return;
  }
  try {
    let stream = mainCanvas.captureStream(30);
    try { const mic = await navigator.mediaDevices.getUserMedia({ audio: true }); stream = new MediaStream([...stream.getVideoTracks(), ...mic.getAudioTracks()]); } catch {}
    APP.recordedChunks = [];
    APP.mediaRecorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    APP.mediaRecorder.ondataavailable = (e) => e.data.size && APP.recordedChunks.push(e.data);
    APP.mediaRecorder.onstop = () => {
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(APP.recordedChunks, { type: "video/webm" }));
      a.download = `Lecture_${APP.pin}.webm`; a.click(); showToast("Recording saved!");
    };
    APP.mediaRecorder.start(); btn.classList.add("recording"); btn.textContent = "⏹ Stop";
  } catch { showToast("Recording unsupported."); }
}

window.addEventListener("keydown", (e) => {
  if (!APP.pin || ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
  if (e.code === "Space") { e.preventDefault(); APP.spaceDown = true; mainCanvas.style.cursor = "grab"; }
  else if (e.ctrlKey && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
  else if (e.ctrlKey && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
  else if (e.altKey && e.key.toLowerCase() === "p") setTool("pen");
  else if (e.altKey && e.key.toLowerCase() === "e") setTool("eraser");
  else if (e.altKey && e.key.toLowerCase() === "s") setTool("select");
  else if (e.altKey && e.key.toLowerCase() === "m") setTool("roam");
  else if (e.key === "=" || e.key === "+") zoomStep(0.15);
  else if (e.key === "-") zoomStep(-0.15);
  else if (e.key === "0") resetView();
  else if (e.key === "ArrowLeft") prevPage();
  else if (e.key === "ArrowRight") nextPage();
  else if (e.key === "Delete" && APP.selectedId) objAction("delete");
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") { APP.spaceDown = false; mainCanvas.style.cursor = APP.tool === "roam" ? "grab" : "crosshair"; }
});

function uid() { return Math.random().toString(36).slice(2, 10); }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m])); }
function showToast(msg) {
  const t = document.getElementById("toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(t._tm); t._tm = setTimeout(() => t.classList.add("hidden"), 2600);
}
function startClock() {
  const tick = () => { const d = new Date(); document.getElementById("liveClock").textContent = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  tick(); setInterval(tick, 15000);
}
