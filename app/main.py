import os, sys, inspect
import webview
from core import Core, APP, log
from version import VERSION

def resource(p):
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, p)

EXPOSE = ["get_state", "save_config", "connect", "send_code", "sign_in", "check_password", "start_qr", "logout",
          "get_dialogs", "get_messages", "chat_info", "avatar", "media", "download", "send", "send_files", "edit",
          "delete", "forward", "mark_read", "force_read", "read_all", "typing", "edit_history", "translate",
          "open_url", "join_or_open", "global_search", "toggle_mute", "clear_cache", "open_data_dir", "toast", "version", "check_update", "do_update", "set_unread", "hide_to_tray", "get_folders", "list_downloads", "open_path", "remove_download", "get_privacy", "set_privacy", "get_feed", "prefetch_update", "restart_to_update", "cached_dialogs", "load_all_dialogs", "dialog_info", "fetch_dialogs", "read_log", "media_base", "list_videos", "get_watch", "set_watch", "set_titlebar", "ai_cached", "ai_classify", "ai_mark", "ai_test", "get_comments", "send_comment", "set_screen_privacy", "search_from", "repeat", "send_blobs"]

def build_api(core):
    ns = {}
    for name in EXPOSE:
        def make(n):
            def f(self, *a): return getattr(core, n)(*a)
            f.__name__ = n
            return f
        ns[name] = make(name)
    return type("Api", (), ns)()

def main():
    log(f"start LiteGram {VERSION} exe={sys.executable} args={sys.argv[1:]}")
    if os.name == "nt":
        try:
            import ctypes; ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("LiteGram.Desktop")
        except Exception:
            pass
    core = Core()
    api = build_api(core)
    win = webview.create_window(APP, resource(os.path.join("ui", "index.html")), js_api=api,
                                width=1180, height=760, min_size=(820, 560), background_color="#f4f6fb", text_select=True)
    core.window = win
    core.quitting = False
    from tray import Tray
    tray = Tray(core, win)
    core.tray = tray

    def on_closing():
        if core.quitting or not core.cfg.get("close_to_tray", True) or core.tray.icon is None:
            pend = getattr(core, "pending_update", None)
            if pend and os.path.exists(pend):
                try: core._apply_update(pend, relaunch=False)
                except Exception: pass
            os._exit(0)
        tray.hide()
        return False  # keep running in the tray

    win.events.closing += on_closing
    start_hidden = "--tray" in sys.argv

    def on_shown():
        ok = tray.start()
        if start_hidden and ok:
            tray.hide()

    win.events.shown += on_shown
    webview.start(debug=bool(os.environ.get("LITEGRAM_DEBUG")), private_mode=True,
                  storage_path=os.path.join(os.environ.get("APPDATA", "."), APP, "webview"))

if __name__ == "__main__":
    main()
