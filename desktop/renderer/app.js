const MAX_UI_LOGS = 50;

const STATUS_MAP = {
    online: { label: '已上線', title: '機器人運作中', sub: 'Discord Gateway 與本地 HTTP 伺服器均已連線就緒。' },
    starting: { label: '啟動中', title: '正在連線至 Discord...', sub: '正在載入斜線指令並啟動本地 HTTP 伺服器。' },
    stopping: { label: '停止中', title: '正在停止服務...', sub: '正在優雅關閉 HTTP 伺服器與 Discord 連線。' },
    error: { label: '發生錯誤', title: '啟動或連線失敗', sub: '請查看下方錯誤提示或即時日誌以排查原因。' },
    stopped: { label: '已停止', title: '機器人已停止', sub: '點擊右側「啟動」開始連線至 Discord 與本地 HTTP 伺服器。' },
};

const ENV_FIELDS = [
    'TOKEN',
    'CLIENT_ID',
    'GUILD_IDS',
    'GAS_URL',
    'SCHEDULE_GAS_URL',
    'SCHEDULE_GAS_URL_2',
    'API_SECRET',
    'NOTIFY_CHANNEL_ID',
    'NOTIFY_ROLE_ID',
    'PORT',
];

const state = {
    activeView: 'dashboard',
    status: null,
    logs: [],
    logFilter: 'all',
    logSource: 'all',
    logSearch: '',
    expandedLogIds: new Set(),
    schedule: null,
    scheduleLoading: false,
    scheduleError: null,
    scheduleSearch: '',
    scheduleSourceFilter: 'all',
    scheduleNotes: {},
    noteSaveTimers: new Map(),
    isDirty: false,
    toastTimer: null,
};

const el = {
    navItems: document.querySelectorAll('.nav-item'),
    views: document.querySelectorAll('.view'),
    appVersion: document.getElementById('appVersion'),
    scheduleCountBadge: document.getElementById('scheduleCountBadge'),
    logCountBadge: document.getElementById('logCountBadge'),
    unsavedNavDot: document.getElementById('unsavedNavDot'),
    titlebarStatusDot: document.getElementById('titlebarStatusDot'),
    titlebarStatusText: document.getElementById('titlebarStatusText'),
    sidebarStatusDot: document.getElementById('sidebarStatusDot'),
    sidebarStatusLabel: document.getElementById('sidebarStatusLabel'),
    sidebarBotTag: document.getElementById('sidebarBotTag'),
    openHealthBtn: document.getElementById('openHealthBtn'),
    heroCard: document.getElementById('heroCard'),
    heroStatusDot: document.getElementById('heroStatusDot'),
    heroStatusTitle: document.getElementById('heroStatusTitle'),
    heroBotTag: document.getElementById('heroBotTag'),
    heroSubtext: document.getElementById('heroSubtext'),
    errorBanner: document.getElementById('errorBanner'),
    btnStart: document.getElementById('btnStart'),
    btnStop: document.getElementById('btnStop'),
    btnRestart: document.getElementById('btnRestart'),
    btnDeploy: document.getElementById('btnDeploy'),
    metricUptime: document.getElementById('metricUptime'),
    metricGuilds: document.getElementById('metricGuilds'),
    metricPort: document.getElementById('metricPort'),
    metricGas: document.getElementById('metricGas'),
    metricNotifyHint: document.getElementById('metricNotifyHint'),
    metricCommands: document.getElementById('metricCommands'),
    commandList: document.getElementById('commandList'),
    recentLogs: document.getElementById('recentLogs'),
    fullLogs: document.getElementById('fullLogs'),
    jumpToLogsBtn: document.getElementById('jumpToLogsBtn'),
    filterBtns: document.querySelectorAll('.filter-btn'),
    logSourceFilter: document.getElementById('logSourceFilter'),
    logSearch: document.getElementById('logSearch'),
    autoScrollToggle: document.getElementById('autoScrollToggle'),
    btnOpenLogsFolder: document.getElementById('btnOpenLogsFolder'),
    btnCopyLogs: document.getElementById('btnCopyLogs'),
    btnClearLogs: document.getElementById('btnClearLogs'),
    testNotifyForm: document.getElementById('testNotifyForm'),
    testNotifyMessage: document.getElementById('testNotifyMessage'),
    testNotifyChannel: document.getElementById('testNotifyChannel'),
    testNotifyRole: document.getElementById('testNotifyRole'),
    btnTestNotify: document.getElementById('btnTestNotify'),
    btnTestGas: document.getElementById('btnTestGas'),
    btnRefreshSchedule: document.getElementById('btnRefreshSchedule'),
    scheduleRefreshIcon: document.getElementById('scheduleRefreshIcon'),
    scheduleRefreshLabel: document.getElementById('scheduleRefreshLabel'),
    btnCopySchedule: document.getElementById('btnCopySchedule'),
    scheduleErrorBanner: document.getElementById('scheduleErrorBanner'),
    scheduleWarningBanner: document.getElementById('scheduleWarningBanner'),
    scheduleSourceBtns: document.querySelectorAll('.schedule-source-btn'),
    scheduleSearch: document.getElementById('scheduleSearch'),
    scheduleMetaBar: document.getElementById('scheduleMetaBar'),
    scheduleVisibleCount: document.getElementById('scheduleVisibleCount'),
    scheduleSpreadsheetHint: document.getElementById('scheduleSpreadsheetHint'),
    scheduleList: document.getElementById('scheduleList'),
    settingsForm: document.getElementById('settingsForm'),
    envPathDisplay: document.getElementById('envPathDisplay'),
    btnImportEnv: document.getElementById('btnImportEnv'),
    dirtyHint: document.getElementById('dirtyHint'),
    btnSaveAndRestart: document.getElementById('btnSaveAndRestart'),
    prefAutoStartBot: document.getElementById('pref-autoStartBot'),
    prefMinimizeToTray: document.getElementById('pref-minimizeToTray'),
    prefOpenAtLogin: document.getElementById('pref-openAtLogin'),
    toast: document.getElementById('toast'),
};

