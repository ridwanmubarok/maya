// Uniform reusable UI primitives (zero dependencies, XSS-safe)
const ICONS = {
  grid: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  warn: '<path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  chart: '<path d="M12 20V10M18 20V4M6 20v-4"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.5-1.5-3-1.5-1.8 0-3 1-3 2.2 0 2.8 6 1.5 6 4.3 0 1.4-1.3 2.5-3 2.5-1.5 0-2.6-.6-3.1-1.6M12 6.5v11"/>',
  bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  spark: '<path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
  plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a6 6 0 0 1-12 0V8z"/>',
  puzzle: '<path d="M14 4a2 2 0 1 1 4 0v2h2a2 2 0 0 1 2 2v4h-2a2 2 0 1 0 0 4h2v4a2 2 0 0 1-2 2h-4v-2a2 2 0 1 0-4 0v2H6a2 2 0 0 1-2-2v-4H2a2 2 0 1 1 0-4h2V8a2 2 0 0 1 2-2h4V4a2 2 0 0 1 4 0z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
};

window.UI = {
  esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  },

  icon(name) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${ICONS[name] || ''}</svg>`;
  },

  badge(text, variant = 'neutral', cls = '') {
    return `<span class="badge b-${variant} ${cls}">${this.esc(text)}</span>`;
  },

  pageHeader({ title, desc = '', actions = '' }) {
    return `<div class="page-hd">
      <div><div class="page-hd-t">${this.esc(title)}</div>${desc ? `<div class="page-hd-d">${this.esc(desc)}</div>` : ''}</div>
      ${actions ? `<div class="row">${actions}</div>` : ''}
    </div>`;
  },

  statStrip(items) {
    return `<div class="stat-strip" style="--cols:${items.length}">
      ${items.map(it => `<div class="stat-cell">
        <div class="stat-l"><span>${this.esc(it.label)}</span>${it.badge || ''}</div>
        <div class="stat-v">${this.esc(it.value)}</div>
        ${it.meta ? `<div class="stat-m">${this.esc(it.meta)}</div>` : ''}
      </div>`).join('')}
    </div>`;
  },

  card({ title, sub = '', right = '', body = '', flush = false }) {
    const hd = title
      ? `<div class="card-hd"><div><div class="card-t">${this.esc(title)}</div>${sub ? `<div class="card-s">${this.esc(sub)}</div>` : ''}</div>${right ? `<div class="row">${right}</div>` : ''}</div>`
      : '';
    return `<div class="card${flush ? ' card-flush' : ''}">${hd}${body}</div>`;
  },

  toolbar({ searchKey = '', searchVal = '', placeholder = 'Cari...', filters = [], activeFilter = 'ALL', filterKey = '', right = '' }) {
    const left = [];
    if (searchKey) {
      left.push(`<input class="search-in" data-search="${this.esc(searchKey)}" value="${this.esc(searchVal)}" placeholder="${this.esc(placeholder)}">`);
    }
    if (filters.length) {
      left.push(`<div class="seg">${filters.map(f =>
        `<button class="seg-btn${activeFilter === f.value ? ' active' : ''}" onclick="setFilter('${this.esc(filterKey)}','${this.esc(f.value)}')">${this.esc(f.label)}</button>`
      ).join('')}</div>`);
    }
    return `<div class="toolbar"><div class="row" style="flex-wrap:wrap">${left.join('')}</div>${right ? `<div class="row">${right}</div>` : ''}</div>`;
  },

  avatar(name) {
    const s = String(name || '?').trim();
    const initials = s.slice(0, 2).toUpperCase();
    return `<span class="user-cell"><span class="avatar">${this.esc(initials)}</span><strong style="font-weight:500">${this.esc(s)}</strong></span>`;
  },

  bar(pct, label = '') {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    return `<div class="bar-wrap"><div class="bar"><i style="width:${clamped}%"></i></div>${label ? `<span class="num" style="font-size:11px;color:var(--muted)">${this.esc(label)}</span>` : ''}</div>`;
  },

  field({ key, label, value = '', type = 'text', placeholder = '', mono = false, full = false, min, max }) {
    const cls = `${type === 'textarea' ? 'textarea' : 'input'}${mono ? ' mono' : ''}`;
    const attrs = [
      `data-cfg="${this.esc(key)}"`,
      `class="${cls}"`,
      placeholder ? `placeholder="${this.esc(placeholder)}"` : '',
      min !== undefined ? `min="${min}"` : '',
      max !== undefined ? `max="${max}"` : '',
    ].filter(Boolean).join(' ');
    const control = type === 'textarea'
      ? `<textarea ${attrs}>${this.esc(value)}</textarea>`
      : `<input type="${type}" value="${this.esc(value)}" ${attrs}>`;
    return `<div class="field${full ? ' full' : ''}"><label>${this.esc(label)}</label>${control}</div>`;
  },

  toggle({ key, name, desc = '', checked = false, compact = false }) {
    if (compact) {
      return `<div class="toggle-row" style="padding:6px 0"><span style="font-size:12px">${this.esc(name)}</span>${this.badge(checked ? 'ON' : 'OFF', checked ? 'ok' : 'neutral')}</div>`;
    }
    return `<div class="toggle-row">
      <div><div class="t-name">${this.esc(name)}</div>${desc ? `<div class="t-desc">${this.esc(desc)}</div>` : ''}</div>
      <label class="switch"><input type="checkbox" data-toggle="${this.esc(key)}" ${checked ? 'checked' : ''}><span class="slider"></span></label>
    </div>`;
  },

  table({ columns, rows, emptyText = 'Tidak ada data yang cocok.' }) {
    if (!rows.length) return `<div class="empty">${this.esc(emptyText)}</div>`;
    const head = columns.map(c => `<th${c.align ? ` style="text-align:${c.align}"` : ''}>${this.esc(c.label)}</th>`).join('');
    const body = rows.map((row, i) => `<tr>${columns.map(c => {
      const val = c.render ? c.render(row, i) : this.esc(row[c.key] ?? '-');
      return `<td${c.mono ? ' class="num"' : ''}${c.align ? ` style="text-align:${c.align}"` : ''}>${val}</td>`;
    }).join('')}</tr>`).join('');
    return `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  },

  sparkline(buckets = []) {
    const data = Array.from({ length: 24 }, (_, h) => {
      const hit = buckets.find(b => Number(b.hour) === h);
      return hit ? Number(hit.total) : 0;
    });
    const max = Math.max(...data, 1);
    const peakIdx = data.indexOf(Math.max(...data));
    const pts = data.map((v, i) => {
      const x = (i / 23) * 576 + 12;
      const y = 130 - (v / max) * 106;
      return { x, y, v };
    });
    const poly = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const peak = pts[peakIdx];
    return `<svg viewBox="0 0 600 164" style="width:100%;height:164px;display:block">
      <defs><linearGradient id="spGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#6366f1" stop-opacity=".35"/><stop offset="100%" stop-color="#6366f1" stop-opacity="0"/>
      </linearGradient></defs>
      <line x1="12" y1="45" x2="588" y2="45" stroke="rgba(255,255,255,.04)" stroke-dasharray="3 4"/>
      <line x1="12" y1="90" x2="588" y2="90" stroke="rgba(255,255,255,.04)" stroke-dasharray="3 4"/>
      <line x1="12" y1="136" x2="588" y2="136" stroke="rgba(255,255,255,.08)"/>
      <polygon points="12,136 ${poly} 588,136" fill="url(#spGrad)"/>
      <polyline points="${poly}" fill="none" stroke="#818cf8" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${peak.x.toFixed(1)}" cy="${peak.y.toFixed(1)}" r="3.5" fill="#c7d2fe" stroke="#6366f1" stroke-width="2"/>
      <text x="12" y="154" fill="#5d6678" font-size="10" font-family="ui-monospace,monospace">00:00</text>
      <text x="152" y="154" fill="#5d6678" font-size="10" font-family="ui-monospace,monospace">06:00</text>
      <text x="292" y="154" fill="#5d6678" font-size="10" font-family="ui-monospace,monospace">12:00</text>
      <text x="432" y="154" fill="#5d6678" font-size="10" font-family="ui-monospace,monospace">18:00</text>
      <text x="556" y="154" fill="#5d6678" font-size="10" font-family="ui-monospace,monospace">23:00</text>
    </svg>`;
  },

  embedPreview(cfg) {
    const title = cfg.welcomeTitle || 'Selamat Datang!';
    const desc = (cfg.welcomeMessage || '')
      .replaceAll('{username}', 'amubhya')
      .replaceAll('{guildName}', cfg.guildName || 'Server Discord')
      .replaceAll('{memberCount}', '72');
    const img = (cfg.welcomeImage || '').trim();
    return `<div class="embed">
      <div class="row" style="justify-content:space-between;align-items:flex-start">
        <div style="min-width:0;flex:1">
          <div class="embed-t">${this.esc(title)}</div>
          <div class="embed-d">${this.esc(desc)}</div>
        </div>
        ${cfg.welcomeThumbnail ? '<div class="avatar" style="width:42px;height:42px;font-size:13px;flex-shrink:0">AM</div>' : ''}
      </div>
      ${img ? `<img class="embed-i" src="${this.esc(img)}" alt="">` : ''}
    </div>`;
  },

  confirm({ title = 'Konfirmasi Aksi', message = '', confirmText = 'Ya, Lanjutkan', cancelText = 'Batal', danger = true } = {}) {
    return new Promise(resolve => {
      const bg = document.getElementById('confirm-bg');
      const ico = document.getElementById('cf-ico');
      const okBtn = document.getElementById('cf-ok');
      const cancelBtn = document.getElementById('cf-cancel');

      document.getElementById('cf-title').textContent = title;
      document.getElementById('cf-desc').textContent = message;
      okBtn.textContent = confirmText;
      cancelBtn.textContent = cancelText;
      okBtn.className = `btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`;
      ico.className = `confirm-ico${danger ? '' : ' accent'}`;
      ico.innerHTML = this.icon(danger ? 'warn' : 'spark');

      const finish = val => {
        bg.classList.remove('open');
        bg.onclick = null;
        okBtn.onclick = null;
        cancelBtn.onclick = null;
        document.removeEventListener('keydown', onKey);
        resolve(val);
      };
      const onKey = e => {
        if (e.key === 'Escape') finish(false);
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      };

      bg.onclick = e => { if (e.target === bg) finish(false); };
      cancelBtn.onclick = () => finish(false);
      okBtn.onclick = () => finish(true);
      document.addEventListener('keydown', onKey);
      bg.classList.add('open');
      setTimeout(() => okBtn.focus(), 20);
    });
  },
};
