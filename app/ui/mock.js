// Preview-only fake backend, used when the page is opened outside the app with ?mock
(function () {
  if (!/[?&]mock/.test(location.search)) return;
  const now = Date.now(), iso = m => new Date(now - m * 60000).toISOString();
  const cfg = { api_id: '1', api_hash: 'x', proxy: { enabled: true, type: 'http', host: '127.0.0.1', port: 7890, user: '', password: '' },
    filters: { enabled: true, rules: [{ pattern: '广告', regex: false, action: 'collapse' }, { pattern: '代开|代充|刷单|博彩', regex: true, action: 'hide' }], blocked_senders: [{ id: 9, name: '刷屏哥' }], hide_blocked: true },
    ai: { enabled: true, api_key: 'sk-x', action: 'collapse' }, ghost: { no_read: true, no_typing: false, offline: false }, antirecall: true, translate_to: 'zh-CN', theme: /dark/.test(location.search) ? 'dark' : 'light', accent: '#3b82f6', notify: true };
  const dialogs = [
    { id: 101, title: 'NoBrand 运维通知', kind: 'channel', unread: 3, mentions: 0, pinned: true, muted: false, last: 'Network maintenance on Shanghai–Japan line', date: iso(8), has_photo: true, members: 12873, verified: true },
    { id: 102, title: '王小明', kind: 'user', unread: 2, mentions: 0, pinned: true, muted: false, last: '晚上一起吃火锅？', date: iso(3), has_photo: true, online: '在线' },
    { id: 103, title: 'Python 中文社区', kind: 'group', unread: 128, mentions: 1, pinned: false, muted: true, last: '张三: asyncio 那个坑我踩过', date: iso(15), has_photo: true, members: 48210 },
    { id: 104, title: '羊毛雷达', kind: 'bot', unread: 0, mentions: 0, pinned: false, muted: false, last: '今日精选 12 条已推送', date: iso(80), has_photo: true },
    { id: 105, title: 'Linux 爱好者', kind: 'group', unread: 0, mentions: 0, pinned: false, muted: false, last: '你: 已解决，谢谢', date: iso(300), has_photo: true, members: 9021 },
    { id: 106, title: 'Hacker News 中文', kind: 'channel', unread: 17, mentions: 0, pinned: false, muted: false, last: '[图片] 本周最热：Rust 2026 路线图', date: iso(1500), has_photo: true, members: 220330 },
    { id: 107, title: '李华', kind: 'user', unread: 0, mentions: 0, pinned: false, muted: false, last: '你: 文件收到了', date: iso(3000), has_photo: true, online: 'last:' + iso(40) },
    { id: 108, title: 'Telegram', kind: 'user', unread: 0, mentions: 0, pinned: false, muted: false, last: '登录码：*****', date: iso(9000), has_photo: true, verified: true },
  ];
  const msgs = {
    101: [
      { id: 50, out: false, post: true, text: '', date: iso(40), grouped: 5, media: { kind: 'photo' }, views: 1200 },
      { id: 51, out: false, post: true, text: '', date: iso(40), grouped: 5, media: { kind: 'photo' } },
      { id: 52, out: false, post: true, text: '今晚的夜景合集，喜欢的点个赞', date: iso(40), grouped: 5, media: { kind: 'photo' }, comments: 12 },
      { id: 53, out: false, post: true, text: '', date: iso(40), grouped: 5, media: { kind: 'video', duration: 30 } },
      { id: 60, out: false, post: true, text: '维护通知：今晚 02:00-04:00 上海-日本线路维护。', date: iso(10), comments: 0 },
    ],
    103: [
      { id: 1, out: false, text: '有人用过 Telethon 写客户端吗？', date: iso(60), sender_id: 11, sender: '张三' },
      { id: 2, out: false, text: '用过，配合 asyncio 很顺手', date: iso(58), sender_id: 12, sender: 'Alice' },
      { id: 3, out: false, text: '【广告】高价收 U，秒到账，联系 @xxx', date: iso(50), sender_id: 13, sender: '推广小号' },
      { id: 4, out: true, text: '我刚写了一个，带关键词过滤和防撤回 😎', date: iso(40), sender_id: 1 },
      { id: 5, out: false, text: '这条我发错了，马上撤回', date: iso(35), sender_id: 12, sender: 'Alice', deleted: true },
      { id: 6, out: false, text: '可以开源吗？想看看 https://github.com', date: iso(30), sender_id: 11, sender: '张三', reply_to: 4, edited_count: 2, edit_date: iso(29) },
      { id: 7, out: false, text: '代开发票，刷单返利', date: iso(25), sender_id: 14, sender: 'spam', grouped: 77, media: { kind: 'photo' } }, { id: 71, out: false, text: '', date: iso(25), sender_id: 14, sender: 'spam', grouped: 77, media: { kind: 'photo' } }, { id: 72, out: false, text: '', date: iso(25), sender_id: 14, sender: 'spam', grouped: 77, media: { kind: 'photo' } },
      { id: 8, out: false, text: '', date: iso(20), sender_id: 12, sender: 'Alice', media: { kind: 'file', name: 'telethon-tips.pdf', size: 2340000 } },
      { id: 9, out: false, text: 'asyncio 那个坑我踩过，run_coroutine_threadsafe 记得加超时', date: iso(15), sender_id: 11, sender: '张三', translated: null },
      { id: 10, out: true, text: '好主意，已经加了 👍', date: iso(14), sender_id: 1 },
    ],
  };
  const ok = d => Promise.resolve({ ok: true, data: d });
  window.MOCK_API = {
    get_state: () => ok({ cfg, has_api: !/auth/.test(location.search), session: true }),
    connect: () => ok({ authorized: true, me: { id: 1, name: '小冯', username: 'xiaofeng', phone: '86133' } }),
    get_dialogs: a => ok(a ? [] : dialogs), get_messages: (id) => ok(msgs[id] || msgs[103]), avatar: () => ok(null), media: () => ok(null),
    mark_read: () => ok('ghost'), save_config: () => ok({ reconnect: false }), chat_info: id => ok({ id, raw_id: id, username: 'pythoncn', about: 'Python 中文交流群，禁止广告', members: 48210 }),
    typing: () => ok(true), send: (c, t) => ok({ id: Date.now(), out: true, text: t, date: new Date().toISOString() }), start_qr: () => ok({ svg: '<svg></svg>' }),
    edit_history: () => ok([{ text: '可以开源吗', date: iso(30) }, { text: '可以开源吗？想看看', date: iso(29.5) }]), translate: t => ok('（译文）' + t), toast: () => ok(true), open_url: () => ok(true), version: () => ok({ version: '1.2.0' }), set_unread: () => ok(true), check_update: () => ok({ current: '1.1.0', latest: '1.2.0', has_update: true, notes: '- 新增软件内更新\n- 新增托盘图标', size: 17900000, url: 'x' }), do_update: () => ok(true), ai_cached: () => ok({}), ai_classify: (c, items) => ok(Object.fromEntries(items.map(x => [String(x.id), /收 ?U|github/.test(x.text)]))), ai_mark: () => ok(true), ai_test: () => ok({ 1: true }),
    get_comments: () => ok([{ id: 900, chat: -1009, sender_id: 31, sender: '路人甲', text: '好看！', date: iso(5) }, { id: 901, chat: -1009, sender_id: 32, sender: 'Bob', text: '求原图', date: iso(3), reply_to: 900 }]), send_comment: (c, p, t) => ok({ id: Date.now(), chat: -1009, sender_id: 1, sender: '小冯', text: t, date: new Date().toISOString(), out: true }),
    send_blobs: (c, files, cap) => ok(files.map((f, i) => ({ id: Date.now() + i, out: true, text: i ? '' : cap, date: new Date().toISOString(), media: { kind: 'photo' } }))),
    open_link: () => ok({ id: 101, title: 'NoBrand 运维通知', kind: 'channel' }), join_invite: () => ok({ id: 101, title: 'x' }), pending_link: () => ok(null), register_tg: () => ok({ cleared: true }),
    ai_examples: () => ok({ ads: [{ t: '代开发票，刷单返利 加我 @spam_bot' }], oks: [] }), ai_forget_example: () => ok(true),
    click_button: () => ok({ message: '已签到', alert: false }), bot_info: () => ok({ commands: [{ c: 'start', d: '开始' }, { c: 'help', d: '帮助' }], menu: null }),
    get_unread_page: (c) => ok({ msgs: (msgs[c] || msgs[103]).slice(), has_newer: false }), get_newer: () => ok({ msgs: [], has_newer: false }), get_pinned: (c) => ok(c == 103 ? [{ id: (msgs[103] || [{}]).slice(-3)[0].id || 1, text: '群规：禁止广告，违者直接踢出。新人请先看置顶文档。', mk: '' }, { id: 1, text: '', mk: 'photo' }] : []), pin_message: () => ok(true), get_around: (c) => ok({ msgs: (msgs[c] || msgs[103]).slice(), has_newer: false }),
    autoclick_add: (c, t, b, cmd, at) => ok([{ chat: c, title: t, button: b, cmd, time: at }]), autoclick_remove: () => ok([]), autoclick_update: () => ok([]), autoclick_now: () => ok({ ok: true, text: '签到成功 +1', list: [] }),
    set_archived: () => ok(true), set_pinned: () => ok(true), folder_set: () => ok(true), delete_dialog: () => ok(true),
    list_videos: () => ok([{ id: 1, chat: 103, title: 'Show S01E02.mp4', size: 512e6, duration: 2700, h: 1080, date: iso(60) }, { id: 2, chat: 103, title: 'Show S01E01.mp4', size: 498e6, duration: 2650, h: 1080, date: iso(120) }, { id: 3, chat: 103, title: '夜景延时', size: 80e6, duration: 95, h: 2160, date: iso(800) }]),
    get_watch: () => ok({ '103:2': { pos: 1200, dur: 2650, done: false, title: 'Show S01E01.mp4', chat: 103, chatTitle: 'Python 中文社区', id: 2, size: 498e6, ts: Date.now() } }), set_watch: () => ok(true), media_base: () => ok('http://127.0.0.1:1'),
    get_feed: () => ok([{ id: 1, chat: 106, chat_title: 'Hacker News 中文', text: 'Rust 2026 路线图发布：编译速度提升 30%，async trait 稳定。\n\n社区讨论非常热烈，详情见 https://blog.rust-lang.org', date: iso(30), views: 52300, media: { kind: 'photo' } }, { id: 2, chat: 101, chat_title: 'NoBrand 运维通知', comments: 3, text: 'Network maintenance on Shanghai–Japan line tonight 02:00-04:00.', date: iso(80), views: 8200 }, { id: 3, chat: 106, chat_title: 'Hacker News 中文', text: '【广告】USDT 秒兑换', date: iso(90) }]),
    get_privacy: () => ok({ invites: 'everybody', phone: 'contacts', find_by_phone: 'everybody', calls: 'contacts', last_seen: 'everybody', photo: 'everybody', forwards: 'everybody', archive_strangers: false }),
    cached_dialogs: () => ok([]), load_all_dialogs: () => ok(true), fetch_dialogs: () => ok([]), list_downloads: () => ok([{ path: 'C:/x/telethon-tips.pdf', name: 'telethon-tips.pdf', size: 2340000, date: iso(10), chat_title: 'Python 中文社区', exists: true }]),
    get_folders: () => ok([{ default: true }, { id: 4, title: '频道通知', emoticon: '📢', pinned: [], include: [101], exclude: [] }, { id: 5, title: 'VPS', emoticon: '', pinned: [], include: [105], exclude: [] }, { id: 6, title: 'PT&Emby', emoticon: '🎬', pinned: [], include: [], exclude: [] }, { id: 7, title: 'AI 工具', emoticon: '🤖', pinned: [], include: [], exclude: [], bots: true }, { id: 2, title: '工作', emoticon: '💼', pinned: [105], include: [101, 103], exclude: [], groups: false, broadcasts: false, bots: false, contacts: false, non_contacts: false, exclude_muted: false, exclude_read: false, exclude_archived: true }, { id: 3, title: '朋友', emoticon: '', pinned: [], include: [], exclude: [], contacts: true, non_contacts: true, groups: false, broadcasts: false, bots: false, exclude_muted: false, exclude_read: false, exclude_archived: true }]),
  };
})();
