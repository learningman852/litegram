"""System tray (notification area, bottom-right of the Windows taskbar)."""
import os, sys, threading
from PIL import Image, ImageDraw


def _resource(p):
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, p)


class Tray:
    def __init__(self, core, window):
        self.core, self.window = core, window
        self.icon = None
        self.visible = True
        self.unread = 0
        try:
            self.base = Image.open(_resource("icon.ico")).convert("RGBA").resize((64, 64))
        except Exception:
            self.base = Image.new("RGBA", (64, 64), (59, 130, 246, 255))

    def _image(self):
        im = self.base.copy()
        if self.unread and self.core.cfg.get("tray_badge", False):  # off: user doesn't want the red dot
            d = ImageDraw.Draw(im)
            d.ellipse([34, 0, 63, 29], fill=(239, 68, 68, 255), outline=(255, 255, 255, 255), width=3)
        return im

    def start(self):
        try:
            import pystray
        except Exception:
            return False
        M = pystray.MenuItem
        dnd = lambda item: not self.core.cfg.get("notify", True)
        auto = lambda item: self.core.cfg.get("close_to_tray", True)
        menu = pystray.Menu(
            M("显示 LiteGram", self.show, default=True),
            pystray.Menu.SEPARATOR,
            M("全部标为已读", lambda: self._js("readAll()")),
            M("勿扰模式（暂停通知）", self.toggle_dnd, checked=dnd),
            M("关闭窗口时最小化到托盘", self.toggle_close, checked=auto),
            pystray.Menu.SEPARATOR,
            M("检查更新", lambda: (self.show(), self._js("checkUpdate(true)"))),
            M("设置", lambda: (self.show(), self._js("openSettings()"))),
            pystray.Menu.SEPARATOR,
            M("退出", self.quit),
        )
        self.icon = pystray.Icon("LiteGram", self._image(), "LiteGram", menu)
        self.icon.run_detached()
        return True

    def _js(self, code):
        try: self.window.evaluate_js(code)
        except Exception: pass

    def set_unread(self, n):
        n = int(n or 0)
        if self.icon and bool(n) != bool(self.unread):
            self.unread = n; self.icon.icon = self._image()
        self.unread = n
        if self.icon:
            self.icon.title = f"LiteGram · {n} 条未读" if n else "LiteGram"

    def show(self, *a):
        self.visible = True
        try:
            self.window.show(); self.window.restore()
        except Exception: pass
        try: self.core.bring_front()
        except Exception: pass
        self._js("window.focus()")

    def hide(self):
        self.visible = False
        try: self.window.hide()
        except Exception: pass

    def toggle_dnd(self, *a):
        self.core.cfg["notify"] = not self.core.cfg.get("notify", True)
        from core import save_cfg; save_cfg(self.core.cfg)
        self._js(f"S.cfg.notify={'true' if self.core.cfg['notify'] else 'false'}")

    def toggle_close(self, *a):
        self.core.cfg["close_to_tray"] = not self.core.cfg.get("close_to_tray", True)
        from core import save_cfg; save_cfg(self.core.cfg)
        self._js(f"S.cfg.close_to_tray={'true' if self.core.cfg['close_to_tray'] else 'false'}")

    def quit(self, *a):
        self.core.quitting = True
        pend = getattr(self.core, "pending_update", None)
        if pend and os.path.exists(pend):
            try: self.core._apply_update(pend, relaunch=False)
            except Exception: pass
        try: self.icon.stop()
        except Exception: pass
        try:
            if self.core.client: self.core.run(self.core._disconnect(), 5)
        except Exception: pass
        os._exit(0)
