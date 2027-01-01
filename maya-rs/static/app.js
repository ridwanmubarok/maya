// Production Maya Control Plane (100% live PostgreSQL data, zero mock data)
const NAV = [
  { group: 'Overview', items: [{ id: 'overview', label: 'Server Analytics', icon: 'grid' }] },
  { group: 'Community', items: [
    { id: 'welcome', label: 'Welcome Embed', icon: 'msg', save: true },
    { id: 'composer', label: 'Rules & Announce', icon: 'book' },
    { id: 'mabar', label: 'Mabar Scheduler', icon: 'puzzle' },
    { id: 'roles', label: 'Reaction Roles', icon: 'shield' },
    { id: 'menfess', label: 'AI Menfess', icon: 'mail', save: true },
  ]},
  { group: 'Moderation', items: [
    { id: 'automod', label: 'Automod', icon: 'shield', save: true },
    { id: 'warnings', label: 'Strike Logs', icon: 'warn', badgeId: 'warn-badge' },
  ]},
  { group: 'Daily Games', items: [
    { id: 'trivia', label: 'Tebak-Tebakan', icon: 'puzzle', save: true },
    { id: 'poll', label: 'Maya Poll', icon: 'chart', save: true },
    { id: 'story', label: 'Maya Story Chain', icon: 'book', save: true },
    { id: 'pantun', label: 'Lanjutkan Pantun', icon: 'msg', save: true },
  ]},
  { group: 'Engagement', items: [
    { id: 'leveling', label: 'Leveling & XP', icon: 'chart', save: true },
    { id: 'economy', label: 'Dompet & Voice Cash', icon: 'coin', save: true },
    { id: 'shop', label: 'Shop & Orders', icon: 'bag', badgeId: 'order-badge' },
  ]},
  { group: 'Integrations', items: [
    { id: 'connectors', label: 'Game Connectors', icon: 'plug', badgeId: 'conn-badge' },
  ]},
  { group: 'AI & System', items: [
    { id: 'ai', label: 'AI Management', icon: 'spark', save: true },
  ]},
];

const FLAT_VIEWS = NAV.flatMap(g => g.items.map(it => ({ ...it, group: g.group })));

const TOGGLES = [
  { key: 'levelingEnabled', name: 'Leveling & XP', desc: 'Cooldown 60 detik per user' },
  { key: 'menfessEnabled', name: 'AI Menfess', desc: 'Pesan anonim + filter AI' },
  { key: 'dailyRiddleEnabled', name: 'Tebak-Tebakan Harian', desc: 'Trivia harian terjadwal + reward RTK' },
  { key: 'dailyPollEnabled', name: 'Maya Poll', desc: 'Polling komunitas harian otomatis' },
  { key: 'storyEnabled', name: 'Maya Story Chain', desc: 'Cerita sambung harian + MVP' },
  { key: 'pantunEnabled', name: 'Lanjutkan Pantun', desc: 'Sesi pantun harian + MVP' },
  { key: 'voiceRewardEnabled', name: 'Voice Cash Reward', desc: 'Reward RTK otomatis di voice' },
  { key: 'monthlyResetEnabled', name: 'Monthly Season Reset', desc: 'Arsip musim & reset kuota bulanan' },
];

const EMBED_PRESETS = {
  rules: {
    title: '📜 Aturan Server',
    description: '1. Saling menghormati sesama member.\n2. Dilarang spam, toxic, atau promosi tanpa izin.\n3. Gunakan channel sesuai topik.\n4. Patuhi arahan moderator.',
    color: '#6366f1',
    footer: 'Maya Moderation · Patuhi aturan demi kenyamanan bersama',
  },
  announce: {
    title: '📢 Pengumuman Penting',
    description: 'Halo semuanya! Ada pembaruan terbaru di server hari ini.\n\nDetail lengkapnya dapat dibaca di bawah ini.',
    color: '#10b981',
    footer: 'Official Server Announcement',
  },
  live: {
    title: '🎮 Live / Mabar Sekarang!',
    description: 'Yuk gabung bareng di sesi live & mabar hari ini!\n\nLink / Room: https://...',
    color: '#f59e0b',
    footer: 'Share Live / Game',
  },
};

const state = {
  token: localStorage.getItem('maya_rs_passcode') || '',
  guildId: '',
  guilds: [],
  view: 'overview',
  live: false,
  dirty: false,
  uptime: 0,
  publicBaseUrl: '',
  eventSource: null,
  search: { warnings: '', menfess: '', leveling: '', economy: '', shop: '', connectors: '', mabar: '', roles: '' },
  filter: { menfess: 'ALL', orders: 'ALL', connectors: 'ALL', mabar: 'ALL' },
  config: {},
  composer: { channelId: '', title: '', description: '', color: '#6366f1', imageUrl: '', footer: '' },
  overview: {
    totalMembersTracked: 0, totalWarnings: 0, totalOrdersPending: 0,
    totalRtkCirculating: 0, totalEvents24h: 0, hourlyActivity: [],
  },
  feed: [],
  warnings: [],
  menfess: [],
  leaderboard: [],
  economy: [],
  shopItems: [],
  shopOrders: [],
  connectors: [],
  connectorEvents: [],
  mabar: [],
  reactionRoles: [],
  aiHistory: [],
};

const currentGuildName = () => {
  const g = state.guilds.find(x => x.guildId === state.guildId);
  return g ? g.name : 'Server Discord';
};

const toast = msg => {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2400);
};

