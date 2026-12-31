// Uniform Maya Control Plane built on UI.* primitives
const NAV = [
  { group: 'Overview', items: [{ id: 'overview', label: 'Overview', icon: 'grid' }] },
  { group: 'Moderation', items: [
    { id: 'automod', label: 'Automod', icon: 'shield', save: true },
    { id: 'warnings', label: 'Strike Logs', icon: 'warn', badgeId: 'warn-badge' },
  ]},
  { group: 'Community', items: [
    { id: 'welcome', label: 'Welcome Embed', icon: 'msg', save: true },
    { id: 'menfess', label: 'Menfess', icon: 'mail' },
  ]},
  { group: 'Engagement', items: [
    { id: 'leveling', label: 'Leveling & XP', icon: 'chart' },
    { id: 'economy', label: 'Economy RTK', icon: 'coin' },
    { id: 'shop', label: 'Shop & Orders', icon: 'bag', badgeId: 'order-badge' },
  ]},
  { group: 'Integrations', items: [{ id: 'connectors', label: 'Game Connectors', icon: 'plug', badgeId: 'conn-badge' }] },
  { group: 'AI & System', items: [{ id: 'ai', label: 'AI & Schedules', icon: 'spark', save: true }] },
];

const FLAT_VIEWS = NAV.flatMap(g => g.items.map(it => ({ ...it, group: g.group })));

const TOGGLES = [
  { key: 'levelingEnabled', name: 'Leveling & XP', desc: 'Cooldown 60 detik per user' },
  { key: 'menfessEnabled', name: 'Menfess', desc: 'Pesan anonim + filter AI' },
  { key: 'dailyRiddleEnabled', name: 'Daily Riddle', desc: 'Tebakan harian terjadwal' },
  { key: 'dailyPollEnabled', name: 'Daily Poll', desc: 'Polling komunitas otomatis' },
  { key: 'storyEnabled', name: 'Story Chain', desc: 'Cerita sambung harian' },
  { key: 'pantunEnabled', name: 'Daily Pantun', desc: 'Sesi pantun & MVP' },
  { key: 'voiceRewardEnabled', name: 'Voice Reward', desc: 'Reward RTK di voice' },
  { key: 'monthlyResetEnabled', name: 'Monthly Reset', desc: 'Arsip musim & reset kuota' },
];