function showToast(message, type = 'info') {
    el.toast.innerHTML = '';
    const text = document.createElement('span');
    text.textContent = message;
    el.toast.appendChild(text);

    if (type === 'error') {
        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'toast-link';
        jumpBtn.textContent = '查看日誌';
        jumpBtn.addEventListener('click', () => {
            setLogFilter('error');
            switchView('logs');
            el.toast.classList.add('hidden');
        });
        el.toast.appendChild(jumpBtn);
    }

    el.toast.className = `toast ${type}`;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
        el.toast.classList.add('hidden');
    }, type === 'error' ? 5500 : 3200);
}

function setLogFilter(level) {
    state.logFilter = level;
    el.filterBtns.forEach(b => {
        b.classList.toggle('active', b.dataset.level === level);
    });
    renderLogs();
}

function setDirty(dirty) {
    state.isDirty = dirty;
    el.dirtyHint.classList.toggle('hidden', !dirty);
    el.unsavedNavDot.classList.toggle('hidden', !dirty);
}

function switchView(viewName) {
    state.activeView = viewName;
    el.navItems.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    el.views.forEach(view => {
        view.classList.toggle('active', view.id === `view-${viewName}`);
    });
}

function formatTime(iso) {
    const d = new Date(iso);
    return d.toLocaleTimeString('zh-TW', { hour12: false });
}

function formatDuration(startedAt) {
    if (!startedAt) return '--:--:--';
    const totalSec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
    const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    return `${hrs}:${mins}:${secs}`;
}