async function api(path, opts = {}) {
  const headers = { Authorization: `Bearer ${state.token}`, ...(opts.headers || {}) };
  if (opts.body && typeof opts.body === 'object') {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, { ...opts, headers });
  if (res.status === 401) {
    logout(true);
    throw new Error('401 Unauthorized');
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      if (err && err.error) msg = err.error;
    } catch {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

function logout(expired = false) {
  localStorage.removeItem('maya_rs_passcode');
  state.token = '';
  state.live = false;
  if (state.eventSource) { state.eventSource.close(); state.eventSource = null; }
  document.getElementById('login-bg').classList.add('open');
  if (expired) toast('Sesi berakhir, masukkan passcode dashboard');
  renderView();
}

const VIEWS = {
  overview: () => {
    const activeMods = TOGGLES.filter(t => state.config[t.key]).length;
    return `
      ${UI.pageHeader({
        title: `${currentGuildName()} — Overview`,
        desc: 'Ringkasan metrik real-time PostgreSQL, aktivitas 24 jam, dan status modul Maya.',
        actions: `<button class="btn btn-sm" onclick="refreshCurrent()">Refresh</button>`,
      })}
      ${UI.statStrip([
        { label: 'Members Tracked', value: Number(state.overview.totalMembersTracked || 0).toLocaleString('id-ID'), meta: 'UserLevel aktif' },
        { label: 'RTK Circulating', value: Number(state.overview.totalRtkCirculating || 0).toLocaleString('id-ID'), meta: 'Total saldo server' },
        { label: 'Events (24h)', value: Number(state.overview.totalEvents24h || 0).toLocaleString('id-ID'), meta: 'AnalyticsLog', badge: state.live ? UI.badge('LIVE', 'ok') : '' },
        { label: 'Active Modules', value: `${activeMods}/${TOGGLES.length}`, meta: `${state.overview.totalOrdersPending || 0} order pending` },
      ])}
      <div class="grid-2">
        ${UI.card({ title: 'Hourly Activity', sub: 'Distribusi event per jam dari PostgreSQL', right: UI.badge('24h', 'accent'), body: UI.sparkline(state.overview.hourlyActivity) })}
        ${UI.card({
          title: 'Live Feed', sub: 'Stream SSE /api/events', right: UI.badge(`uptime ${state.uptime}s`, 'neutral'),
          body: state.feed.length
            ? `<div class="feed">${state.feed.map(f => `<div class="feed-item"><span class="dot" style="width:6px;height:6px"></span><strong>${UI.esc(f.username)}</strong><span class="feed-act">${UI.esc(f.action)}</span><span class="feed-t">${UI.esc(f.time)}</span></div>`).join('')}</div>`
            : `<div class="empty">Menunggu aktivitas live dari Discord atau Game Connector...</div>`,
        })}
      </div>
      ${UI.card({ title: 'Module Status', sub: 'Klik menu di sidebar untuk konfigurasi detail tiap modul', body: `<div class="form-grid">${TOGGLES.map(t => UI.toggle({ ...t, checked: Boolean(state.config[t.key]), compact: true })).join('')}</div>` })}
    `;
  },

  welcome: () => `
    ${UI.pageHeader({ title: 'Welcome Embed', desc: 'Atur sapaan otomatis member baru dengan live preview Discord.' })}
    <div class="grid-eq">
      ${UI.card({
        title: 'Embed Fields', sub: 'Variabel: {username}, {guildName}, {memberCount}',
        body: `<div class="form-grid">
          ${UI.field({ key: 'welcomeChannelId', label: 'Welcome Channel ID', mono: true, full: true, placeholder: '123456789012345678', value: state.config.welcomeChannelId || '' })}
          ${UI.field({ key: 'welcomeTitle', label: 'Judul Sapaan', full: true, value: state.config.welcomeTitle || '' })}
          ${UI.field({ key: 'welcomeMessage', label: 'Pesan Sambutan', type: 'textarea', full: true, value: state.config.welcomeMessage || '' })}
          ${UI.field({ key: 'welcomeImage', label: 'URL Banner Gambar (Embed Banner)', mono: true, full: true, placeholder: 'https://...', value: state.config.welcomeImage || '' })}
        </div>
        ${UI.toggle({ key: 'welcomeThumbnail', name: 'Tampilkan Avatar User', desc: 'Tampilkan foto profil (thumbnail) member yang bergabung di sudut kanan', checked: Boolean(state.config.welcomeThumbnail) })}`,
      })}
      ${UI.card({ title: 'Live Discord Preview', sub: 'Tampilan aktual pada channel welcome', body: `<div id="embed-box">${UI.embedPreview({ ...state.config, guildName: currentGuildName() })}</div>` })}
    </div>
  `,

  composer: () => `
    ${UI.pageHeader({
      title: 'Rules, Announce & Share Live Creator',
      desc: 'Kirim embed rapi langsung ke channel Discord pilihanmu dengan template siap pakai.',
      actions: `<button class="btn btn-sm" onclick="applyPreset('rules')">Template Rules</button>
                <button class="btn btn-sm" onclick="applyPreset('announce')">Template Pengumuman</button>
                <button class="btn btn-sm" onclick="applyPreset('live')">Template Share Live</button>`,
    })}
    <div class="grid-eq">
      ${UI.card({
        title: 'Embed Composer', sub: 'Langsung dikirim ke Discord oleh bot Maya',
        body: `<form class="form-grid" onsubmit="submitCustomEmbed(event)">
          <div class="field full"><label>Target Channel ID</label><input class="input mono" data-comp="channelId" value="${UI.esc(state.composer.channelId)}" placeholder="123456789012345678" required></div>
          <div class="field full"><label>Judul Embed</label><input class="input" data-comp="title" value="${UI.esc(state.composer.title)}" placeholder="📢 Pengumuman Server" required></div>
          <div class="field full"><label>Isi Pesan (mendukung Markdown Discord)</label><textarea class="textarea" data-comp="description" style="min-height:110px" required>${UI.esc(state.composer.description)}</textarea></div>
          <div class="field"><label>Warna Hex</label><input class="input mono" data-comp="color" value="${UI.esc(state.composer.color || '#6366f1')}" placeholder="#6366f1"></div>
          <div class="field"><label>Footer (opsional)</label><input class="input" data-comp="footer" value="${UI.esc(state.composer.footer)}" placeholder="Maya Official"></div>
          <div class="field full"><label>Banner Image URL (opsional)</label><input class="input mono" data-comp="imageUrl" value="${UI.esc(state.composer.imageUrl)}" placeholder="https://..."></div>
          <div class="field full" style="flex-direction:row;justify-content:flex-end">
            <button class="btn btn-primary" type="submit">Kirim Embed ke Discord</button>
          </div>
        </form>`,
      })}
      ${UI.card({
        title: 'Live Discord Preview', sub: 'Pratinjau sebelum dikirim',
        body: `<div id="comp-preview">${UI.embedPreview({
          welcomeTitle: state.composer.title || 'Judul Embed',
          welcomeMessage: state.composer.description || 'Isi pesan embed akan muncul di sini...',
          welcomeImage: state.composer.imageUrl || '',
          welcomeThumbnail: false,
          guildName: currentGuildName(),
        })}</div>`,
      })}
    </div>
  `,

  mabar: () => {
    const q = state.search.mabar.trim().toLowerCase();
    const f = state.filter.mabar;
    const rows = state.mabar.filter(r => {
      if (f !== 'ALL' && r.status !== f) return false;
      return !q || r.game.toLowerCase().includes(q) || r.creatorName.toLowerCase().includes(q) || r.description.toLowerCase().includes(q);
    });
    const openCount = state.mabar.filter(r => r.status === 'OPEN').length;
    return `
      ${UI.pageHeader({ title: 'Mabar Scheduler', desc: 'Pantau dan kelola jadwal sesi mabar komunitas dari tabel GameSession.', actions: `<button class="btn btn-sm" onclick="refreshCurrent()">Refresh</button>` })}
      ${UI.statStrip([
        { label: 'Total Sesi', value: state.mabar.length, meta: '50 sesi terakhir' },
        { label: 'Sesi Terbuka', value: openCount, meta: 'status OPEN', badge: openCount ? UI.badge('OPEN', 'ok') : '' },
        { label: 'Selesai / Tutup', value: state.mabar.length - openCount, meta: 'status CLOSED' },
      ])}
      ${UI.card({
        flush: true,
        body: UI.toolbar({
          searchKey: 'mabar', searchVal: state.search.mabar, placeholder: 'Cari game atau host...',
          filterKey: 'mabar', activeFilter: f,
          filters: [{ value: 'ALL', label: 'Semua' }, { value: 'OPEN', label: 'Open' }, { value: 'CLOSED', label: 'Closed' }],
        }) + UI.table({
          rows,
          emptyText: 'Belum ada jadwal mabar tercatat di server ini.',
          columns: [
            { label: 'Game', render: r => `<strong>${UI.esc(r.game)}</strong><div class="card-s">${UI.esc(r.description)}</div>` },
            { label: 'Jadwal', key: 'playTime', mono: true },
            { label: 'Host', render: r => UI.avatar(r.creatorName) },
            { label: 'Slot', mono: true, render: r => `${r.maxPlayers} player` },
            { label: 'Status', render: r => UI.badge(r.status, r.status === 'OPEN' ? 'ok' : 'neutral') },
            { label: '', align: 'right', render: r => r.status === 'OPEN'
              ? `<button class="btn btn-danger btn-sm" onclick="closeMabar('${UI.esc(r.id)}')">Tutup</button>` : '' },
          ],
        }),
      })}
    `;
  },

  roles: () => {
    const q = state.search.roles.trim().toLowerCase();
    const rows = state.reactionRoles.filter(r => !q || r.title.toLowerCase().includes(q) || r.channelId.includes(q));
    return `
      ${UI.pageHeader({ title: 'Reaction Roles', desc: 'Daftar panel ReactionRoleMenu aktif yang tersimpan di PostgreSQL.', actions: `<button class="btn btn-sm" onclick="refreshCurrent()">Refresh</button>` })}
      ${UI.statStrip([
        { label: 'Total Panel', value: state.reactionRoles.length, meta: 'ReactionRoleMenu aktif' },
      ])}
      ${UI.card({
        flush: true,
        body: UI.toolbar({ searchKey: 'roles', searchVal: state.search.roles, placeholder: 'Cari judul panel atau Channel ID...' })
          + UI.table({
            rows,
            emptyText: 'Belum ada panel Reaction Roles di server ini.',
            columns: [
              { label: 'Panel', render: r => `<strong>${UI.esc(r.title)}</strong><div class="card-s">${UI.esc(r.description)}</div>` },
              { label: 'Channel ID', key: 'channelId', mono: true },
              { label: 'Message ID', key: 'messageId', mono: true },
              { label: '', align: 'right', render: r => `<button class="btn btn-danger btn-sm" onclick="deleteReactionRole('${UI.esc(r.id)}')">Hapus</button>` },
            ],
          }),
      })}
    `;
  },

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
      ${UI.pageHeader({ title: 'AI Menfess', desc: 'Konfigurasi channel menfess dan pantau pesan anonim masuk beserta filter AI.', actions: `<button class="btn btn-sm" onclick="refreshCurrent()">Refresh</button>` })}
      ${UI.statStrip([
        { label: 'Status Modul', value: state.config.menfessEnabled ? 'AKTIF' : 'OFF', meta: state.config.menfessChannelId ? `CH ${state.config.menfessChannelId}` : 'Channel belum diatur' },
        { label: 'Total Menfess', value: state.menfess.length, meta: '50 log terakhir' },
        { label: 'AI Passed', value: passed, meta: 'aman terpublikasi', badge: UI.badge('PASS', 'ok') },
        { label: 'AI Blocked', value: state.menfess.length - passed, meta: 'ditahan filter', badge: UI.badge('BLOCK', 'danger') },
      ])}
      ${UI.card({
        title: 'Konfigurasi Menfess', sub: 'Klik Save Changes untuk menyimpan ke PostgreSQL',
        body: `${UI.toggle({ key: 'menfessEnabled', name: 'Aktifkan AI Menfess', desc: 'Izinkan pengiriman pesan anonim terfilter AI', checked: Boolean(state.config.menfessEnabled) })}
        <div class="form-grid" style="margin-top:8px">
          ${UI.field({ key: 'menfessChannelId', label: 'Menfess Channel ID', mono: true, full: true, placeholder: '123456789012345678', value: state.config.menfessChannelId || '' })}
        </div>`,
      })}
      ${UI.card({
        title: 'Log Menfess Terbaru', flush: true,
        body: UI.toolbar({
          searchKey: 'menfess', searchVal: state.search.menfess, placeholder: 'Cari kode atau isi menfess...',
          filterKey: 'menfess', activeFilter: f,
          filters: [{ value: 'ALL', label: 'Semua' }, { value: 'PASS', label: 'Pass' }, { value: 'BLOCK', label: 'Blocked' }],
        }) + UI.table({
          rows,
          emptyText: 'Belum ada log menfess di server ini.',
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

  automod: () => {
    const wordsCount = (state.config.bannedWords || '').split(',').map(s => s.trim()).filter(Boolean).length;
    return `
      ${UI.pageHeader({ title: 'Automod Rules', desc: 'Filter kata terlarang otomatis dan timeout bertingkat.' })}
      ${UI.statStrip([
        { label: 'Blocked Terms', value: wordsCount, meta: 'kata terpantau' },
        { label: 'Strike Threshold', value: `${state.config.maxStrikes ?? 3}x`, meta: 'batas sebelum timeout' },
        { label: 'Timeout Duration', value: `${state.config.muteDuration ?? 10}m`, meta: 'durasi mute otomatis' },
      ])}
      ${UI.card({
        title: 'Filter & Action Configuration',
        sub: 'Perubahan langsung tersimpan ke PostgreSQL',
        body: `<div class="form-grid">
          ${UI.field({ key: 'bannedWords', label: 'Banned Words (pisahkan dengan koma)', type: 'textarea', mono: true, full: true, value: state.config.bannedWords || '' })}
          ${UI.field({ key: 'maxStrikes', label: 'Max Strikes', type: 'number', mono: true, min: 1, max: 10, value: state.config.maxStrikes ?? 3 })}
          ${UI.field({ key: 'muteDuration', label: 'Durasi Timeout (menit)', type: 'number', mono: true, min: 1, max: 1440, value: state.config.muteDuration ?? 10 })}
          ${UI.field({ key: 'moderationLogChannelId', label: 'Moderation Log Channel ID', mono: true, full: true, placeholder: 'Kosongkan untuk menonaktifkan log', value: state.config.moderationLogChannelId || '' })}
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
            emptyText: 'Belum ada warning tercatat di server ini.',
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

  trivia: () => `
    ${UI.pageHeader({ title: 'Tebak-Tebakan Harian (Trivia)', desc: 'Jadwal tebakan harian, channel target, dan nominal hadiah RTK.' })}
    ${UI.statStrip([
      { label: 'Status', value: state.config.dailyRiddleEnabled ? 'AKTIF' : 'OFF', meta: 'Daily Riddle Scheduler' },
      { label: 'Jam Post / Leaderboard', value: `${String(state.config.dailyRiddlePostHour ?? 9).padStart(2, '0')}:00 / ${String(state.config.dailyLeaderboardPostHour ?? 21).padStart(2, '0')}:00`, meta: 'WIB harian' },
      { label: 'Reward Jawaban', value: `${state.config.dailyRiddleRewardAmount ?? 400} RTK`, meta: `Close reward: ${state.config.dailyRiddleCloseRewardAmount ?? 300} RTK` },
    ])}
    ${UI.card({
      title: 'Konfigurasi Tebak-Tebakan', sub: 'Semua perubahan disimpan langsung ke tabel GuildConfig PostgreSQL',
      body: `${UI.toggle({ key: 'dailyRiddleEnabled', name: 'Aktifkan Tebak-Tebakan Harian', desc: 'Kirim soal tebakan harian otomatis sesuai jadwal', checked: Boolean(state.config.dailyRiddleEnabled) })}
      <div class="form-grid" style="margin-top:8px">
        ${UI.field({ key: 'dailyRiddleChannelId', label: 'Channel ID Tebak-Tebakan', mono: true, full: true, placeholder: '123456789012345678', value: state.config.dailyRiddleChannelId || '' })}
        ${UI.field({ key: 'dailyRiddlePostHour', label: 'Jam Posting Soal (0-23)', type: 'number', mono: true, min: 0, max: 23, value: state.config.dailyRiddlePostHour ?? 9 })}
        ${UI.field({ key: 'dailyLeaderboardPostHour', label: 'Jam Posting Leaderboard (0-23)', type: 'number', mono: true, min: 0, max: 23, value: state.config.dailyLeaderboardPostHour ?? 21 })}
        ${UI.field({ key: 'dailyRiddleRewardAmount', label: 'Hadiah Jawaban Benar (RTK)', type: 'number', mono: true, min: 0, value: state.config.dailyRiddleRewardAmount ?? 400 })}
        ${UI.field({ key: 'dailyRiddleCloseRewardAmount', label: 'Hadiah Penutupan / Partisipasi (RTK)', type: 'number', mono: true, min: 0, value: state.config.dailyRiddleCloseRewardAmount ?? 300 })}
      </div>`,
    })}
  `,

  poll: () => `
    ${UI.pageHeader({ title: 'Maya Poll', desc: 'Polling komunitas harian otomatis beserta reward RTK bagi peserta.' })}
    ${UI.statStrip([
      { label: 'Status', value: state.config.dailyPollEnabled ? 'AKTIF' : 'OFF', meta: 'Daily Poll Scheduler' },
      { label: 'Jam Posting', value: `${String(state.config.dailyPollPostHour ?? 10).padStart(2, '0')}:00`, meta: 'WIB harian' },
      { label: 'Reward Vote', value: `${state.config.dailyPollRewardAmount ?? 50} RTK`, meta: 'per partisipan' },
    ])}
    ${UI.card({
      title: 'Konfigurasi Maya Poll', sub: 'Klik Save Changes setelah mengubah pengaturan',
      body: `${UI.toggle({ key: 'dailyPollEnabled', name: 'Aktifkan Maya Poll Harian', desc: 'Posting polling topik seru secara otomatis setiap hari', checked: Boolean(state.config.dailyPollEnabled) })}
      <div class="form-grid" style="margin-top:8px">
        ${UI.field({ key: 'dailyPollChannelId', label: 'Channel ID Maya Poll', mono: true, full: true, placeholder: '123456789012345678', value: state.config.dailyPollChannelId || '' })}
        ${UI.field({ key: 'dailyPollPostHour', label: 'Jam Posting Poll (0-23)', type: 'number', mono: true, min: 0, max: 23, value: state.config.dailyPollPostHour ?? 10 })}
        ${UI.field({ key: 'dailyPollRewardAmount', label: 'Hadiah Vote (RTK)', type: 'number', mono: true, min: 0, value: state.config.dailyPollRewardAmount ?? 50 })}
      </div>`,
    })}
  `,

  story: () => `
    ${UI.pageHeader({ title: 'Maya Story Chain', desc: 'Cerita sambung harian komunitas dengan kurasi dan reward MVP.' })}
    ${UI.statStrip([
      { label: 'Status', value: state.config.storyEnabled ? 'AKTIF' : 'OFF', meta: 'Story Chain Scheduler' },
      { label: 'Mulai / Publish', value: `${String(state.config.storyStartHour ?? 17).padStart(2, '0')}:00 / ${String(state.config.storyPublishHour ?? 20).padStart(2, '0')}:00`, meta: 'WIB harian' },
      { label: 'Reward Kata / MVP', value: `${state.config.storyWordReward ?? 50} / ${state.config.storyMvpReward ?? 500} RTK`, meta: 'kontributor & MVP' },
    ])}
    ${UI.card({
      title: 'Konfigurasi Story Chain', sub: 'Klik Save Changes setelah mengubah pengaturan',
      body: `${UI.toggle({ key: 'storyEnabled', name: 'Aktifkan Maya Story Chain', desc: 'Buka sesi cerita sambung dan publikasikan rangkuman otomatis', checked: Boolean(state.config.storyEnabled) })}
      <div class="form-grid" style="margin-top:8px">
        ${UI.field({ key: 'storyChannelId', label: 'Channel ID Story Chain', mono: true, full: true, placeholder: '123456789012345678', value: state.config.storyChannelId || '' })}
        ${UI.field({ key: 'storyStartHour', label: 'Jam Mulai Sesi (0-23)', type: 'number', mono: true, min: 0, max: 23, value: state.config.storyStartHour ?? 17 })}
        ${UI.field({ key: 'storyPublishHour', label: 'Jam Publish Cerita (0-23)', type: 'number', mono: true, min: 0, max: 23, value: state.config.storyPublishHour ?? 20 })}
        ${UI.field({ key: 'storyWordReward', label: 'Reward per Kontribusi (RTK)', type: 'number', mono: true, min: 0, value: state.config.storyWordReward ?? 50 })}
        ${UI.field({ key: 'storyMvpReward', label: 'Reward MVP Cerita (RTK)', type: 'number', mono: true, min: 0, value: state.config.storyMvpReward ?? 500 })}
      </div>`,
    })}
  `,

  pantun: () => `
    ${UI.pageHeader({ title: 'Lanjutkan Pantun', desc: 'Sesi berbalas pantun harian komunitas beserta penilaian MVP.' })}
    ${UI.statStrip([
      { label: 'Status', value: state.config.pantunEnabled ? 'AKTIF' : 'OFF', meta: 'Pantun Scheduler' },
      { label: 'Buka / Tutup', value: `${String(state.config.pantunStartHour ?? 9).padStart(2, '0')}:00 / ${String(state.config.pantunCloseHour ?? 23).padStart(2, '0')}:00`, meta: 'WIB harian' },
      { label: 'Reward / MVP', value: `${state.config.pantunRewardAmount ?? 100} / ${state.config.pantunMvpReward ?? 500} RTK`, meta: 'peserta & MVP' },
    ])}
    ${UI.card({
      title: 'Konfigurasi Lanjutkan Pantun', sub: 'Klik Save Changes setelah mengubah pengaturan',
      body: `${UI.toggle({ key: 'pantunEnabled', name: 'Aktifkan Lanjutkan Pantun', desc: 'Buka sampiran pantun harian dan umumkan MVP otomatis', checked: Boolean(state.config.pantunEnabled) })}
      <div class="form-grid" style="margin-top:8px">
        ${UI.field({ key: 'pantunChannelId', label: 'Channel ID Pantun', mono: true, full: true, placeholder: '123456789012345678', value: state.config.pantunChannelId || '' })}
        ${UI.field({ key: 'pantunStartHour', label: 'Jam Mulai Pantun (0-23)', type: 'number', mono: true, min: 0, max: 23, value: state.config.pantunStartHour ?? 9 })}
        ${UI.field({ key: 'pantunCloseHour', label: 'Jam Tutup & MVP (0-23)', type: 'number', mono: true, min: 0, max: 23, value: state.config.pantunCloseHour ?? 23 })}
        ${UI.field({ key: 'pantunRewardAmount', label: 'Reward Partisipasi (RTK)', type: 'number', mono: true, min: 0, value: state.config.pantunRewardAmount ?? 100 })}
        ${UI.field({ key: 'pantunMvpReward', label: 'Reward MVP Pantun (RTK)', type: 'number', mono: true, min: 0, value: state.config.pantunMvpReward ?? 500 })}
      </div>`,
    })}
  `,

  leveling: () => {
    const q = state.search.leveling.trim().toLowerCase();
    const rows = state.leaderboard.filter(r => !q || r.username.toLowerCase().includes(q));
    const maxXp = Math.max(...state.leaderboard.map(r => r.xp), 1);
    const topLv = state.leaderboard.length ? Math.max(...state.leaderboard.map(r => r.level)) : 0;
    return `
      ${UI.pageHeader({ title: 'Leveling & XP', desc: 'Pengaturan notifikasi naik level dan peringkat keaktifan aktual member server.', actions: `<button class="btn btn-sm" onclick="refreshCurrent()">Refresh</button>` })}
      ${UI.statStrip([
        { label: 'Ranked Shown', value: state.leaderboard.length, meta: 'member tercatat' },
        { label: 'Highest Level', value: `Lv ${topLv}`, meta: 'pemimpin klasemen' },
        { label: 'Top XP', value: (state.leaderboard.length ? maxXp : 0).toLocaleString('id-ID'), meta: 'akumulasi poin' },
      ])}
      ${UI.card({
        title: 'Konfigurasi Leveling', sub: 'Variabel pesan: {user}, {level}',
        body: `${UI.toggle({ key: 'levelingEnabled', name: 'Aktifkan Sistem Leveling & XP', desc: 'Beri XP otomatis dari chat (cooldown 60s)', checked: Boolean(state.config.levelingEnabled) })}
        <div class="form-grid" style="margin-top:8px">
          ${UI.field({ key: 'levelUpChannelId', label: 'Level Up Channel ID (kosong = channel aktif)', mono: true, full: true, value: state.config.levelUpChannelId || '' })}
          ${UI.field({ key: 'levelUpMessage', label: 'Pesan Naik Level', full: true, value: state.config.levelUpMessage || '' })}
        </div>`,
      })}
      ${UI.card({
        title: 'Leaderboard XP Member', flush: true,
        body: UI.toolbar({ searchKey: 'leveling', searchVal: state.search.leveling, placeholder: 'Cari username...' })
          + UI.table({
            rows,
            emptyText: 'Belum ada data XP member di server ini.',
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
      ${UI.pageHeader({ title: 'Dompet, Voice Cash & 5 Pilar', desc: 'Atur reward voice, reset musim bulanan, sesuaikan saldo RTK, dan pantau leaderboard member.', actions: `<button class="btn btn-sm" onclick="refreshCurrent()">Refresh</button>` })}
      ${UI.statStrip([
        { label: 'Listed RTK Pool', value: totalRtk.toLocaleString('id-ID'), meta: 'total top leaderboard' },
        { label: '5/5 Pilar Complete', value: fullPillars, meta: 'kandidat golden' },
        { label: 'Voice Cash', value: `${state.config.voiceRewardAmount ?? 25} RTK / ${state.config.voiceRewardIntervalMin ?? 10}m`, meta: state.config.voiceRewardEnabled ? 'aktif' : 'nonaktif' },
        { label: 'Redeem Quota', value: `${state.config.monthlyRedeemQuota ?? 2}/bln`, meta: 'batas bulanan' },
      ])}
      <div class="grid-eq">
        ${UI.card({
          title: 'Voice Cash Reward',
          body: `${UI.toggle({ key: 'voiceRewardEnabled', name: 'Aktifkan Voice Cash', desc: 'Beri saldo RTK berkala saat aktif di voice channel', checked: Boolean(state.config.voiceRewardEnabled) })}
          <div class="form-grid" style="margin-top:8px">
            ${UI.field({ key: 'voiceRewardIntervalMin', label: 'Interval (menit)', type: 'number', mono: true, min: 1, value: state.config.voiceRewardIntervalMin ?? 10 })}
            ${UI.field({ key: 'voiceRewardAmount', label: 'Reward (RTK)', type: 'number', mono: true, min: 0, value: state.config.voiceRewardAmount ?? 25 })}
          </div>`,
        })}
        ${UI.card({
          title: 'Monthly Season Reset & Channels',
          body: `${UI.toggle({ key: 'monthlyResetEnabled', name: 'Aktifkan Reset Bulanan', desc: 'Arsipkan musim dan reset kuota redeem tiap bulan', checked: Boolean(state.config.monthlyResetEnabled) })}
          <div class="form-grid" style="margin-top:8px">
            ${UI.field({ key: 'monthlyRedeemQuota', label: 'Kuota Redeem / Bulan', type: 'number', mono: true, min: 1, value: state.config.monthlyRedeemQuota ?? 2 })}
            ${UI.field({ key: 'monthlyResetChannelId', label: 'Reset Info Channel ID', mono: true, value: state.config.monthlyResetChannelId || '' })}
            ${UI.field({ key: 'rewardChannelId', label: 'Reward Channel ID', mono: true, value: state.config.rewardChannelId || '' })}
            ${UI.field({ key: 'historyChannelId', label: 'History Archive Channel ID', mono: true, value: state.config.historyChannelId || '' })}
          </div>`,
        })}
      </div>
      ${UI.card({
        title: 'Adjust Saldo RTK Manual', sub: 'Gunakan angka positif untuk menambah atau negatif untuk mengurangi',
        body: `<form class="row" style="flex-wrap:wrap" onsubmit="submitAdjustRtk(event)">
          <input class="input mono" id="adj-uid" placeholder="Discord User ID" style="flex:1;min-width:160px" required>
          <input class="input" id="adj-uname" placeholder="Username (opsional)" style="flex:1;min-width:140px">
          <input class="input mono" id="adj-delta" type="number" placeholder="+500 / -200" style="width:130px" required>
          <button class="btn btn-primary btn-sm" type="submit">Terapkan</button>
        </form>`,
      })}
      ${UI.card({
        title: 'Saldo RTK & Progres 5 Pilar Member', flush: true,
        body: UI.toolbar({ searchKey: 'economy', searchVal: state.search.economy, placeholder: 'Cari member...' })
          + UI.table({
            rows,
            emptyText: 'Belum ada data saldo RTK di server ini.',
            columns: [
              { label: '#', mono: true, render: (_, i) => i + 1 },
              { label: 'Member', render: r => UI.avatar(r.username) },
              { label: 'User ID', key: 'userId', mono: true },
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
            emptyText: 'Katalog shop masih kosong.',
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
            emptyText: 'Belum ada pesanan masuk.',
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
          emptyText: 'Belum ada event dari game/Roblox.',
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
    ${UI.pageHeader({
      title: 'AI Management & System Toggles',
      desc: 'Atur model AI (Gemini / NVIDIA / Groq), persona Maya, prefix bot, dan riwayat percakapan AI.',
      actions: `<button class="btn btn-danger btn-sm" onclick="resetAiHistory()">Reset Memori AI</button>`,
    })}
    <div class="grid-eq">
      ${UI.card({
        title: 'AI Persona & Runtime',
        body: `<div class="form-grid">
          ${UI.field({ key: 'aiModel', label: 'AI Model', mono: true, full: true, placeholder: 'gemini-3.6-flash', value: state.config.aiModel || '' })}
          ${UI.field({ key: 'aiPersonality', label: 'System Personality / Prompt', type: 'textarea', full: true, value: state.config.aiPersonality || '' })}
          ${UI.field({ key: 'prefix', label: 'Command Prefix', mono: true, value: state.config.prefix || '!' })}
        </div>`,
      })}
      ${UI.card({ title: 'Master Feature Toggles', sub: 'Klik Save Changes setelah mengubah toggle', body: TOGGLES.map(t => UI.toggle({ ...t, checked: Boolean(state.config[t.key]) })).join('') })}
    </div>
    ${UI.card({
      title: 'Riwayat Chat AI Terbaru', sub: `${state.aiHistory.length} pesan terakhir tersimpan di PostgreSQL`, flush: true,
      body: UI.table({
        rows: state.aiHistory,
        emptyText: 'Belum ada riwayat chat AI di server ini.',
        columns: [
          { label: 'Role', render: r => UI.badge(r.role, r.role === 'assistant' ? 'accent' : 'neutral') },
          { label: 'User', render: r => UI.avatar(r.username) },
          { label: 'Pesan', key: 'content' },
        ],
      }),
    })}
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
  document.getElementById('save-btn').style.display = meta.save && state.live ? 'inline-flex' : 'none';
  document.getElementById('view-root').innerHTML = !state.live
    ? UI.card({ title: 'Autentikasi Diperlukan', sub: 'Masukkan passcode dashboard untuk memuat data server PostgreSQL secara live.', body: `<button class="btn btn-primary btn-sm" onclick="document.getElementById('login-bg').classList.add('open')">Login Passcode</button>` })
    : VIEWS[meta.id]();
  renderNav();
  updateDirtyIndicator();
  document.getElementById('status-text').textContent = state.live ? 'Rust Engine Live' : 'Locked';
  const authBtn = document.getElementById('auth-btn');
  authBtn.textContent = state.live ? 'Logout' : 'Passcode Login';
  authBtn.onclick = state.live ? () => logout(false) : () => document.getElementById('login-bg').classList.add('open');

  document.querySelectorAll('[data-cfg]').forEach(el => {
    el.addEventListener('input', () => {
      const k = el.dataset.cfg;
      state.config[k] = el.type === 'number' ? Number(el.value) : el.value;
      state.dirty = true;
      updateDirtyIndicator();
      if (state.view === 'welcome') {
        const box = document.getElementById('embed-box');
        if (box) box.innerHTML = UI.embedPreview({ ...state.config, guildName: currentGuildName() });
      }
    });
  });
  document.querySelectorAll('[data-toggle]').forEach(el => {
    el.addEventListener('change', () => {
      state.config[el.dataset.toggle] = el.checked;
      state.dirty = true;
      updateDirtyIndicator();
      if (state.view === 'welcome') {
        const box = document.getElementById('embed-box');
        if (box) box.innerHTML = UI.embedPreview({ ...state.config, guildName: currentGuildName() });
      }
    });
  });
  document.querySelectorAll('[data-comp]').forEach(el => {
    el.addEventListener('input', () => {
      state.composer[el.dataset.comp] = el.value;
      const box = document.getElementById('comp-preview');
      if (box) {
        box.innerHTML = UI.embedPreview({
          welcomeTitle: state.composer.title || 'Judul Embed',
          welcomeMessage: state.composer.description || 'Isi pesan embed akan muncul di sini...',
          welcomeImage: state.composer.imageUrl || '',
          welcomeThumbnail: false,
          guildName: currentGuildName(),
        });
      }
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

function applyPreset(name) {
  const p = EMBED_PRESETS[name];
  if (!p) return;
  state.composer = { ...state.composer, ...p };
  renderView();
  toast(`Template "${name}" dimuat`);
}

async function submitCustomEmbed(e) {
  e.preventDefault();
  try {
    await api(`/api/guilds/${state.guildId}/send-embed`, { method: 'POST', body: state.composer });
    toast('Embed berhasil dikirim ke channel Discord');
  } catch (err) {
    toast(`Gagal kirim embed: ${err.message}`);
  }
}

async function closeMabar(id) {
  try {
    await api(`/api/guilds/${state.guildId}/mabar/${encodeURIComponent(id)}/close`, { method: 'POST' });
    const row = state.mabar.find(x => x.id === id);
    if (row) row.status = 'CLOSED';
    toast('Sesi mabar ditutup');
    renderView();
  } catch (err) {
    toast(`Gagal menutup sesi: ${err.message}`);
  }
}

async function deleteReactionRole(id) {
  const ok = await UI.confirm({
    title: 'Hapus Panel Reaction Role',
    message: 'Panel ini akan dihapus permanen dari database server.',
    confirmText: 'Hapus Panel',
  });
  if (!ok) return;
  try {
    await api(`/api/guilds/${state.guildId}/reaction-roles/${encodeURIComponent(id)}`, { method: 'DELETE' });
    state.reactionRoles = state.reactionRoles.filter(r => r.id !== id);
    toast('Panel Reaction Role dihapus');
    renderView();
  } catch (err) {
    toast(`Gagal menghapus panel: ${err.message}`);
  }
}

async function submitAdjustRtk(e) {
  e.preventDefault();
  const body = {
    userId: document.getElementById('adj-uid').value.trim(),
    username: document.getElementById('adj-uname').value.trim() || 'Member',
    delta: Number(document.getElementById('adj-delta').value),
  };
  try {
    await api(`/api/guilds/${state.guildId}/economy/adjust`, { method: 'POST', body });
    e.target.reset();
    toast(`Saldo RTK diperbarui (${body.delta > 0 ? '+' : ''}${body.delta})`);
    await refreshCurrent();
  } catch (err) {
    toast(`Gagal mengubah saldo: ${err.message}`);
  }
}

async function resetAiHistory() {
  const ok = await UI.confirm({
    title: 'Reset Memori AI',
    message: 'Seluruh riwayat percakapan AI pada server ini akan dihapus permanen.',
    confirmText: 'Reset Memori',
  });
  if (!ok) return;
  try {
    const res = await api(`/api/guilds/${state.guildId}/ai/history`, { method: 'DELETE' });
    state.aiHistory = [];
    toast(`Memori AI direset (${res.deleted || 0} pesan dihapus)`);
    renderView();
  } catch (err) {
    toast(`Gagal mereset memori AI: ${err.message}`);
  }
}

async function go(id) {
  state.view = id;
  document.getElementById('sidebar').classList.remove('open');
  await refreshCurrent();
}

async function loadGuildBase() {
  if (!state.live || !state.guildId) return;
  const g = state.guildId;
  const [cfg, overview, warnings, orders, connectors] = await Promise.all([
    api(`/api/guilds/${g}/config`),
    api(`/api/guilds/${g}/overview`),
    api(`/api/guilds/${g}/warnings`),
    api(`/api/guilds/${g}/shop/orders`),
    api(`/api/guilds/${g}/connectors`),
  ]);
  state.config = cfg;
  state.overview = overview;
  state.warnings = warnings;
  state.shopOrders = orders;
  state.connectors = connectors;
  state.dirty = false;
}

async function refreshCurrent() {
  if (!state.live || !state.guildId) return renderView();
  const g = state.guildId;
  try {
    if (state.view === 'overview') state.overview = await api(`/api/guilds/${g}/overview`);
    if (state.view === 'warnings') state.warnings = await api(`/api/guilds/${g}/warnings`);
    if (state.view === 'menfess') state.menfess = await api(`/api/guilds/${g}/menfess`);
    if (state.view === 'leveling') state.leaderboard = await api(`/api/guilds/${g}/leaderboard?limit=50`);
    if (state.view === 'economy') state.economy = await api(`/api/guilds/${g}/economy?limit=50`);
    if (state.view === 'mabar') state.mabar = await api(`/api/guilds/${g}/mabar`);
    if (state.view === 'roles') state.reactionRoles = await api(`/api/guilds/${g}/reaction-roles`);
    if (state.view === 'ai') state.aiHistory = await api(`/api/guilds/${g}/ai/history?limit=40`);
    if (state.view === 'shop') [state.shopItems, state.shopOrders] = await Promise.all([api(`/api/guilds/${g}/shop/items`), api(`/api/guilds/${g}/shop/orders`)]);
    if (state.view === 'connectors') [state.connectors, state.connectorEvents] = await Promise.all([api(`/api/guilds/${g}/connectors`), api(`/api/guilds/${g}/connectors/events?limit=40`)]);
  } catch (err) {
    toast(`Gagal memuat data: ${err.message}`);
  }
  renderView();
}

async function saveConfig() {
  if (!state.live || !state.guildId) return;
  try {
    state.config = await api(`/api/guilds/${state.guildId}/config`, { method: 'PUT', body: state.config });
    state.dirty = false;
    updateDirtyIndicator();
    toast('Konfigurasi disimpan ke PostgreSQL');
  } catch (err) { toast(`Gagal menyimpan: ${err.message}`); }
}

async function removeWarning(id) {
  const ok = await UI.confirm({
    title: `Hapus Warning #${id}`,
    message: 'Catatan strike ini akan dihapus dari log moderasi server.',
    confirmText: 'Hapus Strike',
  });
  if (!ok) return;
  try {
    await api(`/api/guilds/${state.guildId}/warnings/${id}`, { method: 'DELETE' });
    state.warnings = state.warnings.filter(w => w.id !== id);
    toast(`Warning #${id} dihapus`);
    renderView();
  } catch (err) { toast(`Gagal menghapus warning: ${err.message}`); }
}

async function setOrder(orderId, status) {
  try {
    await api(`/api/guilds/${state.guildId}/shop/orders/${encodeURIComponent(orderId)}`, { method: 'PUT', body: { status } });
    const hit = state.shopOrders.find(o => o.orderId === orderId);
    if (hit) hit.status = status;
    toast(`Order ${orderId} → ${status}`);
    renderView();
  } catch (err) { toast(`Gagal update order: ${err.message}`); }
}

async function submitNewItem(e) {
  e.preventDefault();
  const body = {
    title: document.getElementById('item-title').value.trim(),
    category: document.getElementById('item-cat').value.trim() || 'GAME',
    priceRtk: Number(document.getElementById('item-price').value),
    description: document.getElementById('item-desc').value.trim() || '-',
  };
  try {
    const created = await api(`/api/guilds/${state.guildId}/shop/items`, { method: 'POST', body });
    state.shopItems.unshift(created);
    e.target.reset();
    document.getElementById('item-bg').classList.remove('open');
    toast(`Item "${body.title}" ditambahkan`);
    renderView();
  } catch (err) { toast(`Gagal menambah item: ${err.message}`); }
}

async function deleteShopItem(id) {
  const ok = await UI.confirm({
    title: 'Hapus Item Katalog',
    message: 'Item ini akan dihapus dari katalog shop server.',
    confirmText: 'Hapus Item',
  });
  if (!ok) return;
  try {
    await api(`/api/guilds/${state.guildId}/shop/items/${id}`, { method: 'DELETE' });
    state.shopItems = state.shopItems.filter(it => it.id !== id);
    toast('Item dihapus dari katalog');
    renderView();
  } catch (err) { toast(`Gagal menghapus item: ${err.message}`); }
}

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
  navigator.clipboard?.writeText(document.getElementById(id).value);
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
  try {
    const res = await api(`/api/guilds/${state.guildId}/connectors`, { method: 'POST', body });
    state.connectors.unshift(res.connector);
    e.target.reset();
    document.getElementById('conn-bg').classList.remove('open');
    renderView();
    showConnectorModal(res.connector, res.secret);
    toast('Connector dibuat');
  } catch (err) {
    toast(`Gagal membuat connector: ${err.message}`);
  }
}

async function toggleConnector(id, enabled) {
  try {
    await api(`/api/guilds/${state.guildId}/connectors/${encodeURIComponent(id)}`, { method: 'PUT', body: { enabled } });
    const c = state.connectors.find(x => x.id === id);
    if (c) c.enabled = enabled;
    toast(enabled ? 'Connector diaktifkan' : 'Connector dijeda');
    renderView();
  } catch (err) {
    toast(`Gagal mengubah status connector: ${err.message}`);
  }
}

async function rotateConnector(id) {
  const ok = await UI.confirm({
    title: 'Rotasi Secret Key',
    message: 'Key lama akan langsung tidak berlaku dan kamu perlu memperbarui Secrets Store di Roblox.',
    confirmText: 'Rotasi Key',
    danger: false,
  });
  if (!ok) return;
  try {
    const res = await api(`/api/guilds/${state.guildId}/connectors/${encodeURIComponent(id)}/rotate`, { method: 'POST' });
    const idx = state.connectors.findIndex(x => x.id === id);
    if (idx >= 0) state.connectors[idx] = res.connector;
    showConnectorModal(res.connector, res.secret);
    toast('Secret key dirotasi');
    renderView();
  } catch (err) {
    toast(`Gagal merotasi secret key: ${err.message}`);
  }
}

async function deleteConnector(id) {
  const ok = await UI.confirm({
    title: 'Hapus Game Connector',
    message: 'Connector ini beserta seluruh log event masuknya akan dihapus permanen.',
    confirmText: 'Hapus Connector',
  });
  if (!ok) return;
  try {
    await api(`/api/guilds/${state.guildId}/connectors/${encodeURIComponent(id)}/delete`, { method: 'POST' });
    state.connectors = state.connectors.filter(x => x.id !== id);
    state.connectorEvents = state.connectorEvents.filter(ev => ev.connectorId !== id);
    toast('Connector berhasil dihapus');
    renderView();
  } catch (err) {
    toast(`Gagal menghapus connector: ${err.message}`);
  }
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
    const r = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: pass }),
    });
    if (!r.ok) throw new Error('401');
    state.token = pass;
    localStorage.setItem('maya_rs_passcode', pass);
    document.getElementById('login-pass').value = '';
    document.getElementById('login-bg').classList.remove('open');
    await bootstrap();
    toast('Terhubung ke database production');
  } catch {
    toast('Passcode salah');
  }
}

async function bootstrap() {
  try {
    const h = await fetch('/api/health').then(r => r.json());
    state.uptime = h.uptimeSeconds || 0;
    state.publicBaseUrl = h.publicBaseUrl || '';
  } catch {}

  if (!state.token) {
    document.getElementById('login-bg').classList.add('open');
    renderView();
    return;
  }

  try {
    const guilds = await api('/api/guilds');
    state.guilds = guilds;
    state.live = true;
    const sel = document.getElementById('guild-select');
    sel.innerHTML = guilds.length
      ? guilds.map(g => `<option value="${UI.esc(g.guildId)}">${UI.esc(g.name || g.guildId)}</option>`).join('')
      : '<option value="">Belum ada server</option>';

    if (guilds.length) {
      state.guildId = guilds[0].guildId;
      sel.onchange = async () => {
        state.guildId = sel.value;
        await loadGuildBase();
        await refreshCurrent();
      };
      await loadGuildBase();
      await refreshCurrent();
    } else {
      renderView();
    }

    if (state.eventSource) state.eventSource.close();
    const es = new EventSource(`/api/events?token=${encodeURIComponent(state.token)}`);
    es.addEventListener('activity', e => {
      const ev = JSON.parse(e.data);
      state.feed.unshift({ username: ev.username, action: ev.action, time: 'baru saja' });
      state.feed.length = Math.min(state.feed.length, 20);
      if (state.view === 'overview') renderView();
    });
    state.eventSource = es;
  } catch {
    renderView();
  }
}

document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  if (e.key === 'Escape') { document.querySelectorAll('.overlay').forEach(el => el.classList.remove('open')); }
});

bootstrap();
