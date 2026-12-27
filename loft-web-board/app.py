import base64
import hmac
import io
import os
import random
import secrets
import time
from flask import Flask, jsonify, render_template, request, send_file
from flask_socketio import SocketIO, emit, join_room, leave_room
from docx import Document
from docx.shared import Inches as DocxInches
from pptx import Presentation
from pptx.util import Inches as PptxInches

app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", secrets.token_hex(32))
app.config["MAX_CONTENT_LENGTH"] = 50 * 1024 * 1024  # 50 MB upload limit

# Change ADMIN_PASSWORD in Render Environment Variables for production security
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "Admin@2026")

socketio = SocketIO(
    app,
    cors_allowed_origins="*",
    async_mode="gevent",
    max_http_buffer_size=50 * 1024 * 1024,
    ping_timeout=60,
    ping_interval=25,
)

# In-memory room store (isolated per 4-digit PIN)
ROOMS = {}
# Session tracking: sid -> {"pin": str, "name": str, "is_admin": bool}
SID_MAP = {}
# Admin auth tokens: token -> expiry_timestamp
ADMIN_TOKENS = {}
# Brute-force protection: ip -> {"fails": int, "blocked_until": float}
LOGIN_ATTEMPTS = {}


def generate_pin():
    for _ in range(500):
        pin = f"{random.randint(1000, 9999)}"
        if pin not in ROOMS:
            return pin
    return f"{random.randint(10000, 99999)}"


def default_page():
    return {
        "id": secrets.token_hex(4),
        "title": "Page 1",
        "group": "Default",
        "bgType": "solid",
        "bgValue": "#86b94c",  # Classic LOFT Note 3 green board
        "objects": [],
        "transition": "none",
        "sound": "none",
    }


def verify_admin_token(token):
    if not token:
        return False
    exp = ADMIN_TOKENS.get(token)
    if not exp or time.time() > exp:
        ADMIN_TOKENS.pop(token, None)
        return False
    return True