function renderStatus(status) {
    state.status = status;
    const key = status.status || 'stopped';
    const info = STATUS_MAP[key] || STATUS_MAP.stopped;

    el.titlebarStatusDot.className = `status-dot ${key}`;
    el.titlebarStatusText.textContent = status.botTag ? `${info.label} · ${status.botTag}` : info.label;

    el.sidebarStatusDot.className = `avatar-dot ${key}`;
    el.sidebarStatusLabel.textContent = info.label;
    el.sidebarBotTag.textContent = status.botTag || '尚未連線';

    el.heroCard.dataset.status = key;
    el.heroStatusDot.className = `status-dot large ${key}`;
    el.heroStatusTitle.textContent = info.title;
    el.heroBotTag.textContent = status.botTag || '未登入';
    el.heroSubtext.textContent = info.sub;

    if (status.lastError) {
        el.errorBanner.textContent = `錯誤訊息：${status.lastError}`;
        el.errorBanner.classList.remove('hidden');
    } else {
        el.errorBanner.classList.add('hidden');
    }

    const busy = key === 'starting' || key === 'stopping';
    el.btnStart.disabled = busy || key === 'online';
    el.btnStop.disabled = busy || key === 'stopped' || key === 'error';
    el.btnRestart.disabled = busy;
    el.btnTestNotify.disabled = !status.botReady;

    el.metricUptime.textContent = formatDuration(status.startedAt);
    el.metricGuilds.textContent = String(status.guildsCount ?? 0);
    el.metricPort.textContent = `:${status.port || 3000}`;
    el.metricGas.textContent = status.gasConfigured ? '已設定' : '未設定';
    el.metricNotifyHint.textContent = `反向通知：${status.notifyConfigured ? '已就緒' : '未設定'}`;
    el.metricCommands.textContent = String(status.commandsCount ?? 0);

    el.commandList.innerHTML = '';
    if (status.commands && status.commands.length > 0) {
        for (const cmd of status.commands) {
            const li = document.createElement('li');
            li.className = 'command-item';

            const code = document.createElement('code');
            code.textContent = `/${cmd.name}`;

            const desc = document.createElement('p');
            desc.textContent = cmd.description || '';

            li.append(code, desc);
            el.commandList.appendChild(li);
        }
    } else {
        const li = document.createElement('li');
        li.className = 'empty-state';
        li.textContent = '啟動機器人後將顯示已載入的斜線指令。';
        el.commandList.appendChild(li);
    }
}

function formatLogDetails(entry) {
    const parts = [];
    if (entry.meta && Object.keys(entry.meta).length > 0) {
        parts.push(JSON.stringify(entry.meta, null, 2));
    }
    if (entry.stack) {
        parts.push(entry.stack);
    }
    return parts.join('\n\n');
}

function createLogEntryNode(entry, allowExpand) {
    const hasDetails = Boolean(
        (entry.meta && Object.keys(entry.meta).length > 0) || entry.stack,
    );
    const isExpanded = allowExpand && hasDetails && state.expandedLogIds.has(entry.id);

    const wrapper = document.createElement('div');
    wrapper.className = `log-entry${allowExpand && hasDetails ? ' expandable' : ''}`;

    const row = document.createElement('div');
    row.className = 'log-line';

    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = formatTime(entry.timestamp);

    const level = document.createElement('span');
    level.className = `log-level ${entry.level}`;
    level.textContent = entry.level;

    const source = document.createElement('span');
    source.className = 'log-source';
    source.textContent = entry.source || 'app';
    source.title = entry.source || 'app';

    const msgWrap = document.createElement('span');
    msgWrap.className = 'log-msg-wrap';

    const msg = document.createElement('span');
    msg.textContent = entry.message;
    msgWrap.appendChild(msg);

    if (allowExpand && hasDetails) {
        const hint = document.createElement('span');
        hint.className = 'log-detail-hint';
        hint.textContent = isExpanded ? '▲ 收合' : '▼ 詳情';
        msgWrap.appendChild(hint);
    }

    row.append(time, level, source, msgWrap);
    wrapper.appendChild(row);

    if (allowExpand && hasDetails) {
        row.addEventListener('click', () => {
            if (state.expandedLogIds.has(entry.id)) {
                state.expandedLogIds.delete(entry.id);
            } else {
                state.expandedLogIds.add(entry.id);
            }
            renderLogs();
        });

        if (isExpanded) {
            const details = document.createElement('pre');
            details.className = 'log-details';
            details.textContent = formatLogDetails(entry);
            wrapper.appendChild(details);
        }
    }

    return wrapper;
}

function getFilteredLogs() {
    const keyword = state.logSearch.trim().toLowerCase();
    return state.logs.filter(entry => {
        if (state.logFilter !== 'all' && entry.level !== state.logFilter) {
            return false;
        }
        if (state.logSource !== 'all' && (entry.source || 'app') !== state.logSource) {
            return false;
        }
        if (keyword) {
            const haystack = `${entry.source || ''} ${entry.message} ${JSON.stringify(entry.meta || '')}`.toLowerCase();
            if (!haystack.includes(keyword)) return false;
        }
        return true;
    });
}

