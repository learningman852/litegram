#!/usr/bin/env python3
"""Turn an official Telegram-iOS checkout into LiteGram for iOS. Run from the Telegram-iOS root."""
import json, re, sys, pathlib

root = pathlib.Path(".")
done = []

def edit(path, fn, what):
    p = root / path
    s = p.read_text(encoding="utf-8")
    t = fn(s)
    if t == s:
        sys.exit(f"patch failed: {what} ({path}) — upstream changed, update ios/patch.py")
    p.write_text(t, encoding="utf-8")
    done.append(what)

# 1) never request sponsored messages (the channel ads)
def no_ads(s):
    s = s.replace("private class AdMessagesHistoryContextImpl {",
                  "// LiteGram: sponsored messages are never requested\nlet liteGramAdsEnabled = false\n\nprivate class AdMessagesHistoryContextImpl {", 1)
    return s.replace("            guard let inputPeer else {\n                return .single((nil, nil, nil, []))",
                     "            guard let inputPeer, liteGramAdsEnabled else {\n                return .single((nil, nil, nil, []))", 1)
edit("submodules/TelegramCore/Sources/TelegramEngine/Messages/AdMessages.swift", no_ads, "block sponsored messages")

# 2) app name on the home screen
edit("Telegram/BUILD", lambda s: s.replace("<key>CFBundleDisplayName</key>\n    <string>Telegram</string>",
                                           "<key>CFBundleDisplayName</key>\n    <string>LiteGram</string>"), "display name LiteGram")

# 3) build configuration for an unsigned (fake-codesigned) build: no Siri / iCloud entitlements
cfg = json.loads((root / "build-system/appstore-configuration.json").read_text())
cfg.update({"enable_siri": False, "enable_icloud": False, "is_appstore_build": "false"})
# api_id 8 belongs to the official app; a re-signed build can't pass its app checks, so use the user's own
import os
if os.environ.get("TG_API_ID") and os.environ.get("TG_API_HASH"):
    cfg["api_id"] = os.environ["TG_API_ID"].strip(); cfg["api_hash"] = os.environ["TG_API_HASH"].strip()
    done.append("own api_id")
else:
    print("WARNING: TG_API_ID / TG_API_HASH secrets not set, falling back to the official api_id")
(root / "build-system/litegram-configuration.json").write_text(json.dumps(cfg, indent=2))
done.append("litegram-configuration.json")

# 5) self-signed installs usually have no App Group entitlement: containerURL() is nil and the stock app
#    stops on a blank screen ("Error 2"). Fall back to the app's own Documents folder so it boots.
def app_group_fallback(s):
    s = s.replace("""        configuration.sharedContainerIdentifier = appGroupName""",
                  """        if FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroupName) != nil {
            configuration.sharedContainerIdentifier = appGroupName
        }""", 1)
    return s.replace("""        guard let appGroupUrl = maybeAppGroupUrl else {
            self.mainWindow?.presentNative(UIAlertController(title: nil, message: "Error 2", preferredStyle: .alert))
            return true
        }""", """        // LiteGram: no App Group when self-signed -> keep data in Documents instead of stopping with "Error 2"
        let appGroupUrl: URL
        if let existing = maybeAppGroupUrl {
            appGroupUrl = existing
        } else {
            let documentsUrl = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            let fallbackUrl = documentsUrl.appendingPathComponent("litegram-shared", isDirectory: true)
            let _ = try? FileManager.default.createDirectory(at: fallbackUrl, withIntermediateDirectories: true, attributes: nil)
            appGroupUrl = fallbackUrl
        }""", 1)
edit("submodules/TelegramUI/Sources/AppDelegate.swift", app_group_fallback, "app group fallback for self-signed installs")

# 4) upstream's fake provisioning profiles expire; use re-signed copies with a later ExpirationDate
import shutil
here = pathlib.Path(__file__).resolve().parent / "profiles"
for f in here.glob("*.mobileprovision"):
    shutil.copy(f, root / "build-system/fake-codesigning/profiles" / f.name)
done.append(f"{len(list(here.glob('*.mobileprovision')))} fresh profiles")

print("LiteGram patches applied:", ", ".join(done))
