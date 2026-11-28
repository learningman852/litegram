import os, sys, inspect
import webview
from core import Core, APP

def resource(p):
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, p)

EXPOSE = ["get_state", "save_config", "connect", "send_code", "sign_in", "check_password", "start_qr", "logout",
          "get_dialogs", "get_messages", "chat_info", "avatar", "media", "download", "send", "send_files", "edit",
          "delete", "forward", "mark_read", "force_read", "read_all", "typing", "edit_history", "translate",
          "open_url", "join_or_open", "global_search", "toggle_mute", "clear_cache", "open_data_dir", "toast"]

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
    core = Core()
    api = build_api(core)
    win = webview.create_window(APP, resource(os.path.join("ui", "index.html")), js_api=api,
                                width=1180, height=760, min_size=(820, 560), background_color="#f4f6fb")
    core.window = win
    webview.start(debug=bool(os.environ.get("LITEGRAM_DEBUG")), private_mode=False,
                  storage_path=os.path.join(os.environ.get("APPDATA", "."), APP, "webview"))

if __name__ == "__main__":
    main()