function renderLogs() {
    el.logCountBadge.textContent = String(state.logs.length);

    el.recentLogs.innerHTML = '';
    const recent = state.logs.slice(-14);
    if (recent.length === 0) {
        el.recentLogs.innerHTML = '<div class="empty-state">尚無日誌紀錄，啟動機器人後將即時顯示活動。</div>';
    } else {
        for (const entry of recent) {
            el.recentLogs.appendChild(createLogEntryNode(entry, false));
        }
        el.recentLogs.scrollTop = el.recentLogs.scrollHeight;
    }

    el.fullLogs.innerHTML = '';
    const filtered = getFilteredLogs();
    if (filtered.length === 0) {
        el.fullLogs.innerHTML = '<div class="empty-state">沒有符合目前篩選條件的日誌紀錄。</div>';
    } else {
        for (const entry of filtered) {
            el.fullLogs.appendChild(createLogEntryNode(entry, true));
        }
        if (el.autoScrollToggle.checked) {
            el.fullLogs.scrollTop = el.fullLogs.scrollHeight;
        }
    }
}

function buildScheduleNoteKey(item) {
    const date = String(item?.date || '').trim();
    const code = String(item?.code || '').trim();
    const group = String(item?.group || '').trim();
    if (!code || !group) return '';
    return `${date || code}|${code}|${group}`;
}

function persistScheduleNote(key, rawNote) {
    if (!key) return;
    const note = String(rawNote ?? '').trim().slice(0, 200);
    if (note) {
        state.scheduleNotes[key] = note;
    } else {
        delete state.scheduleNotes[key];
    }

    window.botApi.saveScheduleNote({ key, note }).then(res => {
        if (!res.ok) {
            showToast(`備註儲存失敗：${res.error}`, 'error');
        }
    });
}

function scheduleNoteSave(key, rawNote, immediate = false) {
    if (!key) return;
    const prevTimer = state.noteSaveTimers.get(key);
    if (prevTimer) {
        clearTimeout(prevTimer);
        state.noteSaveTimers.delete(key);
    }

    const note = String(rawNote ?? '').trim().slice(0, 200);
    if (note) {
        state.scheduleNotes[key] = note;
    } else {
        delete state.scheduleNotes[key];
    }

    if (immediate) {
        persistScheduleNote(key, note);
        return;
    }

    const timer = setTimeout(() => {
        state.noteSaveTimers.delete(key);
        persistScheduleNote(key, note);
    }, 320);
    state.noteSaveTimers.set(key, timer);
}

function getScheduleItemNote(item) {
    const key = buildScheduleNoteKey(item);
    if (key && Object.prototype.hasOwnProperty.call(state.scheduleNotes, key)) {
        return state.scheduleNotes[key];
    }
    return String(item?.note || '').trim();
}

function getFilteredScheduleItems() {
    if (!state.schedule || !Array.isArray(state.schedule.items)) {
        return [];
    }

    const keyword = state.scheduleSearch.trim().toLowerCase();
    return state.schedule.items.filter(item => {
        if (state.scheduleSourceFilter !== 'all' && item.sourceId !== state.scheduleSourceFilter) {
            return false;
        }
        if (!keyword) {
            return true;
        }
        const note = getScheduleItemNote(item);
        return `${item.code} ${item.label} ${item.time} ${item.group} 週${item.weekday} ${item.sourceLabel || ''} ${note}`
            .toLowerCase()
            .includes(keyword);
    });
}

function formatScheduleCopyText(items) {
    if (!Array.isArray(items) || items.length === 0) return '';
    return items
        .map(item => {
            const note = getScheduleItemNote(item);
            return note ? `${item.code} ${item.group}（${note}）` : `${item.code} ${item.group}`;
        })
        .join('\n');
}