const state = {
  token: localStorage.getItem('maya_rs_passcode') || '',
  guildId: 'demo-guild',
  view: 'overview',
  live: false,
  dirty: false,
  uptime: 0,
  noticeDismissed: false,
  publicBaseUrl: '',
  search: { warnings: '', menfess: '', leveling: '', economy: '', shop: '', connectors: '' },
  filter: { menfess: 'ALL', orders: 'ALL', connectors: 'ALL' },
  config: {
    prefix: '!',
    welcomeChannelId: '124901234567890123',
    welcomeTitle: '👋 Selamat Datang!',
    welcomeMessage: 'Halo **{username}** di **{guildName}**!\nKamu adalah member ke-**{memberCount}**.',
    welcomeImage: '',
    moderationLogChannelId: '124901234567890456',
    bannedWords: 'anjing,babi,bangsat,goblok,tolol',
    maxStrikes: 3,
    muteDuration: 10,
    aiModel: 'gemini-3.6-flash',
    aiPersonality: 'Kamu adalah Maya, teman yang seru, cerdas, dan suportif di server Discord ini.',
    monthlyRedeemQuota: 2,
    levelingEnabled: true, menfessEnabled: true, dailyRiddleEnabled: true, dailyPollEnabled: true,
    storyEnabled: true, pantunEnabled: true, voiceRewardEnabled: true, monthlyResetEnabled: true,
  },
  overview: {
    totalMembersTracked: 1284, totalWarnings: 2, totalOrdersPending: 1,
    totalRtkCirculating: 482910, totalEvents24h: 3412,
    hourlyActivity: [12,8,6,4,5,9,18,24,38,44,52,61,58,49,64,78,84,92,88,75,66,54,32,20].map((total, hour) => ({ hour, total })),
  },
  feed: [
    { username: 'amubhya', action: 'Naik ke Level 24', time: 'baru saja' },
    { username: 'raka_id', action: 'Daily Poll (+50 RTK)', time: '2m lalu' },
    { username: 'maya_automod', action: 'Strike 1/3 otomatis', time: '6m lalu' },
    { username: 'sinta.dev', action: 'Order Shop disetujui', time: '14m lalu' },
  ],
  warnings: [
    { id: 14, userId: '98231100421', reason: 'Automod: kata terlarang terdeteksi', moderatorId: 'MAYA_AUTOMOD' },
    { id: 13, userId: '77100238911', reason: 'Spam link eksternal', moderatorId: 'amubhya' },
  ],
  menfess: [
    { code: 'MF-401', targetName: 'Seseorang di voice', content: 'Semangat buat ujiannya besok!', aiFilterPass: true },
    { code: 'MF-400', targetName: 'All', content: 'Mabar malam ini jam 21.00 WIB yuk.', aiFilterPass: true },
    { code: 'MF-399', targetName: 'Anonim', content: 'Pesan ditahan oleh filter otomatis.', aiFilterPass: false },
  ],
  leaderboard: [
    { username: 'amubhya', level: 24, xp: 58200, messagesCount: 4120, voiceSeconds: 18600 },
    { username: 'raka_id', level: 19, xp: 37410, messagesCount: 2890, voiceSeconds: 12400 },
    { username: 'sinta.dev', level: 17, xp: 29800, messagesCount: 2110, voiceSeconds: 9800 },
    { username: 'dimas.k', level: 14, xp: 21450, messagesCount: 1640, voiceSeconds: 7200 },
  ],
  economy: [
    { username: 'amubhya', score: 18400, dailyScore: 450, participatedVoice: true, participatedTrivia: true, participatedPoll: true, participatedStory: true, participatedPantun: true },
    { username: 'raka_id', score: 12200, dailyScore: 300, participatedVoice: true, participatedTrivia: true, participatedPoll: true, participatedStory: false, participatedPantun: false },
    { username: 'sinta.dev', score: 9750, dailyScore: 250, participatedVoice: true, participatedTrivia: true, participatedPoll: false, participatedStory: true, participatedPantun: true },
  ],
  shopItems: [
    { id: 1, title: 'Robux 400', description: 'Kode voucher Robux resmi', category: 'GAME', priceRtk: 8500 },
    { id: 2, title: 'Nitro Basic 1M', description: 'Langganan 1 bulan', category: 'DISCORD', priceRtk: 12000 },
    { id: 3, title: 'Custom Role 30d', description: 'Warna & ikon role pribadi', category: 'PERK', priceRtk: 4000 },
  ],
  shopOrders: [
    { orderId: 'ORD-9041', username: 'raka_id', itemTitle: 'Robux 400', status: 'PENDING' },
    { orderId: 'ORD-9040', username: 'sinta.dev', itemTitle: 'Nitro Basic 1M', status: 'APPROVED' },
    { orderId: 'ORD-9038', username: 'dimas.k', itemTitle: 'Custom Role 30d', status: 'REJECTED' },
  ],
  connectors: [
    { id: 'conn_pulau9a8b7c', name: 'PULAU Live Feed', platform: 'ROBLOX', channelId: '124901234567890777', secretPrefix: 'maya_c_8f4a21...', allowedPlaceIds: '1234567890', allowedEvents: '*', rateLimitPerMin: 30, enabled: true, totalEvents: 148 },
    { id: 'conn_poek4d3e2f', name: 'POEK Horror Events', platform: 'ROBLOX', channelId: '124901234567890888', secretPrefix: 'maya_c_3b9c10...', allowedPlaceIds: '', allowedEvents: 'boss_kill,achievement', rateLimitPerMin: 20, enabled: true, totalEvents: 42 },
  ],
  connectorEvents: [
    { id: 302, connectorId: 'conn_pulau9a8b7c', eventType: 'boss_kill', title: 'Ao Yu berhasil dikalahkan (Co-op 6 pemain)', playerName: 'amubhya', placeId: '1234567890', status: 'DELIVERED' },
    { id: 301, connectorId: 'conn_pulau9a8b7c', eventType: 'achievement', title: 'amubhya membuka: Juara Balap Pulau', playerName: 'amubhya', placeId: '1234567890', status: 'DELIVERED' },
  ],
};

const toast = msg => {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2100);
};

async function api(path, opts = {}) {
  const headers = { Authorization: `Bearer ${state.token}`, ...(opts.headers || {}) };
  if (opts.body && typeof opts.body === 'object') {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, { ...opts, headers });
  if (!res.ok) throw new Error(String(res.status));
  return res.status === 204 ? null : res.json();
}

