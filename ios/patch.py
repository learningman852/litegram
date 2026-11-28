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
(root / "build-system/litegram-configuration.json").write_text(json.dumps(cfg, indent=2))
done.append("litegram-configuration.json")

# 4) upstream's fake provisioning profiles expire; use re-signed copies with a later ExpirationDate
import shutil
here = pathlib.Path(__file__).resolve().parent / "profiles"
for f in here.glob("*.mobileprovision"):
    shutil.copy(f, root / "build-system/fake-codesigning/profiles" / f.name)
done.append(f"{len(list(here.glob('*.mobileprovision')))} fresh profiles")

print("LiteGram patches applied:", ", ".join(done))