function renderSchedule() {
    el.btnRefreshSchedule.disabled = state.scheduleLoading;
    el.scheduleRefreshIcon.classList.toggle('is-spinning', state.scheduleLoading);
    el.scheduleRefreshLabel.textContent = state.scheduleLoading ? '抓取中...' : '抓取時間表';

    if (state.scheduleError) {
        el.scheduleErrorBanner.textContent = `抓取失敗：${state.scheduleError}`;
        el.scheduleErrorBanner.classList.remove('hidden');
    } else {
        el.scheduleErrorBanner.classList.add('hidden');
    }

    const schedule = state.schedule;
    const warnings = schedule?.warnings || [];
    if (warnings.length > 0) {
        el.scheduleWarningBanner.textContent = `部分來源抓取失敗：${warnings.map(w => w.error).join('；')}`;
        el.scheduleWarningBanner.classList.remove('hidden');
    } else {
        el.scheduleWarningBanner.classList.add('hidden');
    }

    if (!schedule) {
        el.scheduleCountBadge.textContent = '--';
        el.scheduleVisibleCount.textContent = '0 筆';
        el.scheduleSpreadsheetHint.textContent = '';
        el.scheduleMetaBar.textContent = state.scheduleLoading ? '正在連線抓取中...' : '尚未抓取';
        el.btnCopySchedule.disabled = true;

        el.scheduleList.innerHTML = '';
        const li = document.createElement('li');
        li.className = 'empty-state';
        li.textContent = state.scheduleLoading
            ? '正在從 Google Sheet 抓取未來 7 天時間表，請稍候...'
            : '點擊右上角「抓取時間表」按鈕即可列出未來 7 天有排程的時段（例如：1222-2200 炎魔）。';
        el.scheduleList.appendChild(li);
        return;
    }

    const totalCount = schedule.items.length;
    const filteredItems = getFilteredScheduleItems();

    el.scheduleCountBadge.textContent = String(totalCount);
    el.scheduleVisibleCount.textContent =
        filteredItems.length === totalCount
            ? `${totalCount} 筆`
            : `${filteredItems.length} / ${totalCount} 筆`;

    const sourceSummary = (schedule.sources || [])
        .map(src => {
            const shortLabel = src.id === 'sheet2' ? '表 2' : '表 1';
            const namePart = src.spreadsheetName ? `(${src.spreadsheetName})` : '';
            return src.ok
                ? `${shortLabel}${namePart}：${src.count} 筆`
                : `${shortLabel}：失敗`;
        })
        .join('  ·  ');
    el.scheduleSpreadsheetHint.textContent = sourceSummary || (schedule.spreadsheetName ? `試算表：${schedule.spreadsheetName}` : '');
    el.scheduleMetaBar.textContent = `最後抓取：${formatTime(schedule.fetchedAt)}${schedule.durationMs ? `（${schedule.durationMs}ms）` : ''}`;
    el.btnCopySchedule.disabled = filteredItems.length === 0 || state.scheduleLoading;

    el.scheduleList.innerHTML = '';

    if (filteredItems.length === 0) {
        const li = document.createElement('li');
        li.className = 'empty-state';
        li.textContent = state.scheduleSearch.trim() || state.scheduleSourceFilter !== 'all'
            ? '目前篩選條件下沒有符合的排程。'
            : '未來 7 天目前沒有任何排程。';
        el.scheduleList.appendChild(li);
        return;
    }

    for (const item of filteredItems) {
        const li = document.createElement('li');
        li.className = 'schedule-entry-row';

        const codeChip = document.createElement('span');
        codeChip.className = 'schedule-time';
        codeChip.textContent = item.code;

        const sourceChip = document.createElement('span');
        const isSheet2 = item.sourceId === 'sheet2';
        sourceChip.className = `schedule-source-pill ${isSheet2 ? 'sheet2' : 'sheet1'}`;
        sourceChip.textContent = isSheet2 ? '表 2' : '表 1';
        sourceChip.title = item.spreadsheetName
            ? `${item.sourceLabel} — ${item.spreadsheetName}`
            : (item.sourceLabel || sourceChip.textContent);

        const groupEl = document.createElement('span');
        groupEl.className = 'schedule-group';
        groupEl.textContent = item.group;

        li.append(codeChip, sourceChip, groupEl);

        const metaParts = [];
        if (item.weekday) metaParts.push(`週${item.weekday}`);
        if (item.row) metaParts.push(`B${item.row}`);
        if (metaParts.length > 0) {
            const refEl = document.createElement('span');
            refEl.className = 'schedule-row-ref';
            refEl.textContent = metaParts.join(' · ');
            if (item.sheetName && item.row) {
                refEl.title = `工作表「${item.sheetName}」第 ${item.row} 列`;
            }
            li.appendChild(refEl);
        }

        const noteKey = buildScheduleNoteKey(item);
        const noteInput = document.createElement('input');
        noteInput.type = 'text';
        noteInput.className = 'schedule-note-input';
        noteInput.maxLength = 200;
        noteInput.placeholder = '小備註...';
        noteInput.value = getScheduleItemNote(item);
        noteInput.setAttribute('aria-label', `${item.code} ${item.group} 備註`);

        noteInput.addEventListener('input', () => {
            scheduleNoteSave(noteKey, noteInput.value, false);
        });
        noteInput.addEventListener('blur', () => {
            scheduleNoteSave(noteKey, noteInput.value, true);
        });
        noteInput.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                scheduleNoteSave(noteKey, noteInput.value, true);
                noteInput.blur();
            }
        });

        li.appendChild(noteInput);
        el.scheduleList.appendChild(li);
    }
}