const VIEWS = {
  overview: () => {
    const activeMods = TOGGLES.filter(t => state.config[t.key]).length;
    return `
      ${UI.pageHeader({
        title: 'Server Overview',
        desc: 'Ringkasan metrik real-time, aktivitas 24 jam, dan status modul Maya.',
        actions: `<button class="btn btn-sm" onclick="refreshCurrent()">Refresh</button>`,
      })}
      ${UI.statStrip([
        { label: 'Members Tracked', value: state.overview.totalMembersTracked.toLocaleString('id-ID'), meta: 'UserLevel aktif' },
        { label: 'RTK Circulating', value: state.overview.totalRtkCirculating.toLocaleString('id-ID'), meta: 'Total saldo server' },
        { label: 'Events (24h)', value: state.overview.totalEvents24h.toLocaleString('id-ID'), meta: 'AnalyticsLog', badge: UI.badge('LIVE', 'ok') },
        { label: 'Active Modules', value: `${activeMods}/${TOGGLES.length}`, meta: `${state.overview.totalOrdersPending} order pending` },
      ])}
      <div class="grid-2">
        ${UI.card({ title: 'Hourly Activity', sub: 'Distribusi event per jam (inline SVG)', right: UI.badge('24h', 'accent'), body: UI.sparkline(state.overview.hourlyActivity) })}
        ${UI.card({
          title: 'Live Feed', sub: 'Stream SSE /api/events', right: UI.badge(`uptime ${state.uptime}s`, 'neutral'),
          body: `<div class="feed">${state.feed.map(f => `<div class="feed-item"><span class="dot" style="width:6px;height:6px"></span><strong>${UI.esc(f.username)}</strong><span class="feed-act">${UI.esc(f.action)}</span><span class="feed-t">${UI.esc(f.time)}</span></div>`).join('')}</div>`,
        })}
      </div>
      ${UI.card({ title: 'Module Status', sub: 'Ubah toggle di menu AI & Schedules', body: `<div class="form-grid">${TOGGLES.map(t => UI.toggle({ ...t, checked: state.config[t.key], compact: true })).join('')}</div>` })}
    `;
  },

  automod: () => {
    const wordsCount = (state.config.bannedWords || '').split(',').map(s => s.trim()).filter(Boolean).length;
    return `
      ${UI.pageHeader({ title: 'Automod Rules', desc: 'Filter kata terlarang otomatis dan timeout bertingkat.' })}
      ${UI.statStrip([
        { label: 'Blocked Terms', value: wordsCount, meta: 'kata terpantau' },
        { label: 'Strike Threshold', value: `${state.config.maxStrikes}x`, meta: 'batas sebelum timeout' },
        { label: 'Timeout Duration', value: `${state.config.muteDuration}m`, meta: 'durasi mute otomatis' },
      ])}
      ${UI.card({
        title: 'Filter & Action Configuration',
        sub: 'Perubahan langsung diterapkan oleh gateway Serenity',
        body: `<div class="form-grid">
          ${UI.field({ key: 'bannedWords', label: 'Banned Words (pisahkan dengan koma)', type: 'textarea', mono: true, full: true, value: state.config.bannedWords })}
          ${UI.field({ key: 'maxStrikes', label: 'Max Strikes', type: 'number', mono: true, min: 1, max: 10, value: state.config.maxStrikes })}
          ${UI.field({ key: 'muteDuration', label: 'Durasi Timeout (menit)', type: 'number', mono: true, min: 1, max: 1440, value: state.config.muteDuration })}
          ${UI.field({ key: 'moderationLogChannelId', label: 'Moderation Log Channel ID', mono: true, full: true, placeholder: 'Kosongkan untuk menonaktifkan log', value: state.config.moderationLogChannelId })}
        </div>`,
      })}
    `;
  },

  warnings: () => {
    const q = state.search.warnings.trim().toLowerCase();
    const rows = state.warnings.filter(r => !q || r.userId.toLowerCase().includes(q) || r.reason.toLowerCase().includes(q) || r.moderatorId.toLowerCase().includes(q));
    const autoCount = state.warnings.filter(r => r.moderatorId === 'MAYA_AUTOMOD').length;
    return `
      ${UI.pageHeader({
        title: 'Strike & Warning Logs',
        desc: 'Audit pelanggaran member dan hapus strike bila diperlukan.',
        actions: `<button class="btn btn-sm" onclick="refreshCurrent()">Refresh</button>`,
      })}
      ${UI.statStrip([
        { label: 'Total Warnings', value: state.warnings.length, meta: 'catatan aktif' },
        { label: 'Automod Strikes', value: autoCount, meta: 'otomatis oleh sistem' },
        { label: 'Manual Warns', value: state.warnings.length - autoCount, meta: 'oleh moderator' },
      ])}
      ${UI.card({
        flush: true,
        body: UI.toolbar({ searchKey: 'warnings', searchVal: state.search.warnings, placeholder: 'Cari User ID, alasan, moderator...' })
          + UI.table({
            rows,
            emptyText: 'Tidak ada warning yang cocok.',
            columns: [
              { label: 'ID', mono: true, render: r => `#${r.id}` },
              { label: 'User ID', key: 'userId', mono: true },
              { label: 'Reason', key: 'reason' },
              { label: 'Moderator', render: r => UI.badge(r.moderatorId, r.moderatorId === 'MAYA_AUTOMOD' ? 'accent' : 'neutral') },
              { label: '', align: 'right', render: r => `<button class="btn btn-danger btn-sm" onclick="removeWarning(${r.id})">Hapus</button>` },
            ],
          }),
      })}
    `;
  },

  welcome: () => `
    ${UI.pageHeader({ title: 'Welcome Embed', desc: 'Atur sapaan otomatis member baru dengan live preview Discord.' })}
    <div class="grid-eq">
      ${UI.card({
        title: 'Embed Fields', sub: 'Variabel: {username}, {guildName}, {memberCount}',
        body: `<div class="form-grid">
          ${UI.field({ key: 'welcomeChannelId', label: 'Welcome Channel ID', mono: true, full: true, placeholder: '123456789012345678', value: state.config.welcomeChannelId })}
          ${UI.field({ key: 'welcomeTitle', label: 'Embed Title', full: true, value: state.config.welcomeTitle })}
          ${UI.field({ key: 'welcomeMessage', label: 'Description', type: 'textarea', full: true, value: state.config.welcomeMessage })}
          ${UI.field({ key: 'welcomeImage', label: 'Banner Image URL', mono: true, full: true, placeholder: 'https://...', value: state.config.welcomeImage })}
        </div>`,
      })}
      ${UI.card({ title: 'Live Discord Preview', sub: 'Tampilan aktual pada channel welcome', body: `<div id="embed-box">${UI.embedPreview(state.config)}</div>` })}
    </div>
  `,

  menfess: () => {
    const q = state.search.menfess.trim().toLowerCase();
    const f = state.filter.menfess;
    const rows = state.menfess.filter(r => {
      if (f === 'PASS' && !r.aiFilterPass) return false;
      if (f === 'BLOCK' && r.aiFilterPass) return false;
      return !q || r.code.toLowerCase().includes(q) || (r.targetName || '').toLowerCase().includes(q) || r.content.toLowerCase().includes(q);
    });
    const passed = state.menfess.filter(r => r.aiFilterPass).length;
    return `
      ${UI.pageHeader({ title: 'Menfess Moderation', desc: 'Pantau pesan anonim masuk beserta status filter AI.' })}
      ${UI.statStrip([
        { label: 'Total Menfess', value: state.menfess.length, meta: '50 log terakhir' },
        { label: 'AI Passed', value: passed, meta: 'aman terpublikasi', badge: UI.badge('PASS', 'ok') },
        { label: 'AI Blocked', value: state.menfess.length - passed, meta: 'ditahan filter', badge: UI.badge('BLOCK', 'danger') },
      ])}
      ${UI.card({
        flush: true,
        body: UI.toolbar({
          searchKey: 'menfess', searchVal: state.search.menfess, placeholder: 'Cari kode atau isi menfess...',
          filterKey: 'menfess', activeFilter: f,
          filters: [{ value: 'ALL', label: 'Semua' }, { value: 'PASS', label: 'Pass' }, { value: 'BLOCK', label: 'Blocked' }],
        }) + UI.table({
          rows,
          columns: [
            { label: 'Code', key: 'code', mono: true },
            { label: 'Target', render: r => UI.esc(r.targetName || '-') },
            { label: 'Message', key: 'content' },
            { label: 'AI Filter', align: 'right', render: r => UI.badge(r.aiFilterPass ? 'PASS' : 'BLOCK', r.aiFilterPass ? 'ok' : 'danger') },
          ],
        }),
      })}
    `;
  },

  leveling: () => {
    const q = state.search.leveling.trim().toLowerCase();
    const rows = state.leaderboard.filter(r => !q || r.username.toLowerCase().includes(q));
    const maxXp = Math.max(...state.leaderboard.map(r => r.xp), 1);
    const topLv = Math.max(...state.leaderboard.map(r => r.level), 0);
    return `
      ${UI.pageHeader({ title: 'Leveling & XP', desc: 'Peringkat keaktifan pesan dan voice member server.' })}
      ${UI.statStrip([
        { label: 'Ranked Shown', value: state.leaderboard.length, meta: 'top member' },
        { label: 'Highest Level', value: `Lv ${topLv}`, meta: 'pemimpin klasemen' },
        { label: 'Top XP', value: maxXp.toLocaleString('id-ID'), meta: 'akumulasi poin' },
      ])}
      ${UI.card({
        flush: true,
        body: UI.toolbar({ searchKey: 'leveling', searchVal: state.search.leveling, placeholder: 'Cari username...' })
          + UI.table({
            rows,
            columns: [
              { label: '#', mono: true, render: (_, i) => i + 1 },
              { label: 'Member', render: r => UI.avatar(r.username) },
              { label: 'Level', render: r => UI.badge(`Lv ${r.level}`, 'ok') },
              { label: 'XP Progress', render: r => UI.bar((r.xp / maxXp) * 100, Number(r.xp).toLocaleString('id-ID')) },
              { label: 'Messages', mono: true, render: r => Number(r.messagesCount).toLocaleString('id-ID') },
              { label: 'Voice', mono: true, align: 'right', render: r => `${Math.round(r.voiceSeconds / 60)}m` },
            ],
          }),
      })}
    `;
  },

  economy: () => {
    const q = state.search.economy.trim().toLowerCase();
    const rows = state.economy.filter(r => !q || r.username.toLowerCase().includes(q));
    const totalRtk = state.economy.reduce((a, b) => a + b.score, 0);
    const fullPillars = state.economy.filter(r => [r.participatedVoice, r.participatedTrivia, r.participatedPoll, r.participatedStory, r.participatedPantun].every(Boolean)).length;
    return `
      ${UI.pageHeader({ title: 'Economy RTK & 5 Pilar', desc: 'Saldo RTK dan progres keaktifan 5 pilar bulanan (Voice, Trivia, Poll, Story, Pantun).' })}
      ${UI.statStrip([
        { label: 'Listed RTK Pool', value: totalRtk.toLocaleString('id-ID'), meta: 'total top leaderboard' },
        { label: '5/5 Pilar Complete', value: fullPillars, meta: 'kandidat golden' },
        { label: 'Redeem Quota', value: `${state.config.monthlyRedeemQuota}/bln`, meta: 'batas bulanan' },
      ])}
      ${UI.card({
        flush: true,
        body: UI.toolbar({ searchKey: 'economy', searchVal: state.search.economy, placeholder: 'Cari member...' })
          + UI.table({
            rows,
            columns: [
              { label: '#', mono: true, render: (_, i) => i + 1 },
              { label: 'Member', render: r => UI.avatar(r.username) },
              { label: 'Saldo RTK', mono: true, render: r => Number(r.score).toLocaleString('id-ID') },
              { label: 'Daily', mono: true, render: r => `+${r.dailyScore}` },
              { label: '5 Pilar', align: 'right', render: r => {
                const n = [r.participatedVoice, r.participatedTrivia, r.participatedPoll, r.participatedStory, r.participatedPantun].filter(Boolean).length;
                return UI.bar((n / 5) * 100, `${n}/5`);
              }},
            ],
          }),
      })}
    `;
  },

  shop: () => {
    const f = state.filter.orders;
    const q = state.search.shop.trim().toLowerCase();
    const orders = state.shopOrders.filter(o => {
      if (f !== 'ALL' && o.status !== f) return false;
      return !q || o.orderId.toLowerCase().includes(q) || o.username.toLowerCase().includes(q) || o.itemTitle.toLowerCase().includes(q);
    });
    const pending = state.shopOrders.filter(o => o.status === 'PENDING').length;
    const approved = state.shopOrders.filter(o => o.status === 'APPROVED').length;
    return `
      ${UI.pageHeader({
        title: 'Shop & Order Management',
        desc: 'Kelola katalog item RTK dan proses persetujuan pesanan member.',
        actions: `<button class="btn btn-primary btn-sm" onclick="document.getElementById('item-bg').classList.add('open')">+ Tambah Item</button>`,
      })}
      ${UI.statStrip([
        { label: 'Catalog Items', value: state.shopItems.length, meta: 'item aktif' },
        { label: 'Pending Orders', value: pending, meta: 'menunggu review', badge: pending ? UI.badge('ACTION', 'warn') : '' },
        { label: 'Approved', value: approved, meta: 'pesanan selesai' },
      ])}
      <div class="grid-eq">
        ${UI.card({
          title: 'Catalog', flush: true,
          body: UI.table({
            rows: state.shopItems,
            columns: [
              { label: 'Item', render: r => `<strong>${UI.esc(r.title)}</strong>` },
              { label: 'Category', render: r => UI.badge(r.category, 'neutral') },
              { label: 'Price', mono: true, render: r => `${Number(r.priceRtk).toLocaleString('id-ID')} RTK` },
              { label: '', align: 'right', render: r => `<button class="btn btn-ghost btn-sm" onclick="deleteShopItem(${r.id})">Hapus</button>` },
            ],
          }),
        })}
        ${UI.card({
          title: 'Orders', flush: true,
          body: UI.toolbar({
            searchKey: 'shop', searchVal: state.search.shop, placeholder: 'Cari order / member...',
            filterKey: 'orders', activeFilter: f,
            filters: [{ value: 'ALL', label: 'All' }, { value: 'PENDING', label: 'Pending' }, { value: 'APPROVED', label: 'Approved' }],
          }) + UI.table({
            rows: orders,
            columns: [
              { label: 'Order', key: 'orderId', mono: true },
              { label: 'Member', render: r => UI.avatar(r.username) },
              { label: 'Item', key: 'itemTitle' },
              { label: 'Status', render: r => UI.badge(r.status, r.status === 'APPROVED' ? 'ok' : r.status === 'REJECTED' ? 'danger' : 'warn') },
              { label: '', align: 'right', render: r => r.status === 'PENDING'
                ? `<div class="row" style="justify-content:flex-end"><button class="btn btn-primary btn-sm" onclick="setOrder('${UI.esc(r.orderId)}','APPROVED')">Approve</button><button class="btn btn-danger btn-sm" onclick="setOrder('${UI.esc(r.orderId)}','REJECTED')">Reject</button></div>`
                : '' },
            ],
          }),
        })}
      </div>
    `;
  },

  connectors: () => {
    const q = state.search.connectors.trim().toLowerCase();
    const f = state.filter.connectors;
    const activeCount = state.connectors.filter(c => c.enabled).length;
    const totalDelivered = state.connectors.reduce((a, c) => a + Number(c.totalEvents || 0), 0);
    const events = state.connectorEvents.filter(ev => {
      if (f !== 'ALL' && ev.status !== f) return false;
      return !q || ev.title.toLowerCase().includes(q) || (ev.playerName || '').toLowerCase().includes(q) || ev.eventType.toLowerCase().includes(q);
    });
    return `
      ${UI.pageHeader({
        title: 'Game & Roblox Connectors',
        desc: 'Hubungkan server Roblox atau game lain ke channel Discord dengan secret SHA-256, allowlist Place ID, dan rate limit.',
        actions: `<button class="btn btn-primary btn-sm" onclick="document.getElementById('conn-bg').classList.add('open')">+ Buat Connector</button>`,
      })}
      ${UI.statStrip([
        { label: 'Active Connectors', value: `${activeCount}/${state.connectors.length}`, meta: 'terhubung ke channel' },
        { label: 'Events Ingested', value: totalDelivered.toLocaleString('id-ID'), meta: 'total diteruskan' },
        { label: 'Domain Endpoint', value: (state.publicBaseUrl || window.location.origin).replace(/^https?:\/\//, ''), meta: 'otomatis ikut domain' },
      ])}
      ${UI.card({
        title: 'Configured Connectors', flush: true,
        body: UI.table({
          rows: state.connectors,
          emptyText: 'Belum ada connector. Klik "+ Buat Connector" untuk menghubungkan game Roblox.',
          columns: [
            { label: 'Connector', render: r => `<strong>${UI.esc(r.name)}</strong><div class="card-s mono">${UI.esc(r.id)}</div>` },
            { label: 'Platform', render: r => UI.badge(r.platform, r.platform === 'ROBLOX' ? 'accent' : 'neutral') },
            { label: 'Channel ID', key: 'channelId', mono: true },
            { label: 'Security', render: r => `<span class="mono" style="font-size:11px;color:var(--muted)">${UI.esc(r.secretPrefix)}</span>${r.allowedPlaceIds ? ' ' + UI.badge('Place Lock', 'ok') : ''}` },
            { label: 'Limit', mono: true, render: r => `${r.rateLimitPerMin}/m` },
            { label: 'Status', render: r => UI.badge(r.enabled ? 'ACTIVE' : 'PAUSED', r.enabled ? 'ok' : 'neutral') },
            { label: '', align: 'right', render: r => `<div class="row" style="justify-content:flex-end">
              <button class="btn btn-sm" onclick="openConnectorSetup('${UI.esc(r.id)}')">Setup</button>
              <button class="btn btn-sm" onclick="toggleConnector('${UI.esc(r.id)}',${!r.enabled})">${r.enabled ? 'Pause' : 'Enable'}</button>
              <button class="btn btn-sm" onclick="rotateConnector('${UI.esc(r.id)}')">Rotate</button>
              <button class="btn btn-danger btn-sm" onclick="deleteConnector('${UI.esc(r.id)}')">Hapus</button>
            </div>` },
          ],
        }),
      })}
      ${UI.card({
        title: 'Recent Ingest Events', flush: true,
        body: UI.toolbar({
          searchKey: 'connectors', searchVal: state.search.connectors, placeholder: 'Cari player, event, judul...',
          filterKey: 'connectors', activeFilter: f,
          filters: [{ value: 'ALL', label: 'All' }, { value: 'DELIVERED', label: 'Delivered' }, { value: 'FILTERED', label: 'Filtered' }],
        }) + UI.table({
          rows: events,
          columns: [
            { label: 'Event', render: r => UI.badge(r.eventType, 'accent') },
            { label: 'Activity', key: 'title' },
            { label: 'Player', render: r => r.playerName ? UI.avatar(r.playerName) : '-' },
            { label: 'Place ID', mono: true, render: r => UI.esc(r.placeId || '-') },
            { label: 'Status', align: 'right', render: r => UI.badge(r.status, r.status === 'DELIVERED' ? 'ok' : r.status === 'FILTERED' ? 'warn' : 'danger') },
          ],
        }),
      })}
    `;
  },

  ai: () => `
    ${UI.pageHeader({ title: 'AI & System Schedules', desc: 'Atur persona Gemini, prefix bot, dan seluruh toggle modul terjadwal.' })}
    <div class="grid-eq">
      ${UI.card({
        title: 'AI Persona & Runtime',
        body: `<div class="form-grid">
          ${UI.field({ key: 'aiModel', label: 'Gemini Model', mono: true, full: true, value: state.config.aiModel })}
          ${UI.field({ key: 'aiPersonality', label: 'System Personality', type: 'textarea', full: true, value: state.config.aiPersonality })}
          ${UI.field({ key: 'prefix', label: 'Command Prefix', mono: true, value: state.config.prefix })}
          ${UI.field({ key: 'monthlyRedeemQuota', label: 'Monthly Redeem Quota', type: 'number', mono: true, value: state.config.monthlyRedeemQuota })}
        </div>`,
      })}
      ${UI.card({ title: 'Feature Toggles', sub: 'Klik Save Changes setelah mengubah toggle', body: TOGGLES.map(t => UI.toggle({ ...t, checked: state.config[t.key] })).join('') })}
    </div>
  `,
};

function renderNav() {
  document.getElementById('nav').innerHTML = NAV.map(g => `
    <div class="nav-group">
      <div class="nav-label">${g.group}</div>
      ${g.items.map(it => {
        const badge = it.badgeId === 'warn-badge' ? state.warnings.length
          : it.badgeId === 'order-badge' ? state.shopOrders.filter(o => o.status === 'PENDING').length
          : it.badgeId === 'conn-badge' ? state.connectors.filter(c => c.enabled).length : null;
        return `<button class="nav-item${state.view === it.id ? ' active' : ''}" onclick="go('${it.id}')">
          ${UI.icon(it.icon)}<span>${it.label}</span>
          ${badge ? UI.badge(badge, 'warn', 'nav-badge') : ''}
        </button>`;
      }).join('')}
    </div>
  `).join('');
}

function updateDirtyIndicator() {
  const pill = document.getElementById('dirty-pill');
  if (pill) pill.classList.toggle('show', state.dirty);
}

function renderView() {
  const meta = FLAT_VIEWS.find(v => v.id === state.view) || FLAT_VIEWS[0];
  document.getElementById('page-title').textContent = meta.label;
  document.getElementById('save-btn').style.display = meta.save ? 'inline-flex' : 'none';
  const notice = !state.live && !state.noticeDismissed
    ? `<div class="notice"><span>Menampilkan <strong>mode preview</strong>. Jalankan binary <code>maya-rs</code> untuk sinkronisasi langsung ke PostgreSQL.</span><button class="btn btn-sm" onclick="state.noticeDismissed=true;renderView()">Tutup</button></div>`
    : '';
  document.getElementById('view-root').innerHTML = notice + VIEWS[meta.id]();
  renderNav();
  updateDirtyIndicator();
  document.getElementById('status-text').textContent = state.live ? 'Rust Engine Live' : 'Preview Mode';
  document.getElementById('auth-btn').textContent = state.live ? 'Connected' : 'Passcode Login';

  document.querySelectorAll('[data-cfg]').forEach(el => {
    el.addEventListener('input', () => {
      const k = el.dataset.cfg;
      state.config[k] = el.type === 'number' ? Number(el.value) : el.value;
      state.dirty = true;
      updateDirtyIndicator();
      if (state.view === 'welcome') {
        const box = document.getElementById('embed-box');
        if (box) box.innerHTML = UI.embedPreview(state.config);
      }
    });
  });
  document.querySelectorAll('[data-toggle]').forEach(el => {
    el.addEventListener('change', () => {
      state.config[el.dataset.toggle] = el.checked;
      state.dirty = true;
      updateDirtyIndicator();
    });
  });
  document.querySelectorAll('[data-search]').forEach(el => {
    el.addEventListener('input', () => {
      const pos = el.selectionStart;
      state.search[el.dataset.search] = el.value;
      renderView();
      const next = document.querySelector(`[data-search="${el.dataset.search}"]`);
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
  });
}

function setFilter(key, val) { state.filter[key] = val; renderView(); }

async function go(id) {
  state.view = id;
  document.getElementById('sidebar').classList.remove('open');
  await refreshCurrent();
  renderView();
}

async function refreshCurrent() {
  if (!state.live) return renderView();
  const g = state.guildId;
  if (state.view === 'overview') state.overview = await api(`/api/guilds/${g}/overview`);
  if (state.view === 'warnings') state.warnings = await api(`/api/guilds/${g}/warnings`);
  if (state.view === 'menfess') state.menfess = await api(`/api/guilds/${g}/menfess`);
  if (state.view === 'leveling') state.leaderboard = await api(`/api/guilds/${g}/leaderboard?limit=25`);
  if (state.view === 'economy') state.economy = await api(`/api/guilds/${g}/economy?limit=25`);
  if (state.view === 'shop') [state.shopItems, state.shopOrders] = await Promise.all([api(`/api/guilds/${g}/shop/items`), api(`/api/guilds/${g}/shop/orders`)]);
  if (state.view === 'connectors') [state.connectors, state.connectorEvents] = await Promise.all([api(`/api/guilds/${g}/connectors`), api(`/api/guilds/${g}/connectors/events?limit=40`)]);
  renderView();
}

async function saveConfig() {
  if (!state.live) {
    state.dirty = false;
    updateDirtyIndicator();
    return toast('Tersimpan di preview lokal');
  }
  try {
    state.config = await api(`/api/guilds/${state.guildId}/config`, { method: 'PUT', body: state.config });
    state.dirty = false;
    updateDirtyIndicator();
    toast('Konfigurasi disimpan ke PostgreSQL');
  } catch { toast('Gagal menyimpan konfigurasi'); }
}

async function removeWarning(id) {
  if (state.live) await api(`/api/guilds/${state.guildId}/warnings/${id}`, { method: 'DELETE' });
  state.warnings = state.warnings.filter(w => w.id !== id);
  toast(`Warning #${id} dihapus`);
  renderView();
}

async function setOrder(orderId, status) {
  if (state.live) await api(`/api/guilds/${state.guildId}/shop/orders/${orderId}`, { method: 'PUT', body: { status } });
  const hit = state.shopOrders.find(o => o.orderId === orderId);
  if (hit) hit.status = status;
  toast(`Order ${orderId} → ${status}`);
  renderView();
}

async function submitNewItem(e) {
  e.preventDefault();
  const body = {
    title: document.getElementById('item-title').value.trim(),
    category: document.getElementById('item-cat').value.trim() || 'GAME',
    priceRtk: Number(document.getElementById('item-price').value),
    description: document.getElementById('item-desc').value.trim() || '-',
  };
  if (state.live) {
    const created = await api(`/api/guilds/${state.guildId}/shop/items`, { method: 'POST', body });
    state.shopItems.unshift(created);
  } else {
    state.shopItems.unshift({ id: Date.now(), ...body });
  }
  e.target.reset();
  document.getElementById('item-bg').classList.remove('open');
  toast(`Item "${body.title}" ditambahkan`);
  renderView();
}

async function deleteShopItem(id) {
  if (state.live) await api(`/api/guilds/${state.guildId}/shop/items/${id}`, { method: 'DELETE' });
  state.shopItems = state.shopItems.filter(it => it.id !== id);
  toast('Item dihapus dari katalog');
  renderView();
}

function openPalette() {
  document.getElementById('palette-bg').classList.add('open');
  const inp = document.getElementById('palette-in');
  inp.value = '';
  filterPalette('');
  setTimeout(() => inp.focus(), 20);
}
function filterPalette(q) {
  const s = q.trim().toLowerCase();
  document.getElementById('palette-list').innerHTML = FLAT_VIEWS
    .filter(v => !s || v.label.toLowerCase().includes(s) || v.group.toLowerCase().includes(s))
    .map(v => `<button class="palette-item" onclick="go('${v.id}');document.getElementById('palette-bg').classList.remove('open')"><span>${v.label}</span><span class="kbd">${v.group}</span></button>`)
    .join('');
}

async function submitLogin(e) {
  e.preventDefault();
  const pass = document.getElementById('login-pass').value;
  try {
    const r = await fetch('/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode: pass }) });
    if (!r.ok) throw new Error('401');
    state.token = pass;
    localStorage.setItem('maya_rs_passcode', pass);
    document.getElementById('login-bg').classList.remove('open');
    await 
function connectorBaseUrl() {
  return (state.publicBaseUrl || window.location.origin).replace(/\/+$/, '');
}

function showConnectorModal(conn, rawSecret = '') {
  const url = `${connectorBaseUrl()}/api/connectors/ingest/${conn.id}`;
  document.getElementById('cs-title').textContent = `Setup · ${conn.name}`;
  document.getElementById('cs-url').value = url;
  const wrap = document.getElementById('cs-secret-wrap');
  if (rawSecret) {
    wrap.style.display = 'flex';
    document.getElementById('cs-secret').value = rawSecret;
  } else {
    wrap.style.display = 'none';
  }
  document.getElementById('cs-snippet').value =
`local MayaConnector = require(game.ServerScriptService.MayaConnector)
local maya = MayaConnector.new({
    EndpointUrl = "${url}",
    SecretName = "MayaConnectorKey", -- Creator Hub -> Secrets Store
})
maya:Emit({ eventType = "boss_kill", title = "Ao Yu dikalahkan!", playerName = "amubhya" })`;
  document.getElementById('conn-secret-bg').classList.add('open');
}

function openConnectorSetup(id) {
  const c = state.connectors.find(x => x.id === id);
  if (c) showConnectorModal(c, '');
}

function copyField(id) {
  const el = document.getElementById(id);
  navigator.clipboard?.writeText(el.value);
  toast('Disalin ke clipboard');
}

async function submitNewConnector(e) {
  e.preventDefault();
  const body = {
    name: document.getElementById('conn-name').value.trim(),
    platform: document.getElementById('conn-platform').value,
    channelId: document.getElementById('conn-channel').value.trim(),
    allowedPlaceIds: document.getElementById('conn-places').value.trim(),
    allowedEvents: document.getElementById('conn-events').value.trim() || '*',
    rateLimitPerMin: Number(document.getElementById('conn-rate').value) || 30,
  };
  let conn, secret;
  if (state.live) {
    const res = await api(`/api/guilds/${state.guildId}/connectors`, { method: 'POST', body });
    conn = res.connector;
    secret = res.secret;
  } else {
    conn = { id: 'conn_' + Math.random().toString(16).slice(2, 14), ...body, secretPrefix: 'maya_c_preview...', enabled: true, totalEvents: 0 };
    secret = 'maya_c_preview_' + Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);
  }
  state.connectors.unshift(conn);
  e.target.reset();
  document.getElementById('conn-bg').classList.remove('open');
  renderView();
  showConnectorModal(conn, secret);
  toast('Connector dibuat');
}

async function toggleConnector(id, enabled) {
  if (state.live) await api(`/api/guilds/${state.guildId}/connectors/${id}`, { method: 'PUT', body: { enabled } });
  const c = state.connectors.find(x => x.id === id);
  if (c) c.enabled = enabled;
  toast(enabled ? 'Connector diaktifkan' : 'Connector dijeda');
  renderView();
}

async function rotateConnector(id) {
  let conn, secret;
  if (state.live) {
    const res = await api(`/api/guilds/${state.guildId}/connectors/${id}/rotate`, { method: 'POST' });
    conn = res.connector;
    secret = res.secret;
    const idx = state.connectors.findIndex(x => x.id === id);
    if (idx >= 0) state.connectors[idx] = conn;
  } else {
    conn = state.connectors.find(x => x.id === id);
    secret = 'maya_c_rotated_' + Math.random().toString(16).slice(2);
  }
  if (conn) showConnectorModal(conn, secret);
  toast('Secret key dirotasi');
  renderView();
}

async function deleteConnector(id) {
  if (state.live) await api(`/api/guilds/${state.guildId}/connectors/${id}`, { method: 'DELETE' });
  state.connectors = state.connectors.filter(x => x.id !== id);
  toast('Connector dihapus');
  renderView();
}

bootstrap();
    toast('Terhubung ke backend maya-rs');
  } catch { toast('Passcode salah atau backend Rust belum berjalan'); }
}

async function bootstrap() {
  try {
    const h = await fetch('/api/health').then(r => r.json());
    state.uptime = h.uptimeSeconds || 0;
    state.publicBaseUrl = h.publicBaseUrl || '';
    if (state.token) {
      const guilds = await api('/api/guilds');
      state.live = true;
      const sel = document.getElementById('guild-select');
      sel.innerHTML = guilds.map(g => `<option value="${UI.esc(g.guildId)}">Guild ${UI.esc(g.guildId.slice(-6))}</option>`).join('');
      if (guilds.length) {
        state.guildId = guilds[0].guildId;
        sel.onchange = async () => { state.guildId = sel.value; state.config = await api(`/api/guilds/${state.guildId}/config`); await refreshCurrent(); };
        state.config = await api(`/api/guilds/${state.guildId}/config`);
      }
      const es = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
      es.addEventListener('activity', e => {
        const ev = JSON.parse(e.data);
        state.feed.unshift({ username: ev.username, action: ev.action, time: 'baru saja' });
        state.feed.length = Math.min(state.feed.length, 15);
        if (state.view === 'overview') renderView();
      });
    }
  } catch {}
  renderView();
}

document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  if (e.key === 'Escape') { document.querySelectorAll('.overlay').forEach(el => el.classList.remove('open')); }
});

bootstrap();
