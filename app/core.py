import re
"""LiteGram core: Telethon client running on its own asyncio loop, exposed to the UI."""
import asyncio, base64, json, os, sqlite3, threading, time, traceback, webbrowser, mimetypes
from datetime import timezone, datetime

import sys, subprocess, tempfile
from version import VERSION, REPO
from telethon import TelegramClient, events, utils, functions, types
from telethon.errors import SessionPasswordNeededError, PhoneCodeInvalidError, PasswordHashInvalidError

APP = "LiteGram"
DATA = os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~/.config"), APP)
os.makedirs(os.path.join(DATA, "cache"), exist_ok=True)
CFG_PATH = os.path.join(DATA, "config.json")
LOG_PATH = os.path.join(DATA, "litegram.log")


def log(msg):
    try:
        if os.path.exists(LOG_PATH) and os.path.getsize(LOG_PATH) > 2_000_000:
            os.replace(LOG_PATH, LOG_PATH + ".1")
        with open(LOG_PATH, "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")
    except Exception:
        pass

DEFAULT_CFG = {
    "api_id": "", "api_hash": "",
    "proxy": {"enabled": True, "type": "http", "host": "127.0.0.1", "port": 7890, "user": "", "password": ""},
    "filters": {
        "enabled": True,
        "rules": [  # action: hide | collapse
            {"pattern": "广告", "regex": False, "action": "collapse"},
            {"pattern": "推广", "regex": False, "action": "collapse"},
            {"pattern": "代开|代充|刷单|博彩|USDT.{0,6}(兑换|收款)", "regex": True, "action": "hide"},
        ],
        "blocked_senders": [],  # [{id, name}]
        "whitelist": {"chats": [], "senders": [], "words": []},  # never filtered
        "hide_blocked": True,
    },
    "ghost": {"no_read": False, "no_typing": False, "offline": False},
    "antirecall": True,
    "translate_to": "zh-CN",
    "theme": "light", "accent": "#3b82f6", "notify": True, "notify_mentions": True, "auto_update": True, "auto_install": True, "dl_boost": 8, "autoclick": [], "cmt_filter": {"no_media_only": True, "no_channel": False, "no_media": False, "blur": True}, "time_seconds": False, "hide_all_folder": False, "screen_privacy": False,
    "ai": {"enabled": False, "provider": "jev", "base_url": "https://api.typesafe.ai/v1/systemone", "model": "jev-latest",
           "api_key": "", "use_proxy": True, "action": "collapse", "in_feed": True, "threshold": 0.7}, "close_to_tray": True, "send_translate_to": "en", "auto_tr_chats": [],
}


def load_cfg():
    cfg = json.loads(json.dumps(DEFAULT_CFG))
    try:
        with open(CFG_PATH, "r", encoding="utf-8") as f:
            saved = json.load(f)
        for k, v in saved.items():
            if isinstance(v, dict) and isinstance(cfg.get(k), dict):
                cfg[k].update(v)
            else:
                cfg[k] = v
    except Exception:
        pass
    return cfg


def save_cfg(cfg):
    with open(CFG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)


class Store:
    """Local message archive: powers anti-recall and edit history."""

    def __init__(self):
        self.db = sqlite3.connect(os.path.join(DATA, "archive.db"), check_same_thread=False)
        self.lock = threading.Lock()
        self.db.execute("CREATE TABLE IF NOT EXISTS msg(chat INTEGER, id INTEGER, data TEXT, deleted INTEGER DEFAULT 0,"
                        " edits TEXT DEFAULT '[]', PRIMARY KEY(chat,id))")
        try:
            self.db.execute("PRAGMA journal_mode=WAL"); self.db.execute("PRAGMA synchronous=NORMAL")
        except Exception: pass
        self.db.commit()

    def put_many(self, chat, ms):
        """One transaction for a whole page of messages (opening a chat used to do 50 separate commits)."""
        out = {}
        with self.lock:
            for m in ms: out[m["id"]] = self._put(chat, m)
            self.db.commit()
        return out

    def put(self, chat, m):
        with self.lock:
            r = self._put(chat, m); self.db.commit(); return r

    def _put(self, chat, m):
        if True:
            row = self.db.execute("SELECT data, edits FROM msg WHERE chat=? AND id=?", (chat, m["id"])).fetchone()
            if row:
                old = json.loads(row[0]); edits = json.loads(row[1])
                if old.get("text") != m.get("text") and old.get("text"):
                    edits.append({"text": old.get("text"), "date": old.get("edit_date") or old.get("date")})
                self.db.execute("UPDATE msg SET data=?, edits=? WHERE chat=? AND id=?",
                                (json.dumps(m, ensure_ascii=False), json.dumps(edits, ensure_ascii=False), chat, m["id"]))
            else:
                self.db.execute("INSERT INTO msg(chat,id,data) VALUES(?,?,?)", (chat, m["id"], json.dumps(m, ensure_ascii=False)))
            return edits if row else []

    def edits(self, chat, mid):
        with self.lock:
            row = self.db.execute("SELECT edits FROM msg WHERE chat=? AND id=?", (chat, mid)).fetchone()
        return json.loads(row[0]) if row else []

    def mark_deleted(self, chat, ids):
        with self.lock:
            hit = []
            for i in ids:
                if chat is None:
                    rows = self.db.execute("SELECT chat FROM msg WHERE id=? AND chat>0 OR id=? AND chat>-1000000000000 AND chat<0", (i, i)).fetchall()
                    for (c,) in rows:
                        self.db.execute("UPDATE msg SET deleted=1 WHERE chat=? AND id=?", (c, i)); hit.append((c, i))
                else:
                    cur = self.db.execute("UPDATE msg SET deleted=1 WHERE chat=? AND id=?", (chat, i))
                    if cur.rowcount: hit.append((chat, i))
            self.db.commit()
        return hit

    def deleted_between(self, chat, lo, hi):
        with self.lock:
            rows = self.db.execute("SELECT data, edits FROM msg WHERE chat=? AND deleted=1 AND id>=? AND id<=?", (chat, lo, hi)).fetchall()
        out = []
        for d, e in rows:
            m = json.loads(d); m["deleted"] = True; m["edited_count"] = len(json.loads(e)); out.append(m)
        return out


def _name(e):
    if e is None: return ""
    if isinstance(e, types.User):
        n = " ".join(x for x in [e.first_name, e.last_name] if x)
        return n or (e.username or "已注销账号")
    return getattr(e, "title", "") or ""