async function loadSchedule() {
    if (state.scheduleLoading) return;
    state.scheduleLoading = true;
    state.scheduleError = null;
    renderSchedule();

    try {
        const res = await window.botApi.fetchSchedule();
        if (!res.ok) {
            state.scheduleError = res.error || '無法讀取時間表';
            showToast(`抓取失敗：${state.scheduleError}`, 'error');
            return;
        }

        state.schedule = {
            ...res.schedule,
            durationMs: res.durationMs,
        };
        const count = res.schedule.items.length;
        const warnCount = res.schedule.warnings?.length || 0;
        if (warnCount > 0) {
            showToast(
                `部分來源成功（共 ${count} 筆），但有 ${warnCount} 個來源抓取失敗，請查看上方提示。`,
                'error',
            );
        } else {
            showToast(
                count > 0
                    ? `已抓回未來 7 天時間表，共 ${count} 筆排程。`
                    : '已完成抓取，未來 7 天目前沒有排程。',
                'success',
            );
        }
    } catch (error) {
        state.scheduleError = error?.message || String(error);
        showToast(`抓取失敗：${state.scheduleError}`, 'error');
    } finally {
        state.scheduleLoading = false;
        renderSchedule();
    }
}

function formatAppVersion(version) {
    const match = String(version || '').trim().match(/^(\d+)\.(\d+)\.(\d+)/);
    if (!match) return `v${version}`;
    return Number(match[3]) === 0 ? `v${match[1]}.${match[2]}` : `v${match[1]}.${match[2]}.${match[3]}`;
}

async function loadConfig() {
    const config = await window.botApi.getConfig();
    el.appVersion.textContent = formatAppVersion(config.appVersion);
    el.envPathDisplay.textContent = config.envPath;
    el.envPathDisplay.title = config.envPath;

    for (const key of ENV_FIELDS) {
        const input = document.getElementById(`env-${key}`);
        if (input) {
            input.value = config.env[key] || '';
        }
    }

    el.prefAutoStartBot.checked = Boolean(config.prefs.autoStartBot);
    el.prefMinimizeToTray.checked = Boolean(config.prefs.minimizeToTray);
    el.prefOpenAtLogin.checked = Boolean(config.prefs.openAtLogin);
    setDirty(false);
}

function collectSettingsPayload() {
    const env = {};
    for (const key of ENV_FIELDS) {
        const input = document.getElementById(`env-${key}`);
        if (input) env[key] = input.value.trim();
    }

    const prefs = {
        autoStartBot: el.prefAutoStartBot.checked,
        minimizeToTray: el.prefMinimizeToTray.checked,
        openAtLogin: el.prefOpenAtLogin.checked,
    };

    return { env, prefs };
}

