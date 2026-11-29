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


# 6) LiteGram keyword filter: hide group/channel messages containing blocked words (whole album), whitelist words win
FILTER_HELPER = """

// LiteGram: words are kept in UserDefaults, edited from Settings -> LiteGram 过滤
private func liteGramWords(_ key: String) -> [String] {
    let s = (UserDefaults.standard.string(forKey: key) ?? "").lowercased()
    return s.components(separatedBy: CharacterSet(charactersIn: " ,，、;；\\n")).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
}
"""
def keyword_filter(s):
    s = s.replace("""    var count = 0
    loop: for entry in view.entries {
        var message = entry.message.withAppliedEphemeralReplacementMessage()""", """    // LiteGram: find blocked messages first so a whole album disappears together
    let liteGramBlocked = liteGramWords("litegram.blocked")
    var liteGramHiddenIds = Set<MessageId>()
    var liteGramHiddenGroups = Set<Int64>()
    if !liteGramBlocked.isEmpty {
        let liteGramWhite = liteGramWords("litegram.whitelist")
        for entry in view.entries {
            let m = entry.message
            if !m.flags.contains(.Incoming) {
                continue
            }
            let ns = m.id.peerId.namespace
            if ns != Namespaces.Peer.CloudChannel && ns != Namespaces.Peer.CloudGroup {
                continue
            }
            let t = m.text.lowercased()
            if t.isEmpty || liteGramWhite.contains(where: { t.contains($0) }) {
                continue
            }
            if liteGramBlocked.contains(where: { t.contains($0) }) {
                liteGramHiddenIds.insert(m.id)
                if let g = m.groupingKey {
                    liteGramHiddenGroups.insert(g)
                }
            }
        }
    }

    var count = 0
    loop: for entry in view.entries {
        var message = entry.message.withAppliedEphemeralReplacementMessage()""", 1)
    s = s.replace("""        if pendingRemovedMessages.contains(message.id) {
            continue
        }
""", """        if pendingRemovedMessages.contains(message.id) {
            continue
        }
        if liteGramHiddenIds.contains(message.id) {
            continue
        }
        if let g = message.groupingKey, liteGramHiddenGroups.contains(g) {
            continue
        }
""", 1)
    return s + FILTER_HELPER
edit("submodules/TelegramUI/Sources/ChatHistoryEntriesForView.swift", keyword_filter, "keyword filter")

SETTINGS_HELPER = """

// LiteGram: a small editor for the filter words
func liteGramOpenFilterSettings() {
    let d = UserDefaults.standard
    let alert = UIAlertController(title: "LiteGram 过滤", message: "群和频道里含屏蔽词的消息会被隐藏（多图消息整组隐藏）。含白名单词的消息不过滤。多个词用空格或逗号隔开，改完重新打开聊天生效。", preferredStyle: .alert)
    alert.addTextField { field in
        field.placeholder = "屏蔽词，例如：代开 发票 刷单"
        field.text = d.string(forKey: "litegram.blocked") ?? ""
        field.clearButtonMode = .whileEditing
    }
    alert.addTextField { field in
        field.placeholder = "白名单词，例如：公告 官方"
        field.text = d.string(forKey: "litegram.whitelist") ?? ""
        field.clearButtonMode = .whileEditing
    }
    alert.addAction(UIAlertAction(title: "取消", style: .cancel, handler: nil))
    alert.addAction(UIAlertAction(title: "保存", style: .default, handler: { _ in
        d.set(alert.textFields?[0].text ?? "", forKey: "litegram.blocked")
        d.set(alert.textFields?[1].text ?? "", forKey: "litegram.whitelist")
    }))
    var top: UIViewController?
    for scene in UIApplication.shared.connectedScenes {
        if let windowScene = scene as? UIWindowScene {
            for window in windowScene.windows where window.isKeyWindow {
                top = window.rootViewController
            }
        }
    }
    while let presented = top?.presentedViewController {
        top = presented
    }
    top?.present(alert, animated: true, completion: nil)
}
"""
def settings_entry(s):
    s = s.replace("""    items[.advanced]!.append(PeerInfoScreenDisclosureItem(id: 3, text: presentationData.strings.Settings_Appearance, icon: PresentationResourcesSettings.appearance, action: {
        interaction.openSettings(.appearance)
    }))""", """    items[.advanced]!.append(PeerInfoScreenDisclosureItem(id: 3, text: presentationData.strings.Settings_Appearance, icon: PresentationResourcesSettings.appearance, action: {
        interaction.openSettings(.appearance)
    }))
    items[.advanced]!.append(PeerInfoScreenDisclosureItem(id: 90, text: "LiteGram 过滤", icon: PresentationResourcesSettings.dataAndStorage, action: {
        liteGramOpenFilterSettings()
    }))""", 1)
    return s + SETTINGS_HELPER
edit("submodules/TelegramUI/Components/PeerInfo/PeerInfoScreen/Sources/PeerInfoSettingsItems.swift", settings_entry, "LiteGram settings entry")

# 7) LiteGram icon colours: white plane on the blue-indigo gradient used by the desktop app
def icon(s):
    d = json.loads(s)
    for g in d.get("groups", []):
        for l in g.get("layers", []):
            if l.get("name") == "Oval":
                for f in l.get("fill-specializations", []):
                    v = f.get("value")
                    if isinstance(v, dict) and "linear-gradient" in v:
                        v["linear-gradient"] = ["srgb:0.23137,0.50980,0.96471,1.00000", "srgb:0.38824,0.40000,0.94510,1.00000"]
                    elif isinstance(v, dict) and "automatic-gradient" in v:
                        v["automatic-gradient"] = "srgb:0.38824,0.40000,0.94510,1.00000"
    return json.dumps(d, indent=2)
edit("Telegram/Telegram-iOS/Telegram.icon/icon.json", icon, "LiteGram icon")


# 8) hide the Calls tab by default (user asked; can still be turned back on in Recent Calls settings)
edit("submodules/TelegramUIPreferences/Sources/CallListSettings.swift", lambda s: s.replace("""            if let value = self._showTab {
                return value
            } else {
                return true
            }""", """            if let value = self._showTab {
                return value
            } else {
                return false
            }""", 1), "hide Calls tab")

# 4) upstream's fake provisioning profiles expire; use re-signed copies with a later ExpirationDate
import shutil
here = pathlib.Path(__file__).resolve().parent / "profiles"
for f in here.glob("*.mobileprovision"):
    shutil.copy(f, root / "build-system/fake-codesigning/profiles" / f.name)
done.append(f"{len(list(here.glob('*.mobileprovision')))} fresh profiles")

print("LiteGram patches applied:", ", ".join(done))