def get_rooms_summary():
    summary = []
    now = time.time()
    for pin, room in list(ROOMS.items()):
        regular_users = [u for u in room["users"].values() if not u.get("is_admin")]
        summary.append({
            "pin": pin,
            "teacher_name": room["teacher_name"],
            "active_users": len(regular_users),
            "user_names": [u["name"] for u in regular_users],
            "pages": len(room["pages"]),
            "current_page": room["current_page"] + 1,
            "locked": room["locked"],
            "uptime_min": max(0, int((now - room["created_at"]) // 60)),
            "last_active": int(now - room["last_active"]),
        })
    summary.sort(key=lambda x: x["active_users"], reverse=True)
    return summary


def broadcast_admin_update():
    socketio.emit("admin_rooms_update", {"rooms": get_rooms_summary()}, to="admin_watchers")


def cleanup_stale_rooms():
    now = time.time()
    stale = [
        pin for pin, r in ROOMS.items()
        if len(r["users"]) == 0 and (now - r["last_active"]) > 1800  # 30 mins empty
    ]
    for pin in stale:
        ROOMS.pop(pin, None)


# ---------------- HTTP ROUTES ----------------

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/health")
def health():
    cleanup_stale_rooms()
    return jsonify({
        "status": "ok",
        "active_rooms": len(ROOMS),
        "timestamp": int(time.time()),
    }), 200


@app.route("/api/admin/login", methods=["POST"])
def admin_login():
    ip = request.headers.get("X-Forwarded-For", request.remote_addr or "unknown").split(",")[0].strip()
    now = time.time()
    rec = LOGIN_ATTEMPTS.get(ip, {"fails": 0, "blocked_until": 0})

    if now < rec["blocked_until"]:
        wait_sec = int(rec["blocked_until"] - now)
        return jsonify({"ok": False, "error": f"Too many attempts. Try again in {wait_sec}s."}), 429

    data = request.get_json(silent=True) or {}
    password = str(data.get("password", ""))

    if hmac.compare_digest(password, ADMIN_PASSWORD):
        LOGIN_ATTEMPTS.pop(ip, None)
        token = secrets.token_urlsafe(32)
        ADMIN_TOKENS[token] = now + 8 * 3600  # Valid 8 hours
        return jsonify({"ok": True, "token": token, "rooms": get_rooms_summary()})

    rec["fails"] += 1
    if rec["fails"] >= 5:
        rec["blocked_until"] = now + 60
        rec["fails"] = 0
    LOGIN_ATTEMPTS[ip] = rec
    return jsonify({"ok": False, "error": "Invalid admin password."}), 401


@app.route("/api/admin/rooms", methods=["GET"])
def admin_rooms():
    token = request.headers.get("X-Admin-Token", "")
    if not verify_admin_token(token):
        return jsonify({"ok": False, "error": "Unauthorized"}), 401
    cleanup_stale_rooms()
    return jsonify({"ok": True, "rooms": get_rooms_summary()})


@app.route("/api/admin/close_room", methods=["POST"])
def admin_close_room():
    token = request.headers.get("X-Admin-Token", "")
    if not verify_admin_token(token):
        return jsonify({"ok": False, "error": "Unauthorized"}), 401
    pin = str((request.get_json(silent=True) or {}).get("pin", "")).strip()
    if pin in ROOMS:
        socketio.emit("room_closed_by_admin", {"pin": pin}, to=pin)
        ROOMS.pop(pin, None)
        broadcast_admin_update()
    return jsonify({"ok": True})


@app.route("/api/parse/pptx", methods=["POST"])
def parse_pptx():
    file = request.files.get("file")
    if not file:
        return jsonify({"ok": False, "error": "No file uploaded"}), 400
    try:
        prs = Presentation(io.BytesIO(file.read()))
        slides_out = []
        for idx, slide in enumerate(prs.slides, start=1):
            texts = []
            images = []
            for shape in slide.shapes:
                if shape.has_text_frame and shape.text_frame.text.strip():
                    texts.append(shape.text_frame.text.strip())
                if shape.shape_type == 13:  # PICTURE
                    blob = shape.image.blob
                    ext = shape.image.ext or "png"
                    b64 = base64.b64encode(blob).decode("utf-8")
                    images.append(f"data:image/{ext};base64,{b64}")
            slides_out.append({
                "index": idx,
                "title": texts[0] if texts else f"Slide {idx}",
                "body": "\n".join(texts[1:]) if len(texts) > 1 else "",
                "images": images[:3],
            })
        return jsonify({"ok": True, "slides": slides_out})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500


@app.route("/api/parse/docx", methods=["POST"])
def parse_docx():
    file = request.files.get("file")
    if not file:
        return jsonify({"ok": False, "error": "No file uploaded"}), 400
    try:
        doc = Document(io.BytesIO(file.read()))
        chunks = []
        current = []
        char_count = 0
        for p in doc.paragraphs:
            t = p.text.strip()
            if not t:
                continue
            current.append(t)
            char_count += len(t)
            if char_count > 900:
                chunks.append("\n\n".join(current))
                current = []
                char_count = 0
        if current:
            chunks.append("\n\n".join(current))
        if not chunks:
            chunks = ["(Empty DOCX document)"]
        return jsonify({"ok": True, "pages": chunks})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500


@app.route("/api/export/pptx", methods=["POST"])
def export_pptx():
    data = request.get_json(silent=True) or {}
    images = data.get("images", [])
    if not images:
        return jsonify({"ok": False, "error": "No pages provided"}), 400
    prs = Presentation()
    prs.slide_width = PptxInches(13.333)
    prs.slide_height = PptxInches(7.5)
    blank_layout = prs.slide_layouts[6]
    for data_url in images:
        if "," in data_url:
            data_url = data_url.split(",", 1)[1]
        img_bytes = io.BytesIO(base64.b64decode(data_url))
        slide = prs.slides.add_slide(blank_layout)
        slide.shapes.add_picture(img_bytes, PptxInches(0), PptxInches(0), width=PptxInches(13.333), height=PptxInches(7.5))
    out = io.BytesIO()
    prs.save(out)
    out.seek(0)
    return send_file(out, mimetype="application/vnd.openxmlformats-officedocument.presentationml.presentation", as_attachment=True, download_name="Whiteboard_Notes.pptx")


@app.route("/api/export/docx", methods=["POST"])
def export_docx():
    data = request.get_json(silent=True) or {}
    images = data.get("images", [])
    if not images:
        return jsonify({"ok": False, "error": "No pages provided"}), 400
    doc = Document()
    doc.add_heading("Whiteboard Class Notes", level=1)
    for idx, data_url in enumerate(images, start=1):
        if "," in data_url:
            data_url = data_url.split(",", 1)[1]
        img_bytes = io.BytesIO(base64.b64decode(data_url))
        doc.add_paragraph(f"Page {idx}")
        doc.add_picture(img_bytes, width=DocxInches(6.3))
    out = io.BytesIO()
    doc.save(out)
    out.seek(0)
    return send_file(out, mimetype="application/vnd.openxmlformats-officedocument.wordprocessingml.document", as_attachment=True, download_name="Whiteboard_Notes.docx")


# ---------------- SOCKET.IO EVENTS ----------------

@socketio.on("create_room")
def on_create_room(data):
    data = data or {}
    cleanup_stale_rooms()
    pin = generate_pin()
    teacher_name = (data.get("name") or f"Teacher Board #{len(ROOMS) + 1}").strip()[:32]
    sid = request.sid

    ROOMS[pin] = {
        "pin": pin,
        "teacher_name": teacher_name,
        "host_sid": sid,
        "locked": False,
        "created_at": time.time(),
        "last_active": time.time(),
        "current_page": 0,
        "pages": [default_page()],
        "users": {sid: {"name": teacher_name, "is_admin": False, "role": "host"}},
    }
    SID_MAP[sid] = {"pin": pin, "name": teacher_name, "is_admin": False}
    join_room(pin)

    emit("room_joined", {
        "pin": pin,
        "role": "host",
        "is_admin": False,
        "teacher_name": teacher_name,
        "locked": False,
        "current_page": 0,
        "pages": ROOMS[pin]["pages"],
        "users": [u["name"] for u in ROOMS[pin]["users"].values() if not u["is_admin"]],
    })
    broadcast_admin_update()


@socketio.on("join_room_pin")
def on_join_room_pin(data):
    data = data or {}
    pin = str(data.get("pin", "")).strip()
    admin_token = data.get("admin_token")
    is_admin = verify_admin_token(admin_token)
    sid = request.sid

    if pin not in ROOMS:
        emit("join_error", {"error": f"No active whiteboard found for PIN {pin}."})
        return

    room = ROOMS[pin]
    name = "Admin Monitor" if is_admin else (data.get("name") or "Phone / Co-Teacher").strip()[:30]
    role = "admin" if is_admin else "guest"

    room["users"][sid] = {"name": name, "is_admin": is_admin, "role": role}
    room["last_active"] = time.time()
    SID_MAP[sid] = {"pin": pin, "name": name, "is_admin": is_admin}
    join_room(pin)

    visible_users = [u["name"] for u in room["users"].values() if not u["is_admin"]]

    emit("room_joined", {
        "pin": pin,
        "role": role,
        "is_admin": is_admin,
        "teacher_name": room["teacher_name"],
        "locked": room["locked"],
        "current_page": room["current_page"],
        "pages": room["pages"],
        "users": visible_users,
    })

    if not is_admin:
        emit("users_update", {"users": visible_users}, to=pin)
    broadcast_admin_update()


@socketio.on("leave_room_pin")
def on_leave_room_pin(data):
    sid = request.sid
    info = SID_MAP.pop(sid, None)
    if not info:
        return
    pin = info["pin"]
    leave_room(pin)
    room = ROOMS.get(pin)
    if room:
        room["users"].pop(sid, None)
        room["last_active"] = time.time()
        visible_users = [u["name"] for u in room["users"].values() if not u["is_admin"]]
        if not info["is_admin"]:
            emit("users_update", {"users": visible_users}, to=pin)
        broadcast_admin_update()


@socketio.on("board_event")
def on_board_event(data):
    sid = request.sid
    info = SID_MAP.get(sid)
    if not info:
        return
    pin = info["pin"]
    room = ROOMS.get(pin)
    if not room:
        return

    # Enforce host lock (host and admin can always edit)
    user_rec = room["users"].get(sid, {})
    is_privileged = user_rec.get("role") in ("host", "admin")
    etype = data.get("type")
    payload = data.get("payload") or {}

    if room["locked"] and not is_privileged and etype != "request_sync":
        emit("toast", {"msg": "Board is currently View-Only (Locked by Host)."})
        return

    room["last_active"] = time.time()
    pidx = room["current_page"]

    if etype == "add_object":
        page_i = payload.get("pageIndex", pidx)
        if 0 <= page_i < len(room["pages"]):
            room["pages"][page_i]["objects"].append(payload["obj"])
    elif etype == "update_page_objects":
        page_i = payload.get("pageIndex", pidx)
        if 0 <= page_i < len(room["pages"]):
            room["pages"][page_i]["objects"] = payload["objects"]
    elif etype == "page_bg":
        page_i = payload.get("pageIndex", pidx)
        if 0 <= page_i < len(room["pages"]):
            room["pages"][page_i]["bgType"] = payload.get("bgType", "solid")
            room["pages"][page_i]["bgValue"] = payload.get("bgValue", "#86b94c")
    elif etype == "clear_page":
        page_i = payload.get("pageIndex", pidx)
        if 0 <= page_i < len(room["pages"]):
            room["pages"][page_i]["objects"] = [
                o for o in room["pages"][page_i]["objects"] if o.get("locked")
            ]
    elif etype == "add_page":
        new_p = payload.get("page") or default_page()
        insert_at = payload.get("index", len(room["pages"]))
        room["pages"].insert(insert_at, new_p)
        room["current_page"] = insert_at
        broadcast_admin_update()
    elif etype == "delete_page":
        page_i = payload.get("pageIndex", pidx)
        if len(room["pages"]) > 1 and 0 <= page_i < len(room["pages"]):
            room["pages"].pop(page_i)
            room["current_page"] = max(0, min(room["current_page"], len(room["pages"]) - 1))
            broadcast_admin_update()
    elif etype == "switch_page":
        page_i = payload.get("pageIndex", 0)
        if 0 <= page_i < len(room["pages"]):
            room["current_page"] = page_i
            broadcast_admin_update()
    elif etype == "replace_all_pages":
        pages = payload.get("pages")
        if pages:
            room["pages"] = pages
            room["current_page"] = min(payload.get("current_page", 0), len(pages) - 1)
            broadcast_admin_update()
    elif etype == "toggle_lock" and is_privileged:
        room["locked"] = bool(payload.get("locked"))
        broadcast_admin_update()

    emit("board_event", data, to=pin, include_self=False)


@socketio.on("cursor_move")
def on_cursor_move(data):
    sid = request.sid
    info = SID_MAP.get(sid)
    if not info or info["is_admin"]:
        return
    emit("cursor_move", {
        "sid": sid,
        "name": info["name"],
        "x": data.get("x", 0),
        "y": data.get("y", 0),
        "color": data.get("color", "#00f0ff"),
    }, to=info["pin"], include_self=False)


@socketio.on("admin_subscribe")
def on_admin_subscribe(data):
    token = (data or {}).get("token", "")
    if verify_admin_token(token):
        join_room("admin_watchers")
        emit("admin_rooms_update", {"rooms": get_rooms_summary()})


@socketio.on("disconnect")
def on_disconnect():
    sid = request.sid
    info = SID_MAP.pop(sid, None)
    if not info:
        return
    pin = info["pin"]
    room = ROOMS.get(pin)
    if room:
        room["users"].pop(sid, None)
        room["last_active"] = time.time()
        visible_users = [u["name"] for u in room["users"].values() if not u["is_admin"]]
        if not info["is_admin"]:
            emit("users_update", {"users": visible_users}, to=pin)
        broadcast_admin_update()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    socketio.run(app, host="0.0.0.0", port=port, debug=False)