async function saveSettings(restartAfter = false) {
    const payload = collectSettingsPayload();
    const res = await window.botApi.saveConfig(payload);
    if (!res.ok) {
        showToast(`儲存失敗：${res.error}`, 'error');
        return;
    }

    setDirty(false);
    showToast('設定已儲存至 .env！', 'success');
    if (restartAfter) {
        const restartRes = await window.botApi.restartBot();
        if (!restartRes.ok) {
            showToast(`重啟失敗：${restartRes.error}`, 'error');
        } else {
            showToast('機器人已套用新設定並重新啟動。', 'success');
        }
    }
}

function bindEvents() {
    el.navItems.forEach(btn => {
        btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    el.jumpToLogsBtn.addEventListener('click', () => switchView('logs'));

    el.openHealthBtn.addEventListener('click', () => {
        const port = state.status?.port || 3000;
        window.botApi.openExternal(`http://127.0.0.1:${port}/health`);
    });

    el.btnStart.addEventListener('click', async () => {
        const res = await window.botApi.startBot();
        if (!res.ok) showToast(`啟動失敗：${res.error}`, 'error');
    });

    el.btnStop.addEventListener('click', async () => {
        const res = await window.botApi.stopBot();
        if (!res.ok) showToast(`停止失敗：${res.error}`, 'error');
        else showToast('機器人已停止。', 'info');
    });

    el.btnRestart.addEventListener('click', async () => {
        const res = await window.botApi.restartBot();
        if (!res.ok) showToast(`重啟失敗：${res.error}`, 'error');
        else showToast('機器人正在重新啟動。', 'success');
    });

    el.btnDeploy.addEventListener('click', async () => {
        el.btnDeploy.disabled = true;
        try {
            const res = await window.botApi.deployCommands();
            if (!res.ok) {
                showToast(`註冊失敗：${res.error}`, 'error');
            } else {
                showToast(`已成功註冊 ${res.result.commandCount} 個指令至 ${res.result.guildIds.length} 個伺服器！`, 'success');
            }
        } finally {
            el.btnDeploy.disabled = false;
        }
    });

    el.testNotifyForm.addEventListener('submit', async event => {
        event.preventDefault();
        const message = el.testNotifyMessage.value.trim();
        if (!message) return;

        el.btnTestNotify.disabled = true;
        try {
            const res = await window.botApi.testNotify({
                message,
                channelId: el.testNotifyChannel.value.trim() || undefined,
                roleId: el.testNotifyRole.value.trim() || undefined,
            });
            if (!res.ok) {
                showToast(`通知失敗：${res.error}`, 'error');
            } else {
                showToast('測試通知已送出至 Discord！', 'success');
                el.testNotifyMessage.value = '';
            }
        } finally {
            el.btnTestNotify.disabled = !state.status?.botReady;
        }
    });

    el.btnTestGas.addEventListener('click', async () => {
        el.btnTestGas.disabled = true;
        try {
            const res = await window.botApi.testGas();
            if (!res.ok) {
                showToast(`GAS 測試失敗：${res.error}`, 'error');
            } else {
                const detail = res.gasMessage || `HTTP ${res.status}，${res.durationMs}ms`;
                showToast(`GAS 連線成功：${detail}`, 'success');
            }
        } finally {
            el.btnTestGas.disabled = false;
        }
    });

    el.btnRefreshSchedule.addEventListener('click', () => {
        void loadSchedule();
    });

    el.btnCopySchedule.addEventListener('click', async () => {
        const text = formatScheduleCopyText(getFilteredScheduleItems());
        if (!text) return;
        await navigator.clipboard.writeText(text);
        showToast('已複製時間表清單到剪貼簿。', 'success');
    });

    el.scheduleSourceBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            state.scheduleSourceFilter = btn.dataset.source;
            el.scheduleSourceBtns.forEach(b => {
                b.classList.toggle('active', b.dataset.source === state.scheduleSourceFilter);
            });
            renderSchedule();
        });
    });

    el.scheduleSearch.addEventListener('input', () => {
        state.scheduleSearch = el.scheduleSearch.value;
        renderSchedule();
    });

    el.filterBtns.forEach(btn => {
        btn.addEventListener('click', () => setLogFilter(btn.dataset.level));
    });

    el.logSourceFilter.addEventListener('change', () => {
        state.logSource = el.logSourceFilter.value;
        renderLogs();
    });

    el.logSearch.addEventListener('input', () => {
        state.logSearch = el.logSearch.value;
        renderLogs();
    });

    el.btnOpenLogsFolder.addEventListener('click', async () => {
        const res = await window.botApi.openLogsFolder();
        if (!res.ok) {
            showToast(`開啟資料夾失敗：${res.error}`, 'error');
        }
    });

    el.btnCopyLogs.addEventListener('click', async () => {
        const text = getFilteredLogs()
            .map(l => {
                const base = `[${formatTime(l.timestamp)}] [${l.level.toUpperCase()}] [${l.source || 'app'}] ${l.message}`;
                const details = formatLogDetails(l);
                return details ? `${base}\n${details}` : base;
            })
            .join('\n');
        await navigator.clipboard.writeText(text);
        showToast('已複製日誌到剪貼簿。', 'success');
    });

    el.btnClearLogs.addEventListener('click', async () => {
        await window.botApi.clearLogs();
        state.expandedLogIds.clear();
        showToast('已清除日誌與本機紀錄檔。', 'info');
    });

    document.querySelectorAll('.toggle-secret').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = document.getElementById(btn.dataset.target);
            if (!input) return;
            const reveal = input.type === 'password';
            input.type = reveal ? 'text' : 'password';
            btn.textContent = reveal ? '隱藏' : '顯示';
        });
    });

    el.btnImportEnv.addEventListener('click', async () => {
        el.btnImportEnv.disabled = true;
        try {
            const res = await window.botApi.importEnvFile();
            if (res.canceled) return;
            if (!res.ok) {
                showToast(`匯入失敗：${res.error}`, 'error');
                return;
            }
            if (!res.filledKeys || res.filledKeys.length === 0) {
                showToast(`檔案 ${res.fileName} 內沒有偵測到可用的設定欄位。`, 'error');
                return;
            }

            for (const key of res.filledKeys) {
                const input = document.getElementById(`env-${key}`);
                if (input && res.env[key]) {
                    input.value = res.env[key];
                }
            }

            setDirty(true);
            showToast(`已從 ${res.fileName} 自動填入 ${res.filledKeys.length} 個欄位，確認後請按「儲存設定」！`, 'success');
        } finally {
            el.btnImportEnv.disabled = false;
        }
    });

    el.settingsForm.addEventListener('input', () => setDirty(true));
    el.settingsForm.addEventListener('change', () => setDirty(true));

    el.settingsForm.addEventListener('submit', async event => {
        event.preventDefault();
        await saveSettings(false);
    });

    el.btnSaveAndRestart.addEventListener('click', async () => {
        await saveSettings(true);
    });

    window.addEventListener('keydown', event => {
        if (!event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.key === '1') {
            event.preventDefault();
            switchView('dashboard');
        } else if (event.key === '2') {
            event.preventDefault();
            switchView('schedule');
        } else if (event.key === '3') {
            event.preventDefault();
            switchView('logs');
        } else if (event.key === '4') {
            event.preventDefault();
            switchView('settings');
        } else if (event.key.toLowerCase() === 's' && state.activeView === 'settings') {
            event.preventDefault();
            void saveSettings(false);
        }
    });
}

async function init() {
    bindEvents();

    const [status, logs, notes] = await Promise.all([
        window.botApi.getStatus(),
        window.botApi.getLogs(),
        window.botApi.getScheduleNotes(),
        loadConfig(),
    ]);

    state.scheduleNotes = notes && typeof notes === 'object' ? notes : {};
    state.logs = logs.slice(-MAX_UI_LOGS);
    renderStatus(status);
    renderLogs();

    window.botApi.onStatus(nextStatus => {
        renderStatus(nextStatus);
    });

    window.botApi.onLog(entry => {
        state.logs.push(entry);
        if (state.logs.length > MAX_UI_LOGS) {
            state.logs.splice(0, state.logs.length - MAX_UI_LOGS);
        }
        renderLogs();
    });

    window.botApi.onLogsCleared(() => {
        state.logs = [];
        state.expandedLogIds.clear();
        renderLogs();
    });

    setInterval(() => {
        if (state.status?.startedAt) {
            el.metricUptime.textContent = formatDuration(state.status.startedAt);
        }
    }, 1000);
}

init();