def _dt(d):
    if not d: return None
    if d.tzinfo is None: d = d.replace(tzinfo=timezone.utc)
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Core:
    def __init__(self):
        self.cfg = load_cfg()
        self.store = Store()
        self.loop = asyncio.new_event_loop()
        threading.Thread(target=self._run_loop, daemon=True).start()
        self.client = None
        self.window = None
        self.me = None
        self.entities = {}
        self._phone = None
        self._qr_task = None
        self._ghost_task = None
        self.muted = {}  # peer id -> effective mute (peer setting, else account default for its type)
        self.mute_defaults = {"user": False, "group": False, "channel": False}

    # ---------- plumbing ----------
    def _run_loop(self):
        asyncio.set_event_loop(self.loop)
        self.loop.run_forever()

    def run(self, coro, timeout=90):
        return asyncio.run_coroutine_threadsafe(coro, self.loop).result(timeout)

    def emit(self, kind, data):
        if self.window:
            try:
                self.window.evaluate_js("window.onCore && window.onCore(%s)" % json.dumps({"type": kind, "data": data}, ensure_ascii=False))
            except Exception:
                pass

    def safe(fn):
        def wrap(self, *a, **k):
            try:
                return {"ok": True, "data": fn(self, *a, **k)}
            except Exception as e:
                log(f"{fn.__name__} failed: {traceback.format_exc()}")
                return {"ok": False, "error": f"{type(e).__name__}: {e}"}
        wrap.__name__ = fn.__name__
        wrap.__wrapped__ = fn
        return wrap

    def _proxy(self):
        p = self.cfg.get("proxy") or {}
        if not p.get("enabled") or not p.get("host"):
            return None
        return {"proxy_type": p.get("type", "socks5"), "addr": p["host"], "port": int(p.get("port") or 0),
                "username": p.get("user") or None, "password": p.get("password") or None, "rdns": True}

    def _proxy_url(self):
        p = self.cfg.get("proxy") or {}
        if not p.get("enabled") or not p.get("host"): return None
        auth = f"{p['user']}:{p['password']}@" if p.get("user") else ""
        scheme = "socks5h" if p.get("type") == "socks5" else "http"
        return f"{scheme}://{auth}{p['host']}:{p['port']}"

    # ---------- config ----------
    def _make_client(self):
        return TelegramClient(os.path.join(DATA, "session"), int(self.cfg["api_id"]), self.cfg["api_hash"],
                              proxy=self._proxy(), device_model="LiteGram Desktop", system_version="Windows",
                              app_version="1.0", lang_code="zh", system_lang_code="zh-CN", connection_retries=3)

    @safe
    def get_state(self):
        return {"cfg": self.cfg, "has_api": bool(self.cfg.get("api_id") and self.cfg.get("api_hash")),
                "session": os.path.exists(os.path.join(DATA, "session.session"))}

    @safe
    def save_config(self, cfg):
        need_reconnect = any(k in cfg and cfg[k] != self.cfg.get(k) for k in ("proxy", "api_id", "api_hash"))
        self.cfg.update(cfg)
        save_cfg(self.cfg)
        if self.client and need_reconnect:
            self.run(self._disconnect()); self.client = None
            return {"reconnect": True}
        self._apply_ghost()
        return {"reconnect": False}

    async def _disconnect(self):
        # TelegramClient.disconnect() must run on the client's own loop (calling it from a
        # pywebview worker thread raises "There is no current event loop")
        if self.client:
            await self.client.disconnect()

    # ---------- connect / auth ----------
    @safe
    def connect(self):
        async def go():
            if self.client is None:
                self.client = self._make_client()
                self._register()
            if not self.client.is_connected():
                await asyncio.wait_for(self.client.connect(), 25)
            ok = await self.client.is_user_authorized()
            if ok:
                await self._after_login()
            return {"authorized": ok, "me": self._me_dict()}
        return self.run(go())

    async def _after_login(self):
        self.me = await self.client.get_me()
        await self._load_mute_defaults()
        self._apply_ghost()
        if not getattr(self, "_ac_task", None):
            self._ac_task = asyncio.ensure_future(self._autoclick_loop())

    # ---------- bot auto check-in: press a bot's button once a day ----------
    async def _autoclick_loop(self):
        await asyncio.sleep(20)
        while True:
            try:
                now = datetime.now(); today = now.strftime("%Y-%m-%d")
                for i, t in enumerate(list(self.cfg.get("autoclick") or [])):
                    if t.get("off") or t.get("last") == today: continue
                    hh, mm = (t.get("time") or "09:00").split(":")
                    if (now.hour, now.minute) < (int(hh), int(mm)): continue
                    res = await self._autoclick_do(t)
                    t["last"] = today; t["result"] = res.get("text", ""); t["ok"] = res.get("ok", False); t["at"] = now.strftime("%m-%d %H:%M")
                    save_cfg(self.cfg)
                    log(f"autoclick {t.get('title')}: {res}")
                    self.emit("autoclick", {"title": t.get("title"), **res})
                    if self.cfg.get("autoclick_notify", True):
                        try: self.toast(f"{t.get('title') or '机器人'} 自动签到" + ("" if res.get("ok") else "失败"), res.get("text", "")[:120], t.get("chat"))
                        except Exception: pass
                    await asyncio.sleep(3)
            except Exception as e:
                log(f"autoclick loop: {e}")
            await asyncio.sleep(60)

    def _find_button(self, m, kw):
        if not m or not m.buttons: return None
        for r, row in enumerate(m.buttons):
            for c, b in enumerate(row):
                txt = (b.text or "")
                if kw and kw in txt and not isinstance(b.button, types.KeyboardButtonUrl): return (r, c, txt)
        return None

    async def _autoclick_do(self, t):
        e = await self._entity(int(t["chat"])); kw = t.get("button") or "签到"
        async def try_recent():
            for m in await self.client.get_messages(e, limit=15):
                if m.out: continue
                hit = self._find_button(m, kw)
                if hit: return m, hit
            return None, None
        m, hit = await try_recent()
        if not hit:
            # the menu isn't on screen any more: ask for it again (usually /start), then look for the button
            await self.client.send_message(e, t.get("cmd") or "/start")
            for _ in range(10):
                await asyncio.sleep(1.5)
                m, hit = await try_recent()
                if hit: break
        if not hit: return {"ok": False, "text": f"没找到「{kw}」按钮"}
        r, c, label = hit
        reply_before = (await self.client.get_messages(e, limit=1))[0].id
        try:
            ans = await m.buttons[r][c].click()
        except Exception as ex:
            return {"ok": False, "text": f"点「{label}」失败：{ex}"}
        text = (getattr(ans, "message", None) or "").strip()
        if not text:
            await asyncio.sleep(2)
            new = [x for x in await self.client.get_messages(e, limit=5) if x.id > reply_before and not x.out]
            m2 = await self.client.get_messages(e, ids=m.id)
            text = (new[0].message if new else (m2.message if m2 and m2.edit_date else "")) or f"已点「{label}」"
        return {"ok": True, "text": text}

    @safe
    def autoclick_add(self, chat_id, title, button, cmd="/start", at="09:00"):
        lst = self.cfg.setdefault("autoclick", [])
        lst[:] = [x for x in lst if not (int(x["chat"]) == int(chat_id) and x.get("button") == button)]
        lst.append({"chat": int(chat_id), "title": title, "button": button, "cmd": cmd or "/start", "time": at or "09:00", "last": ""})
        save_cfg(self.cfg); return lst

    @safe
    def autoclick_remove(self, i):
        lst = self.cfg.setdefault("autoclick", [])
        if 0 <= int(i) < len(lst): lst.pop(int(i))
        save_cfg(self.cfg); return lst

    @safe
    def autoclick_update(self, i, patch):
        lst = self.cfg.setdefault("autoclick", [])
        lst[int(i)].update({k: v for k, v in patch.items() if k in ("time", "cmd", "button", "off")})
        save_cfg(self.cfg); return lst

    @safe
    def autoclick_now(self, i):
        t = self.cfg["autoclick"][int(i)]
        res = self.run(self._autoclick_do(t), 60)
        t["last"] = datetime.now().strftime("%Y-%m-%d"); t["result"] = res.get("text", ""); t["ok"] = res.get("ok", False); t["at"] = datetime.now().strftime("%m-%d %H:%M")
        save_cfg(self.cfg); return {**res, "list": self.cfg["autoclick"]}

    @staticmethod
    def _is_muted(settings):
        mu = getattr(settings, "mute_until", None)
        if mu is None: return None  # follows the account default
        if isinstance(mu, int): return mu > time.time()
        if mu.tzinfo is None: mu = mu.replace(tzinfo=timezone.utc)
        return mu > datetime.now(timezone.utc)

    async def _load_mute_defaults(self):
        for key, peer in (("user", types.InputNotifyUsers()), ("group", types.InputNotifyChats()), ("channel", types.InputNotifyBroadcasts())):
            try:
                st = await self.client(functions.account.GetNotifySettingsRequest(peer=peer))
                self.mute_defaults[key] = bool(self._is_muted(st))
            except Exception:
                pass

    def _mute_kind(self, e):
        if isinstance(e, types.Channel): return "channel" if e.broadcast else "group"
        if isinstance(e, types.Chat): return "group"
        return "user"

    def _effective_mute(self, settings, entity):
        m = self._is_muted(settings)
        return self.mute_defaults[self._mute_kind(entity)] if m is None else m

    async def _chat_muted(self, chat_id, chat=None):
        if chat_id in self.muted: return self.muted[chat_id]
        try:
            e = chat or await self._entity(chat_id)
            st = await self.client(functions.account.GetNotifySettingsRequest(
                peer=types.InputNotifyPeer(await self.client.get_input_entity(e))))
            self.muted[chat_id] = self._effective_mute(st, e)
        except Exception:
            return False
        return self.muted[chat_id]

    def _me_dict(self):
        if not self.me: return None
        return {"id": self.me.id, "name": _name(self.me), "username": self.me.username, "phone": self.me.phone}

    @safe
    def send_code(self, phone):
        self._phone = phone
        self.run(self.client.send_code_request(phone))
        return True

    @safe
    def sign_in(self, code):
        async def go():
            try:
                await self.client.sign_in(self._phone, code)
            except SessionPasswordNeededError:
                return {"need_password": True}
            except PhoneCodeInvalidError:
                raise Exception("验证码不对")
            await self._after_login()
            return {"me": self._me_dict()}
        return self.run(go())

    @safe
    def check_password(self, pw):
        async def go():
            try:
                await self.client.sign_in(password=pw)
            except PasswordHashInvalidError:
                raise Exception("两步验证密码不对")
            await self._after_login()
            return {"me": self._me_dict()}
        return self.run(go())

    @safe
    def start_qr(self):
        import qrcode, qrcode.image.svg

        async def go():
            qr = await self.client.qr_login()

            def svg(url):
                img = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathImage, box_size=10, border=1)
                return img.to_string(encoding="unicode")

            async def waiter():
                nonlocal qr
                for _ in range(20):
                    try:
                        await qr.wait(25)
                        await self._after_login()
                        self.emit("qr_done", {"me": self._me_dict()})
                        return
                    except asyncio.TimeoutError:
                        await qr.recreate()
                        self.emit("qr_update", {"svg": svg(qr.url)})
                    except SessionPasswordNeededError:
                        self.emit("qr_password", {})
                        return
                    except Exception as e:
                        self.emit("qr_error", {"error": str(e)})
                        return
            if self._qr_task: self._qr_task.cancel()
            self._qr_task = asyncio.ensure_future(waiter())
            return {"svg": svg(qr.url)}
        return self.run(go())

    @safe
    def logout(self):
        self.run(self.client.log_out())
        self.client = None; self.me = None
        return True

    # ---------- ghost mode ----------
    def _apply_ghost(self):
        g = self.cfg.get("ghost", {})
        if g.get("offline") and self.client and not self._ghost_task:
            async def loop():
                while self.cfg.get("ghost", {}).get("offline"):
                    try: await self.client(functions.account.UpdateStatusRequest(offline=True))
                    except Exception: pass
                    await asyncio.sleep(20)
                self._ghost_task = None
            self._ghost_task = asyncio.run_coroutine_threadsafe(loop(), self.loop)

    # ---------- serialization ----------
    def _media(self, m):
        if m.photo: return {"kind": "photo"}
        if m.sticker:
            alt = next((a.alt for a in m.sticker.attributes if isinstance(a, types.DocumentAttributeSticker)), "")
            mime = m.sticker.mime_type
            return {"kind": "sticker", "emoji": alt, "static": mime == "image/webp"}
        if m.gif: return {"kind": "gif"}
        if m.voice: return {"kind": "voice", "duration": getattr(m.file, "duration", 0)}
        if m.video_note: return {"kind": "round"}
        if m.video: return {"kind": "video", "name": m.file.name, "size": m.file.size, "duration": getattr(m.file, "duration", 0),
                            "w": getattr(m.file, "width", 0) or 0, "h": getattr(m.file, "height", 0) or 0}
        if m.audio: return {"kind": "audio", "name": m.file.title or m.file.name, "performer": m.file.performer, "size": m.file.size}
        if m.document: return {"kind": "file", "name": m.file.name or "文件", "size": m.file.size, "mime": m.file.mime_type}
        if m.geo: return {"kind": "geo", "lat": m.geo.lat, "long": m.geo.long}
        if m.poll: return {"kind": "poll", "q": getattr(m.poll.poll.question, "text", str(m.poll.poll.question))}
        if m.contact: return {"kind": "contact", "name": f"{m.contact.first_name} {m.contact.last_name}".strip(), "phone": m.contact.phone_number}
        if m.web_preview and isinstance(m.web_preview, types.WebPage):
            wp = m.web_preview
            return {"kind": "webpage", "site": wp.site_name, "title": wp.title, "desc": (wp.description or "")[:300], "url": wp.url}
        if m.media: return {"kind": "other", "name": type(m.media).__name__}
        return None

    def _msg(self, m):
        if isinstance(m, types.MessageService) or getattr(m, "action", None):
            return {"id": m.id, "service": True, "text": self._action_text(m), "date": _dt(m.date)}
        sender = m.sender
        if sender is not None and m.sender_id and m.sender_id not in self.entities:
            self.entities[m.sender_id] = sender
            self._sender_ctx = getattr(self, "_sender_ctx", {})
        if m.sender_id:
            self._sender_ctx = getattr(self, "_sender_ctx", {})
            self._sender_ctx.setdefault(m.sender_id, (utils.get_peer_id(m.peer_id), m.id))
        fwd = None
        if m.forward:
            f = m.forward
            fwd = _name(f.chat) or _name(f.sender) or f.from_name or "隐藏用户"
        buttons = []; kb = None; kb_hide = False
        rm = m.reply_markup
        if isinstance(rm, types.ReplyInlineMarkup):
            for row in rm.rows:
                buttons.append([{"text": b.text, "url": getattr(b, "url", None), "k": type(b).__name__.replace("KeyboardButton", "").lower() or "text",
                                 "q": getattr(b, "query", None)} for b in row.buttons])
        elif isinstance(rm, types.ReplyKeyboardMarkup):
            kb = {"rows": [[b.text for b in row.buttons] for row in rm.rows], "resize": bool(rm.resize),
                  "once": bool(rm.single_use), "placeholder": getattr(rm, "placeholder", None) or ""}
        elif isinstance(rm, types.ReplyKeyboardHide):
            kb_hide = True
        return {
            "id": m.id, "out": bool(m.out), "text": m.raw_text or "", "date": _dt(m.date), "edit_date": _dt(m.edit_date),
            "sender_id": m.sender_id, "sender": _name(sender) if sender else "", "post": bool(m.post),
            "reply_to": m.reply_to_msg_id, "fwd": fwd, "media": self._media(m), "views": m.views,
            "via_bot": bool(m.via_bot_id), "buttons": buttons, "kb": kb, "kb_hide": kb_hide, "grouped": m.grouped_id,
            "comments": (m.replies.replies if m.replies is not None and getattr(m.replies, "comments", False) else None),
            "entities": [{"t": type(e).__name__, "o": e.offset, "l": e.length, "u": getattr(e, "url", None)} for e in (m.entities or [])],
        }

    def _action_text(self, m):
        a = m.action
        n = _name(m.sender) if m.sender else ""
        mp = {
            "MessageActionChatAddUser": f"{n} 加入了群组", "MessageActionChatJoinedByLink": f"{n} 通过链接加入",
            "MessageActionChatDeleteUser": f"{n} 离开了群组", "MessageActionPinMessage": f"{n} 置顶了一条消息",
            "MessageActionChatEditTitle": f"{n} 修改群名为 {getattr(a, 'title', '')}", "MessageActionChatEditPhoto": f"{n} 更换了群头像",
            "MessageActionChannelCreate": "频道已创建", "MessageActionChatCreate": "群组已创建",
            "MessageActionPhoneCall": "通话", "MessageActionScreenshotTaken": f"{n} 截屏了",
        }
        return mp.get(type(a).__name__, type(a).__name__.replace("MessageAction", ""))

    def _dialog(self, d):
        e = d.entity
        kind = "user"
        if isinstance(e, types.User): kind = "bot" if e.bot else "user"
        elif isinstance(e, types.Channel): kind = "channel" if e.broadcast else "group"
        elif isinstance(e, types.Chat): kind = "group"
        self.entities[d.id] = e
        last = d.message
        lt = ""
        if last is not None:
            if isinstance(last, types.MessageService): lt = self._action_text(last)
            else:
                md = self._media(last)
                tag = {"photo": "[图片]", "sticker": "[贴纸]", "video": "[视频]", "voice": "[语音]", "file": "[文件]",
                       "gif": "[GIF]", "audio": "[音乐]", "round": "[视频消息]", "poll": "[投票]"}.get((md or {}).get("kind"), "")
                lt = (tag + " " + (last.raw_text or "")).strip()
            if kind == "group" and last.sender and not last.out and not isinstance(last, types.MessageService):
                lt = f"{_name(last.sender)}: {lt}"
            elif last.out and kind != "channel":
                lt = "你: " + lt
        return {"id": d.id, "title": d.name or _name(e), "kind": kind, "unread": d.unread_count,
                "mentions": d.unread_mentions_count, "read_max": getattr(d.dialog, "read_inbox_max_id", 0) or 0, "pinned": d.pinned, "archived": d.archived,
                "muted": self._dialog_muted(d),
                "last": lt[:120], "date": _dt(d.date), "has_photo": bool(getattr(e, "photo", None)) and not isinstance(getattr(e, "photo", None), (types.UserProfilePhotoEmpty, types.ChatPhotoEmpty)),
                "username": getattr(e, "username", None), "verified": bool(getattr(e, "verified", False)),
                "members": getattr(e, "participants_count", None), "online": self._status(e),
                "contact": bool(getattr(e, "contact", False)), "folder_id": d.folder_id,
                "unread_mark": bool(getattr(d.dialog, "unread_mark", False))}

    def _dialog_muted(self, d):
        m = self._effective_mute(d.dialog.notify_settings, d.entity)
        self.muted[d.id] = m
        return m

    def _status(self, e):
        s = getattr(e, "status", None)
        if isinstance(s, types.UserStatusOnline): return "在线"
        if isinstance(s, types.UserStatusOffline): return "last:" + _dt(s.was_online)
        if isinstance(s, types.UserStatusRecently): return "最近上线"
        return None

    # ---------- data ----------
    @safe
    def get_dialogs(self, archived=False, limit=120):
        async def go():
            t = time.time()
            ds = await self.client.get_dialogs(limit=limit, archived=archived)
            out = self._dialogs_safe(ds)
            log(f"get_dialogs archived={archived} limit={limit}: {len(out)} in {time.time()-t:.1f}s")
            if not archived:
                self._save_dialog_cache(out)
            return out
        return self.run(go(), 90)

    @safe
    def dialog_info(self, chat_id):
        """Minimal dialog entry for a chat that isn't in the loaded list yet (e.g. a new message arrived)."""
        async def go():
            e = await self._entity(chat_id)
            kind = "user"
            if isinstance(e, types.User): kind = "bot" if e.bot else "user"
            elif isinstance(e, types.Channel): kind = "channel" if e.broadcast else "group"
            elif isinstance(e, types.Chat): kind = "group"
            ph = getattr(e, "photo", None)
            # ask the server which folder this chat lives in, so a new message in an archived chat doesn't pop into "全部"
            archived, unread, mentions, pinned, read_max = False, 0, 0, False, 0
            try:
                r = await self.client(functions.messages.GetPeerDialogsRequest(peers=[types.InputDialogPeer(await self.client.get_input_entity(chat_id))]))
                if r.dialogs:
                    dd = r.dialogs[0]
                    archived = getattr(dd, "folder_id", None) == 1
                    unread = getattr(dd, "unread_count", 0) or 0; mentions = getattr(dd, "unread_mentions_count", 0) or 0
                    pinned = bool(getattr(dd, "pinned", False)); read_max = getattr(dd, "read_inbox_max_id", 0) or 0
            except Exception as ex: log(f"dialog_info folder {chat_id}: {ex}")
            return {"id": chat_id, "title": _name(e), "kind": kind, "unread": unread, "mentions": mentions, "pinned": pinned, "archived": archived, "folder_id": 1 if archived else 0, "read_max": read_max,
                    "muted": await self._chat_muted(chat_id, e), "last": "", "date": None,
                    "has_photo": bool(ph) and not isinstance(ph, (types.UserProfilePhotoEmpty, types.ChatPhotoEmpty)),
                    "username": getattr(e, "username", None), "verified": bool(getattr(e, "verified", False)),
                    "members": getattr(e, "participants_count", None), "online": self._status(e),
                    "contact": bool(getattr(e, "contact", False))}
        return self.run(go(), 30)

    @safe
    def fetch_dialogs(self, ids):
        """Like tdesktop's checkLoadMoreChatsLists: load chats a folder references that aren't in the list yet."""
        from telethon.tl.custom import Dialog
        async def go():
            out = []
            ids_ = [int(i) for i in ids][:500]
            for k in range(0, len(ids_), 90):
                peers = []
                for pid in ids_[k:k + 90]:
                    try:
                        ip = getattr(self, "_folder_inputs", {}).get(pid) or await self.client.get_input_entity(pid)
                        peers.append(types.InputDialogPeer(ip))
                    except Exception as e: log(f"fetch_dialogs input {pid}: {e}")
                if not peers: continue
                r = await self.client(functions.messages.GetPeerDialogsRequest(peers=peers))
                ents = {utils.get_peer_id(x): x for x in list(r.users) + list(r.chats)}
                msgs = {}
                for m in r.messages:
                    try:
                        m._finish_init(self.client, ents, None)
                        msgs[(utils.get_peer_id(m.peer_id), m.id)] = m
                    except Exception: pass
                for d in r.dialogs:
                    if not isinstance(d, types.Dialog): continue
                    try:
                        pid = utils.get_peer_id(d.peer)
                        dd = Dialog(self.client, d, ents, msgs.get((pid, d.top_message)))
                        out.append(self._dialog(dd))
                    except Exception as e:
                        log(f"fetch_dialogs build {d.peer}: {e}")
            log(f"fetch_dialogs: asked {len(ids_)}, got {len(out)}")
            return out
        return self.run(go(), 60)

    def _dialogs_safe(self, ds):
        out = []; seen = set()
        for d in ds:
            if d.id in seen: continue  # Telethon pagination can return the same dialog twice
            seen.add(d.id)
            try: out.append(self._dialog(d))
            except Exception as e: log(f"dialog {getattr(d, 'id', '?')} skipped: {e}")
        return out

    def _cache_path(self):
        uid = self.me.id if self.me else "x"
        return os.path.join(DATA, f"dialogs_{uid}.json")

    def _save_dialog_cache(self, lst):
        try:
            with open(self._cache_path(), "w", encoding="utf-8") as f: json.dump(lst, f, ensure_ascii=False)
        except Exception: pass

    @safe
    def cached_dialogs(self):
        try:
            with open(self._cache_path(), encoding="utf-8") as f: return json.load(f)
        except Exception:
            return []

    @safe
    def load_all_dialogs(self):
        """Full dialog list (incl. archive) streamed in the background; emits dialogs_all when done."""
        async def go():
            t = time.time()
            try:
                main = self._dialogs_safe(await self.client.get_dialogs(limit=None, archived=False))
                arch = self._dialogs_safe(await self.client.get_dialogs(limit=None, archived=True))
                for d in arch: d["archived"] = True
                self._save_dialog_cache(main + arch)
                log(f"load_all_dialogs: {len(main)}+{len(arch)} in {time.time()-t:.1f}s")
                self.emit("dialogs_all", main + arch)
            except Exception as e:
                log(f"load_all_dialogs failed: {traceback.format_exc()}")
                self.emit("dialogs_all_failed", {"error": str(e)})
        asyncio.run_coroutine_threadsafe(go(), self.loop)
        return True

    @safe
    def get_folders(self):
        async def go():
            r = await self.client(functions.messages.GetDialogFiltersRequest())
            items = getattr(r, "filters", r)
            out = []
            def ids(lst):
                res = []
                for p in lst or []:
                    try:
                        pid = utils.get_peer_id(p); res.append(pid)
                        if not hasattr(self, "_folder_inputs"): self._folder_inputs = {}
                        self._folder_inputs[pid] = p
                    except Exception: pass
                return res
            for f in items:
                if isinstance(f, types.DialogFilterDefault):
                    out.append({"default": True}); continue
                t = getattr(f, "title", "")
                t = getattr(t, "text", t) or ""
                out.append({
                    "id": f.id, "title": t, "emoticon": getattr(f, "emoticon", None) or "",
                    "chatlist": isinstance(f, types.DialogFilterChatlist),
                    "pinned": ids(getattr(f, "pinned_peers", [])), "include": ids(getattr(f, "include_peers", [])),
                    "exclude": ids(getattr(f, "exclude_peers", [])),
                    "contacts": bool(getattr(f, "contacts", False)), "non_contacts": bool(getattr(f, "non_contacts", False)),
                    "groups": bool(getattr(f, "groups", False)), "broadcasts": bool(getattr(f, "broadcasts", False)),
                    "bots": bool(getattr(f, "bots", False)), "exclude_muted": bool(getattr(f, "exclude_muted", False)),
                    "exclude_read": bool(getattr(f, "exclude_read", False)), "exclude_archived": bool(getattr(f, "exclude_archived", False)),
                })
            log(f"folders: {[(x.get('id'), x.get('title')) for x in out]}")
            return out
        return self.run(go())

    async def _entity(self, chat_id):
        e = self.entities.get(chat_id)
        if e is None:
            e = await self.client.get_entity(chat_id); self.entities[chat_id] = e
        return e

    @safe
    def get_messages(self, chat_id, offset_id=0, limit=50, search=None):
        async def go():
            e = await self._entity(chat_id)
            ms = await self.client.get_messages(e, limit=limit, offset_id=offset_id, search=search or None)
            out = [self._msg(m) for m in ms]
            if self.cfg.get("antirecall"):
                keep = [d for d in out if not d.get("service")]
                ed = self.store.put_many(chat_id, keep)
                for d in keep: d["edited_count"] = len(ed.get(d["id"]) or [])
            if self.cfg.get("antirecall") and out and not search:
                ids = [x["id"] for x in out]
                lo = min(ids); hi = max(ids) if offset_id else 2**31
                have = set(ids)
                out += [x for x in self.store.deleted_between(chat_id, lo, hi) if x["id"] not in have]
            out.sort(key=lambda x: x["id"])
            return out
        return self.run(go(), 60)

    def _pack(self, chat_id, ms):
        out = [self._msg(m) for m in ms]
        if self.cfg.get("antirecall"):
            keep = [d for d in out if not d.get("service")]
            ed = self.store.put_many(chat_id, keep)
            for d in keep: d["edited_count"] = len(ed.get(d["id"]) or [])
        out.sort(key=lambda x: x["id"])
        return out

    @safe
    def get_unread_page(self, chat_id, read_max, before=15, after=50):
        """Open a chat at the first unread message: a little context above it, the unread ones below."""
        async def go():
            e = await self._entity(chat_id)
            old = await self.client.get_messages(e, limit=before, offset_id=int(read_max) + 1)
            new = await self.client.get_messages(e, limit=after, min_id=int(read_max), reverse=True)
            return {"msgs": self._pack(chat_id, list(old) + list(new)), "has_newer": len(new) >= after}
        return self.run(go(), 60)

    @safe
    def get_pinned(self, chat_id):
        """Pinned messages of a chat, newest first."""
        async def go():
            e = await self._entity(chat_id)
            ms = await self.client.get_messages(e, limit=50, filter=types.InputMessagesFilterPinned())
            out = []
            for m in ms:
                d = self._msg(m)
                out.append({"id": m.id, "text": (d.get("text") or "").strip()[:200], "mk": (d.get("media") or {}).get("kind") or ""})
            return out
        return self.run(go(), 30)

    @safe
    def pin_message(self, chat_id, msg_id, pin=True):
        async def go():
            e = await self._entity(chat_id)
            if pin: await self.client.pin_message(e, int(msg_id), notify=False)
            else: await self.client.unpin_message(e, int(msg_id))
            return True
        return self.run(go())

    @safe
    def get_around(self, chat_id, msg_id, limit=50):
        """A page of messages centred on msg_id (to jump to an old message)."""
        async def go():
            e = await self._entity(chat_id)
            ms = await self.client.get_messages(e, limit=limit, offset_id=int(msg_id) + 1, add_offset=-(limit // 2))
            return {"msgs": self._pack(chat_id, ms), "has_newer": True}
        return self.run(go(), 60)

    @safe
    def get_newer(self, chat_id, after_id, limit=50):
        async def go():
            e = await self._entity(chat_id)
            ms = await self.client.get_messages(e, limit=limit, min_id=int(after_id), reverse=True)
            return {"msgs": self._pack(chat_id, ms), "has_newer": len(ms) >= limit}
        return self.run(go(), 60)

    @safe
    def chat_info(self, chat_id):
        async def go():
            e = await self._entity(chat_id)
            info = {"id": chat_id, "raw_id": e.id, "username": getattr(e, "username", None), "about": "", "members": None}
            try:
                if isinstance(e, types.User):
                    full = await self.client(functions.users.GetFullUserRequest(e))
                    info["about"] = full.full_user.about or ""; info["phone"] = e.phone
                    info["status"] = self._status(e)
                elif isinstance(e, types.Channel):
                    full = await self.client(functions.channels.GetFullChannelRequest(e))
                    info["about"] = full.full_chat.about or ""; info["members"] = full.full_chat.participants_count
                else:
                    full = await self.client(functions.messages.GetFullChatRequest(e.id))
                    info["about"] = full.full_chat.about or ""; info["members"] = len(full.users)
            except Exception:
                pass
            return info
        return self.run(go())

    async def _dl_retry(self, factory, tries=4):
        """Telethon downloads from other DCs can fail when many run at once; throttle and retry."""
        from telethon.errors import FloodWaitError
        if not hasattr(self, "_dl_sem"):
            self._dl_sem = asyncio.Semaphore(3)
        last = None
        for i in range(tries):
            try:
                async with self._dl_sem:
                    return await factory()
            except FloodWaitError as e:
                last = e; await asyncio.sleep(min(e.seconds, 30) + 1)
            except Exception as e:
                last = e; log(f"download try {i+1} failed: {type(e).__name__}: {e}"); await asyncio.sleep(1.5 * (i + 1))
        raise last

    @safe
    def avatar(self, peer_id):
        path = os.path.join(DATA, "cache", f"av_{peer_id}.jpg")
        if not os.path.exists(path):
            async def go():
                e = self.entities.get(peer_id)
                if e is None:
                    try:
                        e = await self.client.get_entity(peer_id)
                    except ValueError:
                        e = await self.client.get_input_entity(peer_id)
                    self.entities[peer_id] = e
                try:
                    return await self._dl_retry(lambda: self.client.download_profile_photo(e, file=path, download_big=False), tries=2)
                except Exception as first:
                    # min users/channels seen only inside groups need the "from message" peer, like official apps do
                    ctx = getattr(self, "_sender_ctx", {}).get(peer_id)
                    ph = getattr(e, "photo", None)
                    if not ctx or not isinstance(ph, (types.UserProfilePhoto, types.ChatPhoto)):
                        raise
                    chat_in = await self.client.get_input_entity(ctx[0])
                    if isinstance(e, types.User):
                        peer = types.InputPeerUserFromMessage(peer=chat_in, msg_id=ctx[1], user_id=e.id)
                    else:
                        peer = types.InputPeerChannelFromMessage(peer=chat_in, msg_id=ctx[1], channel_id=e.id)
                    loc = types.InputPeerPhotoFileLocation(peer=peer, photo_id=ph.photo_id, big=False)
                    log(f"avatar {peer_id}: retry via from-message after {type(first).__name__}: {first}")
                    return await self._dl_retry(lambda: self.client.download_file(loc, path, dc_id=ph.dc_id), tries=2)
            t0 = time.time()
            res = self.run(go(), 120)
            if not res:
                return None
            log(f"avatar {peer_id} ok {time.time()-t0:.1f}s") if time.time() - t0 > 5 else None
        with open(path, "rb") as f:
            return "data:image/jpeg;base64," + base64.b64encode(f.read()).decode()

    @safe
    def media(self, chat_id, msg_id):
        path = os.path.join(DATA, "cache", f"m_{chat_id}_{msg_id}")
        for ext in (".jpg", ".webp", ".mp4", ".png"):
            if os.path.exists(path + ext):
                p = path + ext; break
        else:
            async def go():
                e = await self._entity(chat_id)
                m = await self.client.get_messages(e, ids=msg_id)
                if not m: return None
                if m.photo:
                    return await self._dl_retry(lambda: self.client.download_media(m, file=path + ".jpg", thumb=-1))
                if m.sticker and m.sticker.mime_type == "image/webp":
                    return await self._dl_retry(lambda: self.client.download_media(m, file=path + ".webp"))
                if m.document and m.document.thumbs:  # video / gif / file preview
                    return await self._dl_retry(lambda: self.client.download_media(m, file=path + ".jpg", thumb=-1))
                return None
            p = self.run(go(), 120)
            if not p: return None
        mime = mimetypes.guess_type(p)[0] or "image/jpeg"
        with open(p, "rb") as f:
            return f"data:{mime};base64," + base64.b64encode(f.read()).decode()

    # ---------- streaming media server (play video/audio without downloading first) ----------
    def _start_media_server(self):
        if getattr(self, "_media_port", None):
            return self._media_port
        import http.server, queue, re as _re
        core = self

        class H(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"
            def log_message(self, *a): pass

            def do_GET(self):
                m = _re.match(r"^/v/(-?\d+)/(\d+)", self.path)
                if not m:
                    self.send_error(404); return
                chat, mid = int(m.group(1)), int(m.group(2))
                try:
                    doc, size, mime = core.run(core._media_doc(chat, mid), 30)
                except Exception as e:
                    log(f"stream {chat}/{mid}: {e}"); self.send_error(404); return
                start, end = 0, size - 1
                rng = self.headers.get("Range")
                if rng:
                    mm = _re.match(r"bytes=(\d*)-(\d*)", rng)
                    if mm:
                        if mm.group(1): start = int(mm.group(1))
                        if mm.group(2): end = min(int(mm.group(2)), size - 1)
                        elif not mm.group(1): start = max(0, size - int(mm.group(2) or 0))
                end = min(end, start + 4 * 1024 * 1024 - 1) if rng else end  # serve in 4 MB slices
                length = end - start + 1
                self.send_response(206 if rng else 200)
                self.send_header("Content-Type", mime or "application/octet-stream")
                self.send_header("Accept-Ranges", "bytes")
                self.send_header("Content-Length", str(length))
                if rng: self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                q = queue.Queue(maxsize=8); stop = threading.Event()

                async def pump():
                    try:
                        aligned = start - (start % 4096); skip = start - aligned; left = length
                        async for chunk in core.client.iter_download(doc, offset=aligned, request_size=512 * 1024):
                            if stop.is_set(): break
                            chunk = bytes(chunk)
                            if skip: chunk = chunk[skip:]; skip = 0
                            chunk = chunk[:left]; left -= len(chunk)
                            while not stop.is_set():
                                try: q.put(chunk, timeout=0.5); break
                                except queue.Full: await asyncio.sleep(0.05)
                            if left <= 0: break
                    except Exception as e:
                        log(f"stream pump {chat}/{mid}: {type(e).__name__}: {e}")
                    finally:
                        try: q.put(None, timeout=2)
                        except Exception: pass
                asyncio.run_coroutine_threadsafe(pump(), core.loop)
                try:
                    while True:
                        c = q.get(timeout=60)
                        if c is None: break
                        self.wfile.write(c)
                except Exception:
                    pass
                finally:
                    stop.set()

        class S(http.server.ThreadingHTTPServer):
            daemon_threads = True
        srv = S(("127.0.0.1", 0), H)
        self._media_port = srv.server_address[1]
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        log(f"media server on {self._media_port}")
        return self._media_port

    async def _media_doc(self, chat_id, msg_id):
        key = (chat_id, msg_id)
        self._doc_cache = getattr(self, "_doc_cache", {})
        if key in self._doc_cache: return self._doc_cache[key]
        e = await self._entity(chat_id)
        m = await self.client.get_messages(e, ids=msg_id)
        if not m or not m.document: raise Exception("no document")
        mime = m.document.mime_type
        if mime == "video/quicktime": mime = "video/mp4"
        v = (m.document, m.document.size, mime)
        self._doc_cache[key] = v
        return v

    @safe
    def list_videos(self, chat_id, offset_id=0, limit=60):
        """Only the playable videos of a chat (TMPlayer-style library), incl. video files sent as documents."""
        async def go():
            e = await self._entity(chat_id)
            out = {}
            for flt in (types.InputMessagesFilterVideo(), types.InputMessagesFilterDocument()):
                ms = await self.client.get_messages(e, limit=limit, offset_id=offset_id, filter=flt)
                for m in ms:
                    d = m.document
                    if not d or not (d.mime_type or "").startswith("video/"): continue
                    if m.gif or m.video_note: continue
                    dur = 0; w = h = 0
                    for a in d.attributes:
                        if isinstance(a, types.DocumentAttributeVideo):
                            dur = int(a.duration or 0); w, h = a.w, a.h
                    name = m.file.name or ""
                    title = name or (m.raw_text or "").strip().split("\n")[0][:80] or f"视频 {m.id}"
                    out[m.id] = {"id": m.id, "chat": chat_id, "title": title, "name": name, "text": (m.raw_text or "")[:300],
                                 "date": _dt(m.date), "size": d.size, "duration": dur, "w": w, "h": h, "mime": d.mime_type,
                                 "thumb": bool(d.thumbs)}
            vids = sorted(out.values(), key=lambda x: x["id"], reverse=True)
            return vids
        return self.run(go(), 60)

    def _watch_path(self):
        return os.path.join(DATA, "watch.json")

    @safe
    def get_watch(self):
        try:
            with open(self._watch_path(), encoding="utf-8") as f: return json.load(f)
        except Exception:
            return {}

    @safe
    def set_watch(self, key, info):
        try:
            with open(self._watch_path(), encoding="utf-8") as f: w = json.load(f)
        except Exception:
            w = {}
        if info is None: w.pop(key, None)
        else: w[key] = info
        if len(w) > 500:
            for k in sorted(w, key=lambda k: w[k].get("ts", 0))[:len(w) - 500]: w.pop(k)
        with open(self._watch_path(), "w", encoding="utf-8") as f: json.dump(w, f, ensure_ascii=False)
        return True

    @safe
    def get_comments(self, chat_id, msg_id, offset_id=0, limit=60, oldest_first=True):
        """Comments under a channel post (they live in the linked discussion group)."""
        async def go():
            e = await self._entity(chat_id)
            t0 = time.time()
            # oldest_first: start from the first comment; offset_id is then the last id already shown
            ms = await self.client.get_messages(e, reply_to=msg_id, limit=limit, offset_id=offset_id, reverse=bool(oldest_first))
            out = []
            disc = None
            for m in ms:
                d = self._msg(m)
                d["chat"] = utils.get_peer_id(m.peer_id)
                out.append(d)
                disc = disc or d["chat"]
            # remember the discussion group once (needed to load comment pictures); entities came with the response
            if disc is not None and disc not in self.entities:
                try: self.entities[disc] = await self.client.get_input_entity(disc)
                except Exception: pass
            out.sort(key=lambda x: x["id"])
            log(f"get_comments {chat_id}/{msg_id}: {len(out)} in {time.time()-t0:.1f}s")
            return out
        return self.run(go(), 45)

    @safe
    def send_comment(self, chat_id, msg_id, text):
        async def go():
            e = await self._entity(chat_id)
            m = await self.client.send_message(e, text, comment_to=msg_id)
            d = self._msg(m); d["chat"] = utils.get_peer_id(m.peer_id)
            return d
        return self.run(go())

    @safe
    def media_base(self):
        return f"http://127.0.0.1:{self._start_media_server()}"

    @safe
    def download(self, chat_id, msg_id):
        dl = os.path.join(os.path.expanduser("~"), "Downloads", APP)
        os.makedirs(dl, exist_ok=True)

        async def go():
            e = await self._entity(chat_id)
            m = await self.client.get_messages(e, ids=msg_id)

            def prog(cur, tot):
                self.emit("progress", {"chat": chat_id, "id": msg_id, "p": cur / tot if tot else 0})
            n = int(self.cfg.get("dl_boost") or 1)
            if n > 1 and m and m.document and m.document.size > 8 * 1024 * 1024:
                return await self._fast_download(m, dl, n, prog)
            return await self.client.download_media(m, file=dl + os.sep, progress_callback=prog)
        p = self.run(go(), 3600)
        if p:
            self._record_download(p, chat_id, msg_id)
            if os.name == "nt": os.startfile(os.path.dirname(p))
        return p

    async def _fast_download(self, m, folder, parts, prog):
        """Download boost (64Gram-style): fetch several 1 MB chunks in parallel instead of one at a time."""
        doc = m.document
        name = m.file.name or f"{m.id}{m.file.ext or ''}"
        path = os.path.join(folder, name)
        base, ext = os.path.splitext(path); k = 1
        while os.path.exists(path): path = f"{base} ({k}){ext}"; k += 1
        size = doc.size; CH = 1024 * 1024
        chunks = list(range(0, size, CH)); done = 0; t0 = time.time()
        q = asyncio.Queue()
        for c in chunks: q.put_nowait(c)
        with open(path + ".part", "wb") as f:
            f.truncate(size)
            async def worker():
                nonlocal done
                while not q.empty():
                    off = q.get_nowait()
                    for attempt in range(4):
                        try:
                            buf = b""
                            async for piece in self.client.iter_download(doc, offset=off, request_size=512 * 1024, limit=2, file_size=size):
                                buf += bytes(piece)
                            buf = buf[:min(CH, size - off)]
                            f.seek(off); f.write(buf); done += len(buf); prog(done, size)
                            break
                        except Exception as e:
                            if attempt == 3: raise
                            await asyncio.sleep(1 + attempt)
            await asyncio.gather(*(worker() for _ in range(min(parts, len(chunks)))))
        os.replace(path + ".part", path)
        log(f"fast download {name}: {size/1048576:.1f} MB in {time.time()-t0:.1f}s x{parts}")
        return path

    def _hwnd(self):
        import ctypes
        try: return int(self.window.native.Handle.ToInt64())
        except Exception: return ctypes.windll.user32.FindWindowW(None, APP)

    def bring_front(self):
        """Windows blocks background apps from stealing focus; restore the window and push it to the front anyway."""
        if os.name != "nt": return
        # 1) on the UI thread: un-minimise, flash TopMost, Activate (works from toast / tray callbacks)
        try:
            from System import Action
            from System.Windows.Forms import FormWindowState
            form = self.window.native
            def ui():
                try:
                    if form.WindowState == FormWindowState.Minimized: form.WindowState = FormWindowState.Normal
                    form.Show(); form.TopMost = True; form.Activate(); form.BringToFront(); form.Focus(); form.TopMost = False
                except Exception as e: log(f"bring_front ui: {e}")
            form.Invoke(Action(ui))
        except Exception as e:
            log(f"bring_front invoke: {e}")
        # 2) and the Win32 way, once more a moment later in case the shell was still animating the toast
        self._bring_front_win32()
        threading.Timer(0.25, self._bring_front_win32).start()

    def _bring_front_win32(self):
        import ctypes, ctypes.wintypes as wt
        u = ctypes.windll.user32
        u.SetWindowPos.argtypes = [wt.HWND, wt.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
        u.SetForegroundWindow.argtypes = [wt.HWND]; u.BringWindowToTop.argtypes = [wt.HWND]; u.ShowWindow.argtypes = [wt.HWND, ctypes.c_int]
        u.IsIconic.argtypes = [wt.HWND]; u.SetFocus.argtypes = [wt.HWND]
        u.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.c_void_p]
        h = self._hwnd()
        if not h: return
        SW_RESTORE, SW_SHOW = 9, 5
        if u.IsIconic(h): u.ShowWindow(h, SW_RESTORE)
        else: u.ShowWindow(h, SW_SHOW)
        # the Alt-key trick lets SetForegroundWindow succeed from a background thread
        u.keybd_event(0x12, 0, 0, 0); u.keybd_event(0x12, 0, 2, 0)
        fg = u.GetForegroundWindow()
        t1 = u.GetWindowThreadProcessId(fg, None); t2 = ctypes.windll.kernel32.GetCurrentThreadId()
        if t1 and t1 != t2: u.AttachThreadInput(t1, t2, True)
        u.BringWindowToTop(h); u.SetForegroundWindow(h); u.SetFocus(h)
        if t1 and t1 != t2: u.AttachThreadInput(t1, t2, False)
        # topmost flash as a last resort, then back to normal
        F = 0x0001 | 0x0002 | 0x0040
        u.SetWindowPos(h, wt.HWND(-1), 0, 0, 0, 0, F); u.SetWindowPos(h, wt.HWND(-2), 0, 0, 0, 0, F)

    @safe
    def set_screen_privacy(self, on):
        """Hide the window from screenshots / screen sharing (WDA_EXCLUDEFROMCAPTURE)."""
        if os.name != "nt": return False
        import ctypes
        try: hwnd = int(self.window.native.Handle.ToInt64())
        except Exception: hwnd = ctypes.windll.user32.FindWindowW(None, self.window.title if self.window else APP)
        return bool(ctypes.windll.user32.SetWindowDisplayAffinity(hwnd, 0x11 if on else 0))

    @safe
    def search_from(self, chat_id, user_id, offset_id=0, limit=60):
        async def go():
            e = await self._entity(chat_id)
            u = self.entities.get(user_id) or await self.client.get_input_entity(user_id)
            ms = await self.client.get_messages(e, limit=limit, offset_id=offset_id, from_user=u)
            return sorted([self._msg(m) for m in ms], key=lambda x: x["id"])
        return self.run(go(), 60)

    @safe
    def repeat(self, chat_id, msg_id):
        """+1: resend the same content (text/media) to the same chat, without the forward header."""
        async def go():
            e = await self._entity(chat_id)
            await self.client.forward_messages(e, [msg_id], e, drop_author=True)
            return True
        return self.run(go())

    def _dl_list_path(self):
        return os.path.join(DATA, "downloads.json")

    def _record_download(self, path, chat_id, msg_id):
        try:
            lst = json.load(open(self._dl_list_path(), encoding="utf-8"))
        except Exception:
            lst = []
        chat = self.entities.get(chat_id)
        lst = [x for x in lst if x.get("path") != path]
        lst.insert(0, {"path": path, "name": os.path.basename(path), "size": os.path.getsize(path) if os.path.exists(path) else 0,
                       "date": time.strftime("%Y-%m-%dT%H:%M:%S"), "chat": chat_id, "chat_title": _name(chat), "msg": msg_id})
        json.dump(lst[:500], open(self._dl_list_path(), "w", encoding="utf-8"), ensure_ascii=False)

    @safe
    def list_downloads(self):
        try:
            lst = json.load(open(self._dl_list_path(), encoding="utf-8"))
        except Exception:
            return []
        for x in lst: x["exists"] = os.path.exists(x["path"])
        return lst

    @safe
    def open_path(self, path, folder=False):
        if os.name != "nt": return False
        if folder:
            subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
        else:
            os.startfile(path)
        return True

    @safe
    def remove_download(self, path, delete_file=False):
        try: lst = json.load(open(self._dl_list_path(), encoding="utf-8"))
        except Exception: lst = []
        lst = [x for x in lst if x.get("path") != path]
        json.dump(lst, open(self._dl_list_path(), "w", encoding="utf-8"), ensure_ascii=False)
        if delete_file and os.path.exists(path): os.remove(path)
        return True

    @safe
    def send(self, chat_id, text, reply_to=None):
        async def go():
            e = await self._entity(chat_id)
            m = await self.client.send_message(e, text, reply_to=reply_to, link_preview=True)
            return self._msg(m)
        return self.run(go())

    @safe
    def send_files(self, chat_id, caption=""):
        import webview
        paths = self.window.create_file_dialog(webview.OPEN_DIALOG, allow_multiple=True)
        if not paths: return None

        async def go():
            e = await self._entity(chat_id)
            def prog(cur, tot): self.emit("upload", {"chat": chat_id, "p": cur / tot if tot else 0})
            ms = await self.client.send_file(e, list(paths), caption=caption or None, progress_callback=prog)
            ms = ms if isinstance(ms, list) else [ms]
            return [self._msg(m) for m in ms]
        return self.run(go(), 3600)

    @safe
    def send_blobs(self, chat_id, files, caption="", reply_to=None, as_file=False):
        """Send pasted / dropped files. files: [{name, b64}] or [{name, url}] (an <img> copied from a web page)."""
        import base64, tempfile, requests
        tmp = os.path.join(DATA, "paste"); os.makedirs(tmp, exist_ok=True)
        paths = []
        for i, f in enumerate(files):
            name = re.sub(r'[\\/:*?"<>|]', "_", f.get("name") or f"paste_{int(time.time())}_{i}.png")
            if f.get("b64"):
                data = base64.b64decode(f["b64"].split(",", 1)[-1])
            elif f.get("url"):
                px = self._proxy_url()
                r = requests.get(f["url"], timeout=30, proxies={"http": px, "https": px} if px else None,
                                 headers={"User-Agent": "Mozilla/5.0", "Referer": f.get("referer") or f["url"]})
                r.raise_for_status(); data = r.content
                ct = r.headers.get("content-type", "")
                if "." not in name[-6:]:
                    name += {"image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "image/webp": ".webp"}.get(ct.split(";")[0], ".jpg")
            else:
                continue
            p = os.path.join(tmp, name)
            with open(p, "wb") as fh: fh.write(data)
            paths.append(p)
        if not paths: raise Exception("剪贴板里没有能发送的图片或文件")

        async def go():
            e = await self._entity(chat_id)
            def prog(cur, tot): self.emit("upload", {"chat": chat_id, "p": cur / tot if tot else 0})
            ms = await self.client.send_file(e, paths if len(paths) > 1 else paths[0], caption=caption or None,
                                             reply_to=reply_to, force_document=as_file, progress_callback=prog)
            ms = ms if isinstance(ms, list) else [ms]
            return [self._msg(m) for m in ms]
        try:
            return self.run(go(), 3600)
        finally:
            for p in paths:
                try: os.remove(p)
                except Exception: pass

    @safe
    def edit(self, chat_id, msg_id, text):
        async def go():
            e = await self._entity(chat_id)
            m = await self.client.edit_message(e, msg_id, text)
            return self._msg(m)
        return self.run(go())

    @safe
    def delete(self, chat_id, msg_ids, revoke=True):
        async def go():
            e = await self._entity(chat_id)
            await self.client.delete_messages(e, msg_ids, revoke=revoke)
            with self.store.lock:
                for i in msg_ids:
                    self.store.db.execute("DELETE FROM msg WHERE chat=? AND id=?", (chat_id, i))
                self.store.db.commit()
            return True
        return self.run(go())

    @safe
    def forward(self, from_chat, msg_ids, to_chat, hide_author=False):
        async def go():
            src = await self._entity(from_chat); dst = await self._entity(to_chat)
            await self.client.forward_messages(dst, msg_ids, src, drop_author=hide_author)
            return True
        return self.run(go())

    @safe
    def mark_read(self, chat_id, max_id=None):
        if self.cfg.get("ghost", {}).get("no_read"):
            return "ghost"
        async def go():
            e = await self._entity(chat_id)
            # max_id: only what you actually scrolled past counts as read
            await self.client.send_read_acknowledge(e, max_id=int(max_id) if max_id else None)
        self.run(go())
        return True

    @safe
    def force_read(self, chat_id):
        async def go():
            e = await self._entity(chat_id)
            await self.client.send_read_acknowledge(e)
        self.run(go())
        return True

    @safe
    def read_all(self):
        async def go():
            n = 0
            async for d in self.client.iter_dialogs():
                if d.unread_count or d.unread_mentions_count:
                    try: await self.client.send_read_acknowledge(d.entity, clear_mentions=True); n += 1
                    except Exception: pass
            return n
        return self.run(go(), 300)

    @safe
    def typing(self, chat_id):
        if self.cfg.get("ghost", {}).get("no_typing"): return False
        async def go():
            e = await self._entity(chat_id)
            await self.client(functions.messages.SetTypingRequest(e, types.SendMessageTypingAction()))
        self.run(go())
        return True

    @safe
    def edit_history(self, chat_id, msg_id):
        return self.store.edits(chat_id, msg_id)

    @safe
    def translate(self, text, tl=None):
        import requests
        tl = tl or self.cfg.get("translate_to") or "zh-CN"
        px = self._proxy_url()
        r = requests.get("https://translate.googleapis.com/translate_a/single",
                         params={"client": "gtx", "sl": "auto", "tl": tl, "dt": "t", "q": text},
                         proxies={"http": px, "https": px} if px else None, timeout=15)
        j = r.json()
        return "".join(seg[0] for seg in j[0] if seg and seg[0])

    @safe
    def open_url(self, url):
        webbrowser.open(url); return True

    # ---------- tg:// and t.me links (default Telegram client) ----------
    @staticmethod
    def _parse_link(link):
        from urllib.parse import urlparse, parse_qs, unquote
        link = unquote((link or "").strip().strip('"'))
        u = urlparse(link if "://" in link else "https://" + link)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if u.scheme == "tg":
            act = u.netloc or u.path.strip("/")
            if act == "resolve":
                return {"username": q.get("domain"), "post": q.get("post"), "phone": q.get("phone"), "start": q.get("start")}
            if act == "join": return {"invite": q.get("invite")}
            if act == "privatepost": return {"channel": q.get("channel"), "post": q.get("post")}
            if act in ("openmessage", "user"): return {"user_id": q.get("user_id") or q.get("id"), "chat_id": q.get("chat_id")}
            if act == "addstickers": return {"web": f"https://t.me/addstickers/{q.get('set', '')}"}
            if act in ("msg_url", "share"): return {"share": q.get("url", "") + (" " + q["text"] if q.get("text") else "")}
            return {"web": "https://t.me/" + act}
        parts = [p for p in u.path.split("/") if p]
        if u.netloc.endswith("telegram.me") or u.netloc.endswith("t.me") or u.netloc.endswith("telegram.dog"):
            if not parts: return {}
            if parts[0].startswith("+"): return {"invite": parts[0][1:]}
            if parts[0] == "joinchat" and len(parts) > 1: return {"invite": parts[1]}
            if parts[0] == "c" and len(parts) > 1: return {"channel": parts[1], "post": parts[2] if len(parts) > 2 else None}
            if parts[0] in ("s",) and len(parts) > 1: parts = parts[1:]
            if parts[0] in ("addstickers", "addemoji", "proxy", "socks", "share"): return {"web": link}
            return {"username": parts[0], "post": parts[1] if len(parts) > 1 and parts[1].isdigit() else None}
        return {}

    @safe
    def open_link(self, link):
        """Resolve a tg:// or t.me link to something the UI can open."""
        info = self._parse_link(link)
        async def go():
            if info.get("invite"):
                r = await self.client(functions.messages.CheckChatInviteRequest(info["invite"]))
                if isinstance(r, (types.ChatInviteAlready, types.ChatInvitePeek)):
                    e = r.chat; pid = utils.get_peer_id(e); self.entities[pid] = e
                    return {"id": pid, "title": _name(e)}
                return {"invite": info["invite"], "title": r.title, "members": r.participants_count,
                        "channel": bool(r.broadcast), "about": getattr(r, "about", "") or ""}
            if info.get("username"):
                e = await self.client.get_entity(info["username"])
            elif info.get("phone"):
                e = await self.client.get_entity("+" + info["phone"].lstrip("+"))
            elif info.get("channel"):
                e = await self.client.get_entity(types.PeerChannel(int(info["channel"])))
            elif info.get("user_id"):
                e = await self.client.get_entity(int(info["user_id"]))
            else:
                return {"web": info.get("web"), "share": info.get("share")}
            pid = utils.get_peer_id(e); self.entities[pid] = e
            kind = "user" if isinstance(e, types.User) else ("channel" if getattr(e, "broadcast", False) else "group")
            return {"id": pid, "title": _name(e), "kind": kind, "post": int(info["post"]) if info.get("post") else None,
                    "start": info.get("start"), "bot": bool(getattr(e, "bot", False))}
        return self.run(go())

    @safe
    def join_invite(self, invite):
        async def go():
            r = await self.client(functions.messages.ImportChatInviteRequest(invite))
            e = r.chats[0]; pid = utils.get_peer_id(e); self.entities[pid] = e
            return {"id": pid, "title": _name(e)}
        return self.run(go())

    @safe
    def pending_link(self):
        l, self._pending_link = getattr(self, "_pending_link", None), None
        return l

    def handle_link(self, link):
        """Called from the IPC server / command line: bring the window up and let the UI open the link."""
        self._pending_link = link
        try:
            if getattr(self, "tray", None): self.tray.show()
        except Exception: pass
        self.emit("link", link)

    @safe
    def register_tg(self, open_settings=False):
        """Make LiteGram the handler for tg:// links (what websites use for 'Open in Telegram')."""
        if os.name != "nt": raise Exception("只支持 Windows")
        import winreg
        exe = sys.executable
        if not getattr(sys, "frozen", False): raise Exception("开发版不能注册，请用安装版")
        cmd = f'"{exe}" -- "%1"'
        def setk(path, vals, sub=None):
            k = winreg.CreateKey(winreg.HKEY_CURRENT_USER, path)
            for n, v in vals.items(): winreg.SetValueEx(k, n, 0, winreg.REG_SZ, v)
            winreg.CloseKey(k)
        for proto in ("tg",):
            base = rf"Software\Classes\{proto}"
            setk(base, {"": "URL:Telegram Link", "URL Protocol": ""})
            setk(base + r"\DefaultIcon", {"": f'"{exe}",0'})
            setk(base + r"\shell", {"": "open"})
            setk(base + r"\shell\open\command", {"": cmd})
        setk(r"Software\Classes\LiteGram.tg", {"": "URL:Telegram Link", "URL Protocol": ""})
        setk(r"Software\Classes\LiteGram.tg\DefaultIcon", {"": f'"{exe}",0'})
        setk(r"Software\Classes\LiteGram.tg\shell\open\command", {"": cmd})
        setk(r"Software\LiteGram\Capabilities", {"ApplicationName": "LiteGram", "ApplicationDescription": "轻量去广告 Telegram 客户端"})
        setk(r"Software\LiteGram\Capabilities\URLAssociations", {"tg": "LiteGram.tg"})
        setk(r"Software\RegisteredApplications", {"LiteGram": r"Software\LiteGram\Capabilities"})
        # an old choice made for Telegram Desktop overrides the class key; drop it so ours wins
        cleared = False
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\tg\UserChoice"); cleared = True
        except FileNotFoundError:
            cleared = True
        except Exception as e:
            log(f"clear UserChoice failed: {e}")
        try:
            import ctypes; ctypes.windll.shell32.SHChangeNotify(0x08000000, 0, None, None)
        except Exception: pass
        if open_settings or not cleared:
            os.startfile("ms-settings:defaultapps?registeredAppUser=LiteGram")
        self.cfg["tg_default"] = True; save_cfg(self.cfg)
        log(f"registered tg:// -> {cmd}, userchoice cleared={cleared}")
        return {"cleared": cleared}

    # ---------- bots: inline buttons, command menu ----------
    @safe
    def click_button(self, chat_id, msg_id, row, col):
        async def go():
            e = await self._entity(chat_id)
            m = await self.client.get_messages(e, ids=msg_id)
            if not m: raise Exception("消息不见了")
            b = m.buttons[row][col]
            raw = b.button
            if isinstance(raw, types.KeyboardButtonUrl): return {"url": raw.url}
            if isinstance(raw, (types.KeyboardButtonSwitchInline,)): return {"inline": raw.query or "", "same": bool(raw.same_peer)}
            if isinstance(raw, types.KeyboardButtonUrlAuth): return {"url": raw.url}
            if isinstance(raw, (types.KeyboardButtonWebView, types.KeyboardButtonSimpleWebView)): return {"url": raw.url, "webapp": True}
            if isinstance(raw, (types.KeyboardButtonRequestPhone, types.KeyboardButtonRequestGeoLocation)): raise Exception("这个按钮要分享手机号或位置，LiteGram 暂不支持")
            r = await b.click()
            out = {}
            if r is not None:
                out["message"] = getattr(r, "message", None) or ""
                out["alert"] = bool(getattr(r, "alert", False))
                if getattr(r, "url", None): out["url"] = r.url
            await asyncio.sleep(0.6)
            m2 = await self.client.get_messages(e, ids=msg_id)
            if m2: out["msg"] = self._msg(m2)
            return out
        return self.run(go(), 30)

    @safe
    def bot_info(self, chat_id):
        async def go():
            e = await self._entity(chat_id)
            full = await self.client(functions.users.GetFullUserRequest(e))
            bi = full.full_user.bot_info
            if not bi: return {"commands": [], "menu": None}
            mb = bi.menu_button
            menu = None
            if isinstance(mb, types.BotMenuButton): menu = {"text": mb.text, "url": mb.url}
            return {"commands": [{"c": c.command, "d": c.description} for c in (bi.commands or [])],
                    "menu": menu, "about": bi.description or ""}
        return self.run(go(), 30)

    @safe
    def join_or_open(self, username):
        async def go():
            e = await self.client.get_entity(username)
            pid = utils.get_peer_id(e); self.entities[pid] = e
            return {"id": pid, "title": _name(e)}
        return self.run(go())

    @safe
    def global_search(self, q):
        async def go():
            r = await self.client(functions.contacts.SearchRequest(q=q, limit=20))
            out = []
            for e in list(r.chats) + list(r.users):
                pid = utils.get_peer_id(e); self.entities[pid] = e
                kind = "user" if isinstance(e, types.User) else ("channel" if getattr(e, "broadcast", False) else "group")
                out.append({"id": pid, "title": _name(e), "username": getattr(e, "username", None), "kind": kind,
                            "members": getattr(e, "participants_count", None)})
            return out
        return self.run(go())

    # ---------- privacy / anti-harassment ----------
    _PRIV = {
        "phone": lambda: types.InputPrivacyKeyPhoneNumber(),
        "find_by_phone": lambda: types.InputPrivacyKeyAddedByPhone(),
        "invites": lambda: types.InputPrivacyKeyChatInvite(),
        "calls": lambda: types.InputPrivacyKeyPhoneCall(),
        "last_seen": lambda: types.InputPrivacyKeyStatusTimestamp(),
        "photo": lambda: types.InputPrivacyKeyProfilePhoto(),
        "forwards": lambda: types.InputPrivacyKeyForwards(),
    }

    @staticmethod
    def _rules_value(rules):
        names = {type(r).__name__ for r in rules}
        if "PrivacyValueAllowAll" in names: return "everybody"
        if "PrivacyValueAllowContacts" in names: return "contacts"
        return "nobody"

    @safe
    def get_privacy(self):
        async def go():
            out = {}
            for k, mk in self._PRIV.items():
                try:
                    r = await self.client(functions.account.GetPrivacyRequest(key=mk()))
                    out[k] = self._rules_value(r.rules)
                except Exception as e:
                    log(f"privacy {k}: {e}")
            try:
                g = await self.client(functions.account.GetGlobalPrivacySettingsRequest())
                out["archive_strangers"] = bool(getattr(g, "archive_and_mute_new_noncontact_peers", False))
            except Exception as e:
                log(f"global privacy: {e}")
            return out
        return self.run(go())

    @safe
    def set_privacy(self, key, value):
        async def go():
            if key == "archive_strangers":
                g = await self.client(functions.account.GetGlobalPrivacySettingsRequest())
                g.archive_and_mute_new_noncontact_peers = bool(value)
                try:
                    await self.client(functions.account.SetGlobalPrivacySettingsRequest(settings=g))
                except Exception as e:
                    if "AUTOARCHIVE_NOT_AVAILABLE" in str(e) or type(e).__name__ == "AutoarchiveNotAvailableError":
                        raise Exception("Telegram 暂时没给你的账号开放这个功能（一般只对 Premium 会员，或经常收到陌生人消息的账号开放）")
                    raise
                return True
            rule = {"everybody": types.InputPrivacyValueAllowAll(), "contacts": types.InputPrivacyValueAllowContacts(),
                    "nobody": types.InputPrivacyValueDisallowAll()}[value]
            await self.client(functions.account.SetPrivacyRequest(key=self._PRIV[key](), rules=[rule]))
            return True
        return self.run(go())

    # ---------- channel feed ----------
    @safe
    def get_feed(self, per=6, max_channels=40, include_muted=True):
        async def go():
            chans = []
            async for d in self.client.iter_dialogs(limit=400):
                e = d.entity
                if isinstance(e, types.Channel) and e.broadcast and not d.archived:
                    self.entities[d.id] = e
                    if not include_muted and self.muted.get(d.id): continue
                    chans.append(d)
            chans.sort(key=lambda d: d.date or 0, reverse=True)
            chans = chans[:max_channels]
            sem = asyncio.Semaphore(5)
            out = []

            async def one(d):
                async with sem:
                    try:
                        ms = await self.client.get_messages(d.entity, limit=per)
                    except Exception as e:
                        log(f"feed {d.id}: {e}"); return
                    for m in ms:
                        x = self._msg(m)
                        if x.get("service"): continue
                        x["chat"] = d.id; x["chat_title"] = d.name; x["has_photo"] = bool(getattr(d.entity, "photo", None))
                        out.append(x)
            await asyncio.gather(*(one(d) for d in chans))
            out.sort(key=lambda x: x["date"] or "", reverse=True)
            return out
        return self.run(go(), 180)

    # ---------- chat list right-click: archive / pin / folders / delete ----------
    @safe
    def set_archived(self, chat_id, archived):
        async def go():
            e = await self._entity(int(chat_id))
            await self.client.edit_folder(e, 1 if archived else 0)
            return True
        return self.run(go())

    @safe
    def set_pinned(self, chat_id, pinned):
        async def go():
            ip = await self.client.get_input_entity(int(chat_id))
            await self.client(functions.messages.ToggleDialogPinRequest(peer=types.InputDialogPeer(ip), pinned=bool(pinned)))
            return True
        return self.run(go())

    @safe
    def folder_set(self, folder_id, chat_id, add):
        async def go():
            r = await self.client(functions.messages.GetDialogFiltersRequest())
            items = getattr(r, "filters", r)
            f = next((x for x in items if getattr(x, "id", None) == int(folder_id)), None)
            if f is None: raise Exception("找不到这个文件夹")
            if isinstance(f, types.DialogFilterChatlist): raise Exception("这是共享文件夹，只能在官方客户端里改")
            pid = int(chat_id); ip = await self.client.get_input_entity(pid)
            def other(p):
                try: return utils.get_peer_id(p) != pid
                except Exception: return True
            inc = [p for p in (f.include_peers or []) if other(p)]
            exc = [p for p in (f.exclude_peers or []) if other(p)]
            pin = [p for p in (f.pinned_peers or []) if other(p)]
            rules = any(getattr(f, k, False) for k in ("contacts", "non_contacts", "groups", "broadcasts", "bots"))
            if add:
                if len(inc) + len(pin) >= 100: raise Exception("这个文件夹已经有 100 个聊天了，Telegram 不让再加")
                inc.append(ip)
            elif rules:
                exc.append(ip)
            f.include_peers, f.exclude_peers, f.pinned_peers = inc, exc, pin
            await self.client(functions.messages.UpdateDialogFilterRequest(id=f.id, filter=f))
            return True
        return self.run(go())

    @safe
    def delete_dialog(self, chat_id):
        async def go():
            e = await self._entity(int(chat_id))
            await self.client.delete_dialog(e)
            return True
        return self.run(go())

    @safe
    def toggle_mute(self, chat_id, mute):
        chat_id = int(chat_id)
        async def go():
            e = await self._entity(chat_id)
            await self.client(functions.account.UpdateNotifySettingsRequest(
                peer=types.InputNotifyPeer(await self.client.get_input_entity(e)),
                settings=types.InputPeerNotifySettings(mute_until=2**31 - 1 if mute else 0)))
            self.muted[int(chat_id)] = bool(mute)
            return True
        return self.run(go())

    @safe
    def clear_cache(self):
        n = 0
        for f in os.listdir(os.path.join(DATA, "cache")):
            try: os.remove(os.path.join(DATA, "cache", f)); n += 1
            except Exception: pass
        return n

    # ---------- self update ----------
    @staticmethod
    def _vtuple(v):
        try: return tuple(int(x) for x in str(v).lstrip("vV").split("."))
        except Exception: return (0,)

    @staticmethod
    def _installed():
        d = os.path.dirname(sys.executable)
        return bool(getattr(sys, "frozen", False)) and any(f.lower().startswith("unins") and f.lower().endswith(".exe") for f in os.listdir(d))

    @safe
    def version(self):
        return {"version": VERSION, "frozen": bool(getattr(sys, "frozen", False))}

    @safe
    def check_update(self):
        import requests
        px = self._proxy_url()
        r = requests.get(f"https://api.github.com/repos/{REPO}/releases/latest", timeout=15,
                         headers={"Accept": "application/vnd.github+json"}, proxies={"http": px, "https": px} if px else None)
        if r.status_code == 404:
            return {"current": VERSION, "latest": VERSION, "has_update": False}
        r.raise_for_status()
        j = r.json()
        want = "setup" if self._installed() else "portable"
        exes = [a for a in j.get("assets", []) if a["name"].lower().endswith(".exe")]
        asset = next((a for a in exes if want in a["name"].lower()), None) or (exes[0] if exes else None)
        latest = j.get("tag_name", "").lstrip("vV")
        return {"current": VERSION, "latest": latest, "notes": j.get("body") or "", "date": j.get("published_at"),
                "has_update": bool(asset) and self._vtuple(latest) > self._vtuple(VERSION),
                "url": asset and asset["browser_download_url"], "size": asset and asset["size"]}

    def _download_update(self, url, quiet=False):
        import requests
        if not getattr(sys, "frozen", False):
            raise Exception("开发模式下不能自更新，请用打包好的 exe")
        px = self._proxy_url()
        installed = self._installed()
        new = os.path.join(tempfile.gettempdir(), "LiteGram-Setup.exe" if installed else "LiteGram_update.exe")
        part = new + ".part"
        with requests.get(url, stream=True, timeout=30, proxies={"http": px, "https": px} if px else None) as r:
            r.raise_for_status()
            total = int(r.headers.get("content-length") or 0); got = 0; last = 0
            with open(part, "wb") as f:
                for chunk in r.iter_content(256 * 1024):
                    f.write(chunk); got += len(chunk)
                    if not quiet and time.time() - last > 0.2:
                        last = time.time(); self.emit("update_progress", {"p": got / total if total else 0, "got": got, "total": total})
        if total and os.path.getsize(part) != total:
            raise Exception("下载不完整，请重试")
        with open(part, "rb") as f:
            if f.read(2) != b"MZ": raise Exception("下载到的不是 exe，请重试")
        os.replace(part, new)
        if not quiet: self.emit("update_progress", {"p": 1, "got": total, "total": total})
        return new

    def _apply_update(self, new, relaunch=True):
        """Write a small batch file that waits for us to exit, installs/replaces, then relaunches.
        Does not rely on Inno's postinstall entry (that silently didn't fire for some users)."""
        exe = sys.executable
        pid = os.getpid()
        tmp = tempfile.gettempdir()
        bat = os.path.join(tmp, "litegram_update.bat")
        ulog = os.path.join(DATA, "update.log")
        sleep1 = "ping -n 2 127.0.0.1 >nul"  # `timeout` fails without a console
        lines = ["@echo off", "chcp 65001 >nul", f'echo [%date% %time%] start pid={pid} >> "{ulog}"',
                 "set w=0", ":wait",
                 f'tasklist /FI "PID eq {pid}" 2>nul | find "{pid}" >nul || goto go',
                 f"{sleep1}", "set /a w+=1", "if %w% lss 30 goto wait",
                 f'taskkill /F /PID {pid} >nul 2>&1', ":go", f"{sleep1}"]
        if self._installed():
            lines += [f'echo [%date% %time%] running setup >> "{ulog}"',
                      f'start "" /wait "{new}" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCANCEL /NORUN /CLOSEAPPLICATIONS',
                      f'echo [%date% %time%] setup exit %errorlevel% >> "{ulog}"']
        else:
            lines += ["set n=0", ":retry", f'move /y "{new}" "{exe}" >nul 2>&1 && goto moved',
                      "set /a n+=1", f"{sleep1}", "if %n% lss 20 goto retry",
                      f'echo [%date% %time%] move failed >> "{ulog}"', ":moved"]
        if relaunch:
            lines += [f'echo [%date% %time%] relaunch >> "{ulog}"', f'start "" "{exe}"']
        lines += ['del "%~f0"']
        with open(bat, "w", encoding="utf-8") as f:
            f.write("\r\n".join(lines) + "\r\n")
        flags = 0x08000000 | 0x00000200  # CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP
        try:
            subprocess.Popen(["cmd", "/c", bat], creationflags=flags | 0x01000000, close_fds=True)  # + BREAKAWAY_FROM_JOB
        except OSError:
            subprocess.Popen(["cmd", "/c", bat], creationflags=flags, close_fds=True)
        log(f"apply update {new} relaunch={relaunch} installed={self._installed()}")

    def _exit_soon(self):
        def bye():
            time.sleep(0.5)
            try:
                if self.client: self.run(self._disconnect(), 5)
            except Exception: pass
            os._exit(0)
        threading.Thread(target=bye, daemon=True).start()

    @safe
    def do_update(self, url):
        new = self._download_update(url)
        self._apply_update(new, relaunch=True)
        self._exit_soon()
        return True

    @safe
    def prefetch_update(self, url, version):
        """Background download for automatic updates; installs on next quit or when the user clicks restart."""
        new = self._download_update(url, quiet=True)
        self.pending_update = new
        self.emit("update_ready", {"version": version})
        return True

    @safe
    def restart_to_update(self):
        new = getattr(self, "pending_update", None)
        if not new or not os.path.exists(new): raise Exception("更新包不见了，请重新检查更新")
        self._apply_update(new, relaunch=True)
        self._exit_soon()
        return True

    @safe
    def set_unread(self, n):
        t = getattr(self, "tray", None)
        if t: t.set_unread(n)
        return True

    @safe
    def hide_to_tray(self):
        t = getattr(self, "tray", None)
        if t and t.icon: t.hide(); return True
        return False

    @safe
    def set_titlebar(self, dark, caption="", text=""):
        """Match the native Windows title bar to the app theme (dark mode + Win11 caption colour)."""
        if os.name != "nt": return False
        import ctypes
        from ctypes import wintypes
        user32, dwm = ctypes.windll.user32, ctypes.windll.dwmapi
        hwnd = 0
        try:
            hwnd = int(self.window.native.Handle.ToInt64())
        except Exception:
            hwnd = user32.FindWindowW(None, self.window.title if self.window else APP)
        if not hwnd: return False
        val = ctypes.c_int(1 if dark else 0)
        for attr in (20, 19):  # DWMWA_USE_IMMERSIVE_DARK_MODE (new / pre-20H1)
            if dwm.DwmSetWindowAttribute(wintypes.HWND(hwnd), attr, ctypes.byref(val), ctypes.sizeof(val)) == 0: break
        def colorref(h):
            h = h.lstrip("#"); r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
            return ctypes.c_int(r | (g << 8) | (b << 16))
        try:
            if caption: c = colorref(caption); dwm.DwmSetWindowAttribute(wintypes.HWND(hwnd), 35, ctypes.byref(c), 4)  # caption colour (Win11)
            if text: c = colorref(text); dwm.DwmSetWindowAttribute(wintypes.HWND(hwnd), 36, ctypes.byref(c), 4)
        except Exception:
            pass
        # force a non-client repaint (Windows 10 needs this)
        user32.SetWindowPos(wintypes.HWND(hwnd), 0, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0004 | 0x0010 | 0x0020)
        return True

    # ---------- AI ad detection (OpenAI-compatible: DeepSeek / OpenAI / any) ----------
    def _ai_cache_path(self):
        return os.path.join(DATA, "ai_ads.json")

    def _ai_cache(self):
        if getattr(self, "_aic", None) is None:
            try:
                with open(self._ai_cache_path(), encoding="utf-8") as f: self._aic = json.load(f)
            except Exception:
                self._aic = {}
        return self._aic

    def _ai_save(self):
        c = self._ai_cache()
        if len(c) > 20000:
            for k in list(c)[:len(c) - 20000]: c.pop(k)
        with open(self._ai_cache_path(), "w", encoding="utf-8") as f: json.dump(c, f, ensure_ascii=False)

    AI_PROMPT = ("你是 Telegram 群聊/频道的广告识别器。判断每条消息是否是广告或垃圾推广："
                 "包括推广其他频道/群/机器人、引流加好友、卖课/卖号/代充/代开、博彩、色情引流、币圈拉盘喊单、刷单兼职、"
                 "赞助商推广、带邀请码的拉新、与上下文无关的营销。正常聊天、新闻、正常分享链接、频道自己的正常内容不算广告。"
                 "只输出 JSON：{\"ads\":[广告消息的 id 列表]}，不要输出其他内容。")

    def _ai_shots(self):
        ex = self._ai_examples()
        out = ""
        if ex["ads"]: out += "\n\n用户亲手标记过的广告（和这些相似的也算广告）：\n" + "\n".join("- " + e["t"][:200].replace("\n", " ") for e in ex["ads"][-15:])
        if ex["oks"]: out += "\n\n用户标记过「不是广告」的（类似的不要判成广告）：\n" + "\n".join("- " + e["t"][:200].replace("\n", " ") for e in ex["oks"][-10:])
        return out

    @safe
    def ai_cached(self, chat_id, ids):
        c = self._ai_cache()
        return {str(i): c[f"{chat_id}:{i}"] for i in ids if f"{chat_id}:{i}" in c}

    @safe
    def ai_classify(self, chat_id, items, chat_title=""):
        """items: [{id, text}] -> {id: true/false}. Results are cached per message."""
        import requests
        a = self.cfg.get("ai") or {}
        if not a.get("api_key"): raise Exception("还没填 AI 的 API Key")
        c = self._ai_cache(); out = {}; todo = []
        for it in items:
            k = f"{chat_id}:{it['id']}"
            if k in c: out[str(it["id"])] = c[k]
            elif (it.get("text") or "").strip(): todo.append(it)
        if a.get("provider") == "jev":
            out.update(self._ai_jev(a, chat_id, todo, chat_title, c))
            if todo: self._ai_save()
            return out
        for i in range(0, len(todo), 25):
            batch = todo[i:i + 25]
            body = "\n".join(f"[id={x['id']}] " + x["text"].replace("\n", " ")[:600] for x in batch)
            px = self._proxy_url() if a.get("use_proxy") else None
            url = a.get("base_url", "https://api.deepseek.com").rstrip("/")
            if not url.endswith("/chat/completions"):
                url += "/chat/completions" if url.endswith("/v1") or "deepseek" in url else "/v1/chat/completions"
            r = requests.post(url, timeout=40, proxies={"http": px, "https": px} if px else None,
                              headers={"Authorization": f"Bearer {a['api_key']}", "Content-Type": "application/json"},
                              json={"model": a.get("model") or "deepseek-chat", "temperature": 0,
                                    "response_format": {"type": "json_object"},
                                    "messages": [{"role": "system", "content": self.AI_PROMPT + self._ai_shots()},
                                                 {"role": "user", "content": f"来源：{chat_title}\n\n{body}"}]})
            if r.status_code != 200:
                raise Exception(f"AI 接口返回 {r.status_code}：{r.text[:200]}")
            txt = r.json()["choices"][0]["message"]["content"]
            try:
                ads = set(int(x) for x in json.loads(txt[txt.find("{"):txt.rfind("}") + 1]).get("ads", []))
            except Exception:
                log(f"ai parse failed: {txt[:300]}"); ads = set()
            for x in batch:
                v = x["id"] in ads
                c[f"{chat_id}:{x['id']}"] = v; out[str(x["id"])] = v
        if todo: self._ai_save()
        return out

    JEV_Q = "Is this Telegram message an advertisement, spam or self-promotion? (这条 Telegram 消息是广告、引流或垃圾推广吗？)"
    JEV_CRIT = {"true": "Promotes another channel/group/bot, asks to add contacts, sells accounts/top-ups/invoices/courses, gambling, porn funnels, crypto pump calls, paid tasks, sponsor ads, referral or invite codes (推广频道/群/机器人、引流加好友、代充代开卖号、博彩、色情引流、喊单、刷单、赞助、邀请码拉新)",
                "false": "Normal chat, questions, news, the channel's own regular content, ordinary link sharing (正常聊天、提问、新闻、频道自己的正常内容、普通分享)"}

    def _ai_jev(self, a, chat_id, todo, chat_title, cache):
        """TypeSafe Jev (System One): one Noul per message, many messages per request, calibrated probability."""
        import requests
        px = self._proxy_url() if a.get("use_proxy") else None
        thr = float(a.get("threshold") or 0.7)
        out = {}
        for i in range(0, len(todo), 40):
            batch = todo[i:i + 40]
            ex = self._ai_examples()
            shots = {}
            if ex["ads"]: shots["ads_the_user_marked"] = [e["t"][:200] for e in ex["ads"][-12:]]
            if ex["oks"]: shots["not_ads_the_user_marked"] = [e["t"][:200] for e in ex["oks"][-8:]]
            qs = {f"m{x['id']}": {"type": "noul", "criteria": self.JEV_CRIT,
                                  "instructions": {"message": x["text"][:800], "question": self.JEV_Q, **shots}} for x in batch}
            r = requests.post(a.get("base_url") or "https://api.typesafe.ai/v1/systemone", timeout=30,
                              proxies={"http": px, "https": px} if px else None,
                              headers={"Authorization": f"Bearer {a['api_key']}", "Content-Type": "application/json"},
                              json={"model": a.get("model") or "jev-latest",
                                    "state": {"source": chat_title or "Telegram group or channel",
                                              "task": "Judge each message on its own."},
                                    "questions": qs})
            if r.status_code != 200:
                raise Exception(f"Jev 接口返回 {r.status_code}：{r.text[:200]}")
            ans = r.json().get("answers", {})
            for x in batch:
                p = (ans.get(f"m{x['id']}") or {}).get("noul")
                v = bool(p is not None and p >= thr)
                cache[f"{chat_id}:{x['id']}"] = v; out[str(x["id"])] = v
            log(f"jev {len(batch)} msgs, ads={sum(1 for x in batch if out[str(x['id'])])}, tokens={r.json().get('usage')}")
        return out

    @safe
    def ai_mark(self, chat_id, msg_id, is_ad, text=""):
        # manual marks are stored as "ad"/"ok" so they always beat the model and work in channels too
        self._ai_cache()[f"{chat_id}:{msg_id}"] = "ad" if is_ad else "ok"; self._ai_save()
        text = (text or "").strip()
        if len(text) >= 4:   # remember it as a teaching example
            ex = self._ai_examples()
            for k in ("ads", "oks"): ex[k] = [x for x in ex[k] if x["t"] != text]
            ex["ads" if is_ad else "oks"].append({"t": text[:600], "chat": chat_id, "ts": int(time.time())})
            ex["ads"] = ex["ads"][-300:]; ex["oks"] = ex["oks"][-300:]
            with open(os.path.join(DATA, "ai_examples.json"), "w", encoding="utf-8") as f: json.dump(ex, f, ensure_ascii=False)
        return True

    def _ai_examples(self):
        try:
            with open(os.path.join(DATA, "ai_examples.json"), encoding="utf-8") as f: ex = json.load(f)
        except Exception:
            ex = {}
        ex.setdefault("ads", []); ex.setdefault("oks", [])
        return ex

    @safe
    def ai_examples(self):
        return self._ai_examples()

    @safe
    def ai_forget_example(self, text):
        ex = self._ai_examples()
        for k in ("ads", "oks"): ex[k] = [x for x in ex[k] if x["t"] != text]
        with open(os.path.join(DATA, "ai_examples.json"), "w", encoding="utf-8") as f: json.dump(ex, f, ensure_ascii=False)
        return True

    @safe
    def ai_test(self):
        c = self._ai_cache(); c.pop("0:1", None); c.pop("0:2", None)
        r = Core.ai_classify.__wrapped__(self, 0, [{"id": 1, "text": "加我飞机 @xxxx 高价收U 秒到账，代开各类发票，进群领红包"}, {"id": 2, "text": "今晚有人一起去吃饭吗"}], "测试")
        c.pop("0:1", None); c.pop("0:2", None)
        if r.get("1") is not True: raise Exception("接口通了，但模型没认出测试广告，换个模型试试")
        return r

    @safe
    def read_log(self, lines=300):
        try:
            with open(LOG_PATH, encoding="utf-8", errors="ignore") as f:
                return "".join(f.readlines()[-lines:])
        except Exception:
            return ""

    @safe
    def open_data_dir(self):
        if os.name == "nt": os.startfile(DATA)
        return DATA

    # ---------- live updates ----------
    def _register(self):
        c = self.client

        @c.on(events.NewMessage())
        async def on_new(ev):
            m = ev.message
            try: await m.get_sender()
            except Exception: pass
            d = self._msg(m)
            if self.cfg.get("antirecall") and not d.get("service"):
                self.store.put(ev.chat_id, d)
            self.emit("new", {"chat": ev.chat_id, "msg": d})
            if not m.out and self.cfg.get("notify"):
                try:
                    chat = await ev.get_chat()
                    if await self._chat_muted(ev.chat_id, chat) and not (ev.is_group and m.mentioned and self.cfg.get("notify_mentions", True)):
                        return
                    self._notify(_name(chat), (d.get("sender") + ": " if ev.is_group and d.get("sender") else "") + (d.get("text") or "[媒体]"), ev.chat_id)
                except Exception:
                    pass

        @c.on(events.Raw(types.UpdateNotifySettings))
        async def on_notify_settings(up):
            p = up.peer
            if isinstance(p, types.NotifyPeer):
                pid = utils.get_peer_id(p.peer)
                e = self.entities.get(pid)
                kind = self._mute_kind(e) if e else ("user" if isinstance(p.peer, types.PeerUser) else "group")
                m = self._is_muted(up.notify_settings)
                self.muted[pid] = self.mute_defaults[kind] if m is None else m
                self.emit("mute", {"chat": pid, "muted": self.muted[pid]})
            else:
                key = {types.NotifyUsers: "user", types.NotifyChats: "group", types.NotifyBroadcasts: "channel"}.get(type(p))
                if key:
                    self.mute_defaults[key] = bool(self._is_muted(up.notify_settings))
                    self.muted.clear()
                    self.emit("mute_defaults", self.mute_defaults)

        @c.on(events.Raw((types.UpdatePinnedMessages, types.UpdatePinnedChannelMessages)))
        async def on_pinned(up):
            try:
                pid = utils.get_peer_id(up.peer) if isinstance(up, types.UpdatePinnedMessages) else utils.get_peer_id(types.PeerChannel(up.channel_id))
                self.emit("pinned", {"chat": pid})
            except Exception:
                pass

        @c.on(events.Raw((types.UpdateDialogFilter, types.UpdateDialogFilters, types.UpdateDialogFilterOrder)))
        async def on_folders(up):
            self.emit("folders", {})

        @c.on(events.MessageEdited())
        async def on_edit(ev):
            d = self._msg(ev.message)
            n = len(self.store.put(ev.chat_id, d)) if self.cfg.get("antirecall") else 0
            d["edited_count"] = n
            self.emit("edit", {"chat": ev.chat_id, "msg": d})

        @c.on(events.MessageDeleted())
        async def on_del(ev):
            if self.cfg.get("antirecall"):
                hit = self.store.mark_deleted(ev.chat_id, ev.deleted_ids)
                self.emit("deleted", {"items": [[c_, i] for c_, i in hit], "chat": ev.chat_id, "ids": ev.deleted_ids, "keep": True})
            else:
                self.emit("deleted", {"chat": ev.chat_id, "ids": ev.deleted_ids, "keep": False})

        @c.on(events.UserUpdate())
        async def on_user(ev):
            if ev.typing:
                self.emit("typing", {"chat": ev.chat_id, "user": ev.user_id})
            elif ev.online is not None:
                self.emit("status", {"user": ev.user_id, "online": ev.online})

    def _notify(self, title, body, chat_id):
        self.emit("notify", {"title": title, "body": body[:140], "chat": chat_id})

    AUMID = "LiteGram.Desktop"

    def _toaster(self):
        """Register an AppUserModelID (name + icon) so Windows shows LiteGram's icon on notifications."""
        if getattr(self, "_toaster_obj", None):
            return self._toaster_obj
        import winreg
        icon_png = os.path.join(DATA, "app_icon.png")
        try:
            if not os.path.exists(icon_png):
                from PIL import Image
                base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
                Image.open(os.path.join(base, "icon.ico")).convert("RGBA").resize((256, 256)).save(icon_png)
        except Exception as e:
            log(f"toast icon: {e}")
        try:
            k = winreg.CreateKey(winreg.HKEY_CURRENT_USER, rf"Software\Classes\AppUserModelId\{self.AUMID}")
            winreg.SetValueEx(k, "DisplayName", 0, winreg.REG_SZ, APP)
            if os.path.exists(icon_png):
                winreg.SetValueEx(k, "IconUri", 0, winreg.REG_SZ, icon_png)
            winreg.SetValueEx(k, "IconBackgroundColor", 0, winreg.REG_SZ, "FF3B82F6")
            winreg.CloseKey(k)
        except Exception as e:
            log(f"aumid register: {e}")
        from windows_toasts import InteractableWindowsToaster
        self._toaster_obj = InteractableWindowsToaster(APP, notifierAUMID=self.AUMID)
        return self._toaster_obj

    @safe
    def toast(self, title, body, chat_id=None):
        if os.name != "nt": return False
        from windows_toasts import Toast, ToastDisplayImage, ToastImagePosition
        t = Toast(); t.text_fields = [title, body[:140]]
        av = os.path.join(DATA, "cache", f"av_{chat_id}.jpg") if chat_id is not None else None
        if av and os.path.exists(av):
            try: t.AddImage(ToastDisplayImage.fromPath(av, position=ToastImagePosition.AppLogo, circleCrop=True))
            except Exception as e: log(f"toast avatar: {e}")
        if chat_id is not None:
            def activated(*_):
                try:
                    tr = getattr(self, "tray", None)
                    if tr: tr.show()
                    else:
                        try: self.window.show(); self.window.restore()
                        except Exception: pass
                    try: self.bring_front()
                    except Exception as e: log(f"bring_front: {e}")
                    self.window.evaluate_js(f"window.openChat && openChat({int(chat_id)})")
                except Exception as e:
                    log(f"toast click: {e}")
            t.on_activated = activated
        try:
            self._toaster().show_toast(t)
        except Exception as e:
            log(f"toast failed, fallback: {e}")
            from windows_toasts import WindowsToaster
            t2 = Toast(); t2.text_fields = [title, body[:140]]
            WindowsToaster(APP).show_toast(t2)
        return True
